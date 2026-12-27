# Encargo: `backend`, §CARDSHOW-BOLETOS — etapa E1 (precios, temporada del Pase anual, oferta, página y la ÚNICA migración)

Rol `backend`. DINERO y DATOS PERSONALES. Hay fecha del dueño: la venta abre el 15-ene-2027. Antes de nada lee ENTERO `/home/user/tcg-vault-mx/.claude/herramientas/_reglas_constructores.md` (26 líneas): rige todo.

## Dónde
- Copia `/home/user/tcg-vault-mx/.claude/worktrees/cardshow-boletos`, rama `claude/cardshow-boletos`, cabeza `cf5507d7bae5dab4d7175c17e8d97ac1d5fde97c`. A la vez trabaja ahí un `frontend` en `frontend/`: tú solo `backend/` y tu sección de `docs/STATUS.md`.
- Carpeta `/tmp/claude-0/s/336600705582/scratchpad/be-cs1` (con `tmp` como `TMPDIR`); datos de Postgres `/var/tmp/be-cs1-pg`; puertos SOLO 61000-61499.

## Contrato (manda; es del arquitecto)
`docs/API_CONTRACT_CARDSHOW_BOLETOS.md` (143 líneas: léelo ENTERO, por tramos). Tu parte de E1 es la fila «E1» de la tabla del §8: §1 (reloj, precio vigente, monto, «se vende», venta durante el evento, sin llaves de entorno), §2 (cupo por día), §3 (temporada, ediciones, «se vende» y último día del pase; NO la compra), §5 (`GET /card-show/offer`, lo que gana `GET /card-show/page`, `GET|PUT /admin/card-show/pass-seasons/:year`, `passEligible` en el `PATCH` de evento) y §7 (la migración). Lo de diciembre sigue en `docs/API_CONTRACT_CARDSHOW_EVENTOS.md` y `…_EVENTOS_CRITERIOS.md` (solo `Grep` + tramos).
Criterios tuyos: CSB-1, CSB-2, CSB-3 y CSB-4, cada uno con su ROJO medido antes del arreglo.

## Lo que NO entra en E1 (es E2 o después)
Crear compras, cobrar, webhook, correos, QR, reembolsos, escaneo, la liga de compra de prueba y los interruptores: el `PATCH` del evento y el `PUT` de la temporada NO aceptan `onlineSalesEnabled` todavía (§1). Tras E1 nadie puede comprar nada: compruébalo con una prueba.

## Paso 0 (mide y repórtalo antes de construir)
1. `git grep` en `backend/src`: nada crea filas de `CardShowTicketOrder` ni `CardShowTicket` hoy (lista los `create`/`upsert` si los hay).
2. Cada lugar que lee `CS_SALES_ENABLED` y cada cálculo por evento ya publicado que cuenta compras o boletos (para el filtro `kind=day` del §3): `fichero:línea`.
3. Cómo corta hoy la venta al empezar el evento (`card-show-events.service.ts`, `card-show-page.service.ts`) y qué pruebas existentes lo fijan.
4. El mecanismo de huellas congeladas del esquema (FS-12: `git grep -n FROZEN_SCHEMA_SHA`): qué hay que actualizar al añadir una migración, y hazlo como lo pide ese mecanismo, diciendo los valores de antes y de después.

## La migración (lo más delicado del lote)
- UNA sola, SOLO aditiva, COMPLETA en E1: trae ya todo el §7 (también las tablas del pase, sus usos y los reembolsos que se usarán en etapas posteriores). Una migración publicada no se puede cambiar.
- Si algo del §7 no se puede expresar tal cual en Prisma o Postgres (por ejemplo el único `(passId, eventId)` con nulos, la secuencia de `number` o un `CHECK`), NO improvises: hazlo de la forma más cercana, dilo como POR RATIFICAR con el SQL exacto, y si cambia el significado de dinero PARA e informa.
- CSB-4 es obligatorio: migrar hasta lo publicado, sembrar filas `CardShow*`, aplicar la tuya y comparar conteos y sumas; además aplica la migración sobre una base recién migrada y vacía, y corre `prisma migrate diff` para probar que esquema y migraciones coinciden.
- Cero `DROP`, cero `ALTER … TYPE`, cero `UPDATE`/`DELETE` de filas existentes, cero `NOT NULL` sin valor por defecto. No pegues el SQL en tu informe: di su ruta y cuántas sentencias trae de cada tipo.

## Pruebas
Rojo primero. Reloj inyectado (las fronteras de CSB-1 y CSB-3 al segundo, en la zona del evento). Las pruebas existentes que cambien porque el contrato cambió (`CS_SALES_ENABLED`, venta durante el evento): una por una con `fichero:línea`, antes y después. Sin `new RegExp` armado con argumentos de función en pruebas. Suites del módulo `card-show` completas en verde, `tsc` y lint.

## Informe (≤ 14 líneas)
Paso 0 con cifras; SHA en orden; ruta de la migración y conteo de sentencias; huellas FS-12 antes y después; k/N de cada criterio con su rojo; pruebas existentes cambiadas; POR RATIFICAR; NO MEDIDO; limpieza con `ps` y `lsof` (carpeta, datos y puertos).
