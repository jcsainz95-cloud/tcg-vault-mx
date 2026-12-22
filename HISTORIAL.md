# HISTORIAL — TCG HUNT

> **Qué es este fichero:** lo **cerrado**: releases publicadas, decisiones tomadas, pendientes hechos o retirados,
> y traspasos de sesiones anteriores. Se conserva **verbatim** para poder consultar cómo se decidió algo.
> **No es una lista de trabajo**: nada de aquí se enruta a un agente sin re-medirlo (regla O-5).
>
> Creado 2026-09-11 por el orquestador al partir `PENDIENTES.md` (1.691 líneas) en HECHOS / PENDIENTES / HISTORIAL.

---

# ✅ FUSIONADO EN `main` — Stream A «La cuenta del cliente» + «Andamiaje de CI» (2026-09-11, sesión 2)

> Rama `claude/tcg-hunt-orchestration-2` (79 commits sobre `17ce9a9`) fusionada a `main` con `--no-ff` tras doble veredicto
> por frente (QA + techlead, dos rondas cada uno) y CI/SAST/E2E verdes en `22ce2a4`. **NO publicado**: `production` sigue en
> `c13f417`. Medido por el orquestador: `check-format-mix.sh 17ce9a9 HEAD` rc=0; manifiesto de secretos `--check` rc=0;
> `gitleaks git .` historial completo 0 hallazgos; canario gitleaks 11/11 (3/3); canario secretos por defecto 66/66 (2/2);
> DAST `workflow_dispatch` sobre `c13f4179…` perfil `full` `report_only=false` → run `34561010792` **verde**.
>
> **Cerrado aquí:** P-57 (a, b, c), P-73 (A y B), P-75 (la temporal OBLIGA, decisión del dueño), P-55, P-77 (cableado a
> `production` vía `dast-release`; el run real lo mide el primer push: DO-D2), P-GL-FP, P-CI (los 11 puntos + C5 arreglado),
> Node 20 EOL (Node 24 en 9 sitios + 2 Dockerfiles + `engines >=24`), seguridad C1 (canario 48→66), C2 (parte medible),
> C4 (regex estrechada + canario). **Sigue abierto:** C3 (humano), H1 (dueño), DO-D4 (seguridad), deuda con comprobación de
> cierre en `docs/TECH_DEBT.md`, peticiones al arquitecto (`PENDIENTES.md`).
> Notas de cada rol: `docs/BACKEND_NOTES.md` (v1.67 A1/A2, v1.67.1 gates, mini-ronda), `docs/FRONTEND_NOTES.md` §66–§68,
> `docs/DEVOPS_NOTES.md` §56, `docs/DESIGN_SYSTEM.md` §33 (v4.1.2), `docs/API_CONTRACT.md` v1.67.1, `docs/ARCHITECTURE.md` §4.47.

## Cuerpos verbatim de los pendientes cerrados

#### P-57 · 👤 LA CUENTA DEL CLIENTE — el hueco más grande, y son tres cosas del mismo frente
Encontrado por el humano probando en producción. Las tres se sirven juntas o ninguna funciona bien.

- **(a) No existe pantalla de perfil.** Verificado: no hay ninguna ruta de perfil ni de cuenta. El
  cliente **no puede ver ni cambiar** su correo, sus direcciones, sus datos de facturación ni el
  estado de su verificación. **El servidor YA lo expone todo** (`GET`/`PATCH /users/me`, direcciones,
  facturación, KYC): falta solo la pantalla. ⚠️ Consecuencia medida: `PHONE_REQUIRED` bloquea vender
  y el contrato manda «pedir el dato y reintentar» — **sin perfil no había dónde**, así que una
  cuenta de Google quedaba bloqueada sin salida (paliado con captura inline en el diálogo de venta).
- **(b) Los pedidos de invitado no se pueden reclamar desde la cuenta.** El mecanismo existe entero y
  está bien hecho (prueba de titularidad = correo verificado; el enlace de seguimiento sirve para
  LEER, nunca para APROPIARSE; `GET /orders/claimable` no es un oráculo). Pero **solo se ofrece en la
  confirmación de compra y en el seguimiento público**: si el cliente cierra esa pestaña, **no hay
  pantalla que se lo vuelva a ofrecer**. `GET /orders/claimable` **no lo consume nadie**.
  ⇒ Cada compra de invitado no reclamada en el momento **se queda fuera de la bóveda para siempre**,
  y la bóveda es la propuesta de valor. **Dónde ponerlo (decidido con el humano):** aviso en **la
  bóveda** (es donde se nota la ausencia) **y** en pedidos (los enviados a domicilio nunca pasan por
  la bóveda). Que desaparezca al reclamar y que no aparezca vacío.
- **(c) La navegación está partida en siete.** Hoy el menú tiene catálogo, compra, sellado, vender,
  órdenes, envíos y bóveda — y **las solicitudes de venta no están**: solo se llega por dentro de
  Vender o por el correo. Propuesta del humano, que suscribo: **consolidar** compras + ventas +
  estado de solicitudes en un solo sitio, y **mover los retiros a la bóveda** (un retiro es una
  acción sobre la bóveda). ⚠️ Matiz de nombre: «orden» se lee como *compra*; si ahí van las ventas,
  hacen falta **pestañas explícitas** o un nombre neutro, o el vendedor no las busca ahí.
- ⭐ **v2026-09-10 — `P-73` le añade munición al apartado (a), medida:** el nombre de una cuenta de Google
  no solo falta, **el sistema lo FABRICA** con el trozo del correo antes de la arroba
  (`auth.service.ts:339`), **nadie puede corregirlo** —ni el cliente ni el admin— y se ve en **16 sitios**,
  entre ellos **10 correos al cliente** y **los buscadores del back-office**. ⇒ La pantalla de perfil deja
  de ser «comodidad para el cliente» y pasa a ser **la única cura de un dato inventado que hoy es
  permanente**. Sube de prioridad dentro de este pendiente.
- ⭐ **v2026-09-10 — `P-75` ENTRA AQUÍ por decisión del humano** (*«ligalo al perfil de usuario que
  necesitamos ahi mismo lo atacamos»*): **cambiar la propia contraseña** es una sección de esta pantalla.
  ⚠️ **Y rompe el «cero backend» de este pendiente:** el endpoint **no existe** — `auth.controller.ts` solo
  tiene `forgot-password` y `reset-password`, que consume un token **del correo**. Hay que crear «cambiar la
  mía con la actual», y eso es **contrato nuevo ⇒ pasa por el arquitecto** (regla 9).
  ⚠️ **Y amplía el alcance a un rol que este pendiente no contemplaba:** el **operador de bóveda** aterriza
  en `/admin` y **nunca pisa el storefront** (`AuthForm.tsx:22`), y el panel **no tiene zona de «mi cuenta»**.
  Una pantalla de perfil solo en el storefront **no lo alcanza**. Decidir antes de empezar: una compartida
  para los dos, o también en el panel.
- **Rol dueño:** ux-ui (rediseño de navegación) → frontend. **Cero backend PARA (a), (b) y (c)** — los
  endpoints existen. **`P-75` sí trae backend y contrato.**


#### P-73 · 👤 Entrar con Google: un nombre inventado que nadie puede corregir, y envíos SIN destinatario
- **Lo que preguntó (2026-09-10):** *«cuando ingresan con google puede que no venga el telefono ni el nombre
  completo que hacemos»*. Era pregunta **preventiva**; el diagnóstico encontró **dos problemas vivos hoy**.

##### 🔴 A · El sistema FABRICA un nombre, y es irreparable
- `backend/src/modules/auth/auth.service.ts:339` — `name: identity.name ?? email.split('@')[0]`. Si Google no
  manda el nombre, se inventa uno con el trozo del correo antes de la arroba. **Verificado literal.**
- ⚠️ **Es la regla dura del proyecto rota de frente:** «nunca se inventa un dato» — el equivalente de mostrar
  `$0` en vez de `—`. Y peor que un `$0`, porque **parece real**: la columna queda indistinguible de un nombre
  tecleado por el usuario, sin marca de que sea derivado.
- 🔴 **No se puede corregir por ninguna vía. Medido:** no existe pantalla de perfil (`frontend/src/app/[locale]/`
  solo tiene `(admin)`, `(auth)`, `(storefront)` y `pedido`); el único llamador de `updateMe` es
  `BuylistKycForm.tsx:234` y **manda solo `phone`**; y el admin tampoco puede — `admin.service.ts` expone
  `createUser`, `updateUserKyc`, `updateUserStatus` y reset de contraseña, **ninguna toca `User.name`**.
- **Dónde se ve ese nombre inventado — 16 sitios medidos:** al menos **10 correos al cliente**
  (`mail.templates.ts:70,72,97,99`; `buylist.service.ts:4358,4383,5392,6681`; `buylist-sweep.service.ts:129,177,250,443`)
  y **6 superficies de back-office** (`buylist.service.ts:2455,5186`; `admin-vaults.service.ts:55`;
  `master-set.service.ts:587`; `admin.service.ts:426`; `users.service.ts:74,92`).
- ⭐ **Y es criterio de BÚSQUEDA del operador** (`API_CONTRACT.md:12025` y `:13817`): buscar «Juan Pérez» **no
  encuentra** a quien el sistema bautizó «jcsainz95».
- ✅ **La facturación NO se ve afectada:** el CFDI sale de `BillingProfile` (razón social y RFC propios),
  `User.name` no entra.

##### 🔴 B · NINGÚN envío de usuario con sesión lleva destinatario — y no es cosa de Google
- `shipments.service.ts:183-192` escribe el `addressSnapshot` con **ocho campos** y **ninguno es un nombre**.
  No puede haberlo: `Address` (`schema.prisma:482-498`) **no tiene columna de nombre**.
- ⇒ `shipments.service.ts:405`, `recipientName: snapshot.recipientName ?? undefined`, evalúa a **`undefined`
  en TODO retiro de bóveda**.
- **El checkout de invitado SÍ lo pide** y es obligatorio (`guest-checkout.dto.ts:44`). ⇒ **la asimetría es
  literal**, y el contrato la razona como si fuera intencional (`API_CONTRACT.md:6803`: *«el invitado no tiene
  `User.name`»*) — pero **la implicación de que para el usuario con sesión `User.name` cumple ese papel NO
  ESTÁ IMPLEMENTADA en ninguna línea.** Es una premisa del contrato que el código no honra.
- ✅ **Desmentido lo que yo temía:** el paquete **no** sale a nombre de «jcsainz95». `User.name` no se copia a
  ningún snapshot de envío (verificado por los tres constructores y por grep). Sale **sin nombre**.
- **No hay integración con paquetería:** `carrier` y `trackingNumber` los teclea un operador
  (`admin-shipments.controller.ts:74-75`). ⚠️ **No confirmado:** de dónde saca el operador el destinatario —
  la pantalla M4 **no pinta la dirección ni ningún nombre** (`M4View.tsx`, grep sin resultados; muestra el
  `userId` crudo en `:201`), aunque el `addressSnapshot` sí viaja en el payload.

##### El teléfono: ya estaba gestionado, y no es hueco de Google
- `User.phone` es opcional y **el registro local tampoco lo exige** (`auth.dto.ts:17-18`).
- **Buylist es el flujo que lo necesita sin domicilio, y ya tiene puerta:** `buylist.service.ts:1366-1378`
  lanza `PHONE_REQUIRED`, con el caso nombrado en el comentario (`:1321`): *«las cuentas de Google y las
  viejas la tienen vacía ⇒ vendedores incontactables»*. Remedio en línea en `BuylistKycForm.tsx:302`.
- ⚠️ **Son dos teléfonos distintos** y el código lo dice (`buylist.service.ts:4447`): el de la **etiqueta** es
  `Address.phone`; `User.phone` es *«el nuestro, para llamarle»*.
- **No confirmado:** disputas y verificación.

##### ✅ Lo que está bien y no hay que tocar
El **enlace** de una cuenta local con Google **no pisa el nombre existente** (`auth.service.ts:315-322`
escribe solo `googleId`, `emailVerified` y `avatarUrl`, y este último respeta el que ya había).

- ⚠️ **CRUCE OBLIGATORIO CON P-57 — el humano me lo recordó y yo debí cruzarlo antes de abrir esto.**
  `P-57(a)` ya tenía anotado que **no existe pantalla de perfil**, con el caso de Google nombrado y todo
  («una cuenta de Google quedaba bloqueada sin salida, paliado con captura inline»). Y `CLAUDE.md:49` ya
  lista **«perfil»** como superficie del work stream *Cuentas y acceso*. ⇒ **No es un frente nuevo.**
  **El apartado A de aquí NO se trabaja por separado: es munición para `P-57(a)`.**
- **Lo que este pendiente SÍ añade y `P-57` no tenía** — por eso no lo fusiono del todo:
  1. El nombre no está *ausente*: **está INVENTADO**, y eso es peor porque parece real.
  2. **Tampoco el admin puede corregirlo** — `P-57(a)` decía «el cliente no puede»; medido, **nadie** puede.
  3. **Los 16 sitios** donde se ve, incluidos los **buscadores del operador**.
  4. ⭐ **Todo el apartado B**, que no está en `P-57` y **no es un problema de la cuenta del cliente**:
     ningún envío de usuario con sesión lleva destinatario. Eso vive en el domicilio y en el envío, no en
     el perfil, así que **sobrevive aunque `P-57` se cierre entero**.
- **Rol dueño:** **A** → se pliega a `P-57` (ux-ui → frontend; **cero backend**, los endpoints existen).
  **B** → product-owner aterriza el qué (¿el destinatario vive en `Address` o se pide por envío?) →
  arquitecto (es cambio de contrato y de esquema) → backend + frontend.
- **Prioridad:** **B afecta a todos los clientes con cuenta, no solo a los de Google.** Es el más grande de los
  dos y el que el caso de Google solo hizo visible.



#### P-75 · 🔑 «Debes cambiarla» — y no hay dónde. El ciclo del reset no cierra — reportado por el humano
- **Lo que dijo (2026-09-10):** *«el tema es que dentro de la plataforma no hay lugar donde el operador
  cambie la contraseña»*. **Tiene razón, y verifiqué que es peor que un hueco.**
- 🔴 **La plataforma le PIDE al usuario algo que no le deja hacer.** Medido de punta a punta:
  1. El admin resetea → temporal de alta entropía + `mustChangePassword: true` (`admin.service.ts:733`).
  2. El usuario entra y ve un aviso, textual (`messages/es.json:929`): *«Iniciaste sesión con una contraseña
     temporal. **Debes cambiarla** para proteger tu cuenta.»*
  3. El único botón del aviso dice **«Continuar»** (`AuthForm.tsx:113`, `redirectByRole`) — **lo lleva a su
     destino y ya. No hay ningún enlace a cambiarla.**
  4. **No existe la pantalla.** `frontend/src/app/[locale]/(auth)/` contiene **solo** `login`, `register`,
     `forgot-password`, `reset-password` y `verify-email`. Ninguna es «cambiar mi contraseña estando dentro».
  5. **Y tampoco existe el endpoint.** `auth.controller.ts` solo expone `POST /auth/forgot-password` (`:90`)
     y `POST /auth/reset-password` (`:99`), **que consume un token que llega por CORREO**. No hay ninguna
     ruta de «cambiar la mía con la actual».
- ⚠️ **`mustChangePassword` NO BLOQUEA NADA.** Grep sobre `backend/src/modules/auth/` y `backend/src/common/`:
  **ningún guard lo lee**. Solo se escribe (`admin.service.ts`) y se limpia al usar el enlace del correo
  (`auth.service.ts:249`). ⇒ El operador **no queda atrapado** — puede seguir usando la temporal
  indefinidamente. **Es una advertencia sin consecuencia.**
- **El único camino real hoy:** cerrar sesión → «olvidé mi contraseña» → **esperar el correo** → enlace.
  Absurdo para alguien que **ya está dentro**, y peor para un **operador** cuyo correo puede ser compartido
  o de empresa — y si no tiene acceso a ese buzón, **no hay camino ninguno**.
- ⚠️ **Corrección a lo que le dije al humano.** Le dije que el reset era «mejor de lo que pediste». **La
  parte del reset sí es buena** —alta entropía, el súper-admin nunca conoce la definitiva, revoca sesiones—
  **pero el ciclo no cierra**, y eso yo no lo verifiqué antes de afirmarlo. Él lo cazó.
- 🔗 **Cruce con `P-57(a)`:** «cambiar mi contraseña» es una sección natural de **la pantalla de perfil que
  no existe**. Pero ⚠️ **no basta con plegarlo ahí**: `P-57` es del **cliente**, y esto lo necesita el
  **operador**, que ni siquiera navega por el storefront. Hay que decidir si la pantalla es una sola para
  todos o si el panel de admin necesita la suya.
- ✅ **DECISIÓN DEL HUMANO (2026-09-10): se ataca DENTRO de `P-57`.** Sus palabras: *«ligalo al perfil de
  usuario que necesitamos ahi mismo lo atacamos»*. ⇒ **No es un frente aparte**: «cambiar mi contraseña» es
  una sección de la pantalla de perfil, y las dos se construyen en el mismo pase.
- 🔴 **PERO hay un hecho medido que el diseño tiene que resolver ANTES de empezar, o se descubre tarde:**
  - El operador de bóveda **aterriza en `/admin` y nunca pisa el storefront** — `AuthForm.tsx:22`:
    `role === 'super_admin' || role === 'vault_operator' ? '/admin' : '/'`.
  - Y **el panel de admin NO TIENE ninguna zona de «mi cuenta»**: `frontend/src/app/[locale]/(admin)/admin/`
    contiene `m1`…`m10`, `vaults` y el tablero. **Nada más.**
  - ⇒ **Una pantalla de perfil colgada del storefront NO la alcanza el operador.** Hay que decidir: **una
    sola pantalla compartida** a la que lleguen los dos, **o** la sección de cuenta también en el panel.
    **Es decisión de arquitectura + ux-ui, no de implementación.**
- **Rol dueño:** **arquitecto** (el endpoint no existe: es contrato nuevo — «cambiar la propia contraseña
  con la actual», con su política de revocación de sesiones — **y dónde vive la pantalla para los dos
  roles**) → **backend** → **frontend** + ux-ui (que el aviso del login **enlace ahí** en vez de decir
  «Continuar»).
- **Y una decisión para el humano:** ¿`mustChangePassword` debe **seguir sin bloquear** —una advertencia—
  o debe **forzar de verdad** el cambio antes de dejar operar? Lo segundo es lo que el texto promete hoy.


#### P-55 · 🛒 El carrito de venta NO sobrevive al inicio de sesión — reportado por el humano
- **Síntoma:** el cliente arma su carrito en el cotizador **sin haber iniciado sesión**; al entrar a su
  cuenta para mandar la solicitud, **el carrito se pierde** y tiene que rehacerlo.
- **Por qué importa, y no es cosmético:** el cotizador es la puerta de entrada del vendedor. Rehacer el
  carrito es fricción **justo en el paso donde ya decidió vendernos**, y el abandono ahí se lleva la
  venta entera. Es el mismo patrón que ya se curó del lado de la compra con el checkout de invitado.
- **Estado:** **pendiente, sin diagnosticar.** No se ha medido si el carrito vive en memoria, en
  `localStorage`, o si se pierde por el remonte del árbol tras autenticar.
- **Rol dueño:** frontend (y arquitecto si resulta que hay que persistirlo server-side).
- **Aplazado por decisión del humano**: lo reportó y pidió explícitamente dejarlo anotado.


#### P-77 · 🔴 La mitad del gate de seguridad nunca ha corrido: **no hay staging** — ABIERTO (medido por el orquestador, 2026-09-10)

**Dato del humano (2026-09-10):** *«no tengo staging, solo producción»*.

**Lo que eso significa, medido en los workflows (no supuesto):**

| Verificación | Cuándo corre | Estado real |
|---|---|---|
| **CI** (unitarios + contrato) | cada push y PR (`ci.yml`) | ✅ corre de verdad |
| **SAST** (revisa el código) | cada push y PR (`security-sast.yml`) | ✅ corre de verdad |
| **E2E con mocks** | cada push y PR (`e2e.yml`) | ✅ corre de verdad |
| **E2E real** | nocturno 08:00 UTC + manual (`e2e-real.yml`) | ⚠️ levanta stack propio |
| **DAST** (ataca la app corriendo) | semanal, lunes 06:00 UTC (`security-scheduled.yml`) | 🔴 **apunta a staging ⇒ sin blanco** |
| **Pipeline de deploy entero** (`deploy.yml`) | 🔴 **solo `workflow_dispatch`, y `secrets-gate` lo salta si faltan secrets** | 🔴 **nunca corre** |

`deploy.yml:36-38` lo dice literal: *«CD por GitHub Actions DESACTIVADO por defecto… los deploys reales van por
integraciones NATIVAS Vercel/Railway (push-to-deploy)»*. ⇒ **Todo el tramo de staging es decorativo**: el gate de
procedencia (`staging-serves-head`), el DAST (`dast-staging`) y el flamante gate de paridad de proveedor
(`staging-provider-parity`, `D-PP-2`) **cuelgan de un pipeline apagado que apunta a un entorno inexistente**.

**Consecuencia contra el DoD de `CLAUDE.md`:** el DoD exige que *«el gate de seguridad (SAST + DAST staging) y el
harness E2E estén cableados en CI»*. **La mitad SAST se cumple; la mitad DAST nunca ha corrido contra nada.**
Publicar hoy va `main` → `production` → vivo, **sin entorno intermedio**.

⚠️ **Esto NO invalida la fase de seguridad ya aprobada.** `CLAUDE.md` autoriza como blanco **«staging (o local)»**, y
el pentester trabajó sobre el código y sobre local. Lo que falta es el **DAST automático y recurrente**, no la
revisión humana.

**Tres salidas, y la barata es la buena:**
- **(A) Crear un staging de verdad** en Railway + Vercel. Es lo que el pipeline asume. Cuesta dinero y
  mantenimiento, y duplica la base de datos.
- **(B) ⭐ DAST contra un stack efímero levantado en el propio CI.** Ya existen las piezas: `scripts/stack-native.sh`
  y `e2e-real.yml` levantan la plataforma completa. Apuntar el DAST ahí es gratis, no necesita credenciales de
  ningún entorno vivo, y **cumple el DoD por la vía «o local»** que `CLAUDE.md` ya autoriza. También vuelve
  ejecutable el gate de paridad de `D-PP-2` sin los secrets que el dueño no puede dar.
- **(C) Aceptar y registrar** que el DAST no corre, con la deuda escrita en `SECURITY_NOTES.md`.

**Recomendación del orquestador: (B).** Enrutar a **devops**. No urge —no hay incidente— pero mientras no se haga,
`D-PP-2` y el gate de procedencia son candados que **no se pueden poner rojos**, y un candado así no es un candado.

**Consecuencia inmediata que SÍ se cierra hoy:** los secrets `STAGING_ADMIN_EMAIL` / `STAGING_ADMIN_PASSWORD` que
devops pidió al humano **quedan sin objeto**. No se crean. Si se creara un usuario admin apuntando a producción para
satisfacerlos, sería exactamente lo que la guarda anti-producción del script existe para impedir.



#### P-GL-FP (verbatim del bloque «Añadidos 2026-09-11 02:35 UTC»)
- **P-GL-FP · gitleaks pinta rojo `main`/`production` por los scripts-canario (falso positivo).** Medido
  2026-09-11 02:18 UTC: run `34554095125` (SAST sobre `main`, push `c9ba265`), 9 hallazgos, **los 9 en
  `scripts/check-secret-defaults-canary.sh` (8) y `scripts/check-stripe-webhook-failclosed-canary.sh` (1)** —
  secretos falsos por construcción. En la rama sale verde porque escanea 1 commit; en `main` escaneó el rango
  de 20 (`--log-opts ... 88c48c7^..c9ba265`). Dueño: **devops**. Arreglo: allowlist **por ruta** de los
  canarios en `security/gitleaks.toml` `[allowlist] paths` (NO ensanchar regex — ver S-GL-1 de seguridad, que
  pide lo contrario: estrechar `sk_test_`). Verificar con gitleaks v8.24.3 (la versión de la action) sobre el
  mismo rango. Entra en el stream «andamiaje de CI».

---

# ✅ PUBLICADO — release `c13f417` (2026-09-11 02:31:46 UTC)

- **Qué:** `production` = `c13f417` (merge `--no-ff` de `main`=`d0c79b9`; árbol idéntico a `26b2c58`, el candidato con
  25/25 checks verdes y los tres veredictos: QA, techlead, seguridad APROBADO CON CONDICIONES — 0 críticos/0 altos).
- **Autorización:** el dueño, «publica» (02:3x UTC), tras plan presentado con migración y reversa. Tienda en modo
  prueba de Stripe. Sin respaldo de BD (no lo hay en su plan de Railway); medido que M-50 es aditiva y transaccional
  (ningún DROP/DELETE/UPDATE sobre datos existentes) ⇒ el respaldo no protegía nada en esta release. Petición retirada.
- **Despliegue (medido por el orquestador, API de deployments de GitHub):** Railway «marvelous-kindness / production»
  creado 02:31:54 → `success` 02:33:16 · Vercel «Production» creado 02:33:58 → «Deployment has completed».
  Checks sobre `c13f417`: 23/24 verdes (frontend-e2e en curso, informativo).
- **Verificación funcional (medida por el dueño, 02:4x UTC):** panel admin M2 muestra **los 3 botones** (= sirve la
  versión nueva); Railway muestra el despliegue **Active** (= preflights + M-50 + healthcheck pasaron). El orquestador
  NO puede alcanzar `tcghunt.mx` ni Railway desde su entorno (proxy 403 en los tres dominios, medido).
- **NO MEDIDO tras el deploy:** `GET /api/v1/health` con SHA servido; un checkout de prueba end-to-end sobre la versión
  nueva; el E2E real contra producción (nunca ha corrido contra prod).
- **Reversa, si hiciera falta:** `scripts/m50-rollback-gate.sh` (datos) → `production` a `e117441` (código). Orden
  obligatorio datos→código.
- **Rojo conocido que queda:** gitleaks sobre `main` (run `34554095125`) por los canarios — P-GL-FP, devops, no bloquea.

# DECISIÓN DEL DUEÑO — PUBLICAR CON SEGURIDAD EN RECHAZADO (2026-09-11)

> **ACTUALIZACIÓN 2026-09-11 02:17 UTC — el rechazo ya no está en pie.** Seguridad re-midió sobre `d6aca64`/`26b2c58`
> (`docs/SECURITY_NOTES.md`, bloque superior, commit `7f9a80c`): **APROBADO CON CONDICIONES, 0 críticos, 0 altos**.
> Base: `backend-e2e` verde 2/2 (runs #1139 y #1141) y 25/25 check-runs en verde. Sus condiciones C1–C5 bloquean
> **dinero real** (`sk_live_`), no esta publicación en modo prueba. Con esto el candidato lleva los **tres veredictos**
> (QA, techlead, seguridad). La decisión de abajo queda como registro histórico de cómo se tomó; ya no aplica.

> **El humano decidió publicar el release sin esperar a que `backend-e2e` corra en CI.** Palabras:
> *«Publica entonces»*, tras preguntar *«¿vale la pena publicar si las verificaciones no sirven?»* y
> *«¿recomiendas salir sin eso o esperar?»*. El orquestador recomendó publicar. **La decisión es del dueño,
> tomada con esta información delante:**
>
> **Lo que SÍ se verificó sobre el candidato:** 4.419 unitarios backend · 1.491 frontend · las 7 suites de
> integración con BD real **en local, dos veces, 360/360** · los 3 flujos de dinero E2E **en CI con las
> claves reales de prueba** (run `34538020057`) · QA APROBADO-CON-CONDICIONES (condiciones cerradas) ·
> techlead APROBADO CON DEUDA (condiciones cerradas) · pentester: el único ALTO (`P-WH-1`) cerrado y
> verificado por seguridad con 0/14 forjas · SAST verde.
>
> **Lo que NO se verificó, y se acepta:** (1) las 7 suites de integración **no corrieron en CI sobre este
> commit** — el job `backend-e2e` lleva ~10 corridas muerto por un defecto del andamiaje (`working-directory`
> + resolver de secretos), no del producto; (2) el DAST **nunca corrió sobre este candidato**; (3) producción
> **nunca se ha escaneado**, en ningún release. **Los tres huecos los tenían también todos los releases
> anteriores**, con menos verificación que éste.
>
> **Veredicto de seguridad vigente: RECHAZADO** (`docs/SECURITY_NOTES.md`, 2026-09-11), con fundamento en
> el punto (1). **El dueño acepta ese rechazo** entendiendo que su causa es el andamiaje de CI, que no se
> publica.
>
> **Contexto que acota el riesgo:** la tienda está en **modo prueba de Stripe, sin transacciones reales**
> (hecho establecido por el dueño). La auditoría de gates midió que **ningún inspector ha bloqueado nunca un
> despliegue** (`protected=false` en `main` y `production`), así que este release es **el más verificado
> que se ha publicado**, no el menos.
>
> **Corrección de método del orquestador, registrada:** el bucle de las últimas ~12 horas fue **arreglar
> los instrumentos de inspección y usarlos para inspeccionar en el mismo turno**. Cada arreglo invalidaba la
> medición anterior. Debió separarse desde el «corta y publica» de las 05:30 UTC. **El andamiaje pasa a su
> propio frente**, después de publicar.

---

# TRASPASOS DE SESIONES ANTERIORES (no re-medidos desde su fecha)

## 🔴 HANDOFF AL ORQUESTADOR — stream «ciclo de compra a usuarios» (2026-09-07)

**Punto de retome.** Todo lo de abajo se midió, no se recordó. Lo no medido va marcado.

### Estado

| | |
|---|---|
| `main` | **`c132397`** — código verificado **+ sus tres veredictos + la documentación que dice la verdad** |
| Rama `claude/buylist-inventory-workflow-hdnls3` | **fusionada entera** (0 commits por delante). No hay nada colgando. |
| Contrato | **v1.60** · `PROJECT.md` hasta **D51** |
| Suites (medidas por QA) | backend **248 suites / 3.609** unitarios · **17 / 264** integración · typecheck limpio · lint 0 errores + 2 warnings preexistentes en `inventory/` · frontend **113 / 1.166** |
| Producción | **`18f279e`** (release de logos). **NO tiene el ciclo de adquisición**: cero `offerState`/`offerGrossCents`/`pickupAddressSnapshot` en su schema y **sin la migración `m46`**. |

**Los tres veredictos sobre `c6b999a`:** QA **APROBADO** · techlead **APROBADO con deuda** · seguridad **APROBADO** (cero críticos, cero altos). Conteos pre-merge de §M5-A.9 y §M5-R.5: **0, 0, 0, 0** sobre dataset limpio. ⚠️ **Local. Producción no está medida.**

---

### ⚠️⚠️ LA RESTRICCIÓN QUE NO SE PUEDE PERDER

> **`A1` (el rechazo por tope por solicitud al ofertar) es HOY lo único que tapa `BL-43`.**
> **No se puede retirar `A1` sin poner su sustituto EN EL MISMO COMMIT.**

Lo midió seguridad, incluida la vía del override de KYC: `amlCap` en `approve` lee **la misma fuente** que `A1` al ofertar, así que hoy no pueden discrepar y **lo que pasa la emisión pasa la aprobación**. Y **D47 retira exactamente `A1`**. Si se implementa D47 sin `BL-43`, se abre el agujero: una línea cara pasa la oferta vinculante, **el vendedor manda la carta**, y `approve` la rechaza. Sin remedio para el vendedor.

---

### 1 · Ronda siguiente — implementar v1.59/v1.60 (backend)

Todo está **declarado y sin implementar**. Orden sugerido:

1. **`§M5-D`** — fusión de diales (`BUYLIST_CAP_PER_REQUEST_CENTS` se retira de **las cuatro** estructuras de `settings.constants.ts`; sobrevive `INE_THRESHOLD_CENTS`) **+ `BL-43` en el mismo commit** (ver restricción arriba). El override `capPerRequestCentsOverride` **muere con el dial**: habría pasado a ser un umbral de KYC por vendedor, la exención que el criterio 178(e) prohíbe.
2. **`§M5-A` reordenada** — inciso (c): **el que rechaza va antes que el que identifica**. `BUYLIST_LIMIT_EXCEEDED` queda **solo para el mensual**; se retiran del vocabulario `scope:"per_request"` y `"per_request_offer"`.
3. **`§M5-I`** — compuerta del INE en la creación. ⚠️ El predicado **ya existe** (`ineRequired = quotedTotalCents >= ineThreshold || hasPendingLine`); lo que falta es que **sea alcanzable**, que depende de (1).
4. **Boundary atómico** `I3 → I2 → persistencia → create`. Reordenar dos `if` **NO basta**: el `upsert` que escribe las keys del INE commitea **fuera** de la tx que evalúa el mensual, así que el rollback no lo deshace.
5. **`§M5-N`** — `BL-42` caminos 1 y 2.
6. **Retirar `legalName`** de `ADMIN_KYC_SELECT`, del tipo y de las dos proyecciones. Cero migración. Impacto de frontend **cero, medido**.
7. **`D50` necesita DDL** → **vuelve al arquitecto primero (regla 9)**. El instante «cuando se le pide lo que falta» **no está sellado en ninguna columna**. ⛔ **Prohibido aproximarlo con `createdAt`**: aproximarlo *es* el cierre en silencio que §E prohíbe.

---

### 2 · Lo que los tres gates dejaron abierto

**Backend**
- ⚠️ **Corregir la afirmación «se hace INALCANZABLE el estado»** en `assertRequestReceived`. **Es falsa**: hay un **segundo escritor** de `itemStatus:'aprobada'` (`respond`, rama accept, `:2081-2084`) que **no lleva el término**. La puerta del dinero aguanta (`isPayable` falso), el daño sería de mercancía. La frase, además, **prohíbe la guarda que lo cerraría**. Fichar el residual con dueño.
- Marcar **`BL35-D7/D8/D9` como resueltas** (están implementadas y siguen diciendo «pendiente»), y añadir a **`BL35-D6`** su consecuencia de mercancía.
- **Reabrir `BE-1`** con las cinco cosas que pidió el techlead, **antes** de que disputas se vaya a otra rama.
- `BLC-D4`: la cifra caducó (dice 6.154 líneas; hoy **~7.236**) y su disparador se incumplió cuatro veces.
- `D3`: re-redactar el disparador como *«cualquier edición que toque una de las dos escaleras sin tocar la otra»*. Falta test del backstop.
- **M-1 (QA):** `expect([200,201])` laxo en `buylist-cycle.e2e-spec.ts:816`; §M5-C hace el `200` normativo.
- Ningún camino trata **`P2034`/`40001`**: seis transacciones `SERIALIZABLE`, cero reintentos, `500` opaco en un verbo de dinero cuyo remedio correcto es «reintenta».
- La doctrina **§4.39(z)** tiene **un adoptante de ocho candidatos**. El más fuerte sin convertir: `countBountyAcquisitionsTx`, que **escribe**.

**Frontend**
- **`mockIsPayable` se quedó en DOS términos** (`fixtures.ts:1261-1263`) y `receivedAt` **no existe en `frontend/src`**. En modo mock —contra el que corre Playwright— **el botón de pagar aparece habilitado** sin recepción. Su propio docstring predijo esto.
- **I-1 (QA):** el copy de `APPROVED_PRICE_CAP_EXCEEDED` dice «cotizado × 2 o tope AML» y **`BL-40` retiró ese término dentro del ciclo**. Explicación falsa en el error que gobierna cuánto se le paga a un vendedor.
- **I-2 (QA):** `INE_REQUIRED` y `BUYLIST_LIMIT_EXCEEDED` hablan **al vendedor** («necesitas subir **tu** INE») pero ahora se emiten también en la ruta de **admin**, cuyo destinatario no puede subir el INE de otra persona.
- **M-2 (QA):** `REQUEST_NOT_RECEIVED` sin copy ⇒ inglés dentro de la UI en español. Familia de **siete** códigos M5 huérfanos preexistentes.
- La fórmula de `isPayable` en `types/contract.ts:2373` sigue con **dos** términos.
- **`DT-Gd`**: su disparador duro era *«el primer pase de frontend después de que la rama fusione»*. **Ya disparó.**

**Arquitecto**
- **Corrección de seguridad al contrato (§M5-P):** el eje 2-b **NO adelanta** la purga del INE, la **RETRASA** ⇒ el riesgo real es **sobre-retención de PII (LFPDPPP)**, no pérdida de evidencia.
- `BL-44`: el barrido de retención **salta el perfil entero** con `openCount > 0`, así que **una sola solicitud eterna congela la purga de TODAS las identificaciones de esa persona**, incluidas las de solicitudes ya pagadas. `D50` **no lo cierra**.
- `BL-36` residual, `BL-42` camino 3.

**Devops**
- **`purge-synthetic-poc-data.sh` no puede completarse**: **verifica con un predicado más ancho del que borra** (cuenta como «del PoC» actividad de usuarios del fixture) ⇒ se niega y deshace. Misma familia que B-1.
- **Sugerencia de seguridad**: comparar también el **hash de árbol**, no solo el commit, para distinguir *«cambió el commit»* de *«cambió el código»* — un commit de solo-docs pone hoy el gate en rojo sin motivo.
- ⚠️ **Migración fuera de orden**: `m46` está fechada el **1 de septiembre** y producción ya corrió la del **2**. Comprobar **antes** del despliegue, no durante.
- Pendiente de antes: runbook de cut-over (el `SELECT` del censo del paso 6), smoke de MinIO que se auto-salta.
- ⚠️ **`STAGING_API_URL` lo tiene que cargar el humano.** Sin él el gate avisa; **promoviendo a prod, falla**.

**Seguridad**
- **`SEC-B2` [Media]** — `verify` sobre una **oferta viva** deja al vendedor **atrapado**: no puede aceptar ni declinar (`409`), la fila **no caduca**, **ningún verbo la devuelve**, y **su portal le sigue mostrando la cuenta atrás**. Alcanzable por el rol de menor confianza. **Disparador: cerrarlo ANTES de operar con vendedores reales.**
- **`BL-41`** cerrada como **retirada por producto**, no implementada. La aceptación del riesgo pide **cuatro condiciones** (§8 de `SECURITY_NOTES.md`).

---

### 3 · Decisiones que esperan al humano

- **Preguntas 36, 37, 39, 42, 43, 44** del product-owner, todas **con supuesto** y ninguna bloqueante.
- **44 (CEP del SPEI)** — ⚠️ **no verificada por nadie**. Antes de construir nada hay que responder: **¿qué se hace cuando el CEP muestre un nombre distinto, con el dinero ya enviado?** *Un registro que nadie sabe leer no es mejor que no tenerlo.*
- **El umbral del INE (MX$3,000) es un dial editable en M10**, no está clavado. **Su piso probablemente lo fija la ley** (actividades vulnerables) ⇒ consulta legal pendiente, junto con **guardar identificaciones de gente a la que nunca se le compra**.
- **El cotejo real INE↔titular es un paso operativo**: quién lo hace y en qué pantalla. Hoy **no existe en ningún flujo**.

---

### 4 · Otros streams — NO en esta rama

- **`disputes` [Media, «Órdenes y dinero»]** — `resolve()` sin guarda ni idempotencia en las dos ramas; el job de deadline hace **read-then-write** (una disputa resuelta vuelve a la cola y se resuelve dos veces). **No desembolsa** (el importe solo se interpola en texto), y por eso es Media y no Alta: **la mitigación real es la bitácora, no el código**. `BE-1` declara resuelto lo que no existe.
- **Criterio 128(b)** — alta de usuario en back-office sin celular. Va al **arquitecto primero**.
- **M-49** — buylist de graduadas. Proyecto nuevo, arranca en **product-owner**.

---

### 5 · Lo que NO está verificado (decirlo, no asumirlo)

- **Producción no está medida** para ninguno de los conteos pre-merge. *Cero local no es cero.*
- **El workflow E2E real en CI nunca se ha corrido** en esta rama.
- ⚠️ **La suite Playwright NO se puede correr reutilizando servidor** — su configuración lo prohíbe por diseño. Hay que usar `E2E_BASE_URL` + `E2E_REAL=1`. **Quien reporte «E2E verde» habiéndola corrido de la otra forma, midió mocks.**
- Correos reales, barridos con reloj adelantado, subida de INE de punta a punta (sin MinIO) y DAST contra staging: **fuera del alcance del entorno**.

---

### 6 · Método — lo que costó caro esta sesión

**Nueve diagnósticos falsos por medir mal**, tres del orquestador. El patrón fue **siempre el mismo**: concluir desde un `grep` sin abrir el contexto del match.

Y el patrón de fondo, que es el que explica los cuatro agujeros de dinero: **nadie verificaba que el código cumpliera lo que `PROJECT.md` promete**. Aparecieron **cuatro veces** — pago sin recepción, topes sin evaluar al ofertar, la cota que rechazaba lo prometido, y un control entero (el cotejo INE↔CLABE) que estaba escrito en **18 sitios** y no existía en ninguno.

Tres reglas que salieron de ahí y que conviene mantener:
1. **§4.39(ad.2)** — antes de declarar el término de un control, **identificar la FUENTE de cada operando**. Un predicado con un operando que ningún flujo produce **no es un control incompleto: es un control que no existe, escrito en forma de control**.
2. **§4.39(z)** — un tipo que **nombra** la intención no la **impone**. Toda afirmación de «esto ahora falla en compilación» se mide con control **positivo Y negativo** antes de escribirse.
3. **Un gate que no comprueba qué código sirve no es un gate.** Pasó **tres veces** en un día; ahora `./scripts/stack-native.sh verify:head` se niega a mentir.

---

Lista viva de lo que **falta** en el producto. Cuando algo se cierra, se mueve a «Hecho
(referencia)» al final o se borra. Añade nuevos como `P-#`. Última limpieza: **2026-08-22**.

---

## Listo en `main` — esperando «publica»

Doble veredicto por-stream aprobado; mergeado a `main` (`6c5763b`). Se despliega a producción con «publica».

- **Endurecimiento inventario/sellado (2026-08-23, doble veredicto QA+techlead APROBADO + E2E ciclo completo):**
  El gate E2E pre-publicación (stack levantado, 63+ capturas) verificó operativo de punta a punta: comprar
  (settle certificado por suite de integración con webhook Stripe firmado; pago real staging-only), vender
  (buylist con CLABE cifrada), **admin intake→publicar** (venta→SPEI→inventario a costo real→«N+1 en stock»),
  y **subir sellado**→publicar→visible en Compra. Cierres: **BLOQ-1** (el alta por lote perdía el costo de
  compra → P&L; ya persiste), **BLOQ-2/2a/2b** (regresión «Tropius» muerta en M1›Sellado, «Mis piezas» y
  cola M2), **BLOQ-3** (el binder cuenta solo singles; el sellado no infla conteos), **IMP-1** (alta sellado
  sin dead-end vía `effectiveMarketCents` gateado), **IMP-2** (badge en vivo), **IMP-A** (cotizador ya no
  crashea por cantidad absurda), **IMP-B** (M5 deja convertir tras pagar), **IMP-C** (el override manual del
  sellado sobrevive al dial off; bucle roto), **IMP-D** (el **T2=25%** de P-34 entra en vigor vía reshape de
  datos), y la **cola M2 del sellado a 1 sola fila resoluble** por pieza. Contratos **v1.41/v1.42/v1.43**,
  **migración M-40** (`PendingPriceEntry.sealedProductId`, aditiva). Money-safe en todo el recorrido (sin
  precio → pendiente, nunca $0). *(Deuda no bloqueante anotada: D-1 cascada display duplicada, D-2
  `resolveAnchorCardId` duplicado money-adjacent, D-3 saneo de pendientes legacy.)*

- **Deuda saldada (2026-08-23, doble veredicto QA+techlead APROBADO):** backend H-P38-4 (upsert atómico
  del sync sellado), P-34 H5 (`mega`/`blackwhite` premium), P-34 H4 (invariante premium→pct testeado),
  **P-30 H2 cierre completo** (productores y consumidores comparten `variantKey()` + guard de round-trip);
  frontend H-P38-5 (alta sellado sin `cardId` falso), Cotizador H1/H3/H4 (layout CSS, sombreado «En el
  carrito» en teja separada, doc drift). Todo display/UX/refactor, money-safe, sin cambio de contrato.
  *(Deuda aún diferida: MK-D6, FE-2 «desde $X», DEUDA-tiers-3, P-30 H3, P-34 H3, SB-D3 (~6 sitios
  hand-rolled de otros módulos), deps + hardening auth B-1/B-2/B-5, re-seed snapshots, M-1 aceptado.)*

- **P-38** · **Módulo `SealedProduct`** (cura raíz de SB-D5): descarga presentaciones por set (ETB/UPC/
  Booster Bundle/box/blíster), alta = **seleccionar** con identidad real (adiós «Tropius sealed»), sync
  **1 set→N grupos** (absorbe promos/colecciones), precio en vivo + **manual** (vault_operator, auditado),
  soft-delete. **Migración M-39 + backfill** que cura el ETB→Tropius. Cascada de display cableada en
  Compra/Bóveda (H-P38-1). Contrato v1.39.1. *(Deuda no-bloqueante H-P38-2..6 en TECH_DEBT; precio manual
  por vault_operator marcado para fase de seguridad por release.)*
- **P-37** · IVA a **un solo dial**: se retira `STRIPE_FEE_IVA_PCT`; el gross-up de Stripe deriva de
  `IVA_PCT/100` (idéntico al centavo). Contrato v1.40. Money-safe.
- **P-41** · cotizador del home surtía `pageSize:5` (Pitch Black quedaba fuera) → **pageSize 20 + «ver
  más»**; + **orden global por `set.releaseDate desc`** (sets nuevos primero, ya no uuid aleatorio).
- **P-42** · cotizador: **carrito fijo a la derecha** en desktop (sticky) + **sombreado** «En el carrito».
- **P-43** · click en la carta → **pop-up de detalle** con imagen grande (cierra por backdrop + Esc).
- **P-44** · **rareza** visible en tejas de catálogo/cotizador/ficha/binder admin+bóveda.
- **P-39/P-40** · foto HD en el featured/ficha + etiqueta de **acabado**.
- **P-36** · stepper de baja rápida: botones disabled ya no se ven «encendidos» al hover.

**Al publicar (devops/Railway) — runbook en `DEVOPS_NOTES.md §29`, orquestado por `scripts/post-deploy.sh`
(idempotente; el paso 4 es opt-in y PARA si `publish-all` falla, conservando el cuerpo para diagnóstico):**
1. `prisma migrate deploy` → **M-39** (SealedProduct) + **M-40** (`PendingPriceEntry.sealedProductId`) +
   **M-41** (P-48: `pricing_curve`, `priceBasis`, `PendingPriceEntry.reason`, instrumentación), todas aditivas.
2. `ts-node prisma/backfill-m39-sealed-product.ts` — cura ETB→Tropius (idempotente).
3. `unify-rarities` — cosmético del editor M2. **Ya NO es prerrequisito de nada**: el guardarraíl premium
   usa `isPremiumCanonicalRarity()`, que acepta rareza cruda o canónica (verificado por devops).
4. **Cut-over P-48 (`RUN_PUBLISH_ALL=1`, opt-in)** — `publish-all` re-resuelve el precio con la curva.
   NO es migración de dinero: el precio de venta se resuelve en lectura, así que repriciar es re-resolver,
   nunca un `UPDATE` masivo. Idempotente por `batchKey` (default `p48-cutover-v2.0`).
5. **Diagnóstico de la cola por razón** — `no_market` vs `premium_at_floor`. Línea base esperada ≈3 de
   cada 333 (`ARCHITECTURE §4.36.9c-3`). Si `premium_at_floor` sube con `no_market` plano ⇒ piso mal
   calibrado; si suben los dos ⇒ feed degradado y **no** hay que tocar el piso.
6. *(D-3, no bloqueante)* si aparecen filas de sellado huérfanas en la cola M2 de altas previas al fix →
   barrido puntual (deuda backend registrada).
7. Por cada set: «Sincronizar» trae presentaciones (requiere egress real a `tcgcsv.com`).

> **Los cinco settings retirados por P-48 quedan INERTES, sin `DELETE`** (`sales_price_rules`,
> `buylist_price_rules`, `pricing_tier_map`, `sales_price_fallback_pct`, `buylist_price_fallback_pct`).
> Es deliberado: borrar config en el mismo paso que cambia la matemática mata el diagnóstico y el rollback
> barato. Ojo con `sealed_spread_fallback_pct`: **se parece pero NO es una de las cinco** — el sellado sigue
> vivo y fuera de la curva.
>
> **Orden entre releases (decisión del humano, pendiente):** `main` va adelante con **P-47** (flip a
> `tcgcsv_singles`), que cambia la **fuente** del mercado; P-48 cambia la **matemática** que se le aplica.
> Encender ambos en la misma ventana deja indiagnosticable cualquier movimiento de precio. Devops recomienda
> serializar.
> **Antes del deploy:** snapshot/PITR de la Postgres de prod (única vía de rollback fino del dinero del paso 3).
> **Rollback:** migraciones aditivas → redeploy del commit anterior; backfills idempotentes/no destructivos.

---

---

# PENDIENTES CERRADOS (verbatim)

#### ~~P-54 · 🎨 Logos de expansión en el índice de sets~~ — ✅ HECHO Y EN PRODUCCIÓN (2026-09-08)
- Verificado: `SetPlate.tsx` pinta `logoUrl`, con el caso `null` tratado como normal y permanente (no como carga). El humano lo confirmó en vivo. *(Texto original abajo, conservado por el histórico.)*

<details><summary>original</summary>

#### P-54 · 🎨 Logos de expansión en el índice de sets (en vez de los títulos en texto) — 0% implementado
- **Pedido del humano:** que el índice de sets muestre **el logo de cada expansión**, no su nombre en texto.
- **Lo que SÍ existe (todo documental, ya en `main` y desplegado como docs):**
  - `docs/ARCHITECTURE.md` **§4.39** (v1.52-set-logos) — marcada **NORMATIVO**: persistir `CardSet.logoUrl`
    y `symbolUrl`, migración **M-47 aditiva pura**, sin backfill (se puebla por re-sync), servidas desde el
    mismo host que ya sirve el arte de las cartas ⇒ cero acción de devops.
  - `docs/API_CONTRACT.md` **v1.52** — `logoUrl: string | null` declarado en el DTO de set y en 4 endpoints.
  - `docs/DESIGN_SYSTEM.md` **§24** (v2.8) — la «placa de tinta» `#1A1A18`, con **monograma serif** cuando el
    set no tiene logo (R4: sin logo no hay hueco ni pulso eterno).
- **🔴 Lo que NO existe — nada de código:**
  - `backend/prisma/schema.prisma` **no tiene** `logoUrl` ni `symbolUrl`. La última migración es `m43`;
    **M-47 nunca se creó ni se aplicó**.
  - `grep logoUrl backend/src frontend/src` ⇒ **cero coincidencias**. Ni ingesta, ni DTO, ni componente.
- **⚠ Por qué esto importa más que un pendiente normal:** el contrato **declara un campo que la API no
  devuelve**, y §4.39 está marcada NORMATIVO. Por la regla de conflicto del equipo el contrato manda sobre el
  código, así que hoy cualquiera —humano o agente— que lea `API_CONTRACT v1.52` va a creer que `logoUrl`
  existe. Es exactamente la clase de defecto que esta sesión persiguió todo el tiempo: **una afirmación más
  fuerte que la realidad**. Mientras no se construya, o se construye o el contrato debe decir «declarado, no
  implementado».
- **Trabajo pendiente, por dueño:**
  - **(backend)** migración M-47 (dos columnas nullable en `CardSet`) + persistir `images.logo`/`images.symbol`
    en el sync de metadata + exponer `logoUrl` en los 4 endpoints del contrato v1.52. `symbolUrl` se persiste
    y **no se expone** (§4.39.5).
  - **(frontend)** la retícula de §24: placa de tinta, monograma serif de respaldo, sin pulso cuando no hay logo.
  - **(devops)** nada. §4.39.7 lo deja explícito: mismo host de imágenes, cero superficie nueva.
  - **Poblado:** por **re-sync**, no por backfill — no hay `UPDATE` masivo (§4.39.4).
- **Riesgo de dinero:** ninguno. Es presentación (clase P); M-47 es aditiva pura, sin `DROP`, sin `NOT NULL`.
- **Requisito abierto:** §24.13 nº1 — un dato que ux-ui dejó pedido al arquitecto. **No bloquea**: sin él la
  retícula funciona con monogramas.

#### ~~P-62 · 🏷️ Renombrar «Costo de procesamiento»~~ — ✅ HECHO (2026-09-08), y **la recomendación que traía era la EQUIVOCADA**
- **Cerrado.** El checkout dice **«Comisión de plataforma»** · *«Nuestra comisión por operar tu compra en
  TCG HUNT. Ya está incluida en el total que ves aquí.»* La clave se renombró a `checkout.platformFee`.
- ⚠️⚠️ **Lo que esta ficha recomendaba era la opción (b), «Comisión por procesamiento de pago», con el
  argumento de que “quita lo feo sin cambiar lo que dice”. Esa opción está DESCARTADA, y no por
  preferencia:** el humano informó (2026-09-08) que **trasladar al cliente la comisión del procesador es
  ilegal en México**, así que «no cambiar lo que dice» era exactamente lo que NO se podía hacer. Queda
  escrito para que nadie la reabra leyendo la recomendación vieja.
- **Y el problema nunca fue el nombre: era la frase.** El texto viejo declaraba por escrito, en la
  pantalla de pago, que trasladamos ese costo. Se borró entera; la nueva **no afirma nada jurídico y
  tampoco lo niega** — una negación defensiva introduce el tema y sigue siendo una afirmación que habría
  que sostener.
- ⛔ **Lo que NO se tocó, y no se toca:** los rótulos de Stripe del back-office (diales de M10, línea del
  P&L de M7). Ahí Stripe **sí** es un costo nuestro y nombrarlo es lo honesto. **Un barrido con `grep`
  de «Stripe» rompe la contabilidad del panel** — hay un candado que lo caza.
- 🕐 **Pendiente del humano, con disparador DURO:** **no tiene abogado todavía**. Ese texto de cliente
  **debe revisarse con abogado antes de crecer en volumen**. Ni el equipo ni el orquestador escriben
  afirmaciones jurídicas mientras tanto.

#### ~~P-63 · 💱 Falta `BANXICO_SIE_TOKEN`~~ — ✅ CERRADO (el humano lo midió, 2026-09-10)

**El humano reporta: «ya actualiza solo».** Su sistema, su observación — y hay mecanismo que la explica,
verificado por el orquestador en el árbol:

`backend/src/modules/pricing/fx.service.ts:437`
```ts
const token = this.config.get('BANXICO_SIE_TOKEN') || this.config.get('FX_API_KEY');
```

⇒ **El código acepta DOS nombres de variable.** Con `FX_API_KEY` puesta, el refresco consulta a Banxico
con normalidad y `BANXICO_SIE_TOKEN` no hace falta.

> ⚠️ **La lección, y es más fina que las cinco anteriores:** este pendiente **no afirmaba algo falso —
> afirmaba media verdad**. Nombraba una sola de las dos variables que el código acepta, así que
> cualquiera que hiciera `grep BANXICO_SIE_TOKEN` en la configuración concluía «falta» **y tenía razón
> sobre esa cadena**. El defecto no era el dato: era el **predicado**. Un pendiente que dice «falta X»
> cuando la condición real es «falta X **o** Y» manda a alguien a resolver un problema que no existe.
>
> **Regla que se lleva a O-5:** un pendiente que afirma la ausencia de una variable, una clave o un
> fichero **nombra el predicado completo**, no un ejemplo de él. Se comprueba leyendo el código que lo
> consume, no la lista de configuración.

**Sexto pendiente rancio de la semana** (tras P-45, P-74, P-47, el corte de fecha del catálogo, y las
claves de prueba de Stripe que llevaban tres días puestas).

**Queda vivo, y es otra cosa:** `admin.service.ts:1289` cita `D-OPS-1` como abierta con la premisa
*«sin `BANXICO_SIE_TOKEN` el refresco no escribe fila»*. Esa premisa arrastra el mismo predicado
incompleto ⇒ **hay que re-medirla antes de enrutar trabajo desde ella**. Dueño: backend.

<details><summary>texto original (falso desde 2026-09-10)</summary>

#### P-63 · 💱 Falta `BANXICO_SIE_TOKEN` — el tipo de cambio no se actualiza
- **Medido en los logs de producción**, repetido: *«Sin `BANXICO_SIE_TOKEN`: fx-refresh no puede
  consultar; usa override/último valor»*. Los precios de mercado vienen en USD y se convierten a
  MXN: **sin token el tipo de cambio se congela** en el último valor o en el manual.
- No rompe nada hoy, pero **si el peso se mueve, cotizas compra y venta con un tipo viejo**.
- **Rol dueño:** devops (variable de entorno) — el token lo obtiene el humano de Banxico.

</details>

</details>

#### ~~P-64 · 📄 `HANDOFF.md` desactualizado~~ — ✅ HECHO Y EN PRODUCCIÓN (2026-09-08)
- devops barrió el fichero entero, no solo las cinco líneas reportadas. Verificado: las dos menciones que quedan del dominio viejo son la nota explícita de que está **RETIRADO**. Y dejó fijado que el nombre interno `tcg-vault-mx` **sí** es correcto — la trampa del siguiente que haga ese grep.

<details><summary>original</summary>

#### P-64 · 📄 `HANDOFF.md` desactualizado — dice un dominio de correo que ya no es
- Afirma que el dominio verificado en Resend es `tcgvaultmx.com`; **el que se usa y está verificado
  es `tcghunt.mx`** (medido en los logs y en Resend). Misma clase que los ocho tachones de D52: un
  documento afirmando un estado que la realidad dejó atrás. **Rol dueño:** devops.

</details>


#### P-74 · 👥 Crear operadores y cambiar su contraseña desde admin — ✅ YA EXISTE (verificado 2026-09-10)
- **Lo que pidió el humano (2026-09-10):** *«que super admin pueda cambiar contraseña de operador y agregar
  mas usuarios operadores desde admin»*.
- ✅ **Las dos cosas están construidas y funcionando. Medido antes de anotar nada:**

  | Lo que pidió | Dónde está | Qué hace |
  |---|---|---|
  | **Crear operadores** | **M6 → «Crear usuario»** (`M6View.tsx:148` y `:468`) · `POST /admin/users` (`admin.controller.ts:86`) | Alta por rol, con selector que ofrece los **tres** roles del sistema — `customer`, **`vault_operator`** y `super_admin` (`M6View.tsx:55`, `CREATE_ROLES`). La contraseña temporal se enseña **una sola vez**. |
  | **Cambiar su contraseña** | **M6 → botón con icono de llave** (`M6View.tsx:425`) · `POST /admin/users/:id/reset-password` (`admin.controller.ts:193`) | Genera una temporal de **alta entropía** (18 bytes → 24 caracteres, `admin.service.ts`), marca `mustChangePassword` y **revoca las sesiones vigentes** — el guard y `/auth/refresh` rechazan la versión previa. |

- ⇒ **No hay nada que construir.** Y la contraseña **no la elige el súper-admin**: el sistema genera una
  temporal y obliga a cambiarla al entrar. Eso es **mejor** que lo que se pidió, no peor: el súper-admin
  nunca llega a conocer la contraseña definitiva del operador.
- 🔴 **Pero el hallazgo real es que el humano no sabía que existía**, y eso NO es un detalle: es
  **descubribilidad**, y es exactamente lo que **`P-66`** encontró al revisar el panel («zombies y temas de
  navegabilidad», veredicto RECHAZADO). ⇒ **Se anota como munición de `P-66`, no como trabajo nuevo.**
  Una función que existe, funciona, está bien hecha y **nadie encuentra** rinde lo mismo que una que no
  existe.
- **Rol dueño:** ninguno para construir. **ux-ui/frontend dentro de `P-66`** para que se encuentre.


#### P-76 · 🔁 Ocho botones de sincronizar, y el más visible miente — ✅ CERRADO EN PRODUCCIÓN (release `c13f417`, 2026-09-11; el dueño vio los 3 botones) · antes: EVALUADO (ux-review, 2026-09-10) · **VEREDICTO: RECHAZADO**

> **DECISIÓN DEL HUMANO (2026-09-10), literal:** *«Backfill nunca forzar si varias veces, importar
> sets nuevos deberia de traer los nuevos no los viejos y es movible conforme vaya pasando el tiempo,
> sincornizar set deberia hacer las dos imagenes y precios solo se ocupa si se ve un error en algun
> set especifico»*.
>
> Cierra las tres preguntas de ux-review. Quedan **tres acciones**, no ocho:
> 1. **Importar sets nuevos** — solo los nuevos, con corte de fecha **móvil** (el mecanismo del corte
>    lo decide el **arquitecto**; ¿ventana rodante interna o dial editable en admin?). Hoy
>    `catalog-sync.service.ts:594` importa TODO lo que falte, sin filtro.
> 2. **Sincronizar todo (forzar)** — se conserva: la usa varias veces.
> 3. **Sincronizar este set** (por fila) — hace **imágenes Y precios**, siempre las dos. Es
>    herramienta de **reparación**, para cuando un set específico se ve mal. Hoy esa acción existe
>    (`catalog.fullSyncMenuItem`) pero está **escondida en el menú ⋯**, mientras el botón grande de la
>    fila es el que no escribe precios.
> 4. **«Backfill» se elimina** — nunca la ha usado.
>
> **AMPLIACIÓN DEL HUMANO (2026-09-10), literal:** *«el corte de fecha que automático, estar moviendo
> cosas manuales deja a que se rompa algo por falta de cuidado o supervisión»*. ⇒ El corte **no es un
> dial que alguien mueve**: se mueve solo. Mismo criterio que el arquitecto aplicó hoy en `I-PP5`
> («si la paridad hay que recordarla, no es una paridad»), al que el dueño llegó por su cuenta.
>
> ⚠️ **Hallazgo del orquestador que corrige lo que le dije al dueño:** el corte de fecha **ya existe y
> ya funciona** — `SettingKey.CATALOG_SYNC_FROM_DATE`, seed `'2024/01/01'`, validador `yyyy/MM/dd`,
> expuesto como `catalogSyncFromDate` en `GET/PUT /admin/settings` y editable sin redeploy. **Cuarto
> caso de la semana** de algo dado por pendiente que ya estaba hecho (tras P-45, P-74 y P-47).
> El defecto real es mucho más chico: hay **dos** caminos de import masivo y **solo uno honra el
> dial** — `sync()` (`catalog-sync.service.ts:346-351`) **sí** filtra; `syncAll()` (`:736`) **no**, y
> `syncAll()` es justo el que está detrás del botón «Importar sets nuevos» que usa el dueño.
> `backfill()` (`:516`) es un tercer camino y ux-ui lo retira.
>
> **Enrutado como `R6` al arquitecto (2026-09-10)** junto con R2 y R5. Cuatro cosas que debe resolver
> y que NO se pueden asumir:
> - **El modo de fallo nuevo:** un corte fijo es estable y auditable; **uno móvil deja caer sets fuera
>   de rango en silencio**. Un set publicado hace N+1 meses y nunca importado se vuelve inalcanzable
>   por el botón de rutina, sin aviso. La escotilla existe (`DESIGN_SYSTEM §32` permite importar un
>   set individual desde su renglón aunque no esté importado) **pero solo funciona si el renglón se
>   sigue viendo** — hay que verificar que el corte no oculte también la fila.
> - **`releaseDate` ausente:** el filtro es `(s.releaseDate ?? '') >= from` ⇒ un set **sin fecha
>   compara como cadena vacía y queda SIEMPRE fuera**, en silencio. Nadie ha decidido esa semántica;
>   simplemente cae. Por la regla 9 del §0-B.3 hay que declararla una vez.
> - **¿Sobrevive el dial?** Si `CATALOG_SYNC_FROM_DATE` queda como anulación manual sobre la ventana
>   automática, habría **dos** fuentes para «desde cuándo es nuevo» ⇒ regla 8: decir cuál gana, una
>   vez, en un sitio.
> - **Que se vea:** `§32.3` ya exige que la fecha del corte sea visible. Con corte automático sigue
>   siendo obligatorio — un automático invisible es peor que un manual visible.
>
> **Y `force`:** hoy se lleva `[...remote]` entero, sin filtro. Backend debe **declarar** si «forzar»
> respeta el corte o lo ignora. El dueño usa «forzar» varias veces; si empieza a arrastrar sets de
> 2010 se va a notar.
>
> **Enrutado el 2026-09-10:** **ux-ui** (patrón de §19 + norma de honestidad del aviso + resolver la
> copia muerta de los `*Hint`) · **backend/catalog** (los dos contadores mentirosos D1/D2 + MEDIR el
> corte de fecha, sin implementarlo) · **arquitecto** (decidir el mecanismo del corte, pendiente:
> está ocupado con la contradicción del seed del dial) · **frontend** (implementar tras ux-ui).

- **Pedido del humano (2026-09-10):** *«revisar tambien cuantos botones tenemos de sincronizar, valdría la
  pena dejar meter nuevas colecciones, sincronizar set específico y sincronizar todo, evalúalo»*. Nace de
  que **`P-72` le costó un intento real**: corrió «el sync» y no pasó nada.
- **Medido: son OCHO acciones manuales de sync en M2** (más una en M1 › Sellado), y **dos de las ocho ya
  corren solas** (el barrido de metadata diario y el de precios 2×/día). La celda de acciones ocupa
  **459 de 926 px** de la tabla: **la mitad de la tabla es botonera**.
- 🔴 **B1 · El botón visible de la fila no hace lo que el operador necesita, y su éxito lo oculta.**
  «Re-sincronizar» no escribe precios (`catalog-sync.service.ts:816`, la compuerta `firstImport || force`) y
  responde en **verde** *«Sync encolado: 1 set(s) (job job-7911)»*. Cuatro defectos, **tres verificados por
  el orquestador**:
  1. **No se encoló nada:** `sync({setId})` es **síncrono**; cuando el banner aparece el trabajo ya terminó.
  2. **El «1» no cuenta nada:** `return { imported: true, cardCount }` (`:819`) — `imported` es un **literal
     fijo**. ⇒ **siempre dice 1**, se haya escrito algo o no.
  3. El `jobId` es un `Date.now()` **sin ningún sitio donde consultarlo**.
  4. El banner aparece **675 px por debajo del botón, en otro grupo**: tras el clic, el operador **no ve
     ningún feedback en su viewport**.
- 🔴 **B2 · Verde con TODO EN CERO.** Si el set no resuelve su grupo TCGCSV, el backend devuelve
  `ok:true, 0 productos, 0 precios, pending:0, reachable:true` ⇒ el banner sale **verde**. Y peor:
  `cardsProcessed = localSet._count.cards` (`catalog-sync.service.ts:366`) — **el total en la base, no lo
  tocado** ⇒ se lee *«191 cartas procesadas · 0 precios»* como trabajo hecho. **Verificado.**
- 🔴 **B3 · La explicación EXISTE y no se pinta.** `fullSyncHint` dice literal *«Importar/Re-sincronizar solo
  trae metadata y cartas (no refresca variantes ni toca precios)»* — la frase que habría evitado el
  incidente. **Verificado: las claves `*Hint` están en `es.json` y tienen CERO consumidores en
  `frontend/src/`.** Es copy muerto. **Mismo patrón que `P-74` invertido:** allá lo construido no se
  encuentra; aquí **lo visible engaña y la verdad está escrita donde nadie la ve**.
- ✅ **Sobre la propuesta de tres: SÍ, CON CAMBIOS.** Las tres intenciones son las correctas —traer
  colección · actualizar este set · actualizar precios de todo— más **una de rescate plegada**. De 8 a 4.
  **Tres condiciones sin las cuales tres botones fallan igual que ocho:**
  1. **La acción por set debe DEGRADAR, no abortar.** Hoy «Sync completo» aborta en fase 1 si pokemontcg.io
     no responde y **nunca llega a precios**; «Variantes + precios» existe justo para ese caso. Un solo botón
     tiene que hacer cartas→acabados→precios y, si falta una fuente, **seguir con el resto y decirlo**. Es
     composición de contrato ⇒ **arquitecto**.
  2. **El camino de precios debe escribir POR ACABADO** — si no, el botón consolidado repite el silencio de
     hoy. Es la **Parte 4 de `P-47`**, sin marcar hecha.
  3. **Cada resultado debe decir números y quedar JUNTO al botón.** Con **cero escrito ⇒ advertencia, nunca
     verde**.
- ⚠️ **Lo que NO se debe perder al consolidar** (ux-review lo enumeró y es la parte que importa): la
  **elección del set** en la fila; la **reparación con pokemontcg.io caída**; y las **cartas nuevas y logos**
  que solo trae el camino de catálogo. **Una consolidación que quita una capacidad usada es peor que ocho
  botones.**
- 🔗 **Cruce con `P-66`:** aquel midió M2 como «7.986 px, 11 secciones y 61 botones» pero **no entró a la
  zona de sync**. Esto es el zoom sobre esos últimos ~1.000 px. ⚠️ **Y cambia el rol dueño respecto a
  `P-66`·I5:** aquí `CatalogSyncSection.tsx` **CUMPLE `DESIGN_SYSTEM §19` al pie de la letra**. El problema
  **no es que frontend se desviara: es que la especificación §19 produce esta experiencia.** ⇒ **El dueño
  del arreglo es ux-ui, no frontend.**
- **Tres preguntas al humano antes de mover nada:** (1) ¿ha usado alguna vez «Backfill» o «Re-sincronizar
  todo (forzar)»? (2) ¿quiere sets anteriores a 2024 en el catálogo? (3) cuando dice «sincronizar el set»,
  ¿espera que cambien nombres e imágenes, los precios, o las dos cosas?
- ⚠️ **Riesgo destapado que NO es de UX:** «Importar sets nuevos» **no importa los nuevos: importa TODO lo
  que falte**, sin filtro de fecha (`catalog-sync.service.ts:594`). Con el catálogo parcial, un clic dispara
  la historia completa del proveedor. **Decisión de alcance ⇒ product-owner/arquitecto.**
- **Rol dueño:** **ux-ui** (redefinir §19 por intención) → **frontend** · **backend** (el DTO de resultado:
  `imported` fijo, `cardsProcessed` engañoso, jobId ficticio) · **arquitecto** (la degradación y el alcance
  de «importar todo»).


#### P-47 · 💰 El mercado se aplana a todos los acabados (normal = reverse holo = holofoil) — ✅ CERRADO (confirmado por el humano, 2026-09-10)

> ## ✅ MEDIDO Y CERRADO — el dial en producción dice `tcgcsv_singles`
>
> **2026-09-10.** El humano leyó el dial en el panel **M10** («proveedor de la ingesta masiva de
> precios») y reporta **`tcgcsv_singles`**. Es **lectura directa, no inferencia**: cierra la duda que
> QA dejó abierta.
>
> **Consecuencia:** el barrido de precios **por-acabado** (normal / reverse holo / holofoil, cada uno
> con SU precio de mercado) **lleva corriendo en producción desde el 2026-08-28**, unas dos semanas.
> El aplanamiento que este pendiente describía **ya no ocurre**. Las Partes 1, 2, 3 y 4 están todas
> hechas y desplegadas.
>
> **Lo que este cierre NO cierra — dos cosas quedan abiertas y se mueven a su propio sitio:**
>
> 1. 🔴 **P-53 (disco/WAL) es ahora el riesgo vivo, no P-47.** Las **28,559 filas/día** que escribe el
>    barrido son los ~13 MB/día que llenaron la base. Ya no es una hipótesis sobre quién escribe:
>    sabemos que es el barrido y sabemos que seguirá escribiendo todos los días. La columna
>    `evidenceDate` ya existe en el esquema y **nadie la escribe ni la lee** — es el sitio natural
>    para distinguir «el precio no cambió» de «el proveedor no respondió», que es lo que permitiría
>    dejar de escribir una fila diaria por producto aunque el precio sea idéntico.
> 2. 🟠 **La brecha de gate de `debb0c3` (BL-25) ya no es hipotética.** Ese commit añadió
>    `triggerPublishForVariants` a `ingestSinglesForSet` el 2026-09-01: **el barrido auto-publica
>    piezas**. Está en producción y corriendo AHORA, y el triple veredicto de `DEVOPS_NOTES.md` §28.1
>    es del **2026-08-24**, anterior. `grep BL-25` en `PENDIENTES.md`, `SECURITY_NOTES.md` y
>    `TECH_DEBT.md` = 0 resultados. Decisión pendiente del humano: **¿se re-gatea a posteriori?** No
>    es «¿aprobamos el deploy?» — el deploy ya pasó.
>
> **Lo que ya no aplica de lo escrito abajo:** el análisis de «riesgo del flip» (qué pasaría el día
> que se active) es **retrospectivo**: el flip ya ocurrió y no consta incidente. Se conserva por dos
> razones: (a) documenta que el rollback **no es máquina del tiempo** —las filas `tcgcsv_singles` no
> se borran, y para reverse_holo/holofoil son las únicas candidatas desde `9c3eb3e`, así que ganan
> para siempre congeladas en su último valor—; y (b) porque los cuatro `SELECT` que QA dejó siguen
> siendo la forma de medir la cobertura real del barrido, que **nadie ha medido todavía**.
>
> **Los seis hallazgos de QA siguen abiertos y enrutados** (ver abajo). Dos cambian de urgencia con
> esta confirmación:
> - **BLOQUEANTE-1** sube de prioridad: con seed legacy en CI/staging y `tcgcsv_singles` en
>   producción, **el DAST y los E2E de staging validan un barrido distinto al que corre en prod**.
>   Enviado al arquitecto como dato medido.
> - **IMPORTANTE-3** (`resolveGroupId` devuelve `null` con nombres de set ambiguos) deja de ser
>   teórico: **si hoy hay un set así, lleva dos semanas sin repreciarse y solo dejó un `warn` en
>   logs**. Nadie se enteraría. Backend lo tiene.

> **QA midió el 2026-09-10 y esta nota afirma un estado que ya no es cierto. Tercer caso de la
> semana, tras P-45 y P-74.**
>
> - **Parte 3 (el provider por-acabado): TERMINADA y YA EN PRODUCCIÓN.** Su historial completo son
>   dos commits, `73f0fa4` + `03f0e02`, ambos contenidos en `production`. Verificado por el
>   orquestador: `git diff origin/production..HEAD -- backend/src/modules/pricing/` = **vacío**. El
>   código del flip es idéntico al que ya está sirviendo.
> - **Parte 4 (el runbook de activación): TAMBIÉN EXISTE**, desde el 2026-08-24 —
>   `docs/DEVOPS_NOTES.md` §28, «Runbook de ACTIVACIÓN en PROD». Y `.env.example:444` ya trae
>   `POKEMONPRICETRACKER_FETCH_PRINTINGS=false`.
> - 🔴 **Y hay una señal fuerte de que el dial YA ESTÁ FLIPEADO en producción desde el 2026-08-28**,
>   o sea que **el automático lleva ~2 semanas corriendo por-acabado**. Razonamiento por exclusión
>   sobre una medición de prod ya registrada en P-53: prod escribe **28,559 filas/día con
>   `source='tcgcsv_singles'`**, y el ritmo saltó ×14 el 2026-08-28. Solo hay dos escritores posibles
>   de esa fuente, y el orquestador descartó el otro midiendo: las dos llamadas a
>   `runCardProductResolver` (`catalog-sync.service.ts:785` y `:817`) están **ambas** detrás de
>   `firstImport || opts.force === true`, y el cron diario corre con `force:false` ⇒ el resolver no
>   corre a diario y no puede producir ese volumen. Queda el barrido con el dial en `tcgcsv_singles`.
> - ⚠️ **Es inferencia, no lectura.** Lo cierra **una** pantalla: **M10 → dial «proveedor de la
>   ingesta masiva de precios»** (`M10View.tsx:172`), o `GET /api/v1/admin/settings` → `priceProvider`,
>   o `SELECT "valueJson" FROM "ConfigSetting" WHERE key='price_provider'`.
> - **Si está flipeado, lo que queda abierto no es P-47 sino P-53** (disco/WAL): esas 28.5k filas/día
>   son los ~13 MB/día que llenaron el disco.
>
> **Riesgo de dinero del flip, si resultara NO estar hecho (medido por QA):**
> - **Ninguna carta pasa de «con precio» a «pendiente» por falta de dato.** `getReference` y
>   `getReferencesBatch` no tienen cota de fecha: una carta sin cobertura se **congela** (queda stale),
>   no se queda sin precio.
> - El peor caso real es **entrar a la cola de revisión**: tras cada barrido,
>   `reconcilePublishedPrices` re-deriva el precio de venta de todas las piezas `listed` del set; si
>   una carta `premium` aterriza en el piso, `premiumFloorGuard` la marca `premium_at_floor`. No se
>   despublica; aparece en la cola.
> - **El rollback no es máquina del tiempo.** Las filas `tcgcsv_singles` no se borran nunca. Para
>   reverse_holo/holofoil, PPT ya no escribe (Parte 1, `9c3eb3e`) ⇒ esas filas **ganan para siempre**,
>   congeladas en el último valor del barrido. Es el residuo *bueno* (precio real por-acabado, no
>   aplanado), pero hay que decirlo antes, no después.
>
> **Estado de los candados (mutaciones de QA sobre copia aislada): 4 de 5 mueren en rojo** — incluida
> la que reintroduce el aplanamiento y la que desregistra el provider. **1 hueco real**, ver abajo.
>
> **Hallazgos enrutados el 2026-09-10:**
> - ✅ **BLOQUEANTE-1 — RESUELTO por el arquitecto (2026-09-10, rev v1.65).** Cede el **código**: el
>   seed pasa a `tcgcsv_singles`. El criterio que faltaba: *un seed money-safe debe ser **inerte** (no
>   escribe dinero) o el **primario validado**; nunca un segundo escritor con semántica distinta*.
>   `sealed_price_source='off'` es inerte y por eso su seed sí es candado; `pokemontcg_io` **corre el
>   barrido y escribe precios aplanados** ⇒ **el seed legacy no era el candado money-safe, era el
>   riesgo con el nombre del candado**. Fuente única nueva: `API_CONTRACT.md §M10-PP` (`CANON:
>   proveedor-de-precio`), invariantes `I-PP1`…`I-PP5`; razón en `ARCHITECTURE.md §4.35a`; decisiones
>   `D-PP-1` (backend) y `D-PP-2` (devops) en §9. El diagnóstico de fondo: «el provider es X» eran
>   **tres** afirmaciones con dueños distintos —PRIMARIO (norma), SEED (arranque de BD fresca) y
>   VIGENTE (fila de `ConfigSetting` de un entorno, se lee y no se cita)— y el proyecto solo tenía
>   vocabulario para una; por eso los cinco textos eran todos verdaderos y la contradicción,
>   irresoluble. Cambiar el `DEFAULT` **no puede alterar producción**: la fila ya existe allí y
>   `SettingsService.get()` solo cae al default cuando no hay fila. Enrutado: **backend** (`D-PP-1`,
>   money + zona compartida ⇒ triple veredicto) y **devops** (`D-PP-2` + runbook §28 + cron).
>   QA cierra este hallazgo solo cuando el test refleje `I-PP1` **y** una BD fresca de CI arranque en
>   el primario — no con un cambio solo documental.
> - 🔴 **BLOQUEANTE-1 (texto original) → arquitecto.** El contrato (`API_CONTRACT.md:4118-4121`) y `ARCHITECTURE.md`
>   §4.36(d) bandera 3 (NORMATIVO) afirman que el seed del dial es `tcgcsv_singles`; el código dice
>   `pokemontcg_io` (`settings.constants.ts:307`) **y hay un test que lo fija**
>   (`settings.validation.spec.ts:152`). Verificado por el orquestador. Consecuencia: toda BD fresca
>   (CI, dev, staging) arranca en el proveedor legacy ⇒ **staging valida un barrido distinto al de
>   prod**. Ojo: `DEVOPS_NOTES.md` §28.6 argumenta que el seed money-safe *debe* ser el legacy para
>   que el rollback funcione, así que no es obvio cuál cede.
> - 🔴 **BLOQUEANTE-2 → backend.** Borrar `'tcgcsv_singles'` de `PRICE_PROVIDER_VALUES`
>   (`settings.constants.ts:463`) deja **4281/4281 tests en verde**, y el dial pasaría a ser
>   infliqueable (422). Verificado por el orquestador: las 37 menciones de `tcgcsv_singles` en
>   `backend/test/` son **todas** literales de `source` en fixtures; ninguna asserta que sea un valor
>   aceptado del dial. Es la bandera nº1 de §4.36(d), la que la fusión de la curva v2 ya intentó
>   llevarse por delante una vez.
> - 🟠 **IMPORTANTE-1 → devops.** El runbook §28 es del 2026-08-24, **anterior a la curva v2**. Hoy el
>   barrido además reprecia piezas `listed`, puede abrir entradas en la cola (`premium_at_floor`) y
>   **auto-publica** piezas (`debb0c3`). Su paso de verificación no lo contempla, ni cruza con P-53.
> - 🟠 **IMPORTANTE-2 → devops.** Orden del scheduler sin ajustar (§4.35(e)(3)):
>   `scheduler.service.ts:183-185` deja el barrido a 00:00/12:00 UTC contra `fx-refresh` a las 06:00;
>   la norma pide el patrón del sellado (21:30 UTC, tras la ventana TCGCSV **y** tras FX). Impacto
>   acotado (la MXN se recalcula al vuelo en lectura), pero la norma sigue incumplida sin decisión.
> - 🟠 **IMPORTANTE-3 → backend.** `resolveGroupId`
>   (`tcgcsv-singles-bulk.provider.ts:194-206`) no tolera el prefijo de código de set — misma familia
>   que el bug de P-46 (`«SV08: Pitch Black»` vs `«Pitch Black»`). El `includes()` lo salva salvo con
>   más de un candidato ⇒ `null` ⇒ **un set entero que nunca se reprecia y no grita** (solo un `warn`
>   en logs). Ya existe `setNameCandidates` (`ppt-set-mapper:145`) que lo resuelve.
> - 🟡 **MENOR-1 → frontend.** `PhotoUploader.test.tsx:76` falla en la corrida completa (1456/1457) y
>   pasa 5/5 en aislado ⇒ contaminación entre tests. **La suite de frontend no está verde hoy.**
>
> **Brecha de gate que QA encontró y hay que decidir:** el triple veredicto de §28.1 es del
> **2026-08-24**, pero `ingestSinglesForSet` **cambió después**: `debb0c3` (2026-09-01, BL-25) le
> añadió `triggerPublishForVariants` — el barrido ahora **auto-publica piezas**. Ese commit está en
> `production` y trae sus propios tests, pero `grep BL-25` en `PENDIENTES.md`, `SECURITY_NOTES.md` y
> `TECH_DEBT.md` = **0 resultados**: no consta triple veredicto emitido sobre él como cambio de
> dinero. Si el dial ya está flipeado, la pregunta deja de ser «¿aprobamos el deploy?» y pasa a ser
> «¿re-gateamos `debb0c3` a posteriori?».

- **Reportado por el humano:** en el binder, Normal/Reverse Holo/Holofoil de la misma carta muestran el
  **mismo MERCADO** (Dartrix 1.14=1.14; Luxray reverse 2.47=holofoil 2.47). El proveedor manda precio
  distinto por acabado; se está aplanando.
- **Causa raíz (money-adjacent):** display y clave `PriceReference` SÍ son por-acabado (sin fallback). El
  aplanamiento ocurre en la **ingesta**: el provider primario `PokemonPriceTrackerBulkProvider` en modo
  `fetchPrintings` (`pokemonpricetracker-bulk.provider.ts:268-295`, `mapEntry` rama forced `:560-564`) lee el
  `market` de **nivel carta** en las 3 pasadas → escribe el mismo precio a normal/reverse_holo/holofoil. La
  API v2 de PPT no varía el market por `?printing=`. Test que enmascara: `fix-ppt.spec.ts:84-109` (hardcodea
  3 markets distintos). Fuente correcta por-acabado = **TCGCSV `tcgcsv_singles`** (per subTypeName), con
  precedencia sobre PPT, pero solo corre en refresh/import, no en el barrido diario.
- **Parte 1 (HECHO, en prod `9c3eb3e`):** PPT ya no copia el market a las 3 impresiones — solo escribe la
  impresión primaria real; los demás acabados quedan pendiente/«—», nunca el precio de otro. Test corregido.
- **Parte 2 (contrato v1.44, arquitecto):** el barrido diario reprecio **por-acabado** desde TCGCSV
  `tcgcsv_singles` (separando estructura import/--force de precio diario); apagar `fetchPrintings` de PPT;
  §4.25a-2 corregida; §4.35 nueva.
- **Parte 3 (EN CURSO, backend):** implementar el provider/job `TcgcsvSinglesBulkPriceProvider` (precio
  por-acabado keyed por `cardProductId`, FX, respeta overrides), registrarlo como primario del barrido, PPT
  LIST fallback. Money-critical → **triple veredicto (QA+techlead+seguridad) antes de desplegar**.
- **Parte 4 (después, devops):** `PRICE_PROVIDER=tcgcsv_singles` + `POKEMONPRICETRACKER_FETCH_PRINTINGS=false`
  + orden del scheduler + runbook `--force` por set nuevo (tras merge de backend, NO en paralelo).
- **Mitigación mientras tanto:** el refresh/sync TCGCSV por set (per-acabado, gana sobre PPT) da los precios
  correctos por acabado ya.



#### ~~P-45 · Badge «N EN TOTAL» del binder~~ — ✅ HECHO (arreglado en `5cdac57`; el candado se añadió el 2026-09-08)
- **Quinto pendiente desactualizado del día.** Decía «EN CURSO · fix frontend en curso»: **el arreglo ya vivía en el árbol**. Lo que faltaba era el candado, y hacía falta — una fuga que use el total de la carta **solo en el renglón de conteo** dejaba los tres tests viejos en verde.

<details><summary>original</summary>

#### P-45 · Badge «N EN TOTAL» del binder — ✅ HECHO (verificado 2026-09-10, la nota decía «EN CURSO» y no lo estaba)
- **El síntoma original:** dar de alta 2 piezas de un acabado pintaba «2 EN TOTAL» también en la teja de
  otro acabado con 0 piezas. Solo display; el dato siempre fue correcto.
- ✅ **Medido, no supuesto:** `MasterSetBinder.tsx:703-705` pinta `finishOnHandCount` con el conteo del
  acabado de SU teja, y el candado existe y pasa —
  `MasterSetBinder.test.tsx:185`, *«la teja %s enseña SU conteo y ninguno de los ajenos»*, recorriendo los
  cuatro acabados. **13/13 verdes, corridos por el orquestador.** Y su parte (b) es la que convierte el caso
  reportado en regla: asierta que **ningún número ajeno** aparece en ninguna de las dos superficies.
- ⚠️ **Lección, la misma de la nota de la razón social que está justo debajo:** esta entrada llevaba días
  diciendo «EN CURSO» sobre un trabajo terminado. **Una nota que afirma un estado que nadie ha medido manda
  a alguien a rehacer lo que ya está.**

</details>


---

## Retirados / obsoletos

### ~~P-6 · El proveedor de precios de PAGA (PPT) no escribe precios~~ — OBSOLETO (2026-08-22)
- Superado por el rediseño de esta sesión: **TCGCSV es ahora la fuente primaria** de estructura y precio
  por variante (M-31…M-35); PPT quedó como **fallback**. Si algún día se reactiva PPT como primario,
  retomar el diagnóstico original (request `GET /api/prices?setId=…`).

---

## Hecho (referencia breve — todo en producción)

- **P-30** publicación única por carta con stock (`GroupedListingDTO` v1.38, una teja «N disponibles»,
  add-to-cart por pieza, sin migración) + **rediseño makeover 1a** del storefront (nueva capa visual,
  `StockBadge` con «Agotado»/«Queda 1») — publicados a producción (`e258da0`). Deuda H1-H4/FE-2/MK-D1..D9
  en `TECH_DEBT`.
- **P-35** alta dedicada de sellado (imagen de API, M-37), **P-34** pricing por 5 tiers (editor M2,
  invariante premium→pct, T2 a 25%, fix de dinero de las sin-mapear; Uncommon compra $0.50→$1.50), **H9**
  sellado fuera de la vista de singles — publicados a producción (`75ef123`). *(Pendiente devops:
  `unify-rarities` post-deploy, solo cosmético del editor.)*
- **P-28** carritos que no concordaban en Vender, **P-29** baja rápida de inventario (idempotente,
  money-safe), **P-31** export de inventario a Excel, **P-32** valor del set = Σ cartas (muere el
  +157,463%), **P-33** quitar selector de proveedor de respaldo — publicados a producción (`fcb07e1`).
- **Fix de variantes/precios de raíz (esta sesión):** modelo 1 carta ↔ N productos por productId exacto,
  TCGCSV fuente única de estructura+precio por variante, FX Banxico, PPT fallback, catálogo canónico de
  rarezas, «Unificar rarezas», refresh solo-TCGCSV por-set y batch, limpieza del panel admin M2
  (M-31…M-36). Fantasma `normal` muerto por construcción.
- **P-27** · Sets multi-parte combinados (Celebrations = 50) — en producción. *(Menores: P27-D2 el
  cotizador aún no combina; P27-D3 validar y activar los pares Shiny Vault — ver `TECH_DEBT.md`.)*
- **Streams A/B/C**, **P-1–P-5**, **P-11–P-22, P-24, P-25**, **P-21** (rebrand + dominio tcghunt.mx),
  **P-26** (sellado). Todo con doble/triple veredicto y en producción.

## HANDOFF (2026-08-25) — Fusión curva v2 BLOQUEADA por límite de uso
**Estado:** cierre seguro de `claude/card-pricing-rules-2e537m` (curva v2) EN CURSO, detenido por límite de uso de la cuenta (reset Aug 28, 4pm UTC). **NADA desplegado; producción intacta** (`production`=c255692). P-47 por-acabado sigue vivo en prod.
**Plan ya decidido y documentado (no re-analizar):** ARCHITECTURE §4.36 + API_CONTRACT v1.49 «Dos capas de precio». Verificado: conviven POR-ACABADO; M-41 aditiva (no toca PriceReference).
**Regla de fusión:** CONSERVAR provider `tcgcsv_singles` (P-47, capa REFERENCIA) + ADOPTAR curva v2 (capa REGLA). Único conflicto de código: `price-ingest.service.ts` (v2 borra el provider → RECHAZAR ese borrado). Restaurar 6 banderas (§4.36): PRICE_PROVIDER_VALUES, enum PriceSource, seed, registro NestJS del provider, tests, .env.example.
**Resume:** rama `integration/pricing-v2-merge` (creada desde main 6ec0722). `git merge origin/claude/card-pricing-rules-2e537m`, resolver por §4.36, validar (tsc+jest+smoke per-acabado), re-gate (QA/techlead/seguridad del delta post-5bd1975 + fusión), snapshot BD (humano), deploy nativo Railway/Vercel, runbook post-deploy (UPC spreads PUT 18/22, cut-over por sets).
**Trigger activo:** routine "Publicar curva de precios v2" (trig_01Noh8euNXLdK5uRrkTBfYh7) sigue disparando — considerar pausarla hasta el reset.

## DESPLEGADO (2026-08-28) — Motor curva v2 a producción
`production`=96580c6 (main->production). Motor de precios v2 (curva por valor de mercado) CONSERVANDO P-47 por-acabado (tcgcsv_singles). Migración M-41 aditiva. Sin snapshot (decisión del humano, opción C). Gate de release verde: QA (2139 back + 679 front), techlead (APROBADO c/deuda), seguridad (APROBADO-CON-CONDICIONES, 0 crít/0 alto).
**Post-deploy pendiente:** (1) verificar salud + curva; (2) spreads UPC 18/22 vía PUT /admin/pricing/sealed-spreads (si no, venden 25%); (3) cut-over por sets (empezar chico).
**Deuda aceptada (no bloqueante):** S49-M2 media (disparador DURO: cerrar antes del 1er RFC/CLABE/INE real — hoy BD sin PII real); E2E completa contra stack vivo (no re-corrida sobre árbol fusionado; 3 smokes de dinero rojos solo por falta STRIPE key, aceptados); test de wiring singles→reconcile (techlead); bump NestJS 11 (2 moderate deps, devops); S49-B3/candado no-raw-entity/R2/R4 (bajas).

---

# MOVIDO DESDE `PENDIENTES.md` — compactación del 2026-11-04 (orquestador, sesión hija)

> Compactación medida con `grep -n "✅\|~~"` sobre `PENDIENTES.md` @ `432e95d2` (última limpieza anterior: 2026-09-29).
> Todo lo de abajo es **verbatim**; nada se enruta desde aquí sin re-medir (O-5). Las filas cerradas se agrupan por la
> sección de la que salieron; las secciones completas van enteras. El pendiente REL-PR100 se cierra aquí porque la
> PR #100 se fusionó el 2026-10-20 (fila MKT-FECHAS, medido con `git merge-base --is-ancestor`).

## Filas cerradas movidas de sus tablas (verbatim)

### De «2026-10-31 — Stream «Conversión de marketing» (rama `claude/mkt-conversion`)»

| # | Qué | Dueño | Medido | Comprobación |
|---|---|---|---|---|
| MKT-VERCEL-AGE | ✅ CERRADO 2026-10-31 (HECHOS: ageMs 37–38 s tras 36 s, N=3, orquestador). TL-MKT4-1: la frescura del catálogo depende de que la Data Cache devuelva el `Date` de origen; solo medido en `next start`. Medir en producción tras publicar (36 s sin visitas ⇒ `"ageMs":` ≥ 30000). Respaldo: `staleTime: 0` en la consulta del catálogo. | orquestador → frontend | 2026-10-31 (NO MEDIDO en Vercel) | lectura anotada en DEVOPS_NOTES |

### De «Recuento del backlog 2026-09-29 (cierre de la sesión 4, sobre production `a2da420`) — punto de partida de la sesión 5»

| # | Qué | Dueño | Medido | Comprobación |
|---|---|---|---|---|
| ~~P-SHIP-57d~~ | **CERRADO 2026-09-29**: PS-57d y `applyStripeOutcome` sin lectura sin candado (cc0570e/3849421), PS-57c simplificada (ff942ca), notas (ff83abf). Orquestador O-9 sobre ff83abf: unitaria 357/5930, tsc limpio. Backend: integración 55/55 en 2 de 3 corridas (N=3); la tercera 54/55 por P-BUYLIST-CONC-FLAKE (ver abajo) | backend | 2026-09-29 | — |
| ~~P-M5-DECLINE~~ | **HECHO 2026-10-02 (`5ff5f920` + `653ae11a`, frontend; vitest 2373/2373, E2E mocks 248/0, 11/11 mutaciones rojas): «Declinar» en `cotizada` y «Cancelar la oferta» en `ofertada`, ambos roles. Pendiente: censo E2E (devops), copy neutro por ratificar (ux-ui), `@real` requiere semilla propia (backend).** Era: **Botón «Declinar» en M5 para solicitudes `cotizada`** (y «Cancelar oferta» en `ofertada`): el dueño no puede rechazar una solicitud sin oferta (2026-10-02, captura). Hueco de PANTALLA: `POST /admin/buylist/:id/decline` existe (contrato `API_CONTRACT.md:25118-25176`, D39; backend `admin-buylist.controller.ts:480-497`, `buylist.service.ts:5608-5659`), diseño en `DESIGN_SYSTEM.md:10912-10930`; frontend sin cliente en `lib/api.ts` ni botón ni claves (FRONTEND_NOTES `:14565`, `:14735` lo daban por «no entregado»). Criterio 171 incumplible desde la UI | frontend (tras la pestaña de reembolsos, por `es/en.json`) | 2026-10-02 (Explore sobre 0d6b5362, solo lectura) | botón visible en una `cotizada`; declinar ⇒ `expirada/no_offer` + correo 4; E2E |

### De «§MKT TIENDA — sesión «sesiones pendientes» (rama `claude/sesiones-pendientes-alcances-cznucn`, medido 2026-10-18)»

| # | Qué | Estado (medido 2026-10-18) | Comprobación |
|---|---|---|---|
| MKT-PANEL | Panel `/admin/marketing` (pantalla + `GET panel/periods`, tokens del analista, régimen exacto para super_admin — HECHOS 2026-10-18) | ✅ construido y fusionado en la rama (`eb0b995` backend, `093d823` frontend). Orquestador O-9: backend 515/515 · 8936/8936, mutación «panel siempre exact» 3/3 rojo; frontend tsc 0, vitest 4499 verdes, mutación «privacy ausente ⇒ exact» 3/3 rojo. **Integración y E2E contra stack: NO MEDIDOS.** Falta gate QA + techlead. | `git log --oneline eb0b995 093d823` |
| MKT-SEO | §E4 `/preguntas` (FAQPage), `/como-funciona`, §E6 `/guias`, §E7 `llms.txt`, sitemap | ✅ fusionado (`506c1a6`). Orquestador: tsc 0 (tras arreglo `e36aca3`), vitest 4425, mutación «envío gratis» 3/3 rojo. P8 retenida (dice «autenticamos»). | `curl /llms.txt` y `/es/preguntas` en el stack |
| MKT-E2 | `www.tcghunt.mx` → redirección permanente a apex | ✅ HECHO por el dueño 2026-10-19 (Vercel: www → 308 → tcghunt.mx; Cloudflare: CNAME www, DNS only). Medido por el orquestador 2026-10-19: `https://www.tcghunt.mx/es` → 308 `https://tcghunt.mx/es` (conserva ruta y query); `http://www…` → 308 a https y luego a apex; apex 200. Pendiente devops: `scripts/check-www-apex.sh` (en `7852a98`) debe aceptar 308 además de 301. | `curl -sI https://www.tcghunt.mx/es` ⇒ 308 a apex |
| MKT-MAIN | Stream «Panel de Marketing + SEO/GEO» fusionado a `main` | ✅ 2026-10-19: `main` = `789b8788` (fast-forward desde `66f10ca2`), por autorización del dueño (HECHOS 2026-10-19). Gates: QA + techlead APROBADOS sobre `b95fbbac`; techlead APROBADO CON DEUDA sobre el arreglo del cuelgue `d5c9ccc5`; GitHub CI + SAST + E2E verdes sobre `789b8788` (E2E backend terminó solo en 11,6 min). NO publicado (`production` no cambia). Pendiente para el release: fase de seguridad completa + E2E completa. | `git log -1 origin/main` |
| REL-PR100 | Release `main`→`production` (PR jcsainz95-cloud/tcg-vault-mx#100) sobre `2c125baf` | Abierto 2026-10-19, esperando el botón del dueño. Veredictos: QA ✅ `bfd91ab2`, seguridad ✅ `e77b9612`, techlead ✅ con deuda `e77b9612`, tester-e2e ✅ `e77b9612`; CI/SAST/E2E verdes `2c125baf` | `git log -1 origin/production` = `2c125baf` |
| REL2-803c | ✅ 2026-10-23 PR jcsainz95-cloud/tcg-vault-mx#102 abierto sobre `89fbc4c3` (QA ✅ `96cda136`+`89fbc4c3`, CI/SAST/E2E verdes), esperando el botón del dueño. Segunda entrega (IVA QA-REL-1, MKT-TL2/TL9, SEC-MKT-2/3, FAQ v8 + P8, JSON-LD Event, QA-REL-2/3) | 2026-10-23: techlead ✅ con deuda (TL-CS-1 frontend, TL-MKT-10 backend, TL-OPS-4 devops), seguridad ✅, tester-e2e ✅ sobre `803c4298`; QA ❌ por arnés/CI (censo de saltos +2, regex de `e2e-real-suite.sh`, E2E CI cancelado, SAST rojo desde production por vite GHSA-587h-7wmj-h5pm). En curso: frontend (censo, vite, TL-CS-1) y devops (regex, prisma generate en `up`, TL-OPS-4). TL-MKT-10 sin lanzar. | `ci-ok`/`sast-ok`/`e2e-ok` verdes y QA ✅ sobre el sha final |
| FAQ-V9 | ✅ 2026-10-23 PR jcsainz95-cloud/tcg-vault-mx#103 sobre `e77e74ee` (tester-e2e ✅, CI/SAST/E2E verdes), esperando botón del dueño. Copiar FAQ v9 de marketing (`b1be3cd`, `FAQ_LAST_REVIEW` 2026-10-23; cambian P6, P15, P19 → validThrough 2026-11-20) | En curso 2026-10-23 (frontend, rama `fe-faq-v9` desde production `91c5df71`). Debe publicarse antes del 2026-10-29 (candado ⏳ R1) | `seo-content.test.ts` verde con reloj real; diff 0 contra §12.2 v9 |
| MKT-FECHAS | Fechas pedidas por marketing: A1 (quitar «valor de mercado» de fichas) y A2 (barra fija de compra en móvil) = commit `09e297cf` (2026-10-16 22:02 UTC); llegaron a producción con PR #100, merge `232f01ea` 2026-10-20 18:43 −06:00 (medido con `git merge-base --is-ancestor` sobre el first-parent de production; hora exacta de fin del deploy de Vercel NO MEDIDA) | ✅ respondido 2026-10-23 | — |
| REL3-ENVIO | ✅ PUBLICADO 2026-10-25: el dueño fusionó jcsainz95-cloud/tcg-vault-mx#104 (production `bf7d2281`). Medido 19:59 UTC: backend reiniciado (uptime 59 s) y `GET /api/v1/checkout/shipping-rule` = {10000, 17500, 400000, MXN, ivaIncluded:true}. Pendiente: el dueño recorre los 5 pasos de la PR; frontend (Vercel) NO MEDIDO por mí | Medido 2026-10-25 | pasos de la PR #104 |
| REL4-DSC | ✅ PUBLICADO 2026-10-26: el dueño fusionó jcsainz95-cloud/tcg-vault-mx#105 (production `23a89244`). Medido 17:19 UTC: backend reiniciado, `/admin/discount-codes` ⇒ 401 (existe), `/es/privacidad` muestra «8. Cookies, medición y tecnologías similares.». Pasos del dueño enviados (código de prueba, evento de prueba Meta, consolas) | 2026-10-26 | capturas del dueño |
| MEDIR-ENCENDER | ✅ CERRADA 2026-10-27/28: medición encendida (HECHOS «Medición ENCENDIDA en producción»); pasos de consola 1–9 hechos (HECHOS 2026-10-27); tester-e2e en producción real con red real, 0 fugas de búsqueda en 181 peticiones (escenarios A–E, 4/4 cada uno, UA normal; ablación del analizador 4/4). Queda: comprobar el lunes 2026-11-02 que el panel lee GA4 de la semana cerrada (MKT-PANEL-GA4); y NO MEDIDO: UTM/fbclid y `purchase` con red real | 2026-10-28 | — |

## Secciones completas movidas (verbatim)

### Índice de abiertos 2026-09-11, Streams A/B/C, «Lo que NO entra», «Zonas compartidas» y «Abiertos — cuerpos (verbatim)» (sustituidos por los recuentos del 2026-09-25 y 2026-09-29)

## Índice de abiertos (re-medido 2026-09-11 ~03:20 UTC sobre `17ce9a9`; **actualizado 2026-09-11 ~08:30 UTC tras fusionar Stream A + andamiaje de CI a `main`**; «—» = el cuerpo no lo dice)

> Sesión 2, 2026-09-11: se re-midió **cada fila** contra el árbol (O-5). Punteros a línea corregidos donde envejecieron.
> Cerrado en código en esta re-medición: **P-46** (fix `47c97c1`, dentro de `c13f417`; falta solo la verificación en producción, ver fila).
> Frentes abiertos por esta sesión el 2026-09-11: **«Andamiaje de CI»** (devops) y **Stream A** (ux-ui + arquitecto → backend + frontend), en `claude/tcg-hunt-orchestration-2`.

| ID | Qué | Dueño | Medido el | Comprobación (por dónde empezar) |
|---|---|---|---|---|
| **Stream A** | La cuenta del cliente — **PUBLICADO en `production` el 2026-09-11 18:25 UTC** (`c8bee65`, merge `--no-ff` de `main`; autorizado por el dueño). Medido por el orquestador el 2026-09-11 ~19:00 UTC: el run `34633179107` «Deploy (staging -> prod)» terminó **success**, con `dast-release` verde sobre ese mismo SHA (autoprueba del canario + escaneo del stack efímero, sin bloqueantes); el resto de los trabajos se **saltó a propósito** (`secrets-gate` ⇒ `ready=false`: no hay secrets de CD, publican las integraciones nativas Vercel/Railway). **NO MEDIDO**: que el sitio vivo sirva estas pantallas — desde este contenedor la política de red rechaza `www.tcghunt.mx` y la API de Railway (`CONNECT tunnel failed, 403`); lo cierra el dueño abriendo `/es/account` y `/es/admin/account`, o habilitando esos hosts en la política del entorno. Antes fue: **FUSIONADO en `main` el 2026-09-11** (merge de `claude/tcg-hunt-orchestration-2`, 79 commits; QA + techlead aprobados; cuerpos de P-57/P-73/P-75/P-55 en `HISTORIAL.md`). **Pendiente de RELEASE**: fase de seguridad (pentester + seguridad) sobre `main`; conteo `SELECT count(*) FROM "User" WHERE "mustChangePassword"` en producción antes de publicar el guard (checklist `ARCHITECTURE.md` §4.47.10.4); guard + endpoint en el mismo deploy | orquestador → pentester → seguridad → devops | 2026-09-11 | `git log origin/main --oneline -3`; `docs/ARCHITECTURE.md` §4.47.10.4 |
| **Stream B** | ✅ **FUSIONADO en `main` el 2026-09-11 21:00 UTC** (`5d2c62b`, merge `--no-ff` de 72 commits). **NO publicado**: `production` sigue en `c8bee65`. Doble veredicto cerrado: **QA** APROBADO CON CONDICIONES (ratificado) y **techlead** con dos bloqueantes, las dos **cerradas y verificadas por el orquestador sobre copia**, no aceptadas de informe — COND-1 (copia limpia 7/7; con el `catch` ensanchado, **2 rojas en 3/3**, y caen exactamente las de «cualquier otro código propaga») y COND-2 (candado rc=0 y **canario 11/11**). Verificación propia sobre copia **completa** del árbol: backend **282 suites / 4631 pruebas** y frontend **153 ficheros / 1715 pruebas**, ambas verdes y **coincidentes con lo que midieron los agentes por separado**. CI de la rama verde en `c5ff58a` (run 34646575742). Entra también, **solo en papel**, el frente de identidad: diseño §34 v4.2.1 y contrato v1.69 con `ARCHITECTURE` §4.49, **sin código**. **PENDIENTE PARA PUBLICAR: fase de seguridad completa** (pentester + seguridad) — toca dinero, así que son **tres** veredictos. Residuales abiertos que salieron de este cierre: **P-80** (Stripe dentro de la tx, acotado no eliminado), **P-81** (§M5-S), **P-82** (dos ventas simultáneas ⇒ 500), **SB-D6**, **RSV-L1**, **FE-SB-4**, **DO-D11**. | orquestador → pentester → seguridad → devops | **2026-09-11 21:00 UTC (orquestador, verificado a mano)** | `git log --oneline -1 main` = `5d2c62b`; `git rev-parse production` = `c8bee65` |
| **P-78** | ✅ **CONSTRUIDO Y FUSIONADO en `main` el 2026-09-12 01:20 UTC** (`8aeec21`, merge `--no-ff` de 26 commits). **NO publicado**: `production` sigue en `efe65f5`. Doble veredicto cerrado: **QA** APROBADO CON CONDICIONES (ninguna bloquea la fusión) y **techlead** APROBADO CON CONDICIONES con **R-1 bloqueante cerrada y verificada por el orquestador a mano** (cero proyecciones por resto en `admin.service.ts`, `getUser` con `select` acotado, candado de **conjunto de claves** contra el contrato para los dos roles y con columnas intrusas en el fixture). **QA recorrió el ciclo completo contra el stack levantado con navegador real**: el cliente sube, el operador ve las dos caras (`naturalWidth = 16`, el PNG del fixture es 16×10 ⇒ **se pinta de verdad, no es un marco vacío**), rechaza con motivo, y el cliente lee ese motivo textual en su cuenta con el botón de volver a subir. Los **doce candados de §M6-K medidos uno a uno contra el stack vivo**, incluido el tope por actor (12 llamadas, misma sesión, cabecera rotatoria ⇒ `429` en la 11.ª). **PENDIENTE PARA PUBLICAR: fase de seguridad completa** — toca dinero **y datos personales**, así que son tres veredictos; el pentester arrancó el 2026-09-12 sobre `8aeec21`. Residuales: **A5** (columna y filtro de estado en el listado, del arquitecto — sin él nadie se entera de que hay una INE esperando), las cuatro salvaguardas `mockOnly` cuyo motivo caducó con el sembrado de `bec269b` (frontend), y D-1 (la llave de subida es un texto libre del cliente ⇒ `ineOnFile` es un hecho **afirmado por el cliente**). | orquestador → pentester → seguridad → devops | **2026-09-12 01:20 UTC (orquestador, verificado a mano)** | `git log --oneline -1 main` = `8aeec21`; `git rev-parse origin/production` = `efe65f5` |
| **P-79** | 🔴 **El sellado: tres defectos distintos que el dueño vive como uno** (reporte con captura 2026-09-11 sobre `c8bee65`; **medido por el orquestador el 2026-09-11 ~19:30 UTC**, fichero:línea verificados a mano, no relayados). **(c) Lo que él VE — la cola de M1 no sabe pintar sellado.** `frontend/src/app/[locale]/(admin)/admin/m1/PendingPublishQueue.tsx:139-141` imprime siempre `setName · number · finish`; **`grep -c productType` en ese fichero = 0**: no hay rama de sellado. Y aunque la hubiera, **el DTO no trae con qué pintarlo** (`frontend/src/types/contract.ts:2581-2599` y la proyección `backend/src/modules/inventory/inventory.service.ts:1803-1821` no llevan `sealedProductName`). El `Weedle · 1` y el `Spinarak · 1` **no son su producto convertido en carta**: son la **carta ancla** del set, que el sellado usa solo para satisfacer una columna obligatoria y que el propio código declara «deja de ser identidad» (`inventory.service.ts:820-829`, `resolveAnchorCardId`, menor `numberPrefix/numberSort`). En la base el `productType: 'sealed'` y el `sealedProductId` **están intactos** — se pierde solo en la pantalla. La cola de **M2 sí ramifica bien** (`m2/sections/PendingQueueSection.tsx:35`): a M1 nunca se le hizo ese trabajo. Dueños: **arquitecto** (el DTO necesita `sealedProductName` ⇒ cambio de contrato, regla 9) → **backend** (proyección) + **frontend** (rama de sellado). **(d) Por qué poner precios en M2 NO SIRVE — la llave divergente del alta por LOTE.** El alta **single** escala el pendiente con `sealedMarketGradeKey(tcgplayerProductId)` = `sealed:tcg:<id>` (`inventory.service.ts:586-590`), pero el alta **por lote** —que es la que dispara `SealedAddFlow` y por tanto **la que usa la app publicada**— pasa `r.gradeKey` tal cual (`inventory.service.ts:1144-1155`), y `gradeKey` para sellado es **la constante `'sealed'`** (`backend/src/modules/pricing/pricing.types.ts:682-684`). La publicación, en cambio, lee por `sealedMarketGradeKeyForItem(item)` = `sealed:tcg:<id>` (`inventory.service.ts:1557`). **Se escribe en una llave y se lee de otra**, así que el precio fijado en M2 es ilegible para la publicación y la pieza vuelve a la cola: el bucle exacto que él describe. Las dos llaves existen a propósito (`'sealed'` es la del override manual, §4.19d); el defecto es que el camino de lote escala el **pendiente de mercado** bajo la llave del **override manual**. Agravante: con `tcgplayerProductId` nulo, `:1557` ni siquiera consulta referencia (`gk ? … : undefined`) ⇒ ilegible por construcción. **Es dinero y no está escrito en ningún pendiente previo.** Dueño: **backend**. **(b) El MX$1,300.00 repetido: la promesa se cumple, el diseño lo empuja.** Medido: **ningún** camino copia `acquisitionCostCents` a `listPriceCents` (40 hits, todos COGS/valuación); el único write en alta es `inventory.service.ts:1067` (`dto.listPriceCents ?? null`) y el alta por lote no lo manda. Pero **publicar un sellado EXIGE precio manual**: `frontend/src/app/[locale]/(admin)/admin/m1/ItemDetailModal.tsx:64-66` (`sealedNeedsPrice`) bloquea si no hay `listPriceCents`. O sea: el producto **obliga al operador a inventar el número** que la cola promete no capturar. Lo más probable es que el 1,300 lo tecleara él, empujado por (d). **NO MEDIDO**: el `listPriceCents` real de INV-001944/945, que exige consulta a la base de producción. **(a) El precio de mercado no jala al capturar** = **P-69, re-medido hoy y VIGENTE sin tocar**: `sealedPriceSource` sigue con **0 consumos** en `frontend/src` (el único hit es un comentario, `SealedAddFlow.tsx:167`), y el paso 1 sigue keyeándose en `product.marketRef` sin gatear (`SealedProductPicker.tsx:217`) mientras el paso 2 usa el autoritativo (`SealedAddFlow.tsx:172`). Escalón previo: **P-46** (set sin grupo TCGCSV ⇒ sellado sin `tcgplayerProductId` ⇒ sin mercado) — **Chaos Rising, uno de los dos sets de su captura, está nombrado literalmente en esa fila**, y P-46 sigue **sin verificar en producción**. **Cobertura: NO EXISTE, y por eso pasó inadvertido.** `backend/test/inventory.sealed-product-alta.spec.ts:146-152` sólo prueba `aportacion_en_especie`; los casos con `'compra'` (`:327`) son rechazos. `inventory.pending-publish.spec.ts:34,66` usa sólo `productType: 'raw'`. `PendingPublishQueue.test.tsx` idem. Playwright no da de alta ningún sellado. Y la asimetría de (d) es invisible porque `inventory.sealed-product-alta.spec.ts:196` fija la llave correcta **sobre `createItem` (single)**, no sobre el lote que usa la app. **Dinero ⇒ triple veredicto.** Orden propuesto: (d) primero —es el que rompe el ciclo—, luego (c), luego (a)/P-69. No se enruta hasta que Stream B fusione: (c) y (d) tocan `inventory` y el contrato, zonas que ahora mismo no están libres. | backend (d) · arquitecto → backend + frontend (c) · frontend + backend (a) | **2026-09-11 ~19:30 UTC (orquestador, verificado a mano)** | `inventory.service.ts:1144-1155` vs `:586-590` vs `:1557`; `pricing.types.ts:682-684`; `PendingPublishQueue.tsx:139-141` (`grep -c productType` = 0); `ItemDetailModal.tsx:64-66` |
| **P-80** | ⚠️ **Stripe vive DENTRO de la transacción del checkout y retiene su conexión toda la latencia del proveedor** — mecanismo **medido, real y reproducible** por backend el 2026-09-11 (`cae1fc1`, contra Postgres real con el pool de CI, doble de Stripe con retardo inyectable, N=6 sustituciones concurrentes de clientes distintos): con 2 s de latencia **6/6 en 201, 0 timeouts, 3/3 tiradas**; con 12 s, **5/6 en 201 y 1/6 en `500` «Timed out fetching a new connection from the connection pool (timeout: 10, limit: 5)», 3/3 tiradas**. A la escala que pidió QA **no se manifiesta**, y la propiedad de dinero aguanta en los dos casos (cero piezas con dos órdenes `pending`). **Acotado, no eliminado**: el SDK de Stripe traía `timeout` por defecto de **80 s**, **2,6× el `timeout: 30_000` de la transacción** — o sea que el proveedor decidía cuánto duraba nuestra transacción. Backend lo fijó en **8 s**, así que el peor caso (1 intento + 2 reintentos) son 24 s y la transacción siempre gana al SDK. Pero con 24 s de conexión retenida, **un N suficientemente alto sigue agotando el pool**. **Sacar la cancelación de Stripe fuera de la transacción es cambio de diseño y NO lo toca backend** (regla 9): «cancelar antes de crear» es justo lo que impide que dos intentos de pago cobren la misma pieza (`ARCHITECTURE.md` §4.48.2). **Dinero ⇒ triple veredicto.** | **arquitecto** (decide el diseño) → backend | 2026-09-11 (medido por backend, mecanismo verificado con proporciones) | `backend/test/integration/stripe-in-tx-pool.e2e-spec.ts`; `backend/src/modules/payments/stripe.service.ts` (`TIMEOUT_MS`); `docs/ARCHITECTURE.md` §4.48.2 |
| **DO-D2** | ⚠️ **La comprobación de cierre de DO-D2 no se puede cumplir mientras falten los cinco secrets de CD** (medido por devops el 2026-09-11 sobre el run `34633179107`): los jobs `promote-production-*` nunca llegan a evaluar `blocking=false` porque `secrets-gate` emite `ready=false` y todo lo demás cuelga por `needs`. No es un fallo nuevo — los deploys reales van por las integraciones nativas — pero **exige una decisión del dueño**: activar el CD por Actions cargando `RAILWAY_TOKEN`, `VERCEL_TOKEN`, `VERCEL_ORG_ID`, `VERCEL_PROJECT_ID` y `PROD_BASE_URL`, **o** declarar que esos jobs sobran y retirarlos. **No es una petición al dueño todavía** (O-6): se le plantea cuando haya que cerrar DO-D2, no antes. | HUMANO (decide) · devops (ejecuta) | 2026-09-11 | `docs/TECH_DEBT.md` DO-D2; `docs/DEVOPS_NOTES.md` §57.4 |
| **P-81** | ⚠️ **§M5-S tiene una tercera rama que el contrato no nombra** (desviación **preexistente**, hecha legible por backend el 2026-09-11, no introducida por Stream B). El contrato dice «terminal ∨ `closedAt ≠ null` ⇒ `CONFLICT`; **en otro caso** ⇒ `INVALID_TRANSITION`». La rama de la **carrera** (dos operadores tocan el mismo paso a la vez) cae en «otro caso» por la letra, pero el código responde `CONFLICT` desde v1.68. Backend solo añadió `details.reason: 'CONCURRENT_UPDATE'` y un aviso al registro para que deje de mentir; **zanjarla es del contrato**: o pasa a `INVALID_TRANSITION`, o se declara `CONFLICT` con su `reason` escrito. | **arquitecto** | 2026-09-11 (medido por backend; desviación verificada contra el contrato) | `backend/src/modules/buylist/buylist.service.ts` (`throwStepRejected`); `docs/API_CONTRACT.md` §M5-S |
| **RSV-L1** | ⚠️ **La rama legada `reservedByOrderId IS NULL` sigue en TRES sitios** (`reservation.ts:39-44`, `payments.service.ts:642-650`, `guest-checkout.service.ts:435-445`), medido con `grep` el 2026-09-11. Deuda registrada, **no bloqueante**. Su cierre tiene **dos mitades y las dos hacen falta**: que la cuenta `SELECT count(*) … WHERE reservedByOrderId IS NULL` sea **0 en producción** (hoy **NO MEDIDA** — es del cierre de release, necesita ventana) **y** que los tres sitios se retiren. Retirarlos antes de que la cuenta sea 0 rompería reservas vivas. | backend (retira) · orquestador/humano (mide la cuenta) | 2026-09-11 (árbol medido; producción NO MEDIDA) | `docs/TECH_DEBT.md` RSV-L1 |
| **P-82** | 🔴 **Dos peticiones de venta simultáneas del MISMO vendedor devuelven `500`** (`write conflict or deadlock`), hallado por frontend el 2026-09-11 mientras cableaba el E2E real. Dos `POST /buylist/requests` a la vez del mismo vendedor revientan en `buylist.service.ts:1637`. Un `500` no es un error de negocio: el cliente no sabe qué pasó ni si su petición entró. Falta decidir el desenlace correcto (serializar, o `409` declarado en el contrato) — si es lo segundo, pasa por **arquitecto** antes. | backend (arquitecto si toca contrato) | 2026-09-11 (hallado por frontend contra el stack real; **el orquestador NO lo ha reproducido**) | `backend/src/modules/buylist/buylist.service.ts:1637` |
| **SB-D6** | ⚠️ **El correo del invitado vive en `sessionStorage` y nadie lo ha bendecido ni prohibido**. Medido por frontend: **sin él, recargar la página PODA la reserva propia del invitado** — o sea que el apaño sostiene una promesa del contrato (§4-R.3) sin estar declarado en él. Decidir: se bendice y se escribe, o se prohíbe y se sustituye. Frontend **no lo tocó**, que es lo correcto (regla 9). Junto con esto: **§4-R se queda sin gate real** mientras no exista una vía declarada para tener un pedido `pending` **reservado** sin Stripe — hoy `POST /checkout/session` devuelve `503` sin clave y el pedido queda `failed` con la reserva liberada, así que el flujo no se puede probar de punta a punta. | **arquitecto** → frontend/backend | 2026-09-11 (medido por frontend contra el stack real) | `docs/API_CONTRACT.md` §4-R.3; `docs/TECH_DEBT.md` FE-SB-1 |
| **FE-SB-4** | ⚠️ **Los E2E `@real` corrieron contra el frontend horneado del stack, no contra el árbol de la rama** (medido por frontend: el backend solo admite `CORS allow-list: http://localhost:3000`). Ninguna aserción `@real` toca código que frontend cambió hoy, pero **no está medido** que sus cambios corran contra el backend real. Es una limitación del arnés, no del código. | devops | 2026-09-11 | `docs/TECH_DEBT.md` FE-SB-4 |
| **P-79 (d)** | ✅ **ARREGLADO EN CÓDIGO el 2026-09-11** (`d3b2543`): los tres caminos que escalan el pendiente de precio de un sellado piden ahora la llave a **un único constructor**, así que no pueden volver a divergir. Backend encontró un **tercer** camino con el mismo defecto que no estaba en mi diagnóstico (`adjustFound`, «encontrada», `inventory.service.ts:2745`). Mutaciones: devolver cada uno de los tres a `r.gradeKey` ⇒ **rojo 3/3** en los tres. Suite 282/4638 (desde 4631). **PERO el arreglo cura las altas NUEVAS; las filas ya escritas con la llave equivocada siguen ahí.** ⚠️ **NO MEDIDO y es del dueño**: cuántas son en producción. Backend dejó las tres consultas `SELECT` exactas en `docs/BACKEND_NOTES.md` y **no escribió ninguna migración de datos**, que es lo correcto. Dato que quita ambigüedad: `SealedProduct.tcgplayerProductId` es **NOT NULL**, así que **toda** entrada pendiente con `sealedProductId` tenía llave de mercado disponible ⇒ **todas son erróneas**, no hay que decidir caso por caso. La consulta (C) cuenta **el dinero ya tecleado que quedó ilegible**: son precios a **recuperar**, no a borrar. | HUMANO (autoriza ventana y decide migración) · backend (ejecuta) | 2026-09-11 (árbol medido; **producción NO MEDIDA**) | `docs/BACKEND_NOTES.md`, sección P-79(d), consultas A/B/C |
| **P-83** | ⚠️ **La llave `'sealed'` no distingue un producto de otro, y eso bloquea el arreglo del último eslabón** (`inventory.service.ts:1557`, el `gk ? … : undefined` que deja el override ilegible cuando no hay mapeo). Backend lo dejó **explicado y sin tocar**, que es lo correcto, con tres mediciones: **(1)** `PriceReference` **no tiene** columna `sealedProductId` (sí la tiene `PendingPriceEntry`), así que dos sellados no mapeados anclados a la misma carta **comparten fila** — leerla valuaría un ETB con el precio de un blíster; **(2)** el precio derivado de publicación **no se persiste** (el storefront re-resuelve en lectura) y el mismo patrón está en `catalog.service.ts:614`, `sealed-catalog.service.ts:128`, `vault.service.ts:372` y `admin.service.ts:944`, así que arreglarlo **solo** en la publicación cambiaría un bucle por un **precio fantasma**, que es peor; **(3)** el fallback sí tiene precedente, pero solo en una **valuación agregada** (`admin.inventoryValue()`), no en un precio de venta al cliente. Dos opciones planteadas por backend, **decide el arquitecto** (schema + contrato, regla 9): dar identidad a `PriceReference` con fallback simétrico en **todos** los lectores, o prohibir el alta de sellado sin mapeo y curarlo en M2 antes. | **arquitecto** → backend | 2026-09-11 (medido por backend, tres mediciones citadas) | `inventory.service.ts:1557`; `schema.prisma` (`PriceReference`); `docs/BACKEND_NOTES.md` sección P-79(d) |
| **SEC-SB-1 / C9** | ✅ **ARREGLADO EN CÓDIGO el 2026-09-11** (`dbb8e46`), y **el hallazgo resultó MÁS ANCHO de lo que decían los dos informes de seguridad**. Backend confirmó al equipo azul con medición propia (la migración M-53 no lleva ni un `UPDATE`, así que en el instante del despliegue **toda** pieza reservada nació sin dueño, tuviera diez minutos o seis semanas) y aportó lo que ninguno de los dos había visto: el filtro del barrido legado **no era «bóveda sí, envío directo no»**, era `guestEmail IS NOT NULL`. O sea que **un usuario CON CUENTA tampoco se barría, en sus dos modos de entrega**. El hueco era toda orden `pending` de un usuario registrado. Mutaciones **3/3 rojas** en las tres (quitar la cobertura nueva, quitar el plazo, quitar el estado), y cada una cae exactamente donde debe. No suelta lo que tiene dueño vivo: exige `pending`, fuera de plazo de pago, y que el intento de pago quede cancelado. ⚠️ **NO MEDIDO y es del dueño**: cuántas piezas están atascadas hoy en producción — consultas (A) y (B) en `docs/BACKEND_NOTES.md` §SEC-SB-1.4, para ventana autorizada. **Efecto en RSV-L1**: su contador antes **solo bajaba a mano**, ahora baja solo para tres de las cuatro clases; la cuarta (pieza sin orden `pending`) no la drena nadie, pero backend midió que no debería existir en producción porque **ningún camino de la aplicación borra una orden**. | backend (hecho) · HUMANO (ventana para contar) | 2026-09-11 (código medido; **producción NO MEDIDA**) | `docs/BACKEND_NOTES.md` §SEC-SB-1; `backend/test/integration/vault-legacy-reservation-sweep.e2e-spec.ts` |
| **INFRA-SMOKE** | ⚠️ **La suite `infra-smoke` está roja en la línea base, no por el cambio de nadie** (medido por backend el 2026-09-11 al correr sus gates sobre copia limpia): el S3 local responde `200/204` donde el spec espera `403`. Falla **igual sin los ficheros del agente**, así que no es regresión: es el arnés. | devops | 2026-09-11 (medido en línea base) | correr `infra-smoke` sobre `HEAD` limpio |
| **MEDICIÓN-PROD 2026-09-12** | ✅ **Los cuatro conteos de producción, corridos por el DUEÑO en la consola de Railway con un rol de solo lectura que creó él** (`tcg_readonly`, SELECT sobre seis tablas). Resultados: **(1) piezas `reserved` con `reservedByOrderId IS NULL` = 0**; **(2) expedientes con INE = 1, de los cuales con llave de forma NO canónica = 0**; **(3) pendientes de sellado escalados con la llave genérica y con `sealedProductId` = 5**; **(4) `PriceReference` con `gradeKey='sealed'` e `isManualOverride` = 4**. **Qué cierra cada uno:** (1) cierra la **primera mitad de RSV-L1** —su condición de retiro era exactamente ese conteo a 0— y cierra **C8** de `SEC-SB-1`: **no hay inventario atascado que rescatar**, el arreglo del barrido queda como preventivo. (2) **cierra la decisión que yo había escalado al dueño sobre migración de datos de `SEC-PII-1`**: la compuerta rota **nunca se explotó**, la única llave existente salió de nuestro presign ⇒ **no hace falta backfill, ni re-pedir documentos, ni marcar filas**. (3) y (4) son el residuo de **P-79(d)**, y son **pequeños y reparables**: nueve filas en total. ⚠️ **Lo que estos números NO dicen** (O-1): (2) mide la **forma** de la llave, no que el objeto exista en R2 — eso exige `HeadObject`, que desde el entorno del orquestador **no se puede correr** (medido: solo sale TCP 443, la conexión a Postgres y a S3 por otros puertos está bloqueada). Con **un solo** expediente, el riesgo residual es despreciable. | orquestador (mide) · backend (repara 3 y 4) | **2026-09-12 ~05:00 UTC (corrido por el dueño, leído por el orquestador)** | consola de Railway, servicio Postgres; consultas en este mismo commit |
| **P-79 (d) · DIAGNÓSTICO** | ⏸️ **Esperando que el DUEÑO corra la marcha en seco.** El guion está escrito, ensayado y commiteado (`8f8c35c`, `backend/prisma/data-repair/20260912_p79d_llave_de_precio_del_sellado.sql`), con su reversa hermana. **Verificado por el orquestador**: abre transacción en la línea 66 y **termina en `ROLLBACK`** ⇒ tal como está, **enseña y no escribe**. Cuatro escrituras, todas dentro de esa transacción. Ensayo del agente sobre base desechable con las cuatro variantes: **3/3**. ⚠️ **NO MEDIDO, y es el punto**: el guion **nunca ha corrido contra los datos reales**, así que **cómo se reparten las 4 filas de precio entre los cuatro veredictos (se corrige / ambigua / sin candidato / colisión) es desconocido**. El PASO 1 **es la medición**, no un trámite. Las 5 de la cola sí se reparan enteras sin ambigüedad (`SealedProduct.tcgplayerProductId` es `NOT NULL`). **Ya no crece**: el arreglo se publicó el 2026-09-12 en `9050d59`, así que el defecto dejó de escribir filas nuevas. Las nueve viejas siguen. **Aplicar toca dinero ⇒ triple veredicto** antes de cambiar la última palabra del fichero. | **HUMANO** (corre el paso 1) → orquestador enruta según el resultado | 2026-09-12 (guion medido; **reparto real NO MEDIDO**) | `backend/prisma/data-repair/`, PASO 1 |
| **P-84** | ✅ **CERRADO Y PUBLICADO en tu tienda el 2026-09-13** (`05ded16`, solicitud #33). Los seis ejes daban `500` — **medido por QA por HTTP**, no leído: la ficha decía «rutas NO ejecutadas» y ninguno estaba protegido aguas arriba. Doble veredicto APROBADO (QA + techlead), ninguna condición bloqueante. Verificado por mí sobre copia del árbol ENTERO: control 291/291 · 4782/4782; dos mutaciones **3/3 rojas** cada una. Dejó abiertas: **P-89** (catálogo, cerrado después), **P-90** (el censo) y `D-EQ-2`. | — (cerrado) | 2026-09-13 (publicado y verificado) | `05ded16`; PR #33 |
| **P-85** | ⚠️ **El back-office tiene DOS contratos opuestos para el mismo parámetro de paginación** (techlead, 2026-09-12). `GET /admin/orders` y `GET /admin/buylist` contestan **`400`** a `pageSize=0` o `pageSize=abc` (`common/admin-list-filters.ts:8-10`, que dice literal «NUNCA se silencia con un clamp»); `GET /admin/users` contesta **`200` con 20**. Y la expresión de acote está **copiada 18 veces en 11 ficheros** mientras el helper validado ya existe en `common/`. Un paginador compartido en el frontend no puede fiarse de ninguna de las dos. La pregunta a decidir es **una**: ¿el back-office valida o acota? Una respuesta, no dos. ⛔ `A5` **no cambia nada** mientras tanto, a propósito. | **arquitecto** (conducta de endpoints publicados, regla 9) | 2026-09-12 (medido por techlead) | `common/admin-list-filters.ts:122-127` vs `admin.controller.ts:151` |
| **P-86** | ⚠️ **Cuatro maneras distintas de validar un enum de query, y la doctrina del proyecto ya dice que eso es la clase abierta** (techlead, 2026-09-12). Medido: **167 `@Query()` sueltos en 18 ficheros** y **un solo DTO de query** en todo el backend (`buylist.dto.ts:314-318`) ⇒ **este endpoint no era el rezagado, era la norma**; y el `ValidationPipe` global corre con `forbidNonWhitelisted: false`, así que un DTO **tampoco** habría cazado el parámetro ignorado. `assertEnumFilter` (`admin.service.ts:66-74`) es la **cuarta** copia del mismo helper; la deuda **H3** ya pide mover `validateEnum` a `common/` y debe nombrar también estos sitios para que la consolidación no deje tres. ⛔ Techlead **no pide extraerlo ahora**: con un solo llamador sería abstracción prematura. Y `UpdateKycDto.kycStatus` (`admin.controller.ts:30`) tiene su lista **a mano y sin clasificar** E-o-R, mientras su vecino de ocho líneas más abajo dedica diecisiete a explicar por qué la suya no se deriva. Ese `@IsIn` es **lo único** que separa un string crudo de Prisma en `admin.service.ts:1127`. | backend (clasifica y engancha a H3) · arquitecto si resulta derivable | 2026-09-12 (medido por techlead) | `docs/TECH_DEBT.md` H3; `backend/src/common/enum-values.ts:33-37` |
| **P-89** | ✅ **CERRADO Y FUSIONADO a `main` el 2026-09-13** (`3c1bd1e`). Catálogo público migrado al validador único: **6/6 ejes** conformes por HTTP **sin token** (QA: 24/24 en el borde), **cero `as never`**, H3 mitad-del-enum cerrada (4→2→0 copias). Doble veredicto APROBADO, ninguna condición bloqueante. QA cerró `N-P89-2`: **ninguna pantalla podía emitir un valor de solo espacios** — el defecto era alcanzable solo por la API pública directa, no por la tienda. ⛔ **NO PUBLICADO**: está en `main`, no en `production`. Su condición de cierre (el censo §0-Q) la cerró el arquitecto en `2e40a8b`. | — (cerrado, sin publicar) | 2026-09-13 (fusionado y verificado) | `3c1bd1e`; `2e40a8b` |
| **P-90** | 🔴 **El censo que se declara «VIGENTE» está desfasado en 12 de sus 14 filas, y le faltan al menos dos ejes — uno en una pantalla de DINERO** (techlead, veredicto de P-89, 2026-09-13; **verificado por el orquestador** leyendo los ficheros). **(a) El censo miente en las dos direcciones.** `docs/API_CONTRACT.md:4977` se rotula «CENSO VIGENTE … se actualiza cuando cambie», y sigue marcando **⛔ «crudo a Prisma»** los seis ejes que P-84 cerró (`:4981-4986`) y **✅ «conforme»** el catálogo citando `catalog.service.ts:1129-1133`, líneas que hoy son **un comentario** (`:4992-4994`). `rg P-89 docs/API_CONTRACT.md` ⇒ **0**. **Y el contrato manda sobre el código** (regla de conflicto): el documento normativo afirma defecto de lo arreglado y conformidad de lo que se midió falso. Es la misma clase que abrió P-89, un nivel más arriba — **tercera repetición en tres días**. **(b) Dos enums de Prisma en query FUERA del censo, con el defecto exacto que P-89 acaba de cerrar.** `GET /admin/pricing/pending?context=` (`pricing.controller.ts:246-252`): `''` pasa el `!== undefined`, no está en la lista ⇒ **lanza**, y lanza **`422`** (`BusinessException.validation`) donde §0-Q ratifica **`400`**. `GET /admin/pricing/bounties?finish=` (`admin-bounties.controller.ts:102-108`): `''` ⇒ **`400`** donde §0-Q fila 1 manda **`200`**. ⚠️ **`pending` es la cola de precios pendientes: pantalla de dinero.** Lo que lo delata: en el mismo controlador, `state` (`:88`) y `sort` (`:112`) **sí** descartan el vacío y `finish` no — nadie decidió eso. **NO MEDIDO por HTTP**: los tres lo hemos leído, ninguno lo ha ejecutado. Cierra: la misma suite que P-89 ya escribió, apuntada a esas dos rutas. | **arquitecto** (censo §0-Q, **bloquea el cierre de P-89**) · backend (`H3-d`: los dos ejes de pricing) | 2026-09-13 (leído por techlead y por mí; **no ejecutado**) | `API_CONTRACT.md:4977,4981-4994`; `pricing.controller.ts:246-252`; `admin-bounties.controller.ts:88,102-108,112` |
| **P-91** | ⚠️ **«Contra mocks se ve bien» era FALSO — y yo se lo conté al dueño** (frontend, `D-EQ-3`, 2026-09-13; **verificado por el orquestador**). `docs/API_CONTRACT.md:7066` afirma que el filtro de sellado en la rejilla de singles «contra **mocks** **sí devuelve tejas**, así que la pantalla se ve bien en desarrollo y vacía contra el servidor». **Medido por frontend renderizando `CatalogView` en modo mock con `?productType=sealed`: `tejas=0`, `vacío=true`, «Sin resultados» — IDÉNTICO al servidor real.** Causa: los fixtures sí traen sellado (`fixtures.ts:551,562`), pero `groupMockListings` **ya filtra aguas abajo** — `fixtures.ts:721` deja pasar solo `raw|graded` (paridad H9). Verificado por mí en esa línea. **El mock NO miente aquí.** Qué cambia y qué no: cae el *argumento de urgencia* que yo repetí al dueño; **sigue en pie entero el orden** (frontend primero, backend después: si el servidor responde `400` antes, el enlace pasa de «vacío» a «roto»). Es la misma clase que P-89/P-90 — afirmación obtenida leyendo, usada como medida — **quinta vez en tres días**. Deriva: (a) **arquitecto** corrige `:7066`; (b) **ux-ui**: `DESIGN_SYSTEM §7.16(c)` sigue describiendo el filtro de tipo como «Todo · Raw · Graded · Sellado» con sub-filtro, y contradice al contrato v1.73 y al código; (c) **arquitecto**: queda medida su «PREGUNTA ABIERTA» de `:7170` — con sellado publicado, `GET /catalog/facets` **sí** anuncia `productTypes:["sealed"…]` y `sealedSubtypes:["box"]` que la rejilla ya no acepta (inerte hoy: cero consumidores en el front). | arquitecto (a, c) · ux-ui (b) | 2026-09-13 (medido por frontend con navegador y en modo mock; re-verificado por mí en `fixtures.ts:721`) | `API_CONTRACT.md:7066,7170`; `fixtures.ts:721`; `DESIGN_SYSTEM §7.16(c)` |
| **P-92** | ⚠️ **La suite de frontend tiene una roja intermitente que nadie ha identificado** (orquestador, 2026-09-13). Medido por mí sobre copia del árbol ENTERO en `431e03a`: **5 tiradas ⇒ 4 verdes (1754/1754, exit 0) y 1 con una sola roja (1753/1754)**. ⛔ **NO MEDIDO: cuál prueba.** Fallo de mi medición — corrí la primera tirada con `--silent` y perdí el nombre; las cuatro siguientes salieron verdes y no volvió a aparecer. No lo introdujo `D-EQ-3` (su mutación da **3/3 rojas** limpias y el control **1754/1754**). Una intermitente ~20% en una suite que es gate **no distingue «el candado sirve» de «tuve suerte»** (O-3). Cierra: 10 tiradas capturando el nombre del fichero, y el arreglo al rol dueño de esa prueba. | orquestador (identificar) → rol dueño | 2026-09-13 (proporción medida 4/5; **prueba NO identificada**) | `frontend/`; copia en `431e03a` |
| **P-93** | 🔴 **LA BÓVEDA IGNORA EN SILENCIO LOS FILTROS DEL CLIENTE — pantalla de CLIENTE, no de admin** (backend, descubierto por el candado `C-EQ-1`, 2026-09-13; **verificado por el orquestador**). `GET /vault/sealed` está bajo `@Roles(Role.customer, …)` (`vault.controller.ts:9,70`): **es la bóveda que el cliente ve de sus propias piezas.** Medido en `vault.service.ts:327,330`: el patrón es `if (q.x && SET.has(q.x))` ⇒ si el valor **no** está en la lista, el `if` es falso y **el filtro no se aplica**. ⚠️ **El cliente filtra su sellado por tipo de caja o por condición, y recibe TODO su sellado con cara de lista filtrada.** Es **exactamente** el defecto de `?kycStatus=` que `A5` cerró hace dos días —el filtro se manda, se descarta en silencio, y el usuario cree que ve una lista filtrada— pero esta vez **no en tu panel: en la pantalla del cliente**. 4 ejes en total. **NO MEDIDO por HTTP**: es lectura de código (backend + yo). Cierra: un test por eje contra el arnés — mandar un valor fuera de dominio y exigir `400`, no la lista entera. Stream *Inventario y vault*. | **backend** | 2026-09-13 (leído por backend y por mí; **no ejecutado**) | `vault.controller.ts:9,70`; `vault.service.ts:327,330`; ficha `EQ-D1` en `docs/TECH_DEBT.md` |
| **EQ-D1** | 🔴 **El candado descubrió 22 ejes de dominio cerrado que el registro del contrato NO conoce** (backend, `C-EQ-1`, 2026-09-13). Medido: **176 `@Query` en 18 ficheros**, con ruta resuelta. Además de la bóveda (**P-93**, el urgente): `?report=` ×2 en **finanzas** — un valor desconocido **devuelve OTRO informe** del pedido, no un error; `?kind=` (envíos, ignora en silencio); `?scope=` (auditoría, acota); `?range=` ×4 y `?sort=` ×8 (acotan). **Esto es el resultado del pase, no un subproducto:** los tres ejes que se nos escaparon esta semana no se saltaron por descuido — **no estaban en el censo**, y un censo escrito a mano no puede enterarse de lo que nadie le contó. Ahora hay algo que falla cuando falta uno. ⛔ **No arreglados a propósito**: son de tres streams distintos y necesitan clase del arquitecto (§0-Q punto 4). | arquitecto (clase) → backend (migrar) | 2026-09-13 (censo ejecutado; **conducta de cada eje NO ejecutada** salvo los 4 migrados) | `docs/TECH_DEBT.md` ficha `EQ-D1`; `backend/test/helpers/query-axis-census.ts` |
| **P-94** | 🔴 **AL RECHAZAR UNA IDENTIDAD NO SE LE AVISA AL CLIENTE POR NINGÚN CANAL** (hallado por el DUEÑO revisando en su tienda, 2026-09-13; **medido por el orquestador**). Medido: el sistema entero tiene **cuatro** plantillas de correo —`Verify your email` / `Verifica tu correo` y `Reset your password` / `Restablece tu contraseña`— y **cero** de KYC (`grep -rn kyc backend/src/modules/mail/` ⇒ **0**). No hay centro de notificaciones (`grep -rli notification` en `backend/src/modules` y `frontend/src/app` ⇒ **0 ficheros**). ⇒ El cliente **solo se entera si entra al portal por su cuenta**. El dueño confirmó que ahí sí se ve («del lado del cliente sí se ve la INE rechazada y pide volverla a subir»), así que el estado llega — pero **nadie lo empuja**. Un rechazo silencioso con motivo escrito es un motivo que nadie lee. **El lazo SÍ cierra** (medido, `users.service.ts:444`): resubir la INE devuelve `kycStatus` a `pending`. Lo que falta es el aviso, no el circuito. | **product-owner** (alcance: correo y/o portal) → arquitecto → backend+frontend | 2026-09-13 (medido por el orquestador; el dueño lo vivió) | `backend/src/modules/mail/mail.templates.ts` (4 subjects, 0 de KYC); `users.service.ts:444` |
| **P-95** | ⚠️ **Se puede rechazar la misma identidad N veces seguidas sin que el cliente haya hecho nada** (hallado por el DUEÑO: «rechacé dos veces en menos de un min»; **medido por el orquestador**). Medido en `admin.service.ts`: el `upsert` usa `where: { userId }` y `update: decision` **sin mirar el estado actual** — valida el motivo (3–500 chars, obligatorio) pero **no comprueba si ya estaba rechazado**. Cada rechazo re-sella `reviewedAt`/`reviewedBy` y **genera una fila de auditoría**. ⚠️ **Hoy es inofensivo por el motivo equivocado: porque P-94 no manda nada.** En el momento en que exista el correo, esto son **N correos de rechazo en un minuto** a alguien que no ha podido contestar. **El orden importa: la guarda entra CON el aviso, o antes — nunca después.** Decisión de producto, no de implementación: ¿rechazar sobre rechazado es error, es no-op, o es una corrección legítima del motivo? El dueño lo planteó como «bloquear el status». | **product-owner** (decide) → arquitecto → backend | 2026-09-13 (medido: sin guarda de estado) | `backend/src/modules/admin/admin.service.ts` (`upsert`, `where: {userId}`, `update: decision`) |
| **P-96** | 🟢 **CENTRO DE AVISOS — encargo del DUEÑO, 2026-09-13. Alcance dicho por él, verbatim.** ⛔ **No es un correo de rechazo: es el sistema entero.** Sus palabras: *«Quiero correo y que haya también en el portal para notificar, no solo esto sino también todos los avisos que mandamos que valgan la pena. Es lo primero que ve un cliente cuando entra a su cuenta: qué cambios hubo. Tal vez en la bóveda, falta su KYC — que ahí se le notifique. Cambios en su solicitud de lo que nos vende, etc.»* **Dos canales** (correo **y** portal), **dominio abierto de eventos** (no solo KYC), y una tesis de producto suya que manda sobre el diseño: **el aviso es lo PRIMERO que ve el cliente al entrar a su cuenta**, no una campanita escondida. Eventos que él nombró: **bóveda**, **KYC pendiente/rechazado**, **solicitud de venta**. El «etc.» es suyo: el catálogo de eventos lo define el product-owner y lo aprueba él. **Absorbe P-94** (no se avisa por ningún canal; medido: 4 plantillas de correo en todo el sistema, 0 de KYC, 0 ficheros de notificaciones) y **condiciona P-95** (se puede rechazar N veces: la guarda entra **con** el aviso o antes, nunca después — hoy es inofensivo solo porque no se manda nada). ⛔ **Bloqueado por O-14 hasta que QA y techlead entreguen** (el product-owner no escribe mientras un gate mide). ⚠️ **CORRECCIÓN MEDIDA 2026-09-22 (orquestador):** el motivo que esta fila daba —«`PROJECT.md` lo leen **10 suites**»— es **FALSO**. Medido hoy sobre `869b9e3`: `grep -rnE "(readFile|readFileSync|join|resolve)\([^)]*PROJECT\.md|'PROJECT\.md'|PROJECT_MD" --include='*.ts' --include='*.tsx' --include='*.sh'` ⇒ **0 coincidencias**; los ficheros que lo mencionan lo **citan en comentarios**, no lo leen del disco ⇒ **escribir `PROJECT.md` no puede poner roja ninguna suite**. Lo destapó el **product-owner** al medirlo antes de escribir §S, y el orquestador lo verificó. El bloqueo de O-14 **sigue en pie por su motivo real** (no se construye mientras un gate mide); lo que cae es la premisa técnica. *Una nota que afirma un estado que nadie ha re-medido bloquea trabajo que sí se podía hacer* (O-5). | **product-owner** (catálogo de eventos + canales, borrador para el dueño) → arquitecto → backend+frontend | 2026-09-13 (alcance del dueño; **nada medido de implementación**) | `mail.templates.ts` (4 subjects, 0 de KYC); `grep -rli notification` ⇒ 0 |
| **O-14-b** | ⚠️ **`CLAUDE.md` NO es un fichero libre: lo leen 4 suites** (orquestador, 2026-09-13, medido al auto-auditarme). `backend/test/sell-request-states.spec.ts`, `backend/test/enum-values-parity.spec.ts`, `frontend/src/lib/mock/admin-bounties-mock.test.ts`, `frontend/src/lib/mock/fx-contract-mirror.test.ts`. Escribir mis propias reglas **mientras un gate mide** movería el suelo bajo sus pies igual que lanzar construcción — que es exactamente lo que O-14 prohíbe. **Medido a favor:** `PENDIENTES.md` **no lo lee ninguna suite**, así que mis commits de índice durante los gates de hoy eran seguros; y `91d4318` (O-14/O-15 en `CLAUDE.md`) se commiteó con **cero gates vivos**. No hubo incumplimiento — pero el hueco estaba abierto. Cierre: añadir la frase a O-14 la próxima vez que se toque `CLAUDE.md` **sin gates corriendo**. | orquestador | 2026-09-13 (medido) | `grep -rln CLAUDE.md backend/test frontend/src` ⇒ 4 ficheros |
| **P-97** | ⚠️ **M8 · Disputas se ve como una pantalla ROTA cuando simplemente está vacía** (hallado por el DUEÑO con captura, 2026-09-13; **medido por el orquestador**). Medido: `M8View.tsx:87` hace `(query.data ?? []).map(...)` **sin rama de vacío** ⇒ con cero disputas la pantalla pinta **el título y nada más**. Su hermana M4 sí la tiene y el dueño la vio en la misma sesión («Sin envíos con ese filtro», «Nada que preparar por ahora»), así que el contraste es visible y la incoherencia también. **Segundo hallazgo del mismo vistazo:** `getAdminDisputes()` (`frontend/src/lib/api.ts:4079`) **no acepta ningún argumento y no manda query**, y `M8View.tsx` **no tiene control de filtro**. El dueño lo dijo exacto: *«en disputas no hay nada que filtrar»*. El backend sí expone `?status=` — o sea que el eje existe en la API y **no existe en la pantalla**. | **frontend** (estado vacío) · ux-ui (si el filtro debe existir) | 2026-09-13 (medido por el orquestador sobre la captura del dueño) | `M8View.tsx:87`; `frontend/src/lib/api.ts:4079` |
| **O-14-c** | 🔴 **MIS INSTANTÁNEAS DE SEGURIDAD LE ROMPIERON LA MEDICIÓN A UN AGENTE — y lo detectó él, no yo** (orquestador, 2026-09-14). A mitad del pase de `D-AVISO-2` commiteé `64a70f7` («wip … NO verificada») **con el arreglo del agente dentro**. Él hizo la ablación —restaurar el código defectuoso para comprobar que su candado muerde— con `git show HEAD:<fichero>`, y `HEAD` **ya era mi instantánea con el arreglo**: salió **verde 10/10** y estuvo a punto de concluir que «la ventana depende de la carga». Falso. Lo rehízo con el **sha literal** y obtuvo el rojo real. Su frase, que es la regla: ***«Una ablación vale lo que vale el sha que restaura; nunca `HEAD` en árbol compartido.»*** ⚠️ **La clase:** O-14 dice que mientras un gate mide, el **árbol** es su instrumento. Esto añade el recurso que no contemplaba: **el HISTORIAL también lo es**. Un commit mío sobre trabajo ajeno en vuelo mueve el suelo de toda ablación que se ancle en `HEAD`. ⚠️ **Y el contexto que lo hace difícil:** las instantáneas las hago porque un gancho de la sesión exige el árbol limpio en cada parada, y porque un contenedor reciclado pierde el trabajo entero (O-10). **No es que sobren: es que tienen un coste que no estaba medido y ahora sí.** Mitigación inmediata, ya aplicada en los encargos: **todo encargo que pida ablación o mutación dice que se ancle en un SHA literal, nunca en `HEAD`**. Pendiente de decidir: si además conviene que las instantáneas vayan a una rama aparte en vez de a la rama de trabajo. **NO MEDIDO:** cuántas otras mediciones del día se anclaron en `HEAD` y pueden estar contaminadas por la misma causa. | **orquestador** | 2026-09-14 (medido por el agente de `D-AVISO-2`; verificado por mí en el historial: `64a70f7` precede a `dd3522b` y contiene el arreglo) | `git log --oneline 64a70f7 dd3522b`; `docs/BACKEND_NOTES.md` §BE-AV2 |
| **O-5-bis** | 🔴 **DOS de las TRES preguntas «abiertas» que le llevé al dueño YA ESTABAN CONTESTADAS — él me lo dijo, yo lo medí, y tenía razón** (orquestador, 2026-09-14). Él escribió: *«Checa bien mis respuestas, según yo ya respondí esas.»* **Medido:** **(86)** qué le pasa al pedido y a la bóveda en un contracargo está decidido en `PROJECT.md` en **cuatro sitios** (`:1477` «revierte la carta al inventario y refleja el estado de la orden»; `:2129` «contracargo revierte al inventario»; `:6868-6869`; `:7029` `contracargo` es estado vivo de M3). **No había nada que decidir.** **(87)** los seis motivos de rechazo **ya están en su pantalla y él los usó esta semana** — `KycRejectDialog.tsx:20` y `frontend/messages/es.json` («No se alcanza a leer…», «Falta una de las dos caras de la INE.», «La foto no es de una INE.»…). Pedirle que aprobara lo que ya usaba. **Solo la 85 (redacción de la regla de canal) nació de verdad después de sus respuestas, y no cambia ni un correo.** ⚠️ **La clase:** el product-owner levantó la 86 y el arquitecto la arrastró **sin re-medir si ya estaba contestada**, y **yo se la relayé al dueño DOS VECES sin comprobarlo** — es O-5 incumplida por mí al relayar, igual que O-15 nació de relayar una proporción ajena. *Una pregunta que afirma que algo no está decidido es una afirmación de estado, y O-1 le aplica entera.* Cierra: antes de llevarle una pregunta al dueño, `grep` del término en `PROJECT.md` y en `HECHOS.md`, y la pregunta cita esa medición o no se hace (O-6). | **orquestador** | 2026-09-14 (medido por mí tras su refutación; él tenía razón) | `PROJECT.md:1477,2129,6868-6869,7029`; `KycRejectDialog.tsx:20`; `frontend/messages/es.json` |
| **P-98** | ⚠️ **En ESPAÑOL, un importe NEGATIVO pierde el «MX» — helper compartido de DINERO** (hallado por **frontend** al construir la pantalla del dial de IVA, 2026-09-14; **medido por el orquestador**). `frontend/src/lib/format.ts:16` normaliza con `.replace(/^\$/, 'MX$')`, anclado en `^`: con signo delante el ancla **no coincide** y el símbolo se queda en `$`. Medido por mí ejecutando `Intl.NumberFormat` con los mismos parámetros: `es` `-690` ⇒ Intl `"-$6.90"` ⇒ normalizado **`"-$6.90"`** (pierde `MX`); `es` `690` ⇒ `"MX$6.90"` ✅; `en` `-690` ⇒ `"-MX$6.90"` ✅. ⚠️ **Solo en español, que es el idioma del dueño y el de su tienda**, y `$` a secas se lee como dólar. Alcance **NO MEDIDO**: cuántas superficies muestran hoy un importe negativo. ⛔ **Frontend NO lo arregló a propósito y con criterio**: es superficie de dinero de media app y había dos agentes backend escribiendo el mismo árbol (O-12); compuso el signo localmente (`signedMoneyCents`, `−` U+2212) para su pantalla y lo enrutó. Cierra: arreglar la normalización para que no dependa del ancla, con prueba de los cuatro casos de arriba. | **frontend** (dueño de `frontend/src/lib/`) | 2026-09-14 (medido por el orquestador ejecutando `Intl`, no leyendo) | `frontend/src/lib/format.ts:16`; `node -e` con los cuatro casos `es/en × ±690` |
| **O-1-bis** | 🔴 **MIS PASOS DE REVISIÓN ERAN IMPOSIBLES DE EJECUTAR, y la severidad que le conté al dueño estaba inflada** (orquestador, 2026-09-13, medido tras las capturas del dueño). Le di como pasos de verificación *«pega `?status=banana` en la barra de direcciones de M3/M4/M8/M1»*. **Medido: ninguna de esas pantallas lee la barra de direcciones** — `grep useSearchParams` en `m3`, `m4` ⇒ **cero**; `m1` solo lee `?tab=`. El frontend manda `status` desde su **desplegable**, que solo ofrece valores válidos (el dueño lo vio: *«en retiros es una dropdown list, no se puede tipear»*). ⇒ **Los pasos 1 a 6 de la lista no podían hacerse.** Y peor: repetí en tres cuerpos de solicitud de fusión que el `500` de P-84 era *«disparable desde la barra de direcciones por cualquiera con sesión de admin»*. **Para esas cuatro pantallas es falso**: hace falta llamar a la API directamente (`NEXT_PUBLIC_API_BASE_URL`, otro host), no escribir en la barra del navegador. El defecto era real y el arreglo correcto; **la vía de explotación que describí, no**. ⚠️ **Lo que SÍ se sostiene y no se toca:** P-89 (catálogo) es **público y sin sesión**, y eso lo medí yo por HTTP — esa severidad era correcta. | orquestador (corregir la lista y el relato) | 2026-09-13 (medido: `useSearchParams` ⇒ 0 en m3/m4) | `m3`,`m4` sin `useSearchParams`; `api.ts:3995,1229` mandan `status` desde el desplegable |
| **P-87** | 🔴 **La base de datos compartida de integración está sucia y produce 15 rojas FALSAS** (QA, 2026-09-12, y es la **segunda vez** que esa trampa produce un reporte falso en este proyecto). Medido: sobre `tcg_marketplace` compartida, **3 suites / 15 pruebas en rojo** con errores del tipo `Expected "Av. E2E 123" / Received "Calle Nueva 456"` — residuo de sesiones anteriores en `buylist`/`pricing`/`graded`. Sobre **base virgen** (`tcg_qa_a5`): **34/34 suites, 509/509, exit 0**. Ya produjo antes el reporte de «3 rojos preexistentes» que la propia QA refutó. Cierre: que `test:integration` **cree base efímera**, o un `--fresh-db` documentado; comprobación = **dos corridas seguidas sobre la misma base salen verdes**. | **devops** | 2026-09-12 (medido por QA, las dos configuraciones) | `backend/package.json` (`test:integration`); `scripts/stack-native.sh` |
| **Stream C** | El disco (P-53) | backend | 2026-09-11 | ídem |
| H1 | Protección de ramas `main`/`production` (required checks `ci-ok`/`sast-ok`/`e2e-ok`; ruleset JSON en `docs/DEVOPS_NOTES.md` §56.8). Consecuencia: un push directo solo pasa si el SHA ya tiene los 3 checks verdes — **DECISIÓN DEL DUEÑO**. **Evidencia NUEVA 2026-09-13 (medida por el orquestador):** la publicación `9050d59` (PR #31, el KYC) **salió a producción con CI en ROJO y nadie lo vio** — run `34692360680`, job `format-mix` en `failure` ⇒ `ci-ok` en `failure`. Sin protección de ramas, un check rojo **no impide publicar**: solo lo impide que alguien lo mire. La publicación siguiente (`d6b31cb`) salió verde en los tres (`34737215436`/`34737215437`/`34737215464`), así que la condición está cerrada — pero **el agujero que la dejó pasar no**. | HUMANO (decide) · devops (activa) | **2026-09-13** (re-medido: rulesets sigue `[]`; + el caso real de `9050d59`) | `GET /repos/…/rulesets` → `[]`; run `34692360680` job `format-mix`=failure, `ci-ok`=failure |
| **P-88** | ⚠️ **Un formateador automático ad-hoc mezcló reformateo con lógica en un fichero de dinero, y el candado que lo caza salió rojo sin dueño** (orquestador, 2026-09-13). Medido sobre el run `34692360680` (publicación `9050d59`): `check-format-mix.sh` marcó `backend/src/modules/admin/admin.controller.ts` — **128 líneas de cambio real** escondidas entre cientos de líneas de reformateo. Eso es exactamente lo que BL-27 existe para impedir: **el gate de seguridad y el techlead revisan POR DIFF**, y una línea de dinero entre cientos de reformateo no se ve. **El candado hizo su trabajo** (se puso rojo, con el fichero exacto); lo que falló fue que **nadie miró la roja** (⇒ H1). **Estado hoy:** el fichero ya quedó formateado, así que `d6b31cb` salió **verde** en `format-mix` — la mezcla no se repite. Queda abierto **por qué** pasó: `npm run lint` **no corre prettier** (el `extends: ['prettier']` de eslint apaga las reglas de formato a propósito), así que nada impide que un agente vuelva a pasar un prettier ad-hoc. Cierra: que el encargo a los agentes prohíba el formateo ad-hoc, o que el candado corra **antes** del commit, no después del push. | orquestador (encargo) · devops (si se mueve el candado) | 2026-09-13 (medido sobre el run real) | `scripts/check-format-mix.sh`; run `34692360680` job `format-mix`; `docs/DEVOPS_NOTES.md` §36 |
| DO-D4 | `dast-release` en `report_only: true` hasta que **seguridad** lo suba a bloqueante; caduca el **2026-10-06** (job `dast-report-only-expiry` pone rojo CI) | seguridad (decide) · devops | 2026-09-11 | `grep -c 'report_only: true' .github/workflows/deploy.yml` |
| Deuda gates 2026-09-11 | Fichas nuevas con comprobación de cierre: backend BE-82..87, frontend GA-D1..D7, devops DO-D1..D10 (incl. DO-D2/DO-D3: se cierran con el primer push real a `production`) | rol dueño de cada ficha | 2026-09-11 | `docs/TECH_DEBT.md` bloques «… · 2026-09-11 · gates …» |
| Arquitecto (post-A) | Peticiones abiertas del stream: `orderNumber` en `OrderSummaryDTO`/`OrderDetailDTO` (hoy la columna PEDIDO muestra UUID contra backend real); `customer {id,name,email}` en fila de M4; BE-82 (`details.field` en «ausente» requiere `exceptionFactory`); preguntas §4.47.9 al dueño (allowlist de `PATCH /users/me`, edición de nombre por admin, correos del buylist con nombre derivado) | arquitecto → backend/frontend | 2026-09-11 | `docs/FRONTEND_NOTES.md` §68.4; `docs/ARCHITECTURE.md` §4.47.9 |
| P-IVA-INCL | Precio con IVA incluido, sin línea aparte. **DEPLOY 2 SÍ está especificado** en contrato (§M10-IVA.6, `docs/API_CONTRACT.md:17107-17121`); falta implementarlo y la decisión de «cómo se muestra» | product-owner → arquitecto → frontend+backend | 2026-09-11 | `AmountBreakdown.tsx:82`, `orders.service.ts:592` (`IVA_EXCLUSIVE`); cero escritores de `IVA_INCLUSIVE` en producción |
| P-BL | Stream buylist v1.59/v1.60: **1 de 7 cerrado** (`legalName`, `admin.service.ts:47,55-68`). §M5-D abierto (las 4 estructuras siguen); §M5-A **desalineado**: backend emite `scope: per_request`/`per_request_offer` (`buylist.service.ts:1585,3587`) y el frontend ya los retiró (`error-audience.ts:42`); §M5-I, boundary, BL-42, D50 abiertos | backend (arquitecto para D50) | 2026-09-11 | `grep -n BUYLIST_CAP_PER_REQUEST_CENTS backend/src/modules/settings/settings.constants.ts` → `:77,289,949,1058`; `HISTORIAL.md:110-166` |
| P-53 | Disco: `PriceReference` una fila/producto/día; `evidenceDate` **ni se escribe ni se lee** (9/9 hits son el DTO de un proveedor) | backend | 2026-09-11 | `backend/src/modules/catalog/card-product-resolver.service.ts:201,218-233`; `schema.prisma:967` |
| P-56 | Wishlist (money-critical) — cero rastro en el árbol | arquitecto → backend+frontend | 2026-09-11 | `grep -rni wishlist backend/src frontend/src docs` → 0; falta alcance (product-owner) |
| P-58 | «Marcar recibida»: el botón vive **solo en `cotizada`** (el paso equivocado, `M5View.tsx:991`), no «en cualquier estado»; el servidor sí acepta desde cualquier estado vivo (`buylist.service.ts:5492` → `liveRequestWhere()` `:5654`) | frontend (mitad 1) · arquitecto → backend | 2026-09-11 | `buylist.service.ts:5492,5654`; `M5View.tsx:991-1001` |
| P-59 | La reserva no conoce a su dueño: `where` sin eje de usuario/sesión; invitado ni escribe titularidad | arquitecto → backend | 2026-09-11 | `orders.service.ts:431,436`; `guest-checkout.service.ts:141`; TTL `guest-checkout.constants.ts:43` |
| P-60 | Entregabilidad: falta DMARC | **HUMANO** (DNS) | — | registro DMARC en el DNS de `tcghunt.mx` |
| P-61 | Catálogo de Vender se ve chico: carrito lateral fijo de 360 px en escritorio; drawer solo móvil | ux-ui → frontend | 2026-09-11 | `BuylistView.tsx:323,350-352,386-387` |
| P-65 | Fotos 5–10 s: los cuatro eslabones siguen en serie; cuál pesa NO MEDIBLE sin levantar la app | frontend; arquitecto si toca API | 2026-09-11 | `(storefront)/page.tsx:1`; `(storefront)/_home/FeaturedCarousel.tsx:708`; `CardImage.tsx:72-78` |
| P-66 | Panel de admin: **8 de 9 puntos abiertos** (B2 requiere navegador); ni el copy «beta cerrada» aprobado por el dueño se corrigió (`es.json:2539`) | ux-ui → frontend | 2026-09-11 | cuerpo del ítem; `git diff --stat 9ff373f..HEAD -- "(admin)"` = solo M10 y M2 |
| P-67 | Inventario de datos para analytics — no existe doc ni sección | arquitecto/backend → product-owner | 2026-09-11 | `ls docs/`; `grep -rni analytics docs/ PROJECT.md` → 0 |
| P-68 | FX: modo por defecto = centinela `legacy`; lo decide `fx_manual_override_rate`; fallback duro 18 | devops (consulta) · backend | 2026-09-11 | `fx-mode.ts:285-293` (antes `:157`), `:56,380`; `fx.service.ts:153-154,340` (antes `:85`); la SQL vive solo en el cuerpo |
| P-69 | Precio de mercado se pierde entre paso 1 y 2 al subir sellado; `sealedPriceSource` viaja y nadie lo consume | backend/frontend | 2026-09-11 | `SealedAddFlow.tsx:172`; `sealed-product.service.ts:65` (antes `:63`); `grep sealedPriceSource SealedAddFlow.tsx` → 0 |
| P-70 | Decks Meta — **bloqueante CAMBIÓ**: `pricing-iva-v2.1` ya tiene cuerpo (= `PROJECT.md` §Q / D54, `:5708-5714`); encadenado a P-IVA-INCL DEPLOY 2 publicado | product-owner → … | 2026-09-11 | `docs/specs/DECKS_META_V1.md:14`; `money.ts:379` (antes `:374`); `API_CONTRACT.md:17109` |
| P-71 | Código corto del set: `ptcgoCode` se guarda y **nadie lo lee** (cero en `frontend/src` y en el contrato) | backend (ingesta) + frontend | 2026-09-11 | `schema.prisma:510` (antes `:497`); `catalog-sync.service.ts:1294,1304` (antes `:918`) |
| P-72 | «SIN PRECIO RESOLUBLE» dice dos cosas: el DTO de la cola no lleva `pendingReason` (`contract.ts:2396-2414`); copy único `es.json:1232` | frontend + arquitecto | 2026-09-11 | `pricing.service.ts:877`; `pricing-curve.ts:566-574`; `inventory.service.ts:359-360` |
| P-46 | Sincronizar sellado «0 presentaciones»: **CERRADO EN CÓDIGO** (`47c97c1`, dentro de `c13f417`: match tolerante al prefijo, `sealed-product.service.ts:777-798`). **Falta verificar en producción** (sync de Pitch Black / Chaos Rising) y el follow-up de frontend (guiar al linker cuando da 0). Singles siguen sin el arreglo (`card-product-resolver.service.ts:225-238`) | HUMANO/orquestador (verificar) · frontend (follow-up) | 2026-09-11 | correr la sync en producción y contar presentaciones |
| Razón social | Footer imprime «TCG HUNT · tcghunt.mx · © 2026» sin placeholder (`layout.tsx:58-65`, `footer.ts:13-18`); falta el dato del dueño | **HUMANO** | 2026-09-11 | `es.json:11` / `en.json:11` |
| Seguridad · release A | **Veredicto 2026-09-11 sobre `abecf73`: APROBADO CON CONDICIONES para modo prueba; dinero real BLOQUEADO** por: **C6** (devops + humano: en ventana autorizada, 6 logins a prod con `X-Forwarded-For` rotatorio ⇒ 429 al 6.º, 6/6, y anotar cabeceras reales tras el edge de Railway), **C7** (backend: throttle por identidad — login/google/register por email, change-password por userId — y test que fije `trust proxy=1`), **C2-bis** (devops: retirar `report_only: true` de `dast-release` ≤ 2026-09-25), **P-GL-2** (devops: exención de gitleaks por valor, no por ruta `docs/*.md`/`security/*`), **P-SEED-1** (backend: `assertSeedTarget` rechaza `?host=`/`options` de libpq), **S-NAT-1** (devops: `secrets.env` a 0600), **P-REDIR-1** (frontend: `safeNext` rechaza `\`/`%5C`). Rutas de backend ocupadas por Stream B: enrutar C7/P-SEED-1 al cerrar B | devops · backend · frontend · humano (C6) | 2026-09-11 | `docs/SECURITY_NOTES.md` bloque superior; `docs/PENTEST_NOTES.md` bloque superior |
| Seguridad C3 | Condición C3 del veredicto (humano/QA: `gh run view 34538020057 --log \| grep -m1 "Smoke (real) specs:"` con `checkout`, `guest-checkout`, `shipments`). **C1, C2 (parte medible), C4 y C5 cerradas en `main` el 2026-09-11** (ver `HISTORIAL.md` → «FUSIONADO … Stream A + andamiaje de CI»); C2 residual **cerrado el 2026-09-11** (medido por el orquestador): el primer push a `production` (`c8bee65`) disparó el `dast-release` real y salió **verde** — run `34633179107`, trabajos «Autoprueba del candado (canario vulnerable)» y «DAST contra el stack efímero», ambos `success`; queda solo DO-D3 | humano (C3) · devops (DO-D2) | 2026-09-11 | `docs/SECURITY_NOTES.md:237-249`; `docs/TECH_DEBT.md` DO-D2 |
---

# SIGUIENTE RELEASE — «LA CUENTA DEL CLIENTE» (aprobado por el humano, 2026-09-10)

### Añadidos 2026-09-11 02:35 UTC (durante la publicación de `c9ba265`)

- **P-IVA-INCL · Precio con IVA incluido, sin línea aparte (`IVA_INCLUSIVE`).** Decisión del dueño 2026-09-11:
  «ponlo como pendiente». Hoy el cliente ve «MXN sin IVA» en catálogo y una línea «IVA 16%» en checkout
  (`frontend/src/components/ui/AmountBreakdown.tsx:82`, `frontend/messages/es.json:315`); M-50 ya deja cada
  pedido marcado con su convención (`orders.service.ts:586`, `guest-checkout.service.ts:163`). Falta: el
  DEPLOY 2 de M-50 (contrato §M10-IVA) — decisión de product-owner/arquitecto sobre cómo se muestra, y
  frontend+backend. **Dinero ⇒ triple veredicto.** No medido: qué dice el contrato hoy sobre DEPLOY 2.

> Arranca **en cuanto se publique el release actual**. Tres work streams **disjuntos** por el mapa de
> módulos de `CLAUDE.md`, así que corren **en paralelo** sin pisarse. Una sesión = un stream = una rama.

## 🥇 Stream A — «La cuenta del cliente» (el principal)
> ✅ **FUSIONADO en `main` el 2026-09-11** (sesión 2; QA + techlead aprobados; 79 commits). Lo de abajo se conserva verbatim como alcance del stream. Falta el **release**: fase de seguridad + checklist de despliegue (`ARCHITECTURE.md` §4.47.10.4).
**Módulos:** backend `auth`, `users`, `settings`, `mail` · frontend `(auth)` y perfil.
**Rama sugerida:** `claude/cuenta-del-cliente`

| Pendiente | Qué le pasa hoy al cliente |
|---|---|
| **P-57(a)** | **No existe pantalla de perfil.** No puede ver ni cambiar correo, direcciones, facturación ni estado de verificación. ⭐ **El servidor YA lo expone todo** (`GET`/`PATCH /users/me`, direcciones, facturación, KYC): **falta solo la pantalla.** |
| **P-57(b)** | ⭐⭐ **Cada compra de invitado no reclamada en el momento se queda FUERA DE LA BÓVEDA PARA SIEMPRE.** El mecanismo existe entero y bien hecho; `GET /orders/claimable` **no lo consume nadie**. Ubicación decidida con el humano: aviso **en la bóveda** y en pedidos. |
| **P-73** | Entrar con Google **inventa un nombre** que nadie puede corregir, y los envíos salen **sin destinatario**. |
| **P-75** | Se le dice *«debes cambiar tu contraseña»* **y no hay dónde hacerlo**. El ciclo no cierra. |
| **P-55** | Arma el carrito de venta, inicia sesión, **y lo pierde**. |

**Por qué juntos y por qué primero:** son cinco síntomas de **una sola ausencia** —no hay «mi cuenta»—, y
P-57(b) cuesta bóvedas todos los días. La bóveda es la propuesta de valor.

## 🥈 Stream B — «Lo que se rompe con el dinero»
**Módulos:** backend `orders`, `shipments` · frontend `(storefront)` pedidos.
**Rama sugerida:** `claude/ordenes-pacto`

| Pendiente | Qué |
|---|---|
| **P-58** | 🔴 «Marcar recibida» se ofrece desde **cualquier estado** — se salta el pacto con el vendedor. |
| **P-59** | La reserva propia **bloquea el reintento del mismo cliente**. |

## 🥉 Stream C — «El disco»
**Módulos:** backend `pricing` · devops.
**Rama sugerida:** `claude/disco-pricing`

**P-53** — 28,559 filas/día (~13 MB/día) que en su mayoría **no cambian nada**. La cura está
identificada y no se ha implementado: la columna **`evidenceDate`** existe en el esquema y **nadie la
escribe ni la lee** — es el sitio para distinguir «el precio no cambió» de «el proveedor no respondió».
⚠️ Antes de tocar, re-medir: `sealed-catalog.service.ts:334` (gráfica por ventana) y
`hasRecentIngest()` (`price-ingest.service.ts:344`) **sí dependen** de que haya filas de hoy.

---

## ⛔ Lo que NO entra, y por qué

- **P-70 · Decks Meta.** Funcionalidad nueva y grande. **Su propio spec exige correr sola**, sin nada que
  toque `money.ts` ni el contrato. Mezclarla con arreglos hace que un problema en cualquiera detenga a
  los dos. **Va sola, después.** ⚠️ Y arrastra un bloqueante ya verificado: el spec cita
  `pricing-iva-v2.1`, que **no existe en este repo** — hay que preguntarle al humano qué es antes de
  arrancar.
- **P-60 · DMARC.** No es un release: son **diez minutos del humano** en el panel de su dominio. Sin eso
  los correos siguen cayendo en spam.
- **`D-GT-1` / `§M2-GT`** (el grupo TCGCSV de un set): techlead lo dejó fuera del release actual **en
  primera posición del siguiente**, serializado. **Cruza dos streams y toca dinero** ⇒ el orquestador lo
  serializa **antes** de que A, B o C toquen `catalog`/`pricing`/`inventory`, y va con triple veredicto.

## Zonas compartidas — serializar, no paralelizar
`backend/src/common/`, `backend/src/config/`, `backend/prisma/` (schema), `frontend/src/components/`,
`frontend/src/lib/`, `frontend/src/hooks/`, `docs/API_CONTRACT.md`. **Un solo stream a la vez**, y todo
cambio de contrato o de schema pasa por el arquitecto primero (regla 9).
⚠️ Aviso concreto: **A y B comparten `frontend/src/lib/verdict.ts` y `components/ui/VerdictNotice.tsx`**
si alguno toca avisos de resultado. Y **A toca `shipments` en P-73** (el destinatario), que es módulo de
**B** ⇒ **serializar ese punto**: lo hace A, y B no entra a `shipments` hasta que aterrice.

---

## Abiertos — cuerpos (verbatim)

### Infraestructura · Disco de la base de datos (2026-09-01)

#### P-53 · 💾 El disco de Postgres se llena por el ritmo de escritura del historial de precios — MITIGADO, falta la cura
- **Detectado por el humano:** alerta de Railway «High Volume Usage — postgres-volume is at 77% capacity».
- **✅ Mitigación aplicada (humano, 2026-09-01):** volumen ampliado. **El reloj de saturación se detuvo.**
  Queda pendiente anotar el tamaño nuevo y rehacer la proyección con él.
- **Medición real en producción (solo lectura, consola de Railway):**
  | Dato | Valor |
  |---|---|
  | Disco usado / disponible | 317 MB de 434 MB (75%) |
  | `pgdata/base` (datos) | 171 MB |
  | `pgdata/pg_wal` (bitácora) | **145 MB — 46% de lo ocupado** |
  | Base de datos completa | 148 MB |
  | `PriceReference` | **101 MB — 68% de la base** |
  | Filas de `PriceReference` | 222,614 (2026-08-17 → 2026-09-01, 16 días) ⇒ ~476 B/fila |
- **Causa raíz (confirmada por consulta, NO por hipótesis):** el **ingest de singles de TCGCSV** escribe
  **una fila por producto por día**, se muevan o no los precios. El 2026-08-28 el ritmo saltó de **2,062 a
  ~28,570 filas/día (×14)** y lleva 5 días sostenido — es el nuevo estado estable, no un pico.
  Desglose del día 2026-09-01: `tcgcsv_singles/raw:NM/market` **28,559** · `pokemonpricetracker/graded:PSA:10`
  12 · `graded:PSA:9` 6.
  ⚠ **Corrección registrada:** el orquestador atribuyó primero el salto al pipeline PSA. **Era falso** —
  el PSA aporta 18 filas de 28,577. La causa es el ingest de singles.
- **Proyección que motivó la ampliación:** ~13 MB/día contra 107 MB libres ⇒ saturación ≈ **2026-09-09**.
  Con el disco lleno Postgres **deja de aceptar escrituras** (sin pedidos, sin altas, sin capturas de
  inventario) y compactar la tabla exige espacio libre ≈ su propio tamaño (101 MB): esperar cerraba la
  puerta al arreglo, no solo al servicio.
- **⚠ Una política de retención por antigüedad NO resuelve esto.** El historial completo son 16 días: hoy
  «conservar 90 días» no borraría ni una fila. El problema es el **ritmo diario**, no la basura vieja.
  (El orquestador propuso retención antes de medir; queda anotado para no repetir el camino.)
- **Lo que sí queda por hacer:**
  - **(devops) Acotar el WAL.** 145 MB de bitácora con **cero replication slots** (verificado: la consulta a
    `pg_replication_slots` devolvió 0 filas ⇒ no hay fuga). Es Postgres con los valores de fábrica,
    dimensionados para un disco mucho mayor. Bajar `max_wal_size` recupera del orden de **100 MB**. Requiere
    reinicio de Postgres ⇒ **con respaldo y ventana**, no en caliente.
  - **(arquitecto → backend) Escribir menos por día.** Palanca de fondo: hoy se guarda una fila diaria por
    carta **aunque el precio no se haya movido**, y la mayoría no se mueve. Escribir solo ante cambio recorta
    el volumen de forma drástica.
    🔴 **Money-critical:** toca qué tan **fresco** se considera un precio (`capturedDate`/`evidenceDate`,
    `stale()`) y roza la regla «no se fabrican puntos» de las series del portafolio y de los sets. Mal hecho,
    una carta se queda con precio viejo **sin que nada avise**. Pasa por el **arquitecto** (regla 9) y exige
    **triple veredicto (QA + techlead + seguridad)** antes de producción.
  - **(devops) Vigilancia.** Hoy nos enteramos por la alerta de Railway al 77%. Falta un aviso propio del
    crecimiento del disco y del ritmo de filas/día, para no volver a descubrirlo a 8 días del tope.
- **Consultas de diagnóstico (solo lectura) para repetir la medición:** tamaño por tabla vía
  `pg_total_relation_size`; `du -sh /var/lib/postgresql/data/pgdata/*`; `pg_replication_slots`;
  `SELECT "capturedDate", count(*) FROM "PriceReference" GROUP BY 1 ORDER BY 1 DESC`.


### Encontrado por el humano en producción (2026-09-08, tras publicar el ciclo de compra)

#### P-56 · ⭐ WISHLIST del cliente — «dime qué buscas y te la consigo» — pedido por el humano
- **La idea:** el cliente arma una **lista de deseos** con las cartas que anda buscando. La plataforma
  le hace saber que **podría conseguírsela a cierto porcentaje por encima del mercado**.
- **Por qué es más que una lista:** hoy solo sabes qué te compran de lo que YA tienes. La wishlist te
  dice **qué te comprarían si lo tuvieras** — es tu demanda insatisfecha, medida, y hoy es invisible.
- **⚠️ Conecta con los bounties, y ése es el valor real.** El bounty es *«pago X por esta carta»*
  (oferta); la wishlist es *«alguien la quiere»* (demanda). **Una alimenta a la otra**: N clientes
  buscando la misma variante es exactamente la señal para levantar un bounty. Diseñar las dos sin
  mirarse sería construir dos mitades de lo mismo.
- **🔴 Money-critical, y no es obvio:** *«te la consigo a X% sobre mercado»* es **un compromiso de
  precio con el cliente**. Hay que decidir si es vinculante, cuánto dura, qué pasa si el mercado se
  mueve entre la promesa y la entrega, y cómo se cruza con la escalera de redondeo y el tope de
  compra. Pasa por **arquitecto** (regla 9) y exige **triple veredicto**.
- **Preguntas para el humano, sin asumir:** ¿el porcentaje es un dial global, por rareza, o por
  carta? ¿la promesa caduca? ¿se avisa al cliente cuando la conseguimos, y con qué plazo para que
  responda? ¿la wishlist es privada o alimenta un ranking público («las más buscadas»)?
- **Rol dueño:** arquitecto (diseño) → backend + frontend. **Sin empezar hasta que el humano cierre
  el alcance.**

#### P-58 · 🔴 «Marcar recibida» se ofrece desde CUALQUIER estado — se salta el pacto
- **Encontrado por el humano** mirando la pantalla; **seguridad lo había visto por el código** en su
  pase y lo dejó anotado. Dos caminos independientes, mismo hallazgo.
- **Medido:** la guarda de `receive` (`buylist.service.ts:5488`) es `liveRequestWhere()` — solo exige
  que la solicitud no esté cerrada, **no que esté en el paso correcto**. Y la interfaz ofrece el
  botón desde el paso 1.
- **Por qué importa, y no es cosmético:** desde **«Cotizada»** marcar recibida salta al paso 5 **sin
  que exista precio pactado ni aceptación del vendedor** — acabas con las cartas de alguien sin
  acuerdo. Desde **«Ofertada»** es peor: **le cierra la ventana al vendedor**, que ya no puede
  aceptar ni declinar.

- **⚠️⚠️ ANTES DE TOCAR LA GUARDA — LEER ESTO (medido 2026-09-08, y contradice la cura obvia).**
  La guarda **NO está floja por descuido: está por EXCLUSIÓN a propósito**, y el porqué está escrito
  en el bloque de documentación de `receive`. Los hechos que dejó quien la escribió:
  - **La mesa dispara los verbos EN CADENA.** En el incidente que originó la guarda, `receive` y
    `verify` se ejecutaron seguidos tras `confirm-shipment`, y **la bitácora real muestra
    `receive`→`verify` con 20 ms de diferencia**. No es un caso teórico: es cómo se trabaja.
  - Su regla, textual: *«Una guarda que rompe el trabajo legítimo del día siguiente no es más segura:
    es la que alguien acaba desactivando.»* Misma dirección que el **criterio 129** (estados vivos
    por complemento): olvidarse falla hacia el lado seguro.
  - El segundo término, `closedAt: null`, **no es redundante** aunque lo parezca: ya hubo en la base
    filas con `closedAt` sellado y estado no-terminal, y sobre ésas el término de estado por sí solo
    dejaba pasar la transición. *Una guarda no puede apoyarse en el invariante que el bug rompió.*
  ⇒ **Apretar a «solo desde el estado X» sin más inventaría una máquina de estados que la mesa no
  usa, y rompería la operación real.** Quien lo intente sin leer ese bloque va a romper algo que hoy
  funciona y a creer que lo arregló.

- **Cómo se cierra bien, en dos mitades separables:**
  1. **La barata y sin riesgo (hacer ya):** que **la interfaz no ofrezca el botón donde no toca**.
     Eso quita el 100% del camino accidental —que es como lo encontró el humano— **sin tocar la
     guarda del servidor**. Rol: **frontend**.
  2. **La de fondo (decisión, no parche):** ¿desde qué estados es legítimo `receive`? Lo decide el
     **arquitecto**, y con las dos evidencias delante: el agujero del pacto **y** el encadenamiento
     de 20 ms de la mesa. Si de ahí sale una guarda más apretada, la escribe **backend**.
- **Rol dueño:** frontend (mitad 1, ya) · arquitecto → backend (mitad 2, con la evidencia de arriba).

#### P-59 · 🛑 La reserva propia bloquea el reintento del mismo cliente
- **Encontrado por el humano:** se le congeló el pago, reintentó, y **la carta ya no estaba** —
  la había reservado su propio intento fallido.
- **Medido:** el inventario se reserva **60 minutos** (`GUEST_ORDER_RESERVATION_TTL_MIN`) y un
  barrido cada 15 minutos libera lo no pagado. **No se pierde nada** — pero el cliente espera hasta
  una hora por un pago que se le cayó, y ve «no disponible» sin explicación.
- **Lo correcto:** que el mismo cliente/sesión **recupere su propia reserva** al reintentar, en vez
  de chocar contra ella. **Rol dueño:** arquitecto → backend.

#### P-60 · ✉️ Entregabilidad del correo: falta DMARC y el dominio es nuevo
- **Medido:** el correo de la oferta **se mandó y se entregó** (Resend: `Delivered`) — y **cayó en
  spam** en Hotmail. No es defecto de código: es reputación. `tcghunt.mx` tiene 17 días y **dos
  correos en 15 días**; SPF y DKIM verificados, **DMARC ausente**.
- **⚠️ Por qué urge más de lo que parece:** el correo de **verificación de cuenta** es la puerta de
  entrada — sin verificar, el sistema **bloquea comprar y vender**. Si ese correo cae en spam, el
  usuario nuevo se va y **nadie se entera**.
- **Acción (humano/devops):** registro TXT `_dmarc` con `v=DMARC1; p=none; rua=mailto:…` (modo
  observación, sin riesgo); marcar los correos como «no es spam»; el volumen hace el resto.

#### P-61 · 🖼️ El catálogo de Vender se ve chico — carrito a pop-up
- **Propuesta del humano:** mover el carrito a un pop-up y usar ese espacio para mostrar las cartas
  más grandes, como en el inventario de admin.
- **⚠️ Restricción que el diseño debe respetar:** ese panel carga hoy **dos cosas que no pueden
  esconderse**: la llamada a **iniciar sesión** (es donde el vendedor descubre que necesita cuenta) y
  el mensaje de que **la guía la ponemos nosotros y no paga nada de su bolsillo** (responde la duda
  que frena al vendedor primerizo). Hay que **reubicarlas**, no solo mover el carrito.
- **Rol dueño:** ux-ui → frontend.


#### P-65 · 🖼️ Las fotos tardan 5–10 s en aparecer — reportado por el humano
- **Medido en el código (no supuesto): no es una causa, son cuatro eslabones EN SERIE.**
  1. **La home y el catálogo son pantallas de cliente** (`'use client'` + TanStack Query en
     `frontend/src/app/[locale]/(storefront)/page.tsx`). Antes de que exista siquiera la *dirección*
     de la primera foto hay que: bajar el HTML → bajar y arrancar el JavaScript → preguntar al
     backend → recibir respuesta. **La foto empieza a bajarse en el cuarto viaje, no en el primero.**
  2. **La teja líder del carrusel pide la imagen HD** (`FeaturedCarousel.tsx:708`,
     `imageLargeUrl` → `_hires.png` de pokemontcg.io: cientos de KB, frente a las ~40–60 KB de la
     chica). Es justo la imagen que decide cuándo el visitante siente que «ya cargó la página».
  3. **Las fotos no pasan por nosotros.** Todas se piden directo a `images.pokemontcg.io` con `<img>`
     plano (`components/ui/CardImage.tsx`): ni las redimensionamos, ni las convertimos a formato
     moderno, ni las guardamos en caché propia. Cada visitante paga el viaje al servidor del
     proveedor, con su latencia y el peso original.
     - ⚠️ **CORRECCIÓN (2026-09-08, mía).** Aquí decía que *«el único sitio del front que usa el
       optimizador de Next es el logo de expansión (`SetPlate.tsx`)»*. **Es falso.** Lo deduje de que
       un `grep` de `next/image` devolvía ese fichero — y **la coincidencia era un COMENTARIO** que
       dice literalmente *«sin next/image»*. **No hay una sola línea de `next/image` en el frontend**:
       todas las imágenes son `<img>` crudo (Nivel B, `ARCHITECTURE §4.41.7`). Propagué el error a un
       encargo de seguridad y ahí hizo ver un riesgo más pequeño de lo que era; lo cazó el agente al
       verificar en vez de ejecutar. **La lección: un `grep` dice dónde aparece un texto, no qué hace
       el código.**
  4. Las demás van en `lazy` y eso **está bien** — no es ahí donde se van los segundos.
- **Lo que NO pude medir desde aquí, y decide cuál es la cura:** este contenedor tiene bloqueada la
  salida a internet (`tcghunt.mx` e `images.pokemontcg.io` devuelven 403 en el proxy), así que **no
  sé cuál de los cuatro eslabones se lleva los segundos**. La distinción no es un detalle: si el que
  tarda es el backend (Railway despertando, o la consulta de catálogo), optimizar imágenes **no
  arregla nada**.
  - **Dato que el humano da en un minuto:** F12 → pestaña **Red** → recargar → decir (a) cuánto tarda
    la llamada al backend y (b) cuánto tarda la primera foto. Con eso se sabe qué atacar.
- **Palancas, de más barata a más cara** (todas reales, ninguna aplicada):
  - **(a)** usar la imagen chica también en la teja líder — una línea, ahorra cientos de KB en la
    imagen que marca el tiempo percibido;
  - **(b)** servir las fotos por el optimizador de Next/Vercel (redimensiona + WebP + caché en el
    borde) — cambio acotado en `CardImage`. ⚠️ consume cuota de Vercel, **que ya está al 75%**;
  - **(c)** pintar la primera pantalla en el servidor, para que la foto empiece a bajar en el primer
    viaje y no en el cuarto — cambio grande: es rediseñar cómo carga la home;
  - **(d)** copiar las fotos a almacenamiento propio (R2) y servirlas desde ahí — quita la
    dependencia del tercero; es un proyecto aparte.
- **Cruce:** (b) y (d) tocan `remotePatterns` de `frontend/next.config.mjs`, hoy abierto a
  `hostname: '**'` (cualquier host) — mismo terreno que la deuda **M47-R1**.
- **Rol dueño:** frontend para (a) y (b); arquitecto si se va a (c) o (d).
  **Antes de tocar nada: la medición del navegador.**

#### P-66 · 🧟 Dar una vuelta al panel de administración — ✅ DIAGNOSTICADO (ux-review, 2026-09-08) · **VEREDICTO: RECHAZADO**
- **Pedido del humano:** *«siento que tenemos varios zombies ahí que no nos ayudan, o temas de navegabilidad»*.
- **Cómo se midió:** bundle de producción con mocks recompilado sobre `9ff373f`, recorrido en Chromium a
  **1280×800 y 390×844**, como `super_admin` y como `vault_operator`. Lo no medido va marcado como tal.

##### 🔴 Bloqueantes
- **B1 · M5 (Buylist) enseña TODO lo que existe, no lo que toca ahora.** **Diez pestañas en dos barras
  apiladas** (4 «colas del ciclo» + 6 de estado) y dos jerarquías en la misma pantalla. En «Verificando»,
  una solicitud de 3 cartas pinta **14 botones**; con 4 solicitudes es una pared, y **«Pagar por SPEI»
  —dinero— queda al fondo**. La única pista de qué toca ahora va en 11 px. Y la lista de solicitudes
  empieza a **≈660 px en escritorio y ≈880 px en móvil** (bajo el pliegue): esto es, literalmente, lo que
  el humano llamó *«súper escondidas»*. **Rol:** ux-ui → frontend.
  - ⚠️ **P-58 confirmado y precisado:** «Marcar recibida» **no es una fuga** — está cableado a `status ===
    'cotizada'` **a propósito**, o sea exactamente al paso donde no debería estar.
- **B2 · Tres pantallas DESBORDAN en 390 px** (medido, `scrollWidth − innerWidth`): **M5 +419 px**
  (la página se renderiza a 809 px: hay que hacer scroll lateral para llegar a «AUTORIZAR Y MANDAR»),
  **M1 +89 px**, **M2 +35 px**. Las tres se saltan `DataTable`, que **sí** colapsa a tarjetas. *(Bounties
  ya no desborda: 0 px, verificado.)* **Rol:** frontend. ⚠️ **Si el humano no usa el teléfono, baja a
  importante** — es la pregunta 1 de abajo.
- **B3 · Las pantallas de dinero hablan en identificadores, no en personas.** M3 y M4 pintan `u-777`,
  `u-778` como «usuario»: para saber a quién le vendió hay que ir a M6 con el id en la cabeza. M10 pinta
  `u-admin`/`SUPER_ADMIN`/`settings.update`; M6 pinta `CUSTOMER`/`VAULT_OPERATOR`. **§9.2 del sistema de
  diseño dice «nunca se pinta el enum crudo».** ⭐ **M5 ya lo resolvió** (nombre + correo + enlace a la
  ficha): la cura existe en el mismo panel. **Rol:** frontend; arquitecto+backend si M3 necesita el DTO.

##### 🟠 Importantes
- **I1 · Zombies confirmados** *(no se retira nada sin producto y sin el humano)*: **M9 Reportes** — de sus
  tres secciones, **dos son las mismas de M7** (mismo rango de fechas, **los mismos tres botones de
  exportar, misma función**); lo único propio son 4 tarjetas cuyo subtítulo dice *«Avance de la beta
  cerrada frente a las metas N/X/Y/Z»* (álgebra en pantalla, y «beta cerrada» estando en producción).
  Y la **tarjeta «Progreso de lanzamiento» del dashboard está INERTE POR CONSTRUCCIÓN**: pinta «Meta
  pendiente» **sin condición**, y su DTO ni siquiera tiene metas ⇒ con los mismos datos, M9 dice 42 % y el
  dashboard dice «Meta pendiente». **Los mismos cuatro contadores aparecen en tres sitios.**
  **Rol:** product-owner decide → ux-ui redacta → frontend cablea.
- **I2 · La navegación rotula por código, y el código no sirve para nada.** Los códigos **no llevan orden**
  (M1, Bóvedas, M4, M5, M8 / M2 / M3, M7, M9 / M6, M10) y **tres destinos no tienen código**: no ordenan ni
  identifican, solo **desplazan el nombre 5 caracteres a la derecha en 12 filas**. El rótulo del menú y el
  título de la página **difieren en 6 de 12**. Las solicitudes de venta se llaman **«Buylist»** en el menú
  y **«Solicitudes de venta»** en M6 — *el humano las buscó por su nombre y no las encontró*. La etiqueta
  «SÚPER» sale en **7 de 12 filas** también para el súper-admin, que es el único que la ve.
  **Rol:** ux-ui → frontend.
- **I3 · M2 es UNA página de 7.986 px, 11 secciones y 61 botones**, con una barra pegajosa
  («GUARDAR CURVA») fija al pie **desde el primer scroll**: quien está en «Tipo de cambio» ve un botón que
  no le corresponde. **Rol:** ux-ui / frontend.
- **I4 · M8 le habla al dueño como si fuera el cliente** («Envía **tu** evidencia por correo… citando **tu**
  número de orden») y **no tiene estado vacío**: con cero disputas queda en blanco. **Rol:** frontend.
- **I5 · El sistema de diseño afirma seis cosas que el panel NO cumple** — buscador global en el topbar
  (no existe), barra inferior en móvil (no existe), la lista de grupos de §7.15 (desactualizada), tarjetas
  del dashboard clicables + semáforo + barras (no existen), colapso a tarjetas en `<md` (falso fuera de
  `DataTable`), y **objetivos táctiles ≥44 px** (medido en el topbar: 15×25, 111×17, 101×16).
  **Misma clase que los ocho tachones de D52: o se implementan o ux-ui las retira.**
- **I6 · M3 muestra su única acción como lo más llamativo:** «REEMBOLSAR» en bermellón sólido —dinero que
  sale— sin detalle de orden, sin enlace al envío ni al comprador.

##### ✅ Lo que está bien y NO se toca
Foco de teclado visible · M1 cumple §16.1 · **Bóvedas de clientes y Bounties son las dos pantallas más
limpias del panel** · **M4 tiene estado vacío y acciones acotadas por estado — es el patrón que le falta a
M5** · los enlaces de «Cola de trabajo» del dashboard sí llevan a su módulo.

##### ❓ No medido, y hace falta
Volumen real de datos (colas con decenas de filas cambian la lectura de M5 y M3), si las metas de M9 están
fijadas **en producción**, y **el uso real de cada destino**. Hay 12 preguntas cortas para el humano en el
reporte; las cuatro que más cambian el trabajo: **¿entra desde el teléfono?** (decide si B2 bloquea),
**¿fijó las metas N/X/Y/Z?** (decide si M9 es zombie), **¿entra alguien más al panel?** (decide el trato de
roles) y **¿cómo le llama a M5?**.


##### ✅ Respuestas del humano (2026-09-08) — reordenan el trabajo
| Pregunta | Respuesta | Qué cambia |
|---|---|---|
| ¿Entra desde el teléfono? | **No, solo computadora** | ⬇️ **B2 (las tres pantallas que desbordan en 390 px) BAJA a deuda registrada.** No se gasta tiempo ahí ahora. Se anota con su medición para el día que use el móvil o entre un operador que sí |
| ¿Las metas `N/X/Y/Z`? | **No existen — y quiere una pestaña de analytics de verdad, pero primero saber qué datos hay** | ➡️ **M9 NO se retira: es la semilla.** Nace **P-67** (inventario de datos). Sí se corrige ya el «beta cerrada» |
| ¿Alguien más en el panel? | **Todavía no, pero pronto** | Se optimiza para él primero, **sin cerrarle la puerta al operador**. La etiqueta «SÚPER» en 7 de 12 filas **no se quita**: pronto informará |
| ¿Qué usó la última semana? | **M3 · Ventas** y **M10 · Config** (⛔ **no** M8, **no** M9) | ⬆️ **B3 sube**: M3 es de uso real y le enseña `u-777` en vez del comprador. ⬆️ M10 (el ensayo de ingeniería dentro del formulario). ⬇️ **M8 baja** — no lo usó, y lo más probable es que sea porque **no ha habido disputas**, no porque sobre: es una pantalla que espera, no un zombie |

##### 🎯 Orden de trabajo resultante
1. **B1 · M5 en computadora** — la pantalla que más usa, diez pestañas y catorce botones por solicitud.
2. **B3 · M3 y M10** — identificadores en vez de personas, en pantallas de uso diario.
3. **P-67** — el inventario de datos, que desbloquea la pestaña de analytics.
4. **I2 · los rótulos del menú** — barato y se nota todos los días.
5. **I1 (dashboard)** — la tarjeta de progreso inerte: se quita o se conecta.
6. ⬇️ **B2 (móvil)**, **I4 (M8)** — deuda registrada, con su medición, para cuando toque.

#### P-67 · 📊 Inventario de datos para analytics — «¿qué podemos medir hoy?» — pedido por el humano
- **Lo que dijo, literal (2026-09-08):** *«SÍ me interesa generar una tab de analytics y reportes, sin
  embargo creo falta saber bien qué datos están disponibles para ver si hay que crear track de algo y
  elegir de lo que hay.»*
- **La pregunta es la correcta y va PRIMERO.** Diseñar un tablero antes de saber qué se puede medir es
  cómo nacieron las metas `N/X/Y/Z`: un marco de reporte sin datos detrás que lleva meses enseñando
  «Meta sin fijar». **No se diseña ninguna pantalla hasta que este inventario exista.**
- **Qué hay que producir** — un documento que el humano pueda leer y elegir, no una lista de tablas:
  1. **Lo que YA se guarda y se puede reportar hoy**, en lenguaje de negocio (qué se vendió, a quién, a
     qué precio, con qué margen, cuánto se pagó en compras, qué inventario hay y cuánto vale, KYC,
     disputas, retiros). Con **la granularidad real** (¿por día? ¿por pieza? ¿por set?) y **desde cuándo
     hay historia** — un dato que empieza el mes pasado no sirve para una tendencia anual.
  2. **Lo que se guarda pero NO es reportable todavía** y qué faltaría para que lo fuera.
  3. **Lo que NO se guarda y habría que empezar a registrar** (el «crear track de algo» que él nombra),
     con el costo de empezar a hacerlo y **desde cuándo tendría historia** — porque lo que se empieza a
     registrar hoy no tiene pasado.
  4. ⚠️ **Las trampas conocidas**, que ya nos mordieron: el P&L del tablero suma un campo a secas
     mientras el control antilavado usa una cascada con respaldo; y `PriceReference` escribe ~28.559
     filas/día (P-53) — cualquier reporte histórico de precios se apoya en esa tabla.
- **Cómo se hace, y en qué orden:** un pase de **lectura** (arquitecto o backend, sin escribir código)
  que produzca el inventario → el **humano elige** qué quiere ver → **product-owner** aterriza el
  alcance → recién entonces arquitecto/ux-ui/frontend.
- **Cruce con P-66:** de las tres secciones de **M9 Reportes**, dos son **idénticas a M7**; lo único
  propio son las tarjetas de `N/X/Y/Z`. ⇒ **M9 no se retira todavía: es la semilla de este trabajo.**
  Lo que sí se corrige ya es que hable de «beta cerrada» estando en producción.
- **Rol dueño:** arquitecto/backend (inventario, solo lectura) → product-owner → ux-ui → frontend.

#### P-68 · 💱 Una consulta de UNA fila antes de publicar el interruptor del tipo de cambio (I-1)
- **El escenario, en lenguaje de dinero:** existe un estado en el que **publicar el interruptor de FX,
  sin que nadie apriete nada, movería los precios ~5 %** (de 19.00 a 18.00, el fallback duro). Es
  exactamente el movimiento que el acuse de confirmación existe para impedir — y ahí ocurriría sin un
  solo clic. QA lo clasificó como **«no aceptable sin decisión explícita del humano»**.
- **Qué lo dispara, verificado en el código** (`backend/src/common/fx-mode.ts:157` y
  `backend/src/modules/pricing/fx.service.ts:85`), no supuesto:
  1. Al desplegar, la fila `fx_rate_mode` todavía no existe (o vale el centinela `"legacy"`), así que
     `resolveFxMode()` **infiere** el modo en lugar de leerlo. Esa inferencia corre **una sola vez por
     entorno** y deja de correr en cuanto un humano toca el interruptor.
  2. La inferencia mira **un solo valor**: el ajuste `fx_manual_override_rate`.
     - Si **tiene número** ⇒ resuelve `manual` ⇒ rige ese número. **Nada se mueve.** ✅
     - Si está **vacío/nulo** ⇒ resuelve `auto` ⇒ rige la última fila `FxRate` de origen **`banxico`**,
       y si no hay ninguna, el **fallback duro de 18**. ⚠️ Ahí está el −5 %.
- ⚠️ **Corrección a lo que dije antes:** dije que «el 19.0000 puesto» protege producción. Es cierto
  **solo si ese 19.0000 vive en el ajuste `fx_manual_override_rate`**. La pantalla de admin escribe
  las dos cosas a la vez (`setManual()` guarda el ajuste **y** una fila `FxRate` de origen `manual`),
  así que si el número se puso por la pantalla, está protegido. Pero **la fila `FxRate` manual NO rige
  nunca** (I-FX5, es solo traza forense): si ese 19.0000 llegó por un script o una migración vieja y
  el ajuste quedó vacío, la protección **no existe**. No es una cosa que se pueda razonar desde el
  código: **depende de un valor que solo está en la base de producción.**
- **La cura, y ya está escrita: UNA consulta de solo lectura que emite su propio veredicto.**
  Se corre en **cada entorno** (staging y producción) antes de promover. No modifica nada.

  ```sql
  SELECT
    COALESCE((SELECT "valueJson" #>> '{}' FROM "ConfigSetting" WHERE key = 'fx_rate_mode'), '(no existe)') AS modo_guardado,
    COALESCE((SELECT "valueJson" #>> '{}' FROM "ConfigSetting" WHERE key = 'fx_manual_override_rate'), '(vacio)') AS tasa_manual,
    (SELECT count(*) FROM "FxRate" WHERE source = 'banxico') AS filas_banxico,
    CASE
      WHEN (SELECT "valueJson" #>> '{}' FROM "ConfigSetting" WHERE key = 'fx_rate_mode') IN ('auto','manual')
        THEN 'SEGURO — el modo esta puesto explicitamente, publicar no lo cambia'
      WHEN (SELECT "valueJson" FROM "ConfigSetting" WHERE key = 'fx_manual_override_rate') IS NOT NULL
       AND (SELECT "valueJson" FROM "ConfigSetting" WHERE key = 'fx_manual_override_rate') <> 'null'::jsonb
        THEN 'SEGURO — hay tasa manual guardada: al publicar resuelve a MANUAL y rige ese numero'
      ELSE 'PELIGRO — sin modo y sin tasa manual: al publicar resuelve a AUTOMATICO'
    END AS veredicto;
  ```

- ⭐ **La consulta SE PUEDE PONER EN ROJO — verificado por el orquestador (2026-09-09), no supuesto.**
  Se probó contra una base desechable en los tres estados, porque una consulta que solo sabe decir
  «seguro» no sirve de nada, igual que un candado que no puede ponerse rojo:
  | Estado sembrado | Veredicto que emitió |
  |---|---|
  | `fx_rate_mode = 'auto'` | ✅ SEGURO — el modo está puesto explícitamente |
  | sin fila de modo, **con** `19.0` guardado | ✅ SEGURO — resuelve a MANUAL y rige ese número |
  | sin fila de modo y **sin** tasa manual | 🔴 **PELIGRO** — resuelve a AUTOMÁTICO |
- **Qué hacer con cada resultado:** `SEGURO` ⇒ se publica sin riesgo. `PELIGRO` ⇒ **no se publica**
  hasta fijar el modo a mano (o guardar la tasa manual), y entonces se vuelve a correr.
- **Rol dueño:** devops (la consulta previa al deploy) · backend (la tercera fixture FX-6 que cubre el
  estado) · arquitecto (declarar el riesgo residual si se decide publicar sin la consulta).
- **Estado:** ⛔ **BLOQUEA el merge del interruptor de FX** hasta que el humano decida.


#### P-70 · 🃏 Stream `decks-meta-v1` — el spec del humano, en espera de arrancar
- **Entregado por el humano el 2026-09-09**, con instrucción explícita: *«después de que publiques quiero
  que empieces con esto»*. Guardado **verbatim** en `docs/specs/DECKS_META_V1.md`; nadie lo edita.
- **Qué es:** una sección «Decks Meta» que traiga los 10 decks del meta de Limitless TCG, con precio en
  pesos, disponibilidad real por carta y un botón «Agregar las disponibles», más descuento de bundle
  (5 % con 60/60, 3 % con las *core* completas), job semanal, correo «Qué cambió» y reporte de faltantes.
- **Cómo arranca, según el propio spec:** sesión 1 es **solo diseño, sin código de producto** — modelo de
  datos, las dos preguntas bloqueantes de arquitectura, el diseño del job, y el diff propuesto de
  `API_CONTRACT.md`, todo para **revisión del arquitecto**. Por el paso 0 de `CLAUDE.md`, antes va
  **product-owner** aterrizándolo a `PROJECT.md`.
- 🔴 **BLOQUEANTE QUE HAY QUE RESOLVER ANTES, y no es del spec: `pricing-iva-v2.1` NO EXISTE en este
  repo.** Lo verifiqué: cero ocurrencias de ese nombre en `docs/` y en `PROJECT.md`. Y lo que sí verifiqué
  del estado real: `backend/src/common/money.ts:374` calcula `iva = round(subtotal × ivaPct/100)` — o sea
  que **hoy el motor devuelve base y apila el IVA después**, que es exactamente el estado que el spec dice
  que hay que resolver antes de publicar la sección (*«si el motor sigue devolviendo base con IVA apilado
  después, el descuento y el total del bundle salen mal»*). ⇒ **Hay que preguntarle al humano** si
  `pricing-iva-v2.1` es trabajo de otro contexto, si es un stream por abrir aquí, o si lo que existe bajo
  otro nombre (P-37, contrato v1.40) ya lo cubre. **No se asume.**
- ⚠️ **Su propia regla de exclusión:** *«corre solo; no se abre en paralelo con `pricing-iva-v2.1` ni con
  ningún stream que toque `money.ts` o el contrato»*. El stream de FX que se acaba de cerrar tocaba las
  dos cosas, así que **esperar al merge era correcto** — ya está hecho.
- **Zonas compartidas que va a tocar:** catálogo, carrito/checkout (la línea de descuento),
  `API_CONTRACT.md`, `prisma/schema`, jobs programados y correo transaccional. Por la regla de oro, **solo
  un stream a la vez** puede tocarlas.

#### P-72 · 💸 «SIN PRECIO RESOLUBLE» dice DOS cosas opuestas con la misma frase — ✅ DIAGNOSTICADO (2026-09-10)
- **Reportado por el humano** con captura, y luego el dato que lo desatascó: *«me sale con precio de mercado
  en inventario»*.
- **Veredicto: NO es que el inventario mienta.** Las dos pantallas leen **la misma tabla, con la misma clave
  por-acabado, con los mismos predicados** — las dos llaman a `PricingService.getReferencesBatch`
  (`pricing.service.ts:877`), sin ningún fallback entre acabados: `finish` entra al `where` (`:892`) y a la
  clave del `Map` (`:884`). **Un holofoil sin fila NUNCA hereda la del normal.**
- ⭐ **La causa, con nombre: el guardarraíl `premium_at_floor`.** Verificado en
  `backend/src/common/pricing-curve.ts:566`. Su comentario dice literal: *«Una carta de rareza canónica
  premium que aterriza en el PISO NO se publica ni se cotiza: **su dato de mercado está mal (ausente,
  aplanado o absurdo)**»*. Las dos piezas son `ex` premium; el piso es **MX$25.00** (`pricing-curve.ts:111`,
  `floorCents: 2500`, dial editable). ⇒ **Tienen mercado, es implausiblemente bajo, y el sistema lo retiene
  a propósito.**
- 🔬 **La prueba que cierra el caso sin mirar la base:** el alta de `aportacion_en_especie`
  (`inventory.service.ts:739-755`) **exige referencia con el `finish` REAL de la pieza** y lanza 422
  `PRICE_PENDING` si falta — la pieza **no se crea**. ⇒ **Si INV-001201 y INV-001202 existen, el 9 de
  septiembre había mercado para su clave exacta.** No pudieron nacer de otro modo. Y las `PriceReference`
  **no caducan**.
- ✅ **Los siete a MX$25.00: es el piso, y NO disimulan nada.** Mi hipótesis queda **refutada por código**:
  una carta **sin** mercado **no puede** salir al piso — `pricing-curve.ts:476` la manda a `pending`, e
  `inventory.service.ts:1615` lo dice con todas las letras (*«el PISO NO gana — decisión LOCKED»*). ⇒ Los
  siete **sí tienen mercado**, solo que ≲ MX$15.62. Son bulk (Dustox, Charmander, Charmeleon, Spidops), y
  están en la cola por **UBICACIÓN**, no por precio. **Nueve piezas, un fenómeno, dos desenlaces por rareza:
  los siete se publican porque no son premium; las dos no porque sí lo son.**
- 🔴 **EL DEFECTO REAL, y es de pantalla:** `PendingPublishRowDTO` **no lleva la razón**
  (`inventory.service.ts:1805-1822`: hay `priceBasis`, `missing`, `pendingPriceEntryId`… y ninguna `reason`).
  ⇒ La cola de M1 **no distingue «no hay mercado» de «hay mercado y lo estoy reteniendo»**, y las dice con
  la misma frase. **Por eso el humano y yo leímos lo mismo de dos hechos opuestos.** La razón **sí** existe
  y **sí** se persiste (`:1516`), y **M2 sí la pinta** (`PendingQueueSection.tsx:116-126`), igual que el
  binder con su marcador `·!` (`VariantPriceConsole.tsx:120`). **Solo M1 la pierde.**
- 🔴 **Y la asimetría que más me preocupa, que no estaba anotada:** el guardarraíl vive **solo en el eje de
  venta/compra** (`decideSalePrice`). **El alta NO pasa por él** ⇒ `inventory.service.ts:761` **ya usó ese
  mismo número sospechoso para valuar la aportación**. **El eje de venta se negó a publicar con ese dato, y
  el eje de costo ya lo había aceptado.**
- ✅ **Acción disponible hoy, y sigue siendo la correcta — pero por otra razón que la que dije:** el sync
  TCGCSV `tcgcsv_singles` de **JOURNEY TOGETHER** (per-acabado, gana por precedencia,
  `pricing.service.ts:904`). **No porque falte el precio: porque el que hay es malo.**
##### ⭐ Por qué «corrí el sync y no pasó nada» (diagnosticado 2026-09-10)
- 🔴 **No hay UN sync: hay CUATRO acciones en M2, y el botón obvio NO ESCRIBE NINGÚN PRECIO.**
  Verificado por el orquestador en `catalog-sync.service.ts:784`:
  ```ts
  if (firstImport || opts.force === true) { await this.runCardProductResolver(...); }
  ```
  **«Re-sincronizar»** (el botón de la fila) manda `sync` **sin `force`** (`useCatalogSync.ts:139`). JOURNEY
  TOGETHER ya está importado ⇒ **el resolver ni se invoca, no se escribe una sola `PriceReference`** — y el
  banner responde *«Sync encolado: 1 set(s)»*, **que parece éxito**.
  | Botón | ¿Escribe precio per-acabado? |
  |---|---|
  | **«Re-sincronizar»** (fila) | ⛔ **NO escribe ningún precio** |
  | **«Variantes + precios»** (fila) | ✅ **SÍ, siempre** — `catalog-sync.service.ts:330`, `void force` |
  | «Actualizar precios ahora» | ⚠️ solo si el dial lo permite |
  | «Sync completo» (menú «…») | ✅ fase 1; fase 2 depende del dial |
- 🔴 **Causa #2, independiente y también viva: el barrido diario NO puede tocar un holofoil hoy.** El
  proveedor lo elige el dial `price_provider`, y el seed es **`pokemontcg_io`** (`settings.constants.ts:307`).
  Ponerlo en `tcgcsv_singles` es **la Parte 4 de `P-47`, «(después, devops)», que sigue SIN MARCAR COMO
  HECHA**. Con PPT y la Parte 1 ya en producción, **solo se escribe la impresión primaria** ⇒ para la clave
  holofoil no se escribe fila nueva y la vieja sobrevive. **Un sync que corre, reporta bien, y
  estructuralmente no puede tocar ese acabado.**
- **Refutada la hipótesis de que el sync respeta la fila vieja:** los dos escritores son **upsert
  incondicional** (`card-product-resolver.service.ts:197`, `pricing.service.ts:2186`). El **único** freno es
  un **override manual**, que además gana en la lectura para siempre. ⇒ **Si alguien puso un override
  manual bajo en esas claves, ningún sync lo moverá jamás.** No se puede descartar leyendo.
- **Refutado el cruce con `P-46`:** sellado y singles resuelven el grupo TCGCSV por **caminos distintos**
  (`sealed-product.service.ts:777` vs `card-product-resolver.service.ts:209`), así que el bug del prefijo de
  P-46 **no alcanza a singles**.
- ✅ **LA ACCIÓN QUE SÍ CIERRA EL CASO, sin depender de ninguna incógnita:**
  **M2 → «Cola de precio pendiente» → pestaña «Venta (inventario)» → las dos filas → «Fijar precio» →
  teclear el MERCADO real en pesos → «Guardar precio».** Escribe una referencia **manual**, cuyo tier es
  **absoluto y durable** (`pricing.service.ts:361`), **ningún sync futuro la pisa**, y el endpoint
  **re-dispara la publicación** al guardar. ⚠️ Se teclea **el mercado, no el precio de venta**; para salir
  del piso tiene que ser **> MX$15.62**.
- ⛔ **Lo que NO va a poder hacer, y hay que decírselo antes:** en el binder, el campo **«Fijar mercado»
  solo aparece cuando NO hay mercado** (`VariantPriceConsole.tsx:431`, `marketRefCents != null`). **Estas dos
  SÍ tienen** ⇒ verá el número y su fecha, **sin campo para corregirlo**. El único sitio es el modal de M2.
- 🔬 **El dato que decide qué hipótesis queda viva, y solo se ve en pantalla: LA FECHA del mercado.**
  M1 → binder → teja del **holofoil** → cajón → «Precios» → renglón «Mercado» (monto · fecha).
  **Fecha ≠ día del sync** ⇒ el sync no escribió esa clave. **Fecha = día del sync y monto sigue bajo** ⇒
  TCGCSV reporta ese número y **solo el override manual lo arregla**.
- ⚠️ **Trampa de pantalla que hay que avisarle:** tras «Variantes + precios», si el set **no resuelve su
  grupo**, el banner sale **VERDE** con **todo en cero** — el estado «parcial» solo se activa con
  `!tcgcsvReachable || pending > 0` (`CatalogSyncSection.tsx:282`). **Que lea los NÚMEROS, no el color.**
- 🔴 **Y lo que ninguna pantalla enseña, que es justo lo que falta: la FUENTE de la fila vigente.** El
  historial por fecha/fuente existe (`GET /admin/pricing/card/:cardId`) y hasta hay cliente en
  `lib/api.ts:3859`, pero **ningún componente lo consume**. ⇒ Desde la interfaz **no se distingue** «la
  escribió tcgcsv hoy» de «es un residuo aplanado de PPT de agosto» ni de «es un override manual».

- **Rol dueño:** **frontend + arquitecto** (que la cola de M1 lleve la razón) · **arquitecto** (si el
  guardarraíl debe cubrir el eje de costo) · **backend** (P-47 parte 3, que cura el dato de origen).

##### Hallazgos de paso del mismo diagnóstico, sin pendiente propio
- 🔴 **La forma (A) que yo temía SÍ EXISTE, en otra familia de piezas.** `loadPublishPricingCtx:1406` solo
  usa `getReferencesBatch`, que **excluye** las filas de `promo`/`deck_exclusive` (`BASE_CARD_REF_WHERE`,
  `pricing.service.ts:150`). Existe la hermana que sí las lee (`getReferencesByCardProductBatch`, `:937`) y
  **nadie la llama desde publicación**, mientras el binder **sí** las pinta (`MasterSetBinder.tsx:346`).
  ⇒ Para una **promo o deck-exclusive**, el binder enseña mercado y la publicación dice «sin precio
  resoluble». **No aplica a estas dos**, pero es real.
- 🔴 **El alta de aportación acepta un mercado de `0`.** `getReference` marca `status:'priced'` para
  cualquier fila (`pricing.service.ts:782`, sin filtro `> 0`) y el candado solo comprueba `!= null`
  (`:741`) ⇒ `computeAportacionCostCents(0, pct) = 0`. El resto del sistema **sí** trata `<= 0` como
  pendiente. Una aportación puede quedar **valuada en MX$0**.

#### P-71 · 🔤 Mostrar el código corto del set junto a las imágenes — pedido por el humano
- **Lo que dijo, literal (2026-09-09):** *«quiero que en los sets cuando estamos viendo las imagenes
  pongamos el codigo chico que viene en las cartas perfect order POR, pitch plack PF etc»*.
- **Qué es:** la sigla corta impresa en la propia carta (**POR**, **PF**, …), que es como los jugadores
  y las listas de deck identifican el set. No es el nombre largo del set: es el código que aparece en el
  cartón y el que se teclea al buscar.
- ⭐ **NOTICIA BUENA, verificada en el código: el dato YA EXISTE y YA SE ESTÁ GUARDANDO.**
  - Columna `CardSet.ptcgoCode String?` — `backend/prisma/schema.prisma:497`.
  - La **puebla sola** el barrido de catálogo desde pokemontcg.io:
    `backend/src/modules/catalog/catalog-sync.service.ts:918` y `:928`, leyendo
    `pokemontcg-io.client.ts:20`.
  - ⇒ **No hay que capturar nada a mano, ni migrar, ni pedirle el dato a un proveedor nuevo.**
- 🔴 **Lo que falta, y es todo lo que falta: NADIE LO LEE.** Grep sobre `backend/src/`: las únicas tres
  ocurrencias son las de la escritura. **No viaja en ningún DTO** y no aparece en
  `frontend/src/types/contract.ts`. El dato está en la base y muere ahí.
- **Trabajo real:** publicarlo en el DTO del set/carta (**arquitecto**, porque es cambio de contrato —
  regla 9), emitirlo (**backend**) y pintarlo (**frontend** + **ux-ui** para dónde y con qué jerarquía).
  Es de los pendientes más baratos de la lista **si el contrato lo permite**.
- ⚠️ **Lo que hay que medir antes de prometerlo:** cuántos sets tienen `ptcgoCode` **no nulo** en
  producción. La columna es opcional y el proveedor no siempre lo trae — sobre todo en sets viejos o en
  promocionales. **Si falta, se omite; NUNCA se inventa una sigla ni se pone un guion que parezca un
  código.** Es la misma regla que ya aplicamos al precio: sin dato, no se finge.
- **Cruce con P-70 (`decks-meta-v1`):** ese stream resuelve las cartas de una lista **por set code +
  número**, y su propio spec lo dice. ⇒ este pendiente y aquél **usan el mismo dato**, así que conviene
  que el mismo pase decida cómo se publica, en vez de exponerlo dos veces con dos formas distintas.
- **Estado:** anotado, sin diagnosticar más allá de lo verificado arriba. Sin rol dueño asignado hasta
  que el arquitecto diga cómo entra al contrato.

#### P-69 · 📦 El precio de mercado se pierde entre el paso 1 y el paso 2 al subir sellado — reportado por el humano
- **Lo que dijo, literal (2026-09-09):** *«subiendo producto sellado me aparece el precio de mercado, en la
  siguiente pagina dice que no tiene el precio y no puedo ponerle como aportacion»*. Con captura.
- **El síntoma, con el dato de la captura:** en el diálogo «Agregar producto sellado», **paso 1 de 2 ·
  ELIGE PRODUCTO**, con el set *Phantasmal Flames (2025)*, la tarjeta seleccionada
  («Phantasmal Flames Elite Trainer Box») muestra **`MX$2,981.67 MERCADO`**. En el **paso 2**, ese
  **mismo** producto aparece **sin precio**, y por eso **no se puede registrar como «aportación»**.
- ⚠️ **Lo que hace esto distinto de «falta un precio»:** el paso 1 **sí sabe** distinguir los dos casos, y
  lo hace bien — la cabecera dice *«25 presentaciones · 23 con precio · 2 pendientes de precio»* y otra
  tarjeta muestra **`SIN PRECIO DE MERCADO`** en rojo. Así que no es que el catálogo no tenga el dato:
  **es que los dos pasos no coinciden sobre el mismo producto.** Uno de los dos miente.
- **Por qué importa y no es cosmético:** bloquea **meter inventario**, que es la operación diaria del
  negocio. Y si el que miente resultara ser el **paso 1**, sería peor que el síntoma reportado — el dueño
  estaría viendo un número en el que confía para decidir cuánto paga.
- **Hipótesis a descartar CON CÓDIGO, ninguna confirmada todavía:** (a) dos fuentes distintas — el paso 1
  pinta un campo del listado y el paso 2 lo vuelve a pedir por otra ruta; (b) el acabado/variante — el
  precio del paso 1 cuelga de una variante y el paso 2 pregunta por otra (⚠️ regla dura del proyecto:
  **nunca se copia el precio de un acabado a otro**); (c) se pierde el identificador entre pasos;
  (d) semántica de omisión — el paso 2 lee «ausente» como «sin precio» cuando significa «no pedido»;
  (e) una condición extra del paso 2 (frescura, moneda, fila de referencia de hoy).
- **Segunda pregunta abierta:** ¿el bloqueo de «aportación» sin precio es **regla de negocio deliberada**
  (no se aporta lo que no está valuado) o efecto colateral? Si es deliberada, la regla está bien y el bug
  es solo que el precio se pierde.
- **Estado:** ✅ **DIAGNOSTICADO (2026-09-09). El que miente es el PASO 1.**
- **La causa, medida en código:** son **dos campos distintos que viajan en la MISMA respuesta del MISMO
  endpoint** — no se pierde ningún id, no se re-pide nada, no hay acabado de por medio.
  - **Paso 1** pinta `SealedProductDTO.marketRef` (`SealedProductPicker.tsx:216-217`): lectura **viva/caché
    de TCGCSV**, **sin gatear** por el dial y **sin respaldo en una fila `PriceReference`**.
  - **Paso 2** pinta `SealedProductDTO.effectiveMarketCents` (`SealedAddFlow.tsx:172`): el mercado
    **autoritativo**, ya pasado por `gateSealedMarketCents` (`pricing.service.ts:1763-1780`) con el dial
    `sealedPriceSource`.
  - ⇒ **El paso 2 dice la verdad: es lo que el backend aceptaría. El paso 1 enseña un número que el
    backend rechazaría** — inerte a efectos de dinero: no valúa la aportación, no publica, no fija venta.
- ⚠️ **Y es una regresión conocida a medio aplicar:** este es el mismo «dead-end de IMP-1» que se corrigió
  en v1.41 (`BACKEND_NOTES.md:14867-14884`, `FRONTEND_NOTES.md:8121-8145`, con test de regresión en
  `SealedAddFlow.test.tsx:221-257`). **Ese arreglo se aplicó al paso 2 y NO al paso 1.** La teja del picker
  se quedó en la semántica vieja — y `DESIGN_SYSTEM.md:3212-3213` todavía la respalda así, o sea que la
  especificación también quedó desalineada con la doctrina.
- **El bloqueo de «aportación» NO es el bug — es regla deliberada y correcta.** «Aportación» es
  `acquisitionType:'aportacion_en_especie'` con `pct:100`: el dueño no paga la pieza y el sistema le
  acredita un costo **valuado contra la referencia de mercado**. Sin referencia no hay número con el que
  acreditarla, y `inventory.service.ts:729-761` responde `422 PRICE_PENDING` en vez de valuar en $0. Eso es
  la doctrina money-safe funcionando. **El bug es que el paso 1 promete un valor que el backend no
  reconoce, y el operador llega al paso 2 sin entender por qué se le cerró la puerta.**
- **Agravante medido:** `SealedProductListResponse.sealedPriceSource` **ya llega al frontend**
  (`sealed-product.service.ts:63`, `:246`) y **el flujo no lo usa en ninguna parte**. El dato para
  explicarle al operador «la fuente automática está apagada, estos números son informativos» ya está en la
  respuesta, sin consumir.
- **El arreglo — rol dueño principal: `frontend`.**
  1. `SealedProductPicker.tsx:216-217`: la teja se keyea en `product.effectiveMarketCents`, igual que el
     paso 2. Con eso los dos pasos coinciden **por construcción** y desaparece el número que engaña.
  2. Si se quiere conservar el informativo, que sea **explícitamente secundario** (otra etiqueta, no
     «MERCADO»), nunca el número principal de la teja. ⛔ Y jamás $0: sin valor va «—» o «pendiente».
  3. `SealedProductPicker.tsx:219-226`: el `aria-label` arrastra el mismo error para lectores de pantalla.
  4. Consumir `sealedPriceSource === 'off'` para un aviso honesto **en el paso 1**.
- **Secundario, `backend` (no es la causa de esta captura, pero cierra la misma familia):** unificar el
  ancla del ingest con la del listado/alta (`sealed-price-ingest.service.ts:134-147` vs
  `sealed-product.service.ts:260` e `inventory.service.ts:822`). Es la deuda **D-2** de
  `TECH_DEBT.md:4519`, y es el **único** camino por el que el paso 2 diría «sin precio» con el dial
  encendido y precio ya ingerido. Y `pricedCount` (`sealed-product.service.ts:417-418`) cuenta hoy la
  fuente **sin gatear**: o cuenta gateado, o se renombra.
- **Lo que NO se pudo medir desde el código y hay que mirar en la instalación:** el valor real del dial
  `sealedPriceSource` (`GET /admin/settings`), si el job `sealed-price-ingest` ha corrido, y si esa ETB
  tiene fila `PriceReference` bajo el ancla del set. La hipótesis que explica la captura entera sin
  residuos es **dial en `off`** (el seed es `'off'`, `settings.constants.ts:294`), pero **es inferencia,
  no medición**.
- ⚠️ **Encender el dial NO cierra este pendiente:** aunque se prenda, el paso 1 seguiría mintiendo en
  cualquier producto sin fila. El arreglo de frontend hace falta igual.
- **Work stream:** inventario y vault — **distinto** del stream de FX que está en curso, así que no compite
  por las mismas rutas.

### Encontrado en pruebas post-publicación (2026-08-23)


#### P-46 · Sincronizar sellado devuelve «0 presentaciones»: el set no resuelve grupo TCGCSV (prod)
- **Reportado por el humano:** al Sincronizar sellado de **Pitch Black (2026)** (y Chaos Rising) sale «0
  presentaciones». **El botón SÍ funciona** — la sync corre.
- **Causa raíz (logs prod 2026-08-23):** `sealed-products/sync: set Pitch Black ... **sin grupo resoluble
  (ni curado ni name-match)** → nada que sincronizar (money-safe: no se adivina)`. El set no está vinculado
  a su **grupo de TCGCSV** (`tcgcsvGroupId`): ni curado a mano ni por name-match. Sin grupo no hay
  presentaciones que bajar. (Egress a tcgcsv.com OK — no hubo 502/UPSTREAM.)
- **Causa confirmada (name-match backend):** `matchScore` en `sealed-product.service.ts:777` usa
  `normalizeSetName` sobre el nombre directo, pero TCGCSV nombra los grupos con **prefijo de código**
  («SV08: Pitch Black» → `sv08pitchblack`) vs el catálogo local («Pitch Black» → `pitchblack`) → no empatan
  → 0.5 < umbral 0.9 → no auto-resuelve. Ya existe `setNameCandidates` (ppt-set-mapper:145) que quita ese
  prefijo, pero `matchScore` no la usa. **Afecta a CUALQUIER set con prefijo en TCGCSV** (no solo Pitch Black).
- **Fix (EN CURSO, backend):** `matchScore` tolerante al prefijo (reusa `setNameCandidates`) para que los
  matches legítimos suban a ≥0.9 y auto-resuelvan; **conserva** la salvaguarda «≥0.9 Y único en el tope →
  si empate, null (no adivina)». Con tests. Money-safe.
- **Workaround inmediato (humano, super_admin):** M1 → Sellado → «Agregar producto sellado» → elegir set →
  enlace «Curar/vincular grupo» (`SealedGroupLinker`) → elegir el candidato de TCGCSV (aparece con confianza
  media) → «Vincular» → re-sync automático baja las presentaciones.
- **Follow-up (frontend, no bloqueante):** UX del modal cuando la sync da 0 por «sin grupo resoluble» —
  guiar explícitamente al linker en vez de solo mostrar «0 presentaciones».


### Pendiente del humano · Razón social para el footer — ⚠️ LA NOTA ANTERIOR ERA FALSA (corregida 2026-09-08)
- **Lo que decía esta nota:** «el footer de producción aún dice [RAZÓN SOCIAL PENDIENTE]». **Medido: es
  falso.** El footer **ya omite la línea** y nunca ha enseñado el placeholder.
- **Por qué:** `resolveLegalEntity` (`frontend/src/app/[locale]/(storefront)/footer.ts`) devuelve `null`
  ante vacío, espacios o cualquier valor **entre corchetes** — y el valor real es `[Razón social
  pendiente]` / `[Legal entity pending]`. Hay tres tests que lo fijan
  (`footerLegalEntity.test.ts`). El footer publica «TCG HUNT · tcghunt.mx · © {año}», sin nada colgando.
- **Lo único que sigue pendiente**, y es dato del humano, no código: **cuál es la razón social**. El día
  que la dé, se pone en `common.footer.legalEntity` **sin corchetes** y aparece sola, sin desplegar código
  nuevo. *(El humano pidió el 2026-09-08 que «no salga de momento» — ya se cumple por construcción.)*
- ⚠️ **Lección:** esta nota afirmaba un estado de producción que nadie había medido, y llevaba semanas
  mandando a alguien a arreglar algo que ya estaba bien. Misma clase que los ocho tachones de D52.

---



### §MKT TIENDA (sesión feat/mkt-tienda, 2026-10-16): fases y olas ya publicadas (#100, #105, medición encendida 2026-10-27)

## §MKT TIENDA (sesión `feat/mkt-tienda`, arranque 2026-10-16) — SEO/medición/píxel/cookies/ficha/códigos

> **Rama:** `feat/mkt-tienda` desde `origin/production` `0dd2d7c` (production es ancestro). **Fuente de verdad:** brief
> final de JC en el repo de marketing: `/home/user/tcg-hunt-marketing/briefs/PAQUETE_TIENDA_2026-10-16.md` (tres briefs:
> v2 medición/búsqueda, Panel de Marketing, Códigos de descuento). **NO se copia el brief a este repo.**
> ⛔ **Secreto Card Show:** nombre de patrocinador «Bodegas Alianza», sede, precio/fecha exactos NUNCA van a este repo
> (grep de CI). E5 (página del evento) usa solo lo ya anunciado el 14-oct. Patrocinador fuera mientras MKT-11 siga abierta.

### Fases (decisión de JC 2026-10-16, respétalas)
- **FASE 1 (empieza ya, sin deps):** A1 quitar «valor de mercado» de ficha · A2 COMPRAR en 1ª pantalla móvil · A3 ficha
  pública sellado · A4 og/title por ficha · §E SEO/GEO · §B1 columnas `first_utm_*` · Panel de Marketing Fase 0 (datos de
  la tienda + export Excel/CSV + endpoint de agregados).
- **FASE 2 (se construye, NO se enciende hasta aviso de privacidad del abogado):** §C/§D cookies + Consent Mode v2 + GA4 +
  Meta Pixel/CAPI. Bloqueante: el aviso de privacidad revisado va en el MISMO despliegue que GA4/píxel.
- **FASE 3 (se construye, NO se publica código hasta que JC apruebe condiciones):** Brief 3 códigos de descuento (Q1=A
  código público por campaña/pieza, tope de usos, solo primera compra; ningún código a una sola persona).

### Le debe JC (son suyos; no frenan Fase 1; recordárselos al tocar Fase 2/3)
- Re-pegar el enlace de la bio con `utm_medium=bio&utm_campaign=perfil` (v2 §B3).
- Crear el píxel en Meta ANTES de Fase 2 y pasar el ID (no es secreto); el token de CAPI lo carga él en variables de
  entorno de la tienda, nunca por chat/repo.
- Llevar el aviso de privacidad al abogado (LFPDPPP 2025, NO VERIFICADO) y mandarlo revisado → desbloquea Fase 2.

### Estado medido (orquestador, 2026-10-16, sobre `0dd2d7c`)
| Ítem | Medido | Comprobación |
|---|---|---|
| A1 valor de mercado en ficha pública | **SE PINTA HOY** en `catalog/[cardId]/CardDetailView.tsx` y `sellado/[inventoryItemId]/SealedDetailView.tsx` | `grep -i "valor de mercado"` en HTML de 3 fichas = 0 |
| A2 botón COMPRAR móvil | hoy ~2.8 pantallas abajo (marketing, N=1); orden de bloques a reordenar — **EN CURSO (frontend)** | iPhone13 390×664: borde del botón ≤664px + precio con IVA visible |
| A3 ficha sellado | ruta `/es/sellado/[inventoryItemId]/page.tsx` EXISTE pero es cliente sin SSR/metadata; pública/200 **NO MEDIDO**; patrón ≠ al del brief (`/catalog/sealed/<id>`) | `curl` 200 a 3 fichas de sellado; lista enlaza |
| A4 og/metadata ficha | `generateMetadata`/`openGraph` en ficha de carta: **grep 0** (ausente) | `curl` HTML con nombre en `<title>`, og:image ≥1200×630, og:description con IVA y fecha |
| B1 `first_utm_*` | **no existe en schema.prisma** (grep 0) → arquitecto + migración (siguiente libre M81+) | columnas en Order y BuylistRequest; NULL sin consentimiento |
| E1 robots/sitemap | **no hay** en `frontend/src` (grep 0) | `curl /robots.txt` 200 con `Sitemap:`; sitemap ≥1 URL por ficha a la venta |
| Panel `/admin/marketing` | **no existe** (hay m1..m12, `_owner`, refunds; no «marketing»); HECHOS:8 lo dejó «en reserva». Módulo `backend/src/modules/sales-analytics` existe (¿reutilizable? NO MEDIDO) | pestaña + `marketing:read` 403 sin permiso; export sin datos personales |

### En curso (2026-10-16)
- **arquitecto** (diseño, docs): deltas de contrato/schema Fase 1 — B1, A3/A4 (patrón URL sellado + datos og/JSON-LD), E
  (datos para sitemap), Panel Fase 0 (`marketing:read`, principal `marketing-reader`+`TIENDA_PANEL_TOKEN`, endpoint de
  agregados, contadores de servidor, export). Sin Bash → lo commiteo yo (O-13).
- **frontend** (código): A1 (quitar valor de mercado de las 2 fichas públicas) + A2 (COMPRAR en 1ª pantalla móvil).

### Marketing necesita de vuelta (relayar a JC cuando haya datos)
Fechas de despliegue de cada cosa; URLs de prueba por evento; patrón final de URL de sellado (A3) y del Card Show (E5);
nombres de columnas `first_utm_*` y de eventos; mensajes exactos del checkout de códigos; costo de envío y métodos de pago
que ve el comprador (NO MEDIDO); confirmaciones de privacidad (0 fugas, 0 eventos a Meta rechazando).

### Progreso 2026-10-16 (orquestador)
- ✅ **A1 + A2 hechos y commiteados** (`09e297c`, frontend; verificado por mí O-10: 8 ficheros, 0 backend, sin secretos). A1: quitada la celda «valor de mercado» de las dos fichas públicas (carta y sellado); contrato/tipos sin cambio (el DTO sigue trayendo `referenceValue`, solo deja de pintarse). A2: barra de compra **fija al pie en móvil** (`fixed bottom-0 lg:hidden`) con precio+IVA+CTA, solo con ≥1 unidad a la venta. Tests de componente: tsc limpio, 234/234 verde (medido por el agente; **el grep sobre HTML renderizado y el viewport iPhone13 NO los midió** → los verifica el gate QA/tester-e2e con stack).
- ✅ rama `feat/mkt-tienda` empujada a remoto (`6816ab0`, `d55692d`, `09e297c`).
- 🟡 **ABIERTO — Tendencia de valor (sellado) vs D2=A.** El bloque «Tendencia de valor» (flag `SEALED_VALUE_TREND`, **default `off`**, `settings.constants.ts:522`) rotula «valor de mercado de referencia». Hoy OFF ⇒ A1 cumple. Si JC lo enciende, re-mostraría valor de mercado en la ficha pública, contra D2=A. **Decisión para JC** (no urgente, flag off): ¿hacemos que la tendencia respete D2=A (sin «valor de mercado» público) o se acepta que encender el flag revierte D2 para ese bloque? Recomendación: respetar D2=A. No tocado.
- 🟡 **ABIERTO — E2E de ficha en rojo por A1.** `frontend/e2e/catalog.spec.ts`, `miv-market-iva.spec.ts`, `pricing-curve.spec.ts` afirman que «valor de mercado»/`referenceExplainerWithMarket` son VISIBLES (codifican §MIV D2=B). D2=A lo revierte en la ficha pública ⇒ hay que actualizar esas aserciones (quirúrgico; las partes de bóveda/buylist NO se tocan). Dueño: frontend; se hace en la siguiente ola junto con A3/A4, y QA lo verifica con stack. Documentado en `docs/FRONTEND_NOTES.md`.
- 🔧 backend OLA 1 en curso (m81 firstUtm + campos ficha pricedAsOf/ogImageUrl + `GET /catalog/sitemap`); sus ficheros están sueltos en el árbol (otro agente, O-12 respetado).
- **Siguiente ola (tras backend):** frontend A3 (SSR/ISR ficha sellado) + A4 (og/title/JSON-LD en ambas fichas) + E (sitemap.xml/robots/canonical consumiendo `/catalog/sitemap`) + fix de e2e de ficha. Luego gate QA+techlead del stream.

### Hito 2026-10-16 — OLA 1 (ficha+SEO+atribución) FUSIONADA a `main`
- **Doble veredicto sobre `25cf000`:** QA **APROBADO** (suites 8578 backend + 4346 frontend verde; A1 grep 0/0/0, A2 botón ≤664px+IVA con capturas, A3 200+enlaces, A4 title/og/JSON-LD precio al 2026-10-16, E1 robots+sitemap 10/10 fichas a la venta, e2e 10/10 D2=A) · techlead **APROBADO CON DEUDA** (candado sellado no filtra mercado, e2e refuerza, SSR 1 lectura/petición, UTM sin huecos). Verificación O-9 del orquestador: pase limpio 12/12 + mutación (regex parseFirstUtm ensanchada ⇒ 6/12 rojo, el candado muerde).
- **Fusionado:** `main` = `f7febcd` (merge `--no-ff`); `feat/mkt-tienda` = `a557f86` (sincronizada con main; main es ancestro). **NO desplegado** (solo production publica; irá en el release-gate con fase de seguridad completa).
- **Reconciliación O-18:** production avanzó `0dd2d7c`→`bda0c0d` y main→`c9febf2` mientras trabajaba, pero solo con mantenimiento de plantilla/doctrina/merges; diff sobre mis zonas (schema/contrato/catálogo/fichas/common) = VACÍO, sin migraciones nuevas ⇒ cero colisión con m81.
- NO MEDIDO (límites del seed E2E, se re-miden en producción con la re-medición SEO §E de marketing): og:image responde 200/≥1200×630 (seed sintético); conteos a escala (~884); resultados enriquecidos live.

### Deuda de OLA 1 (techlead, no bloqueante) — enrutada a dueño
- **[frontend]** doble lectura por ficha (SSR head + refetch cliente sin `initialData`/HydrationBoundary). Anotar en `docs/TECH_DEBT.md` y, si se aborda, pasar el SSR como `initialData`.
- **[arquitecto]** el «valor de mercado» (`referenceValue`/`referenceDisplayCents`) **sigue viajando en el DTO público** aunque D2=A lo quitó de la UI (conducta MIV previa, no introducida aquí). Evaluar si, ahora que nunca se pinta, el DTO público deja de emitirlo. Candado e2e es a nivel DOM, no de cable.
- **[frontend]** Instagram `sameAs` omitido (falta el handle de JC → `seo.ts:29 INSTAGRAM_URL=null`). **[backend]** og:image <1200×630 (abierto con JC). Ambos documentados en código/notas.

### Siguiente: Panel de Marketing Fase 0 (Brief 2) — EN CURSO
Diseño ya en ARCHITECTURE §13.4 / API_CONTRACT §MKT.D/.E (m82). Buildable ahora (Brief 2 §3): permiso `marketing:read`+control de acceso, principal `marketing-reader`+`TIENDA_PANEL_TOKEN` (hash, Bearer, rate-limit), endpoint de agregados (semana/mes cerrados, celdas pequeñas §5.2, 401/403/400/429, no-store), export .xlsx/.csv + botón Excel semanal, indicadores de BD (a1/a2/a3 ventas/MX$/buylist, d1/d3/d4 stock/cotizador), c7 pedidos por estado (P5=B, del snapshot), h1/h2. **DIFERIDO:** c6 términos de búsqueda (necesita pre-revisión de **seguridad** de PM-M2 puntos 1-4 antes de construir); f1/f2 aceptación del banner (se pueblan en Fase 2, cuando exista el banner). Columnas GA4/SC ⇒ «NO MEDIDO — GA4 sin encender».


### Hito 2026-11-06 — #122 y #123 publicados (orquestador)
#122: nav «Vende tus cartas», fotos paso 1, equipo 14→6 agentes y docs destilados. #123: stream UX-ALTA-LIGA completo (opción A + A2 + A2b) y compra sugerida por versión (español = spanish_market_pct × compra inglesa; liga = curva sobre mercado de la liga; override/bounty solo inglés sin liga). Gates QA + seguridad-lead APROBADOS sobre ead1753a; CI verde tras reintentar 1 vez jobs caídos por candado de apt del runner (2 veces hoy: candidato a robustecer por devops).

### Hito 2026-11-07 — #124 y #125 publicados (orquestador)
#124: fotos de sellado 1000 px sobre tarjeta blanca y CI-APT-LOCK. #125: P-PROMOS opción C (30 aniversario): 3 rondas de QA (rechazos FAILOPEN/COVER/I18N y luego PEND) y 3 de seguridad-lead (PRM-1/2/3), todas cerradas; 24451 real = 115 cartas + 33 versiones, 0 omitidas; migración m98 event_promo.

### Hito 2026-11-08 — #126 publicado (orquestador)
P-PROMOS-VIEJAS: 6 familias por tabla fija (el empate por nombre fallaba 20/20); medido con datos reales 1 044 cartas con precio y 84 «Precio pendiente». QA APROBADO (12/12 precios a mano), seguridad-lead APROBADO tras PV-1. Abiertos menores: PV-4, PV-5, QA-PV-SKIP-UI, QA-PV-PLASMA, sellos sin lista (Full Art Promo, Cracked Ice, Finalist…), McDonalds.

## 2026-11-20 — sección qa de docs/STATUS.md sustituida por el gate §DEMANDA (verbatim)
## QA (qa) — 2026-11-19 · re-gate final §RETIRO-SALIDA sin botón (06f90f33): APROBADO
- Verde: jest 606/606 (10570); integración 31/31 (490; PG/Redis propios); vitest 502 ficheros (6097); tsc/eslint be+fe 0; doc-size VERDE; rutas OK. m111 limpia desde cero (AG-27/AG-28 + labelCapturedAt).
- Q1/Q2/Q6/Q7/Q9/Q11/Q12 propias 7/7 verdes; 8 ablaciones en copia dan rojo. Medido: B1, concurrencia 1 movimiento/pieza, guardas I2, AG-27 solo retiro y una vez, AG-11 suprimido en retiro, AG-28 sin botón igual be/fe, dry-run en conexión de solo lectura, sin referencias colgantes.
- Pendiente antes de publicar: I-1 arquitecto (API:354 y DECISIONES §RETIRO-SALIDA aún describen return-received/returnedAt/AG-29); I-2 AG-28 pide «ajusta el inventario» pero ninguna herramienta lleva withdrawn→in_custody (item-location.rules.ts:33).
- 2026-11-19 · verificación e4f6a9d4 (nothing_to_ship no aplica si ya está enviado/entregado): APROBADO. Retiro en guia con todas las líneas faltantes ⇒ 409 nothing_to_ship y sigue en guia; 10 PATCH enviado concurrentes ⇒ 10×200, 1 movimiento por pieza, 1 correo; Q1/Q2/Q9/Q12 verdes; avisos-sellos + retiro-salida 28/28.
- Menor: comentarios de contract.ts:176,1222 desactualizados respecto a B1. Previos abiertos: §ENV3 N-1/N-2; §PERSONA QA-PER-*; filas anteriores en PENDIENTES (a5681572).

## 2026-11-20 — sección qa de docs/STATUS.md sustituida por el gate §PROV-F4 (verbatim)
## QA (qa) — 2026-11-20 · re-gate §DEMANDA F1+F2 (dc4c049e/1b9d295e/ab42af79, medido en 82fd39cb): APROBADO (texto de qa, transcrito por el orquestador)
- CERRADOS: C-EQ-1 (5 filas ORDEN, `enum-query-axes.e2e-spec.ts:901-905`, trinquete 101/19) y PDB G-8 (Seen y TermMatch se borran, Daily se conserva, `revertM112`): `enum-query-axes`, `pdb-limpieza` y `demand-gaps` en verde.
- CERRADOS: robots (front solo tras interacción, servidor UA bot ⇒ 204 sin contar), plurales ICU, aviso «Mostrando N de M», CSV con fecha CDMX, test de envío desde ficha (`CardDetailView.test.tsx:616`).
- MEDIDO integración completa: 203/203 suites, 0 rojas con contraseña normal (la roja de backend era de entorno). 114 en corrida completa (cortada por OOM: otro jest corría a la vez en el árbol compartido) + 89 en 6 lotes, 551/551 tests.
- MEDIDO: jest unit 607/607 suites, 10606 tests (1 suite matada por SIGTERM ajeno, re-corrida 5/5); vitest 503 ficheros ok + 2 skip, 6104 ok/13 skip; tsc back/front 0; lint back/front 0; check-doc-size 0.
- MEDIDO stack (curl): UA vacío/Googlebot/HeadlessChrome/curl/preview ⇒ 204 y 0 filas (5/5); 1 IP con 6 UA ⇒ 1 persona; 2.ª IP ⇒ 2; carta con stock ⇒ 0; 1 IP con 14 cartas agotadas ⇒ 10 (10/14).
- MEDIDO navegador real (Next + Nest + BD): ficha agotada sin interacción ⇒ 0 envíos/0 filas (2/2); con interacción ⇒ 1 envío/1 fila; con UA HeadlessChrome ⇒ 1 envío/0 filas; recarga + interacción ⇒ sigue 1 envío (2/2).
- MEDIDO `limit`: 1, 200 y vacío ⇒ 200; 0, 201, -1, 1.5, abc, ' 5' y repetido ⇒ 400 (7/7), `details.allowed` = 200 tokens (1195 B).
- MENOR (backend): `005` y `0200` ⇒ 200 aunque no están en el dominio declarado (regex `^\d{1,6}$`, `demand-gaps.service.ts:101`).
- MENOR (arquitecto): el filtro de bots solo actúa con `cardId` (contrato §3 regla 2b); la vía de texto se envía sin interacción (`CatalogView.tsx:280`). Va con DM-6/DM-8.
- MENOR (backend): el comentario «solo si TODO el lote terminó» (`demand-match.service.ts`) ya no es cierto: la marca de corrida buena se pone también con fallos parciales.
- Filas C-EQ-1 = `transcrita` por convención; la clase vive en `API_CONTRACT_DEMANDA.md` §1.
- CONFIRMADO, ya abierto por seguridad-lead: DM-6, la vía de texto aún hashea IP|UA (`marketing-search-miss.service.ts:~150`).
- Rutas: dc4c049e solo el anexo; 1b9d295e solo `frontend/`; ab42af79 solo `backend/` + su sección de STATUS.
- PROCESO: este veredicto cubre solo 82fd39cb (durante el gate entraron §PROV-F4/§DECKS-TOP en el árbol).

## 2026-11-21 — sección qa de docs/STATUS.md sustituida por el gate §DECKS-TOP-FUENTE (verbatim)
## QA (qa) — 2026-11-20 · verificación final §PROV-F4 (07527afe, contrato 517b307c §5:53): APROBADO (texto de qa, transcrito por el orquestador)
- Medido (worktree /tmp, PG/Redis/s3-local propios, borrados): sonda reasons al leer 17/17 en 07527afe y 1/17 con fuentes de 3336830b (rank 0/-5 guardados ⇒ vigente 7; guardado 2 con deck en 7 ⇒ 7; carta fuera de lista o desmatcheada ⇒ tres null; deck sano ⇒ relleno; deck rank 0/-5/null, pausado o sin publicar ⇒ null; nunca mezcla). Cerrados BLOQUEANTE, IMPORTANTE y MENOR anteriores.
- Integración COMPLETA heap 6144: 203/204 suites (3691 ok/3692), 1779 s, sin OOM, supply-f4 39/39; jest unit 609/609 (10642) 2/3, la otra corrida con app.module.spec.ts muerto por SIGTERM externo (causa no hallada); vitest 504 (+2 skip) y 6119 (+13 skip); tsc 0 back/front; lint 0 errores; check-doc-size 37/37.
- IMPORTANTE (backend): sealed-price.e2e-spec.ts:540 SP-6 SUELTA, 1/10 rondas KO en la suite completa (PUT 200 a 2000 pero tras liberar cotiza 1000); sola 3/3 verde. Falló 1/4 corridas; ajeno al diff (solo supply), pero es módulo de dinero.
- IMPORTANTE (devops/backend): heap de la integración con pico 5799/6144 MB (94 %), +18,1 MB/spec, unos 24 specs de margen. MENOR (backend): isInt sin uso en supply-suggest.logic.ts:33.
- Rutas: cada rol escribió solo en la suya. NO MEDIDO: UI en navegador real; filas viejas en producción.

## 2026-12-22 — cerrados de §BOVEDA-DIRECCION (filas de PENDIENTES, verbatim; cerradas por qa `b21a5a3d` y seguridad-lead `40fbb1a8` sobre `c730924c`)

| ID | Qué | Medido | Dueño | Comprobación |
|---|---|---|---|---|
| BD-Q1 | **CORREGIDO `c730924c` (la suite siembra el sondeo; sola con Redis vacío 22/22 ×3 según backend); re-midiendo qa y seguridad-lead.** **MEDIO: cerrar ANTES de abrir la PR.** La prueba «SPEI con dirección utilizable ⇒ 201» (`backend/test/integration/boveda-direccion.e2e-spec.ts:235-240`) depende de la clave `spei:lastProbe` que deje otra suite en Redis: con Redis limpio responde 409 (roja sola y en una tanda de 44 suites: 814 verdes + 1 roja); sembrando la clave, 22/22. En CI puede salir roja (CI NO MEDIDO). No es un fallo de la tienda: es la prueba. | 2026-12-22, seguridad-lead (`docs/STATUS.md:59`) | backend (cuando `qa` termine de medir: nadie construye encima) | La suite sola, con Redis vacío, 22/22. |
| BD-Q3 | **CORREGIDO `d418e359`; re-midiendo qa.** BAJA: a 390 px, tras un 422 el aviso «no se cobró nada» queda fuera de pantalla y el foco en `body`, 6/6 (a 1280 se ve). | 2026-12-22, qa (`docs/STATUS.md:95`) | frontend → qa | Tras un 422 forzado a 390 px, el aviso está dentro de la ventana y con foco. |
| BD-Q4 | **CORREGIDO `d418e359` (el motivo es un botón que lleva a «Tu dirección»; texto «tu dirección»); re-midiendo qa.** BAJA: a 1280 px el motivo junto a «Pagar» no lleva al formulario de dirección, que queda bajo el pliegue; el texto del 422 dice «la dirección elegida» y no hay selector. | 2026-12-22, qa (`docs/STATUS.md:97`) | frontend → qa | Activar el motivo deja el bloque de dirección visible y con foco, a 1280 y a 390. |
- Cierre medido: BD-Q1 suite sola con Redis vacío 22/22 en 3/3 (qa y seguridad-lead; sin la siembra 21/22); BD-Q4 16/16 y BD-Q3 24/24 en navegador contra el stack real, ES/EN, 390 y 1280 (qa); carga normal sin robo de foco 12/12.
