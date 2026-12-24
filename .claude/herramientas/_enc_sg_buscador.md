# Encargo URGENTE: `seguridad-lead`, §BUSCADOR-MOVIL — pasada corta (pedido directo del dueño)

Eres un agente nuevo. Lee PRIMERO `/home/user/tcg-vault-mx/.claude/herramientas/_reglas_compuertas.md` (20 líneas: rigen todas). El pedido LITERAL del dueño está en `/home/user/tcg-vault-mx/.claude/herramientas/_enc_fe_buscador.md` (sección «El pedido del dueño»).

## Dónde
Copia compartida `/home/user/tcg-vault-mx/.claude/worktrees/buscador-movil` (rama `claude/buscador-movil`). La CABEZA a medir y lo que dijo el constructor vienen en tu mensaje de arranque. Nació de `f70f5949` (= lo publicado). Tu carpeta: `/tmp/claude-0/s/336600705582/scratchpad/sg-busc`; puertos SOLO 61000-61499. **Pasada SIN pila propia y SIN compilar la tienda** (la pantalla real la mide `qa` a la vez): lectura del diff y pruebas unitarias sobre tu `git archive`. Si algo solo se puede decidir con la tienda corriendo, dilo como «a medir por qa» en vez de levantar otra pila.

## Qué revisas (cada punto con `fichero:línea` o k/N)
1. **Alcance:** `git diff --stat f70f5949..<cabeza>`: solo `frontend/`, `docs/DESIGN_SYSTEM.md` y `docs/STATUS.md`. Nada de `backend/`, contratos, `schema.prisma`, flujos de CI ni módulos de dinero. Sin dependencias nuevas (`package.json` y el lock, intactos). Sin secretos ni datos de personas.
2. **El término de búsqueda como entrada hostil:** se pinta siempre escapado (sin `dangerouslySetInnerHTML`; ningún `href` armado con el término sin codificar); el destino al enviar es SIEMPRE la ruta interna de Comprar con el idioma que da el enrutador (no hay redirección abierta ni destino tomado de la entrada); el término viaja codificado y no puede colar otros parámetros (`a&productType=graded`, `#`, `%`, saltos de línea); longitud: ¿hay tope en el campo o en la API (cita el DTO)? Si la exposición ya existía con el campo de dentro de FILTROS, dilo como «ya existía».
3. **Costo y abuso:** fuera de Comprar, teclear no dispara ninguna petición (solo al enviar); en Comprar rige la misma espera que ya existía; no hay bucle de navegación entre el campo de la barra y el de FILTROS (dos fuentes que se escriben una a la otra); no se guarda el término en el navegador ni se manda a ningún tercero nuevo.
4. **Que no rompa una venta:** la barra sale en el checkout. Lee si un Enter o la ✕ del campo pueden sacar al comprador del checkout o del pago a medias sin querer, o si el formulario del campo queda anidado dentro de otro formulario o captura el Enter de otros campos. Di qué pasa y si te parece aceptable (el dueño pidió «en todas las páginas»).
5. **Mantenibilidad:** una sola fuente de verdad para el término (la URL); el alto de la barra sale de la variable que ya existía y no de un número fijo; efectos con sus dependencias; nada de la barra del panel `/admin` tocado; el campo se entrega ya pintado desde el servidor (si usa parámetros de la URL en un componente de la barra, ¿hay frontera de suspensión con un relleno del mismo alto, o cambia qué páginas se generan estáticas?).
6. **Pruebas:** las unitarias nuevas y las tocadas (k/N, en tu copia); pruebas EXISTENTES cambiadas: cuáles y si el cambio está justificado (solo se admiten las que afirmaban el alto viejo de la barra o la ausencia del campo); ninguna comprobación quitada.

## Entregas
- Tu sección `## Seguridad` de `docs/STATUS.md` en la copia compartida, commit `[skip ci]` como dicen las reglas (hay una PR abierta sobre esta rama: no hagas `push`; lo sube el orquestador cuando toque).
- **Veredicto: APRUEBA o RECHAZA.** Hallazgos numerados `BM-S1…`, cada uno con: qué es, dónde (`fichero:línea`), si BLOQUEA o no, y fecha propuesta si no bloquea.

## Informe (≤12 líneas)
Veredicto; puntos 1-6 con su medida; hallazgos; lo NO MEDIDO o «a medir por qa»; SHA de tu commit; limpieza hecha (`sg-busc`). Es URGENTE: no amplíes el alcance.
