# Encargo: compuerta de CALIDAD de §REFERENCIA-HERMANA

URGENTE, DINERO, módulo `pricing`. Eres un agente nuevo: no conoces el lote. `seguridad-lead` mide a la vez, por su cuenta (migración contra el servidor viejo, mutaciones, ataques): no lo repitas.

Lee primero ENTERO `/tmp/claude-0/s/336600705582/scratchpad/_reglas_compuertas.md` (reglas duras). Tu carpeta: `/tmp/claude-0/s/336600705582/scratchpad/qa-rh`; datos de Postgres: `/var/tmp/qa-rh-pg`; puertos SOLO 60500-60999.

## Dónde
Copia compartida `/home/user/tcg-vault-mx/.claude/worktrees/referencia-hermana`, rama `claude/referencia-hermana`; la CABEZA a medir te la doy en el mensaje de arranque. Lee ENTEROS: el anexo `docs/API_CONTRACT_REFERENCIA_HERMANA.md` (≈44 líneas) y, de `docs/STATUS.md`, solo la sección `## Backend`. Lo publicado hoy es `production` = `5ce4cba6`.

## El problema (L6-S1)
La cotización de una versión «hermana» de una carta (sellada, promo, exclusiva de mazo, variante) se usaba como referencia de la carta NORMAL. Dicho por `backend`: en pruebas una normal de MX$1,483 pasaba a MX$28,721 o a MX$109. El lote: una regla única de qué filas cuentan para la normal; un freno propio para la hermana; una corrección de datos al publicar que cierra los casos de «Precios por revisar» contaminados y borra la fila aceptada con cifra de hermana; y un recuento que el dueño lee en su bitácora.

## Qué mides (UNA pila tuya: Postgres, Redis, API y tienda COMPILADA sin simulados; español; 390 y 1280 px), con k/N
1. RH-1 a RH-15 del anexo (suites `sibling-reference*`): k/N. RH-1, RH-3 y RH-6 además por HTTP ANTES y DESPUÉS de migrar. El «antes» de lo publicado (`5ce4cba6`) mídelo con una segunda instancia SOLO del backend si te hace falta; no compiles dos tiendas.
2. EL CASO DEL DUEÑO, de punta a punta y por pantalla: una carta normal con una hermana cotizada ×20 y otra ÷20. La ficha de la tienda, el carrito y el cobro muestran el precio de la normal; la cotización de compra de la normal no toma la hermana; «Precios por revisar» no abre caso por culpa de la hermana. Con las cifras del ejemplo en pesos.
3. LA CORRECCIÓN AL PUBLICAR, vista por el dueño: siembra datos contaminados (casos abiertos y «conservados» con cifra de hermana, y una fila «aceptada» con cifra de hermana), captura «Precios por revisar» ANTES, corre `prisma migrate deploy` de verdad, captura DESPUÉS: los contaminados desaparecen y los legítimos quedan. El precio publicado de la carta: ¿sana solo?, ¿cuándo?, y con «Catálogo y precios» → «Actualizar precios ahora» ¿cuánto tarda y qué ve el dueño mientras?
4. LA CONSECUENCIA VISIBLE: una pieza normal en venta cuyo único precio venía de la hermana queda sin precio. ¿Qué ve el cliente en la tienda (texto literal; ¿sigue en el catálogo?) y qué ve el dueño en su inventario? ¿Cómo la encuentra el dueño para ponerle precio a mano?
5. RH-15 EN PANTALLA, con la cuenta del dueño (súper-admin), siguiendo «Cómo se mira» del anexo al pie de la letra: «Configuración» → «Bitácora de auditoría» → «Filtrar por acción», escribir `pricing.sibling_reference.census` → «Ver detalle» → «Después». Texto literal de lo que se ve (renglones `deferredCases`, `deferredRows`, `closedCards`, `closedCases`, `deletedAcceptRows` y los demás), si los ceros salen como 0 y si se entiende. Lo mismo con `pricing.review.sibling_closed` y `pricing.sibling_hold`. Con cuenta de operador: no hay detalle. A 390 y 1280.
6. El freno de la hermana visto por el dueño: una hermana con un salto mayor o igual al factor no cambia de precio; ¿hay algún aviso en el panel? (se espera que no: es un límite declarado); el rastro en la bitácora.
7. Regresión: suites `sibling-reference*` y de `pricing`; las pruebas Playwright reales que existan de catálogo, ficha, carrito y cobro; vitest de «Configuración» / bitácora; `tsc --noEmit` de los dos lados; FS-12 (`photo-stock`).
8. Juicio de experiencia: con lo que ve, ¿puede el dueño (no es programador) saber cuántas cartas se corrigieron y si quedó algo pendiente? Escríbeme, con textos literales de pantalla, el paso a paso que le pondrías en «qué revisar después de publicar».

## Conocido y ajeno (no es hallazgo de este lote)
`ids-stamped-ingest` (IDS-B7) roja también en la base. Deudas declaradas: los renglones del recuento salen con nombres técnicos (§ROTULOS-BITACORA); el barrido escribe la hermana sin freno (§FRENO-HERMANA-BARRIDO); crear una solicitud de compra ignora los casos abiertos (§SOLICITUD-CASO-ABIERTO). Descríbelas si las ves; solo son hallazgo si resultan peores de lo declarado.

## Informe (≤14 líneas)
VEREDICTO (APROBADO / APROBADO CON OBSERVACIONES / RECHAZADO) y si algo CONDICIONA publicar; k/N de los puntos 1 a 8; los textos literales de pantalla de los puntos 3, 4 y 5 y el paso a paso del punto 8; hallazgos con id (RH-Q…), severidad, rol dueño y fecha; lo NO MEDIDO; SHA de tu commit; limpieza hecha.
