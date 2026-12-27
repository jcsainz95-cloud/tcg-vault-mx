# Encargo: `arquitecto`, §PROVEEDORES-ANCLA (turno 11) — ratificar lo que la pantalla decidió sola

Eres un agente nuevo. Rol `arquitecto`: decides contrato y reglas; no construyes. No tienes Bash: yo mido y commiteo.

## Dónde
Copia `/home/user/tcg-vault-mx/.claude/worktrees/proveedores-ancla`, rama `claude/proveedores-ancla`, cabeza `a50cb2639fc5a078a3157e275905c332ff8a1182`. ⛔ No escribas en la copia principal `/home/user/tcg-vault-mx`.
Tus rutas aquí: `docs/API_CONTRACT_PROVEEDORES_ANCLA.md` (hoy 80 líneas, 12,009 B; tope de esta ronda: 84 líneas y 12,800 B) y UNA línea en `docs/DECISIONES.md` (≈450 KB: solo `Grep` + `Edit`, nunca lo abras entero; añade la línea al final de la entrada del lote, sin pegarla a otra).

## Qué pasó
El `frontend` terminó la pantalla de «Proveedores» (criterio 13). Medido por mí: los 46 textos del §4 (23 claves, es y en) son iguales al anexo, carácter por carácter. Dejó tres puntos POR RATIFICAR y un hallazgo. Para cada uno: RATIFICA tal cual o CORRIGE (di exactamente qué debe verse y con qué texto, es y en), y deja la regla escrita en el anexo en UNA línea donde corresponda, sin reescribir secciones.

(a) **Solicitud por porcentaje sin precio comprobado (`unchecked`).** El §4 no decía qué etiqueta lleva la fila. Hoy (`frontend/src/app/[locale]/(admin)/admin/proveedores/RequestsTab.tsx:253-268`): como el servidor manda `unitCents:null`, NO pinta «Pagamos {price} c/u», y la línea gris dice «70 % del precio comprobado · sin precio comprobado».

(b) **Sugerida ya publicada.** `SuggestionsTab.tsx:257-262` pinta ahora «referencia al publicar MX$…» (clave `suggest.list.atPublish`, con lo guardado en `marketCents`) en TODA sugerida `published`, también con «Precios con evidencia» en «Apagada» o «Vigilando», donde antes una publicada no enseñaba ningún precio. La pantalla no recibe el modo (en publicadas `priceBasis` llega `null`). ¿Es lo que quieres?

(c) **Publicar a mano una `unverified`.** El servidor responde 409 `QUARANTINED {skipReason:'unverified'}` y la pantalla enseña el texto genérico que ya existía (`admin.suppliers.suggest.errors.QUARANTINED`): «Esta sugerida está en cuarentena (sin precio válido o salto de precio); no se puede publicar hoy.» El §4 no trae texto propio; la fila sí dice «Sin precio comprobado; se revisa solo mañana».

(d) **Hallazgo por lectura, ANTERIOR al lote, en la misma línea que el lote tocó** (`RequestsTab.tsx:254-257`): una solicitud por porcentaje de una carta que hoy no tiene precio de mercado (`priceBasis:'market'`, `unitCents:null`, `marketCents:null`) se lee «Pagamos MX$0.00 c/u» y debajo «70 % del mercado · sin precio de mercado». La tienda no la ve. Decide si se corrige dentro de este lote o en uno aparte, y qué debe verse; si entra, escribe su criterio con su rojo.

## Lee para decidir
El anexo entero (80 líneas); `RequestsTab.tsx:228-275`; `SuggestionsTab.tsx:250-270`; y en `backend/src/modules/supply/supply-views.ts` de dónde sale `unitCents` nulo.

## No cambia
Nada del servidor (ya está verificado y sus pruebas en verde). Si alguna corrección tuya exigiera tocar el servidor, PARA y dímelo antes de escribir.

## Informe (≤ 8 líneas)
Por punto: RATIFICADO o CORREGIDO y qué cambia en pantalla; qué líneas del anexo tocaste; si hace falta un `frontend` y para qué exactamente; si algo necesita palabra del dueño, la pregunta con su valor por defecto.
