# Encargo: `seguridad-lead`, §LECTURA-2A-RECIENTE — orden `recientes` en la consulta `inventario` del conector (datos de la tienda hacia un asistente externo)

Rol `seguridad-lead` (tech lead + ataque + defensa). NO corriges código. Escribes SOLO tu sección de `docs/STATUS.md`. Antes de nada lee ENTERO `/home/user/tcg-vault-mx/.claude/herramientas/_reglas_compuertas.md`.

## Dónde
- Copia `/home/user/tcg-vault-mx/.claude/worktrees/lectura2-a-reciente`, rama `claude/lectura2-a-reciente`. Cabeza a medir: en el mensaje de arranque.
- Tu alcance: `git diff d1172ca9 77f828b6` (7 archivos: 2 de código, 1 candado, 3 de pruebas y el tablero). Lo demás de la rama es el lote A del conector (tú lo aprobaste el 22-dic, `4996302c`) más lo publicado. «Antes» = `bbaafe50`.
- Contrato: `docs/API_CONTRACT_LECTURA_2A_RECIENTE.md` (49 líneas: léelo ENTERO) sobre `docs/API_CONTRACT_LECTURA_2.md` (103 líneas).
- Tu carpeta, datos y puertos: en el mensaje de arranque. Solo servidor.

## Qué es
La consulta `inventario` gana un quinto orden, `recientes`: lo más nuevo primero, por el instante del alta de la pieza más nueva de cada artículo. Misma llave, guard, cupo, turno y auditoría; la salida no cambia. El cursor de este orden lleva ese instante en milisegundos.

## Paso 0 (si falla, PARA e informa)
`tsc` del servidor 0; unit `lectura-*` y `lectura-mcp`; e2e `lectura*` y `enum-query-axes`. Lee el diff ENTERO.

## Lo que atacas y mides (k/N)
1. **Acceso con el orden nuevo:** sin llave, llave `marketing-reader`, JWT de cliente y de admin, llave revocada y caducada; por REST y por MCP ⇒ nunca datos (R-8).
2. **Entrada:** `orden` inventado, con mayúsculas, repetido, como arreglo o con espacios ⇒ `400` sin tomar el turno y sin leer inventario.
3. **Cursor:** de otro orden en los dos sentidos, de otros filtros, firmado por otra clave, truncado, y con el instante alterado (enorme, negativo, decimal, texto, nulo) ⇒ `400`, nunca `500`, y sin tomar el turno. ¿Puede alguien con la llave usar el cursor para algo más que seguir desde donde iba?
4. **Qué enseña de más:** la salida da el DÍA del alta; el cursor (que la llave puede decodificar) da el instante al milisegundo. ¿Eso revela algo nuevo o sensible (por ejemplo, quién o qué proceso dio de alta, o el ritmo de trabajo) frente a lo que la misma llave ya ve? Di gravedad y si condiciona.
5. **Solo lectura:** foto de tablas y colas antes y después de N consultas con `recientes`: 0 cambios salvo último uso de la llave y auditoría.
6. **Carga y turno:** 40 peticiones con el mismo cursor de `recientes` y mezcladas con los otros órdenes, a 5,000 y 20,000 piezas ⇒ nunca 2 calculando, `200` o `429`, 0 `5xx`; pedidos ajenos (`GET /orders`) siguen respondiendo. ¿El orden nuevo cuesta más que `dias`?
7. **Calidad (tech lead):** ¿el cambio es el mínimo y vive en un solo sitio? ¿Las pruebas nuevas dependen del reloj, de la medianoche de México o de la velocidad de la máquina? Los lotes B a F ya construidos tocan estos archivos: ¿qué tan difícil será unirlos? 3 mutaciones tuyas (aceptar un cursor de otro orden; ordenar por día; abrir el orden a la llave de marketing) y cuántas pruebas caen.

## Entrega
Tu sección del tablero: sustituye, no crezcas (tope 150 líneas; `bash scripts/check-doc-size.sh` rc=0). Commit `[skip ci]` SOLO de esa ruta, sin `push`. No pierdas los ids abiertos de tu sección. Hallazgos nuevos desde `L2R-S1`, cada uno con gravedad, rol dueño y si CONDICIONA publicar. Limpieza con `ls`, `ps` y `lsof` pegados.

## Informe (≤ 12 líneas)
VEREDICTO de SEGURIDAD y de CALIDAD, y si algo condiciona publicar; Paso 0; puntos 1 a 7 con k/N y tiempos; hallazgos nuevos; lo NO MEDIDO; SHA de tu commit; limpieza.
