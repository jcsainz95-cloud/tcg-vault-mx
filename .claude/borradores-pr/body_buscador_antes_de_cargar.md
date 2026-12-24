## Qué entra

- **De dónde sale:** no es un pedido tuyo. Al revisar el buscador del celular que pediste el 24 de diciembre (la PR 220), calidad encontró un detalle: si alguien escribía en el campo antes de que la página terminara de cargar, lo escrito se borraba y había que escribirlo otra vez. Pasa sobre todo con internet lento.
- **Ahora:** lo que el cliente escribe antes de que la página termine de cargar se conserva. Lo que teclea después se suma a lo anterior, aparece la ✕ y al pulsar buscar encuentra lo que escribió.
- Si llegó a Comprar con una búsqueda ya puesta en la dirección y además escribió algo antes de que cargara, gana lo que escribió.
- **Lo que no cambia:** todo lo demás del buscador queda igual. En computadora y en el panel no cambia nada.
- También entran notas del proyecto (registro de decisiones y tablero de estado), que no cambian nada en la tienda.

## Base de datos

No cambia. Esta publicación solo toca una pantalla.

## Dinero

No toca precios, pagos, pedidos ni existencias.

## Cómo se revierte

Con el botón «Revert» de esta PR: el buscador vuelve a quedar como en la PR 220 (funciona, pero con el detalle de arriba). No hay nada que deshacer en los datos.

## Qué revisar en la tienda después de publicar

Es difícil de ver a mano, porque depende de que la página tarde en cargar. Si quieres probar: con datos móviles (sin wifi), abre tcghunt.mx y escribe en el campo en cuanto aparezca; lo escrito debe quedarse. Y lo de siempre: buscar «Pikachu» te lleva a Comprar con resultados.

## Límites conocidos

- Si alguien pulsa buscar antes de que la página termine de cargar, la búsqueda funciona, pero en Comprar se pierden los filtros y el orden que hubiera puestos. Ya pasaba en la PR 220 y se deja así: es un caso raro y arreglarlo pide más cambios en la barra.
- No se midió en un iPhone real ni contra tu catálogo: se midió en pantalla de celular de laboratorio, reteniendo la carga de la página a propósito.

## Orden

[AL ABRIR: va después de la PR 220; decir si ya está publicada.]

## Revisiones

- **Pantallas (frontend):** dicho por quien lo construyó: reprodujo el detalle 10 de 10 veces en Inicio y 10 de 10 en Comprar; con el arreglo, la prueba nueva pasa 40 de 40; 7,967 pruebas unitarias pasan; compila sin errores; no cambió ninguna prueba que ya existiera.
- **Diseño (arquitecto):** ratificó que gane lo que escribió el cliente y aceptó el límite de arriba.
- **Calidad (qa):** [POR MEDIR]
- **Seguridad (seguridad-lead):** [POR MEDIR]
- **Revisiones automáticas:** [AL ABRIR]

🤖 Generated with [Claude Code](https://claude.com/claude-code)

https://claude.ai/code/session_01S6V7FxVDCBhLduwdp4Jv4R
