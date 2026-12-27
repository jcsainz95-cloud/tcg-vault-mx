# Encargo de PAQUETE: compuertas de «Pantallas de precios» (tres trabajos en una sola publicación)

Eres un agente nuevo. Tu rol (`qa` o `seguridad-lead`), TU TRABAJO del paquete (A, B o C), tu carpeta y tus puertos te los da el mensaje de lanzamiento. Mides y dictas veredicto; no corriges. Lee primero ENTERO `/home/user/tcg-vault-mx/.claude/herramientas/_reglas_compuertas.md`.

## Por qué un paquete
El dueño (no es programador) pidió el 27-dic juntar los arreglos chicos en una sola publicación (`/home/user/tcg-vault-mx/HECHOS.md:690`). Las revisiones no se quitan ni se acortan: se hacen sobre lo que se publica. Por eso mides SIEMPRE sobre la cabeza del paquete, aunque tu parte sea un solo trabajo.

## Qué se revisa
Copia compartida `/home/user/tcg-vault-mx/.claude/worktrees/pantallas-precios`, rama `claude/pantallas-precios`, cabeza de CÓDIGO `30c703225d7ac96e762590cd3d67d7111dac17f5` (encima pueden caer commits de tablero de otras compuertas, `[skip ci]`, solo `docs/STATUS.md`: compruébalo). Sobre lo publicado (`704fc4ef227f998c80302bcae8023f1459eb6269`): 64 archivos, +6328 −284; `backend/prisma` sin cambios, sin migración. ⛔ No escribas en la copia principal `/home/user/tcg-vault-mx` ni en las ramas de origen.

| Trabajo | Qué es | Su diff (rama de origen) | Tu «Qué medir» |
|---|---|---|---|
| A · folio | «Precios» también al llegar a la carta por «Buscar por folio» o por liga `?folio=` (inventario) | `git diff 2d75972d28cdeb205dae84dd82279a33ee20071c 869d581a7406c6553e384b77d21d238b9fc0333a` (10 archivos, solo pantalla) | `.claude/herramientas/_enc_qa_binder_folio.md` o `_enc_sg_binder_folio.md` |
| B · bounties, SEGUNDA pasada | bloque «Sugerencias» en «Bounties» (`/admin/m2/bounties`) | lo nuevo desde la primera pasada: `git diff bc1257d7324085b622d5fa0a53bdb3147bc8ee46 013ac7dba6fb8944aa2987f751064927d29ee754` (18 archivos, +755 −191) | la sección «Trabajo B» de abajo |
| C · proveedores | «Proveedores» con precio comprobado | `git diff 7b2954e3e03adcee57ec6a965ed26569aad55cb8 0c9462bd7b5ea3eb4c0b7c895728659402e2b2bb` (29 archivos) | `.claude/herramientas/_enc_qa_proveedores_ancla.md` o `_enc_sg_proveedores_ancla.md`, más el criterio 14 (commit `0c9462bd`: «Pagamos» solo se pinta si la solicitud trae precio; nunca un cero) |

De los encargos por trabajo valen el «Qué medir» y el contexto. NO valen su copia, su cabeza, su carpeta ni sus puertos: mandan este archivo y el mensaje de lanzamiento. Las rutas de esos encargos cuelgan de `/home/user/tcg-vault-mx/`.

## Trabajo B (bounties), segunda pasada
La primera pasada (sobre `bc1257d7`) aprobó con observaciones y dejó BS-Q1 a BS-Q5, BS-S1 y BS-T1 a BS-T3 (BS-S2 es ANTERIOR al lote y tiene fila propia: no se arregla aquí; di solo si lo nuevo lo empeora). La ronda de arreglos es la «enmienda 3»: contrato `docs/API_CONTRACT_BOUNTY_SUGERENCIAS.md` (115 líneas; criterios 19 a 22 y §4). No repitas lo que no cambió (fórmula, permisos, costo): una pasada corta de regresión basta.

**Si eres `qa`** (pila real: servidor + base + UNA compilación de la tienda contra tu servidor; es y en; 390×844 y 1280×800; datos inventados):
1. Criterio 19 (BS-Q1 = BS-T2): el servidor APLICA el guardado y la respuesta no llega (córtala en el navegador o con un intermediario tuyo), llega un `500`, o llega un `2xx` de cuerpo ilegible ⇒ aviso `saveUnknown` fuera de la fila, formulario cerrado, lista recargada con el bounty, un solo `PUT`, nunca «No se creó nada». Un `4xx` se queda en la fila. `gone` al abrir y al confirmar: texto nuevo y recarga de sugerencias Y lista.
2. Criterio 20: «Ir a tus bounties» se ve sin desplazar con 5 filas; con toque, ratón y teclado deja la lista en la ventana, con foco en el bloque de filtros y sin que la barra fija lo tape.
3. Criterio 22 (BS-Q4): `changedSame` cuando el sugerido no cambió; omitidas sin ceros (y sin línea si todo es 0); tras un rechazo real con precio MENOR que la tarifa ya no sale «Con el mismo importe…». Ese texto (`error.BOUNTY_BELOW_RULE`) lo comparten tres pantallas: míralo también en el binder y en la lista de bounties.
4. BS-Q5: cada aviso de resultado se anuncia una vez (los avisos ya no llevan región viva: recibe el foco su contenedor, nombrado con el texto). ¿Queda algún aviso que aparezca SIN mover el foco y por eso no se anuncie? Sin lector real, dilo como NO MEDIDO.
5. Criterio 21 por la API (BS-Q3, BS-S1): `cardId=%00`, `a%01`, `%7f` y 201 caracteres ⇒ `400`; `x` ⇒ `200` vacío; solo espacios ≡ ausente.
6. Juzga las 9 aserciones de pruebas previas que el constructor cambió (`git diff bc1257d7 013ac7db -- '*.test.tsx' '*.spec.ts'`) y la prueba reforzada `expectNotListed`: ¿alguna puede dar verde falso? Rojo demostrado con 3 mutaciones tuyas (p. ej. tratar un `500` como rechazo en la fila; no recargar la lista tras `gone`; `changed` siempre).
7. Regresión corta: crear → confirmar → activo; objetivo con historial; vitest de `admin/m2` y `lib/mock`.

**Si eres `seguridad-lead`** (pila SOLO de servidor; la pantalla por lectura y vitest):
1. Criterio 21: los caracteres de control se rechazan ANTES de recortar y antes de la base; ¿`finish` u otro parámetro del lote llega a la base con ellos?
2. Guardado sin respuesta (`BountySuggestions.tsx`: `isUnknownOutcome`, `closeAndReload`): ¿algún camino reenvía el `PUT` solo o da por guardado lo que el servidor no confirmó? El cliente reintenta UNA vez tras renovar la sesión con un `401` (`frontend/src/lib/api-client.ts`): ¿puede salir dos veces el `PUT`?, ¿importa?
3. BS-T3: `mockBountyRejection` frente a `variant-controls.service.ts`: mismas reglas y mismas claves de error; di las diferencias.
4. Lo compartido que cambió: `Banner` acepta `role="none"`, `error.BOUNTY_BELOW_RULE` (tres pantallas) y el `putVariantControls` simulado (lo usan otras pantallas): ¿alguna prueba ajena quedó verde por accidente o dejó de medir algo?
5. Dinero: ¿algo de lo nuevo cambia cuánto se paga o qué se puede guardar? BS-T1 (exportación quitada): compila y arranca. `./scripts/check-secret-defaults.sh` rc.

## Ronda 2 (27-dic): lo que falta y el arreglo del trabajo C
Ya dictaron veredicto sobre `30c70322`: seguridad C, seguridad B y calidad C. Faltan **seguridad A**, **calidad A** y **calidad B**. La cabeza de CÓDIGO ya NO es `30c70322`: te la da el mensaje de lanzamiento, y vale en todo lo que este archivo diga de `30c70322`.
Desde `30c70322` solo cambió el trabajo C (las «Ofertas» en pausa), por los hallazgos de la primera pasada: `git -C <copia> diff 30c703225d7ac96e762590cd3d67d7111dac17f5 <cabeza>`. Servidor: `backend/src/modules/supply/supply-views.ts` (+2) y pruebas. Pantalla: `frontend/src/app/[locale]/(admin)/admin/proveedores/{OffersTab,RequestsTab,SuggestionsTab}.tsx`, `frontend/src/lib/api/{suppliers.ts,supply-mock.ts}`, textos es/en y pruebas. Contrato: `docs/API_CONTRACT_PROVEEDORES_ANCLA.md` §2 «Forma», §4 y criterios 15 y 16.
Debía cerrar: **PA-Q1** (MEDIA: oferta abierta sobre una solicitud por porcentaje de una carta sin precio comprobado o sin mercado ⇒ «Aceptar» apagado con su motivo y «Rechazar» encendido; con precio fijo «Aceptar» sigue y se paga el fijo de la solicitud), **PA-S3** (nota «tu tope es el mercado sin comprobar»), **PA-Q2** («Tu precio» en vez de «Pagamos» en la solicitud abierta sobre el tope; avisos de tope solo en abiertas y diciendo que las tiendas ya no la ven), **PA-Q3** (sugerida sin precio comprobado: sin «Publicar») y **PA-Q4** (la cifra del tope en los avisos de oferta). Siguen abiertos y anotados como BAJOS: PA-S1, PA-S2, EVF-S3.

**`seguridad-lead` · A** mide además, del arreglo de C (tu pila de servidor):
1. `requestFixedPrice` solo llega al dueño: ninguna ruta de la tienda proveedora lo devuelve (lista, detalle, ofertar, responder).
2. Las tres promesas que los textos le hacen al dueño, atacadas: (a) al aceptar se paga el precio vigente de la SOLICITUD y nunca más que el tope (¿se puede aceptar algo sobre el mercado, o por porcentaje sin precio comprobado?); (b) fuera de «Activa», una solicitud fija sobre el tope deja de verse y no admite ofertas; (c) una sugerida sin precio comprobado no se publica a mano.
3. ¿El arreglo movió algo de dinero fuera de eso? Di si PA-S3 queda cerrado. `./scripts/check-secret-defaults.sh` rc.

**`qa` · B** mide además, del arreglo de C (ya tienes pila con pantalla):
1. PA-Q1 a PA-Q4 cerrados, por pantalla y contra el servidor REAL (no el simulado): criterios 15 y 16 uno por uno, es y en, 390 y 1280. El campo viene del servidor: oferta sobre solicitud por porcentaje sin precio comprobado ⇒ en pausa; ponle precio fijo en «Solicitudes» ⇒ «Aceptar» se enciende, sale la nota y al aceptar el acuerdo nace al precio fijo.
2. Lee los avisos como el dueño (no es programador): ¿cada uno dice qué pasa y qué hacer, y eso se puede hacer desde ahí?
3. Las pruebas previas que cambiaron por contrato (`git diff 30c70322 <cabeza> -- '*.test.tsx' '*.test.ts' '*.spec.ts'`): ¿alguna quedó midiendo menos?

## Cruces del paquete (además de tu trabajo)
- **A × B (los mide quien tenga B):** el binder (A) y «Sugerencias» (B) guardan bounty con el mismo `PUT`. Crear un bounty desde el binder entrando por folio ⇒ esa carta deja de sugerirse; crear desde una sugerencia ⇒ el panel «Precios» del binder (por álbum y por folio) enseña ese bounty. Y la simulación nueva del `PUT` (B) no rompe las pruebas ni los recorridos simulados del binder (A).
- **B × C (los mide quien tenga C):** «Proveedores» anuncia qué busca la tienda y cuánto paga. Con un bounty creado desde «Sugerencias», incluido uno con precio escrito POR ENCIMA del mercado (B lo permite con aviso), ¿algo de «Proveedores» anuncia u ofrece más que el mercado, o un precio sin comprobar? Rigen `HECHOS.md:28-29`, `:287` y `:341` (nunca se paga más que el mercado).
- **Todos:** regresión de tu rol sobre la cabeza del paquete en las zonas de los TRES trabajos (pantalla: vitest de `admin/m1`, `admin/m2`, `admin/proveedores`, `components/master-set`, `lib/mock`, `tsc --noEmit`, lint y paridad es/en; servidor: unitarias de `pricing`, `demand`, `buylist` y proveedores, y sus suites de integración). Jest y vitest con pocos hilos: la máquina está compartida.

## Tablero e informe
`docs/STATUS.md` de la copia compartida (tope 150 líneas EN TOTAL; hoy 150): dentro de la sección de tu rol escribe SOLO tu sub-bloque `### Paquete «Pantallas de precios» · trabajo <A, B o C>` (máximo 10 líneas), sin tocar los sub-bloques de otras compuertas; si la sección trae texto de otro lote anterior, compáctalo para que quepa. Commit propio `[skip ci]` solo de esa ruta, con `git status` limpio antes de editar (otras compuertas commitean en la misma copia: si git avisa que el índice está ocupado, espera y reintenta).
Informe (≤ 12 líneas): veredicto de TU trabajo medido sobre la cabeza del paquete (APROBADO / CON OBSERVACIONES / RECHAZADO) y si algo CONDICIONA publicar el paquete o solo tu trabajo (para poder sacarlo del paquete); cada punto con su k/N; hallazgos con id (A: desde BF-Q1, BF-S1, BF-T1; B: desde BS-Q6, BS-S5, BS-T6; C: desde PA-Q5, PA-S4, PA-T1), severidad y rol dueño, diciendo cuáles son del trabajo, cuáles del cruce y cuáles anteriores; NO MEDIDO; limpieza con `ps` y `lsof` pegados.
