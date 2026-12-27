# §FRENO-RETENCION — una escritura fallida no suelta una retención (COR-S6)
`pricing` (dinero) ⇒ gates `qa` + `seguridad-lead`. **Sin migración, endpoints ni DTOs.** Construye solo `backend`, después de §CORREOS-RESUMEN. Sin fallos, las filas quedan **igual que hoy**. Rutas bajo `backend/src/modules/`.

## 1. Reglas
- **R1 (siempre).** Una escritura fallida nunca deja una variante con menos retención que antes del intento. Todo «cerrar el vigente + dar de alta el nuevo» de `recordArbiterDecision` (`pricing/price-review.service.ts`) va en **una sola transacción**, ⛔ no `SERIALIZABLE`.
  - Candidato nuevo: cierre condicionado y alta juntos; `count≠1` ⇒ sin alta, como hoy.
  - Referencia vieja: el cierre `evidence_resolved` se aplaza a esa misma transacción. Se conserva: sin caducidad, cadena nueva y guarda de 5 min (si la guarda corta, el cierre va solo, salvo R5).
  - Encolar y `sendStuck` van **después** de confirmar. `holdExpiry` no se toca.
- **R2 (salto nuevo, sin caso previo).** No hay retención que conservar y la transacción no lo cura: se reintenta dentro de la misma corrida y, si no entra, se avisa. Nada afirma que «sigue retenida».
- **R3 (reintento, un solo sitio).** Un método de `PriceReviewService` que usan `runPriceCandado` (`price-ingest.service.ts:1305`) y `recordWritten` (`auto-link-price-gate.service.ts:253`): aislamiento por variante como hoy; por omisión hay **un intento y ninguna espera**, como hoy; con rondas, las que fallan se repiten 2 veces (esperas de 5 s y 30 s **por ronda**, no por variante; espera inyectable) con la misma base y decisión. Si falló la lectura común (`arbiterDetailForKeys`), se repite ella. `recordHeld` no cambia: su candidato no se escribió.
  - **Piden rondas solo las corridas sin nadie esperando:** `price-ingest` sin `manual` (`ingestSet`: tanda por set y barrido completo). ⛔ No las piden `ingestSetByExternalId` (`manual`, «un set» desde el panel) ni `recordWritten` en sus tres llamadores (`card-link-confirm.service.ts:241`, `card-product-resolver.service.ts:483`, `stamped-ingest.service.ts:201`). El panel responde como hoy, con el precio ya guardado; lo que falle sale a las 8:00.
- **R4 (un vigente por variante).** La transacción de R1, también el alta sin caso previo, empieza con `pg_advisory_xact_lock(NS, hashtext(clave))` (clave = `whereKey` + eje). Sin caso previo, relee el vigente **dentro**: si ya hay uno, devuelve su id sin alta. Con previo, decide el `count` de hoy. Es el único `create` de casos. El cierre suelto por mercado asentado va fuera: un `updateMany` condicionado, que no crea vigentes.
- 💰 **R5 (una decisión vieja no suelta).** Decisión vieja = ronda **posterior a la que la leyó** (si la lectura común se repitió, lo leído ahí es nuevo y puede soltar). Con ella solo se escribe cerrar + alta. Si cerraría sin alta (mercado asentado; guarda de 5 min) o el vigente está en edad de caducar (`≥ PRICE_HOLD_MAX_DAYS`, candidato y base > 0, sin `noExpire`; no se llama a `holdExpiry`), **no escribe y cuenta como intento fallido** (acaba `held`). Decide el barrido siguiente, con datos nuevos. Tampoco toca un caso nacido después de su decisión. La pausa que falte se cumple (otra corrida puede cerrar el caso: entonces sin fila). El «sin asentarse» de 3 o 7 días que quede sin anotar **no se recupera** (edad exacta); ese día sale `held`.

## 2. Quién se entera: el resumen de las 08:00, bloque C
Agotados los intentos, `AuditLog` `action='pricing.brake_failed'`, `entityType='PriceBrake'`, `entityId`=`variantKey` (lectura común: `run:{uuid}`), `after={state, cardId, productType, gradeKey, finish, fromCents, toCents, variants?}`. `state`:
- `held`: la variante tiene caso vigente (se consulta `vigenteReviewCases`), **también si lo que lanzó fue su juicio** (fila sin `fromCents`/`toCents`).
- `unheld`: no lo tiene, o no se pudo consultar, y `decision.openCase`.
- `run`: la lectura común no salió (`variants`=cuántas), o lanzó el juicio de una variante sin `held` (`entityId`=`variantKey`, `variants:1`).
- Sin caso y sin `openCase` ⇒ sin fila.

Si la fila tampoco se puede escribir, no lanza: queda en memoria y se escribe en la siguiente corrida.

El bloque C (`spend-alerts/spend-digest-sections.ts:248`) se pinta si hay sin asentarse **o** estas filas; cada `entityId` cuenta **una** vez: `unheld` gana a `run` y `run` a `held` (la fila `run:{uuid}` de tanda no dice variantes: se suma aparte); enlaces de hoy, y con `unheld`, además `Abrir Inventario`. Una fila ilegible deja **todo** el bloque sin leer, como el A (⛔ no se salta: daría una cuenta menor sin decirlo). Texto ES / EN, tras el renglón actual:
- held: `No se pudo actualizar la revisión de {K} precios retenidos. Siguen retenidos.` / `The review of {K} held prices could not be updated. They are still held.` (1: `…de 1 precio retenido. Sigue retenido.` / `…of 1 held price could not be updated. It is still held.`)
- unheld: `No se pudieron retener {M} precios con un cambio grande; pueden estar publicados con el precio nuevo:` / `{M} prices with a big change could not be held; they may be published at the new price:` (1: `No se pudo retener 1 precio…; puede estar publicado…` / `1 price … could not be held; it may be published…`). Debajo, hasta 5 renglones con el formato del bloque A (sin base: `mercado → MX$…` / `market → …`) y `Y {m} más.` / `And {m} more.`
- run: `La revisión de cambios grandes no pudo correr para {V} precios; alguno puede estar publicado sin revisar.` / `The big-change check could not run for {V} prices; some may be published unchecked.` (1: `…para 1 precio; puede estar publicado sin revisar.` / `…for 1 price; it may be published unchecked.`)

**Errores del servidor** (los escribe `reportBrakeFailures`, con el origen delante), uno por variante: `… falló tras {n} intento(s); ` + `conserva su caso y sigue retenida` / `SIN retención: puede leerse el precio nuevo` / `no había retención que poner`; con fila `run` por juicio: `no se pudo revisar: puede estar publicado sin revisar`.

## 3. Pruebas existentes que cambian (excepción a FR-3; ningún `expect`)
`card-link-plan.spec.ts:469-473` dobla solo `recordArbiterDecision` sobre el prototipo del servicio; `lock-keys.census.spec.ts:135` suma el espacio de R4.

## 4. Criterios (cada uno con su rojo)
- **FR-1** Alta rechazada con caso `open` y con `kept` ⇒ el viejo sigue vigente con su base; la venta lee la base y la compra sigue pendiente (rojo: cierre fuera de la transacción).
- **FR-2** Lo mismo por referencia vieja (rojo: ese cierre vuelve fuera).
- **FR-3** Sin fallos: suites de freno y evidencia verdes sin cambiar ningún `expect` (a un doble se le puede añadir `$transaction` y `$executeRaw`); candidato nuevo hereda cadena, referencia vieja empieza otra (rojo: hereda).
- **FR-4** `resolve` contra barrido y dos corridas a la vez (N≥30), **con caso previo y con salto nuevo** (incluye una ronda que coincide con otra corrida) ⇒ máximo 1 vigente por variante, 0 reaperturas tras resolver a mano (rojo: alta con `count=0`; sin candado o sin releer dentro). Guarda de 5 min y `holdExpiry`: intactos.
- **FR-5** El alta falla 1 o 2 veces y luego entra ⇒ 1 caso con la base correcta, 0 filas de fallo (rojo: sin rondas).
- **FR-6** Salto nuevo que nunca entra, junto a otra variante sana en `ingestSet` ⇒ 3 intentos, fila `unheld`, error «SIN retención», la sana tiene su caso (rojo: sin fila, o dice que sigue retenida).
- **FR-7** 100 variantes con caso y toda escritura de casos rechazada ⇒ 100 vigentes, resumen con «100», 2 esperas en total (rojo: 0 avisos, o 200 esperas).
- **FR-8** `AuditLog` también rechazado ⇒ el barrido termina y la fila sale en la corrida siguiente (rojo: se pierde o lanza).
- **FR-9** Día solo con fallos ⇒ `sent`, textos ES y EN exactos, la misma variante cuenta 1; sin filas, como hoy (rojo: `empty`).
- **FR-10** Casos rechazados: confirmar el enlace de una carta y «un set» desde el panel ⇒ 0 llamadas a la espera, misma respuesta que sin fallo, filas `brake_failed`; `ingestSet` ⇒ esperas de 5 y 30 (rojo: rondas por omisión, o ninguna en `ingestSet`).
- 💰 **FR-11** (R5) Caso `open`; la corrida A decide «asentado» y su cierre falla; en la espera, B ve el mismo candidato y se quita el fallo ⇒ sigue vigente con su base, 1 fila `held` (rojo: queda `superseded`). Igual con caso en edad de caducar y liberación fallida (rojo: se suelta en la ronda). La corrida siguiente, sin fallo, sí cierra.
- **FR-12** La lectura común falla una vez y luego sale, mercado asentado ⇒ el caso se cierra en esa ronda, 0 filas (rojo: tratada como vieja por `n > 0`).
- **FR-13** Juicio que lanza, con caso y sin él, junto a una sana ⇒ fila `held` y fila `run` (texto singular), la sana recibe su freno (rojo: 0 filas).
- **FR-14** Mismo día y variante, en cualquier orden: filas `held`+`run` ⇒ solo el renglón `run`; `run`+`unheld` ⇒ solo `unheld` (rojo: salen dos renglones, o queda «Sigue retenido»).

## 5. AUTO y límites
(a) Dispara el barrido diario y el auto-enlace; sin job nuevo. (b) R3. (c) Ver límites. (d) Nada a mano.
- **Límite (FRENO-D3):** un salto nuevo que falla todos sus intentos (uno solo en las rutas sin rondas), o un proceso que muere entre escribir el precio y juzgarlo (este sin aviso), queda sin retención. Cerrarlo pide juzgar **antes** de escribir el precio (como hace el auto-enlace con lo retenido): lote aparte. Es una excepción a la cuarentena automática.
- **Límite:** con la base entera caída no sale el resumen hasta que vuelva; lo pendiente en memoria se pierde al reiniciar. Dos primeros intentos cruzados: gana la última escritura, como hoy.
- **Migración: no.** Una marca «pendiente de juzgar» tampoco se escribe si la base rechaza, y no sustituye a D3.
- **Reversa:** revertir el commit; las filas de `AuditLog` son inocuas.

## 6. Preguntas al dueño (defecto)
- ¿El resumen de las 8:00 puede llevar estos renglones? (sí).
- ¿Se hace después el lote que juzga el precio antes de guardarlo (FRENO-D3)? (sí, como lote propio).
