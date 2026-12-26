# Encargo: `qa`, §MESA-VERSION cuarta vuelta — recomprobación CORTA de un cambio solo de servidor (módulo `buylist`: dinero)

Rol `qa`. NO corriges código. Escribes SOLO tu sección `## QA` de `docs/STATUS.md`. Antes de nada lee ENTERO `/home/user/tcg-vault-mx/.claude/herramientas/_reglas_compuertas.md`.

## Dónde
- Copia compartida `/home/user/tcg-vault-mx/.claude/worktrees/mesa-version`, rama `claude/mesa-version`. Cabeza a medir: en el mensaje de arranque. **Tu diff es `git diff f4e99e19f92c81b0ad3385506de89523b5aefc58 <cabeza>`** (sin `docs/STATUS.md`): `f4e99e19` ya tiene tu veredicto (APROBADO CON OBSERVACIONES, hoy) y NO se vuelve a medir entero.
- Tu carpeta, datos y puertos: en el mensaje de arranque. UNA pila SIN tienda ni navegador (`frontend/` no cambió; compruébalo con `git diff --stat`). El «antes» = `f4e99e19`, por HTTP.

## Qué cambió
Volvió a `backend`: **MV-S12** de seguridad («Aprobar» sin versión, cruzado con un «Bajar precio» que guarda lo que llegó, dejaba la línea aprobada y pagada a lo ofertado) y tus **MV-Q12** (el envío sin versión cruzado con uno a mano subía la propuesta) y **MV-Q13** (faltaba la prueba del `?? item`). El contrato no cambia: reglas 7 y 8f y criterios 4, 6 y 14 de `docs/API_CONTRACT_MESA_VERSION.md`.

## Paso 0 (si falla, PARA e informa)
`tsc` de servidor 0; `mesa-version.e2e-spec` 3 de 3 corridas; `patron-compra`, `no-llego-aprobada`; unitarias de `buylist` (sin `APP_PUBLIC_URL`, como la CI). Lee el diff ENTERO y di si cada archivo está justificado y si se quitó o aflojó alguna prueba.

## Lo que mides (k/N)
1. **Recorridos iguales antes y después**, por HTTP y EN ORDEN, con el cuerpo que manda la pantalla (`received*`), en `on`, `off` y `shadow`: aprobar al pactado, aprobar como lo que llegó (baja automática), «Bajar precio» a mano, respuesta del vendedor (sí y no), `pay-spei`, «No llegó» y su reaparición. Mismas respuestas, estados, centavos y correos. ¿Algún `409` que antes no salía?
2. **MV-S12:** con el orden forzado, en sus dos variantes: qué responde el «Aprobar» que pierde, cómo queda la línea y que `pay-spei` no paga. Y qué leería la persona en la mesa con ese `409` (por LECTURA de `frontend/`: la frase exacta en es y en, y si se entiende qué hacer).
3. **MV-Q12 cerrado:** tu forzado de 10 ⇒ la propuesta ya no sube; qué responde el que pierde y qué frase le tocaría en pantalla (por lectura).
4. **MV-Q13 cerrado:** quitar el `?? item` ⇒ ¿cae alguna prueba?
5. **Mutaciones:** 2 tuyas sobre el candado nuevo y cuántas pruebas caen.

## Entrega
Tu sección `## QA`: sustituye, no crezcas (tope 150 líneas; `bash scripts/check-doc-size.sh` rc=0). Commit `[skip ci]` SOLO de esa ruta, sin `push`. Di de MV-Q12 y MV-Q13: CERRADO o SIGUE; MV-Q10 y MV-Q11 siguen abiertos. Hallazgos nuevos desde `MV-Q14`. No pierdas los ids abiertos de tu sección. Limpieza con `ls`, `ps` y `lsof` pegados.

## Informe (≤ 8 líneas)
VEREDICTO y si algo condiciona publicar; paso 0; puntos 1 a 5 con k/N; las frases de pantalla de 2 y 3; hallazgos nuevos; lo NO MEDIDO; SHA de tu commit; limpieza.
