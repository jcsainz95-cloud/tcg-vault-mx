## De dónde sale esto

Son dos pedidos tuyos, por tu otro chat. Salen juntos porque el 27 de diciembre pediste juntar los arreglos chicos en una sola publicación («Sí, que los junten»).

1. **22 de diciembre: ampliar lo que tu asistente puede leer de la tienda.** Pediste, por prioridad, primero el inventario: «por carta y sellado, piezas disponibles y apartadas, costo por pieza, precio de venta, precio de mercado con fecha, días en stock e idioma; totales a costo y a venta, y piezas sin costo». Trae también el arreglo que pediste de «lo más vendido».
2. **26 de diciembre: lo más nuevo primero.** A la pregunta «¿Le pido a desarrollo que agregue lo más nuevo primero?» contestaste «Sí, pídeselo». Sirve para que marketing vea qué se acaba de subir al inventario y lo pueda anunciar.

Es la primera de seis consultas nuevas del conector; las otras cinco (ventas por carta, demanda, compras, alertas y embudo) vienen después.

## Lo que te toca a ti

1. Publicarla con tu botón.
2. Después, preguntarle a tu asistente por tu inventario (por ejemplo: «¿cuánto tengo en inventario a costo?», «¿qué cartas llevan más de 60 días sin venderse?» o «¿qué fue lo último que se subió al inventario?»). Si no ve la consulta nueva, desconecta y vuelve a conectar el conector de la tienda. No hace falta llave nueva.
3. Decidir si marketing usa este mismo acceso para sus publicaciones: quien lo use ve también tus costos, tus ventas y tus finanzas (ver «Límites conocidos»).

## Qué entra

### 1. Consulta «inventario» para tu asistente

- **Consulta nueva «inventario» para tu asistente.** Una fila por artículo idéntico (misma carta, acabado, condición o calificación, idioma y versión; o mismo producto sellado), con:
  - cuántas piezas hay disponibles, cuántas de esas están publicadas y cuántas apartadas por pedidos sin pagar;
  - costo: total con IVA, sin IVA, mínimo, máximo, promedio y cuántas piezas no tienen costo anotado;
  - precio de venta: el que el cliente ve y paga (mínimo y máximo), y a su lado el precio antes de IVA y comisión; cuántas piezas tienen el precio pendiente o frenado;
  - valor a mercado, con la fecha de la referencia;
  - días en inventario: fecha de alta de la pieza más vieja y de la más reciente de ese artículo.
- **Totales** de todo lo que cumple el filtro (no solo de la página): piezas, costo con y sin IVA, valor a precio de venta y valor a mercado, separados en disponible y apartado; y cuántas piezas no tienen costo, precio o mercado.
- **Filtros:** cartas o sellado; texto (nombre, set o número, sin distinguir mayúsculas ni acentos); solo lo que tiene piezas sin costo; lo que lleva N días o más; lo que tiene N piezas o menos. Orden: lo más viejo primero, lo que menos piezas tiene, lo de mayor costo, o por nombre.
- **Solo inventario de la tienda.** No cuenta las cartas de clientes guardadas en bóveda ni los accesorios. Lo agotado no aparece (para reponer vienen las consultas de ventas y de demanda).
- **Arreglo de «lo más vendido»:** al pedirle hasta 50 cartas devolvía 10. Ahora devuelve las que se piden (hasta 50). Tu panel y la consulta «ventas» siguen mostrando 10.
- **En tu panel**, «Acceso de lectura» pasa a decir que el asistente consulta «tus ventas, finanzas e inventario», y la lista de accesos distingue las consultas de «Inventario».
- Todo en centavos de peso. Cuando un dato no se sabe, la consulta lo dice; no inventa un cero.

### 2. «Lo más nuevo primero»

- **La consulta «inventario» gana un orden más: lo más nuevo primero.** Sale arriba el artículo cuya pieza más reciente se dio de alta al último.
- **Ordena por el momento exacto del alta, no solo por el día.** Si subes varias cartas la misma tarde, la última que subiste sale primero. Si dos artículos se dieron de alta en el mismo instante, el orden entre ellos es fijo y ninguno se repite ni se pierde al pasar de página.
- **Cuenta las reposiciones.** Si hoy repones un artículo que ya tenías desde hace meses, sube arriba.
- **La explicación que lee el asistente** le dice para qué sirve este orden y que, antes de anunciar un artículo, confirme que tenga piezas publicadas.

## Qué no cambia

- Precios, inventario, pedidos, tu panel y las llaves. Las cifras de «ventas» y «finanzas» que ya consulta tu asistente siguen iguales.
- El acceso: es el mismo conector y la misma llave. No se crea ningún tipo de acceso nuevo.
- No trae datos de clientes: ni nombres, correos, teléfonos, direcciones, pedidos, folios ni la ubicación de las piezas. Calidad lo comprobó con pedidos, compras de invitado y bóveda sembrados: 0 apariciones.
- El orden cuando no se pide ninguno: lo más viejo primero. La fecha de alta de cada artículo sale por día; la hora exacta solo se usa para ordenar.

## Base de datos

Sin cambios. No hay migración. La consulta solo lee; lo único que se escribe es lo de siempre al usar el acceso: la fecha de último uso de la llave y el renglón en la lista de accesos.

## Dinero

No mueve dinero ni cambia precios. Enseña costos: quien tenga el acceso los ve.

## Cómo se revierte

Con «Revert» en esta publicación en GitHub. Se deshacen las dos cosas juntas: la consulta «inventario» desaparece del conector (con su orden nuevo) y «lo más vendido» vuelve a devolver 10. No hay datos que deshacer.

## Qué revisar en la tienda después de publicar

1. Pregúntale a tu asistente: «¿cuántas piezas tengo en inventario y cuánto valen a costo y a mercado?». Deben ser las mismas piezas, el mismo costo y el mismo valor a mercado que enseña tu panel para el inventario de la tienda (en pruebas cuadró al centavo; con tu inventario real, no medido).
2. En tu panel, «Reportes» › «Junta de dirección» › «Ajustes de reportes» › «Acceso de lectura» (camino dicho por calidad, que lo recorrió en navegador): después de tu primera pregunta, la lista de accesos debe traer uno de «Inventario».
3. Pídele «las 50 cartas más vendidas del mes»: ya no debe cortarse en 10 (si en el mes se vendieron menos de 50 distintas, trae las que haya).
4. Pregúntale a tu asistente «¿qué fue lo último que se subió al inventario?»: lo primero de la lista debe ser lo último que diste de alta.

## Preguntas (rige la respuesta por defecto si no dices otra cosa)

1. ¿El mismo acceso ve el costo por carta? **Sí** (así lo pediste).
2. ¿El precio que enseña es el que paga el cliente, con el de antes de IVA y comisión al lado? **Sí.**
3. ¿Los días se cuentan desde el alta de la pieza, no desde que se publicó? **Sí, desde el alta.**
4. ¿Lo agotado aparece aquí? **No**; para eso son las consultas de ventas y de demanda.
5. Marketing entra con el mismo conector y la misma llave, que también enseña costos, ventas y finanzas: ¿está bien? **Sí, como pediste (sin crear otro acceso).**

## Límites conocidos

- **Marketing y los costos.** Pediste que marketing lea el inventario con este mismo acceso, sin crear otro. Se puede: no hace falta llave ni permiso nuevos. Pero el acceso es uno solo: quien lo use ve también costos, ventas y finanzas, y no hay forma de ocultarle una parte. Si no quieres que marketing vea costos, hay que decidirlo antes de dárselo; sería un cambio aparte.
- **No trae foto ni liga a la ficha** de cada carta.
- **Una consulta a la vez.** Para no estorbar a quien está comprando, el inventario se calcula de uno en uno: si llegan dos preguntas juntas, la segunda espera hasta 10 segundos y, si no le toca, contesta que se reintente en 5. El acceso tiene además un cupo de 120 consultas por hora, compartido entre todos los que lo usen.
- **Observaciones menores, con fecha 31 de marzo** (ninguna toca dinero ni al resto de la tienda): quien tenga el acceso puede volver lento al propio conector gastando su cupo (seguridad lo midió: la tienda no se ve afectada); dos productos distintos con exactamente el mismo nombre (por ejemplo, dos promos «Staff» de la misma carta) salen como dos filas iguales, con los totales correctos; y en celular la tabla de «Acceso de lectura» se sale del ancho de la pantalla (ya pasaba antes de este cambio).
- **No medido:** cuánto tarda con tu inventario real (en pruebas, con 5,000 piezas la primera respuesta tardó cerca de 1 segundo; con 46,540, unos 10); si tu asistente reintenta solo cuando la consulta le pide esperar; y si un asistente que ya estaba conectado necesita reconectarse para ver la consulta nueva.
- **«Nuevo» quiere decir dado de alta en el sistema, no publicado.** Un artículo recién subido que todavía no está publicado, o cuyas piezas ya están apartadas, también sale arriba. Por eso la consulta le pide al asistente confirmar que haya piezas publicadas antes de anunciarlo.
- **Una pieza que das por «encontrada» en un ajuste de inventario sale como recién subida,** aunque no sea una compra nueva: el sistema la registra como pieza nueva (medido por calidad en pruebas).
- **Una cancelación, un contracargo o un reembolso no sale como nuevo:** la pieza conserva su fecha de alta original (medido por calidad en pruebas, 3 de 3).
- **La fila no dice cuántas piezas son las nuevas.** Si repones una pieza de un artículo del que ya tenías cinco, sale arriba con seis disponibles.
- **Una pieza que se le repuso a un cliente de bóveda conserva su fecha** si después pasa a ser de la tienda: puede no salir arriba.
- **No hay filtro por fecha** («solo lo de esta semana»): se pide lo más nuevo primero y el asistente lee hasta donde necesite.
- **La hora exacta del alta se puede leer en el marcador de página.** La consulta solo enseña el día, pero quien tenga el acceso puede leer, en el marcador que usa para pedir la página siguiente, la hora exacta del alta de un artículo. Enseña a qué hora se capturó, no quién. Seguridad lo anotó como menor y el diseño lo acepta: quien tiene ese acceso ya ve el día, los costos y las finanzas. Si algún día se diera este orden a un acceso más limitado, antes se oculta.
- **Observación menor de seguridad, con fecha 31 de marzo:** falta una prueba automática propia de que la llave del otro tipo (alcance «marketing») no entra con este orden; hoy no entra (medido, 163 de 163 intentos rechazados). No confundir: la gente de marketing usará la misma llave que tu asistente, como pediste.

## Orden

Es la primera publicación «en paquete»: dos trabajos en una. No depende de ninguna otra. Las cinco consultas siguientes del conector se construyen encima de esta.

## Revisiones

### Inventario del conector

- **Calidad (qa), 22 de diciembre:** dicho por ella: aprobado, sin hallazgos nuevos. 169 de 169 comprobaciones desde fuera; recorrió todas las páginas por las dos vías del conector (8 de 8 recorridos, 417 filas) y los totales le dieron igual que contando directo en la base de pruebas. No midió: producción, el conector real de tu asistente ni lector de pantalla.
- **Seguridad y calidad de código (seguridad-lead), 22 de diciembre:** dicho por ella: seguridad aprobada (0 hallazgos críticos, altos o medios) y calidad aprobada con dos observaciones menores. El hallazgo medio de su primera pasada (muchas consultas a la vez llegaban a tumbar pedidos de clientes) quedó arreglado y medido: 244 de 244 pedidos ajenos respondieron bien, el más lento en 238 milisegundos. No midió: producción ni varias copias del servidor a la vez.

### «Lo más nuevo primero»

- **Calidad (qa), 26 de diciembre:** dicho por ella: aprobado, sin hallazgos nuevos; nada condiciona publicar. Los ocho criterios del diseño en verde contra un servidor real de pruebas. Un lote de 120 piezas dadas de alta de una vez quedó con 120 instantes distintos; forzando el mismo instante, cada fila salió una sola vez al pedir páginas de 1, 2, 7 y 100. Los cuatro órdenes de antes y la consulta sin orden responden igual que antes del cambio (85 de 85 comparaciones, por las dos vías del conector) y un cursor emitido antes del cambio sigue sirviendo (10 de 10). 40 de 40 entradas inválidas rechazadas, ninguna con error del servidor. Con 5,000 piezas la primera página tardó entre 1.3 y 1.4 segundos, igual que el orden de siempre. No midió: producción, el conector real de tu asistente, que una pieza reembolsada vuelva a la venta, ni la pieza repuesta a un cliente.
- **Seguridad y calidad de código (seguridad-lead), 26 de diciembre:** dicho por él: seguridad aprobada (0 hallazgos críticos, altos o medios) y calidad de código aprobada con dos observaciones menores; nada condiciona publicar. Sin llave, con una llave del otro tipo que ya existía (la de alcance «marketing», que no abre este conector), con sesión de cliente, de operador o de administrador, y con llave revocada o caducada: 163 de 163 intentos rechazados, 0 datos. Órdenes inventados y cursores ajenos o alterados: rechazados sin leer el inventario, ninguno con error del servidor. 60 consultas no escribieron nada más que lo de siempre (el renglón de acceso y el último uso de la llave). 40 consultas a la vez con 5,000 y con 20,000 piezas: nunca dos calculando a la vez, y los pedidos de clientes siguieron respondiendo (el más lento, 378 milisegundos). La primera página con 20,000 piezas tardó 4.2 segundos (el orden de siempre, 4.5). No midió: producción ni un asistente ya conectado.
- **Construcción:** leí el cambio completo. Son 7 líneas de servidor en dos archivos; las pruebas que ya existían solo cambiaron en lo que el diseño permitía (pasar de 4 a 5 órdenes y el número de versión del conector). Dicho por quien lo construyó: 56 de 56 pruebas chicas, 1,251 de 1,251 pruebas largas del conector y 8 de 8 fallos sembrados a propósito detectados.
- **Revisiones automáticas de su construcción:** en verde, 51 de 51 (medido el 26 de diciembre).

### El paquete

- **El código es el que revisaron:** medido el 27 de diciembre comparando archivos: entre lo que midieron las últimas revisiones de calidad y seguridad (26 de diciembre) y esta publicación no cambió ninguna línea de servidor, de pantalla ni de pruebas del paquete (0 archivos distintos).
- **Unión con lo publicado (27 de diciembre):** se unió todo lo publicado hasta «Binder en celular». Solo chocaron dos documentos internos (el tablero de estado y la bitácora de decisiones); ningún archivo de código. Sobre lo que hoy está publicado, esta publicación añade únicamente los 26 archivos del paquete, y la carpeta de la base de datos queda idéntica a la publicada.
- **Revisiones automáticas de esta publicación:** terminaron, 105 de 105 en verde y ninguna roja, sobre la versión que se publica (`5b99c214`); medido el 27 de diciembre a las 02:24 a. m. de CDMX. Sin conflicto con lo publicado.

🤖 Generated with [Claude Code](https://claude.com/claude-code)

https://claude.ai/code/session_01S6V7FxVDCBhLduwdp4Jv4R
