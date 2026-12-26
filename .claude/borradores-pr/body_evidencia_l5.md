## Qué entra

- **De dónde sale:** no es un pedido tuyo. Lo encontró calidad el 23 de diciembre al revisar el segundo arreglo de «Precios con evidencia» (#213): si la tienda no podía comprobar precios, tú no te enterabas, y Configuración mostraba «Algo salió mal» sin dejarte apagarla desde ahí.
- **El quinto arreglo de «Precios con evidencia»: la falla se ve en el panel y siempre puedes apagarla.** Los avisos solo salen con el modo en «Activa»: con el modo en «Apagada» o en «Vigilando» no sale ninguno, aunque la comprobación esté caída (calidad: 8 de 8). El 23 de diciembre me dijiste que la apagaste. Dos detalles sí valen en cualquier modo: al guardar, la opción que elegiste queda marcada de inmediato, y si algo de esa sección no carga, la pantalla dice qué fue.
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

Va después del cuarto arreglo (#225) y del arreglo de las revisiones automáticas (#226), que publicaste el 26 de diciembre: aquí solo queda lo propio del quinto. Después va el sexto.

## Revisiones

- **Calidad (qa):** aprobado con observaciones en cuatro pasadas; la última, sobre `bcd6de78`, con este arreglo ya unido a lo publicado y al cuarto. Ninguna condiciona publicar. En esa última, con la tienda compilada y su propio servidor, en español y en inglés, en teléfono y en computadora: el aviso sale con el texto de arriba en Inicio (8 de 8) y en Configuración (8 de 8); al llegar desde el enlace de Inicio, el título y el aviso se ven enteros, sin desplazamiento lateral y con «Guardar modo» pulsable (8 de 8); con el modo en «Apagada» o en «Vigilando» no sale ningún aviso aunque la comprobación esté caída (8 de 8); el operador y otra cuenta de administración no ven ningún aviso ni lo consultan (8 de 8). En una pasada anterior, sobre `a402aeaa`: al guardar, el modo elegido queda marcado (96 de 96) y, si algo no carga, la sección dice qué fue y «Reintentar» responde (12 de 12).
- **Seguridad (seguridad-lead):** aprobado, sin hallazgos nuevos, en su pasada sobre `bcd6de78`, ya unido. El aviso y su consulta solo responden a tu cuenta; las demás cuentas y quien no tiene sesión quedan fuera (10 de 10 en los tres modos, con la comprobación sana y caída). No escribe nada. Apagar con la comprobación caída funcionó 10 de 10. El encendido automático no pisó tu «Apagada» en ninguno de 100 intentos simultáneos; sin el arreglo la pisaba en 52. En pasadas anteriores midió además que guardar el modo no dio ningún error (90 de 90) y que apagar con la comprobación caída funciona con otra cuenta guardando ajustes a la vez («Apagada» 30 de 30 y «Vigilando» 30 de 30).
- **Después de esas pasadas** publicaste la #224, la #225 y la #226. Al unirlas aquí no hubo ningún choque y el código de este arreglo quedó idéntico al que revisaron calidad y seguridad (medido archivo por archivo). Sobre lo publicado, esta publicación añade solo lo de este arreglo.
- **Revisiones automáticas de esta publicación:** en verde, 105 de 105 sobre esta versión (medido el 26 de diciembre a las 5:05 p. m. de México). Sin conflictos con lo publicado. La prueba larga del servidor corrió dos veces, ya en tres partes: 326 pruebas largas cada vez (las 325 publicadas más la nueva de este arreglo) y ninguna fallida; la parte más larga tardó 18 minutos 13 segundos, con un límite de 35. Las pruebas de la tienda en navegador, que incluyen la nueva de este aviso, también pasaron las dos veces.

🤖 Generated with [Claude Code](https://claude.com/claude-code)

https://claude.ai/code/session_01S6V7FxVDCBhLduwdp4Jv4R
