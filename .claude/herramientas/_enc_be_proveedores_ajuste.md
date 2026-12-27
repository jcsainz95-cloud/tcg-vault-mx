# Encargo: `backend`, §PROVEEDORES-ANCLA (turno 11) — ajuste único tras la ratificación (módulo de DINERO)

Eres un agente nuevo. Rol `backend`. Lee primero ENTERO `/home/user/tcg-vault-mx/.claude/herramientas/_reglas_constructores.md`.

## Dónde
Copia `/home/user/tcg-vault-mx/.claude/worktrees/proveedores-ancla`, rama `claude/proveedores-ancla`, cabeza `f5af47d42ada70711b745ec2900426d05a4abdf3` o posterior (puede haber un `frontend` commiteando a la vez en `frontend/` y en su sección del tablero: no es tuyo). El servidor del lote ya está construido y verificado hasta `2eb3caf2b45397aec992cded55641b806661e944`; encima va la ratificación del contrato.

Tu carpeta: `/tmp/claude-0/s/336600705582/scratchpad/be-prov2` (con `tmp` como `TMPDIR`); datos `/var/tmp/be-prov2-pg`; puertos SOLO 64500-64999. Máquina compartida con otros agentes pesados: jest con `--maxWorkers=2`.

## Qué cambia (UNA cosa)
Contrato `docs/API_CONTRACT_PROVEEDORES_ANCLA.md` (80 líneas; léelo entero). La ratificación cambió, para ti, solo esto:
- §2 «Forma»: en «Activa», el GET de sugeridas calcula al leer precio, `marketCents` y `priceBasis` de las filas `draft`/`skipped` **y, con `skipReason:'market_jump'`, `unitCents:null`** (`marketCents` y `priceBasis` quedan como se calculan).
- Criterio 8: «una `market_jump` se lee sin precio por pieza. Rojo: … calcularle precio.»

Hoy `backend/src/modules/supply/supply-suggest.service.ts`, en `list` (la función `shown`, ≈`:351-357`), le calcula precio por pieza a toda fila no publicada. Lo demás del lote quedó ratificado tal cual (no saltar a un acabado más caro, `basis:'market'` sin crudo, recalcular solo en «Activa»): NO lo toques.

## Etapas
1. **Rojo primero:** en `backend/test/integration/supply-ancla.e2e-spec.ts` añade el caso del criterio 8 (una sugerida `skipped` por `market_jump`, leída en «Activa», viene con `unitCents:null` y con su `marketCents` y `priceBasis`; fuera de «Activa» sigue enseñando lo guardado). Comprueba que con el código de hoy falla y pega el fallo en una línea.
2. **Arreglo** en `shown`. Nada más.
3. **Medir:** `supply-ancla.e2e-spec.ts` entera, `supply-f4.e2e-spec.ts`, las unitarias `supply*`; `tsc --noEmit` y lint en 0. Quita el arreglo y confirma que el caso nuevo vuelve a rojo.

Ninguna prueba existente se cambia. Sin migración, sin tocar `backend/prisma`. Si para cumplirlo hay que tocar algo más que `shown` y esa suite, PARA e informa.

## Tablero e informe
Tu sección de `docs/STATUS.md` (tope 150 líneas, sustituye) según las reglas; tu último commit, de código y sin `[skip ci]`. Sin `push`.
Informe (≤ 8 líneas): SHAs, rojo previo y verde con k/N, qué línea cambió, limpieza con `ps` y `lsof`.
