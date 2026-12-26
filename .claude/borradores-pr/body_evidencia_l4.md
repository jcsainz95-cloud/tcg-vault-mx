## Qué entra

- **De dónde sale:** no es un pedido tuyo. Seguridad lo puso como condición el 23 de diciembre al revisar el tercer arreglo de «Precios con evidencia» (#215): la tienda anunciaba por comprar una carta más de lo que después cotizaba.
- **El cuarto arreglo de «Precios con evidencia»: la compra anuncia lo que paga.** Solo aplica con el modo en «Activa». El 23 de diciembre me dijiste que la apagaste (yo no puedo verlo en tu tienda). Con el modo apagado o en «Vigilando» no vas a notar cambio: calidad comparó una tienda de pruebas con y sin este arreglo y las respuestas fueron iguales (365 de 365 apagado, 73 de 73 en «Vigilando»).
- **Antes** (medido en pruebas el 24 de diciembre, no en tu tienda): con el modo activo, la vitrina «Top Bounties» y los botones de versión de la cotización («De liga», «De torneo», «Poké Ball», «Master Ball») anunciaban más de lo que pagaba la cotización de esa misma carta (30 de 30; hasta MX$182.62 de diferencia).
- **Ahora, con «Activa»:**
  - **Un solo número.** Lo que se anuncia, lo que se cotiza, lo que queda guardado en la solicitud y lo que se paga es lo mismo: en la vitrina, en los botones de versión, en la solicitud, en la mesa y al recibir. Lo ya guardado en una solicitud se respeta aunque hoy la carta cotice menos.
  - **Las versiones de patrón** (Poké Ball, Master Ball) usan su propio precio de mercado y ya no el de la reverse normal.
  - **Si al recibir llega una versión distinta de la declarada**, en una solicitud creada antes de este arreglo o con el modo apagado, la tienda le propone al vendedor la baja a lo menor entre lo guardado y lo que esa versión cotiza hoy (en pruebas: de MX$370.80 a MX$61.12). Si la acepta, se le paga eso; si no, se le devuelve la carta. La mesa, la página del vendedor y el pago dicen la misma cifra (10 de 10).
  - **Si la tienda no puede comprobar un precio, o el precio de mercado de una carta no tiene respaldo:** no hay oferta automática y su bounty queda en pausa (la carta sale de la vitrina). Vuelve solo cuando hay señal. Tu precio de compra a mano se sigue ofreciendo.
- No cambia pantallas ni textos: es solo del servidor.
- También entran notas del proyecto (registro de decisiones, tablero de estado y documentos de diseño). No cambian nada en la tienda.

## Base de datos

Sin migración. Las solicitudes creadas con el modo activo guardan una marca interna dentro de un dato que ya existía; las anteriores no se tocan.

## Dinero

Toca lo que la tienda ofrece y paga por comprar cartas, solo con «Activa». No cambia pagos ya hechos ni solicitudes ya pagadas. En cualquier modo hay un único cambio: al bajar el precio de una versión ya recibida, el máximo que acepta la mesa es lo que quedó guardado para esa versión (antes se volvía a calcular). Solo se nota si desde entonces moviste tu curva o tus porcentajes de compra, y nunca paga más que antes. Seguridad intentó cobrar de más por 9 caminos de la mesa y del vendedor: nunca se pagó más que el tope guardado (MX$61.12 en una carta declarada en MX$370.80), y en 20 rondas de 5 operaciones hechas a la vez no hubo errores ni pagos de más.

## Cómo se revierte

Con el botón «Revert» de esta PR. Vuelve lo de «Antes»; el código anterior ignora la marca.

## Qué revisar en la tienda después de publicar

Nada distinto a la vista. **No la pases a «Activa» todavía:** faltan las correcciones marcadas «Antes de poner «Activa»» en «Límites conocidos».

## Límites conocidos

- **Antes de poner «Activa», el sexto arreglo, que va en publicación aparte.** Seguridad lo encontró al revisar este: la información de mercado de una versión promo puede mover el precio de VENTA de la carta normal (en pruebas: de MX$1,060.00 a MX$37.00 o a MX$10,351.00). Ya existía antes de este arreglo y solo ocurre con «Activa».
- **Antes de poner «Activa», en publicación aparte (encontrado el 26 de diciembre):** lo mismo del lado de la COMPRA. Una carta normal sin precio de mercado toma como referencia de compra la de su versión promo (en pruebas ofreció MX$7,416.00 por una carta que con su propio precio de mercado se cotizaba en MX$370.80). Calidad lo repitió con y sin este arreglo (10 de 10 en cada uno): ya existe hoy, no lo trae este arreglo, y solo ocurre con «Activa».
- **Antes de poner «Activa»** (medido el 24 de diciembre): si al recibir llega una versión mejor que la declarada y la tienda no le había puesto precio, se paga lo ofrecido por la declarada aunque hoy la recibida valga mucho menos (caso armado en pruebas: MX$46,350.00 contra MX$5.56). Nunca más de lo ya ofrecido, y el operador puede bajarlo a mano.
- **Antes de poner «Activa», en publicación aparte (la de las consolas):** si el vendedor declaró una versión y llega otra que no tiene precio comprobado, la mesa hoy no puede pagarla como la que llegó: «Aprobar» y «Bajar precio» la rechazan. Solo puede devolverla (y el correo dice que venía otra carta, que no es exacto) o aprobarla como la declarada, que deja anotada una versión que no llegó. Ya existía; este arreglo lo hace más frecuente con «Activa». La corrección: la mesa podrá ponerle precio a mano, nunca más de lo ofrecido y con el «sí» del vendedor.
- **Antes de poner «Activa», en esa misma publicación (encontrado el 26 de diciembre):** una carta que marcaste «No llegó» y después llega en una versión que hoy vale menos. La mesa no puede registrarla como la que llegó (la tienda contesta que esa carta ya quedó cerrada). Solo puede aprobarla como la declarada, que paga lo declarado (en pruebas MX$370.80 en vez de MX$61.12), o dejarla sin pagar (10 de 10).
- **Antes de poner «Activa», en publicación aparte (31 de enero; encontrado el 26 de diciembre):** con «Activa», si el vendedor incluye una carta con el bounty en pausa, la tienda le pide subir su INE para crear la solicitud (10 de 10 por el servidor; apagado no se la pide). El aviso que le saldría dice que la solicitud «supera nuestro límite», que no es el motivo (leído en los textos; no visto en pantalla).
- **Antes de poner «Activa», en publicación aparte (31 de enero):** al cliente la tienda le ofrece lo correcto, pero tu panel todavía puede mostrar como activo un bounty en pausa y prellenar tu compra a mano con un precio de mercado sin comprobar (el campo se puede corregir antes de guardar). Visto en el código, sin ejecutar.
- Carta cuyo bounty quedó en pausa: el vendedor la ve como «Precio pendiente» («Las cotizamos a mano y te las incluimos en la oferta»), no como un error, y la mesa sí puede ofertarla poniendo precio y motivo (calidad, 24 de diciembre: 5 de 5).
- Anotado con fecha 31 de enero, sin bloquear (medido el 24 de diciembre): con «Activa», la vitrina «Top Bounties» tarda más en cargar (en la prueba, 104 milésimas de segundo contra 41); dos ajustes de un mismo renglón hechos a la vez por el personal pueden pisarse (ya existía); una limpieza de código de pruebas.
- Visto en el código, sin ejecutar, y en cualquier modo: el candado de «Precios por revisar» solo detiene la cotización; la solicitud, la vitrina y los botones de versión no lo consultan. Va en publicación aparte, con fecha 15 de enero.
- No medido: tu tienda (tampoco en qué modo está hoy); cuántas cartas quedarían con el bounty en pausa; cuántas cartas reales tienen una versión promo con respaldo y la normal sin precio.

## Preguntas para ti (no frenan; rige lo que está entre paréntesis)

1. Cuando la tienda no puede comprobar precios, si una carta tiene tu precio de compra a mano y además bounty, ¿se ofrece tu precio a mano? (Sí. En la prueba: MX$550.00 a mano contra MX$146.47; nunca pasa de la cifra que tú escribiste.)
2. Si el precio de mercado de una carta no tiene respaldo, ¿su bounty se pausa hasta que haya señal? (Sí; vuelve solo. Tu decisión anterior, «si el bounty ofrece más que el mercado se paga el mercado», sigue igual con el modo apagado o en «Vigilando». Las otras opciones serían pagar el bounty completo o pagar el precio de mercado sin respaldo.)

## Orden

Va después de la #223 (lo que se le deposita al vendedor) y de la #224 (el costo de las cartas con patrón dadas de alta por foto), las dos publicadas el 26 de diciembre. Es la única publicación abierta. Siguen, una por publicación: el quinto arreglo (aviso en el panel cuando la evidencia falla) y el sexto (precio de venta).

## Revisiones

- **Servidor (backend):** construido en dos vueltas (código final `af8bdd19`; después solo documentos y la unión con lo publicado, sin choques de código). Antes del arreglo, la prueba ofrecía un bounty sin respaldo de MX$500,000.00 en las cuatro pantallas de compra y lo recibía. Cambió una comprobación de una prueba anterior (A23), porque la regla nueva dice lo contrario: con evidencia legible y sin respaldo ya no hay precio.
- **Seguridad (seguridad-lead):** tres pasadas. La última, el 26 de diciembre, ya unido con todo lo publicado hasta la #223: seguridad APROBADO CON OBSERVACIONES y calidad del código APROBADO; nada condiciona publicar con el modo apagado o en «Vigilando». Ningún cálculo nuevo de compra se sale de la referencia única; por 9 caminos nunca se pagó más que el tope guardado; 20 rondas de 5 operaciones a la vez, sin errores ni pagos de más; 6 de 6 fallas sembradas a propósito, detectadas; permisos 10 de 10. Dejó el hallazgo de la versión promo en la compra («Límites conocidos»). En la segunda pasada (24 de diciembre): con «Activa», el bounty sin respaldo de MX$500,000.00 no se ofrece en ninguna pantalla de compra (30 de 30 por cada tipo de evidencia dudosa) y el precio a mano se respeta (30 de 30).
- **Calidad (qa):** tres pasadas. La última, el 26 de diciembre, contra una tienda de pruebas propia con y sin este arreglo: APROBADO CON OBSERVACIONES; nada del código condiciona publicar con el modo apagado o en «Vigilando». 150 de 150 pruebas de este arreglo en los dos órdenes; 346 de 346 de lo que se publicó mientras tanto; 12,101 de 12,101 pruebas unitarias; apagado, 365 de 365 respuestas iguales y ninguna lectura de evidencia; «Vigilando», 73 de 73. Dejó dos condiciones nuevas para «Activa» («No llegó» con versión menor y la INE con el bounty en pausa, en «Límites conocidos»). No compiló la tienda ni usó navegador: este arreglo no toca pantallas.
- **Unión con lo publicado:** después de esas revisiones se unió la #224, que solo cambia el alta por foto (8 líneas del módulo de inventario y su prueba). Medido comparando archivos: la unión no tocó ningún archivo de este arreglo, y el alta por foto no usa el código que este arreglo cambia.
- **Revisiones automáticas:** en verde, 103 de 103 sobre esta versión (medido el 26 de diciembre a las 2:58 p. m. de México). Sin conflictos con lo publicado.

🤖 Generated with [Claude Code](https://claude.com/claude-code)

https://claude.ai/code/session_01S6V7FxVDCBhLduwdp4Jv4R
