# Encargo — `arquitecto` · enmienda 1 de §BOUNTY-SUGERENCIAS (turno 13)

Copia: `/home/user/tcg-vault-mx/.claude/worktrees/bounty-sugerencias` (rama `claude/bounty-sugerencias`, cabeza `6dd97bcf`).
Escribes SOLO ahí: `docs/API_CONTRACT_BOUNTY_SUGERENCIAS.md` (hoy 102 líneas, 14,590 B; tope de esta enmienda: 116 líneas y
17,200 B) y `docs/DECISIONES.md` (≈450 KB: solo `Grep` + `Edit`; a lo más 6 líneas nuevas). ⛔ No toques
`docs/API_CONTRACT.md` (25,591 de 25,600 B), `PROJECT.md`, ni nada en la copia principal `/home/user/tcg-vault-mx`.
No tienes Bash: lo que no puedas leer en el código va como SUPUESTO numerado para que lo mida el constructor.

Pedido del dueño (HECHOS:677, literal): «Estaría bueno que en el apartado de bounty me sugieras con base a lo vendido y
los huecos». Las dos señales (vendido y huecos) son suyas: no se quita ninguna sin preguntarle.

Los dos constructores terminaron. `frontend`: listo. `backend`: **NO LISTO** por A y B. Tú decides A, B y ratificas C.
No te digo la solución: dime la regla, qué ve el dueño y el criterio con su «Rojo».

## A. S4 pasó de 3 s (anexo `:93`: «si pasa de 3 s, parar y avisar»)
- Dicho por `backend` (su medición, 20 llamadas): 20,000 cartas, 200,021 referencias, 40,025 piezas, 10,003 renglones,
  3,000 deseos, 6,000 filas de búsqueda ⇒ 400 sugerencias; p50/p95 11.9/12.7 s y, repetido, 9.1/11.2 s. Sin deseos
  0.42 s. El reporte YA PUBLICADO de lista de deseos tarda solo 8.0 s y `DemandGapsService.report` 8.7 s.
- Tienda real: NO MEDIBLE (nadie lee su base). Único dato: el 22-dic el folio de pedidos iba en TCG-000046.
- Leído por mí: `backend/src/modules/pricing/bounty-suggestions.service.ts:114` llama `this.demand.report({limit:'200'})`
  en CADA petición, también en la relectura de UNA fila (`:138` filtra al final), que la pantalla hace al tocar «Crear
  bounty» y otra vez al tocar «Confirmar bounty» (`BountySuggestions.tsx:95`): cada toque del dueño paga el tiempo entero.
- Leído por mí: `:119` se queda solo con filas `kind:'card'` sin `lowSignal`, pero el `limit` de 200 cuenta TODAS las
  filas del reporte; `backend` avisa (NO MEDIDO) que las de término o Pokémon pueden quitarle lugar a las cartas.
- La pantalla ya no bloquea la lista de abajo (petición propia) y pinta un esqueleto mientras carga.
Decide: qué hace el lote con esto (la lista completa y la relectura de una fila son dos casos), qué tiempo es aceptable
y con qué datos sembrados se mide, y qué pasa con la lentitud del reporte publicado (¿hallazgo aparte, con qué gravedad?).
Si tu regla necesita tabla o columna nueva, dilo arriba y en una línea: hoy el lote no trae migración.

## B. Candado de filtros C-EQ-1 (CI roja)
- `backend/test/integration/enum-query-axes.e2e-spec.ts:2255-2260`: «ningún `@Query` fuera de las CINCO listas (si sale
  uno: su clase la decide el ARQUITECTO)». Huérfano: `GET /admin/pricing/bounty-suggestions::finish`.
- Conducta construida (anexo `:27`; `bounty-suggestions.controller.ts:19-29`): `cardId` y `finish` van en pareja; uno
  solo ⇒ `400 VALIDATION_ERROR`; `finish` fuera de enum ⇒ `400`; los dos vacíos ≡ ausentes ⇒ `200`.
- Dicho por `backend`: ninguna lista encaja sin ambigüedad (vacíos dan 200 como la clase E; uno solo da 400 como
  SELECTOR) y toda salida cambia un literal del censo: (a) fila en `REGISTRO` (`:2370` fija 139); (b) `SIN_CLASE_DECLARADA`
  (`:2392` fija tope 14); (c) cambiar la conducta de la pareja y luego (a).
- Precedente medido: `4139497a` (16-dic) registró `status` y `reason` de `GET /admin/spei-excesses` como clase E con
  `filaEn0Q:'transcrita'` citando su anexo, y movió el literal 137 → 139.
Decide la clase y escribe en el anexo la fila que `backend` transcribirá (y qué literal del censo se mueve y por qué).

## C. Por ratificar (una línea cada uno: sí, no, o la regla)
De `backend`:
1. Variante con caso de revisión de precio vigente: no se sugiere y cuenta en `noMarket` (`service.ts:286`; el cotizador
   contesta «precio pendiente»).
2. Producto aparte (`promo`, `deck_exclusive`): fuera de ventas y de existencia (`service.ts:165`, `:225`).
3. La demanda se lee sin encolar precios del día: `withoutListingPriceEnqueue` en
   `backend/src/modules/pricing/listing-price.service.ts:67` y `:1131` (toca un archivo publicado de precios de venta).
4. El candado de carta rara en compra hoy no dispara (`common/pricing-curve.ts:578-579`, modo `none`): sin prueba.
5. S1, S2, S3 y S5 del Paso 0: sin ciclo; lector `PricingService.findStampedProducts` (`pricing.service.ts:1411`);
   `RawCondition` solo tiene NM; `report` sin cambio de firma.
De `frontend`:
6. «Ver más (n)» cuenta TODAS las ocultas, no las siguientes 20 (`BountySuggestions.tsx:322`).
7. La línea de «No se sugieren» se oculta si los tres contadores son 0 (`:327`).
8. El aviso tras guardar reusa `admin.m2.bounties.saved` («Bounty guardado.» / «Bounty saved.») (`:259`).
9. El nombre accesible del botón incluye el acabado: «Crear bounty · {nombre} #{número} · {acabado}» (`:306`).
10. No se pinta la miniatura aunque el DTO trae `imageSmallUrl`.
11. La prueba «ni alta» (`BountiesView.test.tsx:954`, criterio 184(f)) sigue verde porque mide solo la LISTA; la
    pantalla ya da de alta desde el bloque. Di si esa regla vieja queda enmendada por este lote.
12. Con 20 sugerencias arriba, la lista de bounties que ya tiene el dueño queda muy abajo (hay que bajar mucho).
Mío (leído en código, no medido en pantalla):
13. Anexo `:32` («repone el precio sugerido»): si el dueño escribió SU precio y algo cambió, el campo se sustituye por el
    sugerido nuevo y el aviso solo dice «Cambió el precio o tu inventario. Revisa los datos nuevos y confirma otra
    vez.»; un segundo toque guarda el sugerido nuevo, no lo que él escribió (`BountySuggestions.tsx:168`; prueba
    `BountySuggestions.test.tsx:266-278`: escribió 95, el campo queda en 81). Caso de dinero: escribió MENOS que el
    sugerido. Di si es lo que quieres y si el texto se lo dice.

## Entrega
- El anexo enmendado (el §7 «Paso 0» pasa a hechos medidos más los supuestos nuevos; reparto backend / frontend con
  criterios y su «Rojo»; textos nuevos es/en en la tabla del §4, si los hay) y las líneas de `docs/DECISIONES.md`.
- Las 4 preguntas al dueño siguen con su defecto; si A cambia lo que él ve, añade la pregunta con su defecto.
- Informe de 12 líneas o menos: qué decidiste en A y B, qué ratificaste en C, qué le toca a cada constructor, qué
  supuestos nuevos hay que medir, y cada `fichero:línea` que cites.
