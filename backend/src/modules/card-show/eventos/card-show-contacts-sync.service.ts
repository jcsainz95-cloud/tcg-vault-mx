import { Injectable, Logger } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../../prisma/prisma.service';
import { nameNormOf } from './contact.util';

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

  async run(): Promise<ContactsSyncStats> {
    const stats = await this.prisma.$transaction(
      async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(${SYNC_LOCK_KEY})`;
        return this.syncInTx(tx);
      },
      { timeout: 120_000, maxWait: 10_000 },
    );
    this.logger.log(`card-show-contacts-sync: creados=${stats.created} actualizados=${stats.updated} sin cambio=${stats.unchanged}`);
    return stats;
  }

  private async syncInTx(tx: Prisma.TransactionClient): Promise<ContactsSyncStats> {
    const [orders, leads, signups] = await Promise.all([
      tx.cardShowTicketOrder.findMany({
        where: { status: 'paid', contactId: null },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        select: { mailboxHmac: true, buyerEmail: true, buyerFirstName: true, buyerLastName: true, buyerPhone: true },
      }),
      tx.cardShowLead.findMany({
        where: { confirmedAt: { not: null } },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        select: { mailboxHmac: true, email: true, type: true, name: true, phone: true, unsubscribedAt: true, suppressedUntil: true, updatedAt: true, utmContent: true },
      }),
      tx.cardShowPlayerSignup.findMany({
        where: { confirmedAt: { not: null }, isMinor: false },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        select: { mailboxHmac: true, email: true, playerName: true },
      }),
    ]);

    const agg = new Map<string, Agg>();
    const get = (mailboxHmac: string, email: string | null): Agg => {
      let a = agg.get(mailboxHmac);
      if (!a) {
        a = { mailboxHmac, email, firstName: null, lastName: null, phone: null, brand: null, isMerchant: false, isSponsor: false, unsubAt: null };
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
    }
    const adultLeads = leads.filter((l) => l.utmContent !== 'menor_con_tutor');
    for (const l of [...adultLeads.filter((x) => x.type !== 'visitor'), ...adultLeads.filter((x) => x.type === 'visitor')]) {
      const a = get(l.mailboxHmac, l.email);
      a.firstName ??= l.name;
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
    }

    const rows = [...agg.values()].filter((a) => a.firstName); // todo origen trae nombre; el filtro es un cinturón
    const existing = new Map<string, Prisma.CardShowContactGetPayload<object>>();
    for (let i = 0; i < rows.length; i += 2000) {
      const found = await tx.cardShowContact.findMany({ where: { mailboxHmac: { in: rows.slice(i, i + 2000).map((r) => r.mailboxHmac) } } });
      for (const c of found) existing.set(c.mailboxHmac as string, c);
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
      const contacts = await tx.cardShowContact.findMany({ where: { mailboxHmac: { in: [...new Set(orders.map((o) => o.mailboxHmac))] } }, select: { id: true, mailboxHmac: true } });
      for (const c of contacts) await tx.cardShowTicketOrder.updateMany({ where: { mailboxHmac: c.mailboxHmac as string, status: 'paid', contactId: null }, data: { contactId: c.id } });
    }
    return stats;
  }
}
