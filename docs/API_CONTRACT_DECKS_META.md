# API_CONTRACT_DECKS_META · Meta decks (anexo): «Publicar ahora», reporte (§DECKS-TOP-FUENTE, backend 3b60e538) y §PEGAR-LISTA

Convenciones del contrato principal (`API_CONTRACT.md`): errores `{error:{code,message}}`, auth por cookie, dinero n/a.

## 1. POST `/admin/jobs/decks-meta-refresh` · `vault_operator` (solo `dryRun:true`) y `super_admin` (ambos)
- Request: `{dryRun?: boolean}` (default false). `dryRun:false` con `vault_operator` ⇒ 403 `FORBIDDEN` (conserva el ensayo que el operador ya tenía; no gana publicar).
- 202 `{jobId: uuid, status: 'queued'|'running', deduped: boolean}`.
- Idempotente solo con el MISMO `dryRun`: si hay un job en cola/corriendo del mismo tipo devuelve ESE (`deduped:true`); si no hay, crea uno (`deduped:false`).
- Si hay un job en curso de OTRO tipo ⇒ 409 `REFRESH_BUSY` con `{runningJobId, runningDryRun}` (no se encola, no se devuelve el ajeno).
- Auditoría: `jobs.decks_meta_refresh.run`.
- No es síncrono (una corrida mide ~1-2 min; un proxy cortaría la petición). El job semanal BullMQ no cambia.

## 2. GET `/admin/jobs/decks-meta-refresh/:jobId` · `vault_operator` (solo jobs `dryRun:true`; otro ⇒ 404) y `super_admin`
- 200 `{jobId, status: 'queued'|'running'|'done'|'failed', dryRun: boolean, enqueuedAt: ISO, startedAt: ISO|null, finishedAt: ISO|null, result: RefreshRunResult|null, error: string|null}`; `error` ≤ 300 caracteres.
- `result` solo con `done`; `error` solo con `failed`.
- 404 `NOT_FOUND`: el id no existe, o el servidor reinició (la cola es en proceso, últimos 20). El front trata 404 como «perdido: ver último reporte».
- 400: `:jobId` no es uuid.
- Front: sondea cada 3 s hasta `done|failed`; texto «~1-2 min». Tope de sondeo 5 min (luego «tarda más de lo normal; revisa el último reporte»); se cancela al salir de la página. Fallo de red en el sondeo ⇒ reintentar el sondeo (no abortar); si luego responde 404 ⇒ «El servidor se reinició; vuelve a intentarlo» (nunca «red con Limitless»). 409 `REFRESH_BUSY` ⇒ «Hay un ensayo en curso; espera a que termine» (o «publicación» según `runningDryRun`). Un `done` con `dryRun:false` sin publicar ⇒ «no se publicó: algún chequeo no pasó»; esto ya no puede confundirse con un ensayo ajeno.

## 3. Reporte `RefreshRunResult` (cambios aditivos)
- `delistedSlugs: string[]`: slugs despublicados en esta corrida por `missedRuns` ≥ 3 (vacío si ninguno).
- Canario C6 «índice parseable»: filas válidas de `/decks` ≥ `minDecks`; clave i18n nueva en el front.
- C2 «fuera de banda» = fuera de banda ≤ 40 % (env `META_CANARY_OUT_OF_BAND_MAX_RATIO`, default 0.4); sobre el umbral ⇒ NO_PUBLISH + aviso.
- `source: 'decks-index'|'home-fallback'` según §DECKS-TOP-FUENTE punto 4.

## 4. §PEGAR-LISTA · Ninguna carta se pierde sin aviso (2027-01-01; publicar antes del 18-ene-2027; sin `schema.prisma` ni endpoint nuevo)

### 4.1 Código de set que acepta el parser de texto (`deck-list.parser.ts`)
`CARD_LINE` sigue siendo `cantidad nombre CÓDIGO número`; solo cambia CÓDIGO:
- 2 a 5 letras o dígitos con al menos una letra (`TWM`, `30C`, `N1`, `G2`; misma regla que `SET_SEARCH_KEY_RE`, así un set nuevo no pide cambios), o
- con un guion: `[A-Za-z]{1,4}-[A-Za-z0-9]{1,4}` (`PR-SV`).
No cambian: número, nombre, `BASIC_ENERGY_LINE` ni el grupo por sección. Todo lo que hoy casa se parte igual. Un código que no existe sigue siendo `unmatched_set` (se ve «no identificada»). `parseDeckListHtml` (semanal) no se toca.

### 4.2 Clave compartida (`deck-matcher.service.ts`)
Solo cuando hay 2 o más candidatas por código + número:
1. Se conservan las de `foldSearchText(card.name) === foldSearchText(line.name)` (igualdad exacta, no «contiene»; texto plegado vacío no cuenta).
2. Queda exactamente 1 ⇒ `matched` con esa carta. Quedan 0 o 2+ ⇒ `ambiguous`, como hoy.
Con 1 sola candidata NO se mira el nombre (conducta actual). Nunca se prefiere un set sobre otro. Vale para los cuatro usos del matcher. `matchCover` no cambia de código: su nombre es sintético (`30C-43`), así que una portada en número que choca queda `ambiguous` y el deck sigue sin esa portada.
Efecto en dinero: una línea que pasa de `ambiguous` a `matched` entra al piso jugable (`decks-floor*`); es lo buscado.

### 4.3 `POST /decks-meta/paste` · público · respuesta (aditiva)
- 200 `{groups, skippedLines: {line: number, text: string}[], skippedCount: number}`. Siempre presentes (`[]` y `0` si no hubo).
- `parseDeckList` devuelve además las descartadas. Se reporta TODA línea no vacía que no produjo carta ni energía, **empiece o no por dígito**, salvo encabezados y pies, comparando la línea ENTERA recortada (sin distinguir mayúsculas):
  - `^#{0,2}\s*(Pok[eé]mon|Trainers?( Cards)?|Entrenador(es)?|Energy( Cards)?|Energ[ií]as?)\s*[:\-]?\s*\(?\d*\)?$`
  - `^(Total( Cards)?|Total de cartas|Cartas totales)\s*[:\-]?\s*\d+$`
  - `^\*{3,}.*\*{3,}$`
  Un encabezado no reconocido aparece en el aviso (preferible a callar una carta). Así `Energy Switch SVI 173` sin cantidad se reporta.
- `line` = número de línea desde 1 (contando vacías). `text` = línea recortada, máx. 120 caracteres (si corta, 119 + `…`). `skippedLines`: las primeras 50. `skippedCount`: el total real.
- Ninguna carta ni energía (aunque haya descartadas) ⇒ 422 `DECK_LIST_UNPARSEABLE`, sin cambios y sin detalle de líneas. Más de 20 000 caracteres ⇒ 400, sin cambios. El texto pegado no se guarda ni se registra en logs.
- `POST /admin/decks-meta` (curaduría manual): su respuesta no cambia en este lote; recibe 4.1 y 4.2. Residuo: ahí una línea ilegible aún se omite sin aviso.

### 4.4 Pantalla `/decks-meta/pegar`
Con `skippedCount > 0`: `Banner variant="warning"` ENCIMA de los resultados, con título, cuerpo, la lista (`Línea N: texto`, como texto plano) y, si `skippedCount > skippedLines.length`, la frase final. Campos ausentes (front publicado antes que el back) ⇒ sin aviso. «Limpiar» lo quita. Claves `decksMeta.paste.*`:

| Clave | es | en |
|---|---|---|
| `skippedTitle` | `{count, plural, one {No pudimos leer # línea} other {No pudimos leer # líneas}}` | `{count, plural, one {We couldn't read # line} other {We couldn't read # lines}}` |
| `skippedBody` | `Lo que ves abajo no incluye esas líneas. Escribe cada carta así: cantidad, nombre, código del set y número. Por ejemplo: 4 Dragapult ex TWM 130. Corrígelas y vuelve a ver la disponibilidad.` | `The results below don't include them. Write each card like this: quantity, name, set code and number. For example: 4 Dragapult ex TWM 130. Fix them and check availability again.` |
| `skippedLine` | `Línea {line}: {text}` | `Line {line}: {text}` |
| `skippedMore` | `{count, plural, one {Y # línea más.} other {Y # líneas más.}}` (`count` = total − mostradas) | `{count, plural, one {And # more line.} other {And # more lines.}}` |

El texto del 422 (`errors.DECK_LIST_UNPARSEABLE`) ya existe en es y en; no cambia.

### 4.5 Criterios de aceptación
Fixtures: sets `MEW30` y `CLASSIC30`, ambos `ptcgoCode='30C'`; `MEW30` #66 «Mew ex», #64 «Mewtwo ex», #154 «Gengar ex», #43 «Pikachu»; `CLASSIC30` #43 «Uxie»; set `PR-SV` con #1 (cualquier nombre).
1. `1 Mew ex 30C 66`, `1 Mewtwo ex 30C 64`, `1 Gengar ex 30C 154` ⇒ las tres `matched`, `skippedCount` 0.
2. Un código `PR-SV`, y códigos `N1`, `N3`, `G2`, se parsean; `PR-SV 1` casa.
3. `1 Pikachu 30C 43` ⇒ Pikachu de `MEW30`; `1 Uxie 30C 43` ⇒ Uxie; `1 Mew 30C 43` ⇒ `ambiguous`. Dos candidatas con el mismo nombre ⇒ `ambiguous`.
4. `matchCover({setCode:'30C', number:'43'})` ⇒ `ambiguous`, `card:null`.
5. Lista `Pokémon: 3` / `1 Mew ex 30C 66` / `Mew ex 30C 66` / `4x Ultra Ball SVI 196` / `Energy Switch SVI 173` / `8 Basic Fire Energy` / `Total Cards: 60` ⇒ `skippedCount` 3 (líneas 3, 4, 5); encabezado, energía y pie no se reportan.
6. Solo `hola mundo` ⇒ 422. 60 líneas ilegibles + 1 válida ⇒ 200, 50 entradas, `skippedCount` 60. Línea de 300 caracteres ⇒ `text` de 120.
7. Los casos actuales de parser y matcher siguen verdes (nombres con espacios y apóstrofes, `TG12`, `004`↔`4`, energías sin código). Los 20 decks públicos (470 `matched`, 25 energía básica) no cambian.
8. Front: con descartadas se ve el aviso en es y en; con `0` o sin los campos, no.

### 4.6 Reparto y gates
- `backend`: 4.1 a 4.3 (parser, matcher, `paste`, DTO) y criterios 1 a 7. Sin migración ni job.
- `frontend`: 4.4, tipo `DeckMetaPasteResponse`, fixture de `pasteDeckList`, criterio 8.
- Gates: `qa` y `seguridad-lead` (toca el piso de precio).
- Regla AUTO: corre en cada petición y en el refresco semanal ya existente; sin proveedor nuevo; lo dudoso queda `ambiguous` o se avisa al visitante; los códigos salen del catálogo.
- Fuera de lote: el buscador con claves compartidas (KEY-1).
