# Encargo URGENTE: `qa`, §BUSCADOR-MOVIL — el buscador siempre visible en el celular (pedido directo del dueño)

Eres un agente nuevo. Lee PRIMERO `/home/user/tcg-vault-mx/.claude/herramientas/_reglas_compuertas.md` (20 líneas: rigen todas). Después, el pedido LITERAL del dueño y la imagen: `/home/user/tcg-vault-mx/.claude/herramientas/_enc_fe_buscador.md` (sección «El pedido del dueño») y `/home/user/tcg-vault-mx/.claude/herramientas/buscador-movil-pedido.webp` (ábrela con Read).

## Dónde
Copia compartida `/home/user/tcg-vault-mx/.claude/worktrees/buscador-movil` (rama `claude/buscador-movil`). La CABEZA a medir y lo que dijo el constructor vienen en tu mensaje de arranque. Nació de `f70f5949` (= lo publicado). Tu carpeta: `/tmp/claude-0/s/336600705582/scratchpad/qa-busc`; datos de Postgres `/var/tmp/qa-busc-pg`; puertos SOLO 60000-60499. UNA pila real (API + base con datos de prueba + tienda compilada). Solo toca pantallas: no hay contrato, base de datos ni dinero en este lote (compruébalo con `git diff --stat f70f5949..<cabeza>`: si toca algo fuera de `frontend/`, `docs/DESIGN_SYSTEM.md` o `docs/STATUS.md`, dilo lo primero).

## Qué mides (en PANTALLA, Playwright con Chromium a 390×844, táctil; cada punto con k/N o la cifra)
1. **«LISTO CUANDO» del dueño:** en Inicio (`/es`) y en Comprar (`/es/catalog`), sin desplazar ni tocar nada, el campo está entero dentro de la primera pantalla, justo debajo de la barra, a todo lo ancho, con lupa a la izquierda y el texto exacto «Busca tu carta: Pikachu, PRE 078». Buscar «Pikachu» y «PRE 078» enseña resultados: desde Inicio (lleva a `/es/catalog?q=…`) y tecleando en Comprar (filtra ahí mismo). Di con qué datos de prueba.
2. **«En todas las páginas»:** además ficha de una carta, carrito, checkout de invitado, entrar/cuenta, vender, sellado y una página legal: el campo está y nada queda tapado ni encimado (tampoco con el menú de las dos rayas abierto ni con el aviso del sitio, si sale).
3. **Comprar conserva lo puesto:** con una pestaña distinta, un orden distinto y un filtro del panel puestos, buscar los conserva; la ✕ borra SOLO el término; el campo de dentro de FILTROS y el de la barra enseñan siempre lo mismo, escribas en uno o en otro; «atrás» del navegador se comporta con sentido.
4. **«CUIDADO» 1:** alto real de la barra en celular (el dueño dice que pasa de 77 a unos 137 px: da tu cifra). Tras desplazar 600 y 2,000 px en Comprar, la fila de FILTROS y Novedades queda pegada justo debajo de la barra: su borde superior ≥ el borde inferior de la barra y sin hueco (≤ 1 px). Revisa igual cualquier otro elemento fijo de la tienda en celular (cuenta, checkout, carpeta de set).
5. **«CUIDADO» 2:** `font-size` calculado del campo ≥ 16 px; al enfocarlo la página no cambia de escala. El zoom de un iPhone real no se reproduce aquí: dilo como NO MEDIDO.
6. **Sin salto al cargar:** el HTML que entrega el servidor ya trae el campo (búscalo en la respuesta de `/es` y `/es/catalog`), y el alto de la barra es el mismo al cargar y 2 s después.
7. **Escritorio (1280×800):** el campo NO aparece y la barra mide lo mismo que antes (lee las clases; el «antes» no se compila).
8. **Bordes:** vacío o solo espacios (no navega), 300 caracteres, «Pokémon», `<script>alert(1)</script>`, `a&productType=graded`, `%`, `#`, un emoji: ni se rompe la página ni se cuela otro parámetro; sin resultados sale el aviso que ya existe. En inglés (`/en`) el texto sale en inglés.
9. **Uso:** etiqueta accesible, foco visible, alto táctil ≥ 44 px, el teclado ofrece «Buscar», contraste del texto de ejemplo, y que un Enter en el campo no envíe ni borre otro formulario de la página (checkout).
10. **Regresión:** batería vitest de `frontend` (k/N), `tsc`, y los Playwright existentes de Inicio, Comprar, barra, carrito y checkout (k/N). Las pruebas nuevas del constructor, ¿muerden? Tres mutantes como máximo (quitar el campo en celular; letra menor de 16 px; desligar la fila de FILTROS del alto de la barra): k/3 en rojo.
11. Lo que el constructor marcó POR RATIFICAR: tu opinión, una línea cada uno.

## Entregas
- Capturas para el dueño, a 390×844 y `deviceScaleFactor: 2`, en `/tmp/claude-0/s/336600705582/scratchpad/buscador-capturas/` (NO borres esa carpeta): `qa-inicio.png`, `qa-comprar.png`, `qa-comprar-pikachu.png` (resultados) y `qa-comprar-desplazado.png` (fila de FILTROS bajo la barra).
- Tu sección `## QA` de `docs/STATUS.md` en la copia compartida, commit `[skip ci]` como dicen las reglas (hay una PR abierta sobre esta rama: no hagas `push`; lo sube el orquestador cuando toque).
- **Veredicto: APRUEBA o RECHAZA.** Hallazgos numerados `BM-Q1…`, cada uno con: qué pasa en pantalla, cómo se reproduce, si BLOQUEA o no, y fecha propuesta si no bloquea.

## Informe (≤16 líneas)
Veredicto; cada punto 1-10 con su medida; hallazgos; lo NO MEDIDO; SHA de tu commit; limpieza hecha (procesos, `qa-busc`, `/var/tmp/qa-busc-pg`). Es URGENTE: no amplíes el alcance; si algo no se puede medir en 10 minutos, dilo como NO MEDIDO y sigue.
