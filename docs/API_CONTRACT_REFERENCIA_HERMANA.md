# §REFERENCIA-HERMANA · el precio de la normal no sale de otra versión (URGENTE, DINERO; `pricing`; antes del 2027-01-08)
Previo (L6-S1), en todo modo. Desde `production` `432ec830`; se publica solo. Sin endpoint ni esquema. «Hermana» = producto `stamped`, `promo`, `deck_exclusive` o `variant`. Rutas bajo `backend/src/modules/`.
## 1. La regla
**La normal** = filas `PriceReference` sin producto o de producto `set_base`/`other` (`BASE_CARD_REF_WHERE`, `pricing/pricing.service.ts:181`). Una hermana nunca cotiza, frena ni abre caso a la normal. Excepción: carta **sin** `CardProduct` `set_base`/`other` ⇒ sus `stamped`/`promo`/`deck_exclusive` cuentan como hoy.
Una sola constante (junto a `:181`, con la excepción) para §2. Las lecturas ya estrictas no se tocan.
## 2. Lectores que hoy mezclan
| Punto | Hoy | Cambio |
|---|---|---|
| L1 `pricing.service.ts:1107-1138` `admittedQuoteRowsByKey` | solo excluye `variant` (`:1125`) | la regla |
| L2 `:1177` candado, `:1218` vista previa, `:1147` mínimo fresco, `:1068` retención de venta | leen L1 | curados |
| L3 `price-ingest.service.ts:1305-1363`, `auto-link-price-gate.service.ts:111-125` | abren caso con L2 | curados |
| L4 `auto-link-price-gate.service.ts:64-83`, desde `catalog/card-product-resolver.service.ts:341` y `pricing/stamped-ingest.service.ts:175` | juzga a la hermana contra la base de la normal, abre caso a la normal y el veredicto va por (carta, acabado): gana el último | §3 |
| L5 `supply/supply-suggest.service.ts:109` | «salto de mercado» sin filtrar | la regla |
| L6 `price-ingest.service.ts:2281-2291` (estimado PSA) | solo excluye `variant` | la regla |

Ya limpios: `pricing.service.ts:1601-1605`, `:1803`, `catalog/set-value.service.ts:190`.
**COMPRA (por lectura): no toma el precio de la hermana** (`buylist.service.ts:1631,2397,4502`; `admin-bounties.service.ts:236`); el caso apaga la oferta (`:1377`). Excepción: «Aceptar» un caso contaminado (§4).
Las hermanas leen SU producto. Fuera: la evidencia (`price-evidence.service.ts:952`, solo `on`), de §EVIDENCIA-L4/L6.
## 3. El freno de una hermana (L4)
`GateCandidate` gana el producto (sin él = normal). Hermana por el `kind` **guardado**, en carta con normal:
- se compara con la última fila de SU producto y acabado; salto ≥ `price_jump_factor` ⇒ no se escribe; sin fila previa ⇒ como hoy sin base;
- se suelta sola: fila sin refrescar (`evidenceDate ?? capturedDate`) más de `PRICE_HOLD_MAX_DAYS` ⇒ se escribe;
- no abre ni cierra casos; veredicto indexado por producto; sigue contando en el freno por set.
**Límite (2026-12-24):** mientras retiene (≤ 3 días, `common/robust-market.ts:23`), sello y patrón se venden y compran al **último precio escrito de su producto** (promo/deck: solo compra), aunque el mercado haya bajado, y **no hay aviso**. Rastro: un `AuditLog` `pricing.sibling_hold` por retención.
## 4. Datos ya contaminados
Migración `…_sibling_reference_cases` (posterior a `20270115000000`), requisitos de la regla 6 de §BAJA-ACEPTADA: un bloque `DO`, solo SQL ya usado en migraciones, sin `RAISE`, idempotente, corre en base vacía.
Cierra (`superseded`, `resolvedAction='sibling_reference'`) casos `open`/`kept`, `raw`, sin producto ni sellado, de cartas con normal y fila de hermana en la llave, si la base es nula, o ninguna fila normal queda a ±10 % de la base, o (propuesto > 0) ninguna a ±10 % del propuesto. La retención limpia queda. Un `AuditLog` `pricing.review.sibling_closed` por caso (estado, base y propuesto previos).
**«Aceptar»** (`price-review.service.ts:522-535` → `pricing.service.ts:3407-3433`) escribe fila **sin producto** en MXN fijo: cuenta como normal y, sin cotización propia, no caduca. La **caducidad** (`price-review.service.ts:317-326`) no escribe fila y la venta vuelve a `getReferencesBatch`: **no publica la cifra de la hermana** (cierto por lectura). En la migración: «fila normal» excluye las de `resolvedPriceRefId` de casos `accepted`; y **borra** (valores en bitácora) esa fila si sigue intacta (`priceUsdCents` nulo, no manual), la carta tiene normal y queda a ±10 % de una hermana y de ninguna normal. «Precio a mano» no se toca.
**Consecuencia visible:** una pieza normal `listed` cuyo único precio venía de la hermana queda `PRICE_PENDING`: **deja de venderse** hasta tener cotización propia.
Venta sin base y compra apagada sanan al desplegar; el precio publicado ya escrito, con la `daily` (≤ 24 h). **Pedidos ya cobrados o apartados no se corrigen.** Sin migración no basta: el candado solo revisa `listed` (`price-ingest.service.ts:1444-1527`).
## 5. Cuántas cartas (AUTO)
La migración deja **una** fila `pricing.sibling_reference.census` en «Bitácora de auditoría»: cartas con normal y hermana; casos vigentes en ellas; **cerrados (= afectadas hoy)**; `accepted` y filas borradas; piezas normales `listed` y **cuántas quedan sin precio** (sin ninguna fila normal); cartas sin producto normal con piezas `listed`. Pedidos pasados afectados: NO MEDIDO.
AUTO: despliegue y `daily`; proveedor caído ⇒ la siguiente; dudoso ⇒ no se escribe; sets nuevos salen del `kind`.
## 6. SUPUESTOS: se miden ANTES de construir; si uno falla, PARA y vuelve a `arquitecto`
- S1: en la base, la cotización de compra de la normal es igual con y sin hermana.
- S2: se reproducen L6-S1 (venta) y L4 (`b3` o promo enlazado abre caso en la normal).
- S3: tras importador + barrido, 0 filas sin producto con la cifra de la hermana.
- S4: la `daily` recalcula toda pieza `listed` sola.
- S5: L1 no sube consultas por lote ni empeora > 10 % el barrido.
- S6: `git merge-tree` con PR 215 y ramas L4/L5/L6; se espera solo `DECISIONES.md`. La regla 1 de L6 coincide con §1.
- S7: con precio igual, la fila de una hermana avanza `evidenceDate` o `capturedDate` cada día en sus tres escritores (barrido, resolver, `b3`); si no, el plazo de §3 la soltaría el día 1.
## 7. Criterios (importador y barrido reales; hermana primero y normal primero; 32/32 cada orden)
- RH-1 sin historia: ficha, carrito, cobro y fila publicada = carta sin hermana. Rojo: toma 7300 o 2061000.
- RH-2 con 3 días: mismo precio, 0 casos por la hermana. Rojo: nace un caso.
- RH-3 cotización, bounty y solicitud de compra iguales con y sin hermana. Rojo: difiere o «pendiente».
- RH-4 refresco `b3` y enlace de cada hermana: 0 casos en la normal, ningún veredicto cruzado. Rojo: caso o cruce.
- RH-5 salto ×5 de hermana: retenido el día 1, escrito pasado el plazo. Rojo: escrito el día 1 o retenido sin fin.
- RH-6 piezas sello, promo, deck y patrón: venta y compra iguales a la base. Rojo: cambia o pendiente.
- RH-7 carta sin producto normal: igual a la base. Rojo: cambia.
- RH-8 migración: cierra el contaminado, respeta la retención limpia, segunda pasada 0, base vacía arranca, censo; **base heredada de un caso aceptado o caducado con la cifra de la hermana** (con y sin fila normal) ⇒ cerrado, fila de «Aceptar» borrada. Rojo: cualquiera.
- RH-9 RH-1…3 en `off`, `shadow`, `on` (en `on`, hermana sin evidencia; con ella se reporta `k/N`). Rojo: difiere.
- RH-10 abasto y estimado PSA ignoran la hermana. Rojo: la cuentan.

**Pueden** cambiar: `test/integration/ids-stamped-ingest.e2e-spec.ts`, `test/stamped-ingest-verdict.spec.ts`, `test/auto-link-*.spec.ts`. **No:** `price-review.service`, `dyn.review-retention*`, `freno-precio*`, `pricing.robust-median-read`, `pricing.references-batch-history-prune*`, `price-evidence-*`, `card-link-plan`. Otra que caiga: PARA.
## 8. En compuerta
`qa`: RH-1, 3 y 6 por HTTP, antes y después de migrar; lee el censo. `seguridad-lead`: lector fuera de §2; carrera migración/`daily` vieja; censo sin datos personales.
**Ensayo de reversa** (como §BAJA-ACEPTADA): migración aplicada y su carpeta borrada ⇒ `migrate deploy` y `migrate status`, se reportan rc y salida; si el servidor no arrancaría, PARA.
Reversa: revertir el código; la migración queda aplicada (sin esquema); lo cerrado y borrado se recupera de la bitácora; el barrido reabre casos si toca.
