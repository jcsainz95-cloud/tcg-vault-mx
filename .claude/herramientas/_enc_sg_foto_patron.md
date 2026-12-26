# Encargo: `seguridad-lead`, §FOTO-PATRON-COSTO — arreglo chico sobre lo PUBLICADO (módulo `inventory`: dinero)

Rol `seguridad-lead`. NO corriges código. Escribes SOLO tu sección de `docs/STATUS.md`, con veredicto de SEGURIDAD y de CALIDAD. Antes de nada lee ENTERO `/home/user/tcg-vault-mx/.claude/herramientas/_reglas_compuertas.md`.

## Dónde
- Copia `/home/user/tcg-vault-mx/.claude/worktrees/foto-patron`, rama `claude/foto-patron-costo`. Cabeza a medir: en el mensaje de arranque. Tu diff: `git diff 3f9b8f894a14b34281280e95796aff1162f23adc <cabeza>` (sin `docs/STATUS.md`): `backend/src/modules/inventory/inventory.service.ts` +7/−1 y un spec nuevo. «Antes» = lo publicado (`3f9b8f89`).
- Tu carpeta, datos y puertos: en el mensaje de arranque. UNA pila SIN tienda ni navegador (la pantalla no cambió).

## Qué cambió
Alta POR FOTO de una carta con patrón mandado solo por su código (`pattern`, sin `cardProductId`): el servidor publicado calculaba el mercado con la reverse NORMAL (costo anotado = 70 % de la reverse; el tope `COST_ABOVE_MARKET` del súper-admin, contra la reverse). El arreglo busca el producto del patrón con `patternVersionsOf(cardId).find(p => p.code === d.pattern)`. Mismo cambio que `fe2a1a34` del lote 8, ya revisado allí con el precio comprobado; aquí va SOLO, sobre lo publicado, sin nada del lote 8.

## Paso 0 (si falla, PARA e informa)
`tsc` 0; `photo-pattern-cost.e2e-spec` 3 de 3; `photo` y `photo-stock` enteras; unitarias de `inventory`. `git diff 3f9b8f89 <cabeza> -- backend/prisma` vacío. Lee el diff ENTERO.

## Lo que atacas y mides (k/N, en centavos)
1. **Identidad y dinero coherentes:** lo que se guarda en la pieza (patrón, producto, acabado) es la MISMA versión con la que se calculó el costo. Manda `pattern` de un patrón y `cardProductId` de otro; `pattern` con acabado que no es reverse; `pattern` de otra carta; mayúsculas, espacios, cadena vacía, tipos equivocados. ¿Algún envío anota un costo de una versión y guarda otra?
2. **Dos productos con el mismo patrón** (regla publicada BALL-29: gana el de MENOR precio): por código, ¿el costo sale del más barato, igual que por la consulta de versiones? Si `find` toma otro, es hallazgo.
3. **El tope del súper-admin:** ahora se mide contra el mercado del patrón. ¿Hay forma de que una cuenta suba ese tope eligiendo el código (anotar un costo mayor que el mercado de lo que de verdad se guarda)? Operador: sigue sin poder teclear costo.
4. **Sin mercado:** patrón sin mercado ⇒ `422` y 0 piezas para los dos roles, también dentro de un envío de varias líneas (¿se rechaza entero o a medias?, igual que por `cardProductId`). En español y de liga: por código = por id.
5. **Nada más cambia:** matriz de altas por foto y por lote (normal, holo, reverse normal, liga, español, slab, sellado; operador y súper-admin) contra `3f9b8f89`: mismos costos y respuestas salvo «foto + patrón por código».
6. **Efecto del costo más alto después:** con el piso por costo (§PISO-COSTO) en sus modos, ¿la pieza con el costo correcto cambia de precio de venta, queda frenada o deja de publicarse? Mídelo y dilo en llano (es lo esperado si el costo real es mayor, pero el dueño debe saberlo).
7. **Costo de la consulta:** un envío de 50 líneas con patrón: consultas y tiempo, contra `3f9b8f89`.
8. **Calidad:** 3 mutaciones (quitar el arreglo; no mirar el acabado; no mirar `productType`) y cuántas pruebas caen; ¿la suite nueva limpia solo lo suyo?

## Entrega
Tu sección de `docs/STATUS.md`: sustituye, no crezcas (tope 150 líneas; `bash scripts/check-doc-size.sh` rc=0). Commit `[skip ci]` SOLO de esa ruta, sin `push`. No pierdas los ids abiertos de tu sección. Hallazgos nuevos desde `FP-S1`. Limpieza con `ls`, `ps` y `lsof` pegados.

## Informe (≤ 10 líneas)
VEREDICTO de seguridad y de calidad, y si algo condiciona publicar; paso 0; puntos 1 a 8 con k/N; hallazgos nuevos; lo NO MEDIDO; SHA de tu commit; limpieza.
