# Encargo: `arquitecto`, §CARDSHOW-BOLETOS — ratificar los textos de E3 («ver ventas») y tres observaciones

Copia: `/home/user/tcg-vault-mx/.claude/worktrees/cardshow-boletos` (rama `claude/cardshow-boletos`, cabeza local `405bacfd`). Hay un `backend` vivo en esa copia con archivos suyos sin commitear en `backend/test/`: no los toques. Escribes SOLO `docs/API_CONTRACT_CARDSHOW_BOLETOS.md` y `docs/DECISIONES.md` de esa copia; yo mido y commiteo. No escribas en la copia principal.

## Qué hay
El `frontend` construyó E3 contra tu §11 (commits `0c42aa8b`, `67da8776`, `df3048bd`, `78a99940`, `a56c62ba`, `3bd024d7`, `405bacfd`; los leí enteros) y dejó sus textos POR RATIFICAR. Están en `frontend/messages/es.json` y `en.json` de esa copia, bajo `admin.csx.sale.switch.*`, `admin.csx.sale.preview.*`, `admin.csx.sales.*`, `admin.csx.att.*`, `admin.csx.ct.passes` y `admin.csx.ct.passPurchase` (⛔ no abras esos archivos enteros: `Grep` por clave o por el texto). Los dos de la liga de prueba (`previewOk`, `previewBad` en `frontend/src/content/card-show-buy.ts`) ya son literales de tu línea 154.

## Qué decides (no te dicto la solución)
1. Ratifica o corrige cada texto. Quien los lee es el dueño: no es programador ni contador. Es y en parejos, sin jerga. Lo que se queda igual se ratifica con UNA entrada en `docs/DECISIONES.md` que nombre los grupos de claves; en el anexo va solo lo que cambie o lo que sea regla.
2. Tres cosas que vi al leer el diff:
   a) «Ventas» › tabla «Por día» › columna «Quedan»: cuando el día no tiene cupo (`capacity` nulo) dice «Sin cupo» (`admin.csx.sales.noCapacity`; en inglés «No limit»). En español, «Quedan: Sin cupo» se puede leer como «ya no hay lugar».
   b) El aviso «Comisión incompleta: faltan {n} compras» (literal de tu línea 151) con n = 1 sale «faltan 1 compras».
   c) Ficha de contacto (observación del propio `frontend`): quien solo tiene Pase anual ve «Sin eventos todavía.» (`admin.csx.ct.noEvents`) y, debajo, sus pases.
3. Si al leerlos ves un texto que prometa algo que el servidor de tu §11 no hace (por ejemplo, lo que dicen los dos diálogos de confirmar al prender y al apagar la venta, o «queda registrado» en la descarga), dilo.

## Límites
- El anexo mide 165 líneas y 34,798 B; tope nuevo: 168 líneas y 35,400 B. No muevas de sitio las líneas existentes (los encargos las citan por número): edita en su línea o añade al final. No pierdas contenido al comprimir.
- No toques `PROJECT.md` ni `docs/API_CONTRACT.md`.

## Informe (≤ 8 líneas)
Qué ratificaste tal cual (por grupo de claves); qué cambiaste (clave, antes → después, es y en); `fichero:línea` de lo escrito; qué debe cambiar el `frontend`; y lo NO COMPROBADO.
