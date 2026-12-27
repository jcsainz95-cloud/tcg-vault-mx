# §EVIDENCIA-L5 · La falla de evidencia se ve en el panel (amplía PE-15, PE-21; QA-EF3)

**Sin migración.** qa + seguridad-lead. Fuera: piezas congeladas (L3), compra (L4), reprecio durante la falla (L2), correo.

## Contrato HTTP (nuevo; `status` y `PUT /admin/settings` no cambian)
`GET /admin/pricing/evidence/health`, solo dueño (igual que `status`; otro ⇒ 403). `200 { readFailure: null | { now: boolean, recordedAt: string | null } }`. No escribe nada.

## Reglas
1. **backend.** Modo distinto de `on`: `null`, sin leer evidencia ni bitácora. En `on`: `now` = lanza `priceEvidence.findFirst()` (todas las columnas); `recordedAt` = `createdAt` más nuevo, de las últimas 24 h, con `action='pricing.evidence_alarm'` **y** `entityId` que empieza con `unreadable:` (otras alarmas comparten la acción). Sin ninguna de las dos: `null`. Si falla la bitácora: `recordedAt: null`, nunca `500`.
2. **frontend.** Selector y «Guardar modo» salen del `QueryState` de `status`. El modo vigente y lo que decide `onSaveMode` vienen de `GET /admin/settings` (consulta `['admin-settings']`). Sin ese dato: error con reintento, nunca un modo supuesto. Informe y política siguen como hoy. Sin `priceEvidenceMode` es sin dato. El informe espera a los ajustes. Si difieren, selector y guardado siguen los ajustes; el informe es la foto de su carga.
3. Salir a `off`/`shadow` funciona sin `status`. Pasar a `on` sin `status` sigue bloqueado (`enable.countError`). El `PUT` no lee `PriceEvidence` (criterio 10).
4. **Aviso** (solo dueño, si `readFailure` no es `null`): arriba de Inicio (`AdminDashboard.tsx`), con enlace a `/admin/m10#precios-evidencia`, y en la sección bajo su título, sin enlace. Consulta al abrir y cada 5 min; clave bajo `PRICE_EVIDENCE_KEY` (guardar la refresca). Sin botón de cerrar. Si `health` falla, no se pinta.
5. Se quita solo: modo distinto de `on`, o `now=false` sin registro en 24 h.
6. **Llegada con `#precios-evidencia`**: desplazar hasta ella (`instant`, sin animación; `scroll-mt-24`) y repetir mientras la página crezca. Se suelta para siempre al primer `wheel`, `touchstart`, `pointerdown` o `keydown` desde que monta «Configuración», o a los 10 s. Sin `#`, nada se mueve.
7. **frontend.** Tras `PUT` 200 la marca queda en lo enviado, sin volver a lo anterior mientras llega la relectura, y con el foco (modo y política).
8. **frontend.** Informe o ajustes caídos: cada caja dice qué falló, en vez de «Algo salió mal», con «Reintentar».
9. **backend.** El encendido automático relee `PRICE_EVIDENCE_OWNER_SET` con el `tx` que escribe `on`; si está, revierte todo.

**Cuatro casos** (informe/ajustes): con ajustes bien, se guarda `off` o `shadow` aunque caiga el informe; con ajustes caídos no se guarda.

## Textos (`admin.m10.priceEvidence.*`)
`failure.now`:
- es: **La tienda no puede comprobar los precios ahora.** Mientras dure, las cartas sueltas sin gradear pueden quedarse sin precio de compra (salvo el tuyo a mano) y sus bounties en pausa. La venta sigue con el último precio guardado. Se reanuda sola al arreglarse; si mañana sigues viendo este aviso, avisa a sistemas. Si pones «Vigilando» o «Apagada», vuelven la compra y los bounties calculados como antes, sin revisar ventas (pagarías sin esa protección), y no se vuelve a encender sola.
- en: **The store can't check prices right now.** While this lasts, ungraded single cards may get no buy price (except your manual one) and their bounties may be paused. Sales continue at the last saved price. It resumes on its own once fixed; if you still see this notice tomorrow, tell the systems team. If you choose “Watching” or “Off”, buying and bounties come back calculated as before, without checking sales (you'd pay without that protection), and it won't turn back on by itself.

`failure.recorded`:
- es: **Hubo una falla al comprobar precios.** Registrada: {when}. La prueba de ahora sí funcionó: se reanudó sola y no tienes que cambiar el modo. Mientras duró, las cartas sueltas sin gradear pudieron quedarse sin precio de compra (salvo el tuyo a mano) y sus bounties en pausa; la venta usó el último precio guardado. Las solicitudes de venta de ese rato pueden traer cartas sin precio: pónselo al revisarlas.
- en: **There was a problem checking prices.** Recorded: {when}. The check just now worked: it resumed on its own and you don't need to change the mode. While it lasted, ungraded single cards may have had no buy price (except your manual one) and their bounties may have been paused; sales used the last saved price. Sell requests from that time may include cards without a price: set it when you review them.

`failure.link` (solo `now`): «Ver y cambiar el modo» / «View and change mode». `failure.linkView` (`recorded`): «Ver el modo» / «View mode». `loadError.report`: «No se pudo cargar el informe de precios.» / «The price report couldn't load.»
`loadError.mode`: «No se pudo cargar el modo actual.» / «The current mode couldn't load.» `disable.title` (solo en): «Leave Active?».

## Aceptación (mutación ⇒ rojo; «romper» = `PriceEvidence` ilegible)
1. Romper en `on`: `health` 200 con `now=true`. Rojo: quitar el `try` de la prueba.
2. `off`/`shadow`, roto y con registro: `null`, sin aviso. Rojo: quitar el retorno por modo.
3. Reparado con registro de hace 1 h: `now=false` con fecha; de hace 25 h, o solo una alarma de otro motivo: `null`. Rojo: quitar el filtro de 24 h o el de `unreadable:`.
4. `health` con otra `super_admin`: 403. Rojo: quitar `isOwnerAccount`.
5. Con `status` en 500 y ajustes en `on`: «Activa» marcada; elegir «Apagada», confirmar y guardar manda `priceEvidenceMode:'off'`; el aviso desaparece sin recargar. Rojo: devolver el selector al `QueryState`.
6. Ajustes `off` y `status` mockeado en `on`: marca «Apagada». Rojo: leer `s.mode`.
7. Aviso en Inicio y sección con cada variante (`recorded` enlaza con `linkView`); no dueño no lo pide. Rojo: no montar uno, quitar `isOwner` o un solo enlace.
8. Con el reloj, desaparece a los 5 min de que `health` dé `null`. Rojo: quitar `refetchInterval`.
9. Playwright es y en, 390 y 1280 px, desde el enlace de Inicio y con lo de arriba retrasado ≥ 1 s: al dejar de crecer, título «Precios con evidencia» y aviso entero en la ventana; sin scroll horizontal; «Guardar modo» pulsable; tras `wheel`, crecer no reposiciona. Rojo: un solo `scrollIntoView`, no soltar, `whitespace-nowrap` o falta una clave `en`. Simulaciones solo bajo `NEXT_PUBLIC_USE_MOCKS`.
10. **backend** (`price-evidence-health.e2e-spec.ts`): roto en `on`, el dueño hace `PUT` `off` ⇒ 200, modo `off`, `PRICE_EVIDENCE_OWNER_SET` en `true` y `health` `null`; desde `on`, igual con `shadow`. Rojo: leer `priceEvidence` al guardar el modo.
11. Relectura sin responder, guardando directo y por diálogo: marca lo enviado, con foco. Rojo: soltar el borrador antes del dato; quitar el foco.
12. Informe y ajustes en 500: dos textos distintos, es y en. Rojo: el genérico.
13. **backend** (suite del 10): columna de `PriceEvidence` renombrada ⇒ `now=true`; no dueño ⇒ `findFirst` sin llamadas. Rojo: `select:{id}`; leer antes de mirar dueño.
14. **backend**: el dueño guarda `off` justo antes de la escritura automática ⇒ queda `off`, sin `AUDIT_PROMOTED`. Rojo: quitar la relectura.
15. **frontend**: suelta la llegada (gesto o 10 s), no queda oyente. Rojo: quitar `removeEventListener`.

## AUTO y reversa
Lo disparan el panel y la señal PE-21; vale para cualquier set. Límite: el dueño lo ve al abrir el panel. Reversa: revertir el commit; no quedan datos.

## Preguntas al dueño (rige el valor por defecto)
- ¿Si la apagas durante una falla, quieres que se vuelva a encender sola al arreglarse? **No**: la enciendes tú.
- Si nunca cambiaste el modo, ¿«Vigilando» debe quedarse sin encenderse sola? **No**: se enciende, como avisa la pantalla. Para impedirlo hoy: guarda «Apagada» y después «Vigilando».

## Límites
Si además falla la bitácora, guardar da `500` y sigue «Activa» (5/5): ningún ajuste cambia sin quedar anotado; lo arregla sistemas. No se sabe desde cuándo ni cuánto duró (`recordedAt` es la primera señal de un día, no el inicio). Sus `precio_pendiente` los tasa quien revisa (PE-16).

**Re-medir textos:** `qa`, criterios 7 y 9 (k/N).
