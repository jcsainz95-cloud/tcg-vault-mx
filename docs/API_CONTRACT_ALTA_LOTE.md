# §ALTA-LOTE · «Alta por lote» en página completa (módulo `inventory`: dinero; qa + seguridad-lead). Una publicación, sin migración
Origen: pedido del dueño («Sí, pásalo») y maqueta aprobada (`.claude/herramientas/maqueta_alta_lote.md`; textos, orden y estados de sus §1-2 son requisito salvo lo dicho aquí). Medidas: `_medidas_alta_lote_p0.md`. Manda la maqueta; si choca con regla de dinero o permisos, gana la regla.

## 1. Página y navegación
- **AL-1** Ruta `/[locale]/admin/m1/alta` (operador y súper-admin). El botón «Alta por lote» navega ahí. `?q=<texto>` llena el buscador. `/admin/m1?addQ=` redirige a ella (los enlaces de `vault-unassigned.ts:283-287` no cambian). **AL-2** Se sale con «← Inventario» en la barra (la maqueta no lo trae), sin pregunta: el lote queda guardado.
- **AL-3** `AddItemModal.tsx` se borra. En `M1View.tsx` solo cambian botón, `?addQ` y el montaje (`:131-133`, `:220-228`, `:418-420`, `:466-468`). `Modal.tsx` no se toca.
- **AL-4 Inventario de lo que hoy hace la ventana.** Pasa a la página: set, buscador (`CARD_SEARCH_MAX`), «Cargar más» (50), `FolioHint`, idioma, versiones de liga y «+ Versión de liga» (`IdsCaptureFields` por línea; HECHOS:288,290), patrón, errores por código y refresco de versión fusionada (`STALE_PRODUCT_CODES`), ubicación (opcional), compra/aportación con su %, regalo, «Vaciar lote», invalidar inventario y «Listas para publicar». El alta de una sola carta es un lote de 1 línea.
  Gradeadas: salen; el paso 1 enlaza «Agregar gradeada» (`AddGradedModal`), que gana ubicación y compra/aportación con %. Se retiran: casilla «Seleccionar varias cartas», aviso de sin foto, `batchToastAllOk`, `batchToastPartial`, `batchPublishNote` (los sustituye «Listo»; antes de borrar claves, `grep` de otros usos) y el resultado «Carta N».

## 2. Pasos «Armar» → «Revisar» → «Listo»
- **AL-5** Como la maqueta, corte ≈860 px. El buscador filtra al escribir (espera 300 ms). Tocar una carta nueva crea línea (1 copia, «Inglés»); tocar una presente suma a su línea más reciente. Copias 1..500 por línea (`dto.ts:58`); tope 200 líneas.
- **AL-6** Versión al nacer: la primera; **si la carta tiene patrones (Poké Ball, Master Ball…), nace «Elige versión»** (sin predeterminado, §BALL-9). Acción nueva «Otra versión» en la línea: crea otra línea de la misma carta.
- **AL-7** Contradicciones. (1) Celular: sin lista en el paso 1 ni «mismo costo» (maqueta; pregunta P-2). (2) Operador: sin sugerido ni «Se venderá en» (regla, AL-11). (3) «Posible repetida» por versión, no por carta. (4) Sin precio de mercado, la compra SÍ sube y queda sin publicar (HECHOS:255); la aportación sin precio no sube (`PRICE_PENDING`). (5) AL-6.
- **AL-8** «Revisa primero», un aviso por línea en este orden: sin versión; sin costo; «Sin precio de mercado: entra al inventario, pero no queda a la venta hasta que lo tenga» (aportación: «no puede subir»); posible repetida. Solo los dos primeros bloquean «Subir», y el tercero en aportación bloquea esa línea (se queda; las demás suben).
- **AL-9** Estados nuevos: cargando (esqueleto en cuadrícula y datos de línea; «Subir» apagado hasta tener la consulta de todas); error de búsqueda o consulta con «Reintentar» (reintenta solo a 2, 5, 15 s); sin resultados = `common.cardSearch`; carta sin foto = marco con nombre; vacío como la maqueta; en 200 líneas, tocar otra carta nueva no agrega y avisa «Llegaste a 200 líneas: sube este lote y arma otro»; subiendo: «Subiendo N de M piezas», controles apagados, botón sin doble toque.
- **AL-10** «Listo»: datos reales por línea (carta · idioma, versión · folios; rango solo si son consecutivos) con «A la venta» o «En inventario, sin publicar: <motivo>». El recuadro de fallas solo sale si hay: nombre, «No subió: <motivo>» y «Corregir» (vuelve a «Revisar» en esa línea). Con fallas pendientes no hay «Armar otro lote» sino «Corregir» y «Vaciar lote».

## 3. Dinero y roles
- **AL-11** Súper-admin: costo prellenado con la compra sugerida (marcado «sugerido»), «Se venderá en», «pagaste» y «se venderán en». Operador: costo **vacío y obligatorio** (teclea lo que pagó), ve «pagaste» (suma de lo suyo), no ve «Se venderá en», «se venderán en» ni sugerido; el servidor no los manda (`inventory-versions.service.ts:171`).
- **AL-12** Costo en centavos enteros MXN por pieza; el campo acepta hasta 2 decimales (`parseCostPesos`); se muestra con el formato de dinero del panel, sin redondear. Mal escrito o vacío = «falta» (no cero). **Cero solo marcando «Fue un regalo o promo (costo $0)»** (`inventory-cost.ts:69-76`). El sugerido sigue a idioma/versión mientras no se haya tecleado otro. **AL-13** «Poner el costo de la primera a todas» copia costo y marca de regalo de la primera línea (vacía ⇒ vacía las demás).
- **AL-14** «Compra» de fábrica (maqueta; hoy es aportación). «Aportación»: costo apagado («lo pone la tienda»), «pagaste» = «—», campo «% aportación en especie» (prellenado con `aportacionPctDefault`, que sale del ajuste del servidor `SettingKey.APORTACION_PCT`, `inventory.service.ts:1055`; no del `'70'` escrito en la pantalla) y se manda `acquisitionPct` **sin** `acquisitionCostCents`. Lo tecleado se conserva por si vuelve a «Compra».
- **AL-15** Totales: en pantalla = copias × valor de la consulta; línea sin precio suma 0 y se anota «N piezas sin precio». `COST_ABOVE_MARKET` y `PHOTO_MARKET_UNAVAILABLE` son solo del alta por foto (`source:'photo'`): este lote no los usa ni los cambia. **Límite declarado:** «Se venderá en» y «se venderán en» salen sin el freno por costo (`COST_FLOOR_OFF`, `inventory-versions.service.ts:164`): un costo que frene la pieza anuncia un precio al que no saldrá. El súper-admin lee bajo el total «Antes del freno por costo» y la verdad sale en «Listo» (`cost_floor`); el operador no ve nada de esto.
- **AL-16** En el alta, el servidor OMITE `acquisitionCostCents` del resultado a no súper-admin en líneas de aportación (hoy le revelaría el mercado).

## 4. Consulta para revisar (solo lectura)
**AL-17** `POST /admin/inventory/items/batch/preview` · staff
```
{ cardIds: string[1..200] (sin repetir), detail: "full" | "stock" }
200 { aportacionPctDefault, cards: [ { cardId, inStore,               // "stock": solo esto (cuadrícula del paso 1)
      versions?: [ { finish, finishLabel, language, stamp, pattern, priceSource, unavailableReason,
                     recentPurchaseDaysAgo: int|null,
                     previewPriceCents?, buySuggestedCents? } ] } ],   // AUSENTES si no es súper-admin
      notFound: string[] }
```
- Una petición para todo el lote (al agregar cartas, solo las nuevas; al entrar a «Revisar», todas). Mismo decisor y combinaciones que `GET …/cards/:cardId/versions`, resuelto en lote.
- **AL-18** `inStore` = piezas `ownerType=platform` en `STOCK_COUNT_STATUSES` (`photo-stock.ts:7,36-48`) de la carta, **solo raw y gradeadas** (no sellado anclado a la carta). El binder usa otra definición: no se toca.
- **AL-19** 0 escrituras y 0 trabajos encolados, también sin precio. Límite general (300/min).

## 5. Subida
- **AL-20** Se usa `POST /admin/inventory/items/batch` por **tandas** consecutivas, en serie: ≤ 50 líneas **y** ≤ 100 piezas; una línea de más de 100 copias se reparte en varias. Cada tanda tiene su `batchKey` (UUID).
- **AL-20b Línea repartida.** Al confirmarse cada tanda, la línea **baja** sus copias en las ya creadas y guarda sus folios, en la misma escritura que cierra la tanda. Si una parte falla, la línea queda solo con las copias que faltan (nunca las originales). «Listo» junta por línea los folios y `publishedCount` de todas sus tandas.
- **AL-21 Llaves.** (a) Antes de enviar se guardan llave y cuerpo exactos; mientras no haya respuesta, sus líneas no se editan y solo se reenvía **lo mismo con la misma llave**. (b) Con respuesta, lo `ok` sale del lote y lo fallido vuelve a editable y viaja con **llave nueva**. El servidor guarda la huella del cuerpo en `resultJson`; con cuerpo distinto responde según AL-30.
- **AL-30 El 409 se pide, no se impone.** Campo nuevo opcional en el cuerpo de `items/batch`, junto a `batchKey`: `onBodyMismatch?: "reject"` (otro valor ⇒ `400`). La página nueva lo manda en **cada** tanda y lo guarda con el cuerpo (AL-21a). Sin foto, `409 IDEMPOTENCY_CONFLICT` solo si llega el campo, el lote tiene huella y no coincide; sin el campo ⇒ repetición, como hoy. Lote sin huella ⇒ repite. La huella se sigue guardando en todo lote; el campo no entra en ella. Con foto rige FOTO FT-37, sin cambios. El alta tipo binder (`MasterSetPanel.tsx:153`) y el alta rápida (`QuickAdd.tsx:247`) **no** lo mandan ni cambian: con su 409 quedaban atascadas (llave retenida) y «Vaciar lote» + recaptura duplicaba. En la repetición, AL-16 se decide por las piezas guardadas, nunca por las líneas del cuerpo recibido; si no se pueden leer, el costo se omite.
- **AL-22** Adición a cada resultado `ok`, también en la repetición: `published: boolean` (todas sus piezas), `publishedCount: int`, `unpublishedReason: "price_pending"|"cost_floor"|"removed"|"not_publishable"|"busy_retry"|"pending"|null`. En la repetición se lee el estado actual, sin publicar. Excepción: foto (AL-31); reparto: AL-32.
- **AL-31 Foto** (alguna línea `source:'photo'`): manda FOTO FT-23. El envío fresco trae `published` (y, aditivos, `publishedCount` y `unpublishedReason`); la repetición y el `GET` de AL-24 **no traen ninguno de los tres** (`photo.e2e-spec.ts:716-718`; la pantalla no afirma nada sin dato, `use-photo-shots.ts:386`).
- **AL-32 Reparto del estado**, en este orden. (1) **A la venta** (`null`): `listed` sin freno ni precio pendiente (si no, `cost_floor`/`price_pending`), o `reserved`, `picking`, `in_custody`, `shipped`, `delivered` con `firstListedAt`. «A la venta» en «Listo» significa «salió a la venta al subir»: la pantalla guarda ese resultado y no lo actualiza al venderse. (2) **`removed`** (nuevo): `in_stock` con `firstListedAt` (alguien la retiró), o `lost`, `damaged`, `withdrawn`. Significa «ya no está a la venta porque se retiró o se dio de baja; nada automático la repone». Se decide **antes** que el resultado guardado y que el precio (el job anota `not_publishable` a las retiradas, `inventory.service.ts:2114`). (3) **`not_publishable`**: solo lo que la publicación declaró no publicable y nunca salió a la venta. (4) `price_pending`, `busy_retry`, `pending` como hoy. Orden de motivo por línea (`batch-publication.ts:25`): `removed` va tras `cost_floor`.
- **AL-33 Frenada por costo, operador** (ALTA-Q1 = AL-S4; **lote posterior**, `backend` + `frontend`, 2027-01-31). Regla: a quien no es `super_admin` el servidor manda `held` en vez de `cost_floor` (alta, repetición y `GET`), y la pantalla dice «por ahora no está a la venta», sin prometer publicación ni nombrar costo o mercado. Hasta entonces (límite declarado): llega `cost_floor` y la pantalla dice «quedó pendiente de publicarse» (`ListoStep.tsx:39`). Solo ocurre con el freno en `on` (en producción NO MEDIDO).
- **AL-23 (c)** La transacción deja `resultJson.publishPending=true`; se quita cuando cada pieza tuvo resultado distinto de `busy_retry`. Job `batch-publish-retry` cada 5 min: lotes `kind='create'` con la marca, de 2 min a 24 h de edad. La publicación anota el resultado **por pieza** en `resultJson`; el job pasa a `publishCreated` **solo** las piezas sin resultado final (ninguno o `busy_retry`) que sigan `in_stock` y con `firstListedAt` nulo (`schema.prisma:1383`; lo pone `claimListed`, `inventory.service.ts:2926`): nunca el lote entero, para no re-publicar lo retirado a mano (`inventory.service.ts:905-907`). Sin marca no se toca nada. Pasadas 24 h quedan en «Listas para publicar».
- **AL-24** `GET /admin/inventory/items/batch/:batchKey` · staff → el cuerpo de la repetición (AL-22), o `404 NOT_FOUND`. Solo el autor o súper-admin; mismo filtro de AL-16.
- **AL-25** Ubicación inexistente: `422 LOCATION_NOT_FOUND {details.index}` antes de la transacción (hoy 500), 0 piezas, llave libre; la página deja «Sin ubicación» y lo dice.
- **AL-26 Reintentos sin humano.** (i) **Sin respuesta de la aplicación** (red, tiempo agotado, 429, 502, 503, 504, cualquier 5xx sin sobre `{error:{code}}`, y el `409 CONFLICT` «en proceso»): SIEMPRE la misma llave y el mismo cuerpo, a 2, 5, 15 y luego cada 60 s; llave nueva **nunca** antes de 15 min del último envío. (ii) Llave nueva solo si la aplicación contestó: 4xx de validación con 0 piezas (se marca la línea `index`/`items.N`, el resto va en tanda nueva), o 500 con su sobre y AL-24 = 404 (se repite línea por línea y aísla la mala; si esa tanda tuvo antes un envío sin respuesta, rige el plazo de (i)); si AL-24 la encuentra, se toma. 401/403 o ubicación: se detiene y el lote queda. (iii) `409 IDEMPOTENCY_CONFLICT` **no** es «0 piezas»: se detiene, consulta AL-24 y muestra «Ya entró con otros datos» con sus folios; esas líneas quedan apartadas y no se reenvían. Al recargar con tanda en vuelo: AL-24; si 404 y el último envío tiene < 15 min, se reenvía igual; si es más viejo, vuelve al lote como «No se subió».

## 6. El lote no se pierde
- **AL-27** `localStorage`, clave por usuario y versión de formato. Guarda líneas (carta: id, nombre, set, número, imagen; versión; copias; costo; regalo; «es otra»), compra/aportación, %, ubicación, paso, búsqueda, tandas en vuelo y último resultado sin montos. **Montos que quedan:** el costo de línea **tecleado** o copiado con «Poner el costo de la primera a todas» (aunque lo copiado fuera un sugerido: el usuario lo confirmó), y **la subida en curso**: el cuerpo exacto de la tanda en vuelo (AL-21a) y el de las líneas que aún no salen (`job.templates`, `AltaView.tsx:222`), con sus costos, también un sugerido sin tocar. Quedan congelados al pulsar «Subir» para que, tras recargar, suba lo que se confirmó y no un sugerido nuevo que nadie vio; se borran al terminar o detenerse la subida (si queda un envío sin respuesta o se cierra el navegador a medias, siguen hasta que el mismo usuario vuelva). Fuera de eso, ⛔ no guarda el sugerido prellenado sin tocar (se vuelve a pedir), ni precio de venta ni mercado. Límite declarado: quien tenga acceso a ese navegador puede leer esos costos; el operador nunca recibe el sugerido.
- **AL-28** Sin caducidad («se guarda hasta que lo subes»). Se vacía al subir o con «Vaciar lote» (con confirmación; apagado con tanda en vuelo). Dos pestañas: mismo lote (evento `storage`); crear y enviar tandas va con candado (`navigator.locks`) y relee antes. Si no se puede guardar, aviso y se sigue en memoria. Cerrar sesión no lo borra; otro usuario no lo ve.
## 7. «Posible repetida» (entra)
- **AL-29** Misma carta + producto/versión + idioma + acabado, `ownerType=platform`, `acquisitionType='buylist'`, en existencia (AL-18), creada en los últimos **14 días** (constante). Una consulta agrupada con el índice `[ownerType,status,createdAt]`. Solo avisa. «Es otra, déjala» se recuerda en la línea; «Es la misma, quítala» quita la línea entera.
## 8. AUTO
(a) Publicación al subir y job AL-23. (b) AL-9, AL-26, AL-23. (c) Sin precio: entra sin publicar y el disparador de precio de siempre la publica (M3, §9: medido solo en raw inglés); línea mala: se queda con motivo. (d) Versiones, patrones, precio y sugerido salen de la fuente; nada se mantiene a mano.

## 9. Pruebas previas (hechas; dicho por `backend`, medido en local)
- **M1** (pedido: p95 ≤ 2 s, SQL(50) − SQL(1) ≤ 10): consulta `full` de 200 cartas p95 210 ms (341 con +3 ms por consulta); SQL 36 con 1 carta, 32 con 50.
- **M2** Tanda de 50 líneas / 100 piezas con ≈4 ms por consulta: 5/5 sin 503 (12.7 a 14.7 s por tanda).
- **M3** La pieza sin precio **sí** se publica sola al llegar el precio (barrido `ingestSetByExternalId` y precio a mano), medido solo en raw inglés; español, liga y patrón NO MEDIDO. Frenada por costo (modo `on`): queda `listed`, la tienda la oculta y se reporta `cost_floor`; ⛔ nunca decir «A la venta» de ella.
- **M4** Nadie reutiliza `batchKey` con otro cuerpo a propósito; el reenvío tras respuesta perdida sí puede (AL-30).
- NO MEDIDO: producción (incluido el modo del freno) y latencia real.

## 10. Criterios de aceptación
`backend` (HTTP)
1. Preview con 200 cartas responde una vez, con versiones y `inStore`. Rojo: una petición por carta o falta el patrón.
2. Operador: ninguna clave `previewPriceCents`/`buySuggestedCents` en ningún nivel; súper-admin sí. Rojo: clave presente, aun `null`.
3. Antes y después de preview (con cartas sin precio): mismos conteos de filas y de trabajos. Rojo: aparece un `PendingPriceEntry` o un job.
4. `inStore` no cuenta sellado ni piezas de cliente; «repetida» sale con buylist de 13 días y no con 15, ni con otro idioma o versión.
5. Mismo `batchKey` y cuerpo ⇒ 0 piezas nuevas y el mismo `published`; cuerpo distinto con `onBodyMismatch:"reject"` ⇒ 409. Rojo: 200 ignorando el cambio.
6. Lote con una compra sin precio: esa línea `published:false, unpublishedReason:'price_pending'`, las demás `true`.
7. Matando la publicación tras el commit, el job deja publicadas las piezas en una corrida; una retirada a mano de un lote ya publicado sigue retirada; lote con A publicada y retirada a mano y B en `busy_retry` ⇒ tras el job, B publicada y A sigue retirada. Rojo: reevaluar todo el lote.
8. Ubicación inexistente ⇒ 422 con `index`, 0 piezas. Rojo: 500.
9. Operador, aportación: la respuesta (alta, repetición y GET) no trae costo. GET de lote ajeno ⇒ 404.

`frontend` (pantalla)

10. El botón y `?addQ=` abren la página; tres toques a una carta = 1 línea de 3 copias; carta con patrones nace «Elige versión».
11. Con versión o costo faltante, «Subir» apagado; en «Revisar» no sale ninguna petición que escriba.
12. Recargar en cualquier paso conserva el lote; en `localStorage` no hay precio de venta ni mercado, y, sin subida en curso, una línea sin tocar no guarda el sugerido (AL-27).
13. Respuesta perdida tras el commit + recarga: N piezas, no 2N (e2e con corte de red).
14. 200 líneas suben en ≥ 4 peticiones, ninguna > 50 líneas o 100 piezas; una línea fallida queda con nombre y motivo y las demás no se reenvían.
15. Cero, vacío o «1.2.3» sin marca de regalo = «falta»; aportación no manda costo.
16. A 390 px: una columna, barra inferior, tarjetas en «Revisar».
17. Línea de 250 copias con una de sus tandas fallida: en inventario quedan las de las tandas que pasaron, la línea se queda con las que faltan y, tras corregir y subir, el total creado es 250. Rojo: reenviar las 250.
18. 502 sin sobre mientras el servidor confirma (AL-24 contesta 404 antes del commit) ⇒ N piezas, no 2N. Rojo: reenviar con llave nueva.

19. (`backend`) Mismo `batchKey`, cuerpo distinto **sin** `onBodyMismatch` ⇒ 200 repetición, 0 piezas nuevas; operador que repite con `compra` una llave de aportación no recibe costo. Rojo: 409, pieza nueva o costo presente.
20. (`frontend`) Cada tanda de la página, también el reenvío, lleva `onBodyMismatch:"reject"`; las peticiones del binder y del alta rápida no. Rojo: tanda sin el campo.
21. (`backend`) Retirada a mano, también tras correr el job, y `lost`/`damaged`/`withdrawn` ⇒ `removed`. Repetición y `GET` de un lote por foto sin las tres claves de publicación. Rojo: `not_publishable` o `price_pending` en la retirada.
22. (`frontend`) `removed` tiene texto propio es/en que dice que se retiró o se dio de baja. Rojo: clave cruda o «no se puede publicar».

**qa:** 1-22 (incluye: binder y alta rápida, respuesta perdida + cambio + reenvío ⇒ sin duplicar ni atascarse), 200 líneas de punta a punta por rol, dos pestañas subiendo a la vez (sin duplicar), inventario de AL-4. **seguridad-lead:** dinero por rol en preview/alta/GET/almacenamiento, IDOR del GET, abuso de preview, carreras de llave y del job.
## 11. Fuera
Sellado; gradeadas dentro del lote; escaneo por foto; lote en servidor o compartido entre personas; validar zona de la ubicación; cambiar el `timeout` de la transacción o el tope de 200 del servidor; unificar «En tienda» con el binder.
**Deuda ALTA-LLAVE-1** (previa; dueño `frontend`, contrato antes del `arquitecto`; lote propio; fecha 2027-01-09): en el alta tipo binder y en el alta rápida, tras una respuesta perdida, lo que se cambie antes de reenviar **no entra**: se recibe la repetición del primer envío. El binder lo dice solo con «Reenvío idempotente (no se duplicó)» (`MasterSetPanel.tsx:337`, `es.json:994`) y vacía el carrito (`:159-160`).
**Tras las compuertas (`6830a4fd`); nada de esto va antes de la PR** (no mueve dinero mal ni abre datos a quien no tiene sesión de equipo):
- AL-S2 (repetición sin comprobar autor; previo, pide conocer la llave) `backend`, 2027-01-31: responderá como el `GET` de AL-24 (ajeno ⇒ 404).
- AL-S3 (costo de aportación al operador fuera del lote; previo) `backend`, 2027-01-31: se omite como en AL-16 en alta suelta, ficha y lista.
- AL-S5 (sin tope de piezas por petición; previo) y AL-Q1 (servicio grande) `backend`, 2027-03-31; el tope lo fija antes el `arquitecto`.
- ALTA-Q2 a Q7 `frontend`, 2027-01-31 (Q7 con `qa`: prueba contra servidor real).
## 12. Preguntas al dueño (si no contesta, vale el valor por defecto)
- **P-1** «Posible repetida»: ¿avisar si entró igual por una compra a cliente en los últimos cuántos días? Por defecto **14**.
- **P-2** En el celular la maqueta no tiene «poner el mismo costo a todas». ¿Lo agregamos en «Revisar»? Por defecto **no** (como la maqueta).
- **P-3** Las gradeadas no van en el lote; se agregan una por una con «Agregar gradeada». ¿Bien así? Por defecto **sí**.
