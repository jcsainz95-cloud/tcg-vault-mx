# §PISO-DECKS — piso de venta para cartas de los decks publicados
> Decisión: HECHOS 2026-12-21, 2026-12-22 y 2026-12-28 (piso de fábrica MX$20). Construido (salvo PD-16 y la fábrica 2000), **sin publicar**. Zona `pricing`: `qa` + `seguridad-lead`. `PROJECT.md` > contrato > código.

## 1. Regla
- Dial `decks_floor_cents` = **precio visible** (`P`, con IVA y comisión), entero en centavos. De fábrica **2000**; `0` = apagado.
- Aplica a una pieza si: `productType = raw` **y** su `cardId` está en la pertenencia (§2) **y** la decisión no es precio a mano (`isOwnerPriceDecision` falso). Entonces `P = max(P, F)`, por pieza.
- Si sube: `unitPriceCents = F`, `listPriceCents = listEquivalentCentsOf(F, diales)`, `fixedDisplayCents = F`, `priceBasis = 'floor'` (el mínimo del freno de costo conserva `'override'`, también si el piso lo sube a `F`: así la pieza liberada no queda retenida). Si `P ≥ F`, nada cambia.
- Es un paso **posterior** a curva, escalera y comisión. No toca la curva, `money.ts` de compra ni `L → P`. Al cambiar `pct` o `r`, sigue viéndose `F`; cambian `L`, neto e IVA (residual de `F`, como D-9).
- Una función pura `applyDecksFloor` (`pricing/decks-floor.ts`), idempotente, en estos sitios y ninguno más:
  1. al final de `SaleDecisionService.decideBody` (así `Pm` del freno de costo ya es el precio real);
  2. después de cada `applyCostFloor` / `applyCostFloorToSale`: `decide`, corrida de `ListingPrice`, `salesFor` (filas) y `chargeDecisionsFor` (filas).
- `pending` y `held` no cambian: el piso no publica lo que no tiene precio, ni la premium retenida, ni lo frenado por costo.

## 2. Qué es «en decks» (automático, sin captura)
- Base: `matchedCardId` de las líneas `matched` de la `currentList` de todo deck `published` y no `pausedByOperator`.
- Entrenadores y energías especiales: además, toda carta del catálogo que pase `isNameEquivalent` (§DECKS-NOMBRE), solo si `decks_name_equiv_enabled`. **Misma función que arma la oferta de la página de deck.**
- Energía sin subtipo `Special` (incluye básicas): fuera, aunque case.
- **Pokémon: solo la impresión de la lista** (la unión de todos los decks).
- Del `cardId` incluido entran todos sus acabados, condiciones, idiomas y sellos.

## 3. Alcance
| Caso | Qué pasa |
|---|---|
| Buylist, cotizador, bounties, precios de compra | Sin cambio. |
| LP/MP u otra condición, acabados, español, de liga | Mismo `F` (plano, sin descuento por condición). |
| Gradeadas, sellado, accesorios, energías básicas y su paquete | Fuera. |
| Precio a mano (por pieza, override de variante), bounty | **Manda el del dueño**, aunque quede bajo `F` (igual que el piso general hoy). §9-1. |
| Códigos de descuento (§DSC) | Sin cambio: se calculan sobre `P` ya con piso y pueden dejar el neto por pieza bajo `F`. §9-2. |
| `deckPulls`, «desde» y suma de páginas de deck, ficha, búsqueda, filtros y orden por precio, carrito, lista de deseos, binder «comprable» | Salen de `salesFor` / `decide`: llevan el piso. |
| Carritos guardados | Sin precio congelado: toman el vigente al cotizar. |
| Pedidos ya creados, reembolsos, reposiciones | Intactos (`OrderItem` congelado). |
| Entre cotizar y pagar | La sesión cobra el precio vigente, sin compararlo con la cotización. Reusar un pedido pendiente propio (cuenta e invitado) cobra su precio congelado aunque sea `< F`: **esperado**. Tarjeta: 60 min que cada reintento renueva, sin tope; SPEI: hasta `paymentExpiresAt` (72 h). |
| Freno de precio / «Precios por revisar» | Primero la retención decide la referencia; el piso actúa sobre el resultado. |
| §PRECIO-EVIDENCIA (fila congelada) | La corrida la recalcula sin leer la referencia (§EVIDENCIA-L3 R2): conserva precio base y `fixedDisplayCents`, cambia `computedAt` y no cuenta como saltada; al leer igual aplica `F`. **Manda sobre la reversa:** escrita con piso, sigue en `F` aunque el dial baje o la carta salga, hasta descongelarse o tener precio a mano (no bajar sin acabado verificado). §9-4. |
| §PISO-COSTO | Gana el mayor: mercado, `F` o mínimo del SKU. `blocked`/`held` siguen ocultas. |

**Límite aceptado `ORDEN-L`:** el orden por precio y la más barata (`deckPulls`, «desde») comparan `L`, que con piso no descuenta comisión: antes de una pieza al piso (MX$20) puede salir una de MX$21 (+5 %), con `L` menor o empatada en `L` = 1724. Se cobra el `P` mostrado.

## 4. Automático (regla AUTO)
- (a) Disparo, job `decks-floor-sync`: al arrancar, **cada hora** (toma cartas nuevas de sets importados), al terminar un refresco de decks aplicado y tras cualquier alta, edición, pausa o dial (también el del piso) en admin. Un solo ejecutor (candado advisory); idempotente.
- Guarda en `ConfigSetting`, clave interna `decks_floor_membership` (fuera de `SettingKey`): `{ cardIds (ordenados), deckCount, lastGoodAt }`.
- Sin cambios, `lastGoodAt` se reescribe solo si tiene ≥ 1 h (latido del fusible).
- Si el conjunto cambió: tras el commit, recálculo `dial_change` **acotado a las piezas de las cartas que entraron o salieron**. Lo que sale vuelve al precio general en esa corrida.
- (b) Fallos: se reintenta al siguiente tic; la corrida diaria de precios corrige cualquier fila vieja.
- (c) **Fusible**: cálculo con excepción ⇒ rige la última pertenencia buena **28 días** desde `lastGoodAt`; vencidos, se vacía y `logger.error`. Para quitar el piso: dial `0`.
- **Desplome [NUEVO, PD-S1]** (dial > 0). `R` = ancla, `C` = cálculo. Si `|C∩R| < 70 % de |R|` (incluye `C` vacío) se **retiene**: se escribe `guardada ∪ C` (nada sale; lo nuevo entra).
  - Ancla: `R := C` solo si tiene ≥ 28 días y `|C∩R| ≥ 80 %`. Sin ancla: la guardada.
  - `C` se aplica solo tras **14 días** seguidos retenido con `|C| ≥ 70 % de |R|` (rotación: reemplaza). Si encoge (pausas, fuente rota), nunca solo.
  - Aceptan al instante (`R := C`): guardar el dial en `0` (luego se repone) o cambiar `decks_name_equiv_enabled`. Volver a ≥ 70 % cierra la retención. Igual para fuente y panel; pausar y editar responden como siempre.
  - Aviso: correo al dueño (`ownerRecipients` + `MAIL_PORT`, como `CatalogStaleAlertService`) al retener, cada 7 días y al aplicarse: cartas que saldrían, desde cuándo, si entra solo y cómo confirmar. Si falla, va en el siguiente tic. Sin pantalla nueva.
  - Tope: **un** correo de retención o recordatorio cada 24 h (`lastHeldMailAt`, sobrevive al cierre); si al vencer sigue retenida sin aviso, sale. El «aplicado» pendiente no se pierde con otra retención.
  - Límite aceptado (PD-S7): lo que no está en el ancla puede salir sin retención ni correo.
  - En la misma clave: `ref:{cardIds,at}` y `hold:{since,readySince,mailedAt}`.
- (d) Crece solo: deriva de decks y catálogo; ninguna lista a mano.
- Lectura de dial y pertenencia con caché de ≤ 60 s. Si la lectura falla: último valor en memoria; sin él, el error se propaga (nunca se precia sin piso en silencio).

## 5. Dial y panel
- `GET /admin/pricing/decks-floor` · `super_admin` → `{ floorCents, generalFloorShownCents, cardCount, deckCount, lastGoodAt }` (`lastGoodAt` `null` si nunca se calculó).
  `generalFloorShownCents` = `P` del piso general guardado (escalera + `saleDisplayCentsOf`), calculado en servidor.
- `PUT /admin/pricing/decks-floor` · `super_admin` · `{ floorCents }` → misma respuesta. Válido: `0` o múltiplo de 100 entre 100 y 20000; si no, `422 VALIDATION_ERROR` (`details.field:'floorCents'`). Mismo valor ⇒ sin escritura. Auditado `pricing.decks_floor.update` (antes y después).
- `PUT /admin/settings` con `decks_floor_cents` ⇒ `422`. La clave entra en `PRICE_AFFECTING_SETTING_KEYS` (cambiarla recalcula todo). Valor guardado inválido ⇒ 2000 y aviso en log.
- Bitácora además en `decks_meta.deck.curate` (`{ slug, published }`) y `decks_meta.deck.update` (cuerpo enviado), con actor: un deck puede subir precios.
- Pantalla: editor de la curva, junto a «Piso de venta», bloque propio con guardado y confirmación (el front no multiplica). Textos ES/EN ratificados como están en `messages/{es,en}.json`: `admin.m2.curve.decksFloor.*` y `…constants.floorShownInStore`.
- «Aplica a…» y «Aún no se ha calculado…» solo se muestran con piso guardado > 0 (apagado no aplica a ninguna).

## 6. Datos y despliegue
- **Sin migración** ni enum nuevo (dos claves en `ConfigSetting`; se reusa `dial_change`).
- Back y front en la misma publicación. El primer arranque calcula la pertenencia y reprecia solo: nada que pulsar.
- Reversa: dial `0` (las filas bajan con la corrida que dispara) o revertir la PR (bajan con la corrida completa diaria). En ambas, las congeladas con piso se quedan en `F` (§3).
- Medir tras publicar (catálogo y decks públicos): piezas de cartas de decks a menos de 2000 (esperado 0 salvo precio a mano, contado aparte); suma «desde» de los decks contra la de antes; una carta fuera de decks sigue igual.

## 7. Criterios (`qa`)
- **PD-1** Carta de deck con curva bajo 2000: ficha, búsqueda, página de deck, listado de decks, cotización y sesión (con cuenta e invitado) dan 2000 exactos, con fila y sin fila.
- **PD-2** Con `P ≥ 2000`, sin cambio de monto, base ni mercado. Fuera de decks, igual que antes.
- **PD-3** Cambiar `iva_pct`, `iva_transfer_pct` o `stripe_fee_pct`: sigue 2000; `subtotal`, IVA y total del pedido cuadran al centavo.
- **PD-4** Pertenencia: deck no publicado o pausado no cuenta; equivalente de entrenador sí; con el dial de nombre apagado no; otra impresión de Pokémon no; energía básica no.
- **PD-5** Entra por refresco ⇒ sube sin intervención; sale ⇒ vuelve al precio general. Dos syncs con < 1 h: el segundo no escribe ni encola.
- **PD-6** Fusible: una excepción conserva la pertenencia; a los 28 días y un instante se vacía.
- **PD-7** Precio a mano y override bajo 2000 se respetan; sellado y gradeada no cambian; buylist idéntica (antes/después).
- **PD-8** Freno de costo: mínimo mayor que `F` gana; mínimo menor da `F`; `blocked` sigue oculta; pieza liberada no cae a `held` por el piso.
- **PD-9** Dial: `0` apaga y las filas bajan solas; valores inválidos 422; `vault_operator` 403; bitácora con antes y después.
- **PD-10** El panel muestra los montos del servidor, con confirmación, en ES y EN.
- **PD-11** Con piso guardado 0 el panel no muestra «Aplica a…» ni «Aún no se ha calculado…».
- **PD-12** Fila congelada escrita con piso: con dial 0 sigue en `F` (exhibido = cobrado); descongelada, baja en la siguiente corrida.
- **PD-13** e2e «una pertenencia que se desploma se conserva y alerta»: ancla de 100; quedan 1 o 0 (panel o fuente) ⇒ las 100 siguen en 2000 y hay un correo, también a los 29 días. Quedan 70 ⇒ se aplica; 69 ⇒ retiene.
- **PD-14** Recortes en pasos chicos retienen al bajar de 70 del ancla, no de la anterior.
- **PD-15** Rotación (≥ 70 cartas, < 70 comunes): a los 14 días salen las viejas, con correo; antes, todas en 2000. Dial `0` la aplica ya.
- **PD-16** e2e «N ciclos retener/cerrar ⇒ 1 correo al día»; a las 24 h, retenida sin aviso ⇒ otro. Un «aplicado» sin enviar llega aunque haya otra retención.

## 8. Ataques (`seguridad-lead`)
- Cambiar el dial sin ser súper-admin, por `PUT /admin/settings` o escribiendo `decks_floor_membership`.
- Negativos, decimales, texto, `99`, `2350`, `20100`, desbordes, cuerpo vacío.
- Cualquier camino que exhiba o cobre precio automático bajo `F`: fila vieja, sin fila, fórmula vencida, versión española o de liga, `deckPulls`, `retryOfCheckoutToken`, reserva de bóveda.
- Carreras: sync ↔ corrida de precios ↔ cotización/sesión; dos instancias con caché distinta (≤ 60 s): comprobar qué se cobra si `P` cambia entre cotizar y pagar.
- `P → L → P` (no es identidad): ningún consumidor re-deriva `P` desde `L` en una pieza con piso.
- Inflar precios: que un deck creado o curado por `staff` no suba cartas sin quedar en bitácora.
- Desplome: por pasos, con relleno que iguale el tamaño, moviendo el ancla o aceptando sin `super_admin`.

## 9. Preguntas al dueño (se construye con el valor por defecto)
1. Si escribiste a mano un precio menor a MX$20 en una carta de deck, ¿se respeta? **Por defecto: sí.**
2. ¿Un código de descuento puede dejar esas cartas por debajo de MX$20? **Por defecto: sí.**
3. ¿Otras versiones del mismo Pokémon que no están en ningún deck llevan piso? **Por defecto: no.**
4. Si apagas o bajas el piso, unas pocas cartas cuyo acabado aún no está confirmado pueden seguir a MX$20 hasta que se confirme o les escribas un precio. ¿Está bien? **Por defecto: sí.**
5. Si de golpe salen más de 3 de cada 10 cartas de deck, siguen a MX$20 y te escribo. Si otras las reemplazan, el cambio entra solo en 14 días; si solo desaparecen, esperan a que apagues y enciendas el piso. ¿Está bien? **Por defecto: sí.**
