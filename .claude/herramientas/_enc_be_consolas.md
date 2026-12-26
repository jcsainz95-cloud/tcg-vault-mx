# Encargo: `backend`, §CONSOLAS-ANCLA — los paneles dicen lo que la tienda paga (módulos `pricing`, `inventory`, `buylist`: DINERO)

Eres un agente nuevo. Rol `backend`: `backend/` y tu sección `## Backend` de `docs/STATUS.md`. La pantalla la hará `frontend` (sus rutas: `frontend/`, incluido `frontend/src/types/contract.ts`), quizá a la vez y en esta misma copia; tú no la tocas.

Lee primero ENTEROS, en este orden: `/home/user/tcg-vault-mx/.claude/herramientas/_reglas_constructores.md` (reglas duras) y, en tu copia, `docs/API_CONTRACT_CONSOLAS_ANCLA.md` (102 líneas: es TODO tu encargo; sus líneas son de `78b592d5`). De `docs/API_CONTRACT_EVIDENCIA_L4.md` solo las reglas 1, 2, 4 y 4b (Grep). De `docs/API_CONTRACT_ALTA_LOTE.md` solo AL-11, AL-16, AL-17 y la consulta del lote.

## De qué va
Con «Precios con evidencia» en «Activa» (`on`), la compra a clientes ya no cotiza sin precio comprobado (lote L4, publicado antes que éste). Pero los PANELES del dueño siguen calculando la cara de compra sobre el mercado sin comprobar: enseñan bounties «activos» que la tienda no paga, sugieren costos sobre un precio que puede estar mal y el alta por foto anota el 70 % de ese mercado. Este lote hace que todo panel lea la MISMA referencia de compra que la cotización. No cambia lo que la tienda cotiza ni paga a un vendedor.

## Dónde
Copia `/home/user/tcg-vault-mx/.claude/worktrees/consolas-ancla`, rama `claude/consolas-ancla`, cabeza de partida `ab8375b7f619b6340a777075c79a5f282423b148` (= lo publicado + la PR 223 + los arreglos cuarto a sexto de «Precios con evidencia» + cartas con patrón + mesa de compra + «Alta por lote»; todo eso espera publicación y NO es tu encargo). Tu carpeta: `/tmp/claude-0/s/336600705582/scratchpad/be-consolas`; datos de Postgres: `/var/tmp/be-consolas-pg`; puertos SOLO 62000-62499.

## ETAPA 0 — medir ANTES de tocar nada (va lo PRIMERO de tu informe). Si algo falla, PARA e informa solo eso
- **Base sana:** esta cabeza es una unión reciente de dos ramas. `tsc --noEmit` 0 y, en verde sin tocar nada: `price-evidence-l4`, `patron-compra`, `mesa-version`, las suites de «Alta por lote» (`alta-lote*`) y las de foto. Di k/N.
- **S1:** `inventory` y `pricing` pueden inyectar `PriceEvidenceService` sin ciclo de módulos (el contrato lo leyó en `pricing.module.ts:141`; el ARRANQUE nadie lo ha medido). Mídelo con el cambio mínimo y arrancando la API en tu entorno.
- **S4:** en una carta de patrón, la llave (producto interno, `refFinishOf`) lee la MISMA fila de evidencia que usa el cotizador de la buylist. Mídelo con datos.
- **S5 y S6** se miden al cerrar la etapa 3 (consulta de 200 cartas p95 ≤ 2 s sin consultas por carta; pruebas de «Alta por lote» y de foto sin cambiar ningún `expect`). Si fallan, PARA ahí.

## ETAPA 1 — regla 1, «un lector» (mover sin cambiar nada)
`evidenceBuyRef` y `loadBuyEvidence` se MUEVEN, mismo cuerpo, a `backend/src/modules/pricing/buy-reference.ts`; `buylist` (incluido `capUnanchored`) los llama. `BuyLineDecision` expone `bountyPaused` sin cambiar montos. Compuerta de la etapa: TODAS las suites de `buylist`, `price-evidence-*`, `patron-compra`, `mesa-version`, `no-llego`, `baja`, `neto-vendedor` en verde SIN cambiar ningún `expect`, y los mismos centavos. Commit.

## ETAPA 2 — reglas 2 a 4: consolas y mesa (criterios 1, 2, 3 en su parte de consola, 4, 7, 8, 9, 10, 11)
`composeVariantPricing` recibe aparte la referencia de compra, solo para la cara de compra; en pausa calcula con el bounty apagado y conserva `enabled`, `priceCents` y el precio a mano. Campos aditivos de la regla 3 (ausentes si no aplican; siempre ausentes en `off`/`shadow`). Una lectura en lote por petición; si la lectura falla, `200` en pausa. Superficies: binder, Bounties, controles (`BOUNTY_BELOW_RULE` usa esa referencia), mesa de decisión (`bountyActive:false`, `bountyPaused`, regla `variant_cap`) y «Precios por revisar». Commit.

## ETAPA 3 — reglas 5 y 6: «Versiones», «Comprar» y «Alta por lote» (criterios 3 en `versions[]` y 13)
Llave y orden de la regla 5 (primero el ancla, después el % de español). El precio a mano no se pierde sin referencia (regla 6). `buyNoVerifiedPrice:true` en cada combinación de `GET …/versions` y de la consulta del lote, SOLO a `super_admin`. El operador no recibe ninguna de las dos claves (como hoy). Mide S5 y S6. Commit.

## ETAPA 4 — alta por foto (criterios 5, 12 y 15)
Operador sin precio comprobado: `422 PHOTO_MARKET_UNAVAILABLE` con `details.reason:'no_verified_price'`, 0 piezas. Con ancla: costo = 70 % del menor entre mercado y ancla, con la regla 5 (en español el tope es ancla × %: el criterio 15 da 26250, no 35000). Súper-admin: `COST_ABOVE_MARKET` compara contra ese menor (`details.marketCents` y, si es el ancla, `reason:'above_verified_price'`); sin ancla, contra el mercado como hoy. `photo.service.ts`: sin ancla `buy:null`. Commit.

**Si al cerrar la etapa 2 vas justo de margen, PARA ahí con todo commiteado e informa qué falta: otro agente seguirá desde tu último commit.**

## Cuidados
- Solo cambia la conducta en `on`. En `off` y `shadow`: mismas respuestas, mismas claves y 0 lecturas de `PriceEvidence` (criterio 9, con su «Rojo»).
- Este lote NO cambia lo que la tienda cotiza, ofrece ni paga en la compra a clientes: mover el lector no mueve ni un centavo. Tampoco toca la venta.
- Dinero en centavos enteros. Sin migración: `git -C <copia> diff --quiet 3f9b8f89 -- backend/prisma` debe dar 0 al final. Dependencias nuevas `@Optional`.
- Quién ve qué: el operador (`vault_operator`) nunca recibe mercado, sugerido ni la marca nueva en «Versiones» ni en la consulta del lote.
- Fuera de este encargo (no lo arregles; dilo si lo tocas de lado): la «aportación» (anota el % del mercado sin comprobar), la reposición en bóveda (`vault-remedy.service.ts`, 70 % del mercado) y todo lo de venta.
- Ninguna prueba existente cambia un `expect`. Si otra se pone roja, PARA.

## Pruebas
Integración por cada criterio que te toca (1, 2, 3, 4, 5, 7, 8, 9, 10, 11, 12, 13, 15), con su «Rojo» DEMOSTRADO (aplica la mutación que dice el criterio, comprueba que la prueba se pone roja, restaura; di k/N). Los criterios 6, 14 y 16 son de navegador: de `frontend`.

## Mide al final (k/N, jest con `NODE_ENV=test` y `--runInBand`)
`tsc --noEmit`; lint; tus suites nuevas y todas las de `pricing`, `inventory` (incluidas «Alta por lote» y foto), `buylist`, `price-evidence-*`, `patron-compra`, `mesa-version`; unitarias de los tres módulos; `backend/prisma` sin cambios; `./scripts/check-secret-defaults.sh` rc=0.

## Tablero
`docs/STATUS.md` está en 150 de 150 líneas: SUSTITUYE tu sección `## Backend`, no añadas ni una línea (`bash scripts/check-doc-size.sh` rc=0). Commit propio `[skip ci]` solo de esa ruta; tu ÚLTIMO commit, de código.

## Informe (≤ 16 líneas)
ETAPA 0 primero (base, S1, S4); qué construiste por etapa (archivos); cada criterio con su k/N y su «Rojo»; S5 y S6; pruebas existentes cambiadas (`fichero:línea`; debe ser ninguna); lo que cambia en una respuesta en `on` que el contrato NO declara; POR RATIFICAR; lo NO MEDIDO; tus SHA en orden; limpieza hecha (con las dos salidas que piden las reglas). Si PARAS, informa solo eso.
