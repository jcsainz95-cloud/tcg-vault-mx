<!-- BORRADOR (orquestador). Rama: claude/referencia-hermana → production. Se publica SOLA.
     Todo lo marcado «AL ABRIR» se completa con lo MEDIDO por backend, qa y seguridad-lead; no abrir con marcas dentro.
     Título propuesto: «El precio de la carta normal ya no toma el de otra versión (arreglo urgente de precios)» -->

## De dónde sale esto

No es un pedido tuyo. Lo encontró la revisión de seguridad del sexto arreglo de «Precios con evidencia» el 24 de diciembre. El problema existe hoy en la tienda, con «Precios con evidencia» en cualquier modo, también apagada.

**El problema:** al vigilar los precios, la tienda mezclaba las cotizaciones de las otras versiones de una carta (con sello, promo, de deck o de patrón) con las de la carta normal. En las pruebas, una carta normal de MX$1,060 recién dada de alta quedó en MX$20,610 o en MX$73, según la otra versión.

## Qué entra

- **La carta normal se cotiza solo con la carta normal.** Ninguna otra versión le mueve el precio, se lo frena ni le abre un «precio por revisar».
- **Cada versión especial se compara contra su propio precio anterior.** Si su mercado da un salto grande, la tienda espera hasta 3 días antes de tomar el precio nuevo. Ya no abre un caso en la carta normal.
- **El primer enlace de una versión nueva.** Cuando la tienda enlaza por primera vez una versión especial de una carta, la trata como versión especial desde ese momento. Antes la juzgaba como si fuera la carta normal (lo encontró la revisión de diseño de este mismo arreglo).
- **La carta normal se enlaza primero.** La tienda enlaza un número limitado de cartas por corrida. Antes podía alcanzar ese límite habiendo enlazado solo la versión especial; la normal se quedaba sin enlazar y tomaba el precio de la especial. Ahora la normal va por delante.
- **Limpieza al publicar.** La tienda cierra sola los «Precios por revisar» que nacieron por otra versión, y retira los precios que aceptaste ahí cuando en realidad eran de otra versión.
- **Conteo.** Deja en «Bitácora de auditoría» cuántas cartas estaban afectadas. Para que lo puedas leer, la bitácora ahora enseña a tu cuenta el detalle de las anotaciones de este arreglo.

## Qué vas a notar

- AL ABRIR: cifras medidas (venta y compra, antes y después).
- Las cartas normales cuyo único precio venía de otra versión se quedan **sin precio y dejan de venderse** hasta tener cotización propia o un precio a mano tuyo. El conteo dice cuántas son.
- La tienda vuelve a ofrecer compra por las cartas que estaban «en revisión» por culpa de otra versión.
- AL ABRIR: si el Mewtwo VSTAR quedó entre las afectadas (hoy: no confirmado).

## Base de datos

No cambia la estructura. Al arrancar corre **una sola vez** una corrección de datos:
- cierra los casos contaminados de «Precios por revisar»;
- **borra** los precios aceptados que eran de otra versión (sus valores quedan anotados en la bitácora);
- escribe el conteo.

«Precio a mano» no se toca. Pedidos ya cobrados o apartados no se corrigen.

## Antes de publicar

1. Mientras publicas, no resuelvas nada en «Precios por revisar» (ni «Aceptar» ni «Conservar»).
2. Recomendado, no obligatorio: publica lejos de las horas en que la tienda actualiza o enlaza precios sola. Con los horarios de fábrica son las 6:00 p. m., 11:00 p. m., 3:30 a. m. y 6:00 a. m., hora de CDMX; los que tenga configurados tu tienda no los puedo leer. Si coincide, mira el primer punto de «Límites».
3. La corrección no puede atorar la publicación ni las siguientes. No se queda esperando a nada que esté ocupado: lo intenta cada segundo durante un minuto y cuarto. Si para entonces algo sigue ocupado, corrige todo lo que está libre (carta por carta, nunca una carta a medias) y deja anotado lo que faltó; no falla. Abajo te digo dónde mirarlo. AL ABRIR: las cifras de seguridad (cuánto tardó en el peor caso, la corrección contra el servidor anterior escribiendo, y con la bitácora ocupada).

## Cómo se revierte

Con «Revert» de esta publicación vuelve el código anterior. Lo que la corrección cerró o borró **no vuelve solo**: queda anotado en la bitácora y se repone a mano. AL ABRIR: resultado del ensayo de reversa.

## Qué revisar en tu tienda

1. «Configuración» › «Bitácora de auditoría». En «Filtrar por acción» escribe completo `pricing.sibling_reference.census` (tiene que ser exacto). Pulsa «Ver detalle» y mira la parte «Después». Los renglones salen con su nombre técnico:
   - Si `deferredCases` y `deferredRows` dicen **0**, quedó todo aplicado. `closedCards` es cuántas cartas se corrigieron, `closedCases` cuántos casos se cerraron y `deletedAcceptRows` cuántos precios aceptados se retiraron.
   - Si alguno de esos dos no es 0, eso es lo que faltó (lo demás sí quedó corregido). Avísame y no pulses «Aceptar» en «Precios por revisar» hasta la corrección.
   - Si no aparece ninguna fila con ese nombre, no está comprobado que la corrección corrió. Avísame igual y no aceptes casos.
   - AL ABRIR: el nombre exacto del renglón de piezas que quedaron sin precio y cómo se ven `finalPassCases` y `finalPassRows` (lo que se corrigió en el último intento), confirmado en pantalla por calidad.
2. Opcional, para no esperar hasta 24 horas a que se corrijan los precios ya publicados: «Catálogo y precios» › «Actualizar precios ahora». Actualiza todos los precios, no solo los afectados. AL ABRIR: confirmado en pantalla por calidad.
3. «Precios por revisar»: los casos que queden deben ser de la propia carta. Durante los primeros 4 días, si ves una carta normal con un precio propuesto que se parece al de su versión con sello o promo, no lo aceptes y avísame.
4. AL ABRIR: una carta concreta para comprobar en la ficha.

## Límites que conviene que sepas

- **Si publicas justo cuando la tienda está actualizando precios**, el servidor anterior puede volver a abrir un «precio por revisar» contaminado durante los minutos del relevo (hasta 5). Se limpia solo: lo cierra la siguiente actualización (hasta 12 horas) o caduca (hasta 3 días más). Mientras esté abierto, la compra de esa carta queda en pausa y, si lo aceptaras, publicarías el precio de la otra versión. AL ABRIR: lo que mida seguridad de esa limpieza.
- **Si algo sigue ocupado todo el minuto y cuarto**, eso queda sin corregir y sigue como hoy: en el ejemplo de las pruebas, una normal de MX$1,060 con otra versión en MX$53 se vendería o compraría sobre MX$53 hasta que la siguiente actualización de precios lo supere o se publique una corrección nueva. Por eso el primer punto de «Qué revisar». AL ABRIR: lo que midan calidad y seguridad de cuánto dura.
- Mientras una versión especial está retenida (hasta 3 días) se vende al último precio que tenía, y **no llega aviso**; queda rastro en la bitácora.
- La actualización de precios de las 6:00 p. m. y las 6:00 a. m. todavía escribe el precio de una versión especial sin ese freno: esa versión puede cambiar mucho de una actualización a otra. Ya pasaba antes; queda anotado como arreglo aparte.
- Crear una solicitud de compra no mira si la carta tiene un «precio por revisar» abierto. Ya pasaba antes; queda anotado como arreglo aparte.
- La bitácora enseña el conteo con nombres técnicos. Ponerles nombre en español queda para un arreglo de pantalla.
- Una carta que no tiene versión normal en el catálogo sigue como hoy.
- Las cartas que HOY ya estén enlazadas solo a una versión especial (sin su normal) siguen igual: este arreglo evita casos nuevos. Cuántas hay: no medido. Queda anotado como arreglo aparte (31 de enero).
- Cuántas cartas tuyas estaban afectadas: no medido antes de publicar; lo dirá el conteo.
- AL ABRIR: lo que las revisiones dejen como no medido.

## Preguntas (si no contestas, rige lo indicado)

1. Si algún pedido ya se cobró o apartó con el precio de otra versión, ¿se deja como está? **Sí.**
2. Los precios que aceptaste en «Precios por revisar» y que eran de otra versión, ¿se retiran solos al publicar? **Sí** (quedan anotados; la carta queda sin precio hasta que tenga cotización propia o le pongas uno).

## Revisiones

- Calidad: AL ABRIR.
- Seguridad: AL ABRIR.
- Revisiones automáticas: AL ABRIR.

🤖 Generated with [Claude Code](https://claude.com/claude-code)

https://claude.ai/code/session_01S6V7FxVDCBhLduwdp4Jv4R
