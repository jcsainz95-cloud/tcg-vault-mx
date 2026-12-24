## Qué entra

- **De dónde sale:** pedido tuyo, urgente, del 24 de diciembre: «en el celular no se ve dónde buscar una carta». Hoy la barra de arriba y el menú no tienen buscador; en Comprar, el campo está escondido dentro de FILTROS; y en Inicio aparece dos pantallas más abajo.
- **Ahora, en el celular:**
  - Debajo de la barra de arriba hay un campo de búsqueda siempre a la vista, a todo lo ancho, con lupa y el texto «Busca tu carta: Pikachu, PRE 078». Sale en todas las páginas de la tienda.
  - Al buscar desde cualquier página te lleva a Comprar con los resultados. Usa la búsqueda que ya existía (nombre, número y código impreso).
  - En Comprar filtra ahí mismo, conserva los filtros que tengas puestos y tiene una ✕ para borrar lo escrito.
  - [POR MEDIR: alto de la barra antes y después, y que la fila de FILTROS y Novedades queda justo debajo sin quedar tapada.]
  - [POR MEDIR: letra del campo de 16 px o más, para que el iPhone no haga zoom.]
- **Lo que no cambia:** en computadora la tienda se ve igual que hoy. El campo que ya estaba dentro de FILTROS se queda y enseña lo mismo que el de arriba. El panel de administración no cambia.
- [AL ABRIR: capturas de Inicio y Comprar en celular.]
- También entran notas del proyecto (tablero de estado [AL ABRIR: y guía de diseño, si se tocó]). No cambian nada en la tienda.

## Base de datos

No cambia. Esta publicación solo toca pantallas: no trae ninguna corrección de datos ni cambia el servidor.

## Dinero

No toca precios, pagos, pedidos ni existencias.

## Cómo se revierte

Con el botón «Revert» de esta PR: la tienda vuelve a verse como hoy, sin el campo. No hay nada que deshacer en los datos.

## Qué revisar en la tienda después de publicar

Desde tu celular (espera unos dos minutos a que suba la versión nueva y recarga la página):

1. Abre tcghunt.mx: el campo «Busca tu carta: Pikachu, PRE 078» se ve arriba, sin bajar ni abrir nada.
2. Escribe «Pikachu» y pulsa buscar: te lleva a Comprar con resultados.
3. En Comprar escribe «PRE 078»: salen resultados sin salir de la página. La ✕ borra lo escrito.
4. Baja por la lista: la fila de FILTROS y Novedades se queda pegada debajo de la barra, sin quedar tapada.
5. Al tocar el campo, el iPhone no hace zoom.

## Límites conocidos

- [AL ABRIR: lo que digan calidad y seguridad.]
- El zoom del iPhone y el teclado en pantalla no se pueden reproducir en las pruebas de laboratorio: se midió el tamaño de letra (lo que lo provoca), no un iPhone real. Es el punto 5 de arriba.

## Orden

No depende de ninguna otra publicación abierta: puede ir antes o después de la 217 y de la 219. [AL ABRIR: confirmar números y estado de las otras.]

## Revisiones

- **Pantallas (frontend):** [AL ABRIR: lo dicho por quien lo construyó.]
- **Calidad (qa):** en curso al abrir esta PR; pongo aquí el resultado.
- **Seguridad (seguridad-lead):** en curso al abrir esta PR; pongo aquí el resultado.
- **Revisiones automáticas:** están corriendo al abrir esta PR. No la publiques hasta que te avise que todo terminó en verde; entonces pongo aquí la cuenta.

🤖 Generated with [Claude Code](https://claude.com/claude-code)

https://claude.ai/code/session_01S6V7FxVDCBhLduwdp4Jv4R
