<!-- BORRADOR del orquestador. NO abrir la PR hasta que: (1) calidad y seguridad aprueben la cabeza final; (2) haya revisiones automáticas en verde sobre una cabeza SIN [skip ci]; (3) si `production` se movió, esté unida (si choca código lo resuelve `backend`, con pasada corta de las dos revisiones); (4) estén cerradas todas las marcas [POR MEDIR] y [AL ABRIR] y quitado este comentario. Orden: después de la 218; ANTES que la del depósito al vendedor. Las frases de pantalla las comprueba `qa` (punto 8 de su encargo). Título propuesto: «Una carta aprobada después de «No llegó» ya suma en lo que se deposita (y lo ya devuelto no se aprueba)». -->

## De dónde sale esto

No es un pedido tuyo. Lo encontró seguridad el 24 de diciembre, al revisar otra publicación que viene en camino (la que le enseña al vendedor cuánto se le va a depositar). El problema ya estaba en tu tienda; no lo metió ningún cambio reciente.

## El problema

En «Solicitudes de venta», si marcabas una carta como «No llegó» y después la aprobabas porque sí venía, esa carta no sumaba en «Se deposita».

En la prueba (dos cartas, de MX$500.00 y MX$300.00, y MX$180.00 de envío) la mesa enseñaba MX$120.00 cuando lo correcto eran MX$620.00, y al confirmar el pago con esa cifra el sistema lo rechazaba. Como tú transfieres en tu banco antes de confirmar, el riesgo era transferir de menos y que el pago no quedara registrado.

Al revisarlo salió un segundo hueco: se podía aprobar, y por lo tanto pagar, una carta no aceptada que ya le habías devuelto al vendedor (marcada «Entregada»).

## Lo que te toca a ti

- **Antes de publicar:** nada.
- **Después de publicar:** nada obligatorio. Si tienes una solicitud sin pagar en la que marcaste «No llegó» y luego aprobaste la carta, ábrela: «Se deposita» ya enseña la cifra completa y esa es la que se paga.
- **De ahí en adelante:**
  1. Marcaste «No llegó» y la carta sí venía: pulsa «Aprobar al pactado». Vuelve a sumar en «Se deposita».
  2. Una carta que ya marcaste «Entregada» no se puede aprobar ni ajustar: su fila ya no trae esos botones.
  3. Si la mesa te dice «No transfieras: hay una carta que ya se devolvió al vendedor.», no transfieras: pulsa «Quitar de la cuenta» en esa carta y paga la cifra que salga después.
  4. **No transfieras ni apruebes, y avísame**, en estos tres casos: la carta «No llegó» vino en una versión que vale menos; tenía una rebaja que el vendedor ya había aceptado; o la solicitud ya se cerró. Hoy la mesa no tiene un camino correcto para ellos (mira «Límites»).
  5. No intentes componer una carta rechazándola con causa «Otra» para aprobarla después: si es la única carta que cuenta en la solicitud, al rechazarla la solicitud se cierra sin pago y al vendedor le llega el correo de que no hay pago. [POR MEDIR en pantalla: calidad, punto 6.v]

## Qué entra

- **La carta aprobada suma, venga de donde venga.** «Se deposita» y el pago usan la misma cuenta: solo quedan fuera las cartas no aceptadas. En la prueba, la mesa y el pago registrado dan los mismos MX$620.00. [AL ABRIR: cifras finales de las dos revisiones]
- **Arregla también lo que ya esté así**, sin tocar la base de datos: se corrige al leer la solicitud.
- **Al aprobar una carta que estaba no aceptada** se borra lo que quedó de su devolución (la causa, y cómo y cuándo la iba a recoger el vendedor).
- **Lo ya devuelto no se aprueba.** Si se intenta, por ejemplo desde una pestaña sin recargar, no se guarda nada y la mesa avisa: «Esta carta ya se le devolvió al vendedor; no se aprueba ni se ajusta. No se guardó nada.» [POR MEDIR en pantalla: calidad, punto 4]
- **Lo que ya se devolvió tampoco se paga.** Si una solicitud trae una carta aprobada que ya le habías devuelto al vendedor (solo puede venir de antes de esta publicación), la mesa no enseña «Se deposita» ni el botón de pagar y dice: «No transfieras: hay una carta que ya se devolvió al vendedor.» En esa carta sale el botón «Quitar de la cuenta»: al pulsarlo, la carta sale de la cuenta, vuelve la cifra correcta y ya puedes pagar. Al vendedor no le llega correo por eso (ya tiene su carta). Tampoco se puede meter esa carta al inventario. [POR MEDIR en pantalla: calidad, punto 6.iv]
- **Si «Entregada» y aprobar se pulsan casi a la vez**, solo una de las dos queda. A quien pulsó «Entregada» y no ganó, la mesa le dice: «No se marcó como entregada porque la carta cambió. No la devuelvas todavía: revisa su estado.» Antes, en 3 de 20 intentos de la prueba las dos contestaban que sí: la carta quedaba aprobada (se iba a pagar) y la mesa decía que ya estaba devuelta. [AL ABRIR: cifra final de la carrera]

## Qué vas a notar

- «Se deposita» sube en cuanto apruebas una carta que estaba como «No llegó». [POR MEDIR: si sube sin recargar la página; calidad, punto 2.b]
- La fila de una carta no aceptada y ya «Entregada» solo enseña «Entregada el …»; ya no trae el selector ni los botones de decisión. [POR MEDIR en pantalla: calidad, punto 3]
- Dos avisos nuevos en español (los de arriba). Aparecen solo si la pantalla estaba atrasada o si dos personas pulsan a la vez.
- **El vendedor:** cuando apruebas una carta suya que estaba no aceptada, deja de ver la parte de «cómo recoger tu carta». No le llega correo por ese cambio (mira «Límites»). [POR MEDIR en pantalla: calidad, punto 5]

## Base de datos

No cambia nada: ni estructura ni corrección de datos.

## Cómo se revierte

Con el botón «Revert» de esta publicación en GitHub. No hay datos que deshacer; al revertir, vuelve el problema tal como estaba.

## Límites que conviene que sepas

- **Los tres casos de «avísame»** (versión que vale menos, rebaja ya aceptada, solicitud cerrada): la mesa todavía no tiene un camino correcto. No se arregla aquí para no alargar esta publicación; queda con fecha 31 de enero.
- **Carta con rebaja aceptada:** si se vuelve a aprobar, hoy se paga lo ofrecido y no lo aceptado. Es justo lo que corrige otra publicación que ya está revisada y va después de esta («lo que el vendedor aceptó es lo que se paga»). [AL ABRIR: ajustar si aquella ya se publicó]
- **Versión que vale menos, sin rebaja:** la mesa no guarda nada, pero el aviso que da es equivocado. [POR MEDIR el texto literal: calidad, punto 6.i] Se corrige el 31 de enero.
- **Solicitudes que ya pagaste** con una carta que habías devuelto (si existiera alguna; en tu tienda no lo puedo medir): no se corrigen solas. Si recuerdas un caso así, avísame. [AL ABRIR: límites que deje seguridad sobre la carta ya devuelta, por ejemplo si ya había entrado al inventario]
- **El vendedor no recibe correo** cuando apruebas una carta que estaba no aceptada, y **«Entregada» no se puede deshacer**. Los dos quedan con fecha 31 de enero.
- **La página del vendedor** todavía no enseña cuánto se le deposita con esta misma cuenta: eso es la siguiente publicación.
- [AL ABRIR: límites de pantalla que deje calidad, por ejemplo la lista «Piezas rechazadas»]

## Revisiones

- Calidad: [AL ABRIR]
- Seguridad: [AL ABRIR]
- Revisiones automáticas: [AL ABRIR] **No publiques hasta que te avise que están en verde.**
