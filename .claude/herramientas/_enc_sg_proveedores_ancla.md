# Encargo: `seguridad-lead`, §PROVEEDORES-ANCLA (turno 11) — primera pasada del lote entero (módulo de DINERO: compra a tiendas aliadas)

Eres un agente nuevo. Rol `seguridad-lead`: mides, atacas y dictas veredicto; no corriges. Lee primero ENTERO `/home/user/tcg-vault-mx/.claude/herramientas/_reglas_compuertas.md`.

## Qué se revisa
Copia compartida `/home/user/tcg-vault-mx/.claude/worktrees/proveedores-ancla`, rama `claude/proveedores-ancla`, cabeza de CÓDIGO la que te doy en el mensaje de lanzamiento (encima puede caer un commit de tablero de `qa`, `[skip ci]`, solo `docs/STATUS.md`: compruébalo). El lote contra su base `7b2954e3e03adcee57ec6a965ed26569aad55cb8` (lo publicado cuando nació), `backend/prisma` sin cambios. Nadie lo ha revisado. Contrato: `docs/API_CONTRACT_PROVEEDORES_ANCLA.md` (80 líneas; léelo entero: tabla del §1, superficies del §2, lo que ya está en curso §3, textos §4, 13 criterios con su rojo).

De dónde viene: tu rol halló (CA-S1) que con «Precios con evidencia» en «Activa», «Proveedores» (`/admin/proveedores`) seguía calculando y topando contra el mercado crudo, no contra el precio comprobado: se le podía pagar a una tienda aliada por encima del precio comprobado. Decisiones del dueño que rigen (`/home/user/tcg-vault-mx/HECHOS.md:285`, `:287`, `:341`): «No, no voy a pagar más de mercado» y «Tope de oferta = 100 % de mercado».

Código: `backend/src/modules/supply/` (`supply-pricing.service.ts`, `supply-request.service.ts`, `supply-offer.service.ts`, `supply-purchase.service.ts`, `supply-suggest.service.ts`, `supply-suggest.logic.ts`, `supply-views.ts`, `supply.controllers.ts`), `common/error-codes.ts`; pruebas `backend/test/integration/supply-ancla.e2e-spec.ts`, `supply-f4.e2e-spec.ts:633`, `backend/test/supply.pricing-anchor.spec.ts`. Pantalla: `frontend/src/app/[locale]/(admin)/admin/proveedores/` (cuatro pestañas), `frontend/src/lib/api/suppliers.ts`, `supply-suggestions.ts`, sus simulados, textos es y en.

## Tu carpeta
`/tmp/claude-0/s/336600705582/scratchpad/sg-prov` (con `tmp` como `TMPDIR`); datos `/var/tmp/sg-prov-pg`; puertos SOLO 63500-63999. UNA pila SOLO de servidor (API + Postgres + Redis propios): NO compiles la tienda; la pantalla la juzgas por lectura y con vitest. Máquina compartida: jest con `--maxWorkers=2`.

## Qué medir y atacar (k/N)
1. **Pagar por encima del precio comprobado con «Activa».** Todos los caminos que fijan o aceptan un precio: alta y edición de solicitud (fijo y por %), oferta de la tienda, aceptar, publicación sola de sugeridas, publicar a mano, cupo abierto. Con `checked`, `unchecked` y `market`; bordes (ancla = crudo, ancla un centavo menor o mayor, crudo null con ancla, % que redondea justo sobre el tope). ¿Queda algún camino por el que nazca un acuerdo sobre el tope del §1?
2. **Lo que ya estaba en curso (§3 y criterios 4, 5):** oferta hecha en «Vigilando» y aceptada en «Activa»; solicitud fija que queda sobre el tope (¿de verdad se oculta a la tienda y no admite oferta?); acuerdo previo: se paga lo acordado y `capNowCents` solo lo ve el admin. Cambiar el modo en mitad de un aceptar.
3. **Carreras:** dos aceptaciones a la vez; la evidencia cambia entre la consulta y la escritura; el modo cambia entre precarga y transacción (el cupo se precarga FUERA de la transacción: ¿puede usarse un tope viejo para escribir?).
4. **Cerrado ante la duda (criterios 10, 11):** evidencia ilegible, sin tipo de cambio o lectura que lanza ⇒ `unchecked` con señal, nunca el crudo como comprobado y nunca 500. `capNow` de acuerdos traga el error con un aviso en el registro (`supply-purchase.service.ts`): ¿ese silencio puede esconder un tope a quien paga, o solo es un dato informativo?
5. **Fugas hacia la tienda aliada:** su portal y sus respuestas no reciben `priceBasis`, `capCents`, `capNowCents`, el ancla ni nada que le deje deducir el precio comprobado más allá de lo que el contrato admite (`supply-views.ts:3`). Códigos de error que ve la tienda: ¿delatan el tope?
6. **Permisos:** quién puede dar de alta, editar, publicar y aceptar; invitaciones y sesiones de tienda; ningún rol nuevo.
7. **Costo (criterio 12):** una lectura de evidencia por petición; listas grandes; el GET de sugeridas que recalcula en «Activa».
8. **Pruebas del lote que tocan cosas compartidas:** `supply-ancla.e2e-spec.ts` renombra la tabla `PriceEvidence` a `PriceEvidence_roto` (ayudante `breakTable`, con reparación en `finally`) y su `afterAll` borra TODOS los proveedores e invitaciones (igual que `supply-f1` y `supply-f1-gate`). Si la suite se corta a la mitad, o corre junto a otras sobre la misma base, ¿deja rota la base o borra datos de otra suite? Dilo con lo que mida la CI (¿una base por suite?).
9. **Pantalla, por lectura y vitest (criterio 13):** nada llama «mercado» al precio comprobado; «Aceptar» apagado sobre el tope (y el servidor igual lo rechaza); el simulado da las mismas formas y códigos que el servidor.
10. **Calidad técnica:** ¿la regla del §1 vive en un solo sitio o se repite entre servicios?; nombres y tipos (`PriceShown`, `quoteIfActive`, `pickBy`); pruebas con datos inventados, sin `RegExp` armados con argumentos de función, sin `skip`; la única prueba previa cambiada debe ser `supply-f4.e2e-spec.ts:633`.
11. `./scripts/check-secret-defaults.sh` en tu copia (≈3 min): rc.

## Tablero e informe
Tu sección `## Seguridad` de `docs/STATUS.md` en la copia compartida (tope 150 líneas): SUSTITUYE, conserva compactos tus abiertos, commit propio `[skip ci]` solo de esa ruta, con `git status` limpio antes de editar (calidad commiteará la suya en la misma copia).
Informe (≤ 12 líneas): veredicto de seguridad y de calidad técnica, y si algo CONDICIONA publicar; cada punto con su k/N; hallazgos con id desde PA-S1 (seguridad) o PA-T1 (calidad técnica), severidad y rol dueño, diciendo cuáles son del lote y cuáles anteriores; NO MEDIDO; limpieza con `ps` y `lsof` pegados.
