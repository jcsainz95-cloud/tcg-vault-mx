<!-- BORRADOR del orquestador, puesto al día el 24-12 a las 21:40 UTC con la pasada corta de las dos compuertas sobre la UNIÓN con la rebaja aceptada: cabeza medida `8ad2c7f9` (fusión `ee0fb37b`), calidad `4a087917` y seguridad `5604d3c3` (las dos APRUEBAN CON OBSERVACIONES; NL-Q2, NL-S1 y NL-S5 CERRADOS); revisiones automáticas de rama 51 de 51 en verde sobre `8ad2c7f9`. NO abrir la PR hasta que: (1) esté PUBLICADA la de la rebaja aceptada (PR 219) y se haya unido `production` en esta rama (código: lo resuelve `backend` si choca; STATUS: una versión; después correr `_status_ids.py`); (2) haya revisiones automáticas en verde sobre una cabeza SIN [skip ci]; (3) estén cerradas las marcas [AL ABRIR] y quitado este comentario. Orden: después de la rebaja aceptada; ANTES que la del depósito al vendedor. Título propuesto: «Una carta aprobada después de «No llegó» ya suma en lo que se deposita (y lo ya devuelto no se aprueba)». -->

## De dónde sale esto

No es un pedido tuyo. Lo encontró seguridad el 24 de diciembre, al revisar otra publicación que viene en camino (la que le enseña al vendedor cuánto se le va a depositar). El problema ya estaba en tu tienda; no lo metió ningún cambio reciente.

## El problema

En «Solicitudes de venta», una carta que marcabas como «No llegó» y que después sí llegaba no se podía componer bien:

- Si era la primera vez que la aprobabas (nunca habías confirmado qué versión recibiste), la tienda no dejaba aprobarla (3 de 3 en la prueba).
- Si ya la habías aprobado antes de marcarla «No llegó», sí dejaba aprobarla otra vez, pero esa carta no sumaba en «Se deposita».

En la prueba (dos cartas, de MX$500.00 y MX$300.00, y MX$180.00 de envío) la mesa enseñaba MX$120.00 cuando lo correcto eran MX$620.00, y al confirmar el pago con esa cifra el sistema lo rechazaba (3 de 3). Como tú transfieres en tu banco antes de confirmar, el riesgo era transferir de menos y que el pago no quedara registrado.

Al revisarlo salió un segundo hueco: se podía aprobar, y por lo tanto pagar, una carta no aceptada que ya le habías devuelto al vendedor (marcada «Entregada»).

## Lo que te toca a ti

- **Antes de publicar:** nada. [AL ABRIR: confirmar que la publicación de la rebaja aceptada ya está arriba]
- **Después de publicar:** nada obligatorio. Si tienes una solicitud sin pagar en la que marcaste «No llegó» y luego aprobaste la carta, ábrela: «Se deposita» ya enseña la cifra completa y esa es la que se paga.
- **De ahí en adelante:**
  1. Marcaste «No llegó» y la carta sí venía: pulsa «Aprobar al pactado». Vuelve a sumar en «Se deposita» en ese momento, sin recargar la página. Si el vendedor ya había aceptado una rebaja en esa carta, vuelve a sumar lo aceptado, no lo ofrecido. Si el botón sale apagado, elige primero el idioma de la carta.
  2. Una carta que ya marcaste «Entregada» no se puede aprobar ni ajustar: su fila ya no trae esos botones.
  3. Si la mesa te dice «No transfieras: hay una carta que ya se devolvió al vendedor.», no transfieras y pulsa «Quitar de la cuenta» en esa carta.
     - Si quedan otras cartas, vuelve «Se deposita» con la cifra correcta y ya puedes pagar.
     - Si era la única carta que contaba, la solicitud se cierra sin pago y pasa a «Cerradas» sin ningún aviso en pantalla.
     - Si el botón «Quitar de la cuenta» no sale, es que esa carta ya entró al inventario: no transfieras y avísame.
  4. **No transfieras ni apruebes, y avísame**, en estos dos casos: la carta «No llegó» vino en una versión que vale menos (que lo ofrecido o, si hubo rebaja, que lo aceptado); o la solicitud ya se cerró. Hoy la mesa no tiene un camino correcto para ellos (mira «Límites»).
  5. No intentes componer una carta rechazándola con causa «Otra» para aprobarla después: si es la única carta que cuenta en la solicitud, al rechazarla la solicitud se cierra sin pago y al vendedor le llega el correo «Tu carta te espera», que dice «tu solicitud queda cerrada y no hay pago».
  6. Antes de devolverle una carta al vendedor, recarga la página: la lista «Piezas rechazadas» no se actualiza sola. Si aun así la tienda contesta «No se marcó como entregada porque la carta cambió. No la devuelvas todavía: revisa su estado.», no la devuelvas.

## Qué entra

- **La carta aprobada suma, venga de donde venga.** «Se deposita» y el pago usan la misma cuenta: solo quedan fuera las cartas no aceptadas. Calidad repitió tu caso en pantalla (9 veces en tres órdenes distintos, y 3 más ya con la rebaja aceptada unida): MX$120.00 pasa a MX$620.00, el botón dice «Confirmar pago de MX$620.00» y el pago queda registrado a la primera con «Monto neto depositado MX$620.00». Seguridad comparó la mesa contra el pago en 100 solicitudes armadas al azar: iguales en las 100.
- **Con rebaja aceptada se paga lo aceptado.** Si el vendedor ya había aceptado una rebaja en esa carta y luego la marcas «No llegó» y la apruebas, la fila queda «Aprobada con la baja aceptada» y suma lo aceptado, no lo ofrecido. En la prueba (carta de MX$500.00 con rebaja aceptada a MX$400.00): «Se deposita» MX$520.00, «Confirmar pago de MX$520.00» y «Monto neto depositado MX$520.00» (calidad, 5 de 5 en pantalla; seguridad, 84 de 84 por dentro). El correo «TCG HUNT — Te pagamos» le dice al vendedor MX$520.00.
- **Arregla también lo que ya esté así**, sin tocar la base de datos: se corrige al leer la solicitud.
- **Al aprobar una carta que estaba no aceptada** se borra lo que quedó de su devolución (la causa, y cómo y cuándo la iba a recoger el vendedor).
- **Lo ya devuelto no se aprueba.** Si se intenta, por ejemplo desde una pestaña sin recargar, no se guarda nada y la mesa avisa: «Esta carta ya se le devolvió al vendedor; no se aprueba ni se ajusta. No se guardó nada.» Si el intento es con «Bajar precio», tampoco se guarda nada, pero el aviso es otro: «Esta carta ya quedó resuelta; recarga la solicitud.»
- **Lo que ya se devolvió tampoco se paga.** Si una solicitud trae una carta aprobada que ya le habías devuelto al vendedor (solo puede venir de antes de esta publicación), la mesa no enseña «Se deposita» ni «Pagar por SPEI», y al pie de la solicitud dice: «No transfieras: hay una carta que ya se devolvió al vendedor.»
  - Ojo: «Total aprobado» y «Ofertado neto» siguen a la vista y todavía cuentan esa carta. No transfieras esas cifras.
  - En la fila de esa carta sale «Quitar de la cuenta». Al pulsarlo contesta «(nombre de la carta): quitada de la cuenta.», vuelve «Se deposita» con la cifra correcta y el pago entra a la primera (3 de 3 en la prueba).
  - Al vendedor no le llega correo por eso: ya tiene su carta.
  - Esa carta tampoco entra al inventario: su fila no trae «Convertir a inventario».
- **Si «Entregada» y aprobar se pulsan casi a la vez**, solo una de las dos queda. A quien pulsó «Entregada» y no ganó, la mesa le dice: «No se marcó como entregada porque la carta cambió. No la devuelvas todavía: revisa su estado.» Seguridad lo forzó 120 veces (aprobar o ajustar contra «Entregada»): en ninguna quedó una carta aprobada y marcada como devuelta a la vez.
- **Pagar mientras se cambia una carta ya no registra la cifra vieja.** Seguridad lo forzó 64 veces en cada combinación («No llegó», no aceptar, aprobar una carta rechazada y «Quitar de la cuenta», cada una contra pagar en el mismo instante): 0 pagos con la cifra de antes del cambio y 0 errores del servidor. Antes pasaba 4 de 40 veces.

## Qué vas a notar

- «Se deposita» sube en cuanto apruebas una carta que estaba como «No llegó», sin recargar. Si con eso la solicitud ya quedó lista, pasa a la pestaña «Por pagar» y ahí la encuentras.
- La fila de una carta no aceptada y ya «Entregada» conserva su estado, el motivo y las fechas, con «Entregada el …» al final. Lo que ya no trae es el selector ni los botones de decisión. Una no aceptada que todavía no entregas conserva sus botones.
- Dos avisos nuevos en español (los de arriba). Aparecen solo si la pantalla estaba atrasada o si dos personas pulsan a la vez.
- **El vendedor:** cuando apruebas una carta suya que estaba no aceptada, deja de ver la parte de la recogida de esa carta. No le llega correo por ese cambio (mira «Límites»).

## Base de datos

Esta publicación no trae cambios propios: ni estructura ni corrección de datos. El cambio de base de datos de la rebaja aceptada entra con su propia publicación (la 219), que va antes que esta. [AL ABRIR: confirmar que la 219 ya está publicada; si no, NO abrir]

## Cómo se revierte

Con el botón «Revert» de esta publicación en GitHub. No hay datos que deshacer; al revertir, vuelve el problema tal como estaba.

## Límites que conviene que sepas

- **Los dos casos de «avísame»** (versión que vale menos, solicitud cerrada): la mesa todavía no tiene un camino correcto. No se arregla aquí para no alargar esta publicación; queda con fecha 31 de enero.
- **Versión que vale menos, con rebaja aceptada:** la mesa no guarda nada y contesta «Algo salió mal · El monto no puede pasar de la oferta de la versión recibida (MX$300.00). No se guardó nada.» (2 de 2), sin decir qué hacer; además la fila da a entender que el vendedor tiene 7 días para decidir, y no es así. Es uno de los casos de «avísame». Se corrige el 31 de enero.
- **Versión que vale menos, sin rebaja:** la mesa no guarda nada, pero el aviso que da es equivocado: «Esta carta ya no admite decisiones: ya entró al inventario o ya se le pagó al vendedor, así que no se aprueba, ajusta ni rechaza. No se guardó nada…». No es cierto que haya entrado al inventario ni que se haya pagado: es uno de los casos de «avísame». Se corrige el 31 de enero.
- **Carta ya devuelta que además ya metiste al inventario** (si existiera alguna): sale el aviso «No transfieras…» pero no el botón «Quitar de la cuenta», y esa solicitud no se puede pagar desde la mesa. No transfieras y avísame. Cuántas hay en tu tienda no lo puedo medir. Queda con fecha 31 de enero.
- **Solicitudes que ya pagaste** con una carta que habías devuelto (si existiera alguna; en tu tienda no lo puedo medir): no se corrigen solas. Si recuerdas un caso así, avísame.
- **El vendedor no recibe correo** cuando apruebas una carta que estaba no aceptada, ni cuando quitar una carta ya devuelta cierra su solicitud. Y **«Entregada» no se puede deshacer**. Quedan con fecha 31 de enero.
- **La página del vendedor** todavía no enseña cuánto se le deposita con esta misma cuenta: en la prueba seguía leyendo «SE TE DEPOSITAN MX$620.00» con una carta marcada «No llegó», cuando recibiría MX$120.00; y con rebaja aceptada siguió leyendo MX$620.00 incluso después de pagarle MX$520.00. Eso lo corrige la siguiente publicación. Además, el correo «Una carta de tu solicitud de venta no llegó» le dijo que esa carta no se incluía y, si luego la apruebas, no le llega ninguna corrección (el de pago sí trae la cifra correcta).
- **Detalles de pantalla que quedan para el 31 de enero:**
  - «Piezas rechazadas» no se actualiza sola cuando apruebas una carta, y si «Entregada» falla ahí por un error del servidor no lo dice.
  - Un panel «No aceptar» o «No llegó» que ya tenías abierto sigue abierto aunque la carta pase a «Entregada», y dice que el vendedor recibe el correo aunque no se manda ninguno.
  - «Bajar precio» sobre una carta ya entregada no recarga la solicitud sola.
  - «Convertir todas» cuenta la carta ya devuelta en el número del botón: convierte las demás y, para esa, enseña un error con un código en inglés (PICKUP_ALREADY_DONE) y «Puedes reintentar: las ya dadas de alta se omiten.» Reintentar no cambia nada: esa carta no debe entrar al inventario (el vendedor ya la tiene); quítala de la cuenta.
  - El aviso «No transfieras…» sale al pie de la solicitud, en gris y lejos de la fila de la carta.
  - Las cartas de una solicitud pueden cambiar de orden en la mesa al aprobar una (5 de 10 en la prueba; ya pasaba antes de esta publicación). Fíjate en el nombre de la carta, no en su posición.

## Revisiones

- Calidad: aprobada con observaciones sobre la versión ya unida con la rebaja aceptada (todas están en «Límites»); nada en el código impide publicar. Dicho por calidad: tu caso 3 de 3; con rebaja aceptada 5 de 5; carta ya devuelta 2 de 2 (sale «No transfieras…», sin «Se deposita» ni pago; con «Quitar de la cuenta» se paga bien).
- Seguridad: aprobada con observaciones; nada impide publicar. Dicho por seguridad: la unión conserva lo de cada lado; con rebaja aceptada 84 de 84 pagan lo aceptado; pagar mientras se cambia una carta, 0 de 64 en cada combinación; después de «Entregada», 0 de 112 intentos cambian la carta.
- Revisiones automáticas: [AL ABRIR] **No publiques hasta que te avise que están en verde.**
