<!-- BORRADOR (27-dic). No abrir la PR sin sustituir cada «AL ABRIR» por lo medido. Estado al escribirlo: lote construido y subido (`claude/mesa-alza-total` = `a2bf40ff`; 36 archivos sobre la cabeza del turno 9, carpeta de la base de datos sin cambios); FALTAN las dos compuertas (por eso «Dinero», «Límites conocidos» y «Revisiones» llevan «AL ABRIR»). Lo que dice «Qué entra» sale del diseño (`docs/API_CONTRACT_MESA_ALZA_TOTAL.md`, 110 líneas, leído entero) y los textos entre «» están leídos en el archivo de textos de la rama y en la plantilla del correo. Título previsto: «Mesa de compra: si el total sube, vuelve a pedirse la INE y a mirarse el máximo por solicitud». Depende del turno 9: no se abre antes de que el turno 9 esté publicado. -->

## De dónde sale esto

No es un pedido tuyo. En la publicación anterior («Mesa de compra: ver la cifra antes de pagar de más») te avisé en «Límites conocidos» de dos huecos que seguridad encontró y que quedaban para este cambio, y te pregunté si tú podías pagar por encima del máximo por solicitud confirmando la cifra, con «Tú sí, el operador no. La INE se exige siempre» por defecto. Esto es ese arreglo. (AL ABRIR: poner la liga de esa publicación y confirmar que la pregunta salió en su texto.)

## El problema

Pasa en «Solicitudes de venta» cuando lo que llega vale MÁS que lo pactado y por eso sube el total de la solicitud:

1. **La identificación (INE) no se volvía a pedir.** Solo se revisaba al cotizar y al ofertar. Un vendedor podía declarar versiones baratas, mandar las caras y acabar cobrando por encima de tu umbral de INE sin tener INE en su expediente. Seguridad lo confirmó con datos de prueba en la revisión anterior (2 de 2, con la cuenta del dueño).
2. **El máximo por solicitud tampoco se volvía a mirar** cuando el total subía por un alza.
3. **Una carta que quedaba esperando más de 30 días cerraba sola la solicitud** (el primer límite conocido de la publicación anterior).
4. **Una oferta podía salir con la INE del vendedor rechazada** (al cotizar sí se revisaba; al ofertar y al autorizar la oferta, no).

## Lo que te toca a ti

1. Publicar con tu botón, de preferencia cuando nadie esté aprobando cartas en la mesa.
2. Si quieres cambiar alguna de las respuestas del final, dímelo; si no contestas, rige lo que está entre paréntesis.
3. Después de publicar: cuando un alza haga que una solicitud llegue a tu umbral de INE y el vendedor no la tenga, la carta NO se aprueba; la pantalla te lo dice y te deja pedirle la INE con un toque más. Es a propósito.

## Qué entra

- **Si el total sube y hace falta la INE, se exige a todos, también a tu cuenta.** Vale si el total llega a tu umbral de INE o si la solicitud ya la exigía. «Tener INE» es tener las dos fotos guardadas en el expediente y que no esté rechazada.
- **El primer toque no guarda nada ni le avisa al vendedor.** La fila dice «Esta carta se pagaría en (la cifra) (pactado (la cifra)) y la solicitud sumaría (el total): falta la INE del vendedor en su expediente. No se guardó nada y este toque no le envió ningún aviso.» Para seguir marcas la casilla «Leí la cifra: confirmo (la cifra) y pido su INE. Si ya la subió, se guarda ese monto.» y tocas «Confirmar (la cifra) y pedir su INE».
- **Solo entonces se le pide la INE al vendedor:** le llega UN correo por solicitud («TCG HUNT — Necesitamos tu identificación», sin cifras ni topes, con botón «SUBIR MI IDENTIFICACIÓN») y un aviso en su cuenta («Sube tu INE desde tu cuenta. Si rechazamos la anterior, ahí ves por qué.»). La fila queda diciendo «La carta no se aprobó: falta la INE del vendedor. Quedó pedida en su cuenta; cuando la suba, vuelve a aprobar.» Si el correo falla, se reintenta solo, hasta 3 intentos por solicitud.
- **Con la INE rechazada** no hay botón: «La solicitud sumaría (el total) y la INE del vendedor está rechazada. No se guardó nada. Cuando la vuelva a subir, aprueba otra vez.»
- **Máximo por solicitud.** Si el alza hace que la solicitud lo pase, una cuenta de operador no puede aprobarla («… el máximo por solicitud de este vendedor es (el tope). No se guardó nada: pídele al dueño que la apruebe.»). Tú sí, viendo las dos cifras: el aviso añade «Además, la solicitud contaría (el total) y pasa el máximo por solicitud de este vendedor ((el tope)). Si confirmas, lo autorizas tú.» y la casilla dice «Leí las cifras: quiero pagar (la cifra) y autorizo pasar el máximo por solicitud.»
- **La carta frenada espera sin fecha límite.** Queda como estaba; las demás cartas de la solicitud se pueden decidir. El cierre automático a 30 días ya no da por abandonada una solicitud que tiene un alza frenada mientras le quede una carta sin decidir. Con esto se corrige el primer límite conocido de la publicación anterior.
- **Una oferta no sale si la INE del vendedor está rechazada y la solicitud la requiere:** «La oferta no salió: la INE del vendedor está rechazada y esta solicitud la requiere. No se guardó nada. Cuando la vuelva a subir, emite otra vez.» Vale también al autorizar una oferta.
- **En la cuenta del vendedor, «Verificación de identidad»:** tu sistema borra las fotos de la INE al cumplirse el periodo de retención, pero el estado se quedaba en «recibida» o «verificada» y la cuenta le decía que no hacía falta nada. Ahora, si no hay fotos guardadas, lee «Sin INE en tu expediente» y «Tu expediente no tiene las fotos de tu INE. Algunas ventas la requieren: puedes subirlas aquí.», y puede subirlas. **La subida de la INE no se tocó** (dijiste «no le movamos mas»): solo cambia lo que la cuenta muestra en ese caso.
- **La «Bitácora de auditoría»** guarda cada alza frenada y su motivo (falta la INE, INE rechazada, tope del operador o máximo por solicitud).
- Aplica igual con «Precios con evidencia» en «Apagada», «Vigilando» o «Activa».

## Qué no cambia

Aprobar al pactado, bajar un precio, rechazar una carta, cotizar y pagar siguen igual. El tope del operador es el mismo. Con la INE en regla y el total bajo el máximo, un alza se confirma como en la publicación anterior. La compra «en persona» no cambia. El vendedor no ve cifras ni topes en ningún aviso nuevo.

## Base de datos

Sin cambios de estructura ni migración: la carpeta de la base de datos de la rama no tiene diferencias contra la del turno 9 (medido el 27 de diciembre). AL ABRIR: volver a medirlo contra lo publicado ese día.

## Dinero

- Todo en centavos enteros. Este cambio solo añade frenos: no abre ningún camino nuevo para pagar más.
- El total que se compara es el mismo de la publicación anterior: cuenta todas las alzas y nunca descuenta lo que se rechace o se baje en otra carta.
- AL ABRIR: lo que atacó seguridad y con qué resultado (dicho por él).

## Cómo se revierte

Revirtiendo esta publicación, **menos la parte que evita el cierre a 30 días**. Si esa parte también se revierte, las solicitudes que lleven más de 30 días esperando una INE se cerrarían solas esa misma noche. Si hiciera falta revertir, dímelo y te preparo la reversa ya separada. No hay datos que deshacer.

## Qué revisar en la tienda después de publicar

AL ABRIR: el camino que haya recorrido calidad en navegador, sin tocar ningún botón que guarde ni que le escriba a un vendedor.

## Límites conocidos

- **Pagar no vuelve a mirar la INE ni el máximo por solicitud.** Si rechazas una INE cuando ya hay cartas aprobadas, o si había alzas aprobadas antes de esta publicación, el pago sale igual (pregunta 2). Antes de pagar una solicitud que subió, mira el total.
- **Si nadie confirma la cifra, el vendedor no se entera** de que le falta la INE: su carta espera (pregunta 4).
- **No hay aviso automático para ti** cuando una solicitud queda esperando una INE o tu aprobación: te lo tiene que decir quien atiende.
- **Lo que nadie intentó aprobar sigue cerrándose a los 30 días** de recibido el paquete, como hoy.
- **Tu tienda real no la pudimos ver:** no sabemos cuántas solicitudes abiertas quedarían frenadas hoy por una INE rechazada o borrada.
- AL ABRIR: las observaciones de calidad y de seguridad.

## Preguntas para ti (no frenan; rige lo que está entre paréntesis)

1. Si el vendedor nunca sube su INE, ¿hay fecha límite? (No: la solicitud queda abierta, sin darse por abandonada; se puede devolver esa carta y pagar lo demás)
2. Si rechazas una INE cuando ya hay cartas aprobadas, ¿se bloquea el pago? (No en este cambio: tú rechazas y tú pagas)
3. ¿Te sirven el correo, el aviso en la cuenta del vendedor y el aviso de la oferta como están escritos? (Sí)
4. ¿La INE se le pide al vendedor solo cuando alguien confirma la cifra? (Sí)
5. Dijiste «no le movamos mas» a la INE: quien figura «en revisión» o «verificada» pero ya no tiene fotos guardadas, ¿puede ver «Sin INE en tu expediente» y subirlas otra vez? (Sí; subir funciona igual que hoy)
6. ¿Una cuenta de operador puede pedirle la INE al vendedor por un alza que además pasa de su tope? (Sí; la carta igual queda esperándote)

## Orden

Es el turno 10. Va después del turno 9, del que depende (AL ABRIR: los números de las anteriores).

## Revisiones

- **Calidad (qa):** AL ABRIR.
- **Seguridad y calidad de código (seguridad-lead):** AL ABRIR.
- **Revisiones automáticas:** AL ABRIR: las de la cabeza de la PR.

🤖 Generated with [Claude Code](https://claude.com/claude-code)

https://claude.ai/code/session_01S6V7FxVDCBhLduwdp4Jv4R
