## De dónde sale esto

Es tu mensaje del 26 de diciembre por la noche, con dos capturas: «No sale en el binder de inventario en móvil el apartado de comprar y poner en bounty».

En tus capturas, en el panel de una carta, la sección «Precios» salía plegada: solo un título y un «MOSTRAR» gris y chico pegado al borde derecho. Ahí dentro están el precio de compra, el de venta y «Marcar como bounty». No se reconocía como algo que se abre.

## Lo que te toca a ti

1. Publicarla con tu botón.
2. Abrir, en la misma pantalla donde lo viste, el panel de una carta en «Inventario (editar)» → «Master Set» y revisar «Precios» (los pasos están abajo, en «Qué revisar»).

## Qué entra

- **«Precios» ahora se ve como algo que se abre.** Todo el renglón es un botón con borde y flecha, y se puede tocar en cualquier parte del renglón.
- **Si entras con una cuenta que no es la del dueño, la pantalla te lo dice.** Al abrir «Precios» sale la línea: «Los precios de compra y de venta de la variante, y su bounty, solo se cambian con la cuenta del dueño.» Antes solo veías los precios sin los cuadros para escribir, sin explicación.
- **A la cuenta del dueño «Precios» se le abre sola,** también si la tienda tarda un momento en reconocer la cuenta. Si la pliegas o la abres a mano, tu toque manda.

## Qué no cambia

- **Quién puede cambiar precios.** Los precios de compra y de venta de la carta y los bounties siguen siendo solo de la cuenta del dueño. Esta publicación no toca el servidor.
- **El operador sigue pudiendo poner el precio de una pieza al publicarla.** Ya era así antes; no se movió.
- El sellado sigue sin sección «Precios»; las gradeadas, igual que antes.
- Ningún precio, ninguna carta y ninguna pieza cambian.

## Base de datos

Sin cambios. No hay migración.

## Dinero

No mueve dinero ni cambia precios.

## Cómo se revierte

Con «Revert» en esta publicación en GitHub: el renglón «Precios» vuelve a verse como antes y la línea para otras cuentas desaparece. No hay datos que deshacer.

## Qué revisar en la tienda después de publicar

1. En la pantalla donde lo viste, abre el panel de una carta suelta en «Inventario (editar)» → «Master Set». «Precios» debe verse como un renglón con borde y flecha.
2. Si entras con tu cuenta de dueño, debe estar abierta, con «Compra», «Venta» y «Marcar como bounty».
3. Si te sale plegada y al abrirla ves la línea que dice que eso solo se cambia con la cuenta del dueño, en ese aparato estás entrando con otra cuenta: cierra sesión y entra con la tuya.

## Preguntas (rige la respuesta por defecto si no dices otra cosa)

1. ¿Está bien que a quien no entra como dueño le salga esa línea en «Precios»? **Sí.**
2. Un operador puede poner el precio de venta de una pieza en el momento de publicarla, sin mínimo ni máximo (ya era así antes de esta publicación). ¿Quién debe poder: tú y el operador, o solo tú? **Como hoy (los dos), hasta que digas otra cosa.**

## Límites conocidos

- **No sé por qué la viste plegada.** Leyendo el código, a una cuenta de dueño la sección ya se le abría sola en cualquier tamaño de pantalla, y la tienda vuelve a preguntar quién eres cada vez que carga el panel. Lo que queda es que en ese aparato entres con otra cuenta, o que la hayas plegado. No lo puedo ver desde aquí: con esta publicación la pantalla misma te lo dirá.
- **Con una carta sin piezas, «Alta rápida» se abre sola arriba de «Precios»** y trae su propio «Comprar». «Precios» queda debajo: calidad midió que en teléfono hay que bajar un poco para verla (en tableta no, y con piezas tampoco). Ya era así; es una observación menor y no se cambió en esta publicación.
- **Si llegas a una carta con «Buscar por folio» (o con una liga a un folio), el panel no trae la sección «Precios»**, ni a ti ni al operador. Ya era así antes de este cambio; calidad lo encontró al revisarlo (6 de 6 intentos). Es de importancia media y queda anotado como arreglo aparte, con fecha 15 de enero.
- **La línea nueva habla de los precios de la carta (los de arriba).** El operador sí puede cambiar el precio de venta de cada pieza, más abajo: calidad lo comprobó (lo cambió y la tienda lo mostró). Si quieres que la línea lo diga, o que el operador no pueda, dímelo en la pregunta 2.
- **El operador sigue viendo, bajo «Precios», la frase «Los cambios pisan lo que ve el cliente · queda en bitácora.»** aunque ahí no puede cambiar nada. Ya era así; observación menor.
- **Hallazgo de seguridad anterior a esta publicación (medio, con fecha 31 de enero):** una cuenta de operador puede publicar una pieza al precio que escriba, desde un centavo. Si la publica sola, la bitácora guarda el precio de antes, el nuevo y quién fue; si publica varias de golpe, la bitácora guarda solo el resumen del lote. Seguridad lo leyó en el código y calidad comprobó que el cambio de precio de una pieza sí pasa; no es de este cambio y no se tocó aquí. Va en trabajo aparte: primero tu respuesta a la pregunta 2.
- **No medido:** Safari de iPhone o iPad (las pruebas corren en otro navegador), ni lectores de pantalla.

## Orden

Va justo después de «Alta por lote» (la publicación anterior). Después siguen el inventario del conector y «lo más nuevo primero».

## Revisiones

- **Calidad (qa), 27 de diciembre:** dicho por ella: aprobado con observaciones; nada condiciona publicar. Lo midió con la tienda levantada de verdad (sin simulación), en teléfono, tableta y computadora, en español e inglés, con cuenta de dueño y de operador. Al dueño «Precios» le abre sola con «Compra», «Venta» y el bounty (12 de 12; tras recargar, 3 de 3). Al operador le sale plegada y, al abrirla, ve los precios sin poder cambiarlos, más la línea nueva (12 de 12); si intenta cambiar el precio o el bounty de la carta, el servidor lo rechaza. Teclado, foco y tamaño del renglón: 6 de 6. Sus cuatro observaciones están en «Límites conocidos». No midió: un teléfono real, Safari ni lector de pantalla.
- **Seguridad y calidad de código (seguridad-lead), 27 de diciembre:** dicho por ella: seguridad aprobada y calidad de código aprobada; nada condiciona publicar. El cambio no toca el servidor ni los permisos, y la consola de precios quedó idéntica a la publicada. La línea nueva dice la verdad: cambiar el precio o el bounty de la carta exige la cuenta del dueño. Las 11 pruebas chicas nuevas pasaron 3 de 3 veces y, contra la pantalla de antes, 8 de las 11 fallan (como debe ser). Dejó un hallazgo medio que ya existía antes (ver «Límites conocidos»). No midió: la tienda levantada, ni las revisiones automáticas.
- **Construcción:** leí el cambio completo. Son 21 líneas de pantalla en un archivo, un texto nuevo por idioma y el resto son pruebas. Dicho por quien lo construyó: 1,534 de 1,534 pruebas chicas de esas pantallas, 9 de 9 fallos sembrados a propósito detectados y 4 de 4 pruebas de navegador, cada una a tres anchos (teléfono, pantalla ancha y computadora), con cuenta de dueño y de operador, en español y en inglés.
- **Unión con lo publicado:** esta publicación ya trae junto todo lo que publicaste hasta «Alta por lote». Medido tras unir: encima de lo publicado solo se añaden los archivos de este cambio (7); la pantalla y sus pruebas quedaron idénticas a las que revisaron calidad y seguridad (3 de 3 archivos); los textos en español e inglés tienen las mismas claves; la base de datos queda igual a la publicada; y las revisiones de secretos, de tamaño de documentos y de pruebas que solo corren con simulación pasaron. Chocaron dos archivos de control interno (el tablero del equipo y la lista de pruebas que solo corren con simulación) y se resolvieron sin tocar la pantalla.
- **Revisiones automáticas:** las de la construcción, antes de unir, terminaron 52 de 52 en verde. Las de esta publicación ya unida corren al abrirla y se ven al pie de esta página.

🤖 Generated with [Claude Code](https://claude.com/claude-code)

https://claude.ai/code/session_01S6V7FxVDCBhLduwdp4Jv4R
