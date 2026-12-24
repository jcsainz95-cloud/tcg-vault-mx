## Qué entra

- **De dónde sale:** pedido tuyo, urgente, del 24 de diciembre: «en el celular no se ve dónde buscar una carta». Hoy la barra de arriba y el menú no tienen buscador; en Comprar, el campo está escondido dentro de FILTROS; y en Inicio aparece dos pantallas más abajo.
- **Ahora, en el celular:**
  - Debajo de la barra de arriba hay un campo de búsqueda siempre a la vista, a todo lo ancho, con lupa y el texto «Busca tu carta: Pikachu, PRE 078» (en inglés: «Find your card: Pikachu, PRE 078»). Sale en todas las páginas de la tienda.
  - Al buscar desde cualquier página te lleva a Comprar con los resultados. Usa la búsqueda que ya existía (nombre, número y código impreso); no se tocó el servidor.
  - En Comprar filtra ahí mismo, conserva los filtros y el orden que tengas puestos y tiene una ✕ que borra solo lo escrito.
  - La barra pasa de 77 a 137 px de alto, como pediste. La letra del campo es de 16 px, para que el iPhone no haga zoom.
- **Lo que no cambia:** en computadora la tienda se ve igual que hoy. El campo que ya estaba dentro de FILTROS se queda y enseña lo mismo que el de arriba. El panel de administración no cambia.
- También entran notas del proyecto (registro de decisiones y tablero de estado) y un ajuste a la lista de pruebas. No cambian nada en la tienda.

## Tres cosas que conviene que sepas

1. **«PRE 078» hoy no da resultados en tu tienda, y no es una falla.** Lo consulté en tu tienda real el 24 de diciembre: «Pikachu» da 41 resultados y «PRE 078» da 0, porque hoy no tienes publicada la carta 78 de Prismatic Evolutions. La búsqueda por código sí funciona: «PRE 105» da 2 resultados y «PRE 077» también encuentra. Para probar, usa «PRE 105».
2. **La fila de FILTROS y Novedades no es fija en celular.** En tu pedido la dabas por fija. Nunca lo fue: al bajar se va con la página, así que nada la tapa. No la hice fija (pregunta 2).
3. **En celulares chicos, la primera visita queda más justa.** En pantallas de 360 px de ancho, y solo mientras está abierto el aviso de cookies, la primera fila de cartas tiene menos aire: sin etiquetas se ven completas con 10 px de margen (antes 20 o más); con etiquetas, los últimos 5 px de esa fila quedan detrás del aviso. En un iPhone de 390 no pasa. Viene de que la barra es 60 px más alta. El 1 de noviembre habías pedido que con el aviso abierto se vieran cartas completas; por eso te lo digo (pregunta 1).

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
3. En Comprar escribe «PRE 105»: salen resultados sin salir de la página. La ✕ borra lo escrito.
4. Pon un filtro (por ejemplo, otro orden) y busca: el filtro se conserva.
5. Al tocar el campo, el iPhone no hace zoom.

## Límites conocidos

- El zoom del iPhone y el teclado en pantalla no se pueden reproducir en las pruebas de laboratorio: se midió el tamaño de letra (que es lo que lo provoca), no un iPhone real. Es el punto 5 de arriba.
- La página del Card Show tiene su propia barra y queda sin el campo (pregunta 3).
- Las cuatro pruebas automáticas nuevas que buscan «Pikachu» y «PRE 078» corren con cartas de ejemplo, no con tu catálogo. La búsqueda del servidor tiene sus propias pruebas y no cambió.
- **Si alguien escribe en el campo antes de que la página termine de cargar, se le borra lo escrito** y tiene que escribirlo otra vez. Pasa sobre todo con internet lento. Lo encontró calidad y no frena; el arreglo ya está en construcción y saldrá en una publicación chica aparte.
- Si alguien pulsa buscar antes de que la página termine de cargar, la búsqueda funciona, pero en Comprar se pierden los filtros y el orden que hubiera puestos. Es un caso raro y se deja así.
- En la página de pago, buscar desde el campo saca al cliente de la página, igual que tocar el logo. Al volver, el carrito sigue ahí, pero lo que había escrito en el formulario se pierde. Con el logo hoy ya pasa lo mismo.
- Las páginas para entrar a la cuenta, para registrarse y la del pedido tienen su propio diseño, sin la barra de la tienda: ahí tampoco sale el campo.
- Buscar por la clave «30C» (30th Celebration) no encuentra: «30C 054» da 0 aunque la carta está publicada; «Pikachu 54» sí la encuentra. Ya pasaba antes de este cambio; queda anotado para arreglarlo aparte.

## Preguntas para ti (no frenan; rige lo que está entre paréntesis)

1. ¿Quieres después un aviso de cookies más compacto en celulares chicos, para recuperar ese margen? (No.)
2. ¿Quieres que la fila de FILTROS y Novedades se quede fija en celular al bajar? (No: hoy no lo es.)
3. ¿Quieres el buscador también en la página del Card Show? (No.)

## Orden

No depende de ninguna otra publicación abierta. Al publicarla, la otra que sigue abierta (la 219) marcará «conflictos» unos minutos: la arreglo y te aviso antes de que la publiques. Lo mismo al revés: si publicas primero la 219, esta vuelve a revisarse (unos 40 minutos).

## Revisiones

- **Pantallas (frontend):** dicho por quien lo construyó: en celular (390 px) el campo se ve sin bajar ni abrir nada en Inicio y en Comprar, en español y en inglés (4 de 4); «Pikachu» y «PRE 078» dan resultados desde Inicio y en Comprar (4 de 4) con cartas de ejemplo; 7,965 pruebas unitarias pasan; 568 pruebas de pantalla con datos simulados, 0 fallos; compila sin errores.
- **Diseño (arquitecto):** ratificó dejar la barra en 137 px, que la fila de FILTROS no se haga fija y los tres puntos de arriba.
- **Calidad (qa):** aprobada, nada frena. Dicho por calidad, en pantalla de celular contra un servidor real de prueba: el campo se ve sin tocar nada en Inicio y en Comprar, en español y en inglés (4 de 4); buscar por nombre y por código da resultados desde Inicio y desde Comprar (5 de 5 y 5 de 5); conserva pestaña, orden y filtros, y la ✕ borra solo lo escrito; nada queda tapado por la barra de 137 px; en computadora no aparece el campo; y sin JavaScript también busca. En el peor caso (celular de 360 px con el aviso de cookies abierto) el precio se lee y «AÑADIR» se puede tocar. Dejó dos notas, que están en «Límites conocidos». En su equipo de prueba, 4 de 51 recorridos completos no pasaron: 2 de pago, porque su equipo no tenía el simulador de cobros, y 2 del texto de envío en la ficha de una carta, sin causa medida. Las revisiones automáticas, que corren los recorridos con el entorno completo, terminaron todas en verde.
- **Seguridad (seguridad-lead):** aprobada, sin hallazgos que frenen. Probó nueve búsquedas hostiles: el campo solo manda el texto a la búsqueda de siempre, con tope de 60 caracteres, y lo que se pinta en pantalla va protegido. No guarda nada nuevo en el celular ni manda datos a terceros, y no toca el panel. Deja dos notas menores para después: en la página de pago, buscar desde el campo te saca de la página (igual que tocar el logo o el menú); y la prueba automática del caso de celular chico con el aviso de cookies quedó menos exigente (es el punto 3 de arriba).
- **Revisiones automáticas:** 103 de 103 en verde sobre la versión actual (24 de diciembre, 2:31 p. m. de México), sin conflictos. Esta versión ya incluye lo que publicaste con la 217.

🤖 Generated with [Claude Code](https://claude.com/claude-code)

https://claude.ai/code/session_01S6V7FxVDCBhLduwdp4Jv4R
