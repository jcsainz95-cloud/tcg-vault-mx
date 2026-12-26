# Encargo — `backend` — §FOTO-PATRON-COSTO: arreglo chico sobre lo PUBLICADO (módulo `inventory`: dinero)

Antes de nada lee ENTERO `/home/user/tcg-vault-mx/.claude/herramientas/_reglas_constructores.md`.

## El defecto (está HOY en la tienda, desde §BALL, 2026-12-11)
Al dar de alta POR FOTO una carta con patrón (Poké Ball, Master Ball…), la pantalla manda el patrón solo por su código (`pattern`), sin `cardProductId`, y `photoMarketCentsOfLine` (`backend/src/modules/inventory/inventory.service.ts` ≈`:1970` en lo publicado) calcula el mercado con la reverse NORMAL. Medido hoy por `qa` sobre la base del lote 8 (centavos; mercado del patrón 8220, reverse normal 1000):
- operador, y súper-admin que confirma sin tocar el costo (la pantalla no lo manda) ⇒ se anota 700; debía ser 5754 (70 % de 8220). La pantalla enseñaba «Mercado: MX$82.20» y costo 57.54.
- súper-admin que teclea 5754 ⇒ rechazo `COST_ABOVE_MARKET` («El costo supera el precio de mercado.»), porque compara contra 1000.

El contrato YA publicado dice lo correcto: `docs/API_CONTRACT_FOTO.md:6` («costo de compra prellenado al 70 % del mercado de esa versión») y `docs/API_CONTRACT_BALL.md:32` («Precio de la versión = mercado de SU producto»). El contrato NO cambia: el código vuelve a cumplirlo.

## Lo que ya existe
El arreglo está construido y revisado por `qa` y `seguridad-lead` en la rama del lote 8 (`claude/consolas-ancla`, sin publicar): commit `fe2a1a34` (7 líneas en `photoMarketCentsOfLine`) y su prueba (criterio 20, en `backend/test/integration/consolas-ancla.e2e-spec.ts`, archivo que NO existe en lo publicado). Tu trabajo es llevarlo a lo publicado, SOLO eso, para que no espere su turno.

## Dónde
Copia NUEVA `/home/user/tcg-vault-mx/.claude/worktrees/foto-patron`, rama `claude/foto-patron-costo`, creada desde lo publicado (`3f9b8f894a14b34281280e95796aff1162f23adc`). El commit `fe2a1a34` es visible desde ahí (`git -C <copia> show fe2a1a34`).

## Paso 0 (ANTES de tocar el servicio)
Escribe las pruebas e2e y vélas ROJAS en lo publicado: foto + patrón solo por código ⇒ costo anotado 700 (operador; súper-admin sin teclear costo) y el rechazo del súper-admin que teclea el 70 % del patrón. Si NO se reproduce, PARA e informa (no cambies nada).

## El arreglo
Aplica EXACTAMENTE el cambio de `fe2a1a34` en `inventory.service.ts` (mismas líneas y mismo comentario, para que la unión posterior con el lote 8 no choque): `git -C <copia> show fe2a1a34 -- backend/src/modules/inventory/inventory.service.ts | git -C <copia> apply -` (ya probé en seco que aplica limpio). Nada más en `src`.

## Qué debe pasar (cada punto con su prueba, roja sin el arreglo donde aplique)
1. Patrón solo por código ⇒ lo mismo que por `cardProductId`: costo 5754 con mercado 8220, para operador y para súper-admin que no teclea.
2. Súper-admin que teclea: el tope se mide contra el mercado del PATRÓN: 8221 ⇒ rechazo con `marketCents: 8220`; 8220 ⇒ pasa.
3. Patrón sin mercado, por código ⇒ lo mismo que hoy por `cardProductId` (operador: `422 PHOTO_MARKET_UNAVAILABLE`, 0 piezas); ya no el costo de la reverse normal.
4. Reverse normal (`pattern: null`) sigue en 700. Código de patrón inexistente o acabado equivocado ⇒ el mismo error que hoy y 0 piezas.
5. Ningún `expect` existente cambia (BALL-23 de `photo.e2e-spec.ts` incluido). Si alguno cae, PARA e informa sin editarlo.
Pruebas nuevas en `backend/test/integration/photo.e2e-spec.ts` o en un spec nuevo chico; si tu suite deja filas de auditoría que rompen a otra, límpialas SOLO las tuyas.

## Fuera (no lo toques)
Nada del lote 8 (precio comprobado, «Alta por lote», Bounties). No corrijas piezas ya dadas de alta. Nada en `frontend/`, `backend/prisma`, contrato ni `scripts/`.

## Medidas (k/N y duración; Jest como la CI: `NODE_ENV=test`)
`tsc` 0 (`NODE_OPTIONS=--max-old-space-size=4096`), lint 0; `photo.e2e-spec` y `photo-stock` enteras; las unitarias de `inventory`; tu spec 3 de 3 corridas.

## Entrega
Commits firmados, sin `push`, sin commits vacíos: (1) pruebas + arreglo, SIN `[skip ci]`; (2) tu sección de `docs/STATUS.md` (tope 150 líneas, sustituye; `bash scripts/check-doc-size.sh` rc=0), CON `[skip ci]`. Limpieza con `ls`, `ps` y `lsof` pegados.

## Informe (≤ 8 líneas)
VEREDICTO; Paso 0 (rojo k/N, con los centavos); puntos 1 a 5; medidas k/N; pruebas existentes tocadas (debe ser ninguna); POR RATIFICAR; NO MEDIDO; SHAs; limpieza.
