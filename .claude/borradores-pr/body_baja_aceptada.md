## Qué entra

- **De dónde sale:** no es un pedido tuyo. Seguridad lo encontró el 23 de diciembre al revisar el arreglo de los ajustes de precio (la publicación 216). Ya existía en la tienda; no lo introdujo ningún cambio reciente.
- **El problema** (medido en pruebas, y por pantalla sobre el mismo código que hoy tiene tu tienda): cuando el vendedor acepta una baja de precio, por ejemplo de MX$500.00 a MX$400.00, la carta queda aprobada en MX$400.00. Pero si después alguien volvía a aprobar esa carta, la tienda ponía otra vez los MX$500.00 y eso era lo que se depositaba. Pasaba por dos caminos: con la mesa sin recargar y el botón «Aprobar al pactado (retira la baja)», o rechazando la carta y aprobándola de nuevo.
- **Ahora:**
  - **Lo que el vendedor aceptó es lo que se paga.** Aprobar una carta con la baja ya aceptada deja siempre el precio aceptado, también si antes se rechazó o si lo recibido vale más.
  - **Si dos acciones se cruzan** (el vendedor acepta justo cuando el operador aprueba), gana la aceptación: el operador recibe un aviso y la carta queda en lo aceptado.
  - **Red de seguridad al pagar:** si una carta guardara de más, «Pagar por SPEI» la corrige en ese momento y paga lo aceptado. Solo si tu pantalla tenía a la vista una cifra vieja (página sin recargar) no paga nada y te pide confirmar la nueva.
  - **Lo que ves es lo que se paga:** tú transfieres en tu banco ANTES de pulsar «Confirmar pago de …». Por eso, si una carta todavía guardara de más, la mesa ya muestra el importe aceptado, y la cifra del botón es la que se registra a la primera. Medido por calidad en pantalla, 4 de 4 pagos a la primera: la carta decía «MX$400.00 · Precio pactado · Ofertado: MX$500.00 · Aprobada con la baja aceptada», «Total aprobado: MX$400.00», «SE DEPOSITA MX$220.00» y el botón «Confirmar pago de MX$220.00». La página del vendedor no cambia en esta publicación (mira «Límites conocidos»).
  - **El costo de inventario** de esa carta queda en lo aceptado, no en lo ofrecido.
  - **Rastro:** cada corrección queda anotada en Configuración, «Bitácora de auditoría». La pantalla enseña la fecha y el código de la anotación; los importes quedan guardados, pero «Ver detalle» todavía dice «Sin detalle» (se arregla aparte, 31 de enero).
- **Lo que deja de poderse:** después de que el vendedor aceptó una baja, la mesa ya no puede regresar al precio original (es la pregunta de abajo).
- No cambia textos ni botones; solo las cifras que la pantalla muestra en ese caso.
- También entran notas del proyecto (registro de decisiones, tablero de estado y documentos de diseño). No cambian nada en la tienda.

## Base de datos

**Esta publicación corrige datos al publicarse, una sola vez.** Busca las cartas de ventas sin pagar y sin cerrar que tengan la baja aceptada y guarden un importe MAYOR que el aceptado; las baja a lo aceptado y recalcula el total de esa venta.

- Solo baja importes; nunca sube ninguno.
- No toca ventas pagadas, cerradas, rechazadas, abandonadas ni vencidas.
- No manda correos (es una corrección directa en la base de datos).
- Deja una anotación en la bitácora por cada carta corregida (guarda el importe anterior y el nuevo; la pantalla aún no los enseña).
- Si no hay ninguna carta así, no cambia nada.
- Cuántas hay en tu tienda: NO MEDIDO (no tengo lectura de esos datos).
- Esta corrección lleva una fecha interna anterior a la del arreglo urgente de precios que ya publicaste (la 218), así que en tu tienda se aplicará después de aquella. Medido por quien la construyó, sobre una base que ya tenía la otra: se aplicó sola en 0.5 segundos, corrigió 3 de 3 y dejó intactas 8 de 8 que no debía tocar. Las dos tocan datos distintos: esta, las compras a vendedores; la otra, los precios.

No cambia la estructura de la base de datos.

## Antes de publicar

1. En «Solicitudes de venta», en las pestañas «Verificando» y «Por pagar», una carta que diga «Aprobada con la baja aceptada» debe mostrar «Ofertado: …» y su importe grande debe ser MENOR que ese ofertado (ejemplo sano: «MX$400.00 · Precio pactado · Ofertado: MX$500.00 · Aprobada con la baja aceptada»). Está mal solo si dice «Aprobada con la baja aceptada» y NO muestra «Ofertado: …»: esa no la transfieras por lo que dice la pantalla; al publicar se corrige sola. Las cartas sin baja dicen «Precio pactado · lo que ofrecimos» y están bien. Una carta que ya está «En inventario» no lleva esa etiqueta y hoy enseña el importe ofertado: si esa venta tuvo una baja aceptada y aún no la pagas, no la transfieras hasta publicar. Las de «Cerradas» no se corrigen.
2. Si ya transferiste alguna de esas por el banco y todavía no la registras con «Pagar por SPEI», regístrala ANTES de publicar. Después la tienda mostrará el importe aceptado, no el que enviaste.
3. No hay horas que evitar. **Mientras publica, no apruebes ni pagues compras. Al terminar, recarga la página y transfiere la cifra del botón «Confirmar pago de …».** Si la corrección choca con algo que se esté guardando en ese instante, no se queda esperando: lo vuelve a intentar sola hasta cinco veces. Medido por seguridad: con una carta ocupada tardó 29.6 segundos y con la bitácora ocupada 34.5. Si aun así no pudiera, no se atora nada ni falla la publicación: deja una anotación en la bitácora (si lo ocupado es la propia bitácora, termina igual pero sin esa anotación) y esas ventas se corrigen solas al aprobarlas o al registrar su pago; mientras tanto la pantalla ya muestra el importe aceptado. Tampoco depende de ningún límite de tiempo que tenga configurado la base de datos (medido por seguridad con límites de 3 y de 10 segundos: 4 de 4 terminaron bien). Contra una copia de tu tienda de hoy guardando cosas a la vez: 0 de 20 publicaciones fallidas.

## Dinero

Toca lo que la tienda paga al comprar cartas cuando hubo una baja aceptada. Solo puede bajar un pago a lo que el vendedor aceptó; nunca lo sube. Lo ya pagado no se toca.

- Medido por seguridad en la última pasada: pagar al mismo tiempo que el vendedor acepta, que el operador aprueba o que entra otro pago, 40 intentos de cada uno: 0 pagos dobles y 0 pagos por encima de lo aceptado. Ninguna consulta del importe aprobado, del total aprobado ni de lo que se deposita devolvió la cifra de antes de la baja (lo que se le ofreció al vendedor es otro dato y sigue a la vista: mira «Límites conocidos»).
- Medido por calidad en pantalla: 4 de 4 pagos a la primera, con la cifra del botón.

## Cómo se revierte

Con el botón «Revert» de esta PR: la tienda vuelve a comportarse como antes (vuelve también la falla). Seguridad ensayó ese regreso: con la corrección ya aplicada y el código anterior, la revisión de la base de datos que hace el servidor al arrancar termina bien, y el servidor anterior funciona sobre los datos ya corregidos.

Lo que la corrección ya bajó NO se deshace solo: queda en la bitácora el importe anterior de cada carta, para reponerlo a mano si hiciera falta (eso me lo pides a mí).

Si usas «Revert», avísame: el botón también quita del código el registro de la corrección de datos. La tienda arranca bien sin él (es lo que ensayó seguridad), pero el diseño pide conservarlo y lo repongo yo en una publicación aparte.

## Qué revisar en la tienda después de publicar

- En Configuración, «Bitácora de auditoría», usa «Filtrar por acción» con `buylist.item.accepted_price_restore` (tiene que ser exacto). Cada fila es una carta corregida. La fila enseña la fecha, el código y un identificador; «Ver detalle» dice «Sin detalle» (los importes no se ven ahí todavía).
- Repite el filtro con `buylist.request.accepted_price_restore_deferred`. Si salen filas, esas ventas no se pudieron corregir al publicar: ya se ven con el importe aceptado y se corrigen solas al aprobarlas o al registrar su pago (medido por calidad: 2 de 2 se pagaron bien). Si no sale ninguna fila en ninguno de los dos filtros, lo normal es que no hubiera nada mal. Caso raro: si la bitácora estaba ocupada justo en ese instante, la anotación de pendientes no se escribe; no cambia lo que pagas, porque esas ventas igual se ven con el importe aceptado y se corrigen solas.
- En «Solicitudes de venta», pestaña «Por pagar»: las cartas con baja aceptada muestran el importe aceptado y «Ofertado: …». Lo que transfieres es la cifra del botón «Confirmar pago de …».

## Límites conocidos

- **Lo ya pagado de más, si lo hubo, no se recupera con esto.** Cuántas ventas: NO MEDIDO.
- **La página del vendedor sigue mostrando el depósito anterior.** Quien aceptó una baja sigue leyendo «Se te depositan» con la cifra de antes de la baja, incluso ya pagado. En la prueba de calidad le decía «SE TE DEPOSITAN MX$320.00» cuando el depósito real era MX$220.00. Ya pasaba antes de este arreglo y este arreglo no lo cambia: se le paga lo que aceptó. Se corrige en la publicación siguiente (antes del 8 de enero). Mientras tanto conviene escribirle al vendedor el depósito correcto: el que la mesa muestra en «Se deposita» (después de pagar, la mesa lo llama «Monto neto depositado»).
- En la mesa puede verse «OFERTADO NETO MX$320.00» junto a «SE DEPOSITA MX$220.00». El primero es lo que se ofreció antes de la baja; lo que se paga es «Se deposita» y la cifra del botón. Se aclara en la publicación de pantalla (31 de enero).
- En «Usuarios», la ficha de un cliente puede sumar en sus ventas en curso el importe de antes de la baja mientras esa venta no se apruebe o se pague. Es informativo: desde ahí no se paga. Queda anotado para el 31 de enero.
- En la mesa, usar «Aprobar al pactado (retira la baja)» sobre una baja que el vendedor ya aceptó NO la retira y nada lo avisa: la carta queda «Aprobada con la baja aceptada» y se paga lo aceptado. Y una carta aceptada y luego rechazada muestra el precio original como «Precio pactado», aunque al aprobarla se paga lo aceptado. Ninguno paga distinto de lo guardado; se corrigen en la publicación de pantalla (31 de enero).
- Una pieza dada de alta en inventario antes de este arreglo conserva su costo anterior (de más). No paga de más. Cuántas: NO MEDIDO.
- Rechazar una carta y volver a aprobarla solo funciona si la venta tiene otra carta en pie y esa carta tiene su versión confirmada; si no, la mesa lo niega con un mensaje que no explica el motivo (ya pasaba; se corrige en la publicación de pantalla, 31 de enero). Si era la única carta, la venta se cierra y no se paga nada.
- Si alguien aprobó una carta tecleando MENOS de lo que el vendedor aceptó (solo es posible en ventas muy viejas), no se toca: se paga lo tecleado, como hoy. Tiene su pendiente aparte, con fecha 31 de enero.
- Anotado con fecha 31 de enero, sin bloquear: el alta manual de inventario ligada a una venta admite un costo tecleado; no mueve pagos.
- No comprobado en pantalla por calidad en la última pasada (sí por las pruebas automáticas): el aviso cuando dos acciones se cruzan y el costo de inventario.
- **Mientras se publica sigue atendiendo la versión anterior, con la falla de antes** (son unos minutos). Por eso se pide no aprobar ni pagar en ese rato. Si en ese rato se volviera a aprobar una carta, podría guardar otra vez el importe de antes; al terminar, la versión nueva la muestra y la paga en lo aceptado (medido por calidad en pantalla con ventas que quedaron sin corregir: 2 de 2 se pagaron bien).
- La corrección no tiene un tope total de tiempo. Peor caso medido por seguridad, con cada venta mal ocupada casi 5 segundos y una tras otra: 24.5 segundos con 5 ventas, 95.3 con 20, 237.3 con 50 y 308.1 con 65. El servidor tiene 5 minutos para arrancar: pasarse pediría 64 ventas mal o más, todas ocupadas en fila, y eso no pasa si nadie aprueba ni paga mientras publica. Si pasara (no medido en tu servidor real), la publicación fallaría, la tienda seguiría con la versión anterior y habría que destrabar la base de datos a mano antes de volver a publicar.
- Anotado con fecha 31 de enero, sin bloquear: falta una prueba automática que vigile que una venta cerrada o rechazada siga mostrando lo guardado. Hoy lo hace bien; no mueve pagos.

## Pregunta para ti (no frena; rige lo que está entre paréntesis)

1. Después de que el vendedor aceptó una baja, ¿quieres una forma de regresar al precio original? (No: aprobar paga siempre lo aceptado.)

## Orden

El arreglo de los ajustes de precio (la 216), que esta publicación traía dentro, ya está publicado desde el 24 de diciembre: aquí solo queda lo propio (9 archivos). No depende de la 217 ni de la del buscador del celular: puede ir antes o después de ellas. Después de esta va la de «No llegó», nunca antes.

## Revisiones

- **Servidor (backend):** dicho por quien lo construyó, en su última vuelta: 42 de 42 en la batería propia, en dos órdenes; 122 de 122 en las baterías vecinas; 1,664 pruebas unitarias; y los defectos que sembró a propósito los detectó alguna prueba (16 de 16 y 4 de 4).
- **Unión con lo ya publicado (backend):** dicho por quien la hizo, el 24 de diciembre, después de publicarse la 218: 42 de 42 en la batería propia, en dos órdenes; 93 de 93 en las cuatro baterías vecinas; 1,664 pruebas unitarias. No cambió el código de este lote: solo se actualizó una constante de una prueba.
- **Seguridad (seguridad-lead):** aprobado con observaciones en la última pasada, sobre `ab9e8629`: ningún hallazgo crítico, alto ni medio, y nada que frene publicar. La corrección al publicar, contra una copia de tu tienda de hoy guardando a la vez: 0 de 20 fallidas y los totales cuadran. Pagos cruzados: 0 de 40 dobles y 0 de 40 por encima de lo aceptado en cada combinación. De 29 defectos sembrados a propósito, las pruebas detectaron 26; de los otros 3, uno lo frena el compilador y dos no mueven pagos (la prueba que falta, anotada arriba). Observaciones: todas menores, con fecha 31 de enero o ya descritas en «Límites conocidos».
- **Calidad (qa):** aprobado con observaciones en la última pasada, sobre `ab9e8629`. Por pantalla, sin simulados: 4 de 4 pagos a la primera con la cifra del botón; la corrección al publicar arregló 3 de 3 ventas y no tocó la ya pagada; con una carta ocupada tardó 29.8 segundos, dejó 2 ventas anotadas como pendientes y las dos se pagaron bien; el vendedor que repite «aceptar» recibe la cifra aceptada (3 de 3). Pruebas del servidor: 43 de 43 baterías. Observaciones, todas fuera de este lote: la bitácora sin detalle, la página del vendedor y dos rótulos de la mesa.
- **Revisiones automáticas:** están corriendo otra vez: el 24 de diciembre a la 1:50 p. m. de México uní lo que acababas de publicar (la 217) para quitar el aviso de «conflictos»; esa unión no cambia nada de esta publicación. Antes de la unión iban 103 de 103 en verde. No la publiques hasta que te avise que terminaron en verde; entonces pongo aquí la cuenta.

🤖 Generated with [Claude Code](https://claude.com/claude-code)

https://claude.ai/code/session_01S6V7FxVDCBhLduwdp4Jv4R
