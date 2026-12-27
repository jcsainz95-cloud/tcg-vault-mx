# Encargo `frontend` — URGENTE: las tres fechas de 2027 en la página del Card Show y en la vista previa del enlace

Lee ENTERO `/home/user/tcg-vault-mx/.claude/herramientas/_reglas_constructores.md` (27 reglas) antes de tocar nada.

- **Por qué corre prisa:** el dueño anuncia el Card Show en redes el lunes 28-dic a las 8:30 AM de CDMX (14:30 UTC) y quiere esto publicado antes. Después de ti van `qa` y `seguridad-lead`, y la publicación es del dueño. Lote chico: no añadas alcance; si algo se tuerce, dímelo en vez de ampliar.
- **Copia y rama:** `/home/user/tcg-vault-mx/.claude/worktrees/cs-fechas`, rama `claude/cardshow-fechas-2027`, cabeza `e5985d52` (= lo publicado `704fc4ef` + la decisión). Trabajas solo en esa copia; no escribas en la copia principal ni en otra. ⛔ `git push`.
- **Carpeta:** `/tmp/claude-0/s/336600705582/scratchpad/fe-csf` (con su `tmp`). **Puertos:** solo 64000-64499. **Capturas:** `/tmp/claude-0/s/336600705582/scratchpad/csf-capturas` (esa carpeta NO se borra).
- **Tus rutas:** `frontend/` y tu sección de `docs/STATUS.md`. `docs/DECISIONES.md` es del arquitecto: se lee, no se edita. En `backend/` no se toca nada; no hay cambio de contrato ni de base de datos.

## El pedido del dueño (literal, `HECHOS.md:694`)
«1. En la página, cambiar «Fechas: por anunciar» por las tres fechas de 2027: 17 y 18 de abril, 21 y 22 de agosto, 27 y 28 de noviembre. 2. En la vista previa que sale al compartir el enlace, quitar «5 y 6 de diciembre de 2026» y «Entrada libre», y poner las tres fechas de 2027. En 2027 habrá boletos. No anunciar todavía precios ni venta de boletos.»

## Lo que manda
La decisión del arquitecto: `docs/DECISIONES.md`, ÚLTIMA sección, «§CARDSHOW-FECHAS-2027» (13 renglones; búscala con Grep y léela entera). Ahí están los textos LITERALES, la regla de caducidad, los nombres de las imágenes, las palabras vetadas y los criterios CSF-1 a CSF-6. Copia los textos de ahí letra por letra, no de este encargo. Si te falta un texto que la decisión no trae, dímelo como POR RATIFICAR con su literal.

## Paso 0 — mide antes de construir (y me lo dices en el informe)
La tienda real responde hoy en su API pública: `stage: "before"`, `event: null`, `brand.jakomi: false`, `sections: []`, `notifyOpen: true`. Con esa respuesta (sírvela tú desde un sustituto local en tus puertos; no apuntes tu pila a la tienda real; para pruebas, datos de contacto inventados):
1. Saca el HTML completo que entrega el servidor en `/card-show` (con `<head>`, datos estructurados y textos ocultos) y busca: «diciembre», «2026», «Entrada libre», «gratis», «Jakomi», «San José», «$», «boleto», «pase», «preventa», «comprar». Lista qué sale y de qué archivo viene (`_page/PublicPage.tsx` importa también el contenido viejo `@/content/card-show`). Lo que contradiga las fechas nuevas o use una palabra vetada DENTRO de lo que cubre la decisión (texto visible de la etapa `before`, etiquetas de compartir, imágenes) se arregla en este lote. Lo que quede fuera, me lo dices con `fichero:línea` y no lo tocas.
2. Si la página `before` enlaza a `card-show-cdmx.ics` o a otra ruta que diga diciembre.
3. Qué etiquetas finales quedan en `<head>` (título, descripción, `og:*`, `twitter:*`) entre `layout.tsx` y `page.tsx`, hoy y con tu cambio.

## Qué construir (resumen; el detalle es la decisión)
1. Lista única de las tres ediciones en `frontend/src/content/card-show-page.ts` y la regla de «vigentes» (hora de `America/Mexico_City`, calculada en cada petición, con reloj inyectable para las pruebas).
2. Etapa `before` (`_page/PublicPage.tsx` ≈:499-512): rótulo, un renglón por fecha y la entradilla nueva. Etapa `after`: `nextLede`.
3. Vista previa (`frontend/src/app/card-show/layout.tsx` ≈:70-102): título, descripción y texto alternativo, en Open Graph y en Twitter, con y sin Jakomi; e imagen según la primera fecha vigente. `page.tsx` ≈:31: la misma elección para su imagen de respaldo.
4. Imágenes en `frontend/public/card-show/`: las tres nuevas y `og.png` sobrescrita con la neutra. La neutra YA existe en la rama de boletos: `git -C /home/user/tcg-vault-mx/.claude/worktrees/cs-fechas show ec0d337225bf:frontend/public/card-show/og.png` (43,623 B; logo TCG HUNT y «Card Show CDMX», sin fechas). Si la tomas byte por byte, la unión posterior de las dos ramas no choca en ese archivo; las tres nuevas deben verse de la misma familia. Genera con lo que hay en la máquina (Chromium ya está instalado; las tipografías son las que `layout.tsx` declara con `next/font/local`); nada bajado de internet, ninguna dependencia nueva. 1200×630, PNG, menos de 300 KB cada una. Si usas un guion para generarlas, o queda versionado dentro de `frontend/` (corto) o no queda: dime cuál.

## Pruebas (cada una vista en rojo antes)
- CSF-1 a CSF-6 tal como los escribe la decisión. CSF-5 con reloj inyectado en los cuatro instantes que nombra. CSF-6: palabras enteras (que «compra-venta» no dispare «comprar»), sobre el texto propio de la etapa `before`, las etiquetas de compartir y los textos de donde salen las imágenes.
- CSF-4 «la imagen responde 200, `image/png`, 1200×630»: mídelo contra la tienda COMPILADA, para las tres nuevas y para `og.png` (el arquitecto dejó como supuesto no medido que los PNG nuevos se sirven igual que `og.png`). Lo que DICE cada imagen no lo puede leer una prueba: copia las cuatro a la carpeta de capturas y las miro yo.
- Pruebas existentes: ninguna se cambia para que pase; si una cambia por la decisión (p. ej. `PublicPage.test.tsx:18` o `frontend/e2e/card-show.spec.ts:45`): `fichero:línea`, antes y después. 0 `skip`/`only`; sin `new RegExp` armado con argumentos. Cada `mockOnly` NUEVA en Playwright obliga a un paso de censo de otro rol y aquí no hay tiempo: evítalas; si no puedes, dime cuántas y cuáles.

## Medir antes de informar
- vitest completo, `tsc`, lint: rc y k/N.
- Una sola compilación de la tienda a la vez en la máquina (`pgrep -fc 'next/dist/bin/next'` debe dar 0 antes de la tuya; da rc 1 cuando hay 0 procesos). Con la tienda compilada y tu sustituto de la API: capturas de `/card-show` en `before` a 390 y a 1280 (sin desplazamiento horizontal a 390; los tres renglones enteros) y el `<head>` resultante guardado en un archivo de texto en la carpeta de capturas, sin Jakomi y con Jakomi.

## Tablero e informe
- `docs/STATUS.md` mide 150 de 150 líneas: SUSTITUYE dentro de tu sección, no borres ids abiertos de nadie. `git diff -- docs/STATUS.md` debe enseñar SOLO tu sección. Commit propio `[skip ci]`; tu ÚLTIMO commit, de código (sin `[skip ci]`).
- Informe ≤ 12 líneas: commits; lo medido en el Paso 0; k/N; rojos vistos; pruebas previas tocadas; `mockOnly` nuevas; POR RATIFICAR (literales); NO MEDIDO; rutas de capturas e imágenes; y la limpieza (carpeta borrada, `ps` y `lsof` resumidos).
