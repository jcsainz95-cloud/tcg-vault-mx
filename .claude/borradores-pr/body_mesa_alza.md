<!-- BORRADOR. No abrir la PR sin sustituir cada «AL ABRIR» por lo medido. Puesto al día el 27-dic: código `e9a80dbb` (criterios 1 a 20 y el arreglo a tamaño de teléfono); calidad `68d9674f` (APROBADO CON OBSERVACIONES) y seguridad `33fcee72` (SEGURIDAD APROBADO, CALIDAD CON OBSERVACIONES), las dos sobre `e9a80dbb` y sin nada que condicione; CI de `e9a80dbb` 51 de 51 en verde. Los textos entre «» están leídos en el archivo de textos de la rama. Título previsto: «Mesa de compra: ver la cifra antes de pagar de más, y tope del operador al aprobar». Quedan «AL ABRIR»: la liga de la pregunta en la #229, la carpeta de la base de datos contra lo publicado ese día, los números de las publicaciones anteriores y las revisiones automáticas de la cabeza de la PR. -->

## De dónde sale esto

No es un pedido tuyo. Al revisar «Cartas con patrón en la mesa de compra», calidad y seguridad encontraron dos huecos en «Solicitudes de venta» que ya existían antes de ese cambio, y al leer el código de la mesa salió un tercero. En aquella publicación te pregunté si un alza por encima del tope del operador debía pasar por ti, con «Sí» por defecto: esto es ese arreglo. (AL ABRIR: confirmar que esa pregunta salió en el texto publicado y poner su liga.) Además, al revisar la mesa de compra (turno 7), calidad anotó que una pantalla sin refrescar podía retirar la baja que otra persona acababa de proponer; se arregla aquí porque es la misma pantalla y el mismo botón.

## El problema

Pasa cuando lo que llega es una versión que vale MÁS que la pactada con el vendedor:

1. **Se paga de más sin ver la cifra.** El botón decía «Aprobar al pactado» y la barra enseñaba el depósito de antes, pero al tocarlo quedaba aprobado el valor de la versión que llegó. Medido por calidad en navegador con datos de prueba: una carta pactada en MX$20.80 quedó aprobada en MX$300.
2. **El tope del operador no se miraba al aprobar.** Ese tope solo se comparaba al enviar la oferta. Medido por seguridad con datos de prueba: con un tope de MX$20, una cuenta de operador dejó aprobada en MX$4,500 una carta pactada en MX$16.67.
3. **La carta marcada «No llegó» que sí llega, en una versión más cara,** se pagaba al valor de esa versión sin avisar (leído en el código).

Y un cuarto caso, que no es pagar de más:

4. **Una pantalla sin refrescar podía retirar una baja que nadie había visto en ella.** Si una persona proponía una baja de precio, o le cambiaba el monto, mientras otra tenía abierta la misma solicitud, el «Aprobar» de la segunda retiraba esa baja y dejaba la carta al precio pactado. Medido por calidad con datos de prueba: 15 de 15 veces. Nunca pagó más que lo pactado con el vendedor.

## Lo que te toca a ti

1. Publicar con tu botón, de preferencia cuando nadie esté aprobando cartas en la mesa (ver «Límites conocidos»).
2. Si quieres cambiar alguna de las cuatro respuestas del final, dímelo; si no contestas, rige lo que está entre paréntesis.
3. Después de publicar, cuando apruebes algo que vale más que lo pactado, la pantalla te va a enseñar la cifra y a pedirte que marques una casilla («Leí la cifra: quiero pagar (la cifra).») antes de dejarte aprobar. Es a propósito.
4. **Si una carta queda esperando tu aprobación, decídela antes de 30 días de recibido el paquete** (ver el primer punto de «Límites conocidos»).

## Qué entra

- **El botón ya no dice «al pactado»** cuando la versión o el idioma que eliges es distinto del que declaró el vendedor: dice «Aprobar lo que llegó».
- **Primero ves la cifra, marcas que la leíste y después pagas.** El primer toque no guarda nada. La fila avisa «Llegó una versión que vale más: por esta carta se pagarán (la cifra) (pactado (la cifra))» y la barra de pago enseña cuánto se depositaría si apruebas el alza. El botón pasa a decir «Aprobar y pagar (la cifra)», pero queda apagado hasta que marques la casilla «Leí la cifra: quiero pagar (la cifra).»; solo entonces otro toque lo guarda. Es para que un doble toque rápido no guarde el alza sin que nadie haya leído la cifra. Medido con datos de prueba el 27 de diciembre: calidad probó doble toque, doble Enter y Enter sostenido, y 300 de 300 veces salió un solo envío y no se guardó nada; con ráfagas de 3 a 5 toques, 348 de 348 sin guardar ni pagar. Seguridad: 0 de 90 guardados (con la versión anterior, 60 de 90) y 0 de 600 en un barrido de 2 a 5 toques. Si la cifra cambia entre un toque y otro, la casilla vuelve a salir sin marcar. Vale para todas las cuentas, también la tuya. La carta queda marcada «Aprobada por lo que llegó».
- **El tope del operador también cuenta al subir un pago.** Es el mismo tope que al ofertar. Si el alza hace que la solicitud pase de ese tope, no se guarda nada y la pantalla le dice a quien atiende cuánto se pagaría, cuál es su límite y «No se guardó nada: pídele al dueño que la apruebe». Tú lo terminas abriendo la solicitud, eligiendo la versión y aprobando con la confirmación.
- **Si ya habías autorizado una oferta por encima del tope,** cualquier alza posterior de una cuenta de operador también pasa por ti (pregunta 2).
- **La «Bitácora de auditoría»** guarda en cada aprobación quién fue, qué versión llegó, lo pactado, lo aprobado y cuánto subió.
- **Si la carta cambió mientras la mirabas, no se guarda nada.** La mesa se actualiza sola y lo avisa en la fila: «Esta carta cambió mientras la mirabas y no se guardó nada. Ya se actualizó: revísala antes de volver a decidir.» Si con el cambio la solicitud salió de la pestaña que tienes abierta, la advertencia sale arriba de la lista: «No se guardó nada: la carta cambió mientras la mirabas y su solicitud ya no está en esta pestaña. Revisa dónde quedó antes de volver a decidir.» Nunca reenvía por su cuenta.
- **La «Bitácora de auditoría» de «Bajar precio»** anota el monto y el motivo que de verdad quedaron guardados, no los que se enviaron.
- Aplica igual con «Precios con evidencia» en «Apagada», «Vigilando» o «Activa» (seguridad lo atacó en los tres modos).

## Qué no cambia

Cuánto se cotiza, cuánto se ofrece y cuánto vale cada versión. Aprobar al pactado, bajar un precio, rechazar una carta o marcar «No llegó» siguen igual. La compra «en persona» no cambia (ya tenía su tope).

Medido con datos de prueba: calidad comparó lo que no es alza contra la versión anterior y dio igual 45 de 45 veces. Seguridad corrió 240 secuencias al azar (1,897 actos) contra la versión anterior: dicho por él, sin alzas solo cambian 7 de 210 secuencias (todas, frenos legítimos al operador por su tope) y las alzas hechas con la cuenta del dueño dan lo mismo 1,644 de 1,644 veces.

## Base de datos

Sin cambios de estructura ni migración: la carpeta de la base de datos de la rama no tiene diferencias (medido el 26 de diciembre). AL ABRIR: volver a medirlo contra lo publicado ese día.

## Dinero

- Todo en centavos enteros. Este cambio solo añade frenos: no abre ningún camino nuevo para pagar más.
- El tope se compara con el total de la solicitud contando TODAS las alzas, y nunca descuenta lo que se rechace o se baje en otra carta: el orden en que se aprueben no lo rodea.
- **Lo que atacó seguridad, con datos de prueba (dicho por él):** con cuenta de operador intentó pasar de su tope aprobando, ajustando, recibiendo (todo junto o carta por carta), con «No llegó», partiendo el alza en varias, rechazando o bajando otra carta, y con una oferta que ya estaba sobre el tope: siempre se frenó sin guardar nada. 13 confirmaciones ausentes o falsificadas: ni un centavo guardado. Dos alzas a la vez desde dos ventanas, 130 de 130 veces: una pasa y la otra se frena. Un alza contra un «Bajar precio» simultáneo, 130 de 130: una de las dos se rechaza limpia. 240 secuencias al azar, 1,897 actos: 0 pagos por encima de lo permitido.

## Cómo se revierte

Revirtiendo esta publicación. No hay datos que deshacer.

## Qué revisar en la tienda después de publicar

1. Abre «Solicitudes de venta» › «Verificando». En una carta sin aprobar, bajo «Idioma recibido», elige uno distinto del que dice «declarado»: el botón «Aprobar al pactado» debe cambiar a «Aprobar lo que llegó». **No toques el botón**; recarga la página para dejarla como estaba. (Camino dicho por calidad, que lo recorrió en navegador con datos de prueba.)

## Límites conocidos

- **Una carta que espera tu aprobación más de 30 días cierra sola la solicitud.** Si un operador no puede aprobar una carta por su tope, queda esperándote. A los 30 días de recibido el paquete, el cierre automático da la solicitud por abandonada: lo que ya estaba aprobado no se puede pagar desde el sistema ni reabrir, y no sale ningún correo al vendedor (medido por seguridad con datos de prueba, 1 de 1). Ya pasaba con cualquier carta sin decidir; este cambio añade un motivo más para que una carta espere. Lo corrige el cambio siguiente (turno 10). Mientras tanto: decide antes de 30 días.
- **Tu tienda real no la pudimos ver.** Si no tienes cuentas de operador, la parte del tope no te cambia nada hoy; la confirmación de la cifra sí la verás tú. Lo que ya estaba aprobado y sin pagar no se vuelve a revisar: mira el depósito antes de pagar.
- **No hay aviso automático** cuando una solicitud queda esperándote por pasar del tope: te lo tiene que decir quien atiende. Mientras tanto esa solicitud no se paga (pregunta 3).
- **Identificación (INE) y máximo por solicitud cuando el total sube por un alza: no entran aquí.** Hoy se revisan al cotizar y al ofertar, no al aprobar; seguridad confirmó que tu cuenta puede pagar un alza sin INE o por encima del máximo por solicitud (2 de 2 en pruebas; ya pasaba antes). Van en el cambio siguiente (turno 10). Mientras tanto: antes de pagar una solicitud que subió, compara el total con lo cotizado; si pasa de tu umbral de INE, revisa que el vendedor la tenga en su expediente.
- **Publica cuando nadie esté aprobando en la mesa.** La pantalla y el servidor se actualizan por separado y tardan un par de minutos. Con una pestaña vieja abierta, aprobar un alza da un error (en inglés) hasta recargar, y tampoco aplica el freno de «la carta cambió mientras la mirabas». Si la pantalla nueva llega antes que el servidor nuevo, durante ese rato un alza se paga como hoy, sin enseñar la cifra. Dicho por calidad y seguridad, comparando las dos versiones. Tras publicar: espera unos minutos y recarga la mesa.
- **Alza después de una baja.** Si a una carta se le propuso una baja y luego se aprueba por una versión que vale más, el correo que ya recibió el vendedor dice la cifra de la baja y se le paga la del alza (en la prueba de calidad: el correo decía MX$20.80 y se pagaron MX$300.00).
- **«Bajar precio» al mismo tiempo que otra persona aprueba un alza** responde con un error del servidor en parte de los intentos (10 de 40 en la prueba de calidad; antes de este cambio, 3 de 40). No se guarda nada: se repite la acción. Anotado con fecha 31 de enero.
- **Dos avisos a la vez.** Si ya había salido el aviso verde «La solicitud … ya está lista para pagar» y después aparece la advertencia de que la carta cambió, se ven los dos. El verde es cierto; manda la advertencia.
- **Un doble toque muy rápido puede marcar la casilla sin querer.** El segundo toque a veces cae sobre «Leí la cifra» y la marca (seguridad: 48 de 600 intentos; calidad: 12 de 132). No guarda nada: para pagar hace falta otro toque sobre el botón, que dice la cifra. Anotado con fecha 31 de enero.
- **La casilla queda debajo de «Bajar precio», «No aceptar» y «No llegó»,** y junto al botón apagado nada dice por qué lo está; con teclado son 7 pulsaciones. Anotado con fecha 31 de enero.
- **La cifra del aviso no se refresca sola** mientras lo tienes a la vista. Si cambió, al aprobar no se guarda nada y la pantalla te enseña la nueva con la casilla sin marcar (medido por calidad, 12 de 12).
- De las observaciones menores de la primera revisión, la de buscar un folio de otra etapa tras «la carta cambió» quedó corregida (medido por calidad).
- Observación menor de calidad de código, sin efecto a la vista (anotada con fecha 31 de enero).

## Preguntas para ti (no frenan; rige lo que está entre paréntesis)

1. ¿Un alza que pasa el tope de quien atiende debe pasar por ti? (Sí)
2. Si ya autorizaste una oferta por encima del tope, ¿cualquier alza posterior también pasa por ti, aunque sea chica? (Sí)
3. ¿Quieres un correo automático cuando una solicitud quede esperándote por esto? (No por ahora; sería un cambio aparte)
4. Para el cambio siguiente: si llega algo que vale más y la solicitud pasa del máximo por solicitud, ¿puedes pagarlo tú confirmando la cifra? (Tú sí, el operador no. La INE se exige siempre)

## Orden

Es el turno 9. Va después de los paneles (AL ABRIR: los números de las anteriores).

## Revisiones

- **Calidad (qa), 26 de diciembre:** dicho por ella: aprobado con observaciones; nada condiciona publicar. Contra servidor y tienda reales de prueba: los 19 criterios del diseño conformes; los 12 textos coinciden con el diseño; pruebas de la mesa de alzas 36 de 36 en 3 corridas; 5 conjuntos vecinos 189 de 189; pruebas chicas de compra 1,692 de 1,692; pruebas de la pantalla 507 de 507; 5 de 5 fallos sembrados a propósito detectados. Observación media: con la carta pegada a la barra de pago, tras el primer toque la barra tapaba el botón «Aprobar y pagar» y su aviso. **Arreglada antes de publicar:** tras el primer toque la página se desplaza lo justo para que el aviso y la casilla queden a la vista sobre la barra de pago; calidad lo midió en navegador en tres tamaños (390×844, 1280×720 y 1280×900), en español y en inglés: botón, aviso y casilla a la vista 60 de 60 veces.
- **Seguridad y calidad de código (seguridad-lead), 26 de diciembre:** dicho por él: seguridad aprobada con observaciones y calidad de código aprobada con observaciones; nada condiciona publicar. Lo atacado está en «Dinero». Observación media: el cierre automático a 30 días (primer punto de «Límites conocidos»; pidió avisártelo aquí). No midió: la tienda en navegador, un cambio de modo de «Precios con evidencia» a media operación, ni producción.
- **Pasadas cortas sobre la casilla y el arreglo de pantalla, 27 de diciembre:** calidad, dicho por ella: aprobado con observaciones, nada condiciona publicar; contra servidor y tienda reales de prueba, marcar y aprobar guarda la cifra del aviso 36 de 36 veces (ratón, dedo y teclado), y con el tope del operador no sale casilla, 12 de 12. Seguridad, dicho por él: seguridad aprobada y calidad de código aprobada con observaciones, nada condiciona; el servidor no cambió y la cifra solo se envía después de marcar la casilla. Las observaciones menores de las dos están en «Límites conocidos». No midieron: lector de pantalla, contraste ni un teléfono real.
- **Revisiones automáticas:** la versión con el arreglo pasó 51 de 51, incluida la de pantalla que antes fallaba a tamaño de teléfono (el navegador de esas revisiones no desplazaba la página como el de las pruebas locales; se cambió la forma de desplazar; la razón interna del navegador no se midió). AL ABRIR: las de la cabeza de la PR.

🤖 Generated with [Claude Code](https://claude.com/claude-code)

https://claude.ai/code/session_01S6V7FxVDCBhLduwdp4Jv4R
