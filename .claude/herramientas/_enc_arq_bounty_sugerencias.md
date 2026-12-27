# Encargo: `arquitecto`, §BOUNTY-SUGERENCIAS — que el apartado «Bounties» le sugiera al dueño qué pedir, con base en lo vendido y en los huecos (lote CHICO, turno 13)

Rol `arquitecto` (PO + arquitecto; sin Bash). Copia `/home/user/tcg-vault-mx/.claude/worktrees/bounty-sugerencias`, rama `claude/bounty-sugerencias`, cabeza = lo publicado (`10957435`). ⛔ No escribas en `/home/user/tcg-vault-mx` (copia principal) ni en otras copias. Tú no commiteas: lo hago yo tras medir y leer tu diff ENTERO.

## Pedido del dueño (2026-12-26 por la tarde de México, literal)
«Como daba de alta bounties ? Estaría bueno que en el apartado de bounty me sugieras con base a lo vendido y los huecos»

## Lo que ya existe (leído por el orquestador en lo publicado; compruébalo tú con `fichero:línea`)
- **Alta de un bounty:** desde la variante, en el binder (`/admin/m1`, «Inventario (editar)»): consola «Precios», parte «Compra», «Marcar como bounty», «Precio bounty (MXN)» y «Cantidad objetivo (opcional)» (`frontend/src/components/master-set/VariantPriceConsole.tsx:557-626`; textos en `admin.bounty.*`). La pantalla «Bounties» (`/admin/m2/bounties`, solo súper-admin; `frontend/src/app/[locale]/(admin)/admin/m2/bounties/BountiesView.tsx`, 1,044 líneas, y `BountyRowEditor.tsx`) solo lista, edita, apaga y elimina; su estado vacío dice «Se dan de alta desde la variante, en el binder.» y manda al binder.
- **Servidor de bounties:** `backend/src/modules/pricing/admin-bounties.controller.ts` (159 líneas) y `admin-bounties.service.ts` (357), `bounty-state.ts`, `bounty-progress.ts`; columnas `bountyEnabled`, `bountyPriceCents`, `bountyTargetQty`, `bountyAcquiredQty` (`backend/prisma/schema.prisma:1519-1527`). Errores que hoy ve el dueño: `BOUNTY_BELOW_RULE` («Debe ser mayor que la tarifa vigente»), `BOUNTY_PRICE_REQUIRED`, `BOUNTY_TARGET_REQUIRED`.
- **«Los huecos»** (interpretación del orquestador, NO palabra del dueño; va como pregunta con defecto): (a) el reporte «Demanda sin stock» de «Ventas» (`/admin/m9`; `GET /admin/reports/demand-gaps`; `backend/src/modules/demand/demand-gaps.service.ts`, 417 líneas; contrato `docs/API_CONTRACT_DEMANDA.md`): cartas agotadas que los clientes guardaron o buscaron, con mercado y buylist por fila y sin datos de personas; (b) los huecos del binder («Con huecos», `masterSet.filterGaps`).
- **«Lo vendido»:** el conector de lectura ya contesta `mas_vendido` y el panel «Ventas» tiene sus reportes: localiza de dónde sale cada cifra antes de proponer otra consulta.

## Decisiones del dueño que mandan (léelas en `/home/user/tcg-vault-mx/HECHOS.md`, solo lectura; no se re-preguntan)
`:28` y `:29` (el bounty nunca paga más que el mercado; sin precio de mercado paga el bounty completo; carta barata donde la tarifa paga más que el mercado: se paga el mercado), `:287` («No, no voy a pagar más de mercado») y `:341` (tope de oferta = 100 % de mercado). Precios y dinero los decide él: este lote SUGIERE; cada alta, con su precio y su objetivo, la confirma él. Nada se enciende solo.

## Qué te pido
Un anexo NUEVO `docs/API_CONTRACT_BOUNTY_SUGERENCIAS.md` (tope 100 líneas y 15,000 B) y UNA entrada en `docs/DECISIONES.md`. `PROJECT.md` tiene 15 bytes libres y `API_CONTRACT.md` 9: no los toques. Lote CHICO, una sola cosa: si lo que piensas no cabe en un lote chico, parte y di qué va primero. Decide y escribe:
1. **Qué es una sugerencia:** de qué señales sale, con qué ventana, cómo se ordena, cuántas se muestran y por qué esa carta (el dueño debe leer el motivo en llano: cuántas se vendieron, cuántas quedan, cuánta gente la buscó). Define «hueco» con precisión y qué NO se sugiere. Cada señal con el `fichero:línea` de donde se lee hoy.
2. **Qué precio y qué objetivo se proponen** y con qué regla, en centavos enteros, respetando las decisiones de arriba y que un bounty debe pagar más que la tarifa vigente. Di qué pasa con la carta que no admite un bounty válido y con la que no tiene precio de mercado.
3. **Dónde lo ve y cómo pasa de sugerencia a bounty:** cuántos toques, qué confirma y qué ve si precio, tarifa o existencia cambiaron entre que la vio y que guardó. Textos EXACTOS es/en de todo lo que se lea en pantalla, en llano (el dueño no es programador).
4. **Costo:** el catálogo es grande. Cómo se calcula sin frenar la tienda y qué se muestra si una fuente falla o viene atrasada (el reporte de demanda ya distingue `searchOff`, `sourceError` y `staleData`).
5. **Permisos, privacidad y bitácora:** quién lo ve (hoy «Bounties» es solo del súper-admin), ningún dato de clientes (solo conteos) y qué queda registrado.
6. **Criterios de aceptación** numerados, cada uno con su «Rojo:» (el cambio de código que debe tumbar su prueba); reparto por rol; «Paso 0: MEDIR antes» con cada SUPUESTO que no puedas comprobar leyendo; «NO cambia»; «Fuera»; reversa; y si hay migración (evítala; si la pides, justifícala).
7. **Preguntas al dueño** con valor por defecto (rige el defecto), en lenguaje de negocio, máximo 5. Una debe ser qué entiende él por «huecos».

## Límites
- No rediseñes los bounties, cómo pagan ni el tablero público de bounties.
- Módulo `pricing` (dinero): el lote pasa por `qa` y `seguridad-lead`.
- En fila hay ramas que tocan `pricing/*` (la publicación abierta toca `listing-price`, `price-evidence`, `price-ingest`, `pricing.service` y `sale-decision`) y un lote «demanda» del conector construido sin publicar (copia `/home/user/tcg-vault-mx/.claude/worktrees/lectura2-c`, anexo `docs/API_CONTRACT_LECTURA_2C.md`, solo lectura): di si este lote se apoya en él (entonces va después) o solo en lo publicado.
- Todo nombre de código con `fichero:línea`; todo nombre de PANTALLA tal como está en `frontend/messages/es.json` (⛔ abrirlo entero: Grep). Lo que no puedas comprobar leyendo va como SUPUESTO al Paso 0, nunca como hecho.
- ⛔ Read completo de archivos de más de 120 líneas: Grep y Read con `offset`/`limit`.

## Informe (≤ 14 líneas)
Lo decidido en cada punto 1 a 7; los SUPUESTOS; las preguntas al dueño con su defecto; si depende del lote «demanda»; qué archivos escribiste. No midas líneas ni bytes: los mido yo.
