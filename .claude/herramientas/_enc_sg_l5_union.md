# Encargo: compuerta de SEGURIDAD y CALIDAD TÉCNICA de §EVIDENCIA-L5 tras unirle L4 y lo publicado (pasada CORTA)

Módulo `pricing` (dinero) y panel del dueño. Eres un agente nuevo: no conoces los lotes. `qa` mide a la vez, por su cuenta (suites, pantalla compilada, apagado, texto para el dueño): no lo repitas. Lo tuyo: la fusión, que la lectura nueva siga siendo solo del dueño y sin escrituras, la carrera del encendido automático y que nada publicado desde tu pasada falsee el aviso.

Lee primero ENTERO `/home/user/tcg-vault-mx/.claude/herramientas/_reglas_compuertas.md` (reglas duras). Tu carpeta: `/tmp/claude-0/s/336600705582/scratchpad/sg-l5-u`; datos de Postgres: `/var/tmp/sg-l5-u-pg`; puertos SOLO 61000-61499. UNA sola pila (Postgres, Redis, API); NO compiles la tienda (la compila `qa`). Hay otros dos agentes en la máquina (puertos 60000-60499 y 62000-62499): no toques nada suyo.

## Dónde
Copia compartida `/home/user/tcg-vault-mx/.claude/worktrees/evidencia-l5`, rama `claude/evidencia-l5`. CABEZA a medir: `bcd6de78cd380ca36a6ca6d1d42ce294ed57da7c` (fusión del orquestador: padres `679ae8df` = L5 tal como se aprobó, y `6090228d` = L4 ya unido con `production` `3f9b8f89` y con la PR 223). Lee ENTERO `docs/API_CONTRACT_EVIDENCIA_L5.md` (60 líneas). Tu veredicto anterior (2.ª pasada, sobre `a402aeaa`): `git show 679ae8df:docs/STATUS.md`, sección `## Seguridad`.

## Qué cambió desde tu veredicto
El código de L5 NO cambió (lo propio de L5 frente a `6090228d`: 22 archivos, +1298/−28). Entró por el otro lado lo publicado en las PR 216 a 222 y la 223 (`git diff --stat d3b5a75f 6090228d -- backend`): §AJUSTE-LEGADO, §REFERENCIA-HERMANA (`pricing`; migración `20270117000000_sibling_reference_cases`), §BAJA-ACEPTADA, §NO-LLEGO-APROBADA y §NETO-VENDEDOR. De los archivos que L5 toca, el otro lado solo tocó `frontend/src/lib/api.ts` y `frontend/src/types/contract.ts` (medido por el orquestador): líneas disjuntas no prueban comportamientos disjuntos.

## Paso 0 (si falla, PARA e informa de inmediato: vuelve al rol dueño)
`tsc --noEmit` del backend y la suite `price-evidence-health` sobre la unión.

## Qué mides (k/N; comando o `fichero:línea`)
1. LA FUSIÓN: reprodúcela (`git merge-tree --write-tree 679ae8df 6090228d`) y compara con `bcd6de78`: se espera diferencia SOLO en `docs/DECISIONES.md` (entradas de los dos lados), `docs/STATUS.md` (el de `6090228d`) y `scripts/e2e-skip-census.baseline` (recontado por `devops`: `mockOnly 201 49`). `backend/prisma` idéntico a `3f9b8f89`. Huellas FS-12: `python3 /home/user/tcg-vault-mx/.claude/herramientas/_fs12.py <tu copia>/backend` (se espera migraciones `ece04042…`, schema `5a6d3729…`).
2. `GET /admin/pricing/evidence/health` sobre la unión: dueño 200; otra `super_admin`, operador y cliente 403; anónimo 401 (10/10 cada uno); 0 escrituras; en `off` y `shadow` responde `null` sin leer `PriceEvidence` ni la bitácora, aun con la tabla rota (criterios 2, 4 y 13).
3. FALSOS AVISOS por lo publicado: `recordedAt` filtra `action='pricing.evidence_alarm'` y `entityId` que empieza con `unreadable:`. ¿Algo de lo que entró por el otro lado (sobre todo §REFERENCIA-HERMANA) escribe en la bitácora filas que ese filtro tomaría por una falla de lectura, o deja de escribir las que debe? Lista los escritores de esa acción con `fichero:línea` y prueba uno por HTTP si lo hay.
4. APAGAR CON LA EVIDENCIA ROTA (criterio 10) y LA CARRERA (criterio 14, regla 9): el dueño guarda `off` mientras el encendido automático intenta escribir `on`: 0 guardados pisados en 100 intentos; sin `AUDIT_PROMOTED` espurio. ¿Algún job o camino nuevo del otro lado escribe `price_evidence_mode` o `PRICE_EVIDENCE_OWNER_SET` sin pasar por esa transacción?
5. MUTANTES sobre la unión (¿siguen rojos?): quitar `isOwnerAccount` en `health`; quitar el retorno por modo; quitar el filtro `unreadable:`; quitar la relectura de la regla 9.
6. CALIDAD TÉCNICA de la unión en `backend/src/modules/pricing/price-evidence.service.ts` y `price-evidence.controller.ts` (L4 y L5 tocaron el servicio): léelos unidos y di si queda algo duplicado, muerto o contradictorio.

## Conocido y ajeno (no es hallazgo salvo que resulte PEOR de lo declarado)
L5-S3 (guardar el mismo modo no pone la marca; límite preguntado al dueño), L5-Q7, L5-Q8; lo abierto de L4 que ya está en el tablero (L4-S2, L4-S3, L4-S6, L4-S7, L4-S8, L4-P1, L4-Q1, L4-Q4, L4-Q5, L4-Q6); PE-6; DT-A28; que con la bitácora caída guardar dé `500` y siga «Activa» (anexo, «Límites»).

## Tu sección de STATUS
La que hay en la copia es la de L4 unido (`6090228d`). SUSTITUYE el veredicto de cabecera por el de este lote y conserva compactos los abiertos que sigan abiertos: los `L4-S…` de hoy y tu `L5-S3` (su texto: `git show 679ae8df:docs/STATUS.md`; la herramienta de ids no detecta esos prefijos). El archivo mide 149 líneas y el tope es 150: no añadas líneas netas.

## Informe (≤12 líneas)
VEREDICTO de SEGURIDAD y de CALIDAD (APROBADO / APROBADO CON OBSERVACIONES / RECHAZADO) y si algo CONDICIONA publicar L5 con el interruptor apagado; resultado de los puntos 1 a 6 con cifras; hallazgos nuevos con id (siguiendo `L5-S…`), severidad, rol dueño y fecha; lo NO MEDIDO; SHA de tu commit; limpieza hecha.
