## Qué entra

- **De dónde sale:** no es un pedido tuyo. Seguridad lo puso como condición el 23 de diciembre al revisar el tercer arreglo de «Precios con evidencia» (#215): la tienda anunciaba por comprar una carta más de lo que después cotizaba.
- **El cuarto arreglo de «Precios con evidencia»: la compra anuncia lo que paga.** Solo aplica con el modo en «Activa». Hoy la tienes apagada, así que al publicar no vas a notar ningún cambio.
- **Antes** (medido en pruebas, no en tu tienda): con el modo activo, la vitrina «Top Bounties» y los botones de versión de la cotización («De liga», «De torneo», «Poké Ball», «Master Ball») anunciaban más de lo que pagaba la cotización de esa misma carta (30 de 30; hasta MX$182.62 de diferencia).
- **Ahora:**
  - **Un solo número.** Lo que se anuncia, lo que se cotiza, lo que queda guardado en la solicitud y lo que se paga es lo mismo: en la vitrina, en los botones de versión, en la solicitud, en la mesa y al recibir.
  - **Las versiones de patrón** (Poké Ball, Master Ball) usan su propio precio de mercado y ya no el de la reverse normal.
  - **Si al recibir llega una versión distinta de la declarada**, en una solicitud creada antes de este arreglo o con el modo apagado, se paga lo menor entre lo guardado y lo que esa versión cotiza hoy (en pruebas: MX$113.71 guardado contra MX$27.11 de hoy; se pagan MX$27.11).
  - **Si la tienda no puede comprobar un precio, o el precio de mercado de una carta no tiene respaldo:** no hay oferta automática y su bounty queda en pausa (la carta sale de la vitrina). Vuelve solo cuando hay señal. Tu precio de compra a mano se sigue ofreciendo.
- No cambia pantallas ni textos.
- También entran notas del proyecto (registro de decisiones, tablero de estado y documentos de diseño). No cambian nada en la tienda.

## Base de datos

Sin migración. Las solicitudes creadas con el modo activo guardan una marca interna dentro de un dato que ya existía; las anteriores no se tocan.

## Dinero

Toca lo que la tienda ofrece y paga por comprar cartas, solo con «Activa». No cambia pagos ya hechos ni solicitudes ya pagadas. AL ABRIR: la cifra de seguridad sobre pagos por encima de la cotización.

## Cómo se revierte

Con el botón «Revert» de esta PR. Vuelve lo de «Antes»; el código anterior ignora la marca.

## Qué revisar en la tienda después de publicar

Nada distinto a la vista. **No la pases a «Activa» todavía:** falta el sexto arreglo (ver «Límites conocidos»).

## Límites conocidos

- **Para pasar a «Activa» falta el sexto arreglo, que va en publicación aparte.** Seguridad lo encontró al revisar este: la información de mercado de una versión promo puede mover el precio de VENTA de la carta normal (en pruebas: de MX$1,060.00 a MX$37.00 o a MX$10,351.00). Ya existía antes de este arreglo y solo ocurre con «Activa».
- **Antes de poner «Activa»:** si al recibir llega una versión mejor que la declarada y la tienda no le había puesto precio, se paga lo ofrecido por la declarada aunque hoy la recibida valga mucho menos (caso armado en pruebas: MX$46,350.00 contra MX$5.56). Nunca más de lo ya ofrecido, y el operador puede bajarlo a mano.
- **Antes de poner «Activa», en publicación aparte (31 de enero):** al cliente la tienda le ofrece lo correcto, pero tu panel todavía puede mostrar como activo un bounty en pausa y prellenar tu compra a mano con un precio de mercado sin comprobar (el campo se puede corregir antes de guardar). Visto en el código, sin ejecutar.
- AL ABRIR: qué puede hacer la mesa cuando recibe una carta cuyo bounty quedó en pausa (lo mide calidad en la segunda pasada).
- Anotado con fecha 31 de enero, sin bloquear: con «Activa», la vitrina «Top Bounties» tarda más en cargar (en la prueba, 104 milésimas de segundo contra 41); dos ajustes de un mismo renglón hechos a la vez por el personal pueden pisarse (ya existía); una limpieza de código de pruebas.
- Visto en el código, sin ejecutar, y en cualquier modo: el candado de «Precios por revisar» solo detiene la cotización; la solicitud, la vitrina y los botones de versión no lo consultan. Va en publicación aparte, con fecha 15 de enero.
- No medido: tu tienda; cuántas cartas quedarían con el bounty en pausa.

## Preguntas para ti (no frenan; rige lo que está entre paréntesis)

1. Cuando la tienda no puede comprobar precios, si una carta tiene tu precio de compra a mano y además bounty, ¿se ofrece tu precio a mano? (Sí. En la prueba: MX$550.00 a mano contra MX$146.47; nunca pasa de la cifra que tú escribiste.)
2. Si el precio de mercado de una carta no tiene respaldo, ¿su bounty se pausa hasta que haya señal? (Sí; vuelve solo. Tu decisión anterior, «si el bounty ofrece más que el mercado se paga el mercado», sigue igual con el modo apagado o en «Vigilando». Las otras opciones serían pagar el bounty completo o pagar el precio de mercado sin respaldo.)

## Orden

AL ABRIR: confirmar el orden y los números. Hoy: #214, #215, los dos arreglos de dinero de la mesa (ajustes y baja aceptada, independientes de este), este cuarto arreglo, el quinto (aviso en el panel) y el sexto (precio de venta). Trae dentro la #215 (tercer arreglo): si se publica antes, aquí solo queda lo propio.

## Revisiones

- **Servidor (backend):** AL ABRIR.
- **Seguridad (seguridad-lead):** AL ABRIR (primera pasada: aprobado con observaciones; la corrección del bounty sin respaldo se construyó después y se volvió a medir).
- **Calidad (qa):** AL ABRIR.
- **Revisiones automáticas:** AL ABRIR (las de la cabeza de la PR).

🤖 Generated with [Claude Code](https://claude.com/claude-code)

https://claude.ai/code/session_01S6V7FxVDCBhLduwdp4Jv4R
