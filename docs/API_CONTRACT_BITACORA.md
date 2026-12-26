# §BITACORA lote 1 — Historial de piezas descargable (HECHOS 614-615)

## 1. Reglas
1. Solo lectura de datos; solo `super_admin`. Sin cambio de esquema, jobs ni proveedores.
2. **Sin datos de clientes:** ni nombre, correo, teléfono, dirección, CLABE ni IP. Tampoco la nota libre del movimiento. El personal sale con nombre y rol.
3. Columnas por lista blanca (§3), nunca JSON.
4. El origen se **deriva** de la pieza y sus registros, sin tablas a mano. Lo que no conste sale «Sin registro»; nunca tumba la descarga.
5. Nunca se recorta en silencio.

## 2. Ruta
`GET /admin/reports/inventory-log.csv`

| Parámetro | Regla |
|---|---|
| `from`, `to` | `YYYY-MM-DD`, días de México, inclusivos; filtran la fecha del movimiento. Van juntos. |
| `card` | 2–80 caracteres. Cada palabra debe estar en el nombre (carta o sellado, sin distinguir mayúsculas); una palabra solo de dígitos puede ser el número, ignorando ceros a la izquierda. |
| `folio` | folio exacto de la pieza (sin distinguir mayúsculas). |

- Sin `card` ni `folio`: `from`/`to` obligatorios, máximo 92 días contando ambos extremos (93 se rechaza).
- Con `card` o `folio`: fechas opcionales; sin ellas, toda la historia.
- Varios filtros se combinan con Y. Incluye piezas de la tienda y de clientes.

**200:** `text/csv; charset=utf-8`, UTF-8 con BOM, CRLF, `Content-Disposition: attachment; filename="historial-piezas_<from|inicio>_<to|hoy>.csv"`, `Cache-Control: no-store`. Celdas de texto con `csvTextCell` (`marketing/export/cell-safety.ts`). Sin resultados: solo encabezados.

**Errores:** 400 `VALIDATION_ERROR {field}` · 401 · 403 · 422 `EXPORT_TOO_LARGE {limit:20000}` · 429 (5 por minuto por usuario, `ActorThrottlerGuard`).

**Un turno:** una descarga a la vez en el proceso; otra: `429 EXPORT_BUSY` + `Retry-After: 10`, sin leer ni dejar rastro. Se libera al cerrar la respuesta o fallar. La pantalla reintenta 3 veces sola y avisa `Hay otra descarga en curso.` / `Another download is in progress.`

**Tope de lo cargado:** antes de leer se cuentan filas, líneas de pedido y de envío; cualquiera sobre 20,000 ⇒ 422. Fuera del rango solo se lee el primer movimiento de cada pieza (`DISTINCT ON`).

**Rastro:** antes de entregar el archivo escribe `AuditLog` `inventory.log_exported` (`entityType 'InventoryReport'`, `after {from,to,card,folio,rows}`). Si no se puede escribir, no hay archivo.

## 3. Columnas (en este orden, encabezados siempre en español)
Una fila por movimiento, por fecha ascendente y luego folio. Una pieza que cumple los filtros pero no tiene movimientos sale en una fila con «Sin movimientos registrados» (con fechas, cuenta su alta).

| Encabezado | Contenido |
|---|---|
| `Folio de la pieza` | `InventoryItem.folio` |
| `Carta` · `Número` · `Set` | nombre (sellado: el del producto), número, set |
| `Acabado` · `Idioma` · `Condición` | etiquetas del panel; gradeada: `PSA 10`; sellado: su condición |
| `Dueño` | `Tienda` / `Cliente` |
| `Estado actual` | etiqueta del panel |
| `Ubicación actual` | etiqueta del cajón o `Sin ubicación` |
| `Fecha de alta` | `YYYY-MM-DD HH:mm:ss` CDMX |
| `Cómo se dio de alta` | primera regla que aplique, abajo |
| `Dada de alta por` | `Quién` del primer movimiento |
| `Folio de la compra` | buylist: id **completo** de la solicitud (el que se pega en el buscador de Compras a clientes); tienda aliada: id del acuerdo; si no, vacío |
| `Dónde está la compra` | buylist: `Pestaña «Por pagar» (aprobada)`; aliada: `Acuerdos (<supplier.purchaseStatus>)` |
| `Pedidos` | **todos** los que han incluido la pieza, separados por `; `: `TCG-… · pagado · 2026-12-13 · MX$79.00`. Fecha de pago (`settledAt`); sin pago, `creado <fecha>` (`createdAt`). Precio: `unitPriceCents`, lo cobrado por la pieza, ya con descuento e IVA, sin envío; en pedidos `IVA_EXCLUSIVE`, `MX$… + IVA`. Estados: pendiente, pagado, no pagado, reembolsado, contracargo. Si fue sustituida en la línea: `· sustituida` |
| `Envíos` | folios `ENV-…` que la incluyen, con estado |
| `Fecha` · `Hora (CDMX)` | del movimiento |
| `Movimiento` | tabla abajo |
| `Estado anterior` · `Estado nuevo` | etiqueta del panel; vacío si no consta |
| `Ubicación anterior` · `Ubicación nueva` | etiqueta del cajón (`from/toLocationId`); vacío si no consta |
| `Quién` · `Rol` | personal: nombre y `Súper-admin`/`Operador`; cliente: `Cliente`; tienda aliada: `Tienda aliada`; sin actor: `Sistema` |

**Cómo se dio de alta:** (1) tiene `sourceSellRequestItemId` → `Compra a cliente (buylist)`; (2) `supplyPurchaseId` → `Compra a tienda aliada`; primer movimiento (3) `adjustment` → `Encontrada en el binder`; (4) `settle` → `Creada al asignar un pedido pagado sin pieza`; (5) `source='photo'` → `Alta por foto`; (6) `alta` → `Alta manual o por lote`; (7) `Sin registro`.

**Pestaña buylist:** la de `M5_STATUS_TAB`.

**Movimiento:** alta Alta · move Cambio de lugar · sale Venta (salida de envío) · settle Venta cobrada · chargeback_return Regresó por contracargo · withdrawal Retiro de bóveda · lost Perdida · damaged Dañada · buylist_convert Entró por compra a cliente · adjustment Ajuste de inventario · replacement Reposición · refund_return Regresó por reembolso · refund_release Liberada por reembolso.

Enums: `Record` exhaustivo.

## 4. Panel
Solo lo ve `super_admin`.
- **Reportes → Inventario**, tarjeta `Historial de piezas` / `Item history`. Ayuda: `De cada pieza: cómo entró, quién la dio de alta, de qué compra viene y en qué pedido salió.` / `For each item: how it came in, who added it, which purchase it came from and which order it left in.` Campos `Carta o número` / `Card or number`, `Folio de la pieza` / `Item ID`, `Desde` / `From`, `Hasta` / `To`. Botón `Descargar historial (CSV)` / `Download history (CSV)`.
- **Detalle de pieza** (junto a «Historial de movimientos») y ficha de «Buscar por folio»: `Descargar historial de esta pieza` / `Download this item's history` (`folio`).
- Errores: `Elige una carta, un folio o un rango de hasta 92 días.` / `Choose a card, an item ID or a range of up to 92 days.` · `Son demasiadas filas; acorta las fechas.` / `Too many rows; shorten the dates.` · `Pon las dos fechas o ninguna.` / `Enter both dates or neither.` · `«Desde» no puede ser posterior a «Hasta».` / `“From” can't be after “To”.` · `Escribe entre 2 y 80 caracteres.` / `Type 2 to 80 characters.`

## 5. Criterios de aceptación
- **BI-1** `card=chespin 058` sin fechas trae todas las piezas de esa carta (también vendidas y de clientes), cada una con su alta, autor y pedidos.
- **BI-2** Una pieza convertida de buylist sin pagar muestra el id completo, `Pestaña «Por pagar» (aprobada)`, y ese id encuentra la solicitud en el panel (requiere `M5-VIVAS`).
- **BI-3** Los casos (1)–(7) del alta tienen cada uno su prueba.
- **BI-4** Una pieza en dos pedidos (uno no pagado y uno pagado) muestra ambos con su estado; una sustituida dice `sustituida`.
- **BI-5** Ningún dato de cliente sembrado (tampoco en notas) aparece.
- **BI-6** Un movimiento a las 23:30 de México cae en ese día, no en el siguiente.
- **BI-7** Un nombre o carta que empiece por `=`, `+`, `-`, `@` sale neutralizado; acentos correctos en Excel (BOM).
- **BI-8** `operator`, cliente y tienda aliada: 403; sin sesión: 401; la sexta en un minuto, aun rotando `X-Forwarded-For`: 429.
- **BI-9** Sin filtros, 93 días o `from`>`to`: 400. 20,001 filas: 422 y ningún archivo.
- **BI-10** Cada descarga deja una fila `inventory.log_exported`; si esa escritura falla no se entrega archivo.
- **BI-11** Columnas y orden exactos de §3; ninguna consulta por fila.
- **BI-12** Una pieza de buylist sin cajón sale `Sin ubicación`; un cambio de lugar muestra ambas etiquetas.
- **BI-13** 2.ª simultánea: `429 EXPORT_BUSY`; terminada o fallida la 1.ª: 200.
- **BI-14** De 100 movimientos fuera del rango se lee 1; 20,001 líneas de pedido: 422.
- **BI-15** `%00` en `card`/`folio`, o años fuera de 2000–2099: 400, nunca 500.

## 6. Fuera
Lote 2 (`AuditLog`); arreglar la doble venta (`INV-CHESPIN-2`); §LECTURA-2; SPEI; accesorios; costos.
