## De dónde sale esto

Es un pedido tuyo del 22 de diciembre, por tu otro chat: ampliar lo que tu asistente puede leer de la tienda. Pediste, por prioridad, primero el inventario: «por carta y sellado, piezas disponibles y apartadas, costo por pieza, precio de venta, precio de mercado con fecha, días en stock e idioma; totales a costo y a venta, y piezas sin costo». El 26 de diciembre pediste dejarlo listo para publicarse justo después de «Alta por lote».

Es la primera de seis consultas nuevas (después vienen ventas por carta, demanda, compras, alertas y embudo, una por publicación). Trae también el arreglo que pediste de «lo más vendido».

## Lo que te toca a ti

1. Publicarla con tu botón.
2. Después, preguntarle a tu asistente por tu inventario (por ejemplo: «¿cuánto tengo en inventario a costo?» o «¿qué cartas llevan más de 60 días sin venderse?»). Si no ve la consulta nueva, desconecta y vuelve a conectar el conector de la tienda. No hace falta llave nueva.
3. Decidir si marketing usa este mismo acceso para sus publicaciones: quien lo use ve también tus costos, tus ventas y tus finanzas (ver «Límites conocidos»).

## Qué entra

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

## Qué no cambia

- Precios, inventario, pedidos, tu panel y las llaves. Las cifras de «ventas» y «finanzas» que ya consulta tu asistente siguen iguales.
- El acceso: es el mismo conector y la misma llave. No se crea ningún tipo de acceso nuevo.
- No trae datos de clientes: ni nombres, correos, teléfonos, direcciones, pedidos, folios ni la ubicación de las piezas. Calidad lo comprobó con pedidos, compras de invitado y bóveda sembrados: 0 apariciones.

## Base de datos

Sin cambios. No hay migración. La consulta solo lee; lo único que se escribe es lo de siempre al usar el acceso: la fecha de último uso de la llave y el renglón en la lista de accesos.

## Dinero

No mueve dinero ni cambia precios. Enseña costos: quien tenga el acceso los ve.

## Cómo se revierte

Con «Revert» en esta publicación en GitHub. La consulta desaparece del conector y «lo más vendido» vuelve a devolver 10. No hay datos que deshacer.

## Qué revisar en la tienda después de publicar

1. Pregúntale a tu asistente: «¿cuántas piezas tengo en inventario y cuánto valen a costo y a mercado?». Deben ser las mismas piezas, el mismo costo y el mismo valor a mercado que enseña tu panel para el inventario de la tienda (en pruebas cuadró al centavo; con tu inventario real, no medido).
2. En tu panel, «Reportes» › «Junta de dirección» › «Ajustes de reportes» › «Acceso de lectura» (camino dicho por calidad, que lo recorrió en navegador): después de tu primera pregunta, la lista de accesos debe traer uno de «Inventario».
3. Pídele «las 50 cartas más vendidas del mes»: ya no debe cortarse en 10 (si en el mes se vendieron menos de 50 distintas, trae las que haya).

## Preguntas (rige la respuesta por defecto si no dices otra cosa)

1. ¿El mismo acceso ve el costo por carta? **Sí** (así lo pediste).
2. ¿El precio que enseña es el que paga el cliente, con el de antes de IVA y comisión al lado? **Sí.**
3. ¿Los días se cuentan desde el alta de la pieza, no desde que se publicó? **Sí, desde el alta.**
4. ¿Lo agotado aparece aquí? **No**; para eso son las consultas de ventas y de demanda.

## Límites conocidos

- **Marketing y los costos.** Pediste que marketing lea el inventario con este mismo acceso, sin crear otro. Se puede: no hace falta llave ni permiso nuevos. Pero el acceso es uno solo: quien lo use ve también costos, ventas y finanzas, y no hay forma de ocultarle una parte. Si no quieres que marketing vea costos, hay que decidirlo antes de dárselo; sería un cambio aparte.
- **Todavía no ordena por «lo más nuevo».** Cada artículo trae la fecha de su alta más reciente, pero en esta publicación no se puede ordenar de lo más nuevo a lo más viejo. Eso llega en la publicación siguiente («lo más nuevo primero», que pediste el 26 de diciembre). Un filtro por fecha («solo lo de esta semana») no está pedido ni construido.
- **No trae foto ni liga a la ficha** de cada carta.
- **Una consulta a la vez.** Para no estorbar a quien está comprando, el inventario se calcula de uno en uno: si llegan dos preguntas juntas, la segunda espera hasta 10 segundos y, si no le toca, contesta que se reintente en 5. El acceso tiene además un cupo de 120 consultas por hora, compartido entre todos los que lo usen.
- **Observaciones menores, con fecha 31 de marzo** (ninguna toca dinero ni al resto de la tienda): quien tenga el acceso puede volver lento al propio conector gastando su cupo (seguridad lo midió: la tienda no se ve afectada); dos productos distintos con exactamente el mismo nombre (por ejemplo, dos promos «Staff» de la misma carta) salen como dos filas iguales, con los totales correctos; y en celular la tabla de «Acceso de lectura» se sale del ancho de la pantalla (ya pasaba antes de este cambio).
- **No medido:** cuánto tarda con tu inventario real (en pruebas, con 5,000 piezas la primera respuesta tardó cerca de 1 segundo; con 46,540, unos 10); y si tu asistente reintenta solo cuando la consulta le pide esperar.

## Orden

Va justo después de «Alta por lote» (lo pediste el 26 de diciembre). No depende de ninguna otra publicación. Las cinco consultas siguientes del conector se construyen encima de esta.

## Revisiones

- **Calidad (qa), 22 de diciembre:** dicho por ella: aprobado, sin hallazgos nuevos. 169 de 169 comprobaciones desde fuera; recorrió todas las páginas por las dos vías del conector (8 de 8 recorridos, 417 filas) y los totales le dieron igual que contando directo en la base de pruebas. No midió: producción, el conector real de tu asistente ni lector de pantalla.
- **Seguridad y calidad de código (seguridad-lead), 22 de diciembre:** dicho por ella: seguridad aprobada (0 hallazgos críticos, altos o medios) y calidad aprobada con dos observaciones menores. El hallazgo medio de su primera pasada (muchas consultas a la vez llegaban a tumbar pedidos de clientes) quedó arreglado y medido: 244 de 244 pedidos ajenos respondieron bien, el más lento en 238 milisegundos. No midió: producción ni varias copias del servidor a la vez.
- **El código es el que revisaron:** entre lo que midieron y esta rama no cambió ninguna línea de servidor ni de pantalla (medido comparando los archivos).
- **Unión con lo publicado:** AL ABRIR (se une lo publicado hasta «Alta por lote»). En el ensayo del 26 de diciembre, sobre lo publicado ese día, solo chocó el tablero interno de estado y el código del lote quedó idéntico al aprobado (21 de 21 archivos).
- **Revisiones automáticas:** AL ABRIR.

🤖 Generated with [Claude Code](https://claude.com/claude-code)

https://claude.ai/code/session_01S6V7FxVDCBhLduwdp4Jv4R
