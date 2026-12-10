# §CS-RECUPERA — recuperar en `/card-show` lo que se perdió con #183 (3728efe9)
Fuente: HECHOS 2026-12-09 (última fila). Reglas vigentes que NO cambian: sin «Estado» en formularios; sin registro gratis de
asistentes a eventos con cobro; avisos a todos con baja de un clic; privacidad. Gates: qa + seguridad-lead (PII nueva).

## 1. «Avísame del próximo» con tipo (CSR-1..9)
- **CSR-1** El bloque se pinta en TODAS las etapas (`before`, `on_sale`, `live`, `after`), incluido `before` sin evento.
- **CSR-2** (opción A del dueño, HECHOS 2026-12-09; maqueta `docs/mockups/cs-recupera-a-390.png`) UN solo formulario con
  selector «Soy:» (sin valor por defecto): `attendee` Asistente · `vendor` Vendedor (quiero mesa) · `sponsor` Patrocinador;
  los campos cambian según el selector.
- **CSR-3** Campos por tipo (todos obligatorios salvo marcados):
  - `attendee`: solo `email` (sin nombre; decidido por el dueño).
  - `vendor`: `firstName`, `lastName`, `phone` (celular MX 10 dígitos), `email`, `brand` (nombre del negocio),
    `vendorGame?` (`pokemon|riftbound|lorcana|shardbugs|magic|other`, opcional).
  - `sponsor`: `firstName`, `lastName`, `phone`, `email`, `brand`.
  Sin campo «Estado». Un solo casillero de consentimiento (versión vigente §4) + honeypot `website?` + `formToken purpose=leads`.
- **CSR-4** `POST /card-show/notify` gana `kind` (`attendee|vendor|sponsor`, **default `attendee`** ⇒ el front viejo/caché
  sigue valiendo) y los campos de CSR-3; validación estricta por tipo (`400` si falta uno de su tipo; campos de otro tipo
  se rechazan). Respuesta idéntica `202 {ok:true}` siempre (no revela existencia). Mismos topes 429 (6.ª/h por IP + global).
- **CSR-5** Persistencia sobre `CardShowContact` (aditivo): enum nuevo `CardShowContactKind {attendee vendor sponsor}`; columnas
  `kind CardShowContactKind?` y `vendorGame String?`. `vendor` ⇒ `isMerchant=true`; `sponsor` ⇒ `isSponsor=true`; `phone`, `brand`,
  `firstName`, `lastName` ya existen. Lead `visitor source=notify_next` se conserva para `attendee` y el origen de
  consentimiento `{source:'notify_next', kind, privacyVersion, consentAt}` se añade en todos los tipos.
- **CSR-6** Contacto existente (mismo `mailboxHmac`): no duplica; **sube de tipo, nunca baja** (attendee→vendor→sponsor; si
  ya era vendor y llega sponsor, `isSponsor=true` además y `kind=sponsor`); completa campos vacíos, **no sobrescribe** los
  llenos ni los de `panelClearedFields`. **Baja previa (I-2):** `noticesUnsubscribedAt` se conserva siempre y gobierna solo los
  avisos de eventos y la confirmación. Una petición `vendor`/`sponsor` de un contacto dado de baja SÍ se guarda (tipo, flags,
  campos vacíos) y dispara CSR-9 al dueño; `POST /card-show/notify` responde 202 igual. Una petición `attendee` de un contacto
  dado de baja no cambia nada (no re-suscribe; se respeta la baja). Si el solicitante ya tiene interés de mesa registrado
  (`isMerchant`) y pide `vendor` otra vez, sin cambio ⇒ no guarda de nuevo ni avisa.
  **Interés nuevo (M-6):** un `sponsor` que pide `vendor` conserva `kind=sponsor` pero marca `isMerchant=true`; ese flag nuevo
  cuenta como cambio y avisa al dueño (asunto «VENDEDOR (ya patrocinador)»).
- **CSR-7** Los ya suscritos **sin tipo** quedan con `kind=NULL` (sin backfill) y se muestran «Sin tipo». Los contactos con
  `isMerchant`/`isSponsor` previos NO se reetiquetan solos (dato dudoso ⇒ se deja «Sin tipo», sin lista de pendientes).
- **CSR-8** Panel Contactos: columna y filtro por tipo (`Asistente|Vendedor|Patrocinador|Sin tipo`), también en el CSV. El
  filtro «Interesado en el próximo» se mantiene y se combina con el de tipo.
- **CSR-9** Correo interno al dueño por cada alta `vendor`/`sponsor` nueva, con subida de tipo o con flag de interés nuevo (CSR-6/M-6), también si el contacto tiene baja (no recibe nada más; el correo interno no depende de la baja): asunto con el tipo
  («Nuevo VENDEDOR en Avísame…»), cuerpo con nombre, celular, correo, negocio, juego. Solo buzones de TCG HUNT (nunca Jakomi
  en To/CC/BCC; ver `card-show.constants.ts`). Asistente: sin correo individual (entra al resumen existente). Reintento: el
  envío usa la cola de correo con reintento automático existente; idempotente por (contacto, tipo).
  **Confirmación al solicitante** (vendor/sponsor): correo genérico «Recibimos tus datos, te contactamos», sin precios, sin
  prometer mesa, sin datos ni mención de Jakomi; una vez por (contacto, tipo); **no se envía si el contacto tiene baja**
  (`noticesUnsubscribedAt`) y lleva enlace de baja de un clic. Mismo reintento automático. Asistente: sin confirmación.
- **AUTO:** (a) dispara el envío de formulario (evento); los avisos de evento siguen en su job actual; (b) reintento de
  correo por la cola existente; (c) datos dudosos (celular inválido, correo con rebote) ⇒ se guarda sin marcar y el rebote
  duro da baja automática; (d) tipos y juegos salen de enums, un set nuevo no exige trabajo manual (`other` cubre el resto).
  Los avisos de «próximo evento» llegan a los 3 tipos igual (misma elegibilidad CSE2-S1).

## 2. Mapa del lugar (CSR-10..13)
- **CSR-10** En «Cuándo y dónde» de `on_sale`/`live`, si `event.venue.address` no está vacía se pinta un iframe
  `https://www.google.com/maps?q=<dirección + nombre del lugar, URL-encoded>&output=embed` (sin API key), `loading="lazy"`,
  `referrerpolicy="no-referrer"`, `title` descriptivo. Sin dirección ⇒ no se pinta nada (ni marco vacío).
- **CSR-11** Junto al mapa, enlace «Abrir en Google Maps» (`https://www.google.com/maps/search/?api=1&query=…`).
- **CSR-12** Accesibilidad como la vieja (`MapFocusRing`): anillo de foco visible al tabular, el iframe es alcanzable por
  teclado y hay una salida («Abrir en Google Maps») antes/después para no atrapar el foco; `prefers-reduced-motion` respetado.
- **CSR-13** CSP: añadir `frame-src https://www.google.com` (global, ver CSR-27); si el iframe falla o la CSP lo
  bloquea queda el enlace CSR-11. Crece solo: la dirección sale del evento; cada evento nuevo trae su mapa.

## 3. Marca (CSR-14..19)
- **CSR-14** Topbar de `/card-show` en todas las etapas: lockup «TCG HUNT × Jakomi» (el de `3728efe9^`), y hero oscuro de la
  landing vieja (`card-show.css`) en todas las etapas; el contenido por etapa no cambia.
- **CSR-15** Interruptor `cardShowJakomiCollab` (boolean, **default `true`**) en Configuración del panel (sección Card Show,
  `super_admin`). Expuesto en `GET /card-show/page` y `/header` como `brand:{jakomi:boolean}`; con `false` el lockup se
  reduce a «TCG HUNT» y desaparece toda mención/logo de Jakomi en la página pública (no en correos ya enviados). Cambio sin despliegue.
- **CSR-16** Logos de patrocinadores: se ven solo cuando existe evento `on_sale`/`live` Y el patrocinio tiene `logoKey`
  subido (hoy). En `before`/`after` no hay evento ⇒ no hay logos (sin inventar). Sin logos ⇒ la sección «Partners» no se pinta.
- **CSR-17** Componentes viejos reutilizables (`MapFocusRing`, `HeroExplosion`) se reusan, no se reescriben; los formularios
  viejos `RegistrationForms/MerchantSponsorForm/LeadVisitorForm` NO se reactivan (los reemplaza CSR-2..9).
  `POST /card-show/leads|players` legados siguen sin cambio.
- **CSR-18** El texto de «vendors» (WhatsApp/correo) se mantiene como alternativa; el formulario CSR-3 `vendor` es el camino
  principal.
- **CSR-19** Contrato: `Header` gana `brand:{jakomi}`; `GET /page` idem. Campos desconocidos se ignoran en el front.

## 4. Privacidad (CSR-20..22)
- **CSR-20** El aviso 0.7 declara solo CORREO para avisos de próximos Card Show; NO cubre celular ni nombre del negocio ni
  contacto comercial por mesa/patrocinio. Se necesita **versión nueva**: `0.8-provisional-2026-12-09` (cambio en
  `frontend/src/content/legal/privacidad.es.ts`, `version`; default en código del backend igual). Nuevo párrafo: «Si te
  registras como vendedor o patrocinador: nombre, celular, correo y negocio, para contactarte sobre mesas/patrocinio del Card
  Show; finalidad primaria de esa solicitud; los avisos de eventos siguen siendo secundaria con baja de un clic».
- **CSR-21** `noticePrivacyVersions` incluye 0.7 y 0.8 (consentimientos 0.7 siguen valiendo para avisos de correo); el
  casillero del formulario enlaza el aviso vigente; vendor/sponsor graban `privacyVersion=0.8…`.
- **CSR-22** Provisional hasta revisión legal del dueño (como 0.7). Menores: el formulario pide «Tengo 18 años o más» solo
  para `vendor`/`sponsor` (casilla; no se guarda edad). **Campo `adult`** (boolean) en `POST /card-show/notify`: obligatorio
  `true` para `vendor`/`sponsor` (falta o `false` ⇒ `400`); para `attendee` se acepta y se ignora (no `400`); nunca se persiste.

## 5. Decisiones de implementación (backend, ratificadas)
- **CSR-23** Tabla `CardShowSignupMail`: cola de confirmaciones con reintento, única por (contacto, tipo, correo). Es el
  mecanismo de CSR-9 (confirmación) y sustituye «cola existente» en ese punto.
- **CSR-24** El contacto `attendee` se crea al instante con `kind=attendee` (además del lead `notify_next`).
- **CSR-25** `GET /admin/card-show/contacts?kind=attendee|vendor|sponsor|none` (`none` = «Sin tipo»); `kind` (nullable) en
  lista y detalle; el CSV lleva columna `kind` con «Sin tipo» si es NULL.
  **Clase C-EQ-1 (§0-Q punto 4):** `kind` en `GET /admin/card-show/contacts` y `…/export.csv` = clase **L** (unión de literales
  `attendee|vendor|sponsor|none`; ⛔ no **E**: `none` no existe en `enum CardShowContactKind` y el dominio no se deriva de él; ⛔ no **R**: no es subconjunto del enum). Vacío ⇒ sin filtro; otro ⇒ `400 VALIDATION_ERROR` sin eco. Backend declara las 2 filas (`transcrita`, `valid:'vendor'`, `alterno:'none'`); el dominio vive junto al call-site.
- **CSR-26** El interruptor es el dial `cardShowJakomiCollab` del registro de diales de `/admin/settings`; la ruta buena es
  `PUT /admin/settings` (no existe `PUT /admin/card-show/settings`). Front: usar esa y quitar la otra. Default `true`.
- **CSR-27** CSP: `frame-src https://www.google.com` se queda **global** (`frontend/src/security/csp.ts:132`); queda
  sin efecto lo de «solo /card-show» de CSR-13. Riesgo aceptado: solo habilita incrustar Google, sin scripts nuevos.

## Preguntas abiertas
Ninguna.
