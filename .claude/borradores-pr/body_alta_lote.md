## De dónde sale esto

El 26 de diciembre, por otro chat, te propusieron cambiar el botón «Alta por lote» de Inventario: hoy abre una ventana chica y la propuesta era una página completa, para agregar varias cartas y revisarlas todas antes de subirlas. Contestaste «Sí, pásalo». Esto es ese cambio.

## Lo que te toca a ti

1. Publicar con tu botón.
2. Después de publicar, subir un lote chico de prueba (los pasos están en «Qué revisar en la tienda»).
3. Si quieres cambiar algo de las preguntas del final, dímelo; si no contestas, rige lo que está entre paréntesis.

## Qué entra

- **El botón «Alta por lote» de Inventario abre una página completa**, con tres pasos: «Armar», «Revisar» y «Listo». La ventana chica se retira.
- **«Armar»:** buscas la carta (por nombre o eligiendo el set), la tocas para agregarla y la tocas otra vez para sumar una copia. Cada carta dice cuántas hay «En tienda». En cada línea del lote eliges idioma y versión, las copias y el costo; hay una casilla «Fue un regalo o promo (costo $0)». En computadora hay un botón «Poner el costo de la primera a todas» y la suma «Pagaste en total».
- **«Revisar» es obligatorio.** Arriba, bajo «Revisa primero», sale lo que falta por resolver: la versión que no se eligió, el costo que falta y el aviso «Posible repetida» cuando una carta igual entró por una compra a cliente en los últimos 14 días (solo avisa: «Es otra, déjala» o «Es la misma, quítala»). Abajo, «Listas para subir». Mientras quede algo en rojo no deja subir.
- **«Listo»** dice cuántas piezas entraron a tu inventario, con sus folios, y cuáles quedaron «A la venta». Si alguna no quedó a la venta, dice por qué (por ejemplo, «aún no tiene precio de mercado»).
- **El lote no se pierde:** si sales de la página o la recargas, el lote sigue ahí, en ese mismo dispositivo. Calidad lo midió contra un servidor de prueba real: recargar o cerrar la página a media subida, 8 de 8 veces sin perder ni duplicar piezas.
- **Si una línea falla, se queda** con su nombre y el motivo, y las demás suben. Medido por calidad: con una tanda que falla a media subida, 2 de 2 lotes de 250 piezas terminaron con 250 exactas.
- **En el celular** es lo mismo en una columna.
- **Quien no es súper-admin** no ve precio de venta, ni mercado, ni costo sugerido: teclea el costo. Medido por calidad y por seguridad: en 200 cartas y 200 líneas no recibió ningún precio de venta ni costo sugerido.
- **El lote nace como «Compra»** (la ventana anterior nacía como «Aportación»). Se puede cambiar a aportación para todo el lote.
- **Las gradeadas** no van en el lote: se agregan una por una con «Agregar gradeada», como hoy.

## Qué no cambia

El alta tipo binder y el alta rápida siguen como están. Seguridad comparó las respuestas del servidor contra lo publicado: iguales. Calidad midió el alta rápida en pantalla (2 de 2, igual que hoy); la pantalla del alta tipo binder no se midió en navegador.

## Base de datos

Sin cambios de estructura (medido: la carpeta de la base de datos de esta rama es idéntica a la de lo publicado). Hay un trabajo automático nuevo, cada 5 minutos, que pone a la venta las piezas de un lote que entraron al inventario pero se quedaron sin publicar.

## Dinero

- Los costos van en centavos enteros. Costo cero solo con la casilla de regalo.
- **Un caso que se encontró y se arregló antes de la revisión:** el servidor nuevo rechazaba cualquier reenvío de un lote con el contenido cambiado. Eso habría dejado atoradas el alta tipo binder y el alta rápida después de un error, y la salida que quedaba (vaciar y volver a capturar) podía duplicar piezas. Ese rechazo ahora solo aplica a la página nueva, que es la única que lo pide.
- **Qué guarda el dispositivo de un lote a medio armar:** las cartas, las copias y el costo que tecleaste (o el que copiaste con el botón). Nunca el precio de venta ni el de mercado, ni el costo sugerido que no tocaste. Solo mientras una subida está en curso guarda además todo lo que confirmaste al pulsar el botón de subir (ver «Límites conocidos»).

## Cómo se revierte

Revirtiendo esta publicación vuelve la ventana chica. Las piezas que ya se subieron se quedan en tu inventario, como cualquier otra. Un lote que alguien dejó a medio armar en la página nueva ya no se podría retomar. El trabajo automático de cada 5 minutos queda anotado en la cola: la versión anterior no lo conoce y solo deja un aviso en su registro cada vez, sin hacer nada más (dicho por seguridad).

## Qué revisar en la tienda después de publicar

1. Inventario → «Alta por lote»: se abre la página con los tres pasos.
2. Arma un lote de 2 o 3 cartas, una de ellas con dos copias. Pasa a «Revisar» y súbelo.
3. En «Listo», anota los folios y comprueba en «Comprar» que las que dicen «A la venta» aparecen.
4. A medio armar otro lote, recarga la página: el lote debe seguir ahí.
5. Lo mismo desde el celular.

## Límites conocidos

- **Deuda anterior, no de este cambio:** en el alta tipo binder y en el alta rápida, si una subida se queda sin respuesta y cambias algo antes de reenviar, lo que cambiaste no entra: se recibe la repetición del primer envío, y el binder solo dice «Reenvío idempotente (no se duplicó)». Está anotada para arreglarse en su propio cambio (fecha: 9 de enero).
- **Navegador compartido:** el lote a medio armar, con sus costos tecleados, queda guardado en ese navegador y cerrar sesión no lo borra. Otro usuario no lo ve en su pantalla, pero quien tenga acceso a ese navegador podría leerlo.
- **Carta sin precio de mercado:** la pieza entra al inventario y no sale a la venta hasta que haya precio. En pruebas se publicó sola al llegar el precio en cartas en inglés; en español, de liga y con patrón no se midió.
- **Lotes grandes:** suben en tandas de 50 líneas. En pruebas (no en tu tienda), cada tanda tardó entre 12.7 y 14.7 segundos, así que un lote de 200 líneas tarda alrededor de un minuto.
- **Lo que tu equipo puede ver del costo (anterior a este cambio):** quien no es súper-admin sí recibe el costo de una pieza de aportación cuando da de alta una sola pieza y en la lista de piezas; con ese costo se puede deducir el precio de mercado. Este cambio lo cierra en el alta por lote, no en esos otros dos lugares. Lo midió seguridad; quedó anotado con fecha (31 de enero).
- **Sin tope de piezas por envío (anterior a este cambio):** la página nueva sube de 100 en 100 piezas, pero una petición hecha a mano por alguien de tu equipo puede crear unas 1,000 de golpe o, si se pasa, fallar sin crear ninguna y gastando números de folio. Lo midió seguridad; quedó anotado con fecha (31 de marzo).
- **Otra observación baja de seguridad**, anotada con fecha (31 de enero): repetir el envío de un lote no comprueba quién lo mandó (hace falta su llave, que es un código largo).
- **Pieza frenada por costo, vista por quien no es súper-admin:** si tienes activo el freno por costo, una carta que quede frenada le dice a quien la subió «quedó pendiente de publicarse», pero no se publica sola: no sale a la venta mientras su precio no cubra el costo. Tú sí lees el motivo real. Calidad lo vio 4 de 4 veces. Se corrige en un cambio posterior (31 de enero): dejará de prometer que se publicará. No está medido si hoy tienes ese freno activo; nació en modo de prueba, y en modo de prueba no frena nada.
- **Durante una subida,** el dispositivo guarda los costos de todo lo que confirmaste al pulsar el botón de subir, también un costo sugerido que no tocaste (eso solo te pasa a ti: el resto del equipo no recibe sugeridos). Se decidió dejarlo así: si recargas a media subida, debe subir lo que revisaste y no un sugerido nuevo que nadie vio. Se borra al terminar o detener la subida; si cierras el navegador a medias, queda hasta que vuelvas.
- **No medido:** tu tienda real (incluido si el freno por costo está activo), Safari y Firefox, lector de pantalla, un teléfono de verdad, el aviso «Ya entró con otros datos» y la espera de 15 minutos en navegador, y el almacén de fotos.
- **Observaciones bajas de calidad**, anotadas con fecha (31 de enero): cuando los folios no son consecutivos, «Listo» los lista uno por uno (250 seguidos en la prueba); en celular, cada línea de «Revisar» ocupa mucho alto; arriba dice cuántas piezas trae el lote y el botón de abajo cuántas puede subir, sin decir cuántas faltan; la etiqueta «se venderán en» queda lejos de su cifra; en «Versiones de liga» se repiten el idioma y la versión de la línea; y ninguna prueba automática del repositorio corre esta página contra un servidor real (calidad sí la recorrió a mano contra uno).

## Preguntas para ti (no frenan; rige lo que está entre paréntesis)

1. «Posible repetida»: ¿cuántos días hacia atrás aviso si una carta igual entró por una compra a cliente? (14)
2. En el celular no hay «poner el mismo costo a todas». ¿Lo agrego en «Revisar»? (No)
3. Las gradeadas se agregan una por una con «Agregar gradeada», fuera del lote. ¿Bien así? (Sí)
4. El lote nace como «Compra» y no como «Aportación». ¿Bien así? (Sí)
5. Calidad vio de paso que el alta rápida sí le enseña el precio de mercado a quien no es súper-admin. Así está hoy; no es de este cambio y ninguna regla tuya lo prohíbe. ¿Quieres que tampoco lo vea ahí? (No: queda como hoy)

## Orden

Es el turno 6. Va después de la #223, del cuarto, quinto y sexto arreglos de «Precios con evidencia» (#225, #227 y #228) y del arreglo de cartas con patrón en la mesa de compra (#229), todas ya publicadas (la #229 la publicaste el 26 de diciembre a las 10:14 p. m. de México).

Esta versión ya trae dentro todo lo publicado hasta la #229. Un solo cruce: la #224 (el costo sugerido de una carta con patrón en el alta con foto) y este cambio tocan el mismo archivo del servidor. Se unieron sin conflicto y, comparado por huella, lo que la unión le añade a este cambio es exactamente lo que cambió lo publicado. Medido el 27-dic en la unión de ensayo (ya trae dentro la #229 completa): sus 52 revisiones automáticas terminaron, 51 en verde y 1 omitida (una de formato que no corre en el primer envío de una rama), y en sus registros se ven pasar juntas las seis baterías de pruebas de las dos partes: foto, foto con existencias, costo de carta con patrón, las dos del alta por lote y la de lotes de inventario. Esta versión tiene exactamente el mismo contenido que esa unión (comparado por huella): solo se le sumó tu publicación real de la #229, que no cambia ningún archivo.

## Revisiones

- **Servidor (backend):** dicho por él: los criterios que le tocan en verde, cada uno con su prueba que falla si se quita el arreglo; 12078 de 12078 pruebas unitarias; 223 de 223 pruebas de integración de las áreas tocadas en los dos órdenes.
- **Pantalla (frontend):** dicho por él: 8025 de 8025 pruebas de la tienda; español e inglés con las mismas 10368 claves; 25 de 25 recorridos en navegador contra un servidor de prueba. No la corrió contra el servidor real.
- **Calidad (qa):** aprobado con observaciones; nada frena publicar. Dicho por ella, contra una tienda de prueba completa suya (servidor real, español e inglés, celular y computadora, súper-admin y operador): los 22 criterios conformes; sin piezas duplicadas con dos pestañas a la vez (10 de 10), con respuesta perdida y recarga (4 de 4), con error del servidor sin cuerpo (8 de 8) y con recarga o cierre a media subida (8 de 8); lotes de 200 líneas, 2 de 2; «Listo» dice la verdad de lo que quedó «A la venta» (comprobado en la ficha pública); 4 de 4 fallas sembradas a propósito las detectaron las pruebas. Una observación media (la pieza frenada por costo) y seis bajas. No midió: tu tienda real, las revisiones automáticas, Safari y Firefox, lector de pantalla ni un teléfono de verdad.
- **Seguridad (seguridad-lead):** aprobado, sin hallazgos críticos, altos ni medios; seis observaciones bajas, anotadas con fecha. Tras las dos revisiones se decidió que nada de lo anotado cambia el código antes de publicar. Dicho por ella, con su propia tienda de prueba: quien no es súper-admin no recibe precios ni costo sugerido en la consulta para revisar, ni el costo de una aportación al subir, repetir o consultar un lote; el lote de otra persona responde igual que uno que no existe; 30 de 30 dobles envíos sin duplicar piezas; una pieza retirada no vuelve a salir a la venta sola (30 de 30); el alta tipo binder, el alta rápida, el alta de una pieza, la gradeada y la de foto responden igual que en lo publicado, salvo lo que este cambio declara. No midió: tu tienda real ni el navegador.
- **Revisiones automáticas:** las de esta publicación empiezan a correr al abrirla; te aviso en el chat cuando terminen. Las de la unión de ensayo, que tiene el mismo contenido, ya salieron completas (51 en verde y 1 omitida, como se explica arriba).

🤖 Generated with [Claude Code](https://claude.com/claude-code)

https://claude.ai/code/session_01S6V7FxVDCBhLduwdp4Jv4R
