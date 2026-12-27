<!-- BORRADOR, no es el cuerpo final. Puesto al día el 27-dic con la ronda 4 del servidor (`04fff367`), la enmienda 5 del contrato (`fc4eef9d`) y la unión con lo publicado hasta la #228 (`f395d019`). Calidad y seguridad APROBARON con observaciones la cabeza `04fff367` (tableros `51dd64a5` y `c5a822f7`); sus revisiones automáticas: 52 de 52 en verde. Falta unir lo que se publique antes de su turno y leer la CI de la cabeza final. Cada «AL ABRIR» se rellena con lo medido. Quitar este comentario al abrir. -->
## Qué entra

- **De dónde sale:** tu pedido del 26 de diciembre («Sí, pídeselo»): te llegaban demasiados correos internos y aprobaste juntarlos en el resumen que ya recibes a las 8:00 a. m.
- **Dejan de llegarte sueltos tres avisos:**
  - «Precio retenido liberado» (hoy, uno por carta).
  - «Precio retenido sin asentarse» (hoy, uno por carta).
  - «Nuevo VENDEDOR en Avísame del Card Show: …» (hoy, uno por vendedor).
- **Ahora van dentro del resumen de las 8:00 a. m.**, en tres partes que solo aparecen cuando hay algo:
  - **«Precios liberados»:** cuántos precios retenidos se publicaron el día anterior y los 5 cambios más grandes (por diferencia en pesos), con la carta, el acabado y «mercado antes → ahora». Termina diciéndote dónde cambiarlo: «Son precios de mercado; el de venta se calcula a partir de ellos. Si alguno no te parece: Inventario (editar) → Master Set → la carta → Precios → Venta → «Override» → «Guardar precios». Ojo: lo que escribes en «Override» es antes de IVA y comisión de cobro; según tus ajustes, el cliente puede pagar más. «Efectivo» tampoco los incluye.», con la liga «Abrir Inventario». Dicho por calidad: siguió esa ruta en el navegador, paso por paso, y de ahí salió el «Ojo» (con los ajustes de su prueba, escribir 1,300 hace que la tienda cobre 1,574).
  - **«Vendedores del Card Show»:** los vendedores nuevos del día anterior en «Avísame del próximo», con el nombre del negocio y el juego. Sin teléfono ni correo: esos están en Card Show, pestaña Contactos, y el resumen trae la liga «Ver contactos».
  - **«Revisión de precios»:** un renglón, «Precios retenidos sin asentarse: N. El precio nuevo sigue retenido.», con la liga «Ver precios por revisar».
- **El resumen sale aunque no haya gasto ni pedidos**, si hubo precios liberados o vendedores nuevos. Si no hay nada de nada, no sale.
- **Si el envío de las 8:00 a. m. falla, se reintenta solo cada hora** hasta las 11:00 p. m. Hasta hoy un envío fallido solo se reenviaba a mano (leído en el código).
- **El reintento tiene tope: un mismo resumen se intenta como máximo 6 veces** (las tres primeras en horas seguidas; las otras tres, con un día de por medio). Así, aunque el correo salga y falle la anotación de que ya salió, no recibes más de 6 copias del mismo día. Dicho por el constructor: en su prueba de ese caso salieron 6 copias; antes del arreglo, 184. Reenviarlo a mano no tiene tope.
- **Un resumen que llega atrasado lo dice:** en vez de «Ventas de ayer» pone «Ventas del (fecha)», y no trae los pedidos por recoger ni las devoluciones, que son de hoy y van en el resumen de ayer.
- **Si una parte no se puede leer, el resumen no se queda atorado:** tras dos reintentos sale sin esa parte y lo dice arriba («Falta una parte»: «No pude leer … Lo vuelvo a intentar cada mañana durante 7 días.»). Cuando se logra leer, llega en un resumen posterior con su fecha; si no había nada, o pasan los 7 días, también te lo dice. Con las ventas pasa parecido: si no se pueden leer y ese día no hubo avisos de gasto, tras dos reintentos el resumen sale con lo demás y dice «No pude leer las ventas del (fecha); este resumen va sin ellas.»
- **Si al revisar los precios retenidos algo falla con una carta, las demás siguen su curso:** esa carta se queda retenida y se vuelve a intentar en la siguiente vuelta. Sin este arreglo, un fallo con una carta dejaba sin revisar a las que venían después en esa vuelta (leído en el código).
- **Lo que NO cambia:** «Precios: mañana cambian N precios» sigue llegando suelto (tiene plazo: es para que alcances a apagar antes del cambio); «Precios corregidos: N» sigue suelto, con sus 10 mayores cortes; los avisos de gasto, las alarmas, las transferencias, el resumen semanal de los lunes, el aviso de patrocinador nuevo y todos los correos a clientes y a vendedores.
- **La otra dirección de la tienda sigue recibiendo un correo por cada vendedor**, igual que hoy.
- También entran notas del proyecto (registro de decisiones, tablero de estado y el documento de diseño). No cambian nada en la tienda.

## Base de datos

No cambia la estructura. Se guardan renglones nuevos en la bitácora interna (uno por precio liberado y uno por aviso de «sin asentarse»): de ahí arma el resumen su lista. Medido el 27-dic: la carpeta de la base de datos es idéntica a lo publicado hasta la #228. AL ABRIR: repetir la medida contra lo publicado ese día.

## Dinero

No mueve dinero ni cambia ningún precio: los precios se retienen y se liberan exactamente igual que hoy. Lo único que cambia es cuándo te enteras (ver «Límites conocidos»).

## Cómo se revierte

Se revierte esta publicación desde GitHub y los tres avisos vuelven a llegar sueltos. Los renglones nuevos de la bitácora se quedan y no estorban. Lo que haya pasado ese día y aún no saliera en un resumen no se reenvía suelto: los vendedores siguen en Contactos y los precios ya están publicados.

## Qué revisar en la tienda después de publicar

1. A la mañana siguiente, el «Resumen de gasto» de las 8:00 a. m.: si el día anterior hubo precios liberados o vendedores nuevos, deben venir ahí.
2. En la siguiente alta real de un vendedor en «Avísame del próximo»: a ti ya **no** te llega «Nuevo VENDEDOR…», a la otra dirección de la tienda sí, y a las 8:00 a. m. del día siguiente sale en tu resumen.
3. Opcional, para verlo ya. Ojo: deja un contacto falso en Contactos y manda un aviso real a la otra dirección. En la página del Card Show, «Avísame del próximo»: «Soy» = «Vendedor», tu correo (uno que no esté registrado), «Nombre», «Apellidos», «Celular (10 dígitos)», «Nombre del negocio» = PRUEBA, «Tengo 18 años o más.», el aviso de privacidad y «Avísame». Debe responder «Recibimos tus datos. Te contactamos pronto.». AL ABRIR: comprobar que el formulario está visible ese día y poner la liga de la página.

## Preguntas (si no contestas, rige la respuesta por defecto)

1. ¿La otra dirección de la tienda sigue recibiendo un correo por cada vendedor? **Por defecto: sí.** Si esa dirección también la lees tú, dímelo y se quita de ahí también.
2. Cuando enciendas «Precios con evidencia», ¿«Precios corregidos: N» se junta al resumen? **Por defecto: no** (sigue suelto, con sus 10 mayores cortes).
3. ¿«Precios: mañana cambian N precios» sigue llegando suelto? **Por defecto: sí.**
4. ¿Quieres que en «Override» se escriba el precio final que paga el cliente? **Por defecto: no.** Hoy lo que escribes ahí es antes de IVA y comisión de cobro, y el resumen ya te lo avisa. Cambiarlo, o rotularlo en la pantalla, va en una publicación aparte.

## Límites conocidos

- **Un precio liberado lo verás hasta 32 horas después** (hoy te llega al momento). Cuando lo lees, el precio ya está publicado; si alguno no te parece, se corrige en la ruta que el propio resumen te dice.
- Solo los 5 cambios más grandes llevan detalle; de los demás, el resumen dice cuántos fueron. Lo que se muestra es el precio de mercado, no el de venta; por eso el cierre de esa parte lo aclara.
- La primera mañana después de publicar puede repetir vendedores que ya te habían llegado sueltos (una sola vez).
- **El primer día pueden llegarte resúmenes atrasados:** si algún resumen de los 7 días anteriores falló y nunca salió, te llega solo, uno por día (máximo 7, una sola vez), con su fecha en el asunto y «Ventas del (fecha)». No sé si hay alguno pendiente: eso no se puede leer desde aquí. No se evita a propósito: son resúmenes que no recibiste.
- **Si un mismo resumen falla 6 veces, ya no se reintenta solo** y no te llega aviso de eso: queda en el registro del servidor. Dicho por seguridad: con el proveedor de correo caído 3 días, el resumen sale al cuarto; con 4 días o más, el de ese día ya no sale nunca, y en pantalla no hay botón para reenviarlo (el reenvío a mano existe en el servidor, sin pantalla). Se arregla aparte.
- **El nombre del negocio sale tal como lo escribió el vendedor.** Si ahí puso un teléfono o una dirección de página sin «http», lo verás en el resumen. El formulario no deja escribir una arroba ni una liga en ese campo (leído en el código).
- **Muchas altas falsas de vendedor el mismo día pueden tapar a las reales:** el resumen lista hasta 30 y dice «Y N más»; todas siguen en Contactos. Lo frena el límite de altas por hora que ya existe.
- Las partes nuevas van arriba de las alarmas de gasto, y el asunto sigue diciendo «Resumen de gasto» aunque ese día no haya gasto (aceptado en el diseño el 27-dic).
- En celular, los renglones de cifras del resumen pueden partirse en dos líneas. Casi todo es de antes; se arregla aparte.
- El resumen sale a las 8:00 a. m. Si algún día se cambiara esa hora en la configuración del servidor a después de las 9:00 a. m., saldría a las 9:00 a. m.
- Si el servidor estuviera caído de las 8:00 a. m. a las 11:00 p. m., el resumen de ese día no sale.
- Si la configuración del servidor tuviera un tercer buzón para los avisos internos del Card Show, ese buzón dejaría de recibir el de vendedor. AL ABRIR: poner aquí a qué buzón llegaron los 13 avisos, si el otro chat lo contestó.
- La liga del correo suelto de vendedor (el que sigue recibiendo la otra dirección) abre Card Show en la pestaña equivocada. Es de antes y se arregla aparte.
- Queda una entrada anterior del registro de vendedores, sin pantalla, que avisa por el camino viejo y no pasa por el resumen. Es de antes y se arregla aparte.
- El «Ojo» del resumen no dice qué hacer después (por ejemplo, comprobar el precio en la tienda tras guardar), y «Efectivo» es el nombre de un renglón de esa pantalla, no pago en efectivo.
- Si en tus ajustes el IVA trasladado y la comisión de cobro están en 0, el cliente paga justo lo que escribes; por eso el aviso dice «puede pagar más».
- Dicho por el arquitecto y sin medir en pantalla: en una carta cuya pieza tiene precio propio, el «Override» de la variante podría no mover lo que ve el cliente. Se revisa aparte.
- Si la base de datos del servidor no estuviera en hora universal, el resumen diario no saldría. Es de antes de esta publicación y no se puede leer desde aquí en qué hora está la de la tienda. Señal para ti: si el resumen de las 8:00 a. m. te ha estado llegando, está bien.
- Queda anotada para después una prueba interna que solo cuida uno de los caminos del candado contra el doble envío. No cambia nada de lo que ves.

## Orden

AL ABRIR: es el turno 12; decir qué publicaciones van antes y cuál sigue.

## Revisiones

- **Calidad (qa):** aprobó con observaciones la versión final (`04fff367`). De sus pasadas salieron el texto del resumen atrasado, la ruta para cambiar un precio y el «Ojo» sobre el IVA y la comisión de cobro.
- **Seguridad (seguridad-lead):** aprobó la versión final (`04fff367`): seguridad con observaciones, calidad técnica aprobada, nada condiciona publicar. De sus pasadas salieron el tope de 6 copias, que un fallo con una carta no detenga a las demás y el candado contra el doble envío (dicho por ella: 30 intentos, 0 dobles con el candado y 30 sin él).
- **Revisiones automáticas de esta publicación:** las de la versión revisada (`04fff367`), 52 de 52 en verde el 27-dic. AL ABRIR: las de la cabeza final, ya unida con lo publicado ese día.

🤖 Generated with [Claude Code](https://claude.com/claude-code)

https://claude.ai/code/session_01S6V7FxVDCBhLduwdp4Jv4R
