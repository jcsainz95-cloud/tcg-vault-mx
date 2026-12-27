<!-- BORRADOR. Título propuesto: «Card Show: las tres fechas de 2027 en la página y en la vista previa del enlace». Antes de abrir: resolver los AL ABRIR y comprobar cada texto entre «» contra la cabeza que se publica. -->

## De dónde sale esto

De tu pedido del 27 de diciembre: «En la página, cambiar «Fechas: por anunciar» por las tres fechas de 2027: 17 y 18 de abril, 21 y 22 de agosto, 27 y 28 de noviembre», y «En la vista previa que sale al compartir el enlace, quitar «5 y 6 de diciembre de 2026» y «Entrada libre», y poner las tres fechas de 2027. […] No anunciar todavía precios ni venta de boletos».

Lo pediste para antes del anuncio en redes del lunes 28 de diciembre a las 8:30 AM.

## Lo que te toca a ti

1. **Publicar esta PR antes del lunes a las 8:30 AM.** Tarda unos minutos en verse en la tienda.
2. **Abrir `tcghunt.mx/card-show` en tu celular** y ver que diga las tres fechas.
3. **Antes del anuncio, mándate la liga a ti mismo por WhatsApp** y mira la vista previa. Si todavía sale la imagen vieja de diciembre, no es la tienda: es que WhatsApp guardó la vista de cuando esa liga ya se había compartido. Para el anuncio usa entonces esta liga, que es la misma página y obliga a pedir la vista de nuevo: `https://tcghunt.mx/card-show?v=2027`

## Qué entra

- **En la página del Card Show**, donde decía «Fechas: Por anunciar» ahora dice «Fechas 2027» con una fecha por renglón: 17 y 18 de abril, 21 y 22 de agosto, 27 y 28 de noviembre. El texto de arriba cambia a «Ya hay fechas para 2027. Deja tu correo y te avisamos antes que a nadie.»
- **Al dejar el correo**, la página contestaba «Listo. Te avisaremos al correo cuando se anuncie.», que ya no cuadraba con una página que enseña fechas. Ahora contesta «Listo. Te avisaremos al correo sobre el próximo Card Show.»
- **En la vista previa del enlace** (lo que sale al pegar la liga en WhatsApp, Facebook, Instagram o X): el título es «Card Show CDMX 2027» y la descripción trae las tres fechas. Ya no dice diciembre de 2026, ni «Entrada libre», ni la sede.
- **La imagen de la vista previa es nueva.** La anterior decía «5 y 6 de diciembre», «Entrada libre», «CDMX 2026» y traía una leyenda de trabajo que nunca debió verse. La nueva dice «Card Show CDMX 2027» y las tres fechas, con el logo de TCG HUNT.
- **Las fechas se quitan solas cuando pasan.** Al terminar el 18 de abril la página y la vista previa enseñan solo agosto y noviembre, y así hasta la última. Nadie tiene que acordarse de cambiarlo.

## Qué no entra

- **Ni precios ni venta de boletos**, como pediste. En ningún texto ni en la imagen aparecen las palabras boleto, entrada, pase, precio, preventa, gratis o comprar.
- El archivo de calendario viejo y el correo de bienvenida del registro anterior (el del código QR impreso para diciembre) todavía hablan de diciembre. La página nueva no lleva a ninguno de los dos, y el formulario «Avísame del próximo» no manda ese correo (el suyo dice «Recibimos tus datos» y no menciona fechas). Se corrigen aparte.
- Vender boletos en línea va en su propia publicación (la venta abre el 15 de enero).

## Qué no cambia

El formulario para dejar el correo, el resto de la tienda, tu panel y el servidor. No se toca dinero.

## Base de datos

Nada. No hay cambios en la base de datos ni en el servidor.

## Cómo se revierte

Deshaciendo esta publicación la página vuelve a «Por anunciar» y la vista previa vuelve a diciembre de 2026. No lo recomiendo: si algo de lo nuevo no te gusta, es más rápido corregirlo encima.

## Qué revisar en tu tienda

1. `tcghunt.mx/card-show` en el celular: las tres fechas, cada una en su renglón, sin que se corte ninguna.
2. La vista previa, mandándote la liga por WhatsApp (ver «Lo que te toca a ti», punto 3).
3. Que no aparezca ningún precio ni nada de boletos.

## Dos cosas que conviene que sepas

- **Si mueves o cancelas una de las tres fechas, dilo.** Están escritas en la página, no salen de tu panel, así que cambiarlas es un arreglo chico de desarrollo.
- **Cuando anuncies una edición en tu panel del Card Show, la página cambia sola**: deja de enseñar este aviso y enseña la edición con su precio, o «La venta abre pronto». Mientras no quieras que se vea ningún precio, no la anuncies todavía en el panel.

## Pregunta (si no contestas, se queda como está)

- La imagen nueva lleva solo el logo de TCG HUNT; la anterior decía «TCG HUNT x JAKOMI». Hoy tu panel tiene apagada la marca compartida, por eso salió así. ¿Quieres que la imagen lleve también a Jakomi? Por defecto: no.

## Límites conocidos

- Las aplicaciones guardan la vista previa de una liga que ya se compartió y no se puede saber desde aquí cuánto tardan en refrescarla. Por eso la liga con `?v=2027` para el anuncio.
- AL ABRIR: hallazgos bajos de las revisiones, si los hay.

## Revisiones

- AL ABRIR: revisión automática (cuántas en verde sobre la cabeza que se publica).
- AL ABRIR: veredicto de calidad y veredicto de seguridad, con lo que midió cada una.
- AL ABRIR: qué se unió de lo ya publicado (la PR 232) y que la unión no añade nada más.

🤖 Generated with [Claude Code](https://claude.com/claude-code)

https://claude.ai/code/session_01S6V7FxVDCBhLduwdp4Jv4R
