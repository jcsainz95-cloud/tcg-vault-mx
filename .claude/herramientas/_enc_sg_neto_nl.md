# Encargo: compuerta de SEGURIDAD y CALIDAD de §NETO-VENDEDOR tras unir «No llegó» y lo publicado (pasada CORTA)

DINERO, módulo `buylist`. Eres un agente nuevo: no conoces los lotes. `qa` mide a la vez, por su cuenta (página del vendedor, mesa y correos): no lo repitas.

Lee primero ENTERO `/home/user/tcg-vault-mx/.claude/herramientas/_reglas_compuertas.md` (reglas duras). Tu carpeta: `/tmp/claude-0/s/336600705582/scratchpad/sg-nv-u`; datos de Postgres: `/var/tmp/sg-nv-u-pg`; puertos SOLO 61000-61499. UNA sola base de datos de trabajo a la vez y nada de copias repetidas de `node_modules`. No compiles la tienda: mides por API.

## Dónde
Copia compartida `/home/user/tcg-vault-mx/.claude/worktrees/neto-vendedor`, rama `claude/neto-vendedor`; la CABEZA a medir, lo que dijo el constructor y lo que decidió el arquitecto te los doy en el mensaje de arranque. Lee ENTEROS: `docs/API_CONTRACT_NETO_VENDEDOR.md` (§1, §3, §4 y §6), `docs/API_CONTRACT_NO_LLEGO_APROBADA.md` (38 líneas) y `backend/src/modules/buylist/buylist-published.ts` (38 líneas). De `backend/src/modules/buylist/buylist-payout.ts`, las líneas 140-297. De `docs/STATUS.md`: `## Backend` y tu sección. Tu veredicto anterior de este lote (sobre `0811d015`) está en `git show 116f5981:docs/STATUS.md` (sección `## Seguridad`).

## El lote en corto
§NETO-VENDEDOR: el detalle del vendedor trae `deposit {state, grossCents, shippingFeeCents, netCents, pendingRevision} | null` e `items[].depositCents`: lo que se le va a depositar (o se le depositó), con la función pura `sellerDepositOf`, que usa la misma suma que la mesa (`projectPayoutNetCents`). Fue APROBADO por las dos compuertas sobre `0811d015`, unido SOLO a una versión vieja de §BAJA-ACEPTADA (`1791d54b`). Lo NUEVO, que es lo que mides:
1. Se unió «No llegó» (§NO-LLEGO-APROBADA, `1d9df9e8`), que trae además todo lo publicado desde `1791d54b` (la §BAJA-ACEPTADA final con su migración, §AJUSTE-LEGADO con la transacción única `runWithSellRequestLocked`, §REFERENCIA-HERMANA, el buscador). Fusión `cd4a12d0` (padres `116f5981` y `1d9df9e8`): NO hubo choques de código; `buylist-payout.ts` y `buylist.service.ts` se unieron solos.
2. Tu hallazgo NV-S2 («No llegó» y después aprobada: la mesa la excluía y `pay-spei` la contaba) lo arregla «No llegó»: `buylist-payout.ts:175` ya no mira la causa de rechazo. El constructor lo da por CERRADO: compruébalo tú.
3. Pruebas nuevas por HTTP (NV-9 y NV-10: mesa = `deposit` = sellado), `backend/test/integration/neto-vendedor.e2e-spec.ts:494-572`.

## Qué mides y atacas (con k/N)
1. LA FUSIÓN: `git diff 1d9df9e8 <cabeza> -- backend frontend` solo debe traer lo de §NETO-VENDEDOR, y `git diff 116f5981 <cabeza> -- backend frontend` solo lo que llega. ¿Se perdió o se duplicó algo (llamadas a `publishedSellRequest` y a `sellerDepositOf(`, guardas `isReturnedStillCounted`, `runWithSellRequestLocked`, `restoreAcceptedPrices`)? `backend/prisma` idéntico a `1d9df9e8`; FS-12 (`photo-stock`) verde.
2. VENDEDOR = MESA = PAGO CON «No llegó» DENTRO, atacando. Por cada camino alcanzable por la API (y, si no se puede, sembrado): «No llegó» → `approve` (con y sin rebaja aceptada; sin `received`, con `received` igual, y con la versión sin confirmar que valga más y menos); aprobar → `reject-items` → aprobar; `adjust` tras «No llegó»; «Quitar de la cuenta»; pagada. En cada uno: `deposit.netCents`, `items[].depositCents`, el `payout.netCents` de la mesa y lo que sella `pay-spei`. ¿Existe algún estado ALCANZABLE en que el vendedor lea un depósito distinto, sobre todo MAYOR, del que la mesa paga? Conocidos: la baja vencida sin barrer (NV-Q1) y la fila vieja aprobada y ya devuelta (lo que decidió el arquitecto va en el mensaje de arranque: mide que el código hace eso).
3. LA CARTA DEVUELTA: para una línea con `pickupDoneAt`, en cada estado (rechazada y devuelta; aprobada y devuelta, sembrada; devuelta y convertida a inventario, sembrada): qué anuncia `deposit` y si coincide con lo decidido. ¿Hay algún camino por la API, tras «No llegó», que deje una línea devuelta contando en `deposit`?
4. CARRERAS (N≥30 cada una): la lectura del vendedor a la vez que «No llegó», aprobar tras «No llegó», «Quitar de la cuenta» y pagar: 0 respuestas `500`, leer no escribe (fila idéntica antes y después) y ninguna lectura devuelve un depósito MAYOR que el que la mesa paga después.
5. MUTACIONES propias sobre `sellerDepositOf`, `projectPayoutNetCents` y `getMine`. Las del constructor van en el mensaje de arranque (dicho por él): repite las que dudes y añade las tuyas.
6. PERMISOS Y FUGA: otro cliente no ve la solicitud ni su `deposit` (`404`); `deposit` no aparece en la lista ni en respuestas de admin; la unión no saca al vendedor ningún campo interno nuevo (`pickupDoneAt`, `rejectionCode`, `closedAt`).
7. SUITES: `neto-vendedor`, `no-llego-aprobada`, `baja-aceptada`, `ajuste-legado`, `photo-stock`, las de integración de `buylist` de pago, recogida y respuesta a la baja (lístalas), unitarias de `buylist`, `tsc --noEmit`, eslint de lo tocado.

## Conocido y ajeno (no es hallazgo salvo que resulte PEOR de lo declarado)
NV-Q1 y la regla única de la baja vencida (2027-01-31); NV-S1 (candado de la vencida, bajo); filas viejas vivas con `closedAt` o `paidAt` (herencia; no pagables); NL-S2, NL-S3, NL-S4, NL-S6, NL-T1 (de «No llegó», con fecha); `ids-stamped-ingest` (IDS-B7) roja también en la base; BA-S9, BA-S10, BA-S3.

## Tu sección de STATUS
Ids que traía tu sección antes de las uniones y que la versión actual no trae: AL-S1, AL-S3, BA-12, BA-17, BA-Q6, BA-S2, BA-S7, BA-S8, BD-Q1, CT-S1, FS-12, MP-S1, MV-10, MV-11, MV-12, MV-S2, MV-S3, MV-S4, MV-S6, MV-S7, NV-Q1, NV-S1, NV-S2, SD-22. Su texto está en `git show 116f5981:docs/STATUS.md` y en `git show 77758e1c:docs/STATUS.md`. Varios son criterios y no hallazgos: repón solo los hallazgos que sigan abiertos y di cuáles das por cerrados.

## Informe (≤14 líneas)
VEREDICTO de seguridad y de calidad (APROBADO / APROBADO CON OBSERVACIONES / RECHAZADO) y si algo CONDICIONA publicar; k/N de los puntos 1 a 7; NV-S2: cerrado o no, con sus cifras; hallazgos nuevos con id (siguiendo tu numeración NV-S…), severidad, rol dueño y fecha; lo NO MEDIDO; SHA de tu commit; limpieza hecha.
