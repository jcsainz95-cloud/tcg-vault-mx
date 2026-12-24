## Qué entra

Quién lo originó: no es un pedido tuyo directo. Salió el 23 de diciembre al revisar el diseño de la 214 («Por pagar»): el pago y el cierre automático de las solicitudes viejas quedaban fuera de ese lote, y aquí se cierran.

- **Una carta que no compraste ya no suma al pago.** En pruebas, una solicitud que debía MX$320 se pagaba por MX$820 o por MX$1,120 cuando, antes de la oferta, alguien había ajustado por una vía que la pantalla no ofrece una carta que luego no se compró. Ahora el monto a depositar se calcula al pagar solo con las cartas compradas y aprobadas, también en solicitudes que ya estuvieran así.
- **El sistema ya no cierra sola como «Abandonada» una solicitud que ya toca pagar.** Antes, a los 30 días de recibidas las cartas se cerraba aunque estuviera lista y sin pagar. Ahora se queda en «Por pagar». Lo que no está listo para pagar se sigue cerrando a los 30 días, igual que hoy.
- **El cierre automático ya no se cruza con una decisión del equipo.** En las pruebas de seguridad, si el cierre automático (el de los 7 días o el de los 30) coincidía en el mismo instante con que alguien aprobara una carta, la solicitud podía quedar cerrada aunque ya se debiera. Ahora cada cierre espera su turno sobre esa solicitud y vuelve a mirar antes de escribir. Lo mismo cuando el vendedor pulsa «Aceptar» o «Rechazar». En las pruebas de seguridad: antes del arreglo pasaba 60 de 60 veces forzando el cruce, y 24 y 26 de cada 200 dejándolo al azar; después, 0 de 60 y 0 de 408.
- **No se paga con una baja de precio sin contestar.** En solicitudes viejas (de antes del flujo con oferta), si hay una baja esperando al vendedor el servidor rechaza el pago con el aviso de siempre: «Hay una baja de precio esperando al vendedor: no se puede pagar hasta que conteste (o venza su plazo).»
- **El vencimiento de una baja a los 7 días solo toca bajas que siguen vivas.** Ya no rechaza una carta que ya estaba resuelta ni toca solicitudes con oferta.
- **Los 7 días del vendedor cuentan desde que verificas el paquete**, que es cuando ya puede contestar. Una baja mandada antes de verificar ya no se le vence antes de que pueda responder.
- **Ajustar el precio de una carta exige que el paquete ya esté recibido.** Antes se podía, por una vía que la pantalla no ofrece, sobre una solicitud todavía sin oferta; de ahí salían los casos de arriba.
- Contestar una baja que ya no está viva se rechaza, en vez de aceptarse fuera de tiempo.
- Decidir una carta (aprobar, ajustar o rechazar) y pagar la misma solicitud a la vez: el que llega segundo vuelve a leer; si el monto cambió, no se paga y sale el aviso de que el monto cambió.
- No cambia: ninguna pantalla, ningún texto, los importes de las solicitudes sanas ni quién puede pagar.
- **La 214 ya está publicada** (24 de diciembre). Esta PR iba montada sobre ella y ya trae unido lo publicado.
- En total cambian 29 archivos: 3 de programa del servidor, 23 de pruebas automáticas y 3 documentos internos (el diseño de este lote, las decisiones de diseño y el estado de las revisiones).

## Base de datos

Sin cambios: no hay migración ni se corrigen datos a mano. Una solicitud que ya tuviera el total inflado se corrige sola en el momento de pagarla.

## Dinero

Es zona de compras a clientes (buylist) y este lote sí toca cuánto se paga y cuándo se puede pagar; lo revisaron calidad y seguridad dos veces (abajo).

- El monto a depositar deja de incluir cartas no compradas. En los casos medidos pasa de MX$820 y MX$1,120 a MX$320.
- Si la pantalla tenía a la vista una cifra vieja, el pago no se hace y sale el aviso «El monto a depositar cambió de … a …. No se pagó nada: revisa la cifra nueva y confirma de nuevo.»
- Una solicitud sin ninguna carta comprada y aprobada no se puede pagar.
- Medido por calidad en pantalla (1 de 1): en una solicitud con el total inflado la tarjeta decía «Total aprobado MX$1,300.00», y la barra, la ventana de pago y el botón decían MX$320.00; se depositaron MX$320.00. Por servidor (20 de 20): intentar pagar MX$820 o MX$1,120 se rechaza sin pagar nada; MX$320 se paga.
- Medido por seguridad: pagar a la vez que el cierre automático, que una decisión del equipo o que otro pago, 0 fallos en 450 intentos; nunca un pago doble ni una solicitud pagada y cerrada como rechazada.

## Cómo se revierte

Con el botón «Revert» de esta PR. No hay nada que deshacer en la base de datos: lo que se haya pagado con el monto correcto queda bien.

## Qué revisar en la tienda después de publicar

1. En «Solicitudes de venta», pestaña «Por pagar»: abre una solicitud lista. Lo que dice «Se deposita» debe ser lo de las cartas que compraste y aprobaste, menos el envío.
2. Si tienes una solicitud lista para pagar con más de 30 días de recibida, debe seguir en «Por pagar» y no en «Cerradas».
3. Si una solicitud tuviera el total inflado, la tarjeta puede decir un «Total aprobado» mayor; lo que manda es lo que dicen la barra, la ventana de pago y el botón «Pagar por SPEI»: eso es lo que se deposita.

## Límites conocidos

- **Queda un caso de dinero sin cerrar; va en lote aparte, antes del 31 de enero.** Si cambias una baja de precio mientras el vendedor decide y él pulsa «Aceptar» con la anterior todavía en su pantalla, queda aprobado el importe nuevo, que no vio: se le puede pagar menos de lo que creyó aceptar (en las pruebas de seguridad: 5 de 5, igual en sus dos revisiones; este lote no lo mejora ni lo empeora). Arreglarlo cambia la pantalla del vendedor, por eso no entra aquí. Mientras tanto se evita no cambiando una baja hasta que el vendedor conteste.
- **En solicitudes viejas, al vendedor no le llega correo cuando le propones un ajuste de precio.** Solo se entera si entra a su cuenta, y a los 7 días el ajuste se rechaza solo, también sin correo (medido por calidad). Ya era así; queda anotado para antes del 31 de enero.
- En una solicitud que ya tuviera el total inflado, «Total aprobado» se sigue viendo inflado hasta que se paga; el monto a depositar sí sale bien.
- Lo que ya se pagó, se rechazó o se cerró como «Abandonada» antes de publicar no se toca ni se reabre.
- No medido: cuántas solicitudes de la tienda están en alguno de estos casos, ni si alguna ya se pagó de más. Hoy no se revisa; si quieres que se revise, se prepara aparte.
- Queda fuera, para antes del 31 de enero: en solicitudes viejas el servidor todavía deja aprobar una carta a un precio menor sin el «sí» del vendedor (requiere una cuenta del equipo).
- Quedan fuera, para antes del 31 de enero, ocho mejoras de pantalla que anotó calidad (por ejemplo, que el botón de pagar apagado explique por qué).
- **Otro caso de dinero que ya existía; se arregla en una publicación aparte, que ya está en construcción.** Si el vendedor ya aceptó una baja y después alguien del equipo aprueba esa carta otra vez (con la página sin recargar, o rechazándola y volviéndola a aprobar), queda aprobada al precio original y no al rebajado. Mientras tanto: recarga la página antes de pulsar «Aprobar al pactado (retira la baja)» y no rechaces y vuelvas a aprobar una carta con baja aceptada.
- **Pregunta para ti (si no dices nada, queda como hoy):** las cartas de un vendedor llegaron hace más de 30 días; hoy las revisas, apruebas una y propones otro precio por otra. En la siguiente pasada automática la venta se cierra como «Abandonada»: el vendedor ya no puede contestar, no cobra ni la aprobada, no recibe correo y sus cartas siguen en la tienda sin devolución registrada. Pasa igual si en 30 días no terminas de revisarlas. ¿Debe seguir así?

## Revisiones

- **Calidad (qa):** aprobado con observaciones en sus dos revisiones; la segunda sobre `ebd4f2c3`. Por pantalla: pago de MX$320.00 en la solicitud inflada (1 de 1); el vendedor acepta y rechaza un ajuste verificado hoy (1 y 1); el cierre automático como trabajo programado, 16 de 16 filas como debían, con 4 listas para pagar intactas. Observaciones, todas para lotes aparte: ocho mejoras de pantalla y el correo que falta al proponer un ajuste.
- **Seguridad (seguridad-lead):** la primera revisión RECHAZÓ el lote porque el cierre automático podía cerrar una solicitud que se debía; se corrigió y la segunda, sobre `ebd4f2c3`, lo aprobó con observaciones, sin hallazgos críticos ni altos: ese caso 0 de 60 forzado y 0 de 408 al azar; 1,830 operaciones mezcladas sin un solo error del servidor ni bloqueo. Queda abierto, para lote aparte, el caso de la baja cambiada mientras el vendedor decide.
- **Revisiones automáticas:** 51 de 51 en verde sobre el código de este lote (`ebd4f2c3`, corrida de `41e724d2`). Las de esta PR empiezan al abrirla; aviso cuando terminen.

🤖 Generated with [Claude Code](https://claude.com/claude-code)

https://claude.ai/code/session_01S6V7FxVDCBhLduwdp4Jv4R
