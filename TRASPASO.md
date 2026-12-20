# TRASPASO — estado para la sesión siguiente (2026-12-20)

> Lo mantiene el orquestador. Todo se comprueba con `git`. Versiones anteriores: `git show <sha>:TRASPASO.md`.

Eres el **orquestador** de TCG HUNT. Manual: `CLAUDE.md`. Al arrancar: `git status`, `git log --oneline -5`,
`HECHOS.md` (las últimas ~8 filas son del 2026-12-20) e índice de `PENDIENTES.md`. Rama de trabajo:
`claude/exciting-mayer-kcarzm` (**ojo**: una sesión nueva arranca desde `production` y ve un TRASPASO viejo; hay
que traer esta rama).

## 1 · Abierto ahora
- **PR ABIERTA a `production` el 2026-12-20: jcsainz95-cloud/tcg-vault-mx#205 (§SEGURO-DIN L1, sin migración).**
  Su texto se corrigió ese día 20:58 UTC (ver abajo: el ahorro es de la tienda). **Vigilarla** (la sesión de
  origen está suscrita a sus eventos): si una revisión de CI falla, diagnosticar y arreglar por el rol dueño;
  avisar al dueño cuando esté en verde. El botón es suyo. **CI:** sobre `2dba7586` quedó 98/100 en verde; el
  rojo fue una prueba intermitente ajena al seguro (BCA-6; PENDIENTES `E2E-BCA6-IP`), endurecida en `1392b14d`
  (solo la prueba, sin compuertas nuevas: no toca producto). Falta ver en verde la cabeza que lleva ese arreglo.
  Última publicada: #204 (§PRECIO-EVIDENCIA L1, 2026-12-20 17:15 UTC).
- **SEGURO DE ENVÍO DINÁMICO (§SEGURO-DIN; orden del dueño 2026-12-20, dinero).** Su queja: «por un pedido de
  2.5k me cotizas el de 10 elevando las guías». Antes solo había dos escalones (MX$2,500 ⇒ MX$25 y MX$10,000 ⇒
  MX$170): toda guía de MX$2,500.01 a MX$10,000 pagaba MX$170 de seguro. **Lo paga la tienda:** producción
  cobra envío FIJO (MX$180, gratis ≥ MX$4,000; cobro por CP apagado, HECHOS 2026-12-20). **Contrato:** `docs/API_CONTRACT_SEGURO_DINAMICO.md` (`e4cc375e`; SD-1..24):
  valor declarado = valor real de la caja subido a pasos de MX$500, **mínimo MX$500**, tope MX$10,000; costo =
  el que cotiza la paquetería; respaldo = curva medida de 19 puntos ∪ tabla manual; reversión con un ajuste
  («Por niveles, como antes» = `shipping_insurance_mode=tiers`). Sin migración. **Medido con la paquetería**
  (devops `9420c367`, `docs/specs/SEGURO_DIN_CURVA_MEDIDA.md`; solo cotización, saldo intacto): 1 % del valor
  hasta MX$5,000 y 1 % + MX$70 desde MX$5,500; sobre MX$10,000 también cotiza (tope real NO MEDIDO).
  **L1 construido y en origin:** backend `faffb1ee` (18 ficheros; regla en
  `backend/src/modules/shipments/insurance.ts`) y frontend `70ae724c` (bloque «Seguro de envío» en Ajustes →
  Envíos y línea en «Capturar guía»). Comprobado por el orquestador: 3 suites / 87 pruebas del seguro en
  verde, `check-doc-size` rc 0, gitleaks limpio. **Compuertas sobre `faffb1ee` (2026-12-20):** `seguridad-lead`
  APROBADO CON OBSERVACIONES (`98280c6a`; 0 críticos/altos) y `qa` APROBADO CON CONDICIONES (`d36a24b8`; en la
  pila LOCAL, con el cobro por CP encendido, un carrito de MX$2,600 pasa de MX$329 a MX$189: seguro 170 → 30).
  **Hallazgos corregidos:** C1 (`51749e12`: la prueba `dyn-listing-price-dials` no conocía los ajustes
  nuevos) y M1 (`1e9bb6d4`: el texto del 409 `insurance_tier` mandaba a «añadir un escalón»). La integración
  completa (308/309) destapó PS-161: reenviar el formulario ENTERO de ajustes daba 422 por la curva de solo
  lectura ⇒ contrato `27fc1ba6` (curva igual a la vigente se ignora; distinta ⇒ 422) ⇒ backend `5ff5eb9a`.
  **Compuertas del delta `faffb1ee..5ff5eb9a`:** seguridad mantiene su veredicto (`46227687`) y qa APROBADO
  con C1 levantada (`25fa1886`). NO MEDIDO en local tras el último cambio: las 309 de integración completas
  y la suite Playwright del repo (las corre la PR). **Después del botón:** NO hay nada que medir por API
  pública (con envío fijo el cliente no ve cambio; `POST /checkout/shipping-quote` ⇒ 404 en producción): el
  ahorro (MX$140 en un paquete de MX$2,600) se ve en «Capturar guía» del siguiente pedido > MX$2,500 y lo
  confirma el dueño. Luego arrancar **L2** (job diario de la curva, obligatorio por la regla
  AUTO, más lo aplazado: fila `SEGURO-DIN-DEUDA` de PENDIENTES). Pendiente para el
  dueño: un techo fijo para «Seguro máximo» (hoy no tiene), si quiere subir el tope de MX$10,000 (falta saber
  cuánto paga la paquetería en un siniestro) y el dato del salto de +MX$70 al pasar de MX$5,000.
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
  - **Lado del vendedor en el prototipo (`f042f53c`, compactado en `4221ae26` a 1,355 líneas):** entrando por
    «Soy vendedor»: mapa en 7 etapas, 24 pantallas con 94 estados, 39 correos como correo real y la marca
    «Decidido por ti» / «Propuesta»; P11/P12/P14 enseñan el precio libre. Medido a 390 y 1280 px: 0 desbordes,
    0 errores de consola, 0 peticiones externas, asuntos 39/39 iguales al catálogo. **El dueño preguntó
    (2026-12-20): «Todos son correos no tiene un pequeño panel ? Reducido de de nosotros para subir inventario
    bajarlo, preparación de pedidos etc ?»** El panel existe y se navega (barra Inicio · Piezas · Ventas ·
    Cobros · Todo), pero la entrada lo escondía: botón rojo «Abrir los 39 correos» y un bloque de andamiaje
    encima de cada pantalla. **Corregido y entregado (`4e57ea96` + `78104816`, 1,359 líneas; página privada
    actualizada):** tres tarjetas de entrada (panel / correos / etapa por etapa), modo «como lo ve el
    vendedor» a pantalla completa (`#p-…`) con menú «Más», y subir, bajar y preparar un pedido se juegan de
    corrido con la pieza o la venta que se tocó. Medido a 390 y 1280 px: 0 desbordes, 0 errores, 0 peticiones
    externas, texto del modo ficha idéntico en 133/133 vistas. Rareza conocida: retirar el Charizard y volver
    a publicar no lo regresa a la lista hasta recargar. **Falta su opinión** y la entrada (A, B, C o A + B).
    **Dos preguntas abiertas al dueño (sin respuesta):** (1) carga por lista para cartas sueltas (hoy el
    diseño es pieza por pieza; se la recomendé); (2) el correo E07 «Tu pieza ya está publicada» en un solo
    resumen diario en vez de uno por pieza (se lo recomendé). Con su respuesta: `arquitecto` (catálogo) y
    luego maqueta. Avisos: hay piezas BGS de ejemplo (BGS llega en F3); el evento de E35 es inventado.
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
1. §SEGURO-DIN L1 (compuertas ⇒ PR) y luego L2. 2. Prototipo: entrada directa al panel del vendedor. 3. §PRECIO-EVIDENCIA:
comprobar el encendido; L2 con el sí del dueño. 4. §PRECIOS-AUTO PA-1a → PA-2. 5. «Precios por revisar» en dos
pestañas (FRENO-10..14). 6. Burbujas del binder (`API_CONTRACT_BINDER_BURBUJAS.md`). 7. §DECKS-POKEMON.
8. SPEI-L6-i, FRENO-S4-IMPUTA, LOTE5-MENORES. Marketplace (construcción): fuera de la cola hasta su «sí».

## 4 · Pendientes del dueño
Entrada del marketplace (A, B, C o A + B); las propuestas de precio libre de arriba y las preguntas de
`…_MARKETPLACE_INVENTARIO.md` §7; las tres del seguro (valen por defecto); confirmar que el interruptor de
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
