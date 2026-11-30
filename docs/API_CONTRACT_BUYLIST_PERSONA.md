# API_CONTRACT_BUYLIST_PERSONA — el vendedor entrega en persona (§BUYLIST-PERSONA)

Dueño 2026-11-30 (literal): «una opción cuando nos venden de que en vez de que sea con guía una opción de que nos pasan a dejar o que nos entregan en persona». Módulo `buylist` con dinero y KYC ⇒ gates qa + seguridad-lead. Estado: DISEÑO; los valores marcados **[Q]** son defaults hasta que el dueño conteste (§9). Reutiliza: reloj de cierre sin guía (`guide-clock.ts`), cierre de fila de entrada (`closeInboundShipment`), cola de correo, `POST /admin/buylist/:id/receive`, patrón «Entregado en persona» (§PERSONA) y «recoger en persona» (§BUYLIST-FLUJO §5).

## 1. Regla de negocio
1. **Cuándo elige:** al **aceptar la oferta** (`POST /buylist/requests/:id/offer-response`, `decision:'accept'` suma `deliveryMode:'ship'|'in_person'`, default `'ship'` = hoy). Puede **cambiar** mientras el paquete no esté declarado enviado ni recibido (`PATCH /buylist/requests/:id/delivery-mode`). Solo si el dial `buylist_persona_enabled=on` y la zona lo permite (§6); si no, la opción no se ofrece.
2. **Dinero (centavos):** `in_person` ⇒ **no hay guía ⇒ envío descontado = 0**; `payout.netCents = brutoCents` (base única del neto, FLUJO §3.1). Pasar de `ship` a `in_person` cancela la guía viva por la maquinaria existente (`closeInboundShipment` + tarea «cancelar guía no usada» si Skydropx no confirma) y el costo de una guía ya pagada **se descuenta igual** (el vendedor la causó; mismo trato que hoy en D22). De `in_person` a `ship`: guía nueva, reloj reiniciado.
3. **Cita automática:** la tienda publica un punto y una agenda semanal (diales **[Q]**: `buylist_persona_point` {nombre, dirección, referencia}, `buylist_persona_schedule` {día→rango}, `buylist_persona_slot_minutes`=30, `buylist_persona_capacity_per_slot`=1). El vendedor **elige un hueco libre** (reserva atómica, sin humano). Solo en el punto de la tienda; nunca domicilio del vendedor ni terceros.
4. **Plazos (naturales, diales; todo cierra solo):** sin cita en **7 días** desde aceptar ⇒ se cierra sola (misma regla 8 del reloj de guía, motivo `no_appointment`; correo existente BSD-M1 con variante persona). Cita no cumplida (no llegó hasta fin del hueco + 2 h) ⇒ se libera el hueco y **una** reprogramación gratis dentro de 7 días desde la cita fallida; segunda falla o vence ⇒ cierre `no_show`. Nunca hay cobro al vendedor.
5. **Recepción:** el staff (`vault_operator`+) registra con `POST /admin/buylist/:id/receive` más `receivedVia:'in_person'` y `idChecked:true` (**obligatorio**: acto físico inevitable, coteja INE vs. nombre/foto del KYC; sin él ⇒ 422 `PERSONA_ID_CHECK_REQUIRED`). Mismos estados `recibida → verificacion → aprobada`, mismas verificaciones de carta, mismas decisiones y baja de precio (FLUJO §3). No pasa por `en_transito`: `aceptada → recibida` directo. KYC no verificado por el dueño ⇒ la entrega se recibe pero **no se paga** (igual que hoy).
6. **Pago:** igual que hoy, **SPEI tras verificar** (solo súper-admin, topes AML). Sin efectivo en el mostrador **[Q2]**.
7. **Idempotencia/concurrencia:** reserva de hueco con `UNIQUE(slotStartsAt, slotIndex)` y CAS sobre `status='aceptada' ∧ deliveryMode`; 2 reservas simultáneas ⇒ 1 gana, la otra 409 `SLOT_TAKEN` con 3 huecos alternos; cambiar de modo repetido ⇒ 200 idempotente; `receive` ya idempotente.

## 2. Datos (migración aditiva; no corre hasta que dueño decida Q)
`SellRequest`: `deliveryMode` enum `ship|in_person` default `ship`; `personaSlotStartsAt DateTime?`, `personaSlotCount Int @default(0)` (máx. 2), `personaDueAt` derivado (no se persiste). Nueva tabla `BuylistPersonaSlot` {id, startsAt, slotIndex, sellRequestId UNIQUE?, createdAt} con `UNIQUE(startsAt, slotIndex)`. `receivedVia` y `idCheckedBy/At` en la solicitud. Diales nuevos arriba + `buylist_persona_max_gross_cents` **[Q3]**. Reversa: `buylist_persona_enabled=off` oculta la opción; las ya elegidas siguen su curso.

## 3. Endpoints
| Método y ruta | Rol | Request → response resumido |
|---|---|---|
| `GET /buylist/persona/availability?from&to` | cuenta | `{point, slots:[{startsAt,free}]}`; 403 `PERSONA_NOT_AVAILABLE` fuera de zona/tope/dial |
| `POST /buylist/requests/:id/offer-response` | cuenta | suma `deliveryMode?` |
| `PATCH /buylist/requests/:id/delivery-mode` | cuenta | `{deliveryMode}` ⇒ DTO; 409 `DELIVERY_MODE_LOCKED` si declarada/recibida |
| `PUT /buylist/requests/:id/appointment` | cuenta | `{startsAt}` ⇒ reserva/reprograma; 409 `SLOT_TAKEN`, 409 `APPOINTMENT_LIMIT` (3.ª) |
| `DELETE /buylist/requests/:id/appointment` | cuenta | libera hueco (≥ 2 h antes) |
| `GET /admin/buylist/persona/agenda?date` | staff | citas del día con folio, nombre, `kycState`, # cartas, bruto |
| `POST /admin/buylist/:id/receive` | staff | suma `receivedVia`, `idChecked` |

DTOs (cuenta y admin) suman `deliveryMode`, `appointment:{startsAt,point}|null`, `personaDueAt|null`, `personaDueInDays`; con `in_person`: `inboundShipment:null`, `labelPdfAvailable:false`, `payout.shippingDeductCents:0`.

## 4. Jobs automáticos (AUTO)
(a) Barrido existente de cierre sin guía (cada hora) gana la rama `in_person` (sin cita ⇒ 7 d; no-show ⇒ §1.4). (b) Recordatorio **24 h y 2 h antes** (cola de correo, reintento existente). (c) Liberación de huecos vencidos y marca `no_show` por el mismo barrido. (d) Escala: la agenda se deriva de los diales, sin tablas a mano; más volumen = más `capacity_per_slot`. Datos dudosos: KYC sin verificar o `idChecked` ausente ⇒ cuarentena (no se paga, cola KYC existente).

## 5. Correos (es/en; cola existente, el fallo no revierte)
Aceptación `in_person`: «Elegiste entregarnos tus cartas en persona (solicitud {folio}). Reserva tu hora: {enlace}. Sin envío: se te paga el total acordado MX$X.» · Cita confirmada (lugar, hora, qué llevar: INE oficial y las cartas listadas) · recordatorios 24 h/2 h · no-show con reprogramación · cierre por falta de cita/no-show · recibido (acuse existente) · pago SPEI (existente). Sin plazos de pago nuevos.

## 6. Topes y restricciones
Seguridad del vendedor y de la tienda: solo en punto publicado, solo con KYC cargado, INE cotejada en persona, tope de bruto por solicitud `buylist_persona_max_gross_cents` (default = tope del vendedor existente), cuenta SPEI a nombre del KYC (sin cambios). Zona **[Q4]**: default toda la república (reserva libre; cierra sola si no viene).

## 7. Preguntas abiertas
Ver reporte al dueño (Q1-Q5); defaults entre corchetes arriba.

## 8. Criterios de aceptación
Elegir `in_person` ⇒ sin guía, neto = bruto · 2 reservas simultáneas del mismo hueco ⇒ 1 gana · cambiar ship→in_person cancela guía viva y suma su costo si ya estaba pagada · sin cita 7 d ⇒ cierre automático con correo · no-show ⇒ 1 reprogramación, luego cierre · `receive` sin `idChecked` ⇒ 422 · recepción deja mismo audit, estados y verificación que hoy · pago solo SPEI tras verificar · opción oculta con dial off.
