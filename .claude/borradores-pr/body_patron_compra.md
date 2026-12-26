<!-- BORRADOR. No abrir la PR sin sustituir cada «AL ABRIR» por lo medido. Lo de pantalla (mesa y página del vendedor) se confirma o se corrige con el informe de `frontend` y con la revisión de calidad. -->

## De dónde sale esto

No es un pedido tuyo. Salió el 26 de diciembre, al preparar el arreglo de la mesa de compra: antes de construirlo se midió un supuesto del diseño y falló. Es un problema que ya está en tu tienda; no lo metió ningún cambio reciente.

## El problema

En la compra de cartas a clientes, una carta puede venir en versión con patrón (Poké Ball, Master Ball y parecidos). Con esas cartas la tienda hoy falla en esto:

1. **El correo al vendedor** llama «De liga» al patrón. Si declaró un patrón y llega el otro, el correo dice «llegó como Inglés · De liga y declaraste Inglés · De liga»: no se entiende por qué cambia el precio. Medido en pruebas, 1 de 1.
2. **La mesa** («Solicitudes de venta»), en una carta declarada con patrón, marca «Normal» como la declarada, y «Normal» es lo único que deja pulsar «Aprobar al pactado». Medido por quien construyó la pantalla, con las piezas reales de la mesa y los datos tal como los manda hoy el servidor. En navegador contra un servidor real: AL ABRIR (calidad).
3. **Si la mesa manda «Normal»** en una carta declarada con patrón, la tienda entiende «llegó la normal»: le abre al vendedor una baja de precio que no toca, o sube el pago sin que nadie lo apruebe si la normal vale más. Medido en pruebas con «Precios con evidencia» apagada (y 8 de 8 con ella activa), con cifras inventadas: carta ofertada en MX$20.80; con la normal en MX$1.00 propuso bajar a MX$1.00; con la normal en MX$135.00 aprobó MX$135.00.

## Lo que te toca a ti

1. Publicar con tu botón.
2. Después de publicar, si tienes una solicitud de venta con una carta de patrón, seguir los pasos de «Qué revisar en la tienda».

## Qué entra

- El correo al vendedor nombra el patrón por su nombre («Inglés · Poké Ball», «Inglés · Master Ball»). Dos versiones distintas nunca llevan el mismo nombre; si dos coincidieran (dos de liga distintas), el correo añade el tipo y el nombre de la liga.
- La mesa marca como «declarado» el patrón que el vendedor declaró y deja elegir cualquiera de las versiones que se valuaron al cotizar (Normal, Poké Ball, Master Ball). Si eliges el declarado, «Aprobar al pactado» paga lo pactado. No trae nada elegido de antemano: quien atiende marca lo que de verdad llegó. Visto en capturas de la tienda de prueba simulada; contra un servidor real: AL ABRIR (calidad).
- La página del vendedor, cuando llega otra versión, dice cuál llegó y cuál declaró, por su nombre: «Llegó como Inglés · Master Ball; declaraste Inglés · Poké Ball». Visto en capturas de la tienda de prueba simulada; contra un servidor real: AL ABRIR (calidad).
- Servidor y tienda se publican juntos con tu botón. Si uno queda arriba unos minutos antes que el otro, la mesa se comporta como hoy (dicho por quien construyó la pantalla; AL ABRIR: calidad).
- En la mesa de recepción ahora siempre puedes elegir la versión de liga que se valuó al cotizar (antes a veces no aparecía); marca la que de verdad llegó, porque de eso depende cuánto se paga. Lo de «a veces no aparecía» lo leyó el arquitecto en el código; en pantalla: AL ABRIR.

## Qué no cambia

- Cómo se calcula lo que se paga. Las reglas son las ya publicadas: si llega lo declarado, lo ofertado; si llega una versión que vale menos, se le propone la baja al vendedor y nada se paga sin su «sí»; si vale más, sube. Lo que cambia es que la tienda ya sabe qué versión llegó.
- Las cartas sin patrón (normales y de liga): en el servidor, 715 de 715 pruebas de compra siguen en verde sin cambiar ninguna. En pantalla: AL ABRIR.
- Lo ya decidido no se recalcula: una baja que ya se envió sigue su curso.

## Base de datos

No cambia. No hay migración.

## Dinero

- No cambia ningún cálculo. Cambia qué versión le llega a la tienda desde la mesa; con eso deja de abrirse una baja que no tocaba y deja de subir un pago sin revisar.
- AL ABRIR: veredicto de calidad y de seguridad (es el módulo de compra de cartas).

## Cómo se revierte

Revirtiendo esta publicación vuelve todo a como está hoy. Lo nuevo que manda el servidor son datos añadidos; nada guardado cambia de forma. Las bajas ya enviadas siguen su curso.

## Qué revisar en la tienda después de publicar

AL ABRIR (pasos con los nombres de pantalla medidos: «Solicitudes de venta», la solicitud con carta de patrón, el selector de versión y «Aprobar al pactado»).

## Límites conocidos

- Cuántas solicitudes reales con cartas de patrón hay o hubo en tu tienda no se puede medir desde aquí: nadie tiene lectura de la base de datos de tu tienda. Si alguna vez una carta de patrón recibió en la mesa una baja o un pago raro, pudo ser esto.
- No corrige lo ya pagado ni las bajas ya aceptadas.
- AL ABRIR: lo que dejen anotado calidad y seguridad.
- **No medido:** tu tienda real.

## Preguntas para ti

Ninguna.

## Orden

Va después de las tres de «Precios con evidencia» (L4, L5 y L6) y antes de «Alta por lote», porque es un arreglo de dinero de algo que ya está en tu tienda. AL ABRIR: números de PR.

## Revisiones

- **Servidor (backend):** dicho por él: su criterio en verde con su prueba (25 de 25; con el arreglo quitado, 14 de 16 se ponen rojas); 715 de 715 pruebas de integración de compra; ninguna prueba existente cambiada.
- **Pantalla (frontend):** dicho por él: 1218 de 1218 pruebas de las áreas tocadas; sus dos criterios con prueba que se pone roja si se quita el arreglo; 8 de 8 recorridos en navegador (español e inglés, celular y computadora) con la tienda simulada. No la corrió contra el servidor real. Sin textos nuevos.
- **Calidad (qa):** AL ABRIR.
- **Seguridad (seguridad-lead):** AL ABRIR.
- **Revisiones automáticas:** AL ABRIR (las de la cabeza de la PR).

🤖 Generated with [Claude Code](https://claude.com/claude-code)

https://claude.ai/code/session_01S6V7FxVDCBhLduwdp4Jv4R
