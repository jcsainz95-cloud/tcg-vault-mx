# Encargo: `qa`, §LECTURA-2 lote C — herramienta `demanda` del conector de lectura (solo lectura; sin dinero)

Rol `qa`. NO corriges código. Escribes SOLO tu sección `## QA` de `docs/STATUS.md`. Antes de nada lee ENTERO `/home/user/tcg-vault-mx/.claude/herramientas/_reglas_compuertas.md`.

## Dónde
- Copia `/home/user/tcg-vault-mx/.claude/worktrees/lectura2-c`, rama `claude/lectura2-c`. Cabeza a medir: en el mensaje de arranque.
- Tu alcance (el lote C; todo lo demás de la rama ya está revisado o publicado): `git diff 2a667401 1e057210` (28 archivos, construido el 23-dic) MÁS `git diff 656d3a37 <cabeza>` (lo de hoy: lotes al matcher y C-11). Entre los dos está una unión de lo publicado: no es tu alcance, pero tu Paso 0 comprueba que la base está sana. «Antes» = el lote B, `2a667401`.
- Contrato: `docs/API_CONTRACT_LECTURA_2C.md` (85 líneas: léelo ENTERO). Su §6 son tus criterios.
- Tu carpeta, datos y puertos: en el mensaje de arranque. UNA pila con la tienda compilada SIN simulación.

## Qué es
El asistente del dueño (un conector de Claude, solo lectura) gana la consulta «demanda»: qué cartas buscan o desean los clientes y la tienda no tiene. Sale del mismo reporte que el dueño ve en su panel («Demanda sin stock»). Lo de hoy: el reporte ya no pierde sin aviso los Pokémon después del 300 (pide los nombres en lotes de ≤ 100) y, si un lote falla, falla el reporte entero en vez de dar una lista incompleta.

## Paso 0 (si falla, PARA e informa)
`tsc` del servidor 0; `lectura*`, `demand-gaps` y `enum-query-axes` de integración; unitarias de `lectura`, `demand` y `catalog`; vitest de `LecturaAccessSection`. Lee los dos diffs ENTEROS y di si cada archivo está justificado.

## Lo que mides (k/N, con datos TUYOS, no solo repitiendo las pruebas del constructor)
1. **C-1 a C-11**, uno por uno, con su k/N. En especial: C-2 en las 8 combinaciones de `orden` × `direccion` y con 301 nombres Pokémon sin stock (301 filas en panel, REST y MCP); C-5 (cada fuente caída y búsquedas apagadas, 3/3; ambas ⇒ error; las cifras que quedan se leen como mínimo y la descripción lo dice); C-11 (a) ninguna llamada del reporte al matcher con más de 100 nombres y (b) fallo forzado del segundo lote ⇒ panel y REST `500`, MCP error, 0 filas, y la petición siguiente `200`.
2. **Coherencia con el panel (§5):** con el mismo orden y dirección, mismas filas no-`term`, mismo orden y mismas cifras; `totalFilas` + `terminosSinCarta` = `totalRows`. Con 1, 99, 100, 101, 300, 301 y 1,000 nombres.
3. **Tiempos y memoria:** C-8 con «Precios con evidencia» (`price_evidence_mode`) en `off`, en `shadow` y en `on` (el 23-dic esa ruta agotó la memoria; su arreglo ya viene en la base y aquí está NO MEDIDO con `on`). Mide el RSS máximo de los procesos de Postgres: si uno pasa de 1.5 GB, PARA e informa. Tiempos de 301 y 1,000 nombres con la lista pendiente del índice de nombres vaciada y SIN vaciar (cartas recién insertadas): ¿cuántas veces de N vence el límite de 500 ms con lotes de 100?
4. **En navegador** (es y en; 1280 y 390), con la pila real: (a) el reporte del panel («Demanda sin stock») con más de 100 Pokémon buscados y sin stock: salen todos (paginando) y la descarga los trae; (b) qué ve el dueño en esa pantalla cuando el reporte falla (fuerza el fallo de un lote): texto exacto y si se entiende; (c) «Acceso de lectura» enseña «Demanda sin stock» / «Demand without stock» (C-9).
5. **Lo que verá el dueño:** nombres EXACTOS de menú y pantalla para llegar al reporte de demanda y a «Acceso de lectura», para escribirle el paso de revisión.
6. **Pruebas:** 3 mutaciones tuyas en TU carpeta (lotes de 300; sin lotes; tragarse el error de un lote y seguir) y cuántas pruebas caen con cada una. ¿Se quitó o aflojó alguna prueba existente? ¿Alguna prueba nueva depende del reloj o de la velocidad de la máquina (puede fallar en la CI sin que haya defecto)?

## Entrega
Tu sección `## QA`: sustituye, no crezcas (tope 150 líneas; `bash scripts/check-doc-size.sh` rc=0). Commit `[skip ci]` SOLO de esa ruta, sin `push`. No pierdas los ids abiertos de tu sección. Hallazgos nuevos desde `L2C-Q1`, cada uno con gravedad, rol dueño y si CONDICIONA publicar. Capturas en la carpeta del mensaje de arranque. Limpieza con `ls`, `ps` y `lsof` pegados.

## Informe (≤ 12 líneas)
VEREDICTO (APROBADO / CON OBSERVACIONES / RECHAZADO) y si algo condiciona publicar; Paso 0; puntos 1 a 6 con k/N, tiempos y memoria; textos exactos de 4b y 5; hallazgos nuevos; lo NO MEDIDO; SHA de tu commit; limpieza.
