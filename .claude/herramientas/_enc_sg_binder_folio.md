# Encargo: `seguridad-lead`, BINDER-FOLIO-SIN-PRECIOS — pasada del lote entero (pantalla de DINERO: precios de compra, de venta y bounty)

Eres un agente nuevo. Rol `seguridad-lead` (techlead + red + blue): mides, atacas TU pila local y dictas veredicto; no corriges. Lee primero ENTERO `/home/user/tcg-vault-mx/.claude/herramientas/_reglas_compuertas.md`.

## Qué se revisa
Copia compartida `/home/user/tcg-vault-mx/.claude/worktrees/binder-folio`, rama `claude/binder-folio`, cabeza de CÓDIGO `869d581a7406c6553e384b77d21d238b9fc0333a` (encima puede haber un commit de tablero de `qa`, `[skip ci]`, solo `docs/STATUS.md`). El lote contra su base `2d75972d28cdeb205dae84dd82279a33ee20071c`: solo `frontend/`, el tablero y el censo de pruebas (9 archivos de pantalla, +501 −24); sin servidor, sin contrato, sin base de datos. Qué se pidió: `/home/user/tcg-vault-mx/.claude/herramientas/_enc_fe_binder_folio.md` (criterios 1 a 5).

En corto: en «Inventario (editar)», al llegar a una carta por «Buscar por folio» o por una liga `?folio=INV-…`, el panel de la variante ahora trae «Precios» (compra, venta, bounty). Para eso la pantalla pide el álbum ENTERO del set (`GET /admin/inventory/master-sets/:setId`) con la clave de caché del álbum y refresco al montar (`FolioVariantDrawer.tsx`, nuevo).

## Tu carpeta
`/tmp/claude-0/s/336600705582/scratchpad/sg-folio` (con `tmp` como `TMPDIR`); datos `/var/tmp/sg-folio-pg`; puertos SOLO 63000-63499. UNA pila: servidor + base. NO compiles la tienda salvo que un ataque lo exija (y entonces espera a que `pgrep -fc 'next/dist/bin/next'` dé 0); la pantalla en navegador la mide `qa`. Máquina cargada: jest y vitest con pocos hilos.

## Qué medir y atacar (k/N)
1. **Quién puede leer qué.** Roles que hoy pueden buscar por folio frente a roles que pueden leer el álbum del set y sus precios: ¿este camino le enseña a alguna cuenta un precio de compra, un costo o un bounty que antes no podía ver? ¿Y si una cuenta puede buscar el folio pero el servidor le niega el álbum: qué ve?
2. **Quién puede escribir.** Los servicios que usa «Guardar precios» y el bounty desde este panel: con cuentas de operador y de marketing, directo al servidor ⇒ rechazado y sin escrituras; con la variante de otra carta; con importes negativos, enormes o con decimales; doble envío.
3. **Precio viejo como riesgo de dinero.** ¿Hay algún orden de respuestas (guardado lento, fallo y reintento, dos pestañas, cambio de cuenta en la misma pestaña) en que el panel enseñe como vigente un precio que ya no lo es y el dueño lo vuelva a guardar encima? La clave de caché no lleva la cuenta: ¿qué queda en memoria al cerrar sesión y entrar con otra?
4. **La liga `?folio=`.** Lo que venga en el parámetro: ¿se refleja en pantalla, en una petición o en un registro sin limpiar?
5. **Peso.** Cada búsqueda por folio trae el álbum completo del set: tamaño y tiempo de la respuesta con un set grande sembrado, y qué pasa con muchas búsquedas seguidas (límite de peticiones, carga en la base).
6. **Calidad del cambio (techlead):** duplicación frente al camino del álbum (`variant-price-props.ts`), manejo de carga y error, y la fuerza de las pruebas nuevas (`M1View.folioPrices.test.tsx`: la del criterio 4 solo afirma una llamada y usa una espera fija). Dos o tres mutaciones en TU copia ⇒ ¿qué se pone rojo?
7. **Análisis estático y secretos:** nada con forma de secreto añadido; ningún `RegExp` armado con argumentos en las pruebas nuevas.
8. **Regresión del servidor en lo que toca:** las suites de `inventory` y de precios de variante que cubren esos servicios (no la suite entera).

## Tablero e informe
Tu sección `## Seguridad` de `docs/STATUS.md` en la copia compartida (tope 150 líneas): SUSTITUYE, conserva compactos los abiertos que ya trae, commit propio `[skip ci]` solo de esa ruta, con `git status` limpio antes de editar (`qa` commitea la suya en la misma copia).
Informe (≤ 12 líneas): veredicto de seguridad y de calidad (APROBADO / CON OBSERVACIONES / RECHAZADO) y si algo CONDICIONA publicar; cada punto con su k/N; hallazgos con id desde BF-S1 (seguridad) y BF-T1 (calidad de código), severidad y rol dueño, diciendo cuáles son del lote y cuáles anteriores; NO MEDIDO; limpieza con `ps` y `lsof` pegados.
