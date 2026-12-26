# Encargo: `qa`, §MESA-VERSION tercera vuelta — recomprobación CORTA de un cambio solo de servidor (módulo `buylist`: dinero)

Rol `qa`. NO corriges código. Escribes SOLO tu sección `## QA` de `docs/STATUS.md`. Antes de nada lee ENTERO `/home/user/tcg-vault-mx/.claude/herramientas/_reglas_compuertas.md`.

## Dónde
- Copia compartida `/home/user/tcg-vault-mx/.claude/worktrees/mesa-version`, rama `claude/mesa-version`. Cabeza a medir: en el mensaje de arranque. **Tu diff es `git diff e8dd8ca06bc07f74f009a5cb8005e02d5467a955 <cabeza>`** (sin `docs/STATUS.md`): `e8dd8ca0` ya tiene veredicto de calidad (APROBADO CON OBSERVACIONES, hoy, en navegador contra pila real) y NO se vuelve a medir entero.
- Tu carpeta `/tmp/claude-0/s/336600705582/scratchpad/qa-mesa3`; datos `/var/tmp/qa-mesa3-pg`; puertos: los del mensaje de arranque. UNA pila SIN tienda y SIN navegador: `frontend/` no cambió (compruébalo con `git diff --stat`; si cambió, PARA e informa). Para comparar, una segunda instancia SOLO del servidor en `e8dd8ca0`.

## Qué cambió
Dos hallazgos BAJOS de seguridad volvieron a `backend`: **MV-S11** (dos «Bajar precio» a mano simultáneos sobre la misma línea guardaban el motivo «condición distinta» y así salía el correo) y **MV-T2** (ninguna prueba afirmaba que el plazo del vendedor son 7 días). Solo servidor y pruebas; el contrato no cambia.

## Paso 0 (si falla, PARA e informa)
`tsc` de servidor 0; `mesa-version.e2e-spec` 3 de 3 corridas; `patron-compra` y `no-llego-aprobada`; unitarias de `buylist`. Lee el diff ENTERO: lista cada archivo y di si está justificado.

## Lo que mides (k/N; por HTTP contra tus dos instancias)
1. **Nada más cambió:** tus recorridos de la vuelta anterior (aprobar lo declarado, aprobar una versión menor, «Bajar precio» con y sin la marca, rechazar, «No llegó», reaparecida) en `on`, `off` y `shadow`: mismos estados, centavos y correos en `e8dd8ca0` y en la cabeza. Las respuestas de `revise-price` (con `manualPrice`, sin él, y los `409` de la regla 9), iguales.
2. **MV-S11:** con dos envíos a mano cruzados, la línea queda con el motivo «llegó otra versión» y eso es lo que LEE el vendedor en su correo y en su portal (lee el correo entero: ¿dice algo contradictorio?, ¿cuántos correos recibe?).
3. **MV-T2:** la prueba nueva cae con el plazo en +90 días y pasa 5 de 5 corridas; el plazo que lee el vendedor en el correo son 7 días desde el envío (compáralo con la hora de tu envío).
4. **Pruebas:** ¿se quitó o aflojó alguna comprobación existente? 2 mutaciones tuyas en TU carpeta y cuántas pruebas caen.

## Entrega
Tu sección `## QA`: sustituye, no crezcas (tope 150 líneas; `bash scripts/check-doc-size.sh` rc=0). Commit `[skip ci]` SOLO de esa ruta, sin `push`. No pierdas los ids abiertos de tu sección (MV-Q10, MV-Q11 y los de L4). Hallazgos nuevos desde `MV-Q12`. Limpieza con `ls`, `ps` y `lsof` pegados.

## Informe (≤ 8 líneas)
VEREDICTO de la cabeza nueva (APROBADO / CON OBSERVACIONES / RECHAZADO) y si algo condiciona publicar; paso 0; puntos 1 a 4 con k/N; hallazgos nuevos; lo NO MEDIDO (navegador: no se pidió); SHA de tu commit; limpieza.
