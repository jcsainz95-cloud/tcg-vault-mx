# Boletos del Card Show, P1 «Vender»: apuntes del orquestador para `qa` y `seguridad-lead`

Son cosas vistas al leer los commits; NINGUNA está medida y ninguna trae severidad: mídanlas y júzguenlas. Lo que ya está resuelto se dice para que lo confirmen, no para que lo repitan. Rama `claude/cardshow-boletos`; contrato `docs/API_CONTRACT_CARDSHOW_BOLETOS.md` (más `…_E4_FINANZAS.md` y `…_EVENTOS_CRITERIOS.md`).

## Dinero y cobro
- (b) El relleno de la comisión de Stripe toma las 200 compras más viejas sin comisión: si esas nunca la reciben, ¿las nuevas esperan para siempre?
- (c) La sincronización de contactos de cada hora actualiza compras en una transacción larga y las compras toman candado de tabla: ¿cuánto se bloquea una compra mientras corre?
- (d) Una compra `cancelled` que reciba un pago tardío y quepa quedaría `paid` con boletos `cancelled`. Hoy nadie pone `cancelled` en compras; es trampa para la etapa de cancelar.
- (e) Que los 16 tipos de aviso de Stripe de la tienda sigan llegando a la tienda con el Card Show conectado, también con cuerpos raros.
- (t) «Ventas» depende de que la compra nunca honrada no tenga `paidAt` (CSB-48 lo cubre con cobro simulado).
- (z) DECIDIDO por el arquitecto (CSB-67, anexo de E4 renglón 70): «Ventas» (E3) topa lo devuelto por compra igual que Finanzas, con la misma función (`backend/src/modules/card-show/eventos/refund-cap.util.ts`, commit `a552df11`). Límite que el arquitecto ACEPTÓ: si una compra se devuelve y además se pierde una disputa, el segundo retiro no sale en ninguna de las dos pantallas; se ve en Stripe y en la alerta interna de disputa (`card-show-mail-queue.service.ts:205-213`; que esa alerta salga de verdad, NO MEDIDO). Júzguenlo. Y miren que la prueba de CSB-67 no dependa del azar: el orden es `(refundedAt, id)` y la siembra pone dos devoluciones a la misma compra.
- CSB-F11 (del arquitecto, sin medir; para `seguridad-lead`): si una consulta del banco escala a disputa, Stripe avisaría con `charge.dispute.updated` o `funds_withdrawn`, que NO están entre los 16 avisos de `security/stripe-webhook-events.txt`; hasta el cierre no contaría y los boletos seguirían válidos.
- (q) En el reembolso a mano, si la alerta interna sale y el aviso al comprador falla, el reintento repite la alerta con la misma llave.

## Correo, QR y entrega
- (a) El cobro `card_show` sin compra debía mandar alerta interna por correo (E2b parte 2 dice que ya la manda): confirmarlo.
- (l) Si ninguna de las 7 variantes del QR se lee, el correo sale con la primera. La enmienda de E2 debe dejar UN aviso en el registro por compra (CSB-54) y la frase «Si tu QR no se lee en la puerta, di tu nombre o tu número de compra.» en todo correo de boletos: confirmarlo en HTML y en texto.
- (m) El correo de boletos no lleva llave de idempotencia del proveedor: un corte después de que el proveedor aceptó puede duplicarlo.
- (n) `check` responde `void` para un boleto reservado de compra pendiente cuando el evento está cancelado (CSB-41; el caso de prueba llega con la enmienda de E2).
- (o) El reenvío busca DESPUÉS de responder y nadie lo espera: si el proceso muere ahí se pierde, y ya gastó 1 de las 3 del buzón.
- (p) Un boleto de un evento ya pasado de este mismo año sigue diciendo «Pagado» hasta fin de año (así lo dice el anexo, línea 44).
- (x) y (y) QR de la web: misma lista y orden de variantes que el servidor; la elección corre en el hilo principal del navegador (medido por `frontend`: mediana 14 ms y p95 20 ms para 6 boletos, aquí). CSB38-ESCALA (la lectura solo está asegurada a 8 px por módulo): lean qué decidió el arquitecto. Con cámara o celular real: NO MEDIDO por nadie.
- Para decodificar el PNG del correo: `PURE_BARCODE` o el lector por omisión de `@zxing/library`. Destinatarios internos: variable `CARD_SHOW_INTERNAL_RECIPIENTS`.

## Liga de «Comprar antes de abrir», interruptores y panel
- (r) La liga de prueba no se puede revocar (solo rotando el secreto de enlaces) y con ella se compra DE VERDAD durante 24 h; `POST /admin/card-show/preview-link` no deja bitácora. El servidor refleja en CORS las cabeceras pedidas (`backend/src/cors.ts:39`): probar `X-CS-Preview` desde un navegador real contra un servidor de otro origen.
- (s) `ignoringSwitchAndOpening` pone la apertura en la época: probar la liga con un evento SIN ventana de venta completa.
- (f) CSB-46 en navegador real con cookies aceptadas: ninguna petición saliente lleva el token de la liga.
- (j) y (k) Si el servidor rechaza prender el Pase sale un aviso genérico que no dice qué falta; en el evento, «No se prendió. Falta…» sale ARRIBA del interruptor.
- (g) «Guardar Pase anual» manda siempre `onlineSalesEnabled`: con E3 ya construido, confirmar que guardar con el mismo valor no prende ni apaga nada.

## Asistentes, descargas y datos personales
- (u) La búsqueda de asistentes usa `contains` sobre el nombre normalizado: rendimiento con miles, NO MEDIDO. (v) El CSV sale sin paginar.
- (aa) En la prueba C-EQ-1, el eje `purpose` de la descarga de asistentes no cambia el archivo, solo la bitácora, y la prueba lo observa con un enganche nuevo (`observa`) que añade la finalidad guardada a la respuesta; además vacía el cubo del límite de 10 por hora antes de cada petición. ¿Mide lo que debe?
- La descarga nunca lleva correo ni celular de los asistentes (13 columnas exactas); el operador recibe 403 en todo §11.
- (dd) Ficha de contacto: la LISTA de contactos cuenta solo compras hoy `paid` (`card-show-contacts.service.ts`, `loadIndex`) y la FICHA lista toda compra con `paidAt`, con sufijo «· Devuelta», «· En disputa» o «· Cancelada» (ratificado por el arquitecto): quien devolvió su única compra deja de salir como comprador en la lista y su ficha la sigue enseñando. ¿Es coherente para el dueño?

## Finanzas (E4)
- (bb) Con IVA del Card Show en negativo, la nota del estado dice «Las devoluciones del Card Show restan {amount} de IVA.» y `amount` es el NETO del periodo: si en ese periodo también hubo cobros del Card Show, las devoluciones restaron más que esa cifra. ¿Se entiende o engaña?
- (cc) Visto por el arquitecto al leer, ANTERIOR a este lote y sin prueba: la tabla por orden del bloque «IVA cobrado» lista pedidos devueltos y con contracargo que la cifra de arriba no suma (`backend/src/modules/admin/admin.service.ts:2050-2055`). Va con la fila `IVA-REEMBOLSO-DOBLE-RESTA`; no es hallazgo del lote.
- La pantalla se construyó contra respuestas de prueba: recorrerla contra el servidor real de E4 (sección «Card Show», los dos renglones bajo «Resultado neto», nota de IVA).
- El conector de lectura (`/lectura/finanzas`, REST y MCP) pasa a enseñar los totales del Card Show: confirmar que solo viajan números (CSB-64).
- Fallo ANTERIOR que NO es de este lote (fila `IVA-REEMBOLSO-DOBLE-RESTA`): el reporte de IVA de la tienda parece restar dos veces un pedido devuelto entero. El servidor de E4 lo mide en su Paso 0; no lo cuenten como hallazgo del lote.
- (ee) `pnlReport` lee el Card Show dos veces por informe (una directa y otra dentro de `ivaReport`): son dos lecturas separadas. Si entra una devolución entre las dos, `cardShow.ivaCents` y `statement.iva` del mismo informe no cuadran por un instante; y son dos barridos de todas las compras del periodo. ¿Importa con miles de compras? NO MEDIDO.
- (ff) La descarga de IVA gana renglones `mesa:<slug>:<n>` y no escapa celdas: confirmar que el `slug` de un evento no puede traer coma, comillas ni salto de línea.
- (gg) ¿Dependen del resto de la base? CSB-63 afirma cifras exactas de marzo de 2050 y un archivo exacto; CSB-56 usa febrero y marzo de 2023; CSB-64 revoca TODAS las llaves vivas del conector antes de emitir la suya. Correr el archivo solo, y después de otras suites, y decir si cambia.
- (hh) Comisión estimada (compra con tarjeta sin comisión recibida, y pago no honrado): se calcula con los diales de HOY, así que mover el dial cambia meses pasados mientras siga estimada. Es la misma regla de la tienda (`makeStripeCostOf`); decir si el dueño lo vería como un número que «se mueve solo».
- (ii) El faltante de caja baja «Cobrado (con IVA)» pero no baja el IVA (contrato E4 §3: sin desglose). Confirmar que la pantalla no lo presenta como IVA devuelto.
- (jj) Ficha de contacto (ratificado sin cambio de código, `docs/DECISIONES.md`, final de «§CARDSHOW-E4»): `sources` y `attendee` cuentan CUALQUIER compra ligada, y la ficha solo lista las que tienen `paidAt`. El arquitecto lo deja porque solo se ligan compras `paid` y `paid` nace con `paidAt`. ¿Hay algún camino que deje `status = paid` sin `paidAt` (cobro del mostrador, datos de antes de la migración, una siembra)? Si lo hay, ese contacto sale como comprador y sin compra a la vista.
- (kk) Los otros dos puntos ratificados ahí mismo: el error de QR ilegible sale por cada envío aceptado (un reenvío lo repite; tope de 3 por hora por buzón) y la comisión de un pago no honrado se queda en el mes de su primera fila `auto` aunque esa fila esté revertida. Están decididos; si al medir ven que le mienten al dueño o le cuestan dinero, díganlo.
- (ll) Viene en camino OTRO lote que cambia la vista previa del enlace y el bloque «antes de anunciar» de `/card-show` (rama `claude/cardshow-fechas-2027`: las tres fechas de 2027, 17 y 18 de abril, 21 y 22 de agosto, 27 y 28 de noviembre). En esta rama `card-show/layout.tsx`, `layout.test.tsx` y `public/card-show/og.png` se van a sustituir al unir: no cuenten como hallazgo que la vista previa no traiga fechas. Sí cuenten cualquier pantalla de compra o correo que CONTRADIGA esas tres fechas o que diga diciembre de 2026 o «Entrada libre».
- (mm) El detector de secretos de la CI (gitleaks) marcó una constante de prueba inventada en `frontend/src/app/card-show/comprar/BuyClient.preview.test.tsx` (commit `0c42aa8b`, línea 30). Si al revisar ya hay una exención en `security/gitleaks.toml` para ese hallazgo, `seguridad-lead` comprueba que sea ESTRECHA (ese commit, ese archivo, esa regla) y que una llave de verdad en un archivo de pruebas siga saliendo roja. Y barrer el resto del lote: ¿hay más constantes con forma de llave en pruebas o en fixtures?
