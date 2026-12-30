import { Injectable, Logger } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../../prisma/prisma.service';
import { nameNormOf } from './contact.util';
import { MOSTRADOR_VISITOR_UTM } from '../card-show.constants';

/** Candado de aviso (advisory) del trabajo: una sola corrida a la vez aunque haya dos instancias. */
const SYNC_LOCK_KEY = 748_201_337;
const CHUNK = 500;

export interface ContactsSyncStats {
  created: number;
  updated: number;
  unchanged: number;
  sources: { leads: number; signups: number; orders: number };
}

interface Agg {
  mailboxHmac: string;
  email: string | null;
  firstName: string | null;
  lastName: string | null;
  phone: string | null;
  brand: string | null;
  isMerchant: boolean;
  isSponsor: boolean;
  unsubAt: Date | null;
  consent: ConsentOrigin[];
}

/** Origen del consentimiento de una fila fuente (CSE-S1): lo que esa persona aceptó y cuándo. */
export interface ConsentOrigin {
  source: 'lead' | 'signup' | 'order' | 'notify_next';
  type?: string;
  /** CSR-5: tipo con el que se pidió «Avísame» (solo en `notify_next`). */
  kind?: 'attendee' | 'vendor' | 'sponsor';
  consentAt: string;
  privacyVersion: string;
}

/**
 * CSE2-S1: un registro capturado por el personal (mostrador/puerta: el correo lo teclea otra persona, sin doble opt-in) NO es consentimiento
 * de avisos aunque lleve la versión vigente. Se conserva como evidencia con la versión prefijada (`staff-capture:<v>`), que nunca coincide
 * con una versión elegible. Solo `notify` (y la compra en línea, E3) graban la versión limpia.
 */
export const STAFF_CAPTURE_PREFIX = 'staff-capture:';
const isStaffCapture = (utmSource: string | null | undefined, source?: string): boolean => utmSource === MOSTRADOR_VISITOR_UTM.source && source !== 'notify_next';
const staffVersion = (v: string): string => (v.startsWith(STAFF_CAPTURE_PREFIX) ? v : `${STAFF_CAPTURE_PREFIX}${v}`);

const originKey = (o: ConsentOrigin): string => `${o.consentAt}|${o.source}|${o.privacyVersion}|${o.type ?? ''}|${o.kind ?? ''}`;
/** Une conservando lo ya guardado; orden determinista (así la 2.ª corrida no escribe nada). */
export function mergeOrigins(cur: unknown, add: ConsentOrigin[]): ConsentOrigin[] {
  const m = new Map<string, ConsentOrigin>();
  for (const o of [...(Array.isArray(cur) ? (cur as ConsentOrigin[]) : []), ...add]) m.set(originKey(o), { source: o.source, ...(o.type ? { type: o.type } : {}), ...(o.kind ? { kind: o.kind } : {}), consentAt: o.consentAt, privacyVersion: o.privacyVersion });
  return [...m.values()].sort((x, y) => (originKey(x) < originKey(y) ? -1 : originKey(x) > originKey(y) ? 1 : 0));
}

function healStaffOrigins(cur: unknown, staffKeys: ReadonlySet<string>): unknown {
  if (!Array.isArray(cur)) return cur;
  return (cur as ConsentOrigin[]).map((o) => (staffKeys.has(`${o.source}|${o.consentAt}`) ? { ...o, privacyVersion: staffVersion(o.privacyVersion) } : o));
}

/**
 * card-show-contacts-sync.service.ts — §CARDSHOW-EVENTOS §2.3, trabajo `card-show-contacts-sync` (al desplegar y cada hora).
 *
 * Crea o COMPLETA contactos a partir de `CardShowLead` (confirmados), `CardShowPlayerSignup` (confirmadas, de adultos) y compras
 * pagadas. Es REPETIBLE e IDEMPOTENTE por `mailboxHmac`: correrlo N veces deja el mismo resultado y la 2.ª corrida no escribe nada.
 *
 * ⛔ NO modifica ni borra las filas originales (`CardShowLead`, `CardShowPlayerSignup`): solo las LEE.
 * ⛔ Nunca pisa un dato capturado con uno vacío ni con otro: solo llena lo que está nulo y sube banderas (`isMerchant`/`isSponsor`).
 * ⛔ Menores: una preinscripción `isMinor=true` (y un lead de mostrador marcado `menor_con_tutor`) NO crea contacto ni recibe avisos
 *    (pregunta abierta 2, opción A). Si su buzón ya es de un contacto adulto, aparece en su historial como «(menor)».
 * Una baja (`unsubscribedAt`) o supresión (`suppressedUntil`) en cualquier fuente ⇒ `noticesUnsubscribedAt`; nunca se revierte aquí.
 * Un lead SIN confirmar (doble opt-in pendiente) no entra: el panel nunca los muestra y el buzón puede ser ajeno.
 */
@Injectable()
export class CardShowContactsSyncService {
  private readonly logger = new Logger(CardShowContactsSyncService.name);

  constructor(private readonly prisma: PrismaService) {}

  /** `only`: el buzón de UNA compra recién pagada (§EV 5); sin él, todos (trabajo de cada hora). */
  async run(only?: string): Promise<ContactsSyncStats> {
    const stats = await this.prisma.$transaction(
      async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(${SYNC_LOCK_KEY})`;
        return this.syncInTx(tx, only);
      },
      { timeout: 120_000, maxWait: 10_000 },
    );
    this.logger.log(`card-show-contacts-sync: creados=${stats.created} actualizados=${stats.updated} sin cambio=${stats.unchanged}`);
    return stats;
  }

  private async syncInTx(tx: Prisma.TransactionClient, only?: string): Promise<ContactsSyncStats> {
    const one = only ? { mailboxHmac: only } : {};
    const [orders, leads, signups] = await Promise.all([
      tx.cardShowTicketOrder.findMany({
        where: { status: 'paid', contactId: null, ...one },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        select: { mailboxHmac: true, buyerEmail: true, buyerFirstName: true, buyerLastName: true, buyerPhone: true, consentAt: true, privacyVersion: true, channel: true },
      }),
      tx.cardShowLead.findMany({
        where: { confirmedAt: { not: null }, ...one },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        select: { mailboxHmac: true, email: true, type: true, name: true, phone: true, unsubscribedAt: true, suppressedUntil: true, updatedAt: true, utmContent: true, utmSource: true, source: true, consentAt: true, privacyVersion: true },
      }),
      tx.cardShowPlayerSignup.findMany({
        where: { confirmedAt: { not: null }, isMinor: false, ...one },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        select: { mailboxHmac: true, email: true, playerName: true, utmSource: true, consentAt: true, privacyVersion: true },
      }),
    ]);

    const staffKeys = new Set<string>();
    const agg = new Map<string, Agg>();
    const get = (mailboxHmac: string, email: string | null): Agg => {
      let a = agg.get(mailboxHmac);
      if (!a) {
        a = { mailboxHmac, email, firstName: null, lastName: null, phone: null, brand: null, isMerchant: false, isSponsor: false, unsubAt: null, consent: [] };
        agg.set(mailboxHmac, a);
      }
      if (!a.email && email) a.email = email;
      return a;
    };
    // Precedencia del nombre: compra (completo) > vendedor/patrocinador > visitante > preinscripción. «Set if unset», en ese orden.
    for (const o of orders) {
      const a = get(o.mailboxHmac, o.buyerEmail);
      a.firstName ??= o.buyerFirstName;
      a.lastName ??= o.buyerLastName;
      a.phone ??= o.buyerPhone;
      // §CARDSHOW-PUERTA §3: en la puerta el correo lo teclea el personal ⇒ evidencia, sin consentimiento de avisos.
      const atDoor = o.channel === 'door';
      if (atDoor) staffKeys.add(`order|${o.consentAt.toISOString()}`);
      a.consent.push({ source: 'order', consentAt: o.consentAt.toISOString(), privacyVersion: atDoor ? staffVersion(o.privacyVersion) : o.privacyVersion });
    }
    const adultLeads = leads.filter((l) => l.utmContent !== 'menor_con_tutor');
    for (const l of [...adultLeads.filter((x) => x.type !== 'visitor'), ...adultLeads.filter((x) => x.type === 'visitor')]) {
      const a = get(l.mailboxHmac, l.email);
      a.firstName ??= l.name;
      const leadStaff = isStaffCapture(l.utmSource, l.source);
      if (leadStaff) staffKeys.add(`lead|${l.consentAt.toISOString()}`);
      a.consent.push({ source: 'lead', type: l.type, consentAt: l.consentAt.toISOString(), privacyVersion: leadStaff ? staffVersion(l.privacyVersion) : l.privacyVersion });
      if (l.type !== 'visitor') {
        a.brand ??= l.name; // para vendedor/patrocinador `name` es «nombre o MARCA»
        a.phone ??= l.phone;
        if (l.type === 'merchant') a.isMerchant = true;
        else a.isSponsor = true;
      }
      const unsub = l.unsubscribedAt ?? (l.suppressedUntil ? l.updatedAt : null);
      if (unsub && (!a.unsubAt || unsub < a.unsubAt)) a.unsubAt = unsub;
    }
    for (const s of signups) {
      const a = get(s.mailboxHmac, s.email);
      a.firstName ??= s.playerName;
      const signupStaff = isStaffCapture(s.utmSource);
      if (signupStaff) staffKeys.add(`signup|${s.consentAt.toISOString()}`);
      a.consent.push({ source: 'signup', consentAt: s.consentAt.toISOString(), privacyVersion: signupStaff ? staffVersion(s.privacyVersion) : s.privacyVersion });
    }

    const rows = [...agg.values()].filter((a) => a.firstName); // todo origen trae nombre; el filtro es un cinturón
    // Identidad estable: un contacto se reconoce por su buzón ACTUAL o por cualquiera de sus buzones anteriores (alias, tras editar el
    // correo en el panel). Sin esto, la sincronía recrearía un duplicado con avisos «sí» y desharía una baja.
    const existing = new Map<string, Prisma.CardShowContactGetPayload<object>>();
    for (let i = 0; i < rows.length; i += 2000) {
      const keys = rows.slice(i, i + 2000).map((r) => r.mailboxHmac);
      const found = await tx.cardShowContact.findMany({ where: { OR: [{ mailboxHmac: { in: keys } }, { mailboxAliases: { hasSome: keys } }] } });
      for (const c of found) {
        for (const k of c.mailboxAliases) if (!existing.has(k)) existing.set(k, c);
        if (c.mailboxHmac) existing.set(c.mailboxHmac, c); // el buzón actual manda sobre un alias homónimo
      }
    }

    const stats: ContactsSyncStats = { created: 0, updated: 0, unchanged: 0, sources: { leads: leads.length, signups: signups.length, orders: orders.length } };
    const toCreate: Prisma.CardShowContactCreateManyInput[] = [];
    for (const a of rows) {
      const cur = existing.get(a.mailboxHmac);
      if (!cur) {
        toCreate.push({
          mailboxHmac: a.mailboxHmac,
          email: a.email,
          firstName: a.firstName as string,
          lastName: a.lastName,
          nameNorm: nameNormOf(a.firstName as string, a.lastName),
          phone: a.phone,
          brand: a.brand,
          isMerchant: a.isMerchant,
          isSponsor: a.isSponsor,
          noticesUnsubscribedAt: a.unsubAt,
          noticesUnsubscribedBy: a.unsubAt ? 'self' : null,
          consentOrigins: mergeOrigins([], a.consent) as unknown as Prisma.InputJsonValue,
        });
        continue;
      }
      const diff: Prisma.CardShowContactUpdateInput = {};
      if (!cur.email && a.email) diff.email = a.email;
      if (!cur.lastName && a.lastName) {
        diff.lastName = a.lastName;
        diff.nameNorm = nameNormOf(cur.firstName, a.lastName);
      }
      if (!cur.phone && a.phone) diff.phone = a.phone;
      if (!cur.brand && a.brand) diff.brand = a.brand;
      if (!cur.isMerchant && a.isMerchant) diff.isMerchant = true;
      if (!cur.isSponsor && a.isSponsor) diff.isSponsor = true;
      // El panel gana: lo que el panel borró a propósito no se repone desde la fuente (CSE-S3).
      for (const k of cur.panelClearedFields) delete (diff as Record<string, unknown>)[k];
      if (!diff.lastName) delete diff.nameNorm;
      // Cura: un origen ya guardado con la versión limpia pero que proviene de una captura del personal se re-sella (CSE2-S1).
      const stored = healStaffOrigins(cur.consentOrigins, staffKeys);
      const origins = mergeOrigins(stored, a.consent);
      if (JSON.stringify(origins) !== JSON.stringify(mergeOrigins(cur.consentOrigins, []))) diff.consentOrigins = origins as unknown as Prisma.InputJsonValue;
      if (!cur.noticesUnsubscribedAt && a.unsubAt) {
        diff.noticesUnsubscribedAt = a.unsubAt;
        diff.noticesUnsubscribedBy = 'self';
      }
      if (Object.keys(diff).length === 0) {
        stats.unchanged++;
        continue;
      }
      await tx.cardShowContact.update({ where: { id: cur.id }, data: diff });
      stats.updated++;
    }
    for (let i = 0; i < toCreate.length; i += CHUNK) {
      const r = await tx.cardShowContact.createMany({ data: toCreate.slice(i, i + CHUNK), skipDuplicates: true });
      stats.created += r.count;
    }
    // Las compras pagadas quedan enlazadas a su contacto (tabla nueva; las filas viejas no se tocan).
    if (orders.length) {
      const keys = [...new Set(orders.map((o) => o.mailboxHmac))];
      const contacts = await tx.cardShowContact.findMany({ where: { OR: [{ mailboxHmac: { in: keys } }, { mailboxAliases: { hasSome: keys } }] }, select: { id: true, mailboxHmac: true, mailboxAliases: true } });
      for (const c of contacts) {
        const own = [c.mailboxHmac, ...c.mailboxAliases].filter((k): k is string => !!k && keys.includes(k));
        if (own.length) await tx.cardShowTicketOrder.updateMany({ where: { mailboxHmac: { in: own }, status: 'paid', contactId: null }, data: { contactId: c.id } });
      }
    }
    return stats;
  }
}
