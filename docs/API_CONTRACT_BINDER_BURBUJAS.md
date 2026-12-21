# API_CONTRACT_BINDER_BURBUJAS · §BURBUJAS: total + desglose por versión en la casilla del binder

Dueño 2026-12-21 (HECHOS:591, precisa 524 de 2026-12-14): «una burbuja de total y otras de desglose de versión». Bocetos viejos `docs/mockups/binder-variantes/A-binder.*` quedan superados (con el campo presente la insignia es el TOTAL, no «inglés sin liga»). Aditivo, sin migración, SIN dinero. NO construido (el `otherVersionsByFinish` anterior se retira del contrato; nunca se publicó).

## Dónde y forma
Los tres binders que comparten `buildCells` (`master-set.service.ts:1052`): `GET /admin/inventory/master-sets/:setId` (plataforma), `GET /admin/vaults/:userId/master-sets/:setId` y `GET /vault/master-sets/:setId` (cuenta; solo sus piezas): mismo dato, cada uno con su scope. `MasterSetCardCellDTO` (`frontend/src/types/contract.ts:4498`) gana un campo OPCIONAL:

`versionsByFinish?: Partial<Record<Finish, { total: number; league: number; pattern: number; byLanguage: Partial<Record<CardLanguage, number>> }>>`

## Reglas
- **Total** = TODAS las piezas en mano del scope, `productType<>'sealed'`, de (carta, acabado): inglés sin liga + otros idiomas + de liga + patrón. Patrón SÍ entra: el modelo lo permite (`CardProduct.kind='variant'` con `pattern`, `pricing.service.ts:1351`) y con «total» ninguna pieza puede quedar invisible.
- **Sin doble conteo (prioridad):** patrón > liga > idioma. `pattern` = producto de patrón; `league` = producto `stamped` (cualquier idioma); `byLanguage[l]` = `language=l≠en` sin liga ni patrón; el resto es la versión por defecto (= `countsByFinish[f].count`, intacto). Invariante: `countsByFinish[f].count + league + pattern + Σ byLanguage = total`.
- **Cuándo viaja:** solo para el acabado con `total > countsByFinish[f].count` (hay otra versión). Sin otra versión ⇒ la clave no viaja; celda sin ninguna ⇒ el campo no viaja (nunca `{}` ni ceros, ni claves con 0).
- **No cambia:** `countsByFinish`, `totalCount`, `completed`, `covered`, `owned` y el precio siguen = inglés sin liga (`defaultVersionWhere`, `pricing.service.ts:1349`). Lectores medidos (Grep): `master-set.service.ts:762` (`owned = totalCount>0`, promos de colección), `:827/:1183` (DTO), `MasterSetBinder.tsx:820-846` (badge por acabado: pasa a mostrar `versionsByFinish[f].total` si existe, si no `countsByFinish[f].count`) y `:920-1015` («N piezas»/«HUECO»: misma regla), `frontend/src/lib/finish.ts:97` (normaliza). Nadie lee el campo nuevo salvo la casilla.
- **Casilla (front, etiquetas en llano; «de liga», nunca «sello»; «Inglés», «Español»):**
  - **Una sola cifra grande por acabado:** con `versionsByFinish[f]` presente, la insignia sobre el arte y el «N piezas» enseñan el **total** (`versionsByFinish[f].total`); sin el campo, `countsByFinish[f].count` como hoy. «Inglés n» es solo una burbuja de desglose, nunca la cifra principal.
  - (a) solo versión por defecto (campo ausente): como hoy, insignia = N, «N piezas»; sin burbujas extra.
  - (b) varias: insignia y «N piezas» = total; burbuja «Total N» + desglose «Inglés n» (la por defecto), «Español n» (una por idioma), «De liga n», «Patrón n»; solo las > 0, salvo «Inglés 0» que no se pinta.
  - (c) 0 por defecto y ≥1 otra (`covered=false`): insignia y «N piezas» = total; la palabra «HUECO» la SUSTITUYE la leyenda «Falta Inglés sin liga» (el front la deduce: ausente en `countsByFinish` y `versionsByFinish[f]` presente); + «Total N» + desglose. `completed/covered` no cambian (el estilo de hueco sigue por `covered=false`). El filtro local «con/sin huecos» (`MasterSetBinder.tsx:378`) sigue decidiendo por `covered`.
  - Precio: el de inglés sin liga; con `versionsByFinish[f]` presente la casilla rotula «Precio: Inglés sin liga».
- **Rendimiento:** UNA agrupación más en `buildCells` por `[cardId, finish, language, cardProductId]` (misma forma que `:1061`, sin `defaultVersionWhere`), `stampedProductIds()` y los ids de patrón resueltos una vez (el segundo ya lo hace `defaultVersionWhere`: reutilizar), clasificación en memoria. Prohibida una consulta por celda.
- **AUTO:** derivado en cada lectura del inventario y del catálogo; sets y cartas nuevos funcionan solos; sin tablas a mano ni botón.

## Criterios de aceptación
- **BURB-1** 1 inglesa sin liga + 1 de liga (mismo acabado): `countsByFinish`=1, `versionsByFinish[f]={total:2,league:1,pattern:0,byLanguage:{}}` ⇒ insignia 2, «2 piezas», burbujas «Total 2», «De liga 1», «Inglés 1» (una sola cifra principal: 2).
- **BURB-2** Σ: para toda celda y acabado con campo, `countsByFinish[f].count + league + pattern + ΣbyLanguage = total` (test sobre ≥10 celdas mezcladas).
- **BURB-3** Caso (a): solo inglesas sin liga ⇒ el campo no viaja; 0 burbujas extra.
- **BURB-4** Caso (c): 0 inglesas sin liga y 1 de liga ⇒ insignia 1, «1 pieza», leyenda «Falta Inglés sin liga» (sin la palabra «HUECO») + «Total 1» + «De liga 1»; `completed`, `covered`, `totalCount` idénticos a antes.
- **BURB-5** 1 española sin liga ⇒ `byLanguage.es=1`; española con liga cuenta en `league`, no en `byLanguage`.
- **BURB-6** Pieza de patrón (cualquier idioma) ⇒ `pattern=1`, suma en `total`; no suma en `league` ni `byLanguage`.
- **BURB-7** Por acabado: 1 de liga `holofoil` y 0 `normal` ⇒ solo `holofoil` trae entrada.
- **BURB-8** Scope: `/vault/*` solo piezas del cliente; `/admin/inventory/*` solo plataforma; selladas y fuera de bóveda no cuentan.
- **BURB-9** Paridad: `countsByFinish`, `totalCount`, `completed`, `covered`, `owned` y precio idénticos a la versión anterior (N≥10 celdas, snapshot antes/después).
- **BURB-10** Set con ≥200 celdas: ≤1 consulta de inventario adicional (spy de Prisma).
