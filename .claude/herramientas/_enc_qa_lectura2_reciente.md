# Encargo: `qa`, §LECTURA-2A-RECIENTE — orden `recientes` en la consulta `inventario` del conector (solo lectura; sin pantalla)

Rol `qa`. NO corriges código. Escribes SOLO tu sección `## QA` de `docs/STATUS.md`. Antes de nada lee ENTERO `/home/user/tcg-vault-mx/.claude/herramientas/_reglas_compuertas.md`.

## Dónde
- Copia `/home/user/tcg-vault-mx/.claude/worktrees/lectura2-a-reciente`, rama `claude/lectura2-a-reciente`. Cabeza a medir: en el mensaje de arranque.
- Tu alcance: `git diff d1172ca9 77f828b6` (7 archivos: 2 de código, 1 candado, 3 de pruebas y el tablero). Todo lo demás de la rama es el lote A del conector (aprobado el 22-dic) más lo publicado. «Antes» = `bbaafe50` (lote A sin este orden).
- Contrato: `docs/API_CONTRACT_LECTURA_2A_RECIENTE.md` (49 líneas: léelo ENTERO) sobre `docs/API_CONTRACT_LECTURA_2.md` (103 líneas). Criterios R-1 a R-8.
- Tu carpeta, datos y puertos: en el mensaje de arranque. Solo SERVIDOR (este lote no tiene pantalla: no compiles la tienda).

## Qué es
El asistente del dueño (un conector de Claude con llave de solo lectura) puede pedir el inventario con «lo más nuevo primero», para que marketing vea qué se acaba de subir. Se ordena por el instante del alta de la pieza más nueva de cada artículo. La salida no cambia.

## Paso 0 (si falla, PARA e informa)
`tsc` del servidor 0; unit `lectura-*` y `lectura-mcp`; e2e `lectura*` y `enum-query-axes`. Lee el diff ENTERO y di si cada línea está justificada y si algún `expect` existente cambió fuera de la lista cerrada del §4 del contrato.

## Lo que mides (k/N, contra un servidor real tuyo y con datos TUYOS, no solo repitiendo las pruebas del constructor)
1. **R-1 a R-8**, uno por uno. En especial: altas de varios días y varias el mismo día a horas distintas; un artículo viejo repuesto hoy sale primero; muchas piezas creadas en UNA sola operación (mismo instante exacto) y paginadas con `limit` 1, 2, 7 y 100: cada fila una vez, `totalFilas` = suma.
2. **Nada más cambió:** con la misma base, los 4 órdenes de antes (y sin `orden`) responden IGUAL en `bbaafe50` y en la cabeza (salvo `calculadoEn`), con y sin filtros, por REST y por MCP. Un cursor emitido por `bbaafe50` sirve en la cabeza.
3. **Cursor:** de otro orden en los dos sentidos, de otros filtros, alterado ⇒ `400`; nunca `500`.
4. **Lo que lee el asistente:** `tools/list` trae 4 herramientas, el `enum` de 5 y el texto EXACTO del §3; versión `1.1.1`. ¿Ese texto se entiende para alguien de marketing que pregunta «qué se subió esta semana»? ¿Promete algo que la salida no da?
5. **Los dos límites ratificados** (§1 del contrato): una pieza creada por el ajuste «encontrada» sube como nueva; cancelar o reembolsar un pedido NO la vuelve nueva (conserva su fecha). Mídelo por la API de tu pila, sin tocar tablas a mano donde haya ruta.
6. **Turno y tiempos:** con 5,000 piezas, primera página de `recientes` frente a `dias` (3 corridas cada una); dos peticiones a la vez ⇒ una calcula y la otra espera o recibe `429` con `Retry-After`, 0 respuestas `5xx`.
7. **Pruebas:** 3 mutaciones tuyas en TU carpeta (ordenar por día; quitar el desempate; calcular sobre la pieza más vieja) y cuántas pruebas caen. ¿Alguna prueba nueva depende del reloj, de la medianoche de México o de la velocidad de la máquina?

## Entrega
Tu sección `## QA`: sustituye, no crezcas (tope 150 líneas; `bash scripts/check-doc-size.sh` rc=0). Commit `[skip ci]` SOLO de esa ruta, sin `push`. No pierdas los ids abiertos de tu sección. Hallazgos nuevos desde `L2R-Q1`, cada uno con gravedad, rol dueño y si CONDICIONA publicar. Limpieza con `ls`, `ps` y `lsof` pegados.

## Informe (≤ 12 líneas)
VEREDICTO (APROBADO / CON OBSERVACIONES / RECHAZADO) y si algo condiciona publicar; Paso 0; puntos 1 a 7 con k/N y tiempos; hallazgos nuevos; lo NO MEDIDO; SHA de tu commit; limpieza.
