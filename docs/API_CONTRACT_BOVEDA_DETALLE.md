# API_CONTRACT_BOVEDA_DETALLE — detalle de cada carta en la bóveda (dueño 2026-12-08)

Pedido literal: «en la bóveda quiero tener el detalle de cada carta por si quiero hacer revisión, que venga desglosado qué carta es, de qué colección es y su foto más grande». Motivo: 8 filas «Pikachu · 30th Celebration · HOLO NM» eran indistinguibles en «Pedidos por preparar». Tres pantallas: M4 «Pedidos por preparar», `/admin/vaults/:userId` (Cartas/Sellado/Física), «Mi bóveda».

**Cambio SOLO aditivo** (campos nuevos opcionales/nullable; nada existente cambia ni se quita; **sin migración**; sin precios nuevos). Levanta la limitación de §60.12 A-3 (visor = foto chica) para estas tres vistas. Despliegue escalonado seguro: el front lee un campo ausente como `null`.

## 1. Campos nuevos por DTO

| DTO (dónde) | Campo nuevo | Origen | Nulo cuando |
|---|---|---|---|
| `PreparationCardDTO` (`shipments/preparation-view.ts:181`; lo usan `ship`, `vault` y vista física de M4 = `VaultPreparationItemDTO.card`) | `imageLargeUrl: string \| null` | `Card.imageLargeUrl` (`schema.prisma:1045`) | sin grande; sellado: imagen de sellado→ancla (la misma de `imageSmallUrl`, no hay grande) |
| idem | `setCode: string \| null` | `CardSet.ptcgoCode` normalizado con `publicPtcgoCode` (el mismo de `CardDTO.setPtcgoCode`) | set sin código; sellado |
| idem | `setPrintedTotal: number \| null` | `CardSet.printedTotal` (`schema.prisma:926`) | dato vacío; sellado |
| idem (M4 y vista Física) | `isSealed: boolean` | `productType === 'sealed'` de la pieza | nunca (siempre viaja). El front lo usa para no pintar «Número» ni «Colección» en sellado (BD-8), porque `setName` sigue viajando con el set del ancla |
| `UnassignedPaidLineDTO.card` (física, «Qué debe haber», `vault-physical-inventory.service.ts:54`) | `imageLargeUrl?: string \| null`, `setPrintedTotal?: number \| null` | igual que arriba (`setCode` y `number` ya existen) | igual |
| `HoldingDTO.card` («Mi bóveda», `GET /vault/holdings` y `/:inventoryItemId`; `CardDTO`) | `setPrintedTotal?: number \| null` | `CardSet.printedTotal` | dato vacío; sellado. `number`, `setName`, `setPtcgoCode`, `imageLargeUrl` **ya viajan**: el trabajo es del front |
| `MasterSetCardCellDTO` (`inventory/master-set.service.ts:224`; pestaña «Cartas» de `GET /admin/vaults/:userId/master-sets/:setId` y `GET /vault/master-sets/:setId`) | `imageLargeUrl?: string` | `Card.imageLargeUrl` (ausente ⇒ la clave no viaja, como `imageSmallUrl`) | sin grande |

`number` (ya presente en `PreparationCardDTO`, `UnassignedPaidLineDTO.card`, `HoldingDTO.card` y la celda del master set) es el texto impreso de `Card.number`. Pestaña «Sellado»: producto sellado, sin número ni colección de carta; no gana campos.

## 2. Reglas

- Datos de catálogo, **sin traducir** (`lang="en"` en nombre de carta y de colección; el rótulo «Número», «Colección» sí se traduce).
- **Número compuesto (I-1)**: «número/total» (`025/198`) solo si `number` es puramente numérico (`/^\d+$/`) y hay `setPrintedTotal`. Con prefijo o letras (TG05, GG12, SWSH001, SV-P…), o si `number` ya contiene `/`, se muestra `number` tal cual, sin total. Colección: `setName` + `setCode` entre paréntesis si existe («30th Celebration (CEL)»). Lo arma el front; el servidor no manda texto compuesto.
- **Master set combinado (B-1)**: set con partes (Celebrations + Classic Collection): nunca se usa el total sumado. Si se conoce la parte de la carta y trae su total, se usa ese; si no, número sin total. Nombre y código de colección son los de la **parte de la carta**, no los del set principal. El backend manda en la celda/ficha el `setName`, `setCode` y `setPrintedTotal` de la parte; el front no los toma de `MasterSetPanel.selectedSet` para un set combinado.
- **Sellado (BD-8 reforzado, I-2/B-2)**: sin «Número» y sin «Colección» en todas las vistas (M4, Física, Pagadas sin asignar, Mi bóveda). Para líneas selladas el backend manda `number`, `setCode`, `setPrintedTotal` en null (incluye `UnassignedPaidLineDTO.card`, `vault-physical-inventory.service.ts`); `setName` puede seguir viajando por compatibilidad, pero el front no lo pinta como «Colección» y se guía por `isSealed`, no por el dato.
- **Catálogo público (m-3)**: `CardDTO.setPrintedTotal` también viaja en el catálogo público; es dato público y aditivo (sin cliente, sin dinero).
- Foto grande: `imageLargeUrl ?? imageSmallUrl ?? placeholder`. Al tocar la foto de la fila se abre el visor (modal con Esc y foco devuelto, ya existente en el repo) con la grande; la fila sigue mostrando la chica.
- Visibilidad: «Mi bóveda» y sus endpoints siguen filtrados por la cuenta autenticada (`userId` del token, nunca de la URL ni del cuerpo). Los endpoints `/admin/vaults/*` y M4 siguen siendo staff. Los campos nuevos son catálogo público: no añaden dato de cliente, folio ajeno, ubicación ni dinero a ninguna respuesta.
- AUTO: sin jobs nuevos; los datos salen del catálogo ya sincronizado (`image-repair` ya rellena imágenes faltantes; set nuevo ⇒ entra solo). Dato dudoso o ausente ⇒ nulo y se degrada solo (foto chica, número sin total); no hay lista de pendientes.

## 3. Criterios de aceptación

- **BD-1** Las tres vistas (M4 «Pedidos por preparar» en `ship` y `vault`, `/admin/vaults/:userId` pestañas Cartas y Física, «Mi bóveda») muestran el número de la carta en cada fila; 8 Pikachu del mismo set se distinguen por número (e idioma/acabado/condición ya existentes).
- **BD-2** El total se agrega solo si `number` es solo dígitos y hay `setPrintedTotal` («025/198»); «TG05», «GG12», «SWSH001», «SV-P» salen sin total; nunca «null», «/» suelto ni «undefined».
- **BD-3** Cada fila de carta muestra colección con código (`setName` + `setCode`); sin código, solo el nombre. En master set combinado es la de la parte de la carta y nunca el total sumado (test: carta de Classic Collection ≠ «Celebrations»/total sumado).
- **BD-4** Al tocar la foto se abre el visor con `imageLargeUrl`; si es null cae a `imageSmallUrl`; sin ninguna, placeholder sin error. Esc cierra y devuelve el foco.
- **BD-5** Los campos nuevos son opcionales: respuesta vieja (sin ellos) no rompe el front; los 8 campos existentes del DTO no cambian de forma ni de valor (test de contrato).
- **BD-6** Un cliente en `GET /vault/holdings` solo recibe piezas propias (ya medido por tests existentes; se re-ejecutan) y ninguna respuesta nueva contiene `userId`/nombre/correo de otros clientes.
- **BD-7** Ningún precio, centavo ni campo de dinero nuevo en estos DTOs; los de hoy no cambian.
- **BD-8** Sellado y accesorios: `number`, `setCode`, `setPrintedTotal` = null en el backend y sin «Número»/«Colección» en M4, Física, Pagadas sin asignar y Mi bóveda; test por vista.
- **BD-9** Nombre de carta y de colección con `lang="en"`; etiquetas en `es.json` y `en.json`.

## 4. Reparto
- backend: añadir los campos de §1 en `preparationCardOf`, `UnassignedPaidLineDTO`, el mapeo de `HoldingDTO.card` (`setPrintedTotal`) y la celda del master set (incluir `set.printedTotal`/`imageLargeUrl` en los `select`); tests BD-5, BD-6, BD-7, BD-8.
- backend (corrección QA): anular `number`/`setCode`/`setPrintedTotal` en sellado (`UnassignedPaidLineDTO`, `preparationCardOf`, holdings); datos de la parte en master combinado; tests I-1, B-1, B-2.
- frontend (corrección QA): helper único de número (regla I-1); `PaidUnassignedBlock.tsx` y demás vistas respetan `isSealed`; master combinado usa la parte de la carta (B-1).
- frontend: espejo en `frontend/src/types/contract.ts`; componente único de «detalle de carta» (número, colección, foto con visor) reutilizado en las tres vistas; BD-1…4, BD-9.
