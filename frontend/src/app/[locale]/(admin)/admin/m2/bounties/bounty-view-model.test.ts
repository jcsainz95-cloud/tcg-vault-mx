import { describe, it, expect } from 'vitest';
import type { AdminBountyCountsDTO, AdminBountyRowDTO, BountyState } from '@/types/contract';
import {
  BOUNTY_CHIP_ORDER,
  BOUNTY_SORTS,
  BOUNTY_STATES,
  blockOfState,
  bountyDeleteOutcome,
  bountyPayout,
  bountyPremium,
  buildBountyControlsRequest,
  hasAttentionRows,
  isBountyDraftDirty,
  isKnownBountyState,
  raisesSpend,
  savedToastFor,
  withBlockHeaders,
  zeroStatement,
  hasIdentityFilter,
} from './bounty-view-model';
import type { VariantBountyDTO } from '@/types/contract';

/**
 * # bounty-view-model.test.ts — la mitad de FRONTEND de la tabla `API_CONTRACT §M2-B.6`
 *
 * Aquí viven los candados que no necesitan DOM. El resto —los que sí lo necesitan— está en
 * `BountiesView.test.tsx`. Cada bloque cita **la fila de §M2-B.6** o **la regla de §28** que
 * pone en rojo, porque un candado que nadie sabe romper a propósito no vale.
 *
 * ⛔ Lo que estos tests **no** hacen, y es deliberado: no re-asertan ninguna regla de servidor.
 * La clasificación de los cinco estados (B-1, B-2, B-8), el conteo sobre el conjunto (B-9, B-10),
 * el techo (B-4) y la semántica de omisión del `PUT` («omitido conserva») **viven donde vive el
 * endpoint**; duplicarlas aquí crearía dos candados que se tapan entre sí (§M2-B.6, nota final).
 * Lo que sí se prueba aquí es lo que **esta pantalla** puede romper sola: pintar el estado que
 * llegó, no derivarlo, no inventar cifras y **no meter en el cuerpo del `PUT` lo que el humano no
 * editó**.
 */

const counts = (over: Partial<Record<BountyState, number>> = {}): AdminBountyCountsDTO => ({
  activa: 0,
  rebasada: 0,
  invalida: 0,
  completada: 0,
  apagada: 0,
  despublicada: 0,
  ...over,
});

function row(state: string): AdminBountyRowDTO {
  return {
    cardId: `c-${state}`,
    setId: 's1',
    setName: 'Obsidian Flames',
    name: 'Charizard ex',
    number: '125',
    productType: 'raw',
    gradeKey: 'raw:NM',
    finish: 'holofoil',
    state: state as BountyState,
    progress: { targetQty: 2, acquiredQty: 0, remainingQty: 2 },
    updatedAt: '2026-09-01T12:00:00.000Z',
    pricing: {
      buy: { suggestedCents: null, overrideCents: null, effectiveCents: null, source: 'market', premiumAtFloor: false },
      sell: { suggestedCents: null, overrideCents: null, effectiveCents: null, source: 'market', premiumAtFloor: false },
      bounty: {
        enabled: true,
        priceCents: 90000,
        targetQty: 2,
        acquiredQty: 0,
        completedAt: null,
        effective: false,
        curveQuoteCents: 95000,
        payoutCents: null,
        cappedByMarket: false,
      },
    },
  };
}

describe('§M2-B.0 — el enum del contrato, con sus SEIS valores y sin vocabulario paralelo', () => {
  it('conoce exactamente los seis `state` del contrato, y ninguno más (⭐ v2.2: +`despublicada`)', () => {
    expect([...BOUNTY_STATES].sort()).toEqual(
      ['activa', 'apagada', 'completada', 'despublicada', 'invalida', 'rebasada'].sort(),
    );
    // ⭐ El sexto es reconocido como estado propio (§M2-B.0/.9), no como un desconocido.
    expect(isKnownBountyState('despublicada')).toBe(true);
    // ⛔ El vocabulario `outbid`/`active`/`off` NO existe en la API: traducir a rótulos es trabajo
    // de i18n, jamás un enum paralelo (§M2-B.7, petición 4).
    for (const alien of ['outbid', 'active', 'off', 'completed', 'unpublished']) {
      expect(isKnownBountyState(alien)).toBe(false);
    }
  });

  it('los SEIS chips van en el orden de la ATENCIÓN, con `despublicada` AL FINAL (§28.2a/§M2-B.1)', () => {
    expect(BOUNTY_CHIP_ORDER).toEqual([
      'rebasada',
      'invalida',
      'activa',
      'completada',
      'apagada',
      'despublicada',
    ]);
    // Ninguno se funde con otro: tantas cubetas como valores tiene el enum.
    expect(new Set(BOUNTY_CHIP_ORDER).size).toBe(BOUNTY_STATES.length);
  });

  it('solo ofrece los TRES `sort` del endpoint (§28.2a: ordenar en el cliente rompe el eje)', () => {
    expect(BOUNTY_SORTS).toEqual(['attention_first', 'price_desc', 'updated_desc']);
  });
});

describe('§28.2a — los bloques son una PARTICIÓN del orden del servidor, no un reordenamiento', () => {
  it('`rebasada` e `invalida` comparten bloque; `completada` y `apagada` NO', () => {
    expect(blockOfState('rebasada')).toBe('attention');
    expect(blockOfState('invalida')).toBe('attention');
    expect(blockOfState('activa')).toBe('activa');
    // ⛔ v3.4: fundirlos borraría el PORQUÉ dejó de pagarse, que es el dato que la pantalla existe
    // para no perder (§M2-B.0).
    expect(blockOfState('completada')).toBe('completada');
    expect(blockOfState('apagada')).toBe('apagada');
    expect(blockOfState('completada')).not.toBe(blockOfState('apagada'));
  });

  it('inserta el encabezado donde CAMBIA el bloque, recorriendo la lista tal como vino', () => {
    const rows = ['rebasada', 'invalida', 'activa', 'completada', 'apagada'].map(row);
    const marked = withBlockHeaders(rows, true);
    expect(marked.map((m) => m.startsBlock)).toEqual([
      'attention',
      null, // `invalida` NO abre bloque nuevo: comparte el de atención
      'activa',
      'completada',
      'apagada',
    ]);
    // El orden de las filas es el que llegó: la pantalla no reordena (§28.13 nº9).
    expect(marked.map((m) => m.row.state)).toEqual(rows.map((r) => r.state));
  });

  it('con un `sort` distinto de `attention_first` NO se pinta ningún encabezado', () => {
    const marked = withBlockHeaders(['rebasada', 'activa'].map(row), false);
    expect(marked.every((m) => m.startsBlock === null)).toBe(true);
  });

  it('un `state` desconocido no abre bloque y no rompe la partición', () => {
    const marked = withBlockHeaders(['rebasada', 'zombi', 'activa'].map(row), true);
    expect(marked.map((m) => m.startsBlock)).toEqual(['attention', null, 'activa']);
  });

  it('sabe si hay filas del bloque ① a la vista', () => {
    expect(hasAttentionRows(['activa', 'apagada'].map(row))).toBe(false);
    expect(hasAttentionRows(['activa', 'invalida'].map(row))).toBe(true);
  });
});

describe('§28.5 — el cero que se dice, y las TRES veces que no se dice (v3.5)', () => {
  it('el cero TRANQUILIZADOR exige rebasada 0 · invalida 0 · truncated false · SIN filtro', () => {
    expect(zeroStatement(counts({ activa: 12 }), false, false)).toBe('outbid');
  });

  it('con `invalida > 0` es el cero ACOTADO: «todos los encendidos pagan» sería FALSO', () => {
    expect(zeroStatement(counts({ activa: 12, invalida: 1 }), false, false)).toBe('outbidButNoPrice');
  });

  it('⭐ con la lista cortada NO se enuncia ningún cero: un cero de una lista cortada no es un cero', () => {
    expect(zeroStatement(counts(), true, false)).toBeNull();
    expect(zeroStatement(counts({ invalida: 1 }), true, false)).toBeNull();
  });

  it('con rebasados no hay frase de cero, haya lo que haya en las otras cubetas', () => {
    expect(zeroStatement(counts({ rebasada: 3 }), false, false)).toBeNull();
  });

  // ── v3.5 · la TERCERA vez que el cero no se dice: cuando lo acota un FILTRO DE IDENTIDAD ──
  it('⭐⭐ con filtro de identidad NO hay cero, sea cual sea `counts` (§28.5 v3.5)', () => {
    // `counts` respeta la identidad ⇒ ese `rebasada: 0` significa «ninguno ENTRE LOS QUE BUSCASTE»,
    // y la pantalla no tiene de dónde sacar el otro número. No es un cero: es un «no lo sé».
    expect(zeroStatement(counts({ activa: 12 }), false, true)).toBe('filtered');
    expect(zeroStatement(counts({ activa: 12, invalida: 1 }), false, true)).toBe('filtered');
    expect(zeroStatement(counts({ rebasada: 3 }), false, true)).toBe('filtered');
  });

  it('⭐ `truncated` MANDA sobre el filtro: primero se nombra el recorte que el humano NO provocó', () => {
    expect(zeroStatement(counts(), true, true)).toBeNull();
  });

  it('las cuatro condiciones son EXCLUYENTES: se cumple exactamente una', () => {
    // Barrido de las 8 combinaciones de (truncated, filtro, rebasada>0) con invalida a 0 y a 1.
    for (const truncated of [false, true]) {
      for (const filtered of [false, true]) {
        for (const rebasada of [0, 3]) {
          for (const invalida of [0, 1]) {
            const r = zeroStatement(counts({ rebasada, invalida }), truncated, filtered);
            const esperado = truncated
              ? null
              : filtered
                ? 'filtered'
                : rebasada !== 0
                  ? null
                  : invalida === 0
                    ? 'outbid'
                    : 'outbidButNoPrice';
            expect(r, `truncated=${truncated} filtro=${filtered} rebasada=${rebasada} invalida=${invalida}`).toBe(esperado);
          }
        }
      }
    }
  });
});

describe('§28.5 v3.5 — qué cuenta como FILTRO DE IDENTIDAD', () => {
  it('`q` con texto sí; vacía o de SOLO ESPACIOS no acota nada', () => {
    expect(hasIdentityFilter({ q: 'pikachu' })).toBe(true);
    expect(hasIdentityFilter({ q: '' })).toBe(false);
    // ⛔ El caso que parece trivial y no lo es: si los espacios contaran, teclear un espacio en el
    // buscador retiraría el cero de una pantalla que NO está acotada — y la pantalla dejaría de
    // contestar la pregunta que existe para contestar.
    expect(hasIdentityFilter({ q: '   ' })).toBe(false);
    expect(hasIdentityFilter({ q: '\t\n ' })).toBe(false);
    // Y el espacio alrededor de un texto real no lo invalida.
    expect(hasIdentityFilter({ q: '  pikachu  ' })).toBe(true);
  });
});

describe('§28.4 — el PREMIUM es una RESTA, jamás un veredicto', () => {
  it('resta las dos cifras que ya vinieron, con su porcentaje sobre la tarifa', () => {
    expect(bountyPremium('rebasada', 90000, 95000)).toEqual({
      kind: 'below',
      amountCents: 5000,
      pct: expect.closeTo(5.263, 2),
    });
    expect(bountyPremium('activa', 250000, 210000)).toMatchObject({ kind: 'above', amountCents: 40000 });
  });

  it('⭐ la fila `invalida` no inventa NINGUNA cifra: ni la tarifa, ni `0`, ni `−100%`', () => {
    const p = bountyPremium('invalida', null, 78000);
    expect(p).toEqual({ kind: 'noPrice' });
    expect(p).not.toHaveProperty('amountCents');
  });

  it('`curveQuoteCents === null` es SIN TARIFA (la curva no resuelve), no un rebasado', () => {
    expect(bountyPremium('activa', 90000, null)).toEqual({ kind: 'noRate' });
  });

  it('una fila que no paga (`completada`/`apagada`) no tiene premium que enseñar', () => {
    expect(bountyPremium('apagada', 60000, 64000)).toEqual({ kind: 'off' });
    expect(bountyPremium('completada', 120000, 105000)).toEqual({ kind: 'off' });
  });

  it('un `state` desconocido no afirma nada sobre su dinero', () => {
    expect(bountyPremium('zombi', 90000, 95000)).toEqual({ kind: 'unknown' });
  });
});

describe('§28.6d — el toast se elige por el `state` NUEVO, no por lo que se tecleó', () => {
  it('un guardado que no arregla nada NO puede decir «listo»', () => {
    expect(savedToastFor('rebasada', 'rebasada')).toBe('savedStillOutbid');
  });

  it('de rebasado/sin precio a activo se dice que ya paga por encima', () => {
    expect(savedToastFor('rebasada', 'activa')).toBe('savedNowActive');
    expect(savedToastFor('invalida', 'activa')).toBe('savedNowActive');
  });

  it('seguir encendido sin precio TIENE frase propia: si ocurre, hay que verlo', () => {
    expect(savedToastFor('activa', 'invalida')).toBe('savedStillNoPrice');
  });

  it('activo que sigue activo se guarda y ya; apagado/completado llevan el toast de apagado', () => {
    expect(savedToastFor('activa', 'activa')).toBe('saved');
    expect(savedToastFor('activa', 'apagada')).toBe('turnedOff');
    expect(savedToastFor('activa', 'completada')).toBe('turnedOff');
  });

  it('si la fila ya no está en la relectura se dice lo único que consta: que se guardó', () => {
    expect(savedToastFor('rebasada', null)).toBe('saved');
  });
});

/**
 * ⭐⭐ **B-11 de §M2-B.6** (§M2-B.3 · §28.6f · `ARCHITECTURE §0-B.3` regla 9, *la regla de la
 * omisión*). Es una aserción sobre **la PETICIÓN**, no sobre la respuesta.
 *
 * Por qué muerde: el reenvío «defensivo» convierte una edición **parcial** en una **sobrescritura
 * total** sobre un endpoint **sin token de concurrencia** que escriben **dos** superficies. Entre
 * el render de la lista y el `PUT` cabe un cambio hecho en el drawer del binder, y el reenvío lo
 * revertiría en silencio **sobre el precio publicado del storefront**.
 */
describe('B-11 ⭐ — qué viaja en el `PUT`, y sobre todo QUÉ NO', () => {
  const stored = { enabled: true, priceCents: 90000, targetQty: 2 };

  it('editar SOLO el precio no mete `sellOverrideCents` ni `buyOverrideCents` en el cuerpo', () => {
    const body = buildBountyControlsRequest(stored, { ...stored, priceCents: 100000 });
    expect(Object.keys(body).sort()).toEqual(['bounty', 'gradeKey', 'productType']);
    expect(body).not.toHaveProperty('sellOverrideCents');
    expect(body).not.toHaveProperty('buyOverrideCents');
    expect(body.bounty).toEqual({ enabled: true, priceCents: 100000 });
  });

  it('el objetivo que no se tocó NO viaja: campo omitido ⇒ no se toca (se cita, no se compensa)', () => {
    const body = buildBountyControlsRequest(stored, { ...stored, priceCents: 100000 });
    expect(body.bounty).not.toHaveProperty('targetQty');
  });

  it('⛔ jamás `targetQty: null`: borrar el objetivo se ataja en el formulario, no en el servidor', () => {
    const body = buildBountyControlsRequest(stored, { ...stored, targetQty: null });
    expect(body.bounty.targetQty).toBeUndefined();
    expect('targetQty' in body.bounty).toBe(false);
  });

  it('apagar manda SOLO el interruptor: precio, objetivo y contador se conservan por omisión', () => {
    const body = buildBountyControlsRequest(stored, { ...stored, enabled: false });
    expect(body.bounty).toEqual({ enabled: false });
  });

  it('⛔ `state`, `effective`, `curveQuoteCents` y `progress` son SALIDA: nunca entran al cuerpo', () => {
    const body = buildBountyControlsRequest(stored, { ...stored, priceCents: 100000, targetQty: 3 });
    const json = JSON.stringify(body);
    for (const salida of ['state', 'effective', 'curveQuoteCents', 'progress', 'remainingQty', 'acquiredQty']) {
      expect(json).not.toContain(salida);
    }
  });

  it('la identidad de la variante viaja siempre, y es la de esta pantalla: `raw` / `raw:NM`', () => {
    const body = buildBountyControlsRequest(stored, { ...stored, priceCents: 100000 });
    expect(body.productType).toBe('raw');
    expect(body.gradeKey).toBe('raw:NM');
  });
});

describe('§28.6b/c — sin cambios no se guarda, y la fricción va en la dirección del dinero', () => {
  const stored = { enabled: true, priceCents: 90000, targetQty: 2 };

  it('`Guardar` sabe cuándo no hay nada que guardar', () => {
    expect(isBountyDraftDirty(stored, { ...stored })).toBe(false);
    expect(isBountyDraftDirty(stored, { ...stored, priceCents: 90100 })).toBe(true);
  });

  it('SUBE el gasto: subir precio, subir objetivo o encender ⇒ pasa por la ventana', () => {
    expect(raisesSpend(stored, { ...stored, priceCents: 100000 })).toBe(true);
    expect(raisesSpend(stored, { ...stored, targetQty: 3 })).toBe(true);
    expect(raisesSpend({ ...stored, enabled: false }, { ...stored, enabled: true })).toBe(true);
    // Poner precio a un `invalida` CUENTA como subir: es dinero que empieza a salir (§28.6g).
    expect(raisesSpend({ enabled: true, priceCents: null, targetQty: 2 }, stored)).toBe(true);
  });

  it('BAJA o DETIENE el gasto ⇒ sin ventana (se hace y se ofrece `Deshacer`)', () => {
    expect(raisesSpend(stored, { ...stored, priceCents: 80000 })).toBe(false);
    expect(raisesSpend(stored, { ...stored, targetQty: 1 })).toBe(false);
    expect(raisesSpend(stored, { ...stored, enabled: false })).toBe(false);
  });
});

// ===========================================================================
// ⭐ v2.2 (Q2) — el sexto estado `despublicada` (§M2-B.0/.1/.9)
// ===========================================================================
describe('⭐ `despublicada`: el sexto estado ordena y rotula bien, y NO se funde con `apagada`', () => {
  it('tiene su PROPIO bloque, al final, y no comparte el de `apagada` (§M2-B.0)', () => {
    expect(blockOfState('despublicada')).toBe('despublicada');
    // `apagada` es un *hold* reversible que sigue en el tablero; `despublicada` es un archivo.
    // Fundirlos borraría el porqué dejó de pagarse, igual que fundir `completada` con `apagada`.
    expect(blockOfState('despublicada')).not.toBe(blockOfState('apagada'));
    expect(blockOfState('despublicada')).not.toBe(blockOfState('completada'));
  });

  it('el orden `attention_first` lo deja AL FINAL (fuera del grupo de atención)', () => {
    // La partición respeta el orden del servidor: `despublicada` cierra la lista, detrás de todo.
    const rows = ['rebasada', 'activa', 'completada', 'apagada', 'despublicada'].map(row);
    const marked = withBlockHeaders(rows, true);
    expect(marked.map((m) => m.startsBlock)).toEqual([
      'attention',
      'activa',
      'completada',
      'apagada',
      'despublicada',
    ]);
    // No entra en el bloque ① de ATENCIÓN: no es una decisión pendiente, es un registro.
    expect(hasAttentionRows(['despublicada'].map(row))).toBe(false);
  });

  it('es un estado CONOCIDO (se pinta con su rótulo, no como `SIN CLASIFICAR`)', () => {
    expect(isKnownBountyState('despublicada')).toBe(true);
    expect(BOUNTY_STATES).toContain('despublicada');
  });

  it('no paga: su PREMIUM es `off`, igual que `apagada`/`completada` (§28.4)', () => {
    expect(bountyPremium('despublicada', 90000, 95000)).toEqual({ kind: 'off' });
    expect(bountyPremium('despublicada', null, null)).toEqual({ kind: 'off' });
  });
});

describe('⭐ los `counts` traen las SEIS cubetas, `despublicada` incluida (§M2-B.1)', () => {
  it('el enum y el conteo cubren exactamente las seis, ni una de menos', () => {
    expect(BOUNTY_STATES).toHaveLength(6);
    // `counts()` es un `Record<BountyState, number>`: si al enum le faltara una cubeta, o si el
    // conteo colapsara `despublicada` en otra, esto se cae.
    const c = counts({ despublicada: 3 });
    for (const s of BOUNTY_STATES) {
      expect(c, `counts sin la cubeta «${s}»`).toHaveProperty(s);
    }
    expect(c.despublicada).toBe(3);
    // ⚠️ El invariante de trabajo NO incluye `despublicada` (§M2-B.1: `total` == suma de las CINCO
    // cubetas de trabajo; `despublicada` viaja aparte como selector).
    const trabajo = (['activa', 'rebasada', 'invalida', 'completada', 'apagada'] as const).reduce(
      (n, s) => n + c[s],
      0,
    );
    expect(trabajo).toBe(0);
  });
});

// ===========================================================================
// ⭐ v2.2 (Q2) — ELIMINAR: la rama la LEE del DTO, no la recalcula (§M2-B.9)
// ===========================================================================
describe('⭐ `bountyDeleteOutcome`: borrado vs despublicado se LEE del DTO que devolvió el servidor', () => {
  const bounty = (over: Partial<VariantBountyDTO>): VariantBountyDTO => ({
    enabled: false,
    priceCents: 90000,
    targetQty: 2,
    acquiredQty: 0,
    completedAt: null,
    effective: false,
    curveQuoteCents: 95000,
    payoutCents: null,
    cappedByMarket: false,
    ...over,
  });

  it('con historia de compra CONSERVADA (acquiredQty > 0) ⇒ `unpublished` (rama B)', () => {
    expect(bountyDeleteOutcome(bounty({ acquiredQty: 1 }))).toBe('unpublished');
  });

  it('con `completedAt` conservado ⇒ `unpublished` (la otra mitad de la condición de rama B)', () => {
    expect(bountyDeleteOutcome(bounty({ acquiredQty: 0, completedAt: '2026-08-01T00:00:00.000Z' }))).toBe(
      'unpublished',
    );
  });

  it('sin historia (bounty limpio) ⇒ `deleted` (rama A)', () => {
    expect(bountyDeleteOutcome(bounty({ acquiredQty: 0, completedAt: null, priceCents: null }))).toBe(
      'deleted',
    );
  });

  it('bounty AUSENTE del DTO (rama A borró la fila entera) ⇒ `deleted`', () => {
    expect(bountyDeleteOutcome(null)).toBe('deleted');
    expect(bountyDeleteOutcome(undefined)).toBe('deleted');
  });
});

/**
 * ⭐ §M2-B.11 punto 8 (v1.80 / v1.80.2) — `bounty.payoutCents` y `bounty.cappedByMarket` son ADITIVOS
 * e INFORMATIVOS: `priceCents` sigue siendo lo CONFIGURADO; lo que se paga hoy es `payoutCents`.
 * La pantalla NO recalcula el tope (no tiene el mercado): obedece los dos campos que llegaron.
 *   · `pays`     — `payoutCents != null`; `capped` = `cappedByMarket` tal cual llegó.
 *   · `retained` — bounty efectivo y `activa`, pero `payoutCents == null` con `buy.premiumAtFloor`:
 *                  el guardarraíl retuvo la línea (§4.36.5). No se paga hasta corregir el mercado.
 *   · `none`     — no efectivo / sin precio / apagado: no hay «lo que se paga» que enseñar.
 */
describe('⭐ §M2-B.11 punto 8 — bountyPayout: lo que se paga vs lo configurado', () => {
  const buyFace = (over: Partial<AdminBountyRowDTO['pricing']['buy']> = {}) => ({
    suggestedCents: 95000,
    overrideCents: null,
    effectiveCents: 95000,
    source: 'market' as const,
    premiumAtFloor: false,
    ...over,
  });
  const rowWith = (
    bountyOver: Partial<VariantBountyDTO>,
    buyOver: Partial<AdminBountyRowDTO['pricing']['buy']> = {},
    state: BountyState = 'activa',
  ): AdminBountyRowDTO => ({
    cardId: 'c-1',
    setId: 'sv3',
    setName: 'Obsidian Flames',
    name: 'Charizard ex',
    number: '125',
    productType: 'raw',
    gradeKey: 'raw:NM',
    finish: 'holofoil',
    state,
    progress: { targetQty: 2, acquiredQty: 0, remainingQty: 2 },
    updatedAt: '2026-09-01T12:00:00.000Z',
    pricing: {
      buy: buyFace(buyOver),
      sell: buyFace(),
      bounty: {
        enabled: true,
        priceCents: 120000,
        targetQty: 2,
        acquiredQty: 0,
        completedAt: null,
        effective: true,
        curveQuoteCents: 95000,
        payoutCents: 120000,
        cappedByMarket: false,
        ...bountyOver,
      },
    },
  });

  it('bounty 120000 y mercado 100000 ⇒ se pagan 100000, topado por mercado', () => {
    const row = rowWith(
      { payoutCents: 100000, cappedByMarket: true },
      { effectiveCents: 100000, source: 'bounty' },
    );
    expect(bountyPayout(row)).toEqual({ kind: 'pays', cents: 100000, capped: true });
  });

  it('bounty por debajo del mercado ⇒ se paga lo configurado, sin tope', () => {
    const row = rowWith({ payoutCents: 120000, cappedByMarket: false }, { effectiveCents: 120000, source: 'bounty' });
    expect(bountyPayout(row)).toEqual({ kind: 'pays', cents: 120000, capped: false });
  });

  it('chase RETENIDA por el guardarraíl (payoutCents null + premiumAtFloor, state activa) ⇒ retained', () => {
    const row = rowWith(
      { payoutCents: null, cappedByMarket: false },
      { effectiveCents: null, source: 'pending', premiumAtFloor: true },
    );
    expect(bountyPayout(row)).toEqual({ kind: 'retained' });
  });

  it('no efectivo (rebasado) / sin precio / apagado ⇒ none: no se afirma «lo que se paga»', () => {
    expect(bountyPayout(rowWith({ effective: false, payoutCents: null }, {}, 'rebasada'))).toEqual({ kind: 'none' });
    expect(bountyPayout(rowWith({ priceCents: null, effective: false, payoutCents: null }, {}, 'invalida'))).toEqual({ kind: 'none' });
    expect(bountyPayout(rowWith({ enabled: false, effective: false, payoutCents: null }, {}, 'apagada'))).toEqual({ kind: 'none' });
  });

  it('⛔ obedece `cappedByMarket` tal cual llega: NO lo deduce comparando cifras', () => {
    // Un servidor que mande payout < price con cappedByMarket:false es contradictorio; la pantalla
    // pinta lo que llegó (§28: obedece, no infiere) — el candado de coherencia vive en el servidor.
    const row = rowWith({ payoutCents: 100000, cappedByMarket: false }, { effectiveCents: 100000, source: 'bounty' });
    expect(bountyPayout(row)).toEqual({ kind: 'pays', cents: 100000, capped: false });
  });

  it('sin `bounty` en el DTO ⇒ none', () => {
    const row = rowWith({});
    row.pricing.bounty = null;
    expect(bountyPayout(row)).toEqual({ kind: 'none' });
  });
});
