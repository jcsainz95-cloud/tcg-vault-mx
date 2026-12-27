## De dónde sale esto

No es un pedido tuyo. Salió el 26 de diciembre, al preparar el arreglo de la mesa de compra: antes de construirlo se midió un supuesto del diseño y falló. Es un problema que ya está en tu tienda; no lo metió ningún cambio reciente.

## El problema

En la compra de cartas a clientes, una carta puede venir en versión con patrón (Poké Ball, Master Ball y parecidos). Con esas cartas la tienda hoy falla en esto:

1. **El correo al vendedor** llama «De liga» al patrón. Si declaró un patrón y llega el otro, el correo dice «llegó como Inglés · De liga y declaraste Inglés · De liga»: no se entiende por qué cambia el precio. Medido en pruebas, 1 de 1.
2. **La mesa** («Solicitudes de venta»), en una carta declarada con patrón, marca «Normal» como la declarada, y «Normal» es lo único que deja pulsar «Aprobar al pactado». Medido por quien construyó la pantalla, con las piezas reales de la mesa y los datos tal como los manda hoy el servidor. Calidad lo vio igual en navegador, con el servidor de antes: «Normal» sale marcada como la declarada en una carta declarada con Poké Ball.
3. **Si la mesa manda «Normal»** en una carta declarada con patrón, la tienda entiende «llegó la normal»: le abre al vendedor una baja de precio que no toca, o sube el pago sin que nadie lo apruebe si la normal vale más. Medido en pruebas con «Precios con evidencia» apagada (y 8 de 8 con ella activa), con cifras inventadas: carta ofertada en MX$20.80; con la normal en MX$1.00 propuso bajar a MX$1.00; con la normal en MX$135.00 aprobó MX$135.00.

## Lo que te toca a ti

1. Publicar con tu botón.
2. Después de publicar, si tienes una solicitud de venta con una carta de patrón, seguir los pasos de «Qué revisar en la tienda».

## Qué entra

- El correo al vendedor nombra el patrón por su nombre («Inglés · Poké Ball», «Inglés · Master Ball»). Dos versiones distintas nunca llevan el mismo nombre; si dos coincidieran (dos de liga distintas), el correo añade el tipo y el nombre de la liga.
- La mesa marca como «declarado» el patrón que el vendedor declaró y deja elegir cualquiera de las versiones que se valuaron al cotizar (Normal, Poké Ball, Master Ball). Si eliges el declarado, «Aprobar al pactado» paga lo pactado. No trae nada elegido de antemano: quien atiende marca lo que de verdad llegó. Medido por calidad en navegador contra un servidor real: 13 decisiones en la mesa y 5 pagos con la suma exacta.
- La página del vendedor, cuando llega otra versión, dice cuál llegó y cuál declaró, por su nombre: «Llegó como Inglés · Master Ball; declaraste Inglés · Poké Ball». Medido por calidad en navegador contra un servidor real, en español y en inglés, en celular y en computadora; el correo dice lo mismo.
- Servidor y tienda se publican juntos con tu botón. Si uno queda arriba unos minutos antes que el otro, la mesa se comporta como hoy (medido por calidad con la tienda nueva y el servidor de antes; el caso contrario, solo leído en el código).
- En la mesa de recepción ahora siempre puedes elegir la versión de liga que se valuó al cotizar (antes a veces no aparecía); marca la que de verdad llegó, porque de eso depende cuánto se paga. Medido por calidad: con el servidor recién arrancado, antes dos versiones de liga llegaban a la mesa sin nombre; ahora llegan con su nombre.
- Dos documentos de diseño de lotes que vienen después (consolas y la versión en la mesa). Son solo texto: no cambian nada en la tienda.

## Qué no cambia

- Cómo se calcula lo que se paga. Las reglas son las ya publicadas: si llega lo declarado, lo ofertado; si llega una versión que vale menos, se le propone la baja al vendedor y nada se paga sin su «sí»; si vale más, sube. Lo que cambia es que la tienda ya sabe qué versión llegó.
- Las cartas sin patrón (normales y de liga): en el servidor, 715 de 715 pruebas de compra siguen en verde sin cambiar ninguna. En pantalla, calidad comparó liga, normal y cambio de idioma contra lo de antes: mismos textos (correos 6 de 6 iguales, en español y en inglés).
- Lo ya decidido no se recalcula: una baja que ya se envió sigue su curso.

## Base de datos

No cambia. No hay migración.

## Dinero

- No cambia ningún cálculo. Cambia qué versión le llega a la tienda desde la mesa; con eso deja de abrirse una baja que no tocaba y deja de subir un pago sin revisar.
- Seguridad lo comprobó con su propia tienda de prueba: mismas respuestas y mismos montos antes y después del arreglo en 560 de 560 comparaciones, y ninguna aprobación por encima de la oferta que la tienda había congelado para esa versión (0 de 38).
- Calidad: 7 de 7 casos con los mismos montos que antes del arreglo, con «Precios con evidencia» apagada, vigilando y activa.

## Cómo se revierte

Revirtiendo esta publicación vuelve todo a como está hoy. Lo nuevo que manda el servidor son datos añadidos; nada guardado cambia de forma. Las bajas ya enviadas siguen su curso.

## Qué revisar en la tienda después de publicar

El cambio solo se ve en solicitudes que traigan una carta declarada con patrón. Si tienes una:

1. Entra a «Solicitudes de venta» y ábrela.
2. En esa carta, bajo «Versión recibida», deben verse «Normal», el patrón declarado con la palabra «declarado» debajo, y los demás patrones que se cotizaron.
3. Marca el idioma y la versión que de verdad llegó. Si es la declarada, «Aprobar al pactado» paga lo pactado.
4. Si marcas otra versión, la tienda vuelve a valorar la carta: si vale menos, el vendedor recibe la propuesta de baja con los dos nombres («llegó como … y declaraste …») y decide; si vale más, se paga más (antes de aprobar, lee en «Límites conocidos» lo de las versiones que valen más).

## Límites conocidos

- Cuántas solicitudes reales con cartas de patrón hay o hubo en tu tienda no se puede medir desde aquí: nadie tiene lectura de la base de datos de tu tienda. Si alguna vez una carta de patrón recibió en la mesa una baja o un pago raro, pudo ser esto.
- No corrige lo ya pagado ni las bajas ya aceptadas.
- **Algo que ya existía y este arreglo no cambia (lo encontró seguridad):** una cuenta de operador puede marcar en la mesa que llegó una versión más cara, y la carta queda aprobada a ese precio aunque rebase su tope de ofertas. En la prueba, con tope de MX$20.00, una carta cotizada en MX$16.67 quedó aprobada en MX$4,500.00. El operador no puede pagarla: pagar sigue siendo solo del súper administrador. La «Bitácora de auditoría» guarda quién aprobó y qué carta, pero no qué versión marcó ni el monto. Ya se podía con cartas de liga; con este arreglo la pantalla lo ofrece también con patrones. Se corrige en un lote aparte (ver la pregunta de abajo). Mientras tanto: antes de pagar una solicitud, compara lo aprobado con lo cotizado.
- Una observación baja de seguridad: la regla de nombres está escrita dos veces (servidor y pantalla); hoy coinciden en 4512 de 4512 casos comparados, y falta una tabla de casos común para que no se separen. Anotada con fecha.
- **Otra cosa que ya existía (la encontró calidad):** si marcas una versión que vale MÁS que la declarada, la tienda paga más y la mesa no te lo avisa antes de aprobar: el botón sigue diciendo «Aprobar al pactado», el total de abajo sigue enseñando lo pactado y el aviso solo habla de cuando vale menos. En la prueba, una carta pactada en MX$20.80 quedó aprobada en MX$300.00 al marcar «Normal». Se corrige en el mismo lote aparte que lo del tope.
- Tres observaciones bajas de calidad, anotadas con fecha: el correo de la oferta, la página del vendedor y el renglón de la carta en la mesa dicen «Reverse Holo» sin nombrar el patrón declarado (el selector sí lo dice); con nombres de liga muy largos los botones del selector quedan apretados; y una fecha de la página del vendedor sale con doble punto («a.m..»).
- **No medido:** tu tienda real.

## Pregunta para ti (no frena; rige lo que está entre paréntesis)

- Cuando quien atiende la mesa marque una versión más cara y el pago suba por encima de su tope de ofertas, ¿debe pasar por ti antes de quedar aprobada? (Sí: se construye en un lote aparte, junto con que la mesa avise cuánto se va a pagar antes de aprobar y que la bitácora anote la versión y los montos.)

## Orden

Va después de las tres de «Precios con evidencia», que ya publicaste ([PR 225](https://github.com/jcsainz95-cloud/tcg-vault-mx/pull/225), [PR 227](https://github.com/jcsainz95-cloud/tcg-vault-mx/pull/227) y [PR 228](https://github.com/jcsainz95-cloud/tcg-vault-mx/pull/228)), y antes de «Alta por lote», porque es un arreglo de dinero de algo que ya está en tu tienda.

## Revisiones

- **Servidor (backend):** dicho por él: su criterio en verde con su prueba (25 de 25; con el arreglo quitado, 14 de 16 se ponen rojas); 715 de 715 pruebas de integración de compra; ninguna prueba existente cambiada.
- **Pantalla (frontend):** dicho por él: 1218 de 1218 pruebas de las áreas tocadas; sus dos criterios con prueba que se pone roja si se quita el arreglo; 8 de 8 recorridos en navegador (español e inglés, celular y computadora) con la tienda simulada. No la corrió contra el servidor real. Sin textos nuevos.
- **Calidad (qa):** aprobado con observaciones; nada frena publicar. Dicho por ella, todo en navegador contra un servidor real suyo (español e inglés, celular y computadora): la venta declarando Poké Ball hecha en pantalla; 13 decisiones en la mesa; 5 pagos con la suma exacta; sus tres criterios conformes; el interruptor de pruebas no aparece en la tienda compilada; 4 de 4 sabotajes los detectan las pruebas. Una observación media (regla que ya existía) y tres bajas, en «Límites conocidos». No midió: lector de pantalla, Safari ni Firefox, teléfono real.
- **Seguridad (seguridad-lead):** aprobado con observaciones, en seguridad y en calidad del código; nada frena publicar. Dicho por ella, con su propia tienda de prueba: un producto ajeno a la carta o inexistente se rechaza; no queda ningún camino en que una carta con patrón se apruebe como «Normal» sin que alguien lo elija; el vendedor no recibe ofertas de otras versiones ni puede leer solicitudes ajenas; los textos que vienen del catálogo salen escapados en el correo; dos personas aprobando la misma carta a la vez no pagan dos veces (0 de 150 resultados incoherentes); 5 de 5 sabotajes los detectan las pruebas. Dos observaciones (una media que ya existía y una baja), en «Límites conocidos». No midió: navegador ni la tienda compilada.
- **Unión con lo publicado:** esta versión ya trae unida tu última publicación (la 228). El código del arreglo quedó idéntico al que aprobaron calidad y seguridad (0 diferencias) y la base de datos no cambia.
- **Revisiones automáticas de esta publicación:** 105 de 105 en verde sobre esta versión (ya con lo publicado dentro), sin conflictos. Las de la rama antes de unir lo publicado: 51 de 51 en verde.

🤖 Generated with [Claude Code](https://claude.com/claude-code)

https://claude.ai/code/session_01S6V7FxVDCBhLduwdp4Jv4R
