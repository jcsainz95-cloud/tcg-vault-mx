<!-- BORRADOR DEL PAQUETE 2 «Mesa de compras» (27-dic). Funde `body_mesa_version.md`, `body_consolas_ancla.md`, `body_mesa_alza.md` y `body_mesa_alza_total.md`. Rama `claude/mesa-alza-total`; unión con lo publicado hasta la 231 = `1a3978d4` (padres `441de78f` y `704fc4ef`). Las frases entre «» están leídas en el archivo de textos de esa unión (27-dic). ANTES DE ABRIR: unir lo que publique la 232, sustituir cada «AL ABRIR» por lo medido y quitar este comentario. Título: «Mesa de compra: versión sin precio, la cifra antes de pagar de más, INE si el total sube, y paneles que dicen lo que la tienda paga (4 trabajos en una publicación)». -->

## De dónde sale esto

Ninguno de los cuatro es un pedido tuyo: salieron de las revisiones de calidad y de seguridad de publicaciones anteriores. Son cuatro arreglos de la misma zona, lo que la tienda paga cuando compra cartas, y van juntos porque el 27 de diciembre dijiste «Sí, que los junten». Cada uno pasó sus propias revisiones de calidad y de seguridad.

1. **Versión sin precio y «No llegó» que sí llega.** Lo encontró calidad al revisar el cuarto arreglo de «Precios con evidencia».
2. **Paneles que dicen lo que la tienda paga.** Lo vieron el arquitecto y seguridad en esa misma revisión.
3. **Ver la cifra antes de pagar de más, y tope del operador al aprobar.** Te lo avisé en la [PR 229](https://github.com/jcsainz95-cloud/tcg-vault-mx/pull/229), donde te pregunté si un alza por encima del tope del operador debía pasar por ti, con «Sí» por defecto.
4. **Si el total sube: identificación (INE) y máximo por solicitud.** Lo encontró seguridad al revisar el trabajo 3.

Los trabajos 1 y 2 son dos de las condiciones que te puse antes de pasar «Precios con evidencia» a «Activa». Todavía faltan otras: te aviso cuando estén.

## Lo que te toca a ti

1. Publicar con tu botón, de preferencia cuando nadie esté aprobando cartas en «Solicitudes de venta» (ver «Límites conocidos»).
2. Si quieres cambiar alguna respuesta de «Preguntas», dímelo; si no contestas, rige lo que está entre paréntesis.
3. Después de publicar verás dos cosas que son a propósito:
   - Al aprobar algo que vale más que lo pactado, la pantalla te enseña la cifra y te pide marcar una casilla («Leí la cifra: quiero pagar (la cifra).») antes de dejarte aprobar.
   - Si con esa alza la solicitud llega a tu umbral de INE y el vendedor no la tiene en su expediente, la carta no se aprueba: la pantalla te lo dice y te deja pedírsela con un toque más.

## Qué entra

### 1. Mesa de compra: versión sin precio y «No llegó» que sí llega

**El problema.** (a) Solo con «Precios con evidencia» en «Activa»: si llegaba una versión de la carta para la que no hay precio, «Aprobar al pactado» no dejaba seguir y la única salida era «Carta distinta», aunque fuera la misma carta en otra versión. (b) En cualquier modo: una carta marcada «No llegó» que después sí llega, en una versión que vale menos, se pagaba como lo declarado. En las pruebas: MX$370.80 por una carta que, como llegó, valía MX$315.18 (en español) o MX$61.12 (de liga).

**Qué cambia.**
- **Versión sin precio:** la fila lo explica («No hay precio para la versión que llegó. Si es la misma carta en otra versión, usa «Bajar precio»: escribe lo que pagas por ella y el vendedor decide. Si es otra carta, usa «Carta distinta».»). Quien atiende teclea lo que la tienda paga por esa versión; siempre es menos que lo ofrecido; el vendedor recibe la propuesta y decide en 7 días. Nada se paga sin su «sí». Solo aparece con «Precios con evidencia» en «Activa».
- **«No llegó» que sí llega:** la fila vuelve a pedir que elijas qué llegó y sin elegir no deja aprobar. Si lo que llegó vale menos, se le manda la baja al vendedor: si acepta, se paga lo que vale lo que llegó; si rechaza o no contesta en 7 días, la carta queda rechazada y lista para que la recoja. Aplica en todos los modos.
- **Pago:** con una baja esperando la respuesta del vendedor no se puede pagar la solicitud. Ya era así; ahora se comprueba también en el último instante antes de pagar.
- **Correo nuevo cuando cambia el motivo:** si ya le habías propuesto bajar por el estado de la carta y además llegó otra versión sin precio, el vendedor recibe un correo nuevo y vuelve a tener 7 días, aunque la cifra sea la misma. Pasa una sola vez.
- **Si el precio aparece mientras lo tecleas** (o cambia el modo de «Precios con evidencia»): no se envía nada y la pantalla lo dice: «No se envió nada: el precio escrito a mano ya no aplica a esta carta. Cancela y aprueba la carta otra vez.»
- **Baja hecha desde «Por pagar»:** la solicitud sale de esa pestaña porque vuelve a esperar al vendedor; un aviso arriba lo dice («… la baja se envió al vendedor, que decide en 7 días. La solicitud volvió a «Verificando».») con el botón «Ir a «Verificando»».
- **Dos personas sobre la misma carta en el mismo instante** (una baja el precio y otra la aprueba con una petición hecha por fuera de la pantalla): en la prueba se pagaron MX$370.80 por una carta que valía MX$30.00. Ahora el segundo movimiento se rechaza y la solicitud no se puede pagar mientras la baja siga abierta. Con la pantalla no pasó ninguna vez (0 de 200). **Una variante de este caso existe hoy en lo publicado** (medido por seguridad en una copia local de lo publicado, no en tu tienda: 34 de 100); publicar esto la cierra.

### 2. Paneles que dicen lo que la tienda paga

**El problema.** Solo con «Precios con evidencia» en «Activa» y en cartas sin precio comprobado: (a) los bounties que la tienda tiene en pausa para el vendedor se veían activos en el binder, en «Bounties» y en la mesa de decisión; (b) «Comprar», «Alta por lote» y el alta por foto proponían, o anotaban solos, un costo calculado sobre el mercado sin comprobar. El servidor no paga a nadie con ese número; el riesgo era que tú compraras a mano guiándote por él.

**Qué cambia.**
- **Bounties:** el de una carta sin precio comprobado se ve «EN PAUSA». En «Bounties» la fila conserva bajo «PAGAMOS» el precio que le pusiste y debajo dice «El bounty no paga · sin precio comprobado». El encabezado del grupo los cuenta y explica: «Están encendidos y no pagan premium. Los que están en pausa vuelven solos; rebasados y sin precio piden una decisión.» No tienes que hacer nada con los pausados.
- **«Comprar» y «Alta por lote»:** el costo que se propone sale del precio comprobado. Si no lo hay, sale tu precio a mano con una nota; y si tampoco, el campo queda vacío con una frase que lo explica y no deja guardar sin que escribas lo que pagaste.
- **Alta por foto:** con tu cuenta y sin precio comprobado, te pide teclear el costo. Con cuenta de operador esa carta no se guarda y la pantalla dice «Sin precio comprobado: súbela con «Alta por lote» y escribe lo que pagaste.»; las demás cartas de la tanda sí se guardan (calidad: de 5, se guardaron 4).
- **Cartas en español:** primero se topa con el precio comprobado y después se aplica el porcentaje de español (antes se podía anotar de más).
- **Tu precio a mano** ya no se pierde en «Comprar» cuando la carta no tiene precio de mercado.
- El costo de las cartas con patrón dadas de alta por foto, que salió al construir este trabajo, ya lo publicaste aparte en la [PR 224](https://github.com/jcsainz95-cloud/tcg-vault-mx/pull/224).

### 3. Ver la cifra antes de pagar de más, y tope del operador al aprobar

**El problema.** Cuando llega una versión que vale MÁS que la pactada: (a) se pagaba de más sin ver la cifra: el botón decía «Aprobar al pactado» y al tocarlo quedaba aprobado el valor de la versión que llegó (calidad, con datos de prueba: una carta pactada en MX$20.80 quedó aprobada en MX$300); (b) el tope del operador solo se miraba al enviar la oferta, no al aprobar (seguridad, con datos de prueba: con tope de MX$20, una cuenta de operador dejó aprobada en MX$4,500 una carta pactada en MX$16.67); (c) la carta marcada «No llegó» que sí llega en una versión más cara se pagaba a ese valor sin avisar. Y un caso que no es pagar de más: (d) una pantalla sin refrescar podía retirar la baja que otra persona acababa de proponer (calidad: 15 de 15 veces; nunca pagó más que lo pactado).

**Qué cambia.**
- **El botón dice «Aprobar lo que llegó»** cuando la versión o el idioma que eliges es distinto del declarado.
- **Primero ves la cifra, marcas que la leíste y después pagas.** El primer toque no guarda nada. La fila avisa «Llegó una versión que vale más: por esta carta se pagarán (la cifra) (pactado (la cifra)).» y la barra de pago enseña cuánto se depositaría. El botón pasa a decir «Aprobar y pagar (la cifra)», apagado hasta que marques «Leí la cifra: quiero pagar (la cifra).». Vale para todas las cuentas, también la tuya. Si la cifra cambia entre un toque y otro, la casilla vuelve a salir sin marcar.
- **El tope del operador también cuenta al subir un pago.** Si el alza hace que la solicitud pase de ese tope, no se guarda nada y la pantalla le dice a quien atiende cuánto se pagaría, cuál es su límite y «No se guardó nada: pídele al dueño que la apruebe.» Tú lo terminas abriendo la solicitud y aprobando con la confirmación. Si ya habías autorizado una oferta por encima del tope, cualquier alza posterior de un operador también pasa por ti.
- **Si la carta cambió mientras la mirabas, no se guarda nada** y la fila lo avisa: «Esta carta cambió mientras la mirabas y no se guardó nada. Ya se actualizó: revísala antes de volver a decidir.» Nunca reenvía por su cuenta.
- **La «Bitácora de auditoría»** guarda en cada aprobación quién fue, qué versión llegó, lo pactado, lo aprobado y cuánto subió; y en «Bajar precio», el monto y el motivo que de verdad quedaron guardados.

### 4. Si el total sube: INE y máximo por solicitud

**El problema.** Cuando lo que llega vale más y por eso sube el total de la solicitud: (a) la INE solo se revisaba al cotizar y al ofertar: un vendedor podía declarar versiones baratas, mandar las caras y cobrar por encima de tu umbral de INE sin tenerla en su expediente (seguridad lo confirmó con datos de prueba, 2 de 2, con la cuenta del dueño); (b) el máximo por solicitud tampoco se volvía a mirar; (c) una carta que quedaba esperando más de 30 días cerraba sola la solicitud; (d) una oferta podía salir con la INE del vendedor rechazada.

**Qué cambia.**
- **Si el total sube y hace falta la INE, se exige a todos, también a tu cuenta.** «Tener INE» es tener las dos fotos guardadas en el expediente y que no esté rechazada.
- **El primer toque no guarda nada ni le avisa al vendedor.** La fila dice «Esta carta se pagaría en (la cifra) (pactado (la cifra)) y la solicitud sumaría (el total): falta la INE del vendedor en su expediente. No se guardó nada y este toque no le envió ningún aviso.» Para seguir marcas «Leí la cifra: confirmo (la cifra) y pido su INE. Si ya la subió, se guarda ese monto.» y tocas «Confirmar (la cifra) y pedir su INE».
- **Solo entonces se le pide la INE al vendedor:** UN correo por solicitud («TCG HUNT — Necesitamos tu identificación», sin cifras ni topes, con el botón «SUBIR MI IDENTIFICACIÓN») y un aviso en su cuenta. La fila queda diciendo «La carta no se aprobó: falta la INE del vendedor. Quedó pedida en su cuenta; cuando la suba, vuelve a aprobar.» Si el correo falla se reintenta solo, hasta 3 intentos por solicitud.
- **Con la INE rechazada** no hay botón: «… la INE del vendedor está rechazada. No se guardó nada. Cuando la vuelva a subir, aprueba otra vez.»
- **Máximo por solicitud:** si el alza lo pasa, una cuenta de operador no puede aprobarla. Tú sí, viendo las dos cifras: el aviso añade «Además, la solicitud contaría (el total) y pasa el máximo por solicitud de este vendedor ((el tope)). Si confirmas, lo autorizas tú.»
- **La carta frenada espera sin fecha límite** y las demás cartas de la solicitud se pueden decidir: el cierre automático a 30 días ya no da por abandonada una solicitud que tiene un alza frenada mientras le quede una carta sin decidir.
- **Una oferta no sale si la INE del vendedor está rechazada y la solicitud la requiere** (también al autorizar una oferta).
- **En la cuenta del vendedor, «Verificación de identidad»:** tu sistema borra las fotos de la INE al cumplirse el periodo de retención, pero la cuenta le seguía diciendo que no hacía falta nada. Ahora, si no hay fotos guardadas, lee «Sin INE en tu expediente» y puede subirlas. **La subida de la INE no se tocó** (dijiste «no le movamos mas»): solo cambia lo que la cuenta muestra en ese caso.
- **La «Bitácora de auditoría»** guarda cada alza frenada y su motivo.

## Qué no cambia

Lo que la tienda cotiza y ofrece, cuánto vale cada versión y los precios de venta. Una carta normal (llegó y tiene precio) se aprueba igual que hoy; bajar un precio, rechazar una carta, marcar «No llegó», cotizar y pagar siguen igual. La compra «en persona» no cambia. Con «Precios con evidencia» en «Apagada» o «Vigilando», los paneles y la versión sin precio se ven igual que hoy. El vendedor no ve cifras ni topes en ningún aviso nuevo.

Comparado contra lo anterior (dicho por calidad y seguridad, con datos de prueba): en el trabajo 1, 69 de 69 recorridos iguales y 200 secuencias (1,600 actos) sin una diferencia; en el 2, el pago es igual en 480 de 480 casos y hay 0 diferencias con la función apagada o vigilando; en el 3, lo que no es alza dio igual 45 de 45 veces.

## Base de datos

Sin cambios de estructura ni migración. Medido el 27 de diciembre sobre la unión con lo publicado: la carpeta de la base de datos es idéntica a la de tu tienda. AL ABRIR: volver a medirlo en la cabeza de la PR.

## Dinero

- Todo en centavos enteros. Los cuatro trabajos solo restan o añaden frenos: ninguno abre un camino nuevo para pagar más, ni cambia lo que se cotiza, lo que se ofrece ni los precios de venta.
- **Trabajo 1:** el monto tecleado siempre es menor que lo ofrecido y queda en la «Bitácora de auditoría» con la versión que llegó. Seguridad lo atacó (dicho por ella): 300 secuencias al azar (3,981 actos) y 180 carreras, con 0 pagos por encima de lo que llegó sin el «sí» del vendedor y 0 solicitudes pagadas con una baja abierta.
- **Trabajo 2:** cambia qué costo se propone o se anota al dar de alta: nunca sale de un precio sin comprobar. En el alta por foto sigue tu regla del 70 % del mercado, ahora sobre el menor entre el mercado y el precio comprobado. Seguridad (dicho por ella): un bounty en pausa nunca paga más que el precio comprobado (7 de 7).
- **Trabajo 3:** el tope se compara con el total de la solicitud contando todas las alzas y nunca descuenta lo que se rechace o se baje en otra carta: el orden en que se aprueben no lo rodea. Seguridad (dicho por él): con cuenta de operador intentó pasar de su tope por todos los caminos y siempre se frenó sin guardar nada; 13 confirmaciones ausentes o falsificadas, ni un centavo guardado; dos alzas a la vez, 130 de 130: una pasa y la otra se frena; 240 secuencias al azar (1,897 actos), 0 pagos por encima de lo permitido.
- **Trabajo 4:** usa ese mismo total. Seguridad (dicho por él): 750 secuencias al azar (10,500 actos) con 0 alzas guardadas sin INE o por encima del tope; dos alzas a la vez, 30 de 30.

## Cómo se revierte

Revirtiendo esta publicación completa: los cuatro trabajos se construyeron uno encima del otro y no se quitan de uno en uno sin trabajo aparte. Las bajas que ya se hayan enviado siguen su curso (el vendedor las acepta o rechaza y vencen solas a los 7 días) y los costos ya anotados se quedan como estén. **Un cuidado:** si se revierte también la parte que evita el cierre a 30 días, las solicitudes que lleven más de 30 días esperando una INE se cerrarían solas esa misma noche. Si hiciera falta revertir, dímelo y te preparo la reversa dejando esa parte.

## Qué revisar en la tienda después de publicar

0. Espera mi aviso de que el servidor nuevo ya está arriba y recarga «Solicitudes de venta».
1. Una carta normal (llegó y tiene precio) se aprueba igual que antes con «Aprobar al pactado».
2. En «Verificando», en una carta sin aprobar, bajo «Idioma recibido» elige uno distinto del que dice «declarado»: el botón debe cambiar a «Aprobar lo que llegó». **No toques el botón**; recarga la página para dejarla como estaba. (Camino dicho por calidad, que lo recorrió en navegador con datos de prueba.)
3. La próxima vez que una carta marcada «No llegó» sí llegue, su fila debe decir «Marcada «No llegó»: confirma qué llegó.» y no dejar aprobar hasta que elijas «Idioma recibido» y «Versión recibida».
4. Con «Precios con evidencia» apagada o vigilando (el 23 de diciembre me dijiste que la apagaste), «Bounties», «Inventario (editar)» y «Alta y cotizador por foto» deben verse igual que antes. Lo de «EN PAUSA» y lo de la versión sin precio solo se notan en «Activa»: no hace falta que la enciendas para revisar.
5. Lo de la INE solo aparece cuando un alza hace que una solicitud llegue a tu umbral: no hay forma de verlo sin una solicitud real.

No hace falta que pruebes una baja ni un pedido de INE a propósito: «Enviar propuesta al vendedor» y «Confirmar (la cifra) y pedir su INE» le mandan un correo real al vendedor.

## Preguntas (rige la respuesta por defecto si no dices otra cosa)

**Trabajo 1**
1. Cuando llega una versión sin precio, ¿basta con que quien atiende la mesa ponga ese precio (nunca más de lo ofrecido y con el «sí» del vendedor), sin pedírtelo a ti? (Sí)

**Trabajo 2**
2. ¿Impedir que se anote una compra por más de lo que la tienda pagaría hoy? (No)
3. Al crear una pieza nueva para reponer a un cliente, el costo se anota solo al 70 % del mercado (tu regla), aunque ese precio no esté comprobado. ¿Toparlo también con el precio comprobado? (No: nadie paga con esa cifra)

**Trabajo 3**
4. ¿Un alza que pasa el tope de quien atiende debe pasar por ti? (Sí; es lo que te pregunté en la PR 229)
5. Si ya autorizaste una oferta por encima del tope, ¿cualquier alza posterior también pasa por ti, aunque sea chica? (Sí)
6. ¿Quieres un correo automático cuando una solicitud quede esperándote? (No por ahora; sería un cambio aparte)

**Trabajo 4**
7. Si llega algo que vale más y la solicitud pasa del máximo por solicitud, ¿puedes pagarlo tú confirmando la cifra? (Tú sí, el operador no. La INE se exige siempre)
8. Si el vendedor nunca sube su INE, ¿hay fecha límite? (No: la solicitud queda abierta; se puede devolver esa carta y pagar lo demás)
9. Si rechazas una INE cuando ya hay cartas aprobadas, ¿se bloquea el pago? (No en este cambio: tú rechazas y tú pagas)
10. ¿Te sirven el correo, el aviso en la cuenta del vendedor y el aviso de la oferta como están escritos? (Sí)
11. ¿La INE se le pide al vendedor solo cuando alguien confirma la cifra? (Sí)
12. Dijiste «no le movamos mas» a la INE: quien figura «en revisión» o «verificada» pero ya no tiene fotos guardadas, ¿puede ver «Sin INE en tu expediente» y subirlas otra vez? (Sí; subir funciona igual que hoy)
13. ¿Una cuenta de operador puede pedirle la INE al vendedor por un alza que además pasa de su tope? (Sí; la carta igual queda esperándote)

## Límites conocidos

**De cuidado**
- **Publica cuando nadie esté aprobando en la mesa.** La pantalla y el servidor se actualizan por separado y tardan un par de minutos. Con una pestaña vieja abierta, aprobar un alza da un error (en inglés) hasta recargar; y si la pantalla nueva llega antes que el servidor nuevo, durante ese rato un alza se paga como hoy, sin enseñar la cifra (dicho por calidad y seguridad, comparando las dos versiones). Tras publicar: espera mi aviso y recarga la mesa.
- **Pagar no vuelve a mirar la INE ni el máximo por solicitud.** Si rechazas una INE cuando ya hay cartas aprobadas, o si había alzas aprobadas antes de esta publicación, el pago sale igual (pregunta 9). Antes de pagar una solicitud que subió, mira el total.
- **No hay aviso automático para ti** cuando una solicitud queda esperando tu aprobación o una INE: te lo tiene que decir quien atiende (pregunta 6). Y si nadie confirma la cifra, el vendedor no se entera de que le falta la INE (pregunta 11).
- **Lo que nadie intentó aprobar sigue cerrándose a los 30 días** de recibido el paquete, como hoy. Tampoco quedan «en espera», y por eso también se cierran a los 30 días si nadie los decide: una carta que por sí sola pasa del tope mensual y un alza que pasa del máximo por solicitud y que tú no llegas a confirmar (lo anotó seguridad; fecha 31 de enero).
- **«Proveedores» no entra aquí:** con «Precios con evidencia» en «Activa» sigue proponiendo precio y midiendo su tope contra el mercado sin comprobar (en la prueba de seguridad: MX$519.00 por una carta cuyo precio comprobado es MX$148.32). Su arreglo ya está construido y va en una publicación siguiente.
- **En una línea sin oferta, la columna «Pactado» enseña solo el precio de mercado de hoy** (en la prueba de calidad, MX$200) mientras el aviso de la misma pantalla habla de un pactado distinto (MX$900). Ya pasa hoy y no cambia lo que se paga; se corrige aparte, con fecha 15 de enero.
- **El servidor no sabe qué carta hay sobre la mesa:** si quien atiende elige la versión declarada sin serlo, se paga lo declarado.
- **Tu tienda real no la pudimos ver.** No sabemos cuántas solicitudes abiertas quedarían frenadas hoy por una INE rechazada o borrada, ni cuántas cartas están sin precio comprobado. Lo que ya estaba aprobado y sin pagar no se vuelve a revisar: mira el depósito antes de pagar.

**Menores (anotados con fecha 31 de enero; ninguno hace pagar de más)**
- Alza después de una baja: el correo que ya recibió el vendedor dice la cifra de la baja y se le paga la del alza (en la prueba: el correo decía MX$20.80 y se pagaron MX$300.00).
- «Bajar precio» al mismo tiempo que otra persona decide o aprueba un alza sobre la misma carta puede responder «no se pudo completar» (10 de 40 en la prueba de calidad); no se guarda nada a medias y al repetir queda bien. Ese aviso hoy sale en inglés.
- Un doble toque muy rápido puede marcar la casilla sin querer (seguridad: 48 de 600; calidad: 12 de 132). No guarda nada: para pagar hace falta otro toque sobre el botón, que dice la cifra. La casilla queda debajo de «Bajar precio», «No aceptar» y «No llegó», y junto al botón apagado nada dice por qué lo está.
- Si ya había salido el aviso verde «La solicitud … ya está lista para pagar.» y después aparece la advertencia de que la carta cambió, se ven los dos; manda la advertencia.
- La mesa no dice que salió un correo al vendedor ni, al recargar, que la INE ya se pidió. Devuelta la carta, el aviso en la cuenta del vendedor sigue encendido aunque ya nada requiera INE. El rótulo «KYC incompleto» no se entiende (ya estaba). Tras guardar, con teclado, el foco cae al cuerpo de la página.
- La «Nota para el vendedor» le llega por correo, pero su portal no la muestra cuando el motivo es que llegó otra versión (ya era así). No hay límite de correos al vendedor cada vez que se marca «No llegó» y se vuelve a abrir. La «Bitácora de auditoría» no guarda la versión ni el monto cuando se reabre una carta marcada «No llegó».
- Paneles: la «aportación» y la reposición en bóveda siguen anotando el porcentaje del mercado sin comprobar (pregunta 3); con cuenta de operador el alta manual admite cualquier costo (pregunta 2); en cartas en español y en versiones de liga que heredan precio, el panel puede decir unos pesos menos que la cotización (en las pruebas: MX$130.07 contra MX$143.03) y, con precio a mano en español, sale vacío aunque la cotización sí paga; en la foto la pantalla no dice cuál es el precio comprobado; un bounty en pausa con precio a mano no enseña ese precio, que sí se paga; en celular la mesa de decisión se sale de la pantalla (ya pasaba).
- Código, sin efecto a la vista: dos reglas internas están escritas en dos sitios (hoy coinciden); si pedir la INE fallara por dentro, la pantalla podría dar un error genérico en vez del aviso claro (leído en el código, no reproducido); a una parte de un candado le falta su prueba automática propia.

## Orden

Es la publicación siguiente a la [PR 232](https://github.com/jcsainz95-cloud/tcg-vault-mx/pull/232) (AL ABRIR: confirmar que ya está publicada y unida aquí). No depende de ella. Después siguen los boletos del Card Show, en cuanto estén listos, y el paquete «Pantallas de precios».

## Revisiones

### 1. Versión sin precio y «No llegó»
Cuatro vueltas de construcción, cada una con su revisión de calidad y de seguridad. En la última, dicho por ellas: calidad, aprobado con observaciones, «nada de qa condiciona publicar» (63 de 63 pruebas de la mesa en tres corridas; el caso de las dos personas a la vez ya no paga); seguridad, aprobada, «nada condiciona publicar» (280 rondas de «Aprobar» cruzado con los demás movimientos, 0 fallas). En su segunda revisión calidad lo recorrió todo en navegador contra el servidor real, en español e inglés, celular y escritorio. No midieron: lector de pantalla ni tu tienda real.

### 2. Paneles
Dicho por ellas: calidad, aprobado con observaciones, «nada condiciona publicar» (unos 40 recorridos en navegador contra el servidor real; 236 de 236 pruebas de integración del lote y 1,815 de 1,815 de pantalla); seguridad, aprobado con observaciones, «nada condiciona publicar» (160 casos de compra en los tres modos; el panel dice lo mismo que la cotización en 228 de 232, y los otros 4 son el bounty de una carta sin mercado, ya declarado). No midieron: lector de pantalla, contraste, Safari y Firefox, ni un teléfono real.

### 3. La cifra antes de pagar y el tope del operador
Dicho por ellos: calidad, aprobado con observaciones, nada condiciona (los 19 criterios del diseño conformes; doble toque, doble Enter y Enter sostenido, 300 de 300 con un solo envío y nada guardado; marcar y aprobar guarda la cifra del aviso 36 de 36). Su observación media, que la barra de pago tapaba el botón tras el primer toque, se arregló antes de publicar (botón, aviso y casilla a la vista 60 de 60 veces en tres tamaños). Seguridad: aprobada con observaciones, nada condiciona; lo atacado está en «Dinero». No midieron: lector de pantalla, contraste ni un teléfono real.

### 4. INE y máximo por solicitud
Dicho por ellos: seguridad, aprobada con observaciones, «nada condiciona publicar»; al quitar cada freno a propósito, sus pruebas lo detectan. Calidad, aprobado con observaciones, nada condiciona: en navegador contra servidor y tienda reales de prueba, en español e inglés y a tamaño de celular y de escritorio, 136 de 136 pasos; doble toque, doble Enter, Enter sostenido y triple clic, 72 de 72 con un solo envío; cuentas del vendedor 24 de 24 y subida de INE 8 de 8; 2,831 de 2,831 pruebas chicas y 2,894 de 2,894 de pantalla. En su corrida de integración pasaron 628 de 630: las 2 que fallaron son de las ligas de la INE y las atribuye a su almacén de pruebas (este trabajo no toca ese archivo); en las revisiones automáticas de esa versión pasaron 51 de 51. No midieron: lector de pantalla, contraste, Safari o Firefox, un teléfono real, el cierre automático programado, recibir y autorizar en navegador, la compra «en persona», ni el correo en inglés enviado por el flujo.

### El paquete
- Los cuatro trabajos se construyeron uno encima del otro, en este orden. La revisión del trabajo 4, la última, corrió sus pruebas sobre el código de los cuatro juntos (su ataque se centró en lo nuevo del trabajo 4).
- Después uní lo ya publicado que la rama no tenía. Medido por mí el 27 de diciembre: la unión solo añade lo de la [PR 231](https://github.com/jcsainz95-cloud/tcg-vault-mx/pull/231) (precios del binder en celular), una prueba de la PR 224 y un ajuste de las revisiones automáticas; un solo archivo de pantalla lo tocaron los dos lados y se unió solo (el paquete le suma una línea); los textos en español e inglés tienen las mismas claves; la carpeta de la base de datos es idéntica a la publicada. No hubo una revisión de ataque nueva sobre la unión: la cubren las revisiones automáticas.
- **Revisiones automáticas:** AL ABRIR: las de la cabeza de la PR.

🤖 Generated with [Claude Code](https://claude.com/claude-code)

https://claude.ai/code/session_01S6V7FxVDCBhLduwdp4Jv4R
