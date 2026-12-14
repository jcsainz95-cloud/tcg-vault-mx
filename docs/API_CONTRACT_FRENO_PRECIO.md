# API_CONTRACT_FRENO_PRECIO · §FRENO-CADUCA: el freno de saltos retiene la base máximo 3 días

Dueño 2026-12-14 (HECHOS, opción A «se retiene máximo 3 días; si el mercado nuevo se mantiene, se publica solo y te avisa»). Origen: Mewtwo VSTAR pgo-31 (`PENDIENTES` PRECIO-MEWTWO-PGO31). Complementa §DYN.5.9 y §PRE (`docs/archive/API_CONTRACT.md:45731`, `decideLock` `robust-market.ts:287`); donde choquen, manda este anexo. Módulos `pricing`/`buylist` = dinero ⇒ gates qa + seguridad-lead; prueba roja primero.

## Reglas
- **Cadena.** Hoy el barrido diario pasa el caso a `superseded` y abre otro con la misma base, así la antigüedad se reinicia cada día. Se añade `PriceReviewCase.chainStartedAt DateTime?` (migración aditiva): el primer caso de una variante lo fija = `createdAt`; todo caso que nace al sustituir a otro de la MISMA variante hereda el `chainStartedAt` del anterior. Backfill: `min(createdAt)` de la racha de casos de la variante sin hueco > 2 días. Edad = días UTC calendario entre `chainStartedAt` y hoy (misma convención UTC de DYN.5.9).
- **Estable.** Entre las capturas diarias (`proposedMxnCents` de los casos de la cadena, un valor por día UTC, incluida la de hoy) hay ≥ 2 días distintos y TODAS están dentro de ±10 % de su mediana (`priceHoldStablePct=10`). Justificación: el ruido diario real de Mewtwo fue 7.04–7.76 USD (−4.6 % / +5 % de la mediana, `PENDIENTES:40`); 10 % lo cubre con margen y sigue siendo ≪ el salto ×12 que disparó el freno. Dial, no constante.
- **Caducidad.** Caso vigente (`open` o `kept`) con edad ≥ 3 días (`priceHoldMaxDays=3`) y candidato estable ⇒ el barrido publica el candidato de hoy por el cuerpo normal (curva, piso de costo, IVA, DYN.5.1; trigger `daily`), cierra el caso `superseded` con `resolvedAction='auto_expire'` (String, sin enum nuevo) y manda 1 correo al dueño (mismo patrón que `API_CONTRACT_SPEI_EXCEDENTE.md:17`, llave `price-hold-expire:<cardProductKey>:<chainStartedAt>`): carta, base retenida, precio nuevo, días. La compra (`vigenteCaseVariantKeySet`) se libera al cerrar el caso.
- **No estable a los 3 días.** Sigue reteniendo la base; 1 correo «retenido sin asentarse» (`price-hold-stuck:…`) al cumplir 3 días y otro a los 7; el caso sigue visible en «Precios por revisar». Sin base (`baselineMxnCents=null`) esta regla no aplica (ya usa el mínimo fresco).
- **`kept`.** «Conservar» ya no retiene para siempre: `kept` cuenta igual que `open` y caduca con la misma regla; el reloj es el de la cadena (conservar no lo reinicia). Para retener de verdad el dueño usa «Precio a mano».
- **Precio a mano gana.** Precio por pieza, override tier 0 y override de variante (M-30) siguen ganando: con uno vigente el barrido no publica, no cierra el caso por caducidad y no avisa.
- **Humano vs. barrido.** Resolver a mano (accept/keep/manual) y la caducidad toman el mismo candado del caso; gana el que lo toma primero; el otro es no-op (0 doble publicación).
- **AUTO.** (a) Dispara: el barrido diario existente de `price-ingest` (sin job nuevo). (b) Fallo de proveedor ⇒ sin capturas nuevas ⇒ no hay dato de hoy ⇒ no caduca; mañana reevalúa; el correo reintenta cada hora (no es dinero). (c) Dato dudoso ⇒ no estable ⇒ se queda la base y se avisa, nunca publica a ciegas. (d) Sin tablas a mano: la cadena y la estabilidad se derivan de los casos; vale para cualquier set o carta nueva.

## Criterios de aceptación
- **FRENO-1 (prueba roja Mewtwo)** Base 168504, `proposedMxnCents` ≈ 14000 (±5 %) en 3 días UTC consecutivos con casos renacidos a diario ⇒ al 3.er día el barrido publica ≈ 14000 como referencia (precio de venta vía cuerpo normal), el caso queda `superseded/auto_expire` y sale 1 correo. Hoy falla (sigue 168504).
- **FRENO-2** La cadena conserva la fecha del primero: tras 4 renovaciones diarias las 5 filas tienen el mismo `chainStartedAt` (N≥10 variantes); el backfill da la racha correcta.
- **FRENO-3** Edad 2 días ⇒ sigue la base, 0 correos.
- **FRENO-4** Capturas 14000 y 20000 (fuera de ±10 %) ⇒ no publica, 1 correo `stuck` a los 3 días y 1 a los 7; una sola captura en la ventana ⇒ tampoco.
- **FRENO-5** Precio a mano (pieza, tier 0 o variante) vigente ⇒ 0 publicaciones del barrido, caso intacto, 0 correos; el precio visible no cambia.
- **FRENO-6** Caso `kept` de 3 días con candidato estable ⇒ caduca igual; «Conservar» no reinicia `chainStartedAt`.
- **FRENO-7** Barrido repetido N≥10 el mismo día ⇒ 1 referencia publicada y 1 correo; carrera accept/manual del dueño vs. barrido (N≥30) ⇒ 1 ganador, 0 doble publicación.
- **FRENO-8** Con caducidad, la compra (buylist) de esa variante deja de estar bloqueada y cotiza sobre el precio publicado.
- **FRENO-9** `baselineMxnCents=null` ⇒ sin cambio (mínimo fresco).
- **No decidido:** tope duro si nunca se estabiliza (hoy retiene y avisa a 3 y 7 días); ver informe del arquitecto.
