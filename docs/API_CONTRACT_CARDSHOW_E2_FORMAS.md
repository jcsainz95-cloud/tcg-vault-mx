# API_CONTRACT — §CARDSHOW-EVENTOS entrega 2: formas exactas (anexo de §3.3/§3.4)
Vigente; manda sobre cualquier lectura ambigua de `API_CONTRACT_CARDSHOW_EVENTOS.md`. Cambiarlo pasa por el arquitecto.

## 1. `GET /card-show/page` (público, `Cache-Control: public, max-age=60, s-maxage=60`)
`{stage:'before'|'on_sale'|'live'|'after', headerTab:boolean, contact:{whatsapp:string|null, email:string},
event:Event|null, sections:[{id, visible, texts}], notifyOpen:boolean, recap:Recap|null}`
- `before` y `after`: `event=null`, `sections=[]`. `notifyOpen` = true solo en `before` y `after`. `recap` solo en `after`.
- `headerTab` = `stage ∈ {on_sale, live}`.
- `Event` = `{slug, name, shortName, timezone (IANA), venue:{name, area, address} (objeto, nunca texto),
  days:[{date:'YYYY-MM-DD', opensAt:'HH:mm', closesAt:'HH:mm'}] (horas locales de `timezone`),
  startsAt:ISO-UTC|null, endsAt:ISO-UTC|null, heroImageUrl:string|null, entry:{name, note, priceCents, left},
  tournaments:[{id, date:'YYYY-MM-DD'|null, game, name, format, startsAt:'HH:mm', priceCents, left, minorsPolicy,
  requiresPlayerId, prizesText}], onSale, salesOpenAt:ISO|null, tablesPaid, tablesLeft,
  partners:[{name, logoUrl:string|null}], vendors:[string], faq:[{q, a}]}`.
- `vendors` (CSE2-S4): solo nombre comercial/marca; el vendedor sin marca no se lista (nunca nombre y apellido personal).
- `left` = `null` (sin cupo) | entero ≤ 10 | `'available'`.
- `heroImageUrl` y `logoUrl` son **rutas relativas al origen** (`/api/v1/card-show/images/<key>`); el front las
  antepone con su base de API. `null` ⇒ sin imagen (el front pinta su fallback).
- `Recap` = `{name, dates:['YYYY-MM-DD'], attendees, tournaments, tables, winners:[{tournamentId, tournamentName,
  place, name}]}`. **El nombre del campo es `tournamentName`** (el backend hoy emite `tournament`: renombrar).
- «Así fue»: el front no muestra cifras de `recap` que sean `0` o `null` (ni su etiqueta).
- Defensivo en el front: campos desconocidos se ignoran; el front deja de leer variantes (`venue` como texto, etc.).

## 2. `GET /card-show/header` (público, ligero)
→ `{headerTab:boolean}`, mismo cálculo y mismo `Cache-Control` que `/card-show/page`; sin tocar nada más. Error o
timeout ⇒ el front asume `false`. Lo usa la cabecera de la tienda (cliente, `staleTime` 5 min, sin reintentos); la
cabecera **no** llama a `/card-show/page` ni añade textos a `layout.messages` (la etiqueta «Card Show» ya existe).
Throttle holgado (120/min/IP); servicio compartido con `page` (un solo cálculo de etapa).

## 3. `POST /card-show/notify`
`{email, consent:true, formToken, website?}`; `formToken` con `purpose=leads`. `202 {ok:true}` siempre (no revela
si existía); 429 desde la 6.ª/h por IP (+ tope global). Crea lead `visitor` `source=notify_next` con
`privacyVersion` = versión vigente (§5) y `consentAt`.
- **Contacto o lead ya existente (B-6)**: no duplica fila; añade a ese registro un origen de consentimiento
  `{source:'notify_next', privacyVersion: vigente, consentAt}`. **Una baja previa se respeta**: notify no la
  reactiva (reactivar exigiría doble opt-in: fuera de alcance). La respuesta sigue siendo `202 {ok:true}` idéntica.
- **Qué orígenes cuentan para avisos (CSE2-S1)**: solo consentimientos que la persona dio ella misma con un aviso
  de privacidad que declara la finalidad (`notify_next`; compra en línea desde la entrega 3). Lo capturado por el
  personal en mostrador o puerta **no** es consentimiento de avisos, aunque se grabe con la versión vigente.

## 4. Baja (CSE: un escáner de enlaces nunca da de baja)
- **Enlace visible del cuerpo del correo** → página del front `{FRONT}/card-show/avisos/baja?t=<token>` (muestra
  botón «Darme de baja»; al pulsar hace `POST {API}/card-show/notices/unsubscribe?t=` sin cuerpo; muestra éxito).
- **`List-Unsubscribe: <{API}/card-show/notices/unsubscribe?t=…>`** + `List-Unsubscribe-Post: List-Unsubscribe=One-Click`
  (RFC 8058): el `POST` de la API da la baja (el cuerpo fijo se ignora; el token va en el query).
- **`GET {API}/card-show/notices/unsubscribe` ya NO tiene efecto**: valida el token y responde `200 {ok:true}` sin
  escribir (`no-store`). Solo `POST` da de baja. Idempotente; token inválido ⇒ también `200 {ok:true}` (no revela).
- Token firmado, sin caducidad. Base del front = la URL pública configurada (`publicBase()` del backend).
- **`List-Unsubscribe` apunta a la URL pública de la API** (no al dominio del front, que no reenvía `/api`); el
  enlace visible del cuerpo sigue a la página del front.
- **La baja se revisa al enviar (CSE2-S2)**: un contacto o lead con baja al momento del envío no recibe el correo,
  aunque la sincronía no haya corrido.
- **Correo de anuncio**: se envía con clave de idempotencia por (evento, contacto); un reintento o doble corrida no
  duplica el correo.

## 5. Versión del aviso de privacidad
- Valor vigente: **`0.7-provisional-2026-12-08`**. Fuente del texto: `frontend/src/content/legal/privacidad.es.ts`
  (`version`). El backend la lee de `PRIVACY_POLICY_VERSION` (env) con **default en código** igual a ese valor
  (sin default `'provisional'`); la graba `notify` y las altas que hoy ya la usan.
- Un test del backend lee `privacidad.es.ts` por regex y exige igualdad con el default (rojo si divergen); cada
  cambio del aviso sube ambos en el mismo commit. Env de producción: no se fija (usa el default).
- Elegibilidad de avisos: `noticePrivacyVersions` = `CS_NOTICE_PRIVACY_VERSIONS` ∪ {versión vigente}. Así el
  consentimiento dado a `notify` cuenta sin tocar variables.
- **Condición de publicación**: el texto del párrafo nuevo (avisos y baja) lo aprueba el dueño antes de publicar;
  mientras tanto la versión sigue «provisional» (por eso el sufijo). Al aprobarlo se sube la versión en ambos lados.

## 6. Panel (páginas e imágenes)
- `GET|PUT /admin/card-show/events/:id/page` → `{sections:[{id, visible, texts}], recap:{winners:[{tournamentId,
  place, name}]}|null, publishedAt:ISO|null, hasUnpublishedChanges:boolean, heroImageUrl:string|null}`. PUT acepta
  `{sections, recap?}` (`recap:null` lo borra; sin la clave, no lo toca). El panel lee/escribe `recap.winners` solo
  con `tournamentId` (el nombre lo añade la página pública).
- `POST …/page/publish` → misma forma que GET. `GET …/page/preview?as=` → forma pública (§1) desde el borrador.
  `as` = selector cerrado `before|on_sale|live|after`; valor fuera ⇒ `400` (tabla §0-Q abajo).
- `POST …/events/:id/hero-image` y `POST …/sponsorships/:sid/logo`: multipart, campo **`file`**, ≤ 2 MB → `{heroImageKey,
  url}` / `{logoKey, url}` (`url` relativa como en §1). Listado de patrocinios del panel incluye `logoUrl|null`.
  Evento legado ⇒ `409 CS_EVENT_LEGACY`.
- `GET /card-show/images/:key` → `image/webp`, `public, max-age=300`, `Cross-Origin-Resource-Policy: cross-origin`
  (recurso público entre orígenes) **solo con evento anunciado**; clave de evento no anunciado ⇒ `404`.
- **Miniaturas del panel (I-1)**: usan `GET /admin/card-show/images/:key` (con sesión). El front la pide con su
  token y la muestra como blob (`URL.createObjectURL`), no como `<img src>` directo; así el dueño ve sus imágenes
  antes de anunciar. Las URLs relativas públicas de §1 son solo para la página pública.

## 6-bis. Clasificación §0-Q (C-EQ-1) de esta entrega
| Ruta | Param | Clase | Dominio / notas |
|---|---|---|---|
| `GET` y `POST /card-show/notices/unsubscribe` | `t` | **no-enum** | Token opaco firmado; no es eje de enum ni filtro. Inválido ⇒ `200 {ok:true}` (§4). |
| `GET /admin/card-show/events/:id/page/preview` | `as` | **SELECTOR** | Cerrado `before\|on_sale\|live\|after` (etapas de §1); fuera de dominio ⇒ `400`. |

## 7. Otras reglas ratificadas
- Rebote duro de Resend (`email.bounced` Permanent) ⇒ baja del contacto.
- Base de avisos incluye contactos sincronizados después del anuncio mientras el evento siga vigente.
- Enum `CardShowLeadSource` gana `notify_next` (también en `backend/src/common/enum-values.ts`).
