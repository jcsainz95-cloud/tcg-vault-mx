# §REFERENCIA-HERMANA · el precio de la normal no sale de otra versión (URGENTE, DINERO; `pricing`; antes del 2027-01-08)
L6-S1, en todo modo. Se publica solo. Sin endpoint nuevo ni esquema. «Hermana» = producto `stamped`, `promo`, `deck_exclusive` o `variant`.
## 1. La regla
**La normal** = filas `PriceReference` sin producto o de producto `set_base`/`other`. Una hermana nunca cotiza, frena ni abre caso a la normal. Excepción: carta **sin** `CardProduct` `set_base`/`other` ⇒ sus `stamped`/`promo`/`deck_exclusive` cuentan como antes.
Una sola constante (`NORMAL_CARD_REF_WHERE`, `pricing/pricing.service.ts:197`) para §2.
## 2. Lectores
Curados: L1 árbitro (`pricing.service.ts:1144`) y con él L2 (candado, vista previa, mínimo fresco, retención) y L3 (casos); L4 el freno (§3); L5 abasto; L6 estimado PSA.
COMPRA no toma la hermana. Las hermanas leen SU producto. Fuera: la evidencia (§EVIDENCIA-L4/L6).
## 3. El freno de una hermana (L4)
- Contra la última fila de SU producto y acabado; salto ≥ `price_jump_factor` ⇒ no se escribe; sin fila previa ⇒ se escribe.
- Fila sin refrescar más de 3 días (`common/robust-market.ts:23`) ⇒ se escribe. No abre ni cierra casos; veredicto por producto; cuenta en el freno por set. Rastro: `AuditLog` `pricing.sibling_hold`.
- **Producto aún sin guardar (CAMBIA):** hoy entra como normal (`card-product-resolver.service.ts:274` → `auto-link-price-gate.service.ts:104,111`). Se juzga por el `kind` de la fuente; «carta con normal» = guardada **o en la misma corrida**; veredicto por `productId`.
**Límites:** mientras retiene, la hermana se vende y compra al último precio de su producto, sin aviso. El barrido escribe sin este freno (`price-ingest.service.ts:1111-1141`, previo): en lo que él precia la retención dura hasta el siguiente (≤ 12 h) y el salto se vende. Deuda §FRENO-HERMANA-BARRIDO (`backend`, 2027-01-31).
## 4. Datos ya contaminados
Migración `20270117000000_sibling_reference_cases`: solo datos, un `DO`, sin `RAISE`, idempotente, corre en base vacía.
Cierra (`superseded`, `sibling_reference`) casos `open`/`kept`, `raw`, sin producto ni sellado, de cartas con normal y fila de hermana en la llave, si la base es nula, o ninguna fila normal queda a ±10 % de la base, o (propuesto > 0) del propuesto. «Fila normal» excluye las de `resolvedPriceRefId` de casos `accepted`; **borra** esa fila (queda entera en bitácora) si sigue intacta, la carta tiene normal y está a ±10 % de una hermana y de ninguna normal. «Precio a mano» no se toca. Asientos `pricing.review.sibling_closed` y `…sibling_accept_deleted`.
- **Exactitud:** `SELECT … ORDER BY id FOR UPDATE OF` casos → `UPDATE … RETURNING` → asiento; `DELETE … USING … RETURNING` → asiento. Nada se asienta por una lectura previa.
- **Reintento:** fuera del bloque, `set_config('lock_timeout','5s',true)`; cierre y borrado juntos en `BEGIN … EXCEPTION WHEN deadlock_detected OR lock_not_available`, en un `LOOP` de 12 intentos con `pg_sleep(1)`: ≈71 s, más que la transacción más larga de la app (70 s, `price-write-lock.ts:14`). Nada más se atrapa.
- **Agotados: no aborta.** Sin candados, un `pricing.review.sibling_deferred` (`after {attempts, sqlstate}`) por caso y fila pendientes. El censo va fuera del `LOOP`.
**Si se agotan**, el dueño **puede** «Aceptar» un caso contaminado y publicar la cifra de la hermana. El barrido cierra o sustituye el caso (≤ 12 h; con base contaminada lo suelta la caducidad, ≤ 3 días más) si la normal tiene cotización. Sin ella, y las filas no borradas: **sin arreglo automático** ⇒ lote nuevo (`arquitecto`).
**Ventana del servidor viejo (límite, sin guarda):** hasta el relevo (arranque ≤ 300 s, `railway.json:9`; drenado NO MEDIDO) puede reabrir un caso (barrido 00:00/12:00 UTC, enlace 05:00/09:30, `scheduler.service.ts:320-362`; reparación por temporizador) o aceptarlo. Vuelve a «Precios por revisar» y lo resuelve el barrido como arriba; lo aceptado ahí queda. Recomendado, no requisito: publicar fuera de esas horas sin resolver casos.
**Consecuencia visible:** una pieza normal `listed` cuyo único precio venía de la hermana queda `PRICE_PENDING`: **no se vende** hasta tener cotización propia.
El precio publicado sana con la `daily` (≤ 24 h). Opcional, adelantarlo: «Catálogo y precios» → «Actualizar precios ahora» (`es.json:5252,5437`; `admin-jobs.controller.ts:385-395`). **Pedidos cobrados o apartados no se corrigen.**
## 5. Cuántas cartas (AUTO)
Una fila `pricing.sibling_reference.census` en «Bitácora de auditoría»: cartas, casos vigentes y **cerrados**, `accepted`, filas borradas, piezas normales `listed`, cuántas sin precio (cota superior: no mira precio a mano), cartas sin producto normal; **`deferredCases` y `deferredRows` (deben ser 0)**.
AUTO: despliegue, barrido y `daily`; proveedor caído ⇒ el siguiente; dudoso ⇒ no se escribe; sets nuevos salen del `kind`.
**Detalle legible:** `GET /admin/audit-log` manda `before`/`after` solo de `AUDIT_DETAIL_ACTIONS` (`settings.controller.ts:35-51,344`). Entran las cinco: `pricing.sibling_reference.census`, `pricing.review.sibling_closed`, `…sibling_accept_deleted`, `…sibling_deferred`, `pricing.sibling_hold` (conteos, ids, llaves, estados y precios de catálogo; sin datos personales). Solo súper-admin.
**Cómo se mira:** «Configuración» → «Bitácora de auditoría» → «Filtrar por acción» (coincidencia exacta, `:311`): `pricing.sibling_reference.census` → «Ver detalle» → «Después». Renglones, **por nombre** (sin rótulo): `deferredCases` y `deferredRows` = 0; corregido: `closedCards` (cartas), `closedCases` y `deletedAcceptRows`. Rótulos: deuda §ROTULOS-BITACORA (`frontend`, 2027-01-31).
## 6. Previo y deuda
S1–S7 y RH-1…10: medidos (dicho por `backend`). Deuda §SOLICITUD-CASO-ABIERTO (`backend`, 2027-01-31; previo): crear la solicitud de compra ignora casos abiertos aunque la cotización se apague.
## 7. Criterios (rojo primero)
RH-1 a RH-10: en `test/integration/sibling-reference*.e2e-spec.ts`.
- RH-11 Primer enlace (`onlyUnlinked`): carta sin `CardProduct`, 3 días de historia; la corrida trae base y hermana (`variant`, `promo`, `deck_exclusive`), mismo acabado, ×20 y ÷20, dos órdenes: 0 casos, la normal con SU cifra. Rojo: `4013cf55`.
- RH-12 Un rival acepta el caso sin confirmar, arranca el SQL, confirma: sin `sibling_closed`, no cuenta en `closedCases` y su fila se borra. Rojo: SQL de `4013cf55`.
- RH-13 Interbloqueo forzado (casos A<B; rival `deadlock_timeout` 10 s, SQL 2 s): sin error, 2/2 cerrados con asiento; 5/5 en batería y 30/30 una vez. Rojo: sin `EXCEPTION`.
- RH-14 Rival retiene B, sesión sin `lock_timeout`: sin error en ≥ 70 s, intacto, `_deferred` y censo. Otro error (`check_violation`): falla sin dejar nada. Rojo: abortar; sin `set_config`; atrapar `OTHERS`.
- RH-15 Súper-admin, asientos escritos por el SQL y el freno reales: el listado, sin filtro y filtrado, trae el `before`/`after` de las cinco; el censo, todas sus claves (los `0` se ven como `0`). `vault_operator` y cliente: 403; sin sesión: 401; ninguno recibe detalle. Rojo: `7e7852c2` (sin `before`/`after`; en pantalla «Sin detalle»).
**Pueden** cambiar: `ids-stamped-ingest`, `stamped-ingest-verdict.spec`, `auto-link-*.spec`, FS-12. Otra previa que caiga: PARA.
## 8. En compuerta
- `qa`: RH-1…15; RH-1, 3 y 6 por HTTP antes y después de migrar; censo. RH-15 también en pantalla: la cuenta del dueño sigue «Cómo se mira»; con otra cuenta (operador) no hay detalle.
- `seguridad-lead`: RH-11…14 con mutaciones; la migración contra el servidor viejo escribiendo (barrido, «Aceptar», «Conservar», caducidad, enlace; N=30); lector fuera de §2; asientos sin datos personales (todo lo que escriba esas cinco acciones); RH-15: nadie sin súper-admin recibe el detalle, y la lista gana solo esas cinco.
- `migrate deploy`: vacía, con contaminados, 2.ª vez y sin la carpeta (con `migrate status`; rc y salida; si no arrancaría, PARA).
- **L6-S4:** §1 quita su causa (por lectura; NO MEDIDO con L6). L6, tras unir: importar→barrer→`daily` en `on`, sin historia, hermana `sin_verificar` (`stamped`, `promo`, `deck_exclusive`), normal sana: 106000 en ficha, carrito, cobro y fila, 30/30 por clase, dos órdenes. Rojo: sin §1.
Reversa: revertir el código **sin borrar la carpeta**; lo cerrado y borrado está en la bitácora.
