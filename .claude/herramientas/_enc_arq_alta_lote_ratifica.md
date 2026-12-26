# Encargo: `arquitecto`, §ALTA-LOTE — decidir 4 puntos que dejó la construcción del servidor (el primero es de DINERO)

Eres un agente nuevo. Rol `arquitecto` (sin Bash). Escribes SOLO `docs/API_CONTRACT_ALTA_LOTE.md` y, al FINAL del archivo, una entrada en `docs/DECISIONES.md` (≈400 KB: solo `Grep` + `Edit`, nunca lo abras entero), las dos en la copia `/home/user/tcg-vault-mx/.claude/worktrees/alta-lote` (rama `claude/alta-lote`). Ningún otro archivo: los demás contratos están en su tope. En esa copia sigue trabajando `frontend`: de `frontend/` y `backend/` solo LEE, con `Grep` y `Read` con `offset`/`limit`. Yo (orquestador) mido tamaños, compruebo cada nombre que cites y commiteo.

Lee primero ENTERO `docs/API_CONTRACT_ALTA_LOTE.md` (93 líneas) y las líneas 127-132 de `docs/STATUS.md` (sección Backend).

## Lo que ya está construido y medido (dicho por `backend`; commits `34ac0999`, `fc2f61bb`, `a018b9b6`)
- M1: `preview` de 200 cartas `full` p95 210 ms (341 con +3 ms por consulta); SQL 36 con 1 carta, 32 con 50.
- M2: tanda de 50 líneas / 100 piezas con ≈4 ms por consulta: 5/5 sin 503 (12.7 a 14.7 s por tanda).
- M3: la pieza sin precio SÍ se publica sola al llegar el precio (barrido `ingestSetByExternalId` y precio a mano); medido solo en raw inglés. Español, liga y patrón: NO MEDIDO.
- M4: nadie reutiliza la llave a propósito, PERO ver el punto 1.
- Freno por costo: en modo `on` la pieza frenada queda `listed` y la tienda la oculta; se reporta `cost_floor`.

## Punto 1 (DINERO): el 409 nuevo alcanza a las dos pantallas de alta que ya existen
Hechos, leídos por mí:
- El servidor guarda ahora la huella del cuerpo en TODO lote que no es de foto (`backend/src/modules/inventory/inventory.service.ts:1788-1789`) y `assertReplayMatches` (`:2152-2158`) contesta `409 IDEMPOTENCY_CONFLICT` si la misma llave llega con otro cuerpo. Antes, un lote que no era de foto recibía la REPETICIÓN del primero aunque el cuerpo fuera distinto.
- Alta tipo binder, `frontend/src/components/master-set/MasterSetPanel.tsx:119-128`: «batchKey ESTABLE por SESIÓN DE CARRITO… SOLO se regenera tras un éxito confirmado (o al vaciar el carrito)». La mutación (`:137-162`) no tiene `onError`; la llave solo se renueva en `:159` (éxito) y `:203` (`clearBatch`); el error pinta un aviso genérico (`:350-354`, `batchError`). Tras un error el carrito sigue EDITABLE.
- Alta rápida, `frontend/src/app/[locale]/(admin)/admin/m1/QuickAdd.tsx:195-199`, `:247`, `:249-266`: llave por intento; se renueva con éxito o con fallo por línea (respuesta 200), NO con error de red ni de HTTP; el formulario sigue editable.
- Las dos llaman a `batchCreateItems` (`frontend/src/lib/api.ts:4962`). La página nueva usa otro cliente (`frontend/src/lib/api/inventory-alta.ts:102`).
- El dueño usa el alta tipo binder a diario (su frase del 2026-11-05: «yo digo en la versión que abrimos tipo binder cuando ya entras al set, nunca he usado el por lote»).

El caso: la respuesta se pierde (el servidor SÍ creó las piezas); el dueño ve error, cambia una cantidad o agrega una línea y vuelve a subir con la misma llave.
- ANTES de este lote: recibe la repetición ⇒ la pantalla dice éxito y vacía el carrito; lo que cambió NO entró y nadie se lo dice (defecto previo; riesgo (b) del Paso 0).
- CON este lote tal como está: recibe 409 ⇒ aviso genérico, la llave no se renueva, cada reintento vuelve a dar 409. La única salida que ofrece la pantalla es «Vaciar lote» (llave nueva), recapturar y subir todo ⇒ lo que ya había entrado se crea OTRA VEZ (piezas y costo duplicados).

Decide (di cuál y por qué; puedes proponer otra):
- **A.** La huella se queda en todo lote y ESTE lote añade a esas dos pantallas el manejo del 409: qué muestran, qué consultan (AL-24), qué pasa con el carrito y con la llave, de modo que el dueño lea qué entró y no pueda duplicarlo sin querer. Amplía el lote a dos pantallas más.
- **B.** El 409 por cuerpo distinto rige solo para los envíos de la página nueva (di cómo se distinguen, con un campo DECLARADO en el contrato; hoy el DTO no tiene ninguno) y las dos pantallas viejas siguen exactamente como hoy; el defecto previo (lo cambiado no entra y no se avisa) queda escrito como deuda con dueño y fecha, para su propio lote.
Condición que no se negocia: con este lote publicado no puede existir ningún camino en que una respuesta perdida más un reenvío acabe en piezas duplicadas que antes no se duplicaban, ni en una pantalla atascada. Y la forma de trabajo del dueño es «lotes chicos, una cosa por publicación».

## Punto 2: alta POR FOTO frente a AL-22 y AL-24
AL-22 dice «también en la repetición». `docs/API_CONTRACT_FOTO.md` FT-23 y `backend/test/integration/photo.e2e-spec.ts:716-718` dicen lo contrario para foto: `published` real en el envío fresco y AUSENTE en la repetición («no se inventa»). `backend` dejó la repetición y el `GET` de un lote por foto SIN `published` (manda FT-23), y el envío fresco por foto ahora trae además `publishedCount` y `unpublishedReason`. Ratifícalo o corrígelo, y deja escrito en AL-22 y AL-24 qué rige cuando las líneas son `source:'photo'`.

## Punto 3: qué se dice de una pieza que no está «a la venta»
`pieceStates` (`backend/src/modules/inventory/inventory.service.ts:2020-2054`) decide el estado de HOY: `listed` ⇒ a la venta, salvo que el decisor de venta diga `cost_floor` o `price_pending`; `in_stock` que ya estuvo a la venta y alguien retiró a mano ⇒ `not_publishable`; `lost`, `damaged`, `withdrawn` ⇒ `not_publishable`; `reserved`, `picking`, `in_custody`, `shipped`, `delivered` con `firstListedAt` ⇒ cuenta como a la venta (`SOLD_ON_STATUSES`, `:567`). El texto en pantalla de `not_publishable` es «esta pieza no se puede publicar» (`frontend/messages/es.json:1850`). ¿Es verdad para una pieza que SÍ estuvo a la venta y alguien retiró, o para una vendida que el cliente ya recibió? Ratifica el reparto o pide un motivo o un texto distinto (el texto lo escribe `frontend`; el significado es del contrato).

## Punto 4: poner al día las medidas
Donde el anexo diga «NO MEDIDO: M3» (línea 55) o dé M1 a M4 como pendientes (§9), escribe lo medido arriba como «dicho por `backend`», y deja lo que sigue sin medir (español, liga, patrón; producción; latencia real) como NO MEDIDO.

## Reglas
- Cambios MÍNIMOS: reglas nuevas con id propio (AL-30 en adelante) o una frase añadida a la regla existente; criterios nuevos numerados a continuación (19 en adelante) con su «Rojo»; en cada uno, QUIÉN lo construye (`backend` o `frontend`). No reescribas lo que ya está construido y probado.
- Cada nombre de código o de pantalla que cites tiene que existir: cítalo con `fichero:línea`. Si un punto depende de un dato que no puedes leer, escríbelo como «MEDIR» con a quién le toca; no lo supongas.
- Sin cifras de dinero reales ni nombres de personas. Español llano.

## Informe (≤ 12 líneas)
La decisión de cada punto en una línea; ids de reglas y criterios nuevos; qué debe construir `backend` y qué `frontend` (lista corta, con archivo); líneas del anexo antes y después; lo que queda NO MEDIDO.
