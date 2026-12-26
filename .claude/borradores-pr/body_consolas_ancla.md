<!-- BORRADOR. No abrir la PR sin sustituir cada «AL ABRIR» por lo medido. Construido en servidor y pantalla (contrato `docs/API_CONTRACT_CONSOLAS_ANCLA.md`, 134 líneas en `271eab82`); el criterio 20 (alta por foto con patrón) ya se midió y se corrigió, y la mesa ya está unida (`10e95142`); faltan las revisiones de calidad y seguridad. Los textos de Bounties citados abajo los vi en capturas de la tienda simulada (26-12); los demás NO se citan hasta que calidad los mida. Título previsto: «Paneles que dicen lo que la tienda paga». -->

## De dónde sale esto

No es un pedido tuyo. Al revisar el cuarto arreglo de «Precios con evidencia», el arquitecto y seguridad vieron que la compra a clientes ya no cotiza sin precio comprobado, pero tus paneles seguían haciendo cuentas con el precio de mercado sin comprobar. Este cambio los pone de acuerdo. Es una de las condiciones que te puse antes de pasar «Precios con evidencia» a «Activa».

## El problema

Solo pasa con «Precios con evidencia» en «Activa» y en cartas que no tienen precio comprobado:

1. **Bounties que se ven activos y no se pagan.** La tienda los tiene en pausa para el vendedor, pero el binder, la pantalla de Bounties y la mesa de decisión los enseñaban como activos.
2. **Costos sugeridos sobre un precio que puede estar mal.** «Comprar», «Alta por lote» y el alta por foto te proponían (o anotaban solos) un costo calculado sobre el mercado sin comprobar. El servidor no paga a nadie con ese número; el riesgo era que tú compraras a mano guiándote por él.

Y uno más que apareció al construir, y que pasa **también con la función apagada**:

3. **Cartas con patrón dadas de alta por foto con cuenta de operador.** Desde el 11 de diciembre, cuando se da de alta por foto una carta con patrón (Poké Ball, Master Ball y parecidas), el costo automático del 70 % se calculaba con el precio de la reverse normal y no con el de ese patrón. En las pruebas del servidor (dicho por él): patrón de MX$82.20 y reverse normal de MX$10.00 ⇒ se anotaban MX$7.00 en lugar de MX$57.54. Nadie cobra ni paga con ese número; lo que queda mal es el costo anotado de esa pieza. AL ABRIR: qué pasaba con tu propia cuenta (lo mide calidad).

## Lo que te toca a ti

1. Publicar con tu botón.
2. Si quieres cambiar la respuesta a alguna de las dos preguntas del final, dímelo; si no contestas, rige lo que está entre paréntesis.
3. Decidir si revisas el costo de las cartas con patrón que entraron por foto desde el 11 de diciembre (punto 3 de «El problema»). No se corrigen solas y desde aquí no puedo ver cuáles ni cuántas son. AL ABRIR: en qué pantalla se corrige el costo de una pieza (lo mide calidad).

## Qué entra

- **Bounties:** el de una carta sin precio comprobado se ve «EN PAUSA», no como activo ni como rebasado. En la pantalla de Bounties la fila conserva bajo «PAGAMOS» el precio que le pusiste y debajo dice «El bounty no paga · sin precio comprobado». El encabezado del grupo los cuenta («ATENCIÓN · REBASADOS … · SIN PRECIO … · EN PAUSA …») y explica: «Están encendidos y no pagan premium. Los que están en pausa vuelven solos; rebasados y sin precio piden una decisión.» No tienes que hacer nada con los pausados: vuelven a pagar cuando la carta tenga precio comprobado.
- **«Comprar» y «Alta por lote»:** el costo que se propone sale del precio comprobado. Si no lo hay, sale tu precio a mano con una nota; y si tampoco, el campo queda vacío con una frase que lo explica, y no deja guardar sin que escribas lo que pagaste.
- **Alta por foto:** con tu cuenta y sin precio comprobado, te pide teclear el costo. Con cuenta de operador y sin precio comprobado, no deja subir ese envío y manda a darlo de alta por «Alta por lote».
- **Cartas en español:** primero se topa con el precio comprobado y después se aplica el porcentaje de español (antes, en una carta en español se podía anotar de más).
- **Tu precio a mano:** ya no se pierde en «Comprar» cuando la carta no tiene precio de mercado.
- **Alta por foto de una carta con patrón:** el costo automático sale del precio de ESE patrón. Si ese patrón no tiene precio, con cuenta de operador ya no se puede subir por foto (antes se subía con el costo de la reverse normal). Esto cambia también con «Precios con evidencia» apagada. Las que ya entraron conservan el costo que se les anotó. AL ABRIR: confirmarlo con lo que midan calidad y seguridad.
- AL ABRIR: confirmar cada punto, y citar cada texto, con lo que mida calidad en pantalla.

## Qué no cambia

Lo que la tienda cotiza, ofrece y paga a un vendedor, y los precios de venta. Con «Precios con evidencia» en «Apagada» o «Vigilando», todo se ve igual que hoy salvo el alta por foto de cartas con patrón (ver «Qué entra»). Lo que ve una cuenta de operador en «Alta por lote» (no ve mercado ni sugerido). AL ABRIR (lo comparan calidad y seguridad contra lo anterior).

## Base de datos

AL ABRIR (se espera: sin cambios de estructura; el 26-12 medí que la carpeta de la base de datos de la rama era idéntica a la de lo publicado; volver a medirlo en la cabeza final).

## Dinero

- Todo en centavos enteros. No cambia ningún pago a vendedores ni ningún precio de venta.
- Cambia qué costo se propone o se anota al dar de alta: nunca sale de un precio sin comprobar. En el alta por foto sigue tu regla del 9 de diciembre (70 % del mercado), ahora sobre el menor entre el mercado y el precio comprobado.
- El costo de las cartas con patrón por foto se anotaba de menos (punto 3 de «El problema»). AL ABRIR: lo que diga seguridad sobre si un costo anotado de menos mueve algún dinero después (reportes de margen, precio mínimo por costo).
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

- **Servidor (backend):** dicho por él: los criterios de servidor en verde (17 de 17 pruebas), con su prueba que falla al quitar el arreglo en los criterios 1 a 5, 7 a 13 y 15; 4032 de 4032 unitarias; el binder con 200 cartas responde en 114 ms (percentil 95); en integración, 2 pruebas rojas que no son de este cambio (también fallan sin él). Medido por mí: 0 comprobaciones quitadas y más de 100 añadidas; el código leído entero. Lo del patrón por foto (dicho por él): lo reprodujo antes de tocar nada (MX$7.00 en los tres modos) y después del arreglo sale MX$57.54 (o MX$42.00 cuando el precio comprobado es menor); 18 de 18 pruebas del lote, 42 de 42 del alta por foto, 12106 de 12106 unitarias. El arreglo son siete líneas.
- **Pantalla (frontend):** dicho por ellos, con la tienda simulada (español e inglés, celular y escritorio): los criterios de pantalla en navegador (6: 4 de 4; 14: 8 de 8; 16: 4 de 4; 17 a 19: 4 de 4); pruebas de las carpetas tocadas en verde (binder 223, inventario 689, Bounties 128 y después 313 con textos, foto 45, mesa 450). Medido por mí: no se quitó ninguna comprobación salvo las dos que el contrato pedía cambiar; vi las capturas de Bounties en pausa. No lo midieron ellos: contra el servidor real (lo hace calidad), lector de pantalla, Safari y Firefox.
- **Calidad (qa):** AL ABRIR.
- **Seguridad (seguridad-lead):** AL ABRIR.
- **Revisiones automáticas:** AL ABRIR (las de la cabeza de la PR).
