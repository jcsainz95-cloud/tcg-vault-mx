# Anexo de contrato: Meta Battle Decks, Pokémon de otra edición (§DECKS-POKEMON)

Regla y razones: `docs/DECISIONES.md` §DECKS-POKEMON. Extiende `§DECKS-NOMBRE.7` sin cambiar la forma de los Entrenadores.
Rutas afectadas (solo forma de respuesta, todas públicas, sin ruta nueva): `GET /decks-meta`, `GET /decks-meta/:slug`, `POST /decks-meta/paste`.

## 1. Esquema (aditivo, 1 migración)
`Card` gana `playKey String?` e índice `@@index([playKey, regulationMark])`. Nada más (`regulationMark` y `legalStandardRaw` ya existen, `schema.prisma:1104-1105`). Sin tabla nueva.
- **Valor:** `pk1:` + los primeros 32 hex de SHA-256 de la cadena canónica (función pura `playKeyOf`, junto a `contentKeyOf`, `promo-collection-link.ts:20`). El prefijo `pk1:` versiona la receta: si cambia, `pk2:` y se rellena de nuevo.
- **Cadena canónica** (cada texto con `normalizeCardName`, `card-name-equiv.ts:29`; separadores `\u001f` entre campos y `\u001e` entre elementos): nombre; HP; `rules` (texto de regla, p. ej. la de «ex»); habilidades en orden impreso (nombre, texto); ataques en orden impreso (nombre, costo en orden impreso, daño, texto de efecto). La marca NO entra en el hash: se compara aparte (`regulationMark` igual) para poder explicar el motivo de un rechazo.
- **`null` (no equivalente, seguridad primero)** si: `supertype ≠ 'Pokémon'`; HP vacío; sin ataques ni habilidades; algún ataque o habilidad sin nombre; alguna habilidad sin texto; el payload no trajo `attacks`/`abilities` tipados completos. Una carta con `playKey = null` ni ofrece ni recibe equivalentes.
- **Fuente:** el payload de pokemontcg.io que ya se descarga (`attacks[{name,cost[],damage,text}]`, `abilities[{name,text,type}]`, `rules`, `hp`; hoy `pokemontcg-io.client.ts:43-45` solo los tipa por nombre: se amplía el TIPO, cero requests nuevos). Scrydex: **NO MEDIDO**, no se usa. El texto no se guarda en BD: solo la huella.
- **Escritura:** `catalog-sync.upsertCards` (junto a `contentKey`, `catalog-sync.service.ts:1902`) calcula `playKey` una vez por carta al importar o refrescar; con no-degradación (una huella `null` nueva no borra una válida; una distinta SÍ la reemplaza: errata). Nunca en una lectura pública.
- **Relleno (AUTO):** servicio hermano de `CatalogContentKeyBackfillService` (mismo patrón: set a set, reanudable, estado en `CatalogAutoStateService`, job cada 15 min, tope de fallos por set y reintento 24 h). Candidatas: `supertype='Pokémon' AND playKey IS NULL` en sets no `tcgcsv:`. Escribe solo `playKey` y, si estaban `null`, `regulationMark` y `legalStandardRaw` (no degradación). Termina solo; un set sin texto en la fuente queda con `null` y cuenta como «no equivalente», sin lista humana. Mientras no corre, la función está dormida (§2): cero efecto visible.

## 2. Regla de equivalencia (función pura en `card-name-equiv.ts`)
`isPlayEquivalent(exact, cand, legalMarks)` es verdadera solo si TODO: ambas con `playKey` no nulo e iguales; `regulationMark` no nula e igual; la marca ∈ `legalMarks`; `legalStandardRaw ≠ 'Banned'` en la candidata; `cand.id ≠ exact.id`; `supertype='Pokémon'`; la línea es `matchStatus='matched'`. Igual que Entrenadores: pieza raw NM publicada, sin sello ni liga, idioma `en` o `es`.
- **`legalMarks` (AUTO):** (1) si el dial `decks_standard_marks` (`ConfigSetting`, arreglo JSON de letras, p. ej. `["H","I"]`; ausente o `[]` ⇒ derivar) existe, manda (atajo para el dueño o devops, nunca obligatorio); (2) si no, se DERIVA: marcas distintas de las cartas casadas en las listas vigentes de los decks publicados (la fuente, Limitless, solo publica listas Standard; una rotación las vacía sola). Una consulta agrupada por lectura, caché en proceso de 10 min. Sin letras en el código. Vacío o consulta fallida ⇒ conjunto vacío ⇒ ningún Pokémon equivale (falla cerrado; Entrenadores siguen).
- **Dial** `decks_pokemon_equiv_enabled` (default `true`, fail-open como `decks_name_equiv_enabled`, `card-name-equiv.ts:8`): `false` ⇒ respuesta idéntica a la de hoy para Pokémon. Y `decks_name_equiv_enabled=false` también lo apaga.
- **Candidatas:** una sola consulta `Card WHERE playKey IN (...) AND regulationMark IN (...)` para todas las líneas Pokémon de todos los decks, más sus piezas dentro del mismo lote de `getSellableRawUnitsByCardIds` (sin N+1; el índice nuevo la sirve).

## 3. Oferta, asignación y suma
Se reutiliza `computeLineOffers` / `buildEquivalentOffer` (`card-name-equiv.ts:130,203`) sin cambiar su orden: exacta primero, luego equivalentes por precio ascendente (empate: `en` antes que `es`, luego folio), una pieza nunca va a dos líneas del mismo deck. `equivByCard` ahora también se llena para líneas Pokémon. `availableQty`, `availableCount` (listado) y «PIEZAS DISPONIBLES» suman las equivalentes; `fromPriceMxnCents` sigue siendo el de la primera pieza ofrecida.

## 4. DTO (aditivo)
`alternates[]` conserva su forma (`decks-meta.dto.ts:53-75`); cada bloque gana dos campos opcionales: `basis?: 'name' | 'play'` (ausente ⇒ `'name'`; los Entrenadores no cambian ni un byte) y `regulationMark?: string` (solo `basis:'play'`). Mezcla de ediciones: un bloque por edición, orden de oferta; el front rotula «otra edición (SET NÚM)» con el precio de cada bloque (`unitPriceMxnCents`) y, si hay varios, los lista todos. Sin campos nuevos en la línea.

## 5. Carrito, paquete de energías y descuento
- «Agregar de jalón» manda `unitInventoryItemIds` (piezas reales, exactas más equivalentes): sin código nuevo en `orders`.
- `pullToken` firma esa misma unión (`decks-meta.service.ts:310`). **P-EN-4 (DECISIONES:115) queda igual: «el deck está en el carrito» ⇔ todos los ids firmados ∈ petición** (`energy-bundle.ts:258`); una pieza equivalente cuenta como carta del deck porque va firmada. Quitar o cambiar una equivalente por otra ⇒ `deck_incomplete`, como hoy con Entrenadores. `insufficient_stock` y `not_offered` del paquete no cambian (solo cuentan energías).
- Descuento del deck 5 %/3 % (`HECHOS.md:90`): **NO MEDIDO**, no apareció implementado en `backend/src/modules/orders` (Grep `5 ?%|0\.05`, 0 aciertos). Regla propuesta: una línea completada con equivalentes cuenta como completa y la base es el precio real de las piezas en el carrito. Backend debe localizar dónde vive y confirmar; si no existe, nada que cambiar.
- Si una equivalente se agota a medias: faltante vigente, sin código de error nuevo.

## 6. Criterios de aceptación (medibles)
- **CA-DP-1** Dragapult ex TWM 130 q=3, exacta 2 piezas, PRE 73 y ASC 160 con misma huella y marca legal, 1 pieza NM cada una ⇒ `availableQty=3` («3 DE 3»), la más barata de PRE/ASC primero, `alternates[0].basis='play'`.
- **CA-DP-2** Drakloak TWM 129 sin stock exacto + PRE 72 con huella y marca iguales ⇒ suma PRE 72 (`alternates[0].setCode='PRE'`, `number='72'`).
- **CA-DP-3** Negativo: Drakloak swsh2-90 (mismo nombre, otro texto o marca) ⇒ 0 piezas ofrecidas; la línea sigue «NO LA TENEMOS». Variantes del negativo: HP distinto, un ataque con otro daño, otro costo, habilidad con otro texto ⇒ no equivale (rojo→verde por campo).
- **CA-DP-4** Marca no legal: candidata con huella igual y `regulationMark` fuera de `legalMarks` (dial o derivadas) ⇒ no cuenta; `legalStandardRaw='Banned'` ⇒ no cuenta; `legalMarks` vacío ⇒ no cuenta.
- **CA-DP-5** Texto faltante: carta con `playKey=null` (habilidad sin texto, sin ataques) ni ofrece ni recibe equivalentes.
- **CA-DP-6** Entrenadores: toda la suite §DECKS-NOMBRE (CA-1..CA-11) pasa sin cambio; `alternates` de un Entrenador sin `basis` (diff = 0); con `decks_pokemon_equiv_enabled=false` la respuesta de Pokémon es idéntica a la anterior.
- **CA-DP-7** Mezcla visible: exacta 1 + PRE 1 + ASC 1 con q=3 ⇒ 2 bloques `alternates` en orden de oferta, cada uno con su precio; `Σ qty + exactas = availableQty`.
- **CA-DP-8** «Agregar de jalón» con equivalentes: `unitInventoryItemIds` incluye ids de piezas PRE/ASC; con el paquete de energías, el carrito con TODOS esos ids ⇒ `bundle`; faltando uno ⇒ `deck_incomplete`.
- **CA-DP-9** Listado = detalle (`availableCount`, `fromPriceMxnCents` coinciden con la suma del detalle; ninguno baja) y queries de `GET /decks-meta` constantes en el nº de decks (≤ +2 vs hoy: candidatas y marcas).
- **CA-DP-10** `playKeyOf` determinista: mismo contenido de Drakloak sv6-129 / sv8pt5-72 / me2pt5-159 (marca H) ⇒ misma huella; swsh2-90, swsh8-129, swsh12-88 ⇒ distinta (con los datos reales del proveedor, medidos por qa; si el proveedor trae textos distintos en las tres «iguales» ⇒ hallazgo, no se relaja la regla).
- **CA-DP-11** Relleno: tras el job, `k/N` de Pokémon con `playKey` no nulo reportado; segunda corrida ⇒ 0 escrituras; `upsertCards` sin texto no borra una huella válida.
- **CA-DP-12** Sin datos de la BD escritos por lectura pública: `MetaDeckCard.matchedCardId` idéntico antes y después (diff = 0).
