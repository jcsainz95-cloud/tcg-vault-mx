import { Inject, Injectable, Logger } from '@nestjs/common';
import { BusinessException } from '../../common/business.exception';
import { CARD_SHOW_COUNTER_STORE, CardShowCounterStore } from './card-show-counter.store';
import { HOUR_MS, MIN_MS, THROTTLE } from './card-show.constants';

/**
 * card-show-throttle.service.ts — v1.93⟨cardshow⟩ (API_CONTRACT §CARDSHOW.4, C7).
 *
 * Throttle por IP en **Redis** (la compuerta de la landing; el `ThrottlerModule` en memoria es la
 * segunda red holgada). La clave es `ipKey` = `req.ip` normalizado (`ipThrottleKey`) — ⛔ no una
 * cabecera del cliente. Ventanas FIJAS: 5/min y 20/h por IP en cada POST, 60/min GLOBAL, 120/h en
 * `/form-token` (⭐v1.98 M-87 IMP-6, antes 30/h), 30/min en `/confirm`·`/unsubscribe`·`/cancel`.
 *
 * Al exceder ⇒ `allowed:false` con `retryAfterSeconds` **entero ≥ 1**. Si Redis falla, fail-OPEN
 * (deja pasar y loguea): el riesgo de la landing es el ENVÍO —acotado por el presupuesto fail-closed—
 * no el acceso; tumbar la captura por un Redis intermitente sería peor que el throttler en memoria.
 */
export interface ThrottleDecision {
  allowed: boolean;
  retryAfterSeconds: number;
}

const ALLOW: ThrottleDecision = { allowed: true, retryAfterSeconds: 0 };

@Injectable()
export class CardShowThrottleService {
  private readonly logger = new Logger(CardShowThrottleService.name);

  constructor(@Inject(CARD_SHOW_COUNTER_STORE) private readonly store: CardShowCounterStore) {}

  /** POST /leads y /players: 5/min + 20/h por IP (cada endpoint) y 60/min global. */
  async hitPost(endpoint: 'leads' | 'players', ipKey: string): Promise<ThrottleDecision> {
    try {
      const minKey = `t:${endpoint}:m:${ipKey}`;
      const nMin = await this.store.hit(minKey, MIN_MS);
      if (nMin > THROTTLE.POST_PER_MIN) return await this.deny(minKey);

      const hourKey = `t:${endpoint}:h:${ipKey}`;
      const nHour = await this.store.hit(hourKey, HOUR_MS);
      if (nHour > THROTTLE.POST_PER_HOUR) return await this.deny(hourKey);

      const globalKey = `t:global:m`;
      const nGlobal = await this.store.hit(globalKey, MIN_MS);
      if (nGlobal > THROTTLE.GLOBAL_PER_MIN) return await this.deny(globalKey);

      return ALLOW;
    } catch (e) {
      this.failOpen('hitPost', e);
      return ALLOW;
    }
  }

  /** GET /form-token: 120/h por IP (⇒ 429 en la 121.ª; ⭐v1.98 M-87 IMP-6, antes 30/h). */
  async hitFormToken(ipKey: string): Promise<ThrottleDecision> {
    return this.single(`t:form-token:h:${ipKey}`, HOUR_MS, THROTTLE.FORM_TOKEN_PER_HOUR);
  }

  /** POST /confirm·/unsubscribe·/cancel: 30/min por IP (⇒ 429 en la 31.ª). */
  async hitConfirm(ipKey: string): Promise<ThrottleDecision> {
    return this.single(`t:confirm:m:${ipKey}`, MIN_MS, THROTTLE.CONFIRM_PER_MIN);
  }

  /** ⭐M-90 GET /tournament/count: 60/min por IP (⇒ 429 en la 61.ª). Cubo propio: ⛔ no toca los topes de POST. */
  async hitTournamentCount(ipKey: string): Promise<ThrottleDecision> {
    return this.single(`t:tournament-count:m:${ipKey}`, MIN_MS, THROTTLE.TOURNAMENT_COUNT_PER_MIN);
  }

  /** §CARDSHOW-MOSTRADOR: 240/min por `sha256(token)` (⇒ 429 en la 241.ª). ⛔ Sin IP: el Wi-Fi del evento es compartido. */
  async hitMostrador(tokenHash: string): Promise<ThrottleDecision> {
    return this.single(`t:mostrador:m:${tokenHash}`, MIN_MS, THROTTLE.MOSTRADOR_PER_MIN);
  }

  /** §CARDSHOW-PUERTA §3: altas en la puerta, 60/min por enlace (cubo propio, además del de todo el mostrador). */
  async hitDoorOrder(tokenHash: string): Promise<ThrottleDecision> {
    return this.single(`t:cs-door-order:m:${tokenHash}`, MIN_MS, THROTTLE.DOOR_ORDERS_PER_MIN);
  }

  /** §CARDSHOW-PUERTA §3 `POST /card-show/orders/:id/pay`: 600/10 min por IP (el Wi-Fi del evento es compartido). */
  async hitDoorPay(ipKey: string): Promise<ThrottleDecision> {
    return this.single(`t:cs-door-pay:10m:${ipKey}`, 10 * MIN_MS, THROTTLE.DOOR_PAY_PER_10MIN);
  }

  /**
   * §CARDSHOW-EVENTOS: exportación de contactos (PII), 10/h por usuario del panel (⇒ 429 en la 11.ª). A diferencia de los topes de
   * la landing, FALLA CERRADO: si Redis no responde NO se exporta (503 transitorio), porque el tope es un control de fuga de datos.
   */
  /** Tope por hora; `CS_CONTACTS_EXPORT_PER_HOUR` solo lo SUBE devops/pruebas (entero > 0); inválido ⇒ 10. */
  static contactsExportLimit(): number {
    const n = Number(process.env.CS_CONTACTS_EXPORT_PER_HOUR);
    return Number.isInteger(n) && n > 0 ? n : THROTTLE.CONTACTS_EXPORT_PER_HOUR;
  }

  async hitContactsExport(userId: string): Promise<ThrottleDecision> {
    return this.hitExport('hitContactsExport', `t:contacts-export:h:${userId}`, CardShowThrottleService.contactsExportLimit());
  }

  /** §CARDSHOW-BOLETOS §11: la descarga de asistentes (PII), 10/h por usuario del panel, en su propio cubo. Falla cerrado. */
  async hitAttendeesExport(userId: string): Promise<ThrottleDecision> {
    return this.hitExport('hitAttendeesExport', `t:attendees-export:h:${userId}`, THROTTLE.ATTENDEES_EXPORT_PER_HOUR);
  }

  private async hitExport(who: string, key: string, limit: number): Promise<ThrottleDecision> {
    let n: number;
    try {
      n = await this.store.hit(key, HOUR_MS);
    } catch (e) {
      this.logger.warn(`Redis no respondió en ${who} (${e instanceof Error ? e.message : String(e)}): exportación denegada (falla cerrado).`);
      throw BusinessException.retriable('BUSY_TRY_AGAIN', 'try again');
    }
    if (n > limit) return this.deny(key);
    return ALLOW;
  }

  /** §CARDSHOW-EVENTOS E2 `POST /card-show/notify`: 5/h por IP (⇒ 429 en la 6.ª) y tope global por hora. Cubos propios. */
  async hitNotify(ipKey: string): Promise<ThrottleDecision> {
    try {
      const ipHour = `t:notify:h:${ipKey}`;
      if ((await this.store.hit(ipHour, HOUR_MS)) > THROTTLE.NOTIFY_PER_HOUR) return await this.deny(ipHour);
      const globalKey = 't:notify:global:h';
      if ((await this.store.hit(globalKey, HOUR_MS)) > THROTTLE.NOTIFY_GLOBAL_PER_HOUR) return await this.deny(globalKey);
      return ALLOW;
    } catch (e) {
      this.failOpen('hitNotify', e);
      return ALLOW;
    }
  }

  /** Autorregistro por QR: 30/min + 300/h por IP y 600/min global (cubos propios; ⛔ no tocan los del público). */
  async hitRegistro(ipKey: string): Promise<ThrottleDecision> {
    try {
      const minKey = `t:registro:m:${ipKey}`;
      if ((await this.store.hit(minKey, MIN_MS)) > THROTTLE.REGISTRO_PER_MIN) return await this.deny(minKey);
      const hourKey = `t:registro:h:${ipKey}`;
      if ((await this.store.hit(hourKey, HOUR_MS)) > THROTTLE.REGISTRO_PER_HOUR) return await this.deny(hourKey);
      const globalKey = 't:registro:global:m';
      if ((await this.store.hit(globalKey, MIN_MS)) > THROTTLE.REGISTRO_GLOBAL_PER_MIN) return await this.deny(globalKey);
      return ALLOW;
    } catch (e) {
      this.failOpen('hitRegistro', e);
      return ALLOW;
    }
  }

  /** §CARDSHOW-BOLETOS §5 `POST /card-show/orders`: 30/10 min por IP. */
  async hitOrder(ipKey: string): Promise<ThrottleDecision> {
    return this.single(`t:cs-order:10m:${ipKey}`, 10 * MIN_MS, THROTTLE.ORDERS_PER_10MIN);
  }

  /** §CARDSHOW-BOLETOS §5 `POST /card-show/tickets/check`: 60/min por IP. */
  async hitTicketCheck(ipKey: string): Promise<ThrottleDecision> {
    return this.single(`t:cs-check:m:${ipKey}`, MIN_MS, THROTTLE.TICKET_CHECK_PER_MIN);
  }

  /** §CARDSHOW-BOLETOS §5 `POST /card-show/tickets/resend`: 10/h por IP. El de buzón (3/h) no responde `429`. */
  async hitTicketResend(ipKey: string): Promise<ThrottleDecision> {
    return this.single(`t:cs-resend:h:${ipKey}`, HOUR_MS, THROTTLE.TICKET_RESEND_PER_HOUR);
  }

  private async single(key: string, ttlMs: number, limit: number): Promise<ThrottleDecision> {
    try {
      const n = await this.store.hit(key, ttlMs);
      if (n > limit) return await this.deny(key);
      return ALLOW;
    } catch (e) {
      this.failOpen('single', e);
      return ALLOW;
    }
  }

  private async deny(key: string): Promise<ThrottleDecision> {
    const ttl = await this.store.ttlMs(key).catch(() => MIN_MS);
    return { allowed: false, retryAfterSeconds: Math.max(1, Math.ceil(ttl / 1000)) };
  }

  private failOpen(op: string, e: unknown): void {
    this.logger.warn(
      `Redis no respondió en ${op} (${e instanceof Error ? e.message : String(e)}): el throttle por IP de ` +
        'la landing cae a la segunda red (ThrottlerModule en memoria). El presupuesto de envíos sigue fail-closed.',
    );
  }
}
