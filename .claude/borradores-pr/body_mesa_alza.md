<!-- BORRADOR (esqueleto). No abrir la PR sin sustituir cada «AL ABRIR» por lo medido. Lo de «Qué entra» está escrito desde el DISEÑO (`docs/API_CONTRACT_MESA_ALZA.md`, 108 líneas en `f4c4a553`; enmendado el 26-12: entran además la pantalla sin refrescar [MV-Q14 de calidad] y la bitácora de «Bajar precio» [mitad de MV-S9 de seguridad]). En construcción desde las 17:17 UTC del 26-12: falta medirlo. Los textos de pantalla NO se citan hasta verlos en pantalla. Título previsto: «Mesa de compra: ver la cifra antes de pagar de más, y tope del operador al aprobar». -->

## De dónde sale esto

No es un pedido tuyo. Al revisar «Cartas con patrón en la mesa de compra», calidad y seguridad encontraron dos huecos en «Solicitudes de venta» que ya existían antes de ese cambio, y al leer el código de la mesa salió un tercero. En aquella publicación te pregunté si un alza por encima del tope del operador debía pasar por ti, con «Sí» por defecto: esto es ese arreglo. (AL ABRIR: confirmar que esa pregunta salió en el texto publicado y poner su liga.) Además, al revisar la mesa de compra (turno 7), calidad anotó que una pantalla sin refrescar podía retirar la baja que otra persona acababa de proponer; se arregla aquí porque es la misma pantalla y el mismo botón.

## El problema

Pasa cuando lo que llega es una versión que vale MÁS que la pactada con el vendedor:

1. **Se paga de más sin ver la cifra.** El botón decía «Aprobar al pactado» y la barra enseñaba el depósito de antes, pero al tocarlo quedaba aprobado el valor de la versión que llegó. Medido por calidad en navegador con datos de prueba: una carta pactada en MX$20.80 quedó aprobada en MX$300.
2. **El tope del operador no se miraba al aprobar.** Ese tope solo se comparaba al enviar la oferta. Medido por seguridad con datos de prueba: con un tope de MX$20, una cuenta de operador dejó aprobada en MX$4,500 una carta pactada en MX$16.67.
3. **La carta marcada «No llegó» que sí llega, en una versión más cara,** se pagaba al valor de esa versión sin avisar. AL ABRIR: confirmarlo con lo que mida el servidor (hasta hoy solo está leído en el código).

Y un cuarto caso, que no es pagar de más:

4. **Una pantalla sin refrescar podía retirar una baja que nadie había visto en ella.** Si una persona proponía una baja de precio, o le cambiaba el monto, mientras otra tenía abierta la misma solicitud, el «Aprobar» de la segunda retiraba esa baja y dejaba la carta al precio pactado. Medido por calidad con datos de prueba: 15 de 15 veces. Nunca pagó más que lo pactado con el vendedor.

## Lo que te toca a ti

1. Publicar con tu botón.
2. Si quieres cambiar alguna de las cuatro respuestas del final, dímelo; si no contestas, rige lo que está entre paréntesis.
3. Después de publicar, cuando apruebes algo que vale más que lo pactado, la pantalla te va a pedir que confirmes la cifra. Es a propósito.

## Qué entra

- **El botón ya no dice «al pactado»** cuando la versión que eliges es distinta de la que declaró el vendedor.
- **Primero ves la cifra, después pagas.** El primer toque no guarda nada: la fila enseña cuánto se pagaría por esa carta y cuánto se depositaría en total. Solo un segundo toque, sobre el botón que trae la cifra, lo guarda. Vale para todas las cuentas, también la tuya.
- **El tope del operador también cuenta al subir un pago.** Es el mismo tope que al ofertar. Si el alza hace que la solicitud pase de ese tope, no se guarda nada y la pantalla le dice a quien atiende que te lo pida. Tú lo terminas abriendo la solicitud, eligiendo la versión y aprobando con la confirmación.
- **Si ya habías autorizado una oferta por encima del tope,** cualquier alza posterior de una cuenta de operador también pasa por ti (pregunta 2).
- **La «Bitácora de auditoría»** guarda en cada aprobación quién fue, qué versión llegó, lo pactado, lo aprobado y cuánto subió.
- **Si la carta cambió mientras la mirabas, no se guarda nada.** La mesa se actualiza sola y lo avisa en la fila; hay que mirarla otra vez antes de decidir. Nunca reenvía por su cuenta. (AL ABRIR: citar el aviso tal como lo mida calidad en pantalla.)
- **La «Bitácora de auditoría» de «Bajar precio»** anota el monto y el motivo que de verdad quedaron guardados, no los que se enviaron.
- Aplica igual con «Precios con evidencia» en «Apagada», «Vigilando» o «Activa».
- AL ABRIR: confirmar cada punto, y citar cada texto, con lo que mida calidad en pantalla.

## Qué no cambia

Cuánto se cotiza, cuánto se ofrece y cuánto vale cada versión. Aprobar al pactado, bajar un precio, rechazar una carta o marcar «No llegó» siguen igual. La compra «en persona» no cambia (ya tenía su tope). AL ABRIR (lo comparan calidad y seguridad contra lo anterior).

## Base de datos

AL ABRIR (se espera: sin cambios de estructura; medir que la carpeta de la base de datos de la rama es idéntica a la de lo publicado).

## Dinero

- Todo en centavos enteros. Este cambio solo añade frenos: no abre ningún camino nuevo para pagar más.
- El tope se compara con el total de la solicitud contando TODAS las alzas, y nunca descuenta lo que se rechace o se baje en otra carta: el orden en que se aprueben no lo rodea.
- AL ABRIR (lo ataca seguridad: subir el pago por cualquier orden de actos, a la vez desde dos ventanas, al recibir, con monto tecleado y con «No llegó»).

## Cómo se revierte

Revirtiendo esta publicación. No hay datos que deshacer.

## Qué revisar en la tienda después de publicar

AL ABRIR (pasos con los nombres de pantalla que mida calidad).

## Límites conocidos

- **Tu tienda real no la pudimos ver.** Si no tienes cuentas de operador, la parte del tope no te cambia nada hoy; la confirmación de la cifra sí la verás tú. Lo que ya estaba aprobado y sin pagar no se vuelve a revisar: mira el depósito antes de pagar.
- **No hay aviso automático** cuando una solicitud queda esperándote por pasar del tope: te lo tiene que decir quien atiende. Mientras tanto esa solicitud no se paga (pregunta 3).
- **Identificación (INE) y máximo por solicitud cuando el total sube por un alza: no entran aquí.** Hoy se revisan al cotizar y al ofertar, no al aprobar. Van en el cambio siguiente (turno 10). Mientras tanto: antes de pagar una solicitud que subió, compara el total con lo cotizado; si pasa de tu umbral de INE, revisa que el vendedor la tenga en su expediente.
- **Con la pantalla vieja abierta** (una pestaña sin recargar tras publicar), aprobar un alza da error hasta recargar. No paga nada por error. AL ABRIR: el texto exacto que se ve. Con esa pestaña vieja tampoco aplica el freno de «la carta cambió mientras la mirabas» hasta recargar: se comporta como hoy (nunca paga más que lo pactado).
- AL ABRIR: lo que anoten calidad y seguridad.

## Preguntas para ti (no frenan; rige lo que está entre paréntesis)

1. ¿Un alza que pasa el tope de quien atiende debe pasar por ti? (Sí)
2. Si ya autorizaste una oferta por encima del tope, ¿cualquier alza posterior también pasa por ti, aunque sea chica? (Sí)
3. ¿Quieres un correo automático cuando una solicitud quede esperándote por esto? (No por ahora; sería un cambio aparte)
4. Para el cambio siguiente: si llega algo que vale más y la solicitud pasa del máximo por solicitud, ¿puedes pagarlo tú confirmando la cifra? (Tú sí, el operador no. La INE se exige siempre)

## Orden

Es el turno 9. Va después de los paneles (AL ABRIR: los números de las anteriores).

## Revisiones

- **Servidor (backend):** AL ABRIR.
- **Pantalla (frontend):** AL ABRIR.
- **Calidad (qa):** AL ABRIR.
- **Seguridad (seguridad-lead):** AL ABRIR.
- **Revisiones automáticas:** AL ABRIR (las de la cabeza de la PR).
