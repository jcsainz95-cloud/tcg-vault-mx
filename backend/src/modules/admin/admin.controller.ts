import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  Ip,
  Logger,
  Optional,
  Param,
  Patch,
  Post,
  Query,
  Res,
  UseGuards,
} from '@nestjs/common';
import { NotSupplierTargetGuard } from '../../common/guards/not-supplier-target.guard';
import { OperatorCustomersOnlyGuard } from '../../common/guards/operator-customers-only.guard';
import { AdminDeniedAttempt, AuditedSuperAdmin, AuditedSuperAdminGuard } from './audited-super-admin.guard';
import { StaffControlAlertsService } from '../spend-alerts/staff-control.service';
import { Throttle } from '@nestjs/throttler';
import { Response } from 'express';
import { IsIn, IsInt, IsOptional, IsString, Min } from 'class-validator';
import { Role } from '@prisma/client';
import { Roles } from '../../common/decorators/roles.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { AdminService } from './admin.service';
import { SalesAnalyticsService } from '../sales-analytics/sales-analytics.service';
import { PERIOD_KIND_VALUES } from '../sales-analytics/sales-period';
import { ActorThrottlerGuard } from './actor-throttler.guard';
import { AuditService } from '../audit/audit.service';
import { UserAuditScope, USER_AUDIT_SCOPE_VALUES } from '../audit/audit.service';
import { BusinessException } from '../../common/business.exception';
import { parseEnumFilter } from '../../common/enum-filter';
import { parseAdminListFilters } from '../../common/admin-list-filters';
import { RefundReportsService } from '../payments/refunds/refund-reports.service';

export class UpdateKycDto {
  @IsIn(['none', 'pending', 'verified', 'rejected']) kycStatus!: string;
  @IsOptional() @IsInt() @Min(0) capPerRequestCents?: number;
  @IsOptional() @IsInt() @Min(0) capPerMonthCents?: number;
  /**
   * ⭐ v1.69 (P-78, §M6-K.4) — el motivo que **le llega al cliente** (`GET /users/me/kyc`).
   *
   * Aquí solo se declara la ESTRUCTURA (`@IsString`), para sobrevivir al `whitelist` del
   * `ValidationPipe` global. **La regla vive en `AdminService.updateUserKyc`** y es semántica, no
   * estructural: obligatorio **si y solo si** `kycStatus === 'rejected'`, 3–500 **tras `trim()`**.
   * El pipe global solo sabe dar `400`; el contrato exige `422` (`KYC_REJECTION_REASON_REQUIRED` /
   * `VALIDATION_ERROR`) — mismo patrón que `CreateAdminUserDto`.
   * ⚠️ Sin `@IsNotEmpty()`: `''` tiene que llegar al servicio para que la respuesta sea
   * `KYC_REJECTION_REASON_REQUIRED` (motivo vacío = motivo ausente) y no un `400` estructural.
   */
  @IsOptional() @IsString() rejectionReason?: string;
}

/**
 * `PATCH /admin/users/:id/status` — **la lista `['active','blocked']` es una DECISIÓN DE PRODUCTO,
 * no un espejo del schema. NO la derives de `UserStatus`.** (T-3, techlead — v2.1.9.)
 *
 * `UserStatus` tiene TRES valores: `active | blocked | deleted`. Aquí se aceptan dos **a propósito**:
 * `deleted` lo fija **exclusivamente** `DELETE /admin/users/:id` (`AdminService.deleteUser`), que hace
 * mucho más que cambiar una columna — **anonimiza la PII**, pone `passwordHash: null`, **incrementa
 * `tokenVersion`** (revoca los JWT vivos) y borra direcciones/KYC.
 *
 * El riesgo concreto que este comentario existe para evitar: el candado de residuo de
 * `enum-values-parity.spec.ts` marca las listas de enums escritas a mano como infractoras. El día que
 * alguien «termine» esa derivación y cambie esto por `@IsIn(USER_STATUS_VALUES)`, `PATCH /status`
 * podría poner `deleted` **saltándose todo `deleteUser`**: quedaría un usuario «eliminado» con su PII
 * intacta y su sesión viva. Por eso `enum-values.ts` excluye `UserStatus` explícitamente, y por eso
 * el porqué vive AQUÍ, en el call-site, y no sólo allá donde nadie lo va a leer.
 *
 * Fijado por test: `test/admin.user-status-enum.spec.ts` (rechaza `deleted` en este DTO).
 */
/** §CELULAR: `PATCH /admin/users/:id/phone`. Sin decoradores de tipo: lo valida `assertValidPhone` (422 PHONE_INVALID). */
export class UpdatePhoneDto {
  @IsOptional() phone?: unknown;
}

/** §NOMBRE-APELLIDO: `PATCH /admin/users/:id/name` `{firstName,lastName}`. Lo valida `assertFirstLastName` (400 `details.{field,reason}`). */
export class UpdateNameDto {
  @IsOptional() firstName?: unknown;
  @IsOptional() lastName?: unknown;
  /** LEGADO: un `name` suelto ⇒ 400 `use_first_last`. */
  @IsOptional() name?: unknown;
}

export class UpdateStatusDto {
  @IsIn(['active', 'blocked']) status!: 'active' | 'blocked';
}

/**
 * Alta de usuario por admin (E1, v1.7-admin-users). API_CONTRACT §M6.
 * Solo se declara la ESTRUCTURA (@IsString) para sobrevivir al whitelist del ValidationPipe;
 * la validación SEMÁNTICA (email/rol/locale/longitud de password) vive en `AdminService.createUser`
 * y lanza `422 VALIDATION_ERROR` (el contrato exige 422; el pipe global solo da 400 estructural).
 */
class CreateAdminUserDto {
  // v1.80.9 (§M6-U.6): cliente ⇒ `email` obligatorio y `username` prohibido; equipo ⇒ al revés. Solo ESTRUCTURA
  // aquí; la regla (con `details.field`/`details.rule`) vive en `AdminService.createUser`.
  @IsOptional() @IsString() email?: string;
  @IsOptional() @IsString() username?: string;
  @IsOptional() @IsString() name?: string;
  @IsOptional() firstName?: unknown;
  @IsOptional() lastName?: unknown;
  @IsString() role!: string;
  @IsOptional() @IsString() password?: string;
  @IsOptional() phone?: unknown;
  @IsOptional() @IsString() locale?: string;
}

/**
 * ⭐ v1.71 (`A5`, API_CONTRACT §M6-L · desviación `D-A5-3`) — **las llaves de query que
 * `GET /admin/users` ADMITE. Cualquier otra es `400`, no un descarte silencioso.**
 *
 * Es una lista blanca de **cinco** llaves y vive junto a su único call-site porque es la superficie
 * de **este** endpoint, no una política del backend.
 */
const ADMIN_USERS_QUERY_KEYS = ['q', 'status', 'kycStatus', 'page', 'pageSize'] as const;

/**
 * ⭐ **`?axis=` de `GET /admin/reports/pricing-brackets` — CLASE L (LITERAL), §0-Q punto 3 / §4.37.**
 *
 * *No nombra un dato persistido: nombra **qué lado del negocio agregar**, que es una pregunta sobre
 * la consulta.* Medido el 2026-09-13: `rg 'enum .*[Aa]xis' backend/prisma/schema.prisma` ⇒ **0**. Por
 * eso no hay enum que derivar **y no hay nada que citar**, porque no se está recortando nada — no es
 * clase R, y exigirle una cláusula de `PROJECT.md` sería pedirle que justifique un recorte que no
 * hizo. *(Quedar sin casilla fue **la causa** de que este eje viviera meses fuera de toda norma: `L`
 * existe desde v1.73 justamente para que no vuelva a pasar.)*
 *
 * **Declaración canónica: la línea del endpoint en `API_CONTRACT §M9`** (``axis?` (`sale | buy`;
 * omitido = ambos)`). Paridad a **dos bandas** —contrato ↔ este literal— sostenida por `C-EQ-1`.
 */
/** `?reason=` de `GET /admin/finance/shrinkage` (§M4-SHIP.17.5) — clase L (§0-Q): dos valores de `InventoryStatus`, sin enum propio. */
export const SHRINKAGE_REASON_VALUES = ['lost', 'damaged'] as const;
export const PRICING_BRACKETS_AXIS_VALUES = ['sale', 'buy'] as const;

/** M6 Usuarios: lista/ficha para vault_operator (limitado) + super_admin. */
@Controller('admin/users')
@Roles(Role.vault_operator, Role.super_admin)
@UseGuards(NotSupplierTargetGuard)
export class AdminUsersController {
  /** v1.69 (P-78): deja rastro del `AUDIT_WRITE_FAILED` en los logs del servidor — el que se come
   * el 500 tiene que poder saber POR QUÉ no escribió la bitácora. ⛔ Nunca URLs ni keys. */
  private readonly logger = new Logger(AdminUsersController.name);

  constructor(
    private readonly admin: AdminService,
    private readonly audit: AuditService,
    // 🔒 D2g (§19.30.2 (3)): AG-22. `@Optional()` solo porque los unitarios construyen el controlador a mano; en DI siempre está
    // (`AdminModule` importa `SpendAlertsModule`).
    @Optional() private readonly staffControl?: StaffControlAlertsService,
  ) {}

  /**
   * 🔒 D2g (§19.30.2 (2)) — corre el acto; si el servicio lo niega con `OWNER_ACCOUNT_PROTECTED`, deja la bitácora
   * `user.admin_action_denied {attempted, reason:'owner_protected'}` (⛔ el rechazo no depende de ella) y AG-22 🔴
   * `owner_account_denied`, y relanza el `403`.
   */
  private async ownerGuarded<T>(
    attempted: AdminDeniedAttempt,
    targetId: string,
    actor: { id: string; role: Role },
    target: { userId: string; name: string; role: Role } | null,
    act: () => Promise<T>,
  ): Promise<T> {
    try {
      return await act();
    } catch (e) {
      if (!(e instanceof BusinessException) || e.code !== 'OWNER_ACCOUNT_PROTECTED') throw e;
      try {
        await this.audit.log({
          actorUserId: actor.id,
          actorRole: actor.role,
          action: 'user.admin_action_denied',
          entityType: 'User',
          entityId: targetId,
          after: { attempted, reason: 'owner_protected' },
        });
      } catch (err) {
        this.logger.error(`user.admin_action_denied: bitácora falló (${err instanceof Error ? err.message : String(err)})`);
      }
      await this.staffControl?.report(actor.id, 'owner_account_denied', target);
      throw e;
    }
  }

  /**
   * `GET /admin/users` — **API_CONTRACT §M6-L** (`A5`, v1.71) · ARCHITECTURE §4.53.
   *
   * ### Por qué este endpoint lee la query ENTERA y no cuatro `@Query('…')` sueltos
   * Con parámetros sueltos, **una llave desconocida se descarta sin que nada falle** (desviación
   * `D-A5-3`). Eso no es tolerancia: es la puerta por la que entró el defecto que `A5` cierra — el
   * frontend publicado manda `?kycStatus=`, el servidor lo tiraba, y el operador recibía **el padrón
   * entero con cara de cola filtrada** (medido el 2026-09-12: `?kycStatus=pending` ⇒ `200`, `total`
   * idéntico al del listado sin filtrar). Leer el objeto completo es lo que permite decir `400`.
   *
   * ⚠️ **ACOTADO A ESTE ENDPOINT, a propósito.** ⛔ No se convierte en regla global de «rechazar toda
   * query desconocida» sin pasar por el arquitecto: rompería clientes en rutas que hoy toleran
   * parámetros de más (`D-A5-3`).
   *
   * ### La paginación NO cambia (conducta publicada, §M6)
   * `page` default `1` normalizado a ≥ 1; `pageSize` default `20` **acotado** a `[1,100]`. Un
   * `pageSize` fuera de rango **no es error**: se acota. Se documentó tal cual está, y se queda.
   */
  @Get()
  list(@Query() query: Record<string, unknown>, @CurrentUser('role') role: Role) {
    for (const [key, value] of Object.entries(query)) {
      if (!(ADMIN_USERS_QUERY_KEYS as readonly string[]).includes(key)) {
        throw BusinessException.badRequest('VALIDATION_ERROR', `unknown query parameter '${key}'`, {
          field: key,
          allowed: [...ADMIN_USERS_QUERY_KEYS],
        });
      }
      // `?q=a&q=b` llega como array: un parámetro REPETIDO tampoco se descarta en silencio (leerlo
      // como `undefined` sería exactamente el mismo daño con otro disfraz).
      if (typeof value !== 'string') {
        throw BusinessException.badRequest('VALIDATION_ERROR', `query parameter '${key}' must appear once`, {
          field: key,
        });
      }
    }

    const raw = query as Record<string, string | undefined>;
    return this.admin.listUsers({
      q: raw.q,
      status: raw.status,
      // ⭐ §M6-L.3: cadena vacía ≡ ausente (el `Select` en «Todas» manda `?kycStatus=`), y el valor
      // fuera del enum es `400` — nunca una lista sin filtrar. La validación vive en el servicio,
      // que es quien arma el `where`: así ningún camino puede colar un valor crudo a Prisma.
      kycStatus: raw.kycStatus,
      page: Math.max(1, parseInt(raw.page ?? '1', 10) || 1),
      pageSize: Math.min(100, Math.max(1, parseInt(raw.pageSize ?? '20', 10) || 20)),
      // §FICHA-CLIENTE (B-1): el operador solo ve clientes.
      customersOnly: role === Role.vault_operator,
    });
  }

  /**
   * Alta de usuario por rol (E1, v1.7-admin-users). super_admin-only, auditado `user.create`,
   * NO money-out. API_CONTRACT §M6. La contraseña (autogen o provista) NUNCA entra al AuditLog.
   */
  @Post()
  @HttpCode(201)
  // ⭐ v1.80.9 (§M6-U.6, D-STF-1): solo `super_admin`, y el rechazo a `vault_operator` es 403 **con** fila
  // `user.admin_action_denied` (antes `@Roles(Role.super_admin)`: 403 sin bitácora).
  @AuditedSuperAdmin('create')
  @UseGuards(AuditedSuperAdminGuard)
  async createUser(
    @Body() dto: CreateAdminUserDto,
    @CurrentUser() user: { id: string; role: Role },
  ) {
    const res = await this.admin.createUser(dto);
    await this.audit.log({
      actorUserId: user.id,
      actorRole: user.role,
      action: 'user.create',
      entityType: 'User',
      entityId: res.user.id,
      // SEGURIDAD: NUNCA la contraseña (temp o provista). Solo metadatos no sensibles.
      after: {
        role: res.user.role,
        // v1.80.9 (§M6-U.6): quién es (`username`) y si tiene correo. ⛔ Nunca la contraseña.
        username: res.user.username,
        hasEmail: res.user.email !== null,
        emailVerified: res.user.emailVerified,
        authProvider: res.user.authProvider,
        mustChangePassword: res.mustChangePassword,
      },
    });
    // 🔒 D2g (§19.30.2 (3)): AG-22 `staff_created` post-commit (🔴 si creó un súper-admin; el dueño ⇒ no-op; cliente ⇒ nada).
    await this.staffControl?.report(user.id, 'staff_created', { userId: res.user.id, name: res.user.name, role: res.user.role });
    return res;
  }

  @Get(':id')
  @UseGuards(OperatorCustomersOnlyGuard)
  get(@Param('id') id: string, @CurrentUser('role') role: Role) {
    // SEC-A4: la proyección de PII depende del rol (operador recibe ficha reducida).
    return this.admin.getUser(id, role);
  }

  /**
   * Actividad / auditoría por usuario (F1, v1.7-admin-users). API_CONTRACT §M6.
   * Roles: super_admin (completo, con `ip`) y vault_operator (reducido, sin `ip`) — cubierto por
   * el guard de clase. `scope` default `target`. NUNCA expone before/after. 404 si no existe.
   */
  @Get(':id/audit')
  @UseGuards(OperatorCustomersOnlyGuard)
  userAudit(
    @Param('id') id: string,
    @CurrentUser('role') role: Role,
    @Query('scope') scope = 'target',
    @Query('page') page = '1',
    @Query('pageSize') pageSize = '20',
  ) {
    // `EQ-D1` · clase **R** (§0-Q): ausente/vacío ⇒ el default declarado `target`; token del dominio
    // ⇒ filtra; fuera de dominio ⇒ `400` (antes se **clampaba** en silencio a `target`).
    const normalizedScope: UserAuditScope =
      parseEnumFilter('scope', scope, USER_AUDIT_SCOPE_VALUES) ?? 'target';
    return this.audit.listForUser({
      userId: id,
      scope: normalizedScope,
      role,
      page: Math.max(1, parseInt(page, 10) || 1),
      pageSize: Math.min(100, Math.max(1, parseInt(pageSize, 10) || 20)),
    });
  }

  @Patch(':id/kyc')
  @Roles(Role.super_admin)
  async updateKyc(
    @Param('id') id: string,
    @Body() dto: UpdateKycDto,
    @CurrentUser() user: { id: string; role: Role },
  ) {
    const res = await this.admin.updateUserKyc(
      id,
      dto.kycStatus,
      dto.capPerRequestCents,
      dto.capPerMonthCents,
      user.id,
      dto.rejectionReason,
    );
    await this.audit.log({
      actorUserId: user.id,
      actorRole: user.role,
      action: 'user.kyc.update',
      entityType: 'User',
      entityId: id,
      // ⭐ v1.69 (P-78, §M6-K.4): **el motivo va en el `after`**, y ya NO se vuelca el DTO crudo.
      // El motivo lo escribe un admin sobre un documento: es la DECISIÓN DE NEGOCIO, no PII del
      // cliente — precedente idéntico en `buylist.item.reject`, que mete `reason` en su `after`.
      // Se toma de `res` (la fila persistida) y no de `dto`: así la bitácora guarda el valor
      // **normalizado** (`trim()`) que el cliente va a leer, no el que llegó por el cable. Los
      // topes se conservan cuando el admin los tocó: son una decisión comercial auditada (§M6).
      after: {
        kycStatus: dto.kycStatus,
        ...(dto.capPerRequestCents !== undefined
          ? { capPerRequestCents: dto.capPerRequestCents }
          : {}),
        ...(dto.capPerMonthCents !== undefined ? { capPerMonthCents: dto.capPerMonthCents } : {}),
        ...(res.rejectionReason ? { rejectionReason: res.rejectionReason } : {}),
      },
    });
    return res;
  }

  /**
   * ⭐⭐ **v1.69 (P-78, BK-1) — `GET /admin/users/:id/kyc/ine-links`. `super_admin` ÚNICAMENTE.**
   * API_CONTRACT §M6-K.2 · ARCHITECTURE §3.4.c/§4.49.
   *
   * Dos enlaces prefirmados de **vida corta** (frente y reverso del INE), **auditados con fallo
   * cerrado**. ⛔ `vault_operator` ⇒ `403`: la decisión (a) del dueño es literal —*«las imágenes solo
   * yo las veo»*— y **el candado se verifica LLAMANDO con un token de operador**, no leyendo este
   * decorador (candado K-1).
   *
   * **`@Throttle` 10/min** y no el global de 300: 10 llamadas por minuto es un ritmo **humano** de
   * revisión. No es solo anti-abuso — junto con la bitácora es el **control de volumen**: un volcado
   * masivo de identidades deja una fila por acto, es ruidoso y es consultable. *No impedimos que el
   * dueño mire a sus clientes; hacemos que mirar deje huella.*
   * ⭐ **Y el tope cuelga del ACTOR, no de la IP** (`ActorThrottlerGuard`, hallazgo de `seguridad`):
   * la amenaza es **una sesión de `super_admin` abusada**, que cambia de IP cuando quiere — y el eje
   * de IP es justo el que `P-RL-1` (ALTA, abierto) esquiva falsificando `X-Forwarded-For`.
   *
   * **`Cache-Control: no-store`** (hallazgo de `seguridad`): esta respuesta transporta **dos
   * credenciales portadoras** —quien tenga las URLs tiene las imágenes, sin sesión—, así que no puede
   * quedarse en una caché intermedia, en un proxy corporativo ni en el disco del navegador. El
   * contrato ya exige `no-store` para `orders/guest/track`, que transporta **menos** que esto.
   *
   * ⛔ **SIN `@MoneyOut()`**, y es deliberado: aquí no sale dinero. Colgarlo del guard de dinero
   * sería tomar prestada una autoridad que no le toca y **ensuciar la señal** que ese guard existe
   * para marcar.
   *
   * ### ⛔⛔ FALLO CERRADO — el orden de estas cuatro líneas ES la norma (§M6-K.2.4)
   * `firmar → await audit.log → responder`. Firmar **no es el acto auditable** (es local, no toca
   * R2, no deja huella), así que auditar antes registraría miradas que quizá no ocurran. **Lo que
   * hace cerrado el fallo es que el `await` está en el camino de la respuesta:** si la fila no se
   * escribe, `res` **nunca se devuelve** — y una URL prefirmada que nadie recibió no es una fuga.
   *
   * **El `try/catch` de aquí NO traga, y por eso está permitido.** §M6-K.2.4 prohíbe el `try/catch`
   * que se come el error, el `void` y el `.catch(() => {})`. Éste **convierte** el fallo en el
   * código estable que el contrato exige (`500 AUDIT_WRITE_FAILED`) y **vuelve a lanzar**: el 200 es
   * inalcanzable si la bitácora falló. *Auditoría «best effort» en una superficie de PII es
   * auditoría opcional, y una auditoría opcional se apaga sola el día que la BD va lenta.*
   * ⚠️ Un test que solo comprueba que la fila se escribe **no distingue** «falla cerrado» de «falla
   * abierto y nadie lo vio»: el candado K-3 fuerza el fallo de `auditLog.create` y exige `500` **y**
   * un cuerpo **sin ninguna `url`**.
   */
  @Get(':id/kyc/ine-links')
  @Roles(Role.super_admin)
  @UseGuards(ActorThrottlerGuard)
  @Throttle({ default: { ttl: 60_000, limit: 10 } })
  @Header('Cache-Control', 'no-store')
  @Header('X-Robots-Tag', 'noindex, nofollow')
  async ineLinks(
    @Param('id') id: string,
    @CurrentUser() user: { id: string; role: Role },
    @Ip() ip: string,
  ) {
    const { links, ttl } = await this.admin.ineLinksUnaudited(id);
    try {
      await this.audit.log({
        actorUserId: user.id,
        // Redundante a propósito: si mañana el rol de esta persona cambia, la fila vieja sigue
        // diciendo CON QUÉ AUTORIDAD se miró.
        actorRole: user.role,
        action: 'user.kyc.reveal_ine',
        // ⚠️ `'User'` y NO `'KycProfile'`: así la fila aparece en
        // `GET /admin/users/:id/audit?scope=target`, que es LA pantalla donde alguien va a preguntar
        // «¿quién ha mirado la identidad de esta persona?».
        entityType: 'User',
        entityId: id,
        ip,
        // ⛔ Ni keys, ni URLs firmadas, ni bucket: una URL prefirmada es una CREDENCIAL PORTADORA, y
        // guardarla en una fila de BD es guardar la llave junto a la puerta. Solo QUÉ documentos se
        // emitieron y CON QUÉ VIDA.
        // ⭐ v1.70 (C10(c)): `expiresInSeconds` es el TTL **EFECTIVO** (el que rigió tras el clamp),
        // tomado de la MISMA resolución con la que se firmaron las URLs — nunca la constante 120.
        // Y cuando hubo recorte, la fila lo dice: `ttlClamped`/`ttlRequested` solo viajan entonces
        // (sin recorte la fila no engorda). *Un log rota; una fila no.*
        after: {
          documents: ['front', 'back'],
          expiresInSeconds: ttl.seconds,
          ...(ttl.clamped ? { ttlClamped: true, ttlRequested: ttl.requested } : {}),
        },
      });
    } catch (err) {
      this.logger.error(
        `AUDIT_WRITE_FAILED on user.kyc.reveal_ine (actor=${user.id}, target=${id}): ${
          err instanceof Error ? err.message : String(err)
        }`,
      );
      throw BusinessException.internal(
        'AUDIT_WRITE_FAILED',
        'Could not record the INE access in the audit log; the links were discarded',
      );
    }
    return links;
  }

  /** §CELULAR: corrige el celular de un cliente. Misma validación que `PATCH /users/me`; no vacía; auditoría enmascarada. */
  @Patch(':id/phone')
  @Roles(Role.super_admin)
  async updatePhone(
    @Param('id') id: string,
    @Body() dto: UpdatePhoneDto,
    @CurrentUser() user: { id: string; role: Role },
  ) {
    // I-2: celular y auditoría en UNA transacción (si la bitácora falla, el celular no cambia).
    const res = await this.admin.updateUserPhone(id, dto.phone, (tx, r) =>
      this.audit.log(
        {
          actorUserId: user.id,
          actorRole: user.role,
          action: 'user.phone.update',
          entityType: 'User',
          entityId: id,
          before: { phone: r.previousMasked },
          after: { phone: r.phoneMasked },
        },
        tx,
      ),
    );
    return { id, phone: res.phone, phoneRequired: false };
  }

  /** §FICHA-CLIENTE: corrige el nombre de un cliente (super_admin, como el celular). Auditoría antes/después en la misma tx. */
  @Patch(':id/name')
  @Roles(Role.super_admin)
  async updateName(
    @Param('id') id: string,
    @Body() dto: UpdateNameDto,
    @CurrentUser() user: { id: string; role: Role },
  ) {
    const res = await this.admin.updateUserName(id, dto, (tx, r) =>
      this.audit.log(
        { actorUserId: user.id, actorRole: user.role, action: 'user.name.update', entityType: 'User', entityId: id, before: { name: r.previous, firstName: r.previousFirstName, lastName: r.previousLastName }, after: { name: r.name, firstName: r.firstName, lastName: r.lastName } },
        tx,
      ),
    );
    return { id, name: res.name, firstName: res.firstName, lastName: res.lastName };
  }

  @Patch(':id/status')
  @Roles(Role.super_admin)
  async updateStatus(
    @Param('id') id: string,
    @Body() dto: UpdateStatusDto,
    @CurrentUser() user: { id: string; role: Role },
  ) {
    const target = await this.admin.staffTargetOf(id);
    // 🔒 D2g (§19.30.2 (2)): la cuenta del dueño ⇒ `403 OWNER_ACCOUNT_PROTECTED` SIEMPRE (también si es él mismo).
    const res = await this.ownerGuarded('status', id, user, target, () => this.admin.updateUserStatus(id, dto.status));
    await this.audit.log({
      actorUserId: user.id,
      actorRole: user.role,
      action: 'user.status.update',
      entityType: 'User',
      entityId: id,
      after: { status: dto.status },
    });
    await this.staffControl?.report(user.id, 'staff_status_changed', target);
    return res;
  }

  /**
   * Reset de contraseña por admin (M6, super_admin) — SIN correo. API_CONTRACT §M6.
   * La contraseña temporal se devuelve UNA vez y NUNCA se registra en el AuditLog (solo el
   * hecho: quién reseteó a quién y cuándo). No es dinero saliente.
   */
  @Post(':id/reset-password')
  @HttpCode(200)
  // ⭐ v1.80.9 (§M6-U.6, D-STF-1): 403 + fila `user.admin_action_denied {attempted:'reset_password'}` a `vault_operator`.
  @AuditedSuperAdmin('reset_password')
  @UseGuards(AuditedSuperAdminGuard)
  async resetPassword(@Param('id') id: string, @CurrentUser() user: { id: string; role: Role }) {
    const target = await this.admin.staffTargetOf(id);
    // 🔒 D2g (§19.30.2 (2)): destino dueño ∧ actor ≠ destino ⇒ `403 OWNER_ACCOUNT_PROTECTED`.
    const res = await this.ownerGuarded('reset_password', id, user, target, () => this.admin.resetPassword(id, user.id));
    await this.audit.log({
      actorUserId: user.id,
      actorRole: user.role,
      action: 'user.reset_password',
      entityType: 'User',
      entityId: id,
      // SEGURIDAD: NUNCA se guarda la contraseña temporal en el before/after.
    });
    await this.staffControl?.report(user.id, 'staff_password_reset', target);
    return res;
  }

  /**
   * Borrado híbrido hard/soft (M6, super_admin). API_CONTRACT §M6. Auditado con `mode`
   * (sin volcar PII). 409 CANNOT_DELETE_SELF.
   */
  @Delete(':id')
  @Roles(Role.super_admin)
  async deleteUser(
    @Param('id') id: string,
    @CurrentUser() user: { id: string; role: Role },
    @Query('forfeitStoreCredit') forfeit?: string,
  ) {
    // §CREDITO-TIENDA §7: bandera estricta (un valor raro no se adivina: es la renuncia a un saldo).
    if (forfeit !== undefined && forfeit !== 'true' && forfeit !== 'false') {
      throw BusinessException.badRequest('VALIDATION_ERROR', 'forfeitStoreCredit must be true or false', { field: 'forfeitStoreCredit' });
    }
    const target = await this.admin.staffTargetOf(id);
    // 🔒 D2g (§19.30.2 (2)): `409 CANNOT_DELETE_SELF` primero (sin cambio); luego la cuenta del dueño ⇒ `403`.
    const res = await this.ownerGuarded('delete', id, user, target, () =>
      this.admin.deleteUser(id, user.id, { forfeitStoreCredit: forfeit === 'true' }),
    );
    await this.audit.log({
      actorUserId: user.id,
      actorRole: user.role,
      action: 'user.delete',
      entityType: 'User',
      entityId: id,
      after: { mode: res.mode },
    });
    await this.staffControl?.report(user.id, 'staff_deleted', target);
    return res;
  }
}

/** M7 Finanzas: solo super_admin. */
@Controller('admin/finance')
@Roles(Role.super_admin)
export class AdminFinanceController {
  constructor(
    private readonly admin: AdminService,
    private readonly refundReports: RefundReportsService,
  ) {}

  /** 🔒 v1.80.3 (§M4-SHIP.17.5 (3)) — la MERMA POR ACTOR: la ENTRADA a `lost|damaged` se cuenta UNA vez. */
  @Get('shrinkage')
  @Header('Cache-Control', 'no-store')
  shrinkage(
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('actorUserId') actorUserId?: string,
    @Query('reason') reason?: string,
    @Query('page') page = '1',
    @Query('pageSize') pageSize = '25',
  ) {
    const f = parseAdminListFilters({ page, pageSize, from, to });
    const r = parseEnumFilter('reason', reason, SHRINKAGE_REASON_VALUES);
    return this.refundReports.shrinkage({ from: f.dateRange?.gte, to: f.dateRange?.lte, actorUserId: actorUserId || undefined, reason: r, page: f.page, pageSize: f.pageSize });
  }

  @Get('pnl')
  pnl(@Query('from') from?: string, @Query('to') to?: string, @Query('kind') kind?: string) {
    // v1.95⟨pnl-finanzas⟩ (§M10-IVA.8-bis C): campos planos SIN cambio + `statement` derivado (aditivo).
    // §REPORTES-CEO F2a: `kind` (enum §0-Q, vacío = span) y, con `from/to` YMD, `period/previousPeriod/previous/comparison`.
    return this.admin.pnlReport(from, to, parseEnumFilter('kind', kind, PERIOD_KIND_VALUES));
  }

  @Get('inventory-value')
  inventoryValue() {
    return this.admin.inventoryValue();
  }

  @Get('custody-value')
  custodyValue() {
    return this.admin.custodyValue();
  }

  @Get('iva')
  iva(@Query('from') from?: string, @Query('to') to?: string) {
    return this.admin.ivaReport(from, to);
  }

  @Get('export.csv')
  @Header('Content-Type', 'text/csv')
  async exportCsv(
    @Res() res: Response,
    @Query('report') report = 'pnl',
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    const csv = await this.admin.exportCsv(report, from, to);
    res.setHeader('Content-Disposition', `attachment; filename="${report}.csv"`);
    res.send(csv);
  }
}

/** M9 Reportes: solo super_admin. */
@Controller('admin/reports')
@Roles(Role.super_admin)
export class AdminReportsController {
  constructor(
    private readonly admin: AdminService,
    private readonly sales: SalesAnalyticsService,
  ) {}

  /**
   * 💰 §AN (API_CONTRACT §15.1) — pestaña «Ventas» de M9. `super_admin` por la clase (⛔ el operador no ve dinero, 613).
   * Días de México resueltos en el servidor (§15.2); `400 VALIDATION_ERROR` sin `details.value`.
   */
  @Get('sales')
  @Header('Cache-Control', 'no-store')
  salesReport(
    @Query('preset') preset?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('groupBy') groupBy?: string,
    @Query('topSort') topSort?: string,
    @Query('kind') kind?: string,
  ) {
    return this.sales.report({ preset, from, to, groupBy, topSort, kind }, new Date());
  }

  /**
   * 💰 §15.7 — el CSV de la tabla por día/semana/mes (pesos con dos decimales, AN-1.1). ⚠️ Sin `?topSort=`: el CSV no
   * lleva «lo más vendido» (§15.7 lo prohíbe), así que el orden no cambiaría ni un byte — declararlo sería un eje que
   * valida y no hace nada (C-EQ-1 «filtra» no observable). Discrepancia con §15.2 anotada para el arquitecto.
   */
  @Get('sales/export.csv')
  @Header('Cache-Control', 'no-store')
  async salesCsv(
    @Res() res: Response,
    @Query('preset') preset?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('groupBy') groupBy?: string,
  ) {
    const csv = await this.sales.csv({ preset, from, to, groupBy }, new Date());
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${csv.filename}"`);
    res.send(csv.body);
  }

  /** 💰 §15.5 — tarjeta «Ventas de hoy» del tablero (⛔ no sale de `/admin/dashboard`, que es `vault_operator+`). */
  @Get('sales/today')
  @Header('Cache-Control', 'no-store')
  salesToday() {
    return this.sales.today(new Date());
  }

  /** §REPORTES-A 8-ter (2): solo conteos (`users, salesSettled, buylistPaid, withdrawalsNoDispute, goals`) ⇒ `staff`; sin ningún `*Cents`. */
  @Roles(Role.vault_operator, Role.super_admin)
  @Get('launch-metrics')
  launchMetrics(@Query('from') from?: string, @Query('to') to?: string) {
    return this.admin.launchMetrics(from, to);
  }

  /**
   * v2.0 (P-48, §4.36.7c / PROJECT §N.8, criterio 95) — INSTRUMENTACIÓN de la curva: agrega las
   * operaciones CONSUMADAS por eje × `MarketBracket` (escala FIJA, independiente de la curva). Es lo
   * que evita que la calibración vuelva a ser una corazonada. v2.0 RECOLECTA; NO CALIBRA (§N.10).
   */
  @Get('pricing-brackets')
  pricingBrackets(
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('axis') axis?: string,
  ) {
    // ⭐ `D-EQ-2` (v1.73) — §0-Q completo en el helper ÚNICO. Aquí vivía un `throw` propio con
    // `422` (es QUERY ⇒ `400`, punto 2) que además NO descartaba el vacío: `?axis=` y `?axis=%20`
    // —lo que manda un `Select` en «Ambos»— daban error en vez del listado sin filtrar. El helper
    // resuelve las cuatro conductas de una vez y acota el eco del valor, que el `throw` no acotaba.
    const parsedAxis = parseEnumFilter('axis', axis, PRICING_BRACKETS_AXIS_VALUES);
    return this.admin.pricingBrackets(from, to, parsedAxis);
  }

  @Get('export.csv')
  @Header('Content-Type', 'text/csv')
  async exportCsv(
    @Res() res: Response,
    @Query('report') report = 'pnl',
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    const csv = await this.admin.exportCsv(report, from, to);
    res.setHeader('Content-Disposition', `attachment; filename="${report}.csv"`);
    res.send(csv);
  }
}

/** Dashboard (~8 tarjetas): vault_operator+ (dinero solo super_admin). */
@Controller('admin/dashboard')
@Roles(Role.vault_operator, Role.super_admin)
export class AdminDashboardController {
  constructor(private readonly admin: AdminService) {}

  @Get()
  dashboard(
    @CurrentUser('role') role: Role,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    return this.admin.dashboard(role, from, to);
  }
}
