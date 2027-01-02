/**
 * §CREDITO-TIENDA §3 — el correo «crédito abonado» lo manda el módulo de buylist; el barrido `store-credit-sweep` lo
 * REINTENTA por este puerto (resuelto en ejecución, sin acoplar módulos).
 *
 * Para conectarlo, en `BuylistModule.providers`:
 *   `{ provide: STORE_CREDIT_NOTICE_PORT, useExisting: <el servicio que lo manda> }`
 * El método manda el correo de UNA solicitud y, si salió, sella `SellRequest.creditNoticeSentAt`; debe ser idempotente.
 */
export const STORE_CREDIT_NOTICE_PORT = 'STORE_CREDIT_NOTICE_PORT';

export interface StoreCreditNoticePort {
  sendCreditGrantedNotice(sellRequestId: string): Promise<unknown>;
}
