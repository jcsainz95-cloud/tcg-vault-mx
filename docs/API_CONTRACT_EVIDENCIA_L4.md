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
8. **R7 también en la «superior»** (recibida sin oferta congelada): sin marca, `on` y corte o sospecha en lo recibido ⇒ `min(declarado congelado, cotización de hoy)`; menor ⇒ baja; sin cotización ⇒ el `422` de R7. Sin mercado congelado, esa baja guarda `languagePenalty:null` (si no, el vendedor vería «−MX$0.00», `BuylistBreakdown.tsx:68`).
9. **Versión ya escrita: no se recotiza y su tope es el guardado** (`receivedBreakdown.finalOfferCents`), también en la baja por condición que reenvía la misma. Sin guardado (no bajó) topa lo ofertado: `REVISION_NOT_LOWER` (`BS:10759,10858`).
## Aceptación (rojo con la mutación; datos con evidencia de corte)
1. `versions[]` liga (en/es) = cotizar esa versión, 30/30. Rojo: `push` con referencia cruda.
2. Patrón cortado y reverse normal no ⇒ paga su ancla; al revés ⇒ sin tope; `versions[]` = cotización. Rojo: `chosenPattern ? null : cp.id`.
3. Vitrina = cotización, 30/30, ordenada por lo pagado. Rojo: `:2431` con referencia cruda.
4. Solicitud → mesa → recibir otra versión: `versionOffers`/`versionMarkets` = cotización/ancla; pago ≤ cotización. Rojo: congelar la cruda.
5. Ilegible: ningún 60000 de bounty en `versions[]`, vitrina ni solicitud; a mano 55000 ⇒ 55000. Rojo: dejar el bounty en la fila normal o en la vitrina.
6. `off`/`shadow`: respuestas iguales a las de antes, 0 lecturas, solicitud sin marca. Rojo: lector en lote sin mirar el modo.
7. Creada en `shadow` tras publicar, recibida en `on`: congelado 11371, cotización 2711 ⇒ 2711. Creada en `on`: lleva marca y paga lo congelado. Rojo: marcar en todo modo; quitar el tope; no marcar en `on`.
8. 50 líneas o 500 bounties: tantas consultas de evidencia como con 5. Rojo: leer dentro del bucle.
9. Sin marca, `on`: normal congelada 11371, liga sin oferta al crear; hoy liga con corte cotiza 2711 ⇒ recibirla paga 2711; sin corte, 11371. Rojo: la rama «superior» retorna antes del tope. La evidencia de la liga se siembra DESPUÉS de crear (antes anclaría también la normal, PE-22); el barrido no da veredicto a ligas (H4): el caso real es un patrón.
10. Tras 9 (guardado 2711): baja por condición reenviando la liga con 5000 ⇒ `422 OVER_VERSION_CAP`, 0 escrituras; con 2000 pasa. Rojo: topar con el plan recalculado.
11. Como 9 con normal ES → liga ES sin mercado al crear ⇒ `receivedBreakdown.languagePenalty` = `null`. Rojo: pasar `frozenP` en `BS:10393`.
## Base, reversa, AUTO
Sin `schema.prisma`, cambio de forma HTTP ni textos. Reversa: revertir la PR (el código viejo ignora `@anclado`). AUTO: se calcula en cada lectura, sin job; rige al publicar y la siguiente lectura reintenta; sets y versiones salen del catálogo; R7 no necesita censo.
## Pantalla (`frontend/messages/es.json`)
Vitrina «Top Bounties», «Pagamos» (`:318,321,1475`). En la cotización, botones por carta sin título visible («Versión de {name}», `:1244`): «Normal» (`:1249`), «De liga»/«De torneo» (`:12491-12492`) o la etiqueta del servidor, «Poké Ball»/«Master Ball» (`:12612-12613`).
## Pregunta al dueño (rige el defecto)
Sin poder comprobar precios, si una carta tiene tu precio de compra a mano **y** bounty, ¿se ofrece tu precio a mano? **Sí** (EVF-S2, fuera: MX$550.00 contra MX$146.47; no pasa de la cifra que tú escribiste).
## Ratificado sobre lo construido
Una versión ya decidida no se recotiza (con 9). R7 no consulta el candado: solo puede bajar el pago. En patrón, «hoy» es el producto ganador de hoy. Sin caché de 30 s; la lectura va por tandas de 500 productos (regla 5 y criterio 8: una consulta por tanda, nunca por versión ni bounty).
En la «superior»: «declarado congelado» es lo que se iba a pagar (ofertado; fuera de ciclo, cotizado); sin monto no hay tope (nada congelado se paga solo: `skip` no se aprueba y lo pendiente lo teclea el personal); si hoy no es menor no se guarda desglose; con marca se paga lo declarado aunque hoy lo recibido cotice menos (peor caso: lo ya ofertado).
## Pruebas previas (solo esto; otra roja ⇒ PARAR)
- `buylist-es-f3`: `price_evidence_mode` entra a `DIALS` (guarda y restaura); en `beforeAll`, tras guardar, `off` + `resetCache()`. Aserciones intactas; la marca sigue en `versionMarkets`.
- `price-evidence-etapa1`, `-etapa2`, `-rondaA`, `-rondaB`, `-rondaE`: guardar el modo en `beforeAll` y restaurarlo en `afterAll` (sin fila antes ⇒ borrarla). Ningún `it` ni `expect`.

**En compuerta:** `qa`, HTTP base contra nuevo en `off` y `shadow` (cotización, lote, `versions[]`, vitrina, crear solicitud, recibir otra versión: iguales); 9 y 10; las suites tocadas en ambos órdenes. `seguridad-lead`, carga de cotización en lote y vitrina pública con 500 bounties en `on`. `qa` además: 11; 9 con patrón; en pantalla, la baja sin mercado (vista del vendedor: «Llegó como…» y montos, sin desglose ni «−MX$0.00»; mesa: monto propuesto). Producción: NO MEDIDO.
## Fuera
Recálculo con piezas congeladas (EVIDENCIA-L3); EVF-S1; freno de costo sin ancla en la falla. **Visto en código, sin ejecutar (todo modo):** el candado de revisión solo detiene la cotización (`BS:1413,2213`); solicitud, vitrina y `versions[]` no lo consultan: lote propio (`backend`, 2027-01-15, con R7).
**DT-A28** (`backend`, 2027-01-15): `price-evidence-falla` A28 cruzando la medianoche UTC; solo esos `it`, reloj fijo o fecha de antes o después; sin `src`.
