# §EVIDENCIA-L4 · La compra anuncia lo que paga (2026-12-23; `buylist`; solo `backend/`; SIN migración)
Completa PE-5/6 (`_PRECIO_EVIDENCIA` §1) y PE-16 (`_EVIDENCIA_FALLA`, su «Fuera»); R7 exceptúa «no se recalcula» (`_BUYLIST_ES` §1, §4.1). `BS` = `backend/src/modules/buylist/buylist.service.ts`.
## Alcance
Cotizar/lote, `versions[]`, vitrina, solicitud, mesa, oferta y recepción; los correos heredan lo congelado. «Personal» queda fuera: el servidor no paga con ello (`inventory-versions.service.ts:158,203`, `pricing/variant-pricing.ts:193`); límite L4-P1.
## Reglas (`on`)
1. **Un camino.** Todo número de compra (salvo «Personal») usa la referencia de `evidenceBuyRef` (`:1047`) o su forma en lote; nadie más en `buylist` lee evidencia. Ancla primero, castigo de idioma después.
2. **Llave = la de la fila de mercado:** normal ⇒ (carta, acabado); liga/promo ⇒ (producto, acabado); patrón ⇒ (producto, `refFinish`), ya no la de la reverse normal (`:1622`): tiene precio propio.
3. Anunciado = cotizado = congelado (`versionOffers`; `versionMarkets` = referencia anclada) = pagado. La vitrina ancla antes de filtrar y ordenar.
4. **Ilegible o sin tipo de cambio**, también en versiones y vitrina: sin referencia y bounty apagado (sale de la vitrina); el precio a mano de la normal sí. `200`, `reason:'no_reference'`.
4b. **Sin ancla (L4-S1).** Evidencia legible (corte o `sospechosa`) con `buyAnchorUsdCents` null ⇒ referencia `null` y **bounty en pausa** en las cuatro superficies: ni entero ni topado con el mercado sin respaldo (PE-6). El precio a mano sí. No pone `evidenceUnpriceable` (la cola, como hoy sin bounty). La normal funde las filas de la carta (PE-22): basta una. Enmienda PE-16 «Legible: sin cambio»; `HECHOS.md:29` (sin mercado ⇒ bounty completo) sigue sin evidencia y en `off`/`shadow`.
5. Lectura en lote: las consultas de evidencia no crecen por versión ni por bounty.
6. `off`/`shadow`: números como hoy (salvo 9), aun ilegible; 0 lecturas de `PriceEvidence`; sin la marca de R7.
7. **Congelado sin ancla, sin backfill.** `versionMarkets["@anclado"]=1` significa «congelado con ancla»: solo si la lectura **usada** para las líneas fue en `on` (lo dice el lector, no `mode()`, L4-S4; lectura fallida ⇒ con marca: PE-16 no congela nada crudo). Sin marca (previa al lote, o creada en `off`/`shadow`), al recibir versión **distinta** de la declarada, con `on` y evidencia de corte o sospechosa en su llave: paga `min(congelado, cotización de hoy de esa versión)` (español: castigo congelado); sin cotización o ilegible ⇒ el `422 VERSION_PRICE_UNAVAILABLE` `no_price` actual. Lo demás se respeta.
8. **R7 también en la «superior»** (recibida sin oferta congelada): sin marca, `on` y corte o sospecha en lo recibido ⇒ `min(declarado congelado, cotización de hoy)`; menor ⇒ baja; sin cotización ⇒ el `422` de R7. Sin mercado congelado, esa baja guarda `languagePenalty:null` (si no, el vendedor vería «−MX$0.00», `BuylistBreakdown.tsx:68`).
9. **Versión ya escrita: no se recotiza y su tope es el guardado** (`receivedBreakdown.finalOfferCents`), también en la baja por condición que reenvía la misma. Sin guardado (no bajó) topa lo ofertado: `REVISION_NOT_LOWER` (`BS:10759,10858`). **En todo modo** (L4-Q3, `BS:10844-10846`): solo acota la baja, nunca se paga más que sin ella. Frente a antes, el máximo tecleable solo cambia si lo guardado difiere del recálculo (filas pre-F3 con curva o dial movidos).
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
10. Tras 9 (G = lo guardado): baja por condición reenviando la liga con G+2000 ⇒ `422 OVER_VERSION_CAP`, 0 escrituras; con G−1000 pasa. Rojo: topar con el plan recalculado.
11. Como 9 con normal ES → liga ES sin mercado al crear ⇒ `receivedBreakdown.languagePenalty` = `null`. Rojo: pasar `frozenP` en `BS:10393`.
12. `on`, mercado 74160, bounty 50000000, **fila** de corte con `buyAnchorUsdCents` null: cotizar la normal y `versions[]` desde la liga ⇒ `null` (`no_reference`); vitrina sin la carta; solicitud sin 50000000 ni 74160; liga declarada (con ancla) y llega normal ⇒ `422 VERSION_PRICE_UNAVAILABLE` `no_price`, 0 escrituras. A mano 55000 ⇒ 55000 (vitrina, sin ella). `off`/`shadow` ⇒ 74160. Igual con `sospechosa`. Rojo: en `BS:1070`, no apagar el bounty (50000000) o dejar la referencia cruda (74160).
13. `on` y `readerForCards` devuelve `null` en esa petición (modo cambiado a mitad) ⇒ solicitud sin `@anclado`. Rojo: marcar según `mode()`.
14. Tras 9, pasar a `off`: reenviar la liga con G+2000 ⇒ `422 OVER_VERSION_CAP` (tope G), 0 escrituras. Rojo: tope guardado solo en `on`.
## Base, reversa, AUTO
Sin `schema.prisma`, cambio de forma HTTP ni textos. Reversa: revertir la PR (el código viejo ignora `@anclado`). AUTO: se calcula en cada lectura, sin job; rige al publicar y la siguiente lectura reintenta; sets y versiones salen del catálogo; R7 no necesita censo.
## Preguntas al dueño (rige el defecto)
1. Sin poder comprobar precios (o sin ancla, 4b), si una carta tiene tu precio de compra a mano **y** bounty, ¿se ofrece tu precio a mano? **Sí** (EVF-S2: MX$550.00 contra MX$146.47; no pasa de la cifra que tú escribiste).
2. Si el mercado de una carta no tiene respaldo, ¿su bounty se pausa hasta que haya señal (vuelve solo)? **Sí** (4b). Costo: recibir una versión sin precio da `422` y la mesa aún no puede pagarla (L4-Q4: se corrige en §MESA-VERSION, lote §CONSOLAS-ANCLA, antes de «Activa»); cuántas, NO MEDIDO.
## Ratificado sobre lo construido
Una versión ya decidida no se recotiza (con 9). R7 no consulta el candado: solo puede bajar el pago. En patrón, «hoy» es el producto ganador de hoy. Sin caché de 30 s; la lectura va por tandas de 500 productos (regla 5 y criterio 8: una consulta por tanda, nunca por versión ni bounty).
En la «superior»: «declarado congelado» es lo que se iba a pagar (ofertado; fuera de ciclo, cotizado); sin monto no hay tope (nada congelado se paga solo: `skip` no se aprueba y lo pendiente lo teclea el personal); si hoy no es menor no se guarda desglose; con marca se paga lo declarado aunque hoy lo recibido cotice menos (peor caso: lo ya ofertado).
## Pruebas previas (solo esto; otra roja ⇒ PARAR)
- `buylist-es-f3`: `price_evidence_mode` entra a `DIALS` (guarda y restaura); en `beforeAll`, tras guardar, `off` + `resetCache()`. Aserciones intactas; la marca sigue en `versionMarkets`.
- `price-evidence-etapa1`, `-etapa2`, `-rondaA`, `-rondaB`, `-rondaE`: guardar el modo en `beforeAll` y restaurarlo en `afterAll` (sin fila antes ⇒ borrarla). Ningún `it` ni `expect`.
- `price-evidence-falla`, solo el `it` «A23 con evidencia legible nada cambia…» (`:280-284`): su título y `toBe(60_000)` → `toBeNull()`. Única hallada por `grep` que afirma lo contrario de 4b.

**En compuerta (2.ª pasada):** `qa`: 12 a 14, suites tocadas en ambos órdenes y qué deja hacer la mesa tras el `422` de 12. `seguridad-lead`: L4-S1, L4-S4 y otra superficie que pague bounty sin ancla. Lo ya medido que no cambia no se repite. Producción: NO MEDIDO.
## Fuera
Recálculo con piezas congeladas (EVIDENCIA-L3); EVF-S1; freno de costo sin ancla en la falla. **Visto en código, sin ejecutar (todo modo):** el candado de revisión solo detiene la cotización (`BS:1413,2213`); solicitud, vitrina y `versions[]` no lo consultan: lote propio (`backend`, 2027-01-15, con R7).
**Deuda** (`backend`, 2027-01-31): L4-S3 (previo; CAS en `reviseItemPrice` y prueba de cruce); L4-S6 (solo `on`, no paga de más; una caché anunciaría distinto de lo cotizado, contra 3); L4-Q1 (`infoForVariant`/`infoForProduct`: solo pruebas). L4-Q2: entra en §NETO-VENDEDOR (antes 2027-01-08).
**L4-P1** (`backend`+`frontend`, 2027-01-31 y antes de «Activa»): en `on` las consolas usan mercado crudo; un bounty en pausa sale «activa» y el alta «Comprar» prellena ese monto (`QuickAdd.tsx:170`, editable). Anclar o mostrar la pausa.
**Condición para «Activa»:** L4-S2 (venta, PE-22; lote §EVIDENCIA-L6).
**DT-A28** (`backend`, 2027-01-15): `price-evidence-falla` A28 cruzando la medianoche UTC; solo esos `it`, reloj fijo o fecha de antes o después; sin `src`.
