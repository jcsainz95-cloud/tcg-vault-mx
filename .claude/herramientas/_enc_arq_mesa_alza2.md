# Encargo: `arquitecto`, §MESA-ALZA — enmienda corta del diseño antes de construir (módulo `buylist`: DINERO)

Rol `arquitecto` (sin Bash: yo mido y commiteo). Escribes SOLO `docs/API_CONTRACT_MESA_ALZA.md` (87 líneas: léelo ENTERO lo primero) y, si decides algo que lo merezca, UNA viñeta más en su entrada del final de `docs/DECISIONES.md` (Grep `§MESA-ALZA`; Edit ahí; no lo abras entero). Nada más: ni código, ni `docs/STATUS.md`, ni otros contratos, ni `PROJECT.md`.

## Dónde
Copia `/home/user/tcg-vault-mx/.claude/worktrees/mesa-alza`, rama `claude/mesa-alza`. Rutas ABSOLUTAS de esa copia; no escribas en ninguna otra. `BS` = `backend/src/modules/buylist/buylist.service.ts` (más de 11,000 líneas: solo Grep y Read con offset/limit). Las líneas son de `283eed78` (el código no cambió desde entonces).

## Qué pasa
El diseño inicial lo hizo hoy otro arquitecto. Lo verifiqué contra el código y está bien anclado. Quedan cuatro cosas: tres precisiones y una DECISIÓN de dinero que él dejó abierta porque se quedó sin margen.

1. **Regla 6 (confirmación).** Dice: «un alza por `approve` cuyo monto no viene tecleado en el cuerpo (`approvedPriceCents` ausente) exige `expectedApprovedCents === A`». Dentro del ciclo de oferta (`inOfferCycle`, `BS:9166`) el monto del cuerpo NO gobierna lo que se guarda (`BS:9395-9402`: dentro del ciclo sale de lo ofertado o de la versión recibida; fuera, de lo tecleado). Tal como está escrita, mandar cualquier `approvedPriceCents` dentro del ciclo saltaría la confirmación. Precísala para que la excepción valga solo cuando lo que se guarda ES lo tecleado.
2. **Criterio 9.** «en dos llamadas que caben solas, la segunda ⇒ `403`» no dice qué llamadas son (¿dos `receive`? ¿un `receive` y luego un `approve`?). Escríbelo sin ambigüedad y con cifras.
3. **Supuesto S6.** Dice «(`devops`, solo lectura)». Nadie tiene lectura de la base de datos de la tienda real, tampoco `devops`: desde aquí no se puede medir. Déjalo como NO MEDIBLE y di qué se le dice al dueño en la publicación (por ejemplo: si no tiene cuentas de operador, la parte del tope no le cambia nada hoy).
4. **DECISIÓN: el alza frente a los otros dos topes.** Leído por mí (nadie lo ha ejecutado): al cotizar (`BS:2925-2990`) y al emitir la oferta (`BS:5500-5546`) se comprueban, sobre el TOTAL de la solicitud, el tope por solicitud (`BUYLIST_CAP_PER_REQUEST_CENTS` o el override del vendedor; `BUYLIST_LIMIT_EXCEEDED` con `scope:'per_request'`) y el umbral de INE (`INE_THRESHOLD_CENTS`; `INE_REQUIRED`). Al aprobar solo se mira ese tope por LÍNEA (`BS:9374-9376` y `:9417`), y al pagar solo el tope MENSUAL (`BS:11994`, `:12075-12077`). O sea: un vendedor declara versiones baratas, manda las caras y, con las alzas, el total puede pasar del tope por solicitud o cruzar el umbral de INE sin INE, y se paga. El diseño inicial lo dejó en «Queda abierto, fuera». Decide, con razones, UNA de dos:
   - **(a) entra en este lote** como regla: qué se compara (¿el mismo bruto de la regla 2?), para qué rol, qué responde el servidor, qué ve quien atiende, y cómo se destraba con lo que YA existe (override del vendedor, pedir y verificar la INE; la verificación de INE es solo del súper-admin), sin estados ni columnas nuevas; con sus criterios y su «Rojo».
   - **(b) queda fuera:** escribe en «Fuera» por qué no cabe aquí y qué haría falta, y deja en «Supuestos» una medición para `backend` ANTES de construir: reproducir los dos cruces y decir qué pasa al aprobar y al pagar (solo informar, no parar).
   Lee lo que necesites de esos tramos y de cómo se pide hoy la INE dentro del ciclo (Grep `INE_REQUIRED`, `ineThreshold`, `kycOptsOf` en `backend/src/modules/buylist/`). Ten presente la forma de trabajo del dueño: «lotes chicos, una cosa por publicación».

## Cuidados
- No renumeres reglas ni criterios: lo nuevo va al final (regla 10…, criterio 15…). No borres encabezados. Documento corto: frases de regla.
- No cambies lo ya decidido en las reglas 1 a 9 salvo que el punto 4 lo obligue; si lo obliga, dilo.
- Texto de pantalla nuevo: en es y en, exacto. Los existentes, citados de `frontend/messages/es.json` con su línea (Grep; no lo abras entero).
- Lo que no puedas comprobar leyendo va a «Supuestos» con quién lo mide. Si ves otro caso de dinero que el diseño deja pasar, escríbelo; no lo tapes.
- ⛔ Read completo de archivos de más de 120 líneas.

## Informe (≤ 8 líneas)
Qué cambiaste en la regla 6, el criterio 9 y S6 (una línea cada uno); en el punto 4, (a) o (b), por qué, y qué añadiste; si toca `schema.prisma` (se espera que no); preguntas nuevas al dueño con su defecto; lo NO MEDIDO.
