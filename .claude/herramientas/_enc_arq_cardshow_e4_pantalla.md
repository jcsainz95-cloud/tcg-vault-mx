# Encargo: `arquitecto` — seis puntos por decidir de §CARDSHOW-BOLETOS (QR de la web, pantalla de Finanzas, una diferencia entre «Ventas» y Finanzas, y lo que el servidor de E3 dejó por ratificar)

Rol `arquitecto` (sin Bash). Copia `/home/user/tcg-vault-mx/.claude/worktrees/cardshow-boletos` (rama `claude/cardshow-boletos`, cabeza `8ac1584b` o posterior). ⛔ No escribas en la copia principal `/home/user/tcg-vault-mx`. Solo tus documentos de esa copia. No commiteas: lo hago yo tras medir. En la copia trabaja a la vez un `backend`: sus archivos no son tuyos.

Cada punto: decide y déjalo ESCRITO en un documento tuyo (contrato o `docs/DECISIONES.md`), con los textos literales en español e inglés si decides un texto. Si un punto no necesita cambio, dilo en una frase en `docs/DECISIONES.md` con el porqué.

## 1. CSB38-ESCALA (dicho por `frontend`; está en `docs/STATUS.md`, sección Frontend)
La web dibuja el QR como vector (`frontend/src/app/card-show/boletos/QrCode.tsx:84`, `svg` de hasta 280 px de ancho) y comprueba que se lee rasterizándolo a 8 px por módulo (`:30`, `:41-44`), la misma escala del servidor. Medido por él con el mismo lector: a 8 px se leen 2000 de 2000; rasterizado a otras escalas quedan sin leer 8 de 2000 a ×10, 2 de 2000 a ×16 y 258 de 2000 a ×7.3 (con nivel M y margen 4 fijos: 95, 90 y 281). Con cámara o celular real: NO MEDIDO. El criterio CSB-38 (`docs/API_CONTRACT_CARDSHOW_BOLETOS.md:134`) no dice a qué escala debe leerse. ¿Qué exige el contrato?

## 2. Pantalla de Finanzas, IVA en negativo (commit `58c2b309`, `frontend/src/app/[locale]/(admin)/admin/m7/CardShowPnl.tsx:68`)
En un mes con solo devoluciones `ivaCents` llega negativo. El renglón «IVA incluido en lo cobrado» es de resta: hoy sale con la marca de resta Y la cifra con su propio signo («− IVA incluido en lo cobrado −MX$689.66»), tal como la manda el servidor. Captura: `/tmp/claude-0/s/336600705582/scratchpad/cs9-capturas/seccion-negativo-estimada-390-es.png`. ¿Así debe leerlo el dueño?

## 3. Pantalla de Finanzas, nota de alcance
`frontend` la puso al pie de la sección «Card Show» visible y NO la pinta cuando el periodo está vacío (solo sale la frase de vacío). Tu texto dice «al pie de la sección». ¿Vale?

## 4. Bloque «IVA cobrado» de la página (`M7View.tsx:443-475`)
Con E4, la cifra «IVA acumulado» (`ivaCollectedCents` de `GET /admin/finance/iva`) pasa a ser del negocio entero y la tabla de abajo («Orden · IVA · Liquidada», `byOrder`) sigue siendo solo de la tienda: la tabla ya no suma la cifra y ningún texto lo dice (textos de hoy: `admin.m7.iva.collected` «IVA acumulado», `admin.m7.iva.note` «Total de IVA en el rango seleccionado.»). La respuesta ya trae `cardShow:{ivaCollectedCents, ivaRefundedCents, ivaNetCents}` (anexo E4 §3). ¿Qué ve el dueño ahí?

## 5. «Ventas» (E3) y Finanzas (E4) restan distinto
E4 topa lo devuelto por compra a su total (anexo E4 §2, renglón `refundsCents`; CSB-59: «disputa tras devolver todo no resta más»). «Ventas» de E3 (`backend/src/modules/card-show/eventos/card-show-sales.service.ts`, `net = gross − refunded − disputed`; anexo de boletos línea 151) no topa: una compra devuelta entera y además disputada resta dos veces en «Ventas» y una en Finanzas. ¿Es a propósito? Y si el banco de verdad se lleva el dinero dos veces (devolución y disputa perdida), ¿dónde lo ve el dueño?

## 6. Los POR RATIFICAR del `backend` de E3 (`docs/STATUS.md`, sección Backend, renglón «POR RATIFICAR (E3)»)
Nueve: bitácora de los interruptores; `PUT` de temporada sin el campo conserva el valor; etiquetas y hora local del CSV; 10 por hora propios para asistentes y `other` exige nota; `kind=pass` no filtra por día ni tarifa (este ya lo escribiste en la tabla de «Asistentes»); el pase del año sale en ventas aunque el evento no lo acepte; comodines de `q` escapados; `preview-link` responde 201 y no deja bitácora; contactos listan pases en cualquier estado. Ratifica o corrige cada uno (código en `backend/src/modules/card-show/eventos/`, commits `01668de4`, `60706dd4`, `95f947c6`, `79a4d32c`, `88f458a6`, `20c5e142`). Los de E2b que el tablero aún lista ya los ratificaste (`docs/DECISIONES.md:1310-1312`): no los repitas.

## Límites
- `docs/API_CONTRACT_CARDSHOW_BOLETOS.md`: 167 líneas y 35,325 B; tope 168 líneas y 35,400 B. ⚠ NO insertes ni borres renglones antes del 164 (hay un `backend` vivo que cita §11 por número de línea): cambia DENTRO de un renglón. Si no cabe, deja la regla en `docs/DECISIONES.md` y en el anexo solo la remisión.
- `docs/API_CONTRACT_CARDSHOW_E4_FINANZAS.md`: 69 líneas y 8,244 B; tope 70 líneas y 12,000 B.
- `docs/DECISIONES.md`: 1351 líneas (tope 1500). `docs/API_CONTRACT.md` y `PROJECT.md` están al tope: no los toques.
- Archivos de más de 120 líneas: solo `Grep` y `Read` por tramos. Nunca abras enteros `frontend/messages/es.json` ni `en.json`.

## Informe (≤ 12 líneas)
Por cada punto: qué decidiste, dónde quedó (archivo y renglón) y a qué rol le toca hacer qué (`frontend`, `backend` o nadie).
