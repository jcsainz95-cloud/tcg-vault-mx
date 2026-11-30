# API_CONTRACT_BUYLIST_PERSONA — «entrega en persona» marcada por el dueño (§BUYLIST-PERSONA)

Dueño 2026-11-30 (HECHOS, literal): «No no yo les doy la opción solo de mi lado se puede y es porque me escriben antes». El vendedor NO elige ni ve la opción: el dueño, que ya acordó por mensaje el punto y la hora, marca la solicitud desde el panel. Sin agenda, citas, recordatorios ni diales de horario. Módulo `buylist` con dinero y KYC ⇒ gates qa + seguridad-lead. Estado: DISEÑO; **[Q]** = default hasta que conteste el dueño (§7). Reutiliza: D22 (`closeInboundShipment` + tarea «guía muerta»), reloj sin guía (`guide-clock.ts`), cola de correo, `POST /admin/buylist/:id/receive`.

## 1. Reglas
1. **Quién marca:** `super_admin` siempre; `vault_operator` solo si el bruto de la solicitud ≤ su tope de ofertas (dial M10), si no 403 `OVER_OPERATOR_CAP`. Cliente/invitado: nunca (403); el vendedor no tiene botón ni endpoint.
2. **Cuándo se puede marcar o quitar:** en cualquier estado previo a `recibida` que siga abierto (oferta enviada, `aceptada`). Si la oferta aún no se acepta, la marca queda y al aceptar **no se compra guía** (D21 ya compra al aceptar). Si ya hay estado `en_transito` (vendedor declaró envío) ⇒ 409 `PERSONA_ALREADY_SHIPPED`. Desde `recibida` ⇒ 409 `PERSONA_LOCKED` (ni marcar ni quitar). Cerradas/canceladas ⇒ 409.
3. **Guía ya comprada al marcar (D22 vigente):** se cancela por `closeInboundShipment` + tarea «cancelar guía no usada» si Skydropx no confirma; PDF deja de estar disponible. Costo: **lo absorbe la tienda** (el vendedor no la causó; decisión del dueño) ⇒ nunca se descuenta del vendedor **[Q1 A]**. Quitar la marca ⇒ restituye la tarifa guardada en la bitácora de la marca (si falta, la vigente), guía nueva (compra al aceptar, como hoy) y reloj reiniciado; la fila de entrada solo se reabre si Skydropx confirmó la cancelación.
4. **Dinero (centavos):** `deliveryMode='in_person'` ⇒ `payout.shippingFeeCents=0` (nombre vigente del DTO; no existe `shippingDeductCents`) y `payout.netCents = brutoCents`, recalculado con la misma función que el neto sellado (paridad), y registrado en auditoría (`buylist.persona.mark|unmark`: actor, bruto, neto antes/después, `guideCancelled`, costo de guía absorbido). El front no suma.
5. **Qué ve y recibe el vendedor:** correo (cola existente, el fallo no revierte) y estado en su cuenta sin botón de guía/PDF (`labelPdfAvailable:false`, `inboundShipment:null`): «Acordamos contigo entregar tus cartas en persona (solicitud {folio}). No necesitas guía de envío. Lleva tu INE original y las cartas listadas; el lugar y la hora son los que acordamos por mensaje. Se te paga el total acordado MX$X por SPEI tras verificar. Si no las entregas en {N} días, la solicitud se cierra.» Si ya había guía descargada: «La guía anterior quedó cancelada; no la uses.» **Sin dirección ni punto en el repo, el correo ni la base**: el punto lo dio el dueño por mensaje.
6. **Recepción:** el mismo `POST /admin/buylist/:id/receive` con `receivedVia:'in_person'` e `idChecked:true` **obligatorio** (coteja INE contra nombre/foto del KYC); sin él ⇒ 422 `PERSONA_ID_CHECK_REQUIRED`. `aceptada → recibida` directo; luego `verificacion → aprobada`, verificaciones y bajas de precio como hoy. KYC no verificado ⇒ se recibe pero **no se paga** (cuarentena, cola KYC existente). Si falta `receivedVia`, en una solicitud marcada, se asume `in_person`; `receivedVia:'ship'` sobre una marcada ⇒ 400 `VALIDATION_ERROR`; `receivedVia:'in_person'` sobre una no marcada ⇒ 409 `PERSONA_NOT_MARKED`.
7. **Reloj:** la regla 8 del reloj «sin guía en 7 días» **no** aplica a una marcada. Aplica el plazo propio: `buylist_persona_deadline_days` **[Q2: A=7 / B=14]** contado desde el **último** entre aceptación y marca; vencido sin `receive` ⇒ cierre automático por el barrido horario existente (cierre `expirada/not_continued`, sin enum nuevo; el motivo `persona_no_delivery` va en la bitácora `buylist.persona.deadline_close`; correo de cierre, sin cobro al vendedor). Quitar la marca devuelve el reloj de guía (7 d desde ese momento). Marcar tras haber vencido (ya cerrada) ⇒ 409.
8. **Pago:** igual que hoy, SPEI tras verificar (solo súper-admin, topes AML).
9. **Idempotencia/concurrencia:** marca/quitar con CAS en el `where` sobre `status` y `deliveryMode` + `count===1`; repetir la misma acción ⇒ 200 idempotente, un solo correo y una sola auditoría; marcar vs. `declare-shipped` simultáneos ⇒ gana uno, el otro 409.

## 2. Datos (migración aditiva, sin backfill)
`SellRequest`: `deliveryMode` enum `ship|in_person` default `ship`; `personaMarkedAt DateTime?`, `personaMarkedBy String?`, `receivedVia String?`, `idCheckedBy String?`, `idCheckedAt DateTime?`. Enum `SellDeliveryMode` canónico aquí (no en §0 de `API_CONTRACT.md`; excepción registrada en `SIN_LINEA_CANONICA`). Dial `buylist_persona_deadline_days` (def. 7, rango 3..30): viaja en el DTO de M10 como dial propio de persona, **fuera** del ancla «los DIEZ del ciclo de adquisición». Sin tablas de citas. Reversa: columnas ignoradas por el código previo; quitar marcas = `DELETE` del endpoint.

## 3. Endpoints
| Método y ruta | Rol | Request → response |
|---|---|---|
| `PUT /admin/buylist/:id/in-person` | staff (§1.1) | `{}` ⇒ DTO admin; 403 `OVER_OPERATOR_CAP`; 409 `PERSONA_ALREADY_SHIPPED` (en tránsito) / `PERSONA_LOCKED` (desde recibida) / `PERSONA_NOT_ALLOWED` (cotizada, cerrada, cancelada o sin oferta). Además: `declare-shipped` sobre marcada ⇒ 409 `PERSONA_IN_PERSON`; `receive` con `idChecked` ausente ⇒ 422 `PERSONA_ID_CHECK_REQUIRED` |
| `DELETE /admin/buylist/:id/in-person` | staff (§1.1) | ⇒ DTO admin; mismos 409 |
| `POST /admin/buylist/:id/receive` | staff | suma `receivedVia?`, `idChecked?` |

DTOs (cuenta y admin) suman `deliveryMode`, `personaMarkedAt`, `personaDueAt|null`; con `in_person`: `inboundShipment:null`, `labelPdfAvailable:false`, `payout.shippingFeeCents:0`. Las filas de las colas del panel (autorizar oferta, guías por cancelar) suman `deliveryMode` para pintar la marca. Panel: interruptor «Entrega en persona» en la ficha de la solicitud, con confirmación que muestra el neto nuevo (bruto) y si se cancelará una guía.

## 4. AUTO (a/b/c/d)
(a) Disparo: la marca la hace el dueño (decisión de negocio ya acordada con el cliente, no tarea operativa); cierre por plazo = barrido horario existente. (b) Correos con la cola y reintento existentes; guía no cancelada por Skydropx ⇒ tarea «guía muerta» que reintenta sola. (c) Dato dudoso: KYC sin verificar o `idChecked` ausente ⇒ no se paga/422, sin lista manual. (d) Sin tablas a mano ni trabajo por set/carta.

## 5. Criterios de aceptación (qa)
1. Cliente/invitado en PUT/DELETE ⇒ 403; operador con bruto > tope ⇒ 403 `OVER_OPERATOR_CAP`; operador ≤ tope y súper-admin ⇒ 200.
2. Marcar en oferta enviada y en `aceptada` ⇒ 200; en `en_transito` ⇒ 409; en `recibida` o posterior, cerrada ⇒ 409; quitar en `recibida` ⇒ 409.
3. Marcar con guía comprada ⇒ guía cancelada (o tarea «guía muerta»), `labelPdfAvailable:false`, sin descuento al vendedor; N=3 casos de neto: `netCents == brutoCents` y paridad con el sellado al pagar.
4. Marcar sin guía ⇒ al aceptar no se compra guía (0 llamadas a Skydropx).
5. Auditoría: 1 fila por cambio real con bruto, neto antes/después y `guideCancelled`; 2 PUT seguidos ⇒ 1 fila y 1 correo; PUT vs. `declare-shipped` simultáneos ⇒ uno 200, otro 409.
6. Correo es/en sin «imprimir guía», sin dirección; texto con folio, MX$ y plazo; fallo del proveedor no revierte y reintenta.
7. `receive` sin `idChecked` en solicitud marcada ⇒ 422; con él ⇒ `recibida` con `idCheckedBy/At`; KYC no verificado ⇒ recibida y no pagable; pago SPEI solo tras verificar.
8. Marcada no se cierra a los 7 días de guía; sin `receive` tras `deadline_days` ⇒ cierre `expirada/not_continued` (bitácora `persona_no_delivery`) con correo; quitar la marca reinicia el reloj de guía.
9. `ship` (sin marca) conserva el comportamiento actual (regresión).

## 6. Fuera de alcance (retirado)
Elección del vendedor, `offer-response.deliveryMode`, `PATCH delivery-mode`, agenda/citas/huecos, recordatorios, diales de punto/horario/capacidad/zona/tope propio.

## 7. Preguntas abiertas al dueño
- **Q1 · Guía ya comprada.** A (recomendada): la tienda absorbe el costo si Skydropx no la reembolsa, el vendedor recibe el bruto íntegro. B: se le descuenta igual. Va con A porque él no pidió el cambio.
- **Q2 · Plazo para entregar.** A (recomendada): 7 días, igual que la guía. B: 14 días. Pasado el plazo se cierra sola; tú puedes quitar la marca para reiniciar.
