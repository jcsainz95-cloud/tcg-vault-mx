<!-- BORRADOR (orquestador). Rama: claude/referencia-hermana → production. Se publica SOLA. Cabeza: 585d9162 (unión con production 924d919c).
     Título: «El precio de la carta normal ya no toma el de otra versión (arreglo urgente de precios)»
     Quedan 2 marcas «AL ABRIR» (al final, en «Revisiones»). Quitar este comentario al abrir. -->

## De dónde sale esto

No es un pedido tuyo. Lo encontró la revisión de seguridad del sexto arreglo de «Precios con evidencia» el 24 de diciembre. El problema existe hoy en la tienda, con «Precios con evidencia» en cualquier modo, también apagada.

**El problema:** la tienda mezclaba las cotizaciones de las otras versiones de una carta (con sello, promo, de deck o de patrón) con las de la carta normal. Calidad lo repitió contra la versión publicada hoy: en 9 de 18 lecturas la carta normal salía con la cifra de otra versión; con este arreglo, en 0 de 16.

## Lo que te toca a ti, en orden

**Antes de publicar**

1. «Configuración» › «Precios con evidencia»: el «Modo» debe decir «Apagada» o «Vigilando (no cambia precios)». Si dice «Activa», no publiques y avísame.
2. Desde ahora y hasta terminar el paso 5, no pulses «Aceptar» ni «Conservar» en «Configuración» › «Precios por revisar».
3. Publica. Mejor lejos de las horas en que la tienda actualiza precios sola: con los horarios de fábrica son las 6:00 p. m., 11:00 p. m., 3:30 a. m. y 6:00 a. m., hora de CDMX (los que tenga tu tienda no los puedo leer).

**Después de publicar (obligatorio, en computadora)**

4. Espera mi aviso de que la versión nueva ya está arriba (las dos publicaciones anteriores tardaron menos de 2 minutos). Si pulsas el paso 5 mientras la tienda cambia de versión, la actualización se corta y no corrige nada (en la prueba, las 3 piezas siguieron mal hasta volver a pulsar). Si en 15 minutos no te he escrito, sigue tú.
5. «Catálogo y precios» › «Actualizar precios ahora». No cierres ni recargues esa pantalla (el aviso se pierde). Espera a que diga «Actualización de precios completada: … set(s) procesados.» y unos minutos más.
   - Si sale «Error del servidor. Intenta de nuevo.», la tienda estaba cambiando de versión: espera un par de minutos y púlsalo otra vez (en la prueba, al segundo intento corrigió 3 de 3).
   - Si dice «Ya hay una ingesta de precios en curso; no se encoló otra.», espera a que termine esa y púlsalo otra vez.
   - Si dice «Pausado por límite diario del proveedor…», ya no saldrá «completada»; los precios publicados se recalculan igual (leído en el código, no medido). Avísame.
   - **Hasta que termine este paso, las cartas que hoy ya están en venta con el precio de otra versión se siguen vendiendo a ese precio.** Si no lo haces, se corrigen solas en la actualización diaria (5:00 a. m. de CDMX con el horario de fábrica).
6. «Configuración» › «Bitácora de auditoría». En «Filtrar por acción» escribe completo `pricing.sibling_reference.census`, pulsa «Ver detalle» y mira la parte «Después»:
   - `deferredCases: 0` y `deferredRows: 0` quieren decir que la limpieza quedó completa. `closedCards` son las cartas corregidas, `closedCases` los casos cerrados y `deletedAcceptRows` los precios aceptados que se retiraron.
   - Si alguno de esos dos no es 0, o si dice «Página 1 de 1 · 0 registros», avísame y sigue sin resolver «Precios por revisar».
7. «Catálogo y precios» › «Cola de precio pendiente»: las cartas que quedaron sin precio salen ahí como «SIN MERCADO». Si quieres venderlas ya, ponles precio con «Fijar precio»; si no, quedan fuera de la tienda hasta tener cotización propia.
8. «Configuración» › «Precios por revisar»: después del paso 5 pueden salir ahí algunas de las cartas corregidas, como «Salto en venta» y «Sin precio previo». Son las que no tenían un precio propio anterior con el que comparar (en la prueba, 2 de 2). Su precio de VENTA ya quedó corregido; su COMPRA queda en pausa hasta que resuelvas la tarjeta con la regla del paso 9.

**De ahí en adelante**

9. En «Precios por revisar» la tarjeta no dice de qué versión viene la cifra. La cifra de «Aceptar publica …» es la de mercado; al publicar, la tienda le suma su margen y el IVA (en la prueba, mercado MX$982.62 y venta MX$1,393.00). Si esa cifra de mercado es lógica para la carta normal, «Aceptar». Si no lo es, o dudas, «Precio a mano». «Conservar» deja la compra de esa carta en pausa (leído en el código, no medido).

## Qué entra

- **La carta normal se cotiza solo con la carta normal.** Ninguna otra versión le mueve el precio, se lo frena ni le abre un «precio por revisar».
- **Las versiones especiales se comparan contra su propio precio anterior**, ya no contra la carta normal, y ya no abren un caso en la normal. Ese freno todavía tiene un hueco: mira «Límites».
- **El primer enlace de una versión nueva.** Cuando la tienda enlaza por primera vez una versión especial, la trata como versión especial desde ese momento. Antes la juzgaba como si fuera la carta normal.
- **La carta normal se enlaza primero.** La tienda enlaza un número limitado de cartas por corrida. Antes podía llegar al límite habiendo enlazado solo la versión especial, y la normal tomaba su precio. Ahora la normal va por delante.
- **Limpieza al publicar.** La tienda cierra sola los «Precios por revisar» que nacieron por otra versión y retira los precios que aceptaste ahí cuando en realidad eran de otra versión. En la prueba de calidad cerró 5 casos, retiró 3 precios aceptados y dejó solo el caso legítimo.
- **Conteo.** Deja en «Bitácora de auditoría» cuántas cartas y casos corrigió; tu cuenta puede leer ese detalle.

## Qué vas a notar

- En la prueba, una carta normal con mercado de MX$1,483, que tenía una versión 20 veces más cara y otra 20 veces más barata: ficha, carrito y cobro en MX$2,089, y compra en MX$741.50. La pieza con sello conserva su propio precio (MX$40,009 antes y después).
- **La limpieza no toca los precios ya publicados; eso lo hace el paso 5.** En la prueba, tres piezas siguieron en MX$40,009, MX$40,009 y MX$158 después de publicar, y se podían comprar. Al pulsar «Actualizar precios ahora» se corrigieron las 3: las que tienen cotización propia pasaron a MX$2,089; la que no tiene quedó como «PRECIO PENDIENTE» («Hoy no tenemos esta carta.») y no se puede comprar.
- **La compra de las cartas corregidas.** En la prueba, la carta que ya tenía historial propio volvió a tener oferta de compra (MX$741.50). Las dos que no tenían un precio propio anterior salieron en «Precios por revisar» después del paso 5 y su compra quedó en pausa hasta resolverlas (paso 8). La venta queda corregida en los dos casos.
- Si el Mewtwo VSTAR estaba entre las afectadas no lo puedo saber antes de publicar. Al terminar el paso 5 reviso su ficha pública y te digo.

## Base de datos

No cambia la estructura. Al arrancar corre **una sola vez** una corrección de datos:
- cierra los casos contaminados de «Precios por revisar»;
- **borra** los precios aceptados que eran de otra versión (sus valores quedan anotados en la bitácora);
- escribe el conteo.

«Precio a mano» no se toca. Pedidos ya cobrados o apartados no se corrigen.

**No puede atorar la publicación.** No se queda esperando a nada que esté ocupado: lo intenta cada segundo durante un minuto y cuarto; si algo sigue ocupado, corrige lo que está libre (carta por carta, nunca una a medias), anota lo que faltó y termina. Seguridad lo midió: 30 de 30 publicaciones de ensayo, con la versión de hoy aceptando, conservando y actualizando a la vez, terminaron en segundos sin fallar ni quedar a medias. Con algo ocupado todo el rato tardó de 75 a 93 segundos; el peor caso que encontró fueron 101 segundos, de 300 que hay de margen.

## Cómo se revierte

Con «Revert» de esta publicación vuelve el código anterior; seguridad ensayó que la tienda arranca bien así. Lo que la corrección ya cerró o borró **no vuelve solo**: queda anotado en la bitácora y, si quisieras de vuelta un precio retirado, se pone con «Precio a mano». Si llegas a revertir, avísame: después hay que reponer el registro de la corrección en una publicación aparte, que no cambia nada en la tienda.

## Límites que conviene que sepas

- **El paso 5 es una actualización completa de precios**, no solo de las cartas afectadas, y usa parte del presupuesto diario del proveedor, como cualquier actualización. En la prueba tardó segundos con un catálogo diminuto; cuánto tarda en tu tienda: no medido.
- **El hueco del freno de las versiones especiales.** La actualización de las 6:00 p. m. y las 6:00 a. m., y también el botón del paso 5, escriben el precio de una versión especial sin ese freno. En la prueba, una pieza con sello pasó de MX$40,009 a MX$399,846 de una actualización a otra. Ya pasaba antes; queda como arreglo aparte (31 de enero). Mientras una versión especial sí está retenida (hasta 3 días) se vende al último precio que tenía y no llega aviso; queda rastro en la bitácora.
- **Compra de una carta cuya versión normal también saltó.** Hoy esa compra está en pausa por el caso contaminado. Al cerrarlo, la compra toma el precio nuevo de la propia carta sin pasar por revisión: en la prueba subió de MX$741.50 a MX$7,415. El paso 5 vuelve a abrir el caso solo si tienes una pieza de esa carta en venta y el salto es de ese día (leído en el código, no medido); si no, el precio nuevo se queda. Exige las dos cosas a la vez. Ninguna compra se paga sola: pasa por «Solicitudes de venta» y el depósito lo haces tú. Arreglo aparte (31 de enero).
- **Si publicas justo cuando la tienda actualiza precios**, la versión anterior puede volver a abrir un caso contaminado durante el relevo (en los ensayos de seguridad sí pasó). Lo cierra la siguiente actualización (hasta 12 horas) o caduca (hasta 3 días más). Si lo aceptaras, publicarías el precio de la otra versión: por eso los pasos 2 y 9.
- **Si algo sigue ocupado todo el minuto y cuarto**, eso queda sin corregir y sigue como hoy. En la prueba, la carta se compraría a MX$14,360 si la otra versión es más cara (su compra normal es MX$741.50) o a MX$43.85 si es más barata. Con cotización propia lo corrige el paso 5 (medido 1 de 1). Sin cotización propia no se arregla solo: abre un caso con la cifra de la otra versión y hace falta una corrección nueva. Por eso el paso 6.
- **Con «Precios con evidencia» en «Activa»**, una pieza cuyo precio está congelado no se corregiría ni con el paso 5 ni con la actualización diaria (leído en el código, no medido). Por eso el paso 1. Queda como requisito antes de volver a poner «Activa».
- El conteo no dice cuáles piezas siguen con el precio de otra versión ni cuántas (en la prueba marcó 1 y eran 3). No hace falta para corregirlas: el paso 5 recalcula todas. Enseñar la lista queda como arreglo aparte (31 de enero), igual que mostrar la versión en la tarjeta de «Precios por revisar».
- Crear una solicitud de compra no mira si la carta tiene un «precio por revisar» abierto. Ya pasaba antes; arreglo aparte.
- La bitácora enseña el conteo con nombres técnicos; ponerles nombre en español queda para un arreglo de pantalla.
- Una carta que no tiene versión normal en el catálogo sigue como hoy. Las cartas que HOY ya estén enlazadas solo a una versión especial también: este arreglo evita casos nuevos (cuántas hay: no medido; arreglo aparte, 31 de enero).
- No medido: tu tienda, el proveedor real, cuántas cartas tuyas estaban afectadas (lo dirá el conteo) y las horas configuradas en tu tienda.

## Preguntas (si no contestas, rige lo indicado)

1. Si algún pedido ya se cobró o apartó con el precio de otra versión, ¿se deja como está? **Sí.**
2. Los precios que aceptaste en «Precios por revisar» y que eran de otra versión, ¿se retiran solos al publicar? **Sí.** Quedan anotados en la bitácora; tras el paso 5 la carta toma su precio normal si tiene cotización propia y, si no la tiene, queda como «PRECIO PENDIENTE» hasta que la tenga o le pongas precio.

## Revisiones

- **Calidad:** APROBADO CON OBSERVACIONES. 32 de 32 pruebas del arreglo, y el caso completo por pantalla en teléfono y computadora. Su condición era corregir este texto (hecho). En su corrida local salieron rojas 12 de 580 pruebas generales (10 fallan igual en la versión publicada hoy y 2 pasan corridas solas) y 14 de 33 recorridos de navegador, que fallan igual con y sin este arreglo; no vienen de aquí y la causa no está diagnosticada.
- **Seguridad:** APROBADO, sin hallazgos críticos ni altos. Su condición es el paso 5. Sus pruebas detectaron 33 de 41 errores sembrados a propósito; cubrir los otros 8 queda como arreglo aparte (31 de enero). Solo tu cuenta puede leer el detalle del conteo.
- **Diseño:** el arquitecto ratificó publicar sin más cambios de código, con el paso 5 obligatorio, y dejó cada pendiente con responsable y fecha.
- **Pasada final de calidad sobre esta misma versión, ya unida con lo publicado el 24:** por pantalla, el paso 5 corrigió 3 de 3 con «Precios con evidencia» en «Apagada» y 3 de 3 en «Vigilando (no cambia precios)»; sin pulsarlo, la actualización diaria corrigió 3 de 3 al día siguiente (simulado). 32 de 32 pruebas del arreglo, 95 de 95 de las del arreglo publicado el 24 y 23 de 23 de la que vigila la base de datos. En 15 de 15 lecturas de venta y 15 de 15 de compra, la carta normal quedó igual que una carta sin otras versiones. Su condición era corregir tres frases de este texto y añadir el paso 8 (hecho). No medido: «Activa» con precio congelado, el proveedor real y teléfono.
- **Revisiones automáticas:** AL ABRIR.

🤖 Generated with [Claude Code](https://claude.com/claude-code)

https://claude.ai/code/session_01S6V7FxVDCBhLduwdp4Jv4R
