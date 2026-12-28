/**
 * external-guide.service.ts — §RASTREO-GUIAS-FUERA (API_CONTRACT_RASTREO_GUIAS_FUERA §4 y §5): seguir solas las guías de
 * salida hechas FUERA del panel. Este servicio solo LEE al proveedor y decide qué evento es creíble; los efectos los hace el
 * único cuerpo, `ShipmentCarrierService.applyCarrierStatus`. ⛔ Ante la duda, un evento NO se aplica.
 */
import { Inject, Injectable, Logger } from '@nestjs/common';
import { Prisma, ShipmentRequest } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { SettingsService } from '../settings/settings.service';
import { SettingKey } from '../settings/settings.constants';
import { SHIPPING_PROVIDER_SELECTION } from '../shipping-provider/shipping-provider.module';
import { ShippingProviderSelection } from '../shipping-provider/shipping-provider.factory';
import {
  ShippingProviderError,
  ShippingProviderPurchaseInFlightError,
  SkydropxMutationForbiddenError,
} from '../shipping-provider/shipping-provider.errors';
import { ProviderEvent, RecentProviderShipment } from '../shipping-provider/shipping-provider.port';
import { LabelClock, SHIPMENTS_LABEL_CLOCK } from './label-clock';
import { CARRIER_ACTOR, ShipmentCarrierService, carrierEventsOf } from './carrier-status.service';
import { duplicateGuide } from './guide-duplicate';
import {
  CarrierPair,
  externalEventTime,
  guideKeyOf,
  isFollowableGuide,
  loadCarrierPairs,
  queryTrackingNumber,
  resolveCarrierCode,
} from './guide-follow';
import { OUTBOUND_ONLY } from './label-subject';
import { NOT_PICKUP, isPickupShipment } from './pickup-shipment';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
/** §5 topes. */
export const EXTERNAL_POLL_BATCH = 20;
export const EXTERNAL_ASSIGN_BATCH = 500;
export const EXTERNAL_NO_DATA_MS = 72 * HOUR;
export const EXTERNAL_STOP_MS = 60 * DAY;
export const ACCOUNT_LIST_TTL_MS = HOUR;
/** §6: alta en la cuenta — a las 24 h sin eventos y a lo sumo 20 en 24 h. */
export const EXTERNAL_REGISTER_AFTER_MS = DAY;
export const EXTERNAL_REGISTER_DAILY_CAP = 20;
/** Candado consultivo del tope diario del alta (propio; censo `lock-keys`). */
export const EXTERNAL_REGISTER_LOCK_KEY = 65_310_730;
const REGISTER_ACTION = 'shipment.external_register';
const REGISTER_RELEASED_ACTION = 'shipment.external_register_released';
/**
 * §4 «dato dudoso»: antes de `max(requestedAt − 24 h, labelCapturedAt − 7 días)` no es de este envío; más de 24 h en el
 * futuro tampoco se cree.
 */
const EVENT_SLACK_MS = DAY;
const EVENT_BEFORE_CAPTURE_MS = 7 * DAY;
/** §4 «Entrega vieja»: una entrega de hace más que esto ya no se le avisa al cliente. */
const OLD_DELIVERY_MS = 7 * DAY;

/** §6: ¿el fallo demuestra que el alta NO se procesó? `401`, `429`, o ni siquiera salió (candado, token). */
function notProcessed(e: unknown): boolean {
  if (e instanceof SkydropxMutationForbiddenError) return true;
  if (!(e instanceof ShippingProviderError) || e instanceof ShippingProviderPurchaseInFlightError) return false;
  return e.code === 'SHIPPING_PROVIDER_BUSY' || e.details.status === 401 || e.details.op === 'token';
}

type Identity = Pick<ShipmentRequest, 'id' | 'trackingCarrierCode' | 'trackingNumber'>;

const sameNumber = (a: string, b: string) => queryTrackingNumber(a).toUpperCase() === queryTrackingNumber(b).toUpperCase();

@Injectable()
export class ExternalGuideService {
  private readonly logger = new Logger(ExternalGuideService.name);

  /**
   * §5: la lista de la cuenta, a lo sumo UNA lectura por hora, compartida. `shipments: null` ⇔ no se pudo leer;
   * `complete` ⇔ además llega hasta la fecha pedida (`readable ∧ coversFrom`).
   */
  private listing: { at: number; shipments: RecentProviderShipment[] | null; complete?: boolean } | null = null;

  constructor(
    private readonly prisma: PrismaService,
    private readonly carrier: ShipmentCarrierService,
    @Inject(SHIPPING_PROVIDER_SELECTION) private readonly selection: ShippingProviderSelection,
    @Inject(SHIPMENTS_LABEL_CLOCK) private readonly clock: LabelClock,
    private readonly settings: SettingsService,
  ) {}

  /** Antes de elegir el lote: cierra las de más de 60 días y da código a las guías a mano que aún no lo tienen. */
  async prepare(): Promise<void> {
    await this.stopExpired();
    await this.assignCodes();
  }

  /** La condición «seguible y viva» como `where`. */
  private liveWhere(): Prisma.ShipmentRequestWhereInput {
    return {
      ...OUTBOUND_ONLY,
      labelSource: 'manual',
      trackingCarrierCode: { not: null },
      trackingNumber: { not: null },
      status: { in: ['guia', 'enviado'] },
    };
  }

  private notStopped(): Prisma.ShipmentRequestWhereInput {
    return { OR: [{ externalTrackingIssue: null }, { externalTrackingIssue: { not: 'stopped' } }] };
  }

  private async stopExpired(): Promise<void> {
    const before = new Date(this.clock.now().getTime() - EXTERNAL_STOP_MS);
    await this.prisma.shipmentRequest.updateMany({
      where: { ...OUTBOUND_ONLY, ...this.liveWhere(), trackingFollowSince: { lt: before }, AND: [this.notStopped()] },
      data: { externalTrackingIssue: 'stopped' },
    });
  }

  /** §5 «guías ya existentes»: sin backfill; un alias nuevo en un despliegue las recoge solo. */
  private async assignCodes(): Promise<void> {
    const open: Prisma.ShipmentRequestWhereInput = {
      ...OUTBOUND_ONLY,
      status: { in: ['guia', 'enviado'] },
      trackingCarrierCode: null,
      AND: [NOT_PICKUP, { OR: [{ labelSource: 'manual' }, { labelSource: null }] }],
    };
    const rows = await this.prisma.shipmentRequest.findMany({
      where: { ...OUTBOUND_ONLY, ...open, trackingNumber: { not: null }, carrier: { not: null } },
      orderBy: [{ requestedAt: 'desc' }, { id: 'desc' }],
      take: EXTERNAL_ASSIGN_BATCH,
      select: { id: true, carrier: true, trackingNumber: true },
    });
    if (rows.length === 0) return;
    const pairs = await loadCarrierPairs(this.prisma);
    const now = this.clock.now();
    for (const r of rows) {
      const code = resolveCarrierCode(r.carrier, pairs);
      if (!code || !queryTrackingNumber(r.trackingNumber as string)) continue;
      await this.prisma.shipmentRequest.updateMany({
        where: { ...OUTBOUND_ONLY, ...open, id: r.id, carrier: r.carrier, trackingNumber: r.trackingNumber },
        data: { trackingCarrierCode: code, trackingFollowSince: now, labelSource: 'manual' },
      });
    }
  }

  /** §5: ≤ 20 por ciclo, por `carrierPolledAt` (nulos primero); «sin datos» / «no disponible», una vez al día. */
  async due(minutes: number): Promise<ShipmentRequest[]> {
    const now = this.clock.now().getTime();
    const daily = ['not_found', 'carrier_unavailable'];
    const rows = await this.prisma.shipmentRequest.findMany({
      where: {
        ...OUTBOUND_ONLY,
        ...this.liveWhere(),
        AND: [
          NOT_PICKUP,
          this.notStopped(),
          {
            OR: [
              { carrierPolledAt: null },
              {
                carrierPolledAt: { lt: new Date(now - minutes * 60_000) },
                // El repetido se revisa cada turno: en cuanto deja de estarlo, sigue solo.
                OR: [{ externalTrackingIssue: null }, { externalTrackingIssue: { in: ['old_events', 'duplicate_number'] } }],
              },
              { carrierPolledAt: { lt: new Date(now - DAY) }, externalTrackingIssue: { in: daily } },
            ],
          },
        ],
      },
      orderBy: [{ carrierPolledAt: { sort: 'asc', nulls: 'first' } }, { id: 'asc' }],
      take: EXTERNAL_POLL_BATCH,
    });
    return rows;
  }

  /**
   * UNA lectura de una guía seguible. Errores del proveedor: los propaga (el job los cuenta y sella `carrierPolledAt`).
   * Toda escritura propia va condicionada a la identidad LEÍDA: si la guía se corrigió entretanto, no toca nada.
   */
  async poll(row: ShipmentRequest, opts: { register: boolean } = { register: false }): Promise<{ events: number; applied: number }> {
    const none = { events: 0, applied: 0 };
    if (!isFollowableGuide(row) || (row.status !== 'guia' && row.status !== 'enviado')) return none;
    if (await isPickupShipment(this.prisma, row)) return none;
    const code = row.trackingCarrierCode as string;
    const number = queryTrackingNumber(row.trackingNumber as string);
    const identity: Identity = { id: row.id, trackingCarrierCode: row.trackingCarrierCode, trackingNumber: row.trackingNumber };
    // §4 «Número repetido»: antes de preguntar al proveedor. Al dejar de estarlo, la marca se quita ANTES de leer.
    if (await duplicateGuide(this.prisma, row.id, row.trackingNumber)) {
      await this.prisma.shipmentRequest.updateMany({
        where: { ...identity, id: row.id, AND: [this.notStopped()] },
        data: { externalTrackingIssue: 'duplicate_number', carrierPolledAt: this.clock.now() },
      });
      return none;
    }
    if (row.externalTrackingIssue === 'duplicate_number') {
      await this.prisma.shipmentRequest.updateMany({
        where: { ...identity, id: row.id, externalTrackingIssue: 'duplicate_number' },
        data: { externalTrackingIssue: null },
      });
    }

    const res = await this.selection.port.trackByNumber(code, number);
    let raw: ProviderEvent[] = res.events;
    /** §6: el proveedor dijo «no la conozco» (404) y la lista de la cuenta, leída, tampoco la tiene. */
    let unknownToProvider = false;
    if (!res.found) {
      // §1 (a): quizá se hizo en la página de Skydropx con la cuenta de la tienda ⇒ se lee por id. ⛔ Solo lecturas.
      let ref = row.externalTrackingRef;
      if (!ref) {
        const found = await this.findInAccount(code, number);
        ref = found.id;
        unknownToProvider = found.searched;
        if (ref) await this.prisma.shipmentRequest.updateMany({ where: { ...identity, id: row.id, externalTrackingRef: null }, data: { externalTrackingRef: ref } });
      }
      if (ref) raw = await this.readByRef(ref, number);
    }
    const { events, old } = await this.credible(row, raw);
    let applied = 0;
    const guideKey = guideKeyOf(row) as string;
    // §4 «Entrega vieja»: se decide por la LECTURA entera (sus avisos anteriores a la entrega tampoco salen).
    const stale = this.clock.now().getTime() - OLD_DELIVERY_MS;
    const muteCustomer = events.some((e) => e.status === 'delivered' && e.occurredAt.getTime() < stale);
    for (const ev of events) {
      const r = await this.carrier.applyCarrierStatus(row.id, { ...ev, guideKey, muteCustomer });
      // Se capturó el mismo número mientras se leía: la marca y el sello ya quedaron bajo el candado.
      if (r.reason === 'duplicate_number') return none;
      if (r.applied) applied += 1;
    }
    await this.settle(row, identity, events.length, old);
    if (opts.register && unknownToProvider) await this.maybeRegister(row, identity, code, number);
    return { events: events.length, applied };
  }

  /** §4 «dato dudoso»: sin fecha, anterior a la ventana o del futuro ⇒ fuera. La llave es `estado:fecha` (⛔ no el id). */
  private async credible(row: ShipmentRequest, raw: readonly ProviderEvent[]) {
    const now = this.clock.now();
    const captured = row.labelCapturedAt ? row.labelCapturedAt.getTime() - EVENT_BEFORE_CAPTURE_MS : -Infinity;
    const min = Math.max(row.requestedAt.getTime() - EVENT_SLACK_MS, captured);
    const max = now.getTime() + EVENT_SLACK_MS;
    const good: ProviderEvent[] = [];
    let old = 0;
    for (const e of raw) {
      const t = externalEventTime(e.occurredAt);
      if (!Number.isFinite(t) || t > max) continue;
      if (t < min) {
        old += 1;
        continue;
      }
      good.push({ ...e, occurredAt: new Date(t).toISOString(), providerEventId: null });
    }
    for (const e of good) if (e.status === null && e.rawStatus) await this.carrier.recordUnknownStatus(row.id, e.rawStatus, now);
    const events = carrierEventsOf({ events: good, carrierStatus: null, statusUpdatedAt: null, trackingNumber: null }, now, {
      trackingUrl: null,
      labelUrl: null,
    });
    return { events, old };
  }

  /** Lo que queda escrito tras leer: la marca (`old_events` / `not_found` / ninguna) y el sello del sondeo. */
  private async settle(row: ShipmentRequest, identity: Identity, good: number, old: number): Promise<void> {
    const now = this.clock.now();
    if (good > 0 || old > 0) {
      await this.prisma.shipmentRequest.updateMany({
        where: { ...identity, id: row.id, AND: [this.notStopped()] },
        data: { externalTrackingIssue: good > 0 ? null : 'old_events' },
      });
    } else if (row.trackingFollowSince && now.getTime() - row.trackingFollowSince.getTime() >= EXTERNAL_NO_DATA_MS) {
      const seen = await this.prisma.shipmentCarrierEvent.count({ where: { shipmentRequestId: row.id, providerShipmentId: guideKeyOf(row) as string } });
      if (seen === 0) {
        await this.prisma.shipmentRequest.updateMany({ where: { ...identity, id: row.id, externalTrackingIssue: null }, data: { externalTrackingIssue: 'not_found' } });
      }
    }
    await this.prisma.shipmentRequest.updateMany({ where: { ...identity, id: row.id }, data: { carrierPolledAt: now } });
  }

  /**
   * El detalle por id (`GET /shipments/{id}`). `404` ⇒ todavía nada. Si trae OTRO número, no se cree. Sin historial, solo un
   * estado CONOCIDO y FECHADO cuenta (un `workflow_status` cualquiera no debe encender alertas).
   */
  private async readByRef(ref: string, number: string): Promise<ProviderEvent[]> {
    let state;
    try {
      state = await this.selection.port.getShipment(ref);
    } catch (e) {
      if (e instanceof ShippingProviderError && e.details.status === 404) return [];
      throw e;
    }
    if (state.trackingNumber && !sameNumber(state.trackingNumber, number)) return [];
    if (state.events.length > 0) return state.events;
    if (!state.carrierStatus) return [];
    return [{ status: state.carrierStatus, rawStatus: state.carrierStatus, occurredAt: state.statusUpdatedAt }];
  }

  /**
   * §4: el envío de la CUENTA con este número y esta paquetería. `searched` ⇔ la lista se leyó COMPLETA y no hay ninguno
   * parecido.
   * Dos candidatos, otra paquetería o un envío que ya es de una guía nuestra ⇒ no se adopta.
   */
  private async findInAccount(code: string, number: string): Promise<{ id: string | null; searched: boolean }> {
    const now = this.clock.now().getTime();
    if (!this.listing || now - this.listing.at >= ACCOUNT_LIST_TTL_MS) {
      const slot: { at: number; shipments: RecentProviderShipment[] | null; complete?: boolean } = { at: now, shipments: null };
      this.listing = slot;
      try {
        const r = await this.selection.port.recentShipments(new Date(now - EXTERNAL_STOP_MS));
        if (r.readable) {
          slot.shipments = r.shipments;
          slot.complete = r.coversFrom;
        }
      } catch {
        slot.shipments = null;
      }
    }
    const list = this.listing.shipments;
    if (!list) return { id: null, searched: false };
    const same = list.filter((s) => s.trackingNumber && sameNumber(s.trackingNumber, number));
    // §6 (RGF-S3): de una lista truncada no se puede decir «no está» ⇒ ⛔ sin alta.
    if (same.length === 0) return { id: null, searched: this.listing.complete === true };
    const pairs: CarrierPair[] = await loadCarrierPairs(this.prisma);
    const match = same.filter(
      (s) => !s.hasError && (s.carrierName?.trim().toLowerCase() === code || resolveCarrierCode(s.carrierName, pairs) === code),
    );
    if (match.length !== 1) return { id: null, searched: false };
    const id = match[0].providerShipmentId;
    const [ours, paid] = await Promise.all([
      this.prisma.shipmentRequest.count({ where: { providerShipmentId: id } }),
      this.prisma.shipmentPaidLabel.count({ where: { providerShipmentId: id } }),
    ]);
    return { id: ours + paid > 0 ? null : id, searched: false };
  }

  /**
   * §6 — dar de alta en la cuenta. Apagado ⇒ nada. Una guía seguible, ≥ 24 h sin un solo evento, sin referencia y sin
   * sello: el CAS sella `externalRegisteredAt` y DESPUÉS sale el único `POST`. Solo lo que demuestra que no se procesó
   * (`401`, `429`, no llegó a salir) devuelve el sello; ante resultado incierto ⛔ no se repite (la lista lo encuentra).
   */
  private async maybeRegister(row: ShipmentRequest, identity: Identity, code: string, number: string): Promise<void> {
    if ((await this.settings.get<boolean>(SettingKey.SHIPPING_EXTERNAL_TRACKING_REGISTER)) !== true) return;
    const now = this.clock.now();
    if (!row.trackingFollowSince || now.getTime() - row.trackingFollowSince.getTime() < EXTERNAL_REGISTER_AFTER_MS) return;
    const guideKey = guideKeyOf(row) as string;
    const numberKey = `${code}:${number.toUpperCase()}`;
    const claimed = await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(${EXTERNAL_REGISTER_LOCK_KEY}::bigint)`;
      const since = new Date(now.getTime() - DAY);
      if ((await tx.auditLog.count({ where: { action: REGISTER_ACTION, createdAt: { gt: since } } })) >= EXTERNAL_REGISTER_DAILY_CAP) return false;
      if ((await tx.shipmentCarrierEvent.count({ where: { shipmentRequestId: row.id, providerShipmentId: guideKey } })) > 0) return false;
      // Una guía corregida y devuelta a un número ya dado de alta no se da de alta otra vez.
      const same = { entityId: row.id, after: { path: ['numberKey'], equals: numberKey } };
      const [sent, released] = [
        await tx.auditLog.count({ where: { ...same, action: REGISTER_ACTION } }),
        await tx.auditLog.count({ where: { ...same, action: REGISTER_RELEASED_ACTION } }),
      ];
      if (sent > released) return false;
      const cas = await tx.shipmentRequest.updateMany({
        where: {
          ...OUTBOUND_ONLY,
          ...identity,
          id: row.id,
          status: { in: ['guia', 'enviado'] },
          externalRegisteredAt: null,
          externalTrackingRef: null,
          OR: [{ externalTrackingIssue: null }, { externalTrackingIssue: 'not_found' }],
        },
        data: { externalRegisteredAt: now },
      });
      if (cas.count !== 1) return false;
      await this.registerAudit(tx, REGISTER_ACTION, row.id, numberKey, now);
      return true;
    });
    if (!claimed) return;
    try {
      const { shipmentId } = await this.selection.port.registerExternal(code, number);
      if (shipmentId) {
        await this.prisma.shipmentRequest.updateMany({ where: { ...identity, id: row.id, externalTrackingRef: null }, data: { externalTrackingRef: shipmentId } });
      }
    } catch (e) {
      const err = e instanceof ShippingProviderError ? e : null;
      this.logger.warn(`external_register_failed shipmentId=${row.id}: ${err ? `${err.code} status=${String(err.details.status ?? err.providerStatus ?? '')}` : 'error'}`);
      if (err?.providerStatus === 422) {
        await this.prisma.shipmentRequest.updateMany({ where: { ...identity, id: row.id }, data: { externalTrackingIssue: 'carrier_unavailable' } });
      } else if (notProcessed(e)) {
        await this.prisma.$transaction(async (tx) => {
          await tx.shipmentRequest.updateMany({ where: { ...identity, id: row.id, externalRegisteredAt: now }, data: { externalRegisteredAt: null } });
          await this.registerAudit(tx, REGISTER_RELEASED_ACTION, row.id, numberKey, now);
        });
      }
    }
  }

  private async registerAudit(tx: Prisma.TransactionClient, action: string, shipmentId: string, numberKey: string, now: Date): Promise<void> {
    await tx.auditLog.create({
      data: {
        actorUserId: null,
        actorRole: null,
        action,
        entityType: 'ShipmentRequest',
        entityId: shipmentId,
        after: { numberKey, actor: CARRIER_ACTOR },
        createdAt: now,
      },
    });
  }
}
