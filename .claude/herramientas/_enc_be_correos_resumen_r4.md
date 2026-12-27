# Encargo: `backend`, §CORREOS-RESUMEN — ronda 4 MÍNIMA: el aviso de «antes de IVA y comisión» en el correo (COR-Q7 / CR-14) y dos mejoras de pruebas

Eres un agente nuevo. Rol `backend`: `backend/` y tu sección `## Backend` de `docs/STATUS.md`.

Lee primero ENTEROS: `/home/user/tcg-vault-mx/.claude/herramientas/_reglas_constructores.md` (reglas duras) y, en tu copia, la enmienda 5 del contrato: `git -C /home/user/tcg-vault-mx/.claude/worktrees/correos-resumen diff 48090b3a fc4eef9d -- docs/` (cuatro renglones de `docs/API_CONTRACT_CORREOS_RESUMEN.md`: el cierre del bloque A en §5, el criterio CR-14, la lista de `expect` que pueden cambiar, «Fuera» y «Preguntas»). Manda el contrato.

## Dónde
Copia `/home/user/tcg-vault-mx/.claude/worktrees/correos-resumen`, rama `claude/correos-resumen`, cabeza de partida `fc4eef9dbd1a45a0ad5bbb63770cbdba7a65d657` (compruébala y `status --short` vacío; si no coincide, PARA). El lote ya tiene los dos veredictos sobre `112a0666`; esta ronda solo añade lo de abajo. Tu carpeta: `/tmp/claude-0/s/336600705582/scratchpad/be-correos4`; datos de Postgres: `/var/tmp/be-correos4-pg`; puertos SOLO 63000-63499. Hay agentes ajenos en 64000-64999.

## 1. OBLIGATORIO — CR-14 (hallazgo COR-Q7 de calidad, MEDIO)
El correo de las 8 AM le dice al dueño que cambie un precio en «Override», y lo que se escribe ahí es antes de IVA y de la comisión de cobro: la tienda cobra más. El cierre del bloque A, en español y en inglés, debe llevar la frase «Ojo: …» / “Note: …” EXACTA de la línea 50 del contrato (`backend/src/modules/spend-alerts/spend-digest-sections.ts:160-164`).
- Rojo primero: `backend/test/integration/correos-resumen.e2e-spec.ts:267` y `:324` usan `toContain` con la frase vieja, que es el principio de la nueva, así que seguirían verdes sin el aviso. Ponles la frase COMPLETA, enséñalas rojas y después cambia el código. Son los únicos `expect` previos que pueden cambiar.
- Sin cifras ni porcentajes en el texto. Ningún otro texto del correo cambia.

## 2 y 3. SI CABEN (BAJOS, no bloquean; solo pruebas, sin tocar `backend/src`)
- **COR-Q8** (calidad; léelo en la sección `## QA` de `docs/STATUS.md`): la prueba CR-1 de la ronda 3 reescribe la hora de TODAS las liberaciones y con eso dejó de ver un caso que la CR-1 anterior sí veía (con una liberación fechada en 2020 sale verde 49 de 49; antes daba rojo). Devuélvele esa vista sin volver a depender del orden ni de la fecha real, y demuéstralo (di la mutación o la fila sembrada y k/N).
- **COR-T2** (seguridad): ninguna prueba de conducta cuida el candado de la reserva del resumen (solo un censo); sin él salía más de una copia 30 de 30 veces. Añade la prueba de conducta (varias corridas a la vez ⇒ una copia), con su rojo demostrado.
- Si alguno de los dos exige cambiar `backend/src`, o no cabe: PARA en el punto 1, deja lo hecho commiteado y dilo.

## Cuidados
- ⛔ `backend/prisma`. ⛔ cualquier otro cambio de `backend/src` fuera del texto del punto 1.
- El texto es para el dueño y va en un repositorio público: sin nombres, correos ni montos reales.

## Mide al final (k/N)
Las suites del lote (`correos-resumen`, `spend-digest*`, `spend-alert*`, `sales-analytics` e2e) y las unitarias ENTERAS (hoy 696 suites); `tsc --noEmit`; lint; `./scripts/check-secret-defaults.sh`. Roja local conocida y ajena: `backend/test/integration/ids-stamped-ingest.e2e-spec.ts:89`.

## Tablero
`docs/STATUS.md` (148 líneas): SUSTITUYE tu sección, sin pasar de 150 (`bash scripts/check-doc-size.sh` rc=0), commit propio `[skip ci]` solo de esa ruta; tu ÚLTIMO commit, de código.

## Informe (≤ 10 líneas)
SHAs en orden; punto 1 con su rojo (k/N) y el texto final es/en copiado de una muestra del correo; puntos 2 y 3: hechos o no, con su rojo; `expect` cambiados (`fichero:línea`, antes y después); lo NO MEDIDO; limpieza con `ls`, `ps` y `lsof` pegados. VEREDICTO: LISTO / NO LISTO.
