## Qué entra

- **De dónde sale:** no es un pedido tuyo. Calidad lo encontró el 23 de diciembre al revisar el arreglo de la baja aceptada (AL ABRIR: su número). Ya existía en la tienda antes de ese arreglo.
- **El problema:** el vendedor que acepta una baja de precio seguía leyendo en su solicitud «Se te depositan» con la cifra de antes de la baja, incluso ya pagado. En la prueba aceptó bajar una carta de MX$500.00 a MX$400.00, con envío de MX$180.00: su página decía MX$320.00 y el depósito real era MX$220.00.
- **Ahora lo que el vendedor lee que se le deposita es lo que se le va a transferir:**
  - Si nada cambió respecto a tu oferta, su página queda exactamente como hoy (calidad comparó el texto: 16 de 16 iguales).
  - Con una baja que ya aceptó: «SE TE DEPOSITAN MX$220.00» (antes MX$320.00) y, debajo, «Lo que te ofrecimos» con la cifra original. En cada carta que cambió, «Antes ofrecimos …».
  - Con una baja esperando su respuesta: «SE TE DEPOSITARÍAN (ESTIMADO) MX$220.00» y «Cuenta con el nuevo precio propuesto, que aún no aceptas.»
  - Con una baja que rechazó o dejó vencer, o una carta que no se compra: la cifra deja de contar esa carta (en la prueba, de MX$620.00 a «(ESTIMADO) MX$120.00») con «Puede cambiar cuando revisemos tus cartas.»
  - Ya pagada: «TE DEPOSITAMOS MX$220.00».
  - Cerrada sin pago: ya no dice «Se te depositan»; solo «LO QUE TE OFRECIMOS MX$320.00».
  - La frase «…nueva oferta MX$400.00 (antes MX$500.00). Acéptala o recházala en 7 días.» ya solo sale mientras la baja espera respuesta. Antes seguía ahí después de responder.
- No cambia: lo que se paga, «Solicitudes de venta», los correos ni la oferta original.

## Base de datos

Este arreglo no cambia nada en la base: no trae corrección de datos ni escribe nada (medido: no toca la carpeta de la base de datos). AL ABRIR: si el arreglo de la baja aceptada aún no está publicado, esta publicación lo trae dentro, con su corrección de datos; por eso va después.

## Dinero

No mueve ningún pago: solo cambia lo que el vendedor LEE. La cifra la calcula el servidor con la misma cuenta que usa el pago; la página no hace sumas ni restas.

- Seguridad armó 416 solicitudes al azar. En las 329 que llegaron a pagarse, lo que el vendedor leía justo antes era, al centavo, lo que se selló como pagado: 0 diferencias. Con dos acciones a la vez (aceptar, aprobar, pagar), 216 intentos sin una sola lectura por encima de lo pagado.
- Calidad lo comprobó por pantalla, 6 de 6: «Se deposita» en tu panel = la ventana de «Pagar por SPEI» = «Te depositamos» del vendedor.

## Cómo se revierte

Con el botón «Revert» de esta PR: la página del vendedor vuelve a mostrar la cifra de la oferta. No hay datos que deshacer (leer la solicitud no escribe nada: 0 escrituras en 30 lecturas medidas).

## Qué revisar en la tienda después de publicar

- Si tienes a la mano una solicitud con una baja aceptada, ábrela con la cuenta del vendedor: la cifra grande de arriba debe ser la misma que «Se deposita» en «Solicitudes de venta».
- Una solicitud normal, sin bajas, se ve igual que antes.

## Límites conocidos

- **Baja vencida que la tienda aún no cierra (como mucho un día):** el vendedor ya lee la cifra sin esa carta y tu panel todavía la cuenta en «Se deposita» (en la prueba, MX$120.00 contra MX$520.00). En ese estado no se puede pagar y se igualan solos. Arreglo aparte, antes del 31 de enero.
- **Versión que vale más y aún no apruebas:** la carta dice «Te pagamos MX$600.00» mientras arriba dice «SE TE DEPOSITAN MX$320.00». Se contradicen a la vista hasta que apruebes; ya pasaba antes. El depósito nunca dice de más.
- Si la mesa vuelve a decidir una carta, la cifra vigente cambia.
- Cuando lo que queda por pagar no cubre el envío, se deposita MX$0.00 y la resta a la vista no cuadra. Si no queda ninguna carta en el depósito, se lee «Valor de tus 0 cartas».
- Una solicitud vieja que quedó cerrada o pagada pero sigue marcada como viva: el vendedor aún lee «Se te depositan» con cifra. No se puede pagar (medido 30 de 30).
- Textos que se corrigen en la publicación de pantalla (antes del 31 de enero): con la baja aceptada o ya pagada sigue «Tienes hasta el … la oferta vence» y «al precio de esta oferta»; en inglés el motivo de la baja sale en español; en teléfono, el importe que cambió queda alineado a la izquierda; la lista de ventas del vendedor muestra un total sin decir qué es.
- No medido: tu tienda; cuántos vendedores tienen hoy una baja aceptada; lector de pantalla y contraste.

## Pregunta para ti (no frena; rige lo que está entre paréntesis)

- Cuando el depósito cambia, ¿el vendedor sigue viendo debajo «Lo que te ofrecimos: MX$…»? (Sí.)

## Orden

AL ABRIR: confirmar el orden y los números. Va después del arreglo de la baja aceptada, que trae dentro: si aquel se publica antes, aquí solo entra lo de esta PR.

## Revisiones

- **Servidor (backend):** su suite 42 de 42 en tres órdenes; 36 suites de compra 600 de 600; 1,707 unitarias; 21 de 21 errores sembrados detectados (dicho por él).
- **Pantalla (frontend):** 695 archivos de pruebas en verde (7,988 pruebas); 6 de 6 y 3 de 3 errores sembrados detectados (dicho por él).
- **Seguridad (seguridad-lead):** APROBADO, sin hallazgos críticos, altos ni medios. Calidad técnica aprobada con dos observaciones bajas para enero.
- **Calidad (qa):** APROBADO CON OBSERVACIONES; nada condiciona publicar. 80 de 80 pantallas en español e inglés, teléfono y escritorio, sin desbordes.
- **Diseño (arquitecto):** ratificó publicar como está y dejó las deudas con fecha.
- **Revisiones automáticas:** AL ABRIR (las de la cabeza de la PR; el código del lote dio 51 de 51 antes de unir la baja aceptada).
