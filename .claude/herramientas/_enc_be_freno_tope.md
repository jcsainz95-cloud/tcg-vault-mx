# Encargo: `backend`, §FRENO-RETENCION — el correo con muchas cartas (FR-18) y el disparo antes de las 08:00 (FR-19)

Copia: `/home/user/tcg-vault-mx/.claude/worktrees/freno-retencion` (rama `claude/freno-retencion`, cabeza `da4b0d57`, que es el contrato; el código es `74b9597d`). No escribas en la copia principal. Reglas duras: lee ENTERO `/home/user/tcg-vault-mx/.claude/herramientas/_reglas_constructores.md` (26 líneas). Tu carpeta: `/tmp/claude-0/s/336600705582/scratchpad/be-fr3` (con su `tmp`); datos de Postgres en `/var/tmp/be-fr3-pg`; puertos SOLO 62000-62499.

Contrato: `docs/API_CONTRACT_FRENO_RETENCION.md` de esa copia (67 líneas: léelo entero). Lo nuevo: línea 24 («el inicio se adelanta»), 27 y 29 («sus cartas (**Tope**)»), 30 (Tope), 55 (FR-18) y 56 (FR-19). En `docs/DECISIONES.md` (solo `Grep`), las viñetas que empiezan «**Tope** (FR-18», «Adjunto (`MailMessage.attachments`», «Ratificado lo construido» y «**Inicio** de la ventana»: ahí están los LITERALES del aviso de recorte, los nombres de archivo y el formato del CSV.
Lo que ya hay (no lo rehagas): `backend/src/modules/spend-alerts/spend-digest-sections.ts` (`brakeRows`, `brakeFailures`, `runMoves`, `stuckBlock`, `readDigestBlock`), `spend-digest.service.ts` (`run`, `runDay`, `internalSections`, bloques recuperados ≈:260-292), pruebas `backend/test/integration/freno-retencion-avisos.e2e-spec.ts` y `freno-retencion-resumen.e2e-spec.ts`.

## Hechos medidos por el orquestador (con grep; compruébalos)
- `MailAttachment.contentType` hoy solo admite `'application/pdf'` (`backend/src/modules/mail/mail.port.ts:12-16`); lo pasa `resend-mail.adapter.ts:40-41` y lo prueba `resend-mail.adapter.spec.ts:33-36`. El contrato pide `text/csv`: ampliar el tipo es parte de este trabajo.
- Anti-fórmulas y BOM ya existen: `backend/src/modules/card-show/csv.util.ts` (`csvCell`, `csvRow`, `csvDocument`, `withBom`).
- La marca de bloque faltante es `AUDIT_DIGEST_BLOCK_MISSING` con `entityId` `{día}:{bloque}` (`spend-digest.service.ts:255`); `SpendDigestRun.sentAt` se graba al reservar en cada intento (`:148-166`) y otra vez al salir (`:214`).

## Paso 0 (antes de escribir código; con `fichero:línea` y cifras; si algo no se puede, PARA e informa)
a) Bytes del HTML con la fórmula del contrato, con el resto del correo como sale un día normal: un bloque con 7 `unheld` + `run` de 3,000 (100 renglones); día + 7 recuperados, cada uno con 7 + 3,000 (10 por bloque). Si no caben bajo 90,000 y 102,000, NO cambies la fórmula: PARA y dilo ARRIBA del informe con las cifras (POR RATIFICAR).
b) Qué pruebas que ya existen arman el resumen del día D sin fila `SpendDigestRun` de D−1 (con la regla «Inicio» (3) su ventana empieza un día antes): lístalas y di cuáles cambian de resultado y por qué.
c) El adjunto en reintentos: ¿viaja en cada intento del mismo día? ¿Y cuando el correo sale «sin el bloque» al 3.er intento? ¿Y en un bloque recuperado «(del día …)»? Fíjalo con prueba.
d) Cómo llega un `text/csv` al proveedor de correo: solo por código y por la prueba del adaptador. ⛔ Nada de red real ni llaves de la sesión.

## Qué construir (solo `backend/`; sin migración, endpoints, job ni `frontend`; R1 a R5 y la clasificación NO se tocan)
1. Tope por CORREO (línea 30 y viñeta «Tope»): el recorte se aplica al juntar los bloques C del correo (el del día y los recuperados), no al leer cada uno. Cada grupo recortado lleva su aviso literal tras su «Qué hacer» y antes de sus renglones.
2. Un CSV por cada bloque C recortado, con TODAS sus `unheld` y `run` (también las del cuerpo), en el orden del correo, con el nombre, la cabecera y el formato de la viñeta «Adjunto». Sin recorte no hay adjunto.
3. Inicio de la ventana de filas del freno del día D según `SpendDigestRun` de D−1 y la marca `{D−1}:C` (viñeta «Inicio», reglas 1 a 3).

## Pruebas (rojo primero; ⛔ `skip`/`only`; ⛔ `new RegExp(` armado con argumentos: lo marca Semgrep)
- FR-18: 7 + 3,000 ⇒ 100 renglones (7 + 93), aviso es y en, CSV de 3,007 filas, HTML bajo 90,000 bytes; 100 en total ⇒ sin aviso ni CSV; día + 7 recuperados ⇒ 10 por bloque, 8 CSV, HTML bajo 102,000 (rojo: 100 por bloque, o recorte sin aviso o sin CSV). Además: más de 80 `unheld` con `run` chico (ningún grupo se queda sin renglones); un bloque chico junto a uno grande (el chico sale entero y sin CSV).
- CSV: BOM, cabecera es y en, orden igual al del correo, importes en pesos con 2 decimales sin símbolo ni miles, celda vacía si no hay mercado, y una carta cuyo nombre empiece por `=` sale neutralizada (rojo: fórmula viva).
- FR-19: disparo sin `day` a las 07:00 y fila a las 07:30 ⇒ sale UNA vez con D−1 `sent`, `empty`, `failed` (que luego sale con el cron) y con C sin leer (recuperado después); sin fila de D−1, las suyas salen en D (rojo: ninguna o dos).
- Las pruebas existentes cambian solo por lo del Paso 0 b: lista CADA `expect` cambiado con `fichero:línea`, antes y después.

## Correr (como la CI: `NODE_ENV=test`; integración con `--runInBand`, por tandas)
Unitarias de `spend-alerts`, `mail` y `pricing`; integración `freno-retencion*`, `ag24-digest`, `correos-resumen` y las que usen adjuntos de correo (di cuáles y k/N); `tsc --noEmit` (4 GB) y lint rc 0. Deja una muestra NUEVA (HTML, texto y el CSV; datos inventados) de un correo recortado en ES y EN en `/tmp/claude-0/s/336600705582/scratchpad/freno-muestras` (esa carpeta NO se borra; no pises las cuatro que ya hay).

## Etapas y commits
E1 tipo de adjunto y CSV con sus pruebas · E2 tope por correo y aviso (FR-18) · E3 inicio de ventana (FR-19) · tu sección «Backend» de `docs/STATUS.md` SUSTITUYENDO (el tablero está en 148 de 150 líneas), en commit propio `[skip ci]`. Tu último commit, de código y sin `[skip ci]`. No hagas push.

## Informe (≤ 15 líneas)
LISTO / NO LISTO / PARÉ EN EL PASO 0 · Paso 0 a-d con `fichero:línea` y cifras · commits · FR-18 y FR-19: qué mediste y su rojo · `expect` cambiados · k/N de cada suite · POR RATIFICAR · NO MEDIDO · limpieza (`ps` y `lsof` resumidos; carpeta y datos borrados, salvo `freno-muestras`).
