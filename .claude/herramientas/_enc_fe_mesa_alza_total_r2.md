# Encargo: `frontend`, §MESA-ALZA-TOTAL (turno 10) — ronda de AJUSTE tras la ratificación (pantalla de DINERO y de INE)

Eres un agente nuevo. Rol `frontend`: `frontend/` (incluidos `frontend/src/types/contract.ts` y `frontend/e2e/`) y tu sección `## Frontend` de `docs/STATUS.md`. Lee primero ENTERO `/home/user/tcg-vault-mx/.claude/herramientas/_reglas_constructores.md`.

## Dónde
Copia `/home/user/tcg-vault-mx/.claude/worktrees/mesa-alza-total`, rama `claude/mesa-alza-total`, cabeza `8cff069cf4d7977dd67df4505ffcaacf2fc53532` (la pantalla del lote está en los commits `c8c5bcd2` … `4d013df2`; encima, el commit del arquitecto con la ratificación; no hay otro constructor en la copia). ⛔ No escribas en la copia principal, ni en `backend/`, ni en el contrato.
Tu carpeta `/tmp/claude-0/s/336600705582/scratchpad/fe-total2` (con `tmp` como `TMPDIR`); puertos SOLO 62000-62499. No necesitas servidor ni base: tienda simulada.

## Qué decidió el arquitecto (léelo tú, no me creas)
`git -C <copia> show 8cff069c -- docs/API_CONTRACT_MESA_ALZA_TOTAL.md` (57 líneas de diff) y el anexo entero (110 líneas). Ratificó tal como están: el botón que confirma en una línea ya aprobada, el segundo toque que no marca la casilla, dónde vive `offerIneRejected` y la prueba que lee su fila «Oferta sin INE». Dos cosas vuelven a ti:

**A. «Aprobar» tras un tope que respondió al `adjust` reenviado desde la FILA (es dinero).** Anexo, «Pantalla», viñeta nueva: «Aprobar» sigue apagado tras un `422` de INE **o tope** que respondió al botón de la fila (también si reenvió `adjust`), mientras dure el aviso. Hoy `riseBlocksApprove` (`frontend/src/app/[locale]/(admin)/admin/m5/price-increase.tsx:120-124`) para `cap` y `requestCap` solo mira `fromApprove`; si la fila reenvió un `adjust` (`M5View.tsx:2087-2107`) y el servidor contesta con el tope del operador o con el máximo por solicitud, «Aprobar» queda encendido: el segundo toque de un doble toque podría aprobar al pactado. Lo que NO cambia: un tope o un `422` que respondió al DIÁLOGO «Ajustar» no apaga «Aprobar» (ya hay prueba para el `422`: no la toques).

**B. Cuenta del vendedor sin archivo (criterio 14).** Con `pending` o `verified` y `ineOnFile === false` (`frontend/src/components/domain/account/KycSection.tsx:101-102`), en vez de `account.kyc.noneBody` va la clave NUEVA `account.kyc.noFileBody`, con los textos EXACTOS del criterio 14 (es y en). El «Rojo» del criterio ahora incluye `noneBody`. Quien nunca subió nada (`none` de verdad) sigue leyendo `noneBody`: eso no se toca. ⛔ No se toca la subida (`PhotoUploader`, `updateKyc`, almacenamiento): el dueño dijo que la subida de la INE ya funciona y no se mueve; solo cambia qué LEE esa cuenta.

**C. Mío, calidad de las pruebas del lote (para que las revisiones automáticas no marquen nada):**
- ⛔ `RegExp` armados con argumentos de función. Hay 3 nuevos del lote: `frontend/e2e/buylist-mesa-alza-total.spec.ts:19` y `:39`, y `M5View.mesa-alza-total.test.tsx:102`. Cámbialos por algo que no arme expresiones a partir de argumentos, sin aflojar lo que la prueba exige.
- Esperas fijas: 4 `waitForTimeout` nuevos (`buylist-mesa-alza-total.spec.ts:70`, `:77`, `:82`, `:86`). Las que SON el gesto (la pausa entre los dos toques) pueden quedarse: dilo. Las que esperan a que algo ocurra, cámbialas por una condición real si se puede; si no, di por qué.

## PASO 0 — medir antes de tocar (di `fichero:línea`)
- A en rojo: una prueba que hoy falle. Tras ese tope, ¿qué dice el botón de la fila y está encendido? ¿Qué mandaría un segundo toque?
- B: en qué sitios se pinta `noneBody` y con qué condición.
- Si algo del anexo no se puede cumplir tal cual, PARA e informa solo eso.

## Pruebas (rojo primero; mutación y k/N)
- vitest A: `403 OVER_OPERATOR_CAP` y `422 BUYLIST_LIMIT_EXCEEDED` con `scope: 'per_request_raise'`, respondidos al `adjust` reenviado desde la fila ⇒ «Aprobar» apagado y un segundo toque no manda nada (rojo: encendido); y el mismo tope respondido al diálogo ⇒ NO apaga.
- vitest B: `pending` y `verified` sin archivo ⇒ `noFileBody` exacto y nunca `noneBody`, es/en; `none` de verdad ⇒ `noneBody`; con archivo ⇒ igual que hoy.
- Playwright, tienda simulada, es/en a 390 y 1280, `--trace off`: A con doble toque (un solo envío, nada aprobado al pactado) y B.
- Pruebas `mockOnly` nuevas: NO corras el censo con `--update`; dímelas (lo hace `devops`).
- Lo demás del lote sigue verde sin tocarlo (salvo C). El archivo del navegador de la mesa, 4 corridas: k/N.

## Mide al final (k/N)
`tsc` 0; lint 0; vitest de `admin/m5`, de `components/domain/account`, de `lib` y de lo tocado; paridad de claves es/en; tu Playwright (UNA compilación de la tienda a la vez en la máquina: `pgrep -fc 'next/dist/bin/next'` debe dar 0 antes de la tuya; hay una revisión de calidad con una tienda levantada en los puertos 630xx y puede haber otro constructor); `./scripts/check-e2e-skip-census.sh` (di su rc, sin actualizar).

## Capturas (no las borres)
En `/tmp/claude-0/s/336600705582/scratchpad/total-capturas/r2`, es/en × 390/1280: el aviso del tope tras el ajuste reenviado, con «Aprobar» apagado; y la cuenta sin archivo con el texto nuevo. Datos inventados. Comprueba que cada captura muestre lo que dice su nombre.

## Tablero e informe
`docs/STATUS.md`: SUSTITUYE tu sección `## Frontend` (tope 150 líneas; `bash scripts/check-doc-size.sh` rc=0): los cuatro POR RATIFICAR ya están ratificados; commit propio `[skip ci]` solo de esa ruta; tu ÚLTIMO commit, de código. No hagas `push`.
Informe (≤ 14 líneas): PASO 0; qué cambiaste (archivos); A y B con k/N y su rojo; qué hiciste con cada `RegExp` y cada espera fija; pruebas existentes cambiadas (`fichero:línea`, antes y después); POR RATIFICAR; `mockOnly` nuevas; NO MEDIDO; SHA en orden; limpieza con `ps` y `lsof` resumidos.
