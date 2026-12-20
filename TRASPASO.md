# TRASPASO — estado para la sesión siguiente (2026-12-19)

> Lo mantiene el orquestador. Todo se comprueba con `git`. Versiones anteriores: `git show <sha>:TRASPASO.md`.

Eres el **orquestador** de TCG HUNT. Manual: `CLAUDE.md`. Al arrancar: `git status`, `git log --oneline -5`,
`HECHOS.md` (las últimas ~10 filas son del 2026-12-19) e índice de `PENDIENTES.md`. Rama de trabajo:
`claude/exciting-mayer-kcarzm` (**ojo**: una sesión nueva arranca desde `production` y ve un TRASPASO viejo; hay
que traer esta rama).

## 1 · Abierto ahora
- **No hay PR abierta.** Última publicada: #203 (2026-12-19 03:59 UTC, `production` = 393ac4e). Desde entonces la
  rama solo lleva documentos y maquetas (nada de código): no hay nada que publicar todavía.
- **PRECIOS, lo primero (§PRECIO-EVIDENCIA).** El dueño encontró «dos de dos» precios mal (HECHOS 2026-12-19:
  Umbreon H29 Aquapolis publicado a MX$76,713 contra MX$14,083 de su app; Gyarados LC, donde comparó holofoil
  contra reverse) y pidió una solución de fondo. Hecho, todo de solo lectura: diagnóstico (el motor cree el
  `marketPrice` único de TCGplayer y el freno libera por tiempo), prueba con el catálogo entero (41,939 precios;
  46 sospechosos; ≈ 36 cambiarían) y contrato `docs/API_CONTRACT_PRECIO_EVIDENCIA.md` (PE-1..14, pruebas
  A1-A13, lotes L1..L3, PE-15 = interruptor en admin). **El dueño dio el sí el 2026-12-19 («Hagamos el arreglo
  de precio»)**; no eligió entre precio anunciado (`listado`, como su app) y venta más alta (`alto`): rige
  `listado`. **L1 construido (`2ab76d7`); la primera compuerta NO pasó** (`seguridad-lead` RECHAZADO: un
  escritor de precios se saltaba la regla, más 4 medios; `qa` con observaciones). **Corrección hecha y subida**
  (contrato @ `959ae90`; backend `9ba52c4` + `846df41` + `d7deb282`; frontend `fb60c0d`). **La segunda compuerta
  (2026-12-20, sobre `d7deb282`) tampoco pasó:** `qa` aprobó con observaciones, pero `seguridad-lead` RECHAZÓ por
  un hueco nuevo y alto (EV-S7: el día que salta el fusible, una carta normal ayer y disparada hoy se publicaba
  disparada); los 5 primeros huecos quedaron cerrados. **Ronda D hecha** (contrato `27930d3a`, backend
  `b022a82a`: EV-S7, EV-S8, EV-S9 y O2) **y la TERCERA compuerta (2026-12-20) aprobó con observaciones en las
  dos** (`seguridad-lead` @`98a68326`, `qa` @`588e333c`), con un hallazgo medio nuevo, C-A: si el proveedor
  manda una carta sin `high`, pierde su veredicto guardado y vuelve a salir con el precio inflado (hoy 0 de
  45,849 filas). **El orquestador decidió cerrarlo antes de publicar: RONDA E HECHA** (contrato
  `d541da2b` + `7c4e3858`, «clase efectiva», A22; backend `6517181a`) **y la CUARTA compuerta (2026-12-20)
  aprobó con observaciones en las dos, con C-A CERRADO** (`seguridad-lead` @`73065d92`: 24/24, 0 medios o
  más; `qa` @`ccbd0d2f`: integración 308/308, `off` = producción). Deuda con fecha 2027-01-31 (backend):
  EV-S8 residual, C-B, EV-S10, EV-S11, O1/H7, O4 y la prueba propia de A22 (i). Detalle en
  `docs/STATUS.md` y PENDIENTES `PRECIO-LIBERA-BASURA`. **PUBLICADO: el dueño fusionó la #204 el
  2026-12-20 a las 17:15 UTC (`production` = `fe1e9446`; Railway y Vercel success, health 200, la ruta nueva
  del admin responde 401 sin sesión; detalle en HECHOS).** Nace en «Vigilando»: hoy no cambia precios.
  **Falta comprobar el encendido** (≈ 2-3 días: correo de vista previa tras la 1.ª corrida válida, «Activa»
  tras la 2.ª) y entonces el Umbreon. La rama de trabajo se borró al fusionar; se recrea desde `production`.
  Verificación sin dueño: `POST /buylist/quote/batch` público del Umbreon (cardId en PENDIENTES
  `PRECIO-LIBERA-BASURA`; hoy `marketMxnCents` 7,671,395; esperado ≈ 749.40 USD × tipo de cambio).
  Lotes 2-3 de §PPT-MEMORIA-TECHO **cancelados con medición** (no habrían arreglado sus cartas); M3/M10 ya no
  se le piden. Avisarle con claridad: su app y la tienda no coincidirán al centavo en cartas raras, y las
  2,398 filas con mercado por debajo de todo lo anunciado (Gyarados reverse) no cambian en L1 (solo se miden).
- **Mini sitio del proveedor (borrador, no construcción).** Dueño 2026-12-19: modelos A y B (vitrina propia
  `tcghunt.mx/es/t/<slug>` y «Vendido por …» en el catálogo), comisión 11.5 % para quien quiera página; el primer
  dibujo le pareció anticuado; y ningún texto puede decir que TCG HUNT revisa las piezas («Vendedor seleccionado
  por TCG HUNT», «compra garantizada»). Rediseño en `docs/mockups/vitrina/` (17612b8 + 857b4b8: tres estilos
  Nocturna, Galería y Foil; capturas C0-C4), enviado el 2026-12-19. **Respondió:** lo que pone TCG HUNT dentro
  de la tienda debe hacer juego con el estilo del vendedor, y quiere un **prototipo navegable** (cómo se liga
  desde nuestro home, viaje al marketplace, tres tiendas de ejemplo): `docs/mockups/marketplace/recorrido.html`
  (commits 7ae040e, 45da9c9, 610e803; sustituye a `docs/mockups/vitrina/`; capturas M0-M7). Trae tres formas
  de entrada desde el home (botones «Entrada A/B/C»), portada «Marketplace», tiendas de ejemplo Cartas del
  Puerto, Sala Jacaranda y Tianguis Prisma, ficha, carrito único y «Soy vendedor». **Entregado el 2026-12-19
  21:59 UTC** como archivo y como página privada suya (artefacto «Marketplace de TCG HUNT: recorrido de
  ejemplo»; se localiza por título). **2026-12-20: «Me gusta», pero notó que el home no era el suyo** y
  preguntó si se cambiaría: le contesté que su home NO cambia, solo se le añade la entrada (decisión mía), y la
  maqueta ya replica la home real (`fee85db4`; medido contra la portada pública: mismas secciones, orden y
  menú; B bajo el hero, A tras «Producto sellado», C solo menú). **2026-12-20: a «¿A, B o C?» contestó «Se
  pueden combinar no ?».** Sí: C (enlace del menú + «Vendido por») ya va dentro de A y de B, así que la única
  combinación nueva es A + B. La maqueta trae ya un cuarto botón «A + B» (`03904224`: franja bajo el hero
  reducida a titular y botón + sección de tiendas; devuelto «verificamos» en la franja de venta; M7 con cuatro
  paneles) y su página privada quedó actualizada. Le recomendé A + B para el lanzamiento y después solo A (la
  franja ocupa el segundo mejor lugar de su portada); la decisión es suya. **Después preguntó «Como es el
  journey de una tienda ?»:** le conté en llano los pasos de INVENTARIO §4 (invitación, alta con CLABE,
  vitrina opcional, subir piezas, publicación sola, venta, guía, 7 días, pago quincenal) y le pregunté si
  quiere el recorrido del vendedor dentro del prototipo (hoy solo enseña «Mi vitrina»); **sin respuesta: no
  se construye hasta que diga que sí.** **Falta su opinión:** con cuál se
  queda (A, B, C o A + B), si quiere piezas de vendedores en «Destacadas», estilos y nombres; y, para cuando
  se construya, qué hacer con «verificadas» de su portada (en la maqueta se quitó). La portada «Marketplace»
  es nueva respecto al inventario: si la aprueba, arquitecto la suma a L9. Mis lecturas «a confirmar» están en `docs/API_CONTRACT_MARKETPLACE_INVENTARIO.md` §7.
- **Marketplace (§MARKETPLACE-PROV):** inventario completo y flujo del proveedor entregados
  (`…_MARKETPLACE_INVENTARIO.md`, `…_MARKETPLACE_LOTES.md` L1..L9). **NO construir hasta su «sí» explícito**
  (rige «Todavía no arranques», HECHOS 2026-11-22); sin dinero real hasta contador y abogado.
- **Menores tras #203:** pregunta abierta sobre «lo mismo desde la compra»; 6 avisos de Semgrep en la #203
  (falsos positivos; descartarlos es del dueño); filas en `PENDIENTES.md` (BUYLIST-AGREGAR-FILA,
  BUYLIST-BUSCAR-CARTA, CATALOGO-NUL-500, BATCH-FUGA-CURVA, LIMITE-XFF-PROD —pide permiso del dueño—).

## 2 · Motor de precios
- **§PRECIO-EVIDENCIA** manda sobre «libera por tiempo» de `API_CONTRACT_FRENO_PRECIO.md` (enmienda al inicio) y
  sustituye a los lotes 2-3 de `API_CONTRACT_PPT_MEMORIA_TECHO.md` (nota de cancelación). Idea: precio automático
  solo con evidencia. market > 1.5× de lo más caro anunciado ⇒ consulta dirigida a PPT (3 créditos); con ≥ 3 ventas
  NM en 90 días se cree; si no, manda lo anunciado. PPT caído ⇒ `sin_verificar` (la pieza propia no se reprecia).
  Fusible de 150 sospechosas. Nace en `shadow`, avisa por correo y se enciende solo. Datos de la prueba:
  `precio-spike/INFORME.md` en el scratchpad (efímero; las cifras clave están en HECHOS).
- PPT se queda (US$10/mes, licencia actual): ahora es la fuente de las ventas que respaldan un precio. La llave
  vive en el entorno (`POKEMONPRICETRACKER_API_KEY`); no pedirla ni imprimirla; la cuota es compartida con
  producción (no gastar créditos sin tope explícito).
- **§PRECIOS-AUTO** (`docs/API_CONTRACT_PRECIOS_AUTO.md`): PA-1 publicado (#201). Sigue PA-1a → PA-2 (solo se
  enciende si la regla coincide k = N con lo que el dueño ya confirmó). PE-11 (correos con acabado y evidencia)
  se funde con el resumen de PA-3. Tres preguntas al dueño sin contestar (anexo E): valen los valores por defecto.
- Deudas bajas en `PENDIENTES.md`: PPT-S7, PPT-S8, PPT-INGEST-TAMANO (caducan 2027-01-31), PPT-28-FOCO-VACIO,
  PRECIO-SIN-TOPE-EDAD, E2E-MED-LOAD.

## 3 · Cola (un lote por publicación; HECHOS «Forma de trabajo»)
1. §PRECIO-EVIDENCIA L1 y luego L2 (con el sí del dueño). 2. §PRECIOS-AUTO PA-1a → PA-2. 3. «Precios por
revisar» en dos pestañas (FRENO-10..14). 4. Burbujas del binder (`API_CONTRACT_BINDER_BURBUJAS.md`).
5. §DECKS-POKEMON. 6. SPEI-L6-i, FRENO-S4-IMPUTA, LOTE5-MENORES. Marketplace: fuera de la cola hasta su «sí».

## 4 · Pendientes del dueño
Sí o no a construir §PRECIO-EVIDENCIA y la pregunta `listado`/`alto`; opinión del borrador del mini sitio;
preguntas de `…_MARKETPLACE_INVENTARIO.md` §7; contador, abogado y lista de ≥ 15 proveedores; revisar «Saldos a
favor SPEI» y probar Recoger en Lak en producción; agrandar el disco de Postgres en Railway.

## 5 · Mecánica aprendida
El scratchpad se borra solo: lo que importe va al repo o a HECHOS. Reanudar a un agente terminado con
`SendMessage` funciona (falló una vez con error vacío: entonces se lanza uno nuevo). `arquitecto` no tiene Bash:
los tamaños (`wc -c`, `bash scripts/check-doc-size.sh`) los mide el orquestador antes de commitear.
