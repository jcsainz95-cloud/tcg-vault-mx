## Qué entra

- **De dónde sale:** no es un pedido tuyo. Seguridad lo encontró el 23 de diciembre al revisar el arreglo de los ajustes de precio (AL ABRIR: su número de publicación). Ya existía en la tienda; no lo introdujo ningún cambio reciente.
- **El problema** (medido en pruebas, y por pantalla sobre el mismo código que hoy tiene tu tienda): cuando el vendedor acepta una baja de precio, por ejemplo de MX$500.00 a MX$400.00, la carta queda aprobada en MX$400.00. Pero si después alguien volvía a aprobar esa carta, la tienda ponía otra vez los MX$500.00 y eso era lo que se depositaba. Pasaba por dos caminos: con la mesa sin recargar y el botón «Aprobar al pactado (retira la baja)», o rechazando la carta y aprobándola de nuevo.
- **Ahora:**
  - **Lo que el vendedor aceptó es lo que se paga.** Aprobar una carta con la baja ya aceptada deja siempre el precio aceptado, también si antes se rechazó o si lo recibido vale más.
  - **Si dos acciones se cruzan** (el vendedor acepta justo cuando el operador aprueba), gana la aceptación: el operador recibe un aviso y la carta queda en lo aceptado.
  - **Red de seguridad al pagar:** si una carta guardara de más, «Pagar por SPEI» la corrige antes de pagar y te pide confirmar el importe nuevo.
  - **Lo que ves es lo que se paga:** tú transfieres en tu banco ANTES de pulsar «Confirmar pago de …». Por eso, si una carta todavía guardara de más, la mesa y la página del vendedor ya muestran el importe aceptado, y la cifra del botón es la que se registra a la primera. AL ABRIR: confirmarlo con lo que calidad vea en pantalla.
  - **El costo de inventario** de esa carta queda en lo aceptado, no en lo ofrecido.
  - **Rastro:** cada corrección queda en Configuración, «Bitácora de auditoría», con el importe anterior y el nuevo.
- **Lo que deja de poderse:** después de que el vendedor aceptó una baja, la mesa ya no puede regresar al precio original (es la pregunta de abajo).
- No cambia textos ni botones; solo las cifras que la pantalla muestra en ese caso.
- También entran notas del proyecto (registro de decisiones, tablero de estado y documentos de diseño). No cambian nada en la tienda.

## Base de datos

**Esta publicación corrige datos al publicarse, una sola vez.** Busca las cartas de ventas sin pagar y sin cerrar que tengan la baja aceptada y guarden un importe MAYOR que el aceptado; las baja a lo aceptado y recalcula el total de esa venta.

- Solo baja importes; nunca sube ninguno.
- No toca ventas pagadas, cerradas, rechazadas, abandonadas ni vencidas.
- No manda correos.
- Deja un asiento en la bitácora por cada carta corregida, con el importe anterior y el nuevo.
- Si no hay ninguna carta así, no cambia nada.
- Cuántas hay en tu tienda: NO MEDIDO (no tengo lectura de esos datos).

No cambia la estructura de la base de datos.

## Antes de publicar

1. En «Solicitudes de venta», en las pestañas «Verificando» y «Por pagar», una carta que diga «Aprobada con la baja aceptada» debe mostrar «Ofertado: …» debajo, y su importe grande debe ser MENOR que ese ofertado. Si dice «Precio pactado · lo que ofrecimos» sin «Ofertado:», esa carta está mal: no la transfieras por lo que dice la pantalla. Al publicar se corrige sola. Las que ya están «En inventario» no llevan esa etiqueta, y las de «Cerradas» no se corrigen.
2. Si ya transferiste alguna de esas por el banco y todavía no la registras con «Pagar por SPEI», regístrala ANTES de publicar. Después la tienda mostrará el importe aceptado, no el que enviaste.
3. No hay horas que evitar. **Mientras publica, no apruebes ni pagues compras. Al terminar, recarga la página y transfiere la cifra del botón «Confirmar pago de …».** Si la corrección choca con algo que se esté guardando en ese instante, no se queda esperando: lo vuelve a intentar sola hasta cinco veces. En las pruebas de quien lo construyó tardó 30 segundos con una carta ocupada y 35 con la bitácora ocupada. Si aun así no pudiera, no se atora nada ni falla la publicación: deja una anotación en la bitácora y esas ventas se corrigen solas al aprobarlas o al registrar su pago; mientras tanto la pantalla ya muestra el importe aceptado. Tampoco depende de ningún límite de tiempo que tenga configurado la base de datos (antes, con un límite corto, la publicación podía fallar: medido en pruebas por quien lo construyó). AL ABRIR: las cifras de la última pasada de seguridad y cómo se ve esa anotación en «Bitácora de auditoría».

## Dinero

Toca lo que la tienda paga al comprar cartas cuando hubo una baja aceptada. Solo puede bajar un pago a lo que el vendedor aceptó; nunca lo sube. Lo ya pagado no se toca. AL ABRIR: las cifras de seguridad y de calidad de la última pasada.

## Cómo se revierte

AL ABRIR: decir si sirve el botón «Revert» de esta PR o si la reversa me la tienes que pedir a mí (depende del ensayo que hace el servidor). En los dos casos: lo que la corrección ya bajó NO se deshace solo; queda en la bitácora el importe anterior de cada carta para reponerlo a mano si hiciera falta.

## Qué revisar en la tienda después de publicar

- En Configuración, «Bitácora de auditoría», usa «Filtrar por acción» con `buylist.item.accepted_price_restore`. Cada fila es una carta corregida; con «Ver detalle» ves el importe anterior, el nuevo y la venta. Si no sale ninguna, no había nada mal. No hay una lista por venta.
- En «Solicitudes de venta», pestaña «Por pagar»: las cartas con baja aceptada muestran el importe aceptado y «Ofertado: …» debajo.

## Límites conocidos

- **Lo ya pagado de más, si lo hubo, no se recupera con esto.** Cuántas ventas: NO MEDIDO.
- **La página del vendedor sigue mostrando el depósito anterior.** Quien aceptó una baja sigue leyendo «Se te depositan» con la cifra de antes de la baja, incluso ya pagado. Ya pasaba antes de este arreglo y este arreglo no lo cambia: se le paga lo que aceptó. Se corrige en la publicación siguiente (antes del 8 de enero). Mientras tanto conviene escribirle al vendedor el depósito correcto, el que la mesa muestra en «Se deposita».
- En la mesa, usar «Aprobar al pactado (retira la baja)» sobre una baja que el vendedor ya aceptó NO la retira y nada lo avisa: la carta queda «Aprobada con la baja aceptada» y se paga lo aceptado. Y una carta aceptada y luego rechazada muestra el precio original como «Precio pactado», aunque al aprobarla se paga lo aceptado. Ninguno paga distinto de lo guardado; se corrigen en la publicación de pantalla (31 de enero).
- Una pieza dada de alta en inventario antes de este arreglo conserva su costo anterior (de más). No paga de más. Cuántas: NO MEDIDO.
- Rechazar una carta y volver a aprobarla solo funciona si la venta tiene otra carta en pie y esa carta tiene su versión confirmada; si no, la mesa lo niega con un mensaje que no explica el motivo (ya pasaba; se corrige en la publicación de pantalla, 31 de enero). Si era la única carta, la venta se cierra y no se paga nada.
- Si alguien aprobó una carta tecleando MENOS de lo que el vendedor aceptó (solo es posible en ventas muy viejas), no se toca: se paga lo tecleado, como hoy. Tiene su pendiente aparte, con fecha 31 de enero.
- Anotado con fecha 31 de enero, sin bloquear: el alta manual de inventario ligada a una venta admite un costo tecleado; no mueve pagos.
- AL ABRIR: lo que digan calidad y seguridad en la última pasada, lo que decida el arquitecto sobre la ficha del cliente en «Usuarios» y sobre el vendedor que repite «aceptar», y si el límite de «La página del vendedor…» sigue siendo cierto con la regla nueva de lectura.

## Pregunta para ti (no frena; rige lo que está entre paréntesis)

1. Después de que el vendedor aceptó una baja, ¿quieres una forma de regresar al precio original? (No: aprobar paga siempre lo aceptado.)

## Orden

AL ABRIR: confirmar el orden y los números. Va justo después del arreglo de los ajustes de precio, que trae dentro: si aquel se publica antes, aquí solo queda lo propio.

## Revisiones

- **Servidor (backend):** AL ABRIR.
- **Seguridad (seguridad-lead):** AL ABRIR (primera pasada, antes de la corrección al publicar: aprobado con observaciones; dicho por él, la falla sale 0 de 10 veces con el arreglo y 10 de 10 sin él).
- **Calidad (qa):** AL ABRIR.
- **Revisiones automáticas:** AL ABRIR (las de la cabeza de la PR).

🤖 Generated with [Claude Code](https://claude.com/claude-code)

https://claude.ai/code/session_01S6V7FxVDCBhLduwdp4Jv4R
