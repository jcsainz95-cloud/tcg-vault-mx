<!-- BORRADOR, no es el cuerpo final. Escrito el 26-dic desde el diseño `aa2bdd9e`; puesto al día el 27-dic con lo construido (`ee1088bb`) y la enmienda 3 del contrato (`486c2cfe`). La ronda 2 del servidor (candado de sellados, «El otro», ventas ilegibles) está EN CONSTRUCCIÓN: lo de ventas ilegibles de la viñeta «Si una parte no se puede leer» se confirma cuando esté medido. Faltan las dos compuertas. Cada «AL ABRIR» se rellena con lo medido. Quitar este comentario al abrir. -->
## Qué entra

- **De dónde sale:** tu pedido del 26 de diciembre («Sí, pídeselo»): te llegaban demasiados correos internos y aprobaste juntarlos en el resumen que ya recibes a las 8:00 a. m.
- **Dejan de llegarte sueltos tres avisos:**
  - «Precio retenido liberado» (hoy, uno por carta).
  - «Precio retenido sin asentarse» (hoy, uno por carta).
  - «Nuevo VENDEDOR en Avísame del Card Show: …» (hoy, uno por vendedor).
- **Ahora van dentro del resumen de las 8:00 a. m.**, en tres partes que solo aparecen cuando hay algo:
  - **«Precios liberados»:** cuántos precios retenidos se publicaron el día anterior y los 5 cambios más grandes (por diferencia en pesos), con la carta, el acabado y «mercado antes → ahora». Termina con: «Si alguno no te parece, ponle «Precio a mano» a esa carta.»
  - **«Vendedores del Card Show»:** los vendedores nuevos del día anterior en «Avísame del próximo», con el nombre del negocio y el juego. Sin teléfono ni correo: esos están en Card Show, pestaña Contactos, y el resumen trae la liga «Ver contactos».
  - **«Revisión de precios»:** un renglón, «Precios retenidos sin asentarse: N. El precio nuevo sigue retenido.», con la liga «Ver precios por revisar».
- **El resumen sale aunque no haya gasto ni pedidos**, si hubo precios liberados o vendedores nuevos. Si no hay nada de nada, no sale.
- **Si el envío de las 8:00 a. m. falla, se reintenta solo cada hora** hasta las 11:00 p. m. Hasta hoy un envío fallido solo se reenviaba a mano (leído en el código). Dicho por el constructor: en su prueba, un envío que falla sale completo en el intento siguiente y no se repite después.
- **Si una parte no se puede leer, el resumen no se queda atorado:** tras dos reintentos sale sin esa parte y lo dice arriba («Falta una parte»: «No pude leer … Lo vuelvo a intentar cada mañana durante 7 días.»). Cuando se logra leer, llega en un resumen posterior con su fecha; si no había nada, o pasan los 7 días, también te lo dice. Con las ventas pasa parecido: si no se pueden leer y ese día no hubo avisos de gasto, tras dos reintentos el resumen sale con lo demás y dice «No pude leer las ventas del (fecha); este resumen va sin ellas.»
- **Lo que NO cambia:** «Precios: mañana cambian N precios» sigue llegando suelto (tiene plazo: es para que alcances a apagar antes del cambio); «Precios corregidos: N» sigue suelto, con sus 10 mayores cortes; los avisos de gasto, las alarmas, las transferencias, el resumen semanal de los lunes, el aviso de patrocinador nuevo y todos los correos a clientes y a vendedores.
- **La otra dirección de la tienda sigue recibiendo un correo por cada vendedor**, igual que hoy.
- También entran notas del proyecto (registro de decisiones, tablero de estado y el documento de diseño). No cambian nada en la tienda.

## Base de datos

No cambia la estructura. Se guardan renglones nuevos en la bitácora interna (uno por precio liberado y uno por aviso de «sin asentarse»): de ahí arma el resumen su lista. AL ABRIR: confirmar que la carpeta de la base de datos quedó idéntica a lo publicado.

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

## Límites conocidos

- **Un precio liberado lo verás hasta 32 horas después** (hoy te llega al momento). Cuando lo lees, el precio ya está publicado; si alguno no te parece, se corrige con «Precio a mano».
- Solo los 5 cambios más grandes llevan detalle; de los demás, el resumen dice cuántos fueron.
- La primera mañana después de publicar puede repetir vendedores que ya te habían llegado sueltos (una sola vez).
- **El primer día pueden llegarte resúmenes atrasados:** si algún resumen de los 7 días anteriores falló y nunca salió, te llega solo, uno por día (máximo 7, una sola vez), con su fecha en el asunto. No sé si hay alguno pendiente: eso no se puede leer desde aquí. No se evita a propósito: son resúmenes que no recibiste.
- **El nombre del negocio sale tal como lo escribió el vendedor.** Si ahí puso un teléfono, lo verás en el resumen. El formulario no deja escribir una arroba ni una liga en ese campo (leído en el código).
- El resumen sale a las 8:00 a. m. Si algún día se cambiara esa hora en la configuración del servidor a después de las 9:00 a. m., saldría a las 9:00 a. m.
- Si el servidor estuviera caído de las 8:00 a. m. a las 11:00 p. m., el resumen de ese día no sale.
- Si la configuración del servidor tuviera un tercer buzón para los avisos internos del Card Show, ese buzón dejaría de recibir el de vendedor. AL ABRIR: poner aquí a qué buzón llegaron los 13 avisos, si el otro chat lo contestó.
- La liga del correo suelto de vendedor (el que sigue recibiendo la otra dirección) abre Card Show en la pestaña equivocada. Es de antes y se arregla aparte.
- AL ABRIR: hallazgos menores que dejen calidad y seguridad.

## Orden

AL ABRIR: es el turno 12; decir qué publicaciones van antes y cuál sigue.

## Revisiones

- **Calidad (qa):** AL ABRIR.
- **Seguridad (seguridad-lead):** AL ABRIR.
- **Revisiones automáticas de esta publicación:** AL ABRIR.

🤖 Generated with [Claude Code](https://claude.com/claude-code)

https://claude.ai/code/session_01S6V7FxVDCBhLduwdp4Jv4R
