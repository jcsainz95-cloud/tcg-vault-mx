# Encargo: `frontend`, BM-Q1 — lo que el cliente escribe antes de que cargue la página no se pierde (buscador del celular)

Eres un agente nuevo. Rol `frontend`: tus rutas son `frontend/`, `docs/DESIGN_SYSTEM.md`, `docs/mockups/` y tu sección `## Frontend` de `docs/STATUS.md`. Nada fuera de ahí. ⛔ `backend/`, `scripts/`, contratos.

## Dónde
Copia `/home/user/tcg-vault-mx/.claude/worktrees/buscador-q1`, rama `claude/buscador-antes-de-cargar`, cabeza de partida `666b4f01` (el buscador fijo del celular ya construido y aprobado, PR 220, todavía sin publicar). Editas y commiteas en esa copia (nadie más la usa). Todo lo que EJECUTES usa TU carpeta `/tmp/claude-0/s/336600705582/scratchpad/fe-q1` y puertos SOLO 63000-63499. No dejes nada sin versionar en la copia (ni `node_modules`, ni `.next`).

## El hallazgo (de `qa`, literal)
> BM-Q1 MEDIA (frontend; NO bloquea): lo escrito en el campo antes de que cargue el JavaScript se borra al cargar y Enter ya no busca, 10/10 con los `.js` retenidos (`HeaderSearch.tsx:28-31`).

Contexto leído por el orquestador (compruébalo): `frontend/src/components/layout/HeaderSearch.tsx` (93 líneas) guarda el texto en `const [draft, setDraft] = useState('')` (`:22`) y al montar corre `setDraft(boundTerm ?? '')` (`:24-26`); el `<input>` es controlado (`value={draft}`, `:72`). El puente con Comprar es `frontend/src/lib/header-search.ts` (47 líneas). En un celular con red lenta el HTML llega antes que el JavaScript: el cliente toca el campo y escribe; cuando la página termina de cargar, lo escrito desaparece.

## Qué construyes (lo mínimo)
1. Lo que el cliente escribió en el campo ANTES de que la página termine de cargar se conserva al cargar: el campo sigue enseñándolo, aparece la ✕, y lo que teclee después se suma a lo anterior («Pik» antes + «achu» después = «Pikachu»), sin perder el foco ni el teclado.
2. Con ese texto, Enter busca: fuera de Comprar navega a `/{locale}/catalog?q=…`; en Comprar filtra ahí mismo como si lo hubiera escrito después de cargar (conserva pestaña, orden y filtros).
3. Sin regresiones: si NO escribió nada antes de cargar, todo queda como hoy (en Comprar el campo enseña el término de la URL; la ✕ borra solo el término; los dos campos enseñan lo mismo). Si la URL trae `?q=…` Y además escribió antes de cargar, gana lo que escribió el cliente.
4. Sigue funcionando sin JavaScript (formulario con `action` y `name="q"`), sin salto visual al cargar y sin `useSearchParams` en la barra.
⛔ Fuera de alcance: rediseñar la barra, el menú o FILTROS; el campo de dentro de FILTROS; BM-S2 (Enter en la página de pago) y BM-Q2 (páginas sin barra).

## Pruebas (rojo primero)
- Paso 0: REPRODUCE el fallo sobre `666b4f01` y dime cómo (k/N). Si no lo reproduces, PARA y dímelo.
- Playwright a 390×844 con los `.js` de la página retenidos (interceptando la ruta), en Inicio y en Comprar: escribir, soltar los `.js`, y afirmar que el texto sigue, que la ✕ aparece, que lo tecleado después se suma, y que Enter busca (URL con `q`, resultados). Debe quedar ROJA sin tu arreglo y VERDE con él. Procura que corra sin `mockOnly` ni ningún `skip`; si no se puede, dime su nombre EXACTO (el censo de saltos lo actualiza `devops`; ⛔ no toques `scripts/`).
- vitest del componente para la misma regla si se puede simular (HTML del servidor + valor ya escrito + hidratar).
- Ninguna prueba EXISTENTE se cambia para que pase. Si alguna cambia, dime `fichero:línea`, antes y después, y por qué.

## Mide al final (k/N)
Tu prueba nueva 10 de 10 seguidas; vitest de lo tocado y la batería completa de `frontend`; `tsc --noEmit`; eslint de lo tocado; `next build` (UNA compilación a la vez en la máquina: antes comprueba `pgrep -fc 'next/dist/bin/next'` = 0); los Playwright de la barra, Inicio, Comprar, carrito y checkout (`header-search-mobile.spec.ts`, `header-cart-mobile.spec.ts` y los de catálogo), y la «medición encendida» (`measurement-on.spec.ts`) si tu cambio toca el alto o el orden de carga.

## Reglas duras
- Entorno PROPIO limpio: `env -i PATH="$PATH" HOME="$HOME" …` más un archivo tuyo con valores inventados. ⛔ copiar el entorno de la sesión o de otros procesos; ⛔ usar, listar o imprimir llaves del entorno de la sesión (las hay reales). Nada contra la tienda real ni contra internet: solo tu pila local con datos de prueba.
- ⛔ `npm ci` / `npm install`: copia `node_modules` con `cp -a` desde `/home/user/tcg-vault-mx/frontend/node_modules` (840 MB) a TU carpeta y trabaja sobre un `git archive` para EJECUTAR. Chromium ya está instalado: ⛔ `playwright install`; Playwright con `--trace off`.
- No detengas procesos que no arrancaste; los tuyos, por PID. Disco: no pases de 5 GB.
- ⛔ `rev` en tuberías; ⛔ `grep -rn` sobre todo el árbol; ⛔ Read completo de archivos de más de 120 líneas (Grep y Read con offset/limit); ⛔ abrir enteros `frontend/messages/es.json`, `frontend/messages/en.json`, `frontend/src/lib/api.ts`, `fixtures.ts`.
- Git en la copia: ⛔ `--amend`, `add .` / `-A`, `commit -a`, `reset`, `stash`, `rebase`, `push` (sube el orquestador). DOS commits, en ESTE orden: (1) tu sección `## Frontend` de `docs/STATUS.md` (tope 150 líneas: SUSTITUYE tu parte, no añadas líneas ni toques las secciones de `qa` y `seguridad-lead`; `bash scripts/check-doc-size.sh` rc=0), con `[skip ci]` y `git commit -m "…" -- docs/STATUS.md`; (2) AL FINAL, código y pruebas (archivos nuevos: antes `git add <ruta exacta>`; `git commit -m "…" -- <rutas>`), SIN `[skip ci]`, con mensaje que describa el diff. Firma con la línea `Co-Authored-By` de tu propio modelo y `Claude-Session: https://claude.ai/code/session_01S6V7FxVDCBhLduwdp4Jv4R`.
- No afirmes nada que no mediste: comando o `fichero:línea`, o NO MEDIDO; lo repetido como k/N.
- Es un arreglo chico y con prisa: no amplíes el alcance. Si algo no se puede cumplir tal cual, hazlo de la forma más cercana y dímelo como POR RATIFICAR.
- Al terminar: procesos detenidos, tu carpeta `fe-q1` borrada (`rm -rf` con ruta literal y sin barra final), comprobado con `ls`; `git status --ignored` limpio en la copia.

## Informe (≤12 líneas)
Cómo reprodujiste el fallo (k/N); qué cambiaste (archivos y por qué se borraba); cada punto de «Qué construyes» con su medida (k/N); pruebas nuevas (nombre exacto; si llevan `mockOnly` o `skip`); pruebas existentes cambiadas (`fichero:línea`); POR RATIFICAR; lo NO MEDIDO; los dos SHA; limpieza hecha.
