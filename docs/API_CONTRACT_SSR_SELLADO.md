# API_CONTRACT_SSR_SELLADO — /es/sellado servido desde el servidor (anexo)

Decisión del dueño: HECHOS 2026-12-12, PENDIENTES `SSR-SELLADO`. Decisiones: `DECISIONES.md §SSR-SELLADO`.
**Sin endpoint nuevo, sin cambio de esquema, sin cambio de contrato HTTP.** Solo frontend. Lee `GET /catalog/sealed`
(contrato §2-S, público, `SealedGroupListResponse`), el mismo que hoy llama `SealedShopView` vía `getSealedGroups`.
Patrón a copiar: `catalog-ssr.ts` (`loadCatalogPageForSSR`, `withAbortBudget`, `responseAgeMs`) y la ficha de carta.

## 1. Alcance
- Entra: `/{es,en}/sellado` (`sellado/page.tsx` + `SealedShopView.tsx`).
- NO se toca: fichas de carta (títulos ni URLs), `sellado/[inventoryItemId]` (su SSR y JSON-LD ya existen), C9,
  `/decks-meta`, checkout, sitemap (ya lista `/sellado` y cada ficha sellada).

## 2. Parámetros de URL (fuente única de los filtros)
`?sealedSubtype=` (enum `SEALED_SUBTYPES`), `?setId=`, `?condition=` (`mint|minor_box_damage`), `?sort=`
(`newest|price_asc|price_desc`), `?page=` (entero ≥ 2; 1 = sin parámetro). `from=compra` se conserva y no es filtro.
- Valor inválido o fuera de enum ⇒ se ignora (sin 400, sin filtro fantasma). `page` no entera o < 1 ⇒ 1.
- `q` sigue sin leerse (no hay caja de búsqueda; decisión D-EQ-3 de `SealedShopView`).
- Un único parser `parseSealedSearchParams(sp): SealedFilters` y un único `sealedFiltersKey(f)` (orden fijo de claves,
  sin `undefined`) los usan servidor y cliente ⇒ la clave de React Query es idéntica.

## 3. Primer HTML (servidor)
`page.tsx` pasa a `async`, lee `searchParams`, llama `loadSealedPageForSSR(filters)` y renderiza dentro de `<Suspense>`:
`<SealedShopView initialData={data} initialAgeMs={ageMs} initialFilters={filters} />`.
En el HTML sin JS deben estar:
1. Cada grupo de la página: nombre, `fromPriceCents` formateado (misma función y rótulo `IvaLabel` que la teja), distintivo
   de stock (`availableCount`) e `<img>` con `alt`=nombre (la de `CardImage`); enlace `<a href="/{locale}/sellado/{representativeItemId}">`.
   Los grupos solo existen con ≥ 1 pieza vendible (contrato §2-S): el listado nunca muestra agotados como disponibles.
2. Título H1, subtítulo y `StoreTabs` como hoy.
3. Controles de filtro y orden como **enlaces** `<a href>` a la URL con el parámetro (los `<select>` actuales se conservan
   para la interacción, y junto a ellos `<nav aria-label>` con enlaces rastreables por presentación `sealedSubtype`; set,
   condición y orden quedan solo como selects). Cambiar un filtro quita `page`.
4. Paginación: `<nav>` con `rel="prev"`/`rel="next"` y enlaces numerados `?page=N` conservando los demás filtros
   (`Paginator` admite `hrefFor(p)`; sin `hrefFor` conserva el botón). Sin JS, el clic navega.
5. Vacío legítimo (filtro sin resultados): `EmptyState` en el HTML, HTTP 200, `noindex`. Backend caído/tardío (`null`):
   **`?page` fuera de rango (> última página con total > 0):** el servidor redirige con **307 (temporal)** a la última página válida (no 308: navegadores y CDN lo guardan para siempre y, al crecer el catálogo, esa página dejaría de verse; el `redirect` de next-intl ya responde 307); nunca se muestra «N productos» junto a «Aún no hay sellado». Sigue `noindex`. El paginador con flechas y `rel=prev/next` queda **ratificado como desviación aceptada** (dueño/gates 2026-12-12). Backend caído/tardío (`null`):
   se renderiza el cascarón con el estado de carga del cliente (hoy), nunca un «Sin productos» falso en el HTML.

## 4. Hidratación
- `SealedShopView` sigue `'use client'`. `useQuery({ queryKey: ['sealed-groups', filters], initialData, initialDataUpdatedAt })`
  con la edad real (`Date.now() - ageMs`; edad desconocida ⇒ `0` ⇒ relee al montar, regla de edad de ARCHITECTURE §4.DYN (f) 9).
- `initialData` solo aplica a la clave del servidor; otra clave consulta como hoy. Mismo `key` de lista
  (`${representativeItemId}-${sealedCondition}`) ⇒ la hidratación no duplica ni reordena.
- Estado de filtros: del `useState` a la URL (`useSearchParams` + `router.replace` con `scroll:false` en cliente), de modo que
  atrás/adelante y compartir enlace funcionan; el primer render cliente = el del servidor (sin parpadeo de «Sin productos»).

## 5. Caché / ISR
- `loadSealedPageForSSR`: `getSealedGroups(filters, server)` con `next: { revalidate: CATALOG_SSR_REVALIDATE_S (30 s), tags: ['catalog'] }`,
  `signal` y presupuesto `CATALOG_SSR_BUDGET_MS` vía `withAbortBudget` (aborta, no deja la tardía llenar la caché; la clave la
  elige el visitante). Nunca lanza. Devuelve `{ data, ageMs } | null`. `getSealedGroups` gana el 2.º parámetro `ServerReadOptions`
  (como `getCatalog`/`getSealedGroupDetail`); sin él, comportamiento de hoy.
- Techo de frescura: ≤ 60 s (ARCHITECTURE §4.DYN (f) 3); tras hidratar, la vista releé si la copia ya no es fresca. El checkout
  re-cotiza y responde `409 ITEM_UNAVAILABLE`, así que un precio de ≤ 60 s nunca cobra distinto.
- La página sigue dinámica por petición (el layout `[locale]` ya lo fuerza); no se añade `export const revalidate` ni `force-static`.
- Las claves rastreables a cachear están acotadas: `sealedSubtype` y `condition` (enums), `sort` (3), `page` ≤ `ceil(total/pageSize)`.
  `setId` desconocido ⇒ el backend responde vacío (no se cachea más de 30 s). `page` > total ⇒ redirección a la última página válida (§3.5); si aun así llega vacía, `noindex`.

## 6. SEO y JSON-LD
- `generateMetadata`: `/sellado` y `?page=N`/`?sealedSubtype=` con canonical **propio** (misma URL con sus parámetros, `page`
  solo si ≥ 2); `?setId`, `?condition`, `?sort` y resultado vacío ⇒ `robots: noindex,follow` y canonical a `/sellado`.
  `alternates` es/en por `localeAlternates` con los mismos parámetros. Título/descripción actuales (C4) no cambian;
  páginas ≥ 2 añaden « — página N».
- JSON-LD (nonce con `NONCE_HEADER`, componente `JsonLd`): **`ItemList` + `breadcrumbJsonLd`** de los grupos de la página:
  `itemListElement[i] = { @type: ListItem, position, url, name }` con `url` absoluta de la ficha. **Sin `Product`/`Offer` en el
  listado**: el precio y `availability` los publica solo la ficha sellada (única fuente para Merchant Center; evita dos
  `Offer` por producto y desacuerdos de precio). `position` continúa entre páginas (`(page-1)*pageSize + i + 1`).
- Marca/organización: ya en el layout; no se duplican.

## 7. Criterios verificables
- **SSR-1** `curl -s https://tcghunt.mx/es/sellado` (sin JS) contiene ≥ 1 producto con nombre, precio en pesos e `<img>`; el nº
  de enlaces `/es/sellado/<id>` = `data.length` de `GET /catalog/sealed` (misma página, tolerancia de 30 s).
- **SSR-2** Cada producto del HTML trae distintivo de stock real; ningún producto con `availableCount = 0` aparece; un producto
  que se agota deja de salir en ≤ 60 s y su ficha muestra «Agotado» (`OutOfStock`).
- **SSR-3** Paginación y presentación como enlaces: `curl '…/sellado?page=2'` y `…?sealedSubtype=box` devuelven productos distintos
  de la página 1 y contienen `rel="next"`/`prev` correctos; el canonical sigue §6.
- **SSR-4** Hidratación: tras cargar con JS, `document.querySelectorAll` de tejas == nº del HTML (0 duplicados), sin aviso de
  hidratación en consola (`vitest` + Playwright), y cambiar de filtro actualiza la URL y la lista sin recarga completa.
- **SSR-5** Precio de la teja == precio de la ficha (`fromPriceCents`) == total del checkout para la misma pieza; con copia de
  caché de 31–60 s el checkout no cobra distinto (409 si cambió disponibilidad).
- **SSR-6** JSON-LD válido (Rich Results/`validator.schema.org`): `ItemList` con N elementos = N tejas; ninguna `Offer` en la lista.
- **SSR-7** Backend lento (> presupuesto) ⇒ 200 con cascarón y sin «Sin productos» en el HTML; backend 5xx idem. Sin 500.
- **SSR-8** Regresión: fichas de carta, `/catalog`, `/decks-meta` y `/sellado/[id]` con salida idéntica (snapshot de títulos y URLs).
- **SSR-9** Lighthouse móvil `/es/sellado`: LCP ≤ el de hoy (+0 ms de tolerancia medible, mediana de 5), CLS ≤ 0.1, TBT sin
  regresión; el `<img>` del primer producto con `fetchPriority`/`priority` y `alt`; sin lista visible de skeleton al hidratar.
- **SSR-10** Seguridad: valores de `searchParams` solo por parser de enum/entero (sin eco en HTML); sin dato nuevo expuesto
  (el DTO ya es público); CSP con nonce en el `<script type="application/ld+json">`.

## 8. Tareas
| # | Rol | Tarea | Tamaño |
|---|---|---|---|
| F1 | frontend | `parseSealedSearchParams` + `sealedFiltersKey` + `getSealedGroups(filters, server)` + `loadSealedPageForSSR` (en `catalog-ssr.ts`) + tests | S |
| F2 | frontend | `page.tsx` async con `searchParams`, `generateMetadata` (canonical/noindex §6), `ItemList`/breadcrumb, pasar `initialData` | M |
| F3 | frontend | `SealedShopView`: filtros a la URL, `initialData`/edad, `Paginator hrefFor`, nav `sealedSubtype` como enlaces, sin duplicar tejas | M |
| F4 | frontend | Tests (vitest SSR-1..4, 6, 7) + e2e `curl`/Playwright sin JS + medición Lighthouse antes/después | S |
| B | backend | **Ninguna** (no hay endpoint nuevo) | — |
Total estimado: M-L (≈ 1 día de frontend). Gates: `qa` y `seguridad-lead` (módulo público de catálogo con precios; sin dinero movido).

## 9. Regla AUTO
(a) Se dispara por cada visita; la caché de 30 s y el etiquetado `catalog` la renuevan sin job. (b) Ante fallo del proveedor,
`withAbortBudget` devuelve `null` y el cliente reintenta al montar (React Query). (c) Datos dudosos: valores fuera de enum se
ignoran; vacío ⇒ `noindex`. (d) Crece con más sets/productos sin trabajo manual: todo sale de `GET /catalog/sealed`; los enlaces
por presentación se derivan de `SEALED_SUBTYPES`. Sin excepciones, sin acción del dueño.
