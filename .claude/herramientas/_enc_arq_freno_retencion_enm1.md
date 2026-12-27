# Enmienda 1 al diseño §FRENO-RETENCION (lote 12-bis) — dos hechos del código que tu anexo no trata

Mismo agente, misma copia `/home/user/tcg-vault-mx/.claude/worktrees/freno-retencion` (tu trabajo sigue SIN commit: lo commiteo yo cuando cierres esto). Mismas rutas y topes: anexo `docs/API_CONTRACT_FRENO_RETENCION.md` ≤ 60 líneas y 9,000 B (hoy 57 y 7,048); `docs/DECISIONES.md` solo si cambia una decisión (dentro de tu entrada); contrato de correos sin más cambios. Medido por mí: topes y `check-doc-size` en verde; nombres y líneas que citas, comprobados (`runPriceCandado` `:1305`, `recordWritten` `:253`, `stuckBlock` `:214`, `arbiterDetailForKeys`, `vigenteReviewCases`, `recordHeld`, «Abrir Inventario» `:166`, «Y N más.» `:206`).

No te doy la solución; decide tú y escríbelo donde toque.

## 1. `recordWritten` también corre dentro de una acción del panel
R3 mete 2 rondas con esperas de 5 s y 30 s en el método que usan `runPriceCandado` y `recordWritten`. Pero `recordWritten` no solo lo llama un trabajo de fondo:
- `backend/src/modules/catalog/card-link-confirm.service.ts:239-242` lo espera (`await this.gate.recordWritten(…)`) ANTES de responder, y ese servicio lo usa `catalog/admin-catalog.controller.ts:111`: es la petición del dueño al confirmar el enlace de una carta desde el panel.
- También `catalog/card-product-resolver.service.ts:483` y `pricing/stamped-ingest.service.ts:201` (no medí si esos dos corren en petición o en trabajo de fondo).
Con la base rechazando escrituras, esa petición del panel quedaría esperando 35 s o más antes de contestar, con el precio YA escrito (`auto-link-price-gate.service.ts:270`: «los precios YA se escribieron»); si el navegador o el proxy cortan antes, el dueño ve un error de algo que sí se guardó, y otro toque cae en `RATE_LIMITED` o en `alreadyConfirmed`. Di qué rige en cada llamador, qué ve el dueño en ese caso y cómo se prueba (con su rojo).

## 2. FR-4 con un salto NUEVO y dos corridas a la vez
`recordArbiterDecision` deduplica con un `findFirst` y no hay índice único (`price-review.service.ts:119-120`, «doctrina de la casa»). Con caso previo, el cierre condicionado deja pasar a una sola corrida. SIN caso previo (salto nuevo) no hay nada que condicione: dos corridas a la vez, o una ronda de reintento que coincide con otra corrida, pueden dar de alta dos casos vigentes de la misma variante. FR-4 dice «máximo 1 vigente por variante» en «dos barridos a la vez». Di si FR-4 cubre el salto nuevo. Si lo cubre, qué lo garantiza sin migración; si no, que el criterio lo diga con todas sus letras y que el Paso 0 mida qué pasa hoy (para saber si es anterior al lote).

## 3. De paso (solo si coincides)
En el renglón `unheld`: «No se pudo retener {M} precios…» junto a un plural; revisa la concordancia en español y que el par en inglés siga parejo.

## Informe (≤ 6 líneas)
Qué decidiste en 1 y 2, qué renglones del anexo cambiaron, y si cambió algún criterio o el Paso 0. No midas líneas ni bytes.
