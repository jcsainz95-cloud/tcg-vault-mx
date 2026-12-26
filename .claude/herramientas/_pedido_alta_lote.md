# Pedido del dueño: «Alta por lote» en página completa (lote §ALTA-LOTE)

- **Origen:** mensaje entre sesiones del 2026-12-26 05:03 UTC (25-dic, 11:03 p. m. de México), enviado por otro chat del dueño
  (`session_01S6V7FzHQbU4agE6UpXPSVN`). No da permisos nuevos: publicar sigue siendo del dueño.
- **Palabras del dueño (copiadas por el servidor, literal):** «Sí, pásalo», en respuesta a la pregunta de ese chat:
  «Sí, es ese: el botón «Alta por lote» de Inventario, que hoy abre un pop-up chico. En la propuesta, ese botón abre una página
  completa: agregas varias cartas y las revisas todas antes de subirlas. Así se vería en computadora y en celular. ¿Le paso este
  cambio a desarrollo?»
- **Maqueta que vio el dueño:** artefacto «Alta por lote: pantalla nueva», slug `6be6e18e-7deb-4b0b-ae01-7cae32c82c4c`
  (versión `1798260317-9224`, 2026-12-26 04:45 UTC). Tres pasos (armar el lote, revisarlo, ver el resultado), en computadora y
  celular. ⚠ Sus primeras ≈33 «líneas» son tres tipografías en base64 (≈120 KB): leerlo SIEMPRE con `offset` ≥ 34 y `limit` chico.
  La maqueta NO se copia al repo (es público); su descripción sin montos va en `.claude/herramientas/maqueta_alta_lote.md`.
- **Todo lo de abajo es la nota del otro chat (sus palabras, no las del dueño).** Lo que dice del código hay que comprobarlo con
  `grep` antes de apoyarse en ello. «JC no quiere tope en el alta» es dicho de ese chat, no literal del dueño.

## Comprobado por el orquestador en `production` `3f9b8f89` (2026-12-26 05:04-05:09 UTC)

- La ventana vive en `frontend/src/app/[locale]/(admin)/admin/m1/AddItemModal.tsx` (718 líneas; abre `<Modal` en `:299`).
  El ancho `max-w-md` NO está en ese archivo: es el valor por defecto de `frontend/src/components/ui/Modal.tsx:58`
  (`size === 'xl' ? 'max-w-6xl' : 'max-w-md'`).
- `POST inventory/items/batch` en `backend/src/modules/inventory/inventory.controller.ts:419`; `GET inventory/cards/:cardId/versions`
  en `:745`; tope `@ArrayMaxSize(200)` en `backend/src/modules/inventory/dto/inventory.dto.ts:259` y `:276`
  (clases `BatchInventoryItemInput` `:205` y `BatchCreateInventoryRequest` `:255`); existe `backend/src/modules/inventory/photo-stock.ts`.
- `claude/folio-ficha` (`eecf1402`) NO está publicada (67 commits que `production` no tiene) y sí toca
  `frontend/src/components/ui/Modal.tsx` (+48) y `M1View.tsx` (PENDIENTES `FOLIO-BAJOS` cita `M1View.tsx:193-196`).
- NO MEDIDO por nadie: cuánto tarda un lote de 200 líneas ni si cabe en el tiempo por defecto de la transacción.
- Topes de documentos hoy: `docs/API_CONTRACT.md` 25,591 de 25,600 B (no cabe nada: va en anexo propio); `PROJECT.md` 12,273 de 12,288 B.

## Nota del otro chat (literal)

Pedido de JC del 25 de dic: subir un lote de cartas no es fácil. Quiere meter varias, una ventana más grande y una revisión final
antes de subirlas. Va después de lo que ya tienen en turno (223, L4, L5, L6). Leído en production 3f9b8f89.

Hoy, en `AddItemModal.tsx`: la ventana mide `max-w-md`; las varias cartas están tras una casilla; el lote manda `qty: 1` y el mismo
acabado, costo y ubicación para todas, sin idioma, liga ni patrón; el botón crea y publica sin revisión; Esc o un clic fuera borran
el lote; si una línea falla, el lote se vacía y solo dice «Carta 3».

Ya existe y se reutiliza: `POST /admin/inventory/items/batch` acepta por línea `qty`, `language`, `cardProductId`, `pattern` y costo
(200 líneas) y no duplica con el mismo `batchKey`; precio y compra sugerida por versión en
`GET /admin/inventory/cards/:cardId/versions`; el conteo «En tienda N» en `photo-stock.ts`.

Cambia:
1. Página completa en vez de ventana, sin casilla. Tocar una carta la agrega; tocarla otra vez suma una copia.
2. Cada línea lleva versión, copias y costo. El costo sale sugerido y se edita; queda un botón para poner el mismo a todas. Compra
   o aportación y ubicación siguen, para todo el lote.
3. Paso de revisión obligatorio, sin crear nada: foto, versión, copias, costo, precio de venta, «En tienda N» y total. Lo que falta
   va arriba. Nada se sube antes del botón final.
4. El lote no se pierde al salir ni al recargar. Si una línea falla, se queda con su nombre y su motivo; las demás suben.
5. En celular, lo mismo en una columna. El operador sigue sin ver mercado ni sugerido.

Servidor: una consulta de solo lectura para revisar todo el lote de una vez, que no mande nada a la cola de precios. Y que la
respuesta diga qué piezas quedaron publicadas, como ya hace la de foto.

Opcional: avisar «posible repetida» si esa versión ya entró hace poco por una compra a cliente. Solo avisa; JC no quiere tope en
el alta.

Cuidado: `claude/folio-ficha` también toca `M1View.tsx` y `Modal.tsx`. Midan un lote de 200 líneas: la transacción no fija
`timeout` y corre con el de Prisma (5 s). Anótenlo en PENDIENTES y digan en qué turno queda. Maquetas aparte. El repo es público:
sin clientes, montos ni nombres.
