# Encargo: `backend`, §FRENO-RETENCION (lote 12-bis, hallazgo de seguridad COR-S6) — módulo de DINERO `pricing`

Eres un agente nuevo. Rol `backend`: `backend/` (incluidas sus pruebas) y tu sección `## Backend` de `docs/STATUS.md`. Lee primero ENTERO `/home/user/tcg-vault-mx/.claude/herramientas/_reglas_constructores.md`.

## Dónde
Copia `/home/user/tcg-vault-mx/.claude/worktrees/freno-retencion`, rama `claude/freno-retencion`, cabeza `7050937f6712e8bafc2bd5303bacb3e379a7fd4c` (la rama de «correos en el resumen de las 8 AM», ya aprobada, más el contrato de este lote; no hay otro constructor en la copia). ⛔ No escribas en la copia principal, ni en `frontend/`, ni en el contrato.
Tu carpeta `/tmp/claude-0/s/336600705582/scratchpad/be-freno` (con `tmp` como `TMPDIR`); datos de Postgres en `/var/tmp/be-freno-pg`; puertos SOLO 64000-64499.

## Qué es
El freno de precios detiene un precio cuando salta de golpe y abre un «caso» para revisarlo. Hoy, si la base falla entre cerrar el caso viejo y dar de alta el nuevo (`backend/src/modules/pricing/price-review.service.ts:176-218`; misma forma en `:134-143`), la retención se pierde y nadie se entera. El contrato es `docs/API_CONTRACT_FRENO_RETENCION.md` de la copia (60 líneas: léelo ENTERO; reglas R1 a R4, aviso en el bloque C del resumen de las 08:00, criterios FR-1 a FR-10 con su rojo). Sin migración, sin endpoints ni DTOs nuevos: `backend/prisma` no se toca (`git -C <copia> diff --quiet c5a822f7 -- backend/prisma` debe seguir dando 0). Sin fallos de escritura, las filas deben quedar IGUAL que hoy.

## ETAPA 0 — PASO 0 (§3 del contrato): medir en `c5a822f7` antes de tocar `src` (commit solo de pruebas o de nada; di `fichero:línea`)
Integración con Postgres real y el fallo puesto EN LA BASE (un trigger que rechaza el `INSERT` en la tabla de casos), no con un doble de Prisma:
- (a) caso abierto + candidato nuevo; (b) lo mismo por la referencia vieja; (c) salto nuevo, y qué pasa en el barrido del día siguiente; (d) sin trigger, dos corridas a la vez sobre un salto nuevo (N≥30): k/N con 2 casos vigentes.
- **PARA y devuélvemelo si (a) NO deja la variante sin caso vigente** (entonces el hallazgo no es el que dice el contrato). (c) y (d) no paran: se informan tal cual salgan, también si contradicen lo que el contrato leyó del código.
Las pruebas del Paso 0 quedan como el «Rojo» de FR-1, FR-2 y FR-4.

## ETAPAS de construcción (un commit por etapa, en verde; rojo primero)
1. R1 y R4: cierre y alta en una transacción (⛔ no `SERIALIZABLE`), candado por variante y relectura dentro; encolar y `sendStuck` después de confirmar. FR-1 a FR-4.
2. R2 y R3: el método único de reintento; rondas SOLO donde el contrato las pide (el panel responde como hoy, sin esperas). FR-5, FR-6 y FR-10.
3. §2: filas `pricing.brake_failed`, bloque C del resumen con sus textos EXACTOS en es y en (singular y plural), y los dos errores del servidor que sustituyen a «sigue retenida». FR-7, FR-8 y FR-9.
Si te quedas sin margen, PARA en un límite de etapa con todo commiteado y di qué falta.

## Reglas de este lote
- Es dinero: ninguna ruta puede dejar una variante con MENOS retención que antes del intento. Si ves un camino donde el cambio suelta una retención o publica un precio que hoy se retiene, PARA e informa.
- Las carreras que el código ya resuelve no se rompen: la de `:180-181`, la guarda de 5 minutos (`:184-198`) y `holdExpiry` (`:271-354`), que no se toca.
- FR-3: las suites del freno y de «Precios con evidencia» quedan verdes SIN cambiar ningún `expect` (a un doble solo se le añade lo que el contrato permite). Di cuáles corriste.
- La espera de las rondas es inyectable: en pruebas vale 0; ninguna prueba duerme de verdad.
- Pruebas: datos inventados. ⛔ `RegExp` armados con argumentos de función (los marca una revisión automática). Ningún `skip` nuevo. Los correos de prueba, a un doble local.
- Si un punto del contrato no se puede cumplir tal cual: lo más cercano y POR RATIFICAR; si toca dinero, PARA.

## Mide al final (k/N; Jest como la CI, con `NODE_ENV=test`)
`tsc` 0 (con `NODE_OPTIONS=--max-old-space-size=4096`); lint 0; unitarias completas; integración del freno, de evidencia de precios, de `correos-resumen`, de auto-enlace y de `pricing` (di qué suites y cuántas pruebas); cada «Rojo» de FR-1 a FR-10 demostrado por mutación (k/N) y restaurado; `./scripts/check-secret-defaults.sh` (di su rc); `backend/prisma` sin cambios.

## Tablero e informe
`docs/STATUS.md`: SUSTITUYE tu sección `## Backend` (tope 150 líneas; `bash scripts/check-doc-size.sh` rc=0), commit propio `[skip ci]` solo de esa ruta; tu ÚLTIMO commit, de código. No hagas `push`.
Informe (≤ 16 líneas): PASO 0 (a, b, c, d con lo medido); qué construiste por etapa (archivos); FR-1 a FR-10 con k/N y su rojo; pruebas existentes cambiadas (`fichero:línea`, antes y después); POR RATIFICAR; huecos; NO MEDIDO; SHA en orden; limpieza con `ps` y `lsof` resumidos.
