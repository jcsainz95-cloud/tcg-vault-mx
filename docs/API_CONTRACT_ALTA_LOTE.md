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
- **AL-21 Llaves.** (a) Antes de enviar se guardan llave y cuerpo exactos; mientras no haya respuesta, sus líneas no se editan y solo se reenvía **lo mismo con la misma llave**. (b) Con respuesta, lo `ok` sale del lote y lo fallido vuelve a editable y viaja con **llave nueva**. El servidor guarda la huella del cuerpo en `resultJson`: misma llave y cuerpo distinto ⇒ `409 IDEMPOTENCY_CONFLICT` (hoy solo foto; lotes viejos sin huella repiten como hoy).
- **AL-22** Adición a cada resultado `ok`, también en la repetición: `published: boolean` (todas sus piezas), `publishedCount: int`, `unpublishedReason: "price_pending"|"cost_floor"|"not_publishable"|"busy_retry"|"pending"|null`. En la repetición se lee el estado actual, sin publicar.
- **AL-23 (c)** La transacción deja `resultJson.publishPending=true`; se quita cuando cada pieza tuvo resultado distinto de `busy_retry`. Job `batch-publish-retry` cada 5 min: lotes `kind='create'` con la marca, de 2 min a 24 h de edad. La publicación anota el resultado **por pieza** en `resultJson`; el job pasa a `publishCreated` **solo** las piezas sin resultado final (ninguno o `busy_retry`) que sigan `in_stock` y con `firstListedAt` nulo (`schema.prisma:1383`; lo pone `claimListed`, `inventory.service.ts:2926`): nunca el lote entero, para no re-publicar lo retirado a mano (`inventory.service.ts:905-907`). Sin marca no se toca nada. Pasadas 24 h quedan en «Listas para publicar».
- **AL-24** `GET /admin/inventory/items/batch/:batchKey` · staff → el cuerpo de la repetición (AL-22), o `404 NOT_FOUND`. Solo el autor o súper-admin; mismo filtro de AL-16.
- **AL-25** Ubicación inexistente: `422 LOCATION_NOT_FOUND {details.index}` antes de la transacción (hoy 500), 0 piezas, llave libre; la página deja «Sin ubicación» y lo dice.
- **AL-26 Reintentos sin humano.** (i) **Sin respuesta de la aplicación** (red, tiempo agotado, 429, 502, 503, 504, cualquier 5xx sin sobre `{error:{code}}`, y el `409 CONFLICT` «en proceso»): SIEMPRE la misma llave y el mismo cuerpo, a 2, 5, 15 y luego cada 60 s; llave nueva **nunca** antes de 15 min del último envío. (ii) Llave nueva solo si la aplicación contestó: 4xx de validación con 0 piezas (se marca la línea `index`/`items.N`, el resto va en tanda nueva), o 500 con su sobre y AL-24 = 404 (se repite línea por línea y aísla la mala; si esa tanda tuvo antes un envío sin respuesta, rige el plazo de (i)); si AL-24 la encuentra, se toma. 401/403 o ubicación: se detiene y el lote queda. (iii) `409 IDEMPOTENCY_CONFLICT` **no** es «0 piezas»: se detiene, consulta AL-24 y muestra «Ya entró con otros datos» con sus folios; esas líneas quedan apartadas y no se reenvían. Al recargar con tanda en vuelo: AL-24; si 404 y el último envío tiene < 15 min, se reenvía igual; si es más viejo, vuelve al lote como «No se subió».

## 6. El lote no se pierde
- **AL-27** `localStorage`, clave por usuario y versión de formato. Guarda líneas (carta: id, nombre, set, número, imagen; versión; copias; costo **tecleado**; regalo; «es otra»), compra/aportación, %, ubicación, paso, búsqueda, tandas en vuelo y último resultado sin montos. ⛔ No guarda precio de venta, mercado ni sugerido (se vuelven a pedir).
- **AL-28** Sin caducidad («se guarda hasta que lo subes»). Se vacía al subir o con «Vaciar lote» (con confirmación; apagado con tanda en vuelo). Dos pestañas: mismo lote (evento `storage`); crear y enviar tandas va con candado (`navigator.locks`) y relee antes. Si no se puede guardar, aviso y se sigue en memoria. Cerrar sesión no lo borra; otro usuario no lo ve.
## 7. «Posible repetida» (entra)
- **AL-29** Misma carta + producto/versión + idioma + acabado, `ownerType=platform`, `acquisitionType='buylist'`, en existencia (AL-18), creada en los últimos **14 días** (constante). Una consulta agrupada con el índice `[ownerType,status,createdAt]`. Solo avisa. «Es otra, déjala» se recuerda en la línea; «Es la misma, quítala» quita la línea entera.
## 8. AUTO
(a) Publicación al subir y job AL-23. (b) AL-9, AL-26, AL-23. (c) Sin precio: entra sin publicar y el disparador de precio de siempre la publica (NO MEDIDO: M3); línea mala: se queda con motivo. (d) Versiones, patrones, precio y sugerido salen de la fuente; nada se mantiene a mano.

## 9. Pruebas previas de `backend` (antes de construir; si fallan, PARAR y volver al arquitecto)
- **M1** Consulta `full` de 200 cartas: p95 ≤ 2 s y SQL(50 cartas) − SQL(1) ≤ 10, reutilizando el decisor sin segunda copia de la regla.
- **M2** Tanda de 50 líneas / 100 piezas con +3 ms por consulta: 5/5 sin 503.
- **M3** Esperado: la pieza sin precio **se publica sola** al llegar el precio; si no, PARAR (cambian AL-8 y AUTO (c)). Además, qué estado tiene una frenada por piso de costo (¿sale `listed`?): ⛔ nunca decir «A la venta» de algo que la tienda oculta.
- **M4** `grep` de quién reutiliza `batchKey` con otro cuerpo (binder, foto) antes de AL-21.

## 10. Criterios de aceptación
`backend` (HTTP)
1. Preview con 200 cartas responde una vez, con versiones y `inStore`. Rojo: una petición por carta o falta el patrón.
2. Operador: ninguna clave `previewPriceCents`/`buySuggestedCents` en ningún nivel; súper-admin sí. Rojo: clave presente, aun `null`.
3. Antes y después de preview (con cartas sin precio): mismos conteos de filas y de trabajos. Rojo: aparece un `PendingPriceEntry` o un job.
4. `inStore` no cuenta sellado ni piezas de cliente; «repetida» sale con buylist de 13 días y no con 15, ni con otro idioma o versión.
5. Mismo `batchKey` y cuerpo ⇒ 0 piezas nuevas y el mismo `published`; cuerpo distinto ⇒ 409. Rojo: 200 ignorando el cambio.
6. Lote con una compra sin precio: esa línea `published:false, unpublishedReason:'price_pending'`, las demás `true`.
7. Matando la publicación tras el commit, el job deja publicadas las piezas en una corrida; una retirada a mano de un lote ya publicado sigue retirada; lote con A publicada y retirada a mano y B en `busy_retry` ⇒ tras el job, B publicada y A sigue retirada. Rojo: reevaluar todo el lote.
8. Ubicación inexistente ⇒ 422 con `index`, 0 piezas. Rojo: 500.
9. Operador, aportación: la respuesta (alta, repetición y GET) no trae costo. GET de lote ajeno ⇒ 404.

`frontend` (pantalla)

10. El botón y `?addQ=` abren la página; tres toques a una carta = 1 línea de 3 copias; carta con patrones nace «Elige versión».
11. Con versión o costo faltante, «Subir» apagado; en «Revisar» no sale ninguna petición que escriba.
12. Recargar en cualquier paso conserva el lote; en `localStorage` no hay precio ni sugerido.
13. Respuesta perdida tras el commit + recarga: N piezas, no 2N (e2e con corte de red).
14. 200 líneas suben en ≥ 4 peticiones, ninguna > 50 líneas o 100 piezas; una línea fallida queda con nombre y motivo y las demás no se reenvían.
15. Cero, vacío o «1.2.3» sin marca de regalo = «falta»; aportación no manda costo.
16. A 390 px: una columna, barra inferior, tarjetas en «Revisar».
17. Línea de 250 copias con una de sus tandas fallida: en inventario quedan las de las tandas que pasaron, la línea se queda con las que faltan y, tras corregir y subir, el total creado es 250. Rojo: reenviar las 250.
18. 502 sin sobre mientras el servidor confirma (AL-24 contesta 404 antes del commit) ⇒ N piezas, no 2N. Rojo: reenviar con llave nueva.

**qa:** 1-18, 200 líneas de punta a punta por rol, dos pestañas subiendo a la vez (sin duplicar), inventario de AL-4. **seguridad-lead:** dinero por rol en preview/alta/GET/almacenamiento, IDOR del GET, abuso de preview, carreras de llave y del job.
## 11. Fuera
Sellado; gradeadas dentro del lote; escaneo por foto; lote en servidor o compartido entre personas; validar zona de la ubicación; cambiar el `timeout` de la transacción o el tope de 200 del servidor; unificar «En tienda» con el binder. Sin deuda con fecha.
## 12. Preguntas al dueño (si no contesta, vale el valor por defecto)
- **P-1** «Posible repetida»: ¿avisar si entró igual por una compra a cliente en los últimos cuántos días? Por defecto **14**.
- **P-2** En el celular la maqueta no tiene «poner el mismo costo a todas». ¿Lo agregamos en «Revisar»? Por defecto **no** (como la maqueta).
- **P-3** Las gradeadas no van en el lote; se agregan una por una con «Agregar gradeada». ¿Bien así? Por defecto **sí**.
