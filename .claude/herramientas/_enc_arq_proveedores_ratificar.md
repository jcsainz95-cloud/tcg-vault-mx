# Encargo: `arquitecto`, §PROVEEDORES-ANCLA §8 — ratificar lo que dejó el `backend` (corto)

Copia: `/home/user/tcg-vault-mx/.claude/worktrees/pantallas-precios` (rama `claude/pantallas-precios`). ⛔ No escribas en la copia principal. En esa copia trabaja ahora un `frontend` (solo en `frontend/`): tú solo tocas `docs/DECISIONES.md` y, si de verdad hace falta, `docs/API_CONTRACT_PROVEEDORES_ANCLA.md`.
Lee: el anexo ENTERO (100 líneas; §8 en 93-100) y, en `docs/DECISIONES.md`, SOLO con `Grep`, el renglón ««Aceptar» paga lo que se ve» (línea ≈1438). ⛔ No abras entero `docs/DECISIONES.md` (≈470 KB).
Código ya construido (commit `3cbcff15`, leído por el orquestador): `backend/src/modules/supply/supply-pricing.service.ts` (`acceptTerms`, líneas ≈69-105), `supply-offer.service.ts` (aceptar, ≈150-200), `supply-views.ts` (`offerAdminView`, ≈90-120), `supply-request.service.ts` (≈105-128); pruebas en `backend/test/integration/supply-ancla.e2e-spec.ts` (≈356-490).

## Tres puntos POR RATIFICAR (di sí o no a cada uno; si es no, qué cambia)
1. Con bloqueo `ABOVE_*`, `payUnitCents` y `payTotalCents` traen el precio vigente de la solicitud (la pantalla lo usa para `{price}` de `offers.requestAboveCap`); con `NO_*` vienen nulos.
2. Orden al aceptar: primero el bloqueo (`422`, el mismo código que `acceptBlock`, con cualquier precio confirmado) y después `409 SUPPLY_PRICE_CHANGED`.
3. El anexo dice «Tras 409 recarga». El `backend` propone que la pantalla recargue también tras un `422` de bloqueo (la fila que se veía ya estaba vieja).

## Un caso que tu diseño dejó como NO COMPROBADO y ya está MEDIDO
Sí puede quedar una oferta `open` sobre una solicitud que ya no admite acuerdos: (a) cubierta al aceptar otra oferta o al bajar la cantidad (`supply-request.service.ts:113`: pasar a `filled` no vence las ofertas; «Cerrar solicitud» sí, `:120-124`); (b) vencida antes de que corra el job. La lista la entrega con `payUnitCents` y `acceptBlock: null`, así que la pantalla enseñará «Aceptar por {total}» encendido; al tocarlo, `409 COVERED` («Esta solicitud ya se cubrió con otras ofertas.») o `409 INVALID_STATE` («Esto ya cambió de estado; actualiza la pantalla.»), sin escrituras (pruebas «Paso 0», `supply-ancla.e2e-spec.ts` ≈:377-400). Las ofertas vencen solas a las 72 h. Es anterior a este lote y no mueve dinero.
Decide TÚ, con su porqué: ¿entra en §8 (y entonces qué cambia en servidor y pantalla, con criterio y «rojo») o queda como límite conocido con fila propia? Ten presente: el lote está en construcción (el `frontend` de §8 ya trabaja contra el contrato actual) y cada cambio de contrato ahora es otra vuelta de servidor, pantalla y compuertas. No hay palabras del dueño sobre este caso; no se le pregunta salvo que cambie cuánto paga.

## Reglas
- Topes del anexo (los fija el orquestador): 102 líneas y 15,800 bytes. Hoy 100 / 15,414. Si no cabe, dilo; no quites reglas vigentes para hacer hueco.
- Si decides textos de pantalla, los LITERALES es/en van en un documento tuyo (anexo o `docs/DECISIONES.md`), no solo en tu informe.
- No copies nombres ni correos de nadie. No uses citas del dueño que no estén en `HECHOS.md` (`/home/user/tcg-vault-mx/HECHOS.md`, solo `Grep`).

## Informe (≤ 10 líneas)
1, 2 y 3: sí o no; el caso: qué decidiste y por qué; archivos y líneas tocados; qué le toca a `backend` y a `frontend` (o «nada»); NO COMPROBADO.
