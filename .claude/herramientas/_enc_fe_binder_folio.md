# Encargo — `frontend` — BINDER-FOLIO-SIN-PRECIOS (lote chico propio; hallazgo BM-Q1 de calidad)

Lee ENTERO antes de empezar: `/home/user/tcg-vault-mx/.claude/herramientas/_reglas_constructores.md` (26 líneas).

- Copia: `/home/user/tcg-vault-mx/.claude/worktrees/binder-folio` · rama `claude/binder-folio` · nace de `2d75972d28cdeb205dae84dd82279a33ee20071c` (lo publicado hasta la PR 230 + el lote del binder en celular, que es la PR 231 abierta). No escribas en la copia principal ni en la copia `binder-movil`.
- Carpeta: `/tmp/claude-0/s/336600705582/scratchpad/fe-folio` (con su `tmp`) · puertos 62500-62999. Modo simulación: no necesitas servidor ni base de datos.
- Tus rutas: `frontend/` y tu sección de `docs/STATUS.md`. ⛔ `backend/`, contrato y anexos.
- Una sola compilación de la tienda a la vez en la máquina: antes de `next build`, espera a que `pgrep -fc 'next/dist/bin/next'` dé 0. Vitest con pocos hilos (hay más agentes).

## Qué pasa hoy (medido por calidad con la tienda levantada, 6 de 6; compruébalo tú en simulación antes de tocar nada)
En «Inventario (editar)», al llegar a una carta por «Buscar por folio» o por una liga con `?folio=INV-…`, el panel de la variante NO trae la sección «Precios», ni con la cuenta del dueño ni con la de operador. Desde el álbum sí la trae. Para el dueño es la misma queja de HECHOS:680: no ver dónde poner el precio de compra ni el bounty.

Leído en esta copia (compruébalo, no lo des por bueno):
- `frontend/src/app/[locale]/(admin)/admin/m1/M1View.tsx:169-189` (`folioSearch`) abre el panel con `drawerFromItem(item)` (`:182`); `:214-221` hace lo mismo con la liga `?folio=`.
- `M1View.tsx:244-262` (`drawerFromItem`) no pasa `pricing`; el álbum sí lo pasa en `openVariant` (`:274`, `pricing: variant.pricing`).
- `frontend/src/app/[locale]/(admin)/admin/m1/VariantDrawer.tsx:378`: «Precios» solo se pinta si llega `pricing` y el producto no es sellado.

## PASO 0 — medir antes de construir (si la respuesta es «no hay», PARA e informa)
1. Reproduce el hueco en simulación con una prueba roja (folio de una pieza suelta de la tienda ⇒ panel sin «Precios»).
2. ¿Qué servicio YA PUBLICADO da los precios de una variante (carta + acabado) sin cambiar el contrato? Búscalo con `grep`, no abras entero `frontend/src/lib/api.ts`. Candidatos leídos y NO comprobados: `getMasterSetBinder` y las respuestas que traen `pricing: VariantPricingDTO` en `frontend/src/types/contract.ts`. Di con `fichero:línea` cuál usas y por qué alcanza (qué campos trae la pieza hallada por folio para llegar a él).
3. ¿Cómo consigue el camino del álbum los valores frescos después de guardar un precio? El camino del folio debe quedar igual de fresco.
Si ningún servicio publicado lo da: NO inventes uno ni toques `backend/`. Para, y di exactamente qué dato falta y de dónde tendría que salir; eso va al `arquitecto`.

## Criterios de aceptación (rojo primero)
1. Por «Buscar por folio» y por la liga `?folio=INV-…`, con una pieza SUELTA de la tienda: el panel trae «Precios» con los mismos valores que al abrir esa misma variante desde el álbum (compra, venta y bounty), y con la regla del lote del binder tal cual: cuenta del dueño ⇒ abierta; otra cuenta ⇒ plegada, de solo lectura y con la línea `admin.drawer.pricesOwnerOnly`. La fila del folio sigue resaltada. Rojo: hoy no hay sección.
2. Guardar un precio o un bounty desde ese panel hace lo mismo que desde el álbum y, al terminar, el panel enseña los valores nuevos sin recargar la página. Si después se abre esa variante desde el álbum, tampoco salen valores viejos.
3. Si los precios de la variante tardan o no cargan, el panel ABRE igual, con sus piezas y la fila resaltada, y en el lugar de «Precios» lo dice (cargando / no se pudieron cargar, con forma de reintentar). Nunca enseña precios viejos, vacíos o en cero como si fueran los vigentes. Texto es y en parejos, sin jerga y sin primera persona.
4. Sin cambio: gradeadas, sellado y piezas de un cliente (el «Detalle de pieza» de solo lectura) quedan como están; y por el camino del álbum no sale NINGUNA petición nueva al servidor (cuéntalas antes y después y da las dos cifras).
5. Permisos intactos: qué puede cambiar cada cuenta lo sigue decidiendo el servidor; la pantalla no habilita nada a quien no es dueño.

## Pruebas
- vitest con el proveedor de rol REAL (sin simular `useRole`): folio con dueño ⇒ «Precios» abierta con «Compra», «Venta» y el bounty; folio con operador ⇒ plegada y con la línea; precios que no cargan ⇒ el aviso del criterio 3; guardar ⇒ valores nuevos. Mutaciones rojas de cada criterio (k/N).
- Playwright en simulación (es y en) a 390×844 y 1280×800: por el buscador y por la liga, con dueño y con operador. Capturas con datos inventados en `/tmp/claude-0/s/336600705582/scratchpad/folio-capturas` (esa carpeta NO se borra). Di cuántas pruebas `mockOnly` nuevas añades (el censo lo actualiza `devops`). ⛔ `RegExp` armados con argumentos de función en pruebas (los marca el análisis estático), `waitForTimeout`, `skip`, `only`.
- `tsc`, lint, paridad de textos es/en, vitest completo de `admin/m1` y de `components/master-set`. Ninguna prueba existente pierde un `expect` (si cambias una, di `fichero:línea`, antes y después).

## Fuera de este lote (repórtalo como observación, no lo construyas)
- El orden de las secciones del panel, «Alta rápida» encima de «Precios» y la frase «Los cambios pisan lo que ve el cliente · queda en bitácora.» para el operador (ya anotados: BM-Q2 a BM-Q4).
- Quién puede poner el precio de una pieza al publicarla (OPERADOR-PRECIO-PIEZA: espera una respuesta del dueño).
- Una sección «Precios» para gradeadas.

## Informe (máx. 20 líneas)
LISTO / NO LISTO / PARÉ EN EL PASO 0; commits; respuesta del Paso 0 con `fichero:línea`; por criterio qué mediste y k/N; textos nuevos es/en tal cual; pruebas existentes que cambiaste; observaciones; limpieza (`ps` y `lsof` resumidos, carpeta borrada salvo las capturas).
