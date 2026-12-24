## De dónde sale

No es un pedido tuyo. Al revisar el buscador del celular que pediste el 24 de diciembre (PR 220), calidad encontró un detalle: si alguien escribía en el campo antes de que la página terminara de cargar, lo escrito se borraba y había que escribirlo otra vez. Pasa sobre todo con internet lento. Esta publicación lo arregla.

## Antes de publicar: cómo va con la 220

Esta publicación va encima del buscador (PR 220).

- **Si ya publicaste la 220:** esta solo añade el arreglo.
- **Si no la has publicado:** puedes publicar solo esta. Trae el buscador completo (lo mismo que la 220, con todo lo que explica su descripción) más el arreglo, y la 220 ya no hace falta.
- **Después va la 219** (rebaja aceptada). Al publicar esta, la 219 marcará «conflictos» unos minutos: espera mi aviso antes de publicarla.

## Qué entra

- Lo que el cliente escribe antes de que la página termine de cargar se conserva. Lo que teclea después se suma a lo anterior, aparece la ✕ y al buscar encuentra lo que escribió.
- Si llegó a Comprar con una búsqueda ya puesta en la dirección y además escribió algo antes de que cargara, gana lo que escribió.
- Todo lo demás del buscador queda igual. En computadora y en el panel no cambia nada.
- También entran pruebas nuevas y notas del proyecto (registro de decisiones y tablero de estado), que no cambian nada en la tienda.

## Base de datos

No cambia. Ni esta publicación ni el buscador traen cambios en la base de datos.

## Dinero

No toca precios, pagos, pedidos ni existencias.

## Cómo se revierte

Con el botón «Revert» de esta PR. No hay nada que deshacer en los datos.

- Si ya habías publicado la 220: el buscador vuelve a quedar como en la 220 (funciona, pero con el detalle de arriba).
- Si publicaste solo esta: «Revert» quita también el buscador y el celular queda como estaba antes.

## Qué revisar en la tienda después de publicar

1. Desde el celular, abre tcghunt.mx: el campo «Busca tu carta: Pikachu, PRE 078» se ve debajo de la barra de arriba, sin bajar ni abrir nada.
2. Busca «Pikachu»: te lleva a Comprar con resultados.
3. El arreglo es difícil de ver a mano, porque depende de que la página tarde en cargar. Si quieres probarlo: con datos móviles (sin wifi), abre la tienda y escribe en el campo en cuanto aparezca; lo escrito debe quedarse.

Si publicaste solo esta, sigue además los pasos de «Qué revisar» de la PR 220. Recuerda que «PRE 078» hoy no da resultados porque esa carta no está publicada en la tienda; prueba con «PRE 105».

## Límites conocidos

- Si alguien pulsa buscar antes de que la página termine de cargar, la búsqueda funciona, pero en Comprar se pierden los filtros y el orden que hubiera puestos. Ya pasaba en la PR 220 y se deja así: es un caso raro y arreglarlo pide más cambios en la barra.
- No se midió en un iPhone real ni contra tu catálogo: se midió en pantalla de celular de laboratorio, reteniendo la carga de la página a propósito.

## Revisiones

- **Pantallas (frontend):** dicho por quien lo construyó: reprodujo el detalle 10 de 10 veces en Inicio y 10 de 10 en Comprar; con el arreglo, las pruebas nuevas pasan todas; 7,968 pruebas unitarias pasan; compila sin errores; no cambió ninguna prueba que ya existiera.
- **Diseño (arquitecto):** ratificó que gane lo que escribió el cliente y aceptó el límite de arriba.
- **Calidad (qa):** aprobado; cerró el detalle que había encontrado. Dicho por calidad: reteniendo la carga de la página, en Inicio y en Comprar (sin búsqueda previa, con búsqueda previa y con filtros puestos) lo escrito se conservó 10 de 10 veces en cada caso, sale la ✕, lo que se teclea después se suma y al buscar se conservan los filtros. Sin escribir antes, todo sigue igual que en la 220.
- **Seguridad (seguridad-lead):** aprobado, sin hallazgos de seguridad. Pidió una prueba más, que vigile que lo escrito en otra página sin buscar no se aplique al entrar a Comprar; ya está añadida y seguridad la confirmó: sin esa protección la prueba falla 10 de 10 veces y con ella pasa 10 de 10. Es solo una prueba, no cambia nada de la tienda.
- **Revisiones automáticas:** 103 de 103 en verde sobre la versión actual (24 de diciembre, 3:58 p. m. de México), sin conflictos. Las cinco pruebas nuevas del arreglo corrieron ahí y pasaron. Esta versión ya incluye lo que publicaste con la 217.

🤖 Generated with [Claude Code](https://claude.com/claude-code)

https://claude.ai/code/session_01S6V7FxVDCBhLduwdp4Jv4R
