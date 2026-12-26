<!-- BORRADOR del orquestador. Rama `claude/foto-patron-costo` (desde lo publicado `3f9b8f89`). Código `e2c77042`; tablero `b759c504`. Seguridad ya aprobó con observaciones (`46787bad`). FALTA: veredicto de calidad (en navegador), CI de la cabeza final, unir `production` antes de abrir. Lo marcado «AL ABRIR» no está medido todavía. -->

## De dónde sale esto

No es un pedido tuyo. Lo vio el arquitecto el 26 de diciembre, leyendo el código mientras se preparaban los paneles (turno 8); ese mismo día se reprodujo en pruebas y calidad midió en pantalla que también pasa con tu cuenta. El problema está en tu tienda desde el 11 de diciembre, cuando se publicaron las cartas con patrón ([PR 189](https://github.com/jcsainz95-cloud/tcg-vault-mx/pull/189)); no lo metió ningún cambio reciente.

Lo saqué del turno 8 para publicarlo antes y solo, porque el error se repite con cada carta con patrón que se da de alta por foto.

## El problema

En «Alta y cotizador por foto», al dar de alta una carta con patrón (Poké Ball, Master Ball y parecidas), la pantalla enseña el costo de compra sugerido: el 70 % del precio de ese patrón, como pediste. Pero si se confirma sin tocarlo, se anota otro: el 70 % del precio de la reverse normal de esa carta, que es otro precio (en la prueba, mucho menor).

En la prueba, la pantalla enseñaba «Mercado: MX$82.20» y costo de compra 57.54, y se anotaron MX$7.00.

Si tecleabas tú ese mismo costo, salía «El costo supera el precio de mercado.» (lo comparaba contra la reverse normal) y había que usar «Confirmar de todos modos». Con cuenta de operador, que no teclea el costo, se anotaba siempre el de la reverse normal.

Nadie cobra ni paga con ese número. Lo que queda mal es el costo anotado de la pieza, y con él la protección del piso por costo. Seguridad lo midió: cuando el precio de mercado cayó al 40 %, la pieza con el costo de menos (MX$7.00) siguió a la venta; con el costo correcto y el freno activo se oculta, y con el freno en modo de prueba aparece en «Frenadas por costo».

## Lo que te toca a ti

1. Publicarla con tu botón.
2. Después, dar de alta por foto como siempre: en las cartas con patrón ya no hace falta teclear el costo ni usar «Confirmar de todos modos».
3. Las cartas con patrón que ya entraron por foto desde el 11 de diciembre conservan el costo que se les anotó. Esto no las corrige (ver «Límites conocidos»).

## Qué entra

- Un cambio de 7 líneas en el servidor. Cuando la pantalla manda el patrón de la carta, el servidor usa el precio de ese patrón para el costo que anota y para el aviso «El costo supera el precio de mercado.».
- Un caso que cambia: una carta con patrón que no tiene precio de mercado. Antes se creaba la pieza con el costo de la reverse normal. Ahora (medido por seguridad en el servidor): con cuenta de operador no se crea; con tu cuenta, si tecleas el costo sí se guarda, sin publicarse, y si no lo tecleas no se crea. AL ABRIR: qué se ve en pantalla en ese caso (lo mide calidad).
- 7 pruebas nuevas. Sin el arreglo, 5 de ellas fallan sobre lo publicado (dicho por quien lo construyó).
- La pantalla no cambia.

## Qué no cambia

- La reverse normal, las cartas sin patrón, de liga, en español, gradeadas y el sellado. Seguridad comparó 60 altas sin patrón contra lo publicado: 60 de 60 iguales. AL ABRIR: lo que compare calidad.
- Lo que pagas a los vendedores, los precios de venta y «Precios con evidencia».

## Base de datos

Sin cambios. No hay migración y no se toca ninguna pieza que ya exista.

## Dinero

No mueve dinero. Cambia el costo que se anota a las piezas nuevas con patrón dadas de alta por foto: pasa a ser el 70 % del precio de su patrón. Al darla de alta, su precio de venta no cambia y queda publicada (medido por seguridad con el freno por costo apagado, en prueba y activo).

## Cómo se revierte

Con «Revert» en esta publicación en GitHub; vuelve el comportamiento de antes. Las piezas dadas de alta mientras estuvo publicada conservan su costo.

## Qué revisar en la tienda después de publicar

AL ABRIR (con los nombres de pantalla que mida calidad): la próxima vez que des de alta por foto una carta con patrón, confirma sin tocar el costo y mira que el costo anotado sea el que enseñó la pantalla.

## Límites conocidos

- **No corrige las piezas que ya entraron.** Las cartas con patrón dadas de alta por foto entre el 11 de diciembre y esta publicación pueden tener anotado el costo de la reverse normal. Desde aquí no puedo ver cuáles ni cuántas son.
- **Hoy no hay pantalla para corregir el costo de una pieza que ya lo tiene** («Piezas sin costo», en «Inventario (editar)», solo lista las que no tienen costo). Preparo un cambio chico aparte con la lista de esas piezas y la forma de corregirlas; ahí te pregunto si las corriges una por una o todas juntas.
- **Observaciones menores de seguridad** (con fecha 31 de enero), ninguna alcanzable desde la pantalla: un caso por fuera de la pantalla en el que, si una carta tiene dos productos con el mismo patrón, el costo se calcula con el más caro; y dos pruebas que faltan.
- AL ABRIR: lo que anote calidad.

## Orden

Va justo después de la 223 y antes de las demás. No depende de ninguna otra publicación. Los paneles (turno 8) traen este mismo cambio; cuando les toque, ya estará publicado.

## Revisiones

- **Calidad (qa):** AL ABRIR.
- **Seguridad y calidad de código (seguridad-lead):** dicho por ella: aprobado con observaciones; «nada condiciona publicar». 30 de 30 altas por foto de cartas con patrón anotan el costo correcto (con cuenta de operador y con la tuya); 60 de 60 altas sin patrón, iguales que antes; sin el arreglo, 5 de las 7 pruebas nuevas fallan. No midió: la pantalla ni producción.
- **Revisiones automáticas:** AL ABRIR.

🤖 Generated with [Claude Code](https://claude.com/claude-code)

https://claude.ai/code/session_01S6V7FxVDCBhLduwdp4Jv4R
