# Encargo: `arquitecto`, §CARDSHOW-BOLETOS — ratificar el candado de reembolsos (C-REF-1)

Copia: `/home/user/tcg-vault-mx/.claude/worktrees/cardshow-boletos` (rama `claude/cardshow-boletos`). No escribas en la copia principal. Escribes SOLO `docs/API_CONTRACT_CARDSHOW_BOLETOS.md` y `docs/DECISIONES.md` de esa copia; yo mido y commiteo. En esa copia trabajan ahora mismo un `backend` y un `frontend`: no toques nada más.

## Qué pasa (medido por mí)
- El `backend` construyó el cobro (E2b-1; su código ya está en el árbol de la copia). Dejó ROJA A PROPÓSITO `backend/test/refunds.candados.spec.ts:119-125`: el censo exige que `refunds.create` viva solo en `modules/payments/stripe.service.ts` (2 sitios: `createRefund`, con UN llamador `executeRefund`; y `createBalanceReturn`, con UN llamador). El Card Show añade un tercero: `backend/src/modules/card-show/eventos/card-show-payments.service.ts:93` (`refundRemaining`: devuelve lo que quede de un PaymentIntent, sin monto, con llave de idempotencia `re-cs-<orderId>` y `metadata {kind, orderId, source:'auto'}`). Lo llaman dos sitios: `card-show-settlement.service.ts` (`autoRefund`, pago que no se honra) y `card-show-stripe-events.service.ts` (`refundWithoutOrder`, cobro `card_show` sin compra; ahí la llave puede llevar además el id del cobro).
- La cabecera del candado (`:26-27`) dice: «Si un candado se cae por un sitio NUEVO, la decisión es del arquitecto (regla 9): ⛔ no se arregla añadiendo el sitio a la lista sin que el contrato lo nombre.» Por eso llega a ti y no lo arregla nadie más.
- El anexo ya pide esos reembolsos (§6, líneas 67 y 68), pero no dice POR DÓNDE salen a Stripe ni qué debe afirmar el candado.

## Qué decides (no te dicto la solución)
1. Por dónde salen a Stripe los reembolsos del Card Show y qué debe afirmar el candado después, de modo que siga valiendo lo que el candado garantiza hoy (nadie crea un reembolso en Stripe sin que el contrato lo nombre y sin que una prueba lo cuente), para la tienda Y para el Card Show.
2. Que tu decisión aguante lo que viene en este mismo anexo: los reembolsos por cancelación de evento y de fin de año (`source` `cancel` y `yearend`, con monto; «reembolsos por cancelación con reintento exponencial», línea 69). ¿Saldrán por el mismo sitio? Dilo, para que el candado no vuelva a caerse en esa etapa.
3. Qué impide DOS reembolsos del mismo dinero en el Card Show. En la tienda lo impide el libro `PaymentRefund` con su reclamo y la desigualdad SEC-SHIP-M2 del mismo candado; aquí hoy es «listar antes en Stripe» más la llave. Escribe la regla y su criterio con rojo.

Pesa esto: `payments/` es módulo de dinero y la línea 66 dice que `payments/` «solo gana un desvío». Si tu decisión obliga a tocar `payments/stripe.service.ts`, dilo explícito y di por qué vale la pena; si no lo toca, di qué impide que el Card Show quede fuera de los candados de la tienda.

## Dónde lo escribes
- En el anexo: sin mover de sitio NINGUNA de sus 163 líneas (los encargos en curso las citan por número): edita EN SU LÍNEA lo que haga falta de §6 y añade lo nuevo AL FINAL (criterios desde CSB-51, cada uno con su «Rojo:»). Tope nuevo del anexo: 167 líneas y 35,000 B (hoy 163 y 34,192).
- El porqué, en `docs/DECISIONES.md`: un renglón corto, con el estilo de los «6 ·» que ya escribiste.
- No toques `PROJECT.md` ni `docs/API_CONTRACT.md` (están al tope).

## Informe (≤ 10 líneas)
Qué decidiste; `fichero:línea` de cada cosa escrita; qué debe cambiar el `backend` (en palabras, no en código) en `backend/src` y en `backend/test/refunds.candados.spec.ts`; si `payments/` cambia o no; y lo que NO pudiste comprobar por lectura.
