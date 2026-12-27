# Encargo: `arquitecto` — tres remates cortos de §CARDSHOW-BOLETOS (clasificación de «Asistentes», remisión del conector y un nombre de pantalla)

Rol `arquitecto` (sin Bash). Copia `/home/user/tcg-vault-mx/.claude/worktrees/cardshow-boletos` (rama `claude/cardshow-boletos`, cabeza `c78da003` o posterior). ⛔ No escribas en la copia principal `/home/user/tcg-vault-mx`. Solo tus documentos de esa copia. No commiteas: lo hago yo tras medir. En la copia trabajan a la vez un `backend` y un `frontend`: sus archivos no son tuyos.

## 1. Clasificación C-EQ-1 de «Asistentes» (la revisión automática de `88f458a6` está ROJA por esto)
La prueba `backend/test/integration/enum-query-axes.e2e-spec.ts` (caso «ningún `@Query` fuera de las CINCO listas (si sale uno: su clase la decide el ARQUITECTO)», hacia la línea 2255) marca las dos rutas nuevas de E3:
- `GET /admin/card-show/events/:id/attendees`
- `GET /admin/card-show/events/:id/attendees/export.csv`

Hoy reciben la consulta entera con `@Query()` sin nombre (`backend/src/modules/card-show/eventos/card-show-eventos.controller.ts:147` a `160`). El techo de la lista de consultas sin nombre solo baja, así que `backend` las pasará a parámetros con nombre; lo que falta es TU clasificación de cada eje.
Parámetros (anexo de boletos, línea 152): `kind`, `dayId`, `tier`, `origin`, `arrived`, `q`, `page`; en la descarga además `purpose` y `purposeNote`. Lo que el código hace hoy con cada uno: `backend/src/modules/card-show/eventos/card-show-sales.service.ts` (`parseFilters`, `parsePage`, `exportAttendees`).
Necesito la tabla de clasificación, como la que escribiste para contactos en `docs/API_CONTRACT_CARDSHOW_EVENTOS_CRITERIOS.md:275` a `286`: clase de cada eje, dominio, qué pasa con vacío y con un valor fuera de dominio, y si hay eco del valor. Ponla donde corresponda; el anexo de boletos NO tiene sitio (167 de 168 líneas y 35,325 de 35,400 B). Si lo que el código hace hoy con algún eje contradice lo que decidas, dilo con `fichero:línea` (lo arregla `backend`).

## 2. Remisión del conector
`docs/API_CONTRACT_LECTURA.md` §2 no remite todavía a la entrada nueva de `finanzas` que escribiste en `docs/API_CONTRACT_CARDSHOW_E4_FINANZAS.md` §4. Añade la remisión (el archivo mide 91 líneas / 14,641 B).

## 3. Un nombre de pantalla exacto
`docs/API_CONTRACT_CARDSHOW_E4_FINANZAS.md` línea 54 dice «Ver estado de resultados». En la tienda ese pliegue se llama «Ver estado de resultados completo» (clave `admin.reports.kit.foldStatement` de `frontend/messages/es.json`) y existe otro, «Ver estado de resultados por línea» (`admin.reports.kit.seeLineTable`). Deja escrito cuál es, con su clave, SIN añadir líneas: ese anexo mide 69 líneas y su tope es 70 líneas / 12,000 B.

## Límites
- `docs/DECISIONES.md`: 1351 líneas (tope 1500). `docs/API_CONTRACT.md` y `PROJECT.md` están al tope: no los toques.
- ⚠ No insertes ni borres renglones del anexo de boletos (hay un `backend` vivo que cita §11 por número de línea).
- Archivos de más de 120 líneas: solo `Grep` y `Read` por tramos. Nunca abras enteros `frontend/messages/es.json` ni `en.json`.

## Informe (≤ 8 líneas)
Dónde quedó cada cosa (archivo y renglón), la clase de cada eje en una línea, y cualquier contradicción con el código (`fichero:línea`).
