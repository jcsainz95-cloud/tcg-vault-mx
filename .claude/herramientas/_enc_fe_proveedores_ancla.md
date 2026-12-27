# Encargo: `frontend`, §PROVEEDORES-ANCLA (turno 11) — la pantalla (criterio 13 y textos; módulo de DINERO)

Eres un agente nuevo. Rol `frontend`. Lee primero ENTERO `/home/user/tcg-vault-mx/.claude/herramientas/_reglas_constructores.md`.

## De dónde viene
El dueño (no es programador) compra cartas a tiendas aliadas en «Proveedores» (`/admin/proveedores`). Dijo (`/home/user/tcg-vault-mx/HECHOS.md:287`, `:341`): «No, no voy a pagar más de mercado» y «Tope de oferta = 100 % de mercado». Con «Precios con evidencia» en «Activa», el servidor ya topa contra el **precio comprobado** cuando es menor que el mercado, y pausa lo automático cuando la carta no tiene precio comprobado. Falta que la pantalla lo diga con verdad: hoy llama «mercado» a todo.

## Dónde
Copia `/home/user/tcg-vault-mx/.claude/worktrees/proveedores-ancla`, rama `claude/proveedores-ancla`, cabeza `f5af47d42ada70711b745ec2900426d05a4abdf3` o posterior (un `backend` puede estar commiteando a la vez en `backend/` y en su sección del tablero: no es tuyo). Tu carpeta: `/tmp/claude-0/s/336600705582/scratchpad/fe-prov` (con `tmp` como `TMPDIR`); puertos SOLO 61500-61999. Capturas (datos inventados) en `/tmp/claude-0/s/336600705582/scratchpad/prov-capturas` (esa carpeta NO se borra).

## Contrato
`docs/API_CONTRACT_PROVEEDORES_ANCLA.md` (80 líneas; léelo ENTERO). Lo tuyo: §2 «Forma» (campos nuevos solo de admin), §3 (lo que ya está en curso cuando el número cambia), **§4 (tabla de textos es/en: van exactos)**, criterio 13 y §6 «frontend».
- Campos nuevos que manda el servidor (compruébalos en `backend/src/modules/supply/supply-views.ts`, `supply-request.service.ts` y `supply-suggest.service.ts`, no de memoria): `priceBasis` (`'market' | 'checked' | 'unchecked'`; en sugeridas publicadas, `null`) en la consulta de precio, solicitudes, ofertas y sugeridas; `capCents` en ofertas; `capNowCents` en acuerdos; `skipReason:'unverified'`; con `market_jump` leída en «Activa», `unitCents:null`.
- Errores nuevos: `422 ABOVE_CHECKED_CAP`, `422 NO_CHECKED_PRICE`, y `409 QUARANTINED` con `details.skipReason:'unverified'` al publicar a mano.
- Archivos: `frontend/src/app/[locale]/(admin)/admin/proveedores/RequestsTab.tsx` (277 líneas; `:107-112`, `:176`, `:229-255`), `OffersTab.tsx` (`:69-76`), `PurchasesTab.tsx`, `SuggestionsTab.tsx` (`:262-270`), `frontend/src/lib/api/suppliers.ts`, `frontend/src/lib/api/supply-suggestions.ts`, sus simulados y tipos, `messages/{es,en}.json` bajo `admin.suppliers.` y `supplier.errors`.

## Lo que tiene que quedar cierto en pantalla
1. Con `checked`: ninguna fila, formulario, oferta ni sugerida llama «mercado» al precio comprobado (criterio 13); el porcentaje se lee «del precio comprobado»; los avisos y errores de tope son los nuevos.
2. Con `unchecked`: el alta solo deja precio fijo y lo explica (`create.unchecked`); la fila dice «sin precio comprobado»; los avisos de tope de hoy siguen (ahí el tope sí es el mercado).
3. Con `market` (y siempre en «Apagada» y «Vigilando»): todo igual que hoy.
4. Oferta sobre el tope comprobado: «Aceptar» apagado y su aviso. Acuerdo con `capNowCents`: la línea `purchases.capNow`. Sugerida `unverified`: su motivo; publicada: «referencia al publicar».
5. El portal de la tienda aliada NO cambia ni recibe nada nuevo.

## Etapas (commit al cerrar cada una; rojo primero)
1. Tipos, cliente y simulado (que el simulado dé las MISMAS formas y códigos que el servidor: compáralos leyendo el servidor).
2. Solicitudes y alta. 3. Ofertas y acuerdos. 4. Sugeridas y ajustes. 5. Textos es/en (paridad de claves) y errores.
6. Navegador en modo simulado, es/en a 390 y 1280: una prueba por caso de la lista de arriba, con capturas. Sin `RegExp` armados con argumentos de función; sin esperas fijas salvo las que sean el gesto. Si una prueba nueva usa `mockOnly`, dilo (el censo lo actualiza `devops`).

## Medir
vitest de `admin/proveedores`, `lib` e `i18n`; `tsc --noEmit` y lint en 0; claves es/en iguales; los textos de §4 exactos (compáralos con un guion, no a ojo); navegador k/N con `--retries 0`; una mutación por cada punto 1 a 4 (p. ej. usar siempre `marketLabel`) que deje rojo.

## Tablero e informe
Tu sección de `docs/STATUS.md` (tope 150, sustituye) según las reglas; último commit de código y sin `[skip ci]`. Sin `push`.
Informe (≤ 16 líneas): veredicto, SHAs en orden, k/N, pruebas existentes cambiadas con `fichero:línea`, POR RATIFICAR (p. ej. si algún caso no tiene texto en §4), NO MEDIDO, ruta de capturas, limpieza con `ps` y `lsof`.
