<!-- BORRADOR del orquestador, revisado el 24-12 con lo que midieron calidad (`f5135840`) y seguridad (`8d3cb440`) sobre la cabeza `f62928ed`; revisiones automáticas 51 de 51 en verde sobre el código `d0f2572c`. NO abrir la PR hasta que: (1) esté PUBLICADA la de la rebaja aceptada (§BAJA-ACEPTADA) y `backend` haya unido `production` en esta rama (chocan `buylist.service.ts` y `buylist-payout.ts`; la prueba NL-6 «baja ACEPTADA y luego rechazada: aprobar con received sigue en 409» era un parche hasta aquella publicación, cuya regla 1 dice que aprobar una línea con baja aceptada paga lo aceptado «también tras rechazarla»: qué queda lo decide `arquitecto`); (2) calidad y seguridad hagan una pasada corta sobre la unión y RE-MIDAN NL-Q2 / NL-S5 (rebaja aceptada → «No llegó» → aprobar debe pagar lo aceptado); (3) haya revisiones automáticas en verde sobre una cabeza SIN [skip ci]; (4) estén cerradas las marcas [AL ABRIR] y quitado este comentario. Orden: después de la 218 y de la rebaja aceptada; ANTES que la del depósito al vendedor. Título propuesto: «Una carta aprobada después de «No llegó» ya suma en lo que se deposita (y lo ya devuelto no se aprueba)». -->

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
  1. Marcaste «No llegó» y la carta sí venía: pulsa «Aprobar al pactado». Vuelve a sumar en «Se deposita» en ese momento, sin recargar la página.
  2. Una carta que ya marcaste «Entregada» no se puede aprobar ni ajustar: su fila ya no trae esos botones.
  3. Si la mesa te dice «No transfieras: hay una carta que ya se devolvió al vendedor.», no transfieras y pulsa «Quitar de la cuenta» en esa carta.
     - Si quedan otras cartas, vuelve «Se deposita» con la cifra correcta y ya puedes pagar.
     - Si era la única carta que contaba, la solicitud se cierra sin pago y pasa a «Cerradas» sin ningún aviso en pantalla.
     - Si el botón «Quitar de la cuenta» no sale, es que esa carta ya entró al inventario: no transfieras y avísame.
  4. **No transfieras ni apruebes, y avísame**, en estos tres casos: la carta «No llegó» vino en una versión que vale menos; tenía una rebaja que el vendedor ya había aceptado; o la solicitud ya se cerró. Hoy la mesa no tiene un camino correcto para ellos (mira «Límites»). [AL ABRIR: quitar el caso de la rebaja si la unión ya lo paga bien]
  5. No intentes componer una carta rechazándola con causa «Otra» para aprobarla después: si es la única carta que cuenta en la solicitud, al rechazarla la solicitud se cierra sin pago y al vendedor le llega el correo «Tu carta te espera», que dice «tu solicitud queda cerrada y no hay pago».
  6. Antes de devolverle una carta al vendedor, recarga la página: la lista «Piezas rechazadas» no se actualiza sola. Si aun así la tienda contesta «No se marcó como entregada porque la carta cambió. No la devuelvas todavía: revisa su estado.», no la devuelvas.
  7. No pagues una solicitud mientras otra pestaña u otra persona le está cambiando cartas (mira «Límites»).

## Qué entra

- **La carta aprobada suma, venga de donde venga.** «Se deposita» y el pago usan la misma cuenta: solo quedan fuera las cartas no aceptadas. Calidad repitió tu caso 9 veces en pantalla, en tres órdenes distintos: MX$120.00 pasa a MX$620.00, el botón dice «Confirmar pago de MX$620.00» y el pago queda registrado a la primera con «Monto neto depositado MX$620.00». Seguridad comparó la mesa contra el pago en 100 solicitudes armadas al azar: iguales en las 100.
- **Arregla también lo que ya esté así**, sin tocar la base de datos: se corrige al leer la solicitud.
- **Al aprobar una carta que estaba no aceptada** se borra lo que quedó de su devolución (la causa, y cómo y cuándo la iba a recoger el vendedor).
- **Lo ya devuelto no se aprueba.** Si se intenta, por ejemplo desde una pestaña sin recargar, no se guarda nada y la mesa avisa: «Esta carta ya se le devolvió al vendedor; no se aprueba ni se ajusta. No se guardó nada.» Si el intento es con «Bajar precio», tampoco se guarda nada, pero el aviso es otro: «Esta carta ya quedó resuelta; recarga la solicitud.»
- **Lo que ya se devolvió tampoco se paga.** Si una solicitud trae una carta aprobada que ya le habías devuelto al vendedor (solo puede venir de antes de esta publicación), la mesa no enseña «Se deposita» ni «Pagar por SPEI», y al pie de la solicitud dice: «No transfieras: hay una carta que ya se devolvió al vendedor.»
  - Ojo: «Total aprobado» y «Ofertado neto» siguen a la vista y todavía cuentan esa carta. No transfieras esas cifras.
  - En la fila de esa carta sale «Quitar de la cuenta». Al pulsarlo contesta «(nombre de la carta): quitada de la cuenta.», vuelve «Se deposita» con la cifra correcta y el pago entra a la primera (3 de 3 en la prueba).
  - Al vendedor no le llega correo por eso: ya tiene su carta.
  - Esa carta tampoco entra al inventario: su fila no trae «Convertir a inventario».
- **Si «Entregada» y aprobar se pulsan casi a la vez**, solo una de las dos queda. A quien pulsó «Entregada» y no ganó, la mesa le dice: «No se marcó como entregada porque la carta cambió. No la devuelvas todavía: revisa su estado.» Seguridad lo forzó 120 veces (aprobar o ajustar contra «Entregada»): en ninguna quedó una carta aprobada y marcada como devuelta a la vez.

## Qué vas a notar

- «Se deposita» sube en cuanto apruebas una carta que estaba como «No llegó», sin recargar. Si con eso la solicitud ya quedó lista, pasa a la pestaña «Por pagar» y ahí la encuentras.
- La fila de una carta no aceptada y ya «Entregada» conserva su estado, el motivo y las fechas, con «Entregada el …» al final. Lo que ya no trae es el selector ni los botones de decisión. Una no aceptada que todavía no entregas conserva sus botones.
- Dos avisos nuevos en español (los de arriba). Aparecen solo si la pantalla estaba atrasada o si dos personas pulsan a la vez.
- **El vendedor:** cuando apruebas una carta suya que estaba no aceptada, deja de ver la parte de la recogida de esa carta. No le llega correo por ese cambio (mira «Límites»).

## Base de datos

No cambia nada: ni estructura ni corrección de datos.

## Cómo se revierte

Con el botón «Revert» de esta publicación en GitHub. No hay datos que deshacer; al revertir, vuelve el problema tal como estaba.

## Límites que conviene que sepas

- **Los tres casos de «avísame»** (versión que vale menos, rebaja ya aceptada, solicitud cerrada): la mesa todavía no tiene un camino correcto. No se arregla aquí para no alargar esta publicación; queda con fecha 31 de enero.
- **Carta con rebaja aceptada:** si la marcas «No llegó» y luego la apruebas, la tienda no avisa: la fila dice «Aprobada con la baja aceptada» pero se paga lo ofrecido. En la prueba depositaba MX$620.00 cuando lo aceptado daba MX$520.00 (2 de 2). [AL ABRIR: lo corrige la publicación de la rebaja aceptada, que va ANTES que esta; re-medir sobre la unión y, si ya paga lo aceptado, quitar este límite]
- **Versión que vale menos, sin rebaja:** la mesa no guarda nada, pero el aviso que da es equivocado: «Esta carta ya no admite decisiones: ya entró al inventario o ya se le pagó al vendedor, así que no se aprueba, ajusta ni rechaza. No se guardó nada…». No es cierto que haya entrado al inventario ni que se haya pagado: es uno de los casos de «avísame». Se corrige el 31 de enero.
- **Carta ya devuelta que además ya metiste al inventario** (si existiera alguna): sale el aviso «No transfieras…» pero no el botón «Quitar de la cuenta», y esa solicitud no se puede pagar desde la mesa. No transfieras y avísame. Cuántas hay en tu tienda no lo puedo medir. Queda con fecha 31 de enero.
- **Solicitudes que ya pagaste** con una carta que habías devuelto (si existiera alguna; en tu tienda no lo puedo medir): no se corrigen solas. Si recuerdas un caso así, avísame.
- **Pagar mientras se cambia una carta** (ya existía; no lo causa esta publicación): si en el mismo instante se paga una solicitud y otra pestaña o persona marca «No llegó» o aprueba una de sus cartas, el pago puede quedar registrado con la cifra de antes del cambio. Seguridad lo forzó: 4 de 40 veces. Es un arreglo aparte, con fecha 31 de enero.
- **El vendedor no recibe correo** cuando apruebas una carta que estaba no aceptada, ni cuando quitar una carta ya devuelta cierra su solicitud. Y **«Entregada» no se puede deshacer**. Quedan con fecha 31 de enero.
- **La página del vendedor** todavía no enseña cuánto se le deposita con esta misma cuenta: en la prueba seguía leyendo «SE TE DEPOSITAN MX$620.00» con una carta marcada «No llegó», cuando recibiría MX$120.00. Eso lo corrige la siguiente publicación.
- **Detalles de pantalla que quedan para el 31 de enero:**
  - «Piezas rechazadas» no se actualiza sola cuando apruebas una carta, y si «Entregada» falla ahí por un error del servidor no lo dice.
  - Un panel «No aceptar» o «No llegó» que ya tenías abierto sigue abierto aunque la carta pase a «Entregada», y dice que el vendedor recibe el correo aunque no se manda ninguno.
  - «Bajar precio» sobre una carta ya entregada no recarga la solicitud sola.
  - «Convertir todas» cuenta la carta ya devuelta en el número del botón: convierte las demás y, para esa, enseña un error con un código en inglés (PICKUP_ALREADY_DONE) y «Puedes reintentar: las ya dadas de alta se omiten.» Reintentar no cambia nada: esa carta no debe entrar al inventario (el vendedor ya la tiene); quítala de la cuenta.
  - El aviso «No transfieras…» sale al pie de la solicitud, en gris y lejos de la fila de la carta.

## Revisiones

- Calidad: aprobada con observaciones (todas están en «Límites»); nada en el código impide publicar. [AL ABRIR: resultado de la pasada corta sobre la unión]
- Seguridad: aprobada con observaciones; nada impide publicar. [AL ABRIR: resultado de la pasada corta sobre la unión]
- Revisiones automáticas: [AL ABRIR] **No publiques hasta que te avise que están en verde.**
