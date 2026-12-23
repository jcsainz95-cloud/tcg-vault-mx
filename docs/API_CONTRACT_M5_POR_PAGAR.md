# §M5-POR-PAGAR — «Por pagar» enseña lo que toca pagar (QA-LD2)

Va sobre §M5-VIVAS. **Sin esquema ni migración.** Backend: una condición; frontend: las pestañas. Se publican juntos.

## 1. Reglas
1. **Por pagar = `isPayable === true`** (dato del servidor) en una solicitud viva, sea `verificacion` o `aprobada`. El panel no recalcula «pagable».
2. **Verificando** = `recibida`, `verificacion` y `aprobada` sin `isPayable === true`. `M5_STATUS_TAB.aprobada` pasa a `verificando`; una sola función decide la pestaña (la regla 1 gana al mapa; estado de «Cerradas» nunca va a Por pagar). Contadores y lista la usan: cada viva en **una** pestaña; la suma de las cuatro es el `total` (sin buscador).
3. A medias (cartas compradas sin veredicto, baja sin respuesta, sin recepción, sin nada aprobado) ⇒ Verificando, con su botón apagado y avisos de hoy. La guía no cuenta aparte: manda `receivedAt`. Las cartas no compradas (`skip`) no frenan.
4. **Backend:** en la proyección admin (`buylist.service.ts:3854`) `isPayable` exige además `paidAt == null`, `closedAt == null` (como `pay-spei`, `:11228`, `:11235`) y **sin ajuste sin responder**: no (`adjustmentSentAt != null` y alguna línea `ajustada`). No basta `adjustmentSentAt`: aprobar o rechazar esa línea no lo limpia (solo aceptar, `:3441`) y escondería una pagable. No toca `isPayableSellRequest` ni `pay-spei`.
5. **Sin dato** (`isPayable` ausente o no booleano): nunca en Por pagar ni con botón. Si le pasa a una `verificacion`/`aprobada` viva, Por pagar muestra `No se pudo confirmar qué está listo para pagar. Actualiza la página.` / `Couldn’t confirm what is ready to pay. Refresh the page.`, aunque haya otras listas.
6. Si tras recargar una solicitud visible en Verificando pasa a Por pagar, aviso de página `La solicitud {id} ya está lista para pagar.` / `Request {id} is ready to pay.` con botón `Ir a «Por pagar»` / `Go to “To pay”` (patrón de `goVerifying`). No cambia de pestaña solo.
7. La tarjeta, sus acciones, roles, orden y buscador no cambian; `vault_operator` ve la misma pestaña, sin poder pagar.

## 2. Criterios de aceptación (→ mutación que lo pone rojo)
- **MP-1** `verificacion` pagable: está en Por pagar, no en Verificando. → quitar la regla 1 de la función.
- **MP-2** `aprobada` con `isPayable:false`: está en Verificando. → devolver `aprobada: 'por_pagar'`.
- **MP-3** `verificacion` con 1 de 2 compradas decididas: Verificando; al decidir la otra, Por pagar. → decidir la pestaña con `approvedTotalCents != null`.
- **MP-4** `isPayable` ausente: Verificando, pago apagado y aviso. → `!== false` en la función.
- **MP-5** `isPayable:false` sin ausentes: no hay aviso. → pintar el aviso siempre.
- **MP-6** `pagada` con `isPayable:true` falso de prueba: en ninguna pestaña viva. → quitar la guarda de «Cerradas».
- **MP-7** Con una de cada caso, también con filtro de cliente: contadores = filas de su pestaña y suman `total`. → contar por estado.
- **MP-8** (backend) filas `verificacion` completas con `paidAt`, con `closedAt`, o con `adjustmentSentAt` y una línea `ajustada`: `isPayable:false`; con `adjustmentSentAt` y ninguna `ajustada`: `true`. → quitar un término, o dejar solo `adjustmentSentAt == null`.
- **MP-9** Aviso de la regla 6 aparece y su botón abre Por pagar. → no disparar el aviso.
- **MP-10** Toda tarjeta de Por pagar dice «Se deposita», nunca «(estimado)». → meter en Por pagar toda `verificacion`.
- **MP-11** 390 y 1280 px, es y en: pestañas, contadores y ambos avisos sin desbordar la página. → `flex-nowrap` en la barra.

## 3. Tareas
- **backend:** regla 4, MP-8.
- **frontend:** reglas 1-3, 5-7, demás MP; ajustar mock y pruebas que asumían pestaña por estado. MV-1 (§M5-VIVAS) pasa a exigir una `aprobada` pagable.
- **qa + seguridad-lead:** obligatorios (`buylist`); MP-1, MP-3, MP-7 contra el servidor real.
- **devops:** nada.

## 4. Supuesto: comprobar leyendo el código antes de construir; si falla, PARAR
- **S1** `itemStatus:'ajustada'` solo se escribe en `:9235` (fuera del ciclo, con `:9292`), `:10449` (guarda `:10400`) y `:10714` (guarda `:10599-10609`): estas dos, en ciclo y línea `buy`, que `isPayable` ya excluye.

## 5. Límites, AUTO, reversa, fuera
- No se sabe aquí: datos de producción (NO MEDIDO); el tope mensual y `PAYOUT_CHANGED` pueden rechazar al registrar una fila listada; la pantalla es una foto (otro admin pudo pagarla).
- AUTO: se deriva en cada lectura; sin job ni captura; una carga fallida se reintenta como en §M5-VIVAS.
- Reversa: revertir el commit; no escribe datos.
- Fuera: salir de todas las vivas (es §M5-VIVAS), cálculo o ejecución del pago, reporte de lectura. Preguntas al dueño: ninguna.
- Medido: `pay-spei` sí paga con ajuste sin responder; va en el lote `API_CONTRACT_AJUSTE_LEGADO.md`.
