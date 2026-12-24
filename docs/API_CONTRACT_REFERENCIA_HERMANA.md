# §REFERENCIA-HERMANA · el precio de la normal no sale de otra versión (URGENTE, DINERO; `pricing`; antes del 2027-01-08)
L6-S1, en todo modo. Se publica solo. Sin endpoint nuevo ni esquema. «Hermana» = producto `stamped`, `promo`, `deck_exclusive` o `variant`.
## 1. La regla
**La normal** = filas `PriceReference` sin producto o de producto `set_base`/`other`. Una hermana nunca cotiza, frena ni abre caso a la normal. Excepción: carta **sin** `CardProduct` `set_base`/`other` ⇒ sus `stamped`/`promo`/`deck_exclusive` cuentan como antes.
Una sola constante (`NORMAL_CARD_REF_WHERE`, `pricing/pricing.service.ts:197`) para §2.
## 2. Lectores
Curados: L1 árbitro (`pricing.service.ts:1144`) y con él L2 (candado, vista previa, mínimo fresco, retención) y L3 (casos); L4 el freno (§3); L5 abasto; L6 estimado PSA.
COMPRA no toma la hermana. Las hermanas leen SU producto. Fuera: la evidencia (§EVIDENCIA-L4/L6).
## 3. El freno de una hermana (L4)
- Contra la última fila de SU producto y acabado; salto ≥ `price_jump_factor` ⇒ no se escribe; sin fila previa ⇒ se escribe.
- Fila sin refrescar más de 3 días (`common/robust-market.ts:23`) ⇒ se escribe. No abre ni cierra casos; veredicto por producto; cuenta en el freno por set. Rastro: `AuditLog` `pricing.sibling_hold`.
- **Producto aún sin guardar:** se juzga por el `kind` de la fuente; «carta con normal» = guardada **o en la misma corrida**; veredicto por `productId`.
- **Primer enlace (un enlace por carta y corrida):** los normales van primero, **antes del tope** `maxLinks` (la corrida automática pasa 600 menos lo ligado, `catalog-auto-link.service.ts:198`). Las ya enlazadas solo a una hermana siguen como hoy (cuántas por el tope: NO MEDIDO; deuda §HERMANA-SIN-NORMAL, `backend`, 2027-01-31).

**Límites:** mientras retiene, la hermana se vende y compra al último precio de su producto, sin aviso. El barrido escribe sin este freno (`price-ingest.service.ts:1111-1141`, previo): en lo que él precia la retención dura hasta el siguiente (≤ 12 h) y el salto se vende. Deuda §FRENO-HERMANA-BARRIDO (`backend`, 2027-01-31).
## 4. Datos ya contaminados
Migración `20270117000000_sibling_reference_cases`: solo datos, un `DO`, sin `RAISE`, idempotente.
Cierra (`superseded`, `sibling_reference`) casos `open`/`kept`, `raw`, sin producto ni sellado, de cartas con normal y fila de hermana en la llave, si la base es nula, o ninguna fila normal queda a ±10 % de la base, o (propuesto > 0) del propuesto. «Fila normal» excluye las de `resolvedPriceRefId` de casos `accepted`; **borra** esa fila (queda entera en bitácora) si sigue intacta, la carta tiene normal y está a ±10 % de una hermana y de ninguna normal. «Precio a mano» no se toca. Asientos `pricing.review.sibling_closed` y `…sibling_accept_deleted`.
- **Exactitud:** casos `FOR UPDATE` por id → `UPDATE … RETURNING` → asiento; `DELETE … RETURNING` → asiento. Nada se asienta por una lectura previa.
- **Reintento:** `SET statement_timeout = 0;` antes del `DO`, `RESET` después; antes del bloque, `set_config('lock_timeout','5s',true)`. Cierre y borrado en `BEGIN … EXCEPTION WHEN deadlock_detected OR lock_not_available`; nada más se atrapa. Filas sin espera: `FOR UPDATE … NOWAIT` en casos y, antes del `DELETE`, en filas. Todo o nada cada segundo (`pg_sleep(1)`) hasta 75 s de `clock_timestamp()` (> 70 s, `price-write-lock.ts:14`).
- **Última pasada (si se agota):** `FOR UPDATE … SKIP LOCKED`, en bloque con los mismos dos errores; aplica **por carta entera**: toma, después enumera, y la carta con alguna candidata no tomada no se toca.
- **No aborta.** Lo que quede: un `pricing.review.sibling_deferred` (`after {attempts, sqlstate}`; `attempts` = intentos todo o nada) por caso y fila. Diferidos y censo, cada uno en su bloque (mismos errores): si no puede, termina sin ese rastro. Peor caso ≈77 s; ≈95 s con `AuditLog` bloqueado (por medir).
- **Límite (lo diferido):** un caso con base de la hermana la retiene y «Aceptar» publica su cifra; una fila sin borrar cuenta como normal (normal 106000, hermana 5300 ⇒ venta o compra sobre 5300). Con cotización de la normal lo arreglan «Actualizar precios ahora» (1/1), el barrido (≤ 12 h; caducidad ≤ 3 días más) y la `daily` (≤ 24 h). Sin ella: **sin arreglo automático** ⇒ migración nueva sobre los ids diferidos (`arquitecto`).

**Ventana del servidor viejo (límite, sin guarda):** hasta el relevo (≤ 300 s, `railway.json:9`; drenado NO MEDIDO) puede reabrir un caso (lo revisa el barrido si hay pieza `listed`) o aceptarlo (queda).
**Consecuencia visible (RH-S1; medido por `qa`):** la migración no toca el precio publicado: la pieza **se sigue vendiendo a la cifra de la hermana** (3/3, pago `201`) hasta recalcularse: «Actualizar precios ahora» (3/3) o la `daily` (3/3 simulada; 05:00 de México con el dial por defecto). Toma la cotización normal o, sin ella, queda `PRICE_PENDING` (no se vende).
**Excepción (por lectura, NO MEDIDA):** evidencia «Activa» y acabado congelado ⇒ conserva la fila (§HERMANA-FILA-CONGELADA; paso 0). **Pedidos cobrados o apartados no se corrigen.**
**Compra (RH-Q4, aceptado):** cerrar un caso contaminado suelta también la retención del salto PROPIO de la normal (medido: compra MX$741.50 → MX$7,415). El paso 2 reabre el caso solo si la carta tiene pieza `listed` y el salto es del día (por lectura: `price-ingest.service.ts:1444-1527`, `pricing.service.ts:1220-1224`); si no, la cifra nueva queda.
## 5. Cuántas cartas (AUTO)
Una fila `pricing.sibling_reference.census` en «Bitácora de auditoría»: conteos de cartas, casos, filas y piezas `listed` (sin precio = cota superior); `finalPassCases`/`finalPassRows` (corregidos en la última pasada); **`deferredCases`/`deferredRows` (lo que faltó; deben ser 0)**.
AUTO: despliegue, barrido y `daily`; proveedor caído ⇒ el siguiente; dudoso ⇒ no se escribe; sets nuevos salen del `kind`.
**Detalle legible:** entran en `AUDIT_DETAIL_ACTIONS` (solo súper-admin, sin datos personales) las cinco: `pricing.sibling_reference.census`, `pricing.review.sibling_closed`, `…sibling_accept_deleted`, `…sibling_deferred`, `pricing.sibling_hold`.
**Publicación (texto para el dueño):**
0. Antes: «Configuración» → «Precios con evidencia» → «Modo» no debe decir «Activa»; si lo dice, no publiques y avísame.
1. Publica fuera de las 18:00, 23:00, 03:30 y 06:00 de México. No resuelvas «Precios por revisar» hasta acabar el paso 2.
2. Obligatorio, enseguida: «Catálogo y precios» → «Actualizar precios ahora». Hasta que termine, algunas cartas pueden venderse o comprarse a un precio equivocado. Espera «Actualización de precios completada» y unos minutos más. Si sale «Ya hay una ingesta de precios en curso…», púlsalo otra vez al terminar aquella. Si sale «Pausado por límite diario del proveedor…», no saldrá «completada», pero el recálculo corre igual; no resuelvas casos de «Carta» hasta que otra actualización salga completada.
3. «Configuración» → «Bitácora de auditoría» → «Filtrar por acción»: `pricing.sibling_reference.census` → «Ver detalle», parte «DESPUÉS». `deferredCases` y `deferredRows` deben ser 0; si no, o si dice «0 registros», avísame y no resuelvas casos de «Carta». `listedNormalPiecesWithoutPrice`: publicadas normales, de cartas con otra versión, sin cotización propia al publicar; no cuenta las que siguen a precio de otra versión (el paso 2 recalcula todas). Las «SIN MERCADO» están en «Catálogo y precios» › «Cola de precio pendiente» («Fijar precio», opcional).
4. En adelante, la tarjeta de «Carta» no dice la versión: antes de «Aceptar» o «Conservar», mira la cifra que quedaría («Aceptar publica…» o «PRECIO ACTUAL»). Si no es lógica para la carta normal, o dudas, usa «Precio a mano».
## 6. Previo y deuda
Deuda §SOLICITUD-CASO-ABIERTO (`backend`, 2027-01-31; previo): crear la solicitud de compra ignora casos abiertos aunque la cotización se apague.
## 7. Criterios
RH-1 a RH-10: en `test/integration/sibling-reference*.e2e-spec.ts`.
- RH-11 Primer enlace (`onlyUnlinked`): carta sin `CardProduct`, 3 días de historia; la corrida trae base y hermana (`variant`, `promo`, `deck_exclusive`), mismo acabado, ×20 y ÷20, dos órdenes: 0 casos, la normal con SU cifra.
- RH-12 Un rival acepta el caso sin confirmar, arranca el SQL, confirma: sin `sibling_closed`, no cuenta en `closedCases` y su fila se borra.
- RH-13 Sin ciclo: rival retiene B; con el SQL ya en pausa (`wait_event` `PgSleep`), escribe A sin esperar (`lock_timeout` 500 ms) y confirma: sin error, 2/2 cerrados con asiento; 5/5 en batería y 30/30 una vez.
- RH-14 Cartas A y B; rival retiene B todo el tiempo: 75 a 90 s sin error, A cerrado en la última pasada, B intacto con `_deferred`, `finalPassCases` 1 y `deferredCases` 1. Otro error (`check_violation`): falla sin dejar nada.
- RH-15 Súper-admin, asientos escritos por el SQL y el freno reales: el listado, sin filtro y filtrado, trae el `before`/`after` de las cinco; el censo, todas sus claves (los `0` se ven como `0`). `vault_operator` y cliente: 403; sin sesión: 401; ninguno recibe detalle. `AUDIT_DETAIL_ACTIONS` es exactamente las 15 previas más esas cinco (lista literal).
- RH-16 Sesión sin `lock_timeout`; otra tx retiene `AuditLog` (`LOCK … SHARE`): sin error en ≤ 105 s, nada escrito.
- RH-17 Conexión única, `statement_timeout` 3 s por defecto y un caso retenido: difiere sin error; después, ambos límites como antes. Una vez por `migrate deploy` (rc 0).
- RH-18 Rival retiene y retoma candidatas (casos y filas) de k = 1, 3, 5, 10 cartas, con otras libres: ≤ 90 s 4/4; las libres aplicadas, ninguna carta a medias. Soltando a los 70 s: todo, `finalPassCases` 0.
- RH-19 Reparación; la fuente trae las hermanas primero. Cartas X e Y, sin `CardProduct`, `maxLinks` 1: una queda ligada a SU normal y ninguna solo a la hermana; `maxLinks` 2: las dos normales. Con `variant`, `promo`, `deck_exclusive`.

## 8. En compuerta
- `qa` y `seguridad-lead`: aprobado con observaciones; medidas y abiertos en `docs/STATUS.md`.
- **L6-S4:** §1 quita su causa (por lectura; NO MEDIDO con L6). L6, tras unir: importar→barrer→`daily` en `on`, sin historia, hermana `sin_verificar` (`stamped`, `promo`, `deck_exclusive`), normal sana: 106000 en ficha, carrito, cobro y fila, 30/30 por clase, dos órdenes. Rojo: sin §1.
Reversa: revertir el código **sin borrar la carpeta**; lo cerrado y borrado está en la bitácora.
