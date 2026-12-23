# §PISO-DECKS — piso de venta para cartas de los decks publicados
> Decisión: HECHOS 2026-12-21 y 2026-12-22. Construido, **sin publicar**. Zona `pricing`: `qa` + `seguridad-lead`. `PROJECT.md` > contrato > código.

## 1. Regla
- Dial `decks_floor_cents` = **precio visible** (`P`, con IVA y comisión), entero en centavos. De fábrica **2300**; `0` = apagado.
- Aplica a una pieza si: `productType = raw` **y** su `cardId` está en la pertenencia (§2) **y** la decisión no es precio a mano (`isOwnerPriceDecision` falso). Entonces `P = max(P, F)`, por pieza.
- Si sube: `unitPriceCents = F`, `listPriceCents = listEquivalentCentsOf(F, diales)`, `fixedDisplayCents = F`, `priceBasis = 'floor'` (el mínimo del freno de costo conserva `'override'`, también si el piso lo sube a `F`: así la pieza liberada no queda retenida). Si `P ≥ F`, nada cambia.
- Es un paso **posterior** a curva, escalera y comisión. No toca la curva, `money.ts` de compra ni `L → P`. Al cambiar `pct` o `r`, sigue viéndose `F`; cambian `L`, neto e IVA (residual de `F`, como D-9).
- Una función pura `applyDecksFloor` (`pricing/decks-floor.ts`), idempotente, en estos sitios y ninguno más:
  1. al final de `SaleDecisionService.decideBody` (así `Pm` del freno de costo ya es el precio real);
  2. después de cada `applyCostFloor` / `applyCostFloorToSale`: `decide`, corrida de `ListingPrice`, `salesFor` (filas) y `chargeDecisionsFor` (filas).
- El paso 2 sobre filas hace que subir el piso o entrar a un deck rija al leer, sin esperar la corrida.
- `pending` y `held` no cambian: el piso no publica lo que no tiene precio, ni la premium retenida, ni lo frenado por costo.

## 2. Qué es «en decks» (automático, sin captura)
- Base: `matchedCardId` de las líneas `matched` de la `currentList` de todo deck `published` y no `pausedByOperator`.
- Entrenadores y energías especiales: además, toda carta del catálogo que pase `isNameEquivalent` (§DECKS-NOMBRE), solo si `decks_name_equiv_enabled`. **Misma función que arma la oferta de la página de deck.**
- Energía sin subtipo `Special` (incluye básicas): fuera, aunque case.
- **Pokémon: solo la impresión de la lista** (la unión de todos los decks). Otra impresión con el mismo nombre suele tener otro ataque o habilidad, y el nombre no basta para saberlo.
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
| §PRECIO-EVIDENCIA (fila congelada) | La fila no se reescribe; al leer igual aplica `F`. **Manda sobre la reversa:** escrita con piso, sigue en `F` aunque el dial baje o la carta salga, hasta descongelarse o tener precio a mano (no bajar sin acabado verificado). §9-4. |
| §PISO-COSTO | Gana el mayor: mercado, `F` o mínimo del SKU. `blocked`/`held` siguen ocultas. |

**Límite aceptado `ORDEN-L`:** el orden por precio y la más barata (`deckPulls`, «desde») comparan `L`, que con piso no descuenta comisión: una pieza hasta ~4 % sobre `F` (~MX$1) puede salir antes que una al piso. Se cobra el `P` mostrado; no vale rehacer el orden del catálogo.

## 4. Automático (regla AUTO)
- (a) Disparo, job `decks-floor-sync`: al arrancar, **cada hora** (toma cartas nuevas de sets importados), al terminar un refresco de decks aplicado y tras cualquier alta, edición, pausa o dial de decks en admin. Un solo ejecutor (candado advisory); idempotente.
- Guarda en `ConfigSetting`, clave interna `decks_floor_membership` (fuera de `SettingKey`): `{ cardIds (ordenados), deckCount, lastGoodAt }`.
- Sin cambios, `lastGoodAt` se reescribe solo si tiene ≥ 1 h (latido: mantiene vivo el fusible, que así se desfasa ≤ 2 h).
- Si el conjunto cambió: tras el commit, recálculo `dial_change` **acotado a las piezas de las cartas que entraron o salieron**. Lo que sale vuelve al precio general en esa corrida.
- (b) Fallos: se reintenta al siguiente tic; la corrida diaria de precios corrige cualquier fila vieja (también la que escribió una corrida cruzada con el sync).
- (c) **Fusible**: cálculo fallido o vacío (0 decks o 0 cartas) ⇒ rige la última pertenencia buena **28 días** desde `lastGoodAt` (4 refrescos semanales); vencidos, se vacía y `logger.error`. Un refresco que falla deja las listas anteriores publicadas, así que no mueve nada. Para quitar el piso a propósito: dial `0`.
- (d) Crece solo: deriva de decks y catálogo; ninguna lista a mano.
- Lectura de dial y pertenencia con caché de ≤ 60 s. Si la lectura falla: último valor en memoria; sin él, el error se propaga (nunca se precia sin piso en silencio).

## 5. Dial y panel
- `GET /admin/pricing/decks-floor` · `super_admin` → `{ floorCents, generalFloorShownCents, cardCount, deckCount, lastGoodAt }` (`lastGoodAt` `null` si nunca se calculó).
  `generalFloorShownCents` = `P` del piso general guardado (escalera + `saleDisplayCentsOf`), calculado en servidor.
- `PUT /admin/pricing/decks-floor` · `super_admin` · `{ floorCents }` → misma respuesta. Válido: `0` o múltiplo de 100 entre 100 y 20000; si no, `422 VALIDATION_ERROR` (`details.field:'floorCents'`). Mismo valor ⇒ sin escritura. Auditado `pricing.decks_floor.update` (antes y después).
- `PUT /admin/settings` con `decks_floor_cents` ⇒ `422`. La clave entra en `PRICE_AFFECTING_SETTING_KEYS` (cambiarla recalcula todo). Valor guardado inválido ⇒ 2300 y aviso en log.
- Bitácora además en `decks_meta.deck.curate` (`{ slug, published }`) y `decks_meta.deck.update` (cuerpo enviado), con actor: un deck puede subir precios.
- Pantalla: editor de la curva, junto a «Piso de venta», bloque propio con guardado y confirmación (el front no multiplica). Textos ES/EN ratificados como están en `messages/{es,en}.json`: `admin.m2.curve.decksFloor.*` y `…constants.floorShownInStore` (`PISO-TEXTO` parcial; la fecha del último cambio **queda fuera**).
- «Aplica a…» y «Aún no se ha calculado…» solo se muestran con piso guardado > 0 (apagado no aplica a ninguna).

## 6. Datos y despliegue
- **Sin migración** ni enum nuevo (dos claves en `ConfigSetting`; se reusa `dial_change`).
- Back y front en la misma publicación. El primer arranque calcula la pertenencia y reprecia solo: nada que pulsar.
- Reversa: dial `0` (las filas bajan con la corrida que dispara) o revertir la PR (bajan con la corrida completa diaria). En ambas, las congeladas con piso se quedan en `F` (§3).
- Medir tras publicar (catálogo y decks públicos): piezas de cartas de decks a menos de 2300 (esperado 0 salvo precio a mano, contado aparte); suma «desde» de los decks contra la de antes (HECHOS estima +28 % con datos del 2026-12-21); una carta fuera de decks sigue igual.

## 7. Criterios (`qa`)
- **PD-1** Carta de deck con curva bajo 2300: ficha, búsqueda, página de deck, listado de decks, cotización y sesión (con cuenta e invitado) dan 2300 exactos, con fila y sin fila.
- **PD-2** Con `P ≥ 2300`, sin cambio de monto, base ni mercado. Fuera de decks, igual que antes.
- **PD-3** Cambiar `iva_pct`, `iva_transfer_pct` o `stripe_fee_pct`: sigue 2300; `subtotal`, IVA y total del pedido cuadran al centavo.
- **PD-4** Pertenencia: deck no publicado o pausado no cuenta; equivalente de entrenador sí; con el dial de nombre apagado no; otra impresión de Pokémon no; energía básica no.
- **PD-5** Entra por refresco ⇒ sube sin intervención; sale ⇒ vuelve al precio general. Dos syncs con < 1 h: el segundo no escribe ni encola.
- **PD-6** Fusible: 0 decks o excepción conservan la pertenencia; a los 28 días y un instante se vacía.
- **PD-7** Precio a mano y override bajo 2300 se respetan; sellado y gradeada no cambian; buylist idéntica (antes/después).
- **PD-8** Freno de costo: mínimo mayor que `F` gana; mínimo menor da `F`; `blocked` sigue oculta; pieza liberada no cae a `held` por el piso.
- **PD-9** Dial: `0` apaga y las filas bajan solas; valores inválidos 422; `vault_operator` 403; bitácora con antes y después.
- **PD-10** El panel muestra los montos del servidor, con confirmación, en ES y EN.
- **PD-11** Con piso guardado 0 el panel no muestra «Aplica a…» ni «Aún no se ha calculado…».
- **PD-12** Fila congelada escrita con piso: con dial 0 sigue en `F` (exhibido = cobrado); descongelada, baja en la siguiente corrida.

## 8. Ataques (`seguridad-lead`)
- Cambiar el dial sin ser súper-admin, por `PUT /admin/settings` o escribiendo `decks_floor_membership`.
- Negativos, decimales, texto, `99`, `2350`, `20100`, desbordes, cuerpo vacío.
- Cualquier camino que exhiba o cobre precio automático bajo `F`: fila vieja, sin fila, fórmula vencida, versión española o de liga, `deckPulls`, `retryOfCheckoutToken`, reserva de bóveda.
- Carreras: sync ↔ corrida de precios ↔ cotización/sesión; dos instancias con caché distinta (≤ 60 s): comprobar qué se cobra si `P` cambia entre cotizar y pagar.
- `P → L → P` (no es identidad): ningún consumidor re-deriva `P` desde `L` en una pieza con piso.
- Inflar precios: que un deck creado o curado por `staff` no suba cartas sin quedar en bitácora.

## 9. Preguntas al dueño (se construye con el valor por defecto)
1. Si escribiste a mano un precio menor a MX$23 en una carta de deck, ¿se respeta? **Por defecto: sí.**
2. ¿Un código de descuento puede dejar esas cartas por debajo de MX$23? **Por defecto: sí.**
3. ¿Otras versiones del mismo Pokémon que no están en ningún deck llevan piso? **Por defecto: no.**
4. Si apagas o bajas el piso, unas pocas cartas cuyo acabado aún no está confirmado pueden seguir a MX$23 hasta que se confirme o les escribas un precio. ¿Está bien? **Por defecto: sí.**
