# Encargo: `qa`, §ALTA-LOTE — la página nueva «Alta por lote» de Inventario (módulo `inventory`: toca dinero)

Rol `qa`: revisas el diff, corres pruebas y recorres las pantallas en navegador real contra una pila real tuya. NO corriges código. Escribes SOLO tu sección `## QA` de `docs/STATUS.md`.

## Dónde
- Copia `/home/user/tcg-vault-mx/.claude/worktrees/alta-lote`, rama `claude/alta-lote`. Cabeza a medir: la del mensaje de arranque. Base de comparación (lo publicado): `3f9b8f894a14b34281280e95796aff1162f23adc`.
- En la copia compartida no se arranca nada: saca el código con `git archive <cabeza>` a TU carpeta `/tmp/claude-0/s/336600705582/scratchpad/qa-alta`; datos de Postgres en `/var/tmp/qa-alta-pg` (con `ulimit -v 3000000`); puertos SOLO 60000-60499. UNA sola pila (API + tienda + Postgres + Redis). `node_modules` se COPIAN con `cp -a` desde `/home/user/tcg-vault-mx/backend/node_modules` y `/home/user/tcg-vault-mx/frontend/node_modules` (⛔ `npm ci` / `npm install`).
- Entorno PROPIO limpio (`env -i PATH="$PATH" HOME="$HOME" …` + archivo tuyo con valores inventados). ⛔ usar, listar o imprimir llaves del entorno de la sesión. ANTES del primer arranque de cualquier API o suite, veta la salida a proveedores (URLs locales, llaves inventadas). Stripe: solo el doble local. Nada contra la tienda real.
- Jest se corre como la CI: con `NODE_ENV=test` (`.github/workflows/ci.yml:146`); con otro valor el límite de peticiones queda activo y da 429 falsos. Tu API levantada aparte NO corre en `test`: ahí los límites sí aplican (un 429 es de tu arnés, cuéntalo).
- UNA sola compilación de la tienda a la vez en la máquina (`pgrep -fc 'next/dist/bin/next'` debe dar 0 antes de `next build`).

## Qué es
El botón «Alta por lote» de Inventario abría una ventana chica; ahora abre una página completa (`/[locale]/admin/m1/alta`) con tres pasos: «Armar» → «Revisar» → «Listo». Contrato: `docs/API_CONTRACT_ALTA_LOTE.md` (103 líneas; léelo ENTERO). Descripción de la maqueta aprobada: `/home/user/tcg-vault-mx/.claude/herramientas/maqueta_alta_lote.md`. Capturas de `frontend`: `/tmp/claude-0/s/336600705582/scratchpad/alta-lote-capturas` (míralas, no las borres).

## Paso 0 (si algo falla, PARA e informa)
`tsc` de servidor y tienda 0; suites `alta-lote-*` y `photo.e2e-spec` de integración; vitest de `admin/m1`; paridad de claves es/en. Di k/N y duración.

## Lo que mides (cada punto con k/N; navegador real en es y en, a 390 y a 1280 de ancho)
1. **Criterios 1 a 22 del contrato**, uno por uno: conforme / no conforme / NO MEDIDO, con la cifra.
2. **Dinero por rol, en pantalla Y en la red.** Operador: costo vacío y obligatorio; nunca ve precio de venta, mercado ni sugerido; en las respuestas del servidor esas claves están AUSENTES (no en cero). Súper-admin: costo prellenado con el sugerido, «Se venderá en», totales. Centavos enteros; costo cero SOLO con regalo; aportación manda el porcentaje y NO el costo; el porcentaje de fábrica sale del ajuste del servidor; el lote nace en «Compra» (antes «Aportación»).
3. **Nada se pierde ni se duplica.** Lote de 200 líneas de punta a punta por rol. Línea de 250 copias repartida en tandas con un fallo a media subida ⇒ el total creado es exactamente el pedido. Dos pestañas subiendo a la vez ⇒ sin duplicar. Respuesta perdida mientras el servidor confirma (502 sin cuerpo de la aplicación) ⇒ N piezas, no 2N. Recargar o cerrar a media captura y a media subida ⇒ el lote sigue. Línea que falla ⇒ se queda con nombre y motivo; las demás suben.
4. **Las dos pantallas de alta que ya existían (alta tipo binder y alta rápida): NO deben cambiar.** Respuesta perdida + cambio en el carrito + reenvío ⇒ ni piezas duplicadas ni pantalla atascada; compara con la base (`3f9b8f89`): mismo comportamiento.
5. **Lo que la ventana vieja hacía y la página debe seguir haciendo** (inventario AL-4): set, buscador, «Cargar más», idioma, versiones de liga, patrón (la carta con patrones nace «Elige versión»), ubicación, compra o aportación con porcentaje, regalo, «Vaciar lote». «Agregar gradeada» ganó ubicación y compra o aportación. `/admin/m1?addQ=` lleva a la página.
6. **«Listo» dice la verdad:** «A la venta» solo de lo que la tienda pública muestra de verdad (abre la ficha pública); «En inventario, sin publicar: motivo» con el motivo correcto (sin precio, frenada por costo, retirada, se publicará sola). Pieza sin precio de mercado: entra y NO queda a la venta.
7. **Uso real (UX):** en 390 de ancho todo en una columna, sin desbordes ni botones fuera de alcance; textos en español claro; foco y teclado; estados de carga, vacío y error; coherencia con `docs/DESIGN_SYSTEM.md`. Di la fricción que veas aunque no sea un defecto.
8. **Pruebas del lote:** ¿cada criterio tiene prueba que falle si se rompe? Elige 4 mutaciones tuyas (dos de servidor, dos de pantalla), aplícalas en TU carpeta y di cuántas pruebas caen.

## Entrega
- Tu sección `## QA` de `docs/STATUS.md` en la copia compartida: sustituye, no crezcas (tope 150 líneas; `bash scripts/check-doc-size.sh` rc=0). Commit `[skip ci]` SOLO de esa ruta, sin `push`. Hallazgos con id `AL-Q1…`, severidad, rol dueño y fecha.
- Limpieza: tus procesos detenidos por PID, tu carpeta y tus datos borrados (`rm -rf` con ruta literal, sin barra final), comprobado con `ls`.

## Informe (≤ 14 líneas)
VEREDICTO (APROBADO / CON OBSERVACIONES / RECHAZADO) y si algo condiciona publicar; paso 0; criterios 1 a 22 (conformes / no / sin medir); dinero por rol; duplicados (cifras); binder y alta rápida frente a la base; «Listo»; UX; mutaciones; hallazgos nuevos con id; lo NO MEDIDO; SHA de tu commit; limpieza.
