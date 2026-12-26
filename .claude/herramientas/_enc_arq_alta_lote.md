# Encargo: diseño de §ALTA-LOTE — «Alta por lote» en página completa

Módulo `inventory` (DINERO: costo de adquisición y publicación a la venta) y panel. Pedido del dueño. Tú diseñas; no hay código en este paso.

## Origen (léelo ENTERO antes de nada)
1. `/home/user/tcg-vault-mx/.claude/herramientas/_pedido_alta_lote.md` (≈75 líneas): las palabras literales del dueño («Sí, pásalo», a la pregunta de si se pasaba a desarrollo), lo que comprobó el orquestador y la nota de OTRO chat (no son palabras del dueño).
2. `/home/user/tcg-vault-mx/.claude/herramientas/maqueta_alta_lote.md` (229 líneas; léela en dos tramos): descripción fiel de la maqueta que el dueño VIO y aprobó. Sus §6 y §7 listan 5 contradicciones entre maqueta y nota y 8 dudas.
3. `/home/user/tcg-vault-mx/.claude/herramientas/_medidas_alta_lote_p0.md` (≈60 líneas): lo que `backend` midió hoy del servidor publicado (transacción, tiempos con 1 a 200 líneas y con latencia, línea mala, `batchKey`, qué se le oculta al operador, «En tienda N», «posible repetida», riesgos).

## Criterio
- **Manda lo que el dueño VIO (la maqueta).** Cuando la nota la contradice, gana la maqueta, salvo que choque con una regla de dinero o de permisos ya escrita (PROJECT.md, contrato, HECHOS): ahí gana la regla y lo dices con su cita. Ejemplo ya medido: al rol `vault_operator` el servidor no le manda precio de venta, mercado ni compra sugerida (medidas §5; `docs/API_CONTRACT_FOTO.md` FT-23 y sus errores `COST_ABOVE_MARKET` y `PHOTO_MARKET_UNAVAILABLE`).
- Lo que sea decisión de negocio que nadie ha tomado: **pregunta al dueño CON valor por defecto** (el de la maqueta cuando lo haya), en lenguaje de tienda, máximo 4. No preguntes lo que `HECHOS.md` ya contesta (grep «operador», «alta»; filas :247, :288, :290, :386 de `/home/user/tcg-vault-mx/HECHOS.md`).
- **Lote chico, una publicación.** Si no cabe en una, propón el corte en dos y qué vería el dueño en cada una. Sin migración si se puede; si hace falta, justifícala.
- **No se pierde nada de lo que hoy hace la ventana** (`frontend/src/app/[locale]/(admin)/admin/m1/AddItemModal.tsx`, 718 líneas: léela por tramos; `IdsCaptureFields.tsx` para versiones de liga; patrones; idioma; la entrada con `initialQuery` desde `M1View.tsx:468`; los avisos `batchToastAllOk`, `batchToastPartial`, `batchPublishNote`): haz el inventario y di qué pasa a la página, qué se queda y qué se retira, con motivo.

## Dónde escribes
Copia `/home/user/tcg-vault-mx/.claude/worktrees/alta-lote` (rama `claude/alta-lote`, nace de `production` `3f9b8f89`; el código que leas, ahí):
- Anexo NUEVO `docs/API_CONTRACT_ALTA_LOTE.md` (corto: ≤ 90 líneas; reglas numeradas, contrato HTTP, criterios de aceptación numerados con su «Rojo», «Pruebas previas», «Fuera», preguntas al dueño con su valor por defecto).
- Tus entradas en `docs/DECISIONES.md`, al final (tras `## §BUSCADOR-MOVIL`; el archivo pesa ≈400 KB: solo Grep y Edit; ≤ 25 líneas).
- ⛔ `docs/API_CONTRACT.md` (25,591 de 25,600 B), `PROJECT.md` (12,273 de 12,288 B) y `docs/ARCHITECTURE.md` (15,302 de 15,360 B): no cabe ni una línea; no los toques.
- ⛔ `frontend/src/components/ui/Modal.tsx` no se toca en este lote y `M1View.tsx` lo mínimo: la rama `claude/folio-ficha` (sin publicar) cambia los dos.

## Qué decides (cada punto, con su porqué en una línea)
A. **Página y navegación:** ruta, qué hace el botón «Alta por lote», qué pasa con `AddItemModal` y con su entrada por `initialQuery`, cómo se sale.
B. **Los tres pasos** («Armar», «Revisar», «Listo») como la maqueta, en computadora y en celular. Resuelve una por una las 5 contradicciones (§6.3) y las 8 dudas (§7). Añade los estados que la maqueta no trae: cargando, error, vacío, tope alcanzado.
C. **Dueño y operador:** qué ve y qué teclea cada uno (costo, «Se venderá en», totales «pagaste» y «se venderán en»), compra y aportación, y qué pasa con `COST_ABOVE_MARKET` y con la carta sin precio de mercado.
D. **Consulta para revisar (solo lectura):** UNA petición para todo el lote; qué devuelve por línea (versión, foto, «En tienda N» y con qué definición, precio de venta, compra sugerida, falta de precio, posible repetida); filtrado por rol EN EL SERVIDOR; 0 escrituras y 0 trabajos encolados (criterio medible); tope y límite de peticiones (medidas §5: 300 por minuto).
E. **Subida:** cómo viaja un lote de hasta 200 líneas con lo medido (transacción de 5 s; 200 líneas tardan 5.7 s en responder sin latencia y 11 a 12 s con 1 ms; a 3 ms falla con 503 desde ≈160 líneas; `qty` hasta 500 sin tope de piezas). ¿Por tandas? ¿De cuántas líneas y piezas? Reglas de llave contra los tres riesgos de las medidas: (a) respuesta perdida, (b) línea corregida con la misma llave, (c) piezas que entran y no se publican. La respuesta debe decir, línea por línea, qué quedó publicado y, si no, por qué, también en la repetición. La línea que falla se queda en el lote con su nombre y su motivo; las demás suben y no se repiten. Ubicación inexistente hoy da 500 sin línea: di qué debe dar.
F. **El lote no se pierde** al salir ni al recargar: dónde se guarda (por defecto, en el dispositivo), por usuario, cuándo caduca, dos pestañas, cómo se vacía, y qué NO se guarda (nada que el operador no pueda ver).
G. **«Posible repetida»** (la nota la da por opcional; la maqueta la muestra): ¿entra en esta publicación? Si entra: regla (días; por carta + versión + idioma + acabado), consulta e índice (medidas §7), solo avisa, nunca bloquea. Si no entra: dilo para que el dueño lo sepa en la publicación.
H. **Dinero:** costo por línea en centavos; «Poner el costo de la primera a todas»; qué se manda en una aportación; de dónde salen los dos totales y quién los ve; pesos enteros o con centavos.
I. **Aceptación:** criterios numerados medibles por HTTP o en pantalla (cada uno con su «Rojo»), separados por rol (`backend`, `frontend`), y qué deben medir `qa` y `seguridad-lead` (el módulo `inventory` exige a las dos).
J. **Fuera** de este lote, con fecha si es deuda.

## Reglas de siempre
Cita `fichero:línea` de lo que afirmes del código; lo que no puedas comprobar leyendo, dilo como NO MEDIDO y, si de ello depende dinero, déjalo como medida previa para `backend` con orden de PARAR. Nombres de pantalla tal como están en `frontend/messages/es.json` (grep puntual; nunca lo abras entero, ni `en.json`, ni `frontend/src/lib/api.ts`, ni `fixtures.ts`). El repositorio es público: sin clientes, montos reales ni nombres. No tienes Bash: el orquestador mide tamaños y comprueba con `grep` los nombres de código y de pantalla que cites antes de commitear.

## Informe (≤ 22 líneas)
Archivos escritos; cómo resolviste cada contradicción (1 a 5) y cada duda (1 a 8), en una línea cada una; si es una publicación o dos; si hay migración; las preguntas al dueño con su valor por defecto; las medidas previas que le dejas a `backend`; lo NO MEDIDO.
