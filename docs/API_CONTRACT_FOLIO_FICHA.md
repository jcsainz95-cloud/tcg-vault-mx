# §FOLIO-FICHA — Origen e historial en «Buscar por folio» (HECHOS 618)

Sobre el código de §BITACORA lote 1. Solo lectura; sin cambio de `schema.prisma`, jobs ni proveedores.

## 1. API
`GET /admin/inventory/by-folio/:folio` · `vault_operator`, `super_admin`. Errores y campos actuales igual; cualquier estado y dueño. Añade:

```
origin: { how: 'buylist'|'supplier'|'found'|'paid_order_no_piece'|'photo'|'manual'|'unknown',
  createdAt, createdBy?: Actor,
  purchase: null | { type: 'buylist'|'supplier', ref: string|null, status: string|null } }
history: { total,
  movements: [{ at, reason, fromStatus, toStatus, fromLocation, toLocation, by?: Actor }],
  orders: [{ orderNumber: string|null, status, date, paid: boolean, replaced: boolean }],
  shipments: [{ folio, status }] }
Actor = { role: 'super_admin'|'vault_operator'|'customer'|'supplier'|'system'|'unknown', name: string|null }
```

- `purchase.ref`: id completo de la solicitud (buylist) o del acuerdo; `status`: el de ese registro.
- `movements`: recientes primero, **máximo 50**; `total` cuenta todos. `origin` usa el primer movimiento aunque quede fuera. Ubicaciones: etiqueta del cajón o `null`, nunca id.
- `orders`: todos los que la incluyen o sustituyeron, sin precios; `date` = `settledAt`, o `createdAt` con `paid:false`. `orders` y `shipments`: completos, antiguos primero.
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

Reusa `admin.m1.detail.{movements,noMovements}`, `admin.m1.movementReason.*`, `status.{inventory,order,shipment}.*`, `supplier.purchaseStatus.*`, pestañas de M5 y nombres de rol existentes. Nuevas, en `admin.inventory.pieceDetail` (es / en):

- Origen / Origin · `history`: Historial / History · `supplierRole`: Tienda aliada / Partner store · Cómo se dio de alta / How it was added
- `how.*`: es como en §BITACORA; en: Bought from a customer (buylist) · Bought from a partner store · Found in the binder · Created to fill a paid order with no item · Added by photo · Added manually or in bulk · No record
- Fecha de alta / Added on · Dada de alta por / Added by
- Folio de la compra / Purchase reference · Dónde está la compra / Where the purchase is
- Pedidos / Orders · Envíos / Shipments · creado {date} / created {date} · sustituida / replaced · Sistema / System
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

## 5. Tareas y compuertas
- **backend:** §1, §2, FF-1 a FF-9.
- **frontend:** DTO, mock, §3 ES/EN, pruebas FF-1, 3, 5, 6, 10, 11, 12.
- **qa + seguridad-lead:** obligatorios (zona `inventory`).

**Fuera:** editar la pieza; arreglar `INV-CHESPIN-2`; lote 2 (`AuditLog`).
