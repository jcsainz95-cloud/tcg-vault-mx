<!-- BORRADOR (esqueleto). No abrir la PR sin sustituir cada «AL ABRIR» por lo medido. Lo de «Qué entra» está escrito desde el DISEÑO (`docs/API_CONTRACT_CONSOLAS_ANCLA.md`, 102 líneas en `ab8375b7`): falta construirlo y medirlo. Los textos de pantalla NO se citan hasta verlos en pantalla. Título previsto: «Paneles que dicen lo que la tienda paga». -->

## De dónde sale esto

No es un pedido tuyo. Al revisar el cuarto arreglo de «Precios con evidencia», el arquitecto y seguridad vieron que la compra a clientes ya no cotiza sin precio comprobado, pero tus paneles seguían haciendo cuentas con el precio de mercado sin comprobar. Este cambio los pone de acuerdo. Es una de las condiciones que te puse antes de pasar «Precios con evidencia» a «Activa».

## El problema

Solo pasa con «Precios con evidencia» en «Activa» y en cartas que no tienen precio comprobado:

1. **Bounties que se ven activos y no se pagan.** La tienda los tiene en pausa para el vendedor, pero el binder, la pantalla de Bounties y la mesa de decisión los enseñaban como activos.
2. **Costos sugeridos sobre un precio que puede estar mal.** «Comprar», «Alta por lote» y el alta por foto te proponían (o anotaban solos) un costo calculado sobre el mercado sin comprobar. El servidor no paga a nadie con ese número; el riesgo era que tú compraras a mano guiándote por él.

## Lo que te toca a ti

1. Publicar con tu botón.
2. Si quieres cambiar la respuesta a alguna de las dos preguntas del final, dímelo; si no contestas, rige lo que está entre paréntesis.

## Qué entra

- **Bounties:** el de una carta sin precio comprobado se ve en pausa (con su propio grupo en la pantalla de Bounties), no como activo ni como rebasado.
- **«Comprar» y «Alta por lote»:** el costo que se propone sale del precio comprobado. Si no lo hay, sale tu precio a mano con una nota; y si tampoco, el campo queda vacío con una frase que lo explica, y no deja guardar sin que escribas lo que pagaste.
- **Alta por foto:** con tu cuenta y sin precio comprobado, te pide teclear el costo. Con cuenta de operador y sin precio comprobado, no deja subir ese envío y manda a darlo de alta por «Alta por lote».
- **Cartas en español:** primero se topa con el precio comprobado y después se aplica el porcentaje de español (antes, en una carta en español se podía anotar de más).
- **Tu precio a mano:** ya no se pierde en «Comprar» cuando la carta no tiene precio de mercado.
- AL ABRIR: confirmar cada punto, y citar cada texto, con lo que mida calidad en pantalla.

## Qué no cambia

Lo que la tienda cotiza, ofrece y paga a un vendedor, y los precios de venta. Con «Precios con evidencia» en «Apagada» o «Vigilando», todo se ve igual que hoy. Lo que ve una cuenta de operador en «Alta por lote» (no ve mercado ni sugerido). AL ABRIR (lo comparan calidad y seguridad contra lo anterior).

## Base de datos

AL ABRIR (se espera: sin cambios de estructura; medir que la carpeta de la base de datos de la rama es idéntica a la de lo publicado).

## Dinero

- Todo en centavos enteros. No cambia ningún pago a vendedores ni ningún precio de venta.
- Cambia qué costo se propone o se anota al dar de alta: nunca sale de un precio sin comprobar. En el alta por foto sigue tu regla del 9 de diciembre (70 % del mercado), ahora sobre el menor entre el mercado y el precio comprobado.
- AL ABRIR (lo ataca seguridad).

## Cómo se revierte

Revirtiendo esta publicación. Los costos que ya se hayan anotado se quedan como estén.

## Qué revisar en la tienda después de publicar

AL ABRIR (pasos con los nombres de pantalla que mida calidad; solo se nota con «Precios con evidencia» en «Activa»).

## Límites conocidos

- **Alta por foto con cuenta de operador:** si una carta del envío no tiene precio comprobado, se rechaza el envío entero y se da de alta por «Alta por lote». Cuántas cartas de tu catálogo están hoy sin precio comprobado no se puede medir desde aquí (nadie tiene lectura de la base de datos de la tienda).
- **La «aportación»** sigue anotando el porcentaje del mercado sin comprobar. Queda anotado como pendiente aparte.
- **La reposición en bóveda** sigue anotando el 70 % del mercado (es la pregunta 2).
- AL ABRIR: lo que anoten calidad y seguridad.

## Preguntas para ti (no frenan; rige lo que está entre paréntesis)

1. ¿Impedir que se anote una compra por más de lo que la tienda pagaría hoy? (No)
2. Al crear una pieza nueva para reponer a un cliente, el costo se anota solo al 70 % del mercado (tu regla), aunque ese precio no esté comprobado. ¿Toparlo también con el precio comprobado? (No: nadie paga con esa cifra)

## Orden

Es el turno 8. Va después de la mesa de compra (AL ABRIR: los números de las anteriores).

## Revisiones

- **Servidor (backend):** AL ABRIR.
- **Pantalla (frontend):** AL ABRIR.
- **Calidad (qa):** AL ABRIR.
- **Seguridad (seguridad-lead):** AL ABRIR.
- **Revisiones automáticas:** AL ABRIR (las de la cabeza de la PR).
