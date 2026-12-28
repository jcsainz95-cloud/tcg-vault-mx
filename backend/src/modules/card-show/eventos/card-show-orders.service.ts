/**
 * card-show-orders.service.ts — §CARDSHOW-BOLETOS etapa E2a: CREAR y consultar la compra de boletos del día o de Pases
 * anuales. ⛔ Nada aquí marca una compra pagada (webhook, conciliación y correo son E2b).
 *
 * Dinero: centavos enteros; el precio SIEMPRE lo calcula el servidor y queda congelado (total, precio por boleto o pase,
 * `priceTier`, `dayId`, `onCancel`).
 *
 * Candado: `inCardShowOrdersTx` (`card-show-order-lock.util.ts`), transacción SERIALIZABLE cuya PRIMERA sentencia es
 * `LOCK TABLE "CardShowTicketOrder" IN SHARE ROW EXCLUSIVE MODE`. Ese modo choca consigo mismo ⇒ las compras van de una en
 * una; `LOCK TABLE` no toma la foto de la transacción, así que quien esperó lee YA lo que confirmó el anterior (cupo por día,
 * los 200 pases, `clientKey`, pendientes por buzón): no puede haber dos ganadores del último lugar. Las lecturas del cupo no
 * se bloquean. Serializable se conserva para cruzarse con los cambios del panel (p. ej. el anuncio del evento).
 *
 * Fuera de la transacción: Stripe. ⛔ Ni el código del boleto o pase ni el token de la compra se guardan en claro.
 */
import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { CardShowPriceTier, CardShowTicketOrder, Prisma } from '@prisma/client';
import { createHash, randomUUID } from 'crypto';
import { PrismaService } from '../../../prisma/prisma.service';
import { BusinessException } from '../../../common/business.exception';
import { CardShowService } from '../card-show.service';
import { CardShowTokensService } from '../card-show-tokens.service';
import { normalizeEmail } from '../mailbox.util';
import { normalizeMxPhone } from '../phone.util';
import { currentPrivacyVersion } from '../privacy-version';
import { liveAt, takenByDay } from './card-show-boletos.service';
import { CardShowOrderGate } from './card-show-order-gate';
import { CreateCardShowOrderDto } from './card-show-orders.dto';
import { inCardShowOrdersTx, ORDER_HOLD_MS, ORDER_NO_CAPACITY_MS } from './card-show-order-lock.util';
import { CardShowPaymentsService } from './card-show-payments.service';
import { isAutoRefundMarker } from './card-show-settlement.service';
import { maskEmail, nameNormOf } from './contact.util';
import { dayIsOpen, dayPrice, editionsOfYear, eventSaleState, ignoringSwitchAndOpening, passSaleState } from './event-sales.util';
import { dayToIso } from './event-time.util';

export const MAX_PENDING_PER_MAILBOX = 5;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface CreatedOrder {
  orderId: string;
  number: string;
  accessToken: string;
  totalCents: number;
  reservedUntil: string | null;
  clientSecret: string | null;
  /** §12.3: segundos que le quedan al apartado por el reloj del SERVIDOR (≥ 0); `null` sin `reservedUntil`. */
  holdSeconds: number | null;
}

type Person = { firstName: string; lastName: string; isMinor: boolean; dayIds: string[] };
type Purchase = { people: Person[]; payer: { firstName: string; lastName: string }; phone: string; email: string; requestHash: string };

/** La compra se cerró sin que entrara dinero (ni hay devolución en curso). */
const closedWithoutCharge = (o: CardShowTicketOrder): boolean =>
  (o.status === 'expired' || o.status === 'cancelled') && o.paidAt === null && !isAutoRefundMarker(o.failureReason);

const bad = (field: string, message = 'invalid value'): BusinessException => BusinessException.badRequest('VALIDATION_ERROR', message, { field });
const conflict = (code: 'CS_NOT_ON_SALE' | 'CS_DAY_CLOSED' | 'CS_SOLD_OUT' | 'CS_TOTAL_CHANGED' | 'CS_TERMS_CHANGED' | 'CONFLICT', details?: Record<string, unknown>) =>
  BusinessException.conflict(code, code, details);

@Injectable()
export class CardShowOrdersService {
  /** §12.4: uno por proceso (el servicio es único). */
  private readonly gate = new CardShowOrderGate();

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    private readonly tokens: CardShowTokensService,
    private readonly cardShow: CardShowService,
    private readonly payments: CardShowPaymentsService,
  ) {}

  /** `created=false` ⇔ repetición idempotente (mismo `clientKey` y cuerpo): la misma compra, token y precio. */
  async create(dto: CreateCardShowOrderDto, now: number = Date.now(), previewToken?: string): Promise<{ created: boolean; order: CreatedOrder }> {
    const startedAt = Date.now();
    // Honeypot: un campo oculto con valor no crea nada. Error genérico (no se nombra el campo).
    if (dto.website && dto.website.trim() !== '') throw bad('body');
    const form = this.tokens.verifyFormToken(dto.formToken, 'leads', now);
    if (form.status === 'invalid') throw bad('formToken', 'invalid form token');
    const p = this.purchaseOf(dto);
    // §11: la liga de prueba solo quita interruptor y apertura; cobro, cupo, precio y correo, los reales.
    const preview = this.tokens.previewIsValid(previewToken, now);
    const mailboxHmac = this.cardShow.mailboxHmac(p.email);

    // §12.4: el turno se pide ANTES de abrir la transacción; Stripe queda fuera de él.
    const { row, created } = await this.gate.run(() => inCardShowOrdersTx(
      this.prisma,
      'create',
      async (tx) => {
        const prior = await tx.cardShowTicketOrder.findUnique({ where: { clientKey: dto.clientKey } });
        if (prior) {
          if (prior.requestHash !== p.requestHash) throw conflict('CONFLICT');
          return { row: prior, created: false };
        }
        // La edad del formulario solo se exige a una compra NUEVA: repetir la misma no crea nada.
        if (form.status === 'expired') throw BusinessException.badRequest('FORM_EXPIRED', 'form expired');
        if (form.status === 'too_fast') throw bad('formToken', 'form submitted too fast');
        const made = dto.kind === 'day' ? await this.dayOrder(tx, dto, p, now, preview) : await this.passOrder(tx, dto, p, now, preview);

        const pending = await tx.cardShowTicketOrder.count({
          where: {
            mailboxHmac,
            status: 'pending',
            OR: [{ reservedUntil: { gt: new Date(now) } }, { reservedUntil: null, createdAt: { gt: new Date(now - ORDER_NO_CAPACITY_MS) } }],
          },
        });
        if (pending >= MAX_PENDING_PER_MAILBOX) throw new BusinessException('RATE_LIMITED', 429, 'too many pending purchases');

        const [{ n }] = await tx.$queryRaw<{ n: bigint }[]>`SELECT nextval('card_show_order_number_seq') AS n`;
        const id = made.id;
        const inserted = await tx.cardShowTicketOrder.create({
          data: {
            id,
            number: `CS-${String(n).padStart(6, '0')}`,
            eventId: dto.eventId,
            kind: dto.kind,
            buyerFirstName: p.payer.firstName,
            buyerLastName: p.payer.lastName,
            buyerPhone: p.phone,
            buyerEmail: p.email,
            mailboxHmac,
            totalCents: made.totalCents,
            reservedUntil: made.holdsPlace ? new Date(now + ORDER_HOLD_MS) : null,
            consentAt: new Date(now),
            privacyVersion: currentPrivacyVersion(this.config as { get(key: string): string | undefined }),
            clientKey: dto.clientKey,
            requestHash: p.requestHash,
            accessTokenHash: CardShowTokensService.hash(this.tokens.orderToken(id)),
            createdAt: new Date(now),
          },
        });
        await made.insertRows(tx);
        return { row: inserted, created: true };
      },
    ));

    const clientSecret = await this.clientSecretOf(row);
    // El reloj de la petición más lo que ella misma tardó (Stripe incluido): nunca da de más.
    const serverNow = now + (Date.now() - startedAt);
    return {
      created,
      order: {
        orderId: row.id,
        number: row.number,
        accessToken: this.tokens.orderToken(row.id),
        totalCents: row.totalCents,
        reservedUntil: row.reservedUntil?.toISOString() ?? null,
        clientSecret,
        holdSeconds: row.reservedUntil ? Math.max(0, Math.floor((row.reservedUntil.getTime() - serverNow) / 1000)) : null,
      },
    };
  }

  /**
   * §5 (enmienda 3): `clientSecret` nunca `''` (sin él, 503 y el mismo `clientKey` reintenta); `null` SOLO con la compra cerrada
   * sin cobro. Stripe se llama fuera de la transacción.
   */
  private async clientSecretOf(row: CardShowTicketOrder): Promise<string | null> {
    if (closedWithoutCharge(row)) return null;
    if (row.stripePaymentIntentId) return this.payments.clientSecret(row.id, row.stripePaymentIntentId);
    if (row.status !== 'pending') return null;
    // Después del commit. Si Stripe falla, la compra queda apartada y el MISMO `clientKey` reintenta aquí.
    const pi = await this.payments.createIntent(row.id, row.totalCents);
    // Solo se cuelga de una compra que SIGUE viva: el trabajo de vencimiento la pudo cerrar mientras Stripe respondía, y una
    // compra `expired` no puede quedar con un cobro pagable.
    const linked = await this.prisma.cardShowTicketOrder.updateMany({ where: { id: row.id, stripePaymentIntentId: null, status: 'pending' }, data: { stripePaymentIntentId: pi.id } });
    if (linked.count === 0) {
      const cur = await this.prisma.cardShowTicketOrder.findUniqueOrThrow({ where: { id: row.id } });
      if (cur.stripePaymentIntentId !== pi.id) {
        await this.payments.cancelIntent(row.id, pi.id);
        return null;
      }
    }
    return pi.clientSecret;
  }

  /** `GET /card-show/orders/:id` con `X-CS-Order-Token`. Sin token válido ⇒ 404. Códigos SOLO con la compra pagada. */
  async view(id: string, token: string | undefined) {
    if (!UUID.test(id) || !token) throw BusinessException.notFound();
    const o = await this.prisma.cardShowTicketOrder.findUnique({
      where: { id },
      include: {
        tickets: { include: { day: true }, orderBy: [{ nameNorm: 'asc' }, { day: { date: 'asc' } }, { id: 'asc' }] },
        passes: { include: { season: true, entries: true }, orderBy: [{ nameNorm: 'asc' }, { id: 'asc' }] },
      },
    });
    if (!o || !CardShowTokensService.matches(token, o.accessTokenHash)) throw BusinessException.notFound();
    const paid = o.status === 'paid';
    return {
      number: o.number,
      status: o.status,
      kind: o.kind,
      totalCents: o.totalCents,
      buyerEmailMasked: maskEmail(o.buyerEmail),
      tickets:
        o.kind === 'day'
          ? o.tickets.map((t) => ({
              label: `${t.firstName} ${t.lastName}`,
              ...(t.day ? { date: dayToIso(t.day.date) } : {}),
              ...(t.priceTier ? { tier: t.priceTier } : {}),
              code: paid ? this.tokens.ticketCode(t.id) : null,
              status: t.status,
            }))
          : o.passes.map((x) => ({
              label: `${x.firstName} ${x.lastName}`,
              code: paid ? this.tokens.passCode(x.id) : null,
              status: x.status,
              used: x.entries.length,
              entries: x.season.entries,
            })),
    };
  }

  // ───────────────────────────── forma de la compra (sin base) ─────────────────────────────

  private purchaseOf(dto: CreateCardShowOrderDto): Purchase {
    const people = dto.attendees.map((a) => {
      if (dto.kind === 'day' && !a.dayIds?.length) throw bad('dayIds');
      if (dto.kind === 'pass' && a.dayIds !== undefined) throw bad('dayIds');
      if (a.isMinor && a.guardianConsent !== true) {
        throw BusinessException.badRequest('GUARDIAN_CONSENT_REQUIRED', 'guardian consent required', { field: 'guardianConsent' });
      }
      return { firstName: a.firstName, lastName: a.lastName, isMinor: a.isMinor, dayIds: [...(a.dayIds ?? [])].sort() };
    });
    if (dto.kind === 'pass' && dto.expectedOnCancel == null) throw bad('expectedOnCancel');

    const { attendeeIndex, firstName, lastName } = dto.payer;
    let payer: { firstName: string; lastName: string };
    if (attendeeIndex != null) {
      if (firstName != null || lastName != null) throw bad('payer');
      const who = people[attendeeIndex];
      if (!who) throw bad('payer');
      if (who.isMinor) throw BusinessException.badRequest('CS_PAYER_MINOR', 'the payer must be an adult');
      payer = { firstName: who.firstName, lastName: who.lastName };
    } else {
      if (!firstName || !lastName) throw bad('payer');
      payer = { firstName, lastName };
    }
    const phone = normalizeMxPhone(dto.phone);
    if (!phone) throw BusinessException.badRequest('PHONE_INVALID', 'invalid phone', { field: 'phone' });
    const email = normalizeEmail(dto.email);

    // `requestHash`: TODO el cuerpo ya normalizado, menos `clientKey` (es la llave) y lo antibot (`formToken`, `website`).
    const canonical = JSON.stringify([
      dto.kind,
      dto.eventId,
      people.map((a) => [a.firstName, a.lastName, a.isMinor, a.dayIds]),
      attendeeIndex != null ? attendeeIndex : [payer.firstName, payer.lastName],
      phone,
      email,
      dto.expectedTotalCents,
      dto.expectedOnCancel ?? null,
    ]);
    return { people, payer, phone, email, requestHash: createHash('sha256').update(canonical).digest('hex') };
  }

  // ───────────────────────────── boleto del día ─────────────────────────────

  private async dayOrder(tx: Prisma.TransactionClient, dto: CreateCardShowOrderDto, p: Purchase, now: number, preview: boolean) {
    const ev = await tx.cardShowEvent.findUnique({ where: { id: dto.eventId }, include: { days: { orderBy: { date: 'asc' } } } });
    if (!ev || !eventSaleState(preview ? ignoringSwitchAndOpening(ev) : ev, ev.days, now).selling) throw conflict('CS_NOT_ON_SALE');
    const orderId = randomUUID();
    const rows: (Prisma.CardShowTicketCreateManyInput & { entryPriceCents: number; priceTier: CardShowPriceTier; dayId: string })[] = [];
    for (const person of p.people) {
      for (const dayId of person.dayIds) {
        const day = ev.days.find((d) => d.id === dayId);
        if (!day) throw bad('dayIds');
        if (!dayIsOpen(ev, day, now)) throw conflict('CS_DAY_CLOSED', { dayId });
        const { tier, unitCents } = dayPrice(ev, ev.days, day, now);
        if (unitCents === null) throw conflict('CS_NOT_ON_SALE');
        const id = randomUUID();
        rows.push({
          id,
          orderId,
          eventId: ev.id,
          dayId,
          priceTier: tier,
          entryPriceCents: unitCents,
          firstName: person.firstName,
          lastName: person.lastName,
          nameNorm: nameNormOf(person.firstName, person.lastName),
          isMinor: person.isMinor,
          guardianConsentAt: person.isMinor ? new Date(now) : null,
          codeHash: CardShowTokensService.hash(this.tokens.ticketCode(id)),
        });
      }
    }
    // `maxPerOrder` cuenta boletos (persona × día).
    if (rows.length > ev.maxPerOrder) throw bad('attendees', 'too many tickets');
    const totalCents = rows.reduce((sum, r) => sum + r.entryPriceCents, 0);
    if (dto.expectedTotalCents !== totalCents) {
      const tiers = new Set(rows.map((r) => r.priceTier));
      throw conflict('CS_TOTAL_CHANGED', { totalCents, ...(tiers.size === 1 ? { tier: rows[0].priceTier } : {}) });
    }
    if (ev.entryCapacity !== null) {
      const dayIds = [...new Set(rows.map((r) => r.dayId))].sort();
      const taken = await takenByDay(tx, ev.id, dayIds, now);
      for (const dayId of dayIds) {
        const left = Math.max(0, ev.entryCapacity - (taken.get(dayId) ?? 0));
        if (rows.filter((r) => r.dayId === dayId).length > left) throw conflict('CS_SOLD_OUT', { dayId, left });
      }
    }
    return {
      id: orderId,
      totalCents,
      holdsPlace: ev.entryCapacity !== null,
      insertRows: async (t: Prisma.TransactionClient) => {
        await t.cardShowTicket.createMany({ data: rows });
      },
    };
  }

  // ───────────────────────────── Pase anual ─────────────────────────────

  private async passOrder(tx: Prisma.TransactionClient, dto: CreateCardShowOrderDto, p: Purchase, now: number, preview: boolean) {
    const ev = await tx.cardShowEvent.findUnique({ where: { id: dto.eventId }, include: { days: { orderBy: { date: 'asc' } } } });
    const year = ev?.days.length ? Number(dayToIso(ev.days[0].date).slice(0, 4)) : null;
    const season = year === null ? null : await tx.cardShowPassSeason.findUnique({ where: { year } });
    if (!ev || year === null || !season) throw conflict('CS_NOT_ON_SALE');
    const events = await tx.cardShowEvent.findMany({
      where: { isLegacy: false, passEligible: true },
      include: { days: { select: { date: true, closesAt: true } } },
    });
    const editions = editionsOfYear(events, year, now);
    // Con `taken=0`: aquí solo «¿está a la venta?»; el cupo se mira abajo, para responder CS_SOLD_OUT con `left`.
    if (!passSaleState(preview ? ignoringSwitchAndOpening(season) : season, editions, 0, now).selling) throw conflict('CS_NOT_ON_SALE');
    // La compra de pases cuelga de la PRIMERA edición del año (§3).
    if (editions[0].id !== ev.id) throw bad('eventId');
    if (p.people.length > ev.maxPerOrder) throw bad('attendees', 'too many passes');
    if (dto.expectedOnCancel !== season.onCancel) throw conflict('CS_TERMS_CHANGED', { onCancel: season.onCancel });
    const totalCents = season.priceCents * p.people.length;
    if (dto.expectedTotalCents !== totalCents) throw conflict('CS_TOTAL_CHANGED', { totalCents });
    const taken = await tx.cardShowPass.count({ where: { seasonId: season.id, ...liveAt(now) } });
    const left = Math.max(0, season.capacity - taken);
    if (p.people.length > left) throw conflict('CS_SOLD_OUT', { left });

    const orderId = randomUUID();
    const rows: Prisma.CardShowPassCreateManyInput[] = p.people.map((person) => {
      const id = randomUUID();
      return {
        id,
        orderId,
        seasonId: season.id,
        firstName: person.firstName,
        lastName: person.lastName,
        nameNorm: nameNormOf(person.firstName, person.lastName),
        isMinor: person.isMinor,
        guardianConsentAt: person.isMinor ? new Date(now) : null,
        priceCents: season.priceCents,
        onCancel: season.onCancel,
        codeHash: CardShowTokensService.hash(this.tokens.passCode(id)),
      };
    });
    return {
      id: orderId,
      totalCents,
      holdsPlace: true,
      insertRows: async (t: Prisma.TransactionClient) => {
        await t.cardShowPass.createMany({ data: rows });
      },
    };
  }
}
