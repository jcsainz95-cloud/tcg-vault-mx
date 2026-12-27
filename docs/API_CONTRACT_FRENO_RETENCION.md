# §FRENO-RETENCION — una escritura fallida no suelta una retención (COR-S6)
`pricing` (dinero) ⇒ gates `qa` + `seguridad-lead`. **Sin migración, endpoints ni DTOs**; solo `backend`. Sin fallos, las filas quedan **igual que hoy**. Rutas bajo `backend/src/modules/`.

## 1. Reglas
- **R1 (siempre).** Una escritura fallida nunca deja una variante con menos retención que antes del intento. Todo «cerrar el vigente + dar de alta el nuevo» de `recordArbiterDecision` (`pricing/price-review.service.ts`) va en **una sola transacción**, ⛔ no `SERIALIZABLE`.
  - Candidato nuevo: cierre condicionado y alta juntos; `count≠1` ⇒ sin alta.
  - Referencia vieja: el cierre `evidence_resolved` va en esa transacción, sin caducidad, con cadena nueva y guarda de 5 min (si corta, el cierre va solo, salvo R5).
  - Encolar y `sendStuck`, **después** de confirmar.
- **R2 (salto nuevo, sin caso previo).** Se reintenta en la misma corrida y, si no entra, se avisa. Nada afirma que «sigue retenida».
- **R3 (reintento).** Un método de `PriceReviewService` que usan `runPriceCandado` (`price-ingest.service.ts:1305`) y `recordWritten` (`auto-link-price-gate.service.ts:253`): aislamiento por variante; por omisión **un intento y ninguna espera**; con rondas, las que fallan se repiten 2 veces (5 s y 30 s **por ronda**; espera inyectable) con la misma base y decisión. Si falló la lectura común (`arbiterDetailForKeys`), se repite ella. `recordHeld` no cambia.
  - **Rondas solo sin nadie esperando:** `price-ingest` sin `manual` (`ingestSet`). ⛔ No `ingestSetByExternalId` («un set» desde el panel) ni los tres llamadores de `recordWritten`; lo que falle sale a las 8:00.
- **R4 (un vigente por variante).** La transacción de R1, también el alta sin caso previo, empieza con `pg_advisory_xact_lock(NS, hashtext(clave))` (clave = `whereKey` + eje). Sin caso previo, relee el vigente **dentro**: si ya hay uno, devuelve su id sin alta. Es el único `create` de casos. El cierre suelto por asentado va fuera del candado (no crea vigentes).
- 💰 **R5 (una decisión vieja no suelta).** Vieja = ronda **posterior a la que la leyó** (una lectura común repetida es nueva). Con ella solo se escribe cerrar + alta. Si cerraría sin alta (mercado asentado; guarda de 5 min) o el vigente está en edad de caducar (`≥ PRICE_HOLD_MAX_DAYS`, candidato y base > 0, sin `noExpire`; no se llama a `holdExpiry`), **no escribe y cuenta como intento fallido**. Decide el barrido siguiente. Tampoco toca un caso nacido después de su decisión. La pausa que falte se cumple. El «sin asentarse» de 3 o 7 días que quede sin anotar **no se recupera**.

## 2. Resumen de las 08:00, bloque C
Agotados los intentos, `AuditLog` `action='pricing.brake_failed'`, `entityType='PriceBrake'`, `entityId`=`variantKey` (lectura común: `run:{uuid}`), `after={state, cardId, productType, gradeKey, finish, fromCents, toCents, keys?, at}` (`at`: al agotar los intentos, no al escribir). `state`:
- `held`: la variante tiene caso vigente (`vigenteReviewCases`), **también si lo que lanzó fue su juicio** (fila sin `fromCents`/`toCents`).
- `unheld`: no lo tiene, o no se pudo consultar, y `decision.openCase`.
- `run`: la lectura común no salió (`keys`=sus `variantKey`, en lugar de `variants`), o lanzó el juicio de una variante sin `held` (`entityId`=`variantKey`).
- Sin caso y sin `openCase` ⇒ sin fila.

Fila que no se puede escribir: no lanza; queda en memoria para la corrida siguiente.

Bloque C (`spend-alerts/spend-digest-sections.ts`). **Ventana de estas filas:** de las 08:00 MX del día resumido a las 08:00 del siguiente, por `createdAt` y sin incluir el final; el inicio se adelanta según DECISIONES «Inicio» (lo demás del bloque, igual). **Al armar el correo** junta las variantes distintas y consulta `vigenteReviewCases`; cada una cuenta **una** vez: con caso y solo filas `held` ⇒ `held`; con caso y alguna `unheld`/`run` ⇒ `ready` **solo si el caso las cubre todas** (`unheld`: la base del caso = `fromCents` de la más antigua; `run`: el caso nació antes de su `at`); sin caso, o sin cubrir ⇒ `unheld` (`fromCents` de la más antigua, `toCents` de la más nueva), si no `run`; solo `held` y sin caso ⇒ no sale. Con `unheld` o `run`, además `Abrir Inventario`. Fila ilegible o consulta fallida ⇒ **todo** el bloque sin leer, como el A; ⛔ no se salta. Texto ES / EN, tras el renglón actual:
- held: `No se pudo actualizar la revisión de {K} precios retenidos. Siguen retenidos.` / `The review of {K} held prices could not be updated. They are still held.` (1: `…de 1 precio retenido. Sigue retenido.` / `…of 1 held price could not be updated. It is still held.`) Cierra: `No tienes que hacer nada.` / `Nothing for you to do.`
- ready: `{R} precios cuya revisión falló ya están retenidos. No tienes que hacer nada; puedes decidirlos en «Ver precios por revisar».` / `{R} prices whose check failed are now held. Nothing for you to do; you can decide them under “View prices to review”.` (1: `1 precio … ya está retenido … decidirlo…` / `1 price … is now held … decide it…`)
- unheld: `No se pudieron retener {M} precios con un cambio grande; pueden estar publicados con el precio nuevo:` / `{M} prices with a big change could not be held; they may be published at the new price:` (1: `No se pudo retener 1 precio…; puede estar publicado…` / `1 price … could not be held; it may be published…`). Luego `Qué hacer: mira cada precio de la lista. Si está bien, nada; si no: {ruta} (en Venta es antes de IVA y comisión; queda fijo hasta que lo quites). No cuentes con que se retenga solo.` / `What to do: check each price on the list. If it is right, nothing; if not: {path} (Sell is before VAT and the payment fee; it stays until you remove it). Do not count on it being held automatically.` Después, sus cartas (**Tope**), un renglón como los del bloque A (sin base: `mercado → MX$…` / `market → …`).
- `{ruta}` = `Inventario (editar) → Master Set → la carta → Precios → Venta (y Compra) → «Override» → «Guardar precios»`; `{path}` = `Inventory (edit) → Master Set → the card → Prices → Sell (and Buy) → “Override” → “Save prices”`.
- run: `No pude revisar si {V} precios cambiaron de golpe; pueden estar publicados sin revisar.` / `I could not check whether {V} prices changed sharply; they may be published unchecked.` (1: `…si 1 precio cambió de golpe; puede estar publicado…` / `…whether 1 price changed sharply; it may be published…`) Luego `Qué hacer: no todos habrán cambiado. Mira primero los de arriba: son los que más cambiaron. Si uno no te cuadra: {ruta} (en Venta es antes de IVA y comisión; queda fijo hasta que lo quites).` / `What to do: not all will have changed. Check the top ones first: they changed the most. If one looks wrong: {path} (Sell is before VAT and the payment fee; it stays until you remove it).` Después, sus cartas (**Tope**), con el renglón del bloque A: mercado anterior (misma fuente y producto, hasta 14 días) → vigente, de mayor a menor cambio **en proporción, suba o baje** (sin anterior: `mercado → MX$…`, al final).
- **Tope** (por **correo**): si `m`+`v` sumados de sus `b` bloques C (el del día y los recuperados) > 100, cada bloque lleva hasta `c` renglones (`b`=1: 100; si no, ⌊80/`b`⌋): `run` `min(v, max(⌊c/5⌋, c−m))`, `unheld` el resto; el grupo recortado lo dice antes de sus renglones y el CSV del bloque las lleva **todas** (textos: DECISIONES «Tope»).

**Errores del servidor** (`reportBrakeFailures`, con el origen delante), uno por variante: `… falló tras {n} intento(s); ` + `conserva su caso y sigue retenida` / `SIN retención: puede leerse el precio nuevo` / `no había retención que poner` / (fila `run` por juicio) `no se pudo revisar: puede estar publicado sin revisar`.

## 3. Pruebas que cambian (excepción a FR-3; ningún `expect`)
`card-link-plan.spec.ts:469-473` dobla solo `recordArbiterDecision`; `lock-keys.census.spec.ts:135` suma el espacio de R4. Las `freno-retencion*` cambian textos, `keys` y ventana (FR-15..17).

## 4. Criterios
- **FR-1** Alta rechazada con caso `open` y con `kept` ⇒ el viejo sigue vigente con su base; la venta lee la base y la compra sigue pendiente (rojo: cierre fuera de la transacción).
- **FR-2** Lo mismo por referencia vieja (rojo: ese cierre vuelve fuera).
- **FR-3** Sin fallos: suites de freno y evidencia verdes sin cambiar ningún `expect` (a un doble se le puede añadir `$transaction` y `$executeRaw`); candidato nuevo hereda cadena, referencia vieja empieza otra (rojo: hereda).
- **FR-4** `resolve` contra barrido y dos corridas a la vez (N≥30), **con caso previo y con salto nuevo** (incluye una ronda que coincide con otra corrida) ⇒ máximo 1 vigente por variante, 0 reaperturas tras resolver a mano (rojo: alta con `count=0`; sin candado o sin releer dentro). Guarda de 5 min y `holdExpiry`: intactos.
- **FR-5** El alta falla 1 o 2 veces y luego entra ⇒ 1 caso con la base correcta, 0 filas (rojo: sin rondas).
- **FR-6** Salto nuevo que nunca entra, junto a una sana en `ingestSet` ⇒ 3 intentos, fila `unheld`, error «SIN retención», la sana tiene su caso (rojo: sin fila, o dice que sigue retenida).
- **FR-7** 100 variantes con caso y toda escritura rechazada ⇒ 100 vigentes, resumen con «100», 2 esperas en total (rojo: 0 avisos, o 200 esperas).
- **FR-8** `AuditLog` también rechazado ⇒ el barrido termina y la fila sale en la corrida siguiente (rojo: se pierde o lanza).
- **FR-9** Día solo con fallos ⇒ `sent`, textos ES y EN exactos, la misma variante cuenta 1; sin filas, como hoy (rojo: `empty`).
- **FR-10** Casos rechazados: confirmar un enlace y «un set» desde el panel ⇒ 0 esperas, misma respuesta que sin fallo, filas `brake_failed`; `ingestSet` ⇒ esperas de 5 y 30 (rojo: rondas por omisión, o ninguna en `ingestSet`).
- 💰 **FR-11** (R5) Caso `open`; A decide «asentado» y su cierre falla; en la espera, B ve el mismo candidato y se quita el fallo ⇒ sigue vigente con su base, 1 fila `held` (rojo: `superseded`). Igual en edad de caducar y liberación fallida (rojo: se suelta en la ronda). La corrida siguiente sí cierra.
- **FR-12** La lectura común falla una vez y luego sale, mercado asentado ⇒ el caso se cierra en esa ronda, 0 filas (rojo: tratada como vieja por `n > 0`).
- **FR-13** Juicio que lanza, con caso y sin él, junto a una sana ⇒ fila `held` y fila `run`, la sana recibe su freno (rojo: 0 filas).
- **FR-14** Variante **sin caso al enviar**, filas en cualquier orden: `held`+`run` ⇒ solo `run`; `run`+`unheld` ⇒ solo `unheld`; solo `held` ⇒ nada (rojo: dos renglones, o «Sigue retenido»).
- **FR-15** (Q11) 7 `unheld` + tanda `run` de 8 ⇒ las 15 cartas nombradas, cada grupo con su «Qué hacer» ES/EN exacto, los dos con el aviso de IVA, comisión y precio fijo (rojo: `run` sin él), y `Abrir Inventario` En `run`, una baja a la décima parte sale antes que un alza del doble (rojo: «Y 2 más», sin nombres o precios, o la baja al final).
- **FR-16** (Q12) `unheld` y caso abierto antes de enviar ⇒ solo `ready` (rojo: «puede estar publicado»). Fallo a las 06:00 MX del día D ⇒ sale a las 08:00 de D y no el D+1 (rojo: 26 h después, o dos veces). 100→300 sin retener y 300→900 retenido ⇒ sigue `unheld`; `run` con caso posterior, igual (rojo: `ready`).
- **FR-17** (Q13) Lectura caída 2 veces, 3 variantes, 1 con caso ⇒ `run` 2 y `ready` 1 (rojo: 6).
- **FR-18** 7 `unheld` + `run` de 3000 ⇒ 100 renglones (7+93), aviso, CSV de 3007, HTML < 90 000 bytes; 100 en total ⇒ sin CSV (rojo: > 102 000, o recorte sin aviso o sin CSV). Día + 7 recuperados, cada uno 7+3000 ⇒ 10 por bloque, 8 CSV, HTML < 102 000 con rótulos ≤ 86 B (rojo: 100 por bloque).
- **FR-19** `run()` sin `day` a las 07:00 y fila a las 07:30 ⇒ sale **una** vez, quede D−1 `sent`, `empty`, `failed` o con C sin leer; sin fila de D−1, las suyas salen en D (rojo: ninguna o dos).

## 5. AUTO y límites
(a) Barrido diario y auto-enlace; sin job nuevo. (b) R3. (c) Ver límites. (d) Nada a mano, salvo D3.
- **Límite (FRENO-D3):** un salto nuevo que falla todos sus intentos (uno solo sin rondas), o un proceso que muere entre escribir el precio y juzgarlo (este sin aviso), queda sin retención. Cerrarlo pide juzgar **antes** de escribir el precio: lote aparte. Es una excepción a la cuarentena automática (`PROJECT.md` §3): el dueño revisa a mano las cartas que liste el correo.
- **Límite:** con la base caída no sale el resumen hasta que vuelva; lo pendiente en memoria se pierde al reiniciar. Dos primeros intentos cruzados: gana la última escritura.
- **Sin marca «pendiente de juzgar»:** tampoco se escribe si la base rechaza.
- **Reversa:** revertir el commit (las filas de `AuditLog`, inocuas).

## 6. Preguntas al dueño (defecto)
- ¿El resumen de las 8:00 puede llevar estos renglones? (sí).
- ¿Aceptas revisarlas a mano hasta el lote que juzga el precio antes de guardarlo (FRENO-D3)? (sí; D3 como lote propio).
