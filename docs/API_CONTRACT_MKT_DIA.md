# §MKT.I · `aggregates` por día cerrado (opción A; `DECISIONES.md` §MKT-PAGADOS)

Auth, `no-store`, 60/h por token (compartidos con `paid-orders`) y `MarketingAccessLog` igual que `aggregates`
(`filters:{period:day, kind:'day'}`; `rowCount` después del filtro). Sin schema ni migración.

## 1. Petición
`GET /admin/marketing/aggregates?pantalla=a|f&day=YYYY-MM-DD` (día civil CDMX, 00:00-23:59, **ya cerrado**; sin límite de antigüedad).

`400 VALIDATION_ERROR` si:
- `day` mal formado o inexistente, **hoy** o futuro;
- `day` junto a `week`, `weekStart`, `month`, `from`, `to` o `preset`;
- `pantalla` válida pero distinta de `a`/`f` ⇒ `details {field:'pantalla', allowed:['a','f']}` (⛔ no se devuelve un 200 vacío).

Sin `day`, nada cambia. `panel`, `export`, `export/todo`, `weekly-excel` y el correo **siguen rechazando `day`**.
`paid-orders?day=` no cambia (ahí hoy sí, con cortes).

## 2. Respuesta 200
`{screen, period:{kind:'day', from:day, to:day, complete:true, timezone}, previousPeriod?, sourceLegend, tables, annotations,
notes, privacy:'small_cells', final, notFinalReasons}`. `period` sin `label`. `previousPeriod` (solo `a`) = el día anterior.

## 3. Lista blanca (NORMATIVA: tabla y fila, exactas; lo demás NO sale)
Las filas se identifican por el valor de su primera columna.

| pantalla | tabla | filas permitidas |
|---|---|---|
| a | `a1` (título «Ventas del día…») | `Periodo actual`, `Periodo anterior` |
| a | `a2` | `Periodo actual`, `Periodo anterior` |
| a | `a3` | **solo** `Solicitudes enviadas (generate_lead)` |
| a | `a5` | `Sesiones`, los cinco `FUNNEL_EVENTS`, `Compras (BD)` |
| a | `a6` | `Pagos iniciados`, `De esos, pagados` |
| f | `f3` | **solo** `Pedidos pagados del periodo` |

- **Fuera por defecto:** un filtro único, al final del mismo `screen()` de la semana, descarta toda tabla y fila que no
  esté en la lista (a3 «aceptadas / pagadas», a4, f1, el resto de f3, y **cualquier tabla o fila futura**, p. ej. listas
  de deseos, avisos o recolección). Añadir una entrada exige cambiar este contrato.
- Las tablas por día salen **sin `notes`** (las de la semana citan filas o deltas que aquí no van).
- Fuente apagada o caída ⇒ la tabla sale como en la semana: `measured:false`, `rows:[]`, `notMeasuredReason`.

## 4. `final`
`N` = hoy CDMX menos `day`, en días (≥1). `final = notFinalReasons.length === 0`.

| motivo | cuándo (solo `pantalla=a`) | qué puede moverse |
|---|---|---|
| `ga4_processing` | `N ≤ 3` | `a5`: sesiones y eventos |
| `late_payments` | `N ≤ 7` | `a6` «De esos, pagados» (OXXO/SPEI pagados después) |

`pantalla=f` ⇒ siempre `final:true`. Un reembolso o contracargo **no** mueve estas cifras: el pedido sigue en
`settled|refunded|chargeback` (`marketing-analytics.service.ts:209`, `sales-analytics.service.ts:120`). `final:true`
significa «ya no se espera cambio», no una garantía.
**`final:true` no implica que todas las tablas tengan dato** (p. ej. GA4 caído): el lector mira `measured` por tabla y vuelve a pedir lo que falte antes de guardar el día.

## 5. Invariante
Para una semana cerrada, la suma de sus 7 días = la semana, **en centavos y conteos**, medida sobre la misma BD:
`a1` pedidos y MX$ (`Periodo actual`), `a3` enviadas (n y MX$), `a5` «Compras (BD)», `a6` (ambas filas), `f3` pagados.
**No** se exige a GA4 (`a5` sesiones y eventos), a promedios (`a2`) ni a personas únicas.

## 6. Privacidad
- **Residual** (frase para la PR; aprobado: HECHOS 2027-01-02 01:01 UTC): «Marketing podrá ver el total de cada día
  pasado: si un día hubo un solo pedido, verá su monto, sus piezas (`a2`) y si quedó un pago sin terminar (`a6`), y lo
  mismo con una solicitud de venta única; y restando los pedidos por anuncio, o comparando con las cifras semanales por
  origen, a veces podrá deducir cuánto fue y de dónde llegó una compra, sin nombres ni datos de la persona». Incluye
  que en un día de un pedido, `a5` frente a «Compras (BD)» deja ver si ese comprador aceptó la analítica.
- **Por qué no hay herencia día→semana:** por día no sale ninguna celda con dimensión (origen, pieza, estado, carta) ni
  ninguna «< 5»; solo totales cuya suma semanal ya era exacta. Las variables de un día no entran en ninguna ecuación con
  celdas ocultas, así que un despeje por restas no gana nada. Publicar cualquier dimensión por día (opción B) sí lo exigiría.
- **Auditor de cruces** (`test/support/disclosure-audit.ts`, `marketing-cross-table.audit.spec.ts`): añadir como conocidas
  las cifras diarias de §3 (BD) y las ecuaciones Σ días = semana y Σ días = mes (incluidas las semanas partidas por el
  mes), día `a1` pedidos = `a5` Compras = `f3` pagados, y `paid-orders?day` ≤ día `a1`. Exigir: las celdas despejadas con
  días = las despejadas sin días. `a1 − paid-orders` del día es residual declarado. La coincidencia de montos (suma de
  subconjuntos) **no** la modela un auditor lineal: queda en el residual.

## 7. AUTO
Sin job: se calcula al pedir. GA4 caído ⇒ `measured:false`; la siguiente consulta reintenta. No hay datos dudosos que
revisar ni tablas a mano; sets y cartas nuevos no requieren nada.
