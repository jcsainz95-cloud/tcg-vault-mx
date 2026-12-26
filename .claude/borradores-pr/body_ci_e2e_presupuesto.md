## De dónde sale esto

No es un pedido tuyo. Es mantenimiento de las revisiones automáticas que corre cada publicación, para que dejen de frenarte publicaciones sin motivo.

## El problema

Cada publicación pasa por unas 100 revisiones automáticas. La más larga prueba el servidor completo contra una base de datos de pruebas, repartida en dos partes, y cada parte tiene un límite de 35 minutos. La segunda parte ya va al límite:

- El 26 de diciembre se cortó dos veces por el reloj, sin ninguna prueba fallida (en «costo en alta con foto» y en «alzas en la mesa»). Al repetirlas pasaron en unos 26 minutos.
- En la 225 pasó, pero una corrida terminó a menos de dos minutos del corte.
- Cada publicación que viene trae más pruebas, así que el riesgo crece. Cada corte falso cuesta 35 minutos y una repetición.

## Lo que te toca a ti

Publicarla. No hay nada que revisar en la tienda.

## Qué entra

- La prueba larga del servidor se reparte en **tres partes en vez de dos**. Son las mismas pruebas: ninguna se salta ni se desactiva.
- Cada parte conserva su límite de 35 minutos, así que una prueba colgada de verdad se sigue detectando y nombrando igual que hoy.
- La comprobación interna que vigila ese mecanismo ahora cubre también el reparto en tres.

## Qué no cambia

- La tienda: nada. No se toca ningún archivo del servidor ni de las pantallas.
- Qué se prueba y cuándo una publicación queda en rojo.

## Base de datos

Sin cambios. No hay migración.

## Dinero

No toca dinero.

## Qué cuesta

Una máquina más de GitHub por corrida (unos 2 minutos de máquina extra) y 2 revisiones más en la página de cada publicación (de unas 100 a unas 102). El tiempo de espera de cada parte baja.

## Cómo se revierte

Con «Revert» en esta publicación en GitHub: la prueba vuelve a correr en dos partes.

## Qué revisar después de publicar

En la tienda, nada. Como en toda publicación, la tienda se reinicia sola un par de minutos después, con el mismo código que ya tenía. En la página de la siguiente publicación verás tres renglones `backend-e2e` (1/3, 2/3 y 3/3) en lugar de dos.

## Límites conocidos

- **Las publicaciones que ya están en fila** heredan este cambio cuando se les une lo publicado, que es lo que hago al abrir cada una.
- **Por qué cuatro pruebas tardan varios minutos cada una** sigue pendiente (es del servidor, no de este cambio). Si la parte más larga vuelve a pasar de unos 25 minutos, se sube a cuatro partes.
- **Las pruebas cambian de compañeras de parte.** Si alguna dependiera del orden en que corren, saldría en rojo. En la corrida real de esta rama no pasó: las tres partes salieron en verde.

## Orden

Va justo después de la 225, que ya publicaste, y antes del quinto arreglo de «Precios con evidencia»: todas las publicaciones siguientes se benefician. No depende de ninguna otra.

## Revisiones

- Es un cambio solo de las revisiones automáticas: no toca los módulos de dinero ni de inventario, así que no lleva veredicto de calidad ni de seguridad. Leí el cambio completo: son 18 líneas añadidas y 18 quitadas en dos archivos.
- **Cálculo, dicho por quien lo construyó** (sobre los registros de las cuatro corridas de la 225): la parte más larga baja de 1,888 segundos a unos 1,250, de un límite de 2,100; aun con una máquina 37 % más lenta (lo peor que se ha visto) quedaría en unos 1,710.
- **Corrida real con tres partes** (medida por mí en GitHub el 26 de diciembre, sobre lo publicado ese día): las tres partes en verde, 108 pruebas largas cada una, 324 en total, las mismas 324 que tiene lo publicado, y ninguna fallida. La parte más larga tardó 1,219 segundos de un límite de 2,100 (antes, 1,888). De principio a fin, las tres partes tardaron 13, 18 y 22 minutos; antes la más larga llegó a 33.
- **Esta versión ya trae unido lo publicado con la 225** (unión limpia, sin conflictos). Sobre lo publicado solo añade este arreglo: dos archivos de las revisiones automáticas y el tablero interno. Con la 225 las pruebas largas pasan de 324 a 325.
- **Revisiones automáticas de esta publicación:** en verde, 105 de 105 sobre esta versión (medido el 26 de diciembre a las 4:23 p. m. de México). Sin conflictos con lo publicado. La prueba larga corrió dos veces, ya en tres partes: 109, 108 y 108 pruebas largas cada vez (325 en total, las mismas que tiene lo publicado con la 225) y ninguna fallida. La parte más larga tardó 22 minutos 47 segundos de principio a fin (1,247 segundos de prueba, de un límite de 2,100).

🤖 Generated with [Claude Code](https://claude.com/claude-code)

https://claude.ai/code/session_01S6V7FxVDCBhLduwdp4Jv4R
