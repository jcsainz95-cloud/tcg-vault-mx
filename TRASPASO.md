# TRASPASO — estado para la sesión siguiente (2026-12-22)

> Lo mantiene el orquestador. Todo se comprueba con `git`. Versiones anteriores: `git show <sha>:TRASPASO.md`.

Eres el **orquestador** de TCG HUNT. Manual: `CLAUDE.md`. Al arrancar: `git status`, `git log --oneline -5`,
`HECHOS.md` (las últimas ~14 filas son del 2026-12-20 y 21) e índice de `PENDIENTES.md`. Rama de trabajo:
`claude/exciting-mayer-kcarzm` (**ojo**: una sesión nueva arranca desde `production` y ve un TRASPASO viejo; hay
que traer esta rama).

## 1 · Abierto ahora
- **RAMAS (dueño 2026-12-22 15:03 UTC, HECHOS:608): la PR 208 NO se toca (rama `claude/exciting-mayer-kcarzm`, cabeza `818c254f`, verde 103/103 a las
  10:51 UTC, espera su botón). Se trabaja en ramas APARTE y apiladas, una por lote: `claude/contacto-lote1` (desde `818c254f`) = §CONTACTO lote 1;
  la siguiente nace de la cabeza final de la anterior. Cada PR a `production` se abre cuando la anterior ya se fusionó (así enseña solo su lote).
  Publicar, interruptores, precios y dinero: del dueño.** Máximo dos agentes pesados a la vez (4 CPU, 15 GB).
- **§BOVEDA-DIRECCION: PR 208 VERDE (103/103 sobre `818c254f`, 10:51 UTC); ESPERA EL BOTÓN DEL DUEÑO (HECHOS:597 y 605-607).** Comprar a bóveda exigirá una dirección
  completa guardada: `docs/API_CONTRACT_BOVEDA_DIRECCION.md` (BD-1..10; `POST /checkout/session` ⇒ 422
  `ADDRESS_REQUIRED`, sin migración; back y front en la misma publicación). Construido sobre `4ccc28e2`: **`backend` `94413dc1`** (25 archivos;
  unitaria 11995/11995, `boveda-direccion.e2e-spec.ts` 22/22; integración completa NO MEDIDA) y **`frontend`
  `0720d1ae`** (17 archivos; vitest 7842 + 13 saltadas; NO MEDIDO contra servidor real). Orquestador: unitaria nueva
  11/11 y pantalla nueva 18/18. **`seguridad-lead` `726bc1fb`: SEGURIDAD APROBADO, CALIDAD CON OBSERVACIONES. `qa`
  `49406abb`: APROBADO CON OBSERVACIONES (BD-1..10 cumplen; 0 bloqueantes).** Corregido: `frontend` `d418e359` (BD-Q3 y
  BD-Q4: el motivo junto a «Pagar» lleva a «Tu dirección»; el aviso del 422 queda a la vista con foco) y `backend`
  `c730924c` (BD-Q1, solo prueba: siembra el sondeo de SPEI; sola con Redis vacío 22/22 ×3). **Segunda pasada sobre `c730924c`:
  `qa` `b21a5a3d` APROBADO y `seguridad-lead` `40fbb1a8` APROBADO (calidad con observaciones, solo bajos).** **PR 208** abierta
  el 2026-12-22 09:03 UTC. Primera pasada de CI (`910acd8e`): 99 verdes y 4 rojas por UNA suite,
  `stripe-in-tx-pool.e2e-spec.ts` (clientes sin dirección ⇒ `422`); corregida por `backend` en `a63b55af` (solo
  pruebas; código de tienda igual que en los veredictos) y subida ≈09:45 UTC. **CI VERDE en `e21c7725`: 103 de 103, `mergeable_state:
  clean` (medido 2026-12-22 10:17 UTC); dueño avisado.** Después se subieron SOLO notas (`HECHOS.md`, `TRASPASO.md`:
  el entorno no deja terminar un turno con commits sin subir), así que el CI volvió a correr sobre la cabeza nueva;
  el código de tienda es el mismo de `e21c7725`. **Falta: confirmar ese verde con `gh api` y decírselo al dueño en
  una línea.** Regla aprendida: con la PR en verde NO se commitea nada, ni notas (todo commit hay que subirlo y
  cada push reinicia las 103 revisiones); lo que haya que anotar espera a la fusión. Tras la fusión: igualar la
  rama (`git fetch origin production && git merge origin/production`, sin `rebase` ni `reset`). Vigilarla con `subscribe_pr_activity` (solo despiertan las rojas: el verde hay que medirlo;
  la pasada completa tarda ≈28 min; cada push reinicia el CI). Lección (HECHOS:606): si un lote cambia una guarda
  de `POST /checkout/session`, `backend` corre todas las suites que la llaman ANTES de abrir la PR. **Con la PR abierta NO se empuja nada más a esta rama** (entraría en la publicación). Tras la fusión:
  medir producción (cuenta sin dirección ⇒ «Pagar» apagado) e igualar la rama con `production`.
  Aplazados: BD-Q2, BD-S1, BD-S2 (PENDIENTES).
  **Hallazgo previo aparte: SPEI-PANTALLA (HECHOS:604)**: con cuenta, SPEI no enseña la CLABE; SPEI apagado en
  producción; lote propio antes de que el dueño habilite «Transferencias bancarias» en Stripe (avisado).
  Al volver: `git status`/`git log`; hallazgos al rol dueño; con ambos aprobados, PR propia a `production` con las
  cuatro secciones + `subscribe_pr_activity`. Para `arquitecto` (menor): el contrato §2 dice «400» para
  `pickup_lak` con cuenta y el servidor responde 422 desde antes. Rigen por defecto las dos respuestas
  recomendadas de su §9 («no» a conservar la dirección borrada; «no» a pedirla al entrar): el dueño no contestó.
- **§LECTURA-2 (conector de lectura; dueño 2026-12-22, HECHOS:608): CONTRATO DEL LOTE A LISTO `b3404b2d`, sin construir.**
  `docs/API_CONTRACT_LECTURA_2.md`: herramienta `inventario` + arreglo del tope de `mas_vendido` (`TOP_LIMIT = 10`,
  `sales-analytics.service.ts:90`); lotes B a F solo como ruta (§10). Va en rama propia apilada tras §CONTACTO lote 1:
  `backend` (+ una etiqueta de `frontend`) → `qa` + `seguridad-lead`. Rigen por defecto sus 4 respuestas (§11).
- **Dos precios que pidió comprobar (HECHOS:609): la «copia vieja» del catálogo NO se reproduce (nada que arreglar); el Mewtwo
  VSTAR PGO 31 sigue a MX$2,062 contra ≈MX$160 de mercado (PENDIENTES `PRECIO-MEWTWO-PGO31`): se le dijo, no se tocó el precio.**
- **§CONTACTO (dueño 2026-12-22, HECHOS:601-602): LOTE 1 EN CONSTRUCCIÓN en `claude/contacto-lote1`. `frontend` ENTREGÓ `a1a751dd` (28 archivos; su informe:
  vitest 7883/7883, Playwright en mocks 59/59; orquestador: pruebas nuevas 36/36, subido 15:55 UTC); `backend` sigue construyendo (lanzado 15:09 UTC).
  Al volver `backend`: `git status`/`git log`, comprobar, empujar, y `qa` ∥ `seguridad-lead` (zona `orders`). Contrato `7c1db03c`. La rama tiene CI
  propio en cada push (51 revisiones, con la integración completa): mirarlo ANTES de abrir la PR (lección HECHOS:606). Desviaciones de `frontend` a
  revisar en compuertas: aviso de privacidad solo en español (no existe en inglés); interruptores solo de maqueta `tcg.mock.guestPickup` y
  `tcg.mock.guestReject` (`frontend/src/lib/api/mock-contacto.ts`); textos y botones extra del back-office para pedidos que se recogen.**
- **SPEI-PANTALLA: EN CONSTRUCCIÓN desde las 15:56 UTC por `frontend` en una copia aislada (`.claude/worktrees/agent-a34133f5f450045e0`, rama
  `worktree-agent-a34133f5f450045e0`, desde `a1a751dd`).** Al volver: revisar su diff, nombrar la rama `claude/spei-pantalla` y subirla; sus
  compuertas (zona `payments`) van cuando haya hueco (máximo dos agentes pesados). No tocó `docs/STATUS.md` (se actualiza al integrar). Un invitado que elige
  «Recoger en persona» solo deja su correo (así se diseñó §LAK) y el dueño no puede coordinar. Decidió: **WhatsApp
  obligatorio siempre y cerrar TODOS los huecos donde el cliente no deja sus datos.** `docs/API_CONTRACT_CONTACTO.md`
  (CT-1..9): inventario leído del código (no ejecutado) + **lote 1**: recoger en persona pide nombre, celular y
  dirección (anidada, para que el pedido siga sin ser enviable); el reintento de invitado con datos distintos
  sustituye el pedido; calle no vacía; la tarjeta del back-office deja de decir «hueco del registro». **Lote 2**:
  guardas en los pasos posteriores de la venta a la tienda (PENDIENTES `CONTACTO-L2`). Sin hueco: cuentas (el
  celular ya se pide al entrar, `PROJECT.md:13`). Preguntas con valor por defecto: PENDIENTES `CONTACTO-PREG`
  (P1, dirección al recoger: preguntada, rige que sí; si dice que no, contrato §3.6). **Sigue:** `backend` +
  `frontend` en el mismo turno cuando §BOVEDA-DIRECCION libere el árbol → `qa` + `seguridad-lead` (zona `orders`).
- **§PISO-DECKS (dueño 2026-12-22, HECHOS:600): piso de MX$23 VISIBLES para las cartas de los decks publicados.**
  **Contrato listo `e80479c3`** (`docs/API_CONTRACT_PISO_DECKS.md`, PD-1..10): el dial guarda el precio que ve el
  cliente; pertenencia derivada sola de los decks publicados; fusible de 28 días; sin migración; dial solo de
  súper-admin. Valen por defecto (dichas al dueño): precio a mano menor a 23 se respeta; un código de descuento
  puede bajar de 23; otras versiones del mismo Pokémon no llevan piso. Sin construir: va después del lote 1 de
  §CONTACTO. Hallazgos del arquitecto sin medir: PENDIENTES `PISO-DECKS` y `PISO-16` (PROJECT dice «Piso MX$25»).
- **§PROMO-NOMBRE y §PARSE5 PUBLICADOS: el dueño fusionó la PR #207 el 2026-12-22 06:10:33 UTC (`production` =
  `4ccc28e2`; HECHOS:598-599).** Qué fue: (1) en el binder una carta de set salía «PROMO» y sin cantidad porque el
  clasificador (`backend/src/modules/pricing/providers/tcgcsv-singles.provider.ts`) tomaba «league/staff/jumbo»
  del nombre propio como marca de promo; lo guardado lo repara `promo-name-correction.service.ts` dentro del job
  `pattern-reclassify` (al desplegar y 02:10 UTC); (2) `parse5` a 8.1.1 por el aviso GHSA-wp8c-jm64-5g84 (backend
  `bbc40707`, frontend `7bbeac1b`). **Comprobado en producción el 2026-12-22 06:24 UTC (HECHOS:603):** `uptime` 703 s, la ficha
  pública de `sv3-192` ya trae normal y reverse, 21 decks. Revisiones posteriores sobre `4ccc28e2`, medidas 06:53 UTC: 65 = 55 verdes +
  10 omitidas, 0 rojas. **Falta:** que el dueño confirme el binder y el siguiente refresco semanal de decks
  (PS5-NM). Abiertos bajos: PENDIENTES, secciones del 2026-12-21.
- **PISO GENERAL DE PRECIO (dueño 2026-12-21, HECHOS:593): diagnóstico entregado, falta su decisión** (el de decks
  ya lo decidió: bloque §PISO-DECKS de arriba).
  Recuerda haber puesto el piso en MX$20 y vio una venta a MX$16. Medido en la tienda pública: el piso que cobra
  producción es MX$15 de curva, que con la comisión dentro del precio (D-9) se ve a MX$16 (20 ⇒ 21, 25 ⇒ 27);
  2,134 de 2,349 publicaciones están a MX$16. La curva solo la guarda el súper-administrador en Precios → Curva
  («Piso de venta»), con confirmación en dos pasos. Pidió además un piso propio para cartas de decks de juego
  (120 de las 140 cartas de deck con existencia se venden a MX$16). Cifras y preguntas: `PENDIENTES.md`, sección
  2026-12-21 (PISO-16, PISO-DECKS, PISO-TEXTO). **Sigue (piso general):** lo cambia él en el panel; `PROJECT.md:30`
  dice «Piso MX$25» (tres cifras: 25 escrito, 20 recordado, 15 real): al decidir, `arquitecto` alinea PROJECT.
- **Direcciones en Usuarios (HECHOS:594):** un cliente con pedido a bóveda sale «Sin direcciones»; es por diseño
  (la compra a bóveda no pide dirección). Explicado al dueño; si pide cambio: `PENDIENTES.md` USR-DIR-BOVEDA.
- **§BURBUJAS PUBLICADO (HECHOS:591-592 y 595).** El dueño fusionó jcsainz95-cloud/tcg-vault-mx#206 el 2026-12-21
  18:43:54 UTC (`production` = `045f2064`). Revisiones posteriores terminadas, medidas 19:29 UTC: 65 = 55 verde +
  10 omitidas + 0 rojo; tienda y servidor respondían 200 a las 18:59 UTC. La casilla del binder
  dice el total (arriba a la izquierda) y el desglose por versión sobre la carta (abajo a la derecha). Contrato
  `docs/API_CONTRACT_BINDER_BURBUJAS.md`; abiertos bajos y lo NO MEDIDO: `PENDIENTES.md`, sección 2026-12-21. Si
  pide un ajuste visual: `frontend` → `qa`. Tras la fusión esta rama se igualó a `production` (avance rápido).
- **SEGURO DE ENVÍO DINÁMICO (§SEGURO-DIN; orden del dueño 2026-12-20, dinero): L1 PUBLICADO, falta L2.** Su
  queja: «por un pedido de 2.5k me cotizas el de 10 elevando las guías». Antes: dos escalones (MX$2,500 ⇒ MX$25
  y MX$10,000 ⇒ MX$170). Ahora (`docs/API_CONTRACT_SEGURO_DINAMICO.md`, SD-1..24): valor declarado = valor real
  de la caja subido a pasos de MX$500, mínimo MX$500, tope MX$10,000; costo = el que cotiza la paquetería;
  respaldo = curva medida de 19 puntos ∪ tabla manual; reversión con un ajuste («Por niveles, como antes» =
  `shipping_insurance_mode=tiers`). Regla en `backend/src/modules/shipments/insurance.ts`. Curva medida
  (`docs/specs/SEGURO_DIN_CURVA_MEDIDA.md`): 1 % hasta MX$5,000 y 1 % + MX$70 desde MX$5,500; cuánto paga la
  paquetería en un siniestro, NO MEDIDO. **Quién ve el ahorro:** la tienda, en cada guía (producción cobra envío
  FIJO de MX$180, gratis ≥ MX$4,000; cobro por CP apagado, HECHOS 2026-12-20): por API pública NO hay nada que
  medir (`POST /checkout/shipping-quote` ⇒ 404). **Falta del dueño:** confirmar en «Capturar guía» del siguiente
  pedido > MX$2,500 que el seguro ronda MX$30 y no MX$170. **Siguiente: L2** (job diario de la curva,
  obligatorio por la regla AUTO, más lo aplazado: fila `SEGURO-DIN-DEUDA`). Pendiente para el dueño: techo fijo
  de «Seguro máximo» (hoy no tiene), si quiere subir el tope de MX$10,000 y el dato del salto de +MX$70 al
  pasar de MX$5,000. Historia de compuertas y arreglos (C1, M1, PS-161, BCA-6): `git log` y PENDIENTES
  (`SEGURO-DIN`, `E2E-BCA6-IP`).
- **MARKETPLACE, solo diseño (§MARKETPLACE-PROV).** **NO construir hasta su «sí» explícito** (rige «Todavía no
  arranques», HECHOS 2026-11-22); sin dinero real hasta contador y abogado. Estado:
  - Prototipo navegable `docs/mockups/marketplace/recorrido.html` (5.3 MB: nunca `Read` completo): home real,
    portada «Marketplace», tres tiendas de ejemplo, ficha, carrito, «Soy vendedor» y cuatro formas de entrada
    (A, B, C, **A + B**; `03904224`). Vive también como página privada del dueño (artefacto «Marketplace de TCG
    HUNT: recorrido de ejemplo»; se localiza por título). Le recomendé A + B al lanzar y después solo A.
    **No ha elegido** (A, B, C o A + B): volver a preguntarlo al entregar las pantallas del vendedor.
  - **Decisiones del 2026-12-20 (HECHOS, últimas filas):** (1) quiere ver TODOS los correos y pantallas del
    vendedor; (2) el vendedor pone su precio libremente, **«precio libre total»: puede anunciar más barato que
    la propia tienda**. Contrato reescrito (`d300d7b8` + `ef7efad6`): `docs/API_CONTRACT_MARKETPLACE.md` §1b
    (`priceCents`; el motor ya no fija el precio del vendedor, solo da la referencia de mercado) y catálogo
    `docs/API_CONTRACT_MARKETPLACE_PANEL.md` (**25 pantallas P00-P60 y 40 avisos E00-E39**, cada uno marcado
    decidido o propuesta). Propuestas mías sin confirmar (valen por defecto): mínimos MX$1,500 gradeada /
    MX$150 suelta NM, sin máximo; fuera de la mitad o el doble del mercado solo se pide confirmar, sin
    bloquear; misma carta en tienda y vendedor ⇒ primero la más barata, empate la tienda; máx. 3 cambios de
    precio por pieza al día.
  - **Lado del vendedor en el prototipo (`f042f53c` → `78104816` → `b3cb1e9e`, 1,362 líneas):** entrando por
    «Soy vendedor»: tres tarjetas (panel / avisos y correos / etapa por etapa), mapa en 7 etapas, 25 pantallas,
    40 avisos y la marca «Decidido por ti» / «Propuesta»; modo «como lo ve el vendedor» (`#p-…`) con barra
    Inicio · Piezas · Ventas · Cobros · Más; P11/P12/P14 enseñan el precio libre; subir, bajar y preparar un
    pedido se juegan de corrido. Rareza conocida: retirar el Charizard y volver a publicar no lo regresa a la
    lista hasta recargar. Avisos: hay piezas BGS de ejemplo (BGS llega en F3); el evento de E35 es inventado.
  - **Bandeja de avisos del vendedor (dueño 2026-12-21, HECHOS:590: «…vi muchos más bien no tendrán un inbox
    tipo ?»; mi lectura, a confirmar por él).** Catálogo `926182e6` (`…_MARKETPLACE_PANEL.md`): pantalla **P07
    «Avisos»** (campana con contador, bloque en Inicio), columna **Canal** (correo al momento y bandeja 21 ·
    solo bandeja 16 · solo correo 3: E00, E01 y el resumen diario nuevo **E39**, 9:00 de México); E21 ya no
    duplica; E12, E17, E21, E31 y E35 pasaron de decididos a propuesta; nace en el lote 1 (`SupplierNotice`,
    `GET /supplier/market/notices`). Maqueta `b3cb1e9e` (frontend). **Medido por el orquestador 2026-12-21
    05:10 UTC:** 21 rutas × 390 y 1280 px con 0 desbordes, 0 errores y 0 peticiones externas; las 23 pantallas
    no tocadas conservan su texto (salvo la campana); la campana baja de 5 a 4 al abrir un aviso y queda vacía
    con «Marcar todo como leído»; página privada idéntica a la maqueta (5,483,182 B, sha256 `3626a97b…`,
    versión `1797829729-2304`). NO MEDIDO: contraste AA. Menores (arquitecto/frontend, al retomar): E17 dice
    «ventana hasta el 27 dic» y P21 «5 de 7 días»; el paso a «atendido» no se simula.
  - **Preguntado al dueño y sin respuesta:** (a) **«¿Arranco la primera publicación del marketplace (alta e
    invitación de vendedores, sin dinero)?»** (2026-12-20; un «sí» a secas contesta ESO ⇒ HECHOS y lote 1,
    LOTES §3); (b) su opinión del panel y de la bandeja; (c) entrada A, B, C o A + B; (d) carga por lista
    para cartas sueltas (se la recomendé); (e) las 3 de la bandeja (PANEL §4; valen por defecto: solo avisos
    sin chat, no puede apagar los correos importantes y sí el resumen, resumen a las 9:00).
- **Prueba intermitente en CI (no afecta a la tienda).** `frontend/e2e/measurement-on.spec.ts:768` (es) falla
  ~3 % (3 veces en ~101 corridas desde el 2026-12-16; un re-run la deja verde). `frontend` NO la reprodujo
  (0/150 aislada, 0/9 suite completa). Fila `E2E-MED-LOAD` de PENDIENTES reescrita (`c92bd3f4`) con hipótesis
  y siguiente paso: `devops` instrumenta el job sin cambiar el comportamiento, como lote propio (no mezclarlo
  con una publicación de dinero). Mientras: un solo re-run; ⛔ skip, reintentos, timeouts.
- **§PRECIO-EVIDENCIA L1 en producción, «Vigilando».** Hoy no cambia precios. Esperado: correo de vista previa
  ≈ 2026-12-22 00:00 UTC y encendido solo ≈ 2026-12-23 00:00 UTC. Hay un recordatorio programado en la sesión
  de origen (2026-12-23 01:30 UTC) para comprobar el Umbreon con `POST /buylist/quote/batch` público (cardId y
  cifras en PENDIENTES `PRECIO-LIBERA-BASURA`); si esa sesión ya no existe, hacerlo a mano. Deuda con fecha
  2027-01-31 (backend): EV-S8 residual, C-B, EV-S10, EV-S11, O1/H7, O4, prueba de A22 (i). Avisado al dueño:
  su app y la tienda no coincidirán al centavo en cartas raras; las 2,398 filas con mercado por debajo de todo
  lo anunciado no cambian en L1. Pregunta abierta: `listado` (rige) contra `alto`.
- **Menores:** pregunta abierta «lo mismo desde la compra»; 6 avisos de Semgrep en la #203 (falsos positivos;
  descartarlos es del dueño); filas en `PENDIENTES.md` (BUYLIST-AGREGAR-FILA, BUYLIST-BUSCAR-CARTA,
  CATALOGO-NUL-500, BATCH-FUGA-CURVA, GITLEAKS-MAQUETAS, LIMITE-XFF-PROD —pide permiso del dueño—).

## 2 · Motor de precios
- **§PRECIO-EVIDENCIA** (`docs/API_CONTRACT_PRECIO_EVIDENCIA.md`) manda sobre «libera por tiempo» de
  `API_CONTRACT_FRENO_PRECIO.md` y sustituye a los lotes 2-3 de `API_CONTRACT_PPT_MEMORIA_TECHO.md`. Idea:
  precio automático solo con evidencia. market > 1.5× de lo más caro anunciado ⇒ consulta dirigida a PPT (3
  créditos); con ≥ 3 ventas NM en 90 días se cree; si no, manda lo anunciado. PPT caído ⇒ `sin_verificar`.
  Fusible de 150 sospechosas. Nace en `shadow`, avisa por correo y se enciende solo.
- PPT se queda (US$10/mes): es la fuente de las ventas que respaldan un precio. La llave vive en el entorno
  (`POKEMONPRICETRACKER_API_KEY`); no pedirla ni imprimirla; la cuota es compartida con producción.
- **§PRECIOS-AUTO** (`docs/API_CONTRACT_PRECIOS_AUTO.md`): PA-1 publicado (#201). Sigue PA-1a → PA-2. Tres
  preguntas al dueño sin contestar (anexo E): valen los valores por defecto.
- Deudas bajas en `PENDIENTES.md`: PPT-S7, PPT-S8, PPT-INGEST-TAMANO (caducan 2027-01-31), PPT-28-FOCO-VACIO,
  PRECIO-SIN-TOPE-EDAD.

## 3 · Cola (un lote por publicación; HECHOS «Forma de trabajo»)
0. Orden vigente (dueño 2026-12-22 15:03 UTC, HECHOS:608; ramas aparte y apiladas, una publicación por lote): §BOVEDA-DIRECCION (PR 208, espera su botón) → §CONTACTO lote 1 (en construcción) → §LECTURA-2 lote A (`inventario` + tope de `mas_vendido`) → SPEI-PANTALLA (antes si el dueño va a encender SPEI) → §PISO-DECKS → §LECTURA-2 lotes B a F y resto de huecos de §CONTACTO, alternados; §PROMO-NOMBRE y §PARSE5 ya publicados (#207). 1. §SEGURO-DIN L2 (L1 publicado, #205). 2. (hecho, `78104816`: entrada directa al panel del vendedor.) 3. §PRECIO-EVIDENCIA:
comprobar el encendido; L2 con el sí del dueño. 4. §PRECIOS-AUTO PA-1a → PA-2. 5. «Precios por revisar» en dos
pestañas (FRENO-10..14). 6. (hecho, publicado en #206: burbujas del binder.) 7. §DECKS-POKEMON.
8. SPEI-L6-i, FRENO-S4-IMPUTA, LOTE5-MENORES. Marketplace (construcción): fuera de la cola hasta su «sí».

## 4 · Pendientes del dueño
Piso general de precio (el de decks ya lo fijó en MX$23; sus tres preguntas valen por defecto, §1); las dos preguntas de §BOVEDA-DIRECCION (§1); si a quien recoge en persona se le pide también dirección (rige que sí, §1); confirmar en el binder la carta 192 de Obsidian Flames. Entrada del marketplace (A, B, C o A + B); las propuestas de precio libre de arriba y las preguntas de
`…_MARKETPLACE_INVENTARIO.md` §7 y `…_PANEL.md` §4 (bandeja); las tres del seguro (valen por defecto); confirmar que el interruptor de
«Precios con evidencia» dice «Vigilando»; `listado`/`alto`; contador, abogado y lista de ≥ 15 proveedores;
revisar «Saldos a favor SPEI» y probar Recoger en Lak en producción; agrandar el disco de Postgres en Railway.
Preguntado el 2026-12-20 y sin respuesta: ¿apagó él el cobro de envío por código postal? (si no fue él, investigar).
Hallazgo aparte ya dicho al dueño: el freno de peticiones puede frenar a clientes legítimos (PENDIENTES `FRENO-MEM-RELOJES`).

## 5 · Mecánica aprendida
El scratchpad se borra solo: lo que importe va al repo o a HECHOS. Reanudar a un agente terminado con
`SendMessage` funciona (falló una vez con error vacío: entonces se lanza uno nuevo). `arquitecto` no tiene Bash:
los tamaños (`wc -c`, `bash scripts/check-doc-size.sh`) los mide el orquestador antes de commitear, y hay que
revisar su diff palabra por palabra (`git diff --word-diff`): para caber en un tope recortó reglas y pegó
renglones (encabezados incluidos); se le devolvió con la lista y lo corrigió. La sonda de la paquetería es de
`devops` (`scripts/`), no de `backend`. `check-doc-size.sh` también cuenta las líneas de las maquetas `.html`
(tope 1,500): correrlo tras CADA commit que toque `docs/`, maquetas incluidas (el 2026-12-20 la maqueta del
vendedor llegó con 1,878 líneas y dejó el verificador en rojo; se devolvió a `frontend` para compactarla).
Dos compuertas a la vez en la misma máquina: SHA fijo, puertos y Postgres/Redis propios y `NEXT_DIST_DIR`
distinto para cada una; mientras miden solo se commitean ficheros del orquestador y maquetas (nunca código).
Una maqueta que enseña «todo» puede esconder lo principal: la entrada debe abrir primero lo que el dueño usaría.
Antes de decirle al dueño qué verá en SU tienda, medir los interruptores de producción (p. ej.
`GET /checkout/shipping-rule`): el 2026-12-20 le prometí un carrito MX$140 más barato con el cobro por CP apagado.
Con una PR abierta, cada push cancela las corridas en curso y los resúmenes `ci-ok`/`e2e-ok` de la cabeza vieja
llegan como «failure»: mirar `conclusion` de la corrida (cancelled) antes de diagnosticar, y juntar en UN push
todo lo que haga falta (notas incluidas) para no reiniciar el CI dos veces.
Dos compuertas en paralelo comparten contenedor y procesos: el 2026-12-21 `qa` copió por error el entorno
(`/proc/<pid>/environ`) del contenedor de prueba de `seguridad-lead` para arrancar su backend (valores de relleno,
ninguno real; lo borró y repitió la medición; nada llegó al repo ni al chat). En el encargo de cada compuerta:
entorno PROPIO y prohibido copiar el de procesos ajenos. Ojo: el entorno de la sesión trae llaves reales (proveedor
de precios, paquetería, almacenamiento, redes) y todo proceso local las hereda: una pila local se arranca con
entorno limpio (`env -i` + archivo propio) y, si no se miden, con los jobs apagados.
