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
2. Un operador puede poner el precio de venta de una pieza en el momento de publicarla (ya era así antes de esta publicación). ¿Quieres que siga igual? **Sí, como hoy.**

## Límites conocidos

- **No sé por qué la viste plegada.** Leyendo el código, a una cuenta de dueño la sección ya se le abría sola en cualquier tamaño de pantalla, y la tienda vuelve a preguntar quién eres cada vez que carga el panel. Lo que queda es que en ese aparato entres con otra cuenta, o que la hayas plegado. No lo puedo ver desde aquí: con esta publicación la pantalla misma te lo dirá.
- **Con una carta sin piezas, «Alta rápida» se abre sola arriba de «Precios»** y trae su propio «Comprar». «Precios» queda debajo. No se cambió en esta publicación: AL ABRIR (lo que diga calidad).
- **No medido:** Safari de iPhone o iPad (las pruebas corren en otro navegador), ni lectores de pantalla.

## Orden

Va justo después de «Alta por lote» (la publicación anterior). Después siguen el inventario del conector y «lo más nuevo primero».

## Revisiones

- **Calidad (qa):** AL ABRIR.
- **Seguridad y calidad de código (seguridad-lead):** AL ABRIR.
- **Construcción:** leí el cambio completo. Son 21 líneas de pantalla en un archivo, un texto nuevo por idioma y el resto son pruebas. Dicho por quien lo construyó: 1,534 de 1,534 pruebas chicas de esas pantallas, 9 de 9 fallos sembrados a propósito detectados y 4 de 4 pruebas de navegador, cada una a tres anchos (teléfono, pantalla ancha y computadora), con cuenta de dueño y de operador, en español y en inglés.
- **Unión con lo publicado:** AL ABRIR.
- **Revisiones automáticas de la construcción:** AL ABRIR.

🤖 Generated with [Claude Code](https://claude.com/claude-code)

https://claude.ai/code/session_01S6V7FxVDCBhLduwdp4Jv4R
