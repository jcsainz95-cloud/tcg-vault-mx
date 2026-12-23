# §EVIDENCIA-L4 · La compra anuncia lo que paga (2026-12-23; `buylist`; solo `backend/`; SIN migración)
Completa PE-5/6 (`_PRECIO_EVIDENCIA` §1) y PE-16 (`_EVIDENCIA_FALLA`, su «Fuera»); R7 exceptúa «no se recalcula» (`_BUYLIST_ES` §1, §4.1). `BS` = `backend/src/modules/buylist/buylist.service.ts`.
## Inventario (hoy, con `on`)
| Lugar (`BS`) | Ancla y PE-16 |
|---|---|
| Cotización y lote `:1622,1634,1643` | sí (patrón: ancla de la reverse normal) |
| `versions[]` liga `:1689-1729` y patrón `:1735-1766`, con sus filas normales | **no** |
| Vitrina «Bounties» `:2397-2431` | **no** |
| Solicitud `:2781` (línea) · `:2784,2786` (versiones) | sí · **solo la elegida** |
| Mesa y oferta `:4612,5252` | sí |
| Recepción de otra versión `:10310-10343`; correos `:6172,10503` | heredan lo congelado |
| Personal, no paga: `inventory-versions.service.ts:158,203`, `pricing/variant-pricing.ts:193` | no (residual) |
## Reglas (`on`)
1. **Un camino.** Todo número de compra (salvo «Personal») usa la referencia de `evidenceBuyRef` (`:1047`) o su forma en lote; nadie más en `buylist` lee evidencia. Ancla primero, castigo de idioma después.
2. **Llave = la de la fila de mercado:** normal ⇒ (carta, acabado); liga/promo ⇒ (producto, acabado); patrón ⇒ (producto, `refFinish`), ya no la de la reverse normal (`:1622`): tiene precio propio.
3. Anunciado = cotizado = congelado (`versionOffers`; `versionMarkets` = referencia anclada) = pagado. La vitrina ancla antes de filtrar y ordenar.
4. **Ilegible o sin tipo de cambio**, también en versiones y vitrina: sin referencia y bounty apagado (sale de la vitrina); el precio a mano de la normal sí. `200`, `reason:'no_reference'`.
5. Lectura en lote: las consultas de evidencia no crecen por versión ni por bounty.
6. `off`/`shadow`: números como hoy, aun ilegible; 0 lecturas de `PriceEvidence`; sin la marca de R7.
7. **Congelado sin ancla, sin backfill.** `versionMarkets["@anclado"]=1` significa «congelado con ancla»: solo si el modo es `on` antes y después de calcular las líneas (con evidencia ilegible también: PE-16 no congela nada crudo). Sin marca (previa al lote, o creada en `off`/`shadow`), al recibir versión **distinta** de la declarada, con `on` y evidencia de corte o sospechosa en su llave: paga `min(congelado, cotización de hoy de esa versión)` (español: castigo congelado); sin cotización o ilegible ⇒ el `422 VERSION_PRICE_UNAVAILABLE` `no_price` actual. Lo demás se respeta.
## Aceptación (rojo con la mutación; datos con evidencia de corte)
1. `versions[]` liga (en/es) = cotizar esa versión, 30/30. Rojo: `push` con referencia cruda.
2. Patrón cortado y reverse normal no ⇒ paga su ancla; al revés ⇒ sin tope; `versions[]` = cotización. Rojo: `chosenPattern ? null : cp.id`.
3. Vitrina = cotización, 30/30, ordenada por lo pagado. Rojo: `:2431` con referencia cruda.
4. Solicitud → mesa → recibir otra versión: `versionOffers`/`versionMarkets` = cotización/ancla; pago ≤ cotización. Rojo: congelar la cruda.
5. Ilegible: ningún 60000 de bounty en `versions[]`, vitrina ni solicitud; a mano 55000 ⇒ 55000. Rojo: dejar el bounty en la fila normal o en la vitrina.
6. `off`/`shadow`: respuestas iguales a las de antes, 0 lecturas, solicitud sin marca. Rojo: lector en lote sin mirar el modo.
7. Creada en `shadow` tras publicar, recibida en `on`: congelado 11371, cotización 2711 ⇒ 2711. Creada en `on`: lleva marca y paga lo congelado. Rojo: marcar en todo modo; quitar el tope; no marcar en `on`.
8. 50 líneas o 500 bounties: tantas consultas de evidencia como con 5. Rojo: leer dentro del bucle.
## Base, reversa, AUTO
Sin `schema.prisma`, cambio de forma HTTP ni textos. Reversa: revertir la PR (el código viejo ignora `@anclado`). AUTO: se calcula en cada lectura, sin job; rige al publicar y la siguiente lectura reintenta; sets y versiones salen del catálogo; R7 no necesita censo.
## Pantalla (`frontend/messages/es.json`)
Vitrina «Top Bounties», «Pagamos» (`:318,321,1475`). En la cotización, botones por carta sin título visible («Versión de {name}», `:1244`): «Normal» (`:1249`), «De liga»/«De torneo» (`:12491-12492`) o la etiqueta del servidor, «Poké Ball»/«Master Ball» (`:12612-12613`).
## Pregunta al dueño (rige el defecto)
Sin poder comprobar precios, si una carta tiene tu precio de compra a mano **y** bounty, ¿se ofrece tu precio a mano? **Sí** (EVF-S2, fuera: MX$550.00 contra MX$146.47; no pasa de la cifra que tú escribiste).
## Supuestos a medir antes de construir (si uno falla, PARAR)
- S1 Los patrones tienen fila `PriceEvidence` con `finish = refFinish` (el código la emite, `tcgcsv-singles-bulk.provider.ts:188`; en BD NO MEDIDO).
- S2 Nada recorre las llaves de `versionMarkets` (grep: escribe `BS:2786`, lee `:10281`).
- S3 Los 30/30 de `seguridad-lead` salen rojos en la base.

No se sabe: si el modo estará activo al publicar ni cuántas solicitudes previas habrá; R7 no depende de ello.
## Fuera
Recálculo con piezas congeladas (EVIDENCIA-L3); EVF-S1; freno de costo sin ancla en la falla. **Visto en código, sin ejecutar (todo modo):** el candado de revisión solo detiene la cotización (`BS:1413,2213`); solicitud, vitrina y `versions[]` no lo consultan: lote propio.
