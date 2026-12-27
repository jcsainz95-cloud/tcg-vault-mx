# Encargo: `backend`, §CARDSHOW-BOLETOS — ajustes de la enmienda 3 (migración, oferta y página; entre E2a y E2b)

Rol `backend`. DINERO y DATOS PERSONALES. Fecha del dueño: la venta abre el 15-ene-2027. Antes de nada lee ENTERO `/home/user/tcg-vault-mx/.claude/herramientas/_reglas_constructores.md` (26 líneas): rige todo.

## Dónde
- Copia `/home/user/tcg-vault-mx/.claude/worktrees/cardshow-boletos`, rama `claude/cardshow-boletos`, sobre la cabeza `ae7881b4eda825f97dff4f2d8ea43a85128d0cae` (la etapa E2a, «crear la compra», ya verificada y subida). Puede haber un `frontend` trabajando en `frontend/`: tú solo `backend/` y tu sección de `docs/STATUS.md` (150 líneas justas: no puede crecer). `git commit -- <rutas exactas>`. No escribas en la copia principal.
- Carpeta `/tmp/claude-0/s/336600705582/scratchpad/be-cs3` (con `tmp` como `TMPDIR`); datos de Postgres `/var/tmp/be-cs3-pg`; puertos SOLO 61000-61499.

## Contrato (manda; es del arquitecto)
`docs/API_CONTRACT_CARDSHOW_BOLETOS.md` (150 líneas). Lee: §3 líneas 28-36, §5 líneas 53-54 y 61, §7 líneas 75-80 y los criterios CSB-27 a CSB-30 (líneas 125-128). Cada punto, con su prueba ROJA antes del arreglo.

## Qué construyes, en este orden (un commit por punto)
0. **La CI de la rama está ROJA por E1 (hallazgo CSB-F6): arréglalo primero.** En `c6a061ec`, el trabajo `backend-e2e (2/3)` dio `Tests: 58 failed, 1621 passed`: las 58 son de `test/integration/pdb-limpieza.e2e-spec.ts`, todas con el mismo error del guion `backend/prisma/data-repair/20261006_pdblimpieza_2_limpieza.sql`: «G-8 · La base tiene tabla(s) que el diseño de la limpieza no clasificó: CardShowPass, CardShowPassEntry, CardShowPassSeason, CardShowRefund». Reprodúcelo (esa suite completa, roja), clasifica las cuatro con el criterio que ese guion YA tiene escrito para las demás tablas del Card Show (`:346-347`) y ajusta lo que la suite necesite (lista de tablas, y `revertCardShowEventos` para el guion congelado, `:1295` y `:1327`), sin quitar ni aflojar ningún `expect`. Dilo como POR RATIFICAR (la clasificación es decisión del arquitecto, que la está viendo en paralelo). Y de ahora en adelante corre la integración COMPLETA antes de informar, no solo `card-show*` (con el mismo reparto en 3 partes que usa la CI si no te cabe en memoria; di cómo la corriste).
1. **La migración gana lo que §7 le suma** (línea 77). La migración `backend/prisma/migrations/20270118000000_card_show_boletos/migration.sql` NO está publicada (en producción la última es `20270117000000_sibling_reference_cases`): se corrige EN ESE MISMO archivo, sigue siendo UNA y solo aditiva. Añade `auto` al enum `CardShowRefundSource` (en su `CREATE TYPE`; ⛔ `ALTER TYPE`) y, en el `CREATE TABLE` de `CardShowRefund`, `noticeSentAt` (nulo), `noticeAttempts` (entero, por defecto 0) y `noticeNextAttemptAt` (nulo); lo mismo en `schema.prisma`. Si añades un `CHECK` por analogía con `mailAttempts`, dilo como POR RATIFICAR. Después: huellas FS-12 (`git grep -n FROZEN_SCHEMA_SHA`; di los valores de antes y de después), CSB-4 otra vez (migrar hasta lo publicado, sembrar, aplicar, comparar conteos y sumas; y sobre una base vacía), `prisma migrate diff` sin diferencias, y la paridad de enums. Cero `DROP`, `UPDATE` o `DELETE`. No pegues el SQL en el informe: di cuántas sentencias de cada tipo quedan.
2. **«N ediciones más» lo calcula el servidor** (§3 y CSB-29): `pass.moreEditions` = max(0, `entries` − ediciones del año anunciadas o canceladas), en `offer` y en `page`. Abril cancelada y agosto anunciada ⇒ 1; noviembre cancelada sin anunciar cuenta (0 ⇒ la pantalla no pinta el renglón), y su fecha y sede siguen sin viajar.
3. **Primera edición cancelada ⇒ el pase dice `closed`**, no `noEdition` (§3; hoy `eventos/event-sales.util.ts:158`).
4. **El pase solo se publica con una edición anunciada** (§3 y CSB-28): `pass` es `null` en `offer` y `page` salvo temporada guardada con ALGUNA edición de su año anunciada; la temporada del panel gana `public` (verdadero o falso) para que la pantalla avise.
5. **Guardar evento, días o temporada limpia la caché de `page`** (§5 y CSB-30; `card-show-page.service.ts:68`, `clearCache`): el siguiente `GET /card-show/page` trae lo guardado. Mide y di qué pasa con dos procesos de la API (la caché vive en memoria de cada uno): el contrato admite hasta 60 s de atraso.
6. **CSB-27 ya lo hizo E2a entero** (`ae7881b4`: `assertNoLiveSales` en `card-show-events.service.ts`, con sus pruebas): no lo repitas. Solo un detalle que dejó: el comentario «Fechas (ISO) con boletos `reserved|valid`…» quedó encima de `assertNoLiveSales` (≈`:807`) y es de `daysWithLiveTickets`: devuélvelo a su función.
7. **Observación mía sobre una prueba de E2a** (`card-show-boletos-e2a.e2e-spec.ts`, dos sitios con `if (later.days[0].date.getUTCFullYear() === YEAR)`): según el día en que corra, la comprobación «pase con otra edición ⇒ 400» y la mitad de «pase vivo ⇒ ninguna edición se retira» se saltan sin avisar. Haz que no dependan de la fecha (sin quitar ningún `expect`).

## Lo que NO entra (es E2b, el encargo siguiente)
Webhook, conciliación, pago tardío con fila `auto`, avisos con marca (CSB-31), correo y QR, `tickets/check`, `tickets/resend`, pagos rechazados contados en Stripe. Los interruptores y la liga de compra de prueba son de E3. `payments/`, `orders/` e `inventory/` de la tienda: 0 cambios.

## Paso 0 (mide y repórtalo antes de construir)
Dónde se limpia hoy la caché de `page` y dónde no; qué pruebas de E1 y de E2a fijan hoy `noEdition` con la primera edición cancelada o un `pass` no nulo sin ninguna edición anunciada (esas cambian porque el contrato cambió: una por una con `fichero:línea`, antes y después); las huellas FS-12 de antes.

## Pruebas
Rojo primero. Reloj inyectado. Sin `new RegExp` armado con argumentos en pruebas. Suites `card-show*` completas, unitarias, `tsc` y lint en verde. Ningún correo, nombre o teléfono real.

## Informe (≤ 12 líneas)
Paso 0; SHA en orden (el último, de código, SIN `[skip ci]`); conteo de sentencias de la migración y huellas FS-12 antes y después; k/N por punto con su rojo; pruebas existentes cambiadas; POR RATIFICAR; NO MEDIDO; limpieza con `ps` y `lsof`.
