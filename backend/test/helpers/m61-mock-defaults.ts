/**
 * v1.80 (M-61, §M4-SHIP) — los dobles de Prisma de las suites unitarias LEGACY de `shipments` se construyen a
 * mano con SOLO los delegados que cada prueba ejercita. Los verbos de envío ganaron lecturas nuevas que ninguna
 * de esas pruebas mide (`replacementCase`, `orderItem`, `paymentRefund` para el origen y el libro; `$queryRaw`
 * para el candado de fila): este helper AÑADE esos delegados INERTES (vacíos) **solo si faltan**, sin tocar lo
 * que cada suite sí instrumenta. ⛔ No afloja ninguna aserción: las pruebas siguen midiendo lo suyo; las lecturas
 * nuevas se prueban contra Postgres real en `test/integration/shipments-prep*.e2e-spec.ts`.
 */
export function withM61Defaults<T extends Record<string, any>>(db: T): T {
  const d = db as Record<string, any>;
  d.replacementCase ??= {};
  d.replacementCase.findMany ??= jest.fn(async () => []);
  d.replacementCase.count ??= jest.fn(async () => 0);
  d.orderItem ??= {};
  d.orderItem.findMany ??= jest.fn(async () => []);
  d.paymentRefund ??= {};
  d.paymentRefund.findMany ??= jest.fn(async () => []);
  d.paymentRefund.aggregate ??= jest.fn(async () => ({ _sum: { amountCents: 0 }, _count: { _all: 0 } }));
  d.manualRefund ??= {};
  d.manualRefund.findMany ??= jest.fn(async () => []);
  d.manualRefund.count ??= jest.fn(async () => 0);
  d.manualRefund.aggregate ??= jest.fn(async () => ({ _sum: { amountCents: 0 }, _count: { _all: 0 } }));
  d.user ??= {};
  d.user.findMany ??= jest.fn(async () => []);
  d.user.findUnique ??= jest.fn(async () => null);
  // v1.80.12 (D2c) — `labelFieldsOf` del detalle admin: ajustes de costo, última liberación y token del intento.
  d.shipmentCostAdjustment ??= {};
  d.shipmentCostAdjustment.findMany ??= jest.fn(async () => []);
  d.auditLog ??= {};
  d.auditLog.findFirst ??= jest.fn(async () => null);
  d.shipmentLabelAttempt ??= {};
  d.shipmentLabelAttempt.findUnique ??= jest.fn(async () => null);
  d.shipmentLabelAttempt.findFirst ??= jest.fn(async () => null);
  // 💰 v1.86⟨accesorios⟩ (M-73, §AC.9/§AC.6): los renglones de accesorio que leen la preparación y el soltar. Sin
  // renglones ⇒ la conducta de hoy (I-AC-5).
  d.shipmentAccessoryLine ??= {};
  d.shipmentAccessoryLine.findMany ??= jest.fn(async () => []);
  // 💰 §BOVEDA-WA-ACC (2.6): las líneas de accesorio de un RETIRO de bóveda; sin ellas ⇒ la conducta de hoy.
  d.shipmentVaultAccessoryLine ??= {};
  d.shipmentVaultAccessoryLine.findMany ??= jest.fn(async () => []);
  d.orderAccessoryLine ??= {};
  d.orderAccessoryLine.findMany ??= jest.fn(async () => []);
  // §CARDSHOW-BOLETOS E4: `pnlReport` e `ivaReport` leen el Card Show. Sin filas ⇒ sus claves en 0 y las cifras de hoy; lo
  // nuevo se mide contra Postgres real en `test/integration/card-show-boletos-e4-finanzas.e2e-spec.ts`.
  for (const model of ['cardShowTicketOrder', 'cardShowTable', 'cardShowSponsorship', 'cardShowExpense', 'cardShowCashCut']) {
    d[model] ??= {};
    d[model].findMany ??= jest.fn(async () => []);
  }
  d.$queryRaw ??= jest.fn(async () => [{ status: 'settled' }]);
  // El candado de fila vive dentro de `$transaction`: si la suite no modela la tx, el propio doble hace de tx.
  d.$transaction ??= jest.fn(async (cb: (tx: unknown) => unknown) => cb(d));
  return db;
}

/**
 * 🔒 v1.80.3 (SEC-SHIP-A3, `C-CLABE-1`) — doble mínimo de `UsersService` para los specs de buylist que antes pasaban
 * `{}`: `createRequest` ya no escribe la CLABE por su cuenta, la delega a `users.setClabe` (el único escritor) y manda
 * `AV-16` por `users.notifyClabeChanged`. `setClabe` resuelve `null` («misma CLABE, nada que escribir») salvo que el
 * spec lo guionice.
 */
export function usersStubM61(over: Record<string, unknown> = {}) {
  return {
    setClabe: jest.fn(async (..._args: unknown[]) => null),
    notifyClabeChanged: jest.fn(async (..._args: unknown[]) => undefined),
    ...over,
  };
}
