# API_CONTRACT_PRECIOS_AUTO.md — §PRECIOS-AUTO: el dueño no revisa precios; solo ve lo ambiguo o de alto valor (arquitecto 2026-12-17)
Anexo de `API_CONTRACT.md` (convenciones allí). Origen: idea del dueño 2026-12-17, literal: «ve todo lo de precios que tengo que checar es una locura necesitamos que quede los mas automatizado posible» (fila HECHOS pendiente del orquestador) + regla AUTO (HECHOS 2026-11-09). Módulos `pricing`/`inventory`/`catalog` = dinero ⇒ gates qa + seguridad-lead en todo lote que ESCRIBA precio o enlace. Dinero: centavos enteros MXN. No se tocan: `API_CONTRACT_AUTOENLACE.md` (§3, §8b, §12-14), `_AUTOENLACE_WOTC.md`, `_FRENO_PRECIO.md`, `_PPT_MEMORIA_TECHO.md`. Aquí solo se añade lo que sustituye la mano del dueño; PROJECT.md > este anexo > lo anterior.

## A. Inventario: todo lo que hoy pide trabajo manual de precios
| # | Pantalla | Motivo | Sale de | Volumen |
|---|---|---|---|---|
| A1 | Sets con enlaces/excepciones | «grupo de precios sin confirmar»: set ligado por nombre (`cardGroupVia≠confirmed`); lo nuevo espera (`API_CONTRACT_AUTOENLACE.md` §12-14) | `link-exceptions.service.ts:144` | Capturas 2026-12-17: Best of Game 3 en espera (6/9 sin ligar), Team Rocket Returns 217 (4/111), Nintendo Black Star 37 (4/40), Wizards Black Star ≥3 (3/53). AE-NOCHE1 (2026-11-29): 572 retenidas en 4 sets. Total de sets sin confirmar: **NO MEDIDO** |
| A2 | Mismos sets | «N de M sin ligar» residual (Error/★, 1st Edition, colisión) | AUTOENLACE_WOTC §15; PENDIENTES AE-SINPRODUCTO | 4/111 TRR, 6/9 BoG; total **NO MEDIDO** |
| A3 | Mismos sets | Promos «sigue su propia ruta» (BW/SM/DP Black Star): no piden nada, ocupan pantalla | `reason='promo_route'` (AUTOENLACE §2) | Ruido puro; cuántos **NO MEDIDO** |
| A4 | Cola de precio pendiente (Venta) | `no_market`: sin referencia; y desde PPT-22 también «sin enlace o dato vencido de PPT» (PENDIENTES PPT-COLA-MOTIVO) | `PendingPriceEntry.reason` (`schema.prisma:1603`) | Captura: 1 (Genesect-EX #11). PPT-22: 0 piezas publicadas (HECHOS 555) |
| A5 | Misma cola | `premium_at_floor`: rareza premium cuyo mercado cae al piso y no está en la lista del dial (hoy `Double Rare`, `Rare Holo EX`: `pricing-curve.ts:588`; HECHOS 2026-10-04) | `premiumFloorGuard` | Captura: 3 (Prime Catcher #119, Grand Tree #136, Max Rod #116) |
| A6 | «Precios por revisar» | `PriceReviewCase` open/kept: salto de precio sin consenso; ya libera solo a los 3 días estable (#199) | `price-review.service.ts` | **NO MEDIDO** (`counts.openInStock/openNoStock`, FRENO-12) |
| A7 | «Piezas antiguas por confirmar» | `finish-review` 1st Edition (excepción AUTO declarada, AUTOENLACE §8b) | `GET /admin/catalog/finish-review` | Esperado ≈ 0; **NO MEDIDO** |
| A8 | Sellado: precio final | Captura manual de sellado (HECHOS 2026-10-04 (b): solo sellado) | override sellado | Se queda manual por decisión del dueño |
| A9 | Correos | `price-hold-expire` (1 por liberación), `price-hold-stuck` (3 y 7 días), `ppt-release-digest`, `ppt-alarm:*` | FRENO; PPT-21/25/29 | Un correo por carta/tipo; total **NO MEDIDO** |

## B. Regla automática por tipo (y lo que sí se queda al dueño)
### B1. Autoconfirmar grupo (A1; parte de PENDIENTES AUTO-CONFIRMA-B3)
Nuevo modo `auto_confirm_mode ∈ {off, shadow, on}` (`ConfigSetting`, sin migración; nace `shadow`). El job `catalog-auto-link` (05:00 UTC, ya existe) evalúa cada set con `cardGroupVia≠confirmed` y, si TODAS las condiciones pasan, lo guarda con `cardGroupVia='auto_confirmed'` (String libre; sin migración), liga y precia en la misma corrida (cuerpo de §3 de AUTOENLACE: una transacción, auditoría `catalog.group_autoconfirm {setId, groupId, evidence}` con `actorUserId=null`). `auto_confirmed` se comporta como `confirmed` para publicar (la retención B3 §12 se levanta) pero, a diferencia de `confirmed`, el job lo REVALIDA cada semana y lo revierte si la evidencia ya no pasa (los 3 sitios que hoy leen `≠'confirmed'` —`link-exceptions.service.ts:144`, `card-link-repair.service.ts:480`, `card-product-resolver.service.ts:704`— deben tratar ambos valores; backend lista los demás).
**Condiciones (todas; una falla ⇒ no autoconfirma y va a bandeja con el motivo):**
- **G-1 Producto.** `productId` del redirect de pokemontcg.io de las cartas del set (tope de llamadas por corrida, reanuda mañana). Con ≥ 20 cartas: ≥ 90 % con `productId`, y el 100 % de las que lo tienen caen en UN grupo G de TCGCSV (medido 566/566 en sm1, ecard1, dp1, bw1). Sets de < 20 cartas (Best of Game: 9): 100 % de las cartas con `productId` ≥ 1 y todas en G; sin ningún `productId` ⇒ va al dueño.
- **G-2 Número + nombre.** ≥ 98 % de las cartas del set tienen en G un producto con el mismo número y nombre normalizado (100 % en sets < 20).
- **G-3 Fecha (desempate determinista).** `|releaseDate(set) − publishedOn(G)| ≤ 90 días`. Entre varios candidatos que pasen G-1/G-2 gana el de menor distancia SOLO si el segundo está a ≥ 180 días más lejos; si no, va al dueño con ambos. Caso Team Rocket Returns (set 2004-11; «EX Team Rocket Returns» 2004-11-01 pasa; «Team Rocket» 2000-04-24 queda a ≈ 4 años ⇒ nunca gana).
- **G-4 Sin competidor ni tamaño imposible.** Ningún otro grupo cubre ≥ 50 % de las cartas por `productId`; 0 dos cartas del set sobre el mismo producto (`collisions=0`); cartas del set ≤ 105 % de los productos sueltos de G.
- **G-5 Cordura de precios y acabados** (se corre sobre el precio provisional ANTES de escribir nada; es lo que habría frenado Best of Game):
  - C1 acabado: cada fila provisional (carta, acabado) exige acabado ∈ acabados que la carta ofrece (`Card.availableFinishes` / `CardProduct.finishes`). Fila con acabado imposible (p. ej. «Reverse Holofoil» en una carta que no lo tiene) se descarta y cuenta; ≥ 3 descartadas o ≥ 20 % de las filas ⇒ veto `finish_mismatch`.
  - C2 eco: se compara contra el eco de TCGplayer ya en BD (`pokemontcg_io`/`tcgdex`, mismo precio en 112/112 casos, PENDIENTES PRECIO-3) para la misma carta y acabado, ≤ 7 días. Fuera de ±25 % en ≥ 2 filas o ≥ 5 % ⇒ veto `price_mismatch`. (Cardmarket NO sirve de comparador: va de 0.14× a 4.69×.)
  - C3 alto valor: cualquier fila ≥ `auto_confirm_high_value_cents` (default 300 000 = MX$3,000) sin corroboración de C2 ⇒ veto `high_value`; el dueño ve la carta y el precio (Rocket's Mewtwo MX$47,813 sin eco ⇒ frena).
- **AUTO.** (a) cron 05:00 UTC existente + revalidación semanal; (b) falla de proveedor ⇒ el set se reevalúa mañana, sin estado nuevo; (c) dudoso ⇒ no confirma, lo nuevo sigue esperando (precio retenido = estado seguro), una fila en bandeja con candidato preseleccionado; (d) crece solo: todo sale de TCGCSV + pokemontcg.io, 0 tablas a mano.
- **Se queda para el dueño:** sets que fallan G-1…G-5 (empate, < 20 cartas sin `productId`, vetos C1-C3). Una acción por fila: «Confirmar {grupo}».
- **Marcha atrás:** `auto_confirm_mode=off` (no revierte lo hecho); revertir un set = la reversa existente `auto-link-admin.service.ts:94` (limpia grupo, claves a `PRICE_PENDING`, cuarentena 30 días).

### B2. Sin ligar residual (A2) y ruido de promos (A3)
Sin cambio de regla de ligado: el reintento diario, las etiquetas y WotC (§15) siguen. Solo cambia qué se muestra: un set con `reason='promo_route'|'tcgcsv_source'|'not_in_provider'` o sin piezas a la venta/en revisión NO sale en bandeja (solo cuenta en el resumen). Un set con residual y piezas publicadas o en inventario sale 1 fila («{n} cartas sin ligar con piezas a la venta») con la acción existente «Actualizar este set». Resto: cuarentena automática (sin precio, invisible).

### B3. `premium_at_floor` (A5)
HECHOS 2026-10-04: al piso MX$25 solo ex y Double Rare; «lo demás por defecto» = retenidas para revisión, lista parametrizable. Esa decisión NO se contradice. Propuesta (pide la respuesta E1; sin respuesta ⇒ default = no cambia nada): dial nuevo `premium_floor_corroborated ∈ {off, on}` (`ConfigSetting`, nace `off`). Con `on`, una carta premium retenida que NO está en la lista se publica sola al piso por el cuerpo normal (curva, piso de costo, IVA; trigger `daily`) cuando ≥ 2 familias independientes de mercado (`familyCount ≥ 2`, `robust-market.ts`) coinciden en que vale ≤ piso, 2 días UTC seguidos; con una sola familia o discrepancia, sigue retenida (la señal de «dato mal» del guardarraíl, `pricing-curve.ts:717`). Retenida sin corroborar: 0 filas individuales; entra a la bandeja como UNA fila agregada «{n} cartas de rareza alta valen casi nada», informativa. La COMPRA no cambia (candado PF-11: `BUY_PREMIUM_FLOOR_POLICY` none). AUTO: (a) barrido diario existente; (b) sin dato mañana se reintenta; (c) dudoso = retenida; (d) por rareza canónica y familias, sin lista de cartas.

### B4. `no_market` (A4)
Nada de esto exige al dueño: (1) reintento: el barrido diario ya cierra la entrada al volver una fuente fresca; (2) fuente alternativa: el árbitro ya toma las fuentes que votan; el respaldo PPT está dormido para suelta desde 2026-08-24 (HECHOS 552) y su vigencia es de 30 días (PPT-22) — no se reactiva; (3) memoria/techo (PPT Lotes 2-3) solo FRENA o LIBERA casos con candidato (PPT-12/13); NO publica un precio desde la historia sola (HECHOS 541 revocó el «primer precio directo»), así que una carta sin mercado sigue sin precio, y es lo correcto. Regla nueva (derivada, sin migración): entrada `no_market` < 30 días ⇒ solo cuenta en el resumen; ≥ 30 días y con pieza en inventario ⇒ 1 fila agregada informativa «{n} piezas llevan 30+ días sin mercado» (acción: ir a inventario; el dueño decide si la retira o la deja). Sin pieza ⇒ nunca aparece. Distinguir «sin mercado» de «sin enlace/PPT vencido» = `reasonCode String?` aditivo en `PendingPriceEntry` (migración aditiva; sustituye a la propuesta de enum, prohibida por §PRE), cierra PENDIENTES PPT-COLA-MOTIVO.

### B5. «Precios por revisar» y alarmas (A6, A7, A9)
- A6: la liberación a 3 días ya es automática. Bandeja: solo casos `open`/`kept` con `stockCount ≥ 1` y NO estables a los 7 días de cadena (1 fila por carta; acción: «Aceptar candidato»/«Conservar»/«Precio a mano», endpoints existentes de la cola). Sin inventario (`openNoStock`): nunca en bandeja, solo contador. No se cierra ningún caso por antigüedad (el freno volvería a abrirlo).
- A7: pasa a la bandeja tal cual (excepción AUTO ya declarada en AUTOENLACE §8b).
- A9: los correos por carta (`price-hold-expire`, `price-hold-stuck`, `ppt-release-digest`) se funden en el correo diario de C; se conservan inmediatas solo las alarmas de infraestructura (`ppt-alarm:*`, llave de proveedor 401/403, TCGCSV caído), 1 por tipo y día, con tope de reintentos (cierra PPT-S8).
- A8 sellado: sin cambio (decisión del dueño).

## C. Una sola bandeja y un solo correo
`GET /admin/pricing/tray` (super_admin, solo lectura local, 0 llamadas a proveedores; 403 otro rol). 200:
```
{ generatedAt:iso, since:iso,
  autoResolved:{ groupsAutoConfirmed:n, cardsLinked:n, cardsPriced:n, holdsReleased:n /*auto_expire+auto_history*/, premiumFloorPublished:n, pendingClosed:n },
  needsOwner:[{ kind:'group_confirm'|'high_value_veto'|'price_review_stuck'|'premium_floor_group'|'stale_no_market'|'finish_review'|'unlinked_on_sale',
    key:string, title:string, reasonCode:string, evidence:object, valueCents:int|null,
    action:{ label:string, method:'POST', path:string, body:object|null } | null /* null = informativa */ }],  // máx. 20, orden valueCents desc, luego antigüedad
  moreCount:n,
  quiet:{ promoRoute:n, notInProvider:n, noMarketWaiting:n, casesNoStock:n, setsFullyLinked:n } }
```
La acción de cada fila llama a un endpoint YA existente (`/admin/catalog/link-exceptions/:setId/confirm`, `/admin/catalog/link-repair`, acciones de `review-queue`, `finish-review`); este anexo no crea endpoints de escritura. `group_confirm` trae el candidato ganador preseleccionado y los demás en `evidence`. Una fila = una decisión = un botón; bandeja vacía ⇒ «Nada pendiente» + resumen de lo resuelto solo.**Correo diario único** `price-digest:<fecha UTC>` a las 18:00 UTC (12:00 CDMX; después de `ppt-history` 16:00 UTC): lo resuelto solo (`autoResolved`) + `needsOwner` con liga a la bandeja. Se envía solo si hay algo resuelto o pendiente; los lunes se envía siempre («todo en orden», para que el silencio no se confunda con avería). Reintento: marcador `price_digest_state` en `ConfigSetting`, cada hora hasta enviarse, máx. 6 intentos/día; la clave de idempotencia evita duplicados. Dial `price_digest_mode ∈ {on, off}`. AUTO: la bandeja y el correo se derivan del estado de las tablas existentes; no hay lista a mano.

## D. Lotes (orden: mayor ahorro por menor riesgo; cada uno se publica solo)
| Lote | Qué | Módulos / gates | Migración | Medición previa | Apagado |
|---|---|---|---|---|---|
| **PA-1 «Sombra y silencio»** | B1 en `shadow` (graba veredicto, 0 efecto); `GET /tray`; frontend oculta A3 y muestra la bandeja; B2 | `catalog`, `pricing` (lectura); gates qa + seguridad-lead (lectura de dinero) | No | Réplica sobre TODOS los sets: veredicto del modo `shadow` vs. lo que el dueño ya confirmó (`cardGroupVia='confirmed'`) | `auto_confirm_mode=off`; la bandeja es solo lectura |
| **PA-2 «Autoconfirmar ON»** | `shadow→on`; revalidación semanal | `catalog`, `pricing`, `inventory`; qa + seguridad-lead | No | Criterios PA-2a…e | `auto_confirm_mode=off` + reversa por set (`auto-link-admin.service.ts:94`) |
| **PA-3 «Un correo»** | `price-digest`, fusión de correos A9, tope de reintentos (PPT-S8) | `pricing`(correos), `notifications`; qa + seguridad-lead | No | 7 días de correos actuales contados por tipo (k/N) | `price_digest_mode=off` (vuelven los correos viejos) |
| **PA-4 «Premium corroborado»** | B3 (solo si E1 = sí) | `pricing`; qa + seguridad-lead | No | Sombra: cuántas retenidas pasarían (k/N) y su precio vs. eco | `premium_floor_corroborated=off` |
| **PA-5 «Motivo claro y viejos»** | `reasonCode` (PPT-COLA-MOTIVO), fila `stale_no_market`, `unlinked_on_sale`, `price_review_stuck` en bandeja | `pricing`, `inventory`; qa + seguridad-lead | Sí, aditiva (`PendingPriceEntry.reasonCode String?`) | Conteo por motivo en producción (k/N) | Columna nullable ⇒ sin `DROP`; la bandeja ignora el campo |

Convivencia: PA-1…PA-3 no dependen de PPT. PA-5 puede ir en la misma publicación que PPT Lote 1b/2 pero con migración propia (la del Lote 2 es solo `CREATE TABLE`, PPT-6). Las liberaciones del Lote 3 de PPT (`auto_history`) y de FRENO (`auto_expire`) solo se CUENTAN en `autoResolved`; no se tocan sus reglas.

**Criterios de aceptación (verificables; prueba roja primero; mutación = rojo)**
- **PA-1a** Replay sobre todos los sets con `cardGroupVia='confirmed'`: el grupo elegido por la regla = el del dueño en `k/N`; criterio para pasar a PA-2: k = N y 0 sets con vetos C1-C3 que el dueño había confirmado sin duda (los que difieran los lista backend). Evidencia a `docs/STATUS.md`.
- **PA-1b** Negativos sintéticos (todos deben dar «no autoconfirma»): Team Rocket Returns contra «Team Rocket» (G-3); set de 9 cartas sin `productId`; set con 1 fila «Reverse Holofoil» en carta sin ese acabado ×3 (C1); fila ≥ MX$3,000 sin eco (C3); dos grupos con 100 % de nombres y fechas a ≤ 90 días (empate). Mutación: quitar G-3 o C3 ⇒ rojo.
- **PA-1c** `shadow` ⇒ 0 escrituras en `CardSet`, `PriceReference`, `PendingPriceEntry`; bandeja con 100 filas sembradas devuelve ≤ 20 + `moreCount`; 0 llamadas a proveedores (contador).
- **PA-2a** Corrida ×10 el mismo día ⇒ 1 `catalog.group_autoconfirm` por set e idempotente; `confirm` manual del dueño siempre gana (`confirmed` nunca lo pisa el job).
- **PA-2b** Tras autoconfirmar un set de prueba: sus filas precian en la misma corrida; con C1-C3 fallando 0 precios publicados y 0 llegan a buylist.
- **PA-2c** Revalidación con evidencia degradada ⇒ revierte y retiene (claves a `PRICE_PENDING`); ×10 ⇒ 1 reversa.
- **PA-2d** Primeras 3 corridas nocturnas: backend reporta `autoConfirmados`/`vetados`/`al dueño` como `k/N` y 0 precios nuevos ≥ MX$3,000 sin eco.
- **PA-3a** 100 cartas liberadas el mismo día ⇒ 1 correo; sin nada resuelto ni pendiente ⇒ 0 correos (salvo lunes); fallo de envío ⇒ reintenta ≤ 6 y no duplica.
- **PA-4a** Dial `off` ⇒ idéntico a hoy; `on` + 1 sola familia o discrepancia ⇒ sigue retenida; compra nunca cambia (candado PF-11).
- **PA-5a** Migración solo `ADD COLUMN`, aplica en esquema vacío y en clon; `reasonCode` por motivo exacto.

## E. Preguntas de negocio al dueño (máx. 3; lo ya decidido no se repite)
1. **Cartas de rareza alta que valen casi nada** (Prime Catcher, Grand Tree, Max Rod…): ¿las publico solas a MX$25, como ya haces con ex y Double Rare, solo cuando dos mercados distintos coinciden en que valen eso? Recomiendo que sí; si no contestas, todo sigue como hoy (retenidas, y solo cuentan en el resumen).
2. **Cartas de mucho valor recién ligadas:** ¿desde qué precio quieres ver una carta tú antes de que se venda si solo una fuente la respalda? Recomiendo MX$3,000; si no contestas uso MX$3,000.
3. **Un correo al día:** ¿te basta un solo correo a las 12:00 hora CDMX con lo que se arregló solo y lo poco que te toca (y los lunes uno aunque no haya nada), en vez de un correo por carta? Recomiendo que sí; si no contestas se hace así.
