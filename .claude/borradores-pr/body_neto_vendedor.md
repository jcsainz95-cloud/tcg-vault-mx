<!-- NO ABRIR esta PR hasta que estén PUBLICADOS (1) el arreglo de la baja aceptada y (2) el arreglo de «No llegó» (NV-S2, rama `claude/no-llego-aprobada`). Con ellos fuera de `production` serían FALSAS «No cambia: lo que se paga», «No mueve ningún pago», «no cambia nada en la base» y «No hay datos que deshacer», y el «Revert» borraría la carpeta de la corrección de datos de la baja aceptada (su contrato §4 lo prohíbe). AL ABRIR: unir `production`, pasada corta de las dos revisiones sobre esa unión (criterio NV-10), cerrar las marcas AL ABRIR y quitar este comentario. Corregido el 24-12 con la lista NV-Q5 de calidad. -->

## Qué entra

- **De dónde sale:** no es un pedido tuyo. Calidad lo encontró el 23 de diciembre al revisar el arreglo de la baja aceptada (AL ABRIR: su número). Ya existía en la tienda antes de ese arreglo.
- **El problema:** el vendedor que acepta una baja de precio seguía leyendo en su solicitud «Se te depositan» con la cifra de antes de la baja, incluso ya pagado. En la prueba aceptó bajar una carta de MX$500.00 a MX$400.00, con envío de MX$180.00: su página decía MX$320.00 y el depósito real era MX$220.00.
- **Ahora la página del vendedor saca esa cifra con la misma cuenta que usa el pago** (las excepciones conocidas están en «Límites conocidos»):
  - Si nada cambió respecto a tu oferta, su página queda exactamente como hoy (calidad comparó el texto: 16 de 16 iguales).
  - Con una baja que ya aceptó: «SE TE DEPOSITAN MX$220.00» (antes MX$320.00) y, debajo, «Lo que te ofrecimos» con la cifra original. En cada carta que cambió, «Antes ofrecimos …».
  - Con una baja esperando su respuesta: «SE TE DEPOSITARÍAN (ESTIMADO) MX$220.00» y «Cuenta con el nuevo precio propuesto, que aún no aceptas.»
  - Con una baja que rechazó o dejó vencer, o una carta que no se compra: la cifra deja de contar esa carta (en la prueba, de MX$620.00 a MX$120.00). Mientras falte decidir alguna carta se lee «SE TE DEPOSITARÍAN (ESTIMADO)» con «Puede cambiar cuando revisemos tus cartas.»; con todo decidido, «SE TE DEPOSITAN».
  - Ya pagada: «TE DEPOSITAMOS MX$220.00». Lo que se pagó antes de estos arreglos se sigue viendo como se pagó (en la prueba, «TE DEPOSITAMOS MX$320.00»): es lo que de verdad salió.
  - Cerrada sin pago (rechazada o vencida): ya no dice «Se te depositan»; quedan el valor de la carta, el envío y «LO QUE TE OFRECIMOS MX$320.00».
  - Caso raro, solo en solicitudes viejas: una carta que quedó aprobada y que ya le devolviste al vendedor. Su página deja de contarla (AL ABRIR: textos y cifras de calidad; en la prueba, de MX$620.00 a MX$120.00). Tu panel ya te avisa «No transfieras: hay una carta que ya se devolvió al vendedor.» y no deja pagar hasta que pulses «Quitar de la cuenta»; al pulsarlo, tu panel y la página del vendedor dicen lo mismo.
  - La frase «…nueva oferta MX$400.00 (antes MX$500.00). Acéptala o recházala en 7 días.» ya solo sale mientras la baja espera respuesta. Antes seguía ahí después de responder.
- No cambia: lo que se paga, «Solicitudes de venta», los correos ni la oferta original.

## Base de datos

Este arreglo no cambia nada en la base: no trae corrección de datos ni escribe nada (medido: su carpeta de la base de datos es idéntica a la del arreglo de la baja aceptada, que ya está publicado: AL ABRIR, su número).

## Dinero

No mueve ningún pago: solo cambia lo que el vendedor LEE. La cifra la calcula el servidor con la misma cuenta que usa el pago; la página no hace sumas ni restas.

- Seguridad, sobre la versión ya unida con la baja aceptada: 300 solicitudes al azar. Fuera de la baja vencida sin cerrar (ver «Límites conocidos») y del caso de «No llegó» (arreglado aparte: AL ABRIR, su número), lo que lee el vendedor y lo que dice tu panel coincidieron siempre, y en las 59 que llegaron a pagarse lo leído fue lo sellado: 0 diferencias. Leyendo mientras se aprueba, se paga, se acepta o se cierra una baja: 1,200 lecturas, ninguna por encima de lo pagado.
- Calidad, por pantalla sobre la misma versión: vendedor «SE TE DEPOSITAN MX$220.00» = tu panel «SE DEPOSITA MX$220.00» = botón «CONFIRMAR PAGO DE MX$220.00»; el pago entró a la primera 3 de 3.

## Cómo se revierte

Con el botón «Revert» de esta PR: la página del vendedor vuelve a mostrar la cifra de la oferta. No hay datos que deshacer (leer la solicitud no escribe nada: 0 escrituras en 30 lecturas medidas).

## Qué revisar en la tienda después de publicar

- Si tienes a la mano una solicitud con una baja aceptada, ábrela con la cuenta del vendedor: la cifra de «SE TE DEPOSITAN» (está a media página) debe ser la misma que «Se deposita» en «Solicitudes de venta».
- Una solicitud normal, sin bajas, se ve igual que antes.

## Límites conocidos

- **Baja vencida que la tienda aún no cierra (como mucho un día):** el vendedor ya lee la cifra sin esa carta y tu panel todavía la cuenta en «Se deposita» (en la prueba, el vendedor MX$220.00 y tu panel «(ESTIMADO) MX$420.00»). En ese estado no se puede pagar (3 de 3). Se igualan cuando la tienda cierra la baja. Si antes pulsas «Aprobar al pactado (retira la baja)», se paga lo pactado y la cifra del vendedor sube (en la prueba, de MX$220.00 a MX$520.00). Arreglo aparte, antes del 31 de enero.
- **Versión que vale más y aún no apruebas:** la carta dice «Te pagamos MX$600.00» mientras el depósito dice «SE TE DEPOSITAN MX$320.00». Se contradicen a la vista hasta que apruebes; ya pasaba antes. El depósito nunca dice de más.
- Si la mesa vuelve a decidir una carta, la cifra vigente cambia.
- Cuando lo que queda por pagar no cubre el envío, se deposita MX$0.00 y la resta a la vista no cuadra. Si no queda ninguna carta en el depósito, se lee «Valor de tus 0 cartas».
- Una solicitud vieja que quedó cerrada o pagada pero sigue marcada como viva: el vendedor aún lee «Se te depositan» con cifra. No se puede pagar (medido 30 de 30).
- Textos que se corrigen en la publicación de pantalla (antes del 31 de enero): con la baja aceptada o ya pagada sigue «Tienes hasta el … la oferta vence» y «al precio de esta oferta»; en inglés el motivo de la baja sale en español; en teléfono, el importe que cambió queda alineado a la izquierda; la lista de ventas del vendedor muestra un total sin decir qué es.
- No medido: tu tienda; cuántos vendedores tienen hoy una baja aceptada; lector de pantalla y contraste.

## Pregunta para ti (no frena; rige lo que está entre paréntesis)

- Cuando el depósito cambia, ¿el vendedor sigue viendo debajo «Lo que te ofrecimos: MX$…»? (Sí.)

## Orden

AL ABRIR: confirmar el orden y los números. Va después del arreglo de la baja aceptada y del arreglo de «No llegó»; los dos ya publicados cuando se abra esta.

## Revisiones

- **Servidor (backend):** unió la baja aceptada y dejó una sola corrección de lectura para todas las pantallas; las revisiones automáticas de ese código dieron 51 de 51.
- **Pantalla (frontend):** sin cambios desde su pasada (antes de unir la baja aceptada): 695 archivos de pruebas en verde (7,988 pruebas); 6 de 6 y 3 de 3 errores sembrados detectados (dicho por él).
- **Seguridad (seguridad-lead):** APROBADO CON OBSERVACIONES sobre la versión unida: 0 hallazgos críticos o altos; uno medio que ya existía en la tienda (el de «No llegó», arreglado en publicación aparte). 614 de 614 pruebas de compra y 1,727 unitarias; 14 de 18 errores sembrados detectados (los 4 restantes, anotados para enero).
- **Calidad (qa):** APROBADO CON OBSERVACIONES sobre la versión unida; nada del código condiciona publicar. 155 de 155 pruebas de servidor (las de este arreglo, 52 de 52), 245 de 245 de pantalla y 8 de 8 recorridos reales en navegador. En su pasada anterior: 80 de 80 pantallas en español e inglés, teléfono y escritorio, sin desbordes.
- **Diseño (arquitecto):** ratificó publicar como está y dejó las deudas con fecha.
- **Pasada final sobre la unión con lo publicado:** AL ABRIR (panel = vendedor = lo sellado también con el arreglo de «No llegó» dentro).
- **Revisiones automáticas:** AL ABRIR (las de la cabeza de la PR).
