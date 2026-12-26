# §CORREOS-RESUMEN — avisos internos del dueño dentro del resumen de las 08:00
Origen: dueño 2026-12-26 («Sí, pídeselo»). `pricing` ⇒ gates `qa` + `seguridad-lead`. **Sin migración, sin endpoints ni DTOs nuevos.** Construye solo `backend`. Amplía `API_CONTRACT.md` §19.29.7 (`spend-digest`). Rutas bajo `backend/src/modules/`.

## 1. Lista CERRADA
| Correo de hoy | Queda |
|---|---|
| «Precio retenido liberado» (`pricing/price-review.service.ts:325`) | **Deja de mandarse**; bloque A |
| «Precio retenido sin asentarse» (`:248`) | **Deja de mandarse**; bloque C |
| «Precios corregidos: N» (`pricing/price-evidence.service.ts:877-899`) | **Deja de mandarse**; bloque C |
| «Nuevo VENDEDOR en Avísame…» (`card-show/card-show-mail.service.ts:277-288`) | **El dueño ya no lo recibe**; la otra dirección (`INTERNAL_NOTICE_CC`) sí, igual que hoy; bloque B |
| «Mañana cambian N precios» (`price-evidence.service.ts:855`) | Sigue suelto: una sola vez y con plazo |
| Aviso de PATROCINADOR de «Avísame» | Sigue igual |

Todo otro correo **no se toca**: gasto inmediato y por hora, alarmas de la revisión de precios (`:825`), SPEI, semanal del lunes, avisos de Card Show (incluido `sendInternalNotice`), clientes y vendedores.

## 2. Fuentes y día
Cada bloque cubre el día de México que resume el correo: `mxDaysRange(day, day)`, `[00:00, 24:00)`. Se lee de la base al armar el correo, así que un reintento da lo mismo. Lector nuevo en `spend-alerts/`; `spendDigestMail` recibe los bloques como argumento nuevo **opcional**.
- **A. Liberados:** `AuditLog` `action='pricing.hold_released'`, `entityType='PriceReviewCase'`, `entityId`=caso, `after={cardId, productType, gradeKey, finish, fromCents, toCents, days}` (`fromCents`=`decision.conservedMxnCents`, `toCents`=`proposed`, MXN de mercado). Se escribe en `holdExpiry` con `audit.log(…, tx)` en la **misma transacción** que el cierre `auto_expire` (`price-review.service.ts:317-321`), solo si `count===1`.
- **B. Vendedores:** `CardShowSignupMail` con `kind='vendor'`, `mailType='internal'`, `createdAt` en el día, **en cualquier `status`**, con su `contact`. Único por contacto ⇒ nadie sale en dos días.
- **C. Sin asentarse:** `AuditLog` `action='pricing.hold_stuck'`, `entityId`=`nk` (`price-hold-stuck:{cadena}:{edad}`), escrito en `sendStuck` en lugar del correo y solo si no existe ya esa pareja. Se cuentan `entityId` distintos.
- **C. Corregidos:** filas `AUDIT_CUT` con `entityId` no nulo y `createdAt` en el día (USD ⇒ MXN con `moneyText`). El mayor: máximo de `max(antes/despues, despues/antes)`. Se eliminan `digestCuts`, `digestPending` y sus llamadas (`:720-721`, `:967-968`). `AUDIT_CUT_MAIL` se conserva exportada, sin escritor.

## 3. Cuándo sale, reintentos y concurrencia
- **Sale** si hay alertas, pedidos, línea operativa, liberados, vendedores, corregidos o sin asentarse. Con 0 de todo ⇒ `empty`, sin correo.
- Bloque sin datos ⇒ no se pinta (ni título). Si la lectura de A, B o C lanza ⇒ `failed`; ⛔ nunca `sent` sin ese bloque.
- **Reintento solo:** job nuevo `spend-digest-retry` (mismo `run({})`), cron fijo `0 9-23 * * *` `America/Mexico_City`, sin variable nueva; `spend-digest` queda igual.
- `run()` sin `day`: procesa ayer como hoy y después reintenta las filas `failed` (o atascadas) de los 7 días anteriores a ayer. Devuelve el resultado de ayer.
- **Atascado:** al reservar (inserción o reclamo) se graba `sentAt=now`; una fila `sending` con `sentAt` de más de 30 min se reclama como `failed`. `sending` sin `sentAt` no se toca. El éxito sigue sobrescribiendo `sentAt`.
- Día `sent` o `empty` ⇒ `skipped` (candado y fila de `spend-digest.service.ts:62-77`). Entrega «al menos una vez»: si el proveedor acepta y falla la escritura, o hay 2 cuentas de dueño y falla la segunda, puede repetirse.

## 4. Aviso de vendedor
En `sendSignupInternal`, **solo `kind='vendor'`**: del «Para» (`internalTo()`) se quitan `DEFAULT_INTERNAL_TO` y las direcciones de `ownerRecipients()` (comparando la dirección, sin nombre ni mayúsculas). Si el «Para» queda vacío ⇒ «Para» = `INTERNAL_NOTICE_CC`, sin copia. La copia no se filtra por dueño. El filtro `@jakomi.mx` queda igual. **Sin cuenta de dueño ⇒ se manda como hoy.** Sin cambiar variables en producción. Asunto y cuerpo no cambian.

## 5. Lo que ve el dueño (texto exacto, ES / EN según su idioma)
Orden: Ventas, operativas, **A, B, C**, y lo de gasto como hoy. Asunto y título no cambian.

**A**, título `Precios liberados` / `Released prices`:
- `Se publicaron {N} precios que estaban retenidos.` (1: `Se publicó 1 precio que estaba retenido.`) / `{N} held prices were published.` (1: `1 held price was published.`)
- `Los cambios más grandes:` (1: `El cambio:`) / `Biggest changes:` (`The change:`)
- Hasta 5: `{carta} {número} ({set}) · {acabado} · mercado {antes} → {ahora}` / `… · market {antes} → {ahora}`. Orden: `|toCents − fromCents|` desc, luego `toCents` desc, luego `entityId`. `{acabado}`=`finishLabel`; gradeada añade ` · {gradeKey}` en mayúsculas sin `:`. Carta no hallada ⇒ su id.
- Si N>5: `Los otros {N−5} también quedaron publicados.` / `The other {N−5} were published too.`
- `Si alguno no te parece, ponle «Precio a mano» a esa carta.` / `If you disagree with one, set a manual price on that card.`

**B**, título `Vendedores del Card Show` / `Card Show vendors`:
- `{N} vendedores nuevos en «Avísame del próximo»:` (1: `1 vendedor nuevo…`) / `{N} new vendors on the notify-me list:` (1: `1 new vendor…`)
- Renglón: `{quién} · {juego}`; `{quién}` = negocio; sin negocio, nombre e inicial del apellido. Juego = etiqueta de `GAME_LABEL` (sin juego, se omite). Si `contact.kind='sponsor'`: ` · ya es patrocinador` / ` · already a sponsor`. `{quién}` se corta a 60 caracteres y va escapado.
- ⛔ Sin teléfono, correo ni apellido completo. Máximo 30, por `createdAt`; luego `Y {m} más.` / `And {m} more.`
- `Teléfono y correo: en Card Show, pestaña Contactos.` / `Phone and email: Card Show, Contacts tab.` Enlace `Ver contactos` / `View contacts` ⇒ `appUrl('admin/card-show?tab=contactos')` (⛔ no `tab=contacts`: abre Eventos).
- ⛔ El bloque B no se pinta a un destinatario `@jakomi.mx`.

**C**, título `Revisión de precios` / `Price review`, un renglón por cosa:
- `Precios corregidos por la revisión automática: {N}. El mayor: {carta} ({acabado}), {antes} → {ahora}.` / `Prices fixed by the automatic check: {N}. Biggest: {carta} ({acabado}), {antes} → {ahora}.`
- `Precios retenidos sin asentarse: {N}. El precio nuevo sigue retenido.` / `Held prices not settling yet: {N}. The new price is still held.` Enlace `Ver precios por revisar` / `View prices to review` ⇒ `admin/m10#precios-por-revisar`.

## 6. Urgencia
Lo que pide actuar antes de una hora límite no espera: «Mañana cambian N precios», gasto inmediato, alarmas y SPEI. Liberados y corregidos **ya están publicados** y el dueño los verá hasta 32 h después (antes, al momento): efecto aceptado de lo que aprobó. Sin asentarse no publica nada.

## 7. Criterios (cada uno con su rojo)
- **CR-1** 74 liberaciones en un día ⇒ 0 correos al liberar, 74 filas y 1 resumen con «74» (rojo: 74 correos).
- **CR-2** 7 cambios con magnitudes distintas, incluida una baja grande ⇒ los 5 de mayor diferencia absoluta, en orden, y «Los otros 2» (rojo: por fecha, por porcentaje o sin la baja).
- **CR-3** Barrido repetido o simultáneo ⇒ 1 fila por liberación; si falla la auditoría, el caso no queda cerrado.
- **CR-4** Envío que falla ⇒ `failed`; el tick siguiente lo manda completo; otro tick ⇒ `skipped`. `failed` de hace 3 días se recupera; `sending` de 31 min se reclama y de 5 min no.
- **CR-5** Sin gasto ni pedidos, con solo vendedores o solo liberados ⇒ `sent`; con 0 de todo ⇒ `empty`.
- **CR-6** El resumen no contiene teléfono, correo ni apellido completo de ningún vendedor.
- **CR-7** Alta de vendedor: ninguna dirección de dueño en Para ni copia (salvo que esté en `INTERNAL_NOTICE_CC`); 0 `@jakomi.mx`. Patrocinador, confirmación al solicitante y correos de clientes: idénticos.
- **CR-8** Vista previa, alarmas y semanal del lunes: sin cambios.

**`expect` existentes que pueden cambiar (lista CERRADA, en `backend/test/integration/`; fuera de ella, se informa y no se toca):**
- `freno-precio.e2e-spec.ts` `:219-221, 269-277, 280, 295-296, 311-312, 373, 394, 422`: de contar correos a contar filas de auditoría y sus cifras. A los `toHaveLength(0)` se les puede AÑADIR la misma comprobación sobre filas.
- `price-evidence-etapa2.e2e-spec.ts` `:175-179, 192-193`: 0 correos; las comprobaciones de `cuts()` se quedan.
- `price-evidence-rondaA.e2e-spec.ts` `:169-194` (A20): se retira con `digestCuts`; su lugar lo toman CR-4 y CR-5.

## 8. Publicación, reversa y fuera
- Turno 12, publicación propia. La primera mañana puede repetir vendedores o correcciones ya avisados suelto antes del despliegue (una vez).
- Reversa: revertir el commit; las filas nuevas de `AuditLog` son inocuas. Lo del día aún no resumido no se reenvía suelto (vendedores en Contactos; precios ya publicados).
- **Límite:** servidor caído de 08:00 a 23:00 ⇒ ese día no se crea fila ni sale; un `failed` de más de 7 días se abandona.
- **Fuera:** bandeja o panel; cambiar asunto o título del resumen; juntar patrocinadores, alarmas, SPEI o el aviso del formulario viejo; lista de todos los liberados; arreglar `?tab=contacts` del correo suelto (`card-show-signup.service.ts:225`).
- **NO COMPROBADO:** valor en producción de `CARD_SHOW_INTERNAL_RECIPIENTS`; que la cuenta de dueño y `DEFAULT_INTERNAL_TO` sean el buzón que él lee; modo actual de la revisión de precios; si el formulario viejo (`card-show.service.ts:529-532`) sigue recibiendo altas; que ninguna prueba del resumen se altere por el reintento de días atrasados.
