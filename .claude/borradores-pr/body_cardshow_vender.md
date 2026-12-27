<!-- BORRADOR de la PR «Vender» de boletos del Card Show (P1 = etapas E1 a E4). Título propuesto:
«Card Show: vender boletos y Pase anual en línea, con QR (parte 1 de 2)».
Escrito el 27-dic sobre la cabeza `875788ff` ANTES de las revisiones de calidad y seguridad. Cada «AL ABRIR» es algo por completar
o volver a comprobar sobre la cabeza que de verdad se publique (textos entre «» contra `frontend/messages/es.json`,
`frontend/src/content/card-show-buy.ts`, `card-show-ticket.ts` y `card-show-page.ts`; cifras; nombre de la migración).
La lista original de preguntas está en `6fb10834:docs/API_CONTRACT_CARDSHOW_BOLETOS.md`, apartado 10 (el anexo dejó de listarlas en `623e6236`).
Paso exacto de la compra de prueba: contrato de boletos, renglón «Revisa el dueño (PR)» (enmienda 4-bis, `903efd3b`). -->

## De dónde sale esto

Lo pediste el 27 de diciembre: «Necesito poder cobrar los boletos y que se entregue un QR», con dos precios que tú mueves («Que los dos precios sean flexibles el early bird y el del día»), «El boleto es por día», «A los niños menores de 12 años no se cobra» y «Niños no necesitan qr simplemente los vemos en la entrada». Quedaron dos productos, el boleto del día y el Pase anual; «Se abre la venta el 15 de enero»; y pediste «Que la tienda esté preparada para meter esos ingresos como otra línea en el p&l», «En el mes de la venta».

Va en dos publicaciones. Esta es la primera, **«Vender»**: todo lo que hace falta para cobrar en línea desde el 15 de enero. La segunda, **«Puerta»** (leer el QR en la entrada, cobrar en la puerta, cancelar un evento con sus devoluciones), llega antes de la edición de abril.

## Lo que te toca a ti

**Publicar esto no abre la venta.** Los dos interruptores nacen apagados y hoy la página del Card Show no anuncia ningún evento. Para vender el 15 de enero, en este orden:

1. Publica (el botón es tuyo).
2. En el panel del Card Show, completa la edición de abril: fechas, sede, «Precio del día», «Early Bird», «Cupo por día (vacío = sin cupo)» y las fechas de venta. Anúnciala.
3. Guarda el «Pase anual» con «Guardar Pase anual» (precio, cupo y cuándo abre su venta).
4. **Haz una compra de prueba antes de abrir.** Con el botón «Comprar antes de abrir» pagas 1 boleto con tu tarjeta (se cobra de verdad). Revisa que te llega el correo con el QR, lee el QR con otro teléfono y después reembolsa esa compra desde tu panel de Stripe. A los 5 minutos el boleto debe decir «No válido». **Si no lo dice, avísame y no prendas la venta.** Es lo único que comprueba de punta a punta que los avisos de Stripe llegan a la tienda y que el QR se lee con un teléfono de verdad: nadie aquí puede ver tu panel de Stripe ni probar con una cámara real. Prueba los reembolsos, no las disputas; y la comisión de ese cobro puede no volver.
5. Prende «Venta en línea» del evento y «Venta del Pase anual». Con la fecha de apertura en el 15 de enero, puedes prenderlos antes: la venta abre sola ese día a las 00:00, hora de Ciudad de México.

Y contesta las preguntas de abajo que quieras cambiar; si no dices nada, queda lo que dice «Así queda».

## Qué entra

### 1. El público compra en línea

- En la página del Card Show aparecen «Comprar entradas» y «Comprar Pase anual» cuando hay venta abierta. Llevan a una pantalla nueva, «Elige tus boletos».
- **Boleto del día:** uno por persona y por día («Un boleto por persona, por día»); quien va los dos días compra dos. Se cobra «Early Bird» hasta la víspera del evento (o hasta la fecha que tú pongas) y «Precio del día» desde las 00:00 del primer día. La tienda sabe sola cuál toca.
- **Pase anual:** 3 entradas, una por edición del año, con un solo QR. Entra 30 minutos antes. Se compra aparte de los boletos del día.
- De cada persona se pide nombre y apellido; de quien paga, además, celular y correo. El correo se pide una sola vez: es a donde llegan los QR.
- **Menores de 12:** no compran, no llevan QR y no ocupan cupo. La pantalla dice «A los niños menores de 12 años no se les cobra»; en la puerta los ve tu personal. De 12 a 17 años, quien compra marca que autoriza su entrada.
- Al continuar al pago, el lugar queda apartado 15 minutos al precio de ese momento («Te apartamos tu lugar. Tienes … para pagar.»); si el día no tiene cupo, la compra espera el pago hasta una hora. Si no paga a tiempo, el lugar se libera solo.
- Antes de pagar acepta el aviso de privacidad y el texto «Sin devoluciones, salvo que el evento se cancele».
- Se paga con tarjeta, con el mismo Stripe de la tienda. No hace falta tener cuenta en la tienda.

### 2. El correo con los QR y «Mis boletos»

- Al confirmarse el pago sale un correo «Card Show: tus boletos (compra …)» con un QR por persona y por día (el pase, un solo QR). Si el correo falla, la tienda lo reintenta sola.
- El correo trae una liga a «Mis boletos», donde se vuelven a ver los QR. Cada boleto dice «Pagado», «Pago pendiente» o «No válido».
- Quien perdió el correo lo pide otra vez desde la página del Card Show: «¿Ya compraste?» lleva a «Reenviar mis boletos».
- Si reembolsas una compra completa desde Stripe, sus boletos pasan solos a «No válido», al comprador le llega un correo de devolución y a la tienda una alerta con el monto. Si el banco reclama una compra (disputa), sus boletos dejan de valer mientras se resuelve (si el banco te da la razón, vuelven a valer) y la alerta llega solo a la tienda.

### 3. Tu panel del Card Show

- En «Editar»: «Early Bird», «Precio del día», «Early Bird hasta (opcional)», «Cupo por día (vacío = sin cupo)» y la casilla «Cuenta para el Pase anual». El panel propone $60 y $100 si están vacíos, pero no guarda nada hasta que pulses «Guardar precios».
- «Pase anual»: precio, cupo, cuándo abre y hasta cuándo se vende, y qué pasa si se cancela una edición. Propone $150 y 200 pases, sin guardar.
- Dos interruptores, «Venta en línea» (por evento) y «Venta del Pase anual». Cada uno dice «Vendiendo ahora» o «No se está vendiendo: …» con el motivo. Apagar solo detiene compras nuevas: quien ya estaba pagando termina y lo vendido sigue valiendo. Cada cambio queda en la bitácora.
- «Comprar antes de abrir»: una liga para comprar con la venta apagada. Dura 24 horas, se cobra de verdad y queda anotado en la bitácora quién la creó.
- Pestaña **«Ventas»**: por día, boletos válidos, apartados sin pagar y cuántos quedan; por precio, cuántos se cobraron y cuánto dinero; y los totales «Cobrado», «Con tarjeta», «Devuelto», «Reclamado al banco», «Neto» y «Comisión». El Pase anual sale aparte y no se suma a las cifras del evento.
- Pestaña **«Asistentes»**: quién tiene boleto o pase pagado y válido, con filtros y búsqueda por nombre o número de compra. No enseña correos ni celulares. «Descargar lista (CSV)» pide para qué la quieres y lo deja registrado.
- La ficha de cada contacto lista sus compras y, si una ya no vale, lo dice: «· Devuelta», «· En disputa» o «· Cancelada».

### 4. Finanzas

- En Finanzas hay una sección nueva, «Card Show», aparte de las ventas de la tienda: boletos, pases, mesas y patrocinios, menos lo devuelto, el IVA, los gastos del evento pagados y las comisiones de Stripe. Termina en «Resultado del Card Show».
- Cada peso cae en el mes en que se cobró, no en el mes del evento: un pase pagado en enero es ingreso de enero. Una devolución resta en el mes en que se devuelve.
- En «Ver estado de resultados completo», debajo de «Resultado neto» de la tienda, salen «Resultado del Card Show» y «Tienda + Card Show». El «Resultado neto» de la tienda no cambia: el Card Show no se mete dentro.
- «IVA cobrado» pasa a ser del negocio entero y lo dice con una nota; el detalle del Card Show sale en «Exportar IVA (CSV)».
- Tus otros chats (el conector de lectura) ven los mismos totales del Card Show, solo números: sin nombres, correos ni números de compra.

## Qué no entra todavía (llega con «Puerta», antes de abril)

- Leer el QR en la entrada y marcar quién ya llegó.
- Cobrar en la puerta con tarjeta y efectivo (pregunta 13).
- El botón para cancelar un evento con sus devoluciones. Mientras tanto: se apaga la venta y se reembolsa desde Stripe.
- La devolución automática de las entradas del pase que se queden sin fecha, los torneos, y el Card Show dentro del «resultado por línea».

## Qué no cambia

- Las ventas, precios, pedidos y existencias de la tienda. El «Resultado neto», el archivo descargado del estado de resultados y el tablero siguen siendo solo de la tienda.
- El mostrador del Card Show y su liga secreta, las mesas, los patrocinios y los gastos.
- El correo de boletos y las pantallas de compra existen solo en español.

## Base de datos

Trae **una** migración, `20270118000000_card_show_boletos`, y solo añade: cuatro tablas nuevas (la temporada del pase, los pases, sus entradas usadas y las devoluciones), columnas nuevas que nacen vacías o con un valor fijo (el Early Bird, el interruptor apagado, el día de cada boleto) y el contador de los números de compra (`CS-000001`). No reescribe ni borra ninguna fila. Corre sola al desplegar.

El interruptor viejo de la venta, que vivía en la configuración del servidor (`CS_SALES_ENABLED`), deja de leerse: mandan los dos interruptores del panel.

## Dinero

- **Los precios los pones tú** desde el panel, entre $10 y $1,000,000. Lo ya vendido conserva su precio, y quien ya está pagando conserva el precio con el que apartó.
- **Los precios ya incluyen IVA.** Al cliente no se le suma nada; el IVA de cada compra queda guardado al momento del pago.
- **La comisión de Stripe sale de tu parte**, como en la tienda. Con las tarifas que la tienda tiene guardadas, una compra de un solo boleto de $60 deja cerca de $6 de comisión, y un pase de $150 cerca de $9.74. Varios boletos en una misma compra pagan la parte fija una sola vez. La cifra real la da Stripe; mientras no llega, Finanzas la estima y lo dice.
- **Devoluciones:** el cliente acepta «Sin devoluciones, salvo que el evento se cancele». Si tú reembolsas desde Stripe, la tienda lo registra sola.
- **Pago que llega tarde** (después de vencido el apartado): se respeta si todavía hay lugar; si no, se devuelve solo y se le avisa.
- Nada de esto mueve precios, pedidos ni existencias de las cartas.

## Cómo se revierte

- **Lo rápido, sin revertir nada:** apagar los dos interruptores detiene las compras nuevas al instante. Lo vendido sigue valiendo.
- **Antes de abrir la venta:** se revierte esta publicación con otra publicación (te la preparo y el botón es tuyo). La migración se queda en la base: solo añadió cosas y el código anterior no las usa.
- **Con boletos ya vendidos, no conviene revertir:** los compradores se quedarían sin su página de «Mis boletos» y la tienda dejaría de registrar reembolsos. En ese caso se apaga la venta y se arregla hacia adelante.

## Qué revisar en la tienda después de publicar

1. La página del Card Show abre igual que hoy (sin evento anunciado no hay botón de compra).
2. En el panel del Card Show, el evento enseña «Early Bird», «Precio del día» y el interruptor «Venta en línea» en «Apagada»; y está el bloque «Pase anual».
3. En Finanzas aparece la sección «Card Show» con «Sin movimientos del Card Show en este periodo.», y las cifras de la tienda son las mismas de antes.
4. Antes del 15 de enero, la compra de prueba del punto 4 de «Lo que te toca a ti».

## Preguntas para ti (si no contestas, queda lo que dice «Así queda»)

Ya contestaste dos el 27 de diciembre: si se cancela una edición, a quien tiene Pase anual y se queda sin fecha para una de sus entradas se le devuelven $50 por esa entrada; y la venta del Pase anual cierra al terminar el último día de la edición de abril.

Las demás siguen abiertas. Así queda cada una mientras no digas otra cosa:

1. ¿Hasta cuándo dura el precio Early Bird? Así queda: hasta la víspera del evento; desde las 00:00 del primer día todo se cobra a precio del día. Puedes poner una fecha anterior desde el panel.
2. ¿El boleto cuesta lo mismo el sábado que el domingo? Así queda: sí, el mismo precio los dos días.
3. ¿Quien sale puede volver a entrar el mismo día? Así queda: sí, con sello o pulsera que pone tu personal (el QR solo registra la primera entrada).
4. ¿Los torneos se venden aquí? Así queda: no en esta publicación; después.
5. Si en 2027 acabas haciendo menos de 3 ediciones sin cancelar ninguna formalmente, ¿qué pasa con los pases? Así queda: lo mismo que si se cancela una: el 1 de enero de 2028 se devuelve sola la parte de cada entrada que se quedó sin fecha. Eso se construye antes de diciembre de 2027; no viene en esta publicación.
6. ¿Puedes mover el precio del Pase anual? Así queda: sí, desde el panel; lo ya vendido conserva su precio.
7. ¿El pase es personal? Así queda: sí, va a nombre de quien entra; no se pide identificación.
8. ¿Se pueden comprar pases y boletos en la misma compra? Así queda: no, son compras separadas (varios pases en una compra, sí).
9. ¿El pase ocupa lugar del cupo de cada día? Así queda: no.
10. ¿El pase se vende en el mostrador? Así queda: no, solo en línea.
11. ¿El boleto del día puede entrar antes de la hora de apertura? Así queda: no; solo el pase entra 30 minutos antes.
12. ¿Los reembolsos y las comisiones se llevan como en las demás ventas de la tienda? Así queda: sí.
13. ¿Antes de abril quieres poder cobrar en la puerta con tarjeta y efectivo? Así queda: sí; llega con la segunda publicación («Puerta»).
14. ¿La lista de respaldo para la puerta, por si no hay internet, llega al buzón interno de la tienda? Así queda: sí, 2 horas antes de abrir cada día.
15. ¿El Pase anual se ve en la página antes de anunciar alguna edición de su año? Así queda: no.
16. ¿Se queda la imagen que sale cuando alguien comparte la liga del Card Show (el logo de la tienda y «Card Show CDMX», sin fecha, sede ni precio)? Así queda: sí. La anterior decía «Entrada libre» y las fechas de diciembre.
17. Si un QR no se lee en la puerta, ¿está bien que el correo y la página de «mis boletos» le digan al comprador «Si tu QR no se lee en la puerta, di tu nombre o tu número de compra.»? Así queda: sí; tu personal lo busca por nombre o número y lo deja pasar (la búsqueda llega con la segunda publicación, «Puerta», antes de abril).
18. En Finanzas, ¿el Card Show se muestra sin IVA, como las cartas? Así queda: sí. El resumen de cada evento sigue en pesos cobrados (con IVA), por eso las dos cifras no coinciden; en Finanzas verás «Cobrado (con IVA)», «IVA incluido en lo cobrado» e «Ingreso sin IVA».
19. ¿Lo que cobras por mesas y patrocinios ya incluye IVA? Así queda: sí (se aparta el 16 % como IVA). Si no cobras IVA en mesas o patrocinios, dímelo: hoy tu reporte de IVA los contaría de más.
20. ¿Está bien que tus otros chats (el conector de lectura) vean también los totales del Card Show: lo cobrado, los gastos y el resultado, sin nombres ni correos? Así queda: sí, con la misma llave de hoy.

## Límites conocidos

- **El QR con un teléfono real no lo midió nadie.** Está comprobado 2000 de 2000 veces con un lector de programa, al tamaño en que se dibuja. Tu compra de prueba es lo que lo comprueba con una cámara de verdad.
- **Los avisos de Stripe en tu cuenta real no los puede ver nadie de aquí.** Tu compra de prueba y su reembolso lo comprueban.
- **La liga de «Comprar antes de abrir» no se puede anular.** Dura 24 horas y con ella se compra de verdad: no la compartas.
- **Devolución y además disputa de la misma compra:** «Ventas» y Finanzas restan como máximo el total de la compra. Si el banco te quita una disputa sobre una compra que ya habías devuelto, ese segundo retiro no sale en ninguna de las dos pantallas: se ve en Stripe y llega la alerta interna de disputa.
- **Un reembolso que Stripe rechace** se devuelve a mano; llega una alerta con el monto.
- **El cargo que cobra Stripe por una disputa** no sale en resultados. La comisión de un pago tardío que se devolvió, sí.
- **Si la primera edición del año se cancela**, el Pase anual deja de venderse.
- **En «IVA cobrado»**, la cifra incluye el Card Show y la tabla de abajo solo lista pedidos de la tienda (lo dice una nota).
- **La imagen al compartir la liga del Card Show** se cambió por una neutra, sin fecha ni precio (pregunta 16).
- AL ABRIR: añadir aquí los hallazgos bajos que dejen las revisiones de calidad y seguridad, y lo que mida el servidor sobre el posible fallo ANTERIOR del reporte de IVA de la tienda (fila IVA-REEMBOLSO-DOBLE-RESTA; no se arregla en esta publicación).

## Revisiones

AL ABRIR: veredictos de calidad y de seguridad de las dos mitades («Comprar y recibir» y «Panel, ventas y finanzas»), cabeza revisada, cuántas pruebas corrieron y resultado de la revisión automática de la cabeza.
