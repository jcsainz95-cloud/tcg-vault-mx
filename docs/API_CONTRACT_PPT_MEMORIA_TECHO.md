# API_CONTRACT_PPT_MEMORIA_TECHO.md — §PPT-MEMORIA-TECHO: PokemonPriceTracker como «memoria y techo» del precio de TCGplayer (arquitecto 2026-12-16; HECHOS últimas 2 filas; módulos `pricing`/`buylist` ⇒ gates qa + seguridad-lead; prueba roja primero)

Prefijo **PPT-n** (grep previo: 0 usos). Dinero en centavos enteros; USD de PPT en centavos USD y MXN con el FX horneado existente; comparaciones de razón en enteros (`a*1000 >= b*k*1000`), nunca float. Donde choque con `API_CONTRACT_FRENO_PRECIO.md` (FRENO-*), `API_CONTRACT_AUTOENLACE_WOTC.md` §15 o `API_CONTRACT_TCGPLAYER_DIRECTO.md` (EN PAUSA, ver este anexo; no cancelado), manda este solo en lo que dice aquí.

## 1. Evidencia medida (Fable, llave real, 2026-12-16; 243 créditos; muestra 77 cartas = 118 casillas carta×impresión)
- PPT = eco de TCGplayer: coincide ±10 % con tcgcsv en 115/118 (56/56 Gym). 0/77 con ventas eBay sin gradear. Nunca es un mercado aparte.
- `variants[impresión]` trae precio por impresión en 118/118; `conditionUsed` ≠ Near Mint en 5/118.
- Bug «Prismatic ×55» vivo: se casa por (set, número) cuando el `id` de PPT no es el del catálogo (`pokemonpricetracker-bulk.provider.ts:1472-1475`, `price-ingest.service.ts:404,1446`) y chocan varias entradas; por `tcgPlayerId` exacto el dato es correcto.
- Gym Heroes + Gym Challenge: UN solo mercado en 56/56 (Cardmarket nulo 28/28). Historia TCGplayer 90 días por edición con ≥ 1 venta en 52/54; hoy vs base de historia ×0.92–×2.77 ⇒ umbral ×5 da 0/54 falsos positivos. Techo por ventas gradeadas de la misma edición en 56/56: detecta ×100 en 55/56, ×10 en 17/56; 1/56 falso positivo. Base o techo frenan ×100 y ×10 en 54/54.
- Base Shadowless Magneton: la serie Near Mint trae basura ⇒ la base sale de la condición que PPT usó y exige ventas.
- Costo: 1 crédito base + 1 eBay + 1 Cardmarket si trae dato + 1 historial por carta (≈ 3.2 medido: 243/77); los listados cobran `limit`. Cuota 20 000/día compartida con lo que ya corre (HECHOS:56; `ppt-sync-scope.ts`).
- NO MEDIDO: cuántas cartas tienen enlace; historial en barrido de set completo; lado bajo de la regla de salto.

## 2. Reglas
**Casado (Lote 1, sin migración)**
- **PPT-1 Casado exacto.** Una fila de PPT toma carta solo si su `tcgPlayerId` = `CardProduct.tcgplayerProductId` (> 0; los negativos son manuales ⇒ sin enlace) o `Card.tcgplayerId` del set_base. Prohibido casar por (set, número) o nombre, y prohibido el respaldo. Prueba: 3 entradas con el mismo número en un set ⇒ cada una toma SOLO su carta; mutación: reponer el fallback ⇒ la prueba «Prismatic ×55» se pone roja.
- **PPT-2 Impresión.** El precio sale de `variants[impresión]` y esa impresión se mapea a `finish`; si la carta no tiene esa impresión ⇒ sin dato (nunca otra impresión). Mutación: leer la primera variante ⇒ rojo.
- **PPT-3 Condición.** `conditionUsed` ≠ Near Mint ⇒ la fila se marca `nonNm` (contador visible); no se usa como precio de respaldo; su historial sí se usa (PPT-7).
- **PPT-4 Sin enlace.** Carta sin enlace ⇒ no toma dato de PPT (ni respaldo); contador `unlinked` en `sync-status`. Un `tcgPlayerId` que es de un producto NO `set_base` (`stamped`, `deck_exclusive`, patrón) cuenta como sin enlace a nivel carta: su precio no se escribe en la carta (sería de otra versión); su historia sí entra en Lote 2, que se indexa por `cardProductId` (ratificado). AUTO: el autoenlace diario existente las liga cuando aparezca el `productId`; sin lista de pendientes.
- **PPT-22 Filas viejas (Lote 1b, sin borrar).** El lector de respaldo ignora toda `PriceReference` de fuente PPT de una carta sin enlace (PPT-4) y, con enlace, la que tenga `capturedDate` más vieja que la frescura vigente; las filas quedan en BD. Efecto: la variante sin otra fuente pasa a «precio pendiente» (estado seguro). Se vigila con M2 (cuántas variantes pierden su única fuente), pero no depende de ella para publicarse. Backend debe: prueba «fila PPT vieja de carta sin enlace no cotiza ni llega a buylist»; mutación: quitar el filtro ⇒ roja.
- **PPT-23 Graded (Lote 1b).** `resolveGradedCardId` (`price-ingest.service.ts:165`) omite si el catálogo es ambiguo, pero NO si dos entradas de PPT comparten número (el mismo `cardId` y gana la última: el mismo riesgo ×55 en estimados PSA/Joyas). Backend debe: casar graded por `tcgPlayerId` exacto (PPT-1) y, hasta entonces, descartar todas las entradas de PPT que compartan (set, número) en el mismo payload. Prueba: 3 entradas con el mismo número ⇒ 0 escritas; mutación: casar por número ⇒ roja.
- **PPT-24 «Unlimited Holofoil» (Lote 1b).** Se mapea a `holofoil` (el enum `Finish` ya lo tiene: sin `schema.prisma` ni migración) SOLO en `BULK_VARIANT_TO_FINISH` (no en `VERIFIED_FINISH_ALIASES`: no alimenta la lista blanca `availableFinishes`) y solo si el producto casado (PPT-1) tiene `holofoil` en `CardProduct.finishes`; si no, se omite. Prueba: Base Unlimited holo con producto holofoil ⇒ 1 fila; sobre un producto 1st Edition ⇒ 0; mutación: mapear sin comprobar el producto ⇒ roja.
- **PPT-5 Familia.** `familyOf` de toda fuente PPT = `tcgplayer` (`robust-market.ts:86`); PPT no está en `DEFAULT_PRICE_ARBITER_SOURCES` y, aunque se añadiera, no sube `familyCount`. Prueba: tcgcsv + tcgdex + PPT ⇒ `familyCount=1`; mutación: familia propia ⇒ rojo.

**Memoria y techo (Lote 2: se lee y se guarda; 0 efecto en precios)**
- **PPT-6 Qué se guarda.** Migración aditiva `PptHistorySnapshot` (única `(cardProductId, finish, capturedDate UTC)`): `conditionUsed`, `salesCount90`, `histMedianUsdCents`, `ceilingGradeKey`, `ceilingSalesCount`, `ceilingMedianUsdCents`, `shadowVerdict` (texto), `candidateMxnCents`. Retención 35 días con purga automática en el mismo job. Sin tocar `PriceReference`.
- **PPT-7 Base histórica.** Serie diaria de 90 días de la condición usada (PPT-3); solo días con ventas > 0; `histBase` = mediana de esos días; válida con ≥ 3 ventas en total (`pptHistMinSales=3`; en la muestra ≥ 1 venta fue 52/54: la sombra mide `k/N` con 1 y con 3 y qa fija el valor). Sin ventas suficientes ⇒ sin base (no se rellena con el precio actual).
- **PPT-8 Vigencia.** Un snapshot cuenta ≤ 14 días UTC (dos ciclos de la rotación semanal); más viejo ⇒ no cuenta (comportamiento de hoy).
- **PPT-9 Salto por historia.** `histJump` = candidato MXN ≥ ×5 de `histBase` MXN (`pptHistJumpX=5`). Por qué: ruido real ×0.92–×2.77 (0/54 falsos), el daño a frenar es ×10/×100/×55. Solo hacia arriba en activo (inflar es lo que daña buylist); el lado bajo (≤ ×0.2) se mide en sombra y no frena hasta tener cifras.
- **PPT-10 Techo.** Ventas gradeadas de la MISMA edición (`ebay.salesByGrade`): techo = mediana de ventas PSA 10 con ≥ 3 ventas en 90 días; si no alcanza, PSA 9 con ≥ 3; si ninguno ⇒ sin techo. `ceilingBreach` = candidato crudo > techo. Un falso positivo (1/56) solo retiene y avisa; nunca borra ni publica.
- **PPT-11 Sin señal = hoy.** Sin base válida, sin techo o con snapshot vencido ⇒ comportamiento actual idéntico (ni más estricto ni más laxo). Un fallo de PPT nunca relaja nada.

**Efecto en precios (Lote 3: solo con `pptGuardMode='on'`)**
- **PPT-12 Freno.** Fuente única (`familyCount=1`) + `histJump` o `ceilingBreach` vigente ⇒ `decideLock` retiene (`outcome=review`, caso `open`; la señal va en `quotesSnapshot.ppt`, sin migración) aun si no hay base o el salto contra la base interna es normal (base envenenada); la variante entra a `vigenteCaseVariantKeySet` ⇒ 0 oferta de buylist. Con ≥ 2 familias en consenso no aplica. `decideLock` recibe la señal como argumento (función pura). Mutación: ignorar la señal ⇒ un ×100 de fuente única llega a buylist ⇒ rojo (WOTC-S3).
- **PPT-13 Liberación «sin base».** Variante sin base, fuente única, base histórica válida, candidato entre ×0.2 y ×5 de `histBase` y ≤ techo (si hay) ⇒ publica por el cuerpo normal (curva, piso de costo, IVA; trigger `daily`) y cierra su caso con `resolvedAction='auto_history'`. Sin historia válida sigue retenido como hoy (la opción «primer precio directo» de HECHOS 540 queda revocada por 541). Idempotente: barrido ×10 el mismo día ⇒ 1 publicación.
- **PPT-14 Convivencia con FRENO.** Orden de precedencia: precio a mano (FRENO-5) > veto PPT-12 > FRENO-8/PPT-13. (a) La caducidad de 3 días NO publica si hay `histJump`/`ceilingBreach` vigente: sigue retenido, `price-hold-stuck` a 3 y 7 días con la línea de la señal; (b) señal ausente/vencida ⇒ FRENO tal cual; (c) PPT-13 solo aplica sin base (FRENO-9), nunca a un caso con base; (d) PPT nunca publica lo que FRENO retiene. Prueba: caso Mewtwo (FRENO-1) con historia concordante sigue publicando al día 3; con ×12 contra historia, no.

**Presupuesto, orden y alto (Lote 2)**
- **PPT-15 Créditos.** Tope de memoria `pptHistBudget=6000`/día UTC (30 % de 20 000) y siempre `min(tope, cuota restante − reserva 4 000)` para el sync existente; ≈ 1 900 cartas×impresión/día a 3.2 créditos (medir M4). Contador por día en BD; el job no empieza llamada si el costo estimado lo pasa. Un barrido nunca excede el tope aunque se repita (N≥10).
- **PPT-16 Orden (derivado, sin lista de sets).** Cola con enlace: (1) fuente única hoy (`familyCount=1` en su último robusto; en la práctica WotC) con caso `open` o sin base; (2) con stock o con oferta de buylist; (3) resto por snapshot más viejo; empate por `cardProductId`. Cada carta con enlace ≥ 1 vez cada 7 días si alcanza el tope; set nuevo entra solo.
- **PPT-17 Alto y reintento.** 401/403/429 ⇒ alto de TODO el job del día, 0 llamadas más; reanuda mañana por la misma cola. 5xx/timeout ⇒ ≤ 2 reintentos con espera creciente y sigue con la siguiente; 5 fallos seguidos ⇒ alto. 401/403 ⇒ máx. 1 correo al dueño por día (informativo, la llave la renueva él). Prueba: simulacro 429 en la llamada k ⇒ exactamente k llamadas.
- **PPT-18 Concurrencia.** Candado advisory del job (un solo corredor); upsert por la clave única de PPT-6 (barrido ×10 ⇒ 1 fila).

**Sombra y paso a activo**
- **PPT-19 Modo.** Setting `pptGuardMode ∈ {off, shadow, on}`; Lote 2 nace `shadow` (graba `shadowVerdict`: qué habría frenado/liberado; 0 casos, 0 correos, `decideLock` sin cambio); Lote 3 sin cambio de modo. `off` apaga al instante (rollback sin migración).
- **PPT-20 Criterio para `on`** (lo certifica `qa` en STATUS con `k/N`; lo activa devops; el dueño no interviene): ≥ 7 días UTC consecutivos de sombra con barrido; (i) replay sintético ×55/×10/×100 frenado 100 %; (ii) sobre variantes con consenso ≥ 2 familias estable, frenos hipotéticos ≤ 3 % (techo medido 1/56 ≈ 1.8 %); (iii) cobertura de señal válida en fuente única con enlace reportada como `k/N` (umbral lo propone qa con M5); (iv) 0 errores no capturados del job. Propuesta, ajustable por qa con las mediciones.

**Qué ve el dueño (una línea por regla; sin diseñar pantalla)**
- **PPT-21** «Precios por revisar»: el caso muestra «Historia 90 d: MX$X (n ventas); techo gradeado: MX$Y» y el motivo (PPT-12). PPT-13: 1 correo-resumen diario «N cartas liberadas por su historia» (`ppt-release-digest:<fecha UTC>`; nada por carta). `sync-status`: créditos de hoy/tope, sin enlace, no-NM, motivo del alto. Sin pantalla nueva en Lotes 1-2.

## 3. AUTO (a-d)
(a) Dispara: job diario nuevo `ppt-history` (cron, tras el barrido de precios) con cola rotativa; el veto/la liberación corren en el barrido diario existente. (b) Fallos: PPT-17; mañana reanuda; sin acción del dueño salvo renovar la llave. (c) Dato dudoso ⇒ sin señal (PPT-11) o retiene (PPT-12), nunca publica a ciegas. (d) Todo se deriva del dato (enlace, fuente única, historia); ninguna tabla a mano; botón del admin solo atajo opcional.

## 4. Lotes (publicables por separado)
- **Lote 1 «Casado exacto» (PPT-1..5).** Sin migración; cambia solo la lectura de PPT. Riesgo de dinero: quita precios de respaldo PPT de cartas sin enlace (medir M2 antes). Gates qa + seguridad-lead.
- **Lote 1b «Cierre del casado» (PPT-22..24).** Sin migración; entregado el Lote 1 (e4a95d5), esto va aparte antes del Lote 2. Gates qa + seguridad-lead.
- **Lote 2 «Memoria y techo en sombra» (PPT-6..11, 15..19, 20, 21 parcial).** Migración aditiva `PptHistorySnapshot` (+ Setting `pptGuardMode`; sin migración si Settings es llave-valor, backend lo confirma). 0 efecto en precios.
- **Lote 3 «Freno y liberación activos» (PPT-12..14).** Sin migración (señal en `quotesSnapshot.ppt`; `resolvedAction` es String). Solo tras PPT-20.

## 5. Mediciones previas (backend)
- **M1** cartas con enlace: `SELECT count(*) FILTER (WHERE "tcgplayerProductId">0), count(*) FROM "CardProduct"` y `SELECT count(*) FILTER (WHERE "tcgplayerId" IS NOT NULL), count(*) FROM "Card"` (lectura, réplica/clon).
- **M2** efecto de PPT-1: filas `PriceReference` con fuente PPT vigentes (último `capturedDate`) cuya carta no tiene producto enlazado, y cuántas son la ÚNICA fuente de la variante.
- **M3** población de Lote 3: casos `PriceReviewCase` `open` con `baselineMxnCents IS NULL` por set y `familyCount=1` (cuántos WotC).
- **M4** costo real por carta: 20 cartas con historial + eBay; cabeceras de cuota; si el historial admite parámetros que ahorren la llamada base.
- **M5** cobertura: de las cartas de M3 con enlace, `k/N` con ≥ 3 ventas en 90 días y `k/N` con techo válido; historial en barrido de set completo (costo y `limit`).
- **M6** consumo diario real del sync existente (créditos/día, últimos 7) para fijar la reserva de PPT-15.
- **M7** lado bajo: razón candidato/`histBase` < ×0.2 en la muestra (solo sombra).

## 6. NO DECIDIDO (dueño)
Ver pregunta N1 (tope de créditos) y N2 (TCGplayer directo, en pausa) en el informe del arquitecto; sin respuesta no bloquean Lotes 1-2 (default: tope 30 %, pausa).
