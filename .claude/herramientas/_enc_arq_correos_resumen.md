# Encargo: `arquitecto`, §CORREOS-RESUMEN — los correos internos del dueño, juntos en el resumen de las 8:00 AM

Rol `arquitecto` (sin Bash). Copia `/home/user/tcg-vault-mx/.claude/worktrees/correos-resumen`, rama `claude/correos-resumen`, cabeza `279efabb` (= lo publicado hoy). ⛔ No escribas en `/home/user/tcg-vault-mx` (copia principal). Cero lecturas completas de archivos de más de 120 líneas (Grep + Read con `offset`/`limit`).

## De dónde sale
- Dueño, 2026-12-26 23:08 UTC, a su otro chat (palabras suyas, copiadas por el servidor): «Sí, pídeselo», contestando a «¿Se lo pido así a desarrollo, sin mover lo que ya tiene en fila?».
- Lo que ese chat le propuso y él aprobó (texto del chat, NO palabras del dueño): «No hace falta otro inbox. Sugiero juntarlo todo en el resumen que ya te llega a las 8 AM: — Precios liberados: cuántos fueron y los 5 cambios más grandes. — Vendedores del Card Show: la lista del día, en lugar de un correo por cada uno (fueron 13). — Cambios de precio y precios sin asentarse: un renglón, solo cuando haya. Te quedaría un correo al día, más el semanal de los lunes.»
- Nota de ese chat: el semanal de los lunes queda igual; los correos a clientes y a vendedores NO cambian. Cifras suyas, no medidas por nosotros: 95 correos al dueño en 7 días; 74 «Precio retenido liberado», uno por carta (48 en unos tres minutos la noche del 21); 13 «Nuevo VENDEDOR en Avísame del Card Show».
- Antecedente (HECHOS:590, 2026-12-21, literal): «Los correos quería  revisarlos que vi muchos más bien no tendrán un inbox tipo ?».

## Alcance (HECHOS:537: lotes chicos, una cosa por publicación)
SOLO correos INTERNOS que hoy le llegan al dueño. Publicación propia, turno 12. Nada de bandeja nueva, panel nuevo ni correos a clientes o vendedores.

## Hechos leídos por el orquestador en lo publicado (compruébalos, no los repitas)
- «Precio retenido liberado»: `backend/src/modules/pricing/price-review.service.ts:325`; «Precio retenido sin asentarse»: `:248`; los dos por `noticeOwner` (`:351-372`): un correo por carta a cada cuenta de dueño, con llave de idempotencia. El segundo lleva `caseId`.
- «Precios: mañana cambian N precios» = `previewSubject` (`pricing/price-evidence-text.ts:12-14`); lo manda `sendPreview` (`pricing/price-evidence.service.ts:870-888`) solo si no existe la marca `pricing.evidence_preview` (`:805`): UNA vez en la vida. Termina: «Si no estás de acuerdo, apaga esta revisión en Ajustes de precios antes de mañana.» El correo diario de cortes, ya agregado, es «Precios corregidos: N» (`cutSubject`; solo con el modo en «Activa»).
- Vendedores: `card-show/eventos/card-show-signup.service.ts:215` → `card-show/card-show-mail.service.ts:277-288` (`sendSignupInternal`): PARA el buzón interno de `internalTo()` (variable de entorno o `DEFAULT_INTERNAL_TO`), CON COPIA fija `INTERNAL_NOTICE_CC` (`card-show/card-show.constants.ts:52`: otra dirección de la tienda). Lleva datos personales del vendedor. Regla vigente ahí: ningún buzón `@jakomi.mx` recibe esto.
- Resumen diario: job `spend-digest`, cron `0 8 * * *` con zona `America/Mexico_City` (`spend-alerts/spend-digest.service.ts`, 153 líneas: `run`, `opsLine`, `salesLine`; reenvío manual solo de un día `failed`), asunto «Resumen de gasto del {día}» (`spend-alerts/spend-alert.mail.ts:295`); día de México en `spend-alerts/mx-day.ts`. Va a las cuentas de dueño (`spend-alerts/owner.ts`). Su contrato vive en `docs/API_CONTRACT.md` §19.29 (ese archivo está en su tope: NO lo toques).
- `pricing` es módulo de dinero: este lote pasará por `qa` y `seguridad-lead`.

## Dos inconvenientes ya dichos al otro chat, con propuesta por defecto (NO decididos por el dueño; puedes proponer otra cosa si la justificas)
a. «Mañana cambian N precios» es de una sola vez y con plazo: fuera del resumen, se queda como correo suelto.
b. La otra dirección que hoy recibe copia del aviso de vendedores lo sigue recibiendo como hoy; el dueño recibe la lista en su resumen.

## Decide tú (no te dicto la solución)
1. Lista CERRADA: qué correos sueltos dejan de mandarse, cuáles siguen y cuáles ni se tocan. ¿«Precios corregidos: N» entra como renglón o se queda? Justifícalo con lo que el dueño aprobó («un correo al día, más el semanal»).
2. De dónde saca el resumen cada bloque (fuente de verdad ya existente; sin migración si se puede: si hace falta una, dilo y justifícala) y qué día cubre cada uno. Nada se pierde ni se repite si el resumen de un día falla, se reenvía o el servidor reinicia.
3. Qué pasa los días sin gasto pero con precios liberados o vendedores nuevos; y con 0 de todo.
4. Qué ve el dueño: texto EXACTO de cada bloque en español (y en inglés si el resumen lo tiene), orden de «los 5 cambios más grandes», qué dato mínimo de cada vendedor aparece (es dato personal: el mínimo útil) y a dónde va para ver el resto.
5. Cómo deja el dueño de recibir un correo por vendedor SIN que nadie cambie variables en producción, o qué paso exacto le tocaría a él. La regla `@jakomi.mx` no se afloja.
6. Lo urgente no se entierra: di qué avisos piden actuar el mismo día y por qué esos NO esperan a las 8:00.
7. Criterios con su rojo y la lista CERRADA de `expect` de pruebas existentes que pueden cambiar. Mínimo: 74 liberaciones en un día ⇒ 1 correo, no 74; los 5 mayores son los 5 mayores; reenvío del mismo día no duplica; sin datos personales de más; clientes y vendedores reciben lo mismo que hoy; el semanal intacto.
8. Reversa, «Fuera» y preguntas al dueño con su defecto (máximo 3; las dos de arriba cuentan).

## Dónde escribes
Anexo nuevo `docs/API_CONTRACT_CORREOS_RESUMEN.md` (90 líneas o menos, 12 KB o menos) y su entrada `§CORREOS-RESUMEN` en `docs/DECISIONES.md` (Grep + Edit; nunca entero). Nada más. `PROJECT.md` está en 12,273 de 12,288 B: si crees que una regla de negocio debe ir ahí, dímelo en vez de editarlo. No escribas direcciones de correo de personas en los documentos (el repo es público): cita la constante.

## Informe (≤ 10 líneas)
Qué decidiste en 1 a 6 y por qué; archivos y líneas; si hay migración; qué roles construyen (¿solo `backend`?); lo NO comprobado; preguntas al dueño con su defecto.
