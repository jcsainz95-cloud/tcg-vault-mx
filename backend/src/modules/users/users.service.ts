import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import { AuthProvider, KycStatus, NameSource, Prisma, Role, UserStatus } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { BusinessException } from '../../common/business.exception';
import { SettingsService } from '../settings/settings.service';
import { SettingKey } from '../settings/settings.constants';
import { PiiCryptoService } from '../../common/crypto/pii-crypto.service';
import { maskClabe, maskRfc } from '../../common/crypto/pii-mask';
import { MAIL_PORT, MailPort } from '../mail/mail.port';
import { isOwnerAccount } from '../spend-alerts/owner';
import { clabeChangedTemplate } from '../payments/refunds/mail/refund-notice.templates';
import { monthCommittedGrossCents } from '../../common/buylist-aml';
import { UploadsService } from '../uploads/uploads.service';
import {
  AddressDto,
  BillingProfileDto,
  UpdateAddressDto,
  UpdateKycDto,
  UpdateMeDto,
} from './dto/users.dto';
import { assertPersonName, assertFirstLastName, assertRecipientFirstLast, nameFields } from './person-name';
import { AddressDTO, toAddressDTO } from './address-dto';
import { blankToNull } from './address-rules';
import { assertValidPhone, isValidMxPhone } from './phone-mx';
import { PostalCodeService } from '../shipping-provider/geo/postal-code';
import { AuditService } from '../audit/audit.service';
import { addressPlaceKey } from './address-place-key';
import { isAccountSetupPending } from '../auth/account-setup';

/**
 * ⭐ v1.116 (§4-G.9c): espacio del candado consultivo de la LIBRETA por usuario (`pg_advisory_xact_lock(ns, hashtext(userId))`).
 * Serializa «¿ya existe este lugar? → alta» entre dos reclamos simultáneos del mismo usuario (sin índice único ⇒ sin migración).
 * ⭐ v1.116.1 (PT-CHK-2/3, TL-CHK-3): lo toman TODAS las escrituras de la libreta que pueden tocar `isDefault` (alta y edición
 * del cliente, alta desde el reclamo) ⇒ dos `isDefault:true` a la vez dejan una sola predeterminada.
 */
export const ADDRESS_BOOK_GATE_NAMESPACE = 88_120_116;

/**
 * ⭐ v1.116.1 (§4-G.9c) — UNA transacción cuya 1.ª sentencia es el candado de la libreta del usuario. Función de módulo (no
 * solo método) desde v1.117 (§CTA.4 paso 5-bis): `account-setup` y el enlace con Google (AUTH-PRE-1) dejan la libreta sin
 * predeterminada bajo EL MISMO candado, en la misma transacción que su escritura de `User`. ⛔ Una sola implementación.
 */
export function withAddressBookLock<T>(
  prisma: Pick<PrismaService, '$transaction'>,
  userId: string,
  fn: (tx: Prisma.TransactionClient) => Promise<T>,
): Promise<T> {
  return prisma.$transaction(async (tx) => {
    await lockAddressBook(tx, userId);
    return fn(tx);
  });
}

/**
 * 🔒 v1.117.2 (API_CONTRACT §CTA.13 «Orden de candados»): el candado de la libreta DENTRO de una transacción que ya tiene el de la
 * cuenta (`withAccountGate`) — cuenta → libreta, nunca al revés. Lo usan el 5-bis de `account-setup`, `reset-password`,
 * `verify-email` (`newPassword`) y el enlace con Google. ⛔ La misma sentencia que `withAddressBookLock`.
 */
export async function lockAddressBook(tx: Prisma.TransactionClient, userId: string): Promise<void> {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(${ADDRESS_BOOK_GATE_NAMESPACE}::int, hashtext(${userId}))`;
}

/**
 * 🔒 v1.117 §CTA.4 paso 5-bis (v1.117.2: UNA implementación para las cuatro vías que prueban el buzón — `account-setup`,
 * `reset-password`, `verify-email` con `newPassword` y el enlace con Google; TL-CTA-1): lo cargado antes de probar el buzón no
 * queda como destino por defecto de un retiro. Dentro de la tx del candado de la cuenta; toma el de la libreta DESPUÉS (cuenta →
 * libreta). Con una sola dirección, el checkout la sigue autoseleccionando.
 */
export async function clearDefaultAddressAfterInboxProof(tx: Prisma.TransactionClient, userId: string): Promise<void> {
  await lockAddressBook(tx, userId);
  await tx.address.updateMany({ where: { userId, isDefault: true }, data: { isDefault: false } });
}

/** Resultado del alta interna desde un reclamo (§4-G.9c). `invalid` lo registra el llamador; `duplicate` no es un fallo. */
export type ClaimAddressResult =
  | { created: true; addressId: string; isDefault: boolean }
  | { created: false; reason: 'invalid' | 'duplicate' };

/** Texto no vacío tras recortar (la regla de `POST /users/me/addresses` para line1/city/state/postalCode/phone). */
const filled = (v: unknown): v is string => typeof v === 'string' && v.trim().length > 0;

/** `BillingProfileDTO` del contrato §11 (v1.67.1): seis campos, `rfcMasked` y nada más. */
export interface BillingProfileDTO {
  rfcMasked: string;
  razonSocial: string;
  regimenFiscal: string;
  usoCfdi: string;
  postalCode: string;
  email: string;
}

/** Valida CLABE mexicana (18 dígitos numéricos). Validación estructural. */
export function isValidClabe(clabe: string): boolean {
  return /^\d{18}$/.test(clabe);
}

@Injectable()
export class UsersService {
  private readonly logger = new Logger(UsersService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
    private readonly pii: PiiCryptoService,
    // ⭐ v1.69 (P-78, BK-4 · §M6-K.4.1): borrar del bucket la imagen de INE **sustituida**, en el
    // mismo flujo que la sustituye. Sin esto, cada re-subida deja PII que ninguna purga alcanza.
    private readonly uploads: UploadsService,
    // 🔒 v1.80.3 (SEC-SHIP-A3): `AV-16` al cambiar la CLABE. `@Optional()`: los unitarios construyen el servicio a
    // mano y el correo es best-effort (⛔ un fallo del correo NO puede hacer fallar el `PUT`).
    @Optional() @Inject(MAIL_PORT) private readonly mail?: MailPort,
    // ⭐ v1.81 (M-64): la lista de colonias por CP. `@Optional()` por el mismo motivo que el correo (unitarios a
    // mano); sin él, crear/editar una dirección con colonia LANZA (⛔ nunca se guarda sin validar).
    @Optional() private readonly postalCodes?: PostalCodeService,
    // ⭐ v1.116 (§4-G.9c): bitácora `address.create_from_claim` en la MISMA tx que el alta. TL-CHK-7: ⛔ sin `@Optional()` —
    // en la app el proveedor es obligatorio (`AuditModule` es global) y, si faltara, Nest falla al arrancar en vez de que
    // cada alta desde un reclamo lance y el reclamo la trague como `skipped(…,'error')`. El `?` es solo de posición: los
    // unitarios construyen el servicio a mano. Candado: `test/tech-debt-backend.spec.ts` «TL-CHK-7».
    private readonly audit?: AuditService,
  ) {}

  // ================================================================ 🔒 setClabe — EL escritor de la CLABE

  /**
   * 🔒 v1.80.3 (SEC-SHIP-A3, API_CONTRACT §M4-SHIP.17.3) — **el único escritor** de `KycProfile.clabeEnc|clabeHmac|
   * clabeUpdatedAt` (candado estático `C-CLABE-1`). Lo llaman `PUT /users/me/kyc`, el alta de buylist y cualquier
   * otro camino que escriba la CLABE. Dentro de la tx del llamador:
   *  1. garantiza la fila (`upsert` vacío: ⛔ sin columnas de CLABE) y la toma `FOR UPDATE` — serializa con `paid`
   *     de la cubeta SPEI, que lee `clabeHmac` bajo el mismo candado;
   *  2. índice ciego igual al vigente ⇒ **no escribe nada** (ni fecha, ni bitácora, ni aviso) ⇒ `null`;
   *  3. distinto (o no había) ⇒ `clabeEnc`, `clabeHmac`, `clabeUpdatedAt = now`, bitácora `kyc.clabe_changed`
   *     (`entityType='User'`, `after:{ previousMasked, newMasked }` — ⛔ nunca la CLABE) y devuelve el cambio para
   *     que el llamador mande `AV-16` **post-commit** (`notifyClabeChanged`).
   * La CLABE ya viene validada (`isValidClabe`) por el llamador; aquí se vuelve a comprobar por forma (un solo sitio).
   */
  /**
   * 🔒 v1.80.7 (punto 19, `C-CLABE-1`) — el SEGUNDO y último escritor de la CLABE: la anonimización del borrado suave
   * de cuenta (C20/PII, `AdminService.deleteUser`). **Solo nulos** (`clabeEnc` ∧ `clabeHmac`), ⛔ sin `clabeUpdatedAt`
   * (no es un cambio de CLABE), ⛔ sin `AV-16`, sin bitácora propia (la del borrado la escribe quien borra). Con CLABE
   * nula, `paid` de la cubeta ⇒ `422 CLABE_NOT_ON_FILE`. Sin expediente ⇒ no-op (`count 0` no es error).
   */
  async eraseClabe(tx: Prisma.TransactionClient, userId: string): Promise<void> {
    await tx.kycProfile.updateMany({ where: { userId }, data: { clabeEnc: null, clabeHmac: null } });
  }

  async setClabe(
    tx: Prisma.TransactionClient,
    userId: string,
    clabe: string,
    actor: { id: string; role: Role },
  ): Promise<ClabeChange | null> {
    if (!isValidClabe(clabe)) {
      throw BusinessException.validation('CLABE_INVALID', 'CLABE must be 18 digits');
    }
    await tx.kycProfile.upsert({ where: { userId }, create: { userId }, update: {} });
    await tx.$queryRaw`SELECT id FROM "KycProfile" WHERE "userId" = ${userId} FOR UPDATE`;
    const current = await tx.kycProfile.findUniqueOrThrow({
      where: { userId },
      select: { clabeEnc: true, clabeHmac: true },
    });
    const newHmac = this.pii.clabeBlindIndex(clabe);
    if (current.clabeHmac && this.pii.blindIndexEquals(current.clabeHmac, newHmac)) return null;
    const now = new Date();
    const previousMasked = maskClabe(this.pii.tryDecryptOptional(current.clabeEnc).value) ?? null;
    const newMasked = maskClabe(clabe) as string;
    await tx.kycProfile.update({
      where: { userId },
      data: { clabeEnc: this.pii.encrypt(clabe), clabeHmac: newHmac, clabeUpdatedAt: now },
    });
    await tx.auditLog.create({
      data: {
        actorUserId: actor.id,
        actorRole: actor.role,
        action: 'kyc.clabe_changed',
        entityType: 'User',
        entityId: userId,
        after: { previousMasked, newMasked },
      },
    });
    return { userId, previousMasked, newMasked, changedAt: now };
  }

  /** `AV-16` — post-commit, best-effort, al `User.email` de la cuenta. Sin sello: el cambio es el hecho (§17.3). */
  async notifyClabeChanged(change: ClabeChange | null): Promise<void> {
    if (!change || !this.mail) return;
    try {
      const user = await this.prisma.user.findUnique({
        where: { id: change.userId },
        select: { email: true, locale: true, anonymizedAt: true },
      });
      if (!user || user.anonymizedAt) return;
      // v1.80.9 (D-STF-2, §M6-U.8 (a) E-4): cuenta sin correo ⇒ se omite con aviso, sin error ni reintento.
      if (!user.email) {
        this.logger.warn(`AV-16 omitido para ${change.userId}: la cuenta no tiene correo`);
        return;
      }
      await this.mail.send({
        ...clabeChangedTemplate(
          { previousMasked: change.previousMasked, newMasked: change.newMasked, changedAt: change.changedAt },
          user.locale,
        ),
        to: user.email,
      });
    } catch (err) {
      this.logger.error(`AV-16 falló para ${change.userId}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  /**
   * v1.67 (contrato §1 `GET /users/me`) — la ÚNICA proyección del perfil propio; `GET` y `PATCH`
   * devuelven exactamente esta forma (D-CTA-2: el PATCH respondía 6 campos y el front necesitaba
   * `nameSource`/`hasPassword` de vuelta sin segunda llamada).
   *
   * - `hasPassword = passwordHash != null`. ⛔ Retira la heurística de v1.1 («ocultar "cambiar
   *   contraseña" cuando `authProvider=google`»): es falsa tras un reset admin o un `forgot-password`
   *   sobre una cuenta Google, y falsa al revés para una cuenta `local` enlazada a Google. Es lo único
   *   que decide la sección de contraseña del perfil.
   * - `nameSource`: `user` | `google` | `derived` (§4.47.5). Con `derived` el front pinta «Revisa tu
   *   nombre»; el dato se sigue mostrando.
   * - `mustChangePassword`: banner persistente de la pantalla de cambio. `GET /users/me` está en la
   *   allowlist del `PasswordChangeRequiredGuard`; el `PATCH` no.
   * El hash NUNCA sale: se reduce a un booleano aquí mismo.
   */
  private toMeDTO(user: {
    id: string;
    email: string | null;
    username: string | null;
    lockNoticeAt: Date | null;
    name: string;
    firstName: string | null;
    lastName: string | null;
    nameSource: NameSource;
    phone: string | null;
    role: Role;
    locale: string;
    status: UserStatus;
    authProvider: AuthProvider;
    emailVerified: boolean;
    avatarUrl: string | null;
    passwordHash: string | null;
    googleId: string | null;
    mustChangePassword: boolean;
    kycProfile: { kycStatus: KycStatus } | null;
    // 🔒 D2g (§M4-SHIP.19.30.3): para `isOwner` (= `isOwnerAccount` de la fila; `false` para todo cliente).
    isOwner: boolean;
    deletedAt: Date | null;
  }) {
    return {
      id: user.id,
      // v1.80.9 (§M6-U.5): `email: string | null` + `username` + el aviso de candado pendiente del panel.
      email: user.email,
      username: user.username,
      name: user.name,
      // §NOMBRE-APELLIDO: `firstName`, `lastName`, `nameRequired`, `nameSuggestion` (calculados al leer; solo `customer` los necesita,
      // pero el staff recibe `nameRequired` calculado igual: la compuerta del servidor solo aplica a `customer`).
      ...nameFields(user),
      nameSource: user.nameSource,
      phone: user.phone,
      // §CELULAR: derivado (no es columna). El front abre «Completa tu celular» si es true.
      phoneRequired: !isValidMxPhone(user.phone),
      role: user.role,
      locale: user.locale,
      kycStatus: user.kycProfile?.kycStatus ?? 'none',
      status: user.status,
      authProvider: user.authProvider,
      emailVerified: user.emailVerified,
      avatarUrl: user.avatarUrl ?? undefined,
      hasPassword: user.passwordHash != null,
      mustChangePassword: user.mustChangePassword,
      // v1.117 (§CTA.2): la cuenta nacida con solo el correo (`setupPending`). Una función, la de `modules/auth`.
      accountSetupPending: isAccountSetupPending(user),
      lockNotice: user.lockNoticeAt ? { since: user.lockNoticeAt.toISOString() } : null,
      // 🔒 D2g (§M4-SHIP.19.30.3): el front lo usa SOLO para mostrar u ocultar (diales del dueño, acciones sobre su cuenta);
      // ⛔ nunca autoriza: autoriza el servidor (`OWNER_ONLY_SETTING`, `OWNER_ACCOUNT_PROTECTED`).
      isOwner: isOwnerAccount(user),
    };
  }

  /**
   * v1.80.9 (§M6-U.5) — `POST /users/me/lock-notice/dismiss`: acuse de lectura del aviso de candado. Idempotente
   * (sin aviso ⇒ no-op). Sin bitácora: el candado ya quedó en `auth.password_lock`.
   */
  async dismissLockNotice(userId: string): Promise<void> {
    await this.prisma.user.updateMany({ where: { id: userId }, data: { lockNoticeAt: null } });
  }

  async me(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      include: { kycProfile: true },
    });
    if (!user) throw BusinessException.notFound();
    return this.toMeDTO(user);
  }

  /**
   * v1.67 (contrato §1 `PATCH /users/me`): `name` editable por el propio usuario, cualquier rol.
   * Trim + 1..120 (`assertPersonName`, 400 `VALIDATION_ERROR` `details.field='name'`) y, SIEMPRE
   * que venga `name`, `nameSource='user'` server-side — es la cura del nombre fabricado (P-73-A).
   * El `data` se construye a mano: nunca `data: dto` ni `{ ...dto }` (un campo nuevo del DTO no debe
   * escribirse solo). Es la norma de TODO este servicio (`createAddress`/`updateAddress` la cumplen
   * igual, campo a campo); `test/users.me-and-addresses.spec.ts` la exige con un campo intruso.
   */
  async updateMe(userId: string, dto: UpdateMeDto) {
    const data: Prisma.UserUpdateInput = {};
    // §NOMBRE-APELLIDO §3: `name` suelto ya no se escribe; ambos `firstName`+`lastName` juntos, nunca vaciables.
    if (dto.name !== undefined) {
      throw BusinessException.badRequest('VALIDATION_ERROR', 'Use firstName and lastName', { field: 'name', reason: 'use_first_last' });
    }
    if (dto.firstName !== undefined || dto.lastName !== undefined) {
      if (dto.firstName === undefined || dto.lastName === undefined) {
        throw BusinessException.badRequest('VALIDATION_ERROR', 'firstName and lastName must be sent together', {
          field: dto.firstName === undefined ? 'firstName' : 'lastName',
          reason: 'pair_required',
        });
      }
      const acct = await this.prisma.user.findUnique({ where: { id: userId }, select: { email: true, username: true } });
      const nm = assertFirstLastName(dto.firstName, dto.lastName, { account: acct ?? undefined });
      data.name = nm.name;
      data.firstName = nm.firstName;
      data.lastName = nm.lastName;
      data.nameSource = NameSource.user;
    }
    if (dto.phone !== undefined) data.phone = assertValidPhone(dto.phone);
    if (dto.locale !== undefined) data.locale = dto.locale;
    const user = await this.prisma.user.update({
      where: { id: userId },
      data,
      include: { kycProfile: true },
    });
    return this.toMeDTO(user);
  }

  // ---------------- Addresses (solo MX) ----------------

  async listAddresses(userId: string): Promise<{ data: AddressDTO[] }> {
    const rows = await this.prisma.address.findMany({ where: { userId } });
    return { data: rows.map(toAddressDTO) }; // S49-R4
  }

  private assertMx(country: string) {
    if (country !== 'MX') {
      throw BusinessException.validation('ADDRESS_NOT_MX', 'Only Mexican (MX) addresses are allowed');
    }
  }

  /**
   * v1.67 (M-52, contrato §1 «Direcciones»): `recipientName` OBLIGATORIO al crear (trim, 1..120;
   * 400 `VALIDATION_ERROR` `details.field='recipientName'`). ⛔ El servidor NO lo deriva de
   * `User.name` (puede ser fabricado, y «cómo te llamas» ≠ «a nombre de quién va el paquete»); el
   * pre-relleno es cosa del front y solo con `nameSource !== 'derived'` (ARCHITECTURE §4.47.4).
   *
   * ⭐ v1.80.12.5 (§M4-SHIP.19.25.1, `HECHOS.md:57`, «colonia como Mercado Libre»): la colonia es OBLIGATORIA como
   * texto, de la lista del CP o escrita a mano; `PostalCodeService.resolveAddressGeo` (el mismo cuerpo que sirve
   * `GET /geo/postal-codes/:cp`, `C-SDX-3`) decide qué se guarda y ⛔ nunca rechaza por geografía: CP fuera del
   * catálogo ⇒ lo escrito; colonia de la lista ⇒ el canónico + municipio/estado de esa colonia; colonia que no casa
   * ⇒ la escrita + municipio/estado del CP. Orden: `400` del pipe ⇒ `400 recipientName` ⇒ `422 ADDRESS_NOT_MX` ⇒
   * resolución (sin error). ⛔ Nada se escribe antes de validar.
   */
  async createAddress(userId: string, dto: AddressDto) {
    // §NOMBRE-APELLIDO §6: casillas separadas, reglas 1–4 por parte; se guarda `recipientName` unido.
    const { recipientName } = assertRecipientFirstLast(dto.recipientFirstName, dto.recipientLastName);
    this.assertMx(dto.country);
    const geo = await this.requirePostalCodes().resolveAddressGeo(dto.postalCode, dto.neighborhood, dto.city, dto.state);
    // Lista blanca explícita (misma norma que `updateMe`): un campo nuevo del DTO no se escribe solo.
    const data: Prisma.AddressUncheckedCreateInput = {
      userId,
      recipientName,
      line1: dto.line1,
      line2: blankToNull(dto.line2),
      neighborhood: geo.neighborhood,
      city: geo.city,
      state: geo.state,
      postalCode: geo.postalCode,
      country: dto.country,
      phone: dto.phone,
      references: blankToNull(dto.references),
      isDefault: dto.isDefault,
    };
    // ⭐ v1.116.1 (PT-CHK-3): «quitar la predeterminada → alta» bajo el candado de la libreta (validado todo lo anterior).
    return this.withAddressBookLock(userId, async (tx) => {
      if (dto.isDefault) await tx.address.updateMany({ where: { userId }, data: { isDefault: false } });
      return toAddressDTO(await tx.address.create({ data })); // S49-R4
    });
  }

  /**
   * ⭐ v1.116.1 (API_CONTRACT §4-G.9c, PT-CHK-2/3) — UNA transacción cuya 1.ª sentencia es
   * `pg_advisory_xact_lock(ADDRESS_BOOK_GATE_NAMESPACE, hashtext(userId))`: serializa las escrituras de la libreta de un usuario
   * (alta y edición del cliente, alta desde el reclamo). Quien llama valida ANTES (⛔ nada se escribe sin validar).
   */
  private withAddressBookLock<T>(userId: string, fn: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
    return withAddressBookLock(this.prisma, userId, fn);
  }

  /**
   * ⭐ v1.116 (API_CONTRACT §4-G.9c; ARCHITECTURE §4.47.4) — ALTA INTERNA desde el reclamo de un pedido de invitado. La
   * llama solo `OrderClaimService.claim` tras GANAR el reclamo (⛔ `orders` no escribe `Address`). Sin endpoint propio.
   *
   * - Copia los diez campos del snapshot TAL CUAL (⛔ sin re-resolver geografía); `line2`/`references` vacíos ⇒ `null`.
   * - Solo si cumple lo que exige `POST /users/me/addresses`: `recipientName` válido (`assertPersonName`), `country='MX'`,
   *   `line1`/`city`/`state`/`postalCode`/`phone` no vacíos. Si no ⇒ `{created:false, reason:'invalid'}`, sin escribir.
   * - Una transacción (`withAddressBookLock`): candado de la libreta → libreta del usuario → si alguna tiene la misma
   *   `addressPlaceKey` ⇒ `duplicate` (⛔ ni se crea ni se modifica: gana la del cliente) → alta con `isDefault:false`
   *   SIEMPRE (⭐ v1.116.1, PT-CHK-1: una dirección importada sin elegirla nunca es la predeterminada; con una sola fila el
   *   checkout ya la autoselecciona) → `AuditLog` sin domicilio. El llamador solo la pide para pedidos `settled`.
   */
  async createAddressFromClaim(actor: { id: string; role: Role }, orderId: string, snapshot: unknown): Promise<ClaimAddressResult> {
    const s = (snapshot && typeof snapshot === 'object' && !Array.isArray(snapshot) ? snapshot : {}) as Record<string, unknown>;
    let recipientName: string;
    try {
      recipientName = assertPersonName(s.recipientName, 'recipientName');
    } catch {
      return { created: false, reason: 'invalid' };
    }
    if (s.country !== 'MX' || ![s.line1, s.city, s.state, s.postalCode, s.phone].every(filled)) {
      return { created: false, reason: 'invalid' };
    }
    const audit = this.audit;
    if (!audit) throw new Error('createAddressFromClaim: AuditService no inyectado');
    const userId = actor.id;
    const key = addressPlaceKey(s);
    return this.withAddressBookLock(userId, async (tx) => {
      const book = await tx.address.findMany({
        where: { userId },
        select: { postalCode: true, line1: true, line2: true, neighborhood: true },
      });
      if (book.some((a) => addressPlaceKey(a) === key)) return { created: false as const, reason: 'duplicate' as const };
      const isDefault = false; // ⭐ v1.116.1 (PT-CHK-1): NUNCA predeterminada, con libreta vacía o no
      const row = await tx.address.create({
        data: {
          userId,
          recipientName,
          line1: s.line1 as string,
          line2: blankToNull(s.line2),
          neighborhood: typeof s.neighborhood === 'string' ? blankToNull(s.neighborhood) : null,
          city: s.city as string,
          state: s.state as string,
          postalCode: s.postalCode as string,
          country: 'MX',
          phone: s.phone as string,
          references: blankToNull(s.references),
          isDefault,
        },
        select: { id: true },
      });
      // ⛔ El domicilio NO va a bitácora: solo de qué pedido salió y si quedó predeterminada (siempre `false`).
      await audit.log(
        {
          actorUserId: userId,
          actorRole: actor.role,
          action: 'address.create_from_claim',
          entityType: 'Address',
          entityId: row.id,
          after: { orderId, isDefault },
        },
        tx,
      );
      return { created: true as const, addressId: row.id, isDefault };
    });
  }

  /**
   * v1.67: `recipientName?` con la misma validación si viene; ⛔ **no vaciable** (ni `null` ni `""`):
   * una dirección que ya tiene destinatario no vuelve a no tenerlo. Es el remedio de
   * `422 RECIPIENT_NAME_REQUIRED` (`PATCH { recipientName }` y reintentar el retiro).
   *
   * ⭐ v1.80.12.5 (§M4-SHIP.19.25.1): `postalCode` exige `neighborhood`, `city` y `state` en el mismo cuerpo ⇒ si
   * falta alguno, `400 {field:<el primero que falte, en ese orden>, reason:'required_with_postal_code'}`. Si el
   * PATCH toca CP, colonia, ciudad o estado, el resultado (CP, colonia, ciudad, estado — lo que no vino, de la fila)
   * pasa por `resolveAddressGeo` (sin `422` geográficos). Única excepción (decisión de backend, BACKEND_NOTES §58):
   * una dirección vieja SIN colonia a la que solo se le cambia ciudad o estado se escribe tal cual — no hay colonia
   * que resolver y la dirección sigue `complete:false`.
   */
  async updateAddress(userId: string, id: string, dto: UpdateAddressDto) {
    if (dto.postalCode !== undefined) {
      for (const field of ['neighborhood', 'city', 'state'] as const) {
        if (dto[field] === undefined) {
          throw BusinessException.badRequest('VALIDATION_ERROR', `${field} is required when postalCode changes`, {
            field,
            reason: 'required_with_postal_code',
          });
        }
      }
    }
    // Lista blanca explícita, campo a campo y SOLO los presentes (un PATCH no debe escribir `undefined`
    // sobre lo que no vino; y un campo nuevo del DTO no se escribe solo — misma norma que `updateMe`).
    const data: Prisma.AddressUpdateInput = {};
    if (dto.recipientName !== undefined) {
      throw BusinessException.badRequest('VALIDATION_ERROR', 'Use recipientFirstName and recipientLastName', {
        field: 'recipientName',
        reason: 'use_first_last',
      });
    }
    if (dto.recipientFirstName !== undefined || dto.recipientLastName !== undefined) {
      if (dto.recipientFirstName === undefined || dto.recipientLastName === undefined) {
        throw BusinessException.badRequest('VALIDATION_ERROR', 'recipientFirstName and recipientLastName must be sent together', {
          field: dto.recipientFirstName === undefined ? 'recipientFirstName' : 'recipientLastName',
          reason: 'pair_required',
        });
      }
      data.recipientName = assertRecipientFirstLast(dto.recipientFirstName, dto.recipientLastName).recipientName;
    }
    if (dto.line1 !== undefined) data.line1 = dto.line1;
    if (dto.line2 !== undefined) data.line2 = blankToNull(dto.line2);
    if (dto.neighborhood !== undefined) data.neighborhood = dto.neighborhood;
    if (dto.city !== undefined) data.city = dto.city;
    if (dto.state !== undefined) data.state = dto.state;
    if (dto.postalCode !== undefined) data.postalCode = dto.postalCode;
    if (dto.country !== undefined) data.country = dto.country;
    if (dto.phone !== undefined) data.phone = dto.phone;
    if (dto.references !== undefined) data.references = blankToNull(dto.references);
    if (dto.isDefault !== undefined) data.isDefault = dto.isDefault;
    if (dto.country) this.assertMx(dto.country);
    const existing = await this.prisma.address.findUnique({ where: { id } });
    if (!existing || existing.userId !== userId) throw BusinessException.notFound();
    const touchesGeo = [dto.postalCode, dto.neighborhood, dto.city, dto.state].some((v) => v !== undefined);
    const neighborhood = dto.neighborhood ?? existing.neighborhood;
    if (touchesGeo && neighborhood != null) {
      const geo = await this.requirePostalCodes().resolveAddressGeo(
        dto.postalCode ?? existing.postalCode,
        neighborhood,
        dto.city ?? existing.city,
        dto.state ?? existing.state,
      );
      data.postalCode = geo.postalCode;
      data.neighborhood = geo.neighborhood;
      data.city = geo.city;
      data.state = geo.state;
    }
    // ⭐ v1.116.1 (PT-CHK-2): «quitar la predeterminada → editar» bajo el candado de la libreta (validación, geo y dueño, antes).
    return this.withAddressBookLock(userId, async (tx) => {
      if (dto.isDefault) await tx.address.updateMany({ where: { userId }, data: { isDefault: false } });
      return toAddressDTO(await tx.address.update({ where: { id }, data })); // S49-R4
    });
  }

  private requirePostalCodes(): PostalCodeService {
    if (!this.postalCodes) throw new Error('PostalCodeService no disponible');
    return this.postalCodes;
  }

  async deleteAddress(userId: string, id: string) {
    const existing = await this.prisma.address.findUnique({ where: { id } });
    if (!existing || existing.userId !== userId) throw BusinessException.notFound();
    await this.prisma.address.delete({ where: { id } });
    return;
  }

  // ---------------- Billing profile (CFDI) ----------------

  /**
   * v1.67.1 (contrato §1 «Perfil de facturación», §11 `BillingProfileDTO`; ARCHITECTURE §4.47.10;
   * D-CTA-7) — **la ÚNICA proyección del perfil de facturación del cliente**: exactamente seis
   * campos `{ rfcMasked, razonSocial, regimenFiscal, usoCfdi, postalCode, email }`.
   *  - `rfcMasked` = 3 primeros caracteres + un `*` por carácter restante (`maskRfc`). El RFC va
   *    cifrado en reposo; **nunca** sale en claro ni sale `rfcEnc`.
   *  - SIN `id`/`userId`/`createdAt`/`updatedAt`: el recurso es singular por usuario y ninguna ruta
   *    acepta su id. (`AdminBillingProfileDTO` de M6 sí los lleva: son dos DTOs a propósito.)
   */
  private toBillingProfileDTO(bp: {
    id: string;
    userId: string;
    rfcEnc: string;
    razonSocial: string;
    regimenFiscal: string;
    usoCfdi: string;
    postalCode: string;
    email: string;
  }): BillingProfileDTO {
    // N2 (2026-09-11): un `rfcEnc` que NO descifra, o que descifra a vacío, es una fila que este
    // proceso no puede servir. NO se convierte en `''` en silencio: se lanza (⇒ 500) para que se vea
    // y se repare — pero CON diagnóstico (id, userId y motivo) en el log, porque el 500 al cliente no
    // dice nada. Causa medida el 2026-09-11 en el stack nativo: `PII_ENCRYPTION_KEY` sin definir ⇒
    // clave EFÍMERA por proceso ⇒ una fila escrita por el proceso anterior no descifra en el actual
    // («Unsupported state or unable to authenticate data»). El seed E2E borra estas filas (E2E-1).
    let rfc: string;
    try {
      rfc = this.pii.decrypt(bp.rfcEnc);
    } catch (e) {
      const cause = e instanceof Error ? e.message : String(e);
      const msg =
        `BillingProfile ${bp.id} (userId ${bp.userId}): rfcEnc does not decrypt with this process's PII key ` +
        `(${cause}). Likely PII_ENCRYPTION_KEY differs from the one that encrypted it (ephemeral per-process ` +
        'key in a local harness, or a rotated key) or the row is corrupt. Not serving it.';
      this.logger.error(msg);
      throw new Error(msg);
    }
    const rfcMasked = maskRfc(rfc);
    if (!rfcMasked) {
      const msg = `BillingProfile ${bp.id} (userId ${bp.userId}): rfcEnc decrypts to an empty RFC (corrupt row); refusing to project it`;
      this.logger.error(msg);
      throw new Error(msg);
    }
    return {
      rfcMasked,
      razonSocial: bp.razonSocial,
      regimenFiscal: bp.regimenFiscal,
      usoCfdi: bp.usoCfdi,
      postalCode: bp.postalCode,
      email: bp.email,
    };
  }

  /** `GET /users/me/billing-profile`: **sin perfil guardado ⇒ `404 NOT_FOUND`** (nunca `200 null`). */
  async getBillingProfile(userId: string): Promise<BillingProfileDTO> {
    const bp = await this.prisma.billingProfile.findUnique({ where: { userId } });
    if (!bp) throw BusinessException.notFound();
    return this.toBillingProfileDTO(bp);
  }

  /**
   * `PUT /users/me/billing-profile`: UPSERT que reemplaza el perfil entero (los seis campos viajan
   * siempre) y responde `200` con **la misma forma que el GET** desde la fila que devuelve el upsert
   * (sin segunda consulta). El `data` se construye a mano (norma del servicio: nunca `{ ...dto }`).
   */
  async putBillingProfile(userId: string, dto: BillingProfileDto): Promise<BillingProfileDTO> {
    const fields = {
      rfcEnc: this.pii.encrypt(dto.rfc),
      razonSocial: dto.razonSocial,
      regimenFiscal: dto.regimenFiscal,
      usoCfdi: dto.usoCfdi,
      postalCode: dto.postalCode,
      email: dto.email,
    };
    const bp = await this.prisma.billingProfile.upsert({
      where: { userId },
      create: { ...fields, userId },
      update: fields,
    });
    return this.toBillingProfileDTO(bp);
  }

  // ---------------- KYC ----------------

  /**
   * `GET /users/me/kyc` (contrato §1, §M6-K.5/K.7).
   *
   * ⛔⛔ **v1.69 (P-78) — LOS TRES NÚMEROS DE POLÍTICA SALIERON DE ESTA RESPUESTA.** Decisión (c) del
   * dueño, literal: *«los topes dejan de mostrarse al cliente — pantalla y mensaje de error»*. Se
   * retiran `capPerRequestCents`, `capPerMonthCents` y `monthUsedCents`. ⛔ **No se dejan alias ni se
   * marcan «no expuestos»: se retiran.** Son **política interna**; publicarlos es publicar el manual
   * de cómo quedarse justo por debajo.
   *
   * ⭐ **Y la capacidad no se pierde, cambia de lado:** el front ya no compara, **pregunta**. Con
   * `?quotedTotalCents=N` la respuesta trae **`ineRequiredForTotal: boolean`** — un **veredicto, no
   * un dial**. Eso es lo que conserva §P.2.2 de `PROJECT.md` (pedir el INE **en el mismo paso de la
   * dirección**), que manda sobre el contrato y por tanto no podía perderse.
   * ⛔ El umbral **no se revela en ninguna forma**, ni en `details`. **Residual conocido y aceptado**
   * (§1): un vendedor autenticado puede *acotar* el umbral repitiendo la llamada — estrictamente
   * **menos** de lo que v1.68.1 le entregaba impreso, autenticado y con el rate limit general.
   * ⛔ **No hay booleano equivalente para el tope MENSUAL**: ése rechaza y no se remedia subiendo
   * nada, así que un booleano solo serviría para inferirlo.
   *
   * ⭐ **`rejectionReason` — presente SI Y SOLO SI `kycStatus === 'rejected'`.** Es lo que cierra el
   * ciclo (decisión (b) del dueño): sin él el cliente ve «rechazada» y no sabe qué corregir.
   */
  async getKyc(userId: string, quotedTotalCents?: number) {
    const kyc = await this.prisma.kycProfile.findUnique({ where: { userId } });
    const kycStatus = kyc?.kycStatus ?? 'none';
    // El umbral se lee SOLO si hay algo que comparar: sin `?quotedTotalCents` no se toca `Setting`.
    const ineRequiredForTotal =
      quotedTotalCents === undefined
        ? undefined
        : quotedTotalCents >= (await this.settings.getNumber(SettingKey.INE_THRESHOLD_CENTS));
    // ⭐ Robustez PII (deuda M11): una `clabeEnc` que NO descifra (clave rotada / fila corrupta) NO
    // puede tumbar esta pantalla con un 500. `tryDecryptOptional` DEGRADA: `clabeMasked` queda
    // `undefined` y la respuesta gana `piiUnavailable: true` — aditivo y SOLO en ese estado.
    const clabe = this.pii.tryDecryptOptional(kyc?.clabeEnc);
    return {
      kycStatus,
      // CLABE cifrada en reposo → se devuelve ENMASCARADA (`****1234`), nunca en claro.
      // Contrato GET /users/me/kyc: la clave es `clabeMasked` (el resto del sistema —
      // contrato, admin.service, frontend— usa ese nombre; `clabe` rompía clabeOnFile).
      clabeMasked: maskClabe(clabe.value),
      // v1.15 (§4.16c): booleano LIMPIO y simétrico a `ineOnFile`. Habilita el atajo del cotizador
      // "usar mi CLABE ****1234" (= omitir `clabe` en POST /buylist/requests, resuelto server-side).
      // Sin PII nueva (la CLABE sigue enmascarada en `clabeMasked`).
      clabeOnFile: Boolean(kyc?.clabeEnc),
      // 🔒 v1.80.3 (SEC-SHIP-A3): «CLABE actualizada el …». `null` = registrada antes de M-61 (o sin CLABE).
      clabeUpdatedAt: kyc?.clabeUpdatedAt ? kyc.clabeUpdatedAt.toISOString() : null,
      ineOnFile: Boolean(kyc?.ineFrontKey && kyc?.ineBackKey),
      // ⭐ v1.69 (P-78, §M6-K.7): el motivo del rechazo, y SOLO mientras el estado sea `rejected`.
      // ⛔ Nunca `null` residual de un rechazo anterior: la clave **no viaja** en los otros estados.
      // (Una fila `rejected` anterior a M-54 no tiene motivo que enseñar: se omite la clave en vez
      // de fabricar un texto. Es la misma doctrina que `recipientName: null` de M-52.)
      ...(kycStatus === 'rejected' && kyc?.rejectionReason
        ? { rejectionReason: kyc.rejectionReason }
        : {}),
      // ⭐ v1.69 (P-78, §M6-K.5): el VEREDICTO, presente solo si preguntaron por un total.
      ...(ineRequiredForTotal === undefined ? {} : { ineRequiredForTotal }),
      // ⭐ Robustez PII (deuda M11): SOLO si la CLABE existe pero no descifró. Aditivo — en el camino
      // feliz esta clave NO viaja, así que la forma cerrada de §M6-K.5 no cambia. `clabeOnFile` sigue
      // `true` (el dato EXISTE en la fila; no poder leerlo no lo borra).
      ...(clabe.unavailable ? { piiUnavailable: true } : {}),
    };
  }

  /**
   * Acumulado mensual de COMPROMISO (brutos) del vendedor — la base del tope AML por mes.
   *
   * v1.51 (M-46, §4.39c **SITIO 2**): este cuerpo era **un duplicado literal** de
   * `BuylistService.monthUsedCentsTx` (sitio 3), con su propio `notIn ['rechazada','abandonada']`.
   * Los dos **colapsan en uno solo** en `common/buylist-aml.ts`; la variante transaccional no es otra
   * función, es **la misma con otro cliente**. Ahí están documentados los dos cambios de conducta:
   * `expirada` deja de quemar cuota, y el monto pasa a ser `offerGrossCents ?? quotedTotalCents`.
   */
  async monthUsedCents(userId: string): Promise<number> {
    return monthCommittedGrossCents(this.prisma, userId);
  }

  /**
   * `PUT /users/me/kyc` (contrato §1, §M6-K.6) — **la vuelta del ciclo**.
   *
   * ### ⭐ El defecto A6, medido y cerrado (`users.service.ts:343-347` de v1.68.1)
   * **Toda** llamada escribía `kycStatus: 'pending'`, también una que solo traía `clabe` ⇒ **un
   * cliente ya verificado que corregía su CLABE se tiraba al suelo su propia verificación de
   * identidad**, que no tiene nada que ver con la CLABE. Norma v1.69, y es la que hace que «volver a
   * subir» signifique algo:
   * - **`kycStatus` pasa a `pending` SI Y SOLO SI la llamada trae al menos una key de INE.** Una
   *   llamada solo con `clabe` **no toca** `kycStatus`, ni `rejectionReason`, ni el sello de
   *   revisión.
   * - Al (re)subir INE: `pending`, **`rejectionReason → null`** y `reviewedAt`/`reviewedBy → null`.
   *   *El motivo de un rechazo anterior no puede sobrevivir a la corrección que lo responde.*
   * - `rejected` **y** `verified` son estados re-subibles (foto vencida). No hay estado terminal ni
   *   límite de reintentos (v1.69).
   *
   * ### ⭐ El objeto HUÉRFANO (§M6-K.4.1, ARCHITECTURE §3.4.d)
   * Sustituir `ineFrontKey` **abandonaba el objeto anterior en el bucket**, donde **ninguna purga lo
   * alcanza**: la retención de D46/BL-42 recorre las keys que están en `KycProfile`, y esa key ya no
   * está en ninguna fila ⇒ **PII sin reloj, para siempre**. Ahora, al sustituir, el objeto viejo se
   * borra en el mismo flujo.
   * - **Se borra DESPUÉS de persistir la nueva key**, nunca antes: si la escritura fallara tras un
   *   borrado, el cliente se quedaría sin INE ninguno.
   * - **Un fallo del borrado NO tumba la petición**: la subida del cliente ya está guardada y él no
   *   puede hacer nada al respecto. Se registra `error` (queda un huérfano, exactamente como antes
   *   de v1.69) en vez de devolverle un `500` por una tarea de limpieza nuestra.
   * - ⛔ **El RECHAZO no borra nada** (la otra mitad, §M6-K.4.1): conservar la imagen rechazada es la
   *   evidencia de **por qué** rechazamos, justo mientras el cliente tiene un rechazo que discutir.
   *   Se borra **cuando llega la sustitución**, que es lo que aquí ocurre.
   */
  /**
   * ⭐⭐ **v1.70 (`C17` / `SEC-PII-3`) — LA ÚNICA RUTINA DE ESCRITURA DE INE, para los DOS caminos.**
   *
   * ### El defecto que cierra (hallazgo de `seguridad`, no del red team)
   * Había **dos** escritores de `ineFrontKey`/`ineBackKey`: éste y el `upsert` del intake
   * (`POST /buylist/requests`). El segundo **pisaba la key vieja sin borrar el objeto** —huérfano
   * invisible para la purga, `BL-42` camino 2— y **su rama `update` no tocaba `kycStatus`** ⇒ un
   * usuario **`verified`** podía cambiar sus imágenes y **conservar la insignia**: la pantalla del
   * revisor mostraría `verified` sobre **un documento que nadie revisó**. Dos invariantes de v1.69
   * (§M6-K.4.1 y A6) rotas en el mismo `upsert`, y el contrato afirmando un cierre más ancho que el
   * código. *La frontera es la API, no la pantalla: que el front oficial no lo haga no es un control.*
   *
   * Devuelve el `data` que hay que fundir en el `upsert` del llamador y **las keys sustituidas**, que
   * el llamador debe borrar **después** de persistir (`purgeSupersededIneObjects`). Se parte en dos
   * porque el intake escribe **dentro de su propio `upsert`** con la CLABE, y un segundo `upsert`
   * aquí dejaría dos escrituras donde el contrato describe una.
   *
   * ⚠️ **Esta función NO valida la key**: eso es `UploadsService.assertOwnedIneKeys` (`C15`), y va
   * **antes**, en los dos caminos. Aquí solo se decide **qué se escribe**.
   */
  async buildIneSubmission(
    userId: string,
    keys: { front?: string | null; back?: string | null },
  ): Promise<{ data: Record<string, unknown>; supersededKeys: string[] }> {
    // ⭐⭐ **C15 VIVE AQUÍ, y aquí es donde tiene que vivir.** Ésta es la ÚNICA rutina que escribe
    // keys de INE, así que validar aquí hace **imposible olvidarlo** en un camino nuevo: quien añada
    // un tercer escritor y no pase por aquí, no escribe. Si la key no salió de un presign de ESTE
    // usuario, o su objeto no existe ⇒ `422 INE_UPLOAD_KEY_INVALID` **antes de tocar la BD**.
    await this.uploads.assertOwnedIneKeys(userId, keys);
    const data: Record<string, unknown> = {};
    // ⚠️ Se lee ANTES de escribir: las keys que van a ser sustituidas solo se conocen aquí.
    const existing = await this.prisma.kycProfile.findUnique({
      where: { userId },
      select: { ineFrontKey: true, ineBackKey: true },
    });
    /** Keys que quedan huérfanas por esta llamada (solo si REALMENTE cambian). */
    const supersededKeys: string[] = [];
    if (keys.front) {
      data.ineFrontKey = keys.front;
      if (existing?.ineFrontKey && existing.ineFrontKey !== keys.front) {
        supersededKeys.push(existing.ineFrontKey);
      }
    }
    if (keys.back) {
      data.ineBackKey = keys.back;
      if (existing?.ineBackKey && existing.ineBackKey !== keys.back) {
        supersededKeys.push(existing.ineBackKey);
      }
    }
    // ⭐ v1.69 (A6): SOLO una subida de INE mueve el estado de la identidad — y ahora **por los dos
    // caminos**. Una llamada sin keys no toca `kycStatus` ni el sello de revisión.
    if (keys.front || keys.back) {
      data.kycStatus = 'pending';
      data.rejectionReason = null;
      data.reviewedAt = null;
      data.reviewedBy = null;
      // ⭐⭐ v1.74 (§R.4.a, criterio 205) — **EL CICLO DEL AVISO `AV-1` SE REINICIA AQUÍ, mitad 1 de 2.**
      // La columna se suma **a este mismo bloque** y ⛔ no se escribe un segundo sitio: es
      // literalmente la doctrina que el bloque ya lleva —*«el motivo de un rechazo anterior no puede
      // sobrevivir a la corrección que lo responde»*— aplicada al aviso de ese motivo.
      // ⇒ el cliente resube, se le vuelve a rechazar, y **entonces sí** recibe el segundo correo.
      // *Un sello que no se limpia es silencio permanente, y ése es el defecto peor* (`C-AV-2`(c)).
      data.kycRejectionNoticeSentAt = null;
    }
    return { data, supersededKeys };
  }

  /**
   * Borra del bucket las imágenes SUSTITUIDAS. Se llama **después** de persistir (si se borrara antes
   * y la escritura fallara, el cliente se queda sin INE ninguno) y **un fallo no tumba la petición**:
   * la subida ya está guardada y él no puede hacer nada al respecto. Se registra `error` — queda un
   * huérfano, exactamente como antes de v1.69, pero **sabiendo que quedó**.
   */
  async purgeSupersededIneObjects(userId: string, keys: string[]): Promise<void> {
    for (const key of keys) {
      try {
        await this.uploads.deleteObject(key);
      } catch (err) {
        this.logger.error(
          `No se pudo borrar la imagen de INE sustituida (queda huérfana en el bucket; user=${userId}): ${
            err instanceof Error ? err.message : String(err)
          }`,
        );
      }
    }
  }

  async putKyc(userId: string, dto: UpdateKycDto) {
    if (dto.clabe && !isValidClabe(dto.clabe)) {
      throw BusinessException.validation('CLABE_INVALID', 'CLABE must be 18 digits');
    }
    // ⚠️ La compuerta de `C15` la aplica `buildIneSubmission` (abajo), que es el único escritor de
    // keys: se llama **antes** de persistir la CLABE, así que un `422` no deja escritura a medias.
    const data: Record<string, unknown> = {};
    const ine = await this.buildIneSubmission(userId, {
      front: dto.ineFrontUploadKey,
      back: dto.ineBackUploadKey,
    });
    // 🔒 v1.80.3 (SEC-SHIP-A3): la CLABE ya NO se escribe aquí — pasa por `setClabe` (el único escritor,
    // `C-CLABE-1`), dentro de la MISMA transacción que el `upsert` del INE y DESPUÉS de la compuerta de keys.
    const change = await this.prisma.$transaction(async (tx) => {
      await tx.kycProfile.upsert({
        where: { userId },
        // En el `create` sin INE el estado se queda en el default del schema (`none` = «nunca subió
        // INE», §M6-K.7): una CLABE no es una identidad y no puede poner nada «en revisión».
        create: { userId, ...data, ...ine.data },
        update: { ...data, ...ine.data },
      });
      return dto.clabe ? this.setClabe(tx, userId, dto.clabe, { id: userId, role: Role.customer }) : null;
    });
    await this.notifyClabeChanged(change);

    await this.purgeSupersededIneObjects(userId, ine.supersededKeys);
    return this.getKyc(userId);
  }
}

/** Lo que `setClabe` devuelve cuando la CLABE cambió (para `AV-16` post-commit). ⛔ Nunca la CLABE. */
export interface ClabeChange {
  userId: string;
  previousMasked: string | null;
  newMasked: string;
  changedAt: Date;
}
