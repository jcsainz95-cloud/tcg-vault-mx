# EVIDENCIA-L3 · Piezas congeladas: cambio de fórmula y precio fijo retirado (`pricing`; qa + seguridad-lead; prueba roja primero)

**Sin migración ni cambio de `schema.prisma`, contrato HTTP, pantallas o ajustes.** Solo `backend/`. `P/` = `backend/src/modules/pricing/`.
Completa PE-4/PE-6 (`API_CONTRACT_PRECIO_EVIDENCIA.md`): «conserva su último precio» = su **precio base** (`listPriceCents`, antes de IVA y comisión). Enmienda PE-17, PE-19 y A24 (`API_CONTRACT_EVIDENCIA_FALLA.md`).

## Reglas
1. **R1 Conservada:** raw sin precio fijo de venta (`hasFixedSalePrice`), con fila `priced` **de su llave vigente** (`isCurrentRow`) y **no retirada** (R7), congelada por `frozenOwnKeys` o con evidencia ilegible. **Una sola función** la decide para escritor y lector.
2. **R2 Recalcular, no saltar:** `unitPriceCents = saleDisplayCentsOf(fila, diales vigentes)`, sin leer la referencia. No cambian precio base, `fixedDisplayCents` (mínimo del freno), base, mercado, referencia, fecha ni llave. Se lee y escribe en la tx del lote, bajo su candado. En toda corrida, también reservadas (salvo el freno). Cuenta en `pricedCount`.
3. **R3** Una conservada **no** es saltada. Legible: congelada sin fila `priced`, de otra llave o retirada se escribe como cualquiera. La saltada por candado sigue sumando (D9-6).
4. **R4 Lector:** con la fórmula desactualizada, `currentRowsFor` da **solo** las conservadas, pasadas por R2 con los diales de la petición (sin escribir); las demás, en vivo. Mantiene sus filtros de freno y llave.
5. **R5** Ilegible: R2 y R4 igual; lo demás del conjunto de PE-19 no se escribe. Corrida `failed`, sin versión, freno de 60 min. **A24** cambia: con fórmula vieja, la ilegible con fila sale con su precio base y los diales vigentes.
6. **R6** `off`/`shadow`: nada congelado; rigen R7-R9.
7. **R7 Retirada:** raw `priced`, `priceBasis='override'`, `fixedDisplayCents` null y hoy sin precio fijo. No es vigente: se precia en vivo (PE-4 «sin fila») + `missing_row`; exhibido = cobrado sin esperar corrida. El pedido abierto conserva su `OrderItem`.
8. **R8 Falla cerrada:** si falla leer lo que decide «retirada», o las filas de las conservadas (R4), esas piezas no se ofrecen (`held`: ficha 404, carrito las omite, cobro 409); nunca 500, nada se escribe. La página de la carta (`GET /catalog/cards/:id`) da `200` sin ellas (nada suyo en `listings`, `units`, `versions` ni en un «desde»; `pricePending` incalculable = `false`) y el listado las omite.
9. **R9 Apartado** (`assertReservable`, freno `on`): una retirada cuenta **como sin fila** y sin caché de pieza ⇒ rigen las guardas del SKU. La misma `isRetiredRow` y la misma noción de precio fijo, leídas por su `tx`. Si ahí falla leer el precio fijo (R8 en el apartado): `409 ITEM_UNAVAILABLE` **sin** `cost_floor_held` (el freno no dio veredicto), cae la compra entera (nada se aparta ni se omite) y nunca `500`.
10. **R10 Apartar no borra la fila:** `ownerType='platform'` filtra solo `listed|in_stock`; toda `reserved` con fila entra en la corrida, también la apartada a bóveda (ya `customer`). Se trata como las demás reservadas y al soltarse vuelve con su `P` (o el de R2 si cambió la fórmula). Para el freno, su fila cuenta como de tienda (`asStorePiece`); no entra en mercado, costo ni caché de pieza.
11. **R11 Reencolar también la apartada** (enmienda §DYN.5.3; todos los modos): `enqueueVariant` y `enqueueWhere` toman las piezas `platform` **o** `reserved` con fila (`OR` unido con `AND` a su filtro; una sola constante). Una `customer` no apartada (`in_custody`…) no se encola.

## Qué lo dispara
- Fórmula = **Comisión Stripe** e **IVA** («Configuración»). «Fracción trasladada» solo lanza `dial_change`; R2 la aplica. Un despliegue, solo si cambia la fórmula, esos ajustes o su valor por defecto sin fila.

## Aceptación (`on`; mutación = rojo)
- **A31** Cambia Comisión Stripe (y aparte IVA): `formulaTick` `ran`, fila = `P` literal del mismo precio base. Rojo: contarla saltada.
- **A32** Antes del tic, `salesFor` y cobro dan ese `P`; una normal, en vivo. Rojo: lector vacío.
- **A33** «Fracción trasladada»: cambia `P`, no base ni referencia. Rojo: no escribir.
- **A34** Al mínimo del freno: mismo `P`, 0 `missing_row`. Rojo: ignorar `fixedDisplayCents`.
- **A35** Bloqueada por otra `tx` ⇒ `partial`. Rojo: no contarla.
- **A36** Ilegible + cambio: lector = R2, corrida `failed`. Rojo: error = conjunto vacío.
- **A37** `shadow` con fórmula vieja: todo en vivo. Rojo: R4 devuelve todas.
- **A38** Retirar a mano, `sellOverrideCents` y uno bajo costo (fila `held`): ficha, cobro y fila = vivo. Rojo: conservar toda fila.
- **A39** Retirar durante la falla: vivo al instante; reparada, la fila también. Rojo: R7 solo en el escritor.
- **A40** Cada lectura de R8 falla: 404/omitida/409. Rojo: sin su `catch`.
- **A41** Freno `on`, retirada sin reescribir: (a) caché `held` del precio viejo ⇒ aparta al precio vivo; (b) SKU frenado o mínimo subido tras cotizar ⇒ `cost_floor_held`. Con precio fijo vigente, como hoy; (c) falla esa lectura ⇒ `ITEM_UNAVAILABLE`. Rojo: leer la fila cruda (a y b); usar la caché (a); sin su `catch` (c).
- **A42** Congelada con fila de otra llave: la corrida escribe llave vigente = vivo. Rojo: conservar sin mirar llave.
- **A43** Con cuenta: apartar **a bóveda** una `sin_verificar` (ya `customer`), `daily` (aparte, `formulaTick` con otra comisión), soltar ⇒ ficha y cobro = `P` de R2. Hoy rojo: 48500→36400 y 37000. Rojo: `ownerType` en todo el `where`. Control: apartada para envío, también `P`.
- **A44** `writeConserved` exige en su `where` la base y el mínimo leídos; si cambiaron, 0 filas. Rojo: base 80000 con `P` 49300.
- **A45** Falla la lectura de «retirada» y esa es la única pieza de la carta: página `200` sin ella, listado sin ella. Hoy rojo: `500`. Rojo: sin `catch` en `baseVersionPending`.
- **A46** (`off` y `on`) Con cuenta: apartar a bóveda, `daily`, cambiar el `sellOverrideCents` de la variante (y, aparte, el precio de un producto sellado), correr solo lo encolado, soltar ⇒ ficha y cobro = precio nuevo. Rojo: un recolector solo con `ownerType:'platform'` (14600 en vez de 24300). Control: apartada para envío, también; una `in_custody` con fila no se encola. En DYN-B22 solo cambia el `toMatchObject` del `where` por `toEqual` del `where` completo de R11.

## AUTO, base de datos y reversa
Cron `listing-price-formula`, arranque y tras `daily`; reintento solo. Sin tablas ni listas. **BD:** solo filas de `ListingPrice`. **Reversa:** revertir el commit; vuelven los defectos.

## Antes de construir y para compuertas
- **S8** (backend, antes de R11; si no, PARAR) A46 sale rojo por sus dos caminos (variante y sellado).
- **S7** (compuerta `qa`) Existencias y costos filtran `ownerType='platform'` por sí mismos (por lectura). Medir: con una `customer` **con fila**, `statsFor`, conteos a la venta (marketing, master set y su costo) y chips dan lo mismo que sin ella.
- **qa:** checkout **con cuenta** (Stripe doble) de una retirada y de una conservada con fórmula vieja (cobrado = exhibido); con fórmula vieja, lector, catálogo y ficha hacen las mismas consultas con 1 y con 101 conservadas (el carrito no: deuda).

**NO MEDIDO:** modo de evidencia y de freno en producción. **Fuera:** liga/patrón, bounties sin evidencia, freno sin ancla, bajar un mínimo en una conservada (queda el anterior) y la etiqueta del freno en el listado del panel (solo vista). Deuda 2027-01-31: reversa de venta liquidada o `lost|damaged` recuperada (sin fila: vuelve en vivo) y L3-S-2 (quitar el precio a mano habiendo `sellOverrideCents`: sin corrida se cobra el retirado); consultas por línea del carrito.

## Pregunta al dueño (rige el valor por defecto)
1. Si cambias IVA o comisión, ¿las cartas que guardan su precio por falta de pruebas se actualizan también? **Sí**.
