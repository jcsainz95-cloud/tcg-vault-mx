# §PATRON-COMPRA · La versión con patrón se nombra y se puede elegir (2026-12-26; `buylist`; SIN migración)
Lote propio, se publica ANTES de §MESA-VERSION (`API_CONTRACT_MESA_VERSION.md`); ninguno necesita código del otro. `BS` = `backend/src/modules/buylist/buylist.service.ts`; `M5/` = `frontend/src/app/[locale]/(admin)/admin/m5/`; líneas de `6fcbf94c`. Numeración (regla 9, criterios 17 a 19, S8) conservada de cuando vivía en §MESA-VERSION.

## Qué arregla (algo YA publicado, `3f9b8f89`). Lo que pasa HOY con un patrón (Poké Ball, Master Ball…)
- **Correo:** `BS:10458-10475` solo sabe «es de liga o no»; `findStampedProducts` trae también patrones ⇒ Poké Ball → Master Ball dice «De liga» contra «De liga» (medido 1/1, `backend`, 2026-12-26).
- **DTO (leído, NO MEDIDO):** `stamp`/`receivedStamp` son `null` en un patrón (`BS:2171`), `pattern` va sin `productId` (`BS:669-671`, `:732`, `:3314`, `:4455`), no hay `receivedPattern` y `versions[]`/`versionOptions[]` no traen `pattern` (`BS:2134-2141`).
- **Portal (leído, NO MEDIDO):** no ve el cambio de patrón (`frontend/src/lib/buylist-version.ts:25-31`).
- **Mesa (leído, NO MEDIDO):** no hay valor por defecto y sin elección completa no se aprueba (`M5/M5View.tsx:1827-1845`; `M5/ReceivedVersion.tsx:41-45`). En una línea declarada con patrón, `stampChoices` (`:24-34`) arma UNA sola opción de patrón, con `productId` indefinido: tocarla no completa la elección (`:43`). Solo se completa «Normal», que además sale marcada como declarada (`:56,143`). La mesa no puede aprobar la carta como la declarada con su patrón: manda `receivedProductId:null`.

## DINERO
- **Hoy:** ese `null` significa «llegó la normal» si la llave del patrón declarado está en lo congelado (`BS:10538-10543,10478-10481`): si la normal vale menos, **se abre al vendedor una baja que no toca**; si vale más, sube sin pedir su «sí» (`BS:10527,10566-10584`). Si la llave no está, el servidor lo lee como la declarada. Cuál ocurre: S8a. Cuántas líneas reales: NO MEDIDO.
- **Con el lote:** el cálculo NO cambia; cambia qué `productId` le llega. Rigen las reglas ya publicadas (`planReceivedVersion`, `BS:10529`, con el congelado al cotizar): la declarada ⇒ lo ofertado; una que vale menos ⇒ baja `version_mismatch` con el «sí» del vendedor; una que vale más ⇒ alza sin consentimiento, `min(oferta, mercado)` congelados; sin precio ⇒ `422 VERSION_PRICE_UNAVAILABLE`. Con `on`, además los topes de `API_CONTRACT_EVIDENCIA_L4.md`.
- Sin backfill: lo ya decidido no se recalcula; una baja viva la sigue resolviendo el vendedor. La mesa solo ofrece la declarada, lo congelado y la normal.

## Regla 9 (TODOS los modos): dos versiones distintas NUNCA llevan el mismo nombre
El «sí» del vendedor es el candado del dinero: tiene que saber qué llegó.
- **9a. Sufijo** (correo, portal, mesa): patrón ⇒ rótulo por su `code`; de liga ⇒ como hoy; normal ⇒ como hoy (correo «Inglés»; portal «Inglés · Normal» si el otro lado lleva sufijo). Un patrón nunca se llama «De liga».
- **9b. Rótulo del patrón:** correo, la tabla `MAIL_PATTERN_TEXT` (`backend/src/modules/orders/mail/order-notice.templates.ts:33-36`), compartida, sin segunda copia; pantallas, `usePatternLabel`. Código sin fila ⇒ `label` del catálogo (`CardProduct.patternLabel`); sin él, el `code`.
- **9c. Empate** (productos distintos, mismo nombre: dos ligas, o dos patrones con igual rótulo): la liga suma tipo y rótulo del catálogo; si aún empatan, cada lado con producto suma «(ref. {productId})». Sin empate no se añade nada.
- **9d. DTO (aditivo):** en la línea (vendedor y admin) `pattern` suma `productId` y aparece `receivedPattern: {productId,code,label}|null` (mismas condiciones que `receivedStamp`); en admin, `versions[]`/`versionOptions[]` suman ese `pattern`. `stamp` sigue `null` en patrón. La versión se compara por el `productId` de `stamp` o `pattern`.

## Aceptación (17 `backend`, 18 y 19 `frontend`; es/en)
17. Carta con dos patrones: declarada Poké Ball, llega Master Ball, y al revés, y patrón → normal ⇒ correo de baja, recordatorio y correo de alza nombran cada lado con su rótulo, distintos, sin «De liga». Código sin fila ⇒ `label`. Dos ligas y dos patrones de igual rótulo ⇒ distintos (9c). Rojo: decidir el nombre con un booleano.
18. Portal, mismos casos: «llegó como …; declaraste …» sale, con los nombres del 17. Rojo: comparar solo `stamp`.
19. Mesa, línea declarada Poké Ball: «declarado» marca Poké Ball; elegirla aprueba al pactado sin baja; Master Ball y Normal se eligen y se envía su `productId` (o `null`). Rojo: `pattern` sin `productId`.

## Supuestos (medir ANTES de construir; si fallan, PARAR)
- **S8a (`backend`):** DTO real de una línea declarada con patrón (`pattern`, `versions[]`, `versionOptions[]`), y qué responde y escribe `approve` con `receivedProductId:null` y con el del patrón.
- **S8b (`frontend`):** en pantalla, mesa y portal con esa línea hacen lo descrito arriba. Si ya cumplen, PARAR.

## Pruebas, compuerta, reversa, AUTO
Ningún `expect` existente cambia (leído; suites NO MEDIDAS); los dobles de `pattern` deben imitar al servidor real. Otra roja ⇒ PARAR.
`qa`: 17 a 19, 390/1280. `seguridad-lead`: pagar de más o abrir una baja indebida eligiendo versión (incluida el alza sin «sí»), y `productId` ajeno a la carta.
Reversa: revertir la PR; los campos son aditivos y las bajas ya enviadas siguen su curso. AUTO: sin job; rótulos y versiones salen del catálogo, sin tablas nuevas.
**Pregunta al dueño:** ninguna.
