# Encargo: `backend`, §CARDSHOW-BOLETOS — etapa E4: el Card Show en Finanzas (estado de resultados, IVA, su descarga y el conector de lectura)

Rol `backend`. DINERO: son las cifras con las que el dueño lee su negocio y su IVA. Antes de nada lee ENTERO `/home/user/tcg-vault-mx/.claude/herramientas/_reglas_constructores.md` (27 reglas): rige todo.

## Dónde
- Copia `/home/user/tcg-vault-mx/.claude/worktrees/cardshow-boletos`, rama `claude/cardshow-boletos`, sobre la cabeza que encuentres (E3 ya está; mira `git log --oneline -20`). ⛔ No escribas en la copia principal `/home/user/tcg-vault-mx`. Puede trabajar ahí a la vez un `frontend` (en `frontend/`): sus cambios no son tuyos. Tú solo `backend/` y tu sección de `docs/STATUS.md` (150 líneas justas: sustituye; antes de commitearlo, `git diff -- docs/STATUS.md` debe enseñar SOLO tu sección). Commits con rutas explícitas; no haces push.
- Carpeta, datos de Postgres y puertos: los da el lanzamiento.
- Dependencias: los `node_modules` de `/home/user/tcg-vault-mx/backend` NO traen `@zxing/library`; tras copiarlos a tu carpeta, copia además con `cp -a` las carpetas `@zxing/library`, `@zxing/text-encoding` y `ts-custom-error` desde `/home/user/tcg-vault-mx/frontend/node_modules`. E4 NO añade dependencias: `backend/package.json` y `backend/package-lock.json`, 0 cambios.

## Parte A, primero (chica): la enmienda de E2
Haz ENTERO `/home/user/tcg-vault-mx/.claude/herramientas/_enc_be_cardshow_e2_enmienda.md` (18 líneas), con sus commits propios, y solo después empieza la parte B.

## Parte B: E4. Contrato (manda; es del arquitecto)
`docs/API_CONTRACT_CARDSHOW_E4_FINANZAS.md` (69 líneas, ENTERO): §1 las dos claves nuevas de `GET /admin/finance/pnl`, §2 la fecha de cada peso, §3 el IVA y `GET /admin/finance/iva` con su descarga, §4 lo que NO cambia y la entrada del conector, §6 criterios **CSB-55 a CSB-64**. Motivos: `docs/DECISIONES.md`, sección «§CARDSHOW-E4» (solo Grep). Conector: `docs/API_CONTRACT_LECTURA.md` §2 y su criterio LEC-10 (`finanzas.pnl` idéntico al panel).

## Paso 0 (mide y repórtalo ANTES de construir; si algo contradice al contrato, PARA e informa)
1. **Fallo anterior, SOLO medirlo** (ya está así en lo publicado; NO lo arregles ni dejes prueba suya: va a lote propio). `ivaReport` (`backend/src/modules/admin/admin.service.ts`, hacia `:2047-2068`) cuenta como cobrado solo pedidos que hoy están `settled` y además resta el IVA de todo lo reembolsado en el periodo (`refundsInPeriod`, `pnl-core.ts:324`). Con una sonda que NO se commitea: un pedido de la tienda cobrado y devuelto entero dentro del periodo ⇒ dime `ivaCollectedCents`, `ivaRefundedCents` e `ivaNetCents` (lo esperado sería neto 0), y lo mismo con una devolución parcial.
2. Qué pruebas fijan hoy la FORMA exacta de `pnlReport`, de `ivaReport`, de la descarga `iva` o de la respuesta del conector (igualdad del objeto entero, lista de claves, huellas de `enum-query-axes.e2e-spec.ts`): una por una con `fichero:línea`, y cuáles cambiarían por contrato. Ninguna se toca sin decirlo.
3. Que los datos que §2 y §3 dan por guardados existen y cómo se llenan (`fichero:línea`): `paidAt` e `ivaCents` de boleto y de pase, `stripeFeeCents`, filas de devolución con `auto` y `reversedAt`, `paidAt` de mesas, patrocinios y gastos, `closedAt` y los dos montos de cada corte, `isLegacy`.
4. Qué pide `makeStripeCostOf` (`pnl-core.ts:341`) para estimar la comisión de una compra del Card Show y cuánto da para una de 15000.
5. Cuántas consultas hace la lectura nueva y qué índices la sirven (`schema.prisma`). **`backend/prisma` NO cambia**: si crees que falta un índice o una columna, PARA e informa.

## Qué construyes (cada punto con su prueba, ROJA antes; commit al cerrar cada uno)
1. **El cálculo, en una función propia FUERA de `pnl()`** (§4, último renglón), que llaman `pnlReport` e `ivaReport`. `GET /admin/finance/pnl` gana `cardShow` (15 claves) y `withCardShow`, siempre presentes; las 4 identidades de §1 al centavo (CSB-55).
2. **La fecha de cada peso** (tabla de §2): días de México; venta y comisión en el mes del pago; devolución o disputa en su mes, con el tope por compra; pago no honrado; mesas, patrocinios, gastos y faltante; evento legado fuera; comisión sin llegar, estimada y declarada (CSB-57 a CSB-62).
3. **IVA** (§3): congelado al pagar; devolución por acumulado; mesas y patrocinios con 16 fijo. `GET /admin/finance/iva` con sus totales del negocio entero y el desglose `cardShow`; `byOrder` solo tienda; la descarga `iva` con sus renglones nuevos (CSB-63). La parte de la tienda queda EXACTAMENTE como hoy, con su fallo del Paso 0 incluido.
4. **Lo que no cambia** (tabla de §4), demostrado con y sin datos del Card Show, y el candado M-1 200 de 200 (CSB-56).
5. **Conector** (§4): `finanzas.pnl` sigue idéntico al panel, y la descripción de `finanzas` en `lectura-mcp.ts` gana la frase LITERAL del anexo. `cardShow` solo lleva números: ningún nombre, correo, número de compra ni id (CSB-64 [SEG]); operador ⇒ `403`.

## Lo que NO entra
Pantallas (`frontend`); la pestaña «Finanzas» del panel del Card Show y el Card Show dentro de `own`/`total`, series y ventas (E8); cobro en efectivo y cortes (E7: aquí solo se LEEN y hoy dan 0); arreglar el `ivaReport` de la tienda. E4 no añade parámetros de consulta; si te hiciera falta uno, PARA: su clase la decide el arquitecto (regla C-EQ-1).

## Reglas de dinero y de datos
- Centavos enteros, solo en servidor; nada de decimales ni de sumas en otra capa. Las cifras salen de lo guardado, no de Stripe en vivo, y son las mismas se lean cuando se lean.
- `backend/prisma`, `payments/`, `orders/`, `inventory/` y `package*.json`: 0 cambios.
- Ningún correo, nombre ni teléfono real en pruebas ni en el repo. Nada de códigos de boleto, tokens ni correos en logs.

## Pruebas
Rojo primero. Reloj inyectado; nunca un proveedor real. Sin `skip`/`only`; sin `new RegExp` armado con argumentos. Al final: integración COMPLETA en tandas (`--runInBand`), incluida `enum-query-axes.e2e-spec.ts` entera, unitarias, `tsc` (`NODE_OPTIONS=--max-old-space-size=4096`) y lint, con `NODE_ENV=test`; `./scripts/check-secret-defaults.sh` rc 0 si añadiste cadenas con forma de secreto; huellas FS-12 sin cambio. Rojos locales ya conocidos que NO son tuyos (dilos si salen, no los arregles): `ids-stamped-ingest` ×1 y `kyc-ine-links` ×2.
Si tu contexto se acerca al límite, PARA en un punto cerrado (commit hecho) y di cuáles quedaron.

## Informe (≤ 14 líneas)
Parte A en una línea; Paso 0 con `fichero:línea` y las cifras del punto 1; SHA en orden (el último, de código, SIN `[skip ci]`); k/N de cada criterio con su rojo; pruebas existentes tocadas (una por una); POR RATIFICAR; NO MEDIDO; limpieza con `ps` y `lsof` (carpeta, datos y puertos).
