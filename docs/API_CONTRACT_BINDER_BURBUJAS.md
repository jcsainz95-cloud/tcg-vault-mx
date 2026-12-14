# API_CONTRACT_BINDER_BURBUJAS · §BURBUJAS: «+N liga» y «+N ES» en la casilla del binder

Dueño 2026-12-14 (HECHOS, «Binder del panel: burbujas de variantes (opción A)»). Bocetos: `docs/mockups/binder-variantes/A-binder.png|.html`. Aditivo, sin migración, SIN dinero: la insignia, «N piezas» y el precio de la casilla no cambian (siguen siendo inglés sin liga, `defaultVersionWhere`, `pricing.service.ts:1272`).

## Dónde
Los tres binders que comparten `buildCells` (`master-set.service.ts:1052`): `GET /admin/inventory/master-sets/:setId` (plataforma), `GET /admin/vaults/:userId/master-sets/:setId` y `GET /vault/master-sets/:setId` (cuenta; solo sus piezas). `MasterSetCardCellDTO` (`frontend/src/types/contract.ts:4498`) gana un campo OPCIONAL:

`otherVersionsByFinish?: Partial<Record<Finish, { league: number; byLanguage: Partial<Record<CardLanguage, number>> }>>`

## Reglas
- **Misma regla que el cajón** (`m1/VariantDrawer.tsx:209`: `language ≠ en` o `stamp ≠ null`), por acabado de la pieza (`finish`), mismo scope y mismo `productType<>'sealed'` y on-hand (`scopeWhere`, `NOT_ON_HAND`) que `countsByFinish`. Es el COMPLEMENTO exacto de lo que cuenta la casilla.
- **Sin doble conteo:** `league` = piezas cuyo producto es `stamped` (cualquier idioma); `byLanguage[l]` = piezas con `language=l ≠ en` y sin liga. Un acabado sin ninguna ⇒ su clave no viaja; celda sin ninguna ⇒ el campo no viaja (nunca `{}` ni ceros).
- **Rendimiento:** UNA agrupación más en `buildCells` por `[cardId, finish, language, cardProductId]` sobre los `cardId` del set (misma forma que `:1061`), con `stampedProductIds()` resuelto una vez y clasificación en memoria. Prohibida una consulta por celda.
- **AUTO:** derivado en cada lectura del inventario; sets y cartas nuevos funcionan solos; sin tablas a mano.

## Criterios de aceptación
- **BURB-1** Casilla con 1 pieza inglesa sin liga + 1 de liga (mismo acabado): insignia 1, «1 pieza», `otherVersionsByFinish[f].league = 1` ⇒ UI «+1 liga».
- **BURB-2** Carta con 0 inglesas sin liga y 1 de liga: sigue «HUECO» (sin insignia) y trae `league=1` ⇒ «HUECO» + «+1 liga»; `completed/covered` no cambian.
- **BURB-3** Carta sin variantes: el campo no viaja; 0 burbujas.
- **BURB-4** 1 pieza española sin liga ⇒ `byLanguage.es=1` ⇒ «+1 ES»; española con liga cuenta en `league`, no en `byLanguage` (suma total = piezas del cajón menos las de la casilla).
- **BURB-5** Por acabado: 1 de liga `holofoil` y 0 de `normal` ⇒ solo `holofoil` trae `league`.
- **BURB-6** Scope: en `/vault/*` solo piezas del cliente; en `/admin/inventory/*` solo plataforma; selladas y fuera de bóveda no cuentan.
- **BURB-7** Set con ≥ 200 celdas: ≤ 1 consulta de inventario adicional (medido por spy de Prisma); `countsByFinish`/`totalCount` idénticos a antes (paridad N≥10).
- **No decidido:** piezas de patrón (BALL, `kind='variant'`): `defaultVersionWhere` las excluye de la casilla pero no son «idioma ≠ en» ni «liga» del cajón ⇒ no tienen burbuja (invisibles en el binder); si el dueño las quiere, se añade `pattern` al campo.
