# Encargo: `backend`, §CARDSHOW-BOLETOS — enmienda chica de E2 (correo de boletos y `check`)

Rol `backend`. Antes de nada lee ENTERO `/home/user/tcg-vault-mx/.claude/herramientas/_reglas_constructores.md` (27 líneas): rige todo. Carpeta, datos de Postgres, puertos y cabeza te los da el mensaje de lanzamiento.

## Dónde
Copia `/home/user/tcg-vault-mx/.claude/worktrees/cardshow-boletos`, rama `claude/cardshow-boletos`. ⛔ No escribas en la copia principal `/home/user/tcg-vault-mx`. Alcance CERRADO: `backend/src/modules/card-show/`, sus pruebas y tu sección de `docs/STATUS.md` (150 líneas justas: sustituye, no añadas). Puede haber un `frontend` y un `arquitecto` trabajando en la misma copia: sus archivos no son tuyos. Commits con rutas explícitas; no haces push. `backend/prisma`, `payments/`, `orders/`, `backend/package.json` y `backend/package-lock.json`: 0 cambios.
Dependencias: los `node_modules` de `/home/user/tcg-vault-mx/backend` NO traen `@zxing/library`; tras copiarlos, copia además con `cp -a` las carpetas `@zxing/library`, `@zxing/text-encoding` y `ts-custom-error` desde `/home/user/tcg-vault-mx/frontend/node_modules`.

## Qué cambia (el arquitecto lo decidió el 27-dic; cada punto con su prueba ROJA antes, y commit al cerrarlo)
1. **CSB-54** (`docs/API_CONTRACT_CARDSHOW_BOLETOS.md` línea 167; motivo en `docs/DECISIONES.md` línea 1312, «E2b-2 · QR (§4)», punto «3-bis, cambia»). Hoy `backend/src/modules/card-show/eventos/card-show-qr.util.ts:60-70` prueba 7 variantes y, si ninguna se lee de vuelta, usa la primera EN SILENCIO (`chosen ??= img`). Debe: el correo sale igual con la primera variante (no se retiene ni se reintenta por eso) y queda UN `logger.error` por compra con el id de la compra, SIN código de boleto, token, correo ni nombre. La llamada está en `card-show-mail-queue.service.ts:110`. Rojo que debe verse: retener el correo, o no dejar rastro.
2. **La frase del correo** (misma decisión): todo correo de boletos, se lea o no el QR, añade a continuación de la explicación del QR, letra por letra: «Si tu QR no se lee en la puerta, di tu nombre o tu número de compra.» En HTML y en texto plano; boleto del día y Pase anual; envío y reenvío. Prueba con el literal exacto.
3. **CSB-41** (anexo línea 142; `docs/DECISIONES.md` línea 1315): falta en la prueba el caso «evento cancelado ⇒ `void`, aun `reserved`» (boleto `reserved` de compra `pending`). Añádelo en `backend/test/integration/card-show-boletos-e2b-entregar.e2e-spec.ts` (bloque de la línea 457). Si el código hoy contesta otra cosa, es un fallo: arréglalo y dilo en el informe con `fichero:línea`.

## Medir
Integración de las suites `card-show-*` (`--runInBand`, `NODE_ENV=test`), unitarias del módulo, `tsc` (`NODE_OPTIONS=--max-old-space-size=4096`) y lint. Ninguna prueba existente se debilita: si tocas un literal de una prueba previa, dilo uno por uno. Sin `skip`, `only` ni `new RegExp` armado con argumentos. Deja una muestra del correo (texto plano, datos inventados, sin direcciones reales) en la carpeta de muestras que te dé el lanzamiento.

## Informe (≤ 10 líneas)
SHA en orden (el último, de código, SIN `[skip ci]`); rojo visto de cada punto (k/N); pruebas previas tocadas; NO MEDIDO; limpieza con `ps` y `lsof` (carpeta, datos y puertos).
