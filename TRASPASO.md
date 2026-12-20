# TRASPASO — estado para la sesión siguiente (2026-12-20)

> Lo mantiene el orquestador. Todo se comprueba con `git`. Versiones anteriores: `git show <sha>:TRASPASO.md`.

Eres el **orquestador** de TCG HUNT. Manual: `CLAUDE.md`. Al arrancar: `git status`, `git log --oneline -5`,
`HECHOS.md` (las últimas ~8 filas son del 2026-12-20) e índice de `PENDIENTES.md`. Rama de trabajo:
`claude/exciting-mayer-kcarzm` (**ojo**: una sesión nueva arranca desde `production` y ve un TRASPASO viejo; hay
que traer esta rama).

## 1 · Abierto ahora
- **No hay PR abierta.** Última publicada: #204 (§PRECIO-EVIDENCIA L1; el dueño la fusionó el 2026-12-20 17:15
  UTC; `production` = `fe1e9446`). Desde entonces la rama solo lleva documentos y maquetas.
- **SEGURO DE ENVÍO DINÁMICO (§SEGURO-DIN; orden del dueño 2026-12-20, dinero).** Su queja: «por un pedido de
  2.5k me cotizas el de 10 elevando las guías». Medido en código: solo hay dos escalones
  (`backend/src/modules/settings/shipping-dials.ts:42-54`: MX$2,500 ⇒ MX$25 y MX$10,000 ⇒ MX$170), así que todo
  pedido de MX$2,500.01 a MX$10,000 paga MX$170 de seguro (lo paga el cliente si se cobra envío; la tienda si es
  gratis, ≥ MX$4,000). **Contrato listo:** `docs/API_CONTRACT_SEGURO_DINAMICO.md` (`007aa4c0`; SD-1..24): valor
  declarado = valor real de la caja subido a pasos de MX$500 (mín. MX$2,500, tope MX$10,000); costo = el que
  cotiza la paquetería; tabla de respaldo; reversión con un ajuste (`shipping_insurance_mode=tiers`). Dos lotes:
  **L1** regla + ajustes (lo que arregla la queja) y **L2** job diario que mantiene la curva sola (obligatorio
  por la regla AUTO, va después). **Medido con la paquetería (devops `9420c367`,
  `docs/specs/SEGURO_DIN_CURVA_MEDIDA.md`; 78 peticiones de solo cotización, saldo intacto):** el seguro cuesta
  1 % del valor hasta MX$5,000 y 1 % + MX$70 desde MX$5,500; acepta cualquier valor; bajo MX$2,500 cobra menos
  (500 ⇒ 5); sobre MX$10,000 también cotiza (tope real NO MEDIDO). Con eso el contrato quedó en `e4cc375e`:
  **mínimo MX$500** (ya avisado al dueño: cambia el supuesto de MX$2,500), paso MX$500, tope MX$10,000 en L1,
  semilla de 19 puntos medidos. **En curso (2026-12-20):** `backend` L1 ∥ `frontend` (bloque «Seguro de
  envío» en Ajustes → Envíos y línea en «Capturar guía»). **Después:** `git status`/`git log`, luego `qa` ∥
  `seguridad-lead` sobre el SHA final ⇒ PR a `production` (vigilarla) ⇒ botón del dueño ⇒ L2. Pendiente para
  el dueño: si quiere subir el tope de MX$10,000 (hay que preguntar a la paquetería cuánto paga en un
  siniestro) y el dato del salto de +MX$70 al pasar de MX$5,000.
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
    `docs/API_CONTRACT_MARKETPLACE_PANEL.md` (**24 pantallas P00-P60 y 39 correos E00-E38**, cada uno marcado
    decidido o propuesta). Propuestas mías sin confirmar (valen por defecto): mínimos MX$1,500 gradeada /
    MX$150 suelta NM, sin máximo; fuera de la mitad o el doble del mercado solo se pide confirmar, sin
    bloquear; misma carta en tienda y vendedor ⇒ primero la más barata, empate la tienda; máx. 3 cambios de
    precio por pieza al día.
  - **Entregado el 2026-12-20 18:57 UTC (`f042f53c`):** el prototipo ya trae el lado del vendedor completo
    entrando por «Soy vendedor»: mapa en 7 etapas, las 24 pantallas con sus 94 estados (selector visible),
    los 39 correos como correo real y la marca «Decidido por ti» / «Propuesta» en cada uno; P11/P12/P14
    enseñan el precio libre. Medido por el orquestador a 390 y 1280 px: 0 desbordes, 0 errores de consola, 0
    peticiones externas, asuntos 39/39 iguales al catálogo; única coincidencia de texto vetado = la ayuda de
    P60 que enumera lo que se rechaza. Página privada actualizada. **Falta su opinión** (y la entrada A, B, C
    o A + B). Avisos: los ejemplos traen piezas BGS y en el diseño BGS llega en F3; el nombre del evento de
    E35 es inventado.
- **Prueba intermitente en CI (no afecta a la tienda).** Tras fusionar la #204, `measurement-e2e (on)` falló
  1/39 en `frontend/e2e/measurement-on.spec.ts:768` (es) `:788` (`page.goto` 60 s: 13 chunks propios de Next sin
  respuesta en la 4.ª navegación); un solo re-run lo dejó verde. Es la 3.ª vez del mismo test y línea desde el
  2026-12-16 (runs 50140996398, 50544960890, 50655411400; el gemelo en inglés nunca falla). `frontend`
  investiga la causa raíz (⛔ reintentos, skip, subir timeouts). Al recibir su informe: reescribir PENDIENTES
  `E2E-MED-LOAD`; si no reproduce, instrumentar el job por `devops`.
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
1. §SEGURO-DIN L1 y luego L2. 2. Prototipo: pantallas y correos del vendedor (solo maqueta). 3. §PRECIO-EVIDENCIA:
comprobar el encendido; L2 con el sí del dueño. 4. §PRECIOS-AUTO PA-1a → PA-2. 5. «Precios por revisar» en dos
pestañas (FRENO-10..14). 6. Burbujas del binder (`API_CONTRACT_BINDER_BURBUJAS.md`). 7. §DECKS-POKEMON.
8. SPEI-L6-i, FRENO-S4-IMPUTA, LOTE5-MENORES. Marketplace (construcción): fuera de la cola hasta su «sí».

## 4 · Pendientes del dueño
Entrada del marketplace (A, B, C o A + B); las propuestas de precio libre de arriba y las preguntas de
`…_MARKETPLACE_INVENTARIO.md` §7; las tres del seguro (valen por defecto); confirmar que el interruptor de
«Precios con evidencia» dice «Vigilando»; `listado`/`alto`; contador, abogado y lista de ≥ 15 proveedores;
revisar «Saldos a favor SPEI» y probar Recoger en Lak en producción; agrandar el disco de Postgres en Railway.

## 5 · Mecánica aprendida
El scratchpad se borra solo: lo que importe va al repo o a HECHOS. Reanudar a un agente terminado con
`SendMessage` funciona (falló una vez con error vacío: entonces se lanza uno nuevo). `arquitecto` no tiene Bash:
los tamaños (`wc -c`, `bash scripts/check-doc-size.sh`) los mide el orquestador antes de commitear, y hay que
revisar su diff palabra por palabra (`git diff --word-diff`): para caber en un tope recortó reglas y pegó
renglones (encabezados incluidos); se le devolvió con la lista y lo corrigió. La sonda de la paquetería es de
`devops` (`scripts/`), no de `backend`. `check-doc-size.sh` también cuenta las líneas de las maquetas `.html`
(tope 1,500): correrlo tras CADA commit que toque `docs/`, maquetas incluidas (el 2026-12-20 la maqueta del
vendedor llegó con 1,878 líneas y dejó el verificador en rojo; se devolvió a `frontend` para compactarla).
