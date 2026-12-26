# Encargo: `arquitecto`, lote §CONSOLAS-ANCLA con §MESA-VERSION — añadir L4-Q5 y poner las citas al día (toca dinero: `buylist`)

Eres un agente nuevo. Rol `arquitecto` (sin Bash). Copia: `/home/user/tcg-vault-mx/.claude/worktrees/consolas-ancla` (rama `claude/consolas-ancla`, cabeza `ca12ca27ef8c12b48f74f73cee15f039c321d7c8`). Escribes SOLO `docs/API_CONTRACT_MESA_VERSION.md`, `docs/API_CONTRACT_CONSOLAS_ANCLA.md` y, al FINAL del archivo, tu entrada en `docs/DECISIONES.md` (≈420 KB: solo `Grep` + `Edit`, jamás entero). Ningún otro archivo (los demás contratos están en su tope). Yo (orquestador) mido tamaños, compruebo cada cita y commiteo.

## Por qué
Los dos contratos se escribieron el 24 de diciembre sobre el código de entonces («líneas de `24b51476`»). Desde entonces la rama recibió lo publicado hasta la PR 222 (entre otras: baja aceptada, «No llegó» aprobada, referencia de versiones hermanas) y los arreglos cuarto, quinto y sexto de «Precios con evidencia». Hay que (1) añadir un hallazgo nuevo y (2) comprobar que lo escrito sigue valiendo.

Lee primero ENTEROS `docs/API_CONTRACT_MESA_VERSION.md` (32 líneas) y `docs/API_CONTRACT_CONSOLAS_ANCLA.md` (58 líneas).

## Punto 1 (DINERO): L4-Q5, la carta marcada «No llegó» que luego llega en una versión menor
Hallazgo de `qa` del 26 de diciembre (medido con «Precios con evidencia» en `on`, 10/10): una carta marcada «No llegó» que después llega en una versión que hoy cotiza menos (declarada 37080, la que llega cotiza 6112).
- Aprobarla como la que llegó ⇒ `409 ITEM_FINAL`, sin baja ni pago. El motivo que lee quien atiende («la carta ya quedó cerrada») no es el verdadero.
- Lo único que pasa es aprobarla como la DECLARADA, que paga lo declarado (37080): la tienda pagaría de más.
- Tras una baja automática y «No llegó»: `422 OVER_VERSION_CAP` y el ajuste da `409`: no se puede pagar (ya declarado en la regla 4 de §NO-LLEGO).
- NO MEDIDO: el mismo caso con el modo apagado.
Decide la regla dentro de §MESA-VERSION: cómo se paga esa carta por la versión que de verdad llegó (nunca más que lo que esa versión vale ni más que lo ofertado, y con el «sí» del vendedor si es una baja), o por qué no se puede y qué debe leer quien atiende la mesa. Deja criterios de aceptación con su «Rojo» y di quién construye cada uno. Cruza tu regla con las de §NO-LLEGO que ya están publicadas (búscalas con `Grep` en `docs/` por «NO-LLEGO»): ninguna puede quedar contradicha.

## Punto 2: citas y supuestos al día
- Cada `fichero:línea` de los dos contratos: compruébalo contra el código de HOY en esta copia y corrige el número (o la regla, si el código cambió de forma que la regla ya no encaja). Cambia la frase «líneas de `24b51476`» por «líneas de `ca12ca27`».
- Di si alguna regla o criterio quedó cumplido o roto por lo publicado después del 24 (en especial lo de la mesa: «Bajar precio», baja aceptada, «No llegó» aprobada, lo que se deposita al vendedor).
- Los supuestos S1 a S4 de §MESA-VERSION siguen siendo «medir ANTES» para quien construya; añade los que tu regla nueva necesite.

## Reglas
- Lotes chicos: no añadas alcance que no sea L4-Q5 y poner al día. Si ves otra cosa, dila en el informe como aparte.
- Cada nombre de código o de pantalla que cites tiene que existir, con `fichero:línea`. Lo que no puedas leer, escríbelo como «MEDIR» con a quién le toca.
- Prohibido leer enteros archivos de más de 120 líneas: `Grep` y `Read` con `offset`/`limit` (`buylist.service.ts` pasa de 10,000 líneas). Nunca abras enteros `frontend/src/lib/api.ts`, `frontend/messages/es.json`, `frontend/messages/en.json`.
- Decisiones del dueño que rigen y no se re-preguntan (`HECHOS.md:28-29`): el bounty nunca paga más que el mercado; con bounty y sin mercado se paga el bounty completo.
- Repo público: sin nombres de personas ni correos. Las cifras de los criterios son de prueba.
- Los dos anexos no tienen tope del repositorio, pero no los infles: lo nuevo, compacto.

## Informe (≤ 12 líneas)
La regla de L4-Q5 en dos líneas; ids de reglas y criterios nuevos; citas corregidas (cuántas) y reglas que ya no encajan (cuáles); qué construye `backend` y qué `frontend`; supuestos a medir antes; pregunta al dueño nueva si la hay (con su valor por defecto); líneas de cada anexo antes y después; lo NO MEDIDO.
