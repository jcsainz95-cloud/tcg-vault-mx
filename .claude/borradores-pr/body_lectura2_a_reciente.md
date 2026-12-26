## De dónde sale esto

Es un pedido tuyo del 26 de diciembre, por tu otro chat. A la pregunta «¿Le pido a desarrollo que agregue lo más nuevo primero?» contestaste «Sí, pídeselo». Sirve para que marketing vea qué se acaba de subir al inventario y lo pueda anunciar.

Se construye encima de la consulta «inventario» del conector (la publicación anterior).

## Lo que te toca a ti

1. Publicarla con tu botón.
2. Después, preguntarle a tu asistente: «¿qué fue lo último que se subió al inventario?». Si no reconoce el orden nuevo, desconecta y vuelve a conectar el conector de la tienda. No hace falta llave nueva.

## Qué entra

- **La consulta «inventario» gana un orden más: lo más nuevo primero.** Sale arriba el artículo cuya pieza más reciente se dio de alta al último.
- **Ordena por el momento exacto del alta, no solo por el día.** Si subes varias cartas la misma tarde, la última que subiste sale primero. Si dos artículos se dieron de alta en el mismo instante, el orden entre ellos es fijo y ninguno se repite ni se pierde al pasar de página.
- **Cuenta las reposiciones.** Si hoy repones un artículo que ya tenías desde hace meses, sube arriba.
- **La explicación que lee el asistente** le dice para qué sirve este orden y que, antes de anunciar un artículo, confirme que tenga piezas publicadas.

## Qué no cambia

- Lo que devuelve la consulta: las mismas columnas y las mismas cifras. La fecha de alta sigue saliendo por día; la hora solo se usa para ordenar.
- Los otros cuatro órdenes, y el orden cuando no se pide ninguno (lo más viejo primero).
- El acceso: mismo conector, misma llave y mismo cupo. No se crea ningún acceso nuevo.
- No trae datos de clientes.

## Base de datos

Sin cambios. No hay migración. La consulta solo lee.

## Dinero

No mueve dinero ni cambia precios.

## Cómo se revierte

Con «Revert» en esta publicación en GitHub: el orden nuevo desaparece y el resto de la consulta «inventario» sigue igual. No hay datos que deshacer.

## Qué revisar en la tienda después de publicar

1. Pregúntale a tu asistente «¿qué fue lo último que se subió al inventario?»: lo primero de la lista debe ser lo último que diste de alta.

## Preguntas (rige la respuesta por defecto si no dices otra cosa)

1. Marketing entra con el mismo conector y la misma llave, que también enseña costos, ventas y finanzas: ¿está bien? **Sí, como pediste (sin crear otro acceso).**

## Límites conocidos

- **«Nuevo» quiere decir dado de alta en el sistema, no publicado.** Un artículo recién subido que todavía no está publicado, o cuyas piezas ya están apartadas, también sale arriba. Por eso la consulta le pide al asistente confirmar que haya piezas publicadas antes de anunciarlo.
- **Una pieza que das por «encontrada» en un ajuste de inventario sale como recién subida,** aunque no sea una compra nueva: el sistema la registra como pieza nueva (medido por calidad en pruebas).
- **Una cancelación, un contracargo o un reembolso no sale como nuevo:** la pieza conserva su fecha de alta original (medido por calidad en pruebas, 3 de 3).
- **La fila no dice cuántas piezas son las nuevas.** Si repones una pieza de un artículo del que ya tenías cinco, sale arriba con seis disponibles.
- **Una pieza que se le repuso a un cliente de bóveda conserva su fecha** si después pasa a ser de la tienda: puede no salir arriba.
- **No hay filtro por fecha** («solo lo de esta semana»): se pide lo más nuevo primero y el asistente lee hasta donde necesite. No trae fotos ni ligas a la ficha.
- **Marketing y los costos:** el acceso es uno solo. Quien lo use ve también costos, ventas y finanzas; ocultarle una parte sería un cambio aparte.
- **La hora exacta del alta se puede leer en el marcador de página.** La consulta solo enseña el día, pero quien tenga el acceso puede leer, en el marcador que usa para pedir la página siguiente, la hora exacta del alta de un artículo. Enseña a qué hora se capturó, no quién. Seguridad lo anotó como menor y el diseño lo acepta: quien tiene ese acceso ya ve el día, los costos y las finanzas. Si algún día se diera este orden a un acceso más limitado, antes se oculta.
- **Observación menor de seguridad, con fecha 31 de marzo:** falta una prueba automática propia de que la llave del otro tipo (alcance «marketing») no entra con este orden; hoy no entra (medido, 163 de 163 intentos rechazados). No confundir: la gente de marketing usará la misma llave que tu asistente, como pediste.
- **No medido:** tu inventario real, ni si un asistente que ya estaba conectado necesita reconectarse para ver el orden nuevo.

## Orden

Va justo después del inventario del conector. Las cinco consultas siguientes del conector (ventas por carta, demanda, compras, alertas y embudo) se unen después.

## Revisiones

- **Calidad (qa), 26 de diciembre:** dicho por ella: aprobado, sin hallazgos nuevos; nada condiciona publicar. Los ocho criterios del diseño en verde contra un servidor real de pruebas. Un lote de 120 piezas dadas de alta de una vez quedó con 120 instantes distintos; forzando el mismo instante, cada fila salió una sola vez al pedir páginas de 1, 2, 7 y 100. Los cuatro órdenes de antes y la consulta sin orden responden igual que antes del cambio (85 de 85 comparaciones, por las dos vías del conector) y un cursor emitido antes del cambio sigue sirviendo (10 de 10). 40 de 40 entradas inválidas rechazadas, ninguna con error del servidor. Con 5,000 piezas la primera página tardó entre 1.3 y 1.4 segundos, igual que el orden de siempre. No midió: producción, el conector real de tu asistente, que una pieza reembolsada vuelva a la venta, ni la pieza repuesta a un cliente.
- **Seguridad y calidad de código (seguridad-lead), 26 de diciembre:** dicho por él: seguridad aprobada (0 hallazgos críticos, altos o medios) y calidad de código aprobada con dos observaciones menores; nada condiciona publicar. Sin llave, con una llave del otro tipo que ya existía (la de alcance «marketing», que no abre este conector), con sesión de cliente, de operador o de administrador, y con llave revocada o caducada: 163 de 163 intentos rechazados, 0 datos. Órdenes inventados y cursores ajenos o alterados: rechazados sin leer el inventario, ninguno con error del servidor. 60 consultas no escribieron nada más que lo de siempre (el renglón de acceso y el último uso de la llave). 40 consultas a la vez con 5,000 y con 20,000 piezas: nunca dos calculando a la vez, y los pedidos de clientes siguieron respondiendo (el más lento, 378 milisegundos). La primera página con 20,000 piezas tardó 4.2 segundos (el orden de siempre, 4.5). No midió: producción ni un asistente ya conectado.
- **Construcción:** leí el cambio completo. Son 7 líneas de servidor en dos archivos; las pruebas que ya existían solo cambiaron en lo que el diseño permitía (pasar de 4 a 5 órdenes y el número de versión del conector). Dicho por quien lo construyó: 56 de 56 pruebas chicas, 1,251 de 1,251 pruebas largas del conector y 8 de 8 fallos sembrados a propósito detectados.
- **Unión con lo publicado:** AL ABRIR.
- **Revisiones automáticas de la construcción:** en verde, 51 de 51 (medido el 26 de diciembre). Las de esta publicación: AL ABRIR.

🤖 Generated with [Claude Code](https://claude.com/claude-code)

https://claude.ai/code/session_01S6V7FxVDCBhLduwdp4Jv4R
