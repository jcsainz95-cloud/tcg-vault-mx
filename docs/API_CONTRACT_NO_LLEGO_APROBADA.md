# §NO-LLEGO-APROBADA (NV-S2): una carta aprobada se paga; una ya devuelta no se aprueba
`buylist` · sobre §BAJA-ACEPTADA · antes de §NETO-VENDEDOR · qa + seguridad-lead · sin códigos nuevos.
## 1. Reglas
1. Suma al depósito la línea comprada y no `rechazada` (sellado: `countingLineWhere()`); la causa no decide.
2. `approve`/`adjust` sobre `rechazada` anulan en la misma escritura causa, método y hora de recogida, fecha y motivo.
3. Con `pickupDoneAt`: `409 PICKUP_ALREADY_DONE` sin escribir; el CAS exige `pickupDoneAt: null` y al perder da el mismo `409`.
4. Aprobar o ajustar una `rechazada`, sin `received` o con uno que no abre baja: `200`. Con rebaja aceptada rige §BAJA-ACEPTADA regla 1: paga `revisedPriceCents`, sin el correo de alza por versión (`sellItemVersionHigherTemplate`), aun si lo recibido vale menos que lo ofertado; bajo lo aceptado, `422 OVER_VERSION_CAP`; otra versión que la confirmada, `409 VERSION_ALREADY_SET`; `adjust`, `409`. Sin esa rebaja, versión que vale menos: `409 ITEM_FINAL` (`422 OVER_VERSION_CAP` con baja retirada). Desde que se publique §MESA-VERSION, en la línea reaparecida («No llegó» que sí llega) esa última frase (y el «avisa» de §5 por versión menor) cambia a abrir la baja al vendedor: rige la regla 8 de `API_CONTRACT_MESA_VERSION.md`.
5. (`frontend`) Con `pickup.doneAt` la fila no pinta selector ni botones de decisión.
6. (`backend`) `markPickupDone`: si su `updateMany` da `count 0` y la fila releída no tiene `pickupDoneAt` ⇒ `409 CONFLICT {itemId, itemStatus, reason:'CONCURRENT_UPDATE'}`, sin bitácora; si lo tiene, `200` idempotente.
7. (`frontend`) Avisos `kind:'final'` que recargan `admin-buylist` y `-rejected`; claves `admin.m5.flow.f2.pickup.*`, es y en:
   - aprobar/ajustar `409 PICKUP_ALREADY_DONE` (cierra el modal), `alreadyDone`: «Esta carta ya se le devolvió al vendedor; no se aprueba ni se ajusta. No se guardó nada.»
   - «Entregada» (los dos `PickupLine`) `409 CONFLICT` o `422 VALIDATION_ERROR`, `changed`: «No se marcó como entregada porque la carta cambió. No la devuelvas todavía: revisa su estado.»
8. Línea no `rechazada` ni `skip` con `pickupDoneAt` (fila vieja), falla cerrada: `pay-spei` y `convert-to-inventory` ⇒ `409 PICKUP_ALREADY_DONE {itemIds}`, sin pagar ni dar de alta (antes puede quedar la corrección de §BAJA-ACEPTADA regla 4); la fila de admin trae `pickup.doneAt` (`pickup` del vendedor, igual que hoy; su `deposit`: NV-11 de §NETO-VENDEDOR). La mesa quita cifra «Se deposita» y botón de pagar y dice «No transfieras: hay una carta que ya se devolvió al vendedor.»; en la fila, «Quitar de la cuenta» = `decision` `reject`, `other`, «Carta ya devuelta al vendedor» (en `recibida`, `verificacion` y `aprobada`). Rechazar esa línea (también por `reject-items`) no le manda correo. La fila no pinta «Convertir a inventario» y la solicitud no sale en «lista para pagar»; «Total aprobado» y «Ofertado» no cambian.
## 2. Base de las pruebas
Cartas 50000 y 30000, envío 18000, EN, español apagado; «No llegó» = `not_received`. Bien: mesa = sellado = 62000.
## 3. Criterios
- **NL-1** «No llegó» → aprobar, y aprobar → «No llegó» → aprobar, con y sin `received`: `200`, 62000. Rojo: no admitir `rechazada` al escribir la versión.
- **NL-2** Fila sembrada `aprobada` con `not_received`: 62000; los `GET` no escriben. Rojo: excluir por causa.
- **NL-3** Rechazada `other` con recogida elegida → aprobar: tres campos `null`; vendedor ve `pickup:null`. Rojo: no limpiarlos.
- **NL-4** Tras `pickup-done`, aprobar (con y sin `received`) y ajustar: `409 PICKUP_ALREADY_DONE`, nada cambia. Rojo: quitar la guarda.
- **NL-5** (`backend`) Forzando cada orden entre lectura y escritura y en 20 rondas: un solo `200`; la otra `409` (o `422` si `pickup-done` ya leyó `aprobada`); nunca `aprobada` con `pickupDoneAt` ni con bitácora `pickup_done`. Rojo (forzados): ignorar `count`; quitar `pickupDoneAt: null`.
- **NL-6** «No llegó» aún rechazada (mesa 12000) y otras causas no suman; los fallos de la regla 4 no escriben. Rojo: admitir toda `rechazada`. **NL-10** Rebaja aceptada 40000 → «No llegó» → aprobar sin `received` ⇒ línea 40000 (también en `items[]` del vendedor), total 70000, «Se deposita» y `pay-spei` 52000; causa y recogida `null`. Rojo: tomar lo ofertado.
- **NL-7** (`frontend`) Entregada sin botones; rechazada sin entregar, con ellos. Rojo: quitar la condición.
- **NL-8** (`frontend`) Cada respuesta de la regla 7 pinta su texto y recarga. Rojo: quitar el mapeo.
- **NL-9** (`backend`, `frontend`) Fila sembrada de la regla 8: pagar y convertir `409`; mesa sin cifra ni pagar; «Quitar de la cuenta» ⇒ sin correo y `pay-spei` sella 12000. Rojo: quitar cada guarda, aviso u omisión de correo.
- `qa`, POR MEDIR: «Aprobar al pactado» sobre rechazada sube «Se deposita» sin recargar.
## 4. Base de datos y reversa
Sin migración ni corrección de datos. Reversa: revertir el código.
## 5. Para el dueño
- Marcaste «No llegó» y sí venía: «Aprobar al pactado» y vuelve a sumar (con rebaja aceptada, lo aceptado). Lo marcado «Entregada» no se aprueba.
- No transfieras ni apruebes, y avisa: vino en versión que vale menos o la solicitud se cerró.
- No uses «rechazar como Otra y aprobar»: puede cerrar la solicitud sin pago.
## 6. Límites
- Los dos casos de «avisa»: sin camino correcto en la mesa (excepción a AUTO). `backend` + `arquitecto`, 2027-01-31.
- NL-S1 (pagar mientras cambia una carta): a re-medir en la unión.
- Versión menor sin baja: la mesa dice por error «ya entró al inventario o se pagó». `frontend`, 2027-01-31.
- Carta devuelta, `backend` 2027-01-31: ya pagadas no se corrigen; `POST /admin/inventory/items` aún la da de alta por API (§ALTA-LIGADA); ya en inventario no se quita ni se paga (avisa); si quitarla cierra la solicitud no hay correo (+`arquitecto`); `isPayable` sigue `true` a propósito (sale en «Por pagar» con el aviso), corregir su comentario.
- Sin aviso al vendedor al aprobar una rechazada, ni deshacer «Entregada». `backend` + `arquitecto`, 2027-01-31.
