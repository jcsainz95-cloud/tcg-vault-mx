# Encargo: `backend`, §CORREOS-RESUMEN — los avisos internos del dueño dentro del resumen de las 08:00 (lote CHICO, turno 12)

Rol `backend`. Copia `/home/user/tcg-vault-mx/.claude/worktrees/correos-resumen`, rama `claude/correos-resumen`, cabeza `aa2bdd9e19f781a04209e920bf84711008a74c21` (lo publicado `279efabb` + el contrato de este lote). ⛔ No escribas en `/home/user/tcg-vault-mx` (copia principal). Reglas duras: `/home/user/tcg-vault-mx/.claude/herramientas/_reglas_constructores.md` (26 líneas, léelas ENTERAS).
Tu carpeta: `/tmp/claude-0/s/336600705582/scratchpad/be-correos` (con su `tmp` como `TMPDIR`). Datos de Postgres: `/var/tmp/be-correos-pg`. Puertos: SOLO 63000-63499. Hay otros agentes pesados en la máquina: corre SOLO las suites de este encargo, nunca la integración completa.

## Contrato (del arquitecto; no lo edites)
`docs/API_CONTRACT_CORREOS_RESUMEN.md` (87 líneas: léelo ENTERO). Pedido del dueño (2026-12-26): le llegan demasiados correos internos; quiere que «Precio retenido liberado», «Precio retenido sin asentarse» y el aviso por cada vendedor del Card Show vayan dentro del resumen que ya recibe a las 08:00. Sin migración, sin endpoints ni DTOs nuevos, sin variable de entorno nueva, sin pantalla.

## Paso 0: MIDE antes de construir (va en tu informe con `fichero:línea`; no cambies nada por esto)
1. Qué pruebas EXISTENTES cambiarían por (a) el reintento de días atrasados en `run()`, (b) la hora que se graba al reservar y (c) el trabajo nuevo `spend-digest-retry` en `backend/src/jobs/scheduler.service.ts`. Las que nombran el resumen: `backend/test/sdx-c1.scheduler.spec.ts`, `backend/src/jobs/admin-jobs.controller.spec.ts`, `backend/test/orders.failed-writer-lock.spec.ts` y, en `backend/test/integration/`, `sdx-c1-jobs`, `ag24-digest`, `sdx-d2g-watch`, `sales-analytics`. Si alguna cae fuera de la lista CERRADA del §7, es HALLAZGO: no la ajustes; repórtala con `fichero:línea` y sigue con lo demás.
2. Hoy `holdExpiry` cierra el caso FUERA de transacción (`pricing/price-review.service.ts:317-321`) y luego encola el recálculo (`:322-324`). El contrato pide la fila de auditoría en la MISMA transacción que el cierre: di cómo queda el orden (dentro, solo base de datos; encolar y todo lo que salga a red, después de confirmar) y pruébalo con CR-3.
3. `SPEND_DIGEST_CRON` puede mover el resumen (`scheduler.service.ts:388`) y el reintento va con cron fijo `0 9-23 * * *`: mide qué pasa si el resumen se configura después de las 09:00 (¿el reintento lo manda antes?). Solo informa.

## Etapas (commitea al cerrar cada una)
1. **Rojo primero:** pruebas de CR-1 a CR-9, cada una en rojo por la razón que dice su «rojo».
2. **Precios retenidos** (`pricing/price-review.service.ts`): filas de auditoría en lugar de correos (§2 A y C). ⛔ `pricing/price-evidence.service.ts` y sus pruebas no se tocan.
3. **Resumen** (`spend-alerts/` y el registro del trabajo en `jobs/`): lector, bloques A, B y C, «Falta una parte» y «Lo que faltaba» con los textos EXACTOS del §5 en español e inglés; cuándo sale, reintento, atascados y recuperación (§3).
4. **Aviso de vendedor** (`card-show/card-show-mail.service.ts`): solo `kind='vendor'` (§4). Patrocinador, confirmación y formulario viejo: idénticos.
5. **Lista CERRADA de `expect`** del §7. Cualquier otro `expect` existente que falle es HALLAZGO: no lo ajustes, repórtalo.
6. **Medición:** unit de `pricing`, `spend-alerts`, `card-show` y `jobs`; e2e `freno-precio`, `card-show-recupera`, las cuatro del resumen del Paso 0, `price-evidence-etapa2` y `price-evidence-rondaA` (deben seguir en verde SIN tocarlas) y las nuevas; `tsc --noEmit`; lint de lo tocado. Mutaciones: por cada criterio CR-1 a CR-9 rompe el código como dice su «rojo» y comprueba que la prueba cae (k/N).

## Límites
- Dinero en centavos enteros. Nada de flotantes para ordenar ni para mostrar.
- CR-6: el resumen no lleva teléfono, correo ni apellido completo. Datos de prueba inventados; ⛔ direcciones reales en pruebas nuevas: usa las constantes (`INTERNAL_NOTICE_CC`, `DEFAULT_INTERNAL_TO`) o dominios `.test`.
- `backend/prisma` queda IDÉNTICO (`git -C <copia> diff --stat 279efabb -- backend/prisma` vacío). No toques `.env.example` (es de `devops`) ni `frontend/`.
- Otras ramas en fila tocan `pricing/price-evidence.*`, `listing-price.service.ts`, `price-ingest.service.ts`, `pricing.service.ts` y `sale-decision.service.ts`: no los toques. En `price-review.service.ts` cambia lo MÍNIMO y sin reformatear líneas vecinas.
- `./scripts/check-secret-defaults.sh` rc=0 si añades cualquier cadena con forma de secreto o llave.
- Tablero: tu sección de `docs/STATUS.md` (SUSTITUYE líneas tuyas, tope 150), en commit propio con `[skip ci]`; tu ÚLTIMO commit es de código, sin `[skip ci]`.

## Informe (≤ 14 líneas)
Paso 0 (los tres puntos); SHAs por etapa; resultados k/N de cada suite y de las mutaciones; `expect` existentes cambiados con `fichero:línea` antes y después; HALLAZGOS fuera de la lista cerrada; POR RATIFICAR; NO MEDIDO; limpieza (salidas de `ps` y `lsof` resumidas).
