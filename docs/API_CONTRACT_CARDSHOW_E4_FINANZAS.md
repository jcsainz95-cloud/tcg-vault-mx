# §CARDSHOW-BOLETOS E4 — el Card Show en Finanzas (HECHOS:454, :688)

Manda sobre `…_BOLETOS.md` §6 y EV §F en lo de E4. Centavos MXN enteros, solo en servidor. **Sin migración ni trabajo nuevo:** todo se calcula al leer; un evento o pase nuevo entra solo. `qa` y `seguridad-lead`.

## 1. `GET /admin/finance/pnl` (`super_admin`, como hoy) gana dos claves, siempre presentes (sin datos, en 0)
```
cardShow: { passCents, ticketsCardCents, ticketsCashCents, tablesCents, sponsorshipsCents, refundsCents, shortfallCents,
  grossCents, ivaCents, incomeCents, expensesCents, cardFeeCents, cardFeeEstimatedOrders, cardFeeEstimatedCents, resultCents }
withCardShow: { contributionCents }
```
- `grossCents = pass + ticketsCard + ticketsCash + tables + sponsorships − refunds − shortfall` (con IVA) · `incomeCents = grossCents − ivaCents` · `resultCents = incomeCents − expensesCents − cardFeeCents` · `contributionCents = profitCents + cardShow.resultCents`.
- Las restas viajan **positivas**; `grossCents`, `ivaCents`, `incomeCents`, `resultCents` y `contributionCents` pueden ser negativos.
- **La línea va sin IVA**, como la tienda (pregunta 18). El `CardShowResult` de `summary` sigue en pesos cobrados.
- **P1 trae todas las fuentes que ya guardan datos:** boletos, pases, devoluciones, mesas, patrocinios y gastos. `ticketsCashCents` y `shortfallCents` salen de la misma lectura y valen 0 hasta E7 (que debe congelar `ivaCents` al cobrar efectivo).

## 2. Fecha de cada peso
Mismo filtro que la tienda (`range()`, `admin.service.ts:494`): `from`/`to` `YYYY-MM-DD` = días de **America/Mexico_City** (no la zona del evento), ambos incluidos; con ISO, `gte`/`lte`; sin ellos, todo.

| Cifra | Cuenta | Fecha |
|---|---|---|
| pase, boletos | `totalCents` de compras con `paidAt` (cualquier `status` actual); por `kind` y `paymentMethod`; el pase completo | `paidAt` |
| `refundsCents` | filas `CardShowRefund` sin `reversedAt` (reembolso o disputa) de compras con `paidAt`; por compra, en orden `(refundedAt, id)`, Σ topada a `totalCents` | `refundedAt` |
| comisión | `stripeFeeCents` de compras con `paidAt` y tarjeta | `paidAt` |
| comisión de pago no honrado | compra sin `paidAt` con fila `auto`: solo su comisión, ni ingreso ni devolución | `refundedAt` de su primera fila `auto` |
| mesas, patrocinios | `priceCents` / `amountCents` con `paidAt` (desmarcar el pago lo quita) | `paidAt` |
| gastos | `paidCents` (lo planeado sin pagar no) | `paidAt` |
| faltante | `max(0, esperado − contado)` de cada corte | `closedAt` |

- Evento `isLegacy`: nunca suma. Fila revertida (disputa ganada, reembolso fallido): deja de restar también en el mes donde estaba (la comisión de un pago no honrado se queda). Fuera: cargo por disputa y cobro sin compra.
- **Comisión sin llegar:** se estima como en la tienda (`makeStripeCostOf`, `pnl-core.ts:341`), se suma en `cardFeeCents` y se declara en `cardFeeEstimated{Orders,Cents}`; efectivo, 0. El trabajo la reintenta 30 días; después sigue estimada y marcada. (Ventas de E3 sigue con solo lo recibido y `feeMissing`.)

## 3. IVA
- Compra (boleto **y pase**): `ivaCents` congelado al pagar (`card-show-settlement.service.ts:123`); si fuera nulo, se deriva a 16 %.
- Devolución: su parte del IVA de la compra, por acumulado: `round(iva × devuelto_hasta_esta / total) − round(iva × devuelto_antes / total)`. Total devuelto = IVA exacto.
- Mesas y patrocinios: por fila, `monto − taxBaseCentsOf(monto, 16)`; **16 fijo, no el dial** (no tienen IVA guardado y el dial reescribiría meses pasados; pregunta 19). Gastos y faltante: sin desglose.
- `cardShow.ivaCents` = cobrado − devuelto.
- **`GET /admin/finance/iva`:** `ivaCollectedCents`, `ivaRefundedCents`, `ivaNetCents` pasan a ser del **negocio entero** (tienda + Card Show) y gana `cardShow:{ivaCollectedCents, ivaRefundedCents, ivaNetCents}` (la parte incluida). `byOrder` sigue siendo solo tienda. Por `ivaReport`, lo heredan `statement.iva`, `previous.statement.iva` y `memo.iva` de `reports/finance/pnl`.
- CSV `iva`: añade al final, mismas 3 columnas: `<número>,<iva>,card_show` · `<número>,<−iva>,card_show_refund` · `mesa:<slug>:<n>,<iva>,card_show_table` · `patrocinio:<id>,<iva>,card_show_sponsorship`. Su Σ = `cardShow.ivaNetCents`.

## 4. Lo que hoy es «igual a `pnl`»
| Qué | E4 |
|---|---|
| `pnl()` plano, `profitCents`, `statement` (salvo `iva`), CSV `pnl`, tablero | **igual**: solo tienda |
| `previousPeriod`, `previous`, `comparison` | igual; `previous` **no** lleva `cardShow` ni `withCardShow` |
| `reports/finance/pnl` (`own`, `total`) y `pnl/series` | igual salvo `memo.iva`; su Card Show es de E8. Candado M-1 intacto |
| `reports/sales` y conector `ventas`, `mas_vendido` | igual (E8) |
| **Conector `finanzas`** (REST y MCP) | **cambia solo**: `pnl` sigue ≡ el panel (LEC-10), con `cardShow` y `withCardShow` |

**Entrada del conector (`GET /lectura/finanzas`, completa a `API_CONTRACT_LECTURA.md` §2):** `pnl.cardShow` y `pnl.withCardShow` de §1: solo lectura, enteros en centavos, agregados, **sin nombres, correos, números de compra ni ids**. En `lectura-mcp.ts`, la descripción de `finanzas` suma: «El Card Show va aparte en `cardShow` (sin IVA) y no está dentro de ventas ni de utilidad; `withCardShow` es tienda más Card Show. El IVA informativo sí lo incluye.»
`backend`: el cálculo va fuera de `pnl()` (función propia que `pnlReport` e `ivaReport` llaman). Para el acumulado de §2 y §3 se leen todas las filas de la compra, no solo las del periodo.

## 5. Pantalla (`/admin/m7`, solo `super_admin`; textos literales en `DECISIONES.md` §CARDSHOW-E4)
- Pestaña del informe: sección **Card Show** visible (sin plegar) entre las 4 cifras (`PnlFigures`) y las preguntas; lee la consulta `pnl` que ya existe. Todo en 0 ⇒ una frase.
- «Ver estado de resultados completo» (`admin.reports.kit.foldStatement`; no «…por línea»): bajo el resultado neto de la tienda, «Resultado del Card Show» y «Tienda + Card Show».
- La pantalla no suma ni resta (IVA negativo y nota del bloque «IVA cobrado»: `DECISIONES.md` §CARDSHOW-E4); sin `cardShow` en la respuesta, no pinta nada. La pestaña «Finanzas» de `/admin/card-show` (CSE-6.5) es de **E8**.

## 6. Criterios (verde · **rojo**)
- CSB-55 [B] Sin datos, las 15 claves en 0 y `contributionCents = profitCents`; con datos, las 4 identidades de §1 al centavo. **Rojo:** clave ausente, decimal o resultado sobre `grossCents`.
- CSB-56 [B] Con y sin Card Show, lo marcado «igual» en §4 es idéntico; M-1 200/200. **Rojo:** boletos en `profitCents` o `total`.
- CSB-57 [B] `paidAt` y `refundedAt` `2027-02-01T05:59:59Z` ⇒ enero; `06:00:00Z` ⇒ febrero; Σ meses = rango en cada clave. **Rojo:** cortar en UTC.
- CSB-58 [B] Pase 15000 pagado en enero, 5000 devueltos en abril: enero `income=12931, iva=2069`; abril `refunds=5000, gross=−5000, iva=−690, income=result=−4310`. **Rojo:** restar en enero u omitir abril.
- CSB-59 [B] Tres devoluciones de 5000 sobre ese pase ⇒ IVA 690+689+690; disputa tras devolver todo no resta más; disputa ganada deja de restar. **Rojo:** 2070 o restar dos veces.
- CSB-60 [B] Cobrada sin comisión ⇒ estimada, `Orders=1`; al llegar, la real y 0; efectivo 0. **Rojo:** 0 sin marca.
- CSB-61 [B] No honrado con comisión: ni ingreso, ni IVA, ni devolución (tampoco su disputa); su comisión en el mes del reembolso. **Rojo:** omitirla o contar ingreso.
- CSB-62 [B] Mesa 116000 pagada el 31-ene ⇒ enero, `iva=16000` aunque el dial cambie; gasto pagado resta; planeado, desmarcado y legado no. **Rojo:** contar lo no pagado.
- CSB-63 [B] `/finance/iva` = tienda + `cardShow`; `statement.iva` igual; `pnl.cardShow.ivaCents = cardShow.ivaNetCents`; CSV según §3; sin Card Show, los totales de antes. **Rojo:** IVA de boletos fuera del total.
- CSB-64 [SEG] Conector REST y MCP `deepEqual` al panel con datos; `cardShow` solo números; operador `403`. **Rojo:** un nombre, correo, número o id.
- CSB-65 [F] Sección con cifras del servidor: vacío, negativo (signo y aviso) y estimada con sus textos; sin `cardShow` no falla. **Rojo:** sumar en pantalla u ocultar el negativo.
- CSB-66 [F] Los dos renglones del estado, la nota de IVA y la de alcance; ES/EN sin claves crudas; 400 px sin desplazamiento. **Rojo:** «Resultado neto» de la tienda con el Card Show dentro.
- CSB-67 [B] Compra de 30000 devuelta entera y después disputada ⇒ «Ventas»: `refunded=30000, disputed=0, net=0`, igual que `refundsCents=30000` aquí; devueltos 10000 y disputados 30000 ⇒ `10000` y `20000`. **Rojo:** `net` negativo.
