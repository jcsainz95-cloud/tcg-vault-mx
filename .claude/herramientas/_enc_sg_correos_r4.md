# Encargo: `seguridad-lead`, §CORREOS-RESUMEN — pasada CORTA sobre la ronda 4 (el aviso «antes de IVA y comisión» del correo y dos pruebas)

Eres un agente nuevo. Rol `seguridad-lead`: mides, atacas y dictas veredicto; no corriges. Lee primero ENTERO `/home/user/tcg-vault-mx/.claude/herramientas/_reglas_compuertas.md`.

## Qué se revisa
Copia compartida `/home/user/tcg-vault-mx/.claude/worktrees/correos-resumen`, rama `claude/correos-resumen`. La cabeza de CÓDIGO es `04fff3677c36a7102609aa30e8e20c9f6c8536b7` (encima puede haber un commit de tablero de `qa`, `[skip ci]`, que solo toca `docs/STATUS.md`: compruébalo). SOLO el diff `git -C <copia> diff 48090b3a 04fff367` (≈110 líneas): la enmienda 5 del contrato (línea 50 y CR-14), dos cadenas de `backend/src/modules/spend-alerts/spend-digest-sections.ts`, y en `backend/test/integration/correos-resumen.e2e-spec.ts` los dos `expect` del cierre, la comprobación nueva de CR-1 (COR-Q8) y la prueba nueva COR-T2. El resto del lote ya tiene tu veredicto sobre `112a0666` (sección `## Seguridad` del tablero): no lo repitas.

De dónde viene: calidad halló COR-Q7 (MEDIA): el correo manda al dueño a escribir un precio en «Override» y ese número es antes de IVA y de la comisión de cobro. COR-T2 es TUYO: ninguna prueba de conducta cuidaba el candado de la reserva del resumen.

## Tu carpeta
`/tmp/claude-0/s/336600705582/scratchpad/sg-correos4` (con `tmp` como `TMPDIR`); datos `/var/tmp/sg-correos4-pg`; puertos SOLO 63000-63499. UNA pila, solo servidor: NO compiles la tienda.

## Qué medir (k/N)
1. **Alcance:** fuera del texto, ¿cambió algo de `backend/src`? ¿`backend/prisma`? ¿alguna prueba previa perdió un `expect` que no sean los dos del cierre? ¿algún `skip`?
2. **El texto y el dinero:** ¿la frase es cierta según `backend/src/common/money.ts:662-671` y `:227-231`? ¿hay algún caso en que le mienta al dueño (precio final fijo, ajustes en cero, sellado)? ¿filtra cifras, ajustes o datos de alguien? ¿el correo sigue saliendo solo a quien debe?
3. **COR-T2:** ¿la prueba nueva cuida de verdad el candado? Quita el candado ⇒ roja (k/N); con él, verde y estable (≥ 5 corridas). ¿Le queda algún hueco (otro estado del día, más corridas, reintento)?
4. **COR-Q8:** la comprobación nueva de CR-1 usa el reloj de la base con ±60 s: ¿puede dar rojo falso o dejar pasar el defecto?
5. `./scripts/check-secret-defaults.sh` rc.

## Tablero e informe
Tu sección `## Seguridad` de `docs/STATUS.md` en la copia compartida (tope 150 líneas): SUSTITUYE lo de este lote, conserva compactos tus abiertos (COR-S3, S4, S5, S6, S7 y los de otros lotes), commit propio `[skip ci]` solo de esa ruta, con `git status` limpio antes de editar (calidad commitea la suya en la misma copia).
Informe (≤ 10 líneas): veredicto de seguridad y de calidad técnica, y si algo CONDICIONA publicar; cada punto con su k/N; hallazgos nuevos con id desde COR-S8 o COR-T3, severidad y rol dueño; NO MEDIDO; limpieza con `ps` y `lsof` pegados.
