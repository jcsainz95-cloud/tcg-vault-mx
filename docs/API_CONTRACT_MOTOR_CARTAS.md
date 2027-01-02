# §MOTOR-CARTAS lote 1 · Expansiones nuevas desde TCGCSV y `CardSet.game`

Sí del dueño: «Empieza» (2027-01-02). Toca `catalog` y `pricing` (dinero) ⇒ gates `qa` y `seguridad-lead`.
Sustituye, solo en lo que aquí se dice, la guardia «lista viva de pokemontcg.io» de `docs/specs/P_PROMOS.md` y `docs/specs/AUTO_CATALOGO.md` §A/§F.
Fuera de este lote: números de producto viejos (2), otros juegos (3), buscador/filtros/alta por juego (4), copia de fotos (5).

Rutas abreviadas: `cat/` = `backend/src/modules/catalog/`, `pr/` = `backend/src/modules/pricing/`, `jobs/` = `backend/src/jobs/`.

## Backend

### B1. Esquema (migración aditiva, sin borrar ni renombrar)
```prisma
enum Game { pokemon lorcana one_piece riftbound }
model CardSet {
  game       Game    @default(pokemon)  // + @@index([game])
  tcgcsvKind String? // null = set nacido en pokemontcg.io | 'promo' | 'expansion'
}
```
- `game` vive **solo en `CardSet`**: toda `Card` y `SealedProduct` tienen set obligatorio (`schema.prisma:1007-1008,1046-1047`), así la carta deriva el juego y no puede contradecir a su colección. Ningún DTO lo expone en este lote; ninguna consulta pública filtra por él. Por eso no tiene línea en `API_CONTRACT.md` §0: la gana el lote 4, cuando viaje por la API.
- Relleno: `game='pokemon'` por el default; `tcgcsvKind='promo'` donde `externalId LIKE 'tcgcsv:%'`.
- **Unicidad entre juegos (para que el lote 3 no rehaga).** `CardSet.externalId`, `Card.externalId`, `CardProduct.tcgplayerProductId` y `SealedProduct.tcgplayerProductId` son `@unique` (`schema.prisma:931,1009,1045`). Pokémon conserva `tcgcsv:<id>`. Los helpers `tcgcsvSetExternalId`/`tcgcsvCardExternalId` (`cat/tcgcsv-card-name.ts:17-18`) ganan `game` (default `pokemon`) y para los demás producen `tcgcsv:<game>:<id>`: el `externalId` no depende de que TCGplayer no repita números.
- `groupId` y `productId` son globales: **MEDIDO 2027-01-02** en TCGCSV, categorías 3, 68, 71 y 89 completas (348 grupos, 47,207 productos): 0 `groupId` y 0 `productId` repetidos. Aun si chocaran, un producto ya ligado nunca se sobrescribe (`cat/tcgcsv-set-import.service.ts:323-340`): se omite y se reporta.
- Obligación anotada para el lote 3: los importadores escriben `game` explícito; la guardia de identidad (B4) y la clave `ptcgoCode` (`cat/tcgcsv-set-import.service.ts:263-266`) se acotan por juego. La guardia nace ya filtrando `game`.

### B2. Interruptor y apagón
- Ajuste `catalog_source` (`ConfigSetting`, por `PUT /admin/settings`, auditado, `super_admin`): `tcgcsv` (**default**) | `pokemontcg_first` (reversa sin publicar).
- `POKEMONTCG_SUNSET_DATE` (constante `2027-03-01` UTC; env la sobrescribe, sirve para pruebas).
- Modo efectivo: `hoy >= sunset ? 'tcgcsv' : catalog_source`. Desde el apagón `PokemonTcgIoClient` y `PokemonTcgIoProvider` responden «retirado» **sin abrir red**, sin reintentos y sin esperas. Nadie tiene que hacer nada.
- `tcgcsv` = **cero llamadas de catálogo** a pokemontcg.io desde el despliegue. No se espera al 1 de marzo.

### B3. Qué hace cada función que hoy llama a pokemontcg.io (modo efectivo `tcgcsv`)
| Función (evidencia) | Comportamiento |
|---|---|
| `remoteSets` (`cat/catalog-sync.service.ts:533`) | Lista los sets locales, incluidos `tcgcsvKind='expansion'` (hoy `:543` los quita). `degraded:false`, `source:'local'` |
| `sync(setId)` (`:594`, `:1585`) | Acepta además `^tcgcsv:\d+$`. Expansión TCGCSV: reimporta (B6). Set de pokemontcg.io: solo `refreshVariants` (TCGCSV). Set de promos `tcgcsv:` o id desconocido: noop (las promos las reimporta el barrido diario o su import). Nunca 502 |
| `sync` por fecha (`:623`), `backfill` (`:797`) | Corre el paso de expansiones (B5). Sin candidatos: contadores en 0, sin error |
| `syncAll` (`:1041`) | `remote=[]`, sin `getSets`. No agrega `missing_remote` (`:1099`). Corre grupos TCGCSV (promos + expansiones) y la liga |
| Segunda pasada (`:1232-1301`) | Solo filas TCGCSV (promos y expansiones); `runPatient` no se usa |
| `importSet` de las 6 promos viejas (`:1158-1159`) | No corre. Sus cartas quedan como están. Cada barrido diario corre el resolver TCGCSV (productos y precios) sobre las que existan en local con cartas; un fallo cuenta como error del barrido y el job reintenta |
| `liveSetsOrFail` (`cat/tcgcsv-set-import.service.ts:132,174`) | Se elimina. La guardia es B4, contra la base local. `POKEMONTCG_UNAVAILABLE` deja de salir |
| Descubrimiento de promos (`cat/tcgcsv-group-discovery.service.ts:51-75,138`) | «Sets vivos» y sus cartas salen de la base (sets no `tcgcsv:` y sus `Card`). Desaparece `live_unverifiable`. Admitido: grupos de reimpresiones sin equivalente (1938 Alternate Art, 2155 Countdown Calendar) pueden entrar solos (HECHOS 2026-11-09), con las reglas de estabilidad y tope de AUTO-F. Un `publishedOn` renovado **no es fecha de salida**: el importador de promos no escribe `releaseDate` con él |
| `image-repair` (`cat/catalog-image-repair.service.ts:245-254`) | Salta la fuente 1; usa TCGCSV por grupo. Sin grupo: `unresolved`, nunca `upstream` |
| Relleno de `contentKey` (`cat/catalog-content-key-backfill.service.ts:121`) | No-op sin contar fallos. Las cartas TCGCSV traen `contentKey` desde el import |
| `providerFor` raw / `refreshCardPrices` (`pr/pricing.service.ts:2876-2877,3675`) | Ninguna carta `tcgcsv:` se consulta ahí (en cualquier modo). Tras el apagón, `null`/sin filas para todas |
| `set-price-sync` (`jobs/set-price-sync.service.ts:37-55`) | Termina sin red para cartas `tcgcsv:` y tras el apagón; el precio diario viene de `price-ingest` |
| Dial `price_provider = pokemontcg_io` (`pr/price-ingest.service.ts:439,549`) | Desde el apagón se trata como `tcgcsv_singles` (default del código, `settings.constants.ts:611`) y se registra. Valor en producción: **NO MEDIDO**; el orquestador lo lee antes de publicar |

En `pokemontcg_first` todo se comporta como hoy, salvo: la guardia B4 es la local y el paso B5 no corre. Si falla la **lista** de sets de pokemontcg.io, `sync-all` sigue con los pasos TCGCSV, pero el barrido **no es éxito**: suma 1 a `syncAllErrorCount` (no mueve `lastSuccessAt`, el job reintenta, alerta a las 48 h con `sourceDown`), porque en este modo es la única fuente de colecciones nuevas. Los fallos **por set** de la fuente caída no cuentan si el paso TCGCSV no falló.

**Alarmas.** La alerta de 48 h (`cat/catalog-stale-alert.service.ts:60-107`) sigue; en `tcgcsv` solo puede dispararla un fallo de TCGCSV o propio. Su texto nombra pokemontcg.io únicamente si `sourceDown` (`:34-36`), que en este modo es siempre `false`.

### B4. Identidad: nunca duplicar (sin red a pokemontcg.io)
Si ya existe `CardSet` con el `externalId` del grupo, es una actualización. Si no, contra los `CardSet` locales del mismo `game`:
| Señal | Cubierto (no se crea) | Duda (cuarentena) |
|---|---|---|
| I1 El `groupId` ya está en `cardGroupId`, `tcgcsvGroupId`, `pptSetId` o `SealedSetGroup` `set_main` de un set | sí | |
| I2 Fracción de productos numerados ya ligados (`CardProduct` o `Card.tcgplayerId`) | >= 30 % | > 0 y < 30 % **y** solape I4 > 0 (basta una carta). Sin solape, no es duda |
| I3 Nombre sin prefijo de era igual (normalizado) al de un set | sí | |
| I4 Fracción de (nombre+número) igual a las cartas de **un** set con `releaseDate` a ±90 días | >= 30 % | 10-29 % |

- Cuarentena = no se escribe nada, `AuditLog catalog.tcgcsv_group_quarantined` una vez por (grupo, motivos) como `cat/tcgcsv-group-discovery.service.ts:182-197`, y se reevalúa en cada corrida. Sin lista de pendientes ni aviso.
- Import manual (`POST /admin/catalog/import-tcgcsv-set`) de un grupo cubierto **o dudoso**: 409 `TCGCSV_GROUP_COVERED` (`details.reasons[]`), 0 filas escritas. Sin forzado.
- Sentido inverso: `upsertSet` (`cat/catalog-sync.service.ts:1703`) **no crea** un set si coincide por I3 (con fecha ±90 días) o I4 con un set `tcgcsvKind='expansion'`: noop auditado. Amplía `tcgcsvShadowOfPtcgSet` (`:1981-1997`), que hoy solo cubre la lista explícita.
- La semilla 24451 / `mep` (`cat/tcgcsv-importable-groups.ts:17`): si `tcgcsv:24451` existe se actualiza; si no y existe `mep` local, cubierto.

### B5. Qué grupo es una expansión nueva (derivado de la fuente, sin tabla)
Todas:
1. **Piso de `groupId`** (no `publishedOn`: 11+ grupos viejos lo traen renovado). Piso = el menor `groupId` conocido entre los 10 sets más recientes por `releaseDate` que vienen de pokemontcg.io y no son promo. `groupId <= piso` ⇒ se ignora. Sin ningún `groupId` conocido: cuarentena `no_floor`. Medido 2027-01-02: los últimos grupos van en orden de alta (24655 ME04, 24688 ME05, 24722 30th, 24831 ME06, 24955 ME07), con grupos viejos intercalados por encima del piso (24493 e-Reader Sample Cards, 24864 Southeast Asia Exclusives): los paran las reglas 2-5 y B4, y C2 los cubre.
2. **No es promo** (`PROMO_NAME_PATTERN`) ni suplemento: `/japan|\bjp\b|chinese|korean|jumbo|deck|\bkit\b|theme|prize pack|trick or trade|world championship|mcdonald|battle academy|my first/i`.
3. **Forma de expansión**: nombre con prefijo de era `^[A-Z]{2,5}\d{0,2}(pt5|\.5)?:\s` **o** algún producto sin `Number` llamado `/booster (box|pack)/i`.
4. **>= 20 cartas**: números distintos (`normalizeCardNumber`) entre los productos con `Number`, no productos (MEE 24461: 20 productos, 16 cartas, no entra). Hoy ME07, 24955, tiene 0: se ignora hasta que lleguen.
5. **Salida**: `publishedOn` <= hoy (CDMX) y >= el dial `catalog_sync_from_date`. `publishedOn` renovado (`isRenewedPublishedOn`) ⇒ cuarentena.
6. Pasa B4.

Tope: 3 expansiones nuevas por corrida, `groupId` ascendente; el resto, al día siguiente.

### B6. Import de una expansión
- Servicio en `cat/`, mismo candado por grupo y transacción todo-o-nada que `importGroup` (`cat/tcgcsv-set-import.service.ts:196-231`), red antes de escribir.
- **Set**: `externalId=tcgcsv:<groupId>`, `tcgcsvKind='expansion'`, `name` sin prefijo («ME05: Pitch Black» → «Pitch Black»), `releaseDate=publishedOn`, `printedTotal` = denominador más frecuente de los `Number` puramente numéricos, `ptcgoCode=abbreviation` si libre, `pptSetId=groupId`, `tcgcsvGroupId=groupId`, `cardGroupId=groupId` (`via='auto'`), y `SealedSetGroup` `set_main` idempotente.
- `series`: la de un set local cuyo grupo comparte letras de prefijo; si no, el nombre sin prefijo del grupo `XX01:` de esa era; si no, `null`. `logoUrl`/`symbolUrl`: `null`.
- **Una carta por número** (`normalizeCardNumber`, `cat/card-product-resolver.service.ts:757`: sin ceros, igual que pokemontcg.io). Producto base = el que clasifica `set_base` sin paréntesis ni corchete final; empate: menor `productId`. Nombre sin « - NNN/TTT » ni paréntesis/corchetes finales.
- ⛔ No se usa `parseTcgcsvCardName` para decidir qué es carta: está hecho para promos y descarta como `unknown_stamp` cualquier paréntesis desconocido (`cat/tcgcsv-card-name.ts:209-214`).
- Idempotencia: se empareja primero por número dentro del set, luego por `externalId`. Nunca se borra ni se renumera una carta; nunca se degrada un dato a vacío.
- Campos de carta: `number`, `numberSort`, `numberPrefix`, `rarity`, `rarityCanonical`, imagen saneada, `tcgplayerId`, y además (ampliar `getCardProducts`, `pr/providers/tcgcsv-singles.provider.ts:99-117`, que hoy solo saca `Number`/`Rarity`/imagen):
  - `supertype`, en este orden: `Card Type` con «Energy» → `Energy`; `Card Type` de entrenador (Trainer, Supporter, Item, Stadium, Tool, Technical/Secret Machine) → `Trainer`, **aunque traiga HP** (fósiles); con HP → `Pokémon`; si no → `Trainer`.
  - `subtypes`: de `Stage` / `Card Type` (p. ej. `Item`, `Supporter`, `Special`), con los mismos literales que usa pokemontcg.io; `card-name-equiv.ts:67-68` de `decks-meta` depende de ellos.
  - `contentKey` con `contentKeyOf` (`cat/promo-collection-link.ts:20-36`) desde HP, ataques, habilidades y `CardText`.
  - Huecos **aceptados** (medido por backend, me5+me6: `subtypes` 253/261, `contentKey` 238/261). `Tera`/`Ancient`/`Future` no se derivan y falta `MEGA` en una carta: no son funcionales (`decks-meta/card-name-equiv.ts:17-26`; `deck-image.ts:74` solo mira `ex`); solo cambia el texto de la ficha (`CardDetailView.tsx:670`). `Item` donde el archivo dice `Pokémon Tool` (me6 #90, #126): la equivalencia por nombre no las iguala con copias `Pokémon Tool` (`card-name-equiv.ts:71-77`), se ofrece de menos, nunca otra carta. `Special` en energías: la excluye de energía básica (`supply-suggest.logic.ts:77-79`), correcto. `contentKey` distinto: la promo pierde la señal de contenido (`cat/promo-collection-link.ts:72-91`) y queda `low` o sin liga; solo `high` se muestra (`promo-collection-link.service.ts:158`).
- **Productos, variantes y precios**: el importador **no escribe precios**. Tras el commit corre el mismo `CardProductResolverService.resolveCardProductsForSet` que recibe un set de pokemontcg.io (`cat/catalog-sync.service.ts:1642-1649`). Ahí entran patrones, sellos, `structuralFinishes` y precio.
- Crecimiento: cada corrida reimporta **todas** las expansiones TCGCSV (cartas nuevas, imagen, rareza) y vuelve a correr el resolver.

**Job, reintentos, escala (regla AUTO).** Dentro de `catalog-metadata-sync` (diario 01:00 UTC, `jobs/scheduler.service.ts:363-372`), con sus 6 intentos con espera creciente y la segunda pasada. Un grupo que falla no aborta los demás y sí cuenta como error. `summary.expansions[]` = `{groupId,status,created,updated}` (aditivo). Cada colección futura entra sin tocar código ni tablas.

### B7. Consumidores que distinguen `tcgcsv:`
Regla: nuevo `isTcgcsvPromoSet(set)` = `isTcgcsvOrigin(externalId) && tcgcsvKind !== 'expansion'`. Cada consumidor de la tabla debe seleccionar `tcgcsvKind`.
| Consumidor | Hoy con `tcgcsv:` | Debe |
|---|---|---|
| `cat/promo-collection-link.service.ts:56` | lo trata como promo | solo promo; **la expansión es destino de liga** |
| `cat/auto-link-stats.ts:52` (arrastra `catalog-auto-link.service.ts:231,274`, `price-tray.service.ts:75,119-121`, `link-exceptions.service.ts:230`) | `tcgcsv_source`, sin autoenlace | solo promo |
| `cat/link-exceptions.service.ts:147`, `auto-confirm-shadow.service.ts:103` | excluido | solo promo |
| `cat/card-link-confirm.service.ts:90` | vacío | solo promo |
| `cat/card-link-repair.service.ts:285,507,509` | no ligable | solo promo |
| `cat/card-product-resolver.service.ts:153` | `return null` | solo promo |
| `pr/promo-name-correction.service.ts:43` | excluido | solo promo |
| `cat/catalog-sync.service.ts:543` | fuera de la lista degradada | incluir expansión |
| `cat/catalog-sync.service.ts:2075` | fuera de `refresh-variants-all` | incluir expansión |
| `cat/catalog-sync.service.ts:602`, validación `SET_ID_PATTERN` | rechaza `:` | aceptar `^tcgcsv:\d+$` en `sync` y `refresh-variants` |
| `cat/catalog-content-key-backfill.service.ts:66` | excluido | sin cambio (la llave nace en el import) |
| `cat/catalog-image-repair.service.ts:239-273` | imagen desde TCGCSV | sin cambio |
| `cat/tcgcsv-set-import.service.ts:100-129`, `tcgcsv-group-discovery.service.ts` | panel y paso de promos | sin cambio (expansiones van por B5/B6) |

Lo demás no mira el origen y funciona si B6 llena los datos. Cada fila se prueba en C8:
| Función | Depende de |
|---|---|
| Master Set, binder, álbum, valor, portada (`cat/set-value.service.ts:146-150`) | `releaseDate`, `printedTotal`, `series` |
| Orden y filtro por set (`cat/catalog.service.ts:2256-2285`) | `releaseDate`, `name` |
| Buscador, número «123/084», foto (`backend/src/common/card-search.ts:45-51`) | `ptcgoCode`, `printedTotal` |
| Decks (`decks-meta/deck-matcher.service.ts:104-111`) | `ptcgoCode`, `supertype` |
| Sellado por set | `tcgcsvGroupId`, `SealedSetGroup` |
| Precio diario (`pr/providers/tcgcsv-group-match.ts:469`) | `pptSetId` |
| tcgdex/Cardmarket (`pr/providers/tcgdex-set-mapper.ts:51-65`) | `name` sin prefijo, `printedTotal` |

Si el backend encuentra otro consumidor, lo añade a su informe antes de cambiarlo. Si la vista combinada de Master Set depende de una lista de ids, una subcolección TCGCSV sale como set propio (aceptado en este lote).

### B8. Campos que TCGCSV no trae
| Campo | Quién lo usa | Sin él |
|---|---|---|
| `series` | subtítulo del índice Master Set (`MasterSetIndex.tsx:276`), resolución de grupo B3 | se deriva (B6); si `null`, solo el año |
| `logoUrl` / `symbolUrl` | teja de selección (`cat/catalog.service.ts:2273`) / nadie | teja sin logo, como las promos hoy |
| `regulationMark`, `legalStandardRaw` | en `backend/src` solo se escriben (`cat/catalog-sync.service.ts:1899-1930`); no hallé lector | `null`; nada cambia |
| `printedTotal` | ver B7 | se deriva del número |

Que tcgdex dé serie, logo o legalidad de las colecciones nuevas: **NO MEDIDO**. El backend lo mide para me5/me6 y lo reporta; no se implementa en este lote.

### B9. Dinero
- La carta nacida de TCGCSV recibe producto y precio por el **mismo** resolver y el mismo `price-ingest` que las demás. `persistMarketReference` no mira el origen: respeta override manual (`pr/pricing.service.ts:3289-3294`), veredicto de evidencia (`:3247-3252`) y la retención de filas TCGCSV (`:3239`).
- Frenos, árbitro tcgdex, caso de revisión y topes de compra se aplican por carta/acabado, no por origen. El backend lo **demuestra** con C9, incluido el primer precio (sin referencia previa): si el camino del resolver dejara a un primer precio saltarse un freno que sí tiene una carta de pokemontcg.io, es bloqueo.
- Sin precio ⇒ pendiente y no se vende; nunca 0.
- `rarityCanonical` decide reglas de precio: una rareza de TCGCSV que no case con `normalizeRarity` (`backend/src/common/rarity-catalog.ts:152`) se corrige con alias **nuevos**; ningún alias existente cambia.
- Ninguna `Card`, `CardProduct` ni `PriceReference` existente cambia de valor por este lote.

### B10. Reversa
- Sin publicar: `catalog_source=pokemontcg_first` (solo antes del 2027-03-01).
- Revertir el código: las columnas y los sets creados quedan. El código viejo los trata como `tcgcsv:` (promo): visibles, vendibles y con precio, pero sin autoenlace y mal clasificados en la liga promo→colección (`promo-collection-link.service.ts:56`). No se borran datos; no hay migración inversa.

### Riesgo fuera de este lote
Las imágenes ya guardadas apuntan en buena parte a `images.pokemontcg.io` (`frontend/src/app/[locale]/layout.tsx:177-192`). Si ese servidor de fotos se apaga junto con la API (**NO MEDIDO**), se verían rotas. Lo resuelve el lote 5; ver pregunta 2.

## Frontend
Sin pantallas nuevas y nada cambia para el cliente. Solo `es.json`/`en.json` (ambos):
- `errors.TCGCSV_GROUP_COVERED` (`:12311`): «Ese grupo ya está en tu catálogo.»
- Subtítulo del panel de promos TCGCSV en M2 (`:6569`): quitar «que no están en pokemontcg.io».
- `degradedBody`, `missing_remote`, motivo `card_exists_in_pokemontcg` y la nota del dial de precios se quedan (alcanzables en `pokemontcg_first`).
- M2 lista de sets: verificar que un `id` `tcgcsv:<n>` de expansión se pinta y que sus botones funcionan. `degraded:false` ⇒ sin aviso.

## Criterios
Fixtures offline recortados de TCGCSV (grupos, productos, precios) y de `PokemonTCG/pokemon-tcg-data`; se anota la fecha de descarga.
- **C1 Reproducción.** Base con todo menos me5 y me6 → una corrida crea exactamente 2 sets. Pitch Black 120/120 y Delta Reign 141/141 cartas; conjunto de números idéntico; nombre normalizado y `rarityCanonical` iguales en >= 99 % (se listan todas las diferencias). Acabados iguales a los `subTypeName` de TCGCSV (el archivo público no trae precios: **NO MEDIDO** que traiga acabados). Se reporta además `ptcgoCode`, `printedTotal`, `supertype`, `subtypes` y `contentKey` iguales `k/N`.
- **C2 No duplicar.** Base cargada con los 177 sets del archivo y los 222 grupos: 0 `CardSet` y 0 `Card` nuevos, en dos variantes (a) con `groupId`/`productId` ligados y (b) sin ningún producto ligado (salvo los 10 `groupId` del piso). Todo grupo que sí se crearía se lista con su razón (solo vale si el archivo no lo tiene).
- **C3** Segunda corrida: `created=0`. Grupo que crece de 25 a 60 cartas: +35, ninguna borrada.
- **C4** Grupo viejo con `publishedOn` de hoy, deck, promo, 19 numerados y salida futura: 0 sets. El mismo grupo el día de salida con 20: 1 set.
- **C5** `pokemontcg_first`: pokemontcg.io publica un set equivalente a una expansión TCGCSV ⇒ 0 sets nuevos.
- **C6 Apagón.** Con sunset en el pasado y cualquier dial: `sync-all`, `sync`, `backfill`, `remote-sets`, `image-repair`, `set-price-sync`, `price-ingest`, relleno de `contentKey` e `import-tcgcsv-set` ⇒ **0 peticiones** a `api.pokemontcg.io`, 0 errores por esa causa, `lastSuccessAt` avanza, 0 correos.
- **C7** TCGCSV caído: nada se escribe, el job reintenta, la alerta sale solo tras 48 h.
- **C8** Sobre me5 creado por el camino nuevo: aparece en Master Set, binder, filtros por set (por fecha), portada si es el más reciente, buscador por «número/total», pegar lista, sellado por set, barrido diario de precios, autoenlace; y **no** como destino promo.
- **C9 Dinero.** Dos cartas idénticas salvo el origen, misma entrada de precios (incluido primer precio y salto anómalo): mismo precio de venta, misma cotización de compra, mismo tope y mismo caso de revisión. Ningún precio previo cambia tras la migración y una corrida.
- **C10** Migración: todos los sets quedan `game='pokemon'`; las respuestas públicas de catálogo son iguales antes y después (sin expansiones nuevas).

## Preguntas al dueño (con valor por defecto; no frenan la construcción)
1. ¿Mostrar una colección nueva antes de su fecha de salida, en cuanto la fuente publique cartas? **Por defecto: no**, entra el día de salida (evita precios de preventa en compra y venta).
2. Las fotos viejas pueden depender del mismo servicio que se apaga. ¿Adelantamos la copia de fotos propias (lote 5) antes del 1 de marzo? **Por defecto: sí**, medirlo y programarlo antes de esa fecha.
