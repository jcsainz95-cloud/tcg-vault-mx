## De dónde sale esto

No es un pedido tuyo. Lo encontró calidad el 23 de diciembre, al revisar la rebaja aceptada ([PR 219](https://github.com/jcsainz95-cloud/tcg-vault-mx/pull/219)). El problema ya estaba en tu tienda; no lo metió ningún cambio reciente.

## El problema

En la página de su solicitud de venta, el vendedor leía «Se te depositan» con la cifra de tu oferta original, aunque después hubiera cambiado lo que se le iba a pagar: por una rebaja que aceptó, o por una carta que no se compró o que no llegó. Seguía igual incluso ya pagado.

En la prueba aceptó bajar una carta de MX$500.00 a MX$400.00, con MX$180.00 de envío: su página decía MX$320.00 y el depósito real era MX$220.00.

Tu panel y el pago ya hacían bien la cuenta. Lo que estaba mal era lo que leía el vendedor.

## Lo que te toca a ti

- **Antes de publicar:** nada.
- **Después de publicar:** nada obligatorio. Si tienes a la mano una solicitud con una rebaja aceptada, ábrela con la cuenta del vendedor: «SE TE DEPOSITAN» (está a media página) debe decir lo mismo que «Se deposita» en «Solicitudes de venta». Si ya está pagada, compárala con «Monto neto depositado».
- **De ahí en adelante:** tu forma de trabajar no cambia. Solo ten presente que el vendedor ya ve la cifra real, y que la ve al recargar su página: no cambia sola mientras la tiene abierta.
- **Una pregunta que no frena nada:** cuando el depósito cambia, ¿quieres que el vendedor siga viendo debajo «Lo que te ofrecimos» con la cifra original? Hoy queda en que sí. Si prefieres que no, dímelo y lo cambio en otra publicación.

## Qué entra

Solo cambia lo que el vendedor LEE en su solicitud. No mueve ningún pago ni cambia tu panel, los correos o la oferta original. La cifra la calcula el servidor con la misma cuenta que usan tu panel y el pago.

- **Nada cambió respecto a tu oferta:** su página queda como hoy.
- **Rebaja que ya aceptó:** «SE TE DEPOSITAN MX$220.00» (antes MX$320.00) y, debajo, «Lo que te ofrecimos» con la cifra original. En la carta que cambió, «Antes ofrecimos …».
- **Rebaja que espera su respuesta:** «SE TE DEPOSITARÍAN (ESTIMADO) MX$220.00» y «Cuenta con el nuevo precio propuesto, que aún no aceptas.»
- **Carta que queda fuera** (rebaja rechazada o vencida, carta que no se compra, o marcada «No llegó»): la cifra deja de contarla y en esa carta dice «No entra en el depósito». En la prueba, de MX$620.00 a MX$120.00. Si después apruebas una que habías marcado «No llegó», vuelve a sumar.
- **Mientras falte decidir alguna carta:** se lee «SE TE DEPOSITARÍAN (ESTIMADO)» con «Puede cambiar cuando revisemos tus cartas.»; con todo decidido, «SE TE DEPOSITAN».
- **Ya pagada:** «TE DEPOSITAMOS» con lo que de verdad se pagó. Lo pagado antes de estos arreglos se sigue viendo como se pagó.
- **Cerrada sin pago:** ya no dice «Se te depositan»; queda «LO QUE TE OFRECIMOS».
- **La frase «…nueva oferta MX$400.00 (antes MX$500.00). Acéptala o recházala en 7 días.»** ya solo sale mientras la rebaja espera respuesta. Antes seguía ahí después de responder.
- **Caso raro, solo en solicitudes viejas:** una carta que quedó aprobada y que ya le devolviste al vendedor. Su página deja de contarla desde antes de que tú hagas nada (en la prueba, de MX$620.00 a MX$120.00). Tu panel avisa «No transfieras: hay una carta que ya se devolvió al vendedor.» y no deja pagar hasta que pulses «Quitar de la cuenta»; después los dos dicen MX$120.00.

## Qué vas a notar

En tu panel, nada. El cambio está en la página que ve el vendedor.

Medido por calidad en pantalla, con las mismas dos cartas de la publicación anterior (MX$500.00 y MX$300.00, envío de MX$180.00):

- Marcas «No llegó» la de MX$500.00 y luego la apruebas: el vendedor pasa de MX$120.00 a «SE TE DEPOSITAN MX$620.00» y, ya pagada, lee «TE DEPOSITAMOS MX$620.00» (3 de 3).
- Lo mismo con una rebaja aceptada a MX$400.00: «SE TE DEPOSITAN MX$520.00», igual que «Se deposita» y que el botón «Confirmar pago de MX$520.00» en tu panel; ya pagada, «TE DEPOSITAMOS MX$520.00» (3 de 3). Antes de este arreglo su página seguía diciendo MX$620.00 después de pagarle MX$520.00.

## Base de datos

No cambia nada: no trae corrección de datos y no escribe nada. Medido: la parte de base de datos de esta publicación es idéntica a la que ya está en tu tienda.

## Cómo se revierte

Con el botón «Revert» de esta PR: la página del vendedor vuelve a mostrar la cifra de la oferta. No hay datos que deshacer, porque consultar la solicitud no guarda nada (medido por seguridad).

## Límites que conviene que sepas

- **El vendedor ve la cifra nueva al recargar.** Si apruebas o cambias algo mientras tiene su página abierta, no se actualiza sola (medido: 2 de 2 sin cambio en 45 segundos).
- **No le explica por qué una carta «No entra en el depósito»** (porque no llegó o porque ya se le devolvió). Y si había aceptado una rebaja en esa carta, debajo sigue «Aceptaste la propuesta de MX$400.00…». Se corrige en la publicación de pantalla, antes del 31 de enero.
- **Rebaja vencida que la tienda aún no cierra (como mucho un día):** el vendedor ya lee la cifra sin esa carta y tu panel todavía la cuenta en «Se deposita» (en la prueba, el vendedor MX$220.00 y tu panel «(ESTIMADO) MX$420.00»). En ese estado no se puede pagar (3 de 3). Se igualan cuando la tienda cierra la rebaja. Si antes pulsas «Aprobar al pactado (retira la baja)», se paga lo pactado y la cifra del vendedor sube (en la prueba, de MX$220.00 a MX$520.00). Arreglo aparte, antes del 31 de enero.
- **Carta ya devuelta, si era la única de la solicitud:** el vendedor lee «Valor de tus 0 cartas» y MX$0.00, sin que su página diga que la carta se le devolvió. Al pulsar «Quitar de la cuenta» la solicitud se cierra sin correo y él lee «LO QUE TE OFRECIMOS MX$320.00».
- **Carta ya devuelta que además ya entró a tu inventario** (solo en solicitudes viejas; no puedo medir si hay alguna): el vendedor lee la cifra sin esa carta, pero esa solicitud no se puede pagar ni se le puede quitar la carta hasta corregir el dato. No transfieras y avísame, igual que en la 222.
- **Versión que vale más y aún no apruebas:** la carta dice «Te pagamos MX$600.00» mientras el depósito dice «SE TE DEPOSITAN MX$320.00». Se contradicen a la vista hasta que apruebes; ya pasaba antes. El depósito nunca dice de más.
- Cuando lo que queda por pagar no cubre el envío, se deposita MX$0.00 y la resta a la vista no cuadra.
- Una solicitud vieja que quedó cerrada o pagada pero sigue marcada como viva: el vendedor aún lee «Se te depositan» con cifra. No se puede pagar (medido 30 de 30).
- Al vendedor no le llega ningún correo cuando una carta que «no llegó» vuelve a sumar (ya era así en la 222).
- Textos que se corrigen en la publicación de pantalla (antes del 31 de enero): con la rebaja aceptada o ya pagada sigue «Tienes hasta el … la oferta vence» y «al precio de esta oferta»; con una carta fuera sigue «Te compramos 2 de tus 2 cartas»; en inglés el motivo de la rebaja sale en español; en teléfono, el importe que cambió queda alineado a la izquierda; la lista de ventas del vendedor muestra un total sin decir qué es.
- No medido: tu tienda real; cuántos vendedores tienen hoy una rebaja aceptada; cuántas solicitudes viejas hay con una carta ya devuelta; lector de pantalla y contraste; inglés en pantalla ancha.

## Orden

Va después de la rebaja aceptada ([PR 219](https://github.com/jcsainz95-cloud/tcg-vault-mx/pull/219)) y de «No llegó» ([PR 222](https://github.com/jcsainz95-cloud/tcg-vault-mx/pull/222)), las dos ya publicadas. Después de esta siguen las de precios con evidencia, una por una.

## Revisiones

- **Calidad:** aprobada con observaciones (todas están en «Límites»); nada del código impide publicar. Dicho por calidad, en pantalla y sin simulados: los dos recorridos de «Qué vas a notar», 3 de 3 cada uno; la carta ya devuelta, 3 de 3 con dos cartas y 3 de 3 con una sola; español e inglés en teléfono, sin desbordes; 122 de 122 pruebas de servidor de este arreglo y de «No llegó», 463 de 463 de pantalla y 8 recorridos reales en navegador en verde (1 omitido y 1 en rojo por su entorno de prueba, que no tiene proveedor de precios; las revisiones automáticas de esa misma versión dieron 51 de 51).
- **Seguridad:** aprobada con observaciones; nada impide publicar. Dicho por seguridad: lo que lee el vendedor, lo que dice tu panel y lo que queda pagado coinciden en los 16 caminos probados; en 2,250 situaciones generadas al azar el vendedor nunca leyó más que tu panel, y en las 364 que llegaron a pagarse lo leído fue lo pagado; leyendo mientras se aprueba, se quita o se paga, 0 de 900 lecturas por encima de lo pagado; otro cliente no puede ver la solicitud (30 de 30); 703 de 703 pruebas de servidor en las 36 baterías que corrió.
- **Diseño (arquitecto):** decidió el caso de la carta ya devuelta. Para eso se ajustó una sola comprobación anterior, la de «No llegó» que exigía que la página del vendedor fuera idéntica en ese caso: ahora revisa todo lo demás y, aparte, las tres cifras que cambian. Seguridad auditó ese ajuste.
- Lo que no se volvió a recorrer hoy en pantalla (rebaja pendiente, cerrada sin pago, rebaja vencida, versión que vale más, solicitudes viejas marcadas como vivas, la frase de la nueva oferta) viene de la revisión del 24 de diciembre. Medido: el código de la página del vendedor es idéntico al de entonces.
- Después de las dos revisiones solo se unió lo que ya publicaste (la 222). Medido: esa unión no cambió ningún archivo.
- Revisiones automáticas: 103 de 103 en verde sobre la versión actual (25 de diciembre, 10:33 p. m. de México), sin conflictos.

🤖 Generated with [Claude Code](https://claude.com/claude-code)

https://claude.ai/code/session_01S6V7FxVDCBhLduwdp4Jv4R
