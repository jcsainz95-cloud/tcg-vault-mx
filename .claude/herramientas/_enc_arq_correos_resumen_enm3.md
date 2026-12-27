# Enmienda 3 a §CORREOS-RESUMEN: lo que dejó la construcción (anexo `docs/API_CONTRACT_CORREOS_RESUMEN.md`, `aa2bdd9e`)

Rol `arquitecto` (sin Bash). Copia `/home/user/tcg-vault-mx/.claude/worktrees/correos-resumen`, rama `claude/correos-resumen`, cabeza `ee1088bb` (ya construido por `backend`; subido). ⛔ No escribas en la copia principal. Lee ENTERO el anexo (87 líneas) y las últimas 16 líneas de `docs/DECISIONES.md`. Lo construido: `backend/src/modules/spend-alerts/spend-digest.service.ts` (desde `run`, ≈línea 96, hasta `recoverMissing`), `spend-digest-sections.ts` (214 líneas), `spend-alert.mail.ts:287-345`, `pricing/price-review.service.ts:239-355`, `jobs/scheduler.service.ts:383-394`.

El diseño se queda. Son siete casos que salieron al construir: decide cada uno; no te dicto la solución. Si un caso se resuelve diciéndolo como límite, dilo con las palabras que leerá el dueño.

## 1. Una prueba fuera de la lista cerrada quedó en rojo
`backend/test/sealed-display-guard.spec.ts:295-300` trae en su lista de permitidos una línea de `price-review.service.ts` (`const name = card ? …`, la del correo suelto) que el lote borró: 1 roja de 12,102 unitarias. El §7 es lista cerrada. Decide si entra y qué puede cambiar ahí exactamente. Mira también si la línea nueva que pinta la carta en el bloque A (`spend-digest-sections.ts`, el `Map` de `releasedBlock`) debe quedar justificada en ese candado o no (lee su cabecera, líneas 1-40: qué protege).

## 2. Con 6 liberados el renglón dice «Los otros 1 también quedaron publicados.»
Es el texto literal del §5 (inglés: «The other 1 were published too.»). Escribe el texto exacto para cuando sobra uno.

## 3. Ventas ilegibles y sin alertas: el día se queda en `failed` aunque haya bloques
`spend-digest.service.ts` (busca `sin avisos y la línea de ventas no se pudo leer`): lanza ANTES de leer A, B y C. Con el reintento nuevo eso se repite cada hora durante 8 días, sin aviso, y los liberados, vendedores y sin asentarse de ese día ya no salen por ningún otro correo. El §3 dice que el resumen sale si hay cualquiera de ellos. Di qué recibe el dueño en ese caso.

## 4. El nombre del negocio es texto libre
El §5 dice ⛔ sin teléfono ni correo en el bloque B. El campo «Nombre del negocio» del formulario lo escribe el vendedor: si ahí pone un teléfono o un correo, sale en el renglón (cortado a 60 y escapado). Decide: regla o límite escrito.

## 5. El reintento puede mandar el resumen antes de su hora
`spend-digest-retry` (`0 9-23 * * *`, fijo) corre el mismo `run({})`, que INSERTA el día de ayer. Si `SPEND_DIGEST_CRON` estuviera puesto después de las 09:00, el resumen saldría a las 09:00 y no a su hora (leído en el código por `backend`; el valor en producción es NO MEDIBLE; el dueño dice que le llega a las 8 AM). Decide: regla o límite escrito en §8.

## 6. La primera corrida tras publicar reenvía días viejos
`retryOlderDays` manda todo día `failed` de los 7 anteriores. Hasta hoy un `failed` solo se reenviaba a mano. Cuántos `failed` hay en producción es NO MEDIBLE. Decide si se evita o se le dice al dueño en §8 qué puede llegarle el primer día.

## 7. Lo que `backend` eligió donde el anexo callaba (ratifica o corrige)
(a) cierre y fila en una transacción normal con escritura condicionada, no `SERIALIZABLE` (el candado `serializable-retry.guard` fija 37 llamadores); (b) `entityType='PriceReviewCase'` en las filas `pricing.hold_stuck`; (c) título de un bloque recuperado de otro día: `{título} (del {fecha})` / `{title} (for {date})`; (d) «Lo que faltaba» va justo después de «Falta una parte», antes de Ventas.

## Dónde escribes
El mismo anexo (tope nuevo: 100 líneas y 14,500 B; hoy 87 y 12,200) y AÑADE un renglón a la entrada §CORREOS-RESUMEN de `docs/DECISIONES.md` (no reescribas los que hay). No borres encabezados ni pegues dos líneas en una. Sin direcciones de correo ni nombres de personas. Cada nombre de código que cites, compruébalo con Grep. No toques `docs/API_CONTRACT.md` ni `PROJECT.md`.

## Informe (≤ 9 líneas)
Por caso: qué decidiste; qué cambia `backend` (archivo y función) o «nada»; qué `expect` existentes pueden cambiar (lista cerrada, con archivo:línea); qué criterio CR-n lo cubre y cuál es su rojo. Preguntas al dueño con su defecto solo si hace falta (máximo 1). Lo NO comprobado.
