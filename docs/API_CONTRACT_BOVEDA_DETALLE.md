# API_CONTRACT_BOVEDA_DETALLE — detalle de cada carta en la bóveda (dueño 2026-12-08)

Pedido literal: «en la bóveda quiero tener el detalle de cada carta por si quiero hacer revisión, que venga desglosado qué carta es, de qué colección es y su foto más grande». Motivo: 8 filas «Pikachu · 30th Celebration · HOLO NM» eran indistinguibles en «Pedidos por preparar». Tres pantallas: M4 «Pedidos por preparar», `/admin/vaults/:userId` (Cartas/Sellado/Física), «Mi bóveda».

**Cambio SOLO aditivo** (campos nuevos opcionales/nullable; nada existente cambia ni se quita; **sin migración**; sin precios nuevos). Levanta la limitación de §60.12 A-3 (visor = foto chica) para estas tres vistas. Despliegue escalonado seguro: el front lee un campo ausente como `null`.

## 1. Campos nuevos por DTO

| DTO (dónde) | Campo nuevo | Origen | Nulo cuando |
|---|---|---|---|
| `PreparationCardDTO` (`shipments/preparation-view.ts:181`; lo usan `ship`, `vault` y vista física de M4 = `VaultPreparationItemDTO.card`) | `imageLargeUrl: string \| null` | `Card.imageLargeUrl` (`schema.prisma:1045`) | sin grande; sellado: imagen de sellado→ancla (la misma de `imageSmallUrl`, no hay grande) |
| idem | `setCode: string \| null` | `CardSet.ptcgoCode` normalizado con `publicPtcgoCode` (el mismo de `CardDTO.setPtcgoCode`) | set sin código; sellado |
| idem | `setPrintedTotal: number \| null` | `CardSet.printedTotal` (`schema.prisma:926`) | dato vacío; sellado |
| `UnassignedPaidLineDTO.card` (física, «Qué debe haber», `vault-physical-inventory.service.ts:54`) | `imageLargeUrl?: string \| null`, `setPrintedTotal?: number \| null` | igual que arriba (`setCode` y `number` ya existen) | igual |
| `HoldingDTO.card` («Mi bóveda», `GET /vault/holdings` y `/:inventoryItemId`; `CardDTO`) | `setPrintedTotal?: number \| null` | `CardSet.printedTotal` | dato vacío; sellado. `number`, `setName`, `setPtcgoCode`, `imageLargeUrl` **ya viajan**: el trabajo es del front |
| `MasterSetCardCellDTO` (`inventory/master-set.service.ts:224`; pestaña «Cartas» de `GET /admin/vaults/:userId/master-sets/:setId` y `GET /vault/master-sets/:setId`) | `imageLargeUrl?: string` | `Card.imageLargeUrl` (ausente ⇒ la clave no viaja, como `imageSmallUrl`) | sin grande |

`number` (ya presente en `PreparationCardDTO`, `UnassignedPaidLineDTO.card`, `HoldingDTO.card` y la celda del master set) es el texto impreso de `Card.number`. Pestaña «Sellado»: producto sellado, sin número ni colección de carta; no gana campos.

## 2. Reglas

- Datos de catálogo, **sin traducir** (`lang="en"` en nombre de carta y de colección; el rótulo «Número», «Colección» sí se traduce).
- Presentación del número: `number` + `/` + `setPrintedTotal` si existe («025/198»); si `number` ya contiene `/`, o no hay total, se muestra `number` tal cual. Colección: `setName` + `setCode` entre paréntesis si existe («30th Celebration (CEL)»). Lo arma el front; el servidor no manda texto compuesto.
- Foto grande: `imageLargeUrl ?? imageSmallUrl ?? placeholder`. Al tocar la foto de la fila se abre el visor (modal con Esc y foco devuelto, ya existente en el repo) con la grande; la fila sigue mostrando la chica.
- Visibilidad: «Mi bóveda» y sus endpoints siguen filtrados por la cuenta autenticada (`userId` del token, nunca de la URL ni del cuerpo). Los endpoints `/admin/vaults/*` y M4 siguen siendo staff. Los campos nuevos son catálogo público: no añaden dato de cliente, folio ajeno, ubicación ni dinero a ninguna respuesta.
- AUTO: sin jobs nuevos; los datos salen del catálogo ya sincronizado (`image-repair` ya rellena imágenes faltantes; set nuevo ⇒ entra solo). Dato dudoso o ausente ⇒ nulo y se degrada solo (foto chica, número sin total); no hay lista de pendientes.

## 3. Criterios de aceptación

- **BD-1** Las tres vistas (M4 «Pedidos por preparar» en `ship` y `vault`, `/admin/vaults/:userId` pestañas Cartas y Física, «Mi bóveda») muestran el número de la carta en cada fila; 8 Pikachu del mismo set se distinguen por número (e idioma/acabado/condición ya existentes).
- **BD-2** El número lleva el total del set cuando `setPrintedTotal` existe («025/198»); sin total, solo el número; nunca «null», «/» suelto ni «undefined».
- **BD-3** Cada fila muestra colección con código (`setName` + `setCode`); sin código, solo el nombre.
- **BD-4** Al tocar la foto se abre el visor con `imageLargeUrl`; si es null cae a `imageSmallUrl`; sin ninguna, placeholder sin error. Esc cierra y devuelve el foco.
- **BD-5** Los campos nuevos son opcionales: respuesta vieja (sin ellos) no rompe el front; los 8 campos existentes del DTO no cambian de forma ni de valor (test de contrato).
- **BD-6** Un cliente en `GET /vault/holdings` solo recibe piezas propias (ya medido por tests existentes; se re-ejecutan) y ninguna respuesta nueva contiene `userId`/nombre/correo de otros clientes.
- **BD-7** Ningún precio, centavo ni campo de dinero nuevo en estos DTOs; los de hoy no cambian.
- **BD-8** Sellado y accesorios: `setCode`, `setPrintedTotal` y número = null; la fila no inventa número ni colección.
- **BD-9** Nombre de carta y de colección con `lang="en"`; etiquetas en `es.json` y `en.json`.

## 4. Reparto
- backend: añadir los campos de §1 en `preparationCardOf`, `UnassignedPaidLineDTO`, el mapeo de `HoldingDTO.card` (`setPrintedTotal`) y la celda del master set (incluir `set.printedTotal`/`imageLargeUrl` en los `select`); tests BD-5, BD-6, BD-7, BD-8.
- frontend: espejo en `frontend/src/types/contract.ts`; componente único de «detalle de carta» (número, colección, foto con visor) reutilizado en las tres vistas; BD-1…4, BD-9.
