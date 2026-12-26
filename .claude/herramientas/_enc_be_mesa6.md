# Encargo — `backend` — §MESA-VERSION, cuarta vuelta (corta): una carrera que PAGA DE MÁS (MV-S12) y dos BAJOS de la misma familia

Mesa de compra (módulo `buylist`: DINERO). NO cambia el contrato: el código vuelve a cumplir lo que el contrato ya dice sobre las carreras. Antes de nada lee ENTERO `/home/user/tcg-vault-mx/.claude/herramientas/_reglas_constructores.md` y, en tu copia: `docs/STATUS.md` líneas 58 a 61 (seguridad: MV-S12, MV-S13) y 106 (calidad: MV-Q12, MV-Q13), con lo que midieron; y `docs/API_CONTRACT_MESA_VERSION.md` regla 7, regla 8f y criterios 4, 6 y 14.

## MV-S12 (MEDIO, condiciona publicar) — «Aprobar» cruzado con «Bajar precio» deja la carta aprobada y pagada al pactado
Dicho por `seguridad-lead` (forzado 1 de 1; sin forzar 30 de 100 y 38 de 100): línea EN normal con el dial de español apagado y una baja VIVA sin versión escrita. Una persona manda `PATCH …/decision` `approve` SIN `received*` (solo por API; con el cuerpo de la pantalla 0 de 200) y, entre su lectura y su escritura, otra guarda lo que llegó con «Bajar precio» (3000 a mano, o 31518 con precio). Resultado: la línea queda `aprobada` a lo ofertado (37080) y `pay-spei` responde 200. En orden no pasa (`409 VERSION_MISMATCH_PENDING` / `422`). Causa que ella señala (leída también por el orquestador, `backend/src/modules/buylist/buylist.service.ts` ≈`:9290-9298` y ≈`:9436-9485`): la comprobación de «baja `version_mismatch` viva» y `cancelsRevision` se deciden con la primera lectura, y el `where` del `updateMany` solo mira `itemStatus`, `pickupDoneAt` y `revisionState`.

- **Paso 0:** reproduce el rojo con una e2e que fuerce el orden (lectura de «Aprobar» → «Bajar precio» completo → escritura de «Aprobar»), en sus dos variantes (monto a mano y versión con precio), y llega hasta `pay-spei`. Si NO se reproduce, PARA e informa.
- **Qué debe pasar (contrato, criterios 4 y 14 y regla 8f):** el «Aprobar» que decidió sobre una línea que ya cambió NO escribe: `409 CONFLICT` con `details.reason: 'CONCURRENT_UPDATE'`, 0 escrituras, 0 correos (ni el de «Retiramos la propuesta»); la línea queda como la dejó «Bajar precio»; `pay-spei` no paga mientras la baja siga viva. Ella probó en copia añadir al candado lo leído de `revisedPriceCents`, `revisionReasonCode` y `receivedVersionSet` (0 de 100 y 0 de 100, suite 54 de 54), y avisa de que así el `409` sale como `NO_LIVE_ADJUSTMENT`: debe salir `CONCURRENT_UPDATE`.
- **Trampa:** en el mismo acto, `writeReceivedVersion` puede escribir esos campos ANTES del `updateMany` (camino con `received*`, el de la pantalla). El candado no puede romper ese camino: con el cuerpo de la pantalla, las mismas respuestas, estados, centavos y correos que hoy.
- Por lectura de ella, la variante «con precio» ya está en lo publicado. Di si tu arreglo la cubre también sin el lote (solo dilo; no toques otra rama).

## MV-Q12 (BAJA, misma familia) — un envío sin versión cruzado con uno a mano SUBE la propuesta
Dicho por `qa` (10 de 10 forzado; solo cliente de API, la pantalla siempre manda la versión): línea que no exige versión; un «Bajar precio» SIN `received*` (4000) leyó antes de que otro, a mano y con versión, guardara 3000; al escribir después deja la propuesta en 4000 con motivo `condition_mismatch`. El contrato (criterio 6 y la frase «Lo que envíes queda como tope de esta carta: después solo se puede bajar») dice que el monto guardado es el tope.

- **Paso 0** con el orden forzado (ya hay un ayudante `crossed` en `backend/test/integration/mesa-version.e2e-spec.ts`). Después: el envío perdedor no escribe ni manda correo (la respuesta que el contrato ya da a ese caso: `409 CONFLICT` `CONCURRENT_UPDATE`, o el `422 OVER_VERSION_CAP` si lo evalúas ya con el tope; elige la que salga de leer bajo el candado y déjala como POR RATIFICAR).

## MV-Q13 (BAJA) — falta la prueba del `?? item`
Quitar el `?? item` de `buylist.service.ts` ≈`:11311` deja la suite 54 de 54 en verde. Añade la prueba que caiga con esa mutación (envío sin `received*` sobre una línea con versión guardada a mano), o, si esa rama ya no hace falta tras tus cambios, dilo.

## Lo que NO persigues (solo dilo si cierra de paso)
MV-S13 (cambio de modo con un segundo envío en vuelo) y el segundo correo de dos envíos a mano cruzados (MV-S10): si tu candado los cierra, dilo con su medida; si no, se quedan con su fecha.

## Reglas del lote
- Solo `backend/` (servicio y pruebas) y tu sección de `docs/STATUS.md` (tope 150 líneas, solo tu sección; ese commit con `[skip ci]`). Sin `push`. Sin commits vacíos. Nada en `frontend/`, `backend/prisma`, contrato ni `scripts/`.
- 0 `expect` existentes quitados o cambiados; 0 `skip`/`only`. Fuera de los cruces, las mismas respuestas, estados, centavos y correos que hoy (di cómo lo comprobaste).
- Medidas: `tsc` 0 (con `NODE_OPTIONS=--max-old-space-size=4096`), lint 0; `mesa-version` 3 de 3 corridas; `patron-compra`, `no-llego-aprobada`, `buylist-pay-verdicts`, `buylist-es-f3` y `buylist-es-f4`; unitarias de `buylist` (sin `APP_PUBLIC_URL` en tu entorno, como la CI). Jest como la CI: `NODE_ENV=test`. k/N y duración.
- Limpieza: tus procesos por PID, tu carpeta y tus datos de Postgres borrados (`rm -rf` con ruta literal, sin barra final), con `ls`, `ps` y `lsof` pegados.

## Informe (≤ 9 líneas)
VEREDICTO; MV-S12: Paso 0 (rojo k/N, hasta el pago), después (respuesta, centavos, correos) y qué pasa con el cuerpo de la pantalla; MV-Q12 igual; MV-Q13; si cierran MV-S13 o el segundo correo; medidas k/N; pruebas existentes tocadas (debe ser ninguna); POR RATIFICAR; NO MEDIDO; SHAs; limpieza.
