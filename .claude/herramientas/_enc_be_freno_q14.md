# Encargo `backend` — freno de precios: texto COR-Q14 y prueba de frontera COR-Q16

Lee ENTERO `/home/user/tcg-vault-mx/.claude/herramientas/_reglas_constructores.md` (27 reglas) antes de tocar nada.

- **Copia y rama:** `/home/user/tcg-vault-mx/.claude/worktrees/freno-retencion`, rama `claude/freno-retencion`. Cabeza esperada `699fca6f` (documentos) sobre el código `fd659645`. No escribas en la copia principal.
- **Carpeta:** `/tmp/claude-0/s/336600705582/scratchpad/be-fr4` (con su `tmp`). **Postgres:** `/var/tmp/be-fr4-pg`. **Puertos:** solo 62000-62499.
- **Alcance cerrado:** `backend/src/modules/spend-alerts/` y sus pruebas, más tu sección de `docs/STATUS.md`. ⛔ `backend/prisma`, `price-ingest`, `mail-shell.ts`, cualquier otro módulo. ⛔ cambiar el comportamiento del tope de 100 o de la retención: esto es un texto y dos pruebas.

## Qué hacer (dos etapas, un commit de código cada una)

1. **COR-Q14 (MEDIO, calidad).** El «Qué hacer» del grupo `run` («No pude revisar si N precios cambiaron de golpe…») debe quedar EXACTO como el literal ES y EN del anexo `docs/API_CONTRACT_FRENO_RETENCION.md` línea 29: lleva el mismo paréntesis que el grupo `unheld` (IVA, comisión, precio fijo). Copia el literal del ANEXO, no de este encargo. Hoy: `backend/src/modules/spend-alerts/spend-digest-sections.ts:471-472` (el de `unheld` está en `:453-454`).
   - Que el paréntesis de los dos grupos salga de UN solo sitio del código, para que no puedan volver a separarse.
   - Criterio FR-15 (anexo línea 52): los dos «Qué hacer» exactos, ES y EN, con el aviso; **rojo: `run` sin él**. Escribe o ajusta la prueba y MÍRALA ROJA quitando el paréntesis de `run` (dilo en el informe como k/N).
   - Las pruebas que hoy comparan el texto viejo de `run` cambian porque el contrato cambió: dilas una por una con `fichero:línea`, antes y después. Ninguna otra prueba se toca.
2. **COR-Q16 (BAJO, calidad).** Hoy ninguna prueba cubre la frontera del tope con más de un bloque: con `spend-digest-cap.ts:55` cambiado de `<=` a `<` pasan 9/9. Añade la prueba de frontera según el anexo («Tope»): con 2 bloques que suman 100 cartas justas no hay recorte, ni aviso, ni adjunto; con 101 sí. MÍRALA ROJA con esa mutación y verde sin ella (la mutación NO se commitea).

## Medir antes de informar
- Unitarias de `spend-alerts` y las suites de integración del freno y del resumen (`--runInBand`, `NODE_ENV=test`), `tsc --noEmit` (con `NODE_OPTIONS=--max-old-space-size=4096`) y lint: rc de cada uno y k/N.
- Muestra del correo ES y EN (texto plano, datos inventados, sin direcciones reales) con los grupos `unheld` y `run`, en `/tmp/claude-0/s/336600705582/scratchpad/freno-q14-muestras/` (esa carpeta NO se borra).
- `./scripts/check-secret-defaults.sh` solo si añadiste alguna cadena con forma de llave (no deberías: regla 27).

## Tablero e informe
- `docs/STATUS.md` mide 148 de 150 líneas: SUSTITUYE dentro de tu sección, no añadas líneas; no borres ids abiertos de nadie. Commit propio `[skip ci]`; tu último commit, de código.
- Informe ≤ 12 líneas: commits, k/N de cada medición, rojos vistos, pruebas previas tocadas (`fichero:línea`), NO MEDIDO y la limpieza (`ps` y `lsof` resumidos).
