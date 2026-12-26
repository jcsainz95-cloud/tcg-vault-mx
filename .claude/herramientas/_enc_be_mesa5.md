# Encargo — `backend` — §MESA-VERSION, tercera vuelta (corta y última): dos hallazgos BAJOS de `seguridad-lead`

Mesa de compra (módulo `buylist`: DINERO). Dos arreglos chicos que NO cambian el contrato: el código vuelve a hacer lo que el contrato ya dice. Antes de nada lee ENTERO `/home/user/tcg-vault-mx/.claude/herramientas/_reglas_constructores.md` y, en tu copia, la sección de seguridad de `docs/STATUS.md` (líneas 58 a 61: MV-S11 y MV-T2, con lo que ella midió) y `docs/API_CONTRACT_MESA_VERSION.md` líneas 66 a 86.

## MV-S11 — dos «Bajar precio» a mano simultáneos guardan el motivo equivocado
Dicho por `seguridad-lead` (forzado 2 de 2; sin forzar 23 de 300; ya estaba en `283eed78`): dos envíos a mano sobre la misma línea (dos personas o dos pestañas); el segundo leyó la línea antes de que escribiera el primero, guarda `condition_mismatch` con el monto tecleado bajo la marca y sale un segundo correo que dice «condición distinta». No paga de más. Causa que ella señala (leída también por el orquestador): `backend/src/modules/buylist/buylist.service.ts`, en `reviseItemPrice` (≈`:11310`), el motivo se decide con `item.receivedBreakdown` (lectura anterior al candado) y no con la línea releída (`full`), que es la que usa el camino de la reaparecida (≈`:11405`).

- **Paso 0:** reproduce el rojo con una prueba e2e que cruce dos envíos a mano (forzando el orden, no al azar). Si NO se reproduce, PARA e informa.
- **Qué debe pasar:** tras dos envíos a mano cruzados, la línea queda con motivo `version_mismatch` (nunca `condition_mismatch`) y ningún correo al vendedor dice «condición distinta». Esa prueba se queda como candado (rojo sin el arreglo).
- **Sin rediseñar:** el arreglo esperado es decidir con la lectura hecha bajo el candado. Si con eso el segundo envío idéntico sigue mandando un segundo correo, NO lo persigas: déjalo dicho como POR RATIFICAR (los correos sin límite ya son MV-S10, abierto con fecha).
- Mira si el mismo patrón (decidir con la lectura vieja) está en otra parte de `revise-price` o de la decisión de la mesa y dilo; no lo cambies sin decirlo.

## MV-T2 — la prueba del plazo no afirma la fecha
Dicho por ella: la S6 de `backend/test/integration/mesa-version.e2e-spec.ts` (≈`:698`) ya no depende del reloj y exige la frase de los 7 días, pero con el plazo cambiado a +90 días la e2e (50/50) y las unitarias de `buylist` (1692/1692) siguen verdes: ninguna prueba afirma que el plazo son 7 días.

- **Qué debe pasar:** una prueba (e2e o unitaria, donde sea más firme) falla si el plazo que se le escribe al vendedor no es 7 días desde el envío, y NO vuelve a depender del minuto en que corre (reloj fijo o tolerancia explícita). Demuéstralo con la mutación +90 días: roja; sin mutación, verde 5 de 5 corridas.
- No quites ni aflojes ninguna comprobación existente.

## Reglas del lote
- Solo `backend/` (servicio y pruebas) y tu sección de `docs/STATUS.md` (tope 150 líneas, solo tu sección; ese commit con `[skip ci]`). Sin `push`. Nada en `frontend/`, `backend/prisma`, contrato ni `scripts/`.
- 0 `expect` existentes quitados o cambiados; 0 `skip`/`only`. Sin el campo `manualPrice`, y en todo lo que no sea el cruce de dos envíos, las mismas respuestas, estados, centavos y correos que hoy.
- Medidas: `tsc` 0 (con `NODE_OPTIONS=--max-old-space-size=4096`), lint 0; `mesa-version` 3 de 3 corridas; `patron-compra`, `no-llego-aprobada`, `buylist-pay-verdicts`; unitarias de `buylist`. Jest como la CI: `NODE_ENV=test`. k/N y duración.
- Limpieza: tus procesos por PID, tu carpeta y tus datos de Postgres borrados (`rm -rf` con ruta literal, sin barra final), con `ls`, `ps` y `lsof` pegados.

## Informe (≤ 8 líneas)
VEREDICTO; MV-S11: Paso 0 (rojo k/N), después, y si queda el segundo correo; MV-T2: mutación roja y verde 5/5; otros sitios con el mismo patrón; medidas k/N; pruebas existentes tocadas (debe ser ninguna); POR RATIFICAR; NO MEDIDO; SHAs; limpieza.
