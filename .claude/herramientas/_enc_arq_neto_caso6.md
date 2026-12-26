# Encargo: `arquitecto`, §NETO-VENDEDOR — decidir UN caso que midió `backend` tras unir «No llegó» (no construyes nada)

Eres un agente nuevo: no conoces los lotes. No tienes Bash: no commiteas; el orquestador mide tamaños y commitea.

## Dónde
Copia `/home/user/tcg-vault-mx/.claude/worktrees/neto-vendedor` (rama `claude/neto-vendedor`, cabeza `b42fe910`). Tus rutas en este encargo: `docs/API_CONTRACT_NETO_VENDEDOR.md` (55 líneas, 8,653 B) y `docs/DECISIONES.md` (más de 1,300 líneas: SOLO Grep y Edit; ⛔ leerlo entero). Nada más: ni `docs/API_CONTRACT.md` (está a 9 B de su tope), ni `docs/STATUS.md`, ni código.

## Lee primero
- ENTERO `docs/API_CONTRACT_NETO_VENDEDOR.md` (§1, §4 «Límites» y §6).
- ENTERO `docs/API_CONTRACT_NO_LLEGO_APROBADA.md` (38 líneas).
- En `docs/DECISIONES.md`: las entradas `## §NETO-VENDEDOR` (línea 1275) y `## §NO-LLEGO-APROBADA` (línea 1335), con Read de offset/limit sobre ese tramo.
- `backend/src/modules/buylist/buylist-payout.ts`, líneas 232-297 (`sellerDepositOf`), y `backend/src/modules/buylist/buylist-flujo-dto.ts`, línea 33 (`isReturnedStillCounted`: qué mira).

## El caso (medido por `backend` por HTTP sobre los dos lotes ya unidos; dos cartas de 50000 y 30000, envío 18000)
Fila VIEJA a la vez `aprobada` y ya devuelta al vendedor (`pickupDoneAt` puesto):
- La mesa da 62000 y avisa «No transfieras: hay una carta que ya se devolvió al vendedor.», con el botón «Quitar de la cuenta».
- `pay-spei` da `409 PICKUP_ALREADY_DONE` y no sella nada.
- El VENDEDOR lee en su página `deposit` = `{ state: 'current', grossCents: 80000, shippingFeeCents: 18000, netCents: 62000, pendingRevision: false }`, con líneas 50000 y 30000.

O sea: su página le anuncia un depósito de MX$620.00 que incluye una carta que ya tiene de vuelta y que la tienda no va a pagar así.

## Lo que se sabe y lo que no
- Con «No llegó» publicado ya no se puede aprobar una carta devuelta (`409`): ese estado solo existe en filas anteriores.
- Cuántas hay en producción NO SE PUEDE MEDIR (nadie tiene lectura de la base). No lo des por cero.
- El dueño sí lo puede ver: en «Solicitudes de venta», la solicitud afectada enseña el aviso «No transfieras: hay una carta que ya se devolvió al vendedor.».

## Qué decides (UNA cosa) y dónde lo escribes
Qué debe leer el vendedor en ese estado. Opciones que veo; elige una o propón otra más chica:
- (a) Límite declarado, sin cambio de código: di por qué es aceptable que lea de más y qué lo corrige.
- (b) La línea devuelta no suma en `deposit`: escribe el criterio NV-11 con sus cifras y su rojo.
- (c) `deposit: null` mientras una línea devuelta siga contando: ídem.

Prefiere lo que no deje al vendedor leyendo una cifra que no se le va a depositar y lo que menos código toque en un módulo de dinero. Regla del proyecto: PROJECT.md > contrato > código.

Escribe:
- En el anexo, UNA línea: en §4 «Límites» si eliges (a); un NV-11 al final de §6 si eliges (b) o (c). El anexo no debe pasar de 9,200 B.
- En `docs/DECISIONES.md`, UNA viñeta al final de la entrada `## §NETO-VENDEDOR`: lo elegido, lo descartado y por qué.

## Informe (≤8 líneas)
Qué elegiste y por qué; el texto literal que añadiste (archivo y línea); si hace falta código, de qué rol y con qué criterio; qué supuesto queda sin poder medirse. Última línea: `VEREDICTO: SIN CÓDIGO` o `VEREDICTO: PIDE CÓDIGO A backend`.
