# Encargo — `frontend` — §MESA-VERSION, regla 11 (criterio 19): tras el `409` de la regla 9 el panel ya no envía

Mesa de compra (`/admin/m5`, pantalla de DINERO). Cambio chico y solo de pantalla; sin texto nuevo; el servidor no cambia. Antes de nada lee ENTERO `/home/user/tcg-vault-mx/.claude/herramientas/_reglas_constructores.md` y, del contrato de tu copia `docs/API_CONTRACT_MESA_VERSION.md`, las líneas 66 a 86 (apartado «Tras las compuertas»: reglas 9, 10 y 11, criterios 17 a 19).

## Qué pasa hoy (leído por el orquestador)
En el panel «Bajar precio» (`RevisePricePanel`, `frontend/src/app/[locale]/(admin)/admin/m5/BuylistReviewActions.tsx`), cuando el envío con la marca recibe `409` con `details.reason === 'MANUAL_PRICE_NOT_APPLICABLE'`, la pantalla quita la marca, recarga, deja el panel abierto y enseña la frase `errors.manualNotApplicable`. Pero el monto tecleado sigue en el campo, vuelve el desplegable de motivo y «Enviar propuesta al vendedor» sigue activo: un segundo toque manda una baja normal (sin `manualPrice`) con el motivo por defecto. Además, teclear en el monto borra la frase (`setError(null)`).

## Qué debe verse (regla 11, literal del contrato)
Tras ese `409`: la frase visible, «Enviar propuesta al vendedor» deshabilitado mientras el panel siga montado; cambiar monto, motivo, nota o versión NO lo reactiva ni borra la frase. «Cancelar» sigue activo y cierra. Al abrir otra vez «Bajar precio», es el panel normal (desplegable; envía sin `manualPrice`).

## Pruebas
- Primero el «Rojo» del criterio 19, en vitest, contra el código de hoy: (a) botón activo tras el `409` y el segundo toque manda una baja sin `manualPrice`; (b) teclear borra la frase. Después en verde. Hubo 1 solo envío.
- Pruebas existentes: NINGUNA cambia (la de `M5View.mesa-version.test.tsx:322-342` sigue válida). Ningún `expect` quitado, ningún `skip`/`only`.
- Navegador con la tienda simulada, es y en: el criterio 19 entero (deshabilitado también tras cambiar monto, motivo y nota; «Cancelar» y reabrir ⇒ con monto válido y versión elegida, envía). Hazlo AMPLIANDO la prueba MESA-17 que ya existe en `frontend/e2e/buylist-mesa-version.spec.ts` (más aserciones, misma prueba): el censo E2E ya está actualizado en 209 y no debe cambiar. Si no puedes evitar una llamada `mockOnly(` nueva, dilo en el informe (nunca `--update`).
- Medidas: `tsc` 0, lint 0, vitest de `admin/m5`, Playwright de la spec de la mesa, `./scripts/check-e2e-skip-census.sh` rc=0.

## Fuera
Todo lo demás: textos, servidor, contrato, la frase del tope (sigue debajo de los botones: sin decisión), las reglas 9 y 10 ya construidas. Si ves algo más, al informe como POR RATIFICAR.

## Entrega
- Commit(s) solo en `frontend/`; tu sección de `docs/STATUS.md` solo si hace falta (tope 150 líneas; ese commit con `[skip ci]`). Sin `push`.
- Capturas `vuelta3-*` en `/tmp/claude-0/s/336600705582/scratchpad/mesa-capturas` (no borres las que hay).
- Limpieza: tus procesos por PID (busca también `next-server` con `ps`), tu carpeta borrada (`rm -rf` con ruta literal, sin barra final), con `ls`, `ps` y `lsof` pegados.

## Informe (≤ 8 líneas)
VEREDICTO; rojo previo y verde del criterio 19 (k/N); navegador es/en; medidas; pruebas existentes tocadas (debe ser ninguna); censo rc; POR RATIFICAR; NO MEDIDO; SHAs; limpieza.
