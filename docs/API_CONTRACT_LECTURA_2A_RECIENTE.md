# §LECTURA-2A-RECIENTE: `inventario` con lo más nuevo primero (anexo; dueño 2026-12-26, «Sí, pídeselo»)

Añade un orden a `inventario` (REST y MCP). Sobre `API_CONTRACT_LECTURA_2.md` sustituye SOLO la fila `orden` de §4 y el `1.1.0` de L2-2; lo demás rige igual (llave, guard, cupo, turno, auditoría). Publicación propia, justo después del lote A y antes del B. Sin `schema.prisma`, migración ni pantalla. Gates: `qa` + `seguridad-lead`.

## 1. El orden `recientes`
- `orden` = `dias` (def.) | `disponibles` | `costo` | `nombre` | **`recientes`** (token nuevo, al final de `INVENTARIO_ORDENES`, `lectura-inventario.ts:18`; §0-Q clase ORDEN).
- Significado: primero la fila cuya pieza más nueva tiene el `createdAt` (alta) **más reciente, al instante (ms), no al día**. Desempate: clave del grupo ascendente, como los otros órdenes.
- Al instante porque `altaMasReciente` es un día (`:236`) y con muchas altas el mismo día el desempate por huella las dejaría en orden arbitrario.
- **La salida no cambia** (ni campos ni claves): `dias.altaMasReciente` sigue siendo el día; la hora solo ordena (y viaja en el cursor, §2).
- Se calcula sobre las piezas de la fila, **disponibles y apartadas** (`bucketOf`, `:224`); la lista ya viene de vieja a nueva (`:232`), así que es la última.
- Si la pieza más nueva sale del universo (vendida y pagada), la fila baja al lugar de la siguiente; si era la única, desaparece. Con solo apartadas sí aparece, con `disponibles: 0`.
- Reponer un artículo viejo lo sube arriba (`dias.max` sigue alto). Es alta en el sistema, no publicación.
- **Límite:** el ajuste «encontrada» crea una pieza nueva (`inventory/inventory.service.ts:4323`), así que su artículo sube sin ser compra nueva. Es un alta en el sistema: el texto del §3 sigue siendo cierto tal cual.
- **Límite:** la pieza repuesta a un cliente (`vault/vault-remedy.service.ts:389`) nace fuera del universo; si luego pasa a la tienda conserva la fecha de su creación, no la de su regreso, y puede no salir arriba. El texto del §3 no cambia.

## 2. Paginación
Mismo cursor firmado `{o, f, s, k}`: `s` = epoch ms (entero) del `createdAt` más nuevo, comparado de mayor a menor. Cursor de otro orden (en cualquier sentido), de otros filtros o alterado ⇒ `400 VALIDATION_ERROR`. Los cursores de los 4 órdenes actuales siguen valiendo. Entre páginas rige lo de §4: un alta o venta puede repetir u omitir una fila.
- **Aceptado (L2R-S1):** el cursor va firmado pero no cifrado, así que quien lo decodifique lee el alta al ms de la última fila de cada página (con `limit=1`, casi de cada fila). Muestra horario y ritmo de captura, no quién; esa llave ya ve el día, costos y finanzas. Si una llave con menos acceso usa este orden, se cifra antes.

## 3. Texto que lee el asistente (`lectura-mcp.ts:93`, textual; la `description` de la herramienta no se toca)
> dias (más viejo primero, por omisión), disponibles (menos primero), costo (mayor primero), nombre o recientes (lo más nuevo primero: úsalo para ver qué se acaba de subir, incluye reposiciones de artículos que ya había; ordena por la última alta en el sistema, ver `dias.altaMasReciente`; antes de anunciar un artículo confirma que `disponiblesPublicadas` sea mayor que 0).

## 4. Versión, candados y pruebas existentes
- `MCP_SERVER_VERSION` `1.1.0` → **`1.1.1`** (`lectura-mcp.ts:17`). Al unir con el lote B gana la versión de B.
- Código: `lectura-inventario.ts` (`:18`, una rama en `sortPosOf` `:307-311` y otra en `compareSortPos` `:315-324`, **antes** del `else` de `nombre`) y `lectura-mcp.ts` (`:17`, `:93`). `buildGroups`, `Group` y el servicio no cambian.
- **Lista CERRADA de lo existente que puede cambiar** (cualquier otro `expect` que falle es hallazgo, no se ajusta):
  1. `test/integration/fixtures/lectura-mcp-tools.json`: `orden.enum` (`:208-213`) y `orden.description` (`:214`).
  2. `test/lectura-mcp.spec.ts:50,53`: `1.1.0` → `1.1.1`.
  3. `test/lectura-inventario.spec.ts:184-198` y `test/integration/lectura-inventario.e2e-spec.ts:299-333` (L2-7): `recientes` entra al bucle y el título dice 5 órdenes; sus `expect` no cambian.
- `lectura-keys.json` y `enum-query-axes` (usa la constante, `:996`) no se editan; si fallan, es hallazgo.

## 5. Criterios de aceptación
| # | Criterio | Rojo (cómo falla) |
|---|---|---|
| R-1 | Altas de varios días y ≥ 3 artículos del mismo día a horas distintas, sembrados de modo que el orden por hora difiera del de la huella; un artículo viejo repuesto hoy sale primero | hoy ⇒ `400`; ordenar por día o por `altaMasAntigua` cambia la lista |
| R-2 | Recorrer `recientes` con `limit` chico, datos quietos y varias filas con el MISMO instante: cada fila una vez, `totalFilas` = suma | quitar el desempate repite o pierde filas |
| R-3 | Cursor de `dias` pedido con `recientes`, y al revés ⇒ `400` | sin comparar `o`, responde `200` |
| R-4 | Sin `orden`: `orden:'dias'` y la misma lista que antes (`spec.ts:150` y L2-7 intactos) | cambiar la omisión los pone en rojo |
| R-5 | `totales` idénticos en los 5 órdenes | sumar sobre la página en vez de lo filtrado |
| R-6 | La pieza más nueva sale (vendida) ⇒ la fila baja a su alta anterior; con la nueva apartada sigue arriba | calcular sobre disponibles o sobre el histórico |
| R-7 | `tools/list` sigue en 4; enum de 5; versión `1.1.1`; MCP `recientes` ≡ REST salvo `calculadoEn` | candados del §4 |
| R-8 | La llave `marketing-reader` sigue en `401` (pruebas actuales, sin tocarlas) | abrirle el guard |

## 6. Reversa, AUTO y Fuera
- **Reversa:** revertir el commit y publicar; no hay datos que deshacer. Un cursor de `recientes` da `400` y se empieza de nuevo.
- **AUTO:** (a) bajo demanda, sin job; (b) `GET` idempotente, ante `429` se espera `Retry-After`; (c) no hay datos dudosos nuevos; (d) sets y cartas nuevos salen solos. Si un cliente MCP ya conectado no ofrece `recientes`, reconectar (NO COMPROBADO que haga falta).
- **Fuera:** filtros nuevos (fecha «desde», solo publicadas o disponibles), fecha de publicación, hora de alta como campo de la salida (dentro del cursor sí viaja: §2), ocultar costos a marketing, fotos, ligas, llave o acceso nuevos.

## 7. Pregunta al dueño (no frena el lote)
1. Marketing entrará con el mismo conector y la misma llave, que también enseña costos, ventas y finanzas. ¿Está bien? **Por defecto: sí, como pediste (sin otro acceso).** Separar lo que ve sería otro lote.
