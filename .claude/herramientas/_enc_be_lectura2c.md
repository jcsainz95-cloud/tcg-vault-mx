# Encargo `backend` — §LECTURA-2 lote C (`demanda`): la parte que falta, «sin tope de 300 Pokémon»

Antes de nada lee ENTERO `/home/user/tcg-vault-mx/.claude/herramientas/_reglas_constructores.md`. Copia, carpeta, datos y puertos vienen en el mensaje que te lanza.

## Dónde estás
- Rama `claude/lectura2-c`. Cabeza al escribir esto: `656d3a37b106512bd7284fe9ab8cd6a260950e82` = unión de lo publicado (`3f9b8f89`, 294 commits) hecha por el orquestador sobre `1e057210`. Único choque de la unión: `docs/STATUS.md` (se dejó el de la rama).
- El lote va apilado: A (`inventario`) → B (`ventas_detalle`) → C (`demanda`). De C ya están construidos la herramienta (`ddf76fdf`) y la frase de «fuente caída» (`b188f041`). Nada de C pasó por `qa` ni por `seguridad-lead` todavía.
- Contrato: `docs/API_CONTRACT_LECTURA_2C.md` (84 líneas). Lo tuyo: §5, último párrafo («Sin tope de 300 Pokémon») y §6 C-2 (última cláusula: «con 301 nombres Pokémon sin stock salen 301 filas `pokemon`») y C-8.

## Qué falta (lo dejó detenido el `backend` anterior el 23-dic; tablero de la rama, línea 118)
- Hoy `backend/src/modules/demand/demand-gaps.service.ts:338` llama UNA vez a `cardsByNames` con todos los nombres, y `backend/src/modules/catalog/card-name-matcher.service.ts:124-126` corta en `MATCHER_NAMES_CAP` sin avisar: los nombres después del 300 desaparecen del panel y del conector.
- El contrato pide que `finish` lo llame en lotes de 300; cambia el panel (`GET /admin/reports/demand-gaps`) y el conector por igual. El tope del propio matcher no es parte del encargo (lo usan también el buscador y `demand-match`).

## Etapas
0. **Medir antes de construir.** El 23-dic las pruebas de este lote agotaron la memoria (tres sesiones de Postgres ≈10 GB). La causa (EVIDENCIA-MEMORIA: un `OR` por carta en la evidencia de precio) ya está publicada y viene en la unión, pero en ESTA rama no se ha medido. Corre `backend/test/integration/lectura-demanda.e2e-spec.ts` (C-8 incluido) vigilando la memoria de cada proceso de tu Postgres (`ps -o pid,rss,args`). Si alguno pasa de 1.5 GB: PARA, no sigas, e informa la consulta causante. Di además si algo de `lectura*` o `demand-gaps` quedó rojo SOLO por la unión, y por qué.
1. **Rojo primero.** Prueba nueva con 301 nombres Pokémon buscados y sin stock ⇒ 301 filas `pokemon` en el panel y en el conector (REST y MCP), y §5 sigue cuadrando (mismas filas no-`term`, mismo orden y cifras; `totalFilas` + `terminosSinCarta` = `totalRows`). Roja sin el cambio (300), verde con él.
2. **El cambio**, lo más chico que cumpla §5. Ninguna fórmula copiada; solo lectura (C-6 sigue valiendo).
3. **Carga.** Mide en ms y en memoria: C-8 otra vez, el caso de 301 y uno de 1,000 nombres. El `statement_timeout` del matcher aplica por lote: di cuántos lotes y cuánto tarda cada uno, y qué pasa si UN lote vence (¿error entero o fuente caída de §2?). Si no lo dice el contrato, NO lo inventes: repórtalo como POR RATIFICAR.
4. **Suites:** e2e `lectura*`, `demand-gaps.e2e-spec.ts`, `enum-query-axes`; unitarias de `lectura`, `demand`, `catalog`; `tsc` y lint del módulo.

## Entrega
- Un commit de código por etapa cerrada (sin `[skip ci]`) y uno de tablero (`[skip ci]`, solo `docs/STATUS.md`, tu sección; hoy 131 líneas, tope 150: SUSTITUYE lo del lote C). Sin `push`, sin commits vacíos.
- Informe de 8 líneas o menos: SHAs; rojo→verde como k/N; memoria y ms medidos; POR RATIFICAR; qué NO mediste.
