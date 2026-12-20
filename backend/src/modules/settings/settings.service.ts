import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { isDeepStrictEqual } from 'util';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { BusinessException } from '../../common/business.exception';
import {
  CROSS_RULE_KEYS,
  validateStripeFeeCombination,
  RETIRED_SETTING_KEYS,
  SETTINGS_CROSS_RULES_LOCK_KEY,
  SETTING_DEFAULTS,
  SETTING_DTO_MAP,
  SETTING_VALIDATORS,
  SettingKey,
  SettingKeyType,
  validateBuylistCrossDials,
  validateFeaturedCombination,
  validateIvaTransferPct,
} from './settings.constants';
// ⭐⭐ v1.74 (D56, §M10-IVA.9 / §4.55) — la ARITMÉTICA de la puerta del dial, PURA y sin infra. Vive
// aparte por el mismo motivo que la curva y la banda del FX: se asierta al centavo contra las cifras
// que `PROJECT §Q.4` publica **sin levantar nada**. ⛔ Y entra aquí como función, no como lectura:
// `getStripeFee()` sigue sin conocer `IVA_TRANSFER_PCT` (candado `IVA-7`).
import {
  IvaDials,
  IVA_TRANSFER_SAMPLE_PRICE_CENTS_DEFAULT,
  IvaTransferPreviewDTO,
  ivaTransferPreview,
  lockIvaTransferGate,
  validateAckSamplePriceCents,
} from './iva-transfer';
// v1.63 (§M2-F.1/§M2-F.5, §4.43c) — la regla del MODO de la FX. Se importa la función PURA de
// `common/` (no `FxService`, que depende de este servicio): I-FX2 e I-FX4 aplican a las DOS puertas
// que escriben `fx_manual_override_rate`, y ésta es una de las dos.
import {
  FxAuditState,
  FxRateMode,
  FxStateDTO,
  FxReadHandle,
  SettingRowReader,
  latestBanxicoFxRate,
  lockFxGate,
  projectFxState,
  resolveFxMode,
  toFxAuditState,
} from '../../common/fx-mode';

/** Cuánto de un valor se imprime en el inventario de arranque (un dial puede ser una tabla). */
const INVENTORY_VALUE_TRUNCATE = 160;
/** Contexto que se imprime ANTES de la primera diferencia, para que se lea con qué contrasta. */
const INVENTORY_DIFF_LEAD = 40;

/**
 * SettingsService — Lectura/escritura de los diales M10 (ConfigSetting).
 * Editables sin redeploy. Provee helpers tipados para el resto de módulos.
 */
@Injectable()
export class SettingsService implements OnModuleInit {
  private readonly logger = new Logger(SettingsService.name);

  constructor(private readonly prisma: PrismaService) {}

  /**
   * 💰 v1.113⟨portada⟩ (API_CONTRACT §DYN.5.3/.4) — quién quiere saber que se ESCRIBIERON claves (tras el commit). Lo usa el
   * precio del día: una clave de `PRICE_AFFECTING_SETTING_KEYS` dispara `dial_change`. Un oyente que falla ⛔ no tumba la
   * escritura (ya se confirmó): se loguea.
   */
  private readonly writeListeners: ((keys: readonly SettingKeyType[]) => void)[] = [];

  onKeysWritten(listener: (keys: readonly SettingKeyType[]) => void): void {
    this.writeListeners.push(listener);
  }

  /**
   * Avisa a los oyentes de que estas claves se escribieron (llamar DESPUÉS del commit). TODA puerta que escriba
   * `ConfigSetting` pasa por aquí: `update`, `setIvaTransferPct` y las puertas propias de pricing (curva, spreads del
   * sellado, modo FX). Candado: `test/dyn.listing-price-settings-doors.spec.ts`.
   */
  notifyKeysWritten(keys: readonly SettingKeyType[]): void {
    if (keys.length === 0) return;
    for (const l of this.writeListeners) {
      try {
        l(keys);
      } catch (e) {
        this.logger.error(`settings: un oyente de escritura falló (${keys.join(',')}): ${(e as Error).message}`);
      }
    }
  }

  /**
   * §11.0 (v1.50.3-a; **endurecido en v1.50.3-b**) — **INVENTARIO DE CONFIGURACIÓN al arrancar.** Una
   * línea con las claves cuyo valor vigente **difiere de su default de código**.
   *
   * ### ⚠️ Esto NO es observabilidad opcional: es un REQUISITO load-bearing
   * v1.50.3-b lo subió de «extra barato» a **requisito**. Devops verificó que la suite E2E **no puede**
   * usarse como detector de configuración: **escribe** (flip del dial global, un `POST
   * /admin/pricing/override` y un `updateMany` que envejece `capturedDate`) y exige fixtures
   * sintéticos, así que **nunca se apunta a producción**. Descartado el E2E, esta línea y el `GET` del
   * recurso son **los DOS ÚNICOS detectores del seed rancio** — ambos de **solo lectura**, y por eso
   * los únicos que corren contra prod.
   *
   * La regla general de la que sale, y que vale más allá de este caso: *un test que **fija** su propia
   * configuración para ser determinista deja, **por construcción**, de ser un detector de
   * configuración*. Eso es **correcto en el test** (una prueba de lógica debe correr con el dial en su
   * valor nominal); la conclusión no es debilitarlo, es **no confiarle una garantía que no da**.
   * **Configuración y lógica son dos aserciones distintas y exigen dos mecanismos distintos.**
   *
   * ### Por qué existe
   * `prisma/seed.ts` hace `upsert` con **`update: {}`**, y eso es **correcto**: impide que un deploy
   * pise el ajuste deliberado de un operador. El corolario —que nadie había escrito— es que **cambiar
   * un seed NO cambia ningún entorno ya sembrado**: ni prod, ni staging, ni la base de quien ya corrió
   * el seed una vez. Un entorno puede quedarse con el dial viejo **con el código nuevo desplegado y
   * todos los tests en verde**, que es la peor forma de no entregar un cambio.
   *
   * Esta línea convierte *«¿qué diales tiene REALMENTE este entorno?»* en un **grep**, en vez de una
   * consulta a la BD de producción. Es el artefacto barato que hace **verificable** el paso de
   * despliegue de §4.38(p) —y el DoD de release, que exige comprobar los diales del entorno destino en
   * vez de asumirlos.
   *
   * ### Por qué se emite SIEMPRE, incluso sin divergencias
   * Porque **una línea que solo aparece cuando hay problema es indistinguible de una línea que no se
   * emitió porque el código no corrió** — y entonces «no vi la alerta» pasaría por «está todo bien»,
   * que es **fallar abierto**. Con el «sin divergencias» explícito, la ausencia de la línea significa
   * una única cosa: **esto no se ejecutó**, y eso también es información. Por la misma razón, si la
   * lectura falla se emite un `warn` que dice que el inventario **no se pudo emitir**, en vez de
   * quedarse callado (que se leería como «sin divergencias»).
   *
   * ### Por qué es `log`/`info` y NO `warn`
   * Deliberado: **un dial ajustado a propósito es normal**, y alertar por cada uno es ruido que se
   * aprende a ignorar — con lo que el día que haya un `warn` de verdad, nadie lo va a leer. Esto es un
   * **inventario**, no una alarma. La **única** excepción sigue siendo `manualFreshnessDays === null`
   * (I8-bis, §4.38m), que sí es `warn` porque **desactiva un criterio de `PROJECT.md`** — y lo emite
   * `PricingService` al izar SU config, no aquí.
   *
   * ### Lo que este inventario NO hace
   * **No sobrescribe nada.** §11.0 punto 3: `ConfigSetting` guarda un **valor**, no su **procedencia**,
   * así que «sigue en el seed viejo» y «el operador lo eligió así» son **el mismo dato** — y los
   * valores viejos (3, 50, `null`) son elecciones de operador perfectamente plausibles. Adivinar sería
   * destruir en silencio justo lo que `update: {}` protege. La decisión de sobrescribir es del
   * operador, informada y clave por clave, por la vía normal de operación (el `PUT` de admin, que deja
   * `AuditLog` y valida). Esto solo **informa**.
   */
  async onModuleInit(): Promise<void> {
    await this.logConfigInventory();
  }

  /**
   * Emite el inventario de §11.0. **Nunca revienta el arranque**: un fallo aquí es de observabilidad,
   * no de negocio, y tumbar la app por no poder listar diales sería peor que el problema que resuelve.
   */
  async logConfigInventory(): Promise<void> {
    try {
      const rows = await this.prisma.configSetting.findMany();
      // v1.51 (M-46, §4.38r.1) — PRIMERO las RETIRADAS PRESENTES, y **antes** del `return` temprano de
      // «sin divergencias»: tras el colapso a un dial, producción queda justo en ese caso (ninguna
      // divergencia y las dos filas viejas ahí), que es exactamente el entorno donde callarlas sería
      // peor. Una clave retirada que aparece en la tabla sin rótulo es una TRAMPA DE DIAGNÓSTICO:
      // alguien lee `graded_estimate_ingest_enabled = off` y concluye que el ingest está apagado
      // MIENTRAS GASTA (lo que gobierna es `grading_hook_enabled`, y puede estar en `on`).
      this.logRetiredKeys(rows);
      const diffs: string[] = [];
      // v1.50.3-c (techlead): denominador = las claves COMPARABLES, no `rows.length`. La tabla puede
      // tener claves sin default de código (retiradas, o escritas fuera de banda) que el `continue` de
      // abajo salta; contarlas afirmaba «las N claves están en su default» sobre filas que ni siquiera
      // se miraron. En una línea cuyo único propósito es que se pueda confiar en ella, sobre-afirmar
      // es el peor defecto posible.
      let comparable = 0;
      for (const row of rows) {
        const key = row.key as SettingKeyType;
        // Claves sin default de código (retiradas o escritas fuera de banda) no se comparan: no hay
        // contra qué, y listarlas cada arranque sería el ruido que este formato evita.
        // (`hasOwnProperty.call` y no `Object.hasOwn` porque el target del build es anterior a ES2022;
        // mismo motivo que en `update()`. Propiedad PROPIA, nunca heredada del prototipo.)
        if (!Object.prototype.hasOwnProperty.call(SETTING_DEFAULTS, key)) continue;
        comparable += 1;
        const seed = SETTING_DEFAULTS[key];
        // ⚠️ Comparación CANÓNICA, no `JSON.stringify` directo. Postgres almacena `jsonb` y **reordena
        // las claves de los objetos**, así que `grading_cost_tiers` vuelve de la BD con el mismo
        // contenido y otro orden de claves: un `stringify` crudo lo declara «DIFERENTE» en CADA
        // arranque. Un inventario que grita cuando no pasa nada es ruido que se aprende a ignorar —
        // exactamente el modo de fallo que esta línea existe para no tener. (El orden de los ARRAYS sí
        // se respeta: en los escalones y en la curva es significativo.)
        const actualJson = canonicalJson(row.valueJson);
        const seedJson = canonicalJson(seed);
        if (actualJson === seedJson) continue;
        // Recorte ALREDEDOR de la primera diferencia (no por el principio): con `grading_cost_tiers`
        // —~420 chars contra un tope de 160— un recorte por el principio imprimía DOS PREFIJOS
        // IDÉNTICOS cuando la divergencia caía en un escalón tardío.
        const shown = truncatePairJson(actualJson, seedJson);
        diffs.push(`${row.key}=${shown.actual} (default ${shown.seed})${shown.note}`);
      }
      // Una clave AUSENTE en la tabla no se lista: resuelve al default, así que NO difiere.
      //
      // ⚠️ Se emite SIEMPRE, con «sin divergencias» EXPLÍCITO (§11.0 punto 5). Callar cuando todo está
      // bien convertiría la ausencia de la línea en ambigua —«no hay nada que reportar» vs. «esto no
      // corrió»— y eso falla ABIERTO.
      if (diffs.length === 0) {
        this.logger.log(
          `config inventory: SIN DIVERGENCIAS — las ${comparable} clave(s) COMPARABLES (de ` +
            `${rows.length} fila(s) en la tabla; el resto no tiene default de código contra el que ` +
            'contrastar) están en su ' +
            'default de código. (§11.0: un seed es una condición inicial y los cambios de seed NO ' +
            'llegan solos a un entorno ya sembrado; esta línea es —junto al GET del recurso— uno de ' +
            'los dos detectores del seed rancio, así que se emite siempre, también cuando no hay nada.)',
        );
        return;
      }
      this.logger.log(
        `config inventory: ${diffs.length} de ${comparable} clave(s) comparables DIFIEREN de su ` +
          `default de ` +
          `código → ${diffs.sort().join('; ')}. (§11.0: es un INVENTARIO, no una alarma — un dial ` +
          'ajustado a propósito es normal. Si alguno debía haberse actualizado con el deploy, se ' +
          'aplica por PUT de admin —auditado y validado—, NUNCA por UPDATE directo a la BD.)',
      );
    } catch (e) {
      // Se dice EN VOZ ALTA que el inventario NO se pudo emitir. El silencio aquí se leería como «sin
      // divergencias», que es exactamente la confusión que §11.0 punto 5 prohíbe.
      this.logger.warn(
        `config inventory: NO SE PUDO EMITIR el inventario de arranque (§11.0): ` +
          `${(e as Error).message}. Este entorno queda SIN uno de sus dos detectores del seed rancio ` +
          '(el otro es GET /admin/pricing/graded-estimates). El arranque CONTINÚA.',
      );
    }
  }

  /**
   * v1.51 (M-46, §4.38r.1) — lista las claves **RETIRADAS que siguen en la tabla**, con su valor, bajo
   * un rótulo que dice que **no se leen**.
   *
   * Las filas no se borran a propósito (§11.0 punto 4: borrar config para lograr cero efecto es
   * escribir en producción sin motivo; y son lo que mantiene fail-closed al código viejo si hay
   * rollback). El precio de dejarlas es que **mienten a quien lea la tabla a pelo**, y esta línea es
   * el pago de ese precio.
   *
   * `log` y no `warn`: que estén ahí es lo NORMAL después del pase, y una alarma que suena siempre se
   * aprende a ignorar. Si no hay ninguna —entorno nuevo, sembrado ya sin ellas— no se emite nada.
   */
  private logRetiredKeys(rows: { key: string; valueJson: unknown }[]): void {
    const present = rows
      .filter((r) => (RETIRED_SETTING_KEYS as readonly string[]).includes(r.key))
      .sort((a, b) => a.key.localeCompare(b.key));
    if (present.length === 0) return;
    const shown = present.map((r) => `${r.key}=${canonicalJson(r.valueJson)}`).join('; ');
    this.logger.log(
      `config inventory: ${present.length} clave(s) RETIRADAS presentes en la base (INERTES, NO SE ` +
        `LEEN) → ${shown}. (§4.38r.1: las retiró M-46 y NO se borran —mantienen fail-closed al ` +
        'código viejo si hay rollback—, pero su valor NO gobierna nada: el gancho de grading, ' +
        'exhibición Y obtención, lo gobierna `grading_hook_enabled`. NO concluyas de estas filas que ' +
        'el ingest está apagado.)',
    );
  }

  /** Lee un dial; si no existe fila, devuelve el default. */
  /**
   * ⚠️ **v1.63.2 (S-FX-1) — el segundo parámetro es el HANDLE de lectura.** Por defecto, el cliente
   * normal. Cuando quien llama está **dentro de la transacción que tomó `lockFxGate`**, pasa el `tx`:
   * validar el estado del dinero contra una lectura hecha por otra conexión **es validar el estado de
   * antes del candado**, que es el defecto entero de S-FX-1.
   */
  async get<T = unknown>(key: SettingKeyType, db: SettingRowReader = this.prisma): Promise<T> {
    const row = await db.configSetting.findUnique({ where: { key } });
    if (row) return row.valueJson as T;
    return SETTING_DEFAULTS[key] as T;
  }

  async getNumber(key: SettingKeyType, db: SettingRowReader = this.prisma): Promise<number> {
    return Number(await this.get<number>(key, db));
  }

  async getString(key: SettingKeyType): Promise<string> {
    return String(await this.get<string>(key));
  }

  /**
   * v1.44 (R1, §4.35d) — Lee VARIOS diales en **UNA** query y devuelve un `Map` que contiene
   * **SOLO las filas EXISTENTES**: una clave AUSENTE simplemente no aparece en el `Map`.
   *
   * Es lo que `get()`/`getRaw()` **no** pueden dar: ambos hacen fallback a `SETTING_DEFAULTS`, así que
   * un lector no distingue «la fila no existe» de «la fila existe con el valor del seed». Esa distinción
   * es obligatoria para cualquier dial FAIL-CLOSED que, por doctrina money-safe, **no puede tener default
   * de código** (hoy: `grading_cost_tiers`, ARCHITECTURE §4.35d).
   *
   * Efecto secundario deseado: N claves ⇒ 1 query (en vez de N `findUnique`), que es como se ha izado
   * la config del gancho por request.
   */
  async getRawMany(
    keys: readonly SettingKeyType[],
    /** PEN-DYN-2: dentro de una transacción, la lectura va por su `tx` (después del candado). */
    db: Pick<Prisma.TransactionClient, 'configSetting'> = this.prisma,
  ): Promise<Map<SettingKeyType, unknown>> {
    if (keys.length === 0) return new Map();
    const rows = await db.configSetting.findMany({
      where: { key: { in: [...new Set(keys)] } },
    });
    return new Map(rows.map((r) => [r.key as SettingKeyType, r.valueJson as unknown]));
  }

  // ────────────────────────────────────────────────────────────────────────────────────────────
  // ⭐⭐ LA PUERTA ÚNICA DEL DIAL DE TRASLACIÓN DEL IVA (§M10-IVA.1/.2/.9, §4.55, criterio 213)
  // ────────────────────────────────────────────────────────────────────────────────────────────

  /**
   * Lee el dial de traslación. ⛔ **No pasa por `SETTING_DTO_MAP`** —la clave sigue fuera del mapa a
   * propósito (`IVA-8(b)`)— sino por la fila a pelo, exactamente como `getStripeFee()` lee `iva_pct`.
   * **Son dos filas `ConfigSetting` independientes y ninguna deriva de la otra** (`IVA-7`).
   */
  async getIvaTransferPct(db: SettingRowReader = this.prisma): Promise<number> {
    return this.getNumber(SettingKey.IVA_TRANSFER_PCT, db);
  }

  /**
   * ⭐⭐ **LOS DOS DIALES QUE DERIVAN `P`, LEÍDOS JUNTOS Y UNA SOLA VEZ POR PETICIÓN**
   * (`ARCHITECTURE §4.44.b/.c`, `API_CONTRACT §M10-IVA.3`).
   *
   * `P = round(L × (1 + t·r))` necesita **la TASA `r`** (`iva_pct`) y **la fracción trasladada `t`**
   * (`iva_transfer_pct`). Se leen **por el mismo camino y en el mismo instante** para que el catálogo
   * y el checkout no puedan derivar dos precios distintos por haber leído el dial en dos momentos.
   *
   * ⛔⛔ **Esto NO acopla `iva_pct` con `iva_transfer_pct`: siguen siendo dos filas independientes y
   * ninguna deriva de la otra** (`IVA-7`). Leerlas juntas ⛔ no es derivar una de la otra. Y
   * `getStripeFee()` **sigue sin contener una sola referencia a `IVA_TRANSFER_PCT`**: si el dial de
   * traslación entrara en el cálculo de la comisión, **mover un precio movería una comisión**.
   */
  async getIvaDials(db: Pick<Prisma.TransactionClient, 'configSetting'> = this.prisma): Promise<IvaDials> {
    // ⭐ **UNA query, no dos.** Este camino es **caliente**: lo recorre cada carga del catálogo y
    // cada cotización. `getRawMany` trae las dos filas en un `findMany`; el fallback a
    // `SETTING_DEFAULTS` es el mismo que hace `get()`, escrito aquí porque `getRawMany` —a propósito—
    // distingue «la fila no existe» de «existe con el valor del seed».
    const filas = await this.getRawMany([SettingKey.IVA_TRANSFER_PCT, SettingKey.IVA_PCT, SettingKey.STRIPE_FEE_PCT], db);
    const leer = (k: SettingKeyType) =>
      Number(filas.has(k) ? filas.get(k) : SETTING_DEFAULTS[k]);
    return {
      ivaTransferPct: leer(SettingKey.IVA_TRANSFER_PCT),
      ivaRatePct: leer(SettingKey.IVA_PCT),
      // §D9: la comisión de plataforma va DENTRO de `P` (`saleDisplayCentsOf`). Se lee junto con los otros dos para que una
      // misma petición derive todos sus precios con el mismo instante del dial. ⛔ El dial de traslación NO entra aquí (IVA-7).
      stripeFeePct: leer(SettingKey.STRIPE_FEE_PCT),
    };
  }

  /**
   * ⭐ **El preview: lo que costaría mover el dial, EN PESOS, calculado POR EL SERVIDOR.**
   *
   * *Si el frontend computara el delta, el acuse probaría que el front sabe multiplicar, **no que el
   * dueño vio el costo real**.* (`ARCHITECTURE §4.44.i`, criterio 188.)
   *
   * ⚠️ **Qué se lee con `db` y qué no, y por qué importa.** `iva_pct` (la TASA) y el dial vigente se
   * leen **con el handle que se pase** —dentro de la puerta, el `tx`—, porque los dos entran en el
   * `netDeltaPerUnitCents` que el acuse confirma. Los diales de **Stripe** se leen fuera: solo
   * alimentan `totalChargedCents`, que es **informativo**, y ⛔ no participan en el delta. *Un acuse
   * que caducara por un cambio de comisión enseñaría a reintentar sin leer.*
   */
  async previewIvaTransfer(
    proposedPct: number,
    samplePriceCents: number = IVA_TRANSFER_SAMPLE_PRICE_CENTS_DEFAULT,
    db: SettingRowReader = this.prisma,
  ): Promise<IvaTransferPreviewDTO> {
    const [currentPct, ivaRatePct, stripeFeePct] = await Promise.all([
      this.getIvaTransferPct(db),
      this.getNumber(SettingKey.IVA_PCT, db),
      this.getNumber(SettingKey.STRIPE_FEE_PCT, db),
    ]);
    return ivaTransferPreview({ currentPct, proposedPct, ivaRatePct, samplePriceCents, stripeFeePct });
  }

  /**
   * ⭐⭐ **La ESCRITURA del dial: la única, con acuse, transaccional y auditada.**
   *
   * El orden **es** la regla, y es el de `S-FX-1`: **candado → releer → validar el acuse → escribir →
   * auditar dentro de la misma transacción**. Con la lectura fuera del candado, dos `PUT`
   * concurrentes ven ambos el mismo vigente, los dos acuses cuadran, y el segundo commitea un valor
   * cuyo costo en pesos **nunca se le mostró a nadie**.
   *
   * **Los CUATRO rechazos, y los cuatro ⛔ SIN ESCRIBIR** (§M10-IVA.2, candados `IVA-8(c)/(d)`,
   * `IVA-14`):
   *  - `422 VALIDATION_ERROR` — no entero o fuera de `[0,100]`; el `message` nombra los dos extremos.
   *  - ⭐⭐ `422 VALIDATION_ERROR` — `acknowledgement.samplePriceCents` **distinto del `L` canónico**
   *    `10_000` (`D-ACUSE-1`, `REL-A`). Se rechaza **ANTES de comparar el delta**, y de hecho antes
   *    de entrar a la transacción: ni siquiera se toma el candado.
   *  - `422 IVA_TRANSFER_ACK_REQUIRED` — **el valor CAMBIA** y falta el acuse (o uno de sus campos).
   *  - `409 IVA_TRANSFER_ACK_STALE` — el delta confirmado no es el que el servidor recalcula.
   *    `details: { expectedNetDeltaCents }`.
   *
   * ⭐⭐ **`D-ACUSE-1` — sobre qué se calcula el delta que el acuse confirma.** Sobre el `L`
   * **canónico**, que fija el servidor; ⛔ **nunca** sobre el `samplePriceCents` del cuerpo. El
   * pentester movió el dial `100 → 50` firmando `{ samplePriceCents: 1, previewedNetDeltaCents: 0 }`:
   * con un `L` diminuto el delta **redondea a 0**, el acuse cuadraba, y el dial se movía habiendo
   * «mostrado» **MX$0.00** cuando el costo real a MX$100 es **−690 centavos/unidad (~7 %)**.
   *
   * **Idempotencia:** un `PUT` con el valor vigente ⛔ **no pide acuse y no escribe** — no hay margen
   * que ceder, así que no hay nada que acusar ni nada que auditar. *Una entrada de bitácora que dice
   * «cambió de 100 a 100» es ruido que compite con las que sí importan.*
   */
  async setIvaTransferPct(
    input: { ivaTransferPct: unknown; acknowledgement?: unknown },
    actorUserId?: string,
    auditWithin?: (
      tx: Prisma.TransactionClient,
      change: { before: number; after: number },
    ) => Promise<void>,
  ): Promise<{ ivaTransferPct: number; preview: IvaTransferPreviewDTO }> {
    // (1) La forma del valor, ANTES de tocar nada. Mismo validador exacto que usaría el `PUT`
    // genérico si la clave estuviera en el mapa — no hay una segunda regla para la misma columna.
    const msg = validateIvaTransferPct(input.ivaTransferPct);
    if (msg) {
      throw BusinessException.validation('VALIDATION_ERROR', `ivaTransferPct ${msg}`, {
        field: 'ivaTransferPct',
      });
    }
    const proposedPct = input.ivaTransferPct as number;

    // (2) La forma del ACUSE, también antes del candado: un acuse mal formado es `422` y no `409`.
    // ⚠️ `ack` puede ser `undefined` legítimamente (caso idempotente); lo que ⛔ no puede es venir
    // con basura dentro y colarse hasta la comparación como `NaN`, que cuadraría con nada y
    // produciría un `409` que miente sobre la causa.
    const ack = this.parseIvaTransferAck(input.acknowledgement);

    return this.prisma.$transaction(async (tx) => {
      // (3) LA PUERTA. Se toma ANTES de leer el vigente: leer fuera es validar el estado de antes
      // del candado, que es el defecto entero de `S-FX-1`.
      await lockIvaTransferGate(tx);

      const currentPct = await this.getIvaTransferPct(tx);
      const ivaRatePct = await this.getNumber(SettingKey.IVA_PCT, tx);
      // ⭐⭐ `D-ACUSE-1` (`ARCHITECTURE §4.56.1`, `REL-A`): **el `L` lo fija EL SERVIDOR**, y por eso
      // aquí se lee la CONSTANTE y ⛔ no `ack.samplePriceCents`. No es una redundancia con el `422`
      // de `validateAckSamplePriceCents` —que ya garantiza que son el mismo número—: es **la
      // dirección del dato**. *Un acuse cuyo efecto confirmado depende de un argumento que viaja en
      // la misma petición que lo confirma no es un control, es una casilla.* El campo del cuerpo
      // sobrevive para dejar constancia auditada de sobre qué `L` se firmó, ⛔ no para decidirlo.
      const samplePriceCents = IVA_TRANSFER_SAMPLE_PRICE_CENTS_DEFAULT;
      const stripeFeePct = await this.getNumber(SettingKey.STRIPE_FEE_PCT, tx);
      const preview = ivaTransferPreview({
        currentPct,
        proposedPct,
        ivaRatePct,
        samplePriceCents,
        stripeFeePct,
      });

      // (4) Idempotente: el valor no se mueve ⇒ ni acuse, ni escritura, ni bitácora.
      if (proposedPct === currentPct) return { ivaTransferPct: currentPct, preview };

      // (5) El acuse es OBLIGATORIO en cuanto el valor cambia. ⛔ La fila NO se escribe.
      if (!ack) {
        throw BusinessException.validation(
          'IVA_TRANSFER_ACK_REQUIRED',
          'changing ivaTransferPct requires `acknowledgement: { samplePriceCents, ' +
            'previewedNetDeltaCents }` — the peso cost of the margin being given up must have been ' +
            'shown before saving (PROJECT criterio 188)',
          { field: 'acknowledgement' },
        );
      }

      // (6) Y tiene que ser EL delta de ESTE movimiento, recalculado aquí dentro.
      if (ack.previewedNetDeltaCents !== preview.netDeltaPerUnitCents) {
        throw BusinessException.conflict(
          'IVA_TRANSFER_ACK_STALE',
          `acknowledged net delta ${ack.previewedNetDeltaCents} does not match the server's ` +
            `recomputation for samplePriceCents=${samplePriceCents} and ivaTransferPct=` +
            `${proposedPct} (current is ${currentPct})`,
          { expectedNetDeltaCents: preview.netDeltaPerUnitCents },
        );
      }

      await tx.configSetting.upsert({
        where: { key: SettingKey.IVA_TRANSFER_PCT },
        create: {
          key: SettingKey.IVA_TRANSFER_PCT,
          valueJson: proposedPct as unknown as object,
          updatedBy: actorUserId,
        },
        update: { valueJson: proposedPct as unknown as object, updatedBy: actorUserId },
      });

      // Dentro del alcance del fallo: si la bitácora revienta, el dial revierte. Es imposible que
      // exista uno sin el otro, en cualquier orden de fallo (misma doctrina que `update()`).
      if (auditWithin) await auditWithin(tx, { before: currentPct, after: proposedPct });

      return { ivaTransferPct: proposedPct, preview, changed: true as const };
    }).then((r) => {
      // 💰 §DYN.5.3: el dial de traslación mueve `P` ⇒ `dial_change` (solo si de verdad cambió y ya se confirmó).
      if ('changed' in r) this.notifyKeysWritten([SettingKey.IVA_TRANSFER_PCT]);
      return { ivaTransferPct: r.ivaTransferPct, preview: r.preview };
    });
  }

  /**
   * Normaliza el `acknowledgement` del body. `undefined`/ausente ⇒ `null` (lo interpreta el caller:
   * es obligatorio solo si el valor cambia). Cualquier otra malformación ⇒ `422 VALIDATION_ERROR`.
   *
   * ⚠️ **Dónde corre esto, y es la mitad que `REL-A` hace obligatoria:** el caller lo invoca **antes
   * de abrir la transacción**, así que el `422` de `samplePriceCents` llega **antes de tomar el
   * candado, antes de releer el dial y antes de comparar el delta**. Un rechazo que ocurriera
   * después de la comparación sería indistinguible de un `409` para quien lo lee, y —peor— habría
   * corrido la aritmética con el `L` que eligió el llamante.
   *
   * ⚠️ **`previewedNetDeltaCents` se exige ENTERO y puede ser NEGATIVO** —de hecho, bajar el dial
   * **siempre** da negativo: es margen cedido—. Un `-690.0` es entero en JS y se acepta; un `-690.5`
   * no, porque el servidor jamás produce medio centavo y aceptarlo abriría una comparación que
   * nunca cuadra por un motivo que no se ve.
   */
  private parseIvaTransferAck(
    raw: unknown,
  ): { samplePriceCents: number; previewedNetDeltaCents: number } | null {
    if (raw === undefined || raw === null) return null;
    if (typeof raw !== 'object' || Array.isArray(raw)) {
      throw BusinessException.validation(
        'VALIDATION_ERROR',
        'acknowledgement must be an object { samplePriceCents, previewedNetDeltaCents }',
        { field: 'acknowledgement' },
      );
    }
    const obj = raw as Record<string, unknown>;
    // ⚠️ Un acuse a medias (`{ samplePriceCents }` sin delta) NO es un acuse: el contrato lo manda
    // al MISMO `422 IVA_TRANSFER_ACK_REQUIRED` que la ausencia total («falta `acknowledgement` o
    // alguno de sus dos campos»), así que se trata como ausente y lo decide el caller.
    if (obj.samplePriceCents === undefined || obj.previewedNetDeltaCents === undefined) return null;

    const sampleMsg = validateAckSamplePriceCents(obj.samplePriceCents);
    if (sampleMsg) {
      throw BusinessException.validation(
        'VALIDATION_ERROR',
        `acknowledgement.samplePriceCents ${sampleMsg}`,
        { field: 'acknowledgement.samplePriceCents' },
      );
    }
    if (
      typeof obj.previewedNetDeltaCents !== 'number' ||
      !Number.isInteger(obj.previewedNetDeltaCents)
    ) {
      throw BusinessException.validation(
        'VALIDATION_ERROR',
        'acknowledgement.previewedNetDeltaCents must be an integer number of cents (negative means ' +
          'margin given up)',
        { field: 'acknowledgement.previewedNetDeltaCents' },
      );
    }
    return {
      samplePriceCents: obj.samplePriceCents as number,
      previewedNetDeltaCents: obj.previewedNetDeltaCents,
    };
  }

  /** Devuelve todos los diales como el DTO camelCase del contrato (API_CONTRACT §M10). */
  async getAllDto(): Promise<Record<string, unknown>> {
    const dto: Record<string, unknown> = {};
    for (const [dtoKey, settingKey] of Object.entries(SETTING_DTO_MAP)) {
      dto[dtoKey] = await this.get(settingKey);
    }
    return dto;
  }

  /**
   * 🔒 D2g (§M4-SHIP.19.30.2 (1)) — la validación POR CLAVE de `update` (lista blanca + validador de cada dial), sin tocar la
   * base. Es el MISMO cuerpo que usa `update` (extraído, no copiado): el controlador la corre ANTES de la comprobación de los
   * diales del dueño, para que un cuerpo inválido siga siendo `422` para cualquiera. Lanza `422 VALIDATION_ERROR` igual que antes.
   */
  validatePayload(dtoPartial: Record<string, unknown>): { dtoKey: string; settingKey: SettingKeyType; value: unknown }[] {
    const errors: Record<string, string> = Object.create(null) as Record<string, string>;
    const validated: { dtoKey: string; settingKey: SettingKeyType; value: unknown }[] = [];

    for (const [dtoKey, value] of Object.entries(dtoPartial)) {
      // ⚠️ Propiedad PROPIA y NO `SETTING_DTO_MAP[dtoKey]`: con `__proto__`, `constructor` o
      // `toString` el acceso indexado devuelve un heredado TRUTHY y la clave desconocida se colaba
      // hasta el `upsert`. (`hasOwnProperty.call` y no `Object.hasOwn` porque el target del build es
      // ES2021; son equivalentes y esto no obliga a mover la configuración de compilación.)
      if (!Object.prototype.hasOwnProperty.call(SETTING_DTO_MAP, dtoKey)) {
        errors[dtoKey] = 'unknown setting key';
        continue;
      }
      const settingKey = SETTING_DTO_MAP[dtoKey];
      // Defensa en profundidad: aunque `hasOwn` ya lo garantiza, el valor tiene que ser una clave
      // string real antes de tocar la BD (un `upsert` con clave no-string es un 500, no un 422).
      if (typeof settingKey !== 'string') {
        errors[dtoKey] = 'unknown setting key';
        continue;
      }
      const validate = SETTING_VALIDATORS[settingKey];
      const msg = validate ? validate(value) : null;
      if (msg) {
        errors[dtoKey] = msg;
        continue;
      }
      validated.push({ dtoKey, settingKey, value });
    }

    if (Object.keys(errors).length > 0) {
      // `{ ...errors }` para que el serializador reciba un objeto normal (el de prototipo nulo es
      // para ACUMULAR con claves hostiles, no necesariamente para viajar).
      throw BusinessException.validation('VALIDATION_ERROR', 'Invalid settings payload', {
        errors: { ...errors },
      });
    }

    return validated;
  }

  /**
   * Actualiza uno o varios diales (upsert). Devuelve los cambios aplicados.
   * Fix correctness #2: valida CADA dial por tipo+rango antes de persistir y RECHAZA
   * keys desconocidas con 422 (antes se ignoraban en silencio). La validación es
   * "todo o nada": si algún valor es inválido, no se escribe ninguno.
   *
   * ### v2.1.6 (P48-B1, fase de seguridad) — tres agujeros en un endpoint que gobierna dinero
   *
   * Este endpoint gobierna **IVA, comisiones, topes AML y el umbral de INE**. Tenía:
   *
   * 1. **Lista blanca esquivable por la CADENA DE PROTOTIPOS.** `SETTING_DTO_MAP[dtoKey]` con
   *    `dtoKey = '__proto__'` / `'constructor'` / `'toString'` devuelve algo **truthy** heredado de
   *    `Object.prototype`, así que pasaba el `if (!settingKey)` y llegaba al `upsert` con una clave
   *    **no-string** ⇒ 500. Se cierra con `Object.hasOwn` (propiedad PROPIA, no heredada).
   * 2. **El «todo o nada» que promete este comentario era FALSO en la escritura.** La validación sí
   *    era atómica, pero los `upsert` corrían **sin transacción**: cualquier fallo a mitad —no solo
   *    el de `__proto__`— dejaba unos diales escritos y otros no. Ahora van en `$transaction`.
   * 3. **La bitácora se perdía justo donde más importa.** El controller auditaba **después** de que
   *    `update()` retornara, así que una excepción **saltaba el `audit.log`**: el dial que sí se
   *    persistió no dejaba entrada. Ahora la fila de auditoría se escribe **DENTRO de la misma
   *    transacción** que los cambios, así que efecto y bitácora **commitean o revierten juntos** —
   *    es imposible que exista uno sin el otro, en cualquier orden de fallo.
   */
  async update(
    dtoPartial: Record<string, unknown>,
    actorUserId?: string,
    // v2.1.6 (P48-B1): la auditoría entra a la MISMA transacción. Se pasa como callback para no
    // acoplar `SettingsService` a `AuditService` (el módulo de settings no lo importa hoy).
    //
    // v1.63 (§M2-F.4): el callback recibe un TERCER argumento con el pin del modo de la FX cuando
    // esta escritura lo materializó o lo cambió, para que el llamante emita ADEMÁS la entrada
    // `fx.mode.change` DENTRO de esta misma transacción. Los callers de 2 argumentos siguen valiendo.
    auditWithin?: (
      tx: Prisma.TransactionClient,
      applied: Record<string, unknown>,
      extra: SettingsUpdateExtra,
    ) => Promise<void>,
  ): Promise<Record<string, unknown>> {
    // ⚠️ `Object.create(null)` y NO `{}`. El acumulador de errores se indexa con claves CONTROLADAS
    // POR EL ATACANTE, y sobre un objeto normal `errors['__proto__'] = 'unknown setting key'` **no
    // crea propiedad**: es el setter de `[[Prototype]]`, que con un string es un no-op silencioso.
    // Resultado: el error se PERDÍA, `Object.keys(errors).length` seguía en 0 y la petición
    // continuaba como si fuera válida. Es la MISMA clase de agujero que la lista blanca, un nivel más
    // abajo — y por eso las dos puntas se cierran juntas.
    const validated = this.validatePayload(dtoPartial);

    // Las reglas CRUZADAS (buylist §4.39l, Destacadas §DYN.3) se evalúan DENTRO de la transacción, bajo candado y releyendo
    // por `tx` (PEN-DYN-2): fuera, dos `PUT` simultáneos válidos cada uno leían el estado de antes y commiteaban juntos un
    // estado que rompe la regla (medido por el pentester 3/10 y 1/10; forzado en `settings-cross-rules-race.e2e-spec.ts`).
    const tocaReglaCruzada = validated.some((v) => (CROSS_RULE_KEYS as readonly SettingKeyType[]).includes(v.settingKey));

    // ⚠️ **v1.63.2 · S-FX-1 — el pin y su precondición se movieron DENTRO de la transacción.**
    // Estaban fuera «a propósito» (para no escribir nada si la precondición falla), y esa razón
    // **sigue siendo cierta pero ya se cumple sola**: lanzar dentro revierte. Lo que la versión
    // anterior no podía cumplir es lo otro: la comprobación de I-FX4 se evaluaba sobre una lectura
    // hecha **antes** de la transacción, y la otra puerta (`PUT /admin/fx/mode`) escribe **otra
    // fila**, así que las dos commiteaban y quedaba «manual sin número» ⇒ **fallback duro de 18**.
    // ⭐⭐ **v1.63.3 · R2 (techlead) — EL COLCHÓN ES LA CUARTA PUERTA DEL FX, y hasta aquí no lo era.**
    //
    // `tocaElFx` solo miraba `FX_MANUAL_OVERRIDE_RATE`, así que un `PUT` que **solo** mueve el colchón
    // **no tomaba el candado**. Y el colchón no es un dial cualquiera: el precio convertido es
    // **`tasa × (1 + colchón)`** — `FxAuditState` lleva `bufferPct` justamente porque *sin el colchón
    // la entrada no permite reconstruir el precio de aquel día*, que es la única pregunta que se le va
    // a hacer a ese registro.
    //
    // ⇒ Con la puerta abierta, un `PUT /admin/fx/mode` concurrente commitea en esa ventana y la
    // entrada `fx.override` queda afirmando un `mode`/`effectiveRate`/`source` **que nunca
    // coexistieron con ese colchón**. Es `S-FX-1` en miniatura, por la cuarta puerta, y **en la única
    // ruta donde el código prometía por escrito que no podía pasar**.
    // *Un comentario que afirma «aquí no puede pasar nada» es peor que el hueco: detiene al siguiente
    // que mire.* Por eso se cierra la ruta en vez de corregir la frase.
    const tocaElFx = validated.some(
      (v) =>
        v.settingKey === SettingKey.FX_MANUAL_OVERRIDE_RATE || v.settingKey === SettingKey.FX_BUFFER_PCT,
    );

    // TODO O NADA DE VERDAD: los upserts y la bitácora, en una sola transacción.
    let fxModePinned = false;
    const appliedResult = await this.prisma.$transaction(async (tx) => {
      // ⭐⭐ La puerta única del FX. Se toma **solo** cuando este `PUT` toca el valor del tipo de
      // cambio: los otros veinte diales no comparten invariante con nadie y no tienen por qué
      // serializarse entre sí.
      if (tocaElFx) await lockFxGate(tx);

      // ⭐⭐ Y **se lee DESPUÉS del candado, por el mismo `tx`**: es la mitad que hace que el candado
      // sirva. Con la lectura fuera, la transacción que espera su turno entra y escribe el estado
      // que vio antes de esperar — el mismo estado imposible, veinte milisegundos más tarde.
      const fxPin = await this.prepareFxModePin(validated, tx);

      // PEN-DYN-2 — candado de los diales con regla cruzada y relectura por el MISMO `tx` (mismo patrón que la puerta del FX:
      // candado → releer → validar → escribir). El perdedor espera, relee lo que escribió el otro y sale con `422`.
      if (tocaReglaCruzada) {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(${SETTINGS_CROSS_RULES_LOCK_KEY})`;
        // v1.51 (M-46, §4.39l / criterio 127) — VALIDACIÓN CRUZADA BLOQUEANTE ENTRE TRES DIALES.
        await this.assertBuylistCrossDials(validated, tx);
        // v1.113⟨portada⟩ (§DYN.3) — las dos reglas de Destacadas, sobre el valor RESULTANTE del `PUT` parcial.
        await this.assertFeaturedCombination(validated, tx);
        // §D9 8.4 (i) — comisión × (1+IVA) ≤ 0.25, al guardar `stripe_fee_pct` O `iva_pct`.
        await this.assertStripeFeeCombination(validated, tx);
        // §SEGURO-DIN §3 — `shipping_insurance_cap_cents ≥ shipping_insurance_floor_cents` sobre el valor resultante.
        await this.assertInsuranceFloorCap(validated, tx);
      }

      // ⭐ El pin va DENTRO de la misma transacción que el valor: es imposible que quede el número
      // nuevo sin su modo materializado (que es, exactamente, el estado en el que la resolución
      // legacy volvería a inferir `manual` del valor).
      if (fxPin?.materialized) {
        fxModePinned = true;
        await tx.configSetting.upsert({
          where: { key: SettingKey.FX_RATE_MODE },
          create: {
            key: SettingKey.FX_RATE_MODE,
            valueJson: fxPin.pinnedMode as unknown as object,
            updatedBy: actorUserId,
          },
          update: { valueJson: fxPin.pinnedMode as unknown as object, updatedBy: actorUserId },
        });
      }
      // §BUYLIST-PERSONA M3: un `PUT` con el MISMO valor vigente no escribe, no audita y no dispara `dial_change`. El valor vigente se
      // lee por el MISMO `tx` (tras el candado); una clave sin fila se escribe (materializa el valor).
      const currentRows = await tx.configSetting.findMany({
        where: { key: { in: validated.map((v) => v.settingKey) } },
        select: { key: true, valueJson: true },
      });
      const currentByKey = new Map(currentRows.map((r) => [r.key as string, r.valueJson]));
      const applied: Record<string, unknown> = {};
      const changedKeys: SettingKeyType[] = [];
      for (const { dtoKey, settingKey, value } of validated) {
        // Sin fila ⇒ se escribe (materializa el valor); con fila y valor idéntico ⇒ nada.
        if (currentByKey.has(settingKey) && isDeepStrictEqual(currentByKey.get(settingKey), value)) continue;
        await tx.configSetting.upsert({
          where: { key: settingKey },
          create: { key: settingKey, valueJson: value as object, updatedBy: actorUserId },
          update: { valueJson: value as object, updatedBy: actorUserId },
        });
        applied[dtoKey] = value;
        changedKeys.push(settingKey);
      }
      // §PRECIO-EVIDENCIA: el DUEÑO (con actor) guardó un modo DISTINTO del vigente ⇒ el interruptor es suyo y la autopromoción no vuelve a tocarlo.
      // Guardar el mismo valor no cuenta; la promoción que hace el job (sin actor) no marca.
      if (actorUserId != null && changedKeys.includes(SettingKey.PRICE_EVIDENCE_MODE)) {
        const before = currentByKey.has(SettingKey.PRICE_EVIDENCE_MODE) ? currentByKey.get(SettingKey.PRICE_EVIDENCE_MODE) : SETTING_DEFAULTS[SettingKey.PRICE_EVIDENCE_MODE];
        const next = applied['priceEvidenceMode'];
        if (!isDeepStrictEqual(before, next)) {
          await tx.configSetting.upsert({
            where: { key: SettingKey.PRICE_EVIDENCE_OWNER_SET },
            create: { key: SettingKey.PRICE_EVIDENCE_OWNER_SET, valueJson: true as unknown as object, updatedBy: actorUserId },
            update: { valueJson: true as unknown as object, updatedBy: actorUserId },
          });
        }
      }
      // Dentro del alcance del fallo: si esto revienta, los diales revierten; si un dial revienta,
      // no queda bitácora de un cambio que no ocurrió.
      if (auditWithin && (changedKeys.length > 0 || fxPin?.materialized)) await auditWithin(tx, applied, { fxPin: fxPin ?? undefined });
      return { applied, changedKeys };
    });
    const applied = appliedResult.applied;
    // 💰 v1.113⟨portada⟩ (§DYN.5.3): ya confirmado ⇒ los oyentes (precio del día: `dial_change` si alguna mueve `P`).
    this.notifyKeysWritten([
      ...appliedResult.changedKeys,
      ...(fxModePinned ? [SettingKey.FX_RATE_MODE] : []),
    ]);
    return applied;
  }

  /**
   * ⭐⭐ **I-FX2 — el «pin del statu quo», y el ORDEN ES LA REGLA** (§M2-F.1, ARCHITECTURE §4.43c).
   *
   * Toda escritura de `fx_manual_override_rate` **materializa** `fx_rate_mode` con el modo resuelto
   * **ANTES** de aplicar esa escritura. Aplica a las DOS puertas (hecho F5) porque las dos pasan por
   * `update()`: `PUT /admin/settings` directamente y `PUT /admin/fx` vía `FxService.setManual`.
   *
   * ### ⚠️ Por qué «antes» no es un detalle de implementación
   * Resolver **después** de escribir el valor hace que la resolución legacy conteste `manual`
   * —porque el número **ya está**— y el pin escriba `"manual"`: **exactamente el defecto que I-FX2
   * cierra**. El camino es real, no teórico: entorno en `"legacy"` **y sin tasa manual** (el estado
   * de producción tras el deploy en cualquier entorno que nunca fijó override) ⇒ el **primer**
   * `PUT /admin/fx { rate: 25 }` pondría el 25 a regir y **repreciaría el catálogo al instante**
   * (la conversión USD→MXN es VIVA, hecho F3). Candado: **FX-2(a)**.
   *
   * ### I-FX4, mitad «borrar el número»
   * `fxManualOverrideRate: null` con el modo RESUELTO en `manual` ⇒ `422 FX_MANUAL_RATE_REQUIRED`,
   * **sin escritura parcial**. *«Manual sin número» es el único estado que reintroduciría el fallback
   * duro de 18 por la puerta de atrás.*
   * ⚠️ **v1.63.2 (S-FX-1): esto se evalúa DENTRO de la transacción y DESPUÉS de `lockFxGate`.** Antes
   * corría fuera, sobre una lectura previa, y la otra puerta podía invalidarla entre la comprobación
   * y el commit — con las dos peticiones devolviendo `200` y el dinero cayendo al fallback.
   *
   * ### Cuándo NO pinnea
   * Si el `PUT` no trae `fxManualOverrideRate` (p. ej. solo el colchón, fix #13), no se toca el modo:
   * la regla es *«toda escritura DEL VALOR pinnea»*, no *«toda llamada al endpoint»*.
   */
  private async prepareFxModePin(
    validated: { dtoKey: string; settingKey: SettingKeyType; value: unknown }[],
    /** ⭐ v1.63.2 (S-FX-1): el handle de la transacción que YA tomó `lockFxGate`. */
    tx: FxReadHandle,
  ): Promise<FxModePin | null> {
    const entry = validated.find((v) => v.settingKey === SettingKey.FX_MANUAL_OVERRIDE_RATE);
    const bufferEntry = validated.find((v) => v.settingKey === SettingKey.FX_BUFFER_PCT);
    // ⭐ v1.63.3 · R2 — se proyecta también cuando el `PUT` **solo** mueve el colchón. Tomar el
    // candado no basta: el `PUT /admin/fx` audita con la lectura que hizo **antes** de entrar, así que
    // sin esta proyección de dentro el `before`/`after` de `fx.override` siguen describiendo un
    // instante que la otra puerta ya movió. *Serializar sin releer commitea el mismo estado imposible,
    // solo que más tarde* — es la mitad de I-FX6 que no es el lock.
    if (!entry && !bufferEntry) return null;

    // ⚠️ ESTADO PREVIO. Se lee ANTES de cualquier upsert de esta llamada **y DESPUÉS del candado**.
    const rawModeBefore = await this.get<unknown>(SettingKey.FX_RATE_MODE, tx);
    const rawManualBefore = await this.get<unknown>(SettingKey.FX_MANUAL_OVERRIDE_RATE, tx);
    const resolved = resolveFxMode(rawModeBefore, rawManualBefore);

    if (entry?.value === null && resolved.mode === 'manual') {
      throw BusinessException.validation(
        'FX_MANUAL_RATE_REQUIRED',
        'Cannot clear the manual FX rate while the FX mode is manual: switch to automatic first ' +
          '(PUT /admin/fx/mode { mode: "auto" }).',
        { mode: resolved.mode, modeResolvedFrom: resolved.from, savedManualRate: rawManualBefore },
      );
    }

    // El colchón RESULTANTE (puede venir en el mismo `PUT`): sin él, la entrada de bitácora no
    // permite reconstruir el precio de aquel día (§M2-F.4).
    // ⚠️ v1.63.2b — **por el `tx`, como las otras dos.** Estas dos lecturas se me quedaron en
    // `this.prisma` en el primer pase de S-FX-1, y **alimentan la proyección que se AUDITA** (el
    // colchón es la mitad de «reconstruir el precio de aquel día»). Lo cazó FX-22, que es el candado
    // que el coordinador pidió: *el arnés medía el orden, no el handle*.
    const bufferBefore = Number(await this.get<number>(SettingKey.FX_BUFFER_PCT, tx));
    const bufferAfter = bufferEntry ? Number(bufferEntry.value) : bufferBefore;
    const latestBanxico = await latestBanxicoFxRate(tx);

    const before = projectFxState({
      rawMode: rawModeBefore,
      rawManualRate: rawManualBefore,
      bufferPct: bufferBefore,
      latestBanxico,
    });
    // Estado RESULTANTE, proyectado con la MISMA función pura (no hay segunda cuenta): el modo ya
    // pinneado + el valor nuevo. Se usa para la bitácora y para `applied` de `fx.override`.
    // ⚠️ v1.63.3 · R2 — **sin `entry` el valor manual NO cambia**: `rawManualBefore`. Escribir aquí
    // `entry.value` con `entry` ausente proyectaría `undefined` y el «después» del colchón afirmaría
    // que alguien borró la tasa.
    const after = projectFxState({
      rawMode: resolved.mode,
      rawManualRate: entry ? entry.value : rawManualBefore,
      bufferPct: bufferAfter,
      latestBanxico,
    });

    return {
      pinnedMode: resolved.mode,
      // Se escribe la fila solo si NO estaba ya en ese valor explícito: «materializar» es convertir
      // una resolución legacy (o basura, o la ausencia de fila) en un modo escrito. Reescribir el
      // mismo valor explícito no materializa ni cambia nada, y emitiría una entrada de bitácora que
      // afirmaría un cambio de modo que no ocurrió.
      // ⚠️ v1.63.3 · R2 — **solo la escritura DEL VALOR pinnea** (I-FX2). Un `PUT` que únicamente
      // mueve el colchón entra aquí a proyectar bajo el candado, pero ⛔ **no materializa el modo**:
      // la regla es *«toda escritura del valor pinnea»*, no *«toda llamada que tome la puerta»*.
      materialized: entry != null && rawModeBefore !== resolved.mode,
      before: toFxAuditState(before),
      after: toFxAuditState(after),
      previousState: before,
      resultingState: after,
    };
  }

  async getRaw(key: SettingKeyType, db: SettingRowReader = this.prisma): Promise<unknown> {
    return this.get(key, db);
  }

  /**
   * §D9 8.4 (i) — `stripe_fee_pct × (1 + iva_pct/100) ≤ 0.25`, sobre `{...vigente, ...body}`, al guardar el pct O el IVA.
   * ⇒ `422 VALIDATION_ERROR` con `details.rule = stripe_fee_pct_times_iva`.
   */
  private async assertStripeFeeCombination(
    validated: { settingKey: SettingKeyType; value: unknown }[],
    tx: Prisma.TransactionClient,
  ): Promise<void> {
    const incoming = new Map(validated.filter((v) => v.settingKey === SettingKey.STRIPE_FEE_PCT || v.settingKey === SettingKey.IVA_PCT).map((v) => [v.settingKey, v.value]));
    if (incoming.size === 0) return;
    const rows = await this.getRawMany([SettingKey.STRIPE_FEE_PCT, SettingKey.IVA_PCT], tx);
    const resolve = (key: SettingKeyType): number => Number(incoming.has(key) ? incoming.get(key) : (rows.get(key) ?? SETTING_DEFAULTS[key]));
    const problem = validateStripeFeeCombination({ stripePct: resolve(SettingKey.STRIPE_FEE_PCT), ivaPct: resolve(SettingKey.IVA_PCT) });
    if (problem) throw BusinessException.validation('VALIDATION_ERROR', problem.message, { rule: 'stripe_fee_pct_times_iva' });
  }

  /**
   * v1.113⟨portada⟩ (API_CONTRACT §DYN.3) — `featuredRandomSlots + featuredNewArrivalSlots ∈ [1, 20]` y `featuredPoolSize ≥
   * featuredRandomSlots`, evaluadas sobre `{...vigente, ...body}` (mismo patrón que `assertBuylistCrossDials`: validar solo
   * el body dejaría romper la regla mandando UNA clave). Sin ninguna de las tres en el body ⇒ no lee nada.
   * ⇒ `422 VALIDATION_ERROR` con `details.rule` ∈ {`featured_slots_total`, `featured_pool_lt_random`}.
   */
  private async assertFeaturedCombination(
    validated: { settingKey: SettingKeyType; value: unknown }[],
    tx: Prisma.TransactionClient,
  ): Promise<void> {
    const KEYS = [
      SettingKey.FEATURED_POOL_SIZE,
      SettingKey.FEATURED_RANDOM_SLOTS,
      SettingKey.FEATURED_NEW_ARRIVAL_SLOTS,
    ] as const;
    const incoming = new Map<SettingKeyType, unknown>();
    for (const { settingKey, value } of validated) {
      if ((KEYS as readonly SettingKeyType[]).includes(settingKey)) incoming.set(settingKey, value);
    }
    if (incoming.size === 0) return;
    const rows = await this.getRawMany(KEYS, tx);
    const resolve = (key: SettingKeyType): number =>
      Number(incoming.has(key) ? incoming.get(key) : (rows.get(key) ?? SETTING_DEFAULTS[key]));
    const problem = validateFeaturedCombination({
      poolSize: resolve(SettingKey.FEATURED_POOL_SIZE),
      randomSlots: resolve(SettingKey.FEATURED_RANDOM_SLOTS),
      newArrivalSlots: resolve(SettingKey.FEATURED_NEW_ARRIVAL_SLOTS),
    });
    if (problem) throw BusinessException.validation('VALIDATION_ERROR', problem.message, { rule: problem.rule });
  }

  /**
   * v1.51 (M-46, §4.39l / API_CONTRACT §M10, criterio 127) — **la validación CRUZADA de TRES
   * términos, evaluada sobre el ESTADO RESULTANTE.**
   *
   * ```
   * buylistShippingFeeCents + buylistMinimumOfferNetCents  <=  buylistMinimumRequestCents
   * ```
   *
   * ### ⚠️ Por qué NO puede vivir en `SETTING_VALIDATORS`
   * Aquel mapa es **un validador por clave**, y un validador por clave **solo ve su propio valor**.
   * Esta regla relaciona **tres** claves, así que necesita el único punto del sistema que conoce el
   * resultado completo: este método.
   *
   * ### ⚠️ SE EVALÚA SOBRE `{...vigente, ...body}`, NO SOBRE EL BODY — y con TRES claves importa MÁS
   * `PUT /admin/settings` es **PARCIAL**. Validar solo lo que viene permitiría **romper el invariante
   * mandando UNA de las TRES** (subir la tarifa a secas, o bajar el mínimo a secas) — exactamente el
   * agujero que esta validación existe para tapar, ahora con una puerta más. Por eso se leen los
   * valores **vigentes** de las tres claves y se superponen las que trae el `body`.
   *
   * ### Es BLOQUEANTE y aplica en LOS TRES SENTIDOS
   * Subir la tarifa, **subir el piso** o **bajar el mínimo de compra** se rechazan **igual**. *Eran
   * dos sentidos; con tres términos son tres.*
   *
   * ### Corto circuito deliberado
   * Si el `body` no toca **ninguna** de las tres claves, no se lee nada: un `PUT` de `ivaPct` no
   * paga tres queries por una regla que no puede haber roto. (El estado vigente ya cumplía el
   * invariante: es la postcondición de todo `PUT` anterior.)
   */
  private async assertInsuranceFloorCap(validated: { settingKey: SettingKeyType; value: unknown }[], tx: Prisma.TransactionClient): Promise<void> {
    const keys = [SettingKey.SHIPPING_INSURANCE_FLOOR_CENTS, SettingKey.SHIPPING_INSURANCE_CAP_CENTS] as const;
    const incoming = new Map(validated.filter((v) => (keys as readonly SettingKeyType[]).includes(v.settingKey)).map((v) => [v.settingKey, v.value]));
    if (incoming.size === 0) return;
    const rows = await this.getRawMany(keys, tx);
    const resolve = (k: SettingKeyType): number => Number(incoming.has(k) ? incoming.get(k) : (rows.get(k) ?? SETTING_DEFAULTS[k]));
    const floor = resolve(SettingKey.SHIPPING_INSURANCE_FLOOR_CENTS);
    const cap = resolve(SettingKey.SHIPPING_INSURANCE_CAP_CENTS);
    if (cap < floor) {
      throw BusinessException.validation('VALIDATION_ERROR', 'shippingInsuranceCapCents must be >= shippingInsuranceFloorCents', {
        rule: 'insurance_cap_ge_floor',
        floorCents: floor,
        capCents: cap,
      });
    }
  }

  private async assertBuylistCrossDials(
    validated: { settingKey: SettingKeyType; value: unknown }[],
    tx: Prisma.TransactionClient,
  ): Promise<void> {
    const CROSS_KEYS = [
      SettingKey.BUYLIST_SHIPPING_FEE_CENTS,
      SettingKey.BUYLIST_MINIMUM_OFFER_NET_CENTS,
      SettingKey.BUYLIST_MINIMUM_REQUEST_CENTS,
    ] as const;
    const incoming = new Map<SettingKeyType, unknown>();
    for (const { settingKey, value } of validated) {
      if ((CROSS_KEYS as readonly SettingKeyType[]).includes(settingKey)) {
        incoming.set(settingKey, value);
      }
    }
    if (incoming.size === 0) return;

    // ESTADO RESULTANTE = lo VIGENTE (fila de BD, o el default si la fila no existe) pisado por lo
    // que trae este `PUT`. `getRawMany` devuelve SOLO las filas existentes, así que la ausencia se
    // resuelve al default — que es exactamente cómo lo leerá después cualquier consumidor.
    const rows = await this.getRawMany(CROSS_KEYS, tx);
    const resolve = (key: SettingKeyType): number =>
      Number(incoming.has(key) ? incoming.get(key) : (rows.get(key) ?? SETTING_DEFAULTS[key]));

    const problem = validateBuylistCrossDials({
      shippingFeeCents: resolve(SettingKey.BUYLIST_SHIPPING_FEE_CENTS),
      minimumOfferNetCents: resolve(SettingKey.BUYLIST_MINIMUM_OFFER_NET_CENTS),
      minimumRequestCents: resolve(SettingKey.BUYLIST_MINIMUM_REQUEST_CENTS),
    });
    if (!problem) return;

    // ⚠️ El `details.rule` es el NUEVO (`buylist_fee_plus_min_net_le_min_request`). Los dos nombres
    // anteriores describen relaciones de DOS términos que ya no son la regla, y un `details.rule`
    // que miente es peor que uno ausente. El mensaje dice POR QUÉ, no un «valor inválido» seco.
    throw BusinessException.validation('VALIDATION_ERROR', problem.message, {
      rule: problem.rule,
      shippingFeeCents: problem.shippingFeeCents,
      minimumOfferNetCents: problem.minimumOfferNetCents,
      minimumRequestCents: problem.minimumRequestCents,
    });
  }
}

/**
 * v1.63 (§M2-F.4) — lo que `update()` le cuenta al llamante sobre el pin del modo de la FX, para que
 * emita la entrada `fx.mode.change` en la MISMA transacción.
 *
 * ⚠️⚠️ **UNA SOLA ACCIÓN LO CUBRE TODO.** Por I-FX2, `PUT /admin/settings` **también** escribe la
 * fila del modo, y su entrada natural es `settings.update` ⇒ quien auditara por
 * `action=fx.mode.change` no vería todos los cambios de modo. NORMATIVO: toda escritura que
 * MATERIALICE o CAMBIE `fx_rate_mode` —venga de la puerta que venga— emite ADEMÁS una entrada
 * `fx.mode.change`. *Una bitácora sobre la que hay que saber por dónde entró el cambio no es una
 * bitácora: es un acertijo.*
 */
export interface FxModePin {
  pinnedMode: FxRateMode;
  /** `true` si esta escritura convirtió una resolución legacy/ausente/corrupta en un modo escrito. */
  materialized: boolean;
  before: FxAuditState;
  after: FxAuditState;
  /**
   * ⭐ v1.63.2 (S-FX-1 · FX-D4) — estado PREVIO completo, **leído bajo el candado**. `PUT /admin/fx`
   * audita con éste en vez de con su propia lectura de antes de entrar: dos cuentas del «mismo»
   * instante son dos instantes distintos en cuanto hay otra puerta escribiendo.
   */
  previousState: FxStateDTO;
  /** Estado RESULTANTE completo (lo usa `PUT /admin/fx` para `applied` y para su respuesta). */
  resultingState: FxStateDTO;
}

/** Tercer argumento del `auditWithin` de `update()`. Aditivo: los callers viejos lo ignoran. */
export interface SettingsUpdateExtra {
  fxPin?: FxModePin;
}

/**
 * v1.50.3-c (techlead) — serializa el par (valor vigente, default) para el log **recortando ALREDEDOR
 * DE LA PRIMERA DIFERENCIA**, no por el principio.
 *
 * ### El defecto que cierra
 * `grading_cost_tiers` es el único dial que es una TABLA: su JSON ronda los **420 chars** contra un
 * recorte de 160. Si la divergencia está en el escalón 4, los dos prefijos de 160 chars son
 * **IDÉNTICOS** y la línea dice literalmente «X difiere de Y» mostrando X == Y. El operador no ve qué
 * cambió — exactamente el falso negativo de diagnóstico que este inventario existe para no tener, y
 * justo en el único dial donde el recorte muerde.
 *
 * ### Tres decisiones
 * 1. **Se imprime el JSON CANÓNICO**, no el crudo: Postgres reordena las claves de los objetos `jsonb`,
 *    así que sin canonizar los dos lados no son alineables y el «primer char que difiere» sería un
 *    artefacto del orden de claves, no una diferencia real. Es la MISMA función con la que se decide si
 *    hay divergencia ⇒ lo que se imprime es exactamente lo que se comparó.
 * 2. **La ventana es la misma para los dos lados** (mismo `start`), que es lo que permite leerlos en
 *    paralelo. Con ventanas independientes volveríamos a comparar cosas distintas.
 * 3. **Se imprime el índice del char divergente** cuando hubo recorte: es el ancla para localizar el
 *    elemento en la tabla completa (que sigue estando en la BD y en el `GET` del recurso).
 */
function truncatePairJson(actual: string, seed: string): { actual: string; seed: string; note: string } {
  const at = firstDiffIndex(actual, seed);
  const fits = actual.length <= INVENTORY_VALUE_TRUNCATE && seed.length <= INVENTORY_VALUE_TRUNCATE;
  if (fits || at < 0) {
    return { actual: truncateJson(actual), seed: truncateJson(seed), note: '' };
  }
  const start = Math.max(0, at - INVENTORY_DIFF_LEAD);
  return {
    actual: windowOf(actual, start),
    seed: windowOf(seed, start),
    note: ` [1ª diferencia en char ${at}]`,
  };
}

/** Ventana de `INVENTORY_VALUE_TRUNCATE` chars desde `start`, con elipsis en el lado que se recortó. */
function windowOf(raw: string, start: number): string {
  const from = Math.min(start, Math.max(0, raw.length - 1));
  const end = Math.min(raw.length, from + INVENTORY_VALUE_TRUNCATE);
  return `${from > 0 ? '…' : ''}${raw.slice(from, end)}${end < raw.length ? '…' : ''}`;
}

/** Índice del primer char en que difieren; `-1` si son iguales. Si una es prefijo de la otra, su fin. */
function firstDiffIndex(a: string, b: string): number {
  const n = Math.min(a.length, b.length);
  for (let i = 0; i < n; i++) if (a[i] !== b[i]) return i;
  return a.length === b.length ? -1 : n;
}

/** Recorte simple por el principio — para los valores que caben o que no tienen con qué contrastarse. */
function truncateJson(raw: string): string {
  return raw.length <= INVENTORY_VALUE_TRUNCATE ? raw : `${raw.slice(0, INVENTORY_VALUE_TRUNCATE)}…`;
}

/**
 * JSON **canónico**: mismas claves y mismos valores ⇒ misma cadena, sin importar el orden en que el
 * motor las devuelva. Solo se ordenan las claves de los OBJETOS; el orden de los ARRAYS se conserva
 * porque en los diales que son listas (escalones de grading, puntos de la curva) **es significativo**.
 */
export function canonicalJson(v: unknown): string {
  const canon = (x: unknown): unknown => {
    if (Array.isArray(x)) return x.map(canon);
    if (x !== null && typeof x === 'object') {
      const src = x as Record<string, unknown>;
      const out: Record<string, unknown> = {};
      for (const k of Object.keys(src).sort()) out[k] = canon(src[k]);
      return out;
    }
    return x;
  };
  return JSON.stringify(canon(v)) ?? String(v);
}
