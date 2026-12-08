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
- `left` = `null` (sin cupo) | entero ≤ 10 | `'available'`.
- `heroImageUrl` y `logoUrl` son **rutas relativas al origen** (`/api/v1/card-show/images/<key>`); el front las
  antepone con su base de API. `null` ⇒ sin imagen (el front pinta su fallback).
- `Recap` = `{name, dates:['YYYY-MM-DD'], attendees, tournaments, tables, winners:[{tournamentId, tournamentName,
  place, name}]}`. **El nombre del campo es `tournamentName`** (el backend hoy emite `tournament`: renombrar).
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

## 4. Baja (CSE: un escáner de enlaces nunca da de baja)
- **Enlace visible del cuerpo del correo** → página del front `{FRONT}/card-show/avisos/baja?t=<token>` (muestra
  botón «Darme de baja»; al pulsar hace `POST {API}/card-show/notices/unsubscribe?t=` sin cuerpo; muestra éxito).
- **`List-Unsubscribe: <{API}/card-show/notices/unsubscribe?t=…>`** + `List-Unsubscribe-Post: List-Unsubscribe=One-Click`
  (RFC 8058): el `POST` de la API da la baja (el cuerpo fijo se ignora; el token va en el query).
- **`GET {API}/card-show/notices/unsubscribe` ya NO tiene efecto**: valida el token y responde `200 {ok:true}` sin
  escribir (`no-store`). Solo `POST` da de baja. Idempotente; token inválido ⇒ también `200 {ok:true}` (no revela).
- Token firmado, sin caducidad. Base del front = la URL pública configurada (`publicBase()` del backend).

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
- `POST …/events/:id/hero-image` y `POST …/sponsorships/:sid/logo`: multipart, campo **`file`**, ≤ 2 MB → `{heroImageKey,
  url}` / `{logoKey, url}` (`url` relativa como en §1). Listado de patrocinios del panel incluye `logoUrl|null`.
  Evento legado ⇒ `409 CS_EVENT_LEGACY`.
- `GET /card-show/images/:key` → `image/webp`, `public, max-age=300`; clave de evento no anunciado ⇒ `404`.

## 7. Otras reglas ratificadas
- Rebote duro de Resend (`email.bounced` Permanent) ⇒ baja del contacto.
- Base de avisos incluye contactos sincronizados después del anuncio mientras el evento siga vigente.
- Enum `CardShowLeadSource` gana `notify_next` (también en `backend/src/common/enum-values.ts`).
