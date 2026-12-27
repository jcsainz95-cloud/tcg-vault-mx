# Encargo: `qa`, BINDER-FOLIO-SIN-PRECIOS — pasada del lote entero (pantalla de DINERO: precios de compra, de venta y bounty)

Eres un agente nuevo. Rol `qa`: mides y dictas veredicto; no corriges. Lee primero ENTERO `/home/user/tcg-vault-mx/.claude/herramientas/_reglas_compuertas.md`.

## Qué se revisa
Copia compartida `/home/user/tcg-vault-mx/.claude/worktrees/binder-folio`, rama `claude/binder-folio`, cabeza de CÓDIGO `869d581a7406c6553e384b77d21d238b9fc0333a` (encima puede haber un commit de tablero de `seguridad-lead`, `[skip ci]`, solo `docs/STATUS.md`: compruébalo). El lote contra su base `2d75972d28cdeb205dae84dd82279a33ee20071c`: solo `frontend/`, el tablero y el censo de pruebas (9 archivos de pantalla, +501 −24); sin servidor, sin contrato, sin base de datos.

De dónde viene: el dueño (no es programador) escribió «No sale en el binder de inventario en móvil el apartado de comprar y poner en bounty» (`/home/user/tcg-vault-mx/HECHOS.md:680`). El lote anterior lo arregló entrando por el álbum; calidad halló (BM-Q1) que, llegando a la carta por «Buscar por folio» o por una liga `?folio=INV-…`, el panel de la variante seguía sin «Precios». Este lote lo arregla: lee qué se pidió en `/home/user/tcg-vault-mx/.claude/herramientas/_enc_fe_binder_folio.md` (criterios 1 a 5).

## Tu carpeta
`/tmp/claude-0/s/336600705582/scratchpad/qa-folio` (con `tmp` como `TMPDIR`); datos `/var/tmp/qa-folio-pg`; puertos SOLO 62500-62999. UNA pila: servidor + base + UNA compilación de la tienda en modo REAL (contra tu servidor); antes de `next build` espera a que `pgrep -fc 'next/dist/bin/next'` dé 0. NO compiles la versión simulada: esa suite la corre la CI de la rama y la leo yo. Máquina cargada: jest y vitest con pocos hilos. Capturas (datos inventados) en `/tmp/claude-0/s/336600705582/scratchpad/folio-capturas/qa` (esa carpeta NO se borra).

## Qué medir (k/N)
1. **El camino real, en navegador contra tu servidor** (es y en, 390×844 y 1280×800; cuenta del dueño y cuenta de operador, inventadas): por «Buscar por folio» y por la liga `?folio=INV-…`, con una pieza suelta de la tienda ⇒ «Precios» con los mismos valores que al abrir esa variante desde el álbum (compra, venta, bounty); dueño ⇒ abierta y editable; operador ⇒ plegada, de solo lectura y con su línea. La fila del folio sigue resaltada.
2. **Guardar** compra, venta y bounty desde el camino del folio: queda guardado en el servidor, el panel enseña lo nuevo sin recargar, y al abrir después por el álbum no salen valores viejos. Y al revés: guardar por el álbum y abrir por folio.
3. **Precios lentos o caídos** (retrasa y corta la petición de precios): el panel abre con sus piezas y la fila resaltada, dice que carga o que no pudo, «Reintentar» funciona; nunca enseña precios viejos, vacíos o en cero como vigentes.
4. **Sin cambio:** gradeadas, sellado y la pieza de un cliente quedan como antes; y entrando por el álbum, ¿sale alguna petición nueva al servidor? (cuéntalas en tu pila y compáralas con lo que hace el código de la base, leído).
5. **Permisos:** con la cuenta de operador, por la pantalla y directo al servidor, no se puede cambiar precio ni bounty.
6. **Bordes que vi al leer el cambio (mídelos, no los des por ciertos):** (a) una pieza cuyo acabado no tiene casilla en el álbum del set llega por folio y queda sin «Precios» y sin aviso: ¿qué ve el dueño y lo entiende?; (b) «Alta rápida» abierta antes de que lleguen los precios: ¿queda vacía la compra sugerida?; (c) el camino del folio pide el álbum ENTERO del set: con un set grande sembrado (200 cartas o más), ¿cuánto tarda en aparecer «Precios» en celular?; (d) dos folios buscados seguidos, de sets distintos: ¿alguna vez se ven los precios del anterior?
7. **Una observación previa al lote, por el ÁLBUM** (fila `BINDER-ALBUM-PRECIOS-VIEJOS`; la vio el constructor en vitest): tras «Guardar precios», plegar y volver a abrir «Precios» sin cerrar el panel enseña los valores de antes. Mídela en tu pila (k/N) y di si es cierta, su severidad y si por el camino del folio pasa lo mismo.
8. **¿Se entiende?** Lee los tres textos nuevos (cargando, no se pudieron cargar, «Reintentar») como alguien que no es programador, en es y en. Teclado y lector: el aviso se anuncia una vez y «Reintentar» se alcanza con teclado.
9. **Rojo demostrado, en TU copia:** dos o tres mutaciones (p. ej. quitar el refresco al montar; pasar al panel precios sin esperar a los frescos; no pasar `priceSetId`) ⇒ ¿qué pruebas se ponen rojas? Y juzga la prueba del criterio 4 (`M1View.folioPrices.test.tsx`): solo afirma una llamada y usa una espera fija; ¿puede dar verde falso?
10. **Regresión:** vitest de `admin/m1` y `components/master-set`; `tsc --noEmit` y lint del frontend; paridad de claves es/en.

## Tablero e informe
Tu sección `## QA` de `docs/STATUS.md` en la copia compartida (tope 150 líneas): SUSTITUYE, conserva compactos los abiertos que ya trae, commit propio `[skip ci]` solo de esa ruta, con `git status` limpio antes de editar (seguridad commitea la suya en la misma copia).
Informe (≤ 12 líneas): veredicto (APROBADO / CON OBSERVACIONES / RECHAZADO) y si algo CONDICIONA publicar; cada punto con su k/N; hallazgos con id desde BF-Q1, severidad y rol dueño, diciendo cuáles son del lote y cuáles anteriores; NO MEDIDO; limpieza con `ps` y `lsof` pegados.
