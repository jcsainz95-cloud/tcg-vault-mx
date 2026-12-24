# Encargo URGENTE: `frontend`, §BUSCADOR-MOVIL — buscador siempre visible en el celular (pedido directo del dueño)

Eres un agente nuevo. Rol `frontend`: tus rutas son `frontend/`, `docs/DESIGN_SYSTEM.md`, `docs/mockups/` y tu sección `## Frontend` de `docs/STATUS.md`. Nada fuera de ahí. ⛔ `backend/`, `scripts/`, contratos.

## Dónde
Copia `/home/user/tcg-vault-mx/.claude/worktrees/buscador-movil`, rama `claude/buscador-movil`, cabeza de partida `f70f5949` (= lo publicado hoy). Editas y commiteas en esa copia (nadie más la usa). Todo lo que EJECUTES usa TU carpeta `/tmp/claude-0/s/336600705582/scratchpad/fe-busc` y puertos SOLO 63000-63499. No dejes nada sin versionar en la copia (ni `node_modules`, ni `.next`).

## El pedido del dueño (LITERAL; es la especificación)
> URGENTE, pedido de JC: en el celular no se ve dónde buscar una carta en tcghunt.mx. Háganlo y publíquenlo ya. La imagen adjunta muestra cómo está hoy y cómo debe quedar.
> HOY (iPhone, 390 px de ancho)
> - La barra de arriba y el menú no tienen buscador.
> - En /es/catalog, el campo «Nombre, número o código impreso (PRE 078)» está escondido dentro de FILTROS.
> - En /es, el buscador aparece dos pantallas más abajo.
> CAMBIO
> - Campo de búsqueda siempre visible en el celular, a todo lo ancho, debajo de la barra de arriba y en todas las páginas. Lupa a la izquierda y texto «Busca tu carta: Pikachu, PRE 078».
> - Al buscar, lleva a /es/catalog con los resultados. Usen la búsqueda que ya existe (nombre, número y código impreso).
> - En /es/catalog filtra ahí mismo, conserva los filtros puestos y tiene una ✕ para borrar.
> CUIDADO
> - La barra de arriba es fija y crece de 77 a unos 137 px. La fila de FILTROS y Novedades también es fija: bájenla lo mismo para que no quede tapada.
> - Letra del campo de 16 px o más, para que el iPhone no haga zoom.
> LISTO CUANDO
> Desde un celular, en Inicio y en Comprar, el buscador se ve sin bajar ni abrir nada, y buscar «Pikachu» y «PRE 078» muestra resultados.

La imagen (ábrela con Read): `/home/user/tcg-vault-mx/.claude/herramientas/buscador-movil-pedido.webp`. Cuatro paneles a 390 px: «Comprar · hoy», «Comprar · así», «Inicio · hoy», «Inicio · así». En los «así»: bajo la barra (logo, carrito, menú) va un campo con borde, a todo lo ancho, lupa a la izquierda y el texto; debajo una línea divisoria y luego la página tal como está hoy.

## Por dónde empezar (medido por el orquestador; compruébalo)
- La barra: `frontend/src/components/layout/StorefrontHeader.tsx` (280 líneas; `<header … className="sticky top-0 z-40 …">` en `:143`; ya publica su alto real en la variable CSS `--app-header-h`). Lo «de celular» de esa barra usa `lg:hidden`: usa ese MISMO corte.
- Comprar: `frontend/src/app/[locale]/(storefront)/catalog/CatalogView.tsx` (743 líneas: ⛔ leerlo entero): el término vive en la URL (`q`, `parseUrlFilters`, `useDebouncedValue` de 300 ms, `:123-151`); textos `common.cardSearch` (`frontend/messages/es.json:39-43`); `SearchAssistPanel.tsx` (ayuda cuando no hay resultados).
- Usan `--app-header-h` para quedarse fijos bajo la barra: `CatalogView`, `AccountView`, `KycIdentityPanel`, `MasterSetBinder`, `FeaturedCarousel`, `GradingGemsShelf`, `CheckoutView`, `GuestCheckoutView`, `GradingFootnote`. Revisa en CELULAR cada elemento fijo o con `scroll-mt` de la tienda: ninguno puede quedar tapado por la barra más alta, ni depender de un número fijo (72, 77…).

## Qué construyes
1. El campo, SOLO en celular (el mismo corte `lg:hidden` de la barra; en escritorio no cambia nada) y SOLO en la tienda (todas las páginas que usan `StorefrontHeader`; el panel `/admin` no). Dentro de la barra fija, debajo de la fila del logo, a todo lo ancho. `<form role="search">` con `<input type="search">`, `enterKeyHint="search"`, etiqueta accesible, lupa a la izquierda, letra de 16 px o más, alto táctil ≥ 44 px. Texto: «Busca tu carta: Pikachu, PRE 078» en `es.json` y su equivalente en `en.json` (clave nueva; la paridad es/en se revisa sola).
2. Fuera de Comprar: al enviar (Enter o la tecla «Buscar» del teclado) navega a `/{locale}/catalog?q=…` con la búsqueda que YA existe (nombre, número y código impreso). Sin texto, no navega. ⛔ endpoint nuevo.
3. En Comprar: filtra ahí mismo con el MISMO estado que ya existe (la URL es la única fuente): conserva los filtros, la pestaña y el orden puestos; enseña el término que ya venga en la URL; la ✕ (botón con etiqueta accesible, es/en) borra SOLO el término y deja los filtros. El campo que hoy está dentro de FILTROS se queda (no se pidió quitarlo) y los dos enseñan siempre lo mismo.
4. Nada queda tapado: la fila de FILTROS y Novedades y cualquier otro elemento fijo siguen el alto REAL de la barra.
5. Sin salto al cargar: el campo sale ya pintado desde el servidor (no aparece después de hidratar), y la portada no empeora su estabilidad visual (la CI corre «Portada (Lighthouse)»).
6. `docs/DESIGN_SYSTEM.md`: solo si hace falta una línea (tope 10,240 B; `bash scripts/check-doc-size.sh` rc=0).

## Pruebas (rojo primero)
- vitest: el campo existe en celular y no en escritorio; enviar navega a `…/catalog?q=…`; en Comprar conserva filtros, pestaña y orden; la ✕ borra solo el término; clase de letra ≥ 16 px; textos es/en.
- Playwright a 390×844 (celular), en la batería que ya existe: en Inicio y en Comprar el campo está DENTRO de la primera pantalla sin tocar nada; buscar «Pikachu» y «PRE 078» enseña resultados (usa lo que haya en los datos de prueba; dime cuáles); la fila de FILTROS no queda tapada (su borde superior ≥ el borde inferior de la barra, también tras desplazar la página); la ✕ borra y conserva un filtro puesto. Si tu prueba necesita `mockOnly` o cualquier `skip`, hazla igual y dime su nombre EXACTO en el informe (el censo de saltos lo actualiza `devops`; ⛔ no toques `scripts/`).
- Ninguna prueba EXISTENTE se cambia para que pase, salvo las que afirmen el alto viejo de la barra o la ausencia del campo: de esas dime `fichero:línea`, antes y después.

## Mide al final (k/N)
vitest de lo tocado y la batería completa de `frontend`; `tsc --noEmit`; eslint de lo tocado; paridad de textos; `next build` (UNA compilación a la vez en la máquina: antes comprueba `pgrep -fc 'next/dist/bin/next'` = 0); tu Playwright nuevo y los existentes de Inicio, Comprar, barra, carrito y checkout. Y deja DOS capturas a 390×844 (`deviceScaleFactor: 2`), «Inicio» y «Comprar» ya con el cambio, en `/tmp/claude-0/s/336600705582/scratchpad/buscador-capturas/inicio.png` y `…/comprar.png` (esa carpeta NO la borres: se las enseño al dueño).

## Reglas duras
- Entorno PROPIO limpio: `env -i PATH="$PATH" HOME="$HOME" …` más un archivo tuyo con valores inventados. ⛔ copiar el entorno de la sesión o de otros procesos; ⛔ usar, listar o imprimir llaves del entorno de la sesión (las hay reales). Nada contra la tienda real ni contra internet: solo tu pila local con datos de prueba.
- ⛔ `npm ci` / `npm install`: copia `node_modules` con `cp -a` desde `/home/user/tcg-vault-mx/frontend/node_modules` (840 MB) a TU carpeta y trabaja sobre un `git archive` para EJECUTAR. Chromium ya está instalado: ⛔ `playwright install`; Playwright con `--trace off`.
- Hay otro agente trabajando (un `backend` con su Postgres en los puertos 62000-62499): no detengas procesos que no arrancaste; los tuyos, por PID. Disco: no pases de 5 GB.
- ⛔ `rev` en tuberías; ⛔ `grep -rn` sobre todo el árbol; ⛔ Read completo de archivos de más de 120 líneas (Grep y Read con offset/limit); ⛔ abrir enteros `frontend/messages/es.json`, `frontend/messages/en.json`, `frontend/src/lib/api.ts`, `fixtures.ts`.
- Git en la copia: ⛔ `--amend`, `add .` / `-A`, `commit -a`, `reset`, `stash`, `rebase`, `push` (sube el orquestador). DOS commits, en ESTE orden: (1) tu sección `## Frontend` de `docs/STATUS.md` (tope 150 líneas: SUSTITUYE tu parte, no añadas líneas; `bash scripts/check-doc-size.sh` rc=0), con `[skip ci]` y `git commit -m "…" -- docs/STATUS.md`; (2) AL FINAL, código, textos y pruebas (archivos nuevos: antes `git add <ruta exacta>`; `git commit -m "…" -- <rutas>`), SIN `[skip ci]`, con mensaje que describa el diff. Firma con la línea `Co-Authored-By` de tu propio modelo y `Claude-Session: https://claude.ai/code/session_01S6V7FxVDCBhLduwdp4Jv4R`.
- No afirmes nada que no mediste: comando o `fichero:línea`, o NO MEDIDO; lo repetido como k/N.
- Es URGENTE: no amplíes el alcance (nada de rediseñar la barra, el menú ni los filtros). Si algo del pedido no se puede cumplir tal cual, hazlo de la forma más cercana y dímelo como POR RATIFICAR.
- Al terminar: procesos detenidos, tu carpeta `fe-busc` borrada (`rm -rf` con ruta literal y sin barra final), comprobado con `ls`; `git status --ignored` limpio en la copia.

## Informe (≤14 líneas)
Qué cambiaste (archivos); cada punto de «LISTO CUANDO» y de «CUIDADO» con su medida (k/N; alto real de la barra en celular antes y después; dónde queda la fila de FILTROS); con qué datos de prueba buscaste «Pikachu» y «PRE 078»; pruebas existentes cambiadas (`fichero:línea`); pruebas con `mockOnly` o `skip` (nombre exacto); POR RATIFICAR; lo NO MEDIDO; los dos SHA; limpieza hecha.
