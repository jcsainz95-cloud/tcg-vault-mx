# API_CONTRACT_BUSCADOR — buscador que corrige y sugiere (§BUSCADOR; HECHOS 2026-12-07; anexo de API_CONTRACT.md)

Dueño: «corregir el motor de búsquedas, que le sugiera los que tenemos con ese Pokémon y, si está mal escrito, lo más cercano … el nombre exacto».
Alcance v1: **cartas** (`/catalog/cards`). El sellado (`/catalog/sealed?q`) no cambia. Módulos `catalog` y `demand`; gates qa + seguridad-lead.

## 0. Regla AUTO (a–d)
- **(a) Disparo:** la sugerencia se calcula en vivo al buscar (0 resultados con stock). La asociación término→Pokémon de Demanda la hace el job existente `demand-match` (diario) con el MISMO matcher; el reporte cruza el stock **al leer**. Ningún botón.
- **(b) Reintento:** `demand-match` ya reintenta por cola y omite por término (DM-5). Si `pg_trgm` falla o tarda, la búsqueda responde `state:'none'` (nunca 5xx) y vuelve a intentar en la siguiente petición.
- **(c) Dudoso:** empate o distancia grande ⇒ NO se corrige: `none` o `alternatives` (máx. 3); el término sigue en Demanda como «término» (estado `ambiguous`), sin lista de pendientes para el dueño.
- **(d) Crece solo:** el vocabulario sale de `Card.name` (índice trigram). Sin tabla de sinónimos ni alias a mano.

## 1. Matching (decisión: Postgres `pg_trgm` + `unaccent`, no índice en memoria)
Por qué: escala con el catálogo sin RAM por instancia, un solo origen de verdad (la tabla `Card`) y el índice lo mantiene Postgres. Orden de intentos:
1. **Subcadena (hoy, intacto):** `GET /catalog/cards?q=` con `buildCardSearchWhere`. Si `total ≥ 1` NO hay difuso.
2. **Difuso solo con `total === 0`** (el front llama a `search-assist`): 
   - Plegado `fold(x)` = minúsculas + sin acentos + espacios colapsados (misma función en TS `foldCardText` y en SQL `tcg_fold()`, ver §6).
   - Candidatos: `tcg_fold(:q) <% tcg_fold(name)` (`SET LOCAL pg_trgm.word_similarity_threshold`; el trigram es SOLO prefiltro de candidatos, con umbral bajo ≥ 0.20 que backend fija midiendo, p. ej. `gnegar` da 0.2857), `LIMIT 50`, índice GIN.
   - Re-rank en la app con distancia **Damerau-Levenshtein** (una transposición = 1) entre `fold(q)` y cada prefijo del nombre con las mismas palabras que `q` (así «gengarr» ↔ «Gengar» aunque la carta sea «Gengar ex»).
   - **Coincidencia exacta (plegada) gana** a cualquier nombre más largo que la contenga: «Mew» sin stock ⇒ `out_of_stock` con las cartas de Mew, nunca chips que regresan a los mismos chips.
   - **Umbral de aceptación (compuerta final, Damerau-Levenshtein)** (sobre `fold(q)` sin espacios): longitud 4–5 ⇒ distancia ≤ 1; 6–9 ⇒ ≤ 2; ≥ 10 ⇒ ≤ 3. `q` < 4 caracteres ⇒ sin difuso (solo subcadena).
   - Empate: el mejor gana si su distancia es **estrictamente menor** que la del segundo nombre distinto; si no ⇒ `alternatives` (≤ 3, ordenadas con stock primero, luego distancia, luego nombre) y sin `suggestion`.
3. **Idioma:** el catálogo guarda nombres como los entrega la fuente (inglés, pokemontcg.io/TCGCSV; no hay columna de nombre en español). v1 NO usa tabla de alias a mano. Un nombre en español distinto al inglés da `none` y queda en Demanda; si más adelante la fuente trae nombres en español, se derivan solos (nueva decisión, no hoy). Evolución/línea evolutiva queda fuera.
4. «Misma familia» = cartas cuyo nombre contiene el nombre del Pokémon (ya lo cubre la subcadena).

## 2. `GET /catalog/search-assist?q=` · público · throttle 60/min/IP · caché en proceso 60 s (≤ 500 llaves, por `fold(q)`)
Un único `@Query('q')` de texto libre (no es eje enum; **C-EQ-1:** se agrega como fila «texto libre, sin dominio enumerado» en `enum-query-axes.e2e-spec.ts` y el censo sigue verde). `/catalog/cards` NO gana parámetros.
- `400 VALIDATION_ERROR` si `q` falta, está vacío o > 200 caracteres; de 61 a 200 se recorta a 60 (`CARD_SEARCH_Q_MAX`), máx. 6 palabras y 24 por palabra (`parseCardQuery`).
- `200`: `{ state: 'none'|'did_you_mean'|'out_of_stock'|'in_stock', suggestion: {name, inStockCount, catalogCount}|null, alternatives: string[], notForSale: NotForSaleCard[] }`. **Sin eco de `q`.** `suggestion.name` es el nombre de la ESPECIE (sin sufijos de mecánica ni prefijos regionales, p. ej. «Zeraora», «Gengar»), no necesariamente el nombre literal de una carta.
  - `did_you_mean`: `suggestion.inStockCount ≥ 1`; el front pide `/catalog/cards?q=<suggestion.name>` (mismo listado, mismo orden) y muestra el aviso. Devuelve TAMBIÉN `notForSale` (ver abajo).
  - `out_of_stock`: el nombre escrito (exacto o corregido) existe en el catálogo sin stock; `suggestion` = la especie con sus conteos y su `inStockCount` puede ser > 0 (la carta escrita no tiene stock pero su especie sí); «none por tener stock» mira el nombre escrito. `notForSale` (también en `did_you_mean`; `none` no lo lleva) = hasta 12 cartas del catálogo SIN stock (nunca una con stock): primero las del nombre escrito/corregido, luego el resto de la especie (sets más nuevos primero dentro de cada grupo) `{cardId, name, setName, number, imageSmallUrl, finishes: Finish[]}`. **Lista blanca: sin precio, sin disponibilidad, sin `inventoryItemId`.**
  - `in_stock` (dueño 2026-12-08): el término escrito (plegado, subcadena) coincide con nombres que SÍ tienen stock (la subcadena dio ≥ 1). `suggestion` = la especie con `inStockCount`/`catalogCount`; `notForSale` = hasta 12 cartas del catálogo SIN stock (nunca una con stock): primero las del nombre escrito, luego el resto de la especie, mismo orden y lista blanca que arriba; puede ir vacío (no hay nada que avisar). Sin difuso ni correcciones. `none` queda para términos que no resuelven a nada.
  - `none`: nada razonable (incluye fallo/timeout interno, `statement_timeout` 500 ms).
- «Con stock» = ≥ 1 pieza vendible hoy (misma regla que `catalog.cardIdsWithSellable`).

## 3. Experiencia (frontend)
- **Cuándo se llama (2026-12-08):** en TODA búsqueda cuyo término solo (`q`, sin otros filtros) tenga ≥ 3 letras, con o sin resultados; solo con búsqueda ASENTADA (800 ms sin cambio, o Enter/blur), nunca por prefijo; una llamada por búsqueda, sin bucles, en paralelo a `/catalog/cards` (la rejilla no espera). `q` < 3 letras: no se llama. Fallo con 0 resultados ⇒ estado neutro «Inténtalo de nuevo» (ES/EN), sin `search-miss`. `429`/`503 BUSY_TRY_AGAIN` ⇒ un reintento silencioso si `Retry-After` ≤ 5 s; si vuelve a fallar, como arriba.
- **`in_stock`:** la rejilla normal es ①; si `notForSale` no está vacío, debajo van el separador y ② «Avísame cuando llegue» (misma tarjeta y «Avísame» que abajo). **Sin aviso/banner.** Si está vacío o la llamada falla/tarda, no se pinta ② (la búsqueda no se degrada). `did_you_mean` y `out_of_stock` no cambian.
- Con 0 resultados: igual que antes (plantilla única de abajo).
- **Plantilla única (dueño 2026-12-07) para `did_you_mean` y `out_of_stock`:** (a) aviso arriba: `did_you_mean` «¿Quisiste decir X?»; `out_of_stock` con stock de la especie «No tenemos X. Mira lo que sí tenemos de Y:»; sin stock «Por ahora no tenemos X.». (b) Sección ① «Lo que tenemos»: resultados con stock del nombre corregido o de la especie, tarjetas normales con precio y carrito, o «Por ahora no tenemos ninguna a la venta» si son 0. (c) Sección ② «Avísame cuando llegue»: `notForSale` (máx. 12; primero el nombre escrito, luego el resto de la especie), sin precio ni «disponible», con «Avísame» en cada una. No se reemplaza la URL en silencio.
- `alternatives`: hasta 3 chips «¿Quisiste decir …?» (nombre exacto), sin resultados.
- Los resultados con stock salen EN LÍNEA, sin botón (HECHOS 2026-12-07 «sin boton que salgan las que medio coincidan»). Las tarjetas de `notForSale` llevan «No disponible por ahora»; **jamás** «Disponible», precio ni «Agregar al carrito» para lo que no vendemos.
- **«Avísame cuando llegue»** por tarjeta = `POST /wishlist` existente `{cardId, finish: primer acabado canónico de la carta, maxPct: el valor por defecto del botón actual}`; avisa por el correo de «a la venta» del módulo wishlist (siempre activa). `409 WISHLIST_DUPLICATE` ⇒ «Ya te avisaremos»; `422 WISHLIST_LIMIT_REACHED` ⇒ enlace a la lista.
- **Invitado:** sin cuenta no hay lista de deseos (decisión de diseño, recomendada: evita capturar correos sueltos y spam). El botón lleva a iniciar sesión con retorno a la búsqueda y guarda la intención (`cardId`, `finish`) en `sessionStorage`; al volver autenticado se ejecuta el `POST` solo.
- `search-miss` (`POST /marketing/search-miss`, contrato intacto): se envía **solo** con `state` ∈ {`none`,`out_of_stock`} (`in_stock` nunca registra), esperando la respuesta de `search-assist`; `term` = `suggestion.name` si hay y es `none`/errata sin stock (agrega erratas bajo el nombre correcto); en `out_of_stock` con stock de la especie, el texto ESCRITO (p. ej. «dark gengar»), no la especie. `did_you_mean` con resultados cuenta como acierto: no se registra.

## 4. Demanda sin stock (`API_CONTRACT_DEMANDA.md`, aditivo; recomendación: A)
**A (elegida):** un término con ≥ 1 pieza a la venta hoy sale de la lista de huecos y de su CSV y aparece en un arreglo aparte `covered: [{term, matchedName, inStockCount}]` («Ya tienes N a la venta»; no entra al ranking). Sirve de evidencia de por qué dieron 0 y desaparece solo en cuanto deja de tener datos. (B: ocultarlos del todo; se descarta porque pierde el diagnóstico.)
- **Causa medida en código:** `demand-gaps.service.ts:239-247` pinta todo término no ligado sin cruzar el stock, y `decideMatch` (`demand-match.service.ts:21-27`) marca `ambiguous` cuando un nombre da varias cartas (gengar = 3 cartas «Gengar»), por eso nunca se ligaba.
- `DemandTermMatch` suma `matchedName String?` (aditivo, sin backfill) y el estado `'pokemon'`: el término resuelve (exacto o difuso por §1) a un nombre de catálogo, aunque tenga varias cartas. La fila del reporte pasa a `kind:'pokemon'` `{matchedName, catalogCount, inStockCount, searchPeople, searchDays}` (lista blanca; sin texto libre). Con `inStockCount ≥ 1` va a `covered`; con 0 es hueco real de ese Pokémon. «Término sin carta» queda solo para lo que no resuelve a nada.
- Las erratas («gengarr») se suman bajo el nombre corregido. `demand-match` usa el mismo módulo de matching que `search-assist` (una sola implementación) y se reevalúa en su corrida diaria existente.

## 5. Diagnóstico: ¿por qué dieron 0 gengar/eevee/sylveon/charmander/psyduck/cubone? (criterio, no suposición)
Script de solo lectura de backend contra producción (sin escribir), por cada término: (1) días con búsqueda sin resultado (`SearchNoResultDaily`: primer/último día, personas); (2) fecha de alta de la primera pieza vendible hoy (campo de alta de `InventoryItem`; backend indica cuál usa) y si hubo una ventana sin stock; (3) resultado actual del matcher; (4) clasificación: **C1** los días con 0 son anteriores al alta ⇒ la búsqueda estuvo bien (no había stock); **C2** hay días con 0 posteriores al alta ⇒ defecto de búsqueda (reproducir: mayúsculas, acentos, espacios, filtros combinados) ; **C3** el reporte no cruzaba stock (§4); **I** indeterminado (mismo día; el dato es diario). Se reporta `k/N` por clase en `docs/STATUS.md`; si hay C2 ≥ 1, backend lo corrige en una entrega posterior.

## 6. Esquema y migración (aditiva; revierte con `DROP INDEX`/`DROP FUNCTION`/`DROP COLUMN`)
- `CREATE EXTENSION IF NOT EXISTS pg_trgm; CREATE EXTENSION IF NOT EXISTS unaccent;` dentro de `DO … EXCEPTION WHEN insufficient_privilege OR SQLSTATE '0A000'` (si faltan extensiones o `tcg_fold`, la migración termina en NOTICE, la app arranca, el difuso responde `none` y `demand-match` vuelve al comportamiento previo matched/none sin fallar el job).
- `CREATE FUNCTION tcg_fold(text) RETURNS text LANGUAGE sql IMMUTABLE PARALLEL SAFE` (envoltorio inmutable de `lower(unaccent(…))` + colapso de espacios; `unaccent` solo no es inmutable).
- `CREATE INDEX "Card_name_fold_trgm_idx" ON "Card" USING gin (tcg_fold(name) gin_trgm_ops)` (sin `CONCURRENTLY`: Prisma migra en transacción; tabla de decenas de miles de filas, bloqueo de segundos).
- `DemandTermMatch.matchedName TEXT NULL`. Sin otras tablas. `schema.prisma` lo toca solo backend tras este contrato.

## 7. Rendimiento y abuso
- **p95 ≤ 150 ms** de `search-assist` (servidor, sin red) y `/catalog/cards` sin empeorar > 10 %; medido con N ≥ 200 peticiones sobre datos del tamaño de producción; `EXPLAIN` debe mostrar `Bitmap Index Scan` sobre el índice trigram.
- **Carga extra (`in_stock`):** +1 llamada por búsqueda ≥ 3 letras. Caché en proceso 60 s por `fold(q)` (≤ 500 llaves) absorbe repeticiones; el front además memoiza por término en la sesión y llama solo con búsqueda asentada (§3). Throttle 60/min/IP. **Anti-sobrecarga (backend):** single-flight por llave normalizada (`fold(q)`); tope global de 4 cómputos concurrentes con cola de 16 y espera máx. 1 s; cubeta global de 600 cómputos en frío/min (los aciertos de caché no cuentan). Saturación ⇒ `503 BUSY_TRY_AGAIN` con `Retry-After: 1` (única excepción a «nunca 5xx» de BUS-8, solo por saturación; fallos internos siguen siendo `200 none`). El front trata `429` y `503` igual (§3). p95 ≤ 150 ms también para `in_stock`; la consulta de stock/no-stock usa los mismos índices (sin barrido completo).
- Sin regex ni `LIKE` con texto del usuario en el difuso; todo parametrizado (`Prisma.sql`); `%`, `_` y `\` literales. `statement_timeout` 500 ms por consulta; `LIMIT 50` de candidatos; caché acotada contra amplificación.

## 8. Criterios de aceptación
**Backend**
- **BUS-1** `/catalog/cards` sin parámetros nuevos ni cambio de respuesta; `geng`, `Gengar`, `gengar ex`, `charizar`, `pikach` devuelven lo mismo que hoy (3/3/1/2/41 sobre el fixture equivalente).
- **BUS-2** `search-assist` solo difuso si la subcadena dio 0; mismo `fold` en TS y SQL (prueba de paridad con ≥ 20 cadenas: acentos, mayúsculas, espacios).
- **BUS-3** `gengarr`, `gnegar` y `gegnar` ⇒ `did_you_mean` «Gengar» con `inStockCount` correcto; matriz real de 19 nombres sin falsos positivos nuevos; p95 ≤ 150 ms intacto; `Mew` sin stock ⇒ `out_of_stock`.
- **BUS-4** `q` < 4 caracteres ⇒ sin difuso; umbrales por longitud de §1 con casos límite (4, 5, 6, 9, 10).
- **BUS-5** Empate ⇒ `alternatives` ≤ 3 y `suggestion:null`; nunca se corrige con duda.
- **BUS-6** `bulbasaur` ⇒ `out_of_stock` con `notForSale` ≤ 12; el DTO NO contiene precio, disponibilidad ni `inventoryItemId` (prueba de lista blanca).
- **BUS-7** Basura (`xyzqw`) ⇒ `none`; con stock primero en candidatos.
- **BUS-8** Fallo de extensión/timeout ⇒ `200 none`, nunca 5xx (salvo `503 BUSY_TRY_AGAIN` por saturación, BUS-32); log sin el texto buscado.
- **BUS-9** `q` > 200 ⇒ 400; 61–200 se recorta; 6 palabras / 24 letras por palabra.
- **BUS-10** Inyección: `'; DROP TABLE "Card";--`, `%`, `_`, `\`, NUL, emoji y control Unicode no alteran la consulta ni actúan como comodín.
- **BUS-11** ReDoS/costo: entradas de 60 caracteres repetitivas y 1,000 `q` distintos/min no exceden el p95 de §7 ni crecen la caché más allá de 500; throttle ⇒ `429`.
- **BUS-12** p95 ≤ 150 ms con N ≥ 200 y `EXPLAIN` con Bitmap Index Scan, evidencia en `docs/STATUS.md`.
- **BUS-13** Migración aditiva de §6 aplica y revierte limpia; sin permiso de extensión la app arranca.
- **BUS-14** C-EQ-1: el censo `enum-query-axes` incluye la fila de `q` de `search-assist` y está verde.
**Demanda**
- **BUS-15** Un término con ≥ 1 pieza a la venta hoy no sale en huecos ni en CSV; sale en `covered` con `inStockCount`.
- **BUS-16** `gengar`, `eevee`, `sylveon`, `charmander`, `psyduck`, `cubone` van a `covered` (3/3/2/2/1/1 hoy); `bulbasaur`, `ditto`, `jolteon` quedan como hueco `kind:'pokemon'` con `catalogCount` y no como «término sin carta».
- **BUS-17** `gengarr` se suma bajo «Gengar»; `demand-match` y `search-assist` comparten el módulo de matching (una implementación).
- **BUS-18** `search-miss` solo para `none` y `out_of_stock`; `did_you_mean` con resultados no registra; `term` = nombre exacto si resolvió.
- **BUS-19** Diagnóstico de §5 ejecutado y reportado `k/N` por clase C1/C2/C3/I en `docs/STATUS.md` **después** de publicar (devops/dueño con acceso a la BD); no bloquea la publicación (solo explica búsquedas pasadas).
**Frontend**
- **BUS-20** Búsqueda con término ≥ 3 letras ⇒ UNA llamada a `search-assist` (sin bucle; con o sin resultados), en paralelo al listado; < 3 letras ⇒ ninguna; ES/EN completos.
- **BUS-32** (backend) `gengar` ⇒ `in_stock`, `suggestion` Gengar con conteos y `notForSale` ≤ 12 sin ninguna carta con stock, las del nombre escrito primero; término sin cartas sin stock ⇒ `in_stock` con `notForSale: []`; `xyzqw` ⇒ `none`; `in_stock` sin difuso; DTO en lista blanca (BUS-6/30); p95 de §7; throttle 61.ª/min/IP ⇒ `429`; 20 peticiones simultáneas con la misma llave ⇒ 1 cómputo (single-flight); carga con llaves distintas ⇒ máx. 4 concurrentes, cola 16, espera ≤ 1 s, cubeta 600/min, y el exceso ⇒ `503 BUSY_TRY_AGAIN` + `Retry-After: 1` (nunca cuelga ni 500).
- **BUS-33** (frontend) `gengar`: rejilla ① con las 3 con stock + separador + ② «Avísame cuando llegue» con las no vendibles; sin banner; sin precio/«Disponible»/carrito en ②; `notForSale` vacío, error, timeout, `429` o `503` con resultados ⇒ solo ①, sin error visible (un reintento silencioso si `Retry-After` ≤ 5 s); sin resultados y con fallo ⇒ «Inténtalo de nuevo» neutro, sin `search-miss`; llamada solo con búsqueda asentada (800 ms/Enter/blur), 0 llamadas mientras se teclea; `did_you_mean`/`out_of_stock` sin regresión.
- **BUS-34** (qa) `in_stock` nunca dispara `search-miss`; E2E invitado y cliente con «Avísame» desde ② en una búsqueda con resultados; una sola llamada por búsqueda (conteo de red) y ninguna con 2 letras ni por prefijo al teclear «gengar» (1 llamada tras 800 ms); `429`/`503` ⇒ ① intacta y un solo reintento; fallo con 0 resultados ⇒ «Inténtalo de nuevo» y 0 `search-miss`; ráfaga de carga de BUS-32 verificada de forma independiente.
- **BUS-21** `did_you_mean`: aviso, resultados del nombre exacto y enlace para volver a lo escrito; sin reemplazo silencioso.
- **BUS-22** `out_of_stock`: sin precio, sin «Disponible», sin «Agregar al carrito»; etiqueta «No disponible por ahora».
- **BUS-23** «Avísame»: con sesión crea 1 deseo (2 clics ⇒ 1 fila, `409` tratado); invitado ⇒ login con retorno y alta automática; `422 WISHLIST_LIMIT_REACHED` tratado.
- **BUS-24** El texto buscado se pinta escapado (sin `dangerouslySetInnerHTML`); `search-miss` solo según §3.
**QA**
- **BUS-25** Matriz sobre producción de solo lectura: los casos medidos del encargo (3/0/41…) + `gnegar`, `GENGAR`, `Gengár`, `bulbasaurr`, `xyzqw`, cadena de 61 y 201 caracteres; resultado `k/N`.
- **BUS-26** E2E: invitado y cliente en `bulbasaur`; invitado ⇒ login ⇒ deseo creado; sin precio visible en ninguna tarjeta no vendible.
- **BUS-27** Reporte de Demanda tras el cambio: sin términos ya a la venta como hueco; CSV coherente.
- **BUS-28** `/catalog/cards` p95 antes/después con N declarado.
**Seguridad**
- **BUS-29** Inyección y abuso de §8 BUS-10/11 re-ejecutados de forma independiente; sin eco de `q` en respuestas ni logs.
- **BUS-30** Lista blanca de DTO (`notForSale`, `covered`, fila `pokemon`): sin PII, sin IDs internos de inventario, sin texto libre.
- **BUS-31** Endpoint público: throttle, límites de tamaño, `statement_timeout` y degradación a `none` verificados; `search-miss` conserva sus límites (≤ 80, 1 KB, 429).
