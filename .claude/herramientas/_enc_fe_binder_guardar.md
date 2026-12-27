# Encargo: `frontend`, «Precios» del álbum — «Guardar» no puede deshacer lo recién guardado (BF-Q1, BF-S1, BF-Q3, BF-Q4)

Copia: `/home/user/tcg-vault-mx/.claude/worktrees/pantallas-precios` (rama `claude/pantallas-precios`, cabeza `e1c8d25a`; el código que pasó compuertas es `71c5c9d0`). No escribas en la copia principal. Reglas duras: lee ENTERO `/home/user/tcg-vault-mx/.claude/herramientas/_reglas_constructores.md` (26 líneas). Tu carpeta: `/tmp/claude-0/s/336600705582/scratchpad/fe-pp1` (con su `tmp`). Sin Postgres ni servidor. Puertos, si llegas a necesitar alguno: SOLO 63000-63499. No hace falta `next build` ni Playwright: vitest, `tsc` y lint.
OJO: en esa copia un `arquitecto` puede estar editando `docs/API_CONTRACT_PROVEEDORES_ANCLA.md` y `docs/DECISIONES.md` sin commitear. No son tuyos: no los toques ni los commitees.

## Qué halló calidad sobre `71c5c9d0` (su tablero: `docs/STATUS.md` de esa copia, sección QA, «trabajo A (folio)»; pila real, dicho por ella)
- **BF-Q1 ALTA (anterior al lote; ya está así en la tienda):** en «Inventario (editar)», entrando por el ÁLBUM: guardar un precio, plegar «Precios» y volver a abrirla enseña los valores de ANTES (10 de 10) y, si entonces se toca «Guardar precios», el precio recién puesto se DESHACE (10 de 10). Por «Buscar por folio» no pasa (0 de 10), salvo con la relectura lenta (5 s inyectados: 10 de 10).
- **BF-S1 MEDIA (anterior):** «Guardar precios» manda todos los campos: pisa un precio cambiado en otra sesión y reactiva un bounty apagado en otra sesión (álbum y folio, 10 de 10); por folio, además, tras releer sale «Efectivo» nuevo junto al campo viejo (10 de 10).
- **BF-Q3 BAJA (del lote):** tras «Reintentar» (precios que no cargaron) el foco cae al `body` (20 de 20).
- **BF-Q4 BAJA (del lote):** la prueba del criterio 4 del lote del folio («por el álbum no sale NINGUNA petición nueva») sigue verde con una petición de más (2 de 2 mutaciones).
Pistas leídas, NO comprobadas: `frontend/src/components/master-set/VariantPriceConsole.tsx:236-257` (los campos se siembran una sola vez con `useState`) y `:348-357` (`buildRequest` manda compra, venta y bounty siempre).

## Paso 0 (con `fichero:línea`)
1. Reproduce BF-Q1 con una prueba ROJA en vitest con el árbol real del álbum (guardar ⇒ plegar ⇒ abrir ⇒ «Guardar precios»). Di la causa exacta.
2. Di si BF-S1 tiene la misma raíz y si se cierra SIN pedirle nada nuevo al servidor. Si para cerrarlo hace falta que el servidor compare versiones, NO lo hagas: dilo y se queda en su fila.

## Criterios (rojo primero)
1. Álbum: tras guardar compra, venta o bounty, plegar «Precios» y abrirla enseña lo recién guardado (campos y «Efectivo»), sin cerrar el panel ni recargar. Rojo: valores de antes.
2. Después de 1, tocar «Guardar precios» sin cambiar nada no cambia ningún precio ni bounty en el servidor (di si no sale petición o si sale una que lo deja todo igual). Rojo: el precio recién puesto vuelve al anterior.
3. (BF-S1, solo si el Paso 0 dice que se puede sin el servidor) «Guardar precios» cambia SOLO lo que la persona tocó: un precio cambiado en otra sesión y no tocado aquí no se pisa; un bounty apagado en otra sesión no se reactiva. Rojo: se pisa o se reactiva.
4. (BF-Q4) La prueba del criterio 4 del lote del folio se pone roja con UNA petición de más. Enséñalo con la mutación.
5. (BF-Q3) Tras «Reintentar», el foco queda en un sitio con sentido dentro de «Precios» (di cuál y por qué). Rojo: `document.activeElement` es el `body`.
6. Sin cambio: los cinco criterios del lote del folio (`/home/user/tcg-vault-mx/.claude/herramientas/_enc_fe_binder_folio.md:25-29`) y los del binder en celular; permisos igual (qué puede cambiar cada cuenta lo decide el servidor); gradeadas, sellado y piezas de cliente como están.
⛔ `skip`/`only`. ⛔ `new RegExp(` armado con argumentos. Texto nuevo solo si hace falta: es y en parejos, sin jerga, y lo marcas POR RATIFICAR. Si algo toca dinero de un modo que estos criterios no dicen, PARA e informa.

## Correr
vitest de `components/master-set` y de `admin/m1` (y lo que toques), `tsc --noEmit` y lint: rc 0. Mutaciones: una por criterio, k/N.

## Etapas y commits
E1 criterios 1 y 2 (y 3 si procede) · E2 criterio 4 · E3 criterio 5 · tu sección «Frontend» de `docs/STATUS.md` SUSTITUYENDO (el tablero está en 150 de 150 líneas: no añadas ninguna), en commit propio `[skip ci]`. Tu último commit, de código y sin `[skip ci]`.

## Informe (≤ 12 líneas)
LISTO / NO LISTO · Paso 0 con `fichero:línea` · commits · por criterio qué mediste, su rojo y k/N · BF-S1: cerrado o por qué no · pruebas existentes cambiadas (`fichero:línea`, antes y después) · POR RATIFICAR · NO MEDIDO · limpieza (`ps` y `lsof` resumidos; carpeta borrada).
