<!-- BORRADOR DEL PAQUETE 4 «Correos y freno de precios» (27-dic). Funde `body_correos_resumen.md` (su texto de «Qué entra», «Preguntas» y «Límites» va tal cual: ya estaba comprobado contra la cabeza `04fff367`) y añade el freno (§FRENO-RETENCION, anexo `docs/API_CONTRACT_FRENO_RETENCION.md` ratificado en `4e939b44`; las frases del resumen que cita la parte 2 son las del anexo, apartado 2: releerlas en el código de la cabeza final). Rama `claude/freno-retencion` (nace de `claude/correos-resumen`). Estado al escribirlo: el servidor del freno está en su quinta ronda (regla R5, criterios FR-11 a FR-13) y FALTAN sus dos compuertas. ANTES DE ABRIR: unir lo publicado, sustituir cada «AL ABRIR» y quitar este comentario. Título: «Resumen de las 8:00: menos correos sueltos, y un precio retenido ya no se suelta por una falla (2 trabajos en una publicación)». -->

## De dónde sale esto

Son dos trabajos de la misma zona, los avisos de precios y tu resumen de las 8:00 a. m., y van juntos porque el 27 de diciembre dijiste «Sí, que los junten».

1. **Menos correos sueltos.** Es tu pedido del 26 de diciembre («Sí, pídeselo»): te llegaban demasiados correos internos y aprobaste juntarlos en el resumen que ya recibes a las 8:00 a. m.
2. **Un precio retenido ya no se suelta por una falla.** No es un pedido tuyo: lo encontró seguridad al revisar el trabajo 1. Cuando el precio de mercado de una carta da un salto grande, la tienda lo retiene (sigue vendiendo y comprando con el anterior) hasta que se asienta o tú decides. Si en ese momento fallaba una escritura en la base de datos, la retención podía perderse y el precio nuevo quedar publicado sin que nadie lo revisara ni te avisara.

## Lo que te toca a ti

1. Publicar con tu botón.
2. A la mañana siguiente, leer el resumen de las 8:00 a. m. (ver «Qué revisar»).
3. Si quieres cambiar alguna de las siete respuestas de «Preguntas», dímelo; si no contestas, rige la respuesta por defecto.

## Qué entra

### 1. Menos correos sueltos: tres avisos pasan al resumen de las 8:00 a. m.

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

### 2. Un precio retenido ya no se suelta por una falla

**El problema.** Para cambiar la retención de una carta la tienda hacía dos pasos seguidos: cerrar la anterior y abrir la nueva. Si el segundo fallaba, la carta se quedaba sin ninguna. Dicho por seguridad, en una prueba de laboratorio con datos inventados: 2 de 2 veces la carta quedó sin retención y la revisión siguiente no la volvió a retener. Así está hoy en la tienda publicada. Cuántas veces ha pasado en tu tienda real no se puede medir desde aquí.

**Qué cambia.**
- **Los dos pasos ahora van juntos:** o se hacen los dos o no se hace ninguno. Una escritura fallida nunca deja una carta con menos retención que antes del intento.
- **Un salto nuevo que no se logra retener se reintenta solo** en la misma revisión automática (dos veces más, con esperas de 5 y 30 segundos). Las acciones que tú haces desde el panel no esperan: responden igual de rápido que hoy.
- **Si aun así no se pudo, te enteras en el resumen de las 8:00 a. m.,** en la parte «Revisión de precios». El correo mira cómo está cada carta en el momento de armarse y la pone en UNO de estos renglones:
  - «No se pudo actualizar la revisión de (N) precios retenidos. Siguen retenidos. No tienes que hacer nada.»
  - «(N) precios cuya revisión falló ya están retenidos. No tienes que hacer nada; puedes decidirlos en «Ver precios por revisar».» Es la carta que falló y que una revisión posterior sí alcanzó a retener.
  - «No se pudieron retener (N) precios con un cambio grande; pueden estar publicados con el precio nuevo:» Debajo dice qué hacer («Qué hacer: mira cada precio de la lista. Si está bien, nada; si no: Inventario (editar) → Master Set → la carta → Precios → Venta (y Compra) → «Override» → «Guardar precios» (en Venta es antes de IVA y comisión; queda fijo hasta que lo quites). No cuentes con que se retenga solo.») y nombra las cartas, cada una con su mercado de antes y el de ahora.
  - «No pude revisar si (N) precios cambiaron de golpe; pueden estar publicados sin revisar.» Debajo: «Qué hacer: no todos habrán cambiado. Mira primero los de arriba: son los que más cambiaron. Si uno no te cuadra:» y la misma ruta, con el mismo aviso entre paréntesis («en Venta es antes de IVA y comisión; queda fijo hasta que lo quites»). Las cartas van ordenadas de mayor a menor cambio, suba o baje.
  - **Si son más de 100 cartas entre esos dos últimos renglones,** el correo lleva 100 (las de mayor cambio; de las dos listas siempre queda algo a la vista), lo dice justo antes de la lista recortada («Aquí van (X) de esos (T) precios, los de mayor cambio. La lista completa está en el archivo adjunto «precios-por-revisar-(el día).csv».») y trae la lista completa en ese archivo adjunto, que abre en Excel o en Hojas de cálculo: una fila por carta, con «Grupo» («Sin retener» o «Sin revisar»), «Carta», «Mercado antes (MXN)» y «Mercado ahora (MXN)», en el mismo orden que el correo. Si el resumen trae además la parte atrasada de otros días, se reparten 80 renglones entre todas y cada día recortado trae su propio archivo. Con 100 o menos no hay recorte ni archivo. Motivo: Gmail recorta los correos largos y esconde el final (pregunta 7).
  - **Cada carta cuenta una sola vez.** Y un fallo de la madrugada sale en el resumen de esa misma mañana, no 26 horas después: los renglones del freno cuentan de 8:00 a 8:00.
  - AL ABRIR: repetir contra la cabeza final la comprobación de estos literales (repetida el 27-dic sobre `5cc4d954` con la muestra del constructor `freno-q14-muestras/correo-es.txt`: los dos renglones y sus dos «Qué hacer», ya los dos con el paréntesis, coinciden letra por letra; antes, hecha con las muestras del constructor sobre `36f866f5`: los dos renglones de «No se pudieron retener…» y «No pude revisar si…», sus «Qué hacer» y el aviso de recorte coinciden letra por letra; los dos primeros renglones, con la muestra anterior). Tamaños medidos: la muestra de 2 días con 80 renglones pesa 57,525 bytes; la prueba exige menos de 90,000 con un día de 100 renglones; el límite de Gmail ronda los 102,000. Poner aquí lo que mida calidad.
- **Nunca dos retenciones vivas para la misma versión de una carta,** aunque dos revisiones corran a la vez; y una retención que tú resolviste a mano no se vuelve a abrir por una revisión que venía atrasada.
- **Una decisión tomada con datos viejos no suelta un precio:** si en un reintento lo que tocaría es liberar, no se libera; lo decide la revisión siguiente, con datos nuevos.
- **Cuando nada falla, todo queda igual que hoy:** las mismas retenciones, con las mismas reglas y plazos.

## Qué no cambia

Cómo se decide qué precio se retiene y cuándo se libera, los plazos de retención, «Precios con evidencia» (sigue como la tengas) y todo lo que el trabajo 1 lista como «Lo que NO cambia».

## Base de datos

No cambia la estructura; no hay migración. Se guardan renglones nuevos en la bitácora interna: uno por precio liberado, uno por aviso de «sin asentarse» y uno por cada falla del freno; de ahí arma el resumen sus listas. AL ABRIR: medir que la carpeta de la base de datos es idéntica a lo publicado ese día.

## Dinero

- El trabajo 1 no mueve dinero ni cambia ningún precio: solo cambia cuándo te enteras.
- El trabajo 2 no cambia ningún precio cuando nada falla. Cuando algo falla, hace que la tienda siga con el precio anterior (el retenido) en vez de pasar al nuevo sin revisión.

## Cómo se revierte

Con «Revert» en esta publicación en GitHub: los tres avisos vuelven a llegar sueltos y las retenciones vuelven a escribirse en dos pasos. Los renglones nuevos de la bitácora se quedan y no estorban. Lo que haya pasado ese día y aún no saliera en un resumen no se reenvía suelto: los vendedores siguen en Contactos y los precios ya están publicados.

## Qué revisar en la tienda después de publicar

1. A la mañana siguiente, el «Resumen de gasto» de las 8:00 a. m.: si el día anterior hubo precios liberados o vendedores nuevos, deben venir ahí.
2. En la siguiente alta real de un vendedor en «Avísame del próximo»: a ti ya **no** te llega «Nuevo VENDEDOR…», a la otra dirección de la tienda sí, y a las 8:00 a. m. del día siguiente sale en tu resumen.
3. Opcional, para verlo ya. Ojo: deja un contacto falso en Contactos y manda un aviso real a la otra dirección. En la página del Card Show, «Avísame del próximo»: «Soy» = «Vendedor», tu correo (uno que no esté registrado), «Nombre», «Apellidos», «Celular (10 dígitos)», «Nombre del negocio» = PRUEBA, «Tengo 18 años o más.», el aviso de privacidad y «Avísame». Debe responder «Recibimos tus datos. Te contactamos pronto.». AL ABRIR: comprobar que el formulario está visible ese día y poner la liga de la página.
4. Del freno no hay nada que probar a mano: solo se nota si algo falla. Si un día ves en el resumen el renglón «No se pudieron retener…» o «No pude revisar si…», el propio correo dice qué hacer con cada lista; la liga «Abrir Inventario» va al final.
5. La primera vez que un resumen te llegue con archivo adjunto, ábrelo. Aquí se probó que la tienda lo arma y se lo entrega al servicio de correo, pero no se pudo probar con Gmail de verdad: si no llega o no abre, dímelo.

## Preguntas (si no contestas, rige la respuesta por defecto)

1. ¿La otra dirección de la tienda sigue recibiendo un correo por cada vendedor? **Por defecto: sí.** Si esa dirección también la lees tú, dímelo y se quita de ahí también.
2. Cuando enciendas «Precios con evidencia», ¿«Precios corregidos: N» se junta al resumen? **Por defecto: no** (sigue suelto, con sus 10 mayores cortes).
3. ¿«Precios: mañana cambian N precios» sigue llegando suelto? **Por defecto: sí.**
4. ¿Quieres que en «Override» se escriba el precio final que paga el cliente? **Por defecto: no.** Hoy lo que escribes ahí es antes de IVA y comisión de cobro, y el resumen ya te lo avisa. Cambiarlo, o rotularlo en la pantalla, va en una publicación aparte.
5. ¿El resumen de las 8:00 a. m. puede llevar los renglones nuevos del freno? **Por defecto: sí.**
6. Queda un hueco (ver «Límites conocidos», el primero). ¿Se hace después el trabajo que lo cierra, revisando el precio antes de guardarlo? **Por defecto: sí, como publicación propia.**
7. Cuando son más de 100 cartas sin retener o sin revisar, ¿vale recibir las 100 de mayor cambio en el correo y la lista completa en un archivo adjunto? **Por defecto: sí.**

## Límites conocidos

- **Un hueco que esta publicación no cierra:** si un salto nuevo falla todos sus intentos, el precio nuevo queda publicado sin retención y te llega el renglón «No se pudieron retener…». Y si el servidor se apaga justo entre guardar un precio y revisarlo, ese precio queda sin retención y sin aviso. Cerrarlo pide revisar el precio antes de guardarlo: es la pregunta 6.
- **Con la base de datos caída por completo,** el resumen no sale hasta que vuelva, y los avisos del freno que estuvieran esperando se pierden si el servidor se reinicia.
- **Otro hueco del mismo tipo, que ya existe hoy y esta publicación tampoco cierra** (lo halló seguridad): si al actualizar los precios de un set falla ANTES otra escritura (la de un «precio pendiente» de otra pieza del mismo set), la revisión de cambios grandes no corre para ese set ese día: un salto puede quedar publicado sin retención y SIN renglón en el resumen. Se cierra con el mismo trabajo de la pregunta 6.
- **Observaciones menores de seguridad sobre el freno** (en fila, con fecha 31-ene-2027): un caso raro en que la base de datos falla justo al confirmar y un salto nuevo queda sin retención ni aviso (lo ya retenido no se pierde); y si aceptas un precio retenido y un reintento atrasado llega más de 5 minutos después, puede volver a retenerlo con la base anterior.
- **Observaciones de calidad sobre el freno:** el aviso que le faltaba al segundo «Qué hacer» (que en Venta el número va antes de IVA y comisión y queda fijo) ya va corregido en esta publicación. Queda anotado, con fecha 31-ene-2027, que en celular los importes largos del correo pueden partirse en dos líneas (es de antes; ver más abajo). La revisión corta de la versión corregida (`5cc4d954`) no halló nada nuevo.
- **El recorte a 100 no alcanza en un caso muy raro** (aceptado en el diseño el 27-dic): si se juntaran 8 días con parte atrasada, cada uno con listas grandes, cartas de nombre muy largo y el resto del resumen lleno, el correo pasaría el límite de Gmail y Gmail escondería el final detrás de su liga para ver el mensaje completo. Cada día recortado seguiría trayendo su archivo con la lista entera.
- **Si el resumen no corre dos mañanas seguidas** (por ejemplo, el servidor caído las dos), los avisos del freno de la primera no salen. Y si alguien dispara el resumen a mano antes de las 8:00 a. m., un aviso del freno escrito en esos segundos puede salir dos veces: en ese resumen y en el siguiente. Los dos, aceptados en el diseño el 27-dic.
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
- Dicho por seguridad, leído en el código y sin ejecutar: la ruta que el correo recomienda para corregir un precio («Override» de la variante) no alcanza a las cartas en español, a las de versión especial ni a las que ya tienen precio propio en la pieza; en esas, seguir la ruta podría no mover lo que ve el cliente, y el correo todavía no lo dice. Anotado con fecha 31-ene-2027; se revisa aparte.
- Si la base de datos del servidor no estuviera en hora universal, el resumen diario no saldría. Es de antes de esta publicación y no se puede leer desde aquí en qué hora está la de la tienda. Señal para ti: si el resumen de las 8:00 a. m. te ha estado llegando, está bien.
- Queda anotada para después una prueba interna que solo cuida uno de los caminos del candado contra el doble envío. No cambia nada de lo que ves.

## Orden

AL ABRIR.

## Revisiones

**Trabajo 1 (correos):**
- **Calidad (qa):** aprobó con observaciones la versión final (`04fff367`). De sus pasadas salieron el texto del resumen atrasado, la ruta para cambiar un precio y el «Ojo» sobre el IVA y la comisión de cobro.
- **Seguridad (seguridad-lead):** aprobó la versión final (`04fff367`): seguridad con observaciones, calidad técnica aprobada, nada condiciona publicar. De sus pasadas salieron el tope de 6 copias, que un fallo con una carta no detenga a las demás y el candado contra el doble envío (dicho por ella: 30 intentos, 0 dobles con el candado y 30 sin él).
- **Revisiones automáticas de esta publicación:** las de la versión revisada (`04fff367`), 52 de 52 en verde el 27-dic. AL ABRIR: las de la cabeza final, ya unida con lo publicado ese día.

**Trabajo 2 (freno):**
- **Calidad (qa):** aprobó con observaciones la versión `fd659645` y confirmó la corregida (`5cc4d954`), sin hallazgos nuevos; nada condiciona publicar. Dicho por ella, sobre `fd659645`: pruebas de integración 6201 de 6205 (las 4 rojas son ajenas a este trabajo y ya conocidas) y unitarias 12106 de 12106; al quitar a propósito cada protección, las pruebas se pusieron rojas 8 de 9 veces (la novena era la frontera de 100 cartas, que ya tiene su prueba); con 3007 cartas el correo lleva 100 renglones, pesa 60,932 bytes y el archivo adjunto trae las 3007; un nombre de carta con fórmulas de hoja de cálculo sale neutralizado en el archivo. Sobre `5cc4d954`: los dos «Qué hacer» coinciden con lo decidido en texto y en HTML, en español e inglés, 16 de 16 (grupos de 1, 2, 50 y 100 cartas); las pruebas del freno y del resumen, 139 de 139; al quitar a propósito el aviso nuevo o mover la frontera de 100 cartas, las pruebas se pusieron rojas 2 de 2; un día sin fallas del freno sale idéntico al de antes; con 8 días atrasados y solo esa parte llena, el correo pesa entre 85,829 y 93,109 bytes (el límite de Gmail ronda los 102,000). No midió sobre esta última: la integración completa, el recorte real de Gmail, el correo con todas sus secciones llenas ni cómo se ve en celular.
- **Seguridad y calidad de código (seguridad-lead):** aprobó la versión construida (`01ee2fe2`), la segunda ronda (`fd659645`) y confirmó la corregida (`5cc4d954`): seguridad con observaciones, calidad técnica aprobada, nada condiciona publicar. Dicho por ella: rompiendo la escritura antes, durante y después, la retención anterior siguió viva 8 de 8 veces; en 40 carreras con fallos al azar, 0 retenciones perdidas y 0 dobles; en 30 intentos, 0 correos dobles y 0 renglones perdidos; el archivo adjunto solo le llega al dueño y neutraliza fórmulas; al quitar a propósito una protección, las pruebas se pusieron rojas cada vez (6 de 6 en la primera ronda, 3 de 3 en la segunda y 1 de 1 en la confirmación); y el aviso nuevo dice la verdad: el número que se escribe en Venta va antes de IVA y comisión, y solo se cambia desde esa pantalla. Matiz que anotó: si el piso por costo se pone en activo (por defecto solo vigila), ese precio fijo podría subir o quedar retenido. AL ABRIR: decir que la unión con lo publicado añade solo lo ya publicado, o pedir pasada nueva si añade algo más.

**Del paquete:** AL ABRIR: unión con lo publicado y revisiones automáticas de la cabeza final.

🤖 Generated with [Claude Code](https://claude.com/claude-code)

https://claude.ai/code/session_01S6V7FxVDCBhLduwdp4Jv4R
