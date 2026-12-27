# Encargo: `seguridad-lead`, §MESA-ALZA — pasada CORTA sobre el arreglo del rojo de CI a 390 px y el criterio 20 (dinero: confirmar un alza exige marcar una casilla)

Rol `seguridad-lead` (tech lead + ataque + defensa). NO corriges código. Escribes SOLO tu sección de `docs/STATUS.md`. Relee `/home/user/tcg-vault-mx/.claude/herramientas/_reglas_compuertas.md` (cambió desde tu pasada anterior: `TMPDIR` propio, limpieza con evidencia).

## Dónde
- Copia `/home/user/tcg-vault-mx/.claude/worktrees/mesa-alza`, rama `claude/mesa-alza`. Cabeza a medir, carpeta y puertos: en el mensaje de arranque.
- Tu alcance es SOLO `git diff 2a972665 <cabeza>` sin los tableros: el contrato (`docs/API_CONTRACT_MESA_ALZA.md`: señal «`409`», fila de la casilla, criterio 20 y la lista de lo que puede cambiar en pruebas) y 8 archivos de `frontend/`. El servidor NO cambió (compruébalo: 0 líneas en `backend/`): tu veredicto del lote sigue vigente y no se repite.
- Tus hallazgos de origen sobre `354fd8e0`: MA-S3 (confirmar sin tiempo de leer la cifra) y MA-S4 (`pinToBar`, 94 de 96). La CI de `354fd8e0` salió ROJA solo a 390 px (botón y aviso tapados, 0 de 9, 3 de 3 intentos).
- Pasada de LECTURA con las pruebas de la tienda y la tienda simulada; levanta una pila real solo si una duda lo exige (y dilo).

## Qué cambió (dicho por `frontend`)
Tras el `409` el botón «Aprobar y pagar {amount}» queda apagado hasta marcar la casilla «Leí la cifra: quiero pagar {amount}.»; el foco va al aviso; cada `409` la trae sin marcar. El aviso se sube sobre la barra midiendo y desplazando a mano (ya no `scrollIntoView` + `scroll-margin`; causa que da: el Chromium 141 de la CI no desplazaba; aquí 153/158 pasan las dos formas, el porqué es NO MEDIDO). Las búsquedas por `data-testid` del producto pasan a `ref`. `pinToBar` usa `scrollTo(0, …)` y comprueba dentro del reintento. Dicho por él y sin medir en posiciones intermedias: un segundo clic tras el desplazamiento podría marcar la casilla de la misma carta.

## Lo que respondes (con `fichero:línea` o k/N)
1. **¿Cambia qué se envía al servidor o cuándo?** Lee el diff ENTERO. ¿Alguna ruta dispara la decisión sin clic explícito? ¿`expectedApprovedCents` viaja solo en el toque posterior a marcar?
2. **¿La marca se puede quedar puesta sin que nadie la ponga?** La marca se guarda por identidad del aviso (`riseRead === rise`). Busca caminos donde un aviso NUEVO (otra cifra, otra carta, otra solicitud, tras recargar la lista, tras cambiar la elección y volver) herede la marca, o donde el botón quede encendido con el aviso a la vista y la casilla sin marcar.
3. **MA-S3:** repite tu medición (doble clic 120 y 300 ms, doble Enter, Enter sostenido) y añade ráfagas de 3 a 5 toques en el mismo punto: ¿alguna marca y confirma? Compáralo con `354fd8e0`: mejora, igual o peor.
4. **Operador sobre su tope (`403`):** ¿sigue sin camino para insistir? ¿Aparece la casilla donde no debe?
5. **Calidad (tech lead):** ¿el cambio es mínimo y vive en un sitio? ¿El desplazamiento a mano puede mover la página cuando no hay barra o con dos solicitudes abiertas (mapa de `ref` por solicitud)? ¿Meter `expectUncovered` dentro del reintento de `pinToBar` afloja el candado? ¿Los candados nuevos pueden fallar en la CI sin defecto? 2 mutaciones tuyas (botón encendido sin marca; la marca se guarda por carta y no por aviso) y cuántas pruebas caen.
6. **MA-S4:** cerrado o no, con tu k/N.

## Entrega
Tu sección del tablero: sustituye, no crezcas (150 líneas es el tope; `bash scripts/check-doc-size.sh` rc=0). Commit `[skip ci]` SOLO de esa ruta, sin `push`; la otra compuerta commitea la suya en la misma copia. No pierdas los ids abiertos de tu sección. Hallazgos nuevos desde `MA-S5`, cada uno con gravedad, rol dueño y si CONDICIONA publicar. Limpieza con `ls`, `ps` y `lsof` pegados.

## Informe (≤ 8 líneas)
VEREDICTO en SEGURIDAD y en CALIDAD, y si algo condiciona publicar; puntos 1 a 6; hallazgos nuevos; lo NO MEDIDO; SHA de tu commit; limpieza.
