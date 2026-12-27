# Encargo: `frontend`, §PROVEEDORES-ANCLA §8 — «Aceptar» paga lo que se ve (PA-S4, PA-T1, PA-Q5, PA-Q6)

Copia: `/home/user/tcg-vault-mx/.claude/worktrees/pantallas-precios` (rama `claude/pantallas-precios`, sobre la cabeza que encuentres). ⛔ La copia principal no es tuya: todo `git` con `git -C <copia>`. No haces `push`.
En esa copia hay un `backend` vivo construyendo el lado servidor de §8 (en `backend/`): sus archivos, commiteados o no, no son tuyos. Antes de CADA commit mira `git log -3` y `git status`; commitea solo tus rutas.
Reglas duras: `/home/user/tcg-vault-mx/.claude/herramientas/_reglas_constructores.md` (léelas ENTERAS). Carpeta `/tmp/claude-0/s/336600705582/scratchpad/fe-pp2` (con `TMPDIR` dentro); puertos SOLO 63000-63499; sin Postgres ni API.

## Contrato (manda; es del arquitecto)
`docs/API_CONTRACT_PROVEEDORES_ANCLA.md` de esa copia: §8 (líneas 93-100), criterios 17 y 18, los dos avisos de tope de «Solicitudes» (líneas 45-46, ganaron una frase) y el reparto (línea 84). `docs/DECISIONES.md`, renglón de ««Aceptar» paga lo que se ve» (solo `Grep`). Léelos enteros.

## Qué pasa hoy (medido por seguridad y calidad en pila real)
En «Proveedores» › «Ofertas» la fila enseña el precio de la OFERTA (`OffersTab.tsx:75-76`) y «Aceptar» (`:93`, apagado solo por `aboveCap` o pausa) paga el precio vigente de la SOLICITUD: se ve MX$103.00 y el acuerdo nace a MX$741.60, o a MX$5.00; y hay «Aceptar» encendido que acaba en error por el tope.

## Qué construyes (solo `frontend/`)
1. `frontend/src/lib/api/suppliers.ts`: `SupplyOfferAdmin` gana `payUnitCents`, `payTotalCents` y `acceptBlock` (los tres pueden no venir de un servidor viejo: trátalos como nulos); aceptar manda `expectedUnitCents` = el `payUnitCents` que la fila enseña.
2. `OffersTab.tsx`: «Aceptar» encendido SOLO con `payTotalCents`, sin `acceptBlock` y sin `aboveCap`; su texto es `offers.acceptFor`. Si lo que se paga difiere de lo ofertado: `offers.payDiffers` y no se pinta el total ofertado. Bloqueo `ABOVE_*` sin `aboveCap`: `offers.requestAboveCap`. Tras `409 SUPPLY_PRICE_CHANGED`: su texto y la lista se recarga. Las pausas del criterio 15 siguen igual.
3. Textos es/en EXACTOS del anexo (§8 y líneas 45-46). ⛔ No abras enteros `frontend/messages/es.json` ni `en.json`: `Grep` por clave y `Edit`.
4. Servidor viejo (sin los campos nuevos) ⇒ «Aceptar» apagado y la pantalla no se rompe: prueba que lo fije.
5. Datos simulados (`mockOffers` y lo que use el modo simulado): que traigan los campos nuevos con sentido, para que el modo simulado y su Playwright sigan diciendo algo.
6. Criterios 17 y 18 en vitest, ROJO primero. Los criterios 13 a 16 siguen verdes; lista cada `expect` que cambies con `fichero:línea`, antes y después.

## Playwright y fotos
- `frontend/e2e/proveedores-ancla.spec.ts` (simulado) corre en la CI: córrelo y ajusta SOLO lo que el contrato cambia (lista cada cambio). ⛔ Ninguna prueba nueva con `mockOnly` (el censo es de `devops`; si crees que hace falta una, dilo).
- UNA compilación (`next build` con `NEXT_PUBLIC_USE_MOCKS=true`), y solo cuando `pgrep -fc 'next/dist/bin/next'` dé 0 y la carga de 1 minuto (`uptime`) esté por debajo de 6; si no, espera.
- Fotos (deviceScaleFactor 2) de «Ofertas» en español a 390 y 1280 de ancho, en `/tmp/claude-0/s/336600705582/scratchpad/prov-capturas` (esa carpeta NO se borra): oferta que se paga igual, oferta que se paga distinto (con su aviso), bloqueada porque la solicitud está arriba del tope, y en pausa.

## Cierre
- ⛔ `skip`/`only`; ⛔ `new RegExp(` armado con argumentos. es y en con las mismas claves. vitest de lo tocado y de `admin/proveedores` (k/N), `tsc --noEmit`, lint.
- Tu sección de `docs/STATUS.md` en commit propio con `[skip ci]` SUSTITUYENDO (150 de 150: no añadas líneas); tu último commit, de código y sin `[skip ci]`.
- Limpieza: procesos por PID y `fe-pp2` borrada; comprobado con `ls`, `ps` y `lsof`.

## Informe (≤ 12 líneas)
LISTO / NO LISTO; commits; 1 a 6 con su rojo y k/N; Playwright k/N y cambios; fotos (rutas); pruebas existentes cambiadas; lo que supusiste del servidor (forma de los campos y del error); POR RATIFICAR; NO MEDIDO; limpieza.
