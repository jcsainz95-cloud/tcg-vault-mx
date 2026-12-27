## Qué entra

- **De dónde sale:** no es un pedido tuyo. Seguridad lo encontró el 23 de diciembre al revisar el cuarto arreglo de «Precios con evidencia» y lo puso como condición para poder usar el modo «Activa».
- **El sexto arreglo de «Precios con evidencia»: la información de una versión no mueve el precio de venta de otra.** Solo aplica con el modo en «Activa». El 23 de diciembre me dijiste que la apagaste: con «Apagada» o «Vigilando» esta publicación no cambia ningún precio.
- **Antes** (medido en pruebas, no en tu tienda): con el modo activo, la información de mercado de una versión promo podía mover el precio de VENTA de la carta normal de esa misma carta: de MX$1,060.00 a MX$37.00 (promo barata) o a MX$10,351.00 (promo cara).
- **Ahora:**
  - **El precio de venta de la carta normal solo usa la información de la carta normal.** La de sus versiones promo, de mazo o de liga ya no cuenta para ella. En las mismas pruebas: MX$1,060.00 en los dos casos.
  - **Con duda, no se toma el número de otra.** Si la carta normal tiene más de un producto con información del mismo acabado, la tienda no fija el precio con esa información: sigue su precio de mercado de siempre.
  - **Cada versión se cuida con lo suyo.** Una versión de liga o con sello, promo, de mazo o de patrón conserva su precio solo cuando SU propia información está en duda; si no lo está, sigue su precio aunque la de la carta normal sí esté en duda.
  - **La compra no cambia** (ver «Límites conocidos»).
- No cambia pantallas ni textos.
- También entran notas del proyecto (registro de decisiones, tablero de estado y documentos de diseño). No cambian nada en la tienda.

## Base de datos

Sin migración. No se escribe ni se corrige ningún dato al publicar.

## Dinero

Toca el precio de VENTA publicado de cartas sueltas, solo con «Activa». No cambia pedidos ya hechos ni lo que la tienda paga al comprar. Los precios ya publicados no se recalculan al instante: se reescriben solos en la corrida diaria de precios (hasta 24 horas).

Cifras de las revisiones (pruebas, no tu tienda): la carta normal con una promo barata, antes MX$37.00 y ahora MX$1,060.00; con una promo cara, antes MX$10,351.00 y ahora MX$1,060.00.

## Cómo se revierte

Con el botón «Revert» de esta PR. Vuelve lo de «Antes»; no hay datos que deshacer.

## Qué revisar en la tienda después de publicar

Nada distinto a la vista.

**«Activa» todavía no.** Este arreglo es una de las condiciones (el cuarto, otra, ya está publicado), pero las revisiones dejaron seis más que siguen en fila:

1. En la mesa de compra, poder aprobar una carta que llega en otra versión como lo que es. Ya está construido y revisado; va en fila.
2. Que tus paneles hagan sus cuentas con el precio comprobado y no con el de mercado sin comprobar. Ya está construido y revisado; va en fila.
3. Al comprar una carta normal que no tiene precio de mercado, no cotizarla con la referencia de su versión promo.
4. Un aviso que pide la INE con un motivo que no es, en cartas con el bounty en pausa.
5. Una pieza con la información en duda que conserva un precio que venía de otra versión.
6. La pantalla «Proveedores», que con «Activa» sigue proponiendo precio contra el mercado sin comprobar.

Te aviso cuando estén. Encenderla sigue siendo decisión tuya.

## Límites conocidos

- **La compra sigue igual:** con el modo activo, la información de una versión parecida todavía puede hacer que la tienda ofrezca de MENOS al comprar la carta normal. Nunca de más. En las pruebas, con una versión barata la tienda ofreció MX$4.74 en vez de MX$369.60, igual que antes de este arreglo. Es la pregunta de abajo.
- **Precios ya publicados:** tardan hasta 24 horas en reescribirse. Si el modo hubiera estado en «Activa», un precio ya movido por otra versión se corrige en esa corrida, salvo que la información de la propia carta normal esté en duda: entonces se conserva hasta que se aclare. Por eso conviene publicar esto antes de encender «Activa».
- **No tiene que ver con el Mewtwo VSTAR** que viste el 22 de diciembre. Ese precio ya cambió solo: el 26 de diciembre leí en la tienda pública MX$241.00 (antes MX$2,062.00). No afirmo la causa; este arreglo no lo tocó.
- No medido: tu tienda; cuántas cartas tienen una versión con información capaz de mover a la normal.

## Pregunta para ti (no frena; rige lo que está entre paréntesis)

1. Al COMPRAR la carta normal, ¿se deja que la información de una versión parecida pueda bajar lo que la tienda ofrece? (Sí, como hoy: nunca sube un pago. Cambiarlo sería otro arreglo aparte.)

## Orden

El cuarto arreglo (#225) y el quinto (#227) ya están publicados, igual que la #223. Esta es la única publicación abierta. Lo siguiente en fila: «Cartas con patrón en la mesa de compra».

## Revisiones

- **Servidor (backend):** dicho por él: reprodujo el defecto en pruebas (de 106000 a 3700 y a 1035100 centavos) y lo dejó en 106000. La suite propia del arreglo pasa 60 de 60.
- **Seguridad (seguridad-lead):** aprobado, sobre la unión con el quinto arreglo (`8cffeb3d`). Dicho por ella: con los procesos reales de precios (importar, barrer y la corrida diaria), la carta normal tomó el precio de una versión hermana 0 de 60 veces, con el modo apagado y con el activo, y 0 de 300 con información barata o cara de la hermana; sin el arreglo, 10 de 20. Con «Apagada» y «Vigilando», 0 lecturas de esa información. 5 de 5 mutaciones salen rojas. Deja dos detalles menores de orden del código, anotados con fecha 31 de enero.
- **Calidad (qa):** aprobado con observaciones, sobre la misma unión. Dicho por ella: 328 de 328 pruebas en los dos órdenes; con «Apagada» y «Vigilando», 294 precios en cuatro lugares (ficha, carrito, cobro y fila del inventario) iguales con y sin el arreglo; con «Activa», la carta normal en MX$1,060.00 donde antes daba MX$37.00 o MX$10,351.00; la compra, 18 de 18 igual que antes. Sin navegador: este arreglo no tiene pantalla. Sus observaciones son dos detalles menores de las pruebas, anotados con fecha.
- **Después de esas pasadas** publicaste de la #223 a la #227. Al unirlas aquí no hubo ningún choque, y el código de este arreglo quedó idéntico al que revisaron calidad y seguridad (medido archivo por archivo). Sobre lo publicado, esta publicación añade solo lo de este arreglo: 11 archivos. La carpeta de la base de datos quedó igual a la publicada.
- **Revisiones automáticas de esta publicación:** en curso sobre esta versión; te aviso cuando terminen. Las de la rama antes de unir lo publicado (`8cffeb3d`): 51 de 51 en verde.

🤖 Generated with [Claude Code](https://claude.com/claude-code)

https://claude.ai/code/session_01S6V7FxVDCBhLduwdp4Jv4R
