/**
 * Dobles de Prisma de las fuentes de c10 (§USO-FUNCIONES) para las pruebas del panel que no la miden: sin ningún dato ⇒ sus
 * cuatro filas salen «No medido». `wishlistItem` lo declara cada prueba (d3 usa su `groupBy`): añadirle `aggregate: noWish()`.
 */
export const noWish = () => jest.fn(async () => ({ _min: { createdAt: null } }));

export const c10Doubles = () => ({
  listPasteDailyCount: { aggregate: jest.fn(async () => ({ _min: { day: null }, _sum: { count: null } })) },
  sealedRestockSubscription: { aggregate: jest.fn(async () => ({ _min: { createdAt: null } })), groupBy: jest.fn(async () => []) },
  shipmentRequest: { aggregate: jest.fn(async () => ({ _min: { deliveredAt: null } })), findMany: jest.fn(async () => []) },
});
