<!-- BORRADOR (orquestador). Rama: claude/referencia-hermana → production. Se publica SOLA.
     Todo lo marcado «AL ABRIR» se completa con lo MEDIDO por backend, qa y seguridad-lead; no abrir con marcas dentro.
     Título propuesto: «El precio de la carta normal ya no toma el de otra versión (arreglo urgente de precios)» -->

## De dónde sale esto

No es un pedido tuyo. Lo encontró la revisión de seguridad del sexto arreglo de «Precios con evidencia» el 24 de diciembre. El problema existe hoy en la tienda, con «Precios con evidencia» en cualquier modo, también apagada.

**El problema:** al vigilar los precios, la tienda mezclaba las cotizaciones de las otras versiones de una carta (con sello, promo, de deck o de patrón) con las de la carta normal. En las pruebas, una carta normal de MX$1,060 recién dada de alta quedó en MX$20,610 o en MX$73, según la otra versión.

## Qué entra

- **La carta normal se cotiza solo con la carta normal.** Ninguna otra versión le mueve el precio, se lo frena ni le abre un «precio por revisar».
- **Cada versión especial se compara contra su propio precio anterior.** Si su mercado da un salto grande, la tienda espera hasta 3 días antes de tomar el precio nuevo. Ya no abre un caso en la carta normal.
- **Limpieza al publicar.** La tienda cierra sola los «Precios por revisar» que nacieron por otra versión, y retira los precios que aceptaste ahí cuando en realidad eran de otra versión.
- **Conteo.** Deja en «Bitácora de auditoría» cuántas cartas estaban afectadas.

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

AL ABRIR: decirle a qué hora NO publicar (la del recálculo diario de precios) y que no haya nadie usando «Precios por revisar» durante los minutos de la publicación; según lo que lea el servidor sobre el orden de candados de la corrección y lo que mida seguridad. Motivo en llano: si la corrección chocara con algo que se guarda en ese instante podría fallar y dejar atoradas las publicaciones siguientes.

## Cómo se revierte

Con «Revert» de esta publicación vuelve el código anterior. Lo que la corrección cerró o borró **no vuelve solo**: queda anotado en la bitácora y se repone a mano. AL ABRIR: resultado del ensayo de reversa.

## Qué revisar en tu tienda

1. «Configuración» › «Bitácora de auditoría»: busca el conteo (AL ABRIR: cómo se llama en «Filtrar por acción») y lee cuántas cartas se corrigieron y cuántas quedaron sin precio.
2. «Precios por revisar»: los casos que queden deben ser de la propia carta.
3. AL ABRIR: una carta concreta para comprobar en la ficha.

## Límites que conviene que sepas

- Mientras una versión especial está retenida (hasta 3 días) se vende al último precio que tenía, y **no llega aviso**; queda rastro en la bitácora.
- Una carta que no tiene versión normal en el catálogo sigue como hoy.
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
