# Encargo: `arquitecto`, §MESA-ALZA-TOTAL — cuarta pasada, CORTA: lo que el servidor ya construido dejó «por ratificar» y un caso de dinero sin criterio

Rol `arquitecto` (sin Bash). Copia `/home/user/tcg-vault-mx/.claude/worktrees/mesa-alza-total`, rama `claude/mesa-alza-total`, cabeza `57e4b5ea` (el servidor, criterios 1 a 12, ya está construido ahí; la pantalla aún no). ⛔ No escribas en `/home/user/tcg-vault-mx` (copia principal).
Escribes SOLO `docs/API_CONTRACT_MESA_ALZA_TOTAL.md` (hoy 106 líneas, 16,383 B; **tope nuevo: 112 líneas y 17,400 B**) y, si cambia una decisión, su entrada `§MESA-ALZA-TOTAL` de `docs/DECISIONES.md` (Grep + Edit; nunca entero). Lee el contrato ENTERO antes de tocarlo. No reabras lo ya decidido ni añadas alcance: cada punto se RATIFICA (se escribe tal como quedó), se CORRIGE (dices qué debe cambiar el `backend`) o queda como LÍMITE escrito con fecha.

## Material (léelo tú; no es un resumen mío)
- El cambio del servidor, entero: `/tmp/claude-0/s/336600705582/scratchpad/_be_total_src.diff` (913 líneas) y las pruebas previas que tocó: `/tmp/claude-0/s/336600705582/scratchpad/_be_total_tests.diff` (135 líneas). Las pruebas nuevas: `backend/test/integration/mesa-alza-total.e2e-spec.ts` (538 líneas; Grep).
- Código en la copia: `backend/src/modules/buylist/buylist-ine.ts`, `buylist-ine-mail.templates.ts`, `buylist.service.ts` (`assertRaiseBrakes`, `afterRaiseHeld`, `requestIne`, `adminOffer`, `adminOfferAuthorize`), `backend/src/jobs/buylist-sweep.service.ts` (`abandonUnreturned`, `retryIneMails`), `backend/src/modules/users/pendings.service.ts`.

## Ya comprobado por el orquestador (no lo repitas)
El orden de frenos, los `details` de los tres errores, la bitácora, el DTO, la campana y «pedir la INE» coinciden con el contrato (leído el diff entero). `backend/prisma` idéntico a lo publicado. `folio` del correo = id de la solicitud, como en los demás correos de compra.

## Puntos (los seis primeros los dejó escritos el `backend`; el séptimo es mío)
**R1 — S4 (línea 67).** Dicho por él: ninguna alza previa por HTTP cambia de respuesta (0 de 699), pero el contrato lo obligó a tocar pruebas previas que no son «siembra o ese código»: `mesa-alza.e2e-spec.ts:154` (suma `ineMissing:null, overRequestCap:null`), `:315`, `:325`, `:334` (suma `requestCapCents` y `overRequestCap` a la bitácora); `helpers/mesa-alza-kit.ts` (`photo()` deja de contar `buylist.raise.held`); `avisos.pendings.spec.ts:73` (`ineProvided:false` ya no está; se exige el filtro por las dos llaves); `buylist.m5a-offer-aml.spec.ts:416` (la siembra pasa de sin expediente a con llaves); `buylist-sweep.closedat.spec.ts` (el doble suma `auditLog`); `mail.privacy-footer.spec.ts` (suma el correo nuevo). ¿Esa es la lista cerrada?
**R2 — `overRequestCap` con monto tecleado.** Al súper-admin que teclea el monto (no confirmable) y pasa del tope por solicitud, el `409` con `ineMissing` le sale con `overRequestCap: null` (ahí no se le pide la segunda cifra). La línea 41 no define ese caso.
**R3 — El correo.** El contrato da asunto y cuerpo. Él añadió título «Necesitamos tu identificación» / «We need your ID», antetítulo «TU IDENTIDAD» / «YOUR IDENTITY» y botón «SUBIR MI IDENTIFICACIÓN» / «UPLOAD MY ID».
**R4 — La marca que no se pudo escribir.** Si falla escribir `buylist.raise.held` tras el rollback, solo queda en el registro del servidor y el freno responde igual (y, si tocaba, se pide la INE). Esa solicitud quedaría sin la protección de la regla 6.
**R5 — El correo que nunca se intentó.** El reintento parte de `buylist.ine.mail_failed` (como `retryPersonaMails`). Un corte del proceso entre escribir `buylist.ine.requested` y enviar o anotar el correo no deja ni `mail_sent` ni `mail_failed`: nadie reintenta; queda la campana.
**R6 — Oferta bajo el umbral con `ineRequired` ya encendida.** Ahora da `422` si no hay INE válida (regla 3 y criterio 4). Antes salía (lo decía la prueba de `m5a:416`). Para poder decírselo al dueño en llano: ¿qué solicitudes VIVAS pueden tener hoy `ineRequired` encendida y no tener INE válida? Léelo en el código (alta, retención, «en persona», rechazo de INE) y escríbelo; lo que no se pueda saber leyendo, como NO COMPROBADO.
**R7 — Caso de dinero sin criterio.** Hoy la regla 6 nunca abandona lo que ya está listo para pagarse (`payableUnpaidWhere()`, §AJUSTE-LEGADO regla 7). El lote cambió la forma de ese predicado cuando hay marcas en la base (`abandonUnreturned`: la exclusión pasa a ser una lista de dos). Ninguna prueba mide «hay marcas en la base, de esta u otra solicitud, y una solicitud lista para pagarse y sin pagar, recibida hace 31 días ⇒ NO se abandona». El criterio 11 no lo nombra.

## Límites
- HECHOS:408 (dueño: «Lo de la INE ya funciono no le movamos mas») sigue vigente. Textos al vendedor: sin cifras ni topes.
- Cada cosa que cambie lleva su criterio y su «rojo» (o amplía uno existente), y es/en. Si algo necesita permiso del dueño, va como pregunta con su defecto (hoy hay 5).
- No toques los criterios 13 y 14 ni S6 (pantalla, aún sin construir) salvo que un punto lo exija; dilo.

## Informe (≤ 8 líneas)
Por cada punto R1 a R7: RATIFICADO / CORREGIDO (qué cambia el `backend`) / LÍMITE (con fecha); líneas y bytes finales (cuenta con Grep); lo NO comprobado.
