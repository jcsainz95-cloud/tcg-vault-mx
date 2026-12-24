# §NO-LLEGO-APROBADA (NV-S2): una carta aprobada se paga; una ya devuelta no se aprueba
`buylist` · desde `production` `924d919c` · se publica antes de §NETO-VENDEDOR · qa + seguridad-lead · sin migración ni códigos nuevos.
## 1. Reglas (`buylist.service.ts` = S)
1. Entra al depósito la línea comprada y no `rechazada`; la causa de rechazo no decide: quitar `|| l.rejectionCode === 'not_received'` (`buylist-payout.ts:172`). La mesa ve sumada toda carta aprobada.
2. `approve`/`adjust` sobre `rechazada` ponen en `null`, en la misma escritura, `rejectionCode`, `pickupMethod` y `pickupChosenAt`, además de fecha y motivo (S:9269). El vendedor deja de ver la recogida.
3. Con `pickupDoneAt != null`: `409 PICKUP_ALREADY_DONE`, sin escribir nada. Guarda tras `assertItemNotFinal` (S:9032), antes de cualquier escritura; el CAS (S:9283) exige `pickupDoneAt: null`; si pierde la carrera, el mismo `409` (no «solicitud cerrada»).
4. Con `received` que no abre baja, aprobar o ajustar una `rechazada` da `200` (hoy `409 ITEM_FINAL`, S:10456): admitirla solo desde esta decisión. Siguen en `409`: `revisionState='accepted'` (aquí se pagaría lo ofertado, no lo aceptado) y versión que vale menos.
5. `frontend`, una condición: con `pickup.doneAt` la fila no pinta selector ni botones de decisión (`M5View.tsx:1763`); ya dice «Entregada el {date}». Sin textos nuevos.
## 2. Paso 0 (`backend`, por HTTP, antes de tocar nada; si algo no sale así, PARAR y avisar)
Base: dos cartas 50000 y 30000, envío 18000, EN con español apagado; «No llegó» = `reject-items` o `decision` con `not_received`.
- (a) aprobar → `reject-items` «No llegó» la de 50000 → aprobar (versión ya confirmada): mesa 12000; `pay-spei` con 12000 da `409`; con 62000 sella 62000.
- (b) «No llegó» sin versión confirmada → aprobar con `received`: `409 ITEM_FINAL`.
- (c) provisional del dueño, sobre (a): `reject-items` causa `other` → aprobar: mesa = sello = 62000; anotar los correos que salen.
- (d) rechazada `other` → `pickup-done` → aprobar sin `received`: hoy `200` y suma.
## 3. Criterios
- **NL-1** «No llegó» → aprobar, y aprobar → «No llegó» → aprobar, con y sin `received`: `200`, mesa = sellado = 62000 a la primera. Rojo: no admitir `rechazada` en S:10456.
- **NL-2** Fila vieja sembrada (`aprobada` con `not_received`): mesa = sellado = 62000; los `GET` no escriben. Rojo: dejar `buylist-payout.ts:172`.
- **NL-3** Rechazada `other` con recogida elegida → aprobar: los tres campos `null`; el `GET` del vendedor trae `pickup:null`. Rojo: no limpiarlos.
- **NL-4** Tras `pickup-done`, aprobar (con y sin `received`) y ajustar (sin oferta): `409 PICKUP_ALREADY_DONE`, fila y neto iguales. Rojo: quitar la guarda.
- **NL-5** Carrera aprobar / `pickup-done`, 20 rondas: nunca `aprobada` con `pickupDoneAt`. Rojo: quitar `pickupDoneAt: null` del CAS.
- **NL-6** Igual que hoy: «No llegó» que sigue rechazada no entra (mesa 12000); las otras causas tampoco; los dos casos de la regla 4 dan `409`. Rojo: admitir toda `rechazada`.
- **NL-7** (`frontend`) Fila entregada sin botones; rechazada sin entregar, con ellos. Rojo: quitar la condición.
- Pantalla (`qa`, POR MEDIR): «Aprobar al pactado» (`BuylistReviewActions.tsx:154`) sobre una rechazada responde y «Se deposita» sube sin recargar.
## 4. Base de datos y reversa
Sin migración ni corrección de datos: las filas con la marca se leen bien. Reversa: revertir el código.
## 5. Para el dueño
En «Solicitudes de venta», si marcaste «No llegó» y la carta sí venía, pulsa «Aprobar al pactado»: vuelve a sumar en «Se deposita». Una carta marcada «Entregada» ya no se puede aprobar, porque ya se devolvió.
## 6. Fuera del lote
- Avisar al vendedor cuando una rechazada se aprueba (ya recibió el correo de rechazo): `backend` + `arquitecto`, 2027-01-31.
- Filas aprobadas antes de este lote ya estando «Entregada»: siguen sumando; aviso en la mesa, `backend`, 2027-01-31.
- Deshacer un «Entregada» pulsado por error: no existe; `arquitecto`, 2027-01-31.
- Baja aceptada: aprobar sin `received` aún paga lo ofertado en `production`; lo corrige §BAJA-ACEPTADA (`backend`, al publicarlo). Al unir, medir NV-10.
