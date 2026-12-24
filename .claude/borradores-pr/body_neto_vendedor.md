## Qué entra

- **De dónde sale:** no es un pedido tuyo. Calidad lo encontró el 23 de diciembre al revisar el arreglo de la baja aceptada (AL ABRIR: su número). Ya existía en la tienda antes de ese arreglo.
- **El problema:** el vendedor que acepta una baja de precio seguía leyendo en su solicitud «Se te depositan» con la cifra de antes de la baja, incluso ya pagado. En la prueba aceptó bajar una carta de MX$500.00 a MX$400.00, con envío de MX$180.00: su página decía MX$320.00 y el depósito real era MX$220.00.
- **Ahora lo que el vendedor lee que se le deposita es lo que se le va a transferir:**
  - Si nada cambió respecto a tu oferta, su página queda exactamente como hoy.
  - Con una baja que ya aceptó, o con una carta que al final no se compra: lee la cifra vigente y, debajo, «Lo que te ofrecimos» con la cifra original. En cada carta que cambió, «Antes ofrecimos …».
  - Con una baja esperando su respuesta: lee «Se te depositarían (estimado)» con la cifra que resultaría y «Cuenta con el nuevo precio propuesto, que aún no aceptas.»
  - Ya pagada: lee «Te depositamos» con lo que se transfirió.
  - Cerrada sin pago: ya no dice «Se te depositan»; solo «Lo que te ofrecimos».
- No cambia: lo que se paga, «Solicitudes de venta», los correos ni la oferta original.

## Base de datos

AL ABRIR: confirmar con el diff. Por diseño no cambia nada: no hay migración ni datos que se escriban.

## Dinero

No mueve ningún pago: solo cambia lo que el vendedor LEE. La cifra la calcula el servidor con la misma cuenta que usa el pago; la página no hace sumas ni restas. AL ABRIR: lo que midieron seguridad y calidad (la cifra que lee el vendedor coincide con lo que se transfiere, también con dos acciones a la vez).

## Cómo se revierte

AL ABRIR: confirmar. Por diseño basta el botón «Revert» de esta PR: la página del vendedor vuelve a mostrar la cifra de la oferta. No hay datos que deshacer.

## Qué revisar en la tienda después de publicar

- AL ABRIR: cómo abrir como vendedor una solicitud con una baja aceptada y comprobar que la cifra de arriba es la misma que «Se deposita» en «Solicitudes de venta».
- Una solicitud normal, sin bajas, se ve igual que antes.

## Límites conocidos

- Si al recibir llega una versión que vale más y aún no se aprueba, el vendedor lee de menos hasta que se apruebe. Nunca de más.
- Si la mesa vuelve a decidir una carta, la cifra vigente cambia.
- Cuando lo que queda por pagar no cubre el envío, se deposita MX$0.00 y la resta a la vista no cuadra.
- El texto de la oferta sigue diciendo «al precio de esta oferta» después de una baja aceptada.
- Para la publicación de pantalla del 31 de enero: la lista de ventas del vendedor muestra un total sin decir qué es, y el flujo viejo sin oferta suma en la página.
- No medido: tu tienda; cuántos vendedores tienen hoy una baja aceptada.
- AL ABRIR: lo que digan calidad y seguridad.

## Pregunta para ti (no frena; rige lo que está entre paréntesis)

- Cuando el depósito cambia, ¿el vendedor sigue viendo debajo «Lo que te ofrecimos: MX$…»? (Sí.)

## Orden

AL ABRIR: confirmar el orden y los números. Va después del arreglo de la baja aceptada, que trae dentro: si aquel se publica antes, aquí solo entra lo de esta PR.

## Revisiones

- **Servidor (backend):** AL ABRIR.
- **Pantalla (frontend):** AL ABRIR.
- **Seguridad (seguridad-lead):** AL ABRIR.
- **Calidad (qa):** AL ABRIR.
- **Revisiones automáticas:** AL ABRIR (las de la cabeza de la PR).
