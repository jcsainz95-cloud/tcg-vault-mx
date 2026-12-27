# Encargo: `backend`, §CARDSHOW-BOLETOS — etapa E3: «ver ventas» (ventas y asistentes del evento, su descarga, los dos interruptores de venta, la liga de «Comprar antes de abrir» y los contactos)

Rol `backend`. DINERO (las cifras con las que el dueño cuadra su caja) y DATOS PERSONALES. La venta abre el 15-ene-2027. Antes de nada lee ENTERO `/home/user/tcg-vault-mx/.claude/herramientas/_reglas_constructores.md` (26 líneas): rige todo.

## Dónde
- Copia `/home/user/tcg-vault-mx/.claude/worktrees/cardshow-boletos`, rama `claude/cardshow-boletos`, sobre la cabeza que encuentres: E2b (cobrar y entregar) ya está; mira `git log --oneline -20`. ⛔ No escribas en la copia principal `/home/user/tcg-vault-mx`. Puede trabajar ahí a la vez un `frontend` (en `frontend/`): sus cambios no son tuyos. Tú solo `backend/` y tu sección de `docs/STATUS.md` (150 líneas justas: sustituye). Commits con rutas explícitas; no haces push.
- Carpeta `/tmp/claude-0/s/336600705582/scratchpad/be-cs6` (con `tmp` como `TMPDIR`); datos de Postgres `/var/tmp/be-cs6-pg`; puertos SOLO 61000-61499.

## Contrato (manda; es del arquitecto)
`docs/API_CONTRACT_CARDSHOW_BOLETOS.md` (163 líneas, varias muy largas: por tramos), commit `89534168` (enmiendas 6 y 6-bis). Tu parte: **§11 entero (líneas 150 a 163)**: ventas 151, asistentes y CSV 152, interruptores 153, liga de prueba 154, contactos 155, criterios CSB-43 a CSB-50; y lo que §11 da por dicho: §1 líneas 11 y 12, §3 líneas 30, 31 y 35, §5 líneas 52 a 55 y 61, §6 líneas 67 y 68 (qué es una fila `auto`, `reversedAt`, la comisión «con reintento»), CSB-3, CSB-16 y CSB-26. Del contrato de eventos (`docs/API_CONTRACT_CARDSHOW_EVENTOS.md`): líneas 167 a 171 (propósito, auditoría y límites de la descarga) y 180 a 183. Motivos: `docs/DECISIONES.md`, renglones «6 ·» y «6-bis ·» (solo Grep).

## Qué construyes (cada punto con su prueba, ROJA antes; commit al cerrar cada uno)
1. **Interruptores** (línea 153; CSB-3, CSB-45): el `PATCH` del evento y el `PUT` de temporada aceptan `onlineSalesEnabled` (hoy sus DTO lo rechazan a propósito: `card-show-events.dto.ts:51`, `card-show-boletos.dto.ts:3`). Prender un evento incompleto ⇒ `409 CS_EVENT_INCOMPLETE {missing[]}` con las claves que ya usa el anuncio (`card-show-events.service.ts:933`) y queda APAGADO. Nace apagado; apagar solo detiene compras nuevas. OJO con la pantalla ya construida (`frontend/src/app/[locale]/(admin)/admin/card-show/_cs/PassSeasonPanel.tsx`, commit `67da8776`): «Guardar Pase anual» manda SIEMPRE `onlineSalesEnabled` en el `PUT` (el valor que acaba de leer del servidor), y el interruptor del pase es ese mismo `PUT` con la temporada guardada y el valor nuevo; el del evento es un `PATCH` con solo `{onlineSalesEnabled, version}`. Guardar con el mismo valor no prende ni apaga nada. Prender y apagar la venta es decisión de dinero del dueño: si el módulo ya deja rastro de los cambios del evento en la bitácora de auditoría, este cambio también (quién y cuándo); si no lo deja, dímelo como POR RATIFICAR.
2. **Liga de «Comprar antes de abrir»** (línea 154, línea 12, línea 61; CSB-26 [SEG]): `POST /admin/card-show/preview-link` (solo `super_admin`) ⇒ `{url, expiresAt}`, token firmado `cs-preview` de 24 h, SIN guardarlo en la base. `X-CS-Preview` se honra SOLO en `offer` y al crear la compra, e ignora SOLO los interruptores y `salesOpenAt` (boleto y pase): exige evento anunciado, y cobro, cupo, precio, correo y finanzas son los reales. `offer` trae `preview: true|false` cuando llega la cabecera; vencida o alterada ⇒ `false` y lo mismo que ve el público; al crear la compra, `CS_NOT_ON_SALE`. El token nunca en logs, auditoría, `metadata` de Stripe ni en la respuesta de error. ROJO: que el público compre; que una liga vencida o de otra firma sirva; que ignore cupo o precio.
3. **Ventas** (línea 151; CSB-16, CSB-43, CSB-48, CSB-49): `GET …/events/:id/sales`. Centavos enteros; nada de decimales. Solo `kind=day`; el pase, en su bloque y sin sumar al evento. La compra `auto` (pago tardío sin lugar) y sus filas no entran en NINGUNA cifra. `card + cash = gross`; `net = gross − refunded − disputed`; `feeMissing` cuenta las compras de tarjeta cobradas que aún no tienen comisión. ROJO de cada criterio, tal cual lo escribe el contrato.
4. **Asistentes y su descarga** (línea 152; CSB-44 [SEG], CSB-50 [SEG]): `GET …/events/:id/attendees` con sus filtros y páginas de 50; solo `valid` de compra `paid`; NUNCA correo ni celular. `…/attendees/export.csv`: exactamente las 13 columnas del contrato y ninguna más, `purpose` obligatorio (`400` sin él), 10 por hora, fórmulas neutralizadas con lo que ya hay (`csv.util.ts`), y auditoría `card_show.attendees_export {purpose, kind, filas}` sin nombres ni `q`.
5. **Contactos** (línea 155; línea 35; CSB-47): la compra de pases crea el contacto SIN ligarlo a un evento (los filtros y conteos por evento solo miran `kind=day`) y la ficha gana `passes`. La parte 1 de E2b tocó `card-show-contacts-sync.service.ts`: lee cómo quedó.
6. **Permisos** (línea 150): todo §11 es `super_admin`; operador ⇒ `403`. Prueba por ruta, sin excepción.

## Lo que NO entra
Pantallas (`frontend`), finanzas y P&L (E4), cancelar el evento, escáner, cobro en puerta y lista de respaldo (P2), reenviar desde el panel (el contrato dice «Sin reenvío»).

## Paso 0 (mide y repórtalo ANTES de construir; si algo contradice al contrato, PARA e informa)
1. Con qué secreto firma hoy el módulo sus ligas y fichas (`form-token`, mostrador, acceso a la compra) y si `cs-preview` puede salir de uno que ya existe con su propio dominio de firma. Si hiciera falta una variable de entorno nueva, PARA e informa: `.env.example` y los secretos son de `devops`.
2. Qué hace hoy la sincronización de contactos con una compra de pases (`fichero:línea`) y qué cuentan hoy los filtros por evento.
3. Cómo se llena `stripeFeeCents` de una compra del Card Show y su ventana de 30 días (`card-show-order-jobs.service.ts:16`), para que `feeMissing` diga la verdad.
4. Qué índices sirven a las consultas de ventas y asistentes (`schema.prisma`, modelos `CardShowTicketOrder`, `CardShowTicket`, `CardShowPass`, `CardShowRefund`): **`backend/prisma` NO cambia** (huellas FS-12 intactas); si crees que falta un índice o una columna, PARA e informa.

## Reglas de dinero y de datos
- Las cifras salen de lo guardado, no de Stripe en vivo. Mismas cifras se lean cuando se lean (sin depender del reloj salvo `reserved|pending`).
- Ningún correo, nombre ni teléfono real en pruebas ni en el repo. Nada de códigos de boleto, tokens ni correos en logs.
- `payments/`, `orders/`, `inventory/`: 0 cambios.

## Pruebas
Rojo primero. Reloj inyectado; nunca un proveedor real. Sin `skip`/`only`; sin `new RegExp` armado con argumentos. Al final: integración COMPLETA en tandas (`--runInBand`), unitarias, `tsc` (`NODE_OPTIONS=--max-old-space-size=4096`) y lint, con `NODE_ENV=test`; `./scripts/check-secret-defaults.sh` rc 0 si añadiste cadenas con forma de secreto; huellas FS-12 sin cambio.
Si tu contexto se acerca al límite, PARA en un punto cerrado (commit hecho) y di cuáles quedaron.

## Informe (≤ 14 líneas)
Paso 0 con `fichero:línea`; SHA en orden (el último, de código, SIN `[skip ci]`); k/N de cada criterio con su rojo; pruebas existentes tocadas (una por una); POR RATIFICAR; NO MEDIDO; limpieza con `ps` y `lsof` (carpeta, datos y puertos).
