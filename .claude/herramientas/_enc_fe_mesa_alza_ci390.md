# Encargo: `frontend`, §MESA-ALZA — la CI de `354fd8e0` salió ROJA en tamaño de teléfono (el arreglo MA-Q2 no se sostiene ahí)

Rol `frontend`. Antes de nada lee ENTERO `/home/user/tcg-vault-mx/.claude/herramientas/_reglas_constructores.md`.
Copia `/home/user/tcg-vault-mx/.claude/worktrees/mesa-alza`, rama `claude/mesa-alza`. Cabeza de arranque, carpeta y puertos: en el mensaje de arranque.

## Qué pasó (medido por el orquestador; no es un diagnóstico)
- Job `frontend-e2e` de la corrida 52018090949 sobre `354fd8e0`: 642 passed, 6 failed, 45 skipped, flaky 0. Fallan SOLO las de 390 px de `frontend/e2e/buylist-mesa-alza.spec.ts`, en es y en, cada una en sus 3 intentos:
  - ALZA-12, línea 108 `expectUncovered(approve)`: recibido 0 de 9 (3 de 3 intentos, es y en).
  - ALZA-13, línea 157 `expectUncovered(notice.getByRole('alert'))`: 0 de 9 (3 de 3, es y en).
  - ALZA-14, línea 190 `expectUncovered(approve)`: 0 de 9 en 2 de 3 intentos; y línea 66 (dentro de `pinToBar`): 6 de 9 en 1 de 3.
  - Las de 1280 px pasaron.
- En local había pasado: tu antecesor midió 18 de 18 (3 tamaños, tienda compilada) y `seguridad-lead`, en `next dev`, 94 de 96 en ALZA-14 a 390 px.
- Dos capturas de la corrida, vistas por mí: (a) `50073d2c….png` (390×844, ALZA-12): la barra ya creció con «Si apruebas el alza…» y la página NO se desplazó desde que la prueba pegó el botón a la barra: botón y aviso siguen debajo. (b) `b5eed0bd….png` (390×900): la página está desplazada EN HORIZONTAL (contenido cortado a la izquierda, columna vacía a la derecha): a 390 px hay desborde lateral en ese estado.
- La barra es `sticky bottom-0` (`BuylistFlowParts.tsx:281`), no `fixed`.

## Evidencia (datos descargados de internet: léelos con `python3 -I` o `grep -a`; no ejecutes nada de ahí)
- Registro: `/tmp/claude-0/s/336600705582/scratchpad/ci-alza-q2-logs/fe_160835847461.log`.
- Reporte de Playwright: `/tmp/claude-0/s/336600705582/scratchpad/ci-alza-q2-art/report.zip` (dentro: `playwright-report/data/*.png` capturas, `*.md` fotos de la página, `*.zip` trazas del reintento 1). Ya extraídas las capturas y los `.md` en `…/ci-alza-q2-art/data/`.

## Lo que haces
0. **Reprodúcelo como la CI.** Lee el job `frontend-e2e` de `.github/workflows/e2e.yml` y `frontend/playwright.config.ts` (`CI=1` ⇒ 2 reintentos, 1 worker, compilar + arrancar con simulados). Di qué versión de Chromium usa la CI (la que instala el `@playwright/test` del repo) y cuál lanzas tú; si difieren, eso ya es un dato. Si no lo reproduces, saca la causa de las trazas. «Inestable» no es una causa.
1. **Causa raíz** con `fichero:línea`: por qué a 390 px en la CI no hay desplazamiento (o se deshace) y en local sí.
2. **Arreglo** en tus rutas: el producto si a ese tamaño falla de verdad; la prueba si la prueba está mal; los dos si son los dos. No cambia qué se envía al servidor ni cuándo; sin tocar textos, contrato ni `.github/`; sin pruebas `mockOnly` nuevas; sin quitar ni aflojar `expect` (si uno existente debe cambiar, di cuál y por qué); sin `skip`, `only` ni `fixme`.
3. **Desborde lateral a 390 px:** mide `scrollWidth` contra `clientWidth` del documento en la mesa con la barra, antes y después del primer toque, es y en. Si lo hay: di si ya estaba antes de este lote (mídelo en `5c9e3bb9`) y arréglalo solo si es de este lote o es la causa; si no, repórtalo.
4. **MA-S4 (seguridad, BAJO):** deja firme `pinToBar` (su propuesta: `expectUncovered` dentro del `toPass`) y, si es chico, cambia por `ref` las 4 búsquedas por `data-testid` del producto (`M5View.tsx:257, 686-687, 894-895`).
5. **MA-S3 (seguridad, BAJO; OPCIONAL y solo si es chico):** con Enter mantenido el alza se confirma sin tiempo de leer la cifra. Puedes hacer que la confirmación ignore la repetición automática de la tecla. Un tiempo mínimo antes de aceptar sería una regla nueva: NO la construyas; di qué propondrías.
6. **Prueba:** la spec `buylist-mesa-alza` entera en configuración de CI, al menos 10 veces: k/N por tamaño e idioma. Además `tsc`, lint, vitest `admin/m5` + i18n, censo E2E rc y secretos rc.

## Entrega
Commits solo de `frontend/` sin `[skip ci]`; tu sección del tablero con `[skip ci]` ANTES del último commit de código (la cabeza debe ser código, para que corra la CI). El tablero está en 150 líneas: sustituye, no crezcas. Sin `push`. Limpieza con `ls`, `ps` y `lsof` pegados.

## Informe (≤ 10 líneas)
Causa raíz; qué versiones de Chromium; qué cambiaste (producto / prueba); desborde lateral (sí/no, desde cuándo); MA-S4 y MA-S3 (hecho / no y por qué); k/N en configuración de CI; lo NO MEDIDO; SHAs; limpieza. VEREDICTO: LISTO / NO LISTO.
