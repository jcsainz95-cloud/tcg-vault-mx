# Encargo: «Proveedores», ronda corta tras las compuertas (PA-Q1 media + PA-S3, PA-Q2, PA-Q3, PA-Q4): ofertas en pausa y cuatro textos

Dos constructores, cada uno en lo suyo: `backend` (un campo) y `frontend` (tres pestañas y textos). DINERO (módulo de compra a tiendas aliadas): nada de esto cambia cuánto se paga. Antes de nada lee ENTERO `/home/user/tcg-vault-mx/.claude/herramientas/_reglas_constructores.md` (26 líneas): rige todo.

## Dónde
- Copia `/home/user/tcg-vault-mx/.claude/worktrees/pantallas-precios`, rama `claude/pantallas-precios` (el paquete que une folio, sugerencias de bounties y proveedores), sobre la cabeza que encuentres (`7e2fedea` o posterior). ⛔ No escribas en la copia principal `/home/user/tcg-vault-mx` ni en otra copia. El otro constructor trabaja ahí a la vez: `backend` solo toca `backend/`, `frontend` solo `frontend/`; cada quien su sección de `docs/STATUS.md` (149 líneas hoy, tope 150: SUSTITUYE dentro de tu sección, no agregues líneas). Commits con rutas explícitas (`git commit -- <rutas>`; archivo nuevo: antes `git add <ruta exacta>`); sin push.
- `backend`: carpeta `/tmp/claude-0/s/336600705582/scratchpad/be-prov3` (con `tmp` como `TMPDIR`), datos `/var/tmp/be-prov3-pg`, puertos SOLO 64000-64499.
- `frontend`: carpeta `/tmp/claude-0/s/336600705582/scratchpad/fe-prov3`, puertos SOLO 63500-63999, capturas en `/tmp/claude-0/s/336600705582/scratchpad/prov3-capturas`.

## Contrato (manda; es del arquitecto)
`docs/API_CONTRACT_PROVEEDORES_ANCLA.md` (92 líneas; léelo entero por tramos): §2 «Forma» (línea 25: campo `requestFixedPrice`), §4 la tabla de textos es/en (claves nuevas y las dos marcadas «(cambia)»), §5 criterios 15 y 16, §6 reparto. Motivos y descartes: `docs/DECISIONES.md`, sección `## §PROVEEDORES-ANCLA`, renglón «Ofertas en pausa» (solo Grep). Lo que midieron las compuertas: `docs/STATUS.md`, los dos sub-bloques «Paquete «Pantallas de precios» · trabajo C».

## `backend`
1. `requestFixedPrice: boolean` en la vista de oferta de ADMIN (`backend/src/modules/supply/supply-views.ts:92-116`): `true` si la solicitud de esa oferta tiene precio fijo. Aditivo. La vista de la TIENDA aliada no lo recibe: pruébalo (rojo si se cuela).
2. **Mide y deja con prueba lo que los textos nuevos le prometen al dueño** (si ya hay una prueba que lo fije, cítala con `fichero:línea`; si no, escríbela; si alguna promesa NO es cierta, PARA e informa, no la «arregles»):
   a. «al aceptar se paga ese [el precio fijo de la solicitud], no el de la oferta»: oferta hecha con la solicitud por porcentaje, después la solicitud pasa a precio fijo dentro del tope, se acepta ⇒ el acuerdo nace con el fijo (`supply-offer.service.ts`, `adminRespond`).
   b. «Las tiendas ya no la ven»: una solicitud fija por encima del tope no sale en la lista de la tienda aliada, con «Precios con evidencia» en «Activa» Y TAMBIÉN fuera de ella (mercado que bajó).
   c. Una sugerida sin precio comprobado no se puede publicar a mano (lo que hoy responde el servidor).
3. Suites de `supply*` completas, unitarias, `tsc` (`NODE_OPTIONS=--max-old-space-size=4096`) y lint, con `NODE_ENV=test`. `backend/prisma` NO cambia. 0 `expect` quitados; si una prueba fija las claves exactas de la oferta de admin, añade la nueva y dilo.

## `frontend`
1. Tipo del campo en `frontend/src/lib/api/suppliers.ts:93-112` (opcional: el servidor puede llegar después; **solo `=== false` apaga**, nunca `undefined`).
2. Criterio 15, «Ofertas» (`frontend/src/app/[locale]/(admin)/admin/proveedores/OffersTab.tsx:69-79`): oferta abierta sin precio de referencia y con la solicitud por porcentaje ⇒ «Aceptar» apagado, «Rechazar» encendido y el texto que toque (`offers.pausedUnchecked` o `offers.pausedNoMarket`); con precio fijo, «Aceptar» encendido y, sin precio comprobado, `offers.uncheckedNote`. Con oferta sobre el tope manda su aviso, ahora con la cifra. Avisos solo en ofertas abiertas.
3. Criterio 16: en «Solicitudes» (`RequestsTab.tsx:255-274`), una abierta sobre el tope dice `requests.priceAbove` y no «Pagamos», con el aviso nuevo; en «Sugeridas» (`SuggestionsTab.tsx:263-276`), la no publicada sin precio comprobado (salvo las cubiertas) va sin «Publicar» y con `suggest.skip.unverified`.
4. Textos es y en EXACTOS a la tabla §4 del anexo (las dos claves «(cambia)» incluidas); `offers.pausedNoMarket` es el mismo texto con «precio de mercado» / “market price”. es.json y en.json con las mismas claves.
5. Pruebas vitest con su ROJO (la pantalla de `30c70322` debe fallar cada una): botón apagado con `false`, encendido con `true` y con `undefined`; cada texto; solo en abiertas. El botón apagado debe decir por qué también a quien no ve (asociado al texto). ⛔ pruebas Playwright nuevas (evitan otro paso de censo). Los simulacros (`fixtures`/mocks) del front deben traer el campo nuevo.
6. vitest de `proveedores` y de lo que toques, `tsc`, lint. Capturas (3, a 1280 y una a 390, datos inventados) solo si `pgrep -fc 'next/dist/bin/next'` da 0 en ese momento (una sola compilación de la tienda a la vez en la máquina); si no se puede, dilo: las compuertas la verán en pantalla.

## Reglas comunes
Rojo primero. Sin `new RegExp` armado con argumentos en pruebas. 0 skip/only. Entorno propio y limpio, sin llaves de la sesión, red a proveedores vetada antes del primer arranque. Postgres (solo `backend`) con `ulimit -v 3000000`. La máquina va cargada (4 CPU; hubo un proceso muerto por memoria hoy): pocos hilos (`--maxWorkers=2`), y si un comando muere con «Killed», repítelo solo. Nada de nombres ni correos de personas reales.
El último commit de código SIN `[skip ci]`; el del tablero, con `[skip ci]`. Firma con tu modelo y la línea `Claude-Session: https://claude.ai/code/session_01S6V7FxVDCBhLduwdp4Jv4R`.

## Informe (≤ 12 líneas)
SHA en orden; k/N de cada criterio con su rojo; las tres promesas (a, b, c) con `fichero:línea` (`backend`); pruebas existentes tocadas, una por una; POR RATIFICAR; NO MEDIDO; limpieza con `ps` y `lsof` (carpeta, datos, puertos).
