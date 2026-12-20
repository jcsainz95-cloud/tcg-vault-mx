# API_CONTRACT_SEGURO_DINAMICO.md — §SEGURO-DIN (NORMATIVO, DINERO + TERCERO)
> HECHOS 2026-12-20: «en la parte del seguro hay que hacerlos dinámicos ahora están fijo y por un pedido de 2.5k me cotizas el de 10 elevando las guías». Precisa HECHOS 2026-10-04 («pagar el que aplique»). **Sustituye** `docs/archive/API_CONTRACT.md` §M4-SHIP.19.19.5 (escalones). Gates: qa + seguridad-lead (módulos shipments, shipping-quote, settings).
> Lo que NO cambia: §ENV3 (costo real de la guía con seguro + MX$20; gratis ≥ MX$4,000; mostrado = cobrado, congelado; guía más cara ⇒ AG-26), dinero en centavos, «siempre asegurado», `package_protected:true` siempre.

## 0. Entrega en dos lotes (orquestador), cada uno con qa + seguridad-lead
- **L1** = SD-1..SD-15 y SD-19..SD-24: regla D, costo de la cotización viva, respaldo, ajustes, reversión y bloque del admin con la curva en solo lectura. `shipping_insurance_curve_auto` existe con su valor por defecto = la semilla medida de §3 (backend la copia de ahí, no de memoria; nadie captura nada a mano).
- **L2** = SD-16..SD-18 + «Medir ahora»: job diario, cuarentena y aviso de curva vieja. L2 es **obligatorio** (regla AUTO), no opcional; solo va después de L1.

## 1. Regla (un cuerpo puro, `insuranceDeclaredFor`)
Entradas: `valueCents` (valor a asegurar de la caja), `step`, `floor`, `cap` (ajustes §3).
- `D = max(floor, ceil(valueCents / step) × step)` ⇒ **valor declarado**. Siempre `D ≥ valueCents` (⛔ nunca se recorta ni se redondea hacia abajo).
- `D > cap` ⇒ **sin cobertura**: guía ⇒ `409 SHIPPING_PROVIDER_NOT_CONFIGURED {missing:['insurance_tier'], insuredValueCents, maxCoverageCents: cap}` con cero llamadas al proveedor (igual que hoy); checkout ⇒ estimado proporcional sobre la última ancla (igual que hoy, nunca 0). El marketplace decidirá otra cosa después (HECHOS §MARKETPLACE-PROV): aquí solo no se empeora.
- **Valor a asegurar** (sin cambio): directo = Σ precio de las líneas `picked`/del carrito; retiro de bóveda = Σ `marketValueOf` (sin mercado, lo pagado); guía de entrada del buylist = `offerGrossCents`; accesorios suman su valor.
- **Por caja:** `valueCents = ceil(total / cajas)`; `D` por caja; costo del seguro = cajas × costo(D). Sobre = una caja. El piso aplica por caja.
- **Qué viaja:** cotización **y** compra mandan `package_protected:true` y `declared_value = D/100`; ⛔ nunca `false`, ⛔ nunca omitido.

## 2. Costo (de dónde sale el número)
1. **Cotización viva:** el seguro de la tarifa elegida (`protection_value_total`) **si el eco coincide** (`packages[].declared_value == D` y protegido). `insuranceSource:'quote'`.
2. **Respaldo** (eco ausente o distinto, proveedor sin seguro, modo `tiers`): ancla = curva automática ∪ tabla manual (la tabla gana en la misma cobertura); costo del **menor ancla con cobertura ≥ D** (por arriba, nunca por debajo); sobre la última ancla, proporcional sobre ella (nunca 0). `insuranceSource:'tier_table'`.
3. Una cotización reutilizada por el proveedor que ignora el cambio de seguro (SKYDROPX_API_PROD_RESULTADOS §4.1) se detecta por el eco ⇒ regla 2 + `warn insurance_echo_mismatch`. Nunca se confía en la reutilización.
4. Tras comprar, si la respuesta trae la protección, manda ella; la diferencia se loguea `warn insurance_purchase_drift` (sin cambio); guía más cara que lo cobrado ⇒ AG-26.

## 3. Ajustes (`super_admin`, auditados; solo aditivos, sin migración Prisma)
| Clave | Valor | Defecto |
|---|---|---|
| `shipping_insurance_mode` | `'dynamic'` \| `'tiers'` | `'dynamic'` |
| `shipping_insurance_step_cents` | entero múltiplo de 100, 10,000..100,000 | 50,000 |
| `shipping_insurance_floor_cents` | entero ≥ 100 | 50,000 (MX$500, el menor valor medido) |
| `shipping_insurance_cap_cents` | entero ≥ floor | 1,000,000 |
| `shipping_insurance_curve_auto` | `{coverageCents,costCents,measuredAt}[]` 1..40, solo lo escribe el job (lectura para el admin); en `PUT /admin/settings`: IGUAL a la vigente (mismos puntos, orden por `coverageCents` irrelevante, los 3 campos) ⇒ se ignora sin escribir ni auditar; DISTINTA ⇒ 422 (si el job la cambió entre el GET y el PUT, un 422 y se recarga) | semilla L1 (abajo) |
**Semilla L1** de `curve_auto` (`measuredAt` 2026-12-20; solo puntos MEDIDOS de la rejilla; `coverageCents → costCents`): 50,000→500 · 100,000→1,000 · 200,000→2,000 · 250,000→2,500 · 300,000→3,000 · 350,000→3,500 · 400,000→4,000 · 450,000→4,500 · 500,000→5,000 · 550,000→12,500 · 600,000→13,000 · 650,000→13,500 · 700,000→14,000 · 750,000→14,500 · 800,000→15,000 · 850,000→15,500 · 900,000→16,000 · 950,000→16,500 · 1,000,000→17,000. El 150,000 no está medido: el respaldo «por arriba» lo cubre con el ancla de 200,000 hasta que L2 lo mida.
`shipping_insurance_tiers` (1..20 filas) queda como respaldo y modo `tiers`; sin cambio de forma. **Al desplegar:** el modo por defecto es `dynamic`, así que aplica desde el despliegue a toda cotización nueva; los pedidos ya cobrados conservan su snapshot (SD-7). Modo `tiers` = comportamiento de hoy, exacto (**reversión**: un ajuste, sin despliegue). Esquema: `ShipmentQuote.declaredValueCents` ya guarda `D`; el snapshot JSON del pedido gana `declaredPerBoxCents` e `insuranceSource` (aditivo; sin ellos se lee como hoy).

## 4. Automático (regla AUTO)
- **Disparo:** job diario `insurance-curve-refresh` (04:00 MX) cotiza (sin comprar) la rejilla `floor..cap` cada `step` en una ruta fija y escribe `curve_auto`. Además, cada cotización viva con eco válido añade el punto observado en memoria de lectura (sin escribir ajustes).
- **Reintento:** fallo de proveedor ⇒ 3 reintentos con espera creciente (5/15/45 min) y luego se queda la curva anterior hasta el día siguiente. Pasa por el limitador global (baja prioridad).
- **Dato dudoso ⇒ cuarentena automática:** un punto se rechaza (y se conserva el anterior) si baja respecto del punto previo, o difiere > 30 % del valor guardado, o falta el eco; `warn insurance_curve_quarantine`. Sin lista de pendientes.
- **Crecimiento:** la rejilla se deriva de `floor/step/cap`; ningún escalón se captura a mano. Curva con > 14 días ⇒ aviso rojo en el admin y el respaldo sigue siendo el conservador de §2.2.
- Botón «Medir ahora» en el admin = atajo opcional; nunca el único camino.

## 5. Casos
- **Caché del checkout:** la clave incluye `D` por caja; cambiar el valor del carrito a otro `D` ⇒ cotización nueva; el mismo `D` reutiliza dentro de su TTL.
- **Cotización de guía reutilizable:** por (paquete, `D`, versión de dirección) como hoy. Si el valor asegurado cambia pero `D` no, se reutiliza; si cambia `D`, cotización nueva.
- **Deriva checkout ↔ guía:** el valor de la guía solo puede ser ≤ el del carrito (las líneas no entregadas salen); `D` menor ⇒ guía más barata ⇒ sin acción. Si fuera mayor (p. ej. accesorios) y la guía cuesta más ⇒ AG-26.
- **Envío gratis (≥ MX$4,000):** el cliente paga 0; el costo de la guía con seguro dinámico es de la tienda; el umbral no cambia.
- **Retiros de bóveda:** mismo cálculo; el cobro al cliente (tarifa fija / §ENV3) no cambia. **Guías de entrada del buylist:** mismo cálculo con `offerGrossCents`; el costo se descuenta del pago como hoy.
- **Proveedor no contesta:** checkout ⇒ tabla de transporte + seguro por respaldo (§2.2); guía ⇒ el error vigente de §19.19.4 (sin inventar precio). El seguro no añade modos de fallo nuevos.
- **Valor sobre el tope:** §1 (409/estimado como hoy).

## 6. Criterios de aceptación
- **SD-1** `D = max(floor, ceil(v/step)×step)`; tabla de casos en pruebas: 30,000→50,000 · 80,000→100,000 · 240,000→250,000 · 250,000→250,000 · 260,000→300,000 · 1,000,000→1,000,000 · 1,000,001→409.
- **SD-2** `D ≥ valueCents` siempre (propiedad probada con valores aleatorios); ningún camino manda `package_protected` falso u omitido.
- **SD-3** Pedido de MX$2,500.01–MX$10,000 deja de pagar MX$170 fijos: paga el costo de su `D`; uno de MX$500 asegura MX$500 y paga MX$5.
- **SD-4** Costo = `protection_value_total` de la tarifa elegida si el eco coincide; si no, respaldo por arriba (`tier_table`).
- **SD-5** Eco distinto ⇒ `warn insurance_echo_mismatch`, nunca se usa su seguro.
- **SD-6** Dos cajas: `D` por caja con `ceil(total/2)`; costo = 2 × costo(D); sobre = 1 caja.
- **SD-7** Snapshot del pedido congela `D`, costo y fuente; no se recalcula (mostrado = cobrado).
- **SD-8** Guía más cara que lo cobrado ⇒ AG-26 sin cambio.
- **SD-9** Gratis ≥ MX$4,000: cliente 0, costo de la guía en P&L de la tienda con el seguro dinámico.
- **SD-10** Retiro de bóveda: valor = Σ `marketValueOf`; cliente paga como hoy.
- **SD-11** Guía de entrada: valor = `offerGrossCents`; costo descontado del pago como hoy.
- **SD-12** `D > cap` ⇒ 409 `insurance_tier` con `maxCoverageCents = cap` y cero llamadas; checkout con estimado nunca 0.
- **SD-13** Caché del checkout con `D` en la clave: dos carritos con distinto `D` no comparten entrada.
- **SD-14** Reutilización de cotización de guía por (paquete, `D`, dirección).
- **SD-15** Proveedor caído ⇒ checkout con respaldo; guía con el error vigente; ningún precio inventado.
- **SD-16** El job corre solo a diario y reintenta; fallo total conserva la curva anterior.
- **SD-17** Cuarentena: punto que baja, difiere > 30 % o sin eco no se escribe; se loguea.
- **SD-18** Curva > 14 días ⇒ aviso rojo en admin; el cálculo sigue con respaldo conservador.
- **SD-19** `shipping_insurance_mode='tiers'` reproduce el comportamiento anterior byte a byte en pruebas existentes (reversión).
- **SD-20** Ajustes validados (rangos de §3); cambios auditados; solo `super_admin`; 403 a otros. Pruebas: formulario entero con `curve_auto` igual ⇒ 200 y no se escribe (PS-161); distinta ⇒ 422.
- **SD-21** Admin (Ajustes → Envíos): bloque «Seguro de envío» con modo, paso, mínimo, tope, curva (solo lectura con fechas) y tabla de respaldo. Ventana «Capturar guía»: «Asegurado MX$D (valor MX$V) · seguro MX$X · fuente cotización/curva».
- **SD-22** Checkout: el cliente ve un solo monto de envío (con seguro incluido) como hoy; ningún texto nuevo; ningún monto distinto entre pantalla, pago y correo.
- **SD-23** Sin compra de guía en ninguna prueba ni medición (HECHOS 2026-10-04: permiso del dueño guía por guía); el probe es de solo lectura.
- **SD-24** Idempotencia/concurrencia: dos cotizaciones simultáneas del mismo envío ⇒ una sola fila (unicidad actual `(shipmentRequestId, providerQuotationId)`); el job usa candado para no correr dos veces.

## 7. Medición hecha (`docs/specs/SEGURO_DIN_CURVA_MEDIDA.md`, 2026-12-20; la condición de paro NO se cumplió)
- Seguro = 1 % del valor declarado hasta MX$5,000; desde MX$5,500, 1 % + MX$70. Acepta valores no redondos al centavo; bajo MX$2,500 cobra menos (500→5, 1,000→10, 2,000→20); no depende de ruta ni de sobre/caja; sin IVA añadido; eco fiable 32/32; la reutilización del proveedor ignora el cambio de seguro (3/3).
- **Dato para el dueño:** el salto de +MX$70 al pasar de MX$5,000 es del proveedor; no se esquiva (`D ≥ valor` manda). Su punto exacto y el valor de 1,500 son NO MEDIDO.
- **Tope (L1 = MX$10,000):** la paquetería sí cotiza por encima (10,001→170.01; 15,000→220; 25,000→320). Su tope real y lo que paga en un siniestro son NO MEDIDO; subir el tope es decisión del dueño, fuera de L1.
- **L2** (medición diaria): solo cotizar, ⛔ cero compras; cada cotización con alto distinto (+1 cm) para esquivar la reutilización; sonda de solo lectura (`scripts/skydropx/run-prod-probe.sh`).
