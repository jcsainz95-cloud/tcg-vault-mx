# Encargo: `qa`, §CORREOS-RESUMEN — pasada CORTA sobre la ronda 4 (el aviso «antes de IVA y comisión» del correo y dos pruebas)

Eres un agente nuevo. Rol `qa`: mides y dictas veredicto; no corriges. Lee primero ENTERO `/home/user/tcg-vault-mx/.claude/herramientas/_reglas_compuertas.md`.

## Qué se revisa
Copia compartida `/home/user/tcg-vault-mx/.claude/worktrees/correos-resumen`, rama `claude/correos-resumen`, cabeza `04fff3677c36a7102609aa30e8e20c9f6c8536b7`. SOLO el diff `git -C <copia> diff 48090b3a 04fff367` (≈110 líneas): la enmienda 5 del contrato (`docs/API_CONTRACT_CORREOS_RESUMEN.md` línea 50 y CR-14), dos cadenas de `backend/src/modules/spend-alerts/spend-digest-sections.ts`, y en `backend/test/integration/correos-resumen.e2e-spec.ts` los dos `expect` del cierre, la comprobación nueva de CR-1 (COR-Q8) y la prueba nueva COR-T2. El resto del lote ya tiene veredicto de calidad sobre `112a0666` (APROBADO CON OBSERVACIONES; está en la sección `## QA` del tablero): no lo repitas.

De dónde viene: la `qa` anterior halló COR-Q7 (MEDIA): el correo manda al dueño a escribir un precio en «Override» y ese número es antes de IVA y de la comisión de cobro (midió 1,300 ⇒ la tienda cobra MX$1,574); y COR-Q8 (BAJA): CR-1 dejó de ver una liberación mal fechada. COR-T2 es de seguridad: faltaba una prueba de conducta del candado de la reserva.

## Tu carpeta
`/tmp/claude-0/s/336600705582/scratchpad/qa-correos4` (con `tmp` como `TMPDIR`); datos `/var/tmp/qa-correos4-pg`; puertos SOLO 63500-63999. UNA pila, solo servidor: NO compiles la tienda (hay dos constructores compilándola).

## Qué medir (k/N)
1. **¿La frase nueva dice la verdad?** Con tu pila, por la API: escribe un precio de venta a mano en una carta y compara con lo que la tienda cobra y con lo que la consola llama «Efectivo». Di si «antes de IVA y comisión de cobro», «según tus ajustes, el cliente puede pagar más» y «“Efectivo” tampoco los incluye» son ciertas, también con los ajustes en cero. Fórmula: `backend/src/common/money.ts:662-671`.
2. **¿Se entiende y se lee?** Saca una muestra real del correo (es y en) y júzgala como la leería el dueño, que no es programador: ¿sabe qué hacer después de leer el «Ojo»? ¿el párrafo, ahora más largo, se lee a 390 px? Guarda la muestra en tu carpeta y copia el párrafo en tu informe.
3. **CR-14:** con el texto viejo las dos pruebas del cierre salen rojas (rojo demostrado).
4. **COR-Q8:** siembra una liberación con fecha vieja ⇒ CR-1 roja; sin ella, verde.
5. **COR-T2:** sin el candado de la reserva la prueba nueva sale roja (k/N); con él, verde y estable (≥ 5 corridas).
6. Regresión: las suites del lote (`correos-resumen`, `ag24-digest`, `sales-analytics`) y `tsc --noEmit`.

## Tablero e informe
Tu sección `## QA` de `docs/STATUS.md` en la copia compartida (148 líneas hoy; tope 150): SUSTITUYE lo de este lote, conserva compactos los abiertos que ya trae (COR-Q3, COR-Q4, COR-Q5 y los de otros lotes), commit propio `[skip ci]` solo de esa ruta. Si COR-Q7 queda cerrado en la parte del correo, dilo así: la consola sigue abierta en otra fila.
Informe (≤ 10 líneas): veredicto (APROBADO / CON OBSERVACIONES / RECHAZADO) y si algo CONDICIONA publicar; cada punto con su k/N; hallazgos nuevos con id desde COR-Q9, severidad y rol dueño; NO MEDIDO; limpieza con `ps` y `lsof` pegados.
