# §EVIDENCIA-L6 · La evidencia de una versión no mueve el precio de otra (2026-12-24; `pricing`; solo `backend/`; SIN migración)
Cierra L4-S2 (ALTO, previo). Enmienda PE-22 (`_EVIDENCIA_FALLA`) para VENTA. `PE` = `backend/src/modules/pricing/price-evidence.service.ts`.

## Modelo y causa
Una carta agrupa productos (`CardProduct.kind`): `set_base`/`other` (la normal), `promo`, `deck_exclusive`, `stamped` (liga o sello), `variant` (patrón). El mercado de la normal sale de `set_base`/`other` o de filas sin producto. `infoFor` juntaba todo lo no `variant`: la fila de un hermano pisaba la referencia de la normal.

## Reglas (`on`)
1. **Precio de la normal = solo `set_base`/`other`.** `infoFor(pairs, { sale: true })` en ancla, «conserva su precio» y candado.
2. **El ancla exige un solo PRODUCTO.** Cuentan los `set_base`/`other` de la carta que tienen ese acabado (en `CardProduct.finishes` o con fila de evidencia, cualquier veredicto). Más de uno ⇒ `severalProducts`: sin ancla, rige la referencia; nada dice que sean el mismo artículo. Conservar y candado miran todas sus filas. Sale de la lectura de productos que ya se hace.
3. **Sin evidencia propia:** precio en vivo (su referencia, con la retención del candado); ni ancla ni conserva. PE-15, PE-21 y L3 (R3) sin cambio.
4. **Cada versión conserva por SU fila.** Pieza `stamped`, `promo`, `deck_exclusive` o `variant` con `pattern` (por `cardProductId` = `tcgplayerProductId`): conserva solo si la evidencia de su producto y acabado lo pide (`sin_verificar` o sin ancla de venta); si no, o sin fila, su referencia en vivo. La de la normal no le aplica. En patrón, el acabado es el de su fila de mercado (`refFinishOf`, `common/card-version.ts:37`), no el de la pieza; sin fila de mercado, `holofoil`, como la venta (`pricing.service.ts:1414`), que ahí da `PRICE_PENDING` salvo precio a mano. Excepción `inheritsBase`: la suya **o** la de la normal; el patrón nunca hereda (`:1413`). Sin ancla propia. `promo`/`deck_exclusive` sin precio a mano siguen `PRICE_PENDING`. `variant` sin `pattern` se precia y conserva como la normal (`pricing.service.ts:1400`).
   Una `stamped` sin `inheritsBase` nunca toma la referencia de la normal (`sale-decision.service.ts:298,488,495`). Sin referencia propia ni precio a mano ⇒ `PRICE_PENDING` `no_stamped_market` (`:725`); con precio a mano, ese (`:624`).
   `frozenOwnKeys` es la única entrada de «conservar» (PE-19 intacto); un par sin `cardProductId` responde como la normal. A lo más 3 lecturas más por tanda, solo con piezas de producto; 0 en `off`/`shadow`.
5. `infoFor` sin `sale`, `infoForVariant` y `readerForCards` quedan como hoy. **Caché separada** por lado.

## COMPRA: no cambia
El hermano puede seguir anclando la compra de la normal (L4, H4): no sube un pago; se puede ofrecer de menos.

## Lo ya escrito y límites
La corrida `daily` (cron `featured-rotation`, cada 15 min, una vez al día; reintenta sola) reescribe `ListingPrice`: hasta 24 h. En `off`/`shadow` nada se conserva (L3 R6).
- L6-Q2: fila ya en 3700 con evidencia PROPIA `sin_verificar` sigue en 3700. Solo nace con `on` antes de publicar; una `daily` en `off`/`shadow` la corrige sola. Nada que pulsar.
- L6-S3 (revisar 2027-01-31; no condiciona «Activa»): con dos productos, en `alto` la normal pierde el ancla (caso medido: 106000 en vez de 1035100). Nunca el número de otro: rige su referencia (el mid si hubo corte, PE-5). Cuántas cartas: **NO MEDIBLE hoy** (sin copia ni lectura de producción).

## Aceptación (`on`; mutación = rojo; centavos MXN)
Normal publica 106000; la fila del hermano, aplicada a ella, daría 3700 o 1035100 (`alto`). 1 a 4 y 7: **(a)** normal `coherente` con fila y **(b)** normal sin fila (aquí muerden los «Rojo» de 3 y 4). 1 y 2 además en **(c)**: normal sin fila y sin el acabado en `CardProduct.finishes`; sus «Rojo» muerden solo ahí (en (a) y (b) la regla 2 ya impide el ancla).
1. Hermano `promo` barato, `listado` y `alto`: ficha, carrito, cobro y fila = 106000. Rojo: `infoFor` de venta sin filtrar `kind`.
2. Hermano caro, `alto`, `promo`, `deck_exclusive` y `stamped`: 106000, 3/3. Rojo: excluir solo `promo`.
3. Fila previa 3700, hermano `sin_verificar` o sin ancla: la `daily` deja 106000. Rojo: `frozenOwnKeys` sin filtro.
4. Hermano `sospechosa`: el candado de la normal decide igual que sin hermano (`PriceReference` idénticas). Rojo: candado sin filtro.
5. Un solo producto con el acabado `sin_respaldo` en `alto` publica su ancla, aunque haya otro `other` sin ese acabado; `sin_verificar` conserva. Rojo: contar todos los productos.
6. `set_base` coherente + `other` `sin_respaldo`: 106000, ambas políticas. Rojo: contar después de filtrar veredictos.
7. Compra: cotización y lote = los de antes; venta y compra en ambos órdenes dentro de 30 s. Rojo: filtrar la compra; caché compartida.
8. `off`/`shadow`: 0 lecturas. 1,300 pares: tantas consultas como hoy. Rojo: una por carta.
9. Staff creada por importar → barrer (escritores reales, proveedor simulado), su fila `sin_verificar`, normal sana: `daily`, ficha y cobro conservan 260300. Rojo: `aa4c6fce` da 7300.
10. Staff (sin `inheritsBase`) publicada en 260300 y normal en 106000. Luego: referencia de la Staff → la que da 7300, la de la normal → el doble, normal `sin_verificar` (referencias con `find` del spec). Tras la `daily`, ficha y cobro: Staff (`coherente` o sin fila) = 7300; normal = 106000. Rojo: conservar por (carta, acabado) deja la Staff en 260300.
11. Versión `inheritsBase` sin fila, normal `sin_verificar`: conserva. Rojo: tratarla como las demás.
12. `set_base` principal SIN fila + otro `set_base`/`other` `sin_respaldo` barato: 106000 en ambas políticas. Rojo: contar filas (`aa4c6fce` da 3700).
13. Patrón (pieza `reverse_holo`, fila de mercado `holofoil`) en 260300; normal `reverse_holo` en 106000. (i) Como 10, con el patrón: patrón 7300, normal 106000. (ii) Patrón con fila propia `sin_verificar`, su referencia → la de 7300, normal sana: conserva 260300. Ficha y cobro. Rojo: `1697c78e` da 260300 en (i) y 7300 en (ii).

**Pruebas previas (solo esto):** `price-evidence-falla` A29: el hermano `'promo'` pasa a `'other'`; ningún `it` ni `expect`. Otra roja ⇒ PARAR.

## En compuerta (SEGUNDA PASADA; lo ya medido sin cambios no se repite)
- `qa`: 9, 10, 12 y 13 por HTTP (contra `e917c7b2`); (b) de 3, 4 y 7 y (c) de 1 y 2 con sus mutaciones; suites `price-evidence-*` en ambos órdenes.
- `seguridad-lead`: repite L6-S2, también con patrón; busca otra pieza que conserve o ancle con evidencia ajena; `off`/`shadow` y consultas con piezas de producto.
- Reversa: revertir la PR; sin datos que deshacer. Sin `schema.prisma`, HTTP ni textos. AUTO: se calcula en cada lectura; productos del catálogo.

## Condición para «Activa»
Publicados EVIDENCIA-L3 (PR 215), EVIDENCIA-L4, este lote (con 9 a 13) y la corrección de L4-P1 (consolas). §REFERENCIA-HERMANA no es condición: ocurre igual con «Apagada»; es urgente aparte.

## Fuera
L6-S1 (ALTO, previo, todo modo: el candado de la normal lee referencias de `stamped`/`promo`/`deck_exclusive`): §REFERENCIA-HERMANA, rama `claude/referencia-hermana`. La compra movida por un hermano. Normal sin producto (manual, PPT) con un único `set_base` con evidencia: como hoy.
