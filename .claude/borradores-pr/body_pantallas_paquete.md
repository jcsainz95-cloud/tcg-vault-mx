<!-- BORRADOR DEL PAQUETE 3 «Pantallas de precios» (27-dic). Funde `body_bounty_sugerencias.md` y `body_proveedores_ancla.md` y añade el arreglo del folio. Rama `claude/pantallas-precios`; cabeza de código `71c5c9d0` (= `30c70322` más la ronda de «Ofertas» de Proveedores: `ce3e1188` servidor, `522c4475` y `71c5c9d0` pantalla, `343020a9` contrato; `30c70322` es la unión de `claude/binder-folio` `869d581a`, `claude/bounty-sugerencias` `013ac7db` y `claude/proveedores-ancla` `0c9462bd` sobre lo publicado hasta la 231). Las frases entre «» están leídas en el archivo de textos de esa cabeza (27-dic). Compuertas al escribirlo: seguridad de proveedores, seguridad de bounties (2.ª pasada) y calidad de proveedores entregadas sobre `30c70322`; de esa calidad salió la ronda de «Ofertas». FALTAN, sobre `71c5c9d0` (ronda 2 de `_enc_paquete3_compuertas.md`): seguridad del folio + arreglo de proveedores, calidad del folio y calidad de bounties + arreglo de proveedores. ANTES DE ABRIR: unir lo que se haya publicado, sustituir cada «AL ABRIR» por lo medido y quitar este comentario. Título: «Inventario, Bounties y Proveedores: «Precios» al llegar por folio, sugerencias de bounties y tope comprobado con tiendas aliadas (3 trabajos en una publicación)». -->

## De dónde sale esto

Son tres trabajos de las pantallas donde decides cuánto paga la tienda. Van juntos porque el 27 de diciembre dijiste «Sí, que los junten». Cada uno pasó sus propias revisiones de calidad y de seguridad.

1. **«Precios» también cuando llegas a una carta por su folio.** Es el hueco que te avisé en la [PR 231](https://github.com/jcsainz95-cloud/tcg-vault-mx/pull/231): ahí te dije que quedaba como arreglo aparte, con fecha 15 de enero. Sale antes.
2. **Sugerencias de bounties.** Es tu mensaje del 26 de diciembre: «Como daba de alta bounties ? Estaría bueno que en el apartado de bounty me sugieras con base a lo vendido y los huecos».
3. **«Proveedores»: con «Precios con evidencia» en «Activa», el tope es el precio comprobado.** No es un pedido tuyo: lo encontró seguridad. Es una de las condiciones que te anoté antes de pasar «Precios con evidencia» a «Activa». Rige lo que ya decidiste: «No, no voy a pagar más de mercado».

Sobre tu pregunta de cómo se da de alta un bounty: desde el panel de la carta, en «Inventario (editar)» → «Master Set» → la carta → «Precios» → «Marcar como bounty». Eso sigue igual; con esta publicación, además, se puede desde una sugerencia.

## Lo que te toca a ti

1. Publicar con tu botón.
2. Abrir «Bounties» y revisar el bloque nuevo «Sugerencias» (pasos abajo, en «Qué revisar»).
3. Si quieres cambiar alguna de las ocho respuestas de «Preguntas», dímelo; si no contestas, rige lo que está en negritas.
4. Hoy tienes «Precios con evidencia» apagada: mientras siga en «Apagada» o «Vigilando», «Proveedores» se comporta igual que hoy. El trabajo 3 se nota el día que la pases a «Activa».

## Qué entra

### 1. «Precios» también cuando llegas por folio

**El problema.** Si llegabas a una carta con «Buscar por folio», o con una liga a un folio, el panel de la carta no traía la sección «Precios», ni a ti ni al operador. Calidad lo encontró al revisar la PR 231 (6 de 6 intentos). Ya era así antes de esa publicación.

**Qué cambia.**
- Por folio, y por una liga a un folio, el panel trae «Precios» igual que cuando abres la carta desde el álbum: con tu cuenta, abierta y con «Compra», «Venta» y el bounty; con cuenta de operador, plegada y de solo lectura, con la línea «Los precios de compra y de venta de la variante, y su bounty, solo se cambian con la cuenta del dueño.»
- Mientras llegan los precios, la sección dice «Cargando los precios de esta variante…». Si no se pueden leer, dice «No se pudieron cargar los precios de esta variante.» y deja un botón «Reintentar».
- Al guardar, el panel se queda con los valores nuevos sin que tengas que recargar.
- Gradeadas, sellado y piezas de clientes: sin cambio. Los permisos no cambian: el operador sigue sin poder mover los precios de la carta.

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
- **Al aceptar una oferta** se paga el precio que tenga la solicitud en ese momento (ya era así) y se revisan las dos cifras, la que ofreció la tienda y la que resulta hoy: si alguna pasa del tope, no se acepta y no se guarda nada.
- **Oferta de una tienda sobre una carta sin precio comprobado:**
  - Si tu solicitud va por porcentaje, la oferta queda en pausa: «Aceptar» apagado, «Rechazar» encendido y el motivo a la vista: «En pausa: la solicitud va por porcentaje y la carta no tiene precio comprobado. Si no aparece, la oferta vence sola. Para comprar ya, pon un precio fijo en «Solicitudes»: al aceptar se paga ese, no el de la oferta.» Lo mismo si la carta no tiene precio de mercado.
  - Si tu solicitud tiene precio fijo, «Aceptar» sigue encendido y la oferta lo avisa: «Carta sin precio comprobado: tu tope es el mercado sin comprobar (el tope).»
- **Lo que ya estaba en curso cuando el número cambia:**
  - Solicitudes por porcentaje: se recalculan solas cada vez que se leen.
  - Solicitudes con precio fijo por encima del nuevo tope: quedan ocultas a las tiendas y la fila enseña «Tu precio» en vez de «Pagamos», con el aviso «Este precio rebasa el precio comprobado (el tope). Las tiendas ya no la ven ni se aceptan ofertas hasta que lo bajes.» El aviso solo sale en solicitudes abiertas.
  - Ofertas ya hechas por encima del tope: «Rebasa el precio comprobado (el tope): no se puede aceptar. La oferta vence sola y la tienda puede volver a ofertar.» (pregunta 8).
  - Compras ya acordadas y sin pagar: se paga lo acordado, con el aviso «Hoy el tope de esta carta sería (el tope) por pieza. Se paga lo acordado.» (pregunta 7).
- **Sugeridas:** si el acabado más barato de una carta está en pausa, la sugerencia no salta a otro acabado que cueste más; espera.
- **La pantalla dice «precio comprobado» cuando lo es** y ya no le llama «mercado». El encabezado de «Proveedores» ahora lo explica: «Nunca se paga más del mercado del día; si «Precios con evidencia» está en «Activa» y el precio comprobado es menor, ese es el tope.»
- **Una solicitud por porcentaje de una carta sin precio** ya no enseña «MX$0.00» como si fuera lo que pagas: no enseña cifra.
- **El portal de las tiendas aliadas no cambia** ni recibe ningún dato nuevo: siguen viendo solo pesos por pieza.

## Qué no cambia

- Cómo paga un bounty y cuándo se apaga solo; el alta de un bounty desde el panel de la carta; tu lista de bounties y el tablero que ven los vendedores.
- «Proveedores» con «Precios con evidencia» en «Apagada» o «Vigilando»: nada. Tampoco el portal de la tienda aliada, los porcentajes, los plazos, el cupo abierto, el interruptor de publicación sola ni el mayoreo.
- La compra a clientes y «Precios con evidencia» no se tocan.

## Base de datos

Sin cambios de estructura ni migración: la carpeta de la base de datos de la rama no tiene diferencias contra lo publicado (medido el 27 de diciembre). AL ABRIR: volver a medirlo contra lo publicado ese día.

## Dinero

- **Bounties: nada se enciende solo.** Cada bounty lo confirmas tú, uno por uno. Un bounty nunca paga más que el mercado (tu decisión, que ya regía); si escribes un precio mayor, la pantalla te avisa: «Pagarás como máximo (el mercado), el precio de mercado.»
- **Proveedores:** el cambio solo baja lo que se paga a una tienda aliada; no abre ningún camino para pagar más. Todo en centavos enteros.
- **Folio:** no cambia ningún precio; solo deja ver y editar los que ya existían, con los mismos permisos.
- AL ABRIR: lo que atacaron calidad y seguridad y con qué resultado (dicho por ellos).

## Cómo se revierte

Con «Revert» en esta publicación en GitHub. No hay datos que deshacer: el bloque «Sugerencias» desaparece y los bounties que hayas creado desde ahí quedan como cualquier otro (se apagan desde tu lista); «Proveedores» vuelve a topar contra el mercado; llegar por folio vuelve a no traer «Precios».

## Qué revisar en la tienda después de publicar

1. En «Inventario (editar)», usa «Buscar por folio» con el folio de una carta: el panel debe traer la sección «Precios», abierta y con tus cifras.
2. Abre «Bounties». Arriba de tu lista debe salir «Sugerencias». Si no hay nada que sugerir, dice «Por ahora no hay cartas que sugerir.»
3. En una sugerencia, toca «Crear bounty»: deben salir el precio y la cantidad ya puestos. Con «Cancelar» no pasa nada. Si confirmas una, debe aparecer en tu lista de abajo y dejar de salir en «Sugerencias».
4. Abre «Proveedores»: con «Precios con evidencia» apagada (como la tienes), todo debe verse como hoy.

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

## Límites conocidos

Observaciones menores de las revisiones; ninguna condiciona publicar y todas quedan anotadas con fecha 31 de enero:

- **Bounty recién creado y una pestaña vieja del inventario.** Si creas un bounty desde «Sugerencias» y enseguida guardas «Precios» de esa misma carta en una pestaña de «Inventario (editar)» que ya tenías abierta, esa pestaña puede no haberse enterado del bounty y apagarlo al guardar. Seguridad lo leyó en el código; no lo midió en pantalla. Mientras se arregla: recarga el inventario antes de guardar precios de una carta a la que le acabas de crear un bounty.
- **«Proveedores», sin precio comprobado:** una oferta sobre una solicitud a precio fijo se puede aceptar hasta el mercado del día, que no está comprobado (es lo que dice la pregunta 6); la oferta lo avisa.
- **«Proveedores», cambio en el mismo instante:** si el modo de «Precios con evidencia» o el precio comprobado cambian justo mientras aceptas una oferta, el acuerdo puede nacer con la cifra leída un instante antes (seguridad lo forzó 6 y 7 veces de 30; ventana de milisegundos). Después la compra enseña el aviso de «Hoy el tope de esta carta sería…».
- **«Proveedores», solicitud oculta:** una tienda aliada que ya había ofertado puede seguir viendo su propia oferta vieja por una ruta que la pantalla no usa; no puede ofertar ni aceptar nada ahí.
- **Si al arrancar el servidor no se puede leer el modo de «Precios con evidencia»,** durante 30 segundos se toma como apagado; ya era así y ahora alcanza también a «Proveedores».
- **Dos peticiones mal formadas a la tienda** (solo alcanzables con tu cuenta) responden con un error genérico en vez de decir qué dato está mal. Ya era así.
- **Con «Precios con evidencia» en «Activa»,** una carta que tenga precio comprobado no se sugiere como bounty y se cuenta entre las «sin precio de mercado confiable».
- **Las búsquedas solo cuentan si la tienda las está guardando;** si están desactivadas, el bloque lo dice. Si no se pueden leer las ventas o lo que piden los clientes, enseña lo que sí pudo leer y lo avisa; si no se pueden leer los precios o tu inventario, no sugiere nada.
- **Carta sin precio de mercado en «Proveedores»:** el precio fijo que escribas no tiene tope, igual que antes de este cambio. Lo automático no publica esas cartas.
- AL ABRIR: las observaciones de calidad de los tres trabajos y la de seguridad del folio.
- **No medido:** tu tienda real con tus datos (nadie lee tu base desde aquí: no sabemos cuántas solicitudes, ofertas o compras abiertas tienes), Safari de iPhone ni lectores de pantalla.

## Orden

AL ABRIR.

## Revisiones

- **Seguridad y calidad de código, «Proveedores»:** seguridad aprobada con observaciones y calidad de código aprobada; nada condiciona publicar (dicho por seguridad, 27 de diciembre, sobre la primera versión).
- **Calidad, «Proveedores» (primera pasada):** aprobada con observaciones (dicho por calidad, 27 de diciembre). Encontró que una oferta sobre una solicitud por porcentaje de una carta sin precio comprobado salía con «Aceptar» encendido y sin explicar qué hacer; no movía dinero. Se arregló antes de publicar (las ofertas en pausa de arriba), junto con cuatro observaciones menores. AL ABRIR: confirmación de calidad y seguridad de que el arreglo quedó cerrado.
- **Seguridad y calidad de código, sugerencias de bounties (segunda pasada) y su cruce con el folio:** seguridad aprobada y calidad de código aprobada con observaciones; nada condiciona publicar (dicho por seguridad, 27 de diciembre).
- **Seguridad y calidad de código, folio:** AL ABRIR.
- **Calidad, folio y sugerencias de bounties:** AL ABRIR.
- **Unión con lo publicado:** AL ABRIR.
- **Revisiones automáticas de la cabeza:** AL ABRIR.

🤖 Generated with [Claude Code](https://claude.com/claude-code)

https://claude.ai/code/session_01S6V7FxVDCBhLduwdp4Jv4R
