<!-- BORRADOR DEL PAQUETE 3 «Pantallas de precios» (27-dic, 2.ª versión). Rama `claude/pantallas-precios`. Sobre `71c5c9d0` (rondas 1 y 2 de compuertas ya entregadas) se añadió: arreglo de «Precios» por el álbum (`91bd841e`, `77ff4961`, `2ab7abbf`), ««Aceptar» paga lo que se ve» (servidor `3cbcff15`, `6231a9cc`; pantalla `51e9ba03`) y la oferta que ya no cabe, criterio 19 (contrato `46d79789`; servidor `42d2fc1d`; pantalla `09f604a6`, `ae7bc4b6`). HECHO el 27-dic: cabeza verificada, secretos rc 0, confirmación de seguridad (`a89f1e09`) y de calidad (`89918fca`) sobre `385395d5`, CI de `bb371f5c` 52 de 52. ANTES DE ABRIR: unir lo que se haya publicado, sustituir cada «AL ABRIR» por lo medido, comprobar con python cada frase entre «» contra el archivo de textos de la cabeza (en especial «Alta rápida») y quitar este comentario. Título: «Inventario, Bounties y Proveedores: «Precios» por folio y sin pisar cambios, sugerencias de bounties, y «Proveedores» con tope comprobado y «Aceptar por (el total)» (3 trabajos en una publicación)». -->

## De dónde sale esto

Son tres trabajos de las pantallas donde decides cuánto paga la tienda. Van juntos porque el 27 de diciembre dijiste «Sí, que los junten». Cada uno pasó sus propias revisiones de calidad y de seguridad.

1. **«Precios» también cuando llegas a una carta por su folio.** Es el hueco que te avisé en la [PR 231](https://github.com/jcsainz95-cloud/tcg-vault-mx/pull/231): ahí te dije que quedaba como arreglo aparte, con fecha 15 de enero. Sale antes. Al revisarlo, calidad encontró dos fallos que ya existían en «Precios» (pasaban también entrando por el álbum): van arreglados aquí.
2. **Sugerencias de bounties.** Es tu mensaje del 26 de diciembre: «Como daba de alta bounties ? Estaría bueno que en el apartado de bounty me sugieras con base a lo vendido y los huecos».
3. **«Proveedores»: con «Precios con evidencia» en «Activa», el tope es el precio comprobado.** No es un pedido tuyo: lo encontró seguridad. Es una de las condiciones que te anoté antes de pasar «Precios con evidencia» a «Activa». Rige lo que ya decidiste: «No, no voy a pagar más de mercado». Al revisarlo, calidad y seguridad encontraron que «Ofertas» enseñaba una cifra y «Aceptar» pagaba otra: va arreglado aquí (3-b).

Sobre tu pregunta de cómo se da de alta un bounty: desde el panel de la carta, en «Inventario (editar)» → «Master Set» → la carta → «Precios» → «Marcar como bounty». Eso sigue igual; con esta publicación, además, se puede desde una sugerencia.

## Lo que te toca a ti

1. Publicar con tu botón.
2. Abrir «Bounties» y revisar el bloque nuevo «Sugerencias» (pasos abajo, en «Qué revisar»).
3. Si quieres cambiar alguna de las diez respuestas de «Preguntas», dímelo; si no contestas, rige lo que está en negritas. Lee sobre todo la 10: es dinero.
4. Hoy tienes «Precios con evidencia» apagada: mientras siga en «Apagada» o «Vigilando», el tope de «Proveedores» sigue siendo el mercado, como hoy; eso cambia el día que la pases a «Activa». Lo que sí cambia desde que publiques es «Ofertas»: el botón dice cuánto vas a pagar (3-b).

## Qué entra

### 1. «Precios» también cuando llegas por folio

**El problema.** Si llegabas a una carta con «Buscar por folio», o con una liga a un folio, el panel de la carta no traía la sección «Precios», ni a ti ni al operador. Calidad lo encontró al revisar la PR 231 (6 de 6 intentos). Ya era así antes de esa publicación.

**Qué cambia.**
- Por folio, y por una liga a un folio, el panel trae «Precios» igual que cuando abres la carta desde el álbum: con tu cuenta, abierta y con «Compra», «Venta» y el bounty; con cuenta de operador, plegada y de solo lectura, con la línea «Los precios de compra y de venta de la variante, y su bounty, solo se cambian con la cuenta del dueño.»
- Mientras llegan los precios, la sección dice «Cargando los precios de esta variante…». Si no se pueden leer, dice «No se pudieron cargar los precios de esta variante.» y deja un botón «Reintentar».
- Al guardar, el panel se queda con los valores nuevos sin que tengas que recargar.
- Gradeadas, sellado y piezas de clientes: sin cambio. Los permisos no cambian: el operador sigue sin poder mover los precios de la carta.

**Dos fallos de «Precios» que ya existían y van arreglados** (pasaban entrando por el álbum y por folio):
- Tras «Guardar precios», si plegabas la sección y la volvías a abrir, enseñaba los valores de antes hasta cerrar y reabrir el panel de la carta. Parecía que no se había guardado. Ahora enseña lo guardado.
- «Guardar precios» mandaba todos los campos, también los que no habías tocado: si en otra pestaña o en otro dispositivo habías cambiado otro precio o apagado un bounty, este guardado lo pisaba o lo volvía a encender (calidad lo repitió 10 de 10 veces). Ahora manda solo lo que tocaste. Queda un resto, en «Límites conocidos».

### 2. Sugerencias de bounties

- **Un bloque «Sugerencias» arriba de tu lista de bounties.** Su encabezado lo explica: «Cartas que se vendieron o te están pidiendo y de las que tienes menos de 2. Nada se activa hasta que confirmes.» Enseña 5 y un botón «Ver más» con las que faltan; junto al título hay una liga «Ir a tus bounties».
- **Cada sugerencia dice por qué sale:** cuántas vendiste en 90 días, cuántas te quedan, cuántos clientes la tienen en su lista de deseos y cuántas personas la buscaron. Y las tres cifras para decidir, en un renglón: lo que hoy pagas, el mercado con su fecha y el sugerido.
- **Se da de alta en dos toques, de una en una.** «Crear bounty» abre el formulario en esa fila, con el precio y la cantidad ya puestos; los puedes cambiar. «Confirmar bounty» guarda. Con el primer toque no se guarda nada.
- **El precio sugerido es la mitad entre lo que hoy pagas y el mercado,** redondeado hacia arriba a pesos cerrados. Ejemplo: hoy pagas $60 y el mercado está en $100 ⇒ sugiere $80. Nunca sugiere más que el mercado.
- **La cantidad sugerida es 2.** Si ya compraste piezas con un bounty anterior de esa carta, el formulario lo dice y la cantidad que escribes es adicional.
- **Si algo cambió entre abrir y confirmar** (tu tarifa, el mercado o tu inventario), no guarda: enseña las cifras nuevas y te pide confirmar otra vez. Si tú escribiste un precio, lo respeta; si ese precio ya no supera lo que hoy pagas, te lo dice y te pide uno mayor.
- **Si al guardar no llega respuesta,** la pantalla no afirma ni que sí ni que no: «No llegó respuesta al guardar: no se sabe si el bounty se creó. Revisa la lista de bounties antes de intentarlo otra vez.»
- **Si la carta deja de sugerirse mientras la mirabas:** «Esta carta ya no se sugiere. Revisa en la lista de bounties si ya tiene uno.»
- **Una línea dice cuántas cartas no se sugieren y por qué** (solo los motivos que aplican): sin precio de mercado confiable, donde tu tarifa ya paga el mercado o más, o con precio de compra puesto por ti.
- **Qué no se sugiere:** sellado, gradeadas, cartas en español o de liga, y promos que se venden como producto aparte. Tampoco las cartas que ya tienen bounty, las que tienen precio de compra puesto a mano, ni las casillas vacías del álbum que nadie ha pedido ni se han vendido.
- **Un texto de error corregido:** si escribes un precio que no supera lo que hoy pagas, ahora dice «Un bounty tiene que pagar más que la tarifa vigente» con la cifra.

### 3. «Proveedores»: con «Precios con evidencia» en «Activa», el tope es el precio comprobado

**El problema.** Con «Precios con evidencia» en «Activa», una carta con el mercado inflado tiene un precio comprobado más bajo. La compra a tus clientes ya usa ese precio; «Proveedores» no. Medido por el constructor con datos de prueba, antes del arreglo: una carta con mercado de MX$741.60 y precio comprobado de MX$148.32 salía en «Proveedores» a MX$519.00 por pieza (70 % del mercado) en vez de MX$103.00 (70 % del precio comprobado).

**Qué cambia, solo con «Precios con evidencia» en «Activa».**
- **Si el precio comprobado de una carta es menor que el mercado del día, ese número manda:** el porcentaje se calcula sobre él y nadie puede pasar de él, tampoco tú escribiendo un precio fijo («No puede pasar del precio comprobado (el tope). Es un tope que nadie puede saltar.»). Si el comprobado no es menor, manda el mercado, como hoy. Este cambio solo puede bajar lo que pagas; nunca lo sube.
- **Carta sin precio comprobado:** lo automático espera: las sugeridas quedan con «Sin precio comprobado; se revisa solo mañana», sin botón «Publicar», y se levantan solas cuando aparece el precio. Tú sí puedes abrir una solicitud a mano con un precio fijo en pesos, hasta el mercado del día; el formulario lo avisa: «Esta carta no tiene precio comprobado: solo se puede publicar con un precio fijo en pesos. Tope: mercado sin comprobar (el tope).» (pregunta 6).
- **Si la evidencia no se puede leer** (o falta el tipo de cambio), se trata como «sin precio comprobado»: nada automático sale.
- **Al aceptar una oferta** se revisan las dos cifras, la que ofreció la tienda y la que resulta hoy: si alguna pasa del tope, no se acepta y no se guarda nada. Cuánto se paga y cómo se ve, en 3-b.
- **Oferta de una tienda sobre una carta sin precio comprobado:**
  - Si tu solicitud va por porcentaje, la oferta queda en pausa: «Aceptar» apagado, «Rechazar» encendido y el motivo a la vista: «En pausa: la solicitud va por porcentaje y la carta no tiene precio comprobado. Si no aparece, la oferta vence sola. Para comprar ya, pon un precio fijo en «Solicitudes»: al aceptar se paga ese, no el de la oferta.» Lo mismo si la carta no tiene precio de mercado.
  - Si tu solicitud tiene precio fijo, «Aceptar» sigue encendido (con su total, 3-b) y la oferta lo avisa: «Carta sin precio comprobado: tu tope es el mercado sin comprobar (el tope).»
- **Lo que ya estaba en curso cuando el número cambia:**
  - Solicitudes por porcentaje: se recalculan solas cada vez que se leen.
  - Solicitudes con precio fijo por encima del nuevo tope: quedan ocultas a las tiendas y la fila enseña «Tu precio» en vez de «Pagamos», con el aviso «Este precio rebasa el precio comprobado (el tope). Las tiendas ya no la ven ni se aceptan ofertas hasta que lo bajes. Las ofertas arriba del tope no reviven.» El aviso solo sale en solicitudes abiertas.
  - Ofertas ya hechas por encima del tope: «Rebasa el precio comprobado (el tope): no se puede aceptar. La oferta vence sola y la tienda puede volver a ofertar.» (pregunta 8).
  - Compras ya acordadas y sin pagar: se paga lo acordado, con el aviso «Hoy el tope de esta carta sería (el tope) por pieza. Se paga lo acordado.» (pregunta 7).
- **Sugeridas:** si el acabado más barato de una carta está en pausa, la sugerencia no salta a otro acabado que cueste más; espera.
- **La pantalla dice «precio comprobado» cuando lo es** y ya no le llama «mercado». El encabezado de «Proveedores» ahora lo explica: «Nunca se paga más del mercado del día; si «Precios con evidencia» está en «Activa» y el precio comprobado es menor, ese es el tope.»
- **Una solicitud por porcentaje de una carta sin precio** ya no enseña «MX$0.00» como si fuera lo que pagas: no enseña cifra.
- **El portal de las tiendas aliadas no cambia** ni recibe ningún dato nuevo: siguen viendo solo pesos por pieza.

### 3-b. «Ofertas»: «Aceptar» dice cuánto vas a pagar (con «Precios con evidencia» en cualquier modo)

**El problema.** Al aceptar una oferta siempre se ha pagado el precio que tenga TU SOLICITUD en ese momento, no la cifra que enseña la oferta. Si tu precio cambió después de que la tienda ofertó (porque lo editaste o porque se movió el mercado), la fila enseñaba una cifra y «Aceptar» pagaba otra. Calidad lo vio con datos de prueba: la fila decía MX$103 y al aceptar se pagaban MX$450 o MX$500 (2 de 2).

**Qué cambia.**
- **El botón dice el total que se va a pagar:** «Aceptar por (el total)».
- **Si lo que vas a pagar no es lo que ofreció la tienda, la fila lo avisa antes,** por ejemplo: «La tienda ofreció MX$103.00; pagarás MX$140.00 c/u (tu precio de hoy).», y deja de enseñar el total ofertado.
- **Se acepta solo la cifra que viste.** Si el precio cambia entre que abriste la pantalla y tocaste «Aceptar», no se guarda nada, sale «El precio cambió. Revisa el nuevo y vuelve a aceptar.» y la lista se recarga con la cifra nueva.
- **Si tu solicitud quedó por encima del tope,** «Aceptar» se apaga y dice dónde se arregla, por ejemplo: «Tu solicitud está en MX$519.00, arriba del tope (MX$148.32). Bájala en «Solicitudes» para aceptar.»
- **Si la oferta ya no cabe,** «Aceptar» se apaga con un solo aviso. Cuando otras ofertas ya cubrieron las piezas: «La solicitud ya no tiene piezas suficientes para esta oferta. Puedes rechazarla; si no, vence sola.» Cuando la solicitud o la oferta ya no están vigentes: «La solicitud o la oferta ya no está vigente. No tienes que hacer nada: se cierra sola.» Si el acuerdo que cubría las piezas se cancela mientras la oferta sigue vigente (una oferta dura 72 horas), vuelve a poder aceptarse; si ya venció, no.
- **En «Solicitudes»,** los dos avisos de precio por encima del tope ahora terminan en «Las ofertas arriba del tope no reviven.»: bajar tu precio no revive una oferta que se hizo por encima del tope; esa vence sola y la tienda puede volver a ofertar.
- **No cambia cuánto se paga:** sigue siendo el precio de tu solicitud (preguntas 9 y 10). Cambia que lo ves antes de aceptar.

## Qué no cambia

- Cómo paga un bounty y cuándo se apaga solo; el alta de un bounty desde el panel de la carta; tu lista de bounties y el tablero que ven los vendedores.
- «Proveedores» con «Precios con evidencia» en «Apagada» o «Vigilando»: el tope y los precios, nada; sí cambia «Ofertas» (3-b). Tampoco cambian el portal de la tienda aliada, los porcentajes, los plazos, el cupo abierto, el interruptor de publicación sola ni el mayoreo.
- La compra a clientes y «Precios con evidencia» no se tocan.

## Base de datos

Sin cambios de estructura ni migración: la carpeta de la base de datos de la rama no tiene diferencias contra lo publicado (medido el 27 de diciembre). AL ABRIR: volver a medirlo contra lo publicado ese día.

## Dinero

- **Bounties: nada se enciende solo.** Cada bounty lo confirmas tú, uno por uno. Un bounty nunca paga más que el mercado (tu decisión, que ya regía); si escribes un precio mayor, la pantalla te avisa: «Pagarás como máximo (el mercado), el precio de mercado.»
- **Proveedores:** el tope comprobado solo baja lo que se paga a una tienda aliada; no abre ningún camino para pagar más. 3-b no cambia cuánto se paga: hace que la cifra se vea antes y que solo se acepte la que viste. Todo en centavos enteros.
- **Folio y «Precios»:** no cambia ningún precio; deja ver y editar los que ya existían, con los mismos permisos, y un guardado ya no pisa lo que no tocaste.
- **Lo que atacaron las revisiones finales (dicho por ellas, 27 de diciembre):** seguridad comparó lo que enseña la lista, lo que enseña el detalle y lo que guarda «Aceptar» en 240 casos al azar, sin una sola diferencia; mandó cifras tramposas al aceptar y no nació ningún acuerdo; corrió 180 carreras (dos aceptaciones a la vez, dos ofertas, cambiar cantidad o precio, retirar, rechazar) sin comprar de más ni dos veces; la tienda aliada no recibió ningún dato de pago en 13 respuestas, y un operador no pudo aceptar ni rechazar. Calidad lo recorrió en pantalla, en español e inglés, en celular y en escritorio (unos 200 casos): el acuerdo nació siempre en lo que decía el botón, y cuando el precio cambió a media aceptación salió el aviso, se recargó la lista y no se guardó nada (13 de 13). En «Precios»: el precio nuevo se ve tras plegar y abrir (20 de 20 por el álbum, 10 de 10 por folio) y un guardado ya no pisa lo que cambió otra pestaña (10 de 10).

## Cómo se revierte

Con «Revert» en esta publicación en GitHub. No hay datos que deshacer: el bloque «Sugerencias» desaparece y los bounties que hayas creado desde ahí quedan como cualquier otro (se apagan desde tu lista); «Proveedores» vuelve a topar contra el mercado y «Aceptar» vuelve a no decir el total; llegar por folio vuelve a no traer «Precios», y «Guardar precios» vuelve a mandar todos los campos.

## Qué revisar en la tienda después de publicar

1. En «Inventario (editar)», usa «Buscar por folio» con el folio de una carta: el panel debe traer la sección «Precios», abierta y con tus cifras.
2. Abre «Bounties». Arriba de tu lista debe salir «Sugerencias». Si no hay nada que sugerir, dice «Por ahora no hay cartas que sugerir.»
3. En una sugerencia, toca «Crear bounty»: deben salir el precio y la cantidad ya puestos. Con «Cancelar» no pasa nada. Si confirmas una, debe aparecer en tu lista de abajo y dejar de salir en «Sugerencias».
4. Abre «Proveedores» → «Ofertas»: si tienes una oferta abierta, el botón debe decir «Aceptar por» y el total. No hace falta aceptar nada para comprobarlo. Lo demás de «Proveedores» debe verse como hoy (con «Precios con evidencia» apagada, como la tienes).
5. La próxima vez que guardes un precio desde el álbum, pliega «Precios» y vuelve a abrirla: debe enseñar lo que guardaste.

## Preguntas (rige la respuesta en negritas si no dices otra cosa)

Sugerencias de bounties:
1. ¿Qué son para ti los «huecos»? **Las cartas que se vendieron o que te piden y de las que tienes menos de 2; no las casillas vacías del álbum que nadie ha pedido.**
2. ¿Qué precio te propongo? **La mitad entre lo que hoy pagas y el mercado** (pagas $60, mercado $100 ⇒ $80).
3. ¿Cuántas piezas te propongo conseguir? **2.**
4. ¿Cuánto tiempo hacia atrás miro tus ventas? **90 días.**

«Proveedores» (solo aplican con «Precios con evidencia» en «Activa»):
5. Si el precio comprobado es menor que el de mercado, ¿ese es tu tope con las tiendas, también cuando escribes el precio a mano? **Sí.**
6. Sin precio comprobado, ¿puedes poner tú un precio fijo hasta el mercado de hoy? **Sí; lo automático espera.** Riesgo: ese mercado no está respaldado.
7. Lo que ya aceptaste a una tienda, ¿se paga como se acordó? **Sí, con aviso.**
8. Una oferta anterior por encima del nuevo tope, ¿se deja vencer en vez de aceptarla más barata sin avisar a la tienda? **Sí.**

«Ofertas» (aplican siempre, con «Precios con evidencia» en cualquier modo):
9. Si tu precio BAJÓ después de que la tienda ofertó, ¿al aceptar pagas el nuevo, el menor? **Sí (como hoy), viendo las dos cifras antes.** Si dices que no, «Aceptar» se apaga en ese caso.
10. Si tu precio SUBIÓ después de que la tienda ofertó (ejemplo: la tienda ofreció MX$103 y tu precio hoy es MX$741.60), ¿al aceptar pagas MX$741.60? **Sí (como hoy), viendo las dos cifras antes.** Si dices que no, se pagan MX$103, lo que ella pidió. Con el «sí» pagas más de lo que la tienda pidió.

## Límites conocidos

Observaciones menores de las revisiones; ninguna condiciona publicar y todas quedan anotadas con fecha 31 de enero:

- **Bounty recién creado y una pestaña vieja del inventario.** Si creas un bounty desde «Sugerencias» y enseguida guardas «Precios» de esa misma carta en una pestaña de «Inventario (editar)» que ya tenías abierta, esa pestaña puede no haberse enterado del bounty y apagarlo al guardar. Seguridad lo leyó en el código; no lo midió en pantalla. Mientras se arregla: recarga el inventario antes de guardar precios de una carta a la que le acabas de crear un bounty.
- **«Proveedores», sin precio comprobado:** una oferta sobre una solicitud a precio fijo se puede aceptar hasta el mercado del día, que no está comprobado (es lo que dice la pregunta 6); la oferta lo avisa.
- **«Proveedores», cambio en el mismo instante:** si el precio de tu solicitud, el mercado, el modo de «Precios con evidencia» o el precio comprobado cambian en los milisegundos en que aceptas una oferta, el acuerdo nace con la cifra que confirmaste, comparada contra el tope de un instante antes (seguridad lo provocó a propósito: 30 de 30). Nunca nace a un precio que no viste. Después la compra enseña el aviso de «Hoy el tope de esta carta sería…».
- **«Proveedores», solicitud oculta:** una tienda aliada que ya había ofertado puede seguir viendo su propia oferta vieja por una ruta que la pantalla no usa; no puede ofertar ni aceptar nada ahí.
- **Si al arrancar el servidor no se puede leer el modo de «Precios con evidencia»,** durante 30 segundos se toma como apagado; ya era así y ahora alcanza también a «Proveedores».
- **Dos peticiones mal formadas a la tienda** (solo alcanzables con tu cuenta) responden con un error genérico en vez de decir qué dato está mal. Ya era así.
- **Con «Precios con evidencia» en «Activa»,** una carta que tenga precio comprobado no se sugiere como bounty y se cuenta entre las «sin precio de mercado confiable».
- **Las búsquedas solo cuentan si la tienda las está guardando;** si están desactivadas, el bloque lo dice. Si no se pueden leer las ventas o lo que piden los clientes, enseña lo que sí pudo leer y lo avisa; si no se pueden leer los precios o tu inventario, no sugiere nada.
- **Carta sin precio de mercado en «Proveedores»:** el precio fijo que escribas no tiene tope, igual que antes de este cambio. Lo automático no publica esas cartas.
- **«Precios», dos pestañas a la vez (ya era así):** si cambias el precio o la cantidad de un bounty que en tu pantalla se ve encendido y en otra pestaña ya lo habías apagado, al guardar se vuelve a encender; y si tocas el mismo campo desde dos pestañas, queda el último guardado sin aviso. Lo que no tocas ya no se pisa (arreglado aquí; calidad, 10 de 10). Y si guardas desde dos pestañas en el mismo instante, uno de los dos cambios puede perderse (seguridad lo provocó a propósito: 27 de 30; uno después de otro, 0 de 30). Mientras se arregla el resto: recarga el inventario antes de cambiar un bounty que hayas tocado en otra pestaña.
- **«Guardar precios» sin haber cambiado nada** responde «Precios de la variante guardados.» y deja en la bitácora un renglón con el antes igual al después. No cambia ningún precio (ya era así).
- **Llegando por folio, «Alta rápida» abierta antes de que carguen los precios** sale con el precio de compra vacío (calidad, 10 de 10).
- **Llegando por folio a una carta sin casilla o sin variante,** la sección «Precios» no sale y la pantalla no dice por qué.
- **«Bounties» en celular:** al confirmar la primera sugerencia de la lista, la barra fija de abajo tapa parte del aviso de resultado (calidad, 4 de 4).
- **En el álbum, al rechazarte un bounty por pagar menos que la tarifa,** el aviso puede citar la tarifa anterior en vez de la vigente (calidad, 2 de 2; ya era así).
- **«Ofertas», en los minutos de la publicación:** la pantalla y el servidor no se actualizan en el mismo minuto. Si en esos minutos «Aceptar» sale apagado sin motivo, o al aceptar sale «Revisa los datos ingresados.», no se guardó nada: recarga la página pasados unos minutos (calidad simuló los dos casos y no nació ningún acuerdo).
- **Una oferta que ya venció y todavía no se cerró sola** (se cierran cada hora) sale con «Aceptar» apagado y su aviso; «Rechazar» sigue encendido y, si lo tocas, sale «El plazo para responder esta oferta ya venció, así que no pudimos registrar tu respuesta.», no se guarda nada y la fila sigue diciendo «Esperando respuesta» hasta que se cierra sola (calidad, 10 de 10). No mueve dinero.
- **El porcentaje «del mercado» de cada oferta** se calcula con lo que ofreció la tienda, no con lo que vas a pagar cuando las dos cifras son distintas.
- **Con teclado:** después del aviso de que el precio cambió, el foco vuelve al inicio de la página en vez de quedarse en la oferta (calidad, 10 de 10).
- **No medido:** tu tienda real con tus datos (nadie lee tu base desde aquí: no sabemos cuántas solicitudes, ofertas o compras abiertas tienes), Safari de iPhone, lectores de pantalla, ni «Ofertas» entrando con una cuenta de operador por pantalla (por el servidor sí: no puede aceptar ni rechazar).

## Orden

AL ABRIR.

## Revisiones

- **Seguridad y calidad de código, «Proveedores»:** seguridad aprobada con observaciones y calidad de código aprobada; nada condiciona publicar (dicho por seguridad, 27 de diciembre, sobre la primera versión).
- **Calidad, «Proveedores» (primera pasada):** aprobada con observaciones (dicho por calidad, 27 de diciembre). Encontró que una oferta sobre una solicitud por porcentaje de una carta sin precio comprobado salía con «Aceptar» encendido y sin explicar qué hacer; no movía dinero. Se arregló antes de publicar (las ofertas en pausa de arriba), junto con cuatro observaciones menores; las pasadas siguientes lo dieron por cerrado.
- **Seguridad y calidad de código, sugerencias de bounties (segunda pasada) y su cruce con el folio:** seguridad aprobada y calidad de código aprobada con observaciones; nada condiciona publicar (dicho por seguridad, 27 de diciembre).
- **Seguridad y calidad de código, folio y arreglo de «Proveedores» (segunda pasada):** seguridad aprobada y calidad de código aprobada con observaciones; nada condiciona publicar (dicho por seguridad, 27 de diciembre). Encontró que «Ofertas» enseñaba el precio ofertado y «Aceptar» pagaba otro sin decirlo, y un «Aceptar» encendido que el servidor rechazaba; los dos se arreglaron antes de publicar (3-b).
- **Calidad, folio y sugerencias de bounties (segunda pasada):** aprobada con observaciones; nada condiciona publicar (dicho por calidad, 27 de diciembre). Encontró los dos fallos de «Precios» y que «Ofertas» no decía cuánto se pagaba; los tres se arreglaron antes de publicar.
- **Confirmación final de calidad y de seguridad** sobre la versión completa (`385395d5`: arreglo de «Precios», «Aceptar por (el total)» y la oferta que ya no cabe): las dos aprobadas con observaciones y las dos dicen que nada condiciona publicar (27 de diciembre). Dieron por cerrados los dos fallos de «Precios» y el de «Ofertas»; lo que anotaron está en «Límites conocidos». Calidad lo midió contra una tienda completa levantada aquí (servidor, pantallas y base de datos de prueba), no contra simulaciones.
- **Unión con lo publicado:** AL ABRIR.
- **Revisiones automáticas:** la versión revisada (`bb371f5c`) pasó 52 de 52 el 27 de diciembre. AL ABRIR: las de la cabeza final, ya unida con lo publicado.

🤖 Generated with [Claude Code](https://claude.com/claude-code)

https://claude.ai/code/session_01S6V7FxVDCBhLduwdp4Jv4R
