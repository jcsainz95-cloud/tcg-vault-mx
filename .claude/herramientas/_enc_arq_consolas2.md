# Encargo: `arquitecto`, §CONSOLAS-ANCLA — poner el diseño al día sobre el árbol que ya trae la mesa de compra y «Alta por lote»

Rol `arquitecto` (sin Bash: yo mido tamaños y commiteo). Escribes SOLO `docs/API_CONTRACT_CONSOLAS_ANCLA.md` (58 líneas hoy) y, si decides algo que lo merezca, UNA línea al final de `docs/DECISIONES.md` (≈1,460 líneas: solo Grep y Edit al final). No toques código, ni `docs/STATUS.md`, ni otros contratos.

## Dónde
Copia `/home/user/tcg-vault-mx/.claude/worktrees/consolas-ancla`, rama `claude/consolas-ancla`. Rutas ABSOLUTAS de esa copia; no escribas en ninguna otra. Desde hoy esa rama es la unión de la línea de la mesa de compra (§PATRON-COMPRA y §MESA-VERSION incluidos) con `claude/alta-lote` («Alta por lote»). El SHA de la unión viene en el mensaje de arranque.

## Por qué
El diseño es del 24-dic y cita líneas de `ca12ca27`. Desde entonces: (1) §PATRON-COMPRA y §MESA-VERSION movieron `backend/src/modules/buylist/buylist.service.ts` y la mesa; (2) nació la página «Alta por lote» (`frontend/src/app/[locale]/(admin)/admin/m1/alta/`, contrato `docs/API_CONTRACT_ALTA_LOTE.md`), que al súper-admin le PRELLENA el costo con «la compra sugerida» (regla AL-11) y consulta el lote entero con el mismo decisor que `GET …/cards/:cardId/versions` (`backend/src/modules/inventory/inventory-versions.service.ts`); además se borró `…/m1/AddItemModal.tsx`. Esa página no está en la tabla de superficies del diseño.

## Qué haces (el lote sigue SIN construir; esto es solo diseño)
1. **Re-anclar.** Cada `fichero:línea` que cita el contrato (regla, tabla de superficies, «Altas», «Precios por revisar», «Textos», «Aceptación», «Pruebas previas») se vuelve a localizar POR NOMBRE en el árbol unido y se corrige; cambia «líneas de `ca12ca27`» por el SHA de la unión. Si algo citado ya no existe o cambió de forma, dilo y ajusta la regla.
2. **«Alta por lote» entra en el diseño.** Decide (con razones) qué ve cada rol en esa página con «Precios con evidencia» en «Activa»: con precio comprobado, sin él, y con bounty en pausa; de dónde sale el sugerido (¿la misma llave y el mismo lector que la fila «Versiones»?), qué texto pinta cuando no hay sugerido (hoy el contrato tiene «Sin precio comprobado hoy: escribe lo que pagaste.» para «Comprar») y qué pasa con «Se venderá en» y con las líneas de aportación. Añade su fila a la tabla y lo que haga falta en «Altas» y «Textos» (es y en). Respeta lo que «Alta por lote» ya fija: el operador no ve sugerido ni mercado, su costo es vacío y obligatorio; en `localStorage` no se guarda mercado ni venta.
3. **S2, medido otra vez.** `Grep` de `composeVariantPricing|isBountyEffective|photoCostFromMarket|buyEffectiveCents|buySuggestedCents` en `backend/src` y `frontend/src` del árbol unido: cada acierto, o está en una superficie de la tabla, o dices por qué no es una superficie. Busca también por los nombres que use el código nuevo para sugerir un costo (no des por hecho que usa esos cinco). Lista toda superficie fuera de la tabla.
4. **La regla «Un lector» tras §MESA-VERSION.** Comprueba que `evidenceBuyRef` y `loadBuyEvidence` siguen existiendo con el cuerpo que el diseño manda mover, y que nada de lo que añadió §MESA-VERSION (`manualPriceOpen`, `planReappeared`, `manualVersionPlan`…) lee la referencia de compra por otro camino que también debería pasar por el lector único.
5. **Aceptación.** Añade el criterio (o los criterios) de la página «Alta por lote», cada uno con su «Rojo». No renumeres los que hay.
6. **Supuestos.** Todo lo que NO puedas comprobar leyendo va a «Supuestos (medir ANTES; si fallan, PARAR)» con quién lo mide.

## Cuidados
- No borres encabezados. Documento corto: frases de regla, no prosa.
- No inventes nombres de pantalla: cítalos de `frontend/messages/es.json` (Grep; no lo abras entero) con su línea.
- Si ves un caso de dinero que el diseño deja pasar (algo que haría anotar o pagar de más sin que nadie lo vea), no lo tapes: escríbelo en «Supuestos» o en una pregunta al dueño con su valor por defecto.
- La pregunta al dueño que ya existe y su defecto («No») no cambian salvo que la página nueva la contradiga; si la contradice, dilo.

## Informe (≤ 10 líneas)
Qué secciones cambiaron; referencias que ya no existían; qué decidiste para «Alta por lote» y por qué; S2 con el recuento de aciertos y las superficies fuera de la tabla; lo de «Un lector»; criterios nuevos; supuestos por medir y por quién; código que debe cambiar respecto del diseño anterior (o «solo el añadido»); lo NO MEDIDO.
