# Encargo: `qa`, §FOTO-PATRON-COSTO — arreglo chico sobre lo PUBLICADO (módulo `inventory`: dinero)

Rol `qa`. NO corriges código. Escribes SOLO tu sección `## QA` de `docs/STATUS.md`. Antes de nada lee ENTERO `/home/user/tcg-vault-mx/.claude/herramientas/_reglas_compuertas.md`.

## Dónde
- Copia `/home/user/tcg-vault-mx/.claude/worktrees/foto-patron`, rama `claude/foto-patron-costo`. Cabeza a medir: en el mensaje de arranque. Tu diff: `git diff 3f9b8f894a14b34281280e95796aff1162f23adc <cabeza>` (sin `docs/STATUS.md`): `backend/src/modules/inventory/inventory.service.ts` +7/−1 y un spec nuevo. «Antes» = lo publicado (`3f9b8f89`).
- Tu carpeta, datos y puertos: en el mensaje de arranque. UNA pila con tienda compilada SIN simulación (la pantalla NO cambió: es la publicada). El «antes» se mide con una segunda instancia SOLO del servidor en `3f9b8f89` contra la MISMA tienda compilada (cambiando a qué servidor apunta), o por HTTP.

## Qué cambió
Al dar de alta POR FOTO una carta con patrón (Poké Ball, Master Ball…), la pantalla manda el patrón solo por su código y el servidor publicado calculaba el mercado con la reverse NORMAL: se anotaba el 70 % de la reverse normal aunque la pantalla enseñara el 70 % del patrón, y al súper-admin que tecleaba ese costo le salía «El costo supera el precio de mercado.». El arreglo (7 líneas) busca el producto de ese patrón. El contrato publicado ya lo decía (`docs/API_CONTRACT_FOTO.md:6`, `docs/API_CONTRACT_BALL.md:32`).

## Paso 0 (si falla, PARA e informa)
`tsc` de servidor 0; `photo-pattern-cost.e2e-spec` 3 de 3 corridas; `photo` y `photo-stock` enteras; unitarias de `inventory`. Lee el diff ENTERO y di si cada archivo está justificado.

## Lo que mides (k/N)
1. **En navegador** (es y en; 1280 y 390), «Alta y cotizador por foto» → «Dar de alta con foto», carta con patrón cuyo mercado es distinto del de su reverse normal, con el lector de fotos en doble local:
   a. súper-admin que confirma SIN tocar el costo ⇒ se anota el 70 % del mercado del patrón (el que enseña la pantalla). Con el servidor publicado: el de la reverse normal. Captura de antes y de después.
   b. súper-admin que teclea el mismo costo que sugiere la pantalla ⇒ se guarda sin aviso; si teclea por encima del mercado del patrón ⇒ el aviso y «Confirmar de todos modos» como siempre.
   c. operador ⇒ 70 % del patrón.
   d. patrón SIN mercado: qué ve el operador y qué ve el súper-admin (texto exacto) y que no se crea pieza. Antes se creaba con el costo de la reverse normal. ¿El mensaje se entiende? ¿El súper-admin tiene salida (teclear el costo)? Dilo aunque no sea defecto del lote.
   e. reverse normal, y una carta sin patrones: igual que antes.
2. **Nada más cambia** (por HTTP, `3f9b8f89` contra la cabeza, mismas respuestas y mismos costos): alta por foto de carta normal, de liga, en español, slab y sellado; alta manual por lote; «Comprar»; el modo «Cotizar» de la foto.
3. **Lo que verá el dueño:** en qué pantalla y campo se ve el costo de la pieza recién creada (nombre exacto), para escribirle el paso de revisión.
4. **Pruebas:** 2 mutaciones tuyas en TU carpeta (quitar el arreglo; buscar el patrón sin mirar el acabado) y cuántas pruebas caen. ¿Se tocó alguna prueba existente?

## Entrega
Tu sección `## QA`: sustituye, no crezcas (tope 150 líneas; `bash scripts/check-doc-size.sh` rc=0). Commit `[skip ci]` SOLO de esa ruta, sin `push`. No pierdas los ids abiertos de tu sección. Hallazgos nuevos desde `FP-Q1`. Capturas en la carpeta del mensaje de arranque. Limpieza con `ls`, `ps` y `lsof` pegados.

## Informe (≤ 10 líneas)
VEREDICTO (APROBADO / CON OBSERVACIONES / RECHAZADO) y si algo condiciona publicar; paso 0; puntos 1 a 4 con k/N y los centavos; textos exactos de 1d y 3; hallazgos nuevos; lo NO MEDIDO; SHA de tu commit; limpieza.
