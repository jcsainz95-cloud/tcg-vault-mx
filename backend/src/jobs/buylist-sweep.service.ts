import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { Prisma, SellRequestExpiryReason } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { SettingsService } from '../modules/settings/settings.service';
import { SettingKey } from '../modules/settings/settings.constants';
import { sellStoreCreditOf } from '../modules/buylist/buylist-store-credit';
import { loadSellerMailPay, sellerMailPayOf } from '../modules/buylist/buylist-mail-pay';
import { MAIL_PORT, MailPort } from '../modules/mail/mail.port';
import {
  sellOfferReminderTemplate,
  sellRequestExpiredTemplate,
  sellRequestNotPursuedTemplate,
  sellRequestNotContinuedTemplate,
  buylistPortalUrl,
  OfferReminderKind,
  SellExpiredKind,
} from '../modules/buylist/buylist-mail.templates';
import { addBusinessDays, businessDaysSince } from '../common/business-days';
import {
  payableUnpaidWhere,
  SELL_ITEM_VERDICT_STATES,
  unansweredAdjustmentWhere,
} from '../common/sell-request-states';
import { SELL_REQUEST_LIVE_ADJUSTMENT_STATES } from '../modules/buylist/buylist-reject.constants';
import { closeInboundShipment, InboundCloseResult, needsGuideCancelTask } from '../modules/shipments/inbound-close';
import { afterAutoCloseVia } from '../modules/shipments/label-auto-close';
import { INBOUND_ONLY } from '../modules/shipments/label-subject';
import { openGuideTaskIfCancelUnconfirmed } from '../modules/buylist/inbound-cancel-task';
import { ShipmentTrackingPollJob } from '../modules/shipments/tracking-poll.job';
import { sweepHoldReason } from '../modules/shipments/inbound-carrier';
import {
  GUIDE_DAY_MS,
  GuideClockDials,
  guideAnchorOf,
  guideCloseDueWhere,
  guideWarnDueWhere,
  personaCloseDueWhere,
} from '../modules/buylist/guide-clock';
import { SpendAlertsService } from '../modules/spend-alerts/spend-alerts.service';
import { SpendMailService } from '../modules/spend-alerts/spend-mail.service';
import { BuylistService } from '../modules/buylist/buylist.service';
import { sellRequestPersonaClosedTemplate, sellRequestPersonaMarkedTemplate } from '../modules/buylist/buylist-persona-mail.templates';
import {
  PERSONA_MAIL_MAX_ATTEMPTS,
  PersonaMailKind,
  PersonaMailParams,
  recordPersonaMail,
  shortMailError,
} from '../modules/buylist/buylist-persona-mail-log';
import {
  INE_MAIL_SENT_ACTION,
  INE_REQUESTED_ACTION,
  RAISE_HELD_ACTION,
  sendIneRequestMail,
} from '../modules/buylist/buylist-ine';

/** 💰 rev BSD-1 (§BSD.7.5): una cancelación de Skydropx sin confirmar pasada esta ventana abre la tarea (regla 10). */
export const INBOUND_CANCEL_RECONCILE_MS = 60 * 60 * 1000;
/**
 * `BuylistSweepJobService` — **los plazos del ciclo de adquisición, en SIETE reglas**
 * (ARCHITECTURE §4.39j, criterios 16/113/121/123/138/142/156).
 *
 * ### ⚠️ NO ES UN JOB NUEVO
 * Las reglas nuevas entran al **mismo** `buylist-sweep`, con el **mismo** cron `'0 8 * * *'`. El
 * `toEqual` exhaustivo de `test/scheduler.spec.ts` **no se toca**: no hay nada que registrar. *Un
 * barrido más en el mismo pase es una query más, no un servicio más — y partirlo obligaría a razonar
 * sobre dos relojes.*
 *
 * | # | Regla | Efecto |
 * |---|---|---|
 * | 1 | `ofertada` con el plazo de aceptación vencido | `rechazada` + **correo 3a** + tarea de guía si la hubiera |
 * | 2 | `aceptada` con el plazo de envío vencido **y sin señal del vendedor** | `expirada`/`not_shipped` + **correo 3b** + **tarea «cancelar guía no usada»** |
 * | 3 | `ofertada` a **1 día hábil** de vencer, sin recordatorio | **correo 2a**, UNA vez |
 * | 4 | `aceptada` a **1 día hábil** de vencer, sin recordatorio y sin señal | **correo 2b**, UNA vez |
 * | 5 | Ajuste sin responder a 7 días (**legacy, sin cambio**) | `rechazada` |
 * | 6 | Abandono a 30 días — **RE-ANCLADO en `receivedAt`** | `abandonada` |
 * | 7 | `cotizada` que **nadie ofertó** en 7 días hábiles ⚠️ **GATEADA** | `expirada`/`no_offer` + **correo 4** + **anula la oferta pendiente** |
 * | 8 | 💰 rev BSD-1: `aceptada` **sin guía** a N días NATURALES del ancla (§BSD.7.1) | `expirada`/`not_continued` + **BSD-M1** + cierra la fila de entrada |
 * | 9 | 💰 rev BSD-1: la misma, `warn` días antes del cierre (§BSD.7.2) | **AG-23** al dueño, uno por ancla |
 * | 10 | 💰 rev BSD-1: guía de entrada cancelada en Skydropx sin confirmación tras 1 h (§BSD.7.5) | abre la tarea «cancelar guía no usada» |
 *
 * Orden dentro de `run()` (§BSD.7.6): 1, 2, recordatorios, 5, 6, 7, **9, 8, 10**.
 *
 * ### ⚠️ La regla 7 nace APAGADA (`buylist_no_offer_expiry_enabled`, seed `off`) — B-4
 * Es la única de las siete cuyo despliegue depende de un **paso operativo previo obligatorio** (el
 * censo/triage del paso 6 de M-46). Sin gate, la primera corrida tras el deploy manda correos
 * terminales a vendedores con solicitudes viejas. Ver el docblock de `expireUnofferedRequests`.
 *
 * ### ⚠️ La regla 2 solo expira si NO hubo NINGUNA de las dos señales
 * Ni el «ya lo mandé» del vendedor ni la confirmación del operador. *Un plazo del vendedor solo puede
 * vencer por algo que dependa del vendedor*: si deposita el día 3 y confirmamos el día 4, **no
 * expira** — se quedaría sin venta por una latencia **nuestra**, y encima ya gastamos la etiqueta.
 *
 * ### ⚠️ Días hábiles y fail-closed de calendario (§4.39k)
 * Si la tabla de festivos no cubre el rango, `business-days` **lanza**. Aquí se **captura, se loggea
 * `error` y NO se expira**. *Fallar hacia «no vence» es el único lado seguro*: degradar a «no hay
 * festivos» adelantaría vencimientos y **expiraría ofertas de gente que sí cumplió**.
 *
 * ### Correos
 * **Best-effort POST-COMMIT**: su fallo se loggea y **no revierte la transición** — lo contrario
 * dejaría filas colgadas de un servicio externo. **Un productor por correo, elegido en el call-site**
 * (nada de `switch (status)`).
 */
@Injectable()
export class BuylistSweepJobService {
  private readonly logger = new Logger(BuylistSweepJobService.name);

  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly settings?: SettingsService,
    // Mismo régimen que en `buylist`: `@Optional` para que los tests unitarios que construyen el
    // servicio a mano no truenen, y envío best-effort.
    @Optional() @Inject(MAIL_PORT) private readonly mail?: MailPort,
    // 💰 rev BSD-1: AG-23 (regla 9) y su correo al dueño; `ModuleRef` para el post-commit de la cancelación automática de la
    // guía de entrada (`afterAutoCloseVia`, §BSD.4.8). `@Optional()` por los unitarios que construyen a mano: sin ellos, AG-23
    // no se levanta y la cancelación queda sellada para el reintento (regla 10 / «Reintentar en Skydropx»).
    @Optional() private readonly alerts?: SpendAlertsService,
    @Optional() private readonly spendMail?: SpendMailService,
    @Optional() private readonly moduleRef?: ModuleRef,
  ) {}

  async run(now = new Date()): Promise<{
    rejected: number;
    abandoned: number;
    offersExpired: number;
    shipmentsExpired: number;
    remindersSent: number;
    notPursued: number;
    guideWarned: number;
    notContinued: number;
    cancelTasksOpened: number;
    revisionsExpired: number;
    revisionReminders: number;
    personaClosed: number;
    personaMailsRetried: number;
  }> {
    const rule1 = await this.expireUnansweredOffers(now);
    const rule2 = await this.expireUnshippedPackages(now);
    const reminders = (await this.sendAcceptReminders(now)) + (await this.sendShipReminders(now));
    const rule5 = await this.expireUnansweredAdjustments(now);
    const rule6 = await this.abandonUnreturned(now);
    const rule7 = await this.expireUnofferedRequests(now);
    // 💰 rev BSD-1 (§BSD.7.6): 9 antes que 8 (si ya toca cerrar, la ventana de la 9 no casa), y 10 al final.
    const dials = await this.guideClockDials();
    const rule9 = dials ? await this.isolated('regla 9', () => this.warnUnguidedAccepted(now, dials)) : 0;
    const rule8 = dials ? await this.isolated('regla 8', () => this.closeUnguidedAccepted(now, dials)) : 0;
    const rule10 = await this.isolated('regla 10', () => this.reconcileInboundCancellations(now));
    // §BUYLIST-FLUJO F2c — regla 11: la BAJA de precio sin respuesta a 7 d ⇒ `expired` + linea `rechazada` (el silencio NO acepta) y su
    // recordatorio C4 (una vez, 1 dia habil antes). (El anexo la llama «regla 8»; ese numero ya es el cierre sin guia de BSD-1.)
    const rule11 = await this.isolated('regla 11', () => this.expireUnansweredRevisions(now));
    const rule11r = await this.isolated('regla 11 (recordatorio)', () => this.remindUnansweredRevisions(now));
    // §BUYLIST-PERSONA §1.7 — regla 12: la entrega en persona que no llegó en `buylist_persona_deadline_days` se cierra sola.
    const rule12 = await this.isolated('regla 12', () => this.closeUndeliveredPersona(now));
    // §BUYLIST-PERSONA criterio 6 — regla 13: reintento del correo «en persona» fallido (máx. 3 intentos en total).
    const rule13 = await this.isolated('regla 13', () => this.retryPersonaMails(now));
    // §MESA-ALZA-TOTAL — reintento del correo que pide la INE (máx. 3 intentos en total).
    const ineMails = await this.isolated('correo de INE', () => this.retryIneMails(now));

    this.logger.log(
      `buylist-sweep: ${rule1} ofertas vencidas, ${rule2} envíos vencidos, ${reminders} recordatorios, ` +
        `${rule5} ajustes sin responder, ${rule6} abandonadas, ${rule7} sin oferta (no procederemos), ` +
        `${rule9} avisos AG-23, ${rule8} sin guía (no continuamos), ${rule10} tareas de cancelación abiertas, ` +
        `${rule11} bajas de precio vencidas, ${rule11r} recordatorios de baja, ${rule12} entregas en persona vencidas, ${rule13} correos de persona reintentados, ${ineMails} correos de INE reintentados.`,
    );
    return {
      // `rejected` conserva su nombre y su significado histórico (la regla 5) para no romper a
      // ningún lector del retorno del job; las cifras nuevas se añaden.
      rejected: rule5,
      abandoned: rule6,
      offersExpired: rule1,
      shipmentsExpired: rule2,
      remindersSent: reminders,
      notPursued: rule7,
      guideWarned: rule9,
      notContinued: rule8,
      cancelTasksOpened: rule10,
      revisionsExpired: rule11,
      revisionReminders: rule11r,
      personaClosed: rule12,
      personaMailsRetried: rule13,
    };
  }

  /**
   * Regla 11 (§BUYLIST-FLUJO F2c) — la baja de precio de UNA linea sin respuesta del vendedor a 7 d. La logica (y el `where` unico de
   * lectura/escritura) vive en `BuylistService.sweepExpiredRevisions`: ahi estan el recalculo del total, el cierre automatico y el
   * correo C1. Sin el servicio (unitarios que construyen el job a mano) la regla no corre.
   */
  private expireUnansweredRevisions(now: Date): Promise<number> {
    const svc = this.moduleRef?.get(BuylistService, { strict: false });
    return svc ? svc.sweepExpiredRevisions(now) : Promise.resolve(0);
  }

  /** Recordatorio C4 de la regla 11 (una sola vez, 1 dia habil antes del vencimiento). */
  private remindUnansweredRevisions(now: Date): Promise<number> {
    const svc = this.moduleRef?.get(BuylistService, { strict: false });
    return svc ? svc.sweepRevisionReminders(now) : Promise.resolve(0);
  }

  // =========================================================================================
  // Reglas 1 y 2 — los dos plazos DEL VENDEDOR
  // =========================================================================================

  /** Regla 1 (D3): `ofertada` con `offerAcceptDeadlineAt` vencido ⇒ `rechazada` + correo 3a. */
  private async expireUnansweredOffers(now: Date): Promise<number> {
    // ⚠️ B-1: el predicado se declara UNA vez y lo llevan LAS DOS mitades (leer y escribir). Ver la
    // nota de `closeWithGuideTask`.
    const where: Prisma.SellRequestWhereInput = {
      status: 'ofertada',
      closedAt: null,
      offerAcceptDeadlineAt: { lte: now },
    };
    const rows = await this.prisma.sellRequest.findMany({
      where,
      include: { user: { select: { name: true, email: true, locale: true } } },
    });
    let n = 0;
    for (const req of rows) {
      const moved = await this.closeWithGuideTask(req.id, now, where, {
        status: 'rechazada',
        closedAt: now,
      });
      if (!moved) continue;
      n += 1;
      await this.sendMail(req.id, req.user, () =>
        sellRequestExpiredTemplate(
          { kind: 'no_response' as SellExpiredKind, folio: req.id, closedAt: now, portalUrl: buylistPortalUrl(req.id, req.user?.locale) },
          req.user?.name ?? '',
          req.user?.locale,
        ),
      );
    }
    return n;
  }

  /**
   * Regla 2 (D4 × D20): `aceptada` con `shipDeadlineAt` vencido **y sin ninguna de las dos señales**
   * ⇒ `expirada` + `not_shipped` + correo 3b + **tarea de guía muerta**.
   *
   * ⚠️ `sellerShippedDeclaredAt IS NULL` **está en el `where` DE LAS DOS MITADES** — la que lee y la
   * que escribe. Es el candado que impide expirarle la venta a quien sí cumplió, y **hasta v1.51.22
   * solo estaba en la que lee**: `declareShipped` no toca `status` ni `closedAt` y **no tiene guarda
   * de plazo a propósito**, así que un «ya lo mandé» que llegaba entre el `findMany` de las 08:00:00
   * y el `updateMany` de las 08:00:00.5 **no impedía nada** — la solicitud se cerraba `expirada` /
   * `not_shipped`, se sellaba `closedAt`, salía el correo de «no procederemos» y se abría la tarea de
   * cancelar una guía **de un paquete que iba físicamente en el correo**. Y `expirada` **no está en
   * `payableWhere()`**: a esa persona ya no se le podía pagar ni revivir la solicitud. Ver B-1.
   *
   * Y `shipDeadlineAt IS NULL` (sin guía capturada) **no entra**: una `aceptada` sin etiqueta **no
   * corre reloj**, porque la etiqueta depende de nosotros.
   */
  private async expireUnshippedPackages(now: Date): Promise<number> {
    const where: Prisma.SellRequestWhereInput = {
      status: 'aceptada',
      closedAt: null,
      shipDeadlineAt: { not: null, lte: now },
      sellerShippedDeclaredAt: null,
      shipmentConfirmedAt: null,
    };
    // §BUYLIST-RASTREO: sondeo ACOTADO de las vencidas ANTES de decidir (el escaneo de la paquetería las mueve a `en_transito`).
    // Best-effort: un proveedor caído nunca lanza ni cierra nada (la regla 2 pospone, abajo).
    const pre = await this.moduleRef?.get(ShipmentTrackingPollJob, { strict: false })?.pollOverdueInbound(now);
    // Con el proveedor apagado/sin configurar NO hay «proveedor caído»: no se pospone por falta de sondeo (el movimiento sí cuenta).
    const providerLive = pre != null && pre.skipped !== 'provider_off' && pre.skipped !== 'not_configured';
    const rows = await this.prisma.sellRequest.findMany({
      where,
      include: {
        user: { select: { name: true, email: true, locale: true } },
        inboundShipment: {
          select: {
            labelSource: true,
            providerShipmentId: true,
            providerCanceledAt: true,
            carrierStatus: true,
            carrierStatusAt: true,
            carrierPolledAt: true,
            requestedAt: true,
          },
        },
      },
    });
    let n = 0;
    for (const req of rows) {
      // Cinturón (§BUYLIST-RASTREO regla 4): paquete en movimiento según la paquetería, o proveedor sin responder > 24 h
      // (pospone hasta 48 h tras el plazo). Nuestra falla de rastreo no cancela la venta del vendedor.
      const hold = req.shipDeadlineAt ? sweepHoldReason(req.inboundShipment, req.shipDeadlineAt, now, providerLive) : null;
      if (hold) {
        this.logger.warn(`buylist-sweep: regla 2 pospuesta para ${req.id} (${hold})`);
        continue;
      }
      const moved = await this.closeWithGuideTask(req.id, now, where, {
        status: 'expirada',
        expiredReason: SellRequestExpiryReason.not_shipped,
        closedAt: now,
      });
      if (!moved) continue;
      n += 1;
      await this.sendMail(req.id, req.user, () =>
        sellRequestExpiredTemplate(
          { kind: 'not_shipped' as SellExpiredKind, folio: req.id, closedAt: now, portalUrl: buylistPortalUrl(req.id, req.user?.locale) },
          req.user?.name ?? '',
          req.user?.locale,
        ),
      );
    }
    return n;
  }

  // =========================================================================================
  // Reglas 3 y 4 — el recordatorio (D23): UNO por plazo, UNA sola vez
  // =========================================================================================

  /**
   * ⚠️ **La condición de «una sola vez» vive en la BD, no en la memoria del job.** El barrido corre a
   * diario y la ventana de «falta 1 día hábil» dura más de una corrida: sin el sello, el vendedor
   * recibiría el mismo correo cada mañana y **un segundo recordatorio idéntico destruye la
   * credibilidad del primero**.
   *
   * El sello se escribe con `updateMany` + `count === 1` sobre `… IS NULL`, así que **dos corridas
   * concurrentes tampoco pueden mandarlo dos veces**: gana una y la otra ve `count = 0`.
   */
  private async sendReminders(
    kind: OfferReminderKind,
    now: Date,
    where: Prisma.SellRequestWhereInput,
    deadlineOf: (r: { offerAcceptDeadlineAt: Date | null; shipDeadlineAt: Date | null }) => Date | null,
    sealField: 'offerAcceptReminderSentAt' | 'shipReminderSentAt',
  ): Promise<number> {
    const rows = await this.prisma.sellRequest.findMany({
      where,
      include: {
        user: { select: { name: true, email: true, locale: true } },
        items: true,
      },
    });
    // §CREDITO-TIENDA: el dial solo importa si alguna oferta congeló porcentaje.
    const creditEnabled =
      rows.some((r) => r.storeCreditBonusPct != null) && (await this.settings?.getString(SettingKey.STORE_CREDIT_ENABLED)) === 'on';
    let n = 0;
    for (const req of rows) {
      const deadline = deadlineOf(req);
      if (deadline == null) continue;
      // «Falta 1 día hábil» = el aviso sale cuando el plazo cae dentro del siguiente día hábil, y
      // todavía no venció (de eso se encargan las reglas 1 y 2).
      let due: boolean;
      try {
        due = deadline.getTime() > now.getTime() && addBusinessDays(now, 1) >= deadline;
      } catch (e) {
        // Fail-closed de calendario: sin tabla de festivos NO se manda nada. Un recordatorio con la
        // fecha mal calculada es peor que ninguno.
        this.logger.error(
          `buylist-sweep: recordatorio ${kind} omitido para ${req.id} (calendario): ${(e as Error).message}`,
        );
        continue;
      }
      if (!due) continue;
      // §CREDITO-TIENDA §8.1: la forma de pago se relee POR FILA (el lote pudo leerse antes de que cambiara). Va antes del
      // sello: si la lectura falla no se marca nada y la siguiente pasada lo reintenta.
      let row = req;
      if (kind === 'ship') {
        try {
          const fresh = await this.prisma.sellRequest.findUnique({ where: { id: req.id }, include: { items: true } });
          if (fresh) row = { ...req, ...fresh, user: req.user };
        } catch (e) {
          this.logger.error(`buylist-sweep: recordatorio ship pospuesto para ${req.id} (lectura): ${(e as Error).message}`);
          continue;
        }
      }
      const sealed = await this.prisma.sellRequest.updateMany({
        where: { id: req.id, [sealField]: null },
        data: { [sealField]: now },
      });
      if (sealed.count !== 1) continue; // otra corrida ganó: NO se manda un segundo correo.
      n += 1;
      // §CREDITO-TIENDA §8.1: eligió crédito ⇒ el de envío dice solo la cifra en crédito.
      const creditOnly = kind === 'ship' && row.payoutMethod === 'store_credit';
      await this.sendMail(req.id, req.user, () =>
        sellOfferReminderTemplate(
          {
            creditOnly,
            creditNetCents: creditOnly
              ? sellerMailPayOf(row, creditEnabled, now).netCents
              : (sellStoreCreditOf(row, row.items, creditEnabled)?.netCents ?? null),
            kind,
            folio: req.id,
            buyLineCount: row.items.filter((i) => i.offerDecision === 'buy').length,
            // SOLO el neto: es el único monto vinculante, y repetir la resta lo volvería una oferta
            // nueva (la propiedad que este ciclo más protege).
            netCents: row.offerNetCents ?? 0,
            deadlineAt: deadline,
            carrier: req.shipmentCarrier,
            trackingNumber: req.shipmentTrackingNumber,
            portalUrl: buylistPortalUrl(req.id, req.user?.locale),
          },
          req.user?.name ?? '',
          req.user?.locale,
        ),
      );
    }
    return n;
  }

  /** Regla 3 — recordatorio de ACEPTACIÓN. */
  private sendAcceptReminders(now: Date): Promise<number> {
    return this.sendReminders(
      'accept',
      now,
      {
        status: 'ofertada',
        closedAt: null,
        offerAcceptDeadlineAt: { not: null, gt: now },
        offerAcceptReminderSentAt: null,
      },
      (r) => r.offerAcceptDeadlineAt,
      'offerAcceptReminderSentAt',
    );
  }

  /** Regla 4 — recordatorio de ENVÍO. No se le recuerda a quien ya dijo «ya lo mandé». */
  private sendShipReminders(now: Date): Promise<number> {
    return this.sendReminders(
      'ship',
      now,
      {
        status: 'aceptada',
        closedAt: null,
        shipDeadlineAt: { not: null, gt: now },
        shipReminderSentAt: null,
        sellerShippedDeclaredAt: null,
      },
      (r) => r.shipDeadlineAt,
      'shipReminderSentAt',
    );
  }

  // =========================================================================================
  // Reglas 5 y 6 — las dos legacy (5 sin cambio, 6 RE-ANCLADA)
  // =========================================================================================

  /** Regla 5 — ajuste sin responder (§AJUSTE-LEGADO regla 1) a los 7 días naturales, sin correo. */
  private async expireUnansweredAdjustments(now: Date): Promise<number> {
    const sevenDaysAgo = new Date(now.getTime() - 7 * 24 * 3600 * 1000);
    // ⚠️ B-1: el MISMO predicado lee y escribe. `closedAt: null` **solo** dejaba pasar la respuesta al
    // ajuste que llegara entre las dos mitades: responder mueve `status` y `adjustmentSentAt`, no
    // `closedAt`, así que la escritura la pisaba con un `rechazada` que ya no era cierto.
    const where: Prisma.SellRequestWhereInput = {
      // §4.39c: el set del ajuste vivo sale de la constante, no de un literal.
      status: { in: [...SELL_REQUEST_LIVE_ADJUSTMENT_STATES] },
      closedAt: null,
      // §AJUSTE-LEGADO regla 5: vence SOLO el ajuste sin responder; aprobada o rechazada la línea, el sello no cierra.
      ...unansweredAdjustmentWhere(),
      adjustmentSentAt: { not: null, lte: sevenDaysAgo },
      // §AJUSTE-LEGADO regla 11: el vendedor responde desde la verificación; los 7 días no vencen antes de 7 desde ella.
      OR: [{ verifiedAt: null }, { verifiedAt: { lte: sevenDaysAgo } }],
    };
    return this.closeEachUnderRowLock('regla 5', where, (tx, id) =>
      tx.sellRequest.updateMany({ where: { ...where, id }, data: { status: 'rechazada', closedAt: now } }),
    );
  }

  /**
   * Regla 6 — abandono a 30 días. **⚠️ RE-ANCLADA en `receivedAt`**, no en `createdAt`.
   *
   * El abandono es *«nos mandaste las cartas y no respondiste»*, así que el reloj tiene que colgar de
   * **cuando llegaron**. Anclado en `createdAt` mataba `cotizada` que nadie había tocado — y ese
   * hueco lo cierra ahora la **regla 7**, con un correo que dice explícitamente que no procederemos,
   * en vez de un archivado silencioso.
   */
  private async abandonUnreturned(now: Date): Promise<number> {
    const thirtyDaysAgo = new Date(now.getTime() - 30 * 24 * 3600 * 1000);
    // ⚠️ B-1: el MISMO predicado lee y escribe. Sin `status` en la escritura, un `pagada` que
    // commiteara entre las dos mitades quedaba **abandonada con `closedAt`** — encima del SPEI.
    // §MESA-ALZA-TOTAL «La espera»: una solicitud con un alza que frenamos NOSOTROS (marcada) no se cierra mientras tenga una línea
    // comprada (o sin oferta) sin veredicto. `held` = las marcadas; la escritura las relee bajo el candado de la fila.
    const undecided = { notIn: [...SELL_ITEM_VERDICT_STATES] };
    const where = (held: string[]): Prisma.SellRequestWhereInput => ({
      status: { in: ['recibida', 'verificacion', 'aprobada'] },
      closedAt: null,
      receivedAt: { not: null, lte: thirtyDaysAgo },
      // §AJUSTE-LEGADO regla 7: lo que ya está listo para pagarse no es abandono del vendedor: le debemos nosotros.
      NOT:
        held.length === 0
          ? payableUnpaidWhere()
          : [
              payableUnpaidWhere(),
              {
                id: { in: held },
                OR: [
                  { offerSentAt: null, items: { some: { itemStatus: undecided } } },
                  { offerSentAt: { not: null }, items: { some: { offerDecision: 'buy', itemStatus: undecided } } },
                ],
              },
            ],
    });
    const heldOf = async (db: Pick<Prisma.TransactionClient, 'auditLog'>, id?: string): Promise<string[]> => {
      const marks = await db.auditLog.findMany({
        where: { action: RAISE_HELD_ACTION, entityType: 'SellRequest', ...(id ? { entityId: id } : {}) },
        select: { entityId: true },
      });
      return [...new Set(marks.flatMap((m) => (m.entityId ? [m.entityId] : [])))];
    };
    return this.closeEachUnderRowLock('regla 6', where(await heldOf(this.prisma)), async (tx, id) =>
      tx.sellRequest.updateMany({ where: { ...where(await heldOf(tx, id)), id }, data: { status: 'abandonada', closedAt: now } }),
    );
  }

  /**
   * **§AJUSTE-LEGADO regla 10** — cierra fila por fila, cada una en su transacción READ COMMITTED (⛔ `runSerializable`):
   * PRIMERO la solicitud `FOR UPDATE` (nunca antes una línea) y DESPUÉS, en otra sentencia, `close`, que escribe con el
   * MISMO `where` de la lectura (va en cada regla: ahí lo clasifica `bsd.structural`). Ese `where` mira las líneas: en una sola sentencia, una decisión que confirmara a la vez
   * hacía re-mirar la fila pero no sus líneas, y se cerraba una solicitud que se debe. El `SELECT` no decide: `count` 0
   * no escribe ni cuenta. El fallo de una fila se registra y sigue; la corrida siguiente la retoma.
   */
  private async closeEachUnderRowLock(
    rule: string,
    where: Prisma.SellRequestWhereInput,
    close: (tx: Prisma.TransactionClient, id: string) => Promise<Prisma.BatchPayload>,
  ): Promise<number> {
    const rows = await this.prisma.sellRequest.findMany({ where, select: { id: true } });
    let n = 0;
    for (const { id } of rows) {
      try {
        n += await this.prisma.$transaction(async (tx) => {
          await tx.$queryRaw`SELECT id FROM "SellRequest" WHERE id = ${id} FOR UPDATE`;
          return (await close(tx, id)).count;
        });
      } catch (e) {
        this.logger.warn(`buylist-sweep: ${rule} no pudo cerrar ${id}: ${e instanceof Error ? e.message : String(e)}`);
      }
    }
    return n;
  }

  // =========================================================================================
  // Regla 7 (D33/D38) — la solicitud que NADIE ofertó
  // =========================================================================================

  /**
   * ⚠️ **Cierra el hueco que abrió re-anclar la regla 6:** al mover el abandono a `receivedAt`,
   * **nada cerraba ya una `cotizada`** y el cliente podía esperar **indefinidamente** una respuesta
   * que nadie le debía formalmente. **El daño no es técnico —una cotización no compromete dinero— es
   * humano.**
   *
   * **NO contradice §P.13** aunque lo parezca: la regla 2 **le quita algo** a alguien que cumplió; la
   * regla 7 **no le quita nada** —nunca hubo oferta— y **lo libera de una espera abierta**. Y el
   * plazo que vence aquí **es NUESTRO** (el dial se llama `buylistOfferIssueDeadlineBusinessDays`).
   *
   * **⚠️ Ancla D38: `offerIssueClockStartedAt ?? createdAt`.** Cancelar una oferta enviada repone los
   * siete días completos: el vendedor **no paga por una corrección nuestra**.
   *
   * **⚠️ Anula la oferta pendiente EN LA MISMA transacción** (`offerState → cancelled`). Sin eso, el
   * súper-admin **autorizaría después sobre una solicitud TERMINAL**, mandando un correo vinculante a
   * alguien a quien acabamos de escribirle que no procederíamos.
   *
   * **`declinedBy` queda `null`**: lo cerró el barrido, no una persona — es el único discriminador
   * entre *«decidimos»* y *«dejamos vencer»*, y vive solo en la bitácora.
   *
   * ### ⚠️⚠️ B-4 — ESTA REGLA NACE APAGADA. El paso 6 de M-46 ahora tiene MECANISMO.
   * La migración exige, **en mayúsculas y declarándolo NO OPCIONAL**, un censo y triage humano de las
   * `cotizada` vivas **antes** de habilitar esta regla, «porque si no, la primera corrida del barrido
   * manda correos reales a vendedores con solicitudes viejas». Hasta v1.51.22 **lo único que separaba
   * el deploy de esos correos era ese comentario en un `.sql`**: no había flag, ni gate, ni kill
   * switch, y el cron `'0 8 * * *'` corre **la primera mañana**.
   *
   * Ahora la regla se lee detrás de `buylist_no_offer_expiry_enabled`, **`off` por defecto**. Se
   * enciende a mano DESPUÉS del triage. Las otras seis reglas **no** se gatean: ninguna de ellas
   * depende de un paso operativo previo, y apagar el barrido entero para proteger a una sería dejar
   * sin plazo a las cinco que sí están listas.
   *
   * ⚠️ **Sin `SettingsService` (tests unitarios que construyen el servicio a mano) la regla queda
   * APAGADA**, no encendida con el default de 7 días. Es el mismo lado seguro que el fail-closed de
   * calendario: *ante la duda, no se caduca y no sale correo.* Los tests que la ejercitan inyectan un
   * `settings` que devuelve `'on'`, y esa inyección es lo que **hace visible** que la regla está
   * gateada.
   */
  private async expireUnofferedRequests(now: Date): Promise<number> {
    // El gate va PRIMERO: apagado ⇒ ni siquiera se lee la tabla. Un barrido que no puede escribir no
    // tiene por qué barrer.
    if (!this.settings) return 0;
    const enabled = await this.settings.getString(SettingKey.BUYLIST_NO_OFFER_EXPIRY_ENABLED);
    // SOLO el string `'on'` enciende. `null`, `true`, `'ON'` o basura ⇒ APAGADO (fail-closed).
    if (enabled !== 'on') return 0;
    const days = await this.settings.getNumber(
      SettingKey.BUYLIST_OFFER_ISSUE_DEADLINE_BUSINESS_DAYS,
    );
    const rows = await this.prisma.sellRequest.findMany({
      where: { status: 'cotizada', closedAt: null },
      include: { user: { select: { name: true, email: true, locale: true } } },
    });
    let n = 0;
    for (const req of rows) {
      let elapsed: number;
      try {
        elapsed = businessDaysSince(req.offerIssueClockStartedAt ?? req.createdAt, now);
      } catch (e) {
        // Fail-closed de calendario (§4.39k): se loggea y NO se caduca. *Fallar hacia «no vence» es
        // el único lado seguro.*
        this.logger.error(
          `buylist-sweep: regla 7 omitida para ${req.id} (calendario): ${(e as Error).message}`,
        );
        continue;
      }
      if (elapsed < days) continue;
      const res = await this.prisma.sellRequest.updateMany({
        where: { id: req.id, status: 'cotizada', closedAt: null },
        data: {
          status: 'expirada',
          expiredReason: SellRequestExpiryReason.no_offer,
          closedAt: now,
          // La oferta preparada muere con la solicitud, en la MISMA escritura.
          ...(req.offerState === 'pending_authorization'
            ? {
                offerState: 'cancelled',
                offerCancelledAt: now,
                offerCancelReason: 'buylist-sweep: la solicitud caducó sin oferta emitida',
              }
            : {}),
          // Si hubiera guía (no debería: la caducidad mata ANTES de aceptar), la tarea se abre igual.
          ...(req.shipmentTrackingNumber != null && req.guideCancellationDoneAt == null
            ? { guideCancellationPendingAt: now }
            : {}),
        },
      });
      if (res.count !== 1) continue;
      n += 1;
      await this.sendMail(req.id, req.user, () =>
        sellRequestNotPursuedTemplate(
          { folio: req.id, portalUrl: buylistPortalUrl(req.id, req.user?.locale) },
          req.user?.name ?? '',
          req.user?.locale,
        ),
      );
    }
    return n;
  }

  // =========================================================================================
  // 💰 rev BSD-1 — Reglas 8, 9 y 10: la `aceptada` SIN guía (API_CONTRACT §BSD.7)
  // =========================================================================================

  /**
   * Los dos diales de §BSD.9, leídos UNA vez por pasada. ⚠️ Sin `SettingsService` (unitarios que construyen a mano) las reglas
   * 8 y 9 quedan APAGADAS — el mismo lado seguro que la regla 7: *ante la duda, no se cierra y no sale correo.*
   */
  private async guideClockDials(): Promise<GuideClockDials | null> {
    if (!this.settings) return null;
    const [closeDays, warnDays] = await Promise.all([
      this.settings.getNumber(SettingKey.BUYLIST_GUIDE_CLOSE_CALENDAR_DAYS),
      this.settings.getNumber(SettingKey.BUYLIST_GUIDE_WARN_DAYS_BEFORE_CLOSE),
    ]);
    // Fail-closed ante un dial ilegible: un cierre con `NaN` días cerraría todo o nada sin que nadie lo decida.
    if (!Number.isInteger(closeDays) || closeDays < 1 || !Number.isInteger(warnDays) || warnDays < 0) {
      this.logger.error(`buylist-sweep: diales del cierre sin guía ilegibles (close=${closeDays}, warn=${warnDays}); reglas 8 y 9 omitidas`);
      return null;
    }
    return { closeDays, warnDays };
  }

  /** Una regla nueva que falla NO tumba las demás de la pasada (se loggea `error`; la siguiente pasada la reintenta). */
  private async isolated(name: string, run: () => Promise<number>): Promise<number> {
    try {
      return await run();
    } catch (e) {
      this.logger.error(`buylist-sweep: ${name} falló: ${e instanceof Error ? e.message : String(e)}`);
      return 0;
    }
  }

  /**
   * **Regla 8 (§BSD.7.1) — cierre a N días NATURALES sin guía.** `expirada` + `not_continued` + `closedAt` + `declinedBy = null`
   * (lo cerró el barrido), `closeInboundShipment(tx,'close')` en la MISMA transacción (I-BSD-1) y **BSD-M1** post-commit.
   *
   * ⚠️ El predicado (`guideCloseDueWhere`) es el MISMO en la lectura y en la escritura (B-1 del barrido): entre las dos puede
   * llegar una guía, un reclamo de compra, un «ya lo mandé» o una confirmación, y la escritura tiene que volver a preguntarlo.
   * Y la escritura corre DESPUÉS de tomar el candado de la solicitud (I-BSD-4): la compra de la guía de entrada lo toma
   * primero, así que su reclamo ya está commiteado (y su `labelProcessingSince` visible) cuando el `updateMany` lo pregunta.
   *
   * ⛔ No culpa al vendedor (§BSD.7.4): `not_continued` no entra en ninguna cifra de conducta (hoy solo `not_shipped`).
   */
  private async closeUnguidedAccepted(now: Date, d: GuideClockDials): Promise<number> {
    const where = guideCloseDueWhere(now, d);
    const rows = await this.prisma.sellRequest.findMany({
      where,
      select: { id: true, user: { select: { name: true, email: true, locale: true } } },
    });
    let n = 0;
    for (const req of rows) {
      const moved = await this.closeWithGuideTask(req.id, now, where, {
        status: 'expirada',
        expiredReason: SellRequestExpiryReason.not_continued,
        closedAt: now,
        declinedBy: null,
      });
      if (!moved) continue;
      n += 1;
      // BSD-M1 — el MISMO correo que «Declinar». Uno por solicitud: lo garantiza el `count === 1` de arriba.
      await this.sendMail(req.id, req.user, () =>
        sellRequestNotContinuedTemplate(
          { folio: req.id, portalUrl: buylistPortalUrl(req.id, req.user?.locale) },
          req.user?.name ?? '',
          req.user?.locale,
        ),
      );
    }
    return n;
  }

  /**
   * **Regla 12 (§BUYLIST-PERSONA §1.7) — la entrega en persona que no llegó.** `aceptada` marcada `in_person` a `buylist_persona_deadline_days`
   * días naturales del ÚLTIMO entre la aceptación y la marca ⇒ `expirada`/`not_continued` (sin culpa del vendedor; el motivo
   * `persona_no_delivery` queda en la bitácora), `closeInboundShipment` en la MISMA transacción (D22) y correo de cierre. El predicado es el
   * MISMO en la lectura y en la escritura (B-1): si el dueño quitó la marca o llegó el paquete entre las dos, no se cierra.
   * Sin `SettingsService` (unitarios) la regla queda apagada.
   */
  private async closeUndeliveredPersona(now: Date): Promise<number> {
    if (!this.settings) return 0;
    const days = await this.settings.getNumber(SettingKey.BUYLIST_PERSONA_DEADLINE_DAYS);
    if (!Number.isInteger(days) || days < 3) {
      this.logger.error(`buylist-sweep: dial buylist_persona_deadline_days ilegible (${days}); regla 12 omitida`);
      return 0;
    }
    const where = personaCloseDueWhere(now, days);
    const rows = await this.prisma.sellRequest.findMany({
      where,
      select: { id: true, user: { select: { name: true, email: true, locale: true } } },
    });
    let n = 0;
    for (const req of rows) {
      const moved = await this.closeWithGuideTask(
        req.id,
        now,
        where,
        {
          status: 'expirada',
          expiredReason: SellRequestExpiryReason.not_continued,
          closedAt: now,
          declinedBy: null,
        },
        // M4: la bitácora del cierre en la MISMA transacción (cierre y rastro commitean o revierten juntos).
        async (tx) => {
          await tx.auditLog.create({
            data: { actorUserId: null, actorRole: null, action: 'buylist.persona.deadline_close', entityType: 'SellRequest', entityId: req.id, after: { reason: 'persona_no_delivery', deadlineDays: days } },
          });
        },
      );
      if (!moved) continue;
      n += 1;
      await this.sendPersonaMailTracked(req.id, req.user, { kind: 'deadline_close', eventKey: now.toISOString(), params: { deadlineDays: days } }, 1);
    }
    return n;
  }

  /**
   * Arma el correo de persona de un tipo. `null` = tipo sin plantilla. Del de «marca», la forma de pago y el neto salen de la
   * fila VIGENTE (§CREDITO-TIENDA §8.1), no de la bitácora.
   */
  private async buildPersonaMail(
    id: string,
    kind: string,
    params: { netCents?: number; deadlineDays?: number; guideCancelled?: boolean },
    user: { name: string; locale: string | null },
  ): Promise<{ to: string; subject: string; html: string; text: string } | null> {
    const portalUrl = buylistPortalUrl(id, user.locale);
    if (kind === 'deadline_close' && typeof params.deadlineDays === 'number') {
      return sellRequestPersonaClosedTemplate({ folio: id, deadlineDays: params.deadlineDays, portalUrl }, user.name ?? '', user.locale) as never;
    }
    if (kind === 'mark' && typeof params.netCents === 'number' && typeof params.deadlineDays === 'number') {
      const enabled = (await this.settings?.getString(SettingKey.STORE_CREDIT_ENABLED)) === 'on';
      const pay = await loadSellerMailPay(this.prisma, id, enabled);
      return sellRequestPersonaMarkedTemplate(
        { folio: id, netCents: pay?.cashNetCents ?? params.netCents, deadlineDays: params.deadlineDays, guideCancelled: params.guideCancelled === true, portalUrl, pay },
        user.name ?? '',
        user.locale,
      ) as never;
    }
    return null;
  }

  /**
   * Intento `attempt` (1 = inmediato, 2-3 = reintentos del barrido) de un correo de persona, con su rastro en la bitácora:
   * éxito ⇒ `mail_sent`; fallo ⇒ `mail_failed` y, al tercero, `mail_gave_up` (⛔ ningún 4.º intento). Nunca lanza.
   */
  private async sendPersonaMailTracked(
    id: string,
    user: { name: string; email: string | null; locale: string | null } | null | undefined,
    track: { kind: PersonaMailKind; eventKey: string; params: PersonaMailParams },
    attempt: number,
  ): Promise<boolean> {
    let error: string | null = null;
    try {
      if (!this.mail || !user?.email) {
        this.logger.warn(`buylist-sweep persona mail skipped for ${id}: ${this.mail ? 'no recipient email' : 'MAIL_PORT unavailable'}`);
        return false;
      }
      const msg = await this.buildPersonaMail(id, track.kind, track.params, user);
      if (!msg) return false;
      await this.mail.send({ ...msg, to: user.email });
    } catch (e) {
      error = shortMailError(e);
      this.logger.error(`buylist-sweep persona mail failed for ${id}: ${error}`);
    }
    try {
      if (error == null) {
        await recordPersonaMail(this.prisma, id, 'mail_sent', { kind: track.kind, eventKey: track.eventKey, attempt });
        return true;
      }
      await recordPersonaMail(this.prisma, id, 'mail_failed', { kind: track.kind, eventKey: track.eventKey, attempt, error, params: track.params });
      if (attempt >= PERSONA_MAIL_MAX_ATTEMPTS) {
        await recordPersonaMail(this.prisma, id, 'mail_gave_up', { kind: track.kind, eventKey: track.eventKey, attempts: attempt, reason: 'max_attempts' });
      }
    } catch (e) {
      this.logger.error(`buylist-sweep persona mail log failed for ${id}: ${e instanceof Error ? e.message : String(e)}`);
    }
    return false;
  }

  /**
   * **Regla 13 (§BUYLIST-PERSONA criterio 6 / §4 b) — reintento del correo «en persona».** Un evento con `mail_failed` y sin `mail_sent` ni
   * `mail_gave_up` se reintenta aquí, 1 intento por barrido, hasta 3 en total. Estado DERIVADO de la bitácora (sin migración). Un correo de
   * «marca» cuya marca ya no está vigente se descarta (`mail_gave_up`, `obsolete`): sería informar de algo que ya no es cierto.
   * @returns los correos entregados en este barrido.
   */
  private async retryPersonaMails(now: Date): Promise<number> {
    if (!this.settings) return 0; // unitarios sin `SettingsService` (misma compuerta que la regla 12)
    const since = new Date(now.getTime() - 30 * 24 * 3600 * 1000);
    const logs = await this.prisma.auditLog.findMany({
      where: {
        action: { in: ['buylist.persona.mail_failed', 'buylist.persona.mail_sent', 'buylist.persona.mail_gave_up'] },
        entityType: 'SellRequest',
        createdAt: { gte: since },
      },
      orderBy: { createdAt: 'asc' },
      select: { entityId: true, action: true, after: true },
    });
    type G = { id: string; kind: PersonaMailKind; eventKey: string; failed: number; closed: boolean; params: PersonaMailParams };
    const groups = new Map<string, G>();
    for (const l of logs) {
      const a = (l.after ?? {}) as { kind?: PersonaMailKind; eventKey?: string; params?: PersonaMailParams };
      if (!l.entityId || !a.kind || !a.eventKey) continue;
      const key = `${l.entityId}|${a.kind}|${a.eventKey}`;
      const g = groups.get(key) ?? { id: l.entityId, kind: a.kind, eventKey: a.eventKey, failed: 0, closed: false, params: {} };
      if (l.action === 'buylist.persona.mail_failed') {
        g.failed += 1;
        if (a.params) g.params = a.params;
      } else g.closed = true;
      groups.set(key, g);
    }
    let delivered = 0;
    for (const g of groups.values()) {
      if (g.closed || g.failed === 0) continue;
      if (g.failed >= PERSONA_MAIL_MAX_ATTEMPTS) {
        await recordPersonaMail(this.prisma, g.id, 'mail_gave_up', { kind: g.kind, eventKey: g.eventKey, attempts: g.failed, reason: 'max_attempts' });
        continue;
      }
      const req = await this.prisma.sellRequest.findUnique({
        where: { id: g.id },
        select: { deliveryMode: true, personaMarkedAt: true, user: { select: { name: true, email: true, locale: true } } },
      });
      if (!req) continue;
      if (g.kind === 'mark' && !(req.deliveryMode === 'in_person' && req.personaMarkedAt?.toISOString() === g.eventKey)) {
        await recordPersonaMail(this.prisma, g.id, 'mail_gave_up', { kind: g.kind, eventKey: g.eventKey, attempts: g.failed, reason: 'obsolete' });
        continue;
      }
      if (await this.sendPersonaMailTracked(g.id, req.user, { kind: g.kind, eventKey: g.eventKey, params: g.params }, g.failed + 1)) delivered += 1;
    }
    return delivered;
  }

  /**
   * §MESA-ALZA-TOTAL — el correo que pide la INE se reintenta, 1 por barrido, mientras la solicitud siga viva y sin INE válida (queda
   * además la campana). Parte de cada `buylist.ine.requested` sin `mail_sent` (haya o no resultado anotado); el tope de 3 intentos, la
   * hora de espera y el candado viven en `sendIneRequestMail`, que anota el intento antes de enviar.
   * @returns los correos entregados en este barrido.
   */
  private async retryIneMails(now: Date): Promise<number> {
    const logs = await this.prisma.auditLog.findMany({
      where: { action: { in: [INE_REQUESTED_ACTION, INE_MAIL_SENT_ACTION] }, entityType: 'SellRequest' },
      select: { entityId: true, action: true },
    });
    const sent = new Set(logs.filter((l) => l.action === INE_MAIL_SENT_ACTION).map((l) => l.entityId));
    const oneHourAgo = new Date(now.getTime() - 3600 * 1000);
    let delivered = 0;
    for (const l of logs) {
      if (l.action !== INE_REQUESTED_ACTION || !l.entityId || sent.has(l.entityId)) continue;
      if (await sendIneRequestMail({ db: this.prisma, mail: this.mail, logger: this.logger }, l.entityId, oneHourAgo)) delivered += 1;
    }
    return delivered;
  }

  /**
   * **Regla 9 (§BSD.7.2) — AG-23 al dueño**, `warn` días antes del cierre. `dedupKey = ag23:<id>:<ancla ISO>` ⇒ UNO por ancla
   * aunque el barrido corra varias veces (re-emitir re-ancla ⇒ puede volver a avisar). `facts` = `{ sellRequestId, closesAt,
   * offerGrossCents }` y nada más (⛔ PII del vendedor, GAS-2). El correo sale por la tubería de avisos (solo el dueño;
   * silenciable, BSD-1.1 C-7). La marca de M5 y del tablero es DERIVADA (`guideDueSoon`) y no depende de esto.
   * @returns los avisos NUEVOS (una repetición no cuenta).
   */
  private async warnUnguidedAccepted(now: Date, d: GuideClockDials): Promise<number> {
    if (!this.alerts) return 0;
    const where = guideWarnDueWhere(now, d);
    if (!where) return 0; // aviso efectivo 0 = sin aviso
    const rows = await this.prisma.sellRequest.findMany({
      where,
      select: { id: true, inboundGuideClockStartedAt: true, acceptedAt: true, offerGrossCents: true },
    });
    let n = 0;
    for (const r of rows) {
      const anchor = guideAnchorOf(r);
      if (!anchor) continue;
      const closesAt = new Date(anchor.getTime() + d.closeDays * GUIDE_DAY_MS);
      const alerts = this.alerts;
      const raised = await this.prisma.$transaction((tx) =>
        alerts.raise(
          tx,
          {
            kind: 'buylist_guide_due',
            severity: 'immediate',
            dedupKey: `ag23:${r.id}:${anchor.toISOString()}`,
            facts: { sellRequestId: r.id, closesAt: closesAt.toISOString(), offerGrossCents: r.offerGrossCents ?? 0 },
          },
          now,
        ),
      );
      if (!raised?.created) continue;
      n += 1;
      // Outbox: el correo inmediato post-commit (⛔ nunca lanza; lo que quede `pending` lo recoge `spend-watch`).
      if (this.spendMail) await this.spendMail.dispatchImmediate(raised.id);
    }
    return n;
  }

  /**
   * **Regla 10 (§BSD.7.5) — reconciliación de cancelaciones.** Fila de entrada `cancelado` cuya guía se canceló en Skydropx
   * hace más de 1 h sin confirmación (`providerCancelConfirmedAt IS NULL`), con la solicitud sin tarea abierta ⇒ se abre la
   * tarea «cancelar guía no usada» (criterio 139). Cubre un proceso que murió entre el commit y el `cancel`.
   * ⛔ No reabre una tarea ya cerrada (`guideCancellationDoneAt`).
   */
  private async reconcileInboundCancellations(now: Date): Promise<number> {
    const rows = await this.prisma.shipmentRequest.findMany({
      where: {
        ...INBOUND_ONLY,
        status: 'cancelado',
        providerCanceledAt: { not: null, lte: new Date(now.getTime() - INBOUND_CANCEL_RECONCILE_MS) },
        providerCancelConfirmedAt: null,
        sellRequest: { is: { guideCancellationPendingAt: null, guideCancellationDoneAt: null } },
      },
      select: { sellRequestId: true },
    });
    let n = 0;
    for (const r of rows) {
      if (!r.sellRequestId) continue;
      const opened = await this.prisma.sellRequest.updateMany({
        where: { id: r.sellRequestId, guideCancellationPendingAt: null, guideCancellationDoneAt: null },
        data: { guideCancellationPendingAt: now },
      });
      n += opened.count;
    }
    return n;
  }

  // =========================================================================================
  // Utilidades compartidas
  // =========================================================================================

  /**
   * Cierra una solicitud **y abre la tarea de guía muerta si había etiqueta** — las **dos mitades de
   * D22 en la misma escritura**. *Una etiqueta comprada y olvidada es dinero tirado que nadie ve*, y
   * que sea cancelable no sirve si nadie avisa.
   *
   * ### ⚠️⚠️ B-1 — `guard` NO ES OPCIONAL, Y ES EL PARÁMETRO ENTERO DE ESTE MÉTODO
   * `guard` es **el predicado con el que el llamador LEYÓ la fila**, reafirmado aquí en el `where` de
   * la escritura. **La escritura de un barrido tiene que llevar el predicado de su lectura**, porque
   * entre las dos hay una ventana en la que el mundo cambia y el barrido escribe **sobre lo que ya no
   * es cierto**. Hasta v1.51.22 el `where` era `{ id, closedAt: null }` **y nada más**: bastaba con
   * que la transición que ganaba la carrera **no tocara `closedAt`** —y ninguna de las del ciclo vivo
   * lo toca— para que el barrido la pisara. El caso medido: el vendedor declara enviado medio segundo
   * después del `findMany`, y la fila termina `expirada`/`not_shipped`, **terminal**, con correo de
   * «no procederemos», con la tarea de cancelar una guía que va en el correo, y **fuera de
   * `payableWhere()`** ⇒ imposible de pagar y de revivir.
   *
   * **La asimetría era el síntoma:** la regla 7 SÍ reafirmaba `status: 'cotizada'` en su propio
   * `where` (sigue haciéndolo, inline, porque su `data` es condicional a la fila leída). Las reglas
   * 1, 2, 5 y 6 no. Ahora las seis llevan el mismo régimen.
   *
   * **`count === 1` es el veredicto, no un detalle:** `false` ⇒ la fila se movió y **no se manda
   * correo ni se cuenta**. Es el mismo patrón del sello del recordatorio.
   *
   * 💰 **rev BSD-1 — el residual de read-then-write se CIERRA.** Todo corre en UNA transacción bajo el candado de la solicitud
   * (y luego el de su fila de entrada, I-BSD-4): la lectura de la etiqueta ya no puede quedar vieja. La tarea se abre en una
   * segunda escritura (por id) porque depende de lo que devuelve `closeInboundShipment`, que corre DESPUÉS del cambio de estado
   * (§BSD.4.8). Lo usan las reglas 1, 2 y 8 (la 1 nunca tiene fila de entrada: ⇒ `NO_ROW`, conducta de hoy).
   * @returns el resultado de `closeInboundShipment` si la fila se movió; `null` si no (⇒ ni correo ni cuenta).
   */
  private async closeWithGuideTask(
    id: string,
    now: Date,
    guard: Prisma.SellRequestWhereInput,
    data: Prisma.SellRequestUpdateManyMutationInput,
    /** Escrituras que van en la MISMA transacción del cierre (solo si la fila se movió): si fallan, el cierre revierte (§PERSONA M4). */
    inTx?: (tx: Prisma.TransactionClient) => Promise<void>,
  ): Promise<InboundCloseResult | null> {
    const closed = await this.prisma.$transaction(async (tx) => {
      // 💰 rev BSD-1 (I-BSD-4): PRIMERO la solicitud y después la fila de entrada. Con el candado ya tomado, el `updateMany`
      // de abajo lee el estado COMMITEADO de la fila de entrada (un reclamo de compra que ganó el candado ya es visible).
      await tx.$queryRaw`SELECT id FROM "SellRequest" WHERE id = ${id} FOR UPDATE`;
      await tx.$queryRaw`SELECT id FROM "ShipmentRequest" WHERE "sellRequestId" = ${id} FOR UPDATE`;
      const row = await tx.sellRequest.findUnique({
        where: { id },
        select: { shipmentTrackingNumber: true, guideCancellationDoneAt: true },
      });
      const res = await tx.sellRequest.updateMany({
        // El predicado de la LECTURA, reafirmado en la ESCRITURA. `id` va después para que ningún
        // fragmento del llamador pueda pisarlo.
        where: { ...guard, id },
        data,
      });
      if (res.count !== 1) return null;
      if (inTx) await inTx(tx);
      // 💰 rev BSD-1 (I-BSD-1, §BSD.7.3): la fila de entrada sale con la solicitud, EN ESTA transacción: `solicitado|guia ⇒
      // cancelado` y la guía viva de Skydropx sellada para cancelarse post-commit.
      const inbound = await closeInboundShipment(tx, id, 'close', now);
      // La tarea «cancelar guía no usada» SOLO con guía manual o guía de Skydropx que ya se movió (`live`). Con guía manual,
      // bit a bit como hoy (criterio 549): `guideCancellationPendingAt = now` si no estaba cerrada.
      if (row && needsGuideCancelTask(row, inbound)) {
        await tx.sellRequest.updateMany({ where: { id }, data: { guideCancellationPendingAt: now } });
      }
      return inbound;
    });
    // POST-commit (§BSD.4.8): la guía sellada se cancela en Skydropx, best-effort (⛔ nunca lanza); si Skydropx no la confirmó,
    // la tarea «cancelar guía no usada» se abre ya (BSD-B14), no a la hora (regla 10).
    if (closed?.outcome === 'sealed' && closed.shipmentId) {
      await afterAutoCloseVia(this.moduleRef, [closed.shipmentId]);
      await openGuideTaskIfCancelUnconfirmed(this.prisma, id, closed.shipmentId, now);
    }
    return closed;
  }

  /**
   * Envío **best-effort POST-COMMIT**: la transición ya está escrita cuando esto corre, y su fallo
   * **no la revierte** — lo contrario dejaría filas colgadas de un servicio externo.
   */
  private async sendMail(
    id: string,
    // v1.80.9: `email` anulable en el schema; el `!user?.email` de abajo ya omite con aviso (§M6-U.8 (a) E-4).
    user: { name: string; email: string | null; locale: string | null } | null | undefined,
    build: () => { to: string; subject: string; html: string; text: string },
  ): Promise<void> {
    try {
      if (!this.mail || !user?.email) {
        this.logger.warn(
          `buylist-sweep mail skipped for ${id}: ${this.mail ? 'no recipient email' : 'MAIL_PORT unavailable'}`,
        );
        return;
      }
      await this.mail.send({ ...build(), to: user.email });
    } catch (e) {
      this.logger.error(
        `buylist-sweep mail failed for ${id}: ${e instanceof Error ? e.message : String(e)}`,
      );
    }
  }
}
