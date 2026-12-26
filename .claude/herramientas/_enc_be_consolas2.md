# Encargo — `backend` — §CONSOLAS-ANCLA, criterio 20: el alta por foto de un patrón toma mercado y ancla de ESE patrón

Módulo `inventory` (dinero: el costo que se anota). Cambio chico, pero rige en todo modo: primero se MIDE. Antes de nada lee ENTERO `/home/user/tcg-vault-mx/.claude/herramientas/_reglas_constructores.md` y, del contrato de tu copia `docs/API_CONTRACT_CONSOLAS_ANCLA.md`, la regla 5 y el apartado final «Tras construir» → «Servidor» (el cambio y el criterio 20; lo demás de ese bloque está ratificado y NO se toca).

## Lo que el `arquitecto` vio LEYENDO (nadie lo ha ejecutado)
En el alta por foto la pantalla manda el patrón solo por su código. `photoMarketCentsOfLine` (`backend/src/modules/inventory/inventory.service.ts`, ≈`:2179`) no recibe el patrón (`cardProductId` llega vacío) y lee el mercado de la reverse normal; `photoBuyBasisOfLine` (≈`:2212`) sí resuelve el patrón para el ancla (`resolveVersionForAlta`). Resultado: el costo al 70 % sale de OTRA versión, y distinto del que el reconocimiento le enseña al súper-admin (`prefill`, que sí va por `cardProductId`).

## Paso 0 — MEDIR antes de tocar código (si no se reproduce, PARA e informa: el contrato se corrige, no el código)
Con una carta con patrón (mercado del patrón 8220; de la reverse normal 1000), alta por foto de un operador:
1. patrón enviado solo por código, en `off`: ¿costo anotado 700 o 5754?
2. lo mismo por `cardProductId`.
3. en `on` con ancla del patrón ≥ 8220, y con ancla 6000.
4. qué enseña el `prefill` del reconocimiento al súper-admin para ese patrón.
Dilo en centavos. Di también desde qué commit o lote existe la conducta (`git log -S` sobre la función) y si ya está en lo publicado (`3f9b8f894a14b34281280e95796aff1162f23adc`).

## Qué construyes (literal del contrato)
El mercado de la línea es el del patrón elegido, el mismo que su ancla; por código o por `cardProductId` sale igual. Patrón sin mercado ⇒ como «sin mercado», sin tomar el de la normal. Rige en todo modo (excepción al criterio 9) y también para `COST_ABOVE_MARKET`. Sin backfill: lo ya anotado no se toca.

## Cuidado
- `photoMarketCentsOfLine` la usan el costo del alta por foto y el `prefill`; su fuente `marketCentsOfIdentity` la usan otros (remedio de bóveda y más). Lista con `git grep` TODOS los que llaman a lo que toques y di exactamente cuáles cambian de resultado; lo que no sea foto con patrón debe dar los mismos centavos que antes (demuéstralo con las suites y con un caso antes/después).
- Ningún `expect` existente cambia (BALL-23, `backend/test/integration/photo.e2e-spec.ts:943`, teclea 100). Si una prueba existente se pone roja por tu cambio, PARA e informa: no la edites.
- Sin migración; `backend/prisma` no se toca. No toques `frontend/`, el contrato ni nada fuera de `backend/` y tu sección del tablero.

## Pruebas
Criterio 20 con su «Rojo» (700) visto en rojo antes del cambio: operador, patrón solo por código ⇒ 5754; ancla 6000 en `on` ⇒ 4200; mismo resultado por `cardProductId`; patrón sin mercado ⇒ como «sin mercado». Medidas: `tsc` 0 (con `NODE_OPTIONS=--max-old-space-size=4096`), lint 0, suites `photo`, `photo-stock`, `consolas-ancla`, `alta-lote-preview`, `alta-lote-subida` y las que toquen lo que cambies; unitarias de `inventory`. Jest como la CI: `NODE_ENV=test`. k/N y duración.

## Entrega
- Commits solo en `backend/` (código y prueba) y tu sección de `docs/STATUS.md` (tope 150 líneas, solo tu sección; ese commit con `[skip ci]`). Sin `push`.
- Limpieza: tus procesos por PID, tu carpeta y tus datos de Postgres borrados (`rm -rf` con ruta literal, sin barra final), con `ls`, `ps` y `lsof` pegados.

## Informe (≤ 10 líneas)
VEREDICTO; Paso 0 en centavos (los cuatro casos) y desde cuándo existe; después del cambio; criterio 20 rojo/verde; qué llamadores cambian; medidas k/N; pruebas existentes tocadas (debe ser ninguna); POR RATIFICAR; NO MEDIDO; SHAs; limpieza.
