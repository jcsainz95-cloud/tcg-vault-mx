# Maqueta «Alta por lote: pantalla nueva» · descripción fiel para construirla

- **Fuente:** artefacto `6be6e18e-7deb-4b0b-ae01-7cae32c82c4c`, versión `1798260317-9224`. Leído de la «línea» 34 a la 210 (el final): estilos, cuerpo y todo
  el JavaScript. Las «líneas» 1-33 (cabecera del documento y tipografías en base64) quedan como **NO LEÍDO**, a propósito.
- **Convenciones:** entre «» va texto literal de la interfaz. Los datos de muestra se cambiaron por genéricos («Carta A», «SET 000», «Ubicación 1»,
  «INV-00NNNN»); el dinero de muestra es «MX$…» y las cantidades de muestra son N.
- **El artefacto tiene cuatro bloques:** (a) encabezado, (b) la pantalla simulada, (c) «cómo funciona hoy» y (d) «el mensaje para desarrollo». **Solo (b) es
  la pantalla a construir**; lo demás es envoltura (sección 5). Colores y tipografías: los de la tienda; aquí van jerarquía, textos y comportamiento.

## 1. Qué es y cómo está armada
Una sola página completa del panel (ya no una ventana) con una barra superior y tres pasos; se ve un paso a la vez.

| Paso | Nombre | Para qué sirve | Cómo se sale |
|---|---|---|---|
| 1 | «Armar» | Buscar cartas y tocarlas para meterlas al lote | «Revisar N piezas» (computadora) o «Revisar» (celular) → paso 2 |
| 2 | «Revisar» | Ver todo el lote, completar lo que falta, elegir origen y ubicación | «Agregar más» → paso 1 · «Subir N piezas» → paso 3 |
| 3 | «Listo» | Ver qué quedó subido | «Armar otro lote» → paso 1 con el lote vacío |

- **Barra superior** (igual en los tres pasos): título «Alta por lote» a la izquierda e indicador «Armar» · «Revisar» · «Listo» a la derecha. El paso actual
  va resaltado (negrita y subrayado de acento) y los otros en gris. Los pasos **no se pueden tocar**: solo informan. La barra no queda fija al hacer scroll.
- El paso 2 es obligatorio: desde el paso 1 no se puede subir. Se entra a «Revisar» aunque falten datos (ahí se completan).
- Al cambiar de paso la vista vuelve al inicio de la pantalla. Se conservan el foco del teclado y el scroll de la lista del lote. No hay animaciones.
- La maqueta arranca en el paso 1 con líneas de muestra ya cargadas (una sin versión, una posible repetida, una en español, dos con varias copias).
- NO ESTÁ EN LA MAQUETA: cancelar o salir, regreso a Inventario, «vaciar lote», URL por paso, ni el botón «Alta por lote» de Inventario que la abre.

## 2. Paso por paso
### 2.1 Paso 1 · «Armar»
Computadora: dos columnas (buscador flexible a la izquierda; panel «Tu lote» de ancho fijo, ≈400 px y fondo distinto, a la derecha). Celular: una columna. En
el esquema, (N) es el globo de copias y [mini] la miniatura de la foto.

```
COMPUTADORA                                                                               CELULAR
+-------------------------------------------------------+-----------------------------+   +--------------------------------+
| Alta por lote                                             [Armar]   Revisar   Listo |   | Alta por lote                  |
+-------------------------------------------------------+-----------------------------+   | [Armar]  Revisar  Listo        |
| [ Buscar carta ....................... ] [ Set    v ] | Tu lote            N piezas |   | [ Buscar carta ............. ] |
| Toca una carta para agregarla. Tócala otra vez ...    | [mini] Carta A          [x] |   | [ Set                      v ] |
| +------+ +------+(N) +------+ +------+ +------+       |    [Idioma v] [Versión v]   |   | Toca una carta para agreg...   |
| | foto | | foto |    | foto | | foto | | foto |       |    [- N +]    [$ costo ]    |   | +-----+ +-----+(N) +-----+     |
| Carta A  Carta B     Carta C  Carta D  Carta E        | [mini] Carta B ...      [x] |   | |foto | |foto |    |foto |     |
| SET 000  SET 000     SET 000  SET 000  SET 000        |    (lista con scroll)       |   | Carta A Carta B    Carta C     |
| En tienda N (en cada carta; siguen más renglones)     | Poner el costo de la pri... |   | SET 000 · En tienda N  ...     |
|                                                       | Pagaste en total       MX$… |   +================================+ <- fija abajo
|                                                       | [    Revisar N piezas     ] |   | N piezas · MX$…      [Revisar] |
+-------------------------------------------------------+-----------------------------+   +--------------------------------+
```

- **Buscador.** Campo de búsqueda (nombre accesible «Buscar carta»; texto guía dentro del campo «Nombre, número o código: SET 000»). Filtra la cuadrícula
  **mientras se escribe**, sin botón; en la maqueta busca por trozo del nombre o del número y tolera el código del set delante. Al lado (debajo en celular),
  selector de set (nombre accesible «Set») con un solo set de muestra. Debajo, la ayuda «Toca una carta para agregarla. Tócala otra vez para sumar una copia.»
- **Cuadrícula de tarjetas** (no tabla), columnas automáticas (mínimo ≈128 px; ≈98 px en celular). Cada carta es un botón: foto vertical grande y, debajo, en
  tres renglones, el nombre en negrita, el código «SET 000» y «En tienda N» en gris pequeño.
  - Tocar una carta que no está en el lote crea su línea: 1 copia, «Inglés», la **primera versión** de esa carta y el costo sugerido.
  - Tocar una carta que ya está suma 1 copia a su línea. No abre nada ni pide confirmación. No hay tope de copias.
  - Carta que está en el lote: contorno marcado en la foto y globo redondo de acento, arriba a la derecha, con su total de copias.
  - Sin resultados, en lugar de la cuadrícula: «Ninguna carta de la maqueta coincide. Prueba «Carta B» o «SET 000».» (redacción propia de la maqueta). NO ESTÁ
    EN LA MAQUETA: texto definitivo de «sin resultados», paginación, carga o error de búsqueda, carta sin foto.
- **Panel «Tu lote» (solo computadora).** Encabezado: «Tu lote» a la izquierda y «N piezas» a la derecha (suma de copias; con una dice «1 pieza»). Lista con
  scroll propio (alto máximo ≈520 px); vacía dice «Aún no hay cartas.» Cada línea: miniatura, nombre en negrita y «×» (nombre accesible «Quitar {nombre de la
  carta}»); debajo, un renglón con dos selectores y otro con copias y costo:
  - «Idioma»: «Inglés» (por defecto) / «Español».
  - «Versión»: las versiones de esa carta (en la muestra: «Holo»; o «Normal», «Reverse normal», «Poké Ball», «Master Ball»). Sin versión elegida dice «Elige
    versión» y el selector se pinta de alerta (borde grueso y texto en rojo); una vez elegida, esa opción desaparece.
  - Copias: «−» N «+» (nombres accesibles «Quitar una copia» y «Sumar una copia»). «−» con una sola copia **quita la línea**.
  - Costo: caja con «$» delante y el número (nombre accesible «Costo por pieza»). Vacío: borde grueso de alerta.
  - Pie del panel, en este orden: enlace «Poner el costo de la primera a todas»; renglón «Pagaste en total» + monto (copias × costo); botón principal a todo
    lo ancho «Revisar N piezas». Con el lote vacío, el enlace y el botón quedan deshabilitados.
- **Barra fija inferior (solo celular).** «N piezas · MX$…» y botón de acento «Revisar» (deshabilitado si está vacío). Es lo único del lote que se ve aquí.
- **Reglas de los controles** (las mismas en el paso 2, que reutiliza estos controles):
  - Cambiar idioma o versión cambia el precio. El costo se vuelve a sugerir **solo si** estaba vacío o igual al sugerido; el escrito a mano se respeta.
  - Costo: vale al salir del campo; solo dígitos y punto; vacío = «falta»; **cero vale**; acepta decimales; sin tope ni avisos (mal escrito = cero).
  - «×» quita la línea al instante, sin confirmar ni deshacer.
  - «Poner el costo de la primera a todas» copia el de la **primera línea** a todas, sin confirmar: pisa lo escrito a mano (si está vacía, las vacía).
  - Precio de venta y costo sugerido son inventados (varían con versión e idioma); los reales, según la nota, vienen del servidor. Dinero: «$» y pesos
    enteros, sin centavos.

### 2.2 Paso 2 · «Revisar»
Resumen arriba, opciones del lote, dos grupos de líneas y un pie fijo abajo (bajo la raya doble) en los dos tamaños. Computadora: tabla. Celular: tarjetas.

```
COMPUTADORA                                                                                         CELULAR (bajo la misma barra)
+-----------------------------------------------------------------------------------------------+   +------------------------------------+
|  Alta por lote                                                     Armar   [Revisar]   Listo  |   |  N        MX$…      MX$…           |
|  N          MX$…         MX$…                        <- tres cifras grandes, etiqueta debajo  |   |  piezas   pagaste   se venderán en |
|  piezas     pagaste      se venderán en                                                       |   |  Las conseguiste por [Compra v]    |
|  Las conseguiste por [Compra v]      Ubicación [Sin ubicación v]                              |   |  Ubicación [Sin ubicación v]       |
|  Revisa primero                                                                            N  |   |  Revisa primero                 N  |
|  [foto] Carta B  [Idioma v] [Elige versión v]  [- N +]  [$    ]  —              N         [x] |   |  [foto] Carta B               [x]  |
|         SET 000  Elige qué versión es: ...                                                    |   |         SET 000                    |
|  [foto] Carta A  [Idioma v] [Versión v]        [- N +]  [$ N  ]  MX$…           N         [x] |   |         [Idioma v] [Versión v]     |
|         SET 000  Posible repetida: ...   Es otra, déjala   Es la misma, quítala               |   |         [- N +]                    |
|  Listas para subir                                                                         N  |   |         Costo por pieza    [$ N ]  |
|         Carta    Versión                       Copias   Costo    Se venderá en  En tienda     |   |         Se venderá en        MX$…  |
|  [foto] Carta C  [Idioma v] [Versión v]        [- N +]  [$ N  ]  MX$…           N         [x] |   |         En tienda               N  |
+===============================================================================================+   |  Elige qué versión es: ...         |
|  Aún no se ha subido nada. Al subirlas quedan a la venta.    [Agregar más]  [Subir N piezas]  |   +====================================+
+-----------------------------------------------------------------------------------------------+   |  Aún no se ha subido nada. ...     |
                                                                                                    |  [Agregar más]  [Subir N piezas]   |
                                                                                                    +------------------------------------+
```

- **Resumen:** tres cifras grandes con su etiqueta debajo: N «piezas» · «pagaste» (copias × costo) · «se venderán en» (copias × precio de venta; una línea sin
  versión suma cero).
- **Opciones de todo el lote** (solo existen en este paso): «Las conseguiste por» [«Compra», por defecto / «Aportación»] y «Ubicación» [«Sin ubicación», por
  defecto / «Ubicación 1», «Ubicación 2»…]. Con «Aportación» el costo de **todas** las líneas queda deshabilitado (también al volver al paso 1), con la ayuda
  emergente «En una aportación lo pone la tienda»; los valores no se borran y «pagaste» los sigue sumando.
- **Grupo «Revisa primero»** + contador de líneas, con título y raya de alerta. Va arriba y solo aparece si hay algo pendiente. Bajo cada línea va un aviso en
  rojo y negrita (uno solo, con esta prioridad; en celular ocupa todo el ancho):
  1. Sin versión: «Elige qué versión es: Carta B tiene normal, reverse, Poké Ball y Master Ball.» (texto fijo de la muestra; la lista real sale de la carta).
  2. Sin costo: «Falta lo que pagaste.»
  3. «Posible repetida: hace N días entró una igual por una compra a cliente.» con dos enlaces: «Es otra, déjala» (quita el aviso y la línea baja a «Listas
     para subir») y «Es la misma, quítala» (quita la línea).
- **Grupo «Listas para subir»** + contador de líneas; siempre visible, aunque esté en cero. En computadora solo este grupo lleva encabezados: «Carta»,
  «Versión», «Copias», «Costo», «Se venderá en», «En tienda» (si todo está en «Revisa primero», no hay encabezados).
- **Cada línea** (en los dos grupos, en el orden en que se agregó): miniatura · nombre en negrita y «SET 000» · idioma y versión · copias · costo por pieza ·
  «Se venderá en» (precio por pieza, o «—» sin versión) · «En tienda» N (de la carta) · «×».
  - La revisión **no es de solo lectura**: idioma, versión, copias, costo y quitar siguen activos. Una línea completada pasa sola a «Listas para subir».
- **Pie fijo abajo** (siempre visible al hacer scroll): texto, botón de contorno «Agregar más» y botón de acción «Subir N piezas».
  - Si a alguna línea le falta versión o costo: «Completa lo que está en rojo para poder subir.» y «Subir» deshabilitado.
  - Si no falta nada: «Aún no se ha subido nada. Al subirlas quedan a la venta.» y «Subir» habilitado.
  - **«Posible repetida» no bloquea:** se puede subir sin contestarla. Con el lote vacío, «Subir 0 piezas» queda deshabilitado.
  - «Agregar más» regresa al paso 1 con el lote intacto.
- Con «Subir N piezas» pasa de inmediato al paso 3 y vacía el lote. NO ESTÁ EN LA MAQUETA: confirmación, estado «subiendo», error de red, doble toque.

### 2.3 Paso 3 · «Listo»
Una columna en los dos tamaños, de arriba abajo: `[título grande] → [lista: carta · idioma, versión · folio | estado] → [recuadro] → [botón]`.

- Título, lo más grande de la pantalla: «N piezas en tu inventario» (con una: «1 pieza en tu inventario»).
- Lista, una fila por línea subida: «Carta A» en negrita · «Inglés, Holo» (idioma, versión) · folio «INV-00NNNN», o rango «INV-00NNNN a NNNN» si son varias
  copias; a la derecha, en verde y negrita, «A la venta» (en celular baja de renglón si no cabe).
- Recuadro con borde de alerta. **No es un estado: es una explicación fija que siempre se ve:** «**Si alguna falla, se queda aquí.** Verías su nombre y el
  motivo, por ejemplo «Carta H: aún no tiene precio de mercado», con un botón para corregirla. Las demás ya quedaron arriba y no se repiten.»
- Botón «Armar otro lote»: vuelve al paso 1 con el lote vacío (conserva la búsqueda, compra/aportación y ubicación elegidas).
- NO ESTÁ EN LA MAQUETA: enlace a Inventario o a cada pieza, montos del lote subido, etiquetas, pieza creada pero no publicada.

### 2.4 Salir o recargar
- La maqueta no guarda nada por su cuenta: le pide al visor de artefactos conservar y restaurar su estado (líneas, paso, búsqueda, resultado,
  compra/aportación, ubicación y vista). Sin ese visor arranca otra vez con las líneas de muestra.
- NO ESTÁ EN LA MAQUETA: aviso al salir, indicador de «lote guardado», mensaje de «recuperamos tu lote», caducidad, ni dónde se guarda (dispositivo o
  servidor). Lo único escrito es la promesa de la sección 5: «El lote se guarda hasta que lo subes».

## 3. Estados
| Estado | Qué se ve en la maqueta |
|---|---|
| Vacío, paso 1 | «0 piezas», «Aún no hay cartas.», total en cero; enlace de costo, «Revisar 0 piezas» y «Revisar» (celular) deshabilitados |
| Búsqueda sin resultados | Un texto en lugar de la cuadrícula (2.1) |
| Carta ya en el lote | Contorno en la foto y globo con su número de copias |
| Faltantes en el paso 1 | Computadora: solo el control en rojo en «Tu lote», sin texto; la «posible repetida» no se marca. Celular: no se ve nada |
| Con faltantes, paso 2 | «Revisa primero» arriba, control en rojo, aviso por línea, pie «Completa lo que está en rojo…», «Subir» deshabilitado |
| Solo «posible repetida» | La línea va en «Revisa primero» con sus dos enlaces; pie normal y «Subir» **habilitado** |
| Todo completo, paso 2 | Sin «Revisa primero»; todo en «Listas para subir»; pie «Aún no se ha subido nada. Al subirlas quedan a la venta.» |
| Lote vaciado en el paso 2 | Resumen en ceros, «Listas para subir» 0, sin filas ni texto de vacío; «Subir 0 piezas» deshabilitado |
| Aportación | Costos deshabilitados con ayuda emergente (2.2); el resto igual |
| Deshabilitado / foco | Botón sin relleno y atenuado, cursor de «no permitido» / contorno de acento visible en todo control con foco |
| Éxito total, paso 3 | Título, filas con folio y «A la venta», recuadro explicativo, «Armar otro lote» |
| Éxito parcial o línea fallida | **NO ESTÁ EN LA MAQUETA** como estado; solo el texto del recuadro (nombre, motivo, «un botón para corregirla») |
| Cargando, subiendo, error general | **NO ESTÁ EN LA MAQUETA** (todo es instantáneo y nunca falla) |

## 4. Diferencias entre computadora y celular
El corte depende del **ancho que ocupa la pantalla** (≈860 px), no del aparato. La vista «Celular» de la maqueta es un marco de ≈390 px.

| Tema | Computadora (más de ≈860 px) | Celular (hasta ≈860 px) |
|---|---|---|
| Barra superior | Título y pasos en un renglón | Título a todo lo ancho; pasos debajo |
| Paso 1 | Dos columnas: buscador + panel «Tu lote» | Una columna: buscador y cuadrícula |
| Lista del lote en el paso 1 | Visible y editable (versión, copias, costo, quitar) | **Oculta**: solo se suma tocando cartas; se corrige en el paso 2 |
| «Poner el costo de la primera a todas» | Pie del panel «Tu lote» | **No existe** (tampoco está en el paso 2) |
| Total y avance, paso 1 | «Pagaste en total» + «Revisar N piezas» en el panel | Barra fija abajo: «N piezas · MX$…» + «Revisar» |
| Buscador | Campo y set en un renglón | Apilados, a todo lo ancho |
| Cuadrícula | Columnas de ≈128 px mínimo | Columnas de ≈98 px mínimo (≈3 por renglón) |
| Líneas del paso 2 | Tabla de 8 columnas con encabezados | Tarjetas apiladas; cada dato lleva su etiqueta («Costo por pieza»…) |
| Pie fijo del paso 2 | Texto a la izquierda, botones a la derecha | Texto arriba; los dos botones a mitades |
| Tamaños | Cifras y título grandes; botones de ≥44 px de alto | Cifras y título algo menores; «Revisar» de la barra ≈48 px |

## 5. «Cómo funciona hoy» y «mensaje para desarrollo» (palabras del OTRO CHAT, no del dueño)
Todo este apartado lo escribió el chat que hizo la maqueta. No es dicho literal del dueño y aquí no se comprobó contra el código.

- **Envoltura** (no es la pantalla): título «Alta por lote, en tres pasos»; bajada «Tócala como si ya estuviera en tu panel: agrega cartas, revisa y sube.»;
  botones «Computadora» / «Celular»; nota al pie «Maqueta con datos de ejemplo: los precios y las existencias no son los de tu tienda, y nada se sube.»
- **Bloque «Hoy el lote ya existe, pero te frena en cinco puntos»** (resumen de su lista numerada): (1) en Inventario (editar) se toca «Alta por lote» y abre
  una ventana angosta, de 448 píxeles, donde caben unas cuatro cartas; (2) para meter varias hay que marcar antes la casilla «Seleccionar varias cartas (alta
  masiva)»; (3) cada carta entra una sola vez, con una copia; (4) acabado, ubicación y costo son únicos para todo el lote y no se puede elegir español, liga
  ni Poké Ball; (5) «Dar de alta» sube en ese momento y las que tienen precio quedan a la venta sin revisión.
- **Tabla «Dónde estorba» → «Con la pantalla nueva»** (literal, cinco filas):
  - «Un clic fuera de la ventana borra el lote» → «El lote se guarda hasta que lo subes»
  - «Tres copias de una carta no caben en un lote» → «Tocas la carta tres veces»
  - «El mismo costo para todas» → «Cada carta con su costo, ya sugerido»
  - «Si una falla, dice «Carta 3» y vacía el lote» → «Se queda con su nombre y su motivo»
  - «No sabes cuántas tienes ya» → ««En tienda» en cada carta. El aviso de posible repetida es un extra que puedes quitar»
- **Bloque «El mensaje para desarrollo»** (fondo oscuro; botón «Copiar mensaje», que cambia a «Copiado» o a «Seleccionado: cópialo»): su texto es **el mismo**
  que «Nota del otro chat (literal)» de `_pedido_alta_lote.md` (comparado párrafo por párrafo, sin diferencias), así que no se repite aquí. Trae órdenes para
  desarrollo (medir un lote de 200 líneas, anotarlo en PENDIENTES): son del otro chat, no del dueño, y aquí no se ejecutaron.

## 6. Diferencias con la nota (`_pedido_alta_lote.md`)
### 6.1 La maqueta muestra y la nota no dice
1. Selector de **idioma** por línea junto al de versión; la nota (cambio 2) solo dice «versión, copias y costo».
2. Nombres de los pasos, buscador con selector de set, globo de copias y «En tienda N» ya desde el paso 1.
3. Dos totales, «pagaste» y «se venderán en»; la nota dice solo «total». No hay subtotal por línea.
4. La revisión es editable y separa «Revisa primero» / «Listas para subir» con contadores.
5. «Compra» / «Aportación» y «Ubicación» se eligen **solo en el paso 2**; en «Aportación» el costo se deshabilita («lo pone la tienda»).
6. «Posible repetida» va arriba junto a los faltantes, con dos respuestas, el dato «hace N días» y sin bloquear la subida.
7. Paso «Listo»: folio o rango por línea, «A la venta», «Armar otro lote» y la promesa de «un botón para corregirla».
8. El costo igual para todas es **el de la primera línea**; «−» con una copia quita la línea; nada pide confirmación.
### 6.2 La nota pide y la maqueta no muestra
1. Lote que no se pierde al salir o recargar (cambio 4): no hay nada visible; solo la restauración del visor (2.4).
2. Línea fallida con nombre y motivo mientras las demás suben (cambio 4): solo un recuadro explicativo; no hay estado ni éxito parcial.
3. Vista del operador «sin ver mercado ni sugerido» (cambio 5): no hay variante por rol.
4. «Liga» (citada en «Hoy») y `cardProductId`: el selector de versión no la muestra como opción.
5. Consulta de solo lectura y respuesta con las piezas publicadas («Servidor»): no hay carga, error ni pieza creada sin publicar.
6. Tope de 200 líneas y su medición («Cuidado»): la maqueta no tiene tope, contador de líneas ni aviso.
### 6.3 Contradicciones
1. «En celular, lo mismo en una columna» (cambio 5) ≠ maqueta: en el paso 1 **oculta** la lista del lote y nunca ofrece el costo igual para todas.
2. «El operador sigue sin ver mercado ni sugerido» (cambio 5) ≠ maqueta: el costo siempre sale prellenado con el sugerido y «Se venderá en» está a la vista.
3. «Posible repetida si esa **versión** ya entró» (opcional) ≠ maqueta: la marca es por carta y no cambia con versión o idioma (quizá por ser muestra).
4. La nota pide que la respuesta diga «qué piezas quedaron publicadas» (o sea, algunas no) ≠ maqueta: todo queda «A la venta» y su ejemplo de falla es «aún no
   tiene precio de mercado» (esa línea no sube).
5. Dentro de la propia maqueta: la línea de muestra sin versión obliga a elegirla, pero una carta nueva con varias versiones nace con la primera ya puesta.

## 7. Dudas abiertas para quien la construya
1. **Operador:** ¿qué ve en el costo (¿vacío y obligatorio?) y ve o no «Se venderá en» y «se venderán en»? No hay variante por rol.
2. **Versiones:** una carta con varias, ¿nace sin versión (como la línea de muestra) o con la primera (como al tocarla)? ¿Cómo se mete la misma carta en dos
   versiones o idiomas, si tocarla siempre suma a la misma línea?
3. **Guardado del lote:** ¿en el dispositivo o en el servidor?, ¿caduca?, ¿qué pasa con dos pestañas o dos personas?, ¿cómo se descarta (no hay «vaciar»)?
4. **Línea fallida:** diseño real del paso 3 con fallas, a dónde lleva «corregirla» y cómo se asegura que las demás «no se repiten».
5. **Aportación:** ¿qué costo se manda si «lo pone la tienda»?, ¿«pagaste» cambia o se oculta?, ¿y la línea sin costo, que ahí no se puede escribir?
6. **Posible repetida** (opcional): regla (días; por versión o carta), si entra en esta entrega, cómo «se quita» y si «Es otra, déjala» se recuerda.
7. **Celular:** ¿se deja sin lista del lote ni «mismo costo» en el paso 1 (maqueta aprobada) o se agregan (nota)?
8. **Carga, topes y precios:** estados de carga y error; qué hacer al pasar de 200 líneas; versión sin precio (¿se bloquea, se sube sin publicar o falla?);
   «En tienda» por carta o por versión; pesos enteros (maqueta) o con centavos.
