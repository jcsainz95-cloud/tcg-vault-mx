# Encargo: `arquitecto`, §PROVEEDORES-ANCLA — lo que «Ofertas» enseña contra lo que «Aceptar» paga (PA-S4 y PA-T1)

Copia: `/home/user/tcg-vault-mx/.claude/worktrees/pantallas-precios` (rama `claude/pantallas-precios`, código `71c5c9d0`). No escribas en la copia principal. Escribes SOLO `docs/API_CONTRACT_PROVEEDORES_ANCLA.md` y `docs/DECISIONES.md` de esa copia; yo mido y commiteo.

## Qué halló seguridad (ronda 2, sobre `71c5c9d0`; los dos BAJOS; están en `docs/STATUS.md` de esa copia)
- **PA-S4:** en «Proveedores» › «Ofertas» la fila enseña el precio y el total de la OFERTA (`frontend/src/app/[locale]/(admin)/admin/proveedores/OffersTab.tsx:75-76`), pero «Aceptar» paga el precio VIGENTE de la solicitud (`backend/src/modules/supply/supply-offer.service.ts:161-164` y `:170`: `unit = effectiveUnitCents(req, price.ref)`, y la oferta aceptada se guarda con `unitCents: unit`). Medido por ella, 1 de 1 en cada sentido: se ve MX$103.00 y el acuerdo nace a MX$741.60; y al revés, nace a MX$5.00, menos de lo ofertado. La pantalla no lo dice antes de aceptar.
- **PA-T1:** con una oferta bajo el tope y el precio vigente de la solicitud SOBRE el tope, «Aceptar» sale encendido y el servidor contesta 422 (1 de 1). La pantalla decide con `o.aboveCap`, que sale del precio de la oferta (`OffersTab.tsx:61-65`), y el servidor decide con el de la solicitud.

Misma raíz: la pantalla juzga por el precio de la oferta y el servidor por el de la solicitud.

## Del dueño (ya decidido; no se re-pregunta)
`/home/user/tcg-vault-mx/HECHOS.md:287` («No, no voy a pagar más de mercado») y `:341` («Tope de oferta = 100 % de mercado»). El dueño no es programador: al tocar «Aceptar» tiene que estar viendo lo que va a pagar.

## Qué decides (no te dicto la solución)
1. Qué debe enseñar la fila de una oferta ABIERTA y cuándo se enciende «Aceptar», para que el dueño vea ANTES de aceptar el precio por pieza y el total que de verdad se van a pagar, y para que un botón encendido nunca acabe en 422 por el tope.
2. Si para eso el servidor debe mandar algo más en la oferta del panel, dilo con nombre y forma (hoy manda, entre otros, `unitCents`, `totalCents`, `aboveCap`, `capCents`, `marketCents`, `priceBasis`, `pctOfMarketBps` y `requestFixedPrice`; `backend/src/modules/supply/supply-views.ts:111`). Respeta lo que ya fijaste: ningún campo interno llega a las rutas de TIENDA del proveedor (seguridad midió 0 de 11).
3. Si el caso «se acepta por MENOS de lo que el proveedor ofertó» es correcto tal cual (regla de hoy: «el precio vigente de la solicitud manda») o pide regla nueva. Si tu decisión cambia dinero, dilo con su porqué; si necesita palabra del dueño, déjala como pregunta con valor por defecto para el cuerpo de la publicación, sin frenar lo demás.
4. Textos literales en es y en (cortos, de negocio, sin jerga) y criterios con su «Rojo:» (los siguientes al 16).

## Límites
- El anexo mide hoy 92 líneas y 13,902 B; tope nuevo: 98 líneas y 14,800 B. No muevas de sitio las líneas existentes (los tableros las citan por número): edita en su línea y añade al final.
- No toques `PROJECT.md` ni `docs/API_CONTRACT.md` (están al tope).

## Informe (≤ 10 líneas)
Qué decidiste; `fichero:línea` de cada cosa escrita; qué cambia `frontend` y qué cambia `backend` (en palabras, no en código); si queda pregunta para el dueño (con su valor por defecto); y lo que NO pudiste comprobar por lectura.
