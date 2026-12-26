<!-- BORRADOR. No abrir la PR sin sustituir cada «AL ABRIR» por lo medido. Construido en servidor y pantalla (contrato `docs/API_CONTRACT_CONSOLAS_ANCLA.md`, 134 líneas en `271eab82`); falta el criterio 20 (alta por foto con patrón: primero se MIDE), unir la mesa, el censo y las revisiones de calidad y seguridad. Los textos de Bounties citados abajo los vi en capturas de la tienda simulada (26-12); los demás NO se citan hasta que calidad los mida. Título previsto: «Paneles que dicen lo que la tienda paga». -->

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

- **Bounties:** el de una carta sin precio comprobado se ve «EN PAUSA», no como activo ni como rebasado. En la pantalla de Bounties la fila conserva bajo «PAGAMOS» el precio que le pusiste y debajo dice «El bounty no paga · sin precio comprobado». El encabezado del grupo los cuenta («ATENCIÓN · REBASADOS … · SIN PRECIO … · EN PAUSA …») y explica: «Están encendidos y no pagan premium. Los que están en pausa vuelven solos; rebasados y sin precio piden una decisión.» No tienes que hacer nada con los pausados: vuelven a pagar cuando la carta tenga precio comprobado.
- **«Comprar» y «Alta por lote»:** el costo que se propone sale del precio comprobado. Si no lo hay, sale tu precio a mano con una nota; y si tampoco, el campo queda vacío con una frase que lo explica, y no deja guardar sin que escribas lo que pagaste.
- **Alta por foto:** con tu cuenta y sin precio comprobado, te pide teclear el costo. Con cuenta de operador y sin precio comprobado, no deja subir ese envío y manda a darlo de alta por «Alta por lote».
- **Cartas en español:** primero se topa con el precio comprobado y después se aplica el porcentaje de español (antes, en una carta en español se podía anotar de más).
- **Tu precio a mano:** ya no se pierde en «Comprar» cuando la carta no tiene precio de mercado.
- AL ABRIR (solo si el servidor lo confirma al medirlo; si no, quitar este punto): **alta por foto de una carta con patrón** (Poké Ball, Master Ball y parecidas): el costo que se anota solo sale del precio de ESE patrón y no del de la reverse normal. Esto cambia también con «Precios con evidencia» apagada. Las cartas con patrón que ya diste de alta por foto conservan el costo que se les anotó: no se corrigen solas.
- AL ABRIR: confirmar cada punto, y citar cada texto, con lo que mida calidad en pantalla.

## Qué no cambia

Lo que la tienda cotiza, ofrece y paga a un vendedor, y los precios de venta. Con «Precios con evidencia» en «Apagada» o «Vigilando», todo se ve igual que hoy (AL ABRIR: salvo el alta por foto de cartas con patrón, si se confirma). Lo que ve una cuenta de operador en «Alta por lote» (no ve mercado ni sugerido). AL ABRIR (lo comparan calidad y seguridad contra lo anterior).

## Base de datos

AL ABRIR (se espera: sin cambios de estructura; el 26-12 medí que la carpeta de la base de datos de la rama era idéntica a la de lo publicado; volver a medirlo en la cabeza final).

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

- **Servidor (backend):** dicho por él: los criterios de servidor en verde (17 de 17 pruebas), con su prueba que falla al quitar el arreglo en los criterios 1 a 5, 7 a 13 y 15; 4032 de 4032 unitarias; el binder con 200 cartas responde en 114 ms (percentil 95); en integración, 2 pruebas rojas que no son de este cambio (también fallan sin él). Medido por mí: 0 comprobaciones quitadas y 96 añadidas; el código leído entero. AL ABRIR: el criterio 20.
- **Pantalla (frontend):** dicho por ellos, con la tienda simulada (español e inglés, celular y escritorio): los criterios de pantalla en navegador (6: 4 de 4; 14: 8 de 8; 16: 4 de 4; 17 a 19: 4 de 4); pruebas de las carpetas tocadas en verde (binder 223, inventario 689, Bounties 128 y después 313 con textos, foto 45, mesa 450). Medido por mí: no se quitó ninguna comprobación salvo las dos que el contrato pedía cambiar; vi las capturas de Bounties en pausa. No lo midieron ellos: contra el servidor real (lo hace calidad), lector de pantalla, Safari y Firefox.
- **Calidad (qa):** AL ABRIR.
- **Seguridad (seguridad-lead):** AL ABRIR.
- **Revisiones automáticas:** AL ABRIR (las de la cabeza de la PR).
