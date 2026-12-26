# Encargo: `seguridad-lead`, §MESA-VERSION segunda vuelta — atacar SOLO lo que cambió tras tu veredicto (módulo `buylist`: dinero)

Rol `seguridad-lead`. NO corriges código. Escribes SOLO tu sección de `docs/STATUS.md`, con veredicto de SEGURIDAD y de CALIDAD. Antes de nada lee ENTERO `/home/user/tcg-vault-mx/.claude/herramientas/_reglas_compuertas.md`.

## Dónde
- Copia compartida `/home/user/tcg-vault-mx/.claude/worktrees/mesa-version`, rama `claude/mesa-version`. Cabeza a medir: en el mensaje de arranque. **Tu diff es `git diff 283eed786e5750f555b0f6b39285d651d395483a <cabeza>`** (sin `docs/STATUS.md`): `283eed78` ya tiene veredicto de seguridad (APROBADO CON OBSERVACIONES, hoy) y NO se vuelve a medir entero.
- Tu carpeta `/tmp/claude-0/s/336600705582/scratchpad/sg-mesa2`; datos `/var/tmp/sg-mesa2-pg`; puertos: los del mensaje de arranque. UNA pila; compila la tienda solo si un ataque lo necesita.

## Qué cambió
Tu hallazgo MV-S8 (el mismo caso que MV-Q7 de calidad) volvió a sus dueños. El contrato (`docs/API_CONTRACT_MESA_VERSION.md`, apartado «Tras las compuertas») tiene ahora la regla 9: `revise-price` admite `manualPrice?: boolean`; con `true`, si la salida del monto tecleado ya no aplica ⇒ `409` (`details.reason:'MANUAL_PRICE_NOT_APPLICABLE'`), 0 escrituras y 0 correos; sin el campo o con `false`, como antes. La regla 10 es solo de pantalla (aviso al abrir una baja desde «Por pagar»). `backend` arregló además una prueba que dependía del minuto (`mesa-version.e2e-spec.ts`, S6).

## Paso 0 (si falla, PARA e informa)
`tsc` de servidor 0; `mesa-version.e2e-spec` 3 de 3 corridas; `patron-compra`, `no-llego-aprobada`, `buylist-pay-verdicts`: k/N. `git diff 3f9b8f89 <cabeza> -- backend/prisma` vacío. Lee el diff ENTERO y lista cada archivo: ¿algo fuera de lo declarado?

## Lo que atacas y mides (k/N)
1. **MV-S8 cerrado:** tus 3 caminos de la otra vez (apagar el modo, `shadow`, aparece precio) y la línea reaparecida, enviando `manualPrice:true`: `409`, línea idéntica a antes del acto, 0 correos, 0 bitácora de éxito. Con 20 rondas de carrera entre el cambio de modo (o la aparición del precio) y el envío: nunca queda guardado `condition_mismatch` con monto tecleado bajo la marca.
2. **El campo nuevo como arma:** `manualPrice:true` enviado SIN haber obtenido la marca, sobre: una fila normal con precio, una versión ya escrita, una línea sin oferta, `wrong_card`, una rechazada, una solicitud cerrada o pagada, la línea de otro vendedor. ¿Abre la salida tecleada donde la regla 1 no aplica, cambia un tope, guarda `version_mismatch` donde no toca, o filtra algo en el cuerpo del `409`? Valores raros (`"true"`, `1`, `null`, objeto) ⇒ `400` o ignorado, nunca `500`.
3. **Orden de errores:** el `409` nuevo sale ANTES que `OVER_VERSION_CAP`, `VERSION_ALREADY_SET`, `REVISION_ALREADY_RESOLVED` y el retorno idempotente, como dice la regla; ¿ese orden deja a un operador averiguar algo que antes no podía (precio de una versión, estado de otra línea)?
4. **Sin el campo, todo como antes:** las mismas llamadas a `revise-price` (sin `manualPrice` y con `false`) contra `283eed78` y contra la cabeza ⇒ mismas respuestas, estados, centavos y correos, en `off`, `shadow` y `on`. Repetir un envío a mano con éxito ⇒ `200` sin escribir.
5. **Pagar de más:** repite tu sorteo de secuencias (basta un tercio) con el campo presente al azar: 0 pagos por encima de lo llegado sin el «sí», 0 pagadas con baja viva.
6. **Calidad:** ¿la regla 9 quedó en UN sitio y legible?; 3 mutaciones de la regla y cuántas pruebas caen; la prueba S6 arreglada ¿sigue afirmando el plazo de cada correo y ya no depende del reloj?

## Añadido tras construir (contrato, líneas 80 a 86: léelas antes de atacar)
7. **Ratificado (línea 82):** `manualPrice:true` sin `received*` ⇒ el `409` de la regla 9, aun con versión guardada a mano, y antes que `VERSION_NOT_CONFIRMED`. ¿Ese atajo sirve para averiguar algo que antes no se podía o para saltarse una validación?
8. **Precisión del 17(b) (línea 83):** con «sin precio» congelado en la cotización, un precio posterior no cambia nada (`200`, `version_mismatch`); salir de `on` da `409` en ambos casos mientras la versión no esté guardada a mano (el arquitecto lo LEYÓ, nadie lo ejecutó: mídelo). ¿Queda algún camino en que se guarde un monto tecleado bajo la marca cuando la referencia ya existe y pagaría distinto?
9. **Regla 11 (solo pantalla):** tras el `409` el panel ya no envía. Es defensa de pantalla: confirma que el servidor NO depende de ella (una segunda llamada sin `manualPrice` es una baja normal, con su motivo, que pide el «sí» del vendedor y nunca paga más de lo ofrecido).

## Entrega
Tu sección de `docs/STATUS.md`: sustituye, no crezcas (tope 150 líneas; `bash scripts/check-doc-size.sh` rc=0). Commit `[skip ci]` SOLO de esa ruta, sin `push`. Di de MV-S8: CERRADO o SIGUE, con su medida; MV-S9, MV-S10 y MV-T1 siguen abiertos. Hallazgos nuevos desde `MV-S11`. No pierdas los ids abiertos de tu sección. Limpieza con `ls`, `ps` y `lsof` pegados.

## Informe (≤ 10 líneas)
VEREDICTO de seguridad y de calidad de la cabeza nueva, y si algo condiciona publicar; paso 0; puntos 1 a 9 con k/N; hallazgos nuevos; lo NO MEDIDO; SHA de tu commit; limpieza.
