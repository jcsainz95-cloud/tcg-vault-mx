# API_CONTRACT_CS_CONTACTOS_Y_SSR — Contactos de Card Show por recientes + SSR de /catalog y /accesorios (anexo)

Decisión del dueño: HECHOS 2026-12-12 (última fila). Decisiones: `DECISIONES.md §CS-CONTACTOS-ORDEN` y `§SSR-CATALOGO`.
Sin cambio de esquema Prisma, sin dato nuevo expuesto. Dos partes independientes (A: backend + frontend; B: solo frontend).

# A. Card Show › Contactos — los recién registrados primero

## A1. Contrato
`GET /admin/card-show/contacts` y `GET /admin/card-show/contacts/export.csv` ganan `?sort=recent|name` (rol admin, como hoy).
- `recent` (**default**): `firstRegisteredAt` desc; desempate estable `id` asc. `name`: el orden de hoy (`nameNorm` asc, luego `id`).
- Ausente, vacío o `' '` ⇒ `recent`, 200. Token fuera de dominio ⇒ `400 VALIDATION_ERROR` con `field:'sort'` y `allowed:['recent','name']` (§0-Q).
  Parámetro repetido ⇒ 400 (como el resto de ejes). Sin eco del valor.
- `firstRegisteredAt` ya viaja en cada fila (`card-show-contacts.service.ts:216`); no cambia la forma de la respuesta. Se ordena ANTES de paginar
  (hoy `:170`), no sobre la página. El CSV usa el mismo comparador y la misma función ⇒ mismo orden que la tabla con los mismos filtros.
- Cambia el orden por defecto de la lista y del CSV (antes por nombre): es intencional; quien quiera A-Z pide `sort=name`.
- Censo C-EQ-1 (`backend/test/integration/enum-query-axes.e2e-spec.ts`, tabla junto a `:1039-1049`): dos filas nuevas, clase **ORDEN**,
  `{ route:'GET /admin/card-show/contacts', param:'sort', clazz:'ORDEN', allowed:['recent','name'], valid:'name', alterno:'recent', obs: OBS_CONTACTS, auth:'admin', echoValue:false }`
  y la gemela para `GET /admin/card-show/contacts/export.csv` con `extra: () => 'purpose=other&purposeNote=ceq1'` y `obs: OBS_CARDSHOW_CSV`.
  El controller (`card-show-eventos.controller.ts:233-262`) añade `@Query('sort')` y valida con `parseEnumFilter` como `type`/`notices`.
  Constante única `CONTACT_SORT_VALUES = ['recent','name']` exportada por el DTO (la importan controller, test y frontend). El fixture de la fila
  debe tener ≥ 2 contactos cuyo orden por fecha y por nombre difieran, para que el censo «muerda» (QA-M3). Fila de §0-Q punto 4: la declara este anexo
  (`transcrita`); el arquitecto añade la línea en `API_CONTRACT.md` al próximo toque de esa tabla.

## A2. Pantalla (`ContactsTab.tsx`)
1. Columnas: «Se registró» pasa a la posición 2, justo tras «Contacto» (hoy es la última, `:126,175`). Formato de fecha corto, el que ya usa.
2. Selector de orden «Ordenar»: «Más recientes» (default) / «A-Z»; manda `sort`. Se conserva al cambiar filtros y página; cambiarlo vuelve a página 1.
   Textos en `es.json` y `en.json`.
3. Panel lateral: **solo existe al tocar un contacto** (`sel != null`). Sin selección, la tabla ocupa el ancho completo (se elimina el grid
   3fr/2fr fijo de `:89` y el recuadro «pick» de `:145`). Con selección, en `lg` y más: tabla + panel; cerrar (`onClose`) restaura el ancho completo.
4. Celular (< `lg`): igual que hoy (ficha apilada bajo la tabla / a pantalla completa según lo actual); no se rediseña.

## A3. Criterios
- **CSC-1** Sin `sort`, la lista viene por `firstRegisteredAt` desc con `id` como desempate; dos contactos con la misma fecha siempre en el mismo orden (10 lecturas iguales).
- **CSC-2** `sort=name` reproduce exactamente el orden anterior (snapshot contra el comparador de `:170`).
- **CSC-3** El orden se aplica antes de paginar: el último de la página 1 es posterior o igual al primero de la 2 (`recent`).
- **CSC-4** `sort=basura` ⇒ 400 con `field:'sort'` y `allowed`; vacío/`' '` ⇒ 200 `recent`; repetido ⇒ 400.
- **CSC-5** C-EQ-1 verde con las dos filas nuevas y `SIN_CLASE_DECLARADA` sin crecer; el eje filtra y discrimina entre `recent` y `name`.
- **CSC-6** El CSV con los mismos filtros trae las filas en el mismo orden que la tabla (para ambos `sort`); `purpose` sigue obligatorio y auditado igual.
- **CSC-7** A 1200 px de ancho, sin contacto seleccionado, «Se registró» es visible sin scroll horizontal y es la columna 2 (Playwright, captura).
- **CSC-8** Tocar un contacto abre el panel; cerrarlo devuelve la tabla a ancho completo; el selector cambia el orden sin perder filtros ni la selección vigente.
- **CSC-9** En celular (390 px) el comportamiento es el de hoy (sin regresión visual ni de navegación).
- **CSC-10** Sin dato nuevo expuesto: la respuesta JSON no gana campos; sin PII nueva en auditoría.

## A4. Tareas
| # | Rol | Tarea | Tamaño |
|---|---|---|---|
| B1 | backend | `sort` en controller/servicio (lista + CSV), `CONTACT_SORT_VALUES`, comparador único, filas en C-EQ-1, tests CSC-1..6 | S |
| F1 | frontend | Columna 2, selector, panel solo al seleccionar, textos es/en, tests CSC-7..9 | S-M |

# B. SSR visible sin JavaScript en /es/catalog y /es/accesorios

## B1. Problema medido
Ambas páginas envuelven la vista en `<Suspense>` (`catalog/page.tsx:111`; `accesorios/page.tsx:32`). Medido en el gate §SSR-SELLADO: React saca a un
`<div hidden>` los límites de más de ~12.8 KB, y sin JS el navegador no los pinta ⇒ página EN BLANCO aunque `curl` traiga el contenido.
`/catalog` ya lee en servidor (`loadCatalogPageForSSR`, `catalog/page.tsx:32`); `/accesorios` hoy no (`AccessoriesShopView` consulta solo en cliente).

## B2. Reglas (copian `API_CONTRACT_SSR_SELLADO.md`; no se repiten allí las razones)
1. **Suspense fuera del camino del contenido.** El listado (tejas, H1, paginador, enlaces de filtro) no queda dentro de ningún límite que
   supere ~12.8 KB. Solo se admite un `<Suspense>` acotado alrededor de piezas pequeñas que dependan de `useSearchParams` (p. ej. `StoreTabs`
   o el selector), con `fallback` que ya trae el HTML equivalente en enlaces; o bien se pasa `searchParams` del servidor como prop y se elimina.
   Ningún `<Suspense>` envuelve la teja ni su `<a>`. Hay un test de regresión que falla si el HTML crudo tiene un `<div hidden>` con tejas.
2. **initialData**: servidor ⇒ `initialData` + `initialDataUpdatedAt` con la edad real (`responseAgeMs`); edad desconocida ⇒ relee al montar. Mismo `key`
   de clave React Query que el cliente (`catalogFiltersKey`; para accesorios, nuevo `accessoriesFiltersKey`: orden fijo de claves, sin `undefined`).
3. **Filtros y página en la URL, con enlaces**: `/accesorios` pasa de `useState` (`page`, `q`, `category`: `AccessoriesShopView.tsx:44-70`) a la URL
   (`?category=`, `?q=`, `?page=`≥2); un único `parseAccessoriesSearchParams` para servidor y cliente; valor inválido ⇒ se ignora (sin 400, sin filtro
   fantasma). Categorías como `<a href>` derivadas de la lista que ya entrega el backend. Paginador con `hrefFor(p)` y `rel=prev/next`. Cambiar filtro quita `page`.
   `/catalog` ya cumple esto; solo se verifica que el Suspense no lo oculte.
4. **noindex en combinaciones**: canonical propio solo para `?page=N` sin filtros; `q`, orden, filtros y vacío ⇒ `robots: noindex,follow` y canonical a la
   raíz (`catalog-seo.ts` ya lo hace para `/catalog`; `/accesorios` replica la regla; `?category=` indexable con canonical propio SOLO si hoy ya tiene página propia; si no, noindex).
5. **ItemList sin Offer**: `ItemList` + `breadcrumbJsonLd` de las tejas de la página (`position` continúa entre páginas), con nonce (`JsonLd`/`NONCE_HEADER`).
   Sin `Product`/`Offer` en el listado: el precio lo publica la ficha. Accesorios: `url` a `/accesorios/{id}` actual (no se cambia).
6. **307 fuera de rango**: `?page` > última página con total > 0 ⇒ `redirect` (307) a la última válida; nunca 308. Sigue `noindex` si llega vacía.
7. **Caché 30 s**: `getAccessories(filters, ServerReadOptions)` con `next:{revalidate: CATALOG_SSR_REVALIDATE_S, tags:['catalog']}`, `signal` y presupuesto
   `CATALOG_SSR_BUDGET_MS` por `withAbortBudget`; nunca lanza; devuelve `{data, ageMs}|null` (`loadAccessoriesPageForSSR` en `catalog-ssr.ts`). Techo de frescura ≤ 60 s;
   el checkout re-cotiza (409 si cambió). Las altas/bajas de accesorios ya invalidan la etiqueta `catalog` o, si no, se mide y se anota (NO MEDIDO hoy).
8. **Backend caído ⇒ sin «Sin productos»**: `null` ⇒ cascarón con la carga del cliente (HTTP 200); «Sin productos» solo con respuesta real vacía.
9. **No se toca**: fichas de carta (títulos ni URLs; decisión del dueño), `/sellado`, `/decks-meta`, checkout, sitemap. Sin endpoint ni DTO nuevos (backend: ninguna tarea).

## B3. Criterios
- **SSRC-1** `curl -s https://tcghunt.mx/es/catalog` y `/es/accesorios` traen ≥ 1 producto con nombre, precio en pesos, `<img alt>` y `<a href>` a su ficha; nº de enlaces = `data.length` de su endpoint (tolerancia de 30 s).
- **SSRC-2** **e2e sin JavaScript** (Playwright con `javaScriptEnabled:false`, locale es): en `/es/catalog` y `/es/accesorios` hay ≥ 1 producto **visible** (`toBeVisible`) con precio; el
  HTML no contiene tejas dentro de un `<div hidden>`/`<template>` de Suspense.
- **SSRC-3** Paginación y categorías son enlaces: `?page=2` y `?category=<c>` devuelven productos distintos de la página 1 con `rel="next"`/`prev` correctos.
- **SSRC-4** Hidratación: con JS, nº de tejas == nº del HTML (0 duplicados), sin aviso de hidratación, y cambiar filtro actualiza URL y lista sin recarga completa; atrás/adelante funciona.
- **SSRC-5** SEO: canonical/noindex según B2.4; `ItemList` con N = nº de tejas; ninguna `Offer` en el listado (validador schema.org).
- **SSRC-6** `?page=999` ⇒ 307 a la última válida (no 308); URL basura (`?page=abc`, `?category=zzz`) ⇒ 200 sin eco en el HTML.
- **SSRC-7** Backend lento (> presupuesto) o 5xx ⇒ 200 con cascarón y sin «Sin productos» en el HTML; sin 500.
- **SSRC-8** Precio de la teja == precio de la ficha == total del checkout; con copia de 31-60 s el checkout no cobra distinto (409 si cambió).
- **SSRC-9** Regresión: fichas de carta y `/sellado/[id]` con salida idéntica (snapshot de títulos y URLs); `/catalog` con sellado (`sealedIntentOf`) sigue desviando a `/sellado`.
- **SSRC-10** Lighthouse móvil: LCP ≤ el de hoy (mediana de 5), CLS ≤ 0.1, TBT sin regresión; primer `<img>` con `priority`; sin skeleton visible al hidratar.
- **SSRC-11** Seguridad: `searchParams` solo por parser de enum/entero (sin eco); CSP con nonce en el JSON-LD; ningún dato nuevo expuesto.

## B4. Tareas
| # | Rol | Tarea | Tamaño |
|---|---|---|---|
| F2 | frontend | `/catalog`: quitar/acotar `<Suspense>` (`page.tsx:105-113`) con test de «sin `<div hidden>` con tejas»; verificar ItemList/307/noindex ya existentes | S |
| F3 | frontend | `/accesorios`: `parseAccessoriesSearchParams`+clave, `getAccessories(filters, server)`, `loadAccessoriesPageForSSR`, `page.tsx` async + `generateMetadata`, ItemList/breadcrumb, 307 | M |
| F4 | frontend | `AccessoriesShopView`: filtros a la URL, `initialData`/edad, `Paginator hrefFor`, categorías como enlaces, sin duplicar tejas | M |
| F5 | frontend | Tests vitest SSRC-1,3-7,9 + e2e Playwright sin JS (SSRC-2) + Lighthouse antes/después | S-M |
| B | backend | **Ninguna** (salvo medir si altas/bajas de accesorios invalidan la etiqueta `catalog`; si no, F-tarea de 1 línea) | — |
Total B: M-L (≈ 1 día de frontend). Gates: `qa` y `seguridad-lead` (catálogo público con precios; sin dinero movido). A: gate `qa` (admin, sin dinero; CSV con PII ⇒ también `seguridad-lead`).

## Regla AUTO
(a) A: se ordena en cada consulta, sin job; B: se dispara por visita, caché 30 s + etiqueta `catalog`. (b) Fallo de proveedor: `withAbortBudget` ⇒ `null` y el cliente reintenta al montar.
(c) Datos dudosos: enums/enteros inválidos se ignoran (B) o dan 400 (A, eje admin); vacío ⇒ `noindex`. (d) Crece solo: todo sale de los endpoints y de `firstRegisteredAt`; categorías derivadas de la lista del backend.
Sin excepciones, sin acción del dueño.
