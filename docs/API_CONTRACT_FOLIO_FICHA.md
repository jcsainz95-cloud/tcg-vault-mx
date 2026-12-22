# §FOLIO-FICHA — Origen e historial en «Buscar por folio» (HECHOS 618)

Sobre el código de §BITACORA lote 1. Solo lectura; sin cambio de `schema.prisma`, jobs ni proveedores.

## 1. API
`GET /admin/inventory/by-folio/:folio` · `vault_operator`, `super_admin`. Errores y campos actuales igual; cualquier estado y dueño. Añade:

```
origin: { how: 'buylist'|'supplier'|'found'|'paid_order_no_piece'|'photo'|'manual'|'unknown',
  createdAt, createdBy?: Actor,
  purchase: null | { type: 'buylist'|'supplier', ref: string|null, status: string|null } }
history: { total, ordersTotal, shipmentsTotal,
  movements: [{ at, reason, fromStatus, toStatus, fromLocation, toLocation, by?: Actor }],
  orders: [{ orderNumber: string|null, status, failureReason: OrderFailureReason|null, date, paid: boolean, replaced: boolean }],
  shipments: [{ folio, status }] }
Actor = { role: 'super_admin'|'vault_operator'|'customer'|'supplier'|'system'|'unknown', name: string|null }
```

- `purchase.ref`: id completo de la solicitud (buylist) o del acuerdo; `status`: el de ese registro.
- `movements`: recientes primero, **máximo 50**; `total` cuenta todos. `origin` usa el primer movimiento aunque quede fuera. Ubicaciones: etiqueta del cajón o `null`, nunca id.
- `orders`: todos los que la incluyen o sustituyeron, sin precios; `date` = `settledAt`, o `createdAt` con `paid:false`. `failureReason`: `Order.failureReason` solo con `status:'failed'`; si no, `null`. Nunca `failureDetail`.
- `orders` y `shipments`: **máximo 50** cada uno, recientes primero (`orders` por `date`); `ordersTotal` cuenta filas y `shipmentsTotal` folios distintos, antes del corte. El tope es de la respuesta (el CSV sigue completo).
- **Roles:** ambos ven todo, como ya ven `movements` en `items/:id`; `createdBy` y `by` solo viajan a `super_admin`; sin movimientos no hay `createdBy`. `name` solo para personal.
- **Nunca** en estos bloques: datos o id de clientes y vendedores, notas libres, precios, costos, `AuditLog`. `owner` queda igual.

## 2. Compartido con §BITACORA (no duplicar)
De `modules/admin/inventory-log/`, a funciones sin estado para CSV y ficha:
- `originKind(item, firstReason)`: reglas 1–7, devuelve `how`; el CSV lo traduce con `Record` exhaustivo.
- la lectura en bloque por ids de pieza (cajones, compra, pedidos, envíos, actores).

El CSV no cambia.

## 3. Pantalla (`PieceByFolioDialog`)
Bajo lo actual, «Origen» e «Historial», con desplazamiento. Se conserva el botón de descarga; ninguno nuevo. Filas sin dato se omiten.

**Toda búsqueda por folio la abre** (`M1View`). Pieza de la tienda con fila en la lista: además abre el drawer de la variante como hoy, con la ficha **encima**. `ItemDetailModal` e `items/:id` no cambian.

**Dónde está la compra** = pantalla › pestaña (claves existentes):
- buylist: `admin.modules.m5` › `admin.m5.tabs[M5_STATUS_TAB[status]]` («Solicitudes de venta › Cerradas»);
- aliada: `admin.modules.suppliers` › `admin.suppliers.tabs.purchases` (`supplier.purchaseStatus.*`).

**Lectura** (caso: doble venta):
- Bloques en orden Origen, Pedidos, Envíos, Movimientos; las tres listas, recientes primero.
- Lista cortada: debajo, «Se muestran los 50 más recientes de {total}.» con su total.
- Pedido no pagado con motivo: `estado · admin.m3.failure.reason.*` (sin pista de 60 min).
- Cajón anterior = nuevo: se escribe una vez, sin flecha.
- Motivo de movimiento y estado de pedido con las palabras de la descarga: `pieceDetail.reason.*` y `pieceDetail.orderStatus.*`; es idéntico a `MOVEMENT_LABEL` y `ORDER_STATUS_LABEL` (`inventory-log.labels.ts`). `ItemDetailModal` no cambia. en:
  - `reason`: `alta` Added · `move` Location change · `sale` Sale (shipped out) · `settle` Sale paid · `chargeback_return` Returned after chargeback · `withdrawal` Vault withdrawal · `lost` Lost · `damaged` Damaged · `buylist_convert` Bought from a customer · `adjustment` Inventory adjustment · `replacement` Replacement · `refund_return` Returned after refund · `refund_release` Released by refund
  - `orderStatus`: `pending` pending · `settled` paid · `failed` not paid · `refunded` refunded · `chargeback` chargeback

**Ficha aislada** (solo esta ventana; las demás no cambian): abierta, el cajón y el resto de la página quedan `inert` y el foco da la vuelta dentro de ella. Al cerrar, el foco vuelve al cajón si lo hay; si no, al campo de folio.

Reusa `admin.m1.detail.{movements,noMovements}`, `status.{inventory,shipment}.*`, `supplier.purchaseStatus.*`, pestañas de M5 y nombres de rol existentes. Nuevas, en `admin.inventory.pieceDetail` (es / en):

- Origen / Origin · `history`: Historial / History · `supplierRole`: Tienda aliada / Partner store · Cómo se dio de alta / How it was added
- `how.*`: es como en §BITACORA; en: Bought from a customer (buylist) · Bought from a partner store · Found in the binder · Created to fill a paid order with no item · Added by photo · Added manually or in bulk · No record
- Fecha de alta / Added on · Dada de alta por / Added by
- Folio de la compra / Purchase reference · Dónde está la compra / Where the purchase is
- Pedidos / Orders · Envíos / Shipments · creado {date} / created {date} · `orderReplaced`: esta pieza fue sustituida / this piece was replaced · Sistema / System
- Se muestran los 50 más recientes de {total}. / Showing the latest 50 of {total}.

## 4. Criterios
- **FF-1** Pieza retirada de un cliente: origen, movimientos con cajones y pedido.
- **FF-2** Vendida, entregada y en tienda: 200 con ambos bloques.
- **FF-3** Operador: sin `createdBy` ni `by`; súper-admin: con nombre del personal.
- **FF-4** Con datos personales sembrados (también en notas), ningún rol los recibe en la respuesta.
- **FF-5** Sin movimientos: `total:0`, «Sin movimientos registrados.», `how` por la pieza o `unknown`.
- **FF-6** Con 60: 50 filas, `total:60`, aviso; `how` del primero.
- **FF-7** Inexistente 404 y mal formado 400, como hoy.
- **FF-8** Mismas consultas con 1 y 60 movimientos.
- **FF-9** Mismo `how` y folio de compra que el CSV.
- **FF-10** Pieza de la tienda con fila en la lista: súper-admin y operador ven la ficha sobre el drawer.
- **FF-11** Cerrar la ficha (botón, fondo o Escape) deja el drawer abierto y la fila resaltada.
- **FF-12** En es y en, buylist y aliada se leen como pantalla › pestaña.

- **FF-13** (e2e en CI) Ficha abierta, con y sin cajón: tras cada uno de 30 Tab y 30 Shift+Tab el foco está dentro de ella.
- **FF-14** Ficha abierta: cajón y fondo `inert` (fuera del teclado y del lector); ninguna tecla publica, da de baja ni abre nada de atrás. Escape cierra solo la ficha, el foco vuelve según §3 y el fondo se reactiva.
- **FF-15** Con 60 pedidos y 60 envíos: 50 y 50, los más recientes, totales 60 y dos avisos.
- **FF-16** Orden y textos de §3 en es y en; motivo solo en no pagados.

## 5. Tareas y compuertas (ronda de corrección)
- **backend:** «Aplica §1 (`failureReason`, topes y totales, recientes primero) con FF-15; devuelve `inventory-log.facts.ts` a búsqueda por `Map` con unit de coste lineal (FF-S3); pon pruebas que maten FF-C1: dedupe de envíos, cajón `null` nunca id, dedupe de líneas y e2e 401/403 de `by-folio` (anónimo y `customer`). El CSV no cambia».
- **frontend:** «Aplica §3 (DTO, mock, ES/EN) con FF-13 a FF-16: ficha aislada como opción de `Modal`, apagada por defecto».
- **qa (delta):** FF-13 a FF-16, FF-10, FF-11 y CSV sin cambios. **seguridad-lead (delta):** tamaño y tiempo con 3,000 + 3,000, coste de la descarga, mutaciones FF-C1, 401/403 y sin datos personales.

**Deuda** (2027-03-31): trampa de foco general en `Modal` y cajón (frontend) · número de pedido en cada movimiento, hoy sin dato, y línea de tiempo única (arquitecto) · buscar folio de aliada en «Acuerdos» y enlazar pedidos (frontend) · lectura de `orders`/`shipments` aún sin tope, con `FOLIO-INDICES` (backend).

**Fuera:** editar la pieza; arreglar `INV-CHESPIN-2`; lote 2 (`AuditLog`); índices (`FOLIO-INDICES`).
