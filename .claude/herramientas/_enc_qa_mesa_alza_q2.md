# Encargo: `qa`, §MESA-ALZA — pasada CORTA sobre el arreglo de pantalla MA-Q2 (y MA-Q1, MA-Q3 parcial)

Rol `qa`. NO corriges código. Escribes SOLO tu sección `## QA` de `docs/STATUS.md`. Antes de nada lee ENTERO `/home/user/tcg-vault-mx/.claude/herramientas/_reglas_compuertas.md`.

## Dónde
- Copia `/home/user/tcg-vault-mx/.claude/worktrees/mesa-alza`, rama `claude/mesa-alza`. Cabeza a medir: en el mensaje de arranque.
- Tu alcance es SOLO `git diff 49eeebdd 354fd8e0` (5 archivos: `M5View.tsx` +53, `price-increase.tsx` 7, una prueba vitest +15, la spec Playwright +57 y el tablero). El resto del lote ya lo aprobaste tú misma (rol `qa`, tablero `7c0d67fe`, sobre `590d375c`): no lo repitas.
- Contrato: `docs/API_CONTRACT_MESA_ALZA.md`, sección «Señales para la pantalla» (no cambió). Tu hallazgo de origen: `docs/STATUS.md`, línea de MA-Q2.
- Tu carpeta, datos y puertos: en el mensaje de arranque. UNA pila con la tienda compilada SIN simulación (servidor real tuyo).

## Qué cambió (dicho por `frontend`; mídelo tú)
Tras el primer toque de un alza, la pantalla desplaza lo justo para que el aviso y el botón «Aprobar y pagar {amount}» queden enteros por encima de la barra de pago, que crece (`revealAboveBar`). Con el tope del operador (`403`), el foco va al aviso. Tras «la carta cambió», el foco va a su aviso y, si la pestaña la había fijado ese aviso (no un clic), buscar otro folio la suelta (MA-Q1). NO se hizo: refrescar sola la cifra del alza a la vista (parte de MA-Q3).

## Paso 0 (si falla, PARA e informa)
`tsc` de la tienda 0; vitest de `admin/m5` e i18n; la spec Playwright `buylist-mesa-alza` completa. Lee el diff ENTERO: ¿cambia algo de lo que se envía al servidor o de cuándo se envía? ¿Alguna prueba existente se quitó o aflojó?

## Lo que mides (k/N, en navegador contra TU pila real; es y en; 390×844, 1280×720 y 1280×900)
1. **MA-Q2:** con la carta pegada a la barra de pago, primer toque en «Aprobar lo que llegó»: el botón «Aprobar y pagar …» y el aviso quedan enteros y tocables (9 de 9 puntos cada uno) sin desplazar a mano. Repite tu medición de origen y además: la ÚLTIMA carta de la solicitud; una solicitud de una sola carta; una lista larga; con cuenta de operador sobre su tope (el aviso del `403`); y con el teclado (Tab y Enter, sin ratón).
2. **Nada se confirma solo:** cuenta las llamadas de decisión. El primer toque no guarda; solo un segundo toque explícito guarda. Doble clic rápido y doble Enter rápido: ¿llega a guardarse el alza sin que la cifra haya estado a la vista? Dilo con k/N y tiempos.
3. **Que el desplazamiento no estorbe:** si el aviso ya cabía, la página no se mueve; no tapa otra cosa (encabezado fijo, pestañas, la advertencia de arriba); no hay saltos al cambiar de idioma recibido y volver.
4. **MA-Q1:** tras «la carta cambió» con la pestaña automática, buscar un folio de otra etapa salta a su etapa; con la pestaña elegida a mano, no se mueve. **MA-Q3:** el foco queda en el aviso tras el `403` del tope y tras «la carta cambió».
5. **Sin regresión:** los criterios del contrato que pasan por este código (aviso del alza, tope, «la carta cambió» en la fila y arriba de la lista) siguen conformes; lo que no es alza no se desplaza ni cambia.
6. **Pruebas:** 3 mutaciones tuyas en TU carpeta (quitar el desplazamiento; margen 0; no soltar la pestaña fijada) y cuántas pruebas caen. ¿El candado de navegador puede fallar en la CI sin defecto (depende de tiempos, de fuentes o del tamaño de la barra)?

## Entrega
Tu sección `## QA`: sustituye, no crezcas (el archivo está en 150 líneas, que es el tope; `bash scripts/check-doc-size.sh` rc=0). Commit `[skip ci]` SOLO de esa ruta, sin `push`. Conserva los ids abiertos de tu sección; marca MA-Q2 (y lo que cierres de MA-Q1 y MA-Q3) como cerrado solo si lo mediste. Hallazgos nuevos desde `MA-Q6`, cada uno con gravedad, rol dueño y si CONDICIONA publicar. Capturas en la carpeta del mensaje de arranque. Limpieza con `ls`, `ps` y `lsof` pegados.

## Informe (≤ 10 líneas)
VEREDICTO del arreglo (APROBADO / CON OBSERVACIONES / RECHAZADO) y si algo condiciona publicar; Paso 0; puntos 1 a 6 con k/N; hallazgos nuevos; lo NO MEDIDO; SHA de tu commit; limpieza.
