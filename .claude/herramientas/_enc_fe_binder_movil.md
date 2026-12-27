# Encargo — `frontend` — BINDER-MOVIL-PRECIOS (lote chico propio)

Lee ENTERO antes de empezar: `/home/user/tcg-vault-mx/.claude/herramientas/_reglas_constructores.md` (26 líneas).

- Copia: `/home/user/tcg-vault-mx/.claude/worktrees/binder-movil` · rama `claude/binder-movil` · nace de lo publicado `7b2954e3e03adcee57ec6a965ed26569aad55cb8`. No escribas en la copia principal.
- Carpeta: `/tmp/claude-0/s/336600705582/scratchpad/fe-binder` (con su `tmp`) · puertos 63000-63499. No necesitas servidor ni base de datos: modo simulación.
- Tus rutas: `frontend/` y tu sección de `docs/STATUS.md`. ⛔ `backend/`, contrato, `frontend/src/lib/session.ts`, `frontend/src/lib/role.tsx`, `frontend/src/components/layout/AdminShell.tsx` y `frontend/src/app/[locale]/(admin)/admin/m1/M1View.tsx` (lo toca la publicación abierta, PR 230).

## Qué reportó el dueño (27-dic, desde su celular, con dos capturas)
Literal: «No sale en el binder de inventario en móvil el apartado de comprar y poner en bounty». Sus capturas: panel de una carta suelta en «Inventario (editar)», con «ALTA RÁPIDA» abierta y, debajo, la sección «Precios» PLEGADA con un «MOSTRAR» gris de 10 px a la derecha. No la reconoció como la entrada a «Compra» y al bounty.

## Lo que ya se leyó en lo publicado (compruébalo, no lo des por bueno)
- `frontend/src/app/[locale]/(admin)/admin/m1/VariantDrawer.tsx:228` `useState(isSuperAdmin)`: «Precios» nace abierta solo si al MONTAR el panel el rol ya es `super_admin`, y no se vuelve a mirar; `:374-384` el botón del título, con «Mostrar» / «Ocultar» en `font-mono text-[10px] … text-muted`.
- `frontend/src/components/master-set/VariantPriceConsole.tsx:442, 477, 518, 546`: los campos para escribir precios y todo el bloque de bounty se pintan solo con `isSuperAdmin`.
- Nada esconde por ancho: celular y computadora pintan lo mismo para la misma cuenta. El rol sale del usuario guardado en el navegador (`frontend/src/lib/role.tsx`, `frontend/src/lib/session.ts:118-127`).

## Criterios de aceptación (rojo primero)
1. Con la cuenta del dueño, a 390×844 y a 1280×800, al abrir el panel de una carta suelta «Precios» está ABIERTA y se llega a «Compra» y al interruptor de bounty. También si el rol llega DESPUÉS de montarse el panel (sesión que se resuelve tarde), salvo que la persona ya la haya plegado o abierto a mano: su toque manda. Rojo: el rol llega tarde y se queda plegada.
2. Plegada, en un celular se reconoce como algo que se abre: todo el renglón «Precios» se puede tocar, con zona de toque de al menos 44 px de alto y un indicador visible (no solo el rótulo gris de 10 px); conserva `aria-expanded` y un nombre accesible que diga «Precios». Rojo: quitar el indicador, o dejar la zona en menos de 44 px.
3. Con una cuenta que NO es la del dueño, al abrir «Precios» una línea dice, sin jerga, que el precio de compra y los bounties solo se cambian con la cuenta del dueño. Lo que esa cuenta puede hacer no cambia. Redáctala según lo que de verdad está restringido (cítalo con `fichero:línea`); es y en parejos; sin primera persona. Rojo: mostrarle la línea al dueño, o no mostrársela al operador.
4. Nada más cambia: mismas peticiones al servidor, mismos permisos, el sellado sigue sin sección «Precios», las gradeadas igual.

## Pruebas
- vitest del panel con el proveedor de rol REAL (sin simular `useRole`): dueño ⇒ abierta; operador ⇒ plegada y con la línea al abrir; rol tardío ⇒ se abre; toque manual respetado. Mutaciones rojas de cada criterio (k/N).
- Playwright en simulación (es y en) a 390×844 y 1280×800, con el selector de rol de la simulación (`tcg.role`): criterios 1 a 3. Capturas con datos inventados en `/tmp/claude-0/s/336600705582/scratchpad/binder-capturas` (esa carpeta NO se borra). Di cuántas pruebas `mockOnly` nuevas añades (el censo lo actualiza `devops`).
- `tsc`, lint, paridad de textos es/en, vitest completo de `admin/m1` y de `components/master-set`.

## Fuera de este lote (repórtalo como observación, no lo construyas)
- El rol guardado en el teléfono no se refresca hasta volver a iniciar sesión (`frontend/src/lib/api.ts`: solo `persistSession`, `getMe`, `updateMe` y `updateMyEmail` guardan el usuario; el refresco de token no). Di si lo confirmas, con `fichero:línea`.
- El orden de las secciones del panel y cualquier otra cosa que estorbe en el celular.

## Informe (máx. 20 líneas)
LISTO / NO LISTO; commits; por criterio qué mediste y k/N; textos nuevos es/en tal cual; pruebas existentes que cambiaste (`fichero:línea`, antes y después); observaciones; limpieza (`ps` y `lsof` resumidos).
