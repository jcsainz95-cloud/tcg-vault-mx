/**
 * carrier-status.service.ts — ⭐💰 D2d: el rastreo de una guía de Skydropx (API_CONTRACT §M4-SHIP.19.3, §19.10,
 * §19.18.1–.2, §19.19.9–.10, §19.29.6 AG-11/AG-12).
 *
 *  - `applyCarrierStatus(shipmentId, event)` — UN cuerpo, normativo. Lo llaman el sondeo (`shipment-tracking-poll`), el job
 *    de la guía en proceso (`shipment-label-processing`) y `refresh-tracking` (mismo cuerpo que el sondeo con `{shipmentId}`).
 *    Un webhook futuro sería su cuarto llamador (`C-SDX-5`). Idempotente: el `@@unique` del evento es el primer candado y
 *    los CAS de estado el segundo (criterio 241, PS-72).
 *  - `pollShipment(row, mode)` — una lectura `getShipment` ⇒ eventos nuevos en orden ⇒ `applyCarrierStatus`; relleno de
 *    `labelUrl` nula (§19.19.9); estado desconocido ⇒ log + bitácora, ⛔ nunca un `500` (§19.19.10).
 *
 * ⛔ Este fichero no compra ni cancela: solo `getShipment` del puerto (PS-99, PS-117).
 */
import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import { CarrierStatus, Prisma, ShipmentRequest } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { BusinessException } from '../../common/business.exception';
import { SHIPPING_PROVIDER_SELECTION } from '../shipping-provider/shipping-provider.module';
import { ShippingProviderSelection } from '../shipping-provider/shipping-provider.factory';
import { ProviderShipmentState } from '../shipping-provider/shipping-provider.port';
import { providerUrlsFrom } from '../shipping-provider/provider-url';
import { SpendAlertsService } from '../spend-alerts/spend-alerts.service';
import { ShipmentsService } from './shipments.service';
import { ShipmentPrepService } from './shipment-prep.service';
import { LabelClock, SHIPMENTS_LABEL_CLOCK } from './label-clock';
import { CARRIER_NOTICES, CarrierNotice, CarrierNoticePort } from './carrier-notices';
import { asRate } from './label-view';
import { safeErrorTag } from './guest-mail-link';
import { LABEL_SUBJECT_SELECT, LabelSubject, labelSubjectOf, lockSubjectRows } from './label-subject';
import { INBOUND_SELL_REQUEST_GUARD_SELECT, inboundGuideBlock, sellerCarrierLabelOf } from './label-inbound';
import { writeSellRequestGuide } from '../buylist/sell-request-guide';
import { moveInboundRequestByCarrier, reopenByCarrier } from '../buylist/inbound-carrier-move';
import { MAIL_PORT, MailPort } from '../mail/mail.port';
import { buylistPortalUrl, sellRequestReopenedTemplate } from '../buylist/buylist-mail.templates';
import { SettingsService } from '../settings/settings.service';
import { SettingKey } from '../settings/settings.constants';
import { InboundGuideNoticeService } from './inbound-guide-notice.service';
import { INBOUND_MOVEMENT_STATUSES } from './inbound-carrier';
import { duplicateGuide } from './guide-duplicate';
import { guideKeyOf, isFollowableGuide } from './guide-follow';
import { isPickupShipment } from './pickup-shipment';

type Tx = Prisma.TransactionClient;
const TX = { maxWait: 10_000, timeout: 30_000 } as const;
/** Actor de las escrituras del rastreo en la bitácora (sin persona: `actorUserId` nulo). */
export const CARRIER_ACTOR = 'system:carrier-poll';

/** §19.3: el evento que `applyCarrierStatus` aplica. `observedAt` = el `now` del sondeo que lo vio (SEC-SDX-1/2). */
export interface CarrierEventInput {
  status: CarrierStatus;
  occurredAt: Date;
  observedAt: Date;
  detail?: string | null;
  branchName?: string | null;
  trackingNumber?: string | null;
  /** Ya VALIDADAS por `providerUrlsFrom` (SEC-SDX-5); ⛔ nunca la URL cruda del proveedor. */
  trackingUrl?: string | null;
  labelUrl?: string | null;
  providerEventKey: string;
  /** Construido a partir del estado actual porque la API no dio historial (§19.18.2). */
  synthetic: boolean;
  /**
   * §RASTREO-GUIAS-FUERA §4: la llave de guía con la que se LEYÓ. Si bajo el candado no es la de la fila (se corrigió el
   * número mientras tanto) no se aplica nada. ⛔ Obligatoria para una guía hecha fuera.
   */
  guideKey?: string;
  /**
   * §RASTREO-GUIAS-FUERA §4 «Entrega vieja» (RGF-S5): la lectura trae un `delivered` de hace más de 7 días. El envío
   * avanza y mueve piezas igual, pero ⛔ ningún correo al cliente (AV-5, 17, 18, 19), ni después: los sellos se ponen.
   */
  muteCustomer?: boolean;
}

export interface ApplyResult {
  applied: boolean;
  reason?: 'not_found' | 'not_provider' | 'stale_guide' | 'unchanged' | 'duplicate' | 'duplicate_number';
  /** Qué ganó este evento (los correos post-commit salen SOLO de aquí: el ganador del CAS y nadie más). */
  labeled?: boolean;
  shipped?: boolean;
  delivered?: boolean;
  notices: CarrierNotice[];
  /** ⭐ rev BSD-1: qué aviso sale si `labeled` (salida AV-4; guía de entrada AV-7 con la etiqueta, §BSD.3). */
  labelNotice?: 'AV-4' | 'AV-7';
  /** §BUYLIST-RASTREO: la solicitud que ESTE evento reabrió (el correo de rectificación sale SOLO del ganador del CAS). */
  reopenedSellRequestId?: string;
}

/** §19.29.6 AG-11 (🔴, con correo al dueño, `HECHOS.md:62`) y AG-12 (🟡). */
const AG11: ReadonlySet<CarrierStatus> = new Set<CarrierStatus>(['in_return', 'destroyed']);
const AG12: ReadonlySet<CarrierStatus> = new Set<CarrierStatus>(['exception', 'retained', 'delivery_attempt']);

function parseDate(v: string | null | undefined): Date | null {
  if (!v) return null;
  const t = Date.parse(v);
  return Number.isFinite(t) ? new Date(t) : null;
}

/**
 * ⭐ D2e (§19.33.2) — el valor crudo de un estado que NO es uno de los 12: recortado a 64 y sin caracteres de control (la
 * MISMA forma para la bitácora `carrier_status_unknown`, el `detail` y la llave).
 */
export function unknownStatusValue(raw: string): string {
  // eslint-disable-next-line no-control-regex
  return raw.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 64);
}

/**
 * §19.10 + §19.18.2 — los eventos de UNA lectura, en orden `occurredAt asc`. Con historial: uno por evento legible (llave:
 * el id del evento si viene; si no, `estado:fecha`). Sin historial: UN evento sintético `{status, occurredAt: updated_at ??
 * now, synthetic:true, providerEventKey: updated_at ? status+':'+updated_at : status}` — 🔒 la llave NUNCA lleva `now`.
 * ⭐ D2e (§19.33.2): un valor fuera de los 12 se aplica COMO `exception` con `detail = 'Estado no reconocido: ' + v` (+ ' · ' +
 * el detalle crudo) y el «estado» de la llave = `'unknown:' + v` (⛔ nunca `exception`: un `exception` real del mismo instante
 * es OTRO evento).
 * Función PURA (la prueba la usa directamente).
 */
export function carrierEventsOf(
  state: Pick<ProviderShipmentState, 'events' | 'carrierStatus' | 'statusUpdatedAt' | 'trackingNumber'> &
    Partial<Pick<ProviderShipmentState, 'unknownCarrierStatus'>>,
  observedAt: Date,
  urls: { trackingUrl: string | null; labelUrl: string | null },
): CarrierEventInput[] {
  const updatedAt = state.statusUpdatedAt?.trim() || null;
  const common = { observedAt, trackingNumber: state.trackingNumber ?? null, trackingUrl: urls.trackingUrl, labelUrl: urls.labelUrl };
  const unknownDetail = (v: string, raw?: string | null) => `Estado no reconocido: ${v}${raw?.trim() ? ` · ${raw.trim()}` : ''}`;
  const history = (state.events ?? [])
    .map((e) => {
      if (e.status !== null) return { e, status: e.status as CarrierStatus, keyState: e.status as string, detail: e.detail ?? null };
      const v = e.rawStatus ? unknownStatusValue(e.rawStatus) : '';
      if (!v) return null;
      return { e, status: 'exception' as CarrierStatus, keyState: `unknown:${v}`, detail: unknownDetail(v, e.detail) };
    })
    .filter((x): x is NonNullable<typeof x> => x !== null);
  if (history.length > 0) {
    const out = history.map(({ e, status, keyState, detail }, i) => {
      const at = parseDate(e.occurredAt);
      const providerEventKey = e.providerEventId ? `id:${e.providerEventId}` : at ? `${keyState}:${e.occurredAt?.trim()}` : keyState;
      return {
        i,
        ev: {
          ...common,
          status,
          occurredAt: at ?? parseDate(updatedAt) ?? observedAt,
          detail,
          branchName: e.branchName ?? null,
          providerEventKey,
          synthetic: false,
        } as CarrierEventInput,
      };
    });
    out.sort((a, b) => a.ev.occurredAt.getTime() - b.ev.occurredAt.getTime() || a.i - b.i);
    return out.map((x) => x.ev);
  }
  if (!state.carrierStatus) {
    const v = state.unknownCarrierStatus ? unknownStatusValue(state.unknownCarrierStatus) : '';
    if (!v) return [];
    return [
      {
        ...common,
        status: 'exception',
        occurredAt: parseDate(updatedAt) ?? observedAt,
        detail: unknownDetail(v),
        providerEventKey: updatedAt ? `unknown:${v}:${updatedAt}` : `unknown:${v}`,
        synthetic: true,
      },
    ];
  }
  return [
    {
      ...common,
      status: state.carrierStatus as CarrierStatus,
      occurredAt: parseDate(updatedAt) ?? observedAt,
      providerEventKey: updatedAt ? `${state.carrierStatus}:${updatedAt}` : state.carrierStatus,
      synthetic: true,
    },
  ];
}

@Injectable()
export class ShipmentCarrierService {
  private readonly logger = new Logger(ShipmentCarrierService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly shipments: ShipmentsService,
    private readonly prep: ShipmentPrepService,
    private readonly alerts: SpendAlertsService,
    @Inject(SHIPPING_PROVIDER_SELECTION) private readonly selection: ShippingProviderSelection,
    @Inject(SHIPMENTS_LABEL_CLOCK) private readonly clock: LabelClock,
    @Inject(CARRIER_NOTICES) private readonly notices: CarrierNoticePort,
    // ⭐ rev BSD-1 (§BSD.3, §BSD.4.7): la guía de ENTRADA «en proceso» que recibe su número escribe la solicitud (el plazo del
    // vendedor) y manda AV-7 con la etiqueta. `@Optional()` por los tests unitarios legacy que construyen el servicio a mano.
    @Optional() private readonly settings?: SettingsService,
    @Optional() private readonly inboundNotice?: InboundGuideNoticeService,
    @Optional() @Inject(MAIL_PORT) private readonly mail?: MailPort,
  ) {}

  // ================================================================ applyCarrierStatus (§19.3)

  async applyCarrierStatus(shipmentId: string, event: CarrierEventInput): Promise<ApplyResult> {
    const now = this.clock.now();
    const res = await this.prisma.$transaction(async (tx) => {
      // 1. La MISMA puerta de §M4-SHIP.5: el candado de la fila, primera sentencia. ⭐ rev BSD-1: la política de la fila
      //    (`kind`/`sellRequestId`, inmutables) decide el orden (I-BSD-4: en la guía de ENTRADA, la solicitud antes que la
      //    fila). La guía de entrada solo entra aquí por el job de «en proceso» (⛔ sondeo de rastreo, I-BSD-6).
      const head = await tx.shipmentRequest.findUnique({ where: { id: shipmentId }, select: LABEL_SUBJECT_SELECT });
      if (!head) return { applied: false, reason: 'not_found', notices: [] } as ApplyResult;
      const subject = labelSubjectOf(head);
      await lockSubjectRows(tx, subject, shipmentId);
      // El dial del plazo del vendedor, con la MISMA tx (⛔ `this.prisma` dentro de una tx interactiva agota el pool).
      const shipDeadlineDays =
        subject.sellRequestId && this.settings ? await this.settings.getNumber(SettingKey.BUYLIST_SHIP_DEADLINE_BUSINESS_DAYS, tx) : null;
      const row = await tx.shipmentRequest.findUniqueOrThrow({ where: { id: shipmentId } });
      // 2. Solo una guía de Skydropx o una hecha fuera SEGUIBLE (§RASTREO-GUIAS-FUERA §4), leída con SU llave.
      const skydropx = row.labelSource === 'skydropx' && !!row.providerShipmentId;
      const external =
        !skydropx &&
        !!event.guideKey &&
        isFollowableGuide(row) &&
        (row.status === 'guia' || row.status === 'enviado' || row.status === 'entregado') &&
        !(await isPickupShipment(tx, row));
      const guideKey = guideKeyOf(row);
      if (event.guideKey && (skydropx || isFollowableGuide(row)) && event.guideKey !== guideKey) {
        return { applied: false, reason: 'stale_guide', notices: [] } as ApplyResult;
      }
      if ((!skydropx && !external) || !guideKey) {
        this.logger.error(`applyCarrierStatus sobre una guía que no se sigue shipmentId=${shipmentId}`);
        return { applied: false, reason: 'not_provider', notices: [] } as ApplyResult;
      }
      // §RASTREO-GUIAS-FUERA §4 «Número repetido»: bajo el candado ⇒ ni estado, ni piezas, ni correos, ni avisos internos.
      if (external && (await duplicateGuide(tx, shipmentId, row.trackingNumber))) {
        await tx.shipmentRequest.updateMany({
          where: {
            id: shipmentId,
            status: { in: ['guia', 'enviado'] },
            OR: [{ externalTrackingIssue: null }, { externalTrackingIssue: { not: 'stopped' } }],
          },
          data: { externalTrackingIssue: 'duplicate_number', carrierPolledAt: now },
        });
        return { applied: false, reason: 'duplicate_number', notices: [] } as ApplyResult;
      }
      // «Guía en proceso» que recibe su número: el `created` lleva el número aunque el estado no cambie (no es «sin cambio»).
      const processingCreated =
        event.status === 'created' && row.labelProcessingSince !== null && row.trackingNumber === null && !!event.trackingNumber;
      // 2b. 🔒 SEC-SDX-2: sintético con el mismo estado ⇒ solo `carrierPolledAt` (ni fila, ni correo, ni bitácora).
      if (event.synthetic && event.status === row.carrierStatus && !processingCreated) {
        await tx.shipmentRequest.updateMany({ where: { id: shipmentId }, data: { carrierPolledAt: now } });
        return { applied: false, reason: 'unchanged', notices: [] } as ApplyResult;
      }
      // 3. El evento (único por guía y llave). Conflicto ⇒ ⛔ nada más se escribe. `createMany … skipDuplicates` (ON CONFLICT
      //    DO NOTHING): un P2002 dentro de una tx interactiva la abortaría entera.
      const ins = await tx.shipmentCarrierEvent.createMany({
        data: [
          {
            shipmentRequestId: shipmentId,
            providerShipmentId: guideKey,
            status: event.status,
            occurredAt: event.occurredAt,
            detail: event.detail ?? null,
            branchName: event.branchName ?? null,
            providerEventKey: event.providerEventKey,
            observedAt: event.observedAt,
          },
        ],
        skipDuplicates: true,
      });
      if (ins.count !== 1) {
        // §RASTREO-GUIAS-FUERA §4: corregir la guía anula `carrierStatus`; si la llave vuelve a una ya vista, sus eventos
        // están guardados y aquí se repone el último estado (mismo CAS monótono; ningún efecto ni correo).
        if (external) await this.advanceCarrierStatus(tx, shipmentId, event);
        return { applied: false, reason: 'duplicate', notices: [] } as ApplyResult;
      }
      const muted = external && event.muteCustomer === true;
      if (muted) {
        for (const column of ['deliveredNoticeSentAt', 'branchNoticeSentAt', 'lastDeliveryAttemptAt'] as const) {
          await tx.shipmentRequest.updateMany({ where: { id: shipmentId, [column]: null }, data: { [column]: now } });
        }
      }
      // 4. 🔒 SEC-SDX-9: un evento más viejo que el último cambio NO retrocede `carrierStatus` (los efectos de 5 siguen).
      //    ⭐ D2e (§19.33.4): `created` es el MÍNIMO del orden — desde `created` (lo escribió la compra con NUESTRO reloj) avanza
      //    cualquier estado aunque venga fechado unos segundos antes (desfase de relojes). Para todo lo demás, SEC-SDX-9 intacta.
      //    (`next` con nombre propio: el censo de escritores de `status` lee `x.status` suelto como un `status` abreviado.)
      await this.advanceCarrierStatus(tx, shipmentId, event);
      // 5. Efectos, TODOS con su precondición en el `WHERE`.
      const out: ApplyResult = { applied: true, notices: [], labelNotice: subject.labelNotice };
      const transition = async (to: 'enviado' | 'entregado', deliveredAt?: Date) => {
        try {
          const t = await this.shipments.transitionFromProvider(tx, shipmentId, to, { now, deliveredAt });
          out.shipped = out.shipped || t.shipped;
          out.delivered = out.delivered || t.delivered;
        } catch (e) {
          // Una guarda de §M4-SHIP.6 (pedido devuelto, origen reembolsado, nada que enviar): el evento queda registrado y el
          // envío NO avanza; lo resuelve una persona. ⛔ Nunca un `500` del job.
          const code = e instanceof BusinessException ? e.code : 'UNKNOWN';
          this.logger.warn(`carrier_transition_blocked shipmentId=${shipmentId} to=${to} code=${code}`);
        }
      };
      // ⭐ rev BSD-1 (I-BSD-6, P-BSD-5): la guía de ENTRADA no sigue el rastreo — solo el `created` que trae el número de una
      // guía «en proceso»; ⛔ ni `enviado`/`entregado` (CHECK `shipment_inbound_status`) ni AV-17/18/19.
      if (!subject.inTrackingPoll && event.status !== 'created') {
        // §BUYLIST-RASTREO: un ESCANEO real (recolectado/en tránsito/…/entregado) mueve la SOLICITUD `aceptada → en_transito` por
        // sistema (CAS + bitácora); ⛔ ninguna otra consecuencia (ni dinero, ni `recibida`, ni correos, ni la fila de entrada).
        if (subject.inboundCarrierMove && subject.sellRequestId && INBOUND_MOVEMENT_STATUSES.has(event.status)) {
          const moved = await moveInboundRequestByCarrier(tx, subject.sellRequestId, shipmentId, event, now);
          // Reapertura (dueño: B): si no estaba `aceptada`, quizá la cerró el barrido con el paquete ya en camino.
          if (!moved && this.settings) {
            const settings = this.settings;
            const r = await reopenByCarrier(tx, subject.sellRequestId, shipmentId, event, now, {
              capPerMonthCents: async (userId) =>
                (await tx.kycProfile.findUnique({ where: { userId }, select: { capPerMonthCentsOverride: true } }))?.capPerMonthCentsOverride ??
                (await settings.getNumber(SettingKey.BUYLIST_CAP_PER_MONTH_CENTS, tx)),
            });
            if (r.reopened) out.reopenedSellRequestId = subject.sellRequestId;
            else if (r.reason !== 'not_candidate' && r.reason !== 'race') {
              this.logger.warn(`buylist_reopen_skipped sellRequestId=${subject.sellRequestId} reason=${r.reason}`);
              // m-14: queda en la bitácora (una vez por solicitud y motivo) para que el dueño pueda listarlas sin logs.
              const seen = await tx.auditLog.findFirst({
                where: { action: 'buylist.reopen_skipped', entityId: subject.sellRequestId, after: { path: ['reason'], equals: r.reason } },
                select: { id: true },
              });
              if (!seen) {
                await tx.auditLog.create({
                  data: { actorUserId: null, actorRole: null, action: 'buylist.reopen_skipped', entityType: 'SellRequest', entityId: subject.sellRequestId, after: { reason: r.reason, shipmentId, carrierStatus: event.status, actor: 'system:carrier' }, createdAt: now },
                });
              }
            }
          }
        }
        await tx.shipmentRequest.updateMany({ where: { id: shipmentId }, data: { carrierPolledAt: now } });
        return out;
      }
      switch (event.status) {
        case 'created':
          if (processingCreated) out.labeled = await this.setTrackingFromProvider(tx, row, event, now, subject, shipDeadlineDays);
          break;
        case 'picked_up':
        case 'in_transit':
        case 'last_mile':
          await transition('enviado');
          break;
        case 'delivered': {
          // 🔒 SEC-SDX-1: la fecha desde la que corre el plazo es la de cuando NOSOTROS lo supimos.
          const deliveredAt = new Date(Math.max(event.occurredAt.getTime(), event.observedAt.getTime()));
          await transition('entregado', deliveredAt);
          out.notices.push('AV-17'); // el hecho «la paquetería confirmó» ocurrió, gane o no el CAS de estado (PS-75)
          break;
        }
        case 'delivered_to_branch':
          await transition('enviado'); // ⛔ NUNCA `entregado` (decisión 6)
          out.notices.push('AV-18');
          break;
        case 'delivery_attempt':
          out.notices.push('AV-19');
          break;
        default:
          // exception | retained | in_return | destroyed | canceled: sin cambio de estado; ⛔ sin correo al cliente. La
          // alerta del operador se DERIVA (`carrierAlertActive`); `canceled` con `providerCanceledAt` ⇒ nada (lo cancelamos).
          break;
      }
      // AG-11 / AG-12 (§19.29.6): avisos al dueño (Sistema), en la tx del hecho (outbox: el correo lo despacha D2g).
      // §RETIRO-SALIDA: en un RETIRO `enviado` con `in_return` solo se emite AG-28 (más abajo); el directo conserva su AG-11.
      const retiroInReturn = event.status === 'in_return' && row.orderId === null && row.status === 'enviado';
      if (!retiroInReturn && (AG11.has(event.status) || AG12.has(event.status))) {
        const carrierName = row.carrier ?? asRate(row.chosenRateJson)?.carrierName ?? null;
        const immediate = AG11.has(event.status);
        await this.alerts.raise(
          tx,
          {
            kind: immediate ? 'parcel_returned' : 'parcel_problem',
            severity: immediate ? 'immediate' : 'digest',
            dedupKey: immediate
              ? `ag11:${shipmentId}:${event.status}`
              : event.status === 'delivery_attempt'
                ? `ag12:${shipmentId}:${event.status}:${event.providerEventKey}`
                : `ag12:${shipmentId}:${event.status}`,
            shipmentRequestId: shipmentId,
            orderId: row.orderId,
            amountCents: immediate ? row.shippingCostCents : null,
            facts: immediate ? { status: event.status, carrierName, chargedCents: row.shippingCostCents } : { status: event.status, carrierName },
          },
          now,
        );
      }
      // AG-28 (§RETIRO-SALIDA contrato b): el transportista devuelve un RETIRO ya `enviado` (las cartas ya salieron de la bóveda) ⇒ aviso
      // inmediato al dueño con correo (outbox); ⛔ no mueve piezas: si el paquete vuelve, se regresa a mano (no hay botón todavía). Sin PII.
      if (event.status === 'in_return' && row.orderId === null && row.status === 'enviado') {
        const pieceCount = await tx.shipmentItem.count({ where: { shipmentRequestId: shipmentId, prepStatus: { not: 'missing' } } });
        await this.alerts.raise(
          tx,
          {
            kind: 'retiro_parcel_returned',
            severity: 'immediate',
            dedupKey: `ag28:${shipmentId}`,
            shipmentRequestId: shipmentId,
            orderId: null,
            amountCents: null,
            facts: { folio: row.folio, carrierStatus: event.status, observedAt: event.observedAt.toISOString(), pieceCount },
          },
          now,
        );
      }
      // 6. Último sondeo.
      await tx.shipmentRequest.updateMany({ where: { id: shipmentId }, data: { carrierPolledAt: now } });
      // 7. Bitácora.
      await tx.auditLog.create({
        data: {
          actorUserId: null,
          actorRole: null,
          action: 'shipment.carrier_event',
          entityType: 'ShipmentRequest',
          entityId: shipmentId,
          after: {
            status: event.status,
            occurredAt: event.occurredAt.toISOString(),
            providerShipmentId: guideKey,
            synthetic: event.synthetic,
            ...(out.labeled || out.shipped || out.delivered
              ? { transition: out.delivered ? 'entregado' : out.shipped ? 'enviado' : 'guia' }
              : {}),
            actor: CARRIER_ACTOR,
          },
          createdAt: now,
        },
      });
      return out;
    }, TX);

    // Post-commit, best-effort (§R.4): ⛔ nada de esto puede tumbar el sondeo.
    // AV-4 (su sello); ⭐ rev BSD-1: la guía de entrada manda AV-7 con la etiqueta (⛔ nunca AV-4, §BSD.3).
    if (res.labeled && res.labelNotice === 'AV-7') await this.inboundNotice?.notifyLabeled(shipmentId);
    else if (res.labeled) await this.shipments.notifyLabelCaptured(shipmentId);
    // §RASTREO-GUIAS-FUERA «Entrega vieja»: de una lectura muda no sale ningún aviso al cliente.
    const muted = event.muteCustomer === true;
    if (res.shipped && !muted) await this.shipments.notifyShipped(shipmentId); // AV-5 al ganador del CAS
    if (res.reopenedSellRequestId) await this.sendReopenNotice(res.reopenedSellRequestId);
    for (const notice of muted ? [] : res.notices) {
      try {
        await this.notices.notify(shipmentId, notice, {
          status: event.status,
          occurredAt: event.occurredAt,
          observedAt: event.observedAt,
          branchName: event.branchName ?? null,
          providerEventKey: event.providerEventKey,
        });
      } catch (e) {
        // ⛔ Nunca `e.message` (QA M-1 sobre 7d930c4e, como D-8): el aviso arma el enlace con token del correo.
        this.logger.error(`carrier_notice_failed shipmentId=${shipmentId} notice=${notice} (${safeErrorTag(e)})`);
      }
    }
    return res;
  }

  /** El CAS de `carrierStatus` (SEC-SDX-9 + D2e §19.33.4): un evento más viejo no retrocede; `created` es el mínimo. */
  private async advanceCarrierStatus(tx: Tx, shipmentId: string, event: CarrierEventInput): Promise<void> {
    const next: CarrierStatus = event.status;
    await tx.shipmentRequest.updateMany({
      where: {
        id: shipmentId,
        OR: [{ carrierStatus: null }, { carrierStatus: { not: next } }],
        AND: [{ OR: [{ carrierStatusAt: null }, { carrierStatusAt: { lte: event.occurredAt } }, { carrierStatus: 'created' }] }],
      },
      data: { carrierStatus: next, carrierStatusAt: event.occurredAt },
    });
  }

  /**
   * Correo de rectificación de la reapertura: UNA vez (solo el ganador del CAS `expirada → en_transito` llega aquí), best-effort
   * post-commit; un fallo se registra y NO revierte nada ni se reintenta (⛔ nunca `e.message`: lleva el correo del vendedor).
   */
  private async sendReopenNotice(sellRequestId: string): Promise<void> {
    try {
      const sr = await this.prisma.sellRequest.findUnique({ where: { id: sellRequestId }, select: { id: true, user: { select: { name: true, email: true, locale: true } } } });
      if (!this.mail || !sr?.user?.email) return;
      await this.mail.send({
        ...sellRequestReopenedTemplate({ folio: sr.id, portalUrl: buylistPortalUrl(sr.id, sr.user.locale) }, sr.user.name ?? '', sr.user.locale),
        to: sr.user.email,
      });
    } catch (e) {
      this.logger.error(`buylist_reopen_notice_failed sellRequestId=${sellRequestId} (${safeErrorTag(e)})`);
    }
  }

  /**
   * §19.3 paso 5 `created` — `setTrackingFromProvider`: la «guía en proceso» recibe su número. El MISMO hecho que
   * `setTracking` (el par, `status:'guia'`, `trackingNoticeSentAt` limpio para que AV-4 salga UNA vez) con las guardas de la
   * guía (§M4-SHIP.6) y el reclamo EXACTO en el `WHERE` (`labelProcessingSince` leído bajo el candado, la guía vigente,
   * sin número). `count 0` ⇒ nada.
   */
  private async setTrackingFromProvider(
    tx: Tx,
    row: ShipmentRequest,
    event: CarrierEventInput,
    now: Date,
    subject: LabelSubject,
    shipDeadlineDays: number | null,
  ): Promise<boolean> {
    if (subject.requiresPreparation) {
      try {
        await this.prep.assertCanAdvance(tx, row.id, 'guia');
      } catch (e) {
        this.logger.warn(`carrier_label_blocked shipmentId=${row.id} code=${e instanceof BusinessException ? e.code : 'UNKNOWN'}`);
        return false;
      }
    }
    if (subject.sellRequestId) {
      // ⭐ rev BSD-1 (§BSD.3): la guarda de la SOLICITUD bajo su candado; cerrada o con guía manual ⇒ nada (la fila ya está
      // `cancelado` por I-BSD-1, o la ve una persona). Sin el dial del plazo (servicio legacy) ⇒ ⛔ no se escribe a medias.
      const sr = await tx.sellRequest.findUnique({ where: { id: subject.sellRequestId }, select: INBOUND_SELL_REQUEST_GUARD_SELECT });
      if (!sr || inboundGuideBlock(sr) !== null || sr.shipmentTrackingNumber !== null || shipDeadlineDays === null || !event.trackingNumber) {
        this.logger.warn(`carrier_inbound_label_blocked shipmentId=${row.id}`);
        return false;
      }
    }
    const carrier = row.carrier ?? asRate(row.chosenRateJson)?.carrierName ?? null;
    const r = await tx.shipmentRequest.updateMany({
      where: {
        id: row.id,
        // rev BSD-1 (BSD-1.3 punto 5): «abierta sin guía» de la CLASE; `preparedAt` y casos abiertos solo en salida.
        status: subject.openStatus,
        ...(subject.requiresPreparation ? { preparedAt: { not: null }, replacementCases: { none: { status: 'open' as const } } } : {}),
        labelSource: 'skydropx',
        providerShipmentId: row.providerShipmentId,
        labelProcessingSince: row.labelProcessingSince,
        trackingNumber: null,
      },
      data: {
        status: subject.labeledStatus,
        carrier,
        trackingNumber: event.trackingNumber ?? null,
        trackingNoticeSentAt: null,
        labelProcessingSince: null,
        ...(row.trackingUrl === null && event.trackingUrl ? { trackingUrl: event.trackingUrl } : {}),
        ...(row.labelUrl === null && event.labelUrl ? { labelUrl: event.labelUrl } : {}),
      },
    });
    if (r.count !== 1) return false;
    if (subject.sellRequestId) {
      // ⭐ rev BSD-1 (§BSD.4.7, I-BSD-2 con C-6): EL escritor de la guía en la solicitud, en esta tx y tras el CAS (arranca el
      // plazo del vendedor). La guarda se leyó bajo el candado: `count ≠ 1` aquí es un defecto ⇒ la tx entera vuelve.
      const w = await writeSellRequestGuide(
        tx,
        subject.sellRequestId,
        sellerCarrierLabelOf(asRate(row.chosenRateJson), carrier ?? ''),
        event.trackingNumber as string,
        now,
        'skydropx',
        shipDeadlineDays as number,
      );
      if (w.count !== 1) throw new Error(`carrier_inbound_guide_not_written shipmentId=${row.id}`);
    }
    await tx.auditLog.create({
      data: {
        actorUserId: null,
        actorRole: null,
        action: 'shipment.tracking',
        entityType: 'ShipmentRequest',
        entityId: row.id,
        after: {
          carrier,
          trackingNumber: event.trackingNumber ?? null,
          labelSource: 'skydropx',
          providerShipmentId: row.providerShipmentId,
          via: 'processing',
          actor: CARRIER_ACTOR,
        },
        createdAt: now,
      },
    });
    return true;
  }

  // ================================================================ una lectura del proveedor

  /**
   * UNA lectura de la guía vigente ⇒ los eventos nuevos por `applyCarrierStatus`. `mode='processing'` (guía en proceso, en
   * `picking`): SOLO actúa si la lectura trae número (§19.10: «si trae número, `applyCarrierStatus(created, …)`»), y el
   * `created` va primero aunque el historial no lo traiga. Errores del proveedor: los propaga (el job los cuenta).
   */
  async pollShipment(row: ShipmentRequest, mode: 'track' | 'processing'): Promise<{ events: number; applied: number }> {
    const providerShipmentId = row.providerShipmentId as string;
    const now = this.clock.now();
    const state = await this.selection.port.getShipment(providerShipmentId);
    const urls = providerUrlsFrom(state, this.selection.urlHosts);
    await this.fillLabelUrl(row, urls, now);
    if (state.unknownCarrierStatus) await this.recordUnknownStatus(row.id, state.unknownCarrierStatus, now);
    for (const e of state.events ?? []) if (e.status === null && e.rawStatus) await this.recordUnknownStatus(row.id, e.rawStatus, now);

    let events = carrierEventsOf(state, now, urls);
    if (mode === 'processing') {
      if (!state.trackingNumber) {
        await this.touchPolled(row.id, now);
        return { events: 0, applied: 0 };
      }
      if (!events.some((e) => e.status === 'created')) {
        const updatedAt = state.statusUpdatedAt?.trim() || null;
        events = [
          {
            status: 'created',
            occurredAt: parseDate(updatedAt) ?? now,
            observedAt: now,
            trackingNumber: state.trackingNumber,
            trackingUrl: urls.trackingUrl,
            labelUrl: urls.labelUrl,
            providerEventKey: 'created',
            synthetic: true,
          },
          ...events,
        ];
      } else {
        // El `created` va PRIMERO (el número se escribe antes de que `picked_up` intente `guia → enviado`).
        events = [...events.filter((e) => e.status === 'created'), ...events.filter((e) => e.status !== 'created')];
      }
    }
    let applied = 0;
    for (const ev of events) {
      const r = await this.applyCarrierStatus(row.id, { ...ev, guideKey: providerShipmentId });
      if (r.applied) applied += 1;
    }
    await this.touchPolled(row.id, now);
    return { events: events.length, applied };
  }

  private async touchPolled(id: string, now: Date): Promise<void> {
    await this.prisma.shipmentRequest.updateMany({ where: { id }, data: { carrierPolledAt: now } });
  }

  /**
   * §19.19.9 — la guía nació sin `labelUrl` (host no admitido o la API aún no la daba): el sondeo la RELLENA cuando está
   * `null` y la lectura trae una válida (mismo `providerUrlsFrom`). Una rechazada deja `shipment.provider_url_rejected
   * {field, host}` UNA vez por campo y host (⛔ sin la URL entera).
   */
  private async fillLabelUrl(row: ShipmentRequest, urls: ReturnType<typeof providerUrlsFrom>, now: Date): Promise<void> {
    if (row.labelUrl === null && urls.labelUrl) {
      await this.prisma.shipmentRequest.updateMany({
        where: { id: row.id, providerShipmentId: row.providerShipmentId, labelUrl: null },
        data: { labelUrl: urls.labelUrl },
      });
    }
    for (const r of urls.rejected) {
      if (r.field === 'labelUrl' && row.labelUrl !== null) continue;
      const seen = await this.prisma.auditLog.findFirst({
        where: { entityId: row.id, action: 'shipment.provider_url_rejected', after: { path: ['host'], equals: r.host ?? '' } },
        select: { id: true },
      });
      if (seen) continue;
      await this.prisma.auditLog.create({
        data: {
          actorUserId: null,
          actorRole: null,
          action: 'shipment.provider_url_rejected',
          entityType: 'ShipmentRequest',
          entityId: row.id,
          after: { field: r.field, host: r.host ?? '', actor: CARRIER_ACTOR },
          createdAt: now,
        },
      });
    }
  }

  /**
   * §19.19.10 — un estado que no es uno de los 12: evento NO aplicado, log `warn unknown_carrier_status {value}` y la
   * bitácora `shipment.carrier_status_unknown {value}` (UNA vez por envío y valor). ⛔ Nunca un `500`.
   */
  async recordUnknownStatus(shipmentId: string, value: string, now: Date): Promise<void> {
    const v = unknownStatusValue(value);
    if (!v) return;
    this.logger.warn(`unknown_carrier_status shipmentId=${shipmentId} value=${v}`);
    const seen = await this.prisma.auditLog.findFirst({
      where: { entityId: shipmentId, action: 'shipment.carrier_status_unknown', after: { path: ['value'], equals: v } },
      select: { id: true },
    });
    if (seen) return;
    await this.prisma.auditLog.create({
      data: {
        actorUserId: null,
        actorRole: null,
        action: 'shipment.carrier_status_unknown',
        entityType: 'ShipmentRequest',
        entityId: shipmentId,
        after: { value: v, actor: CARRIER_ACTOR },
        createdAt: now,
      },
    });
  }
}
