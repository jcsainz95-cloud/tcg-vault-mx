# §ORDEN-SET — cartas agrupadas por set (más nuevo primero) y por número

Decisión del dueño: `HECHOS.md`, fila 2026-12-01 (cartas por set, sets del más nuevo al más viejo, dentro del set por número).
Aditivo: ningún endpoint, ruta ni importe cambia. Dinero: nada. Anexo del contrato principal (`docs/API_CONTRACT.md` §M4-PREP / §M4P-ORDER).

## 1. Alcance (qué listas)

| Pantalla | Lista | Orden nuevo |
|---|---|---|
| «Pedidos por preparar» (`admin/m4`) | `items` de cada pedido, ramas `ship` y `vault` | **Por set** (§3). Cajón visible en cada carta, ya no manda. |
| «Pedidos por preparar» | los PEDIDOS entre sí | SIN CAMBIO: `requestedAt` asc (`sortPreparationOrders`, `byRequestedAt`; CA #9). |
| «Pedidos por preparar» | `accessoryLines` | SIN CAMBIO: lista aparte, después de las cartas (no son cartas; ya viajan separadas, `shipments.service.ts:1598`). |
| Bóveda admin, pestaña «Qué debe haber» (`PhysicalInventoryPanel`) | `items` de `GET /admin/vaults/:userId/physical-inventory` | Los 5 grupos de estado (`PHYSICAL_GROUP_ORDER`) se quedan; **dentro de cada grupo**, por set (§3). Hoy: cajón/fecha/nombre (`vault-physical-inventory.service.ts:206-217`). |
| Bóveda admin, «Qué debe haber» | `unassignedLines` (pagadas sin asignar) | Por set con la misma regla (§3), con los campos que el servidor calcula (§2 bis); corrige M-1 (hoy ordena por `ptcgoCode` alfabético). |
| Bóveda admin, pestaña «Cartas» (`MasterSetPanel user_vault_admin`) | tarjetas de set y binder | YA cumple: `release_desc` por defecto (`master-set.service.ts:646`) y binder con `CARD_ORDER_BY_IN_SET` (`:952`). Solo se verifica (CA 9). |
| Bóveda admin, pestaña «Sellado» | cajas selladas | Fuera de alcance (no son cartas); sin cambio. |
| Historial de movimientos (`holdingDetail.movements`, `vault.service.ts:561`) | movimientos | SE QUEDA por fecha desc. |
| `GET /vault/holdings` (`vault.service.ts:189`, `createdAt desc`, es la bóveda del CLIENTE, no del admin) | | Fuera de alcance de este encargo. |

## 2. Contrato (aditivo, no rompe)

La fuente existe: `CardSet.releaseDate` es `String?` (`schema.prisma:914`, formato del proveedor `YYYY/MM/DD`; compara bien como texto), `Card.number` String, y `Card.numberSort Int` / `numberPrefix String` (`schema.prisma:1079-1080`, derivados, índice `[setId,numberPrefix,numberSort]`). **Sin migración.**

`PreparationCardDTO` (`shipments/preparation-view.ts:173`; es el mismo objeto de `ship`, `vault` y vista física) gana campos **opcionales-nullable**, escritos solo en `preparationCardOf`:

- `setKey: string | null` = `CardSet.externalId` (agrupa; dos sets pueden compartir nombre).
- `setReleaseDate: string | null` = `CardSet.releaseDate` (null si vacío; `nullIfBlank`).
- `number: string | null` = `Card.number` (lo que se imprime, «TG05»).
- `numberSort: number | null`, `numberPrefix: string | null` = columnas de `Card` (el cliente NO re-deriva).
- `language: string | null` = `InventoryItem.language` (`schema.prisma:1236`).
- Sellado/accesorio-ancla: `number`, `numberSort`, `numberPrefix` = null (el ancla no es la carta).

Frontend: espejo en `frontend/src/types/contract.ts` (`:2446` y `:2265-2304`); campos ausentes se leen como null (despliegue escalonado seguro).

**§2 bis `unassignedLines`** («Qué debe haber»): `setKey`, `setReleaseDate`, `numberSort`, `numberPrefix` y `setCode` van DENTRO de `card` (como ya emite `vault-physical-inventory.service.ts:56-60`); `language` va en el primer nivel de la línea. Todos opcionales-nullable, mismo origen y significado que arriba. `card.setKey` (= `CardSet.externalId`) solo agrupa y ordena; la fila sigue mostrando el código legible `ptcgoCode` vía `card.setCode` (opcional, lo manda el servidor; null ⇒ no se muestra código). Se ordenan del set más nuevo al más viejo con la regla de §3 («en ambas pantallas», dueño). El cliente usa estos campos del servidor y **no deriva los suyos**.

## 3. Regla de orden (única, la implementan servidor y cliente igual)

Clave de comparación, en este orden, todo por unidades de código UTF-16 o enteros (⛔ `localeCompare`, ⛔ `Intl`, §M4P-ORDER):

1. **Set**: con `setReleaseDate` no nulo primero; `setReleaseDate` **descendente** (más nuevo primero). Empate de fecha ⇒ `setKey` asc. Cartas sin set o sin fecha ⇒ **al final**, juntas bajo el título «Sin set» (sin fecha pero con set conocido: un grupo por set, ordenados por `setKey`, después de los fechados y antes de «Sin set»).
2. **Número**: «tiene número» = la cadena `number` no vacía tras `trim` (idéntico en servidor y cliente; no se mira `numberSort`). Las cartas sin número van **al final del set**. Entre las que tienen: `numberPrefix` asc, `numberSort` asc entero, luego la cadena `number` (unidades de código); «2» antes que «10», «TG05» tras los numéricos, agrupadas por prefijo.
3. Desempates deterministas, todo por unidades de código sin `localeCompare`: `card.name` asc → `language` asc → `finish` asc (cadena por unidades de código, null = `''`, igual en servidor y cliente; ⛔ `FINISH_ORDER` para este orden) → `folio` asc → `inventoryItemId` asc. Termina siempre en un id único ⇒ el orden es total.
4. Piezas selladas dentro de la lista (si las hay): dentro del set del ancla, **tras** las cartas, por nombre y luego folio/id.

El **cajón** deja de ordenar: se sigue pintando en cada carta (`currentLocation`). Ya no aplica «sin ubicar al final» de §M4P-ORDER para la lista de cartas (sí se conserva el aviso visual de «sin ubicar»).

## 4. Dónde se ordena (la pregunta de la paginación)

- Ninguna de las dos respuestas es paginada: `items` viaja completo dentro de cada pedido / en `physical-inventory`, y hoy se ordenan en memoria del servidor (`shipments.service.ts:1445,1586`; `vault-physical-inventory.service.ts:206`). **Nada impide ordenar en cliente.**
- Autoridad = **servidor** (ordena y entrega ya ordenado; así el contrato no depende del navegador). El cliente **agrupa filas consecutivas por `setKey`** para el título y puede re-aplicar el mismo comparador (función pura sobre los campos de §2) como defensa; si lo hace, debe dar el mismo resultado que el servidor (CA 8).
- ⛔ No se paginará `physical-inventory` sin antes mover este orden a la consulta (si algún día pagina, el orden pasa a ser del servidor con cursor sobre la clave de §3).

## 5. Automatización (regla AUTO)

(a) Sin job nuevo: el orden se calcula en cada lectura. (b) Sin proveedor nuevo ⇒ nada que reintentar; `releaseDate`/`numberSort` ya los escribe el sync de catálogo. (c) Dato dudoso (fecha o número ausente, o set desconocido) ⇒ va al final / «Sin set», sin lista de pendientes ni acción del dueño. (d) Set nuevo ⇒ entra solo con su fecha del proveedor; ninguna tabla manual de orden.

## 6. Roles

- **backend**: ampliar `PreparationCardDTO` y `preparationCardOf` (incluir `set` y `language`; `include` ya trae `card.set`, `shipments.service.ts:1427`); comparador único `compareBySetThenNumber` (en `common/` junto a `card-order.ts`) usado por `ShipmentsService.byLocation` → renombrar/sustituir en `:1445` y `:1586`, y por `vault-physical-inventory.service.ts:206`; dentro de grupo de estado mantener `STATE_RANK`; `vault-preparation.view.ts` solo emite los campos (las cartas «salen SIN ordenar», la cola las ordena). Actualizar `shipments.picking-list.spec.ts` (hoy asevera §M4P-ORDER por cajón). Sin migración.
- **frontend**: tipos en `contract.ts`; `sortPreparationItems` (`preparation-order.ts:94`) pasa a la regla de §3 (misma firma genérica, ya sirve a envío y bóveda; actualizar su comentario §M4P-ORDER para que no diga «por cajón»); `sortPreparationOrders` intacto; título por set («Sin set» al final) en la lista de cartas de cada pedido (`admin/m4`) y dentro de cada grupo de `PhysicalInventoryPanel`; el cajón se sigue mostrando en cada carta. Textos en `es.json` y `en.json` (clave nueva para «Sin set»).
- **devops**: añadir este anexo a `scripts/doc-size.baseline` (los documentos nuevos bajo `docs/` se miden; tope de clase 1500 líneas; este mide < 80).
- **qa / seguridad-lead**: módulos tocados `shipments`/`vault` ⇒ veredicto de ambos; seguridad: solo campos de catálogo, sin PII nueva.

## 7. Criterios de aceptación

1. Un pedido con cartas de 3 sets muestra 3 títulos, del set de fecha más reciente al más antiguo; dentro de cada uno, por número.
2. Números: «2», «10», «100», «TG05», «TG12», «SV-P 003» salen en ese orden (numéricos antes que con prefijo; «2» antes que «10»).
3. Mismo set y número ⇒ orden por nombre, idioma, acabado, folio, id; dos cargas seguidas dan idéntico orden (total, determinista).
4. Carta sin set o sin fecha: al final, bajo «Sin set» (set conocido sin fecha: antes de «Sin set»); sin error ni lista de pendientes.
5. El cajón se ve en cada carta y NO altera el orden; una carta «sin ubicar» sigue marcada pero va en su set.
6. Los pedidos siguen más viejo primero (CA #9 intacto); los accesorios siguen en su lista aparte, tras las cartas.
7. «Qué debe haber»: los 5 grupos conservan su orden; dentro de cada grupo, por set/número; `unassignedLines` igual; el historial de movimientos sigue por fecha desc.
8. Paridad: un único archivo de vectores `backend/test/fixtures/set-order-vectors.json` (dueño: backend) lo leen la suite jest del backend y la vitest del frontend (`sortPreparationItems`); ambas deben pasarlo igual, incluidos `unassignedLines`, número vacío/trim y `finish` null, `holofoil`, `first_edition` y `first_edition_holofoil`.
9. Pestaña «Cartas» de la bóveda admin: sets `release_desc`, binder por número (verificación, sin cambio esperado).
10. Respuestas antiguas sin los campos nuevos no rompen la pantalla (se tratan como «Sin set»). Sin migración y sin cambio de importes.
