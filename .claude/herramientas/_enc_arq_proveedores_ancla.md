# Encargo: `arquitecto`, §PROVEEDORES-ANCLA — «Proveedores» cuando «Precios con evidencia» está en «Activa» (lote CHICO, turno 11; fila EVIDENCIA-PROVEEDORES-SIN-ANCLA = hallazgo CA-S1)

Rol `arquitecto` (PO + arquitecto; sin Bash). Copia `/home/user/tcg-vault-mx/.claude/worktrees/proveedores-ancla`, rama `claude/proveedores-ancla`, cabeza = lo publicado (`79358b57`). ⛔ No escribas en `/home/user/tcg-vault-mx` (copia principal) ni en otras copias. Tú no commiteas: lo hago yo tras medir y leer tu diff ENTERO.

## El hallazgo (seguridad, 26-dic; MEDIO; anterior a los paneles; es condición para pasar «Precios con evidencia» a «Activa»; fecha 2027-01-15)
La pantalla «Proveedores» (`/admin/proveedores`: compra a tiendas aliadas) calcula todo sobre el mercado SIN comprobar, también con «Precios con evidencia» en «Activa»: el precio que propone a las tiendas, las sugerencias automáticas, las ofertas y el tope. Dicho por seguridad con datos de prueba, 2 de 2: con el modo `on`, `market-check` y `POST /admin/supply-requests` al 70 % dan 51900 (mercado crudo 74160) para una carta con precio comprobado 14832 (al cliente que vende esa carta se le cotiza 6112), y lo mismo para una carta sin precio comprobado. Con el modo apagado o vigilando es el comportamiento de siempre. Es dinero que la tienda paga.

## Lo que ya existe (leído por el orquestador en lo publicado; compruébalo tú con `fichero:línea`)
- `backend/src/modules/supply/supply-pricing.service.ts` (43 líneas): `marketCents` (`:17-23`) y `marketCentsBatch` (`:26-35`) leen `pricing.getReference` / `getReferencesBatch` sin ancla; `assertWithinCap` (`:38-42`) topa contra ese mismo número y, sin mercado, no topa.
- Lo usan `supply-request.service.ts` (`:33, :45, :58, :78, :96, :132, :160`), `supply-offer.service.ts` (`:132, :156, :161, :197, :207`) y `supply-suggest.service.ts` (`:73, :91, :156, :448`; interruptor `autoPublish`, apagado por defecto: `:52`, `:266`).
- Cómo lo resolvió ya la compra a clientes: `evidenceBuyRef` (`backend/src/modules/buylist/buylist.service.ts:1078`; usada en `:1682`, `:1694`, `:1844`) y el lector `PriceEvidenceService.readerForCards` (`backend/src/modules/pricing/price-evidence.service.ts:1075`); reglas en `docs/API_CONTRACT_EVIDENCIA_L4.md` y `docs/API_CONTRACT_EVIDENCIA_L6.md`.
- Contrato de proveedores: `docs/API_CONTRACT_PROVEEDORES.md` (89 líneas). Texto que hoy lee el dueño en la pantalla (`frontend/messages/es.json:2256`): «…Nunca se paga más del precio de mercado del día.»
- En fila y SIN publicar: los paneles (§CONSOLAS-ANCLA, turno 8; copia `/home/user/tcg-vault-mx/.claude/worktrees/consolas-ancla`, anexo `docs/API_CONTRACT_CONSOLAS_ANCLA.md`, 134 líneas; solo lectura). Di si este lote se apoya en algo de ese (entonces se construye encima) o solo en lo publicado.

## Decisiones del dueño que mandan (`/home/user/tcg-vault-mx/HECHOS.md`, solo lectura; no se re-preguntan)
`:285` (la solicitud se lanza con un % del mercado y se negocia; se paga al revisar la carta), `:287` («No, no voy a pagar más de mercado»; solicitudes automáticas con interruptor, apagado al arrancar; 70 % por defecto; tope duro del 100 %, ni con contraoferta ni a mano) y `:341` (tope de oferta = 100 % de mercado; la oferta aceptada se paga al aprobar la revisión). Más las de «Precios con evidencia» que ya rigen la compra a clientes (búscalas con Grep «evidencia»). Lo que el dueño NO ha dicho es qué cuenta como «mercado» para proveedores cuando existe un precio comprobado distinto: va como pregunta con defecto, no como hecho.

## Qué te pido
Un anexo NUEVO `docs/API_CONTRACT_PROVEEDORES_ANCLA.md` (tope 80 líneas y 13,000 B) y UNA entrada en `docs/DECISIONES.md`. `PROJECT.md` y `API_CONTRACT.md` no tienen espacio: no los toques. Lote CHICO, una sola cosa. Decide y escribe:
1. **Con el modo en «Activa»:** qué número se propone y contra qué se topa en CADA superficie (consulta de mercado, alta y edición de una solicitud, oferta y contraoferta, aceptación, sugerencias automáticas y su publicación sola), cuando el precio comprobado es MENOR que el crudo, cuando NO existe y cuando la carta está en pausa o retenida. En «Apagada» y «Vigilando»: idéntico a hoy.
2. **Lo que ya está en curso cuando el número cambia:** solicitudes abiertas, ofertas hechas y acuerdos aceptados sin pagar (se pagan al aprobar la revisión). Qué se respeta, qué se vuelve a topar y qué ve el dueño.
3. **Sellado y gradeadas**, si la pantalla los admite: qué regla les aplica y por qué.
4. **Textos EXACTOS es/en** de todo lo que cambie en pantalla (el dueño no es programador; ningún texto puede decir «mercado» si el número que se usa es otro). Si la pantalla no cambia, dilo y di por qué no hace falta.
5. **Criterios de aceptación** numerados, cada uno con su «Rojo:» (el cambio de código que debe tumbar su prueba); reparto por rol; «Paso 0: MEDIR antes» con cada SUPUESTO que no puedas comprobar leyendo; «NO cambia»; «Fuera»; reversa; y si hay migración (evítala; si la pides, justifícala).
6. **Preguntas al dueño** con valor por defecto (rige el defecto), en lenguaje de negocio, máximo 4.

## Límites
- No rediseñes el portal de proveedores ni «Precios con evidencia»: solo qué número usa «Proveedores» y contra qué topa.
- Módulos de dinero: el lote pasa por `qa` y `seguridad-lead`.
- Todo nombre de código con `fichero:línea`; todo nombre de PANTALLA tal como está en `frontend/messages/es.json` (⛔ abrirlo entero: Grep). Lo que no puedas comprobar leyendo va como SUPUESTO al Paso 0, nunca como hecho.
- ⛔ Read completo de archivos de más de 120 líneas: Grep y Read con `offset`/`limit`.
- El repositorio es público: ningún nombre de tienda, de persona ni monto real.

## Informe (≤ 14 líneas)
Lo decidido en cada punto 1 a 6; los SUPUESTOS; las preguntas al dueño con su defecto; si depende de los paneles (turno 8); qué archivos escribiste. No midas líneas ni bytes: los mido yo.
