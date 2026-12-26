# Encargo: `seguridad-lead`, §MESA-VERSION tercera vuelta — recomprobación CORTA de un cambio solo de servidor (módulo `buylist`: dinero)

Rol `seguridad-lead`. NO corriges código. Escribes SOLO tu sección de `docs/STATUS.md`, con veredicto de SEGURIDAD y de CALIDAD. Antes de nada lee ENTERO `/home/user/tcg-vault-mx/.claude/herramientas/_reglas_compuertas.md`.

## Dónde
- Copia compartida `/home/user/tcg-vault-mx/.claude/worktrees/mesa-version`, rama `claude/mesa-version`. Cabeza a medir: en el mensaje de arranque. **Tu diff es `git diff e8dd8ca06bc07f74f009a5cb8005e02d5467a955 <cabeza>`** (sin `docs/STATUS.md`): `e8dd8ca0` ya tiene veredicto de seguridad y de calidad (APROBADO CON OBSERVACIONES, hoy) y NO se vuelve a medir entero.
- Tu carpeta `/tmp/claude-0/s/336600705582/scratchpad/sg-mesa3`; datos `/var/tmp/sg-mesa3-pg`; puertos: los del mensaje de arranque. UNA pila SIN tienda: no compiles nada de `frontend/` (no cambió; compruébalo con `git diff --stat`).

## Qué cambió
Los dos hallazgos BAJOS de la vuelta anterior volvieron a `backend`: **MV-S11** (dos «Bajar precio» a mano simultáneos sobre la misma línea guardaban `condition_mismatch` y mandaban un correo «condición distinta») y **MV-T2** (ninguna prueba afirmaba que el plazo del vendedor son 7 días). Solo servidor y pruebas; el contrato no cambia.

## Paso 0 (si falla, PARA e informa)
`tsc` de servidor 0; `mesa-version.e2e-spec` 3 de 3 corridas; `patron-compra`, `no-llego-aprobada`, `buylist-pay-verdicts`; unitarias de `buylist`: k/N. `git diff 3f9b8f894a14b34281280e95796aff1162f23adc <cabeza> -- backend/prisma` vacío. Lee el diff ENTERO y lista cada archivo: ¿algo fuera de lo declarado?

## Lo que atacas y mides (k/N)
1. **MV-S11 cerrado:** tu forzado de la otra vez y 300 rondas sin forzar: 0 líneas con `condition_mismatch` y monto tecleado bajo la marca; 0 correos «condición distinta». Si sigue saliendo un segundo correo (ahora con el motivo correcto), dilo con su medida: es parte de MV-S10, abierto con fecha.
2. **El arreglo no abre otra carrera:** al decidir con la lectura hecha bajo el candado, ¿algún chequeo anterior (regla 9, tope de versión, `VERSION_ALREADY_SET`, retorno idempotente) quedó decidiendo con la lectura vieja y ahora se contradice con lo que se escribe? Cruza: envío a mano contra «Aprobar», contra «No aceptar», contra la respuesta del vendedor y contra el pago (20 rondas cada uno).
3. **Nada más cambió:** las mismas llamadas (con `manualPrice`, sin él y con `false`; `off`, `shadow`, `on`) contra `e8dd8ca0` y contra la cabeza ⇒ mismas respuestas, estados, centavos y correos. Tu sorteo de secuencias (basta un tercio): 0 aprobadas sin el «sí», 0 pagadas con baja viva.
4. **MV-T2 cerrado:** con el plazo cambiado a +90 días la prueba nueva cae; no depende del reloj (córrela forzando el cambio de minuto y el de día). ¿Se quitó o aflojó alguna comprobación existente?
5. **Calidad:** 2 mutaciones del arreglo de MV-S11 y cuántas pruebas caen.

## Entrega
Tu sección de `docs/STATUS.md`: sustituye, no crezcas (tope 150 líneas; `bash scripts/check-doc-size.sh` rc=0). Commit `[skip ci]` SOLO de esa ruta, sin `push`. Di de MV-S11 y MV-T2: CERRADO o SIGUE, con su medida; MV-S9, MV-S10 y MV-T1 siguen abiertos. Hallazgos nuevos desde `MV-S12`. No pierdas los ids abiertos de tu sección. Limpieza con `ls`, `ps` y `lsof` pegados.

## Informe (≤ 8 líneas)
VEREDICTO de seguridad y de calidad de la cabeza nueva, y si algo condiciona publicar; paso 0; puntos 1 a 5 con k/N; hallazgos nuevos; lo NO MEDIDO; SHA de tu commit; limpieza.
