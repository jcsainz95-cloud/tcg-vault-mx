# Encargo: `seguridad-lead`, §MESA-ALZA — subir un pago de cualquier forma (módulo `buylist`: DINERO)

Rol `seguridad-lead` (tech lead + ataque + defensa). NO corriges código. Escribes SOLO tu sección de `docs/STATUS.md`. Antes de nada lee ENTERO `/home/user/tcg-vault-mx/.claude/herramientas/_reglas_compuertas.md`.

## Dónde
- Copia `/home/user/tcg-vault-mx/.claude/worktrees/mesa-alza`, rama `claude/mesa-alza`. Cabeza a medir: en el mensaje de arranque.
- Tu alcance: `git diff f4c4a553 <cabeza>` (sin `docs/STATUS.md`). «Antes» = `5c9e3bb9` (lo que estará publicado cuando este lote salga).
- Contrato: `docs/API_CONTRACT_MESA_ALZA.md` (108 líneas: léelo ENTERO). De `docs/API_CONTRACT_MESA_VERSION.md`, solo las reglas 8, 9 y 12 (Grep).
- Tu carpeta, datos y puertos: en el mensaje de arranque. Solo servidor (no compiles la tienda); el «antes», con una segunda instancia del servidor en `5c9e3bb9`.

## Qué es
En la mesa de compra, cuando llega una versión que vale MÁS que la pactada, el servidor publicado guarda y paga el valor de la versión sin confirmación y sin mirar el tope de la cuenta de operador. El lote pone: tope del operador también al subir un pago (`403 OVER_OPERATOR_CAP`, contra el bruto de la solicitud, que nunca resta); confirmación de la cifra exacta para TODO rol (`409 PRICE_INCREASE_NOT_CONFIRMED` y `expectedApprovedCents`); «Aprobar» dice qué baja vio (`expectedRevisionProposedAt`); y la bitácora de «Bajar precio» anota lo guardado. Tu trabajo: conseguir que se guarde o se pague de más sin pasar por esos frenos.

## Paso 0 (si falla, PARA e informa)
`tsc` del servidor 0; las suites nuevas del lote 3 corridas seguidas; `mesa-version`, `patron-compra`, `no-llego-aprobada`, `price-evidence-l4`, `buylist-pay-verdicts`; unitarias de `buylist`. Lee el diff ENTERO.

## Lo que atacas y mides (k/N; di los centavos)
1. **Operador sobre su tope, por todos los caminos:** `approve` con y sin `received*`, con versión ya escrita, `adjust` con monto tecleado, `receive` con `items` (todas las líneas juntas y de una en una), «No llegó» que reaparece más cara; alzas partidas en varias chicas; rechazar o bajar otras cartas para abrir espacio; con la oferta ya sobre el tope; sin oferta; borde exacto del tope. Invariante: ninguna línea queda con más que su pactado por obra de un operador si el bruto de la regla 2 pasa del tope.
2. **Confirmación, todo rol:** ninguna `200` en alza sin `expectedApprovedCents` igual a lo GUARDADO. Cambiar la versión entre el `409` y el segundo envío; confirmar la cifra de OTRA línea; tipos forjados (cadena, decimal, negativo, enorme, arreglo); campos de más en el cuerpo. La excepción del contrato (monto tecleado fuera del ciclo): ¿se puede colar dentro del ciclo o con baja aceptada?
3. **Nada a medias:** tras cada `403` y `409`, foto de la base antes y después: ni versión, ni monto, ni total, ni correo, ni bitácora; `pay-spei` sigue frenado.
4. **Carreras y orden (reglas 10 y 12 de la mesa):** dos alzas a la vez que caben solas y no juntas; alza contra «Bajar precio», contra el «sí» o el «no» del vendedor, contra `pay-spei`, contra cancelar; súper-admin que cambia el monto mientras el operador repite uno ya aprobado (criterio 16b). Forzado y sin forzar (100 rondas). Y secuencias al azar de actos (≥ 200 secuencias) en `off`, `shadow` y `on`, comprobando en cada paso: nunca se guarda más que el pactado sin tope y confirmación; nunca se paga más que lo aprobado; 0 `409` falsos en actos que no cruzan con nadie; mismo resultado que `5c9e3bb9` en todo lo que no es un alza.
5. **La baja que la persona vio (regla 11):** `null` contra ausente; fechas forjadas (futura, de otra línea, con otra zona o precisión, mal formada); repetir tras cancelar (¿reenvía correos o reescribe?); con baja aceptada, rechazada o vencida. ¿Sirve el campo para retirar una baja que no se vio, o para saltarse el candado de la regla 12?
6. **Bitácora (reglas de «Bitácora» y 12):** el `after` sale de lo guardado y no del cuerpo; sin nombre, correo ni CLABE; un `403`/`409` no escribe bitácora.
7. **Lo que aprende el operador:** dentro del `403`/`409` solo lo que el contrato declara (lo que vale la versión de ESA línea y el neto proyectado). ¿Puede sondear el valor de versiones o de solicitudes ajenas pidiendo alzas a propósito? ¿IDOR con `itemId` de otra solicitud o de otro estado?
8. **Mezcla durante la publicación:** pantalla de antes con servidor nuevo y pantalla nueva con servidor de antes: ¿alguna combinación deja pagar de más o deja a la mesa sin salida?
9. **El hueco que el contrato deja fuera** (INE y tope por solicitud sobre el total tras un alza, lote siguiente): NO es hallazgo de este lote. Di solo si este lote lo agranda, y mide S7 con el lote puesto.
10. **Calidad (tech lead):** tamaño y claridad de `itemDecision`; duplicación entre `approve`, `adjust` y `receive`; orden de errores igual al del contrato; pruebas que dependan del reloj. 5 mutaciones tuyas (quitar el tope en `approve`; `>=` en el borde; sumar solo las líneas que hoy cuentan; evaluar `403`/`409` fuera del candado; tratar `null` como ausente) y cuántas pruebas caen.

## Entrega
Tu sección del tablero: sustituye, no crezcas (tope 150 líneas; `bash scripts/check-doc-size.sh` rc=0). Commit `[skip ci]` SOLO de esa ruta, sin `push`. No pierdas los ids abiertos de tu sección. Hallazgos nuevos desde `MA-S1`, cada uno con gravedad, rol dueño y si CONDICIONA publicar. Limpieza con `ls`, `ps` y `lsof` pegados.

## Informe (≤ 14 líneas)
VEREDICTO de SEGURIDAD y de CALIDAD, y si algo condiciona publicar; Paso 0; puntos 1 a 10 con k/N y centavos; hallazgos nuevos; lo NO MEDIDO; SHA de tu commit; limpieza.
