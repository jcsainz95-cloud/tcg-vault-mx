# Encargo: `backend`, §PROVEEDORES-ANCLA §8 — «Aceptar» paga lo que se ve (PA-S4, PA-T1, PA-Q5)

Copia: `/home/user/tcg-vault-mx/.claude/worktrees/pantallas-precios` (rama `claude/pantallas-precios`, cabeza `6f4c162a` = el contrato nuevo). ⛔ La copia principal no es tuya: todo `git` con `git -C <copia>`. No haces `push`.
En esa copia hay un `frontend` vivo trabajando en `frontend/src/components/master-set/` que commitea encima: antes de CADA commit tuyo mira `git log -3` y `git status`; commitea solo tus rutas (`git commit -m "…" -- <rutas>`); nunca sus archivos.
Reglas duras: `/home/user/tcg-vault-mx/.claude/herramientas/_reglas_constructores.md` (léelas ENTERAS otra vez). Carpeta `/tmp/claude-0/s/336600705582/scratchpad/be-pp2` (con `TMPDIR` dentro); Postgres propio en `/var/tmp/be-pp2-pg` con `ulimit -v 3000000`; puertos SOLO 63500-63999.

## Contrato
`docs/API_CONTRACT_PROVEEDORES_ANCLA.md` §8 (líneas 93-100) y criterios 17 y 18; `docs/DECISIONES.md`, renglón «“Aceptar” paga lo que se ve». Léelos enteros. Regla de dinero que NO cambia: al aceptar se paga el precio vigente de la solicitud (preguntas 5 y 6 al dueño, rige el defecto).

## Qué pasa hoy (medido por seguridad y calidad sobre `71c5c9d0`)
La fila de «Ofertas» enseña el precio de la OFERTA y «Aceptar» paga el vigente de la SOLICITUD (`backend/src/modules/supply/supply-offer.service.ts:155-170`): se ve MX$103.00 y el acuerdo nace a MX$741.60, o a MX$5.00. Y hay «Aceptar» encendido que acaba en 422 por el tope.

## Paso 0 (antes de escribir código; con `fichero:línea`)
a) ¿Puede haber una oferta `open` sobre una solicitud cerrada, cubierta (`filled`) o vencida? ¿Qué hace «Cerrar solicitud» con sus ofertas abiertas? Hoy aceptar ahí contesta `409 INVALID_STATE` o `409 COVERED` dentro de la transacción (`supply-offer.service.ts:181-185`), que NO son motivos de precio: `acceptBlock` de §8 solo cubre `ABOVE_*` y `NO_*`. Mídelo con una prueba y dilo; ⛔ no inventes regla ni amplíes `acceptBlock`: si existe ese caso, vuelve al `arquitecto`.
b) Cuántas pruebas y dobles aceptan hoy sin el precio visto (por archivo): habrá que darles `expectedUnitCents`. Lista cada llamada o `expect` que cambies con `fichero:línea`, antes y después.
c) Que nada de lo nuevo llegue a las rutas de la TIENDA (`listForSupplier`, vistas de proveedor en `supply-views.ts`): prueba que lo fije.

## Qué construir (solo `backend/`; sin migración)
1. UNA función que decide precio a pagar y motivo de bloqueo, usada por aceptar y por la lista del panel (hoy la regla vive dentro de `adminRespond`). La lista sigue con UNA lectura de evidencia por petición, en lote (`quoteRows`).
2. `SupplyOfferAdmin` (solo panel, solo oferta `open`; si no, null): `payUnitCents`, `payTotalCents`, `acceptBlock`.
3. Aceptar exige `expectedUnitCents`: falta ⇒ 400; no es el vigente ⇒ `409 SUPPLY_PRICE_CHANGED` con 0 escrituras (ni oferta, ni solicitud, ni acuerdo, ni evento, ni bitácora: pruébalo contando filas). Código nuevo en `common/error-codes.ts`. Di en qué orden juzgas «precio cambió» y «bloqueada» y por qué.
4. Criterios 17 y 18 con su «Rojo» (prueba que falla sin tu cambio). Los criterios 1 a 16 siguen verdes.

## Pruebas y cierre
- Rojo primero. ⛔ `skip`/`only`; ⛔ `new RegExp(` armado con argumentos. Unitarias de `supply` y la integración `supply|pricing|buylist` (k/N), `tsc --noEmit` (con `NODE_OPTIONS=--max-old-space-size=4096`) y lint.
- Commits por etapas; tu sección de `docs/STATUS.md` en commit propio con `[skip ci]` SUSTITUYENDO líneas (el tablero está en 150 de 150: no añadas ninguna); tu último commit, de código y sin `[skip ci]`.
- Limpieza: procesos por PID, `be-pp2` y `/var/tmp/be-pp2-pg` borrados; comprobado con `ls`, `ps` y `lsof`.

## Informe (≤ 12 líneas)
LISTO / NO LISTO / PARÉ; Paso 0 a-c con `fichero:línea`; commits; forma exacta de los tres campos y del cuerpo de aceptar (para el `frontend`); criterios 17 y 18 con su rojo; pruebas cambiadas; k/N; POR RATIFICAR; NO MEDIDO; limpieza.
