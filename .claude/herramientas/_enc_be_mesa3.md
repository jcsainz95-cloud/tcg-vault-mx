# Encargo: `backend`, §MESA-VERSION — una prueba del lote depende del minuto en que corre (SOLO pruebas; no se toca `backend/src`)

Eres un agente nuevo. Rol `backend`. Lee primero ENTERO `/home/user/tcg-vault-mx/.claude/herramientas/_reglas_constructores.md` (reglas duras).

## Dónde
Copia `/home/user/tcg-vault-mx/.claude/worktrees/mesa-version`, rama `claude/mesa-version`. La cabeza de partida, tu carpeta, tus datos de Postgres y tus puertos vienen en el mensaje de arranque. Este lote ya pasó calidad y seguridad: NO cambies nada de `backend/src` ni de `frontend/`.

## Qué pasó (medido por el orquestador en la revisión automática)
En la CI del commit `78b592d5` (job `backend-e2e (2/2)`) falló 1 de 3487: `backend/test/integration/mesa-version.e2e-spec.ts:718`, prueba «S6: la reaparecida que queda `ajustada` sale como una baja cualquiera: portal, correo, total, «Se deposita» y vista previa». `expect(await see(back)).toEqual(a)` compara dos correos enteros y solo difieren en el minuto del plazo: «hasta el sábado, 2 de enero de 2027, 5:59 a.m.» contra «…6:00 a.m.». Las dos bajas se crean con segundos de diferencia (`:714-717`) y la corrida cruzó el cambio de minuto (12:00:00 UTC). La función `see()` (`:697-712`) ya normaliza el nombre de la carta, el folio y el `#N`, pero no la hora del plazo. No es un fallo de la tienda: cada propuesta tiene su propio plazo de 7 días.

## Qué haces
1. **Etapa 0 — reproduce el rojo a propósito** (k/N): haz que entre los dos actos de S6 pase un cambio de minuto (mira cómo mueven o esperan el reloj otras suites: Grep `useFakeTimers|setSystemTime|advanceTimersByTime` en `backend/test/integration`; si ninguna lo hace, una espera hasta el siguiente minuto vale para la demostración y NO se queda en el código). Sin rojo reproducido, PARA e informa.
2. **Arregla SOLO la prueba:** que `see()` no compare la hora del plazo (normalízala como ya hace con el folio) y, para no perder lo que se comprobaba, afirma APARTE que cada uno de los dos correos trae su frase de plazo de 7 días con el formato de siempre. No quites ningún otro `expect`.
3. **Busca el mismo patrón** (igualdad de un correo o de un texto entero que lleva fecha u hora, entre dos actos hechos en momentos distintos) en `mesa-version`, `patron-compra`, `no-llego-aprobada`, `baja-aceptada` y `neto-vendedor` (`backend/test/integration/*.e2e-spec.ts`). Arregla solo lo que esté en `mesa-version.e2e-spec.ts`; lo de las otras suites SOLO se informa con `fichero:línea` (son de lotes ya revisados).

## Mide (k/N; jest con `NODE_ENV=test` y `--runInBand`)
La suite `mesa-version` completa en 3 de 3 corridas; la corrida que cruza el minuto, ahora en verde (di cómo la forzaste); `tsc --noEmit` 0; lint 0; `git -C <copia> diff --quiet <cabeza de partida> -- backend/src frontend` rc=0; 0 `skip`/`only` nuevos; `./scripts/check-secret-defaults.sh` rc=0.

## Commit
UNO, solo `backend/test/integration/mesa-version.e2e-spec.ts`, SIN `[skip ci]` (tiene que correr la revisión automática). No toques `docs/STATUS.md`.

## Informe (≤ 8 líneas)
Etapa 0 (cómo reprodujiste, k/N); qué cambiaste (`fichero:línea`, antes y después del `expect`); el mismo patrón en otras suites (`fichero:línea` o «ninguno»); medidas; tu SHA; limpieza hecha (con las dos salidas que piden las reglas).
