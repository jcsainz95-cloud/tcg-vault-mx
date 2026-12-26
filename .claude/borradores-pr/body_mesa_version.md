<!-- BORRADOR. No abrir la PR sin sustituir cada «AL ABRIR» por lo medido. Rama `claude/mesa-version` = `aa45eee9` (código de la cuarta vuelta `bd1daa20`; las dos compuertas aprobaron). Falta: unir `production` antes de abrir, los números de las PR anteriores y las revisiones automáticas de la cabeza final. -->

## De dónde sale esto

No es un pedido tuyo. Al revisar el cuarto arreglo de «Precios con evidencia», calidad encontró dos huecos en la mesa de compra («Solicitudes de venta»). Este cambio los cierra. Es una de las condiciones que te puse antes de pasar «Precios con evidencia» a «Activa».

## El problema

1. **Versión sin precio (solo con «Precios con evidencia» en «Activa»).** Si llega una versión de la carta para la que no hay precio, «Aprobar al pactado» no deja seguir y la única salida era «Carta distinta», aunque fuera la misma carta en otra versión.
2. **«No llegó» que sí llega (en cualquier modo, también apagada).** Una carta que compraste, marcaste «No llegó» y después sí llega, pero en una versión que vale menos: aprobarla como lo que llegó daba error, y aprobarla como lo declarado pagaba lo declarado. En las pruebas, con los tres modos: se pagaban MX$370.80 por una carta que, como llegó, valía MX$315.18 (en español) o MX$61.12 (de liga).

## Lo que te toca a ti

1. Publicar con tu botón.
2. Si quieres cambiar la respuesta a la pregunta del final, dímelo; si no contestas, rige lo que está entre paréntesis.

## Qué entra

- **Versión sin precio:** la fila lo explica y trae el botón «Bajar precio». Quien atiende teclea lo que la tienda paga por esa versión. Siempre es menos que lo ofrecido; lo que se envía queda como tope de esa carta (después solo se puede bajar); el vendedor recibe la propuesta y decide en 7 días. Nada se paga sin su «sí». En ese caso el panel no pregunta «Por qué baja»: dice «Motivo: llegó otra versión. Así se le dirá al vendedor.» y deja una «Nota para el vendedor (opcional)». Esto solo aparece con «Precios con evidencia» en «Activa».
- **«No llegó» que sí llega:** la fila vuelve a pedir que elijas qué llegó, y sin elegir no deja aprobar. Si lo que llegó vale menos, en vez de aprobar se le manda la baja al vendedor: si acepta, se paga lo que vale lo que llegó; si rechaza o no contesta en 7 días, la carta queda rechazada y lista para que la recoja. Esto aplica en todos los modos.
- **Pago:** con una baja esperando la respuesta del vendedor no se puede pagar la solicitud. Eso ya era así; ahora se comprueba también en el último instante antes de pagar, porque con este cambio una carta ya decidida puede volver a quedar en espera.
- **Correo nuevo cuando cambia el motivo:** si ya le habías propuesto bajar por el estado de la carta y además resulta que llegó otra versión sin precio, el vendedor recibe un correo nuevo y vuelve a tener 7 días, aunque la cifra sea la misma. Pasa una sola vez.
- **Si el precio aparece mientras lo tecleas** (lo pidieron calidad y seguridad en su primera revisión): si entre el aviso de «versión sin precio» y el envío cambia el modo de «Precios con evidencia» o aparece un precio para esa versión, no se envía nada y la pantalla lo dice: «No se envió nada: el precio escrito a mano ya no aplica a esta carta. Cancela y usa «Aprobar al pactado» otra vez.» Ese panel ya no deja enviar: hay que cancelarlo y empezar de nuevo. Calidad lo comprobó en navegador contra el servidor real (dicho por ella): 16 de 16, sin nada guardado ni correos enviados.
- **Baja hecha desde «Por pagar»:** la solicitud sale de esa pestaña, porque vuelve a esperar al vendedor. Ahora lo dice un aviso arriba («Solicitud …: la baja se envió al vendedor, que decide en 7 días. La solicitud volvió a «Verificando».») con el botón «Ir a «Verificando»»; la pestaña no cambia sola. Calidad (dicho por ella): 12 de 12 desde «Por pagar»; desde «Verificando» todo sigue como antes, 8 de 8.
- **La nota al vendedor:** en el panel de la versión sin precio, la «Nota para el vendedor (opcional)» queda antes del botón de enviar.
- **Aparte:** se arreglan dos pruebas automáticas que fallaban al azar (no eran de la tienda; eran de las revisiones automáticas): una dependía de la suerte y otra del minuto exacto en que corría.
- **Dos bajas a mano a la vez sobre la misma carta** (lo anotó seguridad en su segunda revisión): la segunda quedaba guardada con el motivo «condición distinta» y así le llegaba un segundo correo al vendedor; no se pagaba de más. Ya queda con el motivo correcto («llegó otra versión»). Calidad (dicho por ella): forzando el orden, 50 de 50 correctas (antes, 40 de 50 mal). Seguridad (dicho por ella): 300 rondas sin forzar, 0 con el motivo equivocado.
- **Dos personas sobre la misma carta en el mismo instante** (lo encontró seguridad en su tercera revisión): si una baja el precio guardando lo que llegó y, en ese mismo instante, otra la aprueba con una petición hecha por fuera de la pantalla, la carta quedaba aprobada a lo ofrecido y se podía pagar. En la prueba se pagaron MX$370.80 por una carta que valía MX$30.00. Con la pantalla no pasó ninguna vez (0 de 200). Ahora el segundo movimiento se rechaza, no se guarda ni se envía nada, y la solicitud no se puede pagar mientras la baja siga abierta. Seguridad (dicho por ella): forzándolo, antes 10 de 10 pagadas y ahora 0 de 10; sin forzar, 0 de 100. **Una variante de este caso existe hoy en lo publicado** (medido por seguridad en una copia local de lo publicado, no en tu tienda: 34 de 100); publicar esto la cierra.
- **Una baja enviada sin decir qué versión llegó, cruzada con otra que sí lo dice** (lo anotó calidad; solo con una petición por fuera de la pantalla): podía subir la propuesta ya enviada al vendedor. Ahora se rechaza y hay que volver a enviarla (calidad, dicho por ella: 20 de 20).
- Calidad recorrió el camino completo en navegador contra el servidor real (dicho por ella): 4 de 4, en español e inglés, celular y escritorio, con la nota en el correo.

## Qué no cambia

Lo que la tienda cotiza y ofrece. Una fila normal (que llegó y tiene precio) se aprueba igual que hoy. Con «Precios con evidencia» apagada o vigilando, lo de la versión sin precio no aparece. Comparado contra lo anterior en los tres modos (dicho por ellas, sobre la segunda vuelta): calidad, 22 de 22 recorridos iguales; seguridad, 126 actos iguales. Sobre la última vuelta (dicho por ellas): calidad, 69 de 69 recorridos iguales (252 pasos y los mismos 162 correos); seguridad, 200 secuencias (1,600 actos) sin una sola diferencia.

## Base de datos

Sin cambios de estructura (medido: la carpeta de la base de datos de esta rama es idéntica a la de lo publicado).

## Dinero

- Todo en centavos enteros. Este cambio solo resta: no abre ningún camino para pagar más que lo ofrecido, ni más que lo que vale lo que llegó sin el «sí» del vendedor. Seguridad lo atacó (dicho por ella): 300 secuencias de actos al azar en la mesa (3,981 actos) y 180 carreras entre actos simultáneos, con 0 pagos por encima de lo que llegó sin el «sí» del vendedor y 0 solicitudes pagadas con una baja abierta. El único camino que encontró después (dos personas en el mismo instante; ver «Qué entra») quedó cerrado en la última vuelta.
- El monto tecleado siempre es menor que lo ofrecido y queda anotado en la «Bitácora de auditoría» con la versión que llegó.

## Cómo se revierte

Revirtiendo esta publicación. Las bajas que ya se hayan enviado siguen su curso: el vendedor puede aceptarlas o rechazarlas y vencen solas a los 7 días.

## Qué revisar en la tienda después de publicar

0. Espera mi aviso de que el servidor nuevo ya está arriba antes de usar «Bajar precio» en una carta «No llegó» (durante el minuto o dos del cambio, la pantalla nueva puede estar hablando con el servidor anterior).

1. Entra a «Solicitudes de venta». Una carta normal (llegó y tiene precio) se aprueba igual que antes con «Aprobar al pactado».
2. La próxima vez que una carta marcada «No llegó» sí llegue: su fila debe decir «Marcada «No llegó»: confirma qué llegó.» y no dejar aprobar hasta que elijas «Idioma recibido» y «Versión recibida».
3. Si bajas un precio estando en la pestaña «Por pagar»: arriba debe salir el aviso «Solicitud …: la baja se envió al vendedor, que decide en 7 días. La solicitud volvió a «Verificando».» con «Ir a «Verificando»».
4. El aviso «No hay precio para la versión que llegó. Si es la misma carta en otra versión, usa «Bajar precio»…» solo sale con «Precios con evidencia» en «Activa». El 23 de diciembre me dijiste que la apagaste: mientras siga así, no lo verás, y es lo esperado.

No hace falta que pruebes una baja a propósito: cada «Enviar propuesta al vendedor» le manda un correo real al vendedor.

## Límites conocidos

- **El servidor no sabe qué carta hay sobre la mesa:** si quien atiende elige la versión declarada sin serlo, se paga lo declarado.
- **Fuera de este cambio:** la carta «No llegó» que llega en una versión que vale MÁS se aprueba al precio de esa versión, sin avisar antes. Va en el cambio aparte del aviso de cuánto se va a pagar y del tope de quien atiende la mesa.
- **Lo que anotó seguridad (observaciones menores; ninguna hace pagar de más; quedan abiertas con fecha 31 de enero). La del cambio de modo quedó cerrada en su segunda revisión (ver «Qué entra»); siguen estas tres:**
  - La «Bitácora de auditoría» no guarda la versión ni el monto cuando se reabre una carta marcada «No llegó».
  - No hay límite de correos al vendedor: cada vez que se marca «No llegó» y se vuelve a abrir, le llega uno.
  - Una regla interna está escrita dos veces (en el servidor y en la pantalla); hoy coinciden.
- **Lo que anotó calidad en su segunda revisión (dos observaciones menores; ninguna hace pagar de más; abiertas con fecha 31 de enero):**
  - Caso raro: con el panel de «versión sin precio» abierto, alguien cambia «Precios con evidencia» de «Activa» a otro modo. La pantalla manda a «Aprobar al pactado» y ahí sugiere «Carta distinta», aunque sea la misma carta en otra versión. Volviendo a «Activa» se destraba.
  - La «Nota para el vendedor» le llega por correo, pero su portal no la muestra cuando el motivo es que llegó otra versión. Ya era así antes de este cambio.
- **Pantalla sin refrescar (ya pasa hoy; va en un cambio aparte, con fecha 31 de enero):** si alguien baja el precio de una carta y otra persona, con la pantalla sin refrescar, pulsa «Aprobar», se retira esa baja y se paga lo pactado con el vendedor (calidad, dicho por ella: 15 de 15). Nunca se paga más que lo pactado. Además, cuando el servidor rechaza un movimiento cruzado, la mesa muestra un aviso genérico de conflicto y no se refresca sola (leído en el código por calidad; no medido en navegador): hay que recargar la solicitud.
- **«No se pudo completar» ocasional (ya pasa hoy):** si dos personas deciden y bajan el precio de la misma carta a la vez, a una le puede salir que no se pudo completar (seguridad, dicho por ella: 16 de 200 veces; antes de este cambio, 18 de 200); también le puede salir al vendedor si acepta justo en ese instante. No se guarda nada a medias y al reintentar queda bien (calidad, dicho por ella: 31 de 31). Ese aviso hoy sale en inglés (leído en el código; no medido en navegador). Abierto con fecha 31 de enero.
- **Otras dos observaciones menores de la última vuelta (abiertas con fecha 31 de enero; ninguna hace pagar de más):** si el modo de «Precios con evidencia» cambia justo mientras viaja un segundo envío, ese envío queda con el motivo «condición distinta» y sigue exigiendo el «sí» del vendedor; y a una parte del candado nuevo le falta su prueba automática propia.

## Pregunta para ti (no frena; rige lo que está entre paréntesis)

Cuando llega una versión sin precio, ¿basta con que quien atiende la mesa ponga ese precio (nunca más de lo ofrecido y con el «sí» del vendedor), sin pedírtelo a ti? (Sí)

## Orden

Es el turno 7. Va después de «Alta por lote» (AL ABRIR: los números de las anteriores).

## Revisiones

- **Servidor (backend):** dicho por él: los 14 criterios que le tocan en verde (30 de 30 pruebas), cada uno con su prueba que falla si se quita el arreglo; tres carreras de 20 rondas en verde; 741 de 741 pruebas de integración de compra en los dos órdenes; 1692 de 1692 unitarias del módulo. Encontró y corrigió lo del pago en el último instante. Después añadió las tres pruebas que pidió el arquitecto (el pago en el último instante, el correo nuevo cuando cambia el motivo y el tope cuando la carta no tenía oferta): dicho por él, 33 de 33 en tres corridas seguidas, y cada una falla si se quita su arreglo.
- **Pantalla (frontend):** dicho por quienes la construyeron: 821 de 821 pruebas de las carpetas tocadas y 26 de 26 en navegador con la tienda simulada (español e inglés, celular y escritorio); cada regla de pantalla tiene su prueba que falla si se quita. Medido por mí: no se tocó ninguna prueba anterior a este cambio ni se quitó ninguna comprobación, y vi las capturas del aviso, del panel y de la fila «No llegó». No lo midieron ellos: contra el servidor real (lo hace calidad), lector de pantalla, Safari y Firefox.
- **Segunda vuelta, servidor (backend):** dicho por él: el caso del cambio de modo reproducido 6 de 6 antes del arreglo; las pruebas de la mesa 50 de 50 en tres corridas; 230 de 230 de las suites vecinas; 1681 de 1681 unitarias; la prueba del minuto, roja 2 de 2 forzando el minuto y verde después. Medido por mí: el cambio solo añade rechazos; 0 comprobaciones quitadas y 21 añadidas.
- **Segunda vuelta, pantalla (frontend):** dicho por él, con la tienda simulada: el aviso de «no se envió nada» 4 de 4 y el de «Por pagar» 8 de 8 (español e inglés, celular y escritorio); 466 de 466 pruebas de la mesa; 26 de 26 en navegador. Medido por mí: las únicas tres comprobaciones que cambió son las que el contrato pedía cambiar; 37 añadidas. Después, el ajuste de «ese panel ya no envía»: dicho por él, la prueba nueva falla 4 de 4 sin el ajuste; 472 de 472 pruebas de la mesa y 20 de 20 en navegador con la tienda simulada. Medido por mí: 0 comprobaciones quitadas y 22 añadidas; vi las capturas del botón apagado y del panel reabierto.
- **Calidad (qa):** primera revisión, aprobado con observaciones (dos medias y una baja, que son las que cierra la segunda vuelta). Segunda revisión, dicho por ella: aprobado con observaciones, «nada condiciona publicar»; todo en navegador contra el servidor real, sin simulación (español e inglés, celular y escritorio); cerró sus tres observaciones; las pruebas de la mesa 50 de 50 en tres corridas y 590 de 590 de pantalla; 4 de 4 pruebas fallan cuando se quita su arreglo. No midió: lector de pantalla. Tercera revisión, dicho por ella: aprobado con observaciones; las pruebas de la mesa 54 de 54 en cinco corridas; 90 de 90 recorridos iguales a lo anterior, con los mismos 35 correos. Cuarta revisión, dicho por ella: aprobado con observaciones, «nada de qa condiciona publicar»; 63 de 63 en tres corridas; el caso de las dos personas a la vez ya no paga. En la tercera y la cuarta no usó navegador (la pantalla no cambió).
- **Seguridad (seguridad-lead):** primera revisión, aprobado con observaciones; «nada condiciona publicar» (dicho por ella). Además de los ataques de «Dinero»: 7 de 7 pruebas fallan cuando se quita su arreglo; comparó la mesa de antes con la nueva en los tres modos (23 actos) y solo cambió lo declarado; una cuenta de operador no puede pagar; la nota al vendedor sale sin riesgo en el correo. No midió: navegador, la tienda compilada ni las revisiones automáticas. Segunda revisión, dicho por ella: aprobado con observaciones, «nada condiciona publicar»; el caso del cambio de modo, cerrado (6 de 6 caminos rechazan sin guardar nada ni mandar correo; 80 carreras sin un solo motivo equivocado); 110 secuencias al azar (1,157 actos) con 0 cartas aprobadas sin el «sí» del vendedor y 0 solicitudes pagadas con una baja abierta; 5 de 5 pruebas fallan cuando se quita el arreglo. No midió: navegador ni las revisiones automáticas. Tercera revisión, dicho por ella: calidad aprobada y seguridad aprobada con una condición, el caso de las dos personas a la vez, que es lo que cierra la cuarta vuelta; 375 actos comparados con lo anterior, sin diferencias. Cuarta revisión, dicho por ella: seguridad aprobada y calidad aprobada, «nada condiciona publicar»; 280 rondas de «Aprobar» cruzado con los demás movimientos, 0 fallas; 9 de 10 pruebas fallan cuando se quita su parte del arreglo (la que falta queda anotada). No midió: navegador ni tu tienda real.
- **Tercera vuelta, servidor (backend):** el motivo correcto cuando hay dos bajas a mano a la vez, y la prueba automática del plazo de 7 días, que dependía de la fecha. Lo midieron calidad y seguridad (arriba).
- **Cuarta vuelta, servidor (backend):** dicho por él: el caso de las dos personas a la vez, antes pagado 30 de 100 veces sin forzar y ahora 0 de 100; las pruebas de la mesa 63 de 63 en tres corridas; 129 de 129 de las suites vecinas; 1692 de 1692 unitarias. Medido por mí: leí el cambio entero (26 líneas en el servidor); 0 comprobaciones quitadas y 16 añadidas. El arquitecto dejó la regla escrita en el contrato (regla 12).
- **Revisiones automáticas:** las de la cuarta vuelta, 51 de 51 en verde (medido por mí). AL ABRIR: las de la cabeza de la PR.
