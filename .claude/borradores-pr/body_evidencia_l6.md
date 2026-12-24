## Qué entra

- **De dónde sale:** no es un pedido tuyo. Seguridad lo encontró el 23 de diciembre al revisar el cuarto arreglo de «Precios con evidencia» y lo puso como condición para poder usar el modo «Activa».
- **El sexto arreglo de «Precios con evidencia»: la información de una versión no mueve el precio de venta de otra.** Solo aplica con el modo en «Activa». Hoy la tienes apagada, así que al publicar no vas a notar ningún cambio.
- **Antes** (medido en pruebas, no en tu tienda): con el modo activo, la información de mercado de una versión promo podía mover el precio de VENTA de la carta normal de esa misma carta: de MX$1,060.00 a MX$37.00 (promo barata) o a MX$10,351.00 (promo cara).
- **Ahora:**
  - **El precio de venta de la carta normal solo usa la información de la carta normal.** La de sus versiones promo, de mazo o de liga ya no cuenta para ella.
  - **Con duda, no se toma el número de otra.** Si la carta normal tiene más de un producto con información del mismo acabado, la tienda no fija el precio con esa información: sigue su precio de mercado de siempre.
  - **La compra no cambia** (ver «Límites conocidos»).
- No cambia pantallas ni textos.
- También entran notas del proyecto (registro de decisiones, tablero de estado y documentos de diseño). No cambian nada en la tienda.

## Base de datos

Sin migración. No se escribe ni se corrige ningún dato al publicar.

## Dinero

Toca el precio de VENTA publicado de cartas sueltas, solo con «Activa». No cambia pedidos ya hechos ni lo que la tienda paga al comprar. Los precios ya publicados no se recalculan al instante: se reescriben solos en la corrida diaria de precios (hasta 24 horas). AL ABRIR: la cifra de calidad y la de seguridad (precio de la normal con una promo barata y con una cara, antes y después).

## Cómo se revierte

Con el botón «Revert» de esta PR. Vuelve lo de «Antes»; no hay datos que deshacer.

## Qué revisar en la tienda después de publicar

Nada distinto a la vista. AL ABRIR: decir si con esta quedan cumplidas las condiciones que seguridad puso para «Activa» (la #215, el cuarto arreglo y este) o si las revisiones del quinto y del sexto añadieron alguna. Encenderla sigue siendo decisión tuya.

## Límites conocidos

- **La compra sigue igual:** la información de una promo parecida todavía puede hacer que la tienda ofrezca de MENOS al comprar la carta normal. Nunca de más. Es la pregunta de abajo.
- **Versiones que no son la normal, al venderse:** este arreglo no quita a las cartas de liga, promo o mazo ninguna protección que tuvieran en la práctica al venderse. Promo y mazo no se venden sin tu precio a mano (como hoy); las de liga no reciben esa información de mercado; las de patrón (Poké Ball, Master Ball) siguen como antes y tienen un pendiente anotado con fecha 15 de enero.
- **Precios ya publicados:** tardan hasta 24 horas en reescribirse. Si el modo hubiera estado en «Activa», un precio ya movido por otra versión podría conservarse hasta que la información de esa carta se aclare; por eso conviene publicar esto antes de encender «Activa».
- **No es el arreglo del Mewtwo VSTAR** que viste el 22 de diciembre (tienda MX$2,062 contra mercado de unos MX$160). Por lo leído en el diseño, este defecto no parece ser su causa (sin confirmar). Su precio no se tocó y sigue pendiente de tu decisión.
- No medido: tu tienda; cuántas cartas tienen una versión promo con información capaz de mover a la normal.

## Pregunta para ti (no frena; rige lo que está entre paréntesis)

1. Al COMPRAR la carta normal, ¿se deja que la información de una promo parecida pueda bajar lo que la tienda ofrece? (Sí, como hoy: nunca sube un pago. Cambiarlo sería otro arreglo aparte.)

## Orden

AL ABRIR: confirmar el orden y los números. Hoy: #214, #215, los dos arreglos de dinero de la mesa (ajustes y baja aceptada), el cuarto arreglo, el quinto y este. Su rama nació encima del cuarto y del quinto: si se publican antes, aquí solo queda lo propio.

## Revisiones

- **Servidor (backend):** AL ABRIR (primera vuelta, dicho por él: reprodujo el defecto, 106000 a 3700 y a 1035100 centavos; 19 pruebas rojas de 28 antes del arreglo y 28 de 28 después; 11 de 11 mutaciones salen rojas).
- **Seguridad (seguridad-lead):** AL ABRIR.
- **Calidad (qa):** AL ABRIR.
- **Revisiones automáticas:** AL ABRIR (las de la cabeza de la PR).

🤖 Generated with [Claude Code](https://claude.com/claude-code)

https://claude.ai/code/session_01S6V7FxVDCBhLduwdp4Jv4R
