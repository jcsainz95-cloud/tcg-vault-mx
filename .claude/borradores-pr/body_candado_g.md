## Qué entra

- **De dónde sale:** no es un pedido tuyo. El 23 de diciembre dos revisiones internas (el constructor de un lote y seguridad de otro) vieron que el «candado de secretos» daba alarma a ratos sobre los mismos archivos: bien, mal, bien, sin que nada cambiara.
- **Qué es el candado:** tu repositorio es público. El candado es la revisión automática que, en cada publicación, comprueba que nadie deje escrita en él una contraseña o una llave.
- **El problema:** por cómo estaba escrito, cuando la máquina iba cargada a veces confundía el resultado de un paso con el de otro. Eso daba alarmas falsas y, en un caso extremo reproducido en laboratorio por seguridad, podía callar una alarma verdadera (10 de 10 veces en esa prueba).
- **Lo que cambia:**
  - Se corrigió la causa en los 19 lugares del candado que tenían ese defecto. Después: 0 alarmas falsas en 12 corridas y, en la última revisión, 30 de 30 corridas iguales sobre los archivos reales.
  - Al revisarlo, seguridad encontró tres casos en los que el candado decía «todo bien» sin haber podido revisar (un archivo que no se puede leer o una lista que falla; el disco temporal lleno; la última línea de un archivo sin salto de línea). Ahora, si no puede revisar algo, se pone en rojo y dice qué hacer.
  - Dos huecos menores cerrados: una carpeta `node_modules` subida a la fuerza en la raíz y un archivo llamado `-`.
  - La prueba del propio candado (el «canario», que le planta secretos inventados para comprobar que los detecta) pasó de 85 a 114 casos. Ninguno de los anteriores se quitó.
  - Corre más rápido: de unos 120 segundos (dicho por quien lo construyó) a entre 45 y 60, según lo ocupada que esté la máquina (medido).
- **No cambia:** la tienda, el panel, el servidor, los precios ni los pedidos. La publicación toca 3 archivos: los dos guiones del candado y el estado del proyecto.

## Base de datos

No la toca. No hay migración.

## Dinero

Nada. No cambia ningún archivo de la tienda ni del servidor.

## Cómo se revierte

Con «Revert» en esta misma publicación: vuelven los dos guiones de antes. No hay datos que deshacer.

## Qué revisar en la tienda después de publicar

Nada en la tienda. Lo único que se nota es que las revisiones automáticas de las publicaciones siguientes dejan de dar esa alarma a ratos.

## Límites conocidos

- **Para quien construye (no para ti):** en una copia de trabajo, borrar un archivo sin avisarle a git o dejar un enlace roto ahora pone el candado en rojo.
- **Queda para un lote aparte, ya anotado (ninguno lo empeora esta publicación; así está hoy):**
  - Otros 19 guiones de revisión usan el mismo patrón que causaba la alarma a ratos; entre ellos los que vigilan el cobro con Stripe y el gasto en guías. No se observó que fallen; no está descartado.
  - Con el disco temporal lleno, una parte de la revisión sigue diciendo «todo bien» sin revisar.
  - Un archivo llamado `-` puede dejar la revisión colgada en vez de terminar. Y la comprobación de llaves con prefijo conocido no mira dentro de archivos con nombres como `-n` o `--`: una llave inventada puesta ahí pasó en verde.
  - Una carpeta `node_modules` subida a la fuerza dentro de otra carpeta queda fuera de una de las dos comprobaciones.
  - Una carpeta sin subir que no se puede leer pasa en verde; no puede llegar así al repositorio (medido: git se niega a subirla).
- **No medido:** si las máquinas de GitHub cierran la entrada de datos al correr el candado; el caso extremo de laboratorio sobre las máquinas reales de GitHub; el analizador de estilo `shellcheck` (no está instalado).

## Orden

No depende de ninguna otra: no toca la tienda ni la base de datos. Pero hay otra publicación abierta, la 216, que ya está en verde: **publica primero la 216.** Cuando lo hagas, esta marcará «conflictos» durante unos minutos, porque las dos tocan el mismo archivo de estado del proyecto. No es un problema de la tienda: lo resuelvo yo y te aviso cuando vuelva a estar en verde.

## Revisiones

- **Seguridad:** tres pasadas. La primera rechazó (los tres casos de «todo bien sin revisar»); se arreglaron. La segunda aprobó con una observación que introducía el propio arreglo; se corrigió. La tercera aprobó: 0 hallazgos críticos o altos, nada condiciona publicar. Canario 114 de 114 como administrador y como usuario sin privilegios; 3 defectos replantados, 3 de 3 detectados.
- **Calidad de pantallas:** no aplica; no hay pantallas ni servidor en este cambio.
- **Medido sobre esta misma unión con lo ya publicado (hasta la 215):** candado en verde en 59 segundos; canario 114 de 114 en 126 segundos, con la máquina ocupada en otras tareas (sin carga: 45 y 102).
- **Revisiones automáticas:** 51 de 51 en verde sobre el código de este lote (`e9f83610`). Las de esta publicación empiezan al abrirla; te aviso cuando terminen.

🤖 Generated with [Claude Code](https://claude.com/claude-code)

https://claude.ai/code/session_01S6V7FxVDCBhLduwdp4Jv4R
