# §USO-FUNCIONES · tabla `c10` «Uso de funciones» (marketing 3 de 4; JC «Sí, los cuatro», 2027-01-01)

Cuántas personas pegan una lista, piden aviso de una carta o de un sellado, o recogen en persona. Ese sí **no** aprueba
relajar privacidad ni cambiar el aviso: el diseño no lo necesita (§4). Gates: qa + seguridad-lead.

## 1. Dónde sale
Última tabla de la pantalla `c`, después de `c9`. Semanas y meses cerrados, como el resto. Sin endpoint, parámetro ni
campo nuevo: sale de `MarketingAnalyticsService.screen` y por eso llega a `panel`, `aggregates` y los exports.
**Frontend: sin cambios** (`MarketingTable` pinta cualquier `AggTable`; `MarketingView.tsx:502`). El mock sigue el
catálogo archivado, que tampoco trae `c9`.

## 2. Forma exacta
`id:'c10'` · `title:'Uso de funciones'` · `source:'mixed'` · `measured:true`.
Columnas: `funcion` («Función», `text`) · `personas` («Personas», `count`) · `veces` («Veces», `count`).
Siempre cuatro filas, en este orden (sin reordenar por valor):

| `funcion` | `personas` | `veces` |
|---|---|---|
| «Pegaron una lista de cartas» | siempre «No se mide» | listas respondidas |
| «Pidieron aviso de una carta (lista de deseos)» | cuentas distintas | altas en `exact`; en `small_cells`, **siempre** «Solo panel del dueño» |
| «Pidieron aviso de un producto sellado» | correos distintos | suscripciones |
| «Recogieron en persona» | personas distintas | entregas |

**«No medido»** (texto en la celda, nunca `0`): si la fila no tiene ningún dato en la base, o el periodo terminó antes de su primer dato (§3), `veces` dice
«No medido», y `personas` también (la fila de pegar conserva «No se mide»). Si el periodo contiene el primer dato, sale la
cifra. Sin nada en el periodo pero ya iniciada la fila ⇒ `0`.
«Solo panel del dueño» no depende de la cifra (sale con `0`, `< 5`, mes oculto o ≥ 5); solo «No medido» tiene prioridad.

Notas de la tabla, literales y en este orden:
1. «Cada renglón se cuenta aparte: una misma persona puede estar en varios; no se suman.»
2. «Lista de deseos: lo que el cliente quitó o ya compró, y las cuentas borradas, dejan de contar; una semana pasada puede bajar.»
3. «Sellado: se cuenta por correo. Repetir un aviso que sigue pendiente no cuenta; las cuentas borradas y los duplicados que la tienda limpia desaparecen.»
4. «En persona: envíos y retiros de bóveda marcados «entregado en persona», por fecha de entrega. No es «Recogida en persona» de la tabla por estado.»
5. «Listas pegadas: veces que la página dio resultado, sin saber quién; incluye repeticiones y pruebas del equipo; robots fuera.»
6. Solo si el periodo contiene el primer día del contador: «Listas pegadas: se cuentan desde el DD/MM/AAAA; este periodo está incompleto.»
7. Siempre al final: en `small_cells`, «Con menos de 5 personas el renglón sale «< 5» y sus veces se ocultan (§5.2). Las veces de lista de deseos solo se ven en el panel del dueño.»; en `exact`, `EXACT_CELLS_NOTE`.

## 3. Poblaciones (periodo = día civil CDMX, `mxRange`)
| Fila | Fuente y filtro | Persona | Primer dato |
|---|---|---|---|
| Pegar | `Σ ListPasteDailyCount.count` con `day` en el periodo | no existe | `min(day)` |
| Carta | `WishlistItem.createdAt` en el periodo, todas las cartas (no solo agotadas) | `userId` | `min(createdAt)` |
| Sellado | `SealedRestockSubscription.createdAt` en el periodo, avisada o no | `email` (ya normalizado) | `min(createdAt)` |
| En persona | `ShipmentRequest` saliente (`OUTBOUND_ONLY`), `status='entregado'`, `labelSource='in_person'`, `deliveredAt` en el periodo | ver abajo | `min(deliveredAt)` con ese mismo filtro |

- **En persona** incluye `pickup_lak`, retiros de bóveda e invitados, y también un envío que se entregó en mano
  (`deliverInPerson`). No usa `isPickupShipment`: ese dice lo que se iba a recoger, no lo que se recogió.
- **Persona** (una sola vez aunque tenga pedido y retiro): en minúsculas, el correo de la cuenta
  (`ShipmentRequest.userId`, si no `Order.userId`); si no hay, `Order.guestEmail`; si no hay, `userId`, `orderId` o id del
  envío. El correo solo se usa para contar en memoria: no se publica, no se registra, no viaja.
- El «primer dato» se deriva de la base; no hay fecha capturada a mano.

## 4. Contador de listas pegadas y privacidad
Modelo nuevo y migración **aditiva** (`…_mkt_list_paste_daily_count`, posterior a `20270121000000`):

`model ListPasteDailyCount { day DateTime @id @db.Date ; count Int @default(0) }`

La migración inserta además **una fila con el día CDMX en que corre y `count=0`**: marca desde cuándo se mide. Revertir =
dejar de escribir; la tabla puede quedarse.
- La limpieza de datos de prueba **conserva** `ListPasteDailyCount`: sin PII, y su fila más vieja dice desde cuándo se mide.
- Suma 1 a `(día CDMX)` solo después de que `POST /decks-meta/paste` calculó la respuesta `200`. `422`, `429`, DTO
  inválido o error ⇒ no suma. El `paste` del admin no cuenta.
- `isBotUserAgent(user-agent)` (incluye vacío) ⇒ no suma. El `User-Agent` se lee y se descarta.
- Best-effort: la respuesta no espera a la escritura. **Una sola escritura en curso por proceso** (una conexión como
  máximo): lo que llega mientras tanto se acumula en memoria por día CDMX (el de la lista, no el de la escritura) y se
  suma después de una vez. Si una escritura falla, ese lote se pierde con un `warn`, sin reintento; un reinicio pierde lo
  pendiente.
- ⛔ Sin usuario, sesión, IP, hash, cookie, texto de la lista, cartas ni hora. La respuesta del endpoint no cambia.

**Aviso de privacidad: no se toca.** Lo nuevo es un total diario que no identifica a nadie. Las otras filas solo cuentan
datos que ya se guardan, sin recoger nada nuevo ni salir de la tienda (como `d3` y `c7`). El texto de lista de deseos
declara «saber qué cartas buscar»; seguridad-lead confirma que un conteo agregado cabe sin cambiarlo. Si dijera que no, la
fila se retira; el aviso no se cambia sin sí de JC.

## 5. Celdas pequeñas y cruces
- Carta, sellado y en persona: umbral sobre **personas distintas** de la fila. `1-4` ⇒ `personas:'< 5'`, `veces:'oculta'`.
  `0` ⇒ `0`/`0`. Sin «Otros» ni supresión complementaria (no hay total publicado que sume filas).
- Mes: fila oculta en **alguna** semana que lo toca ⇒ `'oculta'` en ambas columnas (§MKT.G.10). «No medido» no oculta.
- En las dos reglas anteriores, `veces` de la fila de deseos en `small_cells` es el texto fijo de §2.
- `exact` solo en `panel` del dueño. La fila de pegar es anónima: exacta en los dos regímenes.
- Registro `marketing-populations.ts`: `c10` con cuatro poblaciones nuevas, una por fila (`WISH_ALL` distinta de `WISH`;
  la de pegar, anónima). Sin ecuación nueva ni familia:
  - `c7` «Recogida en persona» cuenta pedidos cobrados con `fulfillmentMode='vault'` por `settledAt`
    (`marketing-analytics.service.ts:1369`): otra población y otra fecha.
  - `a1`, `a5`, `f3`: pedidos cobrados; ninguno determina entregas ni avisos.
  - `d3` (altas por carta agotada): las altas totales menos sus filas visibles despejaban celdas «< 5» (USO-S1) ⇒ en
    `small_cells` las altas totales no se publican. Con solo **personas** no se despeja: publicadas son ≥ 5 (no bajan el
    tope de ninguna celda oculta) y solo dan un mínimo a la suma de cartas ocultas **y con existencias**, cuyo reparto no
    se publica. ⛔ Ninguna otra salida fuera del panel del dueño puede llevar ese total.

## 6. Regla AUTO
(a) Sin job: se calcula al leer; el contador lo dispara cada lista pegada. (b) Sin proveedor. (c) Robots se descartan solos.
(d) Crece una fila por día; cartas y sets nuevos no requieren nada.

## 7. Criterios de aceptación
1. La pantalla `c` lista `c1…c10`; `c10` trae las columnas, filas y orden de §2, y aparece igual en `aggregates` y export.
2. Pegar una lista válida con navegador normal suma 1 al día CDMX; a las 23:59 CDMX cae en ese día, no en el UTC.
3. No suman: `422`, `429`, cuerpo inválido, robot, `User-Agent` vacío, `paste` del admin.
4. Con el contador fallando o atorado, `paste` responde igual en código y cuerpo, sin esperarlo; con N listas durante una
   escritura atorada hay **una** escritura en curso, y al soltarse se suman las N a su día.
5. La tabla nueva tiene solo `day` y `count`; tras migrar existe la fila marca con `0`.
6. Periodo anterior al primer dato de una fila ⇒ «No medido»; periodo posterior sin actividad ⇒ `0`.
7. Fila de pegar: `personas` = «No se mide» siempre.
8. En `exact`, dos altas de deseos de una cuenta ⇒ `personas 1`, `veces 2`. Dos sellados del mismo correo ⇒ igual.
9. Un cliente con un pedido y un retiro entregados en persona ⇒ `personas 1`, `veces 2`. Invitado con el mismo correo que
   su cuenta ⇒ la misma persona. Un envío por paquetería entregado no cuenta.
10. Sellado y en persona con 4 personas: `small_cells` da «< 5»/`'oculta'` y `exact` da 4 y sus veces; con 5 se publican
    ambas. Deseos: `small_cells`, `aggregates` y exports nunca llevan las altas (ni semana ni mes), solo el texto de §2.
11. Una semana oculta ⇒ su mes sale `'oculta'` en esa fila, aunque el mes tenga 5 o más.
12. Ninguna respuesta, export ni log contiene correo, `userId` ni texto pegado.
13. Registro, auditor de cruces y catálogo de pruebas incluyen `c10`; las notas son las de §2.
