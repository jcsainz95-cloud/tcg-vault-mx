# §EVIDENCIA-L6 · La evidencia de una versión no mueve el precio de otra (2026-12-24; `pricing`; solo `backend/`; SIN migración)
Cierra L4-S2 (ALTO, previo). Enmienda PE-22 (`_EVIDENCIA_FALLA`) para VENTA. `PE` = `backend/src/modules/pricing/price-evidence.service.ts`, `P/` = su carpeta.

## Modelo y causa
Una carta agrupa productos (`CardProduct.kind`): `set_base`/`other` (la normal), `promo`, `deck_exclusive`, `stamped` (liga), `variant` (patrón). El mercado de la normal sale solo de `set_base`/`other` o de filas sin producto (`BASE_CARD_REF_WHERE`, `P/pricing.service.ts:181`); los demás tienen precio propio. `infoFor` (`PE:1004`) junta todo lo no `variant` y descarta antes las filas coherentes (`PE:1014`): la única fila de un hermano gana (`PE:1020`) y pisa la referencia de la normal (`P/sale-decision.service.ts:252-259`; `alto` pone el ancla aunque suba).

## Reglas (`on`)
1. **Lado de venta = solo `set_base`/`other`.** `infoFor(pairs, { sale: true })` en sus tres consumidores de tienda: ancla (`applyEvidenceSellAnchor`), «conserva su precio» (`frozenOwnKeys`) y candado (`P/price-ingest.service.ts:1322`).
2. **El ancla exige un solo producto.** Si más de un `set_base`/`other` de la carta tiene fila de ese acabado (cualquier veredicto, coherente incluido; `severalProducts`), no hay ancla: rige la referencia. Dudoso ⇒ nunca un número de otro. Conservar y candado miran todas esas filas, como PE-22.
3. **Sin evidencia propia:** precio en vivo (su referencia, con la retención del candado); ni ancla ni conserva. PE-15, PE-21 y L3 (R3) sin cambio.
4. `infoFor` sin el parámetro, `infoForVariant` y `readerForCards` quedan como hoy. **Caché separada** por lado.

## Versiones no normales en venta (límite ratificado; no condiciona «Activa»)
«Conservar» va por (carta, acabado): su fila propia ya no decide; sí la de la normal.
- `promo`/`deck_exclusive` (el barrido sí les da fila): sin precio a mano no se venden (`PRICE_PENDING`, `P/sale-decision.service.ts:634`). Sin efecto.
- `stamped`: ningún escritor les da fila. El único es `applyToRows` (`P/price-ingest.service.ts:1102`), sobre el grupo del set; la liga vive en otros grupos (H4). La medición 106000→208900 exige una fila sembrada a mano. Por lectura; filas en producción NO MEDIDO.
- `variant`: tiene fila, pero PE-22 ya la excluía: sin cambio. Deuda (`backend`, 2027-01-15): con `sin_verificar` propia no conserva; sigue su referencia (el mid, PE-5), no el market descartado.

## COMPRA: no cambia
El hermano puede seguir anclando la compra de la normal (L4, H4). El código de compra no se toca: no puede subir un pago. Costo: se puede ofrecer de menos.

## Lo ya escrito
`PriceReference` no guarda el ancla. `ListingPrice` sí: la corrida `daily` (cron `featured-rotation`, cada 15 min, una vez al día; reintenta sola) la reescribe. Publicar no recalcula al instante: hasta 24 h.
- En `off` nada se conserva (L3 R6): tras un `daily` en `off` no queda precio movido por un hermano.
- Si estuvo en `on` al publicar: una fila contaminada cuya normal esté `sin_verificar` o sin ancla se conserva hasta que su propia evidencia se resuelva. Sin reparación aparte: publicar antes de «Activa».
- Cuántas cartas: **NO MEDIDO** (sin lectura de evidencia de producción). `backend` cuenta en un clon las de regla 1 y regla 2.

## Aceptación (`on`; mutación = rojo; importes en centavos MXN)
Montaje: la normal publica 106000; la fila del hermano, aplicada a ella, daría 3700 (barato) o 1035100 (caro, `alto`). 1 y 2 se prueban en dos variantes:
- **(a) normal `coherente` CON fila** = el caso de L4-S2 (el barrido da fila a la normal; la lectura vieja la descartaba). Reglas 1 y 2 lo cierran cada una: rojo solo quitando ambas (código base).
- **(b) normal SIN fila propia:** solo la protege la regla 1; aquí muerden los «Rojo» de 1 y 2.

1. Hermano `promo` barato, `listado` y `alto`: ficha, carrito, cobro y fila = 106000. Rojo (b): `infoFor` de venta sin filtrar por `kind`.
2. Hermano caro, `alto`, con `promo`, `deck_exclusive` y `stamped` (fila sembrada): 106000, 3/3. Rojo (b): excluir solo `promo`.
3. Fila previa 3700, hermano `sin_verificar` o sin ancla de venta: el `daily` la deja en 106000, sin botón. Rojo: `frozenOwnKeys` sin filtro.
4. Hermano `sospechosa`: el candado de la normal decide igual que sin hermano (casos y `PriceReference` idénticos). Rojo: `:1322` sin filtro.
5. Evidencia propia intacta: un solo `set_base` `sin_respaldo` en `alto` publica su ancla; `sin_verificar` conserva. Rojo: no anclar nunca.
6. `set_base` coherente + `other` `sin_respaldo`: 106000 en ambas políticas. Rojo: contar productos después de filtrar veredictos.
7. Compra: cotización y lote de la normal con hermano = los de antes; venta y compra en ambos órdenes dentro de 30 s. Rojo: filtrar la compra; caché compartida.
8. `off`/`shadow`: 0 lecturas. 1,300 pares: tantas consultas como hoy. Rojo: una consulta por carta.

**Pruebas previas (solo esto):** `price-evidence-falla` A29 (`:822`, `:831`): el hermano `'promo'` pasa a `'other'` (tipo y valor); ningún `it` ni `expect`. `price-evidence-infofor` no se toca. Otra roja ⇒ PARAR.

## En compuerta, reversa, base
- `qa`: 1-3 por HTTP, base contra nuevo (1 y 2 en (a) y (b): base 3700 y 1035100, nuevo 106000); `off`/`shadow` iguales; suites `price-evidence-*` en ambos órdenes.
- `seguridad-lead`: repite L4-S2; busca otro camino de un hermano a la venta y otro escritor que dé fila a `stamped` (si lo hay, vuelve a `arquitecto`); consultas y latencia de catálogo en `on`.
- Reversa: revertir la PR; vuelve el defecto, sin datos que deshacer. Sin `schema.prisma`, HTTP ni textos. AUTO: se calcula en cada lectura; sets y productos salen del catálogo.

## Fuera
Patrón y liga siguen conservando precio cuando la normal lo hace (conservan el suyo, no toman otro número). La compra movida por un hermano. Precio de la normal sin producto (manual, PPT) con evidencia de un único `set_base`: como hoy.
