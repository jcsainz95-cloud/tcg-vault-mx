# Encargo: `arquitecto`, §FRENO-RETENCION — el correo no cabe con muchas cartas, y ratificar lo que dejó el `backend`

Copia: `/home/user/tcg-vault-mx/.claude/worktrees/freno-retencion` (rama `claude/freno-retencion`, cabeza `74b9597d`). ⛔ No escribas en la copia principal. Nadie más trabaja ahora en esa copia. Tocas solo `docs/API_CONTRACT_FRENO_RETENCION.md` y `docs/DECISIONES.md`.
Lee: el anexo ENTERO (64 líneas; los textos del bloque C están en 24-29, los criterios FR-14 a FR-17 más abajo). En `docs/DECISIONES.md` SOLO con `Grep` (≈470 KB): busca «FRENO-RETENCION». `PROJECT.md` no se toca (está a 17 bytes de su tope).
Código ya construido (commits `5a5d476a`, `99e21b82`, `21dd6197`, `74b9597d`; leídos enteros por el orquestador): `backend/src/modules/spend-alerts/spend-digest-sections.ts` (≈:224-450: `brakeRows`, `brakeFailures`, `runMoves`, `stuckBlock`), `backend/src/modules/pricing/pricing.service.ts` (`marketMovesSince`, ≈:1178-1214), `backend/src/modules/pricing/price-review.service.ts` (≈:84-270), pruebas `backend/test/integration/freno-retencion-avisos.e2e-spec.ts`. Muestra del correo: `/tmp/claude-0/s/336600705582/scratchpad/freno-muestras/correo-freno-es.txt` (y `-en.txt`).

## 1. El problema que hay que decidir (medido por el `backend`; el orquestador no lo repitió)
El anexo manda nombrar TODAS las cartas, sin tope, en `unheld` y en `run`. Tamaño del correo con 7 `unheld` más una tanda `run` de N cartas (HTML / texto): N=15 ⇒ 23.7 / 3.3 KB; N=300 ⇒ 165 / 30 KB; N=3000 ⇒ 1,511 / 288 KB. Gmail recorta un correo cerca de los 102 KB y esconde el resto tras «Ver todo el mensaje»; caben unas 180 cartas en total (estimado por él). Una tanda `run` nace cuando falla la lectura común de un barrido: puede traer cientos o miles de variantes (hay prueba con 1,200). El bloque C va al final del correo: lo recortado se llevaría el final de la lista y las ligas «Ver precios por revisar» y «Abrir Inventario».
Decide TÚ qué recibe el dueño cuando las cartas no caben, con su porqué y con criterio y «rojo». Hechos que te sirven: hoy NINGUNA pantalla lista las variantes `run` (no son casos); están en la bitácora como filas `pricing.brake_failed` (NO COMPROBADO si la pantalla «Bitácora de auditoría» las deja filtrar y leer sus `keys`); la lista `run` ya sale ordenada de mayor a menor cambio. Lo que no puede pasar: que el correo le diga al dueño «mira la lista» y la lista no esté, ni que un aviso de dinero quede escondido sin decirlo.

## 2. POR RATIFICAR (di sí o no a cada uno; si es no, qué cambia)
a. Ventana por la hora de ESCRITURA de la fila (`createdAt`), no por `at`: una fila que entra tarde sale en la ventana en que entró (decisión del orquestador en el encargo, para no perder la que se escribe tarde).
b. La ventana es semiabierta: una fila de las 08:00 en punto o de las 08:05 sale en el resumen del día siguiente, aunque el job de las 08:00 se atrase.
c. `at` = el momento en que se agotan los intentos (no el primero).
d. «Mercado anterior» de un renglón `run` = la última fila de la MISMA fuente y producto capturada antes del día (UTC) del fallo, buscada solo en los 14 días previos; y «vigente» = la mejor fila admitida entre las capturadas o confirmadas en ese mismo tramo. No es el número del árbitro que usan los renglones `unheld` y el bloque A, aunque el correo los pinta igual («mercado X → Y»).
e. Sin mercado: el renglón dice `mercado → —`.
f. Casos caídos al armar: el bloque C queda sin leer y sus filas vuelven con «(del día …)» cuando se lee, hasta 7 días. `unheld` sin base nunca se da por cubierta.
g. `PricingService` se toma por `ModuleRef` para evitar un ciclo de módulos.

## 3. Un límite leído en código y no probado (di si entra o va a fila propia)
`POST /admin/jobs/spend-digest` sin `day`, lanzado a mano antes de las 08:00 MX, cierra el día antes de que cierre su ventana de filas del freno: las que caigan después no salen en ningún resumen (`backend/src/modules/spend-alerts/spend-digest.service.ts` ≈:121).

## Reglas
- Topes del anexo (los fija el orquestador): 70 líneas y 12,600 bytes. Hoy 64 / 11,878. No quites reglas vigentes para hacer hueco; si no cabe, dilo. Cuida no pegar dos líneas en una ni perder frases al acortar (ya pasó).
- Los textos de pantalla o de correo que decidas van LITERALES es/en en un documento tuyo. Solo nombres de pantalla que existan: «Ver precios por revisar», «Abrir Inventario», «Inventario (editar)», «Master Set», «Precios», «Bitácora de auditoría».
- No hay palabras del dueño sobre el tamaño ni el recorte del correo de las 08:00: no cites ninguna. Lo que él ya decidió vive en `/home/user/tcg-vault-mx/HECHOS.md` (solo `Grep`).
- No copies nombres ni correos de nadie.

## Informe (≤ 12 líneas)
1: qué decidiste y por qué (y qué descartaste); 2a-2g: sí o no; 3: entra o fila propia; archivos y líneas tocados; qué le toca a `backend` (o «nada»); preguntas para el dueño con su respuesta por defecto (solo si cambian qué recibe él); NO COMPROBADO.
