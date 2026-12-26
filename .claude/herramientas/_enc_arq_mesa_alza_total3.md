# Encargo: `arquitecto`, §MESA-ALZA-TOTAL — tercera pasada, MÍNIMA: dos textos que ve el vendedor

Rol `arquitecto` (sin Bash). Copia `/home/user/tcg-vault-mx/.claude/worktrees/mesa-alza-total`, rama `claude/mesa-alza-total`, cabeza `1e1c36a6`. ⛔ No escribas en `/home/user/tcg-vault-mx` (copia principal).
Escribes SOLO `docs/API_CONTRACT_MESA_ALZA_TOTAL.md` (106 líneas, 16,383 B; **tope DURO 16,384 B**: lo que añadas se paga recortando palabras, nunca reglas, criterios, preguntas ni límites) y, si cambia una decisión, su entrada `§MESA-ALZA-TOTAL` de `docs/DECISIONES.md` (Grep + Edit; nunca entero). Lee el contrato ENTERO antes de tocarlo. No reabras E1, E2 ni E3 y no añadas alcance.

## Ya comprobado por el orquestador (no lo repitas)
Nombres y líneas del servidor (`assertRaise`, `raisedGrossCents`, `assertApprovedPriceWithinCap` con `amlCap` = tope por solicitud, `retryPersonaMails` en `buylist-sweep.service.ts:762`, regla 6 del barrido, `ine-retention.service.ts`, `pendings.service.ts:110-121`), `KycSection.tsx:121`, `error-audience.ts:70`, las dos frases de `es.json:11930` y `en.json:11930` (una vez cada una) y que nada más en el servidor bloquea por `SellRequest.ineRequired`.

## Dos casos LEÍDOS en el código que el contrato no resuelve. Decide tú cómo (o di por qué se quedan y qué se le dice al dueño)
**E5 — La campana es UNA para dos situaciones.** `pendings.service.ts` emite el mismo código `identity_action_required` por (a) INE `rejected` (`:101`, sin mirar si hay venta viva) y (b) la solicitud viva que la pide (`:110-121`). El contrato cambia su único `body` (`es.json:97`, hoy «Vuelve a subir tu INE desde tu cuenta. Ahí te decimos qué pasó con la anterior.») por «Sube tu INE desde tu cuenta para que podamos continuar con tu venta.». Para (a) eso puede no ser verdad (rechazada y sin venta en curso) y se pierde la frase que hoy le dice dónde leer el motivo.

**E6 — `verified` sin archivo.** La retención borra las llaves de CUALQUIER perfil sin solicitudes abiertas pasado el plazo (`ine-retention.service.ts:51-52` no filtra por estado; `:85-88` no toca el estado). Un vendedor `verified` que vuelve, vende bajo el umbral y recibe un alza: regla 4 ⇒ `422` `missing` ⇒ le llega «Necesitamos tu identificación… Súbela desde tu cuenta, en «Verificación de identidad»». Ahí lee (`es.json:200-205`; `KycSection.tsx:111-113` y `:212-222`): «IDENTIDAD VERIFICADA», «INE verificada», «No volveremos a pedirte la INE.», y el único camino es «Actualizar mi identificación» con la nota «Úsalo solo si tu INE venció o cambió. Volverá a revisión.». Puede subirla, pero la pantalla le dice lo contrario que el correo. El criterio 14 solo cubre `pending` sin archivo.

## Límites
- HECHOS:408 (dueño, 2026-11-29: «Lo de la INE ya funciono no le movamos mas») sigue vigente: lo mínimo, solo qué se MUESTRA, sin tocar la subida ni el servidor de identidad.
- Sin códigos nuevos de campana si un texto cierto en los dos casos basta.
- Cada cambio con su criterio y su rojo (o ampliando el 12, 13 o 14), y es/en.
- Si algo de esto necesita permiso del dueño, va como pregunta con su defecto (hoy hay 5).

## Informe (≤ 6 líneas)
Qué decidiste en E5 y en E6 y por qué; qué recortaste para caber; bytes finales (cuenta con Grep); lo NO comprobado.
