# API_CONTRACT_FOTO_STOCK · Cuánto tenemos de esa carta, en el cotizador y el alta por foto (§FOTO-STOCK)

Anexo de `API_CONTRACT_FOTO.md` (§FOTO). Pedido del dueño (HECHOS 2026-12-13, última fila): «Igual en cotizador que venda cuánto tenemos de inventario de esa carta para que no compremos más de 10 de una». Módulos `inventory`/`admin` (lectura + un aviso); no mueve dinero; el alta toca inventario ⇒ gates qa + seguridad-lead.

## 1. Dato: existencias de la tienda
Piezas con `InventoryItem.ownerType='platform'` y `status IN ('in_stock','listed','reserved','picking','in_custody')` (todas siguen siendo nuestras y sin entregar; `reserved` y `picking` son ventas en curso que aún no salieron). Se excluyen `shipped`, `delivered`, `lost`, `damaged`, `withdrawn` y todo `ownerType` distinto de `platform` (cartas de clientes en bóveda). Una fila = una pieza. La lista de estados vive en UNA constante del backend (`STOCK_COUNT_STATUSES`), no repetida.

Campos nuevos (aditivos, sin migración; ambos roles; es un conteo, no dinero, así que `vault_operator` lo ve completo):
- `Candidate.stock = { total: int, cap: int, byVersion: [{ language:'en'|'es', stampType|null, finish, cardProductId?|null, count: int }] }`, solo `kind='single'`. `total` = suma de todas las versiones de la `cardId` (tope por carta, sección 2). `cap` = valor vigente de `photo_max_copies_per_card`.
- `Candidate.versions[].stockCount: int` en cada fila de versión (idioma × liga × acabado; cero si no hay). Aplica en `mode='quote'` y `mode='alta'`; `versions` en cotizador debe viajar también (hoy FT-2 lo da solo en alta: se amplía a ambos modos solo para este dato, conservando que al operador no le llegan cifras de dinero).
- Versión de una pieza = su `cardProductId` + `language` + `finish` (patrón y liga salen del `CardProduct`: `pattern`, `stampType`). Piezas con `cardProductId NULL` cuentan en la fila base de su (`language`,`finish`).
- Sellado y slab: sin `stock` en esta versión (el pedido es de cartas sueltas).

Consulta: UNA agrupada por llamada, `GROUP BY cardId, cardProductId, language, finish` sobre `InventoryItem WHERE ownerType='platform' AND status IN (…) AND cardId IN (<candidatos>)`; el total es la suma en memoria. Índice existente `(cardId, finish, status)` basta; si el plan mide un escaneo, backend propone otro índice por este canal.

## 2. Tope
- Ajuste `photo_max_copies_per_card` en `ConfigSetting`, entero 1..1000, default 10, editable por `super_admin` en `GET|PATCH /admin/photo/settings` (misma clase y misma pantalla que los demás). `vault_operator` lo lee solo vía `Candidate.stock.cap`.
- Cuenta **por carta** (suma de todas sus versiones), como dijo el dueño; el desglose por versión se muestra siempre para decidir.
- Regla: `stock.total + cantidad > cap` ⇒ aviso. `cantidad` = copias de la tarjeta (cotizador: las que se cotizan, por defecto 1; alta: «copias»). Misma carta repetida en varias tarjetas de la misma tanda: la cantidad es la suma de la tanda de esa `cardId` (el cliente la suma; el servidor la revalida al confirmar).
- **Cotizador: solo avisa**, nunca cambia ni oculta la oferta (es calculadora).
- **Alta: avisa y pide confirmación explícita** («Ya tienes 8; con estas 3 pasarías de 10. [Cancelar] [Dar de alta igual]»); no bloquea, porque la pieza ya se compró. El servidor lo exige: la ruta de alta recibe `confirmOverCap:boolean` (default false); si pasaría el tope y no viene `true` ⇒ 409 `PHOTO_OVER_CAP { cardId, stockTotal, requested, cap }` y no crea nada. «Confirmar todas las listas» nunca confirma por encima del tope sin diálogo por carta.
- Auditoría: `inventory.photo_create` agrega `overCap:true`, `stockBefore`, `requested`, `cap` cuando se pasó el tope.
- AUTO: el dato se calcula en cada llamada (sin job ni lista que mantener); más sets/cartas ⇒ funciona igual; ante fallo del conteo, la respuesta lleva `stock:null` y la UI dice «Existencias no disponibles» sin bloquear (el alta pide la misma confirmación si `stock` es null: no se asume cero).

## 3. Pantallas
- Tarjeta (cotizador y alta): línea «En tienda: N de 10» y, al tocarla, desglose «ES holo 2 · EN reverse 1…». Verde < 80 % del tope, ámbar 80-100 %, rojo si pasaría. Copy es/en en `messages/*` por frontend.
- El selector de versión muestra «(N)» por versión.

## 4. Criterios de aceptación
- **FS-1** Con piezas `platform` en `listed`×2, `reserved`×1, `picking`×1, `in_stock`×1, `in_custody`×1 de una carta ⇒ `stock.total=6`; `shipped`, `delivered`, `lost`, `damaged`, `withdrawn` no suman (prueba parametrizada por estado).
- **FS-2** Piezas de clientes (`ownerType≠platform`) de esa carta no suman (prueba).
- **FS-3** `byVersion` y `versions[].stockCount` separan idioma, acabado, liga y patrón; la suma de `byVersion.count` = `total`; una versión sin piezas = 0 (prueba).
- **FS-4** `/admin/photo/recognize` con 3 candidatos hace UNA consulta de existencias (contador de consultas en prueba, sin N+1); el alta/cotizador por lote no la repite por tarjeta.
- **FS-5** `vault_operator` recibe `stock` completo y sigue SIN `marketCents`/`buySuggestedCents` (prueba de forma de la respuesta por rol).
- **FS-6** `photo_max_copies_per_card`: default 10; `PATCH` solo `super_admin` (operador 403); valores 0, 1001 o no entero ⇒ 400; el cambio rige en la siguiente llamada.
- **FS-7** Alta con `total=8`, `cantidad=3`, tope 10 y sin `confirmOverCap` ⇒ 409 `PHOTO_OVER_CAP`, 0 piezas creadas; con `confirmOverCap:true` ⇒ crea y el `AuditLog` guarda `overCap:true` (prueba). Con `total=7`, `cantidad=3` ⇒ crea sin confirmación (límite exacto 10 no es pasarse).
- **FS-8** Concurrencia: dos altas simultáneas de la misma carta que juntas pasan el tope ⇒ el conteo del servidor se hace dentro de la transacción con bloqueo por `cardId` (`pg_advisory_xact_lock`); la segunda sin confirmar recibe 409 (prueba con 2 peticiones paralelas). La idempotencia FT-6 sigue: reintento de la misma foto ⇒ una pieza.
- **FS-9** Cotizador con `total+cantidad>cap` muestra el aviso y la oferta idéntica a la de sin aviso (prueba e2e); no hay botón de compra.
- **FS-10** Conteo caído ⇒ `stock:null`, aviso «Existencias no disponibles», cotizador funciona; el alta pide confirmación (prueba con fallo inyectado).
- **FS-11** Texto del aviso con los números exactos del ejemplo («Ya tienes 8; con estas 3 pasarías de 10») en es y en; e2e a 375 px sin desbordes.
- **FS-12** Sin migración de esquema; `schema.prisma` intacto (comprobable con diff).

## 5. Tareas
- **backend**: constante `STOCK_COUNT_STATUSES`; servicio de existencias con la consulta agrupada (FS-4); `Candidate.stock` y `versions[].stockCount` en recognize (ambos modos); `photo_max_copies_per_card` en `ConfigSetting` + `/admin/photo/settings`; `confirmOverCap` + 409 + bloqueo de transacción + campos de auditoría en la ruta de alta; pruebas FS-1..8, 10, 12; actualizar el censo/índice del contrato si aplica.
- **frontend**: línea «En tienda N de 10» y desglose en tarjetas de alta y cotizador; «(N)» en el selector de versión; aviso (cotizador) y diálogo de confirmación (alta, incluido «Confirmar todas»); suma de la tanda por carta en el cliente; campo del tope en `/admin/foto/settings` para súper-admin; es/en; pruebas FS-5, 9, 11 y estados de color.

## 6. Pregunta abierta para el dueño (no bloquea)
¿Aplicamos el mismo tope de 10 también al buylist público (clientes que venden a la tienda)? Hoy NO se toca; si dice sí, se abre un anexo aparte (afecta lo que un cliente puede venderte y su oferta).
