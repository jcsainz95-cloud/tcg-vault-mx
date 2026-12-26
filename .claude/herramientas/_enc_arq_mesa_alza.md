# Encargo: `arquitecto`, §MESA-ALZA — que la mesa de compra avise ANTES de pagar más de lo pactado, y que el tope de quien atiende valga también al aprobar (módulo `buylist`: DINERO)

Rol `arquitecto` (sin Bash: yo mido tamaños y commiteo). Lote NUEVO, solo diseño. Escribes SOLO un anexo nuevo `docs/API_CONTRACT_MESA_ALZA.md` (corto: frases de regla, como `docs/API_CONTRACT_MESA_VERSION.md`, 68 líneas) y UNA entrada al final de `docs/DECISIONES.md` (≈1,440 líneas: solo Grep y Edit al final; convención `## §LOTE · título (fecha; …)` + viñetas). No toques código, `docs/STATUS.md`, `docs/API_CONTRACT.md` ni `PROJECT.md` (está en 12,273 de 12,288 B; la regla de negocio ya está escrita ahí, líneas 14-15).

## Dónde
Copia `/home/user/tcg-vault-mx/.claude/worktrees/mesa-alza`, rama `claude/mesa-alza` (nace de la cabeza de la mesa de compra, `283eed78`: lo publicado + los arreglos que esperan turno + cartas con patrón + §MESA-VERSION). Rutas ABSOLUTAS de esa copia; no escribas en ninguna otra. §MESA-VERSION está ahora mismo en revisión de calidad y seguridad: si encuentran algo que toque este lote, te lo paso.

## Los tres hallazgos (todos en «Solicitudes de venta», `/admin/m5`; ninguno nace de un lote reciente: ya existían)
1. **PC-S1 (`seguridad-lead`, MEDIO; medido en su pila, 1/1):** una cuenta de operador (`vault_operator`) marca que llegó una versión más cara y la línea queda `aprobada` al precio de esa versión sin pasar por su tope de ofertas. Con tope 2000, una línea cotizada en 1667 quedó aprobada en 450000. El tope (`BUYLIST_OPERATOR_OFFER_CAP_CENTS`) solo se lee al emitir la oferta (`backend/src/modules/buylist/buylist.service.ts:7678`; otras lecturas en `:4427`, `:5431`, `:7239`). Pagar (`pay-spei`) con cuenta de operador da 403: sigue siendo solo del súper-admin. La bitácora del `approve` (`backend/src/modules/buylist/admin-buylist.controller.ts:679-694`) no guarda ni la versión marcada ni el monto cuando se aprueba al pactado.
2. **PC-Q1 (`qa`, MEDIA; medido en navegador real):** la mesa no enseña cuánto vale cada versión ni avisa que, si la marcada vale más, se paga más. Línea pactada en 2080, se marca «Normal», el aviso solo dice que si vale menos el vendedor decide en 7 días, el botón sigue diciendo «Aprobar al pactado» (`frontend/messages/es.json:4564`), la barra de abajo sigue enseñando 2080 y al aprobar queda en 30000.
3. **Dicho por `frontend` al construir §MESA-VERSION (NO medido por ninguna revisión):** una carta marcada «No llegó» que sí llega en una versión que vale MÁS se aprueba al precio de esa versión sin avisar. La regla 8 de §MESA-VERSION solo cubre «vale menos».

## Lo que ya está decidido (no se re-pregunta)
- `PROJECT.md:14`: el operador hace «ofertas de buylist **hasta su tope** (dial M10)»; `:15`: el súper-admin «autoriza ofertas sobre tope». Regla de conflicto: PROJECT.md > contrato > código.
- `docs/DECISIONES.md:1071`: «vale más ⇒ se paga el de la versión recibida sin consentimiento (tope del operador aplica)». O sea: pagar más cuando llega algo que vale más es regla vigente; lo que falta es que el tope se aplique y que se VEA antes de aprobar.
- `docs/API_CONTRACT_PATRON_COMPRA.md:12`: el alza usa `min(oferta, mercado)` congelados al cotizar. HECHOS:28-29 (dueño): un bounty nunca paga más que el mercado.
- En la publicación de cartas con patrón se le pregunta al dueño, con defecto «Sí»: «Cuando quien atiende la mesa marque una versión más cara y el pago suba por encima de su tope de ofertas, ¿debe pasar por ti antes de quedar aprobada?». Diseña para el «Sí».

## Qué decides (con razones; no te dicto la solución)
1. **Contra qué se compara el tope al aprobar** (¿la línea, el bruto de la solicitud, lo ya aprobado en ella?) y que sea LA MISMA regla que al emitir la oferta: lee las cuatro lecturas del tope y di qué compara cada una. Una sola regla, no dos. Di qué pasa con el orden de los actos (aprobar varias líneas una tras otra, bajar y volver a subir) para que no se rodee.
2. **Qué pasa cuando un operador rebasaría el tope:** qué responde el servidor, que no escriba nada, qué ve el operador y cómo lo termina el súper-admin. Prefiere no añadir estados ni columnas; si de verdad hace falta cambiar `schema.prisma`, dilo con su porqué (una migración aplicada en producción no se puede cambiar).
3. **Que se vea ANTES de aprobar, para todo rol:** qué dice la fila, el botón y la barra «Bruto − Envío = Se deposita (estimado)» cuando la versión marcada vale más que lo pactado. Mira qué datos recibe ya cada rol (`versions[].offerCents`, `frontend/src/types/contract.ts:3835`; `frontend/src/app/[locale]/(admin)/admin/m5/M5View.tsx`, `ReceivedVersion.tsx`) y di si hace falta algo del servidor. Si el operador hoy NO recibe esos montos, no se los abras sin decirlo.
4. **¿Hace falta un paso de confirmación** cuando sube (también para el súper-admin), o basta con que el botón y la barra digan la cifra? Decide lo mínimo que impida aprobar un alza sin haber visto el número.
5. **La «No llegó» que llega más cara:** ¿la cubren las reglas 1 a 4 o necesita regla propia? Di qué hace hoy el servidor (regla 8 de §MESA-VERSION, `reviseReappeared`, `planReappeared`).
6. **Bitácora:** qué guarda toda aprobación (versión declarada, recibida, ofertado, aprobado), con qué claves; sin datos personales.
7. **Que no haya otro camino de alza:** revisa si alguna otra acción de la mesa sube lo que se paga sin pasar por el mismo punto. Con «Precios con evidencia» en «Activa», confirma que una versión más cara SIN precio comprobado no puede subir nada. Este lote aplica en todos los modos.
8. **Textos** nuevos en español e inglés, exactos; los existentes cítalos de `frontend/messages/es.json` con su línea (Grep; no lo abras entero).

## Forma del documento
Secciones: el problema (con los tres hallazgos y sus números), Regla (numerada), Respuestas y errores, Señales para la pantalla, Textos, Bitácora, Supuestos (medir ANTES; si fallan, PARAR; con quién los mide), Aceptación (numerada, cada criterio con su «Rojo»: qué se quita para que la prueba falle), Pruebas previas que no deben cambiar, Fuera, Preguntas al dueño (cada una con su valor por defecto, que no frene). Cita `fichero:línea` y di de qué SHA son.

## Cuidados
- Dinero en centavos enteros. Este lote no cambia lo que la tienda cotiza ni ofrece, ni cuánto vale cada versión: cambia quién puede aprobar un alza y qué se ve antes.
- No inventes nombres de pantalla. No afirmes nada que no leíste: lo que no puedas comprobar leyendo va a «Supuestos» con quién lo mide.
- Si ves un caso de dinero que tu diseño deja pasar (pagar de más sin que nadie vea el número, o sin pasar por el tope), no lo tapes: escríbelo en «Supuestos» o como pregunta al dueño con su defecto.
- ⛔ Read completo de archivos de más de 120 líneas (Grep y Read con offset/limit); nunca abras enteros `frontend/src/lib/api.ts`, `frontend/messages/es.json`, `en.json`, `fixtures.ts`.
- NO MEDIDO por nadie: si en la tienda real hay cuentas de operador atendiendo la mesa. No lo des por sabido.

## Informe (≤ 12 líneas)
Qué decidiste en cada punto 1 a 8 y por qué (una línea cada uno); si hace falta servidor, pantalla o las dos; si toca `schema.prisma` (se espera que no); supuestos por medir y por quién; criterios de aceptación (cuántos y cuáles son de navegador); preguntas al dueño con su defecto; el caso de dinero que más te preocupa que quede abierto; lo NO MEDIDO.
