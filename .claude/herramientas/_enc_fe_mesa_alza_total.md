# Encargo: `frontend`, §MESA-ALZA-TOTAL (turno 10) — la pantalla: las dos confirmaciones con su casilla, los textos nuevos y la cuenta del vendedor sin archivo de INE

Eres un agente nuevo. Rol `frontend`: `frontend/` y tu sección `## Frontend` de `docs/STATUS.md`. El servidor de este lote ya está construido y unido en tu rama; tú haces la pantalla.

Lee primero ENTEROS:
1. `/home/user/tcg-vault-mx/.claude/herramientas/_reglas_constructores.md` (reglas duras).
2. En tu copia, `docs/API_CONTRACT_MESA_ALZA_TOTAL.md` (108 líneas; manda). Lo tuyo: «Pantalla (no calcula dinero)», la tabla de «Textos», «Cuenta del vendedor» (línea 38), «Errores y respuestas», S6, criterios 13 y 14, «NO cambia» y «Fuera».
3. De `docs/API_CONTRACT_MESA_ALZA.md` (turno 9, ya construido): la casilla (`:32`, `:52`) y el criterio 20 (`:92`), que ahora rige también para los dos botones nuevos.

## Dónde
Copia `/home/user/tcg-vault-mx/.claude/worktrees/mesa-alza-total`, rama `claude/mesa-alza-total`, cabeza de partida `f8e1bb4d76b512febbe9779321bc5553e20a40fb` (compruébala y `status --short` vacío; si no coincide, PARA). ⛔ No escribas en la copia principal. Tu carpeta: `/tmp/claude-0/s/336600705582/scratchpad/fe-total` (con `tmp` como `TMPDIR`). Puertos SOLO 62500-62999. Capturas en `/tmp/claude-0/s/336600705582/scratchpad/total-capturas` (esa carpeta NO se borra). Hay otros agentes en la máquina (63000-64999) y otro `frontend` que también compila la tienda: respeta la regla de UNA compilación a la vez.

## Paso 0 — medir antes de construir (y PARAR si no se cumple)
- **S6 (SUPUESTO del contrato):** apagado, el botón no recibe doble toque ni Enter; y existe en toda fila con `adjust`. Mídelo en el código de hoy (`frontend/src/app/[locale]/(admin)/admin/m5/M5View.tsx` hacia `:2044-2072`, y `price-increase.tsx`) y dilo con `fichero:línea`.
- Cómo llegan hoy a la pantalla los `409` con `ineMissing` y `overRequestCap` y los `422` de INE (qué texto pinta la fila): di el antes.
- Si el contrato no se puede cumplir tal cual en algo de dinero (qué decisión y qué cifra se reenvían), PARA e informa.

## Qué construir (en este orden; commit al cerrar cada etapa)
1. **Tipos y simulados:** los campos nuevos de las respuestas en `frontend/src/types/contract.ts` y en los simulados, tal como los devuelve el servidor (léelos en `backend/src/modules/buylist/buylist.service.ts:7769-7785` y en la sección `## Backend` de `docs/STATUS.md`; no inventes formas).
2. **La fila de la mesa** (líneas 47-48 del contrato): con `ineMissing`, su texto, su casilla y su botón; con `overRequestCap`, la segunda frase, su casilla y «Aprobar y pagar {amount}» con los dos campos. El botón reenvía LA MISMA decisión que provocó el aviso (`approve`, o `adjust` con su monto): hoy siempre manda `approve` (`M5View.tsx:2064-2070`) y tras un monto tecleado guardaría otra cifra. Apagado hasta marcar su casilla y mientras viaja el envío; todo `409` nuevo llega sin marcar; `422` y tope del operador, sin botón.
3. **Textos** es/en EXACTOS de la tabla del contrato (incluidos el de la oferta sin INE, la INE rechazada y la campana). Ningún texto al vendedor lleva cifras ni topes.
4. **Cuenta del vendedor** (`KycSection.tsx`, línea 38 y criterio 14): sin archivo dice «Sin INE» y deja subirla, también en `pending` y `verified`. ⛔ NO toques el flujo de subida (el dueño: «Lo de la INE ya funcionó, no le movamos más»): solo qué se muestra.

## Pruebas (rojo primero)
- Unitarias (vitest) de cada regla nueva, con su rojo.
- Navegador (Playwright), criterio 13: es/en a 390 y 1280; con `ineMissing` tras `approve` Y tras `adjust`, y con `overRequestCap`: doble toque, doble Enter y Enter sostenido ⇒ un solo envío y nada guardado ni pedido; marcar y tocar (también con teclado) ⇒ un envío con la decisión y los campos del aviso. Rojos del criterio 13, uno por uno (texto genérico; botón donde no toca; «pedida» antes de confirmar; «por este monto» en la oferta; botón encendido sin marcar; conservar la marca; tras `adjust`, reenviar `approve`).
- Criterio 14 con su rojo.
- Las pruebas del turno 9 (ALZA-12, ALZA-13, ALZA-14 y sus unitarias) siguen verdes SIN tocarlas. Si alguna debe cambiar porque el contrato cambió (p. ej. qué decisión se reenvía), dilo con `fichero:línea`, antes y después; ninguna otra.
- Si añades pruebas de navegador marcadas `mockOnly`, NO toques `scripts/`: di sus nombres exactos y cuántas son (el censo lo actualiza `devops`).

## Mide al final (k/N; Playwright con `--retries 0` y `--trace off`, contra la tienda compilada como la CI)
`tsc --noEmit`; lint; vitest ENTERO; las pruebas de navegador de la mesa (las del turno 9 y las nuevas) 3 corridas seguidas; las dos mutaciones de dinero (botón encendido sin marcar; reenviar `approve` tras `adjust`) con su rojo. Capturas es/en a 390 y 1280 de: aviso de INE con la casilla sin marcar y marcada, aviso de máximo por solicitud, INE rechazada, operador, y la cuenta del vendedor sin archivo.

## Tablero e informe
`docs/STATUS.md`: SUSTITUYE tu sección sin pasar de 150 líneas (`bash scripts/check-doc-size.sh` rc=0), commit propio `[skip ci]` solo de esa ruta; tu ÚLTIMO commit, de código.
Informe (≤ 12 líneas): SHAs en orden; Paso 0 con `fichero:línea`; qué quedó por etapa; rojos (k/N); pruebas previas tocadas (`fichero:línea`, antes y después) o «ninguna»; pruebas `mockOnly` nuevas por nombre; POR RATIFICAR; NO MEDIDO; limpieza con `ls`, `ps` y `lsof` pegados. VEREDICTO: LISTO / NO LISTO.
