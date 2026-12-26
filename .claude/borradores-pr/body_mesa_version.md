<!-- BORRADOR. No abrir la PR sin sustituir cada «AL ABRIR» por lo medido. Falta: la SEGUNDA revisión de calidad y seguridad (reglas 9, 10 y 11), números de las PR anteriores y revisiones automáticas de la cabeza final. -->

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
- **Si el precio aparece mientras lo tecleas** (lo pidieron calidad y seguridad en su primera revisión): si entre el aviso de «versión sin precio» y el envío cambia el modo de «Precios con evidencia» o aparece un precio para esa versión, no se envía nada y la pantalla lo dice: «No se envió nada: el precio escrito a mano ya no aplica a esta carta. Cancela y usa «Aprobar al pactado» otra vez.» Ese panel ya no deja enviar: hay que cancelarlo y empezar de nuevo. AL ABRIR: confirmarlo con lo que midan calidad y seguridad.
- **Baja hecha desde «Por pagar»:** la solicitud sale de esa pestaña, porque vuelve a esperar al vendedor. Ahora lo dice un aviso arriba («Solicitud …: la baja se envió al vendedor, que decide en 7 días. La solicitud volvió a «Verificando».») con el botón «Ir a «Verificando»»; la pestaña no cambia sola. AL ABRIR: confirmarlo con lo que mida calidad.
- **La nota al vendedor:** en el panel de la versión sin precio, la «Nota para el vendedor (opcional)» queda antes del botón de enviar.
- **Aparte:** se arreglan dos pruebas automáticas que fallaban al azar (no eran de la tienda; eran de las revisiones automáticas): una dependía de la suerte y otra del minuto exacto en que corría.
- AL ABRIR: confirmar cada punto con lo que mida calidad en navegador contra el servidor real.

## Qué no cambia

Lo que la tienda cotiza y ofrece. Una fila normal (que llegó y tiene precio) se aprueba igual que hoy. Con «Precios con evidencia» apagada o vigilando, lo de la versión sin precio no aparece. AL ABRIR (lo comparan calidad y seguridad contra lo anterior).

## Base de datos

Sin cambios de estructura (medido: la carpeta de la base de datos de esta rama es idéntica a la de lo publicado).

## Dinero

- Todo en centavos enteros. Este cambio solo resta: no abre ningún camino para pagar más que lo ofrecido, ni más que lo que vale lo que llegó sin el «sí» del vendedor. Seguridad lo atacó (dicho por ella): 300 secuencias de actos al azar en la mesa (3,981 actos) y 180 carreras entre actos simultáneos, con 0 pagos por encima de lo que llegó sin el «sí» del vendedor y 0 solicitudes pagadas con una baja abierta.
- El monto tecleado siempre es menor que lo ofrecido y queda anotado en la «Bitácora de auditoría» con la versión que llegó.

## Cómo se revierte

Revirtiendo esta publicación. Las bajas que ya se hayan enviado siguen su curso: el vendedor puede aceptarlas o rechazarlas y vencen solas a los 7 días.

## Qué revisar en la tienda después de publicar

0. Espera mi aviso de que el servidor nuevo ya está arriba antes de usar «Bajar precio» en una carta «No llegó» (durante el minuto o dos del cambio, la pantalla nueva puede estar hablando con el servidor anterior).

AL ABRIR (los demás pasos, con los nombres de pantalla que mida calidad).

## Límites conocidos

- **El servidor no sabe qué carta hay sobre la mesa:** si quien atiende elige la versión declarada sin serlo, se paga lo declarado.
- **Fuera de este cambio:** la carta «No llegó» que llega en una versión que vale MÁS se aprueba al precio de esa versión, sin avisar antes. Va en el cambio aparte del aviso de cuánto se va a pagar y del tope de quien atiende la mesa.
- **Lo que anotó seguridad en su primera revisión (observaciones menores; ninguna hace pagar de más; quedan abiertas con fecha 31 de enero). AL ABRIR: confirmar con su segunda revisión que la del cambio de modo quedó cerrada (ver «Qué entra») y que siguen estas tres:**
  - La «Bitácora de auditoría» no guarda la versión ni el monto cuando se reabre una carta marcada «No llegó».
  - No hay límite de correos al vendedor: cada vez que se marca «No llegó» y se vuelve a abrir, le llega uno.
  - Una regla interna está escrita dos veces (en el servidor y en la pantalla); hoy coinciden.
- AL ABRIR: lo que anoten calidad y seguridad en la segunda revisión.

## Pregunta para ti (no frena; rige lo que está entre paréntesis)

Cuando llega una versión sin precio, ¿basta con que quien atiende la mesa ponga ese precio (nunca más de lo ofrecido y con el «sí» del vendedor), sin pedírtelo a ti? (Sí)

## Orden

Es el turno 7. Va después de «Alta por lote» (AL ABRIR: los números de las anteriores).

## Revisiones

- **Servidor (backend):** dicho por él: los 14 criterios que le tocan en verde (30 de 30 pruebas), cada uno con su prueba que falla si se quita el arreglo; tres carreras de 20 rondas en verde; 741 de 741 pruebas de integración de compra en los dos órdenes; 1692 de 1692 unitarias del módulo. Encontró y corrigió lo del pago en el último instante. Después añadió las tres pruebas que pidió el arquitecto (el pago en el último instante, el correo nuevo cuando cambia el motivo y el tope cuando la carta no tenía oferta): dicho por él, 33 de 33 en tres corridas seguidas, y cada una falla si se quita su arreglo.
- **Pantalla (frontend):** dicho por quienes la construyeron: 821 de 821 pruebas de las carpetas tocadas y 26 de 26 en navegador con la tienda simulada (español e inglés, celular y escritorio); cada regla de pantalla tiene su prueba que falla si se quita. Medido por mí: no se tocó ninguna prueba anterior a este cambio ni se quitó ninguna comprobación, y vi las capturas del aviso, del panel y de la fila «No llegó». No lo midieron ellos: contra el servidor real (lo hace calidad), lector de pantalla, Safari y Firefox.
- **Segunda vuelta, servidor (backend):** dicho por él: el caso del cambio de modo reproducido 6 de 6 antes del arreglo; las pruebas de la mesa 50 de 50 en tres corridas; 230 de 230 de las suites vecinas; 1681 de 1681 unitarias; la prueba del minuto, roja 2 de 2 forzando el minuto y verde después. Medido por mí: el cambio solo añade rechazos; 0 comprobaciones quitadas y 21 añadidas.
- **Segunda vuelta, pantalla (frontend):** dicho por él, con la tienda simulada: el aviso de «no se envió nada» 4 de 4 y el de «Por pagar» 8 de 8 (español e inglés, celular y escritorio); 466 de 466 pruebas de la mesa; 26 de 26 en navegador. Medido por mí: las únicas tres comprobaciones que cambió son las que el contrato pedía cambiar; 37 añadidas. AL ABRIR: el ajuste de «el panel ya no envía».
- **Calidad (qa):** primera revisión, aprobado con observaciones (dos medias y una baja, que son las que cierra la segunda vuelta). AL ABRIR: segunda revisión.
- **Seguridad (seguridad-lead):** primera revisión, aprobado con observaciones; «nada condiciona publicar» (dicho por ella). Además de los ataques de «Dinero»: 7 de 7 pruebas fallan cuando se quita su arreglo; comparó la mesa de antes con la nueva en los tres modos (23 actos) y solo cambió lo declarado; una cuenta de operador no puede pagar; la nota al vendedor sale sin riesgo en el correo. No midió: navegador, la tienda compilada ni las revisiones automáticas. AL ABRIR: segunda revisión.
- **Revisiones automáticas:** AL ABRIR (las de la cabeza de la PR).
