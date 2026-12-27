# Encargo: `qa`, §MESA-ALZA — pasada CORTA sobre el arreglo del rojo de CI a 390 px y el criterio 20 (casilla «Leí la cifra»)

Rol `qa`. NO corriges código. Escribes SOLO tu sección `## QA` de `docs/STATUS.md`. Antes de nada lee ENTERO `/home/user/tcg-vault-mx/.claude/herramientas/_reglas_compuertas.md`.

## Dónde
- Copia `/home/user/tcg-vault-mx/.claude/worktrees/mesa-alza`, rama `claude/mesa-alza`. Cabeza a medir, carpeta, datos, puertos y carpeta de capturas: en el mensaje de arranque.
- Tu alcance es SOLO `git diff 740c50f8 <cabeza>`: el contrato (`docs/API_CONTRACT_MESA_ALZA.md`: la señal «`409`», la fila de la casilla en la tabla de textos, el criterio 20 y la lista de lo que puede cambiar en pruebas) y 8 archivos de `frontend/` (`M5View.tsx`, `price-increase.tsx`, `BuylistFlowParts.tsx`, `BuylistReviewActions.tsx`, una clave nueva en `messages/es.json` y `en.json`, la prueba vitest `M5View.mesa-alza.test.tsx` y la spec `frontend/e2e/buylist-mesa-alza.spec.ts`). El servidor NO cambió. El resto del lote ya lo aprobó tu rol (tableros `7c0d67fe` y `740c50f8`): no lo repitas.
- Hallazgos de origen (tu rol, sobre `354fd8e0`): **MA-Q6 MEDIA** (doble clic a 120 y 300 ms guardaba el alza 60 de 60; doble Enter a 120 ms 10 de 10; Enter sostenido 3 de 3; la cifra a la vista entre 71 y 453 ms) y **MA-Q7 BAJA** (`pinToBar` 2 de 160 sin reintentos). Además la CI de `354fd8e0` salió ROJA solo a 390 px: botón y aviso tapados por la barra de pago (0 de 9 puntos), 3 de 3 intentos.
- UNA pila con la tienda compilada SIN simulación (servidor real tuyo). Para sembrar un alza te sirve leer `backend/test/helpers/mesa-alza-kit.ts`.

## Qué cambió (dicho por `frontend`; mídelo tú)
1. Tras el `409` del alza el botón dice «Aprobar y pagar {amount}» pero queda APAGADO hasta marcar la casilla del aviso («Leí la cifra: quiero pagar {amount}.»); el foco va al aviso; cada `409` nuevo la trae sin marcar; cambiar la elección borra la marca.
2. El aviso se sube por encima de la barra midiendo y desplazando la página a mano (`revealAboveBar`), ya no con `scrollIntoView` + `scroll-margin`. Causa que él da del rojo: el Chromium 141 de la CI no desplazaba; aquí hay 153/158 y pasan las dos formas, así que el porqué es NO MEDIDO. La CI de esta cabeza la leo yo.
3. La prueba: `pinToBar` desplaza con `scrollTo(0, …)` y comprueba dentro del reintento.
4. Dicho por él y SIN medir en posiciones intermedias: tras desplazarse la pantalla, un segundo clic en el mismo punto «por geometría podría marcar la casilla de la misma carta (no envía)». Y: a 390 px la mesa desborda a lo ancho (801 contra 390) desde antes de este lote.

## Paso 0 (si falla, PARA e informa)
`tsc` de la tienda 0; vitest de `admin/m5` e i18n; la spec `buylist-mesa-alza` completa. Lee el diff ENTERO: ¿cambia qué se envía al servidor o cuándo? ¿Alguna prueba existente se quitó o aflojó fuera de lo que el contrato deja cambiar por el criterio 20?

## Lo que mides (k/N, navegador contra TU pila real; es y en; 390×844, 1280×720 y 1280×900; carta pegada a la barra y sin pegar)
1. **MA-Q6:** repite TU medición de origen. Doble clic a 120 y 300 ms, doble Enter a 120 ms y a 2 s, Enter sostenido ⇒ UNA petición y nada guardado. Marcar y aprobar (ratón, dedo y solo teclado) ⇒ guarda la cifra del aviso. Otro `409` (cambia el precio entre el primer toque y el segundo) ⇒ casilla sin marcar, botón apagado, cifra nueva. Cambiar la elección ⇒ sin marca.
2. **Ráfagas:** 3, 4 y 5 toques seguidos en el MISMO punto (120 y 300 ms), primera, media y última carta: ¿alguno marca la casilla y otro confirma, o cae en un control de OTRA carta o en «Pagar»? Di en qué elemento cae cada toque. Si una ráfaga llega a guardar, es hallazgo con su k/N.
3. **Rojo de la CI:** tras el primer toque, botón, aviso y el renglón de la casilla quedan enteros y tocables (9 de 9 puntos cada uno) sin desplazar a mano; también en la última carta, en una solicitud de una carta, en una lista larga y con cuenta de operador sobre su tope (`403`: sin casilla y botón apagado). Si el aviso ya cabía, la página no se mueve.
4. **Que se entienda:** ¿se ve por qué el botón está apagado? ¿La casilla queda junto a la cifra y se toca bien con el dedo (alto y ancho del área)? A 390 px ¿la frase cabe sin cortarse en es y en? Con teclado, la casilla va DESPUÉS del botón: cuenta las pulsaciones para marcar y aprobar y di si alguien puede quedarse atascado. Nombre y descripción accesibles del botón y de la casilla. Textos idénticos a la tabla del contrato.
5. **Sin regresión:** aprobar al pactado sigue siendo un toque; baja de precio, «la carta cambió» y «No llegó» que llega más cara, conformes; lo que no es alza no se desplaza.
6. **Pruebas:** 3 mutaciones tuyas en TU carpeta (botón encendido sin marca; conservar la marca tras otro `409`; quitar el desplazamiento a mano) y cuántas pruebas caen. ¿Meter `expectUncovered` dentro del reintento de `pinToBar` puede tapar un botón que SÍ queda cubierto a ratos? ¿Los candados pueden fallar en la CI sin defecto?

## Entrega
Tu sección `## QA`: sustituye, no crezcas (el archivo está en 150 líneas, que es el tope; `bash scripts/check-doc-size.sh` rc=0). Commit `[skip ci]` SOLO de esa ruta, sin `push`. Conserva los ids abiertos de tu sección; cierra MA-Q6 y MA-Q7 solo si lo mediste. Hallazgos nuevos desde `MA-Q8`, cada uno con gravedad, rol dueño y si CONDICIONA publicar. Limpieza con `ls`, `ps` y `lsof` pegados.

## Informe (≤ 10 líneas)
VEREDICTO (APROBADO / CON OBSERVACIONES / RECHAZADO) y si algo condiciona publicar; Paso 0; puntos 1 a 6 con k/N; hallazgos nuevos; lo NO MEDIDO; SHA de tu commit; limpieza.
