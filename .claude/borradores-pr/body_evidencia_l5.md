## Qué entra

- **De dónde sale:** no es un pedido tuyo. Lo encontró calidad el 23 de diciembre al revisar el segundo arreglo de «Precios con evidencia» (#213): si la tienda no podía comprobar precios, tú no te enterabas, y Configuración mostraba «Algo salió mal» sin dejarte apagarla desde ahí.
- **El quinto arreglo de «Precios con evidencia»: la falla se ve en el panel y siempre puedes apagarla.** Solo aplica con el modo en «Activa». Hoy la tienes apagada, así que al publicar no vas a notar ningún cambio.
- **Antes** (medido en pruebas, no en tu tienda): con el modo activo y la comprobación de precios caída no había ningún aviso, y en Configuración › «Precios con evidencia» salía «Algo salió mal» sin el selector de modo.
- **Ahora:**
  - **Aviso en Inicio y en Configuración, solo para tu cuenta.** Dice: «La tienda no puede comprobar los precios ahora. Mientras dure, las cartas sueltas que necesitan esa comprobación no tienen precio de compra (salvo el tuyo a mano) y los bounties quedan en pausa. La venta sigue con el último precio guardado. Se reanuda sola al arreglarse; si mañana sigue, avisa a sistemas. Con «Vigilando» o «Apagada», los precios se calculan como antes, sin revisar ventas, y no se vuelve a encender sola.» El de Inicio trae el enlace «Ver y cambiar el modo».
  - **Si la falla ya pasó**, el aviso lo cuenta durante 24 horas: «Hubo una falla al comprobar precios. Registrada: (fecha). La prueba de ahora sí funcionó…».
  - **El selector de modo y «Guardar modo» funcionan aunque la comprobación esté caída:** puedes pasar a «Apagada» o a «Vigilando (no cambia precios)». Pasar a «Activa» sigue bloqueado mientras no se pueda comprobar.
  - El aviso se quita solo cuando deja de aplicar. No tiene botón de cerrar.
  - **Al guardar el modo**, la opción que elegiste queda marcada de inmediato (antes volvía un instante a la anterior).
  - **Si algo no carga**, la pantalla dice qué fue («No se pudo cargar el informe de precios.» o «No se pudo cargar el modo actual.») en vez de «Algo salió mal».
  - **El encendido automático del estreno ya no puede pisar tu «Apagada»** aunque coincidan en el mismo instante (AL ABRIR: la cifra de seguridad).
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
- AL ABRIR: lo que digan calidad y seguridad en la segunda pasada.

## Orden

AL ABRIR: confirmar el orden y los números. Hoy: #214, #215, los dos arreglos de dinero de la mesa (ajustes y baja aceptada, independientes de este), el cuarto arreglo, este quinto y el sexto. Trae dentro los arreglos tercero y cuarto: si se publican antes, aquí solo queda lo propio.

## Revisiones

- **Calidad (qa):** AL ABRIR.
- **Seguridad (seguridad-lead):** aprobado con observaciones, sin hallazgos críticos, altos ni medios, sobre `d0647847`. El aviso y su consulta solo responden a tu cuenta: sin sesión, cliente, operador y otra cuenta de administración quedan fuera (30 de 30 cada uno). No escribe nada ni enseña datos internos. Apagar con la comprobación caída: «Apagada» 30 de 30 y «Vigilando» 30 de 30, también con otra cuenta guardando ajustes a la vez.
- **Revisiones automáticas:** AL ABRIR (las de la cabeza de la PR).

🤖 Generated with [Claude Code](https://claude.com/claude-code)

https://claude.ai/code/session_01S6V7FxVDCBhLduwdp4Jv4R
