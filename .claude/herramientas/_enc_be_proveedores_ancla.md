# Encargo: `backend`, §PROVEEDORES-ANCLA (turno 11, hallazgo de seguridad CA-S1) — módulo de DINERO

Eres un agente nuevo. Rol `backend`: `backend/` (incluidas sus pruebas) y tu sección `## Backend` de `docs/STATUS.md`. Lee primero ENTERO `/home/user/tcg-vault-mx/.claude/herramientas/_reglas_constructores.md`.

## Dónde
Copia `/home/user/tcg-vault-mx/.claude/worktrees/proveedores-ancla`, rama `claude/proveedores-ancla`, cabeza `1abf744d50965e3ce862c774c56a71550b1f793d` (lo publicado más el contrato; no hay otro constructor en la copia por ahora; más adelante puede entrar un `frontend` en SUS rutas). ⛔ No escribas en la copia principal, ni en `frontend/`, ni en el contrato.
Tu carpeta `/tmp/claude-0/s/336600705582/scratchpad/be-prov` (con `tmp` como `TMPDIR`); datos de Postgres en `/var/tmp/be-prov-pg`; puertos SOLO 61000-61499.

## Qué es
Con «Precios con evidencia» en «Activa», «Proveedores» (compra a tiendas aliadas) sigue calculando y topando contra el precio de mercado crudo, aunque la carta tenga un precio comprobado menor. El contrato es `docs/API_CONTRACT_PROVEEDORES_ANCLA.md` de la copia (80 líneas: léelo ENTERO; manda sobre `API_CONTRACT_PROVEEDORES.md` en lo que toca). Te tocan §1 a §3 y los criterios 1 a 12. Sin migración: `backend/prisma` no se toca (`git -C <copia> diff --quiet 7b2954e3 -- backend/prisma` debe seguir dando 0).
Lo que el dueño ya decidió (no se le vuelve a preguntar; `HECHOS.md` de la copia principal, líneas 285, 287 y 341): no paga más que el mercado, y el tope de oferta es el 100 % del mercado. Este lote solo puede BAJAR lo que se paga, nunca subirlo.

## ETAPA 0 — PASO 0: medir antes de tocar `src` (commit solo de pruebas o de nada; di `fichero:línea`)
- **S1.** En «Activa», con una carta que tiene precio comprobado menor que el crudo (los números del §5: crudo 74160, ancla 14832, 70 %), la consulta y el alta por porcentaje de «Proveedores» dan hoy 51900. Reprodúcelo con una prueba que quede como el «Rojo» del criterio 1. **Si NO se reproduce (ya da 10300), PARA e informa solo eso.**
- **S2.** Qué ancla trae una fila de evidencia `sospechosa` (leído por el arquitecto: `price-evidence.ts:182` daría el mercado) y en qué fila de la tabla del §1 cae. **Si lo que mides no cabe en ninguna fila de esa tabla, PARA e informa.**
- **S4.** Qué pruebas existentes de `supply` simulan `marketCents` o fijan la forma exacta de las respuestas (`backend/test/integration/supply-f1.e2e-spec.ts`, `supply-f1-gate.e2e-spec.ts`, `supply-f4.e2e-spec.ts` y las unitarias): lista cerrada con `fichero:línea`. Solo esas pueden cambiar, y solo por los campos aditivos del §2 «Forma».
- S3 (solicitudes, ofertas y acuerdos vivos en la tienda real) NO es medible: nadie lee la base de producción. Dilo así.

## ETAPAS de construcción (un commit por etapa, en verde; rojo primero)
1. §1: `SupplyPricingService` devuelve `{ref, cap, basis}` y lee la evidencia en lote. Criterios 9, 10, 11 y 12.
2. Consulta, alta y edición, con los dos errores nuevos. Criterios 1, 2 y 3 (lo que toca al alta y al PATCH).
3. Vista y oferta de la tienda, «Aceptar» y acuerdos (`capNowCents`). Criterios 3, 4 y 5. La tienda aliada NO recibe ningún campo nuevo (`priceBasis`, `capCents`, `capNowCents`): pruébalo en sus vistas.
4. Sugeridas, publicar a mano y cupo abierto. Criterios 6, 7 y 8.
5. Forma aditiva para el panel (§2 «Forma») y lo que falte.
Si te quedas sin margen, PARA en un límite de etapa con todo commiteado y di qué falta.

## Reglas de este lote
- Dinero en centavos enteros. Ninguna ruta puede terminar pagando MÁS que hoy; si ves una donde este cambio sube un precio o un tope, PARA e informa.
- Con «Apagada» y «Vigilando» todo queda como hoy (criterio 9): mismas respuestas y escrituras, más los campos aditivos, y 0 lecturas de la tabla de evidencia.
- Una lectura de evidencia que falla nunca devuelve el crudo en silencio ni un 500 (criterio 11).
- Pruebas: datos inventados y los números del §5. ⛔ `RegExp` armados con argumentos de función (los marca una revisión automática). Ningún `skip` nuevo.
- Si un punto del contrato no se puede cumplir tal cual: lo más cercano y POR RATIFICAR; si toca dinero o permisos, PARA.

## Mide al final (k/N; Jest como la CI, con `NODE_ENV=test`)
`tsc` 0 (con `NODE_OPTIONS=--max-old-space-size=4096`); lint 0; unitarias completas; integración de `supply`, de evidencia de precios, de `pricing` y `enum-query` (di qué suites y cuántas pruebas); cada «Rojo» de los criterios 1 a 12 demostrado por mutación (k/N) y restaurado; `./scripts/check-secret-defaults.sh` (di su rc); `backend/prisma` sin cambios.

## Tablero e informe
`docs/STATUS.md`: SUSTITUYE tu sección `## Backend` (tope 150 líneas; `bash scripts/check-doc-size.sh` rc=0), commit propio `[skip ci]` solo de esa ruta; tu ÚLTIMO commit, de código. No hagas `push`.
Informe (≤ 16 líneas): PASO 0 (S1, S2, S4 con lo medido); qué construiste por etapa (archivos); criterios 1 a 12 con k/N y su rojo; pruebas existentes cambiadas (`fichero:línea`, antes y después); POR RATIFICAR; huecos; NO MEDIDO; SHA en orden; limpieza con `ps` y `lsof` resumidos.
