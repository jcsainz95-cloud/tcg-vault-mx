# Encargo: `frontend`, §CONSOLAS-ANCLA — los paneles dicen lo que la tienda paga (pantallas del dueño y de quien atiende; toca DINERO a la vista)

Eres un agente nuevo. Rol `frontend`: `frontend/` (incluido `frontend/src/types/contract.ts`), `docs/DESIGN_SYSTEM.md` y tu sección de `docs/STATUS.md`. El servidor lo construye `backend` en esta MISMA copia y quizá a la vez (sus rutas: `backend/` y su sección del tablero): no toques ni commitees nada suyo.

Lee primero ENTEROS: `/home/user/tcg-vault-mx/.claude/herramientas/_reglas_constructores.md` (reglas duras) y, en tu copia, `docs/API_CONTRACT_CONSOLAS_ANCLA.md` (102 líneas: es TODO tu encargo; sus líneas son de `78b592d5`). De `docs/API_CONTRACT_ALTA_LOTE.md` solo AL-8, AL-11, AL-13 y AL-27 (Grep). De `docs/DESIGN_SYSTEM.md` solo lo que necesites.

## De qué va
Con «Precios con evidencia» en «Activa», la tienda ya no cotiza una compra sin precio comprobado. Pero los paneles siguen enseñando la cara de compra calculada sobre el mercado sin comprobar: bounties «activos» que no se pagan, costos sugeridos sobre un precio que puede estar mal. El servidor va a mandar señales nuevas (regla 3 del contrato) y las pantallas tienen que decir la verdad: «en pausa», campo vacío con su frase, o el precio a mano. En «Apagada» y «Vigilando» las señales no llegan y TODO se ve como hoy.

## Dónde
Copia `/home/user/tcg-vault-mx/.claude/worktrees/consolas-ancla`, rama `claude/consolas-ancla`. Tu carpeta, tus puertos y la cabeza de partida vienen en el mensaje de arranque. No hace falta servidor real: trabajas con la tienda simulada, que debe responder como dice el contrato.

## PASO 0 — medir ANTES de tocar nada (va lo PRIMERO de tu informe)
- Cada fila de la tabla «Superficies» del contrato: abre el archivo y la línea de pantalla que cita y confirma que es donde se pinta lo que dice «Hoy». Si una no lo es, dilo y sigue con la real.
- `frontend/src/app/[locale]/(admin)/admin/foto/AltaCard.tsx:96`: confirma que hoy solo exige teclear el costo cuando falta el mercado.
- En «Alta por lote» (`…/admin/m1/alta/lot.ts:260` y lo que lo usa): confirma que el operador no recibe sugerido ni mercado y que nada de eso se guarda en `localStorage`.
Si algo de esto es falso de forma que cambie una regla, PARA e informa solo eso.

## Qué construir (señales y textos EXACTOS del contrato; la pantalla no calcula dinero)
1. **Tipos** aditivos de la regla 3 en `frontend/src/types/contract.ts`.
2. **Binder y controles** (`components/master-set/VariantPriceConsole.tsx`, `MasterSetBinder.tsx`): sin precio comprobado la compra sale vacía o a mano; el bounty «En pausa», nunca «rebasado» ni «precio explícito»; `cappedByAnchor` con su frase.
3. **Bounties** (`…/admin/m2/bounties/`): estado `en_pausa` (chip, grupo, distintivo y su `aria`), en el grupo de atención, tras `invalida` y antes de `activa`; `counts.en_pausa` solo si es mayor que 0.
4. **«Comprar»** (`…/admin/m1/VariantDrawer.tsx` → `QuickAdd.tsx`): prellena lo que dé el servidor (comprobado; si no, a mano; si no, VACÍO con la frase). No guarda sin monto (criterio 6).
5. **«Alta por lote»** (`…/admin/m1/alta/`): la tabla por rol de su sección (súper-admin: sugerido, o a mano con la nota, o vacío con «falta», la nota y «Subir» apagado; operador: igual que hoy y SIN nota). La marca no se guarda en `localStorage` (criterio 14).
6. **Alta por foto** (`…/admin/foto/AltaCard.tsx`): textos del operador y del súper-admin; el súper-admin sin precio comprobado no puede confirmar sin teclear el costo (criterio 16); aviso de costo por encima del precio comprobado.
7. **Mesa de decisión** (`…/admin/m5/BuylistDecisionDesk.tsx`): «Bounty en pausa: sin precio comprobado.»
8. **Tienda simulada:** que mande las señales nuevas en los casos de prueba; nada de la simulación en la tienda compilada para producción (compruébalo).

## Cuidados
- Sin las señales nuevas, cada pantalla queda EXACTAMENTE como hoy: sus pruebas de hoy siguen verdes sin tocar ningún `expect` (solo cambia el tipo de `counts()` en `…/m2/bounties/bounty-view-model.test.ts:39`).
- El operador nunca ve mercado, sugerido ni la nota nueva. Compruébalo con prueba.
- Textos en `frontend/messages/es.json` y `en.json` con las frases EXACTAS del contrato (Grep y Read con offset; no abras los archivos enteros). No inventes textos: si falta uno, POR RATIFICAR.
- Fuera de este encargo (no lo arregles; dilo si lo tocas de lado): la «aportación», la reposición en bóveda y todo lo de venta («Se venderá en» no cambia).
- En la pantalla de la mesa (`…/admin/m5/BuylistReviewActions.tsx`, `M5View.tsx`) hay un lote anterior en revisión: no los toques.
- Prueba Playwright nueva con `mockOnly`: dime su nombre exacto y cuántos usos añade; el censo lo actualiza `devops` (⛔ `--update`).

## Pruebas
Vitest por superficie, rojo primero, con su «Rojo» DEMOSTRADO (k/N). Navegador (Playwright, `--trace off`; es y en; 390 y 1280) para los criterios 6, 14 y 16, usando solo lo que dice la pantalla. Capturas (datos inventados) en la carpeta que diga el mensaje de arranque: binder con bounty en pausa, Bounties con el grupo «EN PAUSA», «Comprar» vacío con su frase, «Alta por lote» de súper-admin y de operador, foto del súper-admin sin precio comprobado; 390 y 1280.

## Mide al final (k/N)
`tsc --noEmit`; lint; vitest de `master-set`, `m1` (incluida `alta`), `m2/bounties`, `foto`, `m5` y la paridad de textos es/en; `next build` 1/1 (UNA sola compilación a la vez: antes, `pgrep -fc 'next/dist/bin/next'` debe dar 0) y que la simulación no aparezca en lo compilado; tus specs de Playwright; `./scripts/check-secret-defaults.sh` y `bash scripts/check-doc-size.sh` rc=0.

## Tablero
`docs/STATUS.md` está en 150 de 150 líneas: SUSTITUYE tu sección, no añadas ninguna línea. Lo compartes con `backend`: en el MISMO comando en que commitees esa ruta, comprueba antes con `git -C <copia> diff -- docs/STATUS.md` que el diff solo toca tu sección. Commit propio `[skip ci]` solo de esa ruta; tu ÚLTIMO commit, de código.

## Informe (≤ 14 líneas)
PASO 0 primero; qué construiste por superficie (archivos); criterios 6, 14 y 16 con k/N y su «Rojo»; pruebas existentes cambiadas (`fichero:línea`; solo se espera la del tipo de `counts()`); pruebas `mockOnly` nuevas; lo que viste raro en pantalla; POR RATIFICAR; lo NO MEDIDO; tus SHA en orden; limpieza hecha (con las dos salidas que piden las reglas).
