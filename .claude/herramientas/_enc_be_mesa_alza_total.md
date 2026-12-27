# Encargo: `backend`, §MESA-ALZA-TOTAL — tras un alza, el total de la solicitud vuelve a pasar por la INE y por el tope por solicitud (turno 10; módulo de dinero `buylist`)

Rol `backend`. Copia `/home/user/tcg-vault-mx/.claude/worktrees/mesa-alza-total`, rama `claude/mesa-alza-total`, cabeza `e133211ca2799012ec9dd5539c73ece516542009` (= el servidor de §MESA-ALZA ya revisado, `00ae0eae`, más el contrato de este lote; `backend/src` es idéntico al de `00ae0eae`). ⛔ No escribas en `/home/user/tcg-vault-mx` (copia principal) ni en otras copias. Reglas duras: `/home/user/tcg-vault-mx/.claude/herramientas/_reglas_constructores.md` (26 líneas, léelas ENTERAS).
Tu carpeta: `/tmp/claude-0/s/336600705582/scratchpad/be-total` (con su `tmp` como `TMPDIR`). Datos de Postgres: `/var/tmp/be-total-pg`. Puertos: SOLO 62000-62499. Hay otros agentes pesados en la máquina: corre SOLO las suites de este encargo, nunca la integración completa.

## Contrato (del arquitecto; no lo edites)
`docs/API_CONTRACT_MESA_ALZA_TOTAL.md` (106 líneas: léelo ENTERO) sobre `docs/API_CONTRACT_MESA_ALZA.md` (el alza, «MA»; lee sus reglas 2, 5, 6 y 10). Qué arregla, en llano: hoy la INE y el tope por solicitud solo se miran al cotizar y al ofertar; si en la mesa una carta se aprueba por más de lo pactado, el total puede pasar el umbral de INE o el tope sin que nadie lo revise (dicho por `seguridad-lead`, 2 de 2: el súper-admin paga 320000 sin INE o sobre el tope por solicitud). Sin migración. Tú construyes los criterios 1 a 12; los 13 y 14 son de `frontend` y van después.

## Paso 0: MIDE antes de construir (S1 a S5 del contrato; si uno NO sale como dice, PARA e informa sin construir)
Además:
- (a) Las líneas del contrato son de `04798db6`: da las de hoy por nombre. Dónde vive cada cosa: `assertRaise`, `raisedGrossCents`, `readRaisePhoto`, `assertReceiveWithinCap`, `assertApprovedPriceWithinCap`, `adminOffer` y `adminOfferAuthorize` en `backend/src/modules/buylist/buylist.service.ts`; la campana en `backend/src/modules/users/pendings.service.ts`; el barrido y `retryPersonaMails` en `backend/src/jobs/buylist-sweep.service.ts`; la retención en `backend/src/jobs/ine-retention.service.ts`.
- (b) S4: lista con `fichero:línea` de las pruebas EXISTENTES que cambian y por qué. Esa lista, y nada más, es la lista CERRADA del lote.
- (c) MA-Q5 de la revisión de §MESA-ALZA: «Bajar precio» a la vez que se aprueba un alza dio `503` 10 de 40, sin escribir. Mídelo en la cabeza antes de tocar nada y otra vez al terminar. No es de este lote arreglarlo; si tu cambio lo empeora, dilo.

## Etapas (commitea al cerrar cada una)
1. **Rojo primero:** una prueba por criterio 1 a 12, cada una en rojo por la razón de su «Rojo:».
2. **Una sola función de «INE válida»** (regla 4) para ofertar, autorizar y alza; y **ofertar y autorizar** (criterio 4).
3. **El alza** (reglas 1 a 9) en `decision` (`approve` y `adjust`) y en `receive` con `items`: total `G`, INE para todo rol, tope por solicitud según el rol, tope de línea mensual, orden de errores, candado, respuestas y bitácora («Errores y respuestas»).
4. **La espera:** marca `buylist.raise.held` tras el rollback y en transacción propia; exclusión en la regla 6 del barrido (el mismo predicado lee y escribe); pedir la INE con UN correo por solicitud y su reintento (3 en total); campana.
5. **Correo** de pedir la INE: asunto y cuerpo EXACTOS del contrato, es/en. Los textos de pantalla y el de la campana son de `frontend`.
6. **Medición:** unit de lo tocado (`buylist*`, `buylist-sweep.*`, `buylist.ine-pending`, `avisos.pendings`, `avisos.kyc-cycle`, `users.kyc-cycle`, `ine-retention`); e2e `mesa-alza` (verde salvo la lista CERRADA), `kyc-ine-links`, `admin-users-kyc-queue`, las de `buylist` que nombre tu Paso 0 y las nuevas; `tsc --noEmit`; lint de lo tocado. Mutaciones: por cada criterio 1 a 12 rompe el código como dice su «Rojo:» y comprueba que la prueba cae (k/N). Carreras del criterio 10 (20 rondas): pega los conteos.

## Límites
- Dinero en centavos enteros. `G` es el de MA (nunca resta): ningún cálculo nuevo de dinero fuera de `raisedGrossCents`.
- Todo error deshace versión, monto, total y correos. Lo ÚNICO que sobrevive a un freno es la marca y, solo tras confirmar la cifra, `ineRequired` y el pedido de INE. Compruébalo leyendo la base después de cada error, no solo el código de respuesta.
- Al vendedor no le sale nada sin cifra confirmada (regla 9 y pregunta 4). Sus textos no llevan cifras ni topes.
- ⛔ No toques la subida de la INE (`updateKyc`, almacenamiento, retención): el dueño dijo «Lo de la INE ya funciono no le movamos mas» (`HECHOS.md:408`). De `KycProfile` solo lees.
- `backend/prisma` queda IDÉNTICO. No toques `.env.example` ni `frontend/`: si el mock de la tienda necesita un campo nuevo, dilo en el informe.
- Datos de prueba inventados; ⛔ nombres o correos reales. `./scripts/check-secret-defaults.sh` rc=0.
- Tablero: tu sección de `docs/STATUS.md` (SUSTITUYE líneas tuyas; está en 150 de 150 y no puede crecer), en commit propio con `[skip ci]`; tu ÚLTIMO commit es de código, sin `[skip ci]`.

## Informe (≤ 16 líneas)
Paso 0 (S1 a S5 con lo medido; a, b y c); SHAs por etapa; k/N de cada suite y de las mutaciones; `expect` existentes cambiados con `fichero:línea` antes y después; qué necesita `frontend` de ti (forma exacta de `details` de cada error nuevo); HALLAZGOS fuera de la lista cerrada; POR RATIFICAR (lo que el contrato no fija y tú elegiste); NO MEDIDO; limpieza (salidas de `ps` y `lsof` resumidas).
