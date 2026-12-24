## Qué entra

- **De dónde sale:** no es un pedido tuyo. Lo encontró calidad el 23 de diciembre al revisar el segundo arreglo de «Precios con evidencia» (#213): si la tienda no podía comprobar precios, tú no te enterabas, y Configuración mostraba «Algo salió mal» sin dejarte apagarla desde ahí.
- **El quinto arreglo de «Precios con evidencia»: la falla se ve en el panel y siempre puedes apagarla.** Solo aplica con el modo en «Activa». Hoy la tienes apagada, así que al publicar no vas a notar ningún cambio.
- **Antes** (medido en pruebas, no en tu tienda): con el modo activo y la comprobación de precios caída no había ningún aviso, y en Configuración › «Precios con evidencia» salía «Algo salió mal» sin el selector de modo.
- **Ahora:**
  - **Aviso en Inicio y en Configuración, solo para tu cuenta.** Dice: «La tienda no puede comprobar los precios ahora. Mientras dure, las cartas sueltas sin gradear pueden quedarse sin precio de compra (salvo el tuyo a mano) y sus bounties en pausa. La venta sigue con el último precio guardado. Se reanuda sola al arreglarse; si mañana sigues viendo este aviso, avisa a sistemas. Si pones «Vigilando» o «Apagada», vuelven la compra y los bounties calculados como antes, sin revisar ventas (pagarías sin esa protección), y no se vuelve a encender sola.» El de Inicio trae el enlace «Ver y cambiar el modo».
  - **Si la falla ya pasó**, el aviso lo cuenta durante 24 horas: «Hubo una falla al comprobar precios. Registrada: (fecha). La prueba de ahora sí funcionó: se reanudó sola y no tienes que cambiar el modo. Mientras duró, las cartas sueltas sin gradear pudieron quedarse sin precio de compra (salvo el tuyo a mano) y sus bounties en pausa; la venta usó el último precio guardado. Las solicitudes de venta de ese rato pueden traer cartas sin precio: pónselo al revisarlas.» Ese trae el enlace «Ver el modo».
  - **El selector de modo y «Guardar modo» funcionan aunque la comprobación esté caída:** puedes pasar a «Apagada» o a «Vigilando (no cambia precios)». Pasar a «Activa» sigue bloqueado mientras no se pueda comprobar.
  - El aviso se quita solo cuando deja de aplicar. No tiene botón de cerrar.
  - **Al guardar el modo**, la opción que elegiste queda marcada de inmediato (antes volvía un instante a la anterior).
  - **Si algo no carga**, la pantalla dice qué fue («No se pudo cargar el informe de precios.» o «No se pudo cargar el modo actual.») en vez de «Algo salió mal».
  - **El encendido automático del estreno ya no puede pisar tu «Apagada»** aunque coincidan en el mismo instante. Seguridad lo forzó 400 veces y no la pisó ninguna; sin el arreglo la pisaba en 33, 36 y 39 de cada 60 intentos.
- También entran notas del proyecto (registro de decisiones, tablero de estado y documentos de diseño). No cambian nada en la tienda.

## Base de datos

Sin migración. El aviso solo lee; no guarda nada nuevo.

## Dinero

No cambia precios, cobros ni pagos. Te deja ver la falla y apagar el modo.

## Cómo se revierte

Con el botón «Revert» de esta PR. Vuelve lo de «Antes».

## Qué revisar en la tienda después de publicar

1. Entra a Configuración › «Precios con evidencia»: el selector debe marcar el modo que tienes guardado y «Guardar modo» debe responder.
2. En Inicio no debe aparecer ningún aviso: con el modo apagado nunca sale.

## Límites conocidos

- Te enteras al abrir el panel; este arreglo no manda correo.
- No se sabe cuánto duró una falla: se registra una por día.
- Si lo que falla es el registro de cambios del panel, y no la comprobación de precios, guardar el modo también falla (seguridad: 5 de 5). Es otro tipo de falla; queda anotado.
- Si el servidor corre en más de una copia, la otra obedece el cambio de modo en unos 30 segundos.
- **Pregunta para ti (si no dices nada, queda así):** si la apagas durante una falla, ¿quieres que se vuelva a encender sola al arreglarse? Por defecto: no; la enciendes tú. Seguridad midió que, dejándola en «Apagada», no se vuelve a encender sola (30 de 30, simulando 60 días).
- **Segunda pregunta (si no dices nada, queda así):** si nunca hubieras cambiado el modo y estuviera en «Vigilando», la tienda pasaría sola a «Activa» al cumplirse la vigilancia, como avisa la pantalla. ¿Quieres que «Guardar modo» sin cambiar nada también cuente como decisión tuya y lo impida? Por defecto: no. Si ya guardaste «Apagada» con tu cuenta, como me dijiste el 23 de diciembre, esto no te aplica.
- En un teléfono, el aviso de una falla en curso ocupa unas 10 líneas y empuja «Alertas de envíos» por debajo de la primera pantalla (calidad).
- El aviso de una falla ya pasada te manda a ponerles precio a las solicitudes de venta de ese rato, pero no trae enlace a «Solicitudes de venta». Queda anotado para un arreglo de pantalla aparte.
- Fuera de la sección «Precios con evidencia», si los ajustes no cargan, el resto de Configuración todavía dice «Algo salió mal» (12 lugares; ya pasaba antes de este arreglo). Queda anotado para ese mismo arreglo de pantalla.

## Orden

AL ABRIR: confirmar el orden y los números. Hoy: #215 y #216, el arreglo urgente del precio de la carta normal, baja aceptada y lo que ve el vendedor (los tres independientes de este), el cuarto arreglo, este quinto y el sexto. Trae dentro los arreglos tercero y cuarto: si se publican antes, aquí solo queda lo propio.

## Revisiones

- **Calidad (qa):** aprobado con observaciones en tres pasadas (la última sobre `fac824c9`); ninguna condiciona publicar. Con la tienda compilada y su propio servidor, en español y en inglés, en teléfono y en computadora: el aviso sale con el texto de arriba, letra por letra, en Inicio (8 de 8) y en Configuración (8 de 8), entero y sin cortes (8 de 8), cada variante con su enlace (8 de 8); las cuentas que no son la tuya no ven ningún aviso; al guardar, el modo elegido queda marcado (96 de 96); si algo no carga, la sección dice qué fue y «Reintentar» responde (12 de 12) y nunca dice «Algo salió mal».
- **Seguridad (seguridad-lead):** aprobado en su segunda pasada, sin hallazgos críticos, altos ni medios, sobre `a402aeaa`. El aviso y su consulta solo responden a tu cuenta: sin sesión, cliente, operador y otra cuenta de administración quedan fuera (30 de 30 cada uno). No escribe nada ni enseña datos internos. Guardar el modo no dio ningún error (90 de 90). En la primera pasada midió que apagar con la comprobación caída funciona: «Apagada» 30 de 30 y «Vigilando» 30 de 30, también con otra cuenta guardando ajustes a la vez.
- **Después de la revisión de seguridad** solo cambió la redacción del aviso y el nombre de su enlace (4 archivos de pantalla, commit `459b1f80`). Ese cambio lo revisó calidad en su tercera pasada.
- **Revisiones automáticas:** AL ABRIR (las de la cabeza de la PR).

🤖 Generated with [Claude Code](https://claude.com/claude-code)

https://claude.ai/code/session_01S6V7FxVDCBhLduwdp4Jv4R
