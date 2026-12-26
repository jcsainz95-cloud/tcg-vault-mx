# Encargo: `qa`, §PATRON-COMPRA — cartas con patrón (Poké Ball, Master Ball) en la compra de cartas a clientes (módulo `buylist`: toca dinero)

Rol `qa`: revisas el diff, corres pruebas y recorres las pantallas en navegador real contra una pila real tuya. NO corriges código. Escribes SOLO tu sección `## QA` de `docs/STATUS.md`. Antes de nada lee ENTERO `/home/user/tcg-vault-mx/.claude/herramientas/_reglas_compuertas.md` (reglas duras; 28 líneas).

## Dónde
- Copia compartida `/home/user/tcg-vault-mx/.claude/worktrees/patron-compra`, rama `claude/patron-compra`. Cabeza a medir, base del lote y lo publicado: vienen en el mensaje de arranque. El diff del lote es `git diff <base del lote> <cabeza>`; la rama trae además otros lotes ya revisados que esperan publicación (no son tu encargo).
- Tu carpeta `/tmp/claude-0/s/336600705582/scratchpad/qa-patron`; datos de Postgres `/var/tmp/qa-patron-pg`; puertos SOLO 61000-61499. UNA sola pila (API + tienda + Postgres + Redis). El «antes» se mide con una segunda instancia SOLO del backend de la base del lote, o por lectura; no compiles dos tiendas.
- Tus capturas: `/tmp/claude-0/s/336600705582/scratchpad/patron-capturas-qa` (no las borres). Las de `frontend`: `/tmp/claude-0/s/336600705582/scratchpad/patron-capturas` (míralas; son de la tienda simulada).

## Qué es
Una carta puede venderse a la tienda en versión con patrón. Antes del lote: el correo al vendedor llamaba «De liga» al patrón; la mesa («Solicitudes de venta», `/admin/m5`) solo dejaba completar «Normal» en una línea declarada con patrón y mandaba `receivedProductId:null`; el servidor lo lee como «llegó la normal» y abre una baja al vendedor (o sube el pago sin su «sí» si la normal vale más); el portal del vendedor no veía el cambio de patrón. Contrato: `docs/API_CONTRACT_PATRON_COMPRA.md` (39 líneas; léelo ENTERO: regla 9a-9d, DINERO, criterios 17 a 19). El cálculo del dinero NO cambia (dicho por `backend` y leído por el orquestador en el diff): tú lo MIDES.
Lo que nadie ha medido todavía y es lo principal de tu encargo: **la pantalla real contra el servidor real**. `backend` midió por HTTP; `frontend` midió con la tienda simulada.

## Paso 0 (si algo falla, PARA e informa)
`tsc` de servidor y de tienda 0; `patron-compra.e2e-spec` y `buylist-version-names.spec`; vitest de `admin/m5`, del portal `buylist/requests` y de `lib/buylist-version`; paridad de claves es/en (el lote no añade textos). Di k/N y duración.

## Lo que mides (cada punto con k/N; navegador real en es y en, a 390 y a 1280 de ancho)
1. **Criterios 17, 18 y 19 del contrato**, uno por uno: conforme / no conforme / NO MEDIDO.
2. **De punta a punta con servidor real**, una línea declarada con patrón (usa dos patrones de la misma carta y su versión normal, con precios congelados distintos): el vendedor la declara en su flujo de venta ⇒ llega a la mesa ⇒ en la mesa:
   a. llega lo declarado: «declarado» marca el patrón; se elige; «Aprobar al pactado» ⇒ `aprobada` al ofertado, sin baja ni correo de versión; en la red viaja el `productId` del patrón declarado;
   b. llega la normal: se elige «Normal» ⇒ viaja `null` ⇒ baja `version_mismatch` si vale menos; el correo y el portal nombran «… · Poké Ball» contra «… · Normal» (nunca «De liga»); el vendedor acepta y rechaza (los dos caminos) y lo pagado cuadra;
   c. llega el otro patrón, más barato y más caro: baja con «sí» o alza; correo y portal nombran los dos patrones por su nombre;
   d. la normal vale MÁS que el patrón y se elige «Normal»: ¿qué ve quien atiende ANTES de aprobar?, ¿sabe que va a pagar más? Di la fricción.
   En cada caso: estado de la línea, centavos, texto exacto del correo (léelo donde tu pila local lo deje; sin proveedor real) y del portal, y que `pay-spei` paga la suma exacta.
3. **El dinero no cambia:** mismas entradas (`receivedProductId` igual) contra la base del lote y contra la cabeza ⇒ mismos estados y mismos centavos, en `off`, `shadow` y `on` de «Precios con evidencia» (la regla 9 rige en TODOS los modos). Mínimo los casos 2a y 2b en cada modo.
4. **Línea declarada con patrón que aún no se recibe:** el portal NO debe decir que llegó otra versión ni pintar diferencia; la mesa no trae nada elegido de antemano.
5. **Lo que no es patrón no cambia:** liga declarada y llega normal; normal declarada y llega liga; cambio de idioma: mismos textos de mesa, portal y correo que en la base. Y el desempate 9c: dos ligas distintas del mismo idioma ⇒ nombres distintos y iguales entre correo, portal y selector («Inglés · De liga (Prize Pack) · {rótulo}»; último recurso «(ref. N)»).
6. **9d con la memoria fría:** reinicia la API y abre la mesa: una liga congelada que no es la declarada ni la recibida ¿sale en el selector? Compáralo con la base del lote (ahí, dicho por el arquitecto leyendo código, a veces no salía).
7. **Entre un despliegue y otro** (servidor y tienda no se publican en el mismo segundo): tienda nueva con servidor de la base ⇒ ¿se comporta como hoy, sin romperse? Tienda vieja con servidor nuevo: por lectura del código de la base (`frontend/src/app/[locale]/(admin)/admin/m5/ReceivedVersion.tsx` en la base del lote); di si lo mediste o lo leíste.
8. **Uso real (UX):** a 390 la mesa ya se desplazaba en horizontal (previo); a 1280 «Master Ball» baja a una segunda fila; nombres largos del desempate; foco y teclado en el selector; textos en español claro; coherencia con `docs/DESIGN_SYSTEM.md`. `frontend` anotó: el portal no nombra el patrón declarado si no hay diferencia. Di la fricción aunque no sea defecto.
9. **Pruebas del lote:** ¿cada criterio tiene prueba que falle si se rompe? 4 mutaciones tuyas en TU carpeta (dos de servidor, dos de pantalla) y cuántas pruebas caen. El interruptor `tcg.mock.buylistPattern` (`frontend/src/lib/api/buylist-pattern-mock.ts`): ¿hace algo en la tienda compilada sin simulación? El censo E2E (`./scripts/check-e2e-skip-census.sh`) rc=0.

## Entrega
- Tu sección `## QA` de `docs/STATUS.md` en la copia compartida: sustituye, no crezcas (tope 150 líneas; hoy 148; `bash scripts/check-doc-size.sh` rc=0). Commit `[skip ci]` SOLO de esa ruta, sin `push`. Hallazgos con id `PC-Q1…`, severidad, rol dueño y fecha.
- Limpieza: tus procesos por PID, tu carpeta y tus datos borrados (`rm -rf` con ruta literal, sin barra final), con `ls`, `ps` y `lsof` pegados.

## Informe (≤ 14 líneas)
VEREDICTO (APROBADO / CON OBSERVACIONES / RECHAZADO) y si algo condiciona publicar; paso 0; criterios 17 a 19; casos 2a-2d con centavos; dinero frente a la base por modo; puntos 4 a 7; UX; mutaciones; hallazgos nuevos con id; lo NO MEDIDO; SHA de tu commit; limpieza.
