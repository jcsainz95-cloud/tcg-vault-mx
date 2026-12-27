# §CORREOS-RESUMEN — avisos internos del dueño dentro del resumen de las 08:00
Origen: dueño 2026-12-26 («Sí, pídeselo»). `pricing` ⇒ gates `qa` + `seguridad-lead`. **Sin migración, sin endpoints ni DTOs nuevos.** Construye solo `backend`. Amplía §19.29.7 (`spend-digest`), que vive en `docs/archive/API_CONTRACT.md`. Rutas bajo `backend/src/modules/`.

## 1. Lista CERRADA
| Correo de hoy | Queda |
|---|---|
| «Precio retenido liberado» (`pricing/price-review.service.ts:325`) | **Deja de mandarse**; bloque A |
| «Precio retenido sin asentarse» (`:248`) | **Deja de mandarse**; bloque C |
| «Precios corregidos: N» (`pricing/price-evidence.service.ts:877-899`) | **Sigue suelto e intacto**: ya es uno por día con los 10 mayores. ⛔ El lote no toca `price-evidence.service.ts` |
| «Nuevo VENDEDOR en Avísame…» (`card-show/card-show-mail.service.ts:277-288`) | Va solo a `INTERNAL_NOTICE_CC` (§4); bloque B |
| «Mañana cambian N precios» (`price-evidence.service.ts:855`) | Sigue suelto: una sola vez y con plazo |
| Aviso de PATROCINADOR de «Avísame» | Sigue igual |

Todo otro correo **no se toca**.

## 2. Fuentes y día
Cada bloque cubre el día de México del resumen (`mxDaysRange(day, day)`), leído de la base al armar. Lector nuevo en `spend-alerts/`; `spendDigestMail` recibe los bloques como argumento **opcional**.
- **A. Liberados:** `AuditLog` `action='pricing.hold_released'`, `entityType='PriceReviewCase'`, `entityId`=caso, `after={cardId, productType, gradeKey, finish, fromCents, toCents, days}` (`fromCents`=`decision.conservedMxnCents`, `toCents`=`proposed`, MXN de mercado). Se escribe en `holdExpiry` con `audit.log(…, tx)` en la **misma transacción** que el cierre `auto_expire` (`price-review.service.ts:331-346`), solo si `count===1`. Transacción normal con cierre condicionado, ⛔ no `SERIALIZABLE`.
- **B. Vendedores:** `CardShowSignupMail` con `kind='vendor'`, `mailType='internal'`, `createdAt` en el día, **en cualquier `status`**, con su `contact`. Único por contacto ⇒ nadie sale en dos días.
- **C. Sin asentarse:** `AuditLog` `action='pricing.hold_stuck'`, `entityType='PriceReviewCase'`, `entityId`=`nk` (`price-hold-stuck:{cadena}:{edad}`), `after={cardId, productType, gradeKey, finish, caseId, fromCents, toCents, days}` (`caseId`=el vigente que recibe `sendStuck`; montos = `baseline` y `proposed`). Se escribe en `sendStuck` en lugar del correo, solo si no existe la pareja; nunca lanza, y el `Set` en memoria se marca **después** de escribir (si falla, el barrido siguiente reintenta). Se cuentan `entityId` distintos.

## 3. Cuándo sale, reintentos y concurrencia
- **Sale** si hay alertas, pedidos, línea operativa, liberados, vendedores, sin asentarse o un aviso de «falta una parte». Con 0 de todo ⇒ `empty`, sin correo.
- Bloque sin datos ⇒ no se pinta (ni título).
- **Bloque ilegible** (A, B o C lanza al leer o armar; cada uno con su propio `try`): con `SpendDigestRun.attempts` < 3 ⇒ `failed` (un tropiezo se cura solo y sale completo). Desde el intento 3 (≈10:00) ⇒ **sale sin ese bloque, con el aviso de §5 arriba**, y `sent`. `logger.error` con día, bloque e intento en cada fallo.
- **Ventas ilegibles:** con alertas, igual que hoy (sale sin la línea). Con 0 alertas, la misma regla de intentos: 1 y 2 ⇒ `failed`; desde el 3 ⇒ sale con lo demás (o solo con el aviso) y `sent`. Sin marca ni recuperación.
- **Recuperar:** en la transacción que marca `sent`, `AuditLog` `action='spend_digest.block_missing'`, `entityId='{día}:{A|B|C}'`. El resumen de ayer relee los pendientes de 7 días; el que ya se lee sale con ` (del {fecha})` en el título y queda `spend_digest.block_recovered`; recuperado vacío, dice que no había nada (§5). El que sigue ilegible calla hasta que su día tenga más de 7: entonces avisa que ya no lo intenta y graba `spend_digest.block_abandoned`. Ambos renglones bastan para que el correo salga.
- **Reintento solo:** job nuevo `spend-digest-retry` (mismo `run({})`), cron fijo `0 9-23 * * *` `America/Mexico_City`, sin variable nueva; `spend-digest` queda igual.
- `run()` sin `day`: procesa ayer como hoy y después reintenta las filas `failed` (o atascadas) de los 7 días anteriores a ayer. Devuelve el resultado de ayer.
- **Atascado:** al reservar (inserción o reclamo) se graba `sentAt=now`; una fila `sending` con `sentAt` de más de 30 min se reclama como `failed`. `sending` sin `sentAt` no se toca. El éxito sigue sobrescribiendo `sentAt`.
- Día `sent` o `empty` ⇒ `skipped` (candado y fila de `spend-digest.service.ts:62-77`). Entrega «al menos una vez»: si el proveedor acepta y falla la escritura, o hay 2 cuentas de dueño y falla la segunda, puede repetirse.

## 4. Aviso de vendedor
En `sendSignupInternal`, **solo `kind='vendor'`**: «Para» = `INTERNAL_NOTICE_CC` (con el filtro `@jakomi.mx` de hoy), **sin copia**. No lee `CARD_SHOW_INTERNAL_RECIPIENTS` ni `DEFAULT_INTERNAL_TO`: no depende de producción. Asunto y cuerpo no cambian.
- Un tercer buzón puesto en la variable (ni el de omisión ni de dueño) **deja de recibir el de vendedor**; sigue con los de patrocinador y formulario viejo.
- **Comprobación tras publicar (va en la PR).** Principal, sin datos falsos: en la siguiente alta real de vendedor **no** te llega «Nuevo VENDEDOR…», a la otra dirección sí, y a las 8:00 sale en tu resumen.
- Alternativa para verlo ya (deja un contacto falso en Contactos y manda un aviso real a la otra dirección): en `/card-show`, «Avísame del próximo», «Soy» = «Vendedor»; «Correo (obligatorio)» tuyo y sin registrar, «Nombre», «Apellidos», «Celular (10 dígitos)», «Nombre del negocio» = `PRUEBA`, «Tengo 18 años o más.», aviso de privacidad, «Avísame». Responde «Recibimos tus datos. Te contactamos pronto.».

## 5. Lo que ve el dueño (texto exacto, ES / EN según su idioma)
Orden: «Falta una parte», «Lo que faltaba», Ventas, operativas, **A, B, C**, y lo de gasto como hoy. Asunto y título no cambian. `{antes}` y `{ahora}`: `mailMoney(cents, l)`, como el resto del resumen.

**A**, título `Precios liberados` / `Released prices`:
- `Se publicaron {N} precios que estaban retenidos.` (1: `Se publicó 1 precio que estaba retenido.`) / `{N} held prices were published.` (1: `1 held price was published.`)
- `Los cambios más grandes:` (1: `El cambio:`) / `Biggest changes:` (`The change:`)
- Hasta 5: `{carta} {número} ({set}) · {acabado} · mercado {antes} → {ahora}` / `… · market {antes} → {ahora}`. Orden: `|toCents − fromCents|` desc, luego `toCents` desc, luego `entityId`. `{acabado}`=`finishLabel`; gradeada añade ` · {gradeKey}` en mayúsculas sin `:`. Carta no hallada ⇒ su id.
- Si N>6: `Los otros {N−5} también quedaron publicados.` / `The other {N−5} were published too.` Si N=6: `El otro también quedó publicado.` / `The other one was published too.`
- `Si alguno no te parece, ponle «Precio a mano» a esa carta.` / `If you disagree with one, set a manual price on that card.`

**B**, título `Vendedores del Card Show` / `Card Show vendors`:
- `{N} vendedores nuevos en «Avísame del próximo»:` (1: `1 vendedor nuevo…`) / `{N} new vendors on the notify-me list:` (1: `1 new vendor…`)
- Renglón: `{quién} · {juego}`; `{quién}` = negocio; sin negocio, nombre e inicial del apellido. Juego = etiqueta de `GAME_LABEL` (sin juego, se omite). Si `contact.kind='sponsor'`: ` · ya es patrocinador` / ` · already a sponsor`. `{quién}` se corta a 60 caracteres y va escapado.
- **Límite:** el nombre del negocio sale como el vendedor lo escribió: si ahí puso un teléfono, lo verás en el resumen. El formulario público no admite «@» ni «http» (`NAME_WHITELIST`, `NO_HTTP`).
- ⛔ Sin teléfono, correo ni apellido completo. Máximo 30, por `createdAt`; luego `Y {m} más.` / `And {m} more.`
- `Teléfono y correo: en Card Show, pestaña Contactos.` / `Phone and email: Card Show, Contacts tab.` Enlace `Ver contactos` / `View contacts` ⇒ `appUrl('admin/card-show?tab=contactos')` (⛔ no `tab=contacts`: abre Eventos).
- ⛔ El bloque B no se pinta a un destinatario `@jakomi.mx`.

**C**, título `Revisión de precios` / `Price review`, un renglón por cosa:
- `Precios retenidos sin asentarse: {N}. El precio nuevo sigue retenido.` / `Held prices not settling yet: {N}. The new price is still held.` Enlace `Ver precios por revisar` / `View prices to review` ⇒ `admin/m10#precios-por-revisar`.

**Falta una parte** (primero del correo), título `Falta una parte` / `Something is missing`, un renglón por bloque:
- `No pude leer {parte} del {fecha}. Lo vuelvo a intentar cada mañana durante 7 días.` / `I could not read {part} for {date}. I will retry every morning for 7 days.`
- `{parte}`: `los precios liberados` / `released prices`; `los vendedores del Card Show` / `Card Show vendors`; `los precios sin asentarse` / `held prices not settling`. Con B añade `Mientras tanto, están en Card Show, pestaña Contactos.` / `Meanwhile they are in Card Show, Contacts tab.`
- Ventas (§3): `No pude leer las ventas del {fecha}; este resumen va sin ellas.` / `I could not read sales for {date}; this summary goes without them.`
- Bloque recuperado: `{título} (del {fecha})` / `{title} (for {date})`.
- Cierre, título `Lo que faltaba` / `What was missing`: `Ya pude leer {parte} del {fecha}: no había nada.` / `I can now read {part} for {date}: there was nothing.`; o `No pude leer {parte} del {fecha} en 7 días y ya no lo intento.` / `I could not read {part} for {date} in 7 days and have stopped trying.`

## 6. Urgencia
Lo que tiene hora límite no espera: «Mañana cambian N precios», gasto inmediato, alarmas y SPEI. Los liberados **ya están publicados**; el dueño los verá hasta 32 h después: efecto aceptado.

## 7. Criterios (cada uno con su rojo)
- **CR-1** 74 liberaciones en un día ⇒ 0 correos al liberar, 74 filas y 1 resumen con «74» (rojo: 74 correos).
- **CR-2** 7 cambios con magnitudes distintas, incluida una baja grande ⇒ los 5 de mayor diferencia absoluta, en orden, y «Los otros 2»; con 6, «El otro» (rojo: por fecha, por porcentaje, sin la baja o «Los otros 1»).
- **CR-3** Barrido repetido o simultáneo ⇒ 1 fila por liberación; si falla la auditoría, el caso no queda cerrado.
- **CR-4** Envío que falla ⇒ `failed`; el tick siguiente lo manda completo; otro tick ⇒ `skipped`. `failed` de hace 3 días se recupera; `sending` de 31 min se reclama y de 5 min no.
- **CR-5** Sin gasto ni pedidos, con solo vendedores o solo liberados ⇒ `sent`; con 0 de todo ⇒ `empty`. Con sin asentarse, el resumen en español lleva `/es/admin/m10#precios-por-revisar`.
- **CR-6** El resumen no contiene teléfono, correo ni apellido completo de ningún vendedor (de sus campos; el nombre del negocio, límite de §5).
- **CR-7** Alta de vendedor, variable vacía o con un tercer buzón: Para = `INTERNAL_NOTICE_CC`, sin copia (rojo: sale a la variable o al de omisión). Patrocinador, confirmación y correos de clientes: idénticos.
- **CR-8** Vista previa, «Precios corregidos», alarmas y semanal: sin cambios.
- **CR-9** Bloque que siempre lanza: intentos 1 y 2 ⇒ `failed`; el 3 ⇒ 1 correo con lo demás y «Falta una parte», `sent`. Ya legible ⇒ sale al día siguiente, una vez; vacío o pasados 7 días ⇒ su renglón de cierre, una vez (rojo: silencio).
- **CR-10** `dayFigures` que siempre lanza, 0 alertas, con vendedores: intentos 1 y 2 ⇒ `failed`; el 3 ⇒ 1 correo con ellos y el aviso de ventas, `sent` (rojo: `failed` sin correo). `AN-B-18b` sigue verde sin tocarse.

**`expect` existentes que pueden cambiar (lista CERRADA, en `backend/test/integration/` salvo la primera; fuera de ella, se informa y no se toca):**
- `backend/test/sealed-display-guard.spec.ts:295-300`: se **borra** esa entrada de `ALLOWLIST` (su línea ya no existe) y nada más. ⛔ No se añade otra por `releasedBlock`: `spend-alerts` no está en `MODULES` y el freno no gobierna sellado.
- `freno-precio.e2e-spec.ts` `:219-221, 269-277, 280, 295-296, 311-312, 373, 394, 422`: de contar correos a contar filas de auditoría y sus cifras. A los `toHaveLength(0)` se les puede AÑADIR la misma comprobación sobre filas. En `:269-277`: asunto → `action`; caso vigente y nunca `superseded` → `after.caseId`; montos → `fromCents`/`toCents`; la liga sale de esta prueba y pasa a CR-5.
- `card-show-recupera.e2e-spec.ts` `:258`: el «Para» de vendedor es `INTERNAL_NOTICE_CC`; se AÑADE en ese caso un patrocinador que conserve la comprobación de hoy (variable sin `@jakomi.mx`).

## 8. Publicación, reversa y fuera
- Turno 12, publicación propia. La primera mañana puede repetir vendedores ya avisados suelto antes del despliegue (una vez).
- **Primer día (va en la PR):** si algún resumen de los 7 días anteriores falló y nunca salió, te llegará solo, uno por día (máximo 7, una vez), con su fecha en el asunto. Puede repetir vendedores ya avisados; la línea de «por recoger» y devoluciones es la de hoy. No se evita: son resúmenes que no recibiste.
- **Límite:** el resumen sale a las 8:00. Si la hora configurada (`SPEND_DIGEST_CRON`) se cambiara a después de las 9:00, saldría a las 9:00 (el reintento, fijo, se adelanta).
- Reversa: revertir el commit; las filas nuevas de `AuditLog` son inocuas. Lo no resumido aún no se reenvía suelto.
- **Límite:** servidor caído de 08:00 a 23:00 ⇒ ese día no sale; un `failed` de más de 7 días se abandona.
- **Fuera:** bandeja o panel; cambiar asunto o título; juntar otros correos; lista de todos los liberados; arreglar `?tab=contacts` (`card-show-signup.service.ts:225`).
- **Preguntas al dueño (defecto):** ¿la otra dirección sigue recibiendo un correo por vendedor, y la lees tú? (sí sigue); cuando se encienda la revisión automática, ¿«Precios corregidos» se junta al resumen? (no); ¿«Mañana cambian N precios» sigue suelto? (sí).
- **NO COMPROBADO:** variable en producción; buzón que lee el dueño; modo actual de la revisión de precios (puede pasar solo a `on`); altas por el formulario viejo; pruebas del resumen afectadas por el reintento.
