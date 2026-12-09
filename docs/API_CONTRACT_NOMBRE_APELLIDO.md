# API_CONTRACT_NOMBRE_APELLIDO — nombre y apellidos reales (§NOMBRE-APELLIDO en `docs/DECISIONES.md`; HECHOS 2026-12-09)

Dueño (HECHOS 2026-12-09): el cliente tiene **nombre y apellido reales**; a los ya registrados con nombre incompleto o username **se les pide al entrar** (como el celular, `API_CONTRACT_CELULAR.md`); **Nombre y Apellidos en casillas separadas**. Módulos tocados: `auth`, `users`, `orders` (checkout) ⇒ gates `qa` + `seguridad-lead`.

## 1. Modelo (aditivo; una sola migración sin reescribir datos)
- Migración con timestamp **posterior a las de production** (p. ej. `20261226100000_user_first_last_name`); backend verifica con `ls backend/prisma/migrations` en `production` antes de fijarlo.
- `User.firstName String?`, `User.lastName String?` (nullable; existentes quedan NULL). **Sin backfill**: nada se sobrescribe sin que el cliente confirme.
- `User.name` (obligatorio, ya existe) **se conserva y se deriva SIEMPRE** en servidor: `name = firstName + ' ' + lastName` cada vez que se escriben ambos. Ningún cliente escribe `name` directo. Mientras un usuario esté incompleto, `name` queda como está (los consumidores no se rompen).
- `nameSource` (existe, `user|google|derived`): al confirmar el cliente ⇒ `user`; alta Google con `given_name`+`family_name` que pasan §2 ⇒ `google`.
- «Incompleto» **se calcula al leer** (sin bandera guardada): `nameRequired = !(firstName && lastName && ambos pasan §2 contra el correo/username de la cuenta)`. Cuenta nueva de política de validación ⇒ se reevalúa sola.
- Compat: el modelo no cambia `Address.recipientName` ni `KYC legalName` (otro concepto, ver §6).

## 2. Validación (única fuente: `backend/src/modules/users/person-name.ts`, nuevo `assertFirstLastName`; el front la refleja)
Por campo, tras `trim`, colapsar espacios internos y normalizar `’`→`'`:
1. Largo 2–60.
2. Solo letras Unicode (`\p{L}` con marcas `\p{M}`: acentos, ñ, ü), espacio, guion `-`, apóstrofo `'`. Patrón: `^[\p{L}\p{M}]+([ '\-][\p{L}\p{M}]+)*$`. Rechaza dígitos, `@`, `_`, `.`, emojis, símbolos.
3. Al menos 2 letras; no todas la misma letra (comparado sin acentos/mayúsculas: «aaaa», «xx»).
4. Lista de rechazo (campo completo, sin acentos/mayúsculas): `test, prueba, asdf, qwerty, usuario, user, cliente, admin, nombre, apellido, na, xx, xxx, ninguno, nada, sinapellido`. Lista versionada en el mismo archivo.
5. Contra la cuenta: normalizar (minúsculas, sin acentos, quitar dígitos y no-letras) la parte local del correo, el `username` de staff y, en Google, la parte local del correo de Google. Se rechaza un **campo individual** (nombre o apellidos) que, normalizado igual, **iguale** esa parte local **solo cuando la parte local tiene ≥ 7 letras y NO tiene separadores** (`.`, `_`, `-`, `+`) en el original. **No** se compara la concatenación `firstName+lastName`. Ejemplos: «jcsainz» como nombre con `jcsainz95@` ⇒ rechazado; «Ana»/«López» con `ana.lopez@` ⇒ aceptado; «Ana»/«López» con `analopez@` ⇒ aceptado; «Garcia» con `garcia@` ⇒ aceptado (< 7 letras).
6. Capitalización: se guarda como se escribe; la UI puede mostrar con inicial mayúscula (solo presentación; correos no cambian el valor).
Aceptados (pruebas): «María José», «de la Garza Pérez», «O'Neil», «Núñez-Ruiz», «Li». Rechazados: «jc_sainz95», «jcsainz95», «aaaa», «Juan2», «a», «test», «😀», «user@x».
Errores: `400 VALIDATION_ERROR` con `details:{field:"firstName"|"lastName", reason}`; `reason` ∈ `too_short | too_long | bad_chars | not_a_name | looks_like_username | repeated`. Mensaje en español que dice qué falta («Escribe tu nombre completo; no uses números, guiones bajos ni arrobas»), nunca «inválido» a secas (copys en `messages/`).

## 3. Endpoints (cambios; sin endpoints nuevos salvo donde se indica)
| Ruta | Rol | Cambio |
|---|---|---|
| `POST /auth/register` | público | `firstName`, `lastName` OBLIGATORIOS (reemplazan `name`; `auth.service.ts:349`). Inválido ⇒ 400 §2. `name` suelto ⇒ 400 `reason:"use_first_last"`. Guarda `name` derivado. |
| `POST /auth/register/email-only` | público | Reemplaza `name` (`auth.service.ts:252`, hoy `email.split('@')[0]`) por `firstName`+`lastName` del comprador del checkout; inválido ⇒ no se crea cuenta, la compra de invitado sigue. |
| `POST /auth/google` / `google/complete` | público | `google/complete` (alta, `auth.service.ts:1006`) acepta el par `firstName`/`lastName` como **opcional** (M-10, QA). Si no llega: toma `given_name`/`family_name` del token si pasan §2 ⇒ `nameSource='google'`; si no pasan ⇒ **400 §2 y la cuenta NO se crea** (la pantalla `GoogleSignupComplete` muestra las casillas para corregirlos y reenvía el par). Si llega el par, se valida §2 (inválido ⇒ 400 §2). Un solo campo ⇒ 400 `reason:"pair_required"`; `name` suelto ⇒ 400 `reason:"use_first_last"`. Cuenta Google existente: login normal + `nameRequired` si aplica. Se acaba el fabricar nombre desde el correo (`auth.service.ts:1019`). |
| `POST /auth/login`, `GET /users/me` | cuenta | La respuesta de login trae el mismo bloque que `/users/me`: `firstName`, `lastName`, `nameSource`, `nameRequired:boolean`, `nameSuggestion:{firstName,lastName}\|null` (solo si `nameRequired`; del `name` actual: 1.ª palabra ⇒ nombre, resto ⇒ apellidos; `null` si `nameSource='derived'` o el `name` falla §2 por ser username/correo, entonces la pantalla va vacía). `name` sigue en la respuesta. |
| `PATCH /users/me` | cuenta | Acepta `firstName` y `lastName` (ambos juntos; uno solo ⇒ 400 `reason:"pair_required"`). Nunca se puede vaciar. Un `name` suelto ⇒ 400 `reason:"use_first_last"`. Escribe `name` derivado + `nameSource='user'`. Esta es también la **pantalla «completa tu nombre»** (reusa `PhoneGateForm`/pantalla del celular: una sola pantalla «Completa tus datos» con las casillas que falten; no hay endpoint nuevo). Respuesta incluye `nameRequired:false`. |
| `account-setup` / `set-password` | cuenta | Mismo criterio que `PATCH /users/me`: un solo campo de nombre ⇒ 400 `reason:"pair_required"`; `name` suelto ⇒ 400 `reason:"use_first_last"`. |
| `POST /admin/users` (alta M6 de cliente) | staff | Recibe `{firstName,lastName}` con §2 (sin regla 5 si no hay correo). Rol `customer` sin ningún nombre ⇒ 400 `reason:"pair_required"` (no 422 `field:name`); un solo campo ⇒ `pair_required`; `name` suelto ⇒ 400 `reason:"use_first_last"`. |
| Guard `@RequireName()` | cuenta | Mismo sitio que `@RequirePhone()`: `POST /checkout/quote`, `POST /checkout/session`, crear retiro, crear solicitud buylist ⇒ `nameRequired` ⇒ 422 `NAME_REQUIRED` `details:{field:"firstName"}` antes de cualquier efecto. Navegar/ver bóveda no se bloquea; al entrar el front muestra la pantalla antes de continuar. |
| `POST /checkout/guest…` | público | Dirección de envío: `recipientName` se sustituye por `recipientFirstName`+`recipientLastName` (§6). |
| `PATCH /admin/users/:id/name` | super_admin | Body pasa de `{name}` a `{firstName,lastName}` (misma validación §2, que es solo de forma; sin comparar con el correo del cliente salvo regla 5). Auditoría `user.name.update` con antes/después (existe, `admin.controller.ts:464-478`). `operator`/demás staff: **no** (403). Respuesta `{id,name,firstName,lastName}`. |
| `GET /admin/users/:id` y `/overview` | staff | Agregan `firstName`, `lastName`, `nameRequired`. La ficha muestra «Nombre» y «Apellidos» (si faltan: «Pendiente: el cliente lo completará al entrar»). |
Código nuevo en `error-codes.ts`: `NAME_REQUIRED` (422). Sin cambios en `PHONE_*`.

## 4. Consumidores de `User.name` (siguen leyendo `name` derivado; sin cambio funcional)
Backend, 100 % lectura: correos buylist `backend/src/modules/buylist/buylist.service.ts` (≈ 40 puntos, p. ej. :6011, :7484, :9483, :10341, :10608, :10753, :11385) y `backend/src/jobs/buylist-sweep.service.ts:214,287,360,553,624,686,691`; KYC rechazado `admin.service.ts:1350`; titular SPEI `buylist.service.ts:7711` (`holderNameOf`, prefiere `kyc.legalName`); búsqueda buylist `buylist.service.ts:3485` (`user.name contains`; sigue valiendo porque `name` se deriva); vistas admin `admin.service.ts:211,890,1021,1525,1542`, `admin.controller.ts:267,473`; nombre de cliente en pedidos/reembolsos/bóveda `vault/customer-display-name.ts:23` (`customerDisplayName`, de ahí `admin-orders.controller.ts:168,270`, `manual-refund.service.ts:281`, `refund-reports.service.ts:34`, `vault-preparation.view.ts:334-342`, `replacement-case.service.ts:371`); saludo de correos de cuenta `mail/greeting-name.ts:22-25`; autor de notas `customer-notes.service.ts:44`, `card-show-contacts.service.ts:316,538`, `accessories/admin-accessories.service.ts:134-137`; auth `auth.service.ts:111`; `users.service.ts:228-251,291-301`. 
**Mejora opcional** (recomendada, mismo PR): `greetingName` usa `firstName` cuando existe («Hola María José:» en vez de nombre completo) y `lastNameOf` (`vault-preparation.view.ts:342`) usa `lastName` en vez de adivinar por espacios. `nameSource='derived'` desaparece del flujo nuevo (los viejos se corrigen al entrar).
**NO consumen `User.name`** (medido): guía Skydropx (`skydropx.adapter.ts:155` usa `input.to.name` = `Address.recipientName`, `users.service.ts:330` lo declara independiente); facturas/IVA (no hay `fiscalName`; el CFDI no existe en este árbol: NO MEDIDO fuera de `backend/src`); `KycSubmission.legalName` (INE, sigue aparte).
Front: usos de `user.name` (cabecera, perfil, `PhoneGateForm`) y `frontend/src/types/contract.ts` — frontend los lista al implementar.

## 5. Quién cambia qué en el panel (M6)
super_admin corrige nombre y apellidos desde la ficha (auditado); operador y demás staff solo ven. El staff (con `username`, sin correo) no se evalúa con regla 5 contra correo; sí contra su `username`; **no** se le pide completar (la compuerta es solo `customer`).

## 6. Invitados y dirección de envío (recomendación sí, porque la guía y el paquete llevan nombre)
- Invitado en checkout (`guest-checkout.dto.ts:73` `recipientName`, `guest-checkout.service.ts:99,1102`): casillas Nombre y Apellidos separadas con §2 (sin regla 5, no hay cuenta); se guarda `recipientName = first + ' ' + last` en el snapshot (sin cambiar el snapshot histórico ni `maskRecipientName`).
- `Address` de cuenta (`users.dto.ts:41,66`, `address-rules.ts:15`): casillas separadas en la UI; el servidor valida **solo** §2 reglas 1–4 sobre cada parte (el error de nombre usa `field:"recipientFirstName"|"recipientLastName"`) y guarda `recipientName` unido (la dirección puede ser a nombre de otra persona, por eso no hay regla 5 ni se fuerza a igualar el perfil). Direcciones ya guardadas no se tocan; solo se exige al crearlas/editarlas. Precarga de la dirección nueva con `firstName`/`lastName`.
- Código `RECIPIENT_NAME_REQUIRED` (existe) sigue para el retiro sin destinatario.

## 7. Automatización (regla AUTO)
(a) Disparo: la compuerta se evalúa en cada login/Google/`GET /users/me` y en los 4 guards de dinero; no hay job ni botón. (b) Reintento: no hay proveedor externo; Google sin `given_name`/`family_name` ⇒ la pantalla pide. (c) Dato dudoso: no se corrige ni se borra solo; **se pide al cliente** al entrar y `name` viejo se conserva hasta que confirme; no hay lista de pendientes. (d) Crecimiento: la validación se deriva de reglas de código (no tabla a mano); la lista de rechazos es constante versionada; ningún set/carta interviene. Panel = atajo opcional.

## 8. Criterios de aceptación
- **NA-1** «jc_sainz95», «jcsainz95», «Juan2», «a», «aaaa», «test», emoji o «a@b» en nombre/apellidos ⇒ 400 con `details.field` y `reason`; mensaje en español que dice qué falta.
- **NA-1b** Contra el correo: «jcsainz» como nombre con `jcsainz95@` ⇒ 400; «Ana»/«López» con `ana.lopez@` o `analopez@` ⇒ aceptados; «Garcia» con `garcia@` ⇒ aceptado (< 7 letras); no se compara la concatenación.
- **NA-2** «María José», «de la Garza Pérez», «O'Neil», «Núñez-Ruiz» ⇒ aceptados; se guardan tal cual, con espacios colapsados.
- **NA-3** Registro y alta solo-correo exigen ambas casillas; `name` guardado = «nombre apellidos».
- **NA-4** Usuario existente con `name="jcsainz"` (y correo `jcsainz95@…`): al entrar `nameRequired=true`, sin sugerencia (parece username); la pantalla pide ambas casillas; hasta completar, `POST /checkout/quote|session`, retiro y buylist ⇒ 422 `NAME_REQUIRED`.
- **NA-5** Usuario existente con `name="Ana López Ruiz"` sin `firstName`: `nameRequired=true` y `nameSuggestion={firstName:"Ana",lastName:"López Ruiz"}`; el cliente confirma o corrige; solo entonces se guarda. Sin confirmar, la BD no cambia (0 filas modificadas por la migración).
- **NA-6** Tras completar: `nameRequired=false`, `nameSource='user'`, `name` derivado, y no se vuelve a pedir.
- **NA-7** `PATCH /users/me` con un solo campo ⇒ 400 `pair_required`; con `name` suelto ⇒ 400 `use_first_last`; no se puede vaciar.
- **NA-8** Google con `given_name`+`family_name` válidos ⇒ alta sin pedirlos; sin ellos ⇒ la pantalla los pide; nunca se fabrica nombre del correo.
- **NA-9** Invitado: dos casillas con §2; la guía Skydropx y el correo del pedido salen con el nombre completo; direcciones guardadas siguen funcionando.
- **NA-10** Panel: super_admin corrige nombre/apellidos con auditoría antes/después; operador ⇒ 403; la ficha muestra ambos campos y «Pendiente» si faltan.
- **NA-11** Sin regresiones: correos buylist/cuenta, KYC rechazado, titular SPEI, búsqueda de buylist por nombre, listas de pedidos/reembolsos/bóveda siguen mostrando `name`; saludo usa el nombre de pila cuando existe.
- **NA-12** Migración solo aditiva (2 columnas NULL), reversible con `DROP COLUMN`; pruebas de las listas de §2 (aceptados/rechazados) y de IDOR en `PATCH /admin/users/:id/name`.

## 9. Reparto
- **backend:** schema+migración, `assertFirstLastName`, DTOs/servicios de §3, `nameRequired`/`nameSuggestion`, guard, auditoría, pruebas NA-1..12. **frontend:** casillas en registro/Google/perfil/checkout invitado/dirección/ficha M6; pantalla «Completa tus datos» (extiende `PhoneGateForm`); copys es/en. **qa + seguridad-lead:** gates (`orders`, auth).

## 10. Preguntas abiertas
Ninguna bloqueante. (Opcional, recomendada por defecto: las direcciones de envío ya guardadas no se obligan a separar nombre y apellidos hasta que el cliente las edite.)
