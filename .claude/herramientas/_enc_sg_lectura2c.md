# Encargo: `seguridad-lead`, §LECTURA-2 lote C — herramienta `demanda` del conector de lectura (datos de la tienda hacia un asistente externo)

Rol `seguridad-lead` (tech lead + ataque + defensa). NO corriges código. Escribes SOLO tu sección de `docs/STATUS.md`. Antes de nada lee ENTERO `/home/user/tcg-vault-mx/.claude/herramientas/_reglas_compuertas.md`.

## Dónde
- Copia `/home/user/tcg-vault-mx/.claude/worktrees/lectura2-c`, rama `claude/lectura2-c`. Cabeza a medir: en el mensaje de arranque.
- Tu alcance (el lote C; lo demás de la rama ya está revisado o publicado): `git diff 2a667401 1e057210` (28 archivos, del 23-dic) MÁS `git diff 656d3a37 <cabeza>` (lo de hoy: lotes al matcher y C-11). Entre los dos hay una unión de lo publicado: no es tu alcance, pero tu Paso 0 comprueba que la base está sana. «Antes» = el lote B, `2a667401`.
- Contrato: `docs/API_CONTRACT_LECTURA_2C.md` (85 líneas: léelo ENTERO). Tus ataques mínimos están al final de su §6.
- Tu carpeta, datos y puertos: en el mensaje de arranque. Solo servidor (no compiles la tienda).

## Qué es
El asistente del dueño (un conector de Claude con llave de solo lectura) gana la consulta «demanda»: qué buscan o desean los clientes y la tienda no tiene. Sale del mismo reporte del panel. Riesgos propios: que salga texto tecleado por clientes o algo que identifique a una persona; que una consulta de «solo lectura» escriba o encole algo; que alguien acapare el turno de cálculo o tumbe el reporte del dueño. Lo de hoy: los nombres Pokémon se piden al buscador de nombres en lotes de ≤ 100 y, si un lote falla o vence (500 ms), falla el reporte entero.

## Paso 0 (si falla, PARA e informa)
`tsc` del servidor 0; `lectura*`, `demand-gaps` y `enum-query-axes` de integración; unitarias de `lectura`, `demand` y `catalog`. Lee los dos diffs ENTEROS.

## Lo que atacas y mides (k/N)
1. **Acceso:** sin llave, llave de marketing, JWT de cliente y de admin, llave revocada y caducada, basura; por REST y por MCP ⇒ nunca datos. `tools/list` 6 de 6 con `readOnlyHint`.
2. **Entrada:** argumentos extra, repetidos o forjados (`limit` 0, 201, `005`, negativos, decimales, arreglos), `orden` y `direccion` inventados ⇒ `400` sin tomar turno; nada de inyección por esos ejes.
3. **Datos personales (§3):** siembra términos centinela (sin carta y cubiertos) y términos hostiles o con datos personales buscados A PROPÓSITO para que salgan (un correo, un teléfono, un nombre propio tecleado como búsqueda; uno que se parezca a un Pokémon): 0 apariciones en REST, MCP, cuerpos de error, registros y auditoría. `nombre` sale siempre del catálogo. Claves de salida ≡ lista blanca. ¿Qué se puede inferir de una persona con conteos de 1 y consultas repetidas en el tiempo (antes y después de que alguien busque)? ¿Y cruzando con las otras 5 herramientas?
4. **Solo lectura (§4, C-6):** foto de TODAS las tablas (conteo y máximos de fechas) y de las colas antes y después de N consultas con piezas sin fila de precio: 0 filas nuevas o cambiadas salvo `lastUsedAt` y `AuditLog`; 0 trabajos encolados. Compáralo con el mismo reporte pedido desde el panel.
5. **Carga y turno (C-7, C-8):** 8 peticiones mezcladas con las otras herramientas ⇒ nunca 2 calculando, `200` o `429`, 0 `5xx`, turno libre tras error (también tras el error de un lote, C-11). C-8 con «Precios con evidencia» (`price_evidence_mode`) en `off`, `shadow` y `on`: el 23-dic esa ruta agotó la memoria; su arreglo viene en la base y aquí está NO MEDIDO con `on`. Mide el RSS máximo de Postgres: si un proceso pasa de 1.5 GB, PARA e informa.
6. **Tumbar el reporte del dueño desde fuera:** un visitante sin cuenta busca muchos nombres distintos en la tienda para inflar las filas `pokemon`. ¿Cuántas búsquedas hacen falta para que el reporte tarde o falle? Mide con 1,000 nombres y con todos los que el catálogo permita, con la lista pendiente del índice de nombres vaciada y SIN vaciar: tiempos, cuántas veces de N vence un lote, y qué recibe el panel. ¿Hay tope en lo que un visitante puede sembrar por día? (El pendiente del índice tras sincronizar ya tiene fila propia, MATCHER-INDICE-TRAS-SINCRONIZAR: no lo repitas; di solo si este lote lo empeora o lo mejora.)
7. **Fallo de un lote (C-11):** ¿el cuerpo del error o el registro sueltan nombres buscados, SQL o parámetros? ¿Queda algo a medias (turno tomado, auditoría que diga «ok»)?
8. **Calidad (tech lead):** ¿el número del lote vive en un solo sitio? ¿Las pruebas nuevas dependen del reloj o de la velocidad de la máquina (pueden fallar en la CI sin defecto)? ¿La llamada que vacía la lista pendiente del índice en la prueba tapa algo? 3 mutaciones tuyas (lotes de 300; tragarse el error de un lote; proyectar una clave fuera de la lista blanca) y cuántas pruebas caen.

## Entrega
Tu sección del tablero: sustituye, no crezcas (tope 150 líneas; `bash scripts/check-doc-size.sh` rc=0). Commit `[skip ci]` SOLO de esa ruta, sin `push`. No pierdas los ids abiertos de tu sección. Hallazgos nuevos desde `L2C-S1`, cada uno con gravedad, rol dueño y si CONDICIONA publicar. Limpieza con `ls`, `ps` y `lsof` pegados.

## Informe (≤ 12 líneas)
VEREDICTO de SEGURIDAD y de CALIDAD, y si algo condiciona publicar; Paso 0; puntos 1 a 8 con k/N, tiempos y memoria; hallazgos nuevos; lo NO MEDIDO; SHA de tu commit; limpieza.
