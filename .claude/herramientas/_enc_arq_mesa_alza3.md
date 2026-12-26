# Encargo: `arquitecto`, §MESA-ALZA — ratificar o corregir lo que servidor y pantalla dejaron a tu criterio (módulo `buylist`: DINERO)

Rol `arquitecto` (sin Bash). Escribes SOLO `docs/API_CONTRACT_MESA_ALZA.md` (hoy 108 líneas / 20,341 B; que no crezca más de ~1.5 KB; conserva sus 13 encabezados) y, solo si decides algo nuevo, una viñeta en `docs/DECISIONES.md` (Grep + Edit; nunca lo abras entero).

## Dónde
Copia `/home/user/tcg-vault-mx/.claude/worktrees/mesa-alza`, rama `claude/mesa-alza`, cabeza `a689429b` (servidor y pantalla construidos sobre tu contrato; aún SIN compuertas). Rutas ABSOLUTAS; no escribas en `/home/user/tcg-vault-mx` (copia principal). Yo mido tamaños, leo tu diff y commiteo.

## Qué te pido
Por cada punto: **RATIFICAS** (si conviene que quede escrito, una frase en el contrato donde toque) o **CORRIGES** (escribes la regla en el contrato; el arreglo lo construye después el rol dueño, no tú). No diseñes más de lo que se pregunta ni añadas alcance (un lote, una cosa). Si al leer ves un caso que pague de más o una carta sin salida, dilo PRIMERO en tu informe.

### Servidor (`backend/src/modules/buylist/buylist.service.ts`, abreviado `BS`)
- **B1.** Las líneas no compradas (`offerDecision === 'skip'`) quedan FUERA del bruto de la regla 2 (`BS:7716`, y `BS:7686` al recibir). Razón dada: nunca se pagan (`ITEM_NOT_OFFERED`).
- **B2.** La comprobación de la regla 11 (`BS:9297`) va ANTES de las de versión recibida: con vista vieja de la baja Y un problema de versión, sale primero `409 CONCURRENT_UPDATE`. Tu regla 10 dice «comprobaciones de hoy» y luego ese `409`.
- **B3.** Criterio 16(b): con `P` 2000 no se puede llegar a 5000 (lo impide el tope ×2 por línea que ya existía); la prueba usa 4000 (`backend/test/integration/mesa-alza.e2e-spec.ts:239-248`). Corrige la cifra del contrato si procede.
- **B4.** Con oferta, mandar `approvedPriceCents` en `approve` ya era `422` antes del lote: la excepción «monto tecleado» de la regla 6 solo existe sin oferta.
- **B5.** Los frenos dependen de que el llamador pase quién atiende: `ctx?: DecisionContext` es OPCIONAL (`BS:9201`) y sin él no se mira tope ni confirmación (`BS:9583`). Hoy el único llamador es el controlador y siempre lo pasa (comprobado por mí: `admin-buylist.controller.ts:578`, `:677`, `:721`). ¿Lo dejas opcional o exiges que sea obligatorio?
- **B6.** Regla 4, leída al pie de la letra: un operador que REPITE un `receive` con versiones en alza sobre su tope recibe `403` aunque la recepción ya estuviera escrita (p. ej. la hizo antes el súper-admin) (`BS:8237`, `BS:8270`). ¿Es lo que quieres?

### Pantalla (`frontend/src/app/[locale]/(admin)/admin/m5/`)
- **F1.** Sin barra (`recibida`) el neto va dentro del aviso con la MISMA frase de «Línea bajo la barra» (`price-increase.tsx`, `PriceRiseNotice`; `M5View.tsx:2002`). Tu contrato (:32) no daba texto para ese caso.
- **F2.** `errors.cardChanged` quedó en `admin.m5.flow.f2.revise.errors`, junto a `manualNotApplicable` y `notCheaper`.
- **F3.** Tras el `403` de un «Aprobar», el botón de aprobar de ESA fila queda apagado hasta que la persona cambia la elección o la lista se recarga (`M5View.tsx:1949`). Tu contrato (:34) decía «sin botón de confirmar».
- **F4.** Una versión YA escrita y distinta de la declarada conserva el rótulo «Aprobar al pactado» hasta que llega el `409` (el rótulo nuevo sale de la elección hecha en la sesión, `M5View.tsx:1951`). Tu contrato (:35) dice «solo llega por API»: comprueba si sigue siendo cierto (la pantalla no manda `items` al recibir, pero «Bajar precio» y la propia decisión escriben la versión recibida) y di si basta el `409` o el rótulo debe seguir a lo escrito.
- **F5.** `409 CONCURRENT_UPDATE`: el aviso `errors.cardChanged` va en la fila (`M5View.tsx:605`, `:1995`). Si tras recargar la solicitud ya no está en la pestaña abierta (otra persona la movió), la fila desaparece y quien atiende no ve ningún aviso. Antes del lote ese `409` no recargaba y dejaba el aviso general de la solicitud. ¿Qué debe ver?

## Cuidados
- No inventes nombres: lo que cites, con `fichero:línea` de esta copia (Grep + Read con `offset`/`limit`; no abras enteros `buylist.service.ts`, `M5View.tsx`, `es.json`, `en.json`).
- No cambies las reglas de dinero 1 a 12 salvo para cerrar un caso que pague de más; si lo haces, dilo arriba del informe.

## Informe (≤ 12 líneas)
Por punto: RATIFICADO o CORREGIDO (qué regla nueva y para qué rol es el arreglo); líneas del contrato tocadas; cualquier caso de dinero o de carta sin salida; lo que NO pudiste comprobar.
