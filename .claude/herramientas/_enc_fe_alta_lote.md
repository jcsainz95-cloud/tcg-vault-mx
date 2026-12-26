# Encargo: `frontend`, §ALTA-LOTE — la página nueva de «Alta por lote» (pedido del dueño; módulo `inventory`, DINERO)

Eres un agente nuevo. Rol `frontend`: `frontend/`, `docs/DESIGN_SYSTEM.md` (mide 10,180 de 10,240 B: casi no cabe nada), `docs/mockups/` y tu sección `## Frontend` de `docs/STATUS.md`. A la vez, `backend` construye el servidor en la misma copia (sus rutas: `backend/`): tú trabajas contra el CONTRATO, con datos de prueba.

Lee primero ENTEROS, en este orden: `/home/user/tcg-vault-mx/.claude/herramientas/_reglas_constructores.md` (reglas duras); el contrato `docs/API_CONTRACT_ALTA_LOTE.md` (93 líneas) en la copia; `/home/user/tcg-vault-mx/.claude/herramientas/maqueta_alta_lote.md` (229 líneas, en dos tramos: descripción fiel de la maqueta que el dueño VIO y aprobó; sus textos, orden y estados son requisito salvo donde el contrato diga otra cosa); `/home/user/tcg-vault-mx/.claude/herramientas/_pedido_alta_lote.md` (≈75 líneas: las palabras del dueño y el origen).

## Dónde
Copia `/home/user/tcg-vault-mx/.claude/worktrees/alta-lote`, rama `claude/alta-lote`, cabeza de partida `e3717635` (= `production` `3f9b8f89` + el contrato). Tu carpeta: `/tmp/claude-0/s/336600705582/scratchpad/fe-alta`; puertos SOLO 63000-63499.

## Etapas (commit al cerrar cada una)
1. **«Armar».** Ruta `/[locale]/admin/m1/alta` (operador y súper-admin), capa de API y tipos del contrato (AL-17, AL-22, AL-24, AL-25) con datos de prueba, buscador y cuadrícula con «En tienda N», líneas (idioma, versión, copias, costo, regalo, versiones de liga con `IdsCaptureFields`, patrón que nace «Elige versión»), panel del lote, una columna en celular, y el lote guardado en el dispositivo (AL-1, AL-2, AL-5 a AL-7, AL-9, AL-11 a AL-14, AL-27, AL-28).
2. **«Revisar», «Listo» y la subida.** Avisos de «Revisa primero», totales por rol, opciones de todo el lote, «posible repetida», y el motor de subida por tandas con sus llaves, reintentos y recarga a media subida (AL-8, AL-10, AL-15, AL-20, AL-20b, AL-21, AL-26, AL-29).
3. **Nada se pierde de la ventana de hoy** (AL-3, AL-4). El botón «Alta por lote» y `?addQ=` llevan a la página; `AddGradedModal` gana ubicación y compra/aportación con su %; se borra `AddItemModal.tsx`.
4. **Playwright y capturas.** Criterios 13, 14, 16, 17 y 18, más un recorrido completo por rol a 1280 y a 390 px.

## Cuidados (medidos por el orquestador; compruébalos)
- Hoy: `frontend/src/app/[locale]/(admin)/admin/m1/AddItemModal.tsx` (718 líneas: por tramos). De `M1View.tsx` solo cambian `:131-133`, `:220-228`, `:418-420`, `:466-468`. ⛔ `frontend/src/components/ui/Modal.tsx` (otra rama sin publicar lo cambia).
- Todas las entradas a la ventana deben acabar en la página: busca `AddItemModal`, `addQ` y `batchAddCta` (hay usos en `QuickAdd.tsx`, `useIdsCapture.ts`, `IdsCaptureFields.tsx`, `BuylistKycForm.tsx`, `frontend/src/lib/api/vault-unassigned.ts:283-287`).
- Pruebas que hoy usan la ventana: `AddItemModal.ids.test.tsx`, `AltaPublica.su-ux.test.tsx`, `M1View.test.tsx`, `M1View.folioLink.test.tsx`, `UbicacionOpcional.su-ux.test.tsx`, `MasterSet.test.tsx`, `frontend/e2e/admin.spec.ts`, `frontend/e2e/ids-real.spec.ts`. Por cada `it` que desaparezca: a qué prueba nueva pasó o por qué se retira. Ninguna comprobación de dinero o de permisos se pierde.
- OPERADOR (`vault_operator`): jamás precio de venta, mercado ni compra sugerida, ni en pantalla ni en `localStorage` ni en el HTML. El servidor no manda esas claves: la página no puede depender de ellas ni pintar «MX$0» o «—» donde el dueño ve un precio.
- Dinero: costo en centavos enteros; cero SOLO marcando regalo (`frontend/src/lib/api/inventory-cost.ts`, `acquisitionCostFor`); mal escrito o vacío es «falta». En aportación se manda el % y NO el costo.
- Subida: la regla de llaves de AL-21 y AL-26 es de dinero (duplicar piezas y costo). Llave y cuerpo se guardan ANTES de enviar; llave nueva solo cuando la aplicación contestó; una línea repartida descuenta lo ya creado (AL-20b).
- Textos es/en con paridad. Reutiliza los que existen (`batchAddCta`, `giftLabel`, `batchClear`, `acquisitionPct`, `addGraded`, `common.cardSearch`); antes de borrar una clave, grep de otros usos.
- Censo E2E: si una prueba de Playwright usa `mockOnly` o cualquier `skip`, dime su nombre EXACTO: el censo lo actualiza `devops` (⛔ `scripts/`).

## Pruebas
vitest por cada criterio 10 a 18 que se pueda medir sin navegador (cada uno con su «Rojo» demostrado; di k/N), y por rol: lo que ve y lo que NO ve el operador. Playwright como en la etapa 4.

## Mide al final (k/N)
vitest de lo tocado y la batería completa de `frontend`; `tsc --noEmit`; eslint de lo tocado; paridad de textos; `next build`; tu Playwright nuevo y los existentes de inventario y panel. Deja capturas (`deviceScaleFactor: 2`, datos inventados) de los tres pasos a 1280 y a 390 px, como súper-admin y como operador, en `/tmp/claude-0/s/336600705582/scratchpad/alta-lote-capturas` (esa carpeta NO la borres).

## Informe (≤ 18 líneas)
Qué construiste por etapa (archivos); criterios 10 a 18 con su k/N; inventario de AL-4 (qué pasó a la página, qué se retiró); pruebas existentes cambiadas o retiradas (`fichero:línea` y destino); pruebas con `mockOnly` o `skip` (nombre exacto); diferencias con la maqueta que no pide el contrato; POR RATIFICAR; lo NO MEDIDO; tus SHA en orden; limpieza hecha.
