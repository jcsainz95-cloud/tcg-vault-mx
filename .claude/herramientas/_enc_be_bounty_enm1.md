# Encargo — `backend` — §BOUNTY-SUGERENCIAS, enmienda 1 (turno 13)

Lee ENTERO antes de empezar: `/home/user/tcg-vault-mx/.claude/herramientas/_reglas_constructores.md` (26 líneas) y el anexo `docs/API_CONTRACT_BOUNTY_SUGERENCIAS.md` de TU copia (110 líneas). Lo que cambió del anexo: `git -C <copia> diff 6dd97bcf e692f6eb -- docs/API_CONTRACT_BOUNTY_SUGERENCIAS.md`.

- Copia: `/home/user/tcg-vault-mx/.claude/worktrees/bounty-sugerencias` · rama `claude/bounty-sugerencias` · cabeza `e692f6eb5ba10360a88fde293fb7284eb1d0ebd9`. No escribas en la copia principal.
- Carpeta: `/tmp/claude-0/s/336600705582/scratchpad/be-bounty2` (con su `tmp`) · datos de Postgres `/var/tmp/be-bounty2-pg` · puertos 64000-64499.
- Tus rutas: `backend/` y tu sección de `docs/STATUS.md`. En esa copia trabajará después un `frontend` en `frontend/`: no toques lo suyo.

## Por qué vuelve
El servidor ya construido (commits `19e7ae67` … `6dd97bcf`) quedó NO LISTO por dos cosas medidas: (1) tiempo: p95 de 12.7 s y 11.2 s con la siembra del §7 (el tope era 3 s); (2) censo C-EQ-1 rojo en la CI (`backend-e2e (3/3)`: huérfano `GET /admin/pricing/bounty-suggestions::finish`). La enmienda 1 decide ambas.

## Etapas (commit al cerrar cada una)
0. MEDIR antes de cambiar (supuestos S6, S7 y S8 del §7 del anexo): recrea la siembra del §7 (20,000 cartas, 200,021 referencias, 40,025 piezas, 10,003 renglones, 3,000 deseos, 6,000 búsquedas; la anterior NO quedó versionada) y reparte por tramo el tiempo de la lectura actual. Si S6 o S7 no se sostienen, PARA e informa con el reparto: no construyas otra cosa en su lugar.
1. Lector ligero de señales en `demand` y lectura por carta: criterios 14, 15 y 16.
2. Filtros `cardId` y `finish` opcionales e independientes, sin el `400` de pareja, y la fila del censo C-EQ-1 tal como la da el §3 del anexo (`backend/test/integration/enum-query-axes.e2e-spec.ts:2370`: 139 → 140; las 26 pendientes y el tope 14 no se mueven): criterio 17.
3. Tiempos (§5 del anexo): p95 de 20 llamadas con esa siembra, lista ≤ 3 s y una fila ≤ 1 s. Si no se logra, PARA y avisa con el reparto del tiempo; el tope no se sube.
4. Cierre: los criterios 1-6 y 9-12 siguen verdes; repite las mutaciones de la entrega anterior sobre el código que cambies (las 26 no se repitieron tras `6dd97bcf`) y añade las de 14-17; `tsc`, lint, unitarias completas, integración de `pricing`, `demand`, `wishlist` y el censo; `./scripts/check-secret-defaults.sh`.

## Además
- Deja la siembra y la medición de tiempos REPRODUCIBLES para `qa` y `seguridad-lead`: versionadas en tu ruta si procede, o completas en tu informe con el comando exacto.
- `backend/src/modules/pricing/listing-price.service.ts`: el comentario `§D9 8.2 (a)` quedó separado de `formulaVersionOf` al insertar `withoutListingPriceEnqueue` (`:67`); devuélvelo a su sitio.
- `backend/test/integration/pricing.bounty-suggestions.e2e-spec.ts`: `cleanSignals()` borra deseos y búsquedas y pone `settledAt` nulo en TODOS los pedidos de la base que comparte con otras suites. Si puedes acotarlo a lo que siembra la suite sin perder ningún criterio, hazlo; si no, di por qué con `fichero:línea`.
- Hallazgo aparte PERF-DEMANDA (BAJA; `docs/DECISIONES.md`, enmienda 1): anótalo en tu sección de `docs/STATUS.md`. No lo arregles en este lote: `report` y los reportes publicados no se tocan.
- Sin migración: `backend/prisma` debe quedar idéntico.

## Informe (máx. 25 líneas)
LISTO / NO LISTO; por etapa: commit, qué mediste y resultado k/N; p50 y p95 antes y después (lista y fila) y el reparto; S6, S7 y S8 con su medida; pruebas existentes que cambiaste (`fichero:línea`, antes y después) y por qué; POR RATIFICAR; limpieza (`ps` y `lsof` resumidos).
