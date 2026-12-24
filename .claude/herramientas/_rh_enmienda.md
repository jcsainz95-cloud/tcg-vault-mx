# Propuesta (NO aplicada): enmienda a §REFERENCIA-HERMANA §4

Aplicar en `docs/API_CONTRACT_REFERENCIA_HERMANA.md` cuando termine `backend`. Los números de línea son los del anexo de 44 líneas. Tope del anexo: 66 líneas y 10,240 bytes. Sin recortes: las líneas 12, 23, 30, 33, 34 y 43 se quedan como están.

## Cambios en el anexo

### Líneas 18 a 20 (sustituir las tres por estas cuatro)

- **Reintento (manda sobre la línea 17):** `SET statement_timeout = 0;` antes del `DO`, `RESET` después; antes del bloque, `set_config('lock_timeout','5s',true)`. Cierre y borrado en `BEGIN … EXCEPTION WHEN deadlock_detected OR lock_not_available`; nada más se atrapa. Filas sin espera: `FOR UPDATE … NOWAIT` en casos y, antes del `DELETE`, en filas. Todo o nada cada segundo (`pg_sleep(1)`) hasta 75 s de `clock_timestamp()` (> 70 s, `price-write-lock.ts:14`).
- **Última pasada (si se agota):** `FOR UPDATE … SKIP LOCKED`, en bloque con los mismos dos errores; aplica **por carta entera**: toma, después enumera, y la carta con alguna candidata no tomada no se toca. El censo suma `finalPassCases` y `finalPassRows`.
- **No aborta.** Lo que quede: un `pricing.review.sibling_deferred` (`after {attempts, sqlstate}`; `attempts` = intentos todo o nada hechos) por caso y fila; `deferredCases`/`deferredRows` cuentan solo eso. Diferidos y censo, cada uno en su bloque (mismos errores): si no puede, termina sin ese rastro. Peor caso ≈77 s; ≈95 s con `AuditLog` bloqueado (por medir, `seguridad-lead`).
- **Límite (lo diferido):** caso con base de la hermana la retiene y «Aceptar» publica su cifra; fila sin borrar cuenta como normal (normal 106000, hermana 5300 ⇒ venta o compra sobre 5300). Con cotización de la normal: barrido (≤ 12 h; caducidad ≤ 3 días más) y `daily` (≤ 24 h; por medir, `qa`). Sin ella: **sin arreglo automático** ⇒ migración nueva sobre los ids diferidos (`arquitecto`). Pedidos cobrados no se corrigen.

### Línea 28 (sustituir)

**Publicación (texto para el dueño):** «Mientras publica, no resuelvas nada en “Precios por revisar” (mejor fuera de las 18:00, 23:00, 03:30 y 06:00 de México). Al terminar: “Configuración” → “Bitácora de auditoría” → filtra `pricing.sibling_reference.census` → “Ver detalle”. Si `deferredCases` y `deferredRows` son 0, quedó todo aplicado; corregidas: `closedCards`, `closedCases`, `deletedAcceptRows`. Si alguno no es 0, eso faltó (lo demás quedó corregido); si no aparece ninguna fila, no está comprobado. En ambos casos avísame y no aceptes casos hasta la corrección.» Sin rótulos: deuda §ROTULOS-BITACORA (`frontend`, 2027-01-31).

### Línea 35 (RH-13, sustituir)

- RH-13 Sin ciclo: rival retiene B; con el SQL ya en pausa (`wait_event` `PgSleep`), escribe A sin esperar (`lock_timeout` 500 ms) y confirma: sin error, 2/2 cerrados con asiento; 5/5 en batería y 30/30 una vez. Rojo: sin `NOWAIT`; sin `EXCEPTION`.

### Línea 36 (RH-14, sustituir)

- RH-14 Cartas A y B; rival retiene B todo el tiempo: 75 a 90 s sin error, A cerrado en la última pasada, B intacto con `_deferred`, censo `finalPassCases` 1 y `deferredCases` 1. Otro error (`check_violation`): falla sin dejar nada. Rojo: diferir A; abortar; atrapar `OTHERS`.

### Añadir tras RH-15

- RH-16 Otra tx retiene `AuditLog` (`LOCK … SHARE`): sin error en ≤ 105 s, nada escrito. Rojo: diferidos o censo sin bloque (`55P03`); `set_config` dentro del bloque (no termina).
- RH-17 Conexión única, `statement_timeout` 3 s por defecto y un caso retenido: difiere sin error; después, ambos límites como antes. Rojo: sin `SET` (`57014`); sin `RESET`; `set_config(…, false)`. Una vez por `migrate deploy` (rc 0).
- RH-18 Rival retiene y retoma candidatas (casos y filas) de k = 1, 3, 5, 10 cartas, con otras libres: ≤ 90 s 4/4; las libres aplicadas, ninguna carta a medias. Soltando a los 70 s: todo, `finalPassCases` 0. Rojo: diferir lo libre; carta a medias; `FOR UPDATE` que espera; corte < 70 s.

### Línea 41 (gate de `seguridad-lead`)

Cambiar «RH-11…14 con mutaciones» por «RH-11…14 y 16…18 con mutaciones (la suite parte el archivo en sus 3 sentencias)».

## Línea para `docs/DECISIONES.md` (viñeta al final de §REFERENCIA-HERMANA)

- **2026-12-24 · enmienda de concurrencia de la migración** (medido en §BAJA-ACEPTADA, `2e184100`, dicho por `seguridad-lead`): `statement_timeout = 0` antes del `DO` y `RESET` después; filas con `NOWAIT` y corte a 75 s (esperando 5 s por fila, 12 intentos llegaban a ≈311 s con 5 filas, sobre los 300 s de arranque); última pasada `SKIP LOCKED` por carta, para que una fila ocupada no difiera toda la limpieza; diferidos y censo en bloques propios. Por carta y no por fila: un caso vivo puede estar reteniendo una base sana mientras la fila contaminada de la misma carta sigue ocupada (por lectura, no medido). Sin censo = no comprobado. Descartado: bajar intentos y job de reparación. Límite: lo diferido puede venderse con la cifra de la hermana; se corrige con migración nueva sobre los ids diferidos.
