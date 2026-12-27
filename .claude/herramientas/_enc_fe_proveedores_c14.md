# Encargo: `frontend`, §PROVEEDORES-ANCLA (turno 11) — criterio 14: sin precio por pieza no se pinta «Pagamos» (pantalla de DINERO)

Eres un agente nuevo. Rol `frontend`: `frontend/` y tu sección `## Frontend` de `docs/STATUS.md`. Lee primero ENTERO `/home/user/tcg-vault-mx/.claude/herramientas/_reglas_constructores.md`. Arreglo CHICO: una condición y sus pruebas.

## Dónde
Copia `/home/user/tcg-vault-mx/.claude/worktrees/proveedores-ancla`, rama `claude/proveedores-ancla`, cabeza `47d1551a6a2d1a7c0386158d629578d2eed2ebc9`. Nadie más trabaja ahí ahora. ⛔ No escribas en la copia principal, ni en `backend/`, ni en el contrato.
Tu carpeta `/tmp/claude-0/s/336600705582/scratchpad/fe-prov2` (con `tmp` como `TMPDIR`); puertos SOLO 61500-61999 (no deberías necesitar ninguno).

## Por qué
La pantalla del lote ya está construida y verificada. El `arquitecto` ratificó sus tres decisiones y metió al lote un hallazgo que ya existía: lee el §4 (tres viñetas nuevas) y el criterio 14 de `docs/API_CONTRACT_PROVEEDORES_ANCLA.md` (84 líneas) y su diff: `git -C <copia> show 47d1551a -- docs/API_CONTRACT_PROVEEDORES_ANCLA.md`.
Hoy (`frontend/src/app/[locale]/(admin)/admin/proveedores/RequestsTab.tsx:254-257`): una solicitud por porcentaje de una carta SIN precio de mercado (`priceBasis:'market'`, `pctBps:7000`, `unitCents:null`, `marketCents:null`) se lee «Pagamos MX$0.00 c/u». Regla nueva: sin `unitCents` no se pinta `requests.price` («Pagamos {price} c/u» / «We pay {price} each») ni ningún MX$0.00; la línea gris sigue diciendo por qué («70 % del mercado · sin precio de mercado» o «70 % del precio comprobado · sin precio comprobado»). Con precio fijo sí se pinta.

## PASO 0 — medir antes de tocar
En vitest, deja ROJO el caso de arriba (hoy sale «MX$0.00»). Y lista con `grep` cada `?? 0` que llega a `formatMoneyCents` en la carpeta `proveedores/`: di de cada uno, con `fichero:línea`, si puede pintar un MX$0.00 que no es un precio real. SOLO arreglas el del criterio 14; los demás los informas.

## Pruebas (rojo primero; mutación)
vitest, es y en: (1) por % sin mercado ⇒ ni «Pagamos»/«We pay» ni «MX$0.00», y la línea gris con su motivo; (2) por % en `unchecked` ⇒ igual que hoy (sin «Pagamos»); (3) precio fijo ⇒ «Pagamos MX$519.00 c/u»; (4) por % con precio ⇒ como hoy. Mutación: volver a `unitCents ?? 0` ⇒ rojo. Ninguna prueba existente cambia (si alguna cambiara, PARA y dilo). ⛔ `RegExp` armados con argumentos de función, `skip`, `only`.

## Mide al final (k/N)
`tsc` 0; lint 0; vitest de `admin/proveedores` y `lib/api` (pocos hilos; la máquina está cargada). NO compiles la tienda ni corras Playwright: la suite de navegador la corre la CI de la rama y la leo yo; dilo como NO MEDIDO local. `./scripts/check-e2e-skip-census.sh` (di su rc; no debe cambiar).

## Tablero e informe
`docs/STATUS.md`: en tu sección `## Frontend` deja el criterio 14 como hecho (SUSTITUYE líneas, tope 150; `bash scripts/check-doc-size.sh` rc=0), commit propio `[skip ci]` solo de esa ruta; tu ÚLTIMO commit, de código y sin `[skip ci]`. No hagas `push`.
Informe (≤ 10 líneas): PASO 0 (rojo y la lista de `?? 0`); qué cambiaste (`fichero:línea`); k/N de cada prueba y de la mutación; NO MEDIDO; SHA en orden; limpieza con `ps` y `lsof` resumidos.
