# Encargo: `seguridad-lead`, §MESA-VERSION cuarta vuelta — recomprobación CORTA de un cambio solo de servidor (módulo `buylist`: dinero)

Rol `seguridad-lead`. NO corriges código. Escribes SOLO tu sección de `docs/STATUS.md`, con veredicto de SEGURIDAD y de CALIDAD. Antes de nada lee ENTERO `/home/user/tcg-vault-mx/.claude/herramientas/_reglas_compuertas.md`.

## Dónde
- Copia compartida `/home/user/tcg-vault-mx/.claude/worktrees/mesa-version`, rama `claude/mesa-version`. Cabeza a medir: en el mensaje de arranque. **Tu diff es `git diff f4e99e19f92c81b0ad3385506de89523b5aefc58 <cabeza>`** (sin `docs/STATUS.md`): `f4e99e19` ya tiene veredicto de seguridad (APROBADO CON CONDICIONES: MV-S12) y de calidad, hoy, y NO se vuelve a medir entero.
- Tu carpeta, datos y puertos: en el mensaje de arranque. UNA pila SIN tienda: no compiles nada de `frontend/` (no cambió; compruébalo con `git diff --stat`).

## Qué cambió
Volvió a `backend` lo que condicionaba publicar: **MV-S12** («Aprobar» sin versión, cruzado con un «Bajar precio» que guarda lo que llegó, dejaba la línea aprobada y pagada a lo ofertado). En la misma vuelta: **MV-Q12** (un envío sin versión cruzado con uno a mano subía la propuesta de 3000 a 4000) y **MV-Q13** (faltaba la prueba del `?? item`). El contrato no cambia: reglas 7 y 8f y criterios 4, 6 y 14 de `docs/API_CONTRACT_MESA_VERSION.md`.

## Paso 0 (si falla, PARA e informa)
`tsc` de servidor 0; `mesa-version.e2e-spec` 3 de 3 corridas; `patron-compra`, `no-llego-aprobada`, `buylist-pay-verdicts`, `buylist-es-f3`, `buylist-es-f4`; unitarias de `buylist`: k/N. `git diff 3f9b8f894a14b34281280e95796aff1162f23adc <cabeza> -- backend/prisma` vacío. Lee el diff ENTERO y lista cada archivo: ¿algo fuera de lo declarado?

## Lo que atacas y mides (k/N, en centavos)
1. **MV-S12 cerrado:** tu forzado de la otra vez y 100 rondas sin forzar en cada variante (monto a mano; versión con precio): 0 líneas `aprobada` a lo ofertado con la versión escrita por el otro acto, 0 pagos; el acto que pierde responde `409 CONFLICT` `CONCURRENT_UPDATE`, 0 escrituras, 0 correos (tampoco «Retiramos la propuesta»).
2. **El candado no rompe lo que funciona:** con el cuerpo de la pantalla (`received*`) y en secuencias EN ORDEN (aprobar tras baja aceptada, tras baja rechazada, re-aprobar, aprobar una reaparecida, aprobar con baja viva de condición sin cruce): las mismas respuestas que en `f4e99e19`. Busca `409` falsos: 200 rondas.
3. **Otras carreras de «Aprobar»:** contra la respuesta del vendedor (acepta y rechaza), contra «No aceptar», contra «No llegó», contra `pay-spei` y contra el cambio de modo: 20 rondas cada una. Invariantes: nunca aprobada por más de lo que llegó sin el «sí»; nunca pagada con baja viva; nunca aprobada y rechazada a la vez.
4. **MV-Q12 cerrado:** envío sin versión cruzado con uno a mano (forzado y 100 sin forzar): la propuesta nunca sube; el que pierde no escribe ni manda correo. Di qué responde.
5. **Nada más cambió:** un tercio de tu sorteo de secuencias contra `f4e99e19` (`off`, `shadow`, `on`; con y sin `manualPrice`): mismas respuestas, estados, centavos y correos.
6. **Calidad:** una mutación por cada campo añadido al candado y cuántas pruebas caen; quitar el `?? item` (MV-Q13) ⇒ ¿cae? ¿Se quitó o aflojó alguna comprobación existente?
7. **Lo publicado:** por lectura dijiste que la variante «con precio» ya está en `production`. Di si las mismas líneas la cerrarían allí y qué haría falta para medirlo (no lo midas contra producción).

## Entrega
Tu sección de `docs/STATUS.md`: sustituye, no crezcas (tope 150 líneas; `bash scripts/check-doc-size.sh` rc=0). Commit `[skip ci]` SOLO de esa ruta, sin `push`. Di de MV-S12: CERRADO o SIGUE, con su medida; MV-S9, MV-S10, MV-S13 y MV-T1 siguen abiertos salvo que midas lo contrario. Hallazgos nuevos desde `MV-S14`. No pierdas los ids abiertos de tu sección. Limpieza con `ls`, `ps` y `lsof` pegados.

## Informe (≤ 8 líneas)
VEREDICTO de seguridad y de calidad de la cabeza nueva, y si algo condiciona publicar; paso 0; puntos 1 a 7 con k/N; hallazgos nuevos; lo NO MEDIDO; SHA de tu commit; limpieza.
