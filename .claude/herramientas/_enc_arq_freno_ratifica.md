# Encargo: `arquitecto` · §FRENO-RETENCION (COR-S6) — ratificar lo construido y decidir un hueco de dinero antes de las compuertas

Sin Bash: yo mido, leo tu diff ENTERO y commiteo. No toques código ni `docs/STATUS.md`.

## Dónde
- Copia `/home/user/tcg-vault-mx/.claude/worktrees/freno-retencion` (rama `claude/freno-retencion`, cabeza `36e8f78fe407ed9f61fe87f4984ab09805299ca0`, ya subida). No escribas en la copia principal.
- Tus rutas: `docs/API_CONTRACT_FRENO_RETENCION.md` (hoy 60 líneas, 8,523 B; tope de esta ronda: 68 líneas y 10,000 B) y UNA línea en `docs/DECISIONES.md` (≈450 KB: solo `Grep` + `Edit`, junto a las del freno).

## Lee antes
El anexo ENTERO (60 líneas). En `docs/STATUS.md`, la sección «Backend (backend)» (≈ líneas 129 a 137): lo que el constructor dejó «Por ratificar» y su «Hueco». Del código (por tramos): `backend/src/modules/pricing/price-review.service.ts` líneas 143 a 266 (`judgeVariants`, `reportBrakeFailures`, `writeBrakeFailure`) y 296 a 432 (`recordArbiterDecision`); `backend/src/modules/spend-alerts/spend-digest-sections.ts` (`changeLine`, `brakeFailures`, `stuckBlock`); en pruebas, `backend/test/card-link-plan.spec.ts` líneas 466 a 474 y `backend/test/lock-keys.census.spec.ts` (el renglón de `PRICE_REVIEW_GATE_NAMESPACE`).

## A. Ratifica o corrige, punto por punto (si corriges: qué cambia y con qué criterio y ROJO)
1. **Un reintento no toca un caso nacido después de su decisión** (`price-review.service.ts:309-311`): en una ronda, si el caso vigente nació después de `judgedAt`, la ronda ni lo cierra ni lo sustituye.
2. **Singular del aviso `run`** («…no pudo correr para 1 precio; puede estar publicado sin revisar.» y su inglés): el anexo solo da el plural.
3. **Fila `unheld` sin base conocida**: el renglón dice «mercado → MX$…» (sin el «de») (`changeLine`).
4. **Dónde salen los errores del servidor**: ya no en `price-ingest` ni `auto-link`; los escribe `reportBrakeFailures` con el origen delante, y hay un TERCER final que el anexo no trae: «no había retención que poner» (falló, sin caso y sin nada que abrir).
5. **Pruebas existentes tocadas** (FR-3 solo deja añadir `$transaction` y `$executeRaw` a un doble): `card-link-plan.spec.ts:466-474` cambia el doble literal por una instancia del prototipo de `PriceReviewService` con `recordArbiterDecision` doblado (ningún `expect` cambia; medido: 0 líneas con `expect` quitadas); el censo de candados gana un espacio de llaves.
6. **Variante cuyo propio juicio lanza** (`reportBrakeFailures`, `if (!state || !v) continue`): queda el error en el servidor pero NO hay fila `pricing.brake_failed`, tenga o no caso vigente, así que el resumen de las 8:00 no la cuenta. §2 dice «`held`: la variante tiene caso vigente». ¿Vale sin fila?
7. **Fila ilegible**: una fila `pricing.brake_failed` mal formada hace lanzar a todo el bloque C («sin datos legibles»). Di si es lo querido (como el bloque A) o si debe saltarse esa fila.

## B. Hueco de dinero (decide tú la salida; no te la dicto). Regla, criterio con su ROJO, y si pide código de `backend`
**Una decisión vieja suelta una retención que otra corrida más nueva acababa de confirmar.** Corrida con rondas: lee y decide «mercado asentado» (`openCase=false`), su escritura falla, espera 5 s o 30 s. En esa espera otra corrida lee datos MÁS NUEVOS de la misma variante, ve el salto con el MISMO candidato del caso vigente y, como es el mismo candidato, no escribe nada (`:348-351`). La ronda reintenta con su decisión vieja y cierra el caso (`:323-332`; la guarda del punto 1 no aplica porque el caso es anterior). La variante queda sin retención hasta el barrido siguiente: la venta lee el precio que el freno retenía (puede ser una baja falsa). Lo declaró el constructor leyendo el código; NO está reproducido. Exige un fallo de base y dos corridas sobre la misma variante en ≤ 35 s. R1 dice «nunca deja una variante con menos retención que antes del intento» y R3 «se repiten… con la misma base y decisión».
Además, dilo en una línea: el cierre suelto por «mercado asentado» va fuera del candado por variante de R4 (R4 habla de «cerrar + alta»); ¿es lo querido?

## Reglas
- Dinero en centavos enteros. Nada que solo se pueda saber leyendo producción (NO MEDIBLE). Sin migración.
- Lo que el dueño ya decidió no se le vuelve a preguntar; si una salida pide una decisión suya NUEVA, va al §6 con su defecto y me lo dices aparte.
- No renumeres criterios; los nuevos siguen desde FR-11. Cita `fichero:línea` de lo que afirmes.

## Informe (≤ 10 líneas)
Qué ratificaste tal cual; qué corregiste; la salida de B (y si la construye `backend` antes de las compuertas, con qué criterio); líneas y bytes del anexo según tu cuenta; preguntas nuevas al dueño, si las hay; lo que NO pudiste decidir.
