<!-- BORRADOR. No abrir la PR sin sustituir cada «AL ABRIR» por lo medido. Construido en servidor y pantalla (contrato `docs/API_CONTRACT_CONSOLAS_ANCLA.md`, 134 líneas en `271eab82`); el criterio 20 (alta por foto con patrón) ya se midió y se corrigió, y la mesa ya está unida (`10e95142`); seguridad y calidad ya aprobaron con observaciones (`2fd36f55`, `fca70b07`); la mesa FINAL (su cuarta vuelta, `aa45eee9`) ya está unida: `5c9e3bb9`, con sus revisiones automáticas en 51 de 51 (leídas el 26-12 a las 17:40 UTC). Las compuertas de este lote midieron `10e95142`; lo que entró después son las vueltas 3 y 4 de la mesa, aprobadas en su rama por calidad y seguridad, y caen en funciones distintas de las de este lote (medido por posiciones del diff: este lote toca el archivo de la compra en las líneas 36 a 5132 y una en 10792; la mesa, en 865, 8960 a 9511 y 11307 a 11344). El lote siguiente (§MESA-ALZA) se construye y se ataca sobre esta misma unión. El costo de patrones por foto sale ADEMÁS como arreglo aparte y anterior (rama `claude/foto-patron-costo`): al abrir, quitar de aquí lo que ya esté publicado y citar su PR. Los textos de Bounties citados abajo los vi en capturas de la tienda simulada (26-12); los demás NO se citan hasta que calidad los mida. Título previsto: «Paneles que dicen lo que la tienda paga». -->

## De dónde sale esto

No es un pedido tuyo. Al revisar el cuarto arreglo de «Precios con evidencia», el arquitecto y seguridad vieron que la compra a clientes ya no cotiza sin precio comprobado, pero tus paneles seguían haciendo cuentas con el precio de mercado sin comprobar. Este cambio los pone de acuerdo. Es una de las condiciones que te puse antes de pasar «Precios con evidencia» a «Activa».

## El problema

Solo pasa con «Precios con evidencia» en «Activa» y en cartas que no tienen precio comprobado:

1. **Bounties que se ven activos y no se pagan.** La tienda los tiene en pausa para el vendedor, pero el binder, la pantalla de Bounties y la mesa de decisión los enseñaban como activos.
2. **Costos sugeridos sobre un precio que puede estar mal.** «Comprar», «Alta por lote» y el alta por foto te proponían (o anotaban solos) un costo calculado sobre el mercado sin comprobar. El servidor no paga a nadie con ese número; el riesgo era que tú compraras a mano guiándote por él.

Y uno más que apareció al construir, y que pasa **también con la función apagada**:

3. **Cartas con patrón dadas de alta por foto (con cualquier cuenta).** Desde el 11 de diciembre, cuando se da de alta por foto una carta con patrón (Poké Ball, Master Ball y parecidas), el costo automático del 70 % se calculaba con el precio de la reverse normal y no con el de ese patrón. En las pruebas del servidor (dicho por él): patrón de MX$82.20 y reverse normal de MX$10.00 ⇒ se anotaban MX$7.00 en lugar de MX$57.54. Nadie cobra ni paga con ese número; lo que queda mal es el costo anotado de esa pieza. Con tu propia cuenta también pasaba (lo midió calidad): la pantalla enseñaba «Mercado: MX$82.20» y «COSTO DE COMPRA» 57.54, «Sugerido por la tienda; puedes cambiarlo.», pero si confirmabas sin tocar el costo se anotaban MX$7.00; y si lo tecleabas salía «El costo supera el precio de mercado.» y había que usar «Confirmar de todos modos». AL ABRIR: si el arreglo aparte de este punto ya se publicó, quitarlo de aquí y de «Qué entra», y citar su PR.

## Lo que te toca a ti

1. Publicar con tu botón.
2. Si quieres cambiar la respuesta a alguna de las dos preguntas del final, dímelo; si no contestas, rige lo que está entre paréntesis.
3. Decidir si revisas el costo de las cartas con patrón que entraron por foto desde el 11 de diciembre (punto 3 de «El problema»). No se corrigen solas y desde aquí no puedo ver cuáles ni cuántas son. Hoy no hay pantalla para corregir el costo de una pieza que ya lo tiene (lo midió calidad: «Piezas sin costo», en «Inventario (editar)», solo lista las que no tienen costo); lo preparo en un cambio aparte.

## Qué entra

- **Bounties:** el de una carta sin precio comprobado se ve «EN PAUSA», no como activo ni como rebasado. En la pantalla de Bounties la fila conserva bajo «PAGAMOS» el precio que le pusiste y debajo dice «El bounty no paga · sin precio comprobado». El encabezado del grupo los cuenta («ATENCIÓN · REBASADOS … · SIN PRECIO … · EN PAUSA …») y explica: «Están encendidos y no pagan premium. Los que están en pausa vuelven solos; rebasados y sin precio piden una decisión.» No tienes que hacer nada con los pausados: vuelven a pagar cuando la carta tenga precio comprobado.
- **«Comprar» y «Alta por lote»:** el costo que se propone sale del precio comprobado. Si no lo hay, sale tu precio a mano con una nota; y si tampoco, el campo queda vacío con una frase que lo explica, y no deja guardar sin que escribas lo que pagaste.
- **Alta por foto:** con tu cuenta y sin precio comprobado, te pide teclear el costo. Con cuenta de operador, la carta sin precio comprobado no se guarda y la pantalla dice «Sin precio comprobado: súbela con «Alta por lote» y escribe lo que pagaste.»; las demás cartas de la tanda sí se guardan (calidad: de 5, se guardaron 4).
- **Cartas en español:** primero se topa con el precio comprobado y después se aplica el porcentaje de español (antes, en una carta en español se podía anotar de más).
- **Tu precio a mano:** ya no se pierde en «Comprar» cuando la carta no tiene precio de mercado.
- **Alta por foto de una carta con patrón:** el costo automático sale del precio de ESE patrón. Si ese patrón no tiene precio, con cuenta de operador ya no se puede subir por foto (antes se subía con el costo de la reverse normal). Esto cambia también con «Precios con evidencia» apagada. Las que ya entraron conservan el costo que se les anotó. Seguridad (dicho por ella): de todo lo que comparó contra lo anterior, esto es lo único que cambia con la función apagada; un patrón con código o acabado equivocado da error y no crea ninguna pieza. Calidad lo recorrió en navegador con la función apagada y activa (dicho por ella): antes se anotaban MX$7.00 y ahora MX$57.54 (MX$42.00 cuando el precio comprobado es menor); la reverse normal sigue igual.
- Calidad recorrió todo esto en navegador contra el servidor real (dicho por ella): unos 40 recorridos, en español e inglés, celular y escritorio, sin simulación.

## Qué no cambia

Lo que la tienda cotiza, ofrece y paga a un vendedor, y los precios de venta. Con «Precios con evidencia» en «Apagada» o «Vigilando», todo se ve igual que hoy salvo el alta por foto de cartas con patrón (ver «Qué entra»). Lo que ve una cuenta de operador en «Alta por lote» (no ve mercado ni sugerido). Seguridad lo comparó contra lo anterior (dicho por ella): 160 casos de compra en los tres modos, de la cotización al pago, y el pago es igual en 480 de 480. Calidad (dicho por ella): 0 diferencias antes y después con la función apagada o vigilando (binder, Bounties, versiones, lote y cotización).

## Base de datos

AL ABRIR (se espera: sin cambios de estructura; el 26-12 medí en `5c9e3bb9`, ya con la mesa final, que la carpeta de la base de datos de la rama es idéntica a la de lo publicado; volver a medirlo en la cabeza de la PR).

## Dinero

- Todo en centavos enteros. No cambia ningún pago a vendedores ni ningún precio de venta.
- Cambia qué costo se propone o se anota al dar de alta: nunca sale de un precio sin comprobar. En el alta por foto sigue tu regla del 9 de diciembre (70 % del mercado), ahora sobre el menor entre el mercado y el precio comprobado.
- El costo de las cartas con patrón por foto se anotaba de menos (punto 3 de «El problema»). Seguridad, leyendo el código (no lo ejecutó): un costo anotado de menos no hace pagar de más a nadie; lo que hace es proteger menos el precio mínimo por costo, es decir, esa pieza podría venderse por debajo de lo que de verdad costó. No medido: si tus reportes de ganancia usan ese costo.
- Seguridad lo atacó (dicho por ella): un bounty en pausa nunca paga más que el precio comprobado (7 de 7); el panel dice lo mismo que la cotización en 228 de 232 casos (los otros 4 son el bounty de una carta sin mercado, ya declarado); un envío por foto con una carta sin precio se rechaza entero y no crea piezas (0 de 30 a medias mandando varios a la vez); una cuenta de cliente o sin sesión no entra.

## Cómo se revierte

Revirtiendo esta publicación. Los costos que ya se hayan anotado se quedan como estén.

## Qué revisar en la tienda después de publicar

1. Con «Precios con evidencia» apagada o vigilando (el 23 de diciembre me dijiste que la apagaste), «Bounties», «Inventario (editar)» y «Alta y cotizador por foto» deben verse igual que antes.
2. AL ABRIR: el paso del alta por foto de una carta con patrón, según si su arreglo aparte ya se publicó.
3. Lo demás solo se nota con la función en «Activa»: no hace falta que la enciendas para revisar.

## Límites conocidos

- **Alta por foto con cuenta de operador:** una carta sin precio comprobado no se guarda por foto; hay que darla de alta por «Alta por lote». Cuántas cartas de tu catálogo están hoy sin precio comprobado no se puede medir desde aquí (nadie tiene lectura de la base de datos de la tienda).
- **La «aportación»** sigue anotando el porcentaje del mercado sin comprobar. Queda anotado como pendiente aparte.
- **La reposición en bóveda** sigue anotando el 70 % del mercado (es la pregunta 2).
- **La pantalla «Proveedores» (compra a tiendas aliadas) no entra en este cambio** (lo encontró seguridad al revisarlo): con «Precios con evidencia» en «Activa» sigue proponiendo precio y midiendo su tope contra el mercado sin comprobar. En su prueba propone MX$519.00 por una carta cuyo precio comprobado es MX$148.32. Con la función apagada o vigilando funciona como siempre. Va en un cambio aparte y lo sumé a las condiciones antes de «Activa».
- **Versiones de liga que heredan precio** (observación menor; ya era así): los paneles sugieren un costo sobre la carta normal, pero la compra a clientes contesta «sin precio». Y en cartas en español el panel puede decir unos pesos menos que la cotización (en su prueba, MX$45.84 contra MX$51.25). Anotado con fecha 31 de enero.
- **Alta manual con cuenta de operador:** puede teclear cualquier costo (es la pregunta 1).
- Una regla interna (cómo se busca el precio comprobado de una carta) está armada en dos sitios; hoy coinciden. Anotado con fecha 31 de enero.
- **Cartas en español** (lo anotó calidad; ya era así y pasa también con la función apagada): el panel de compra dice menos de lo que paga la cotización (en su prueba, MX$130.07 contra MX$143.03) y, si la carta tiene precio a mano, el panel sale vacío aunque la cotización sí paga. En inglés sí coinciden. Va en un cambio aparte, con fecha 31 de enero.
- **Observaciones menores de calidad** (con fecha 31 de enero): en la foto, la pantalla enseña el mercado y el costo sin decir cuál es el precio comprobado; en Bounties, un bounty en pausa con precio a mano no enseña ese precio, que sí se paga; en celular, la mesa de decisión se sale de la pantalla (ya pasaba).

## Preguntas para ti (no frenan; rige lo que está entre paréntesis)

1. ¿Impedir que se anote una compra por más de lo que la tienda pagaría hoy? (No)
2. Al crear una pieza nueva para reponer a un cliente, el costo se anota solo al 70 % del mercado (tu regla), aunque ese precio no esté comprobado. ¿Toparlo también con el precio comprobado? (No: nadie paga con esa cifra)

## Orden

Es el turno 8. Va después de la mesa de compra (AL ABRIR: los números de las anteriores).

## Revisiones

- **Servidor (backend):** dicho por él: los criterios de servidor en verde (17 de 17 pruebas), con su prueba que falla al quitar el arreglo en los criterios 1 a 5, 7 a 13 y 15; 4032 de 4032 unitarias; el binder con 200 cartas responde en 114 ms (percentil 95); en integración, 2 pruebas rojas que no son de este cambio (también fallan sin él). Medido por mí: 0 comprobaciones quitadas y más de 100 añadidas; el código leído entero. Lo del patrón por foto (dicho por él): lo reprodujo antes de tocar nada (MX$7.00 en los tres modos) y después del arreglo sale MX$57.54 (o MX$42.00 cuando el precio comprobado es menor); 18 de 18 pruebas del lote, 42 de 42 del alta por foto, 12106 de 12106 unitarias. El arreglo son siete líneas.
- **Pantalla (frontend):** dicho por ellos, con la tienda simulada (español e inglés, celular y escritorio): los criterios de pantalla en navegador (6: 4 de 4; 14: 8 de 8; 16: 4 de 4; 17 a 19: 4 de 4); pruebas de las carpetas tocadas en verde (binder 223, inventario 689, Bounties 128 y después 313 con textos, foto 45, mesa 450). Medido por mí: no se quitó ninguna comprobación salvo las dos que el contrato pedía cambiar; vi las capturas de Bounties en pausa. No lo midieron ellos: contra el servidor real (lo hace calidad), lector de pantalla, Safari y Firefox.
- **Calidad (qa):** dicho por ella: aprobado con observaciones; «nada condiciona publicar». En navegador contra el servidor real, sin simulación; 236 de 236 pruebas de integración del lote, 2823 de 2823 unitarias relacionadas y 1815 de 1815 de pantalla; 4 de 4 pruebas fallan cuando se quita su arreglo. No midió: lector de pantalla, contraste, Safari y Firefox, ni un teléfono real.
- **Seguridad (seguridad-lead):** dicho por ella: aprobado con observaciones; «nada condiciona publicar». Además de lo de «Dinero»: 236 de 236 pruebas en 11 suites; 8 de 8 pruebas fallan cuando se quita su arreglo; la consulta de 200 cartas hace 26 lecturas y responde en 114 ms (percentil 95). No midió: navegador, pruebas de pantalla, revisiones automáticas ni la tienda real. Después de su revisión se unió la versión final de la mesa de compra (revisada aparte por calidad y seguridad): el archivo de la compra se unió solo y los cambios de cada lote caen en funciones distintas (leído por mí; no hubo una revisión de ataque sobre la unión, la cubren las revisiones automáticas). AL ABRIR: lo que digan sobre esta base las compuertas del turno 9, que se construye encima.
- **Revisiones automáticas:** las de la unión con la mesa final (`5c9e3bb9`), 51 de 51 en verde (medido por mí el 26-12 a las 17:40 UTC). AL ABRIR: las de la cabeza de la PR.
