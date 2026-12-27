<!-- BORRADOR INCOMPLETO de la PR «Vender» de boletos del Card Show (P1 = etapas E1 a E4).
Hoy solo trae la sección de preguntas, para que la lista no se pierda: el anexo del contrato dejó de listarlas en la enmienda 4
(commit 623e6236; la lista original está en `6fb10834:docs/API_CONTRACT_CARDSHOW_BOLETOS.md`, apartado 10).
FALTA TODO LO DEMÁS: De dónde sale / Lo que te toca / Qué entra / Base de datos / Dinero / Cómo se revierte / Qué revisar /
Límites conocidos / Revisiones. Antes de usarlo: comprobar cada texto de pantalla contra la cabeza que se publica.
Apuntes para «Qué revisar» y «Límites conocidos» (por confirmar con lo que se construya):
- La compra de prueba del dueño y su reembolso desde Stripe comprueban de punta a punta que los avisos de Stripe llegan a la tienda.
  Paso exacto que fijó el contrato (apartado 8, enmienda 4-bis, commit 903efd3b): antes del 15 de enero, con «Comprar antes de abrir»,
  pagar 1 boleto, leer su QR con otro teléfono y reembolsarlo en el panel de Stripe; a los 5 minutos el boleto debe decir «No válido».
  Si no lo dice: avisar y NO prender la venta. Decirle que eso prueba los reembolsos, no las disputas, y que la comisión de ese cobro
  puede no volver. Nadie aquí puede ver si su panel de Stripe tiene encendidos los avisos: es lo único que lo comprueba.
- Si la primera edición del año se cancela, el Pase anual deja de venderse y la página dice «La venta en línea no está disponible por ahora».
- La imagen que sale al compartir la liga del Card Show se cambia por una neutra (CSB-F7).
- Hasta «Puerta» no hay botón de cancelar un evento: se apaga la venta y se reembolsa en Stripe.
- Un reembolso que Stripe rechace se devuelve a mano (llega una alerta con el monto).
- La comisión de Stripe de un pago que llegó tarde y se devolvió sí sale en resultados; el cargo por una disputa no.
- (27-dic, CSB-67, límite que el arquitecto aceptó) Si una compra se devuelve y ADEMÁS el banco le quita una disputa, el segundo retiro
  no sale ni en «Ventas» ni en Finanzas (las dos topan lo devuelto al total de la compra): se ve en Stripe y llega la alerta interna
  de disputa. Confirmar con las compuertas que esa alerta sale.
- (27-dic) El QR de «mis boletos» está comprobado 2000 de 2000 al tamaño en que se dibuja; con cámara o celular real NADIE lo midió.
  La compra de prueba del dueño (leer su QR con otro teléfono) es lo único que lo comprueba antes de abrir.
- (27-dic) En Finanzas, el bloque «IVA cobrado»: la cifra incluye el IVA del Card Show y la tabla de abajo solo pedidos de la tienda
  (lo dice una nota); el detalle del Card Show sale en «Exportar IVA (CSV)».
- (27-dic) La liga «Comprar antes de abrir» no se puede anular una vez creada: dura 24 horas y con ella se compra de verdad.
  Desde este lote queda anotado en la bitácora quién la creó. Que no la comparta.
- (27-dic) Fallo ANTERIOR posible en el reporte de IVA de la tienda (fila IVA-REEMBOLSO-DOBLE-RESTA): decir qué midió el servidor de E4
  en su Paso 0 y que NO se arregla en esta publicación. -->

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
