# Encargo: `qa`, §MESA-VERSION segunda vuelta — medir SOLO lo que cambió tras tu veredicto (módulo `buylist`: dinero)

Rol `qa`. NO corriges código. Escribes SOLO tu sección `## QA` de `docs/STATUS.md`. Antes de nada lee ENTERO `/home/user/tcg-vault-mx/.claude/herramientas/_reglas_compuertas.md`.

## Dónde
- Copia compartida `/home/user/tcg-vault-mx/.claude/worktrees/mesa-version`, rama `claude/mesa-version`. Cabeza a medir: en el mensaje de arranque. **Tu diff es `git diff 283eed786e5750f555b0f6b39285d651d395483a <cabeza>`** (sin `docs/STATUS.md`): `283eed78` ya tiene veredicto de calidad (APROBADO CON OBSERVACIONES, hoy) y NO se vuelve a medir entero.
- Tu carpeta `/tmp/claude-0/s/336600705582/scratchpad/qa-mesa2`; datos `/var/tmp/qa-mesa2-pg`; puertos: los del mensaje de arranque. UNA pila (API + tienda compilada sin simulación + Postgres + Redis). Capturas: `/tmp/claude-0/s/336600705582/scratchpad/mesa-capturas-qa` con nombres `vuelta2-*` (no borres las que hay).

## Qué cambió
El veredicto anterior dejó MV-Q6 y MV-Q7 (medias) y MV-Q8 (baja). El arquitecto añadió al contrato (`docs/API_CONTRACT_MESA_VERSION.md`, apartado «Tras las compuertas») las reglas 9 y 10 y los criterios 17 y 18; `backend` y `frontend` las construyeron. Además `backend` arregló una prueba que dependía del minuto en que corre (`mesa-version.e2e-spec.ts`, S6).

## Paso 0 (si falla, PARA e informa)
`tsc` de servidor y de tienda 0; `mesa-version.e2e-spec` 3 de 3 corridas; `patron-compra` y `no-llego-aprobada`; vitest de `admin/m5` y del portal `buylist/requests`; paridad de claves es/en; censo E2E rc=0. Lee el diff ENTERO: ¿toca algo que no sea lo de abajo? Lista cada archivo y di si está justificado.

## Lo que mides (k/N; navegador real contra TU pila, es y en, 390 y 1280)
1. **MV-Q7 cerrado (regla 9, criterio 17):** obtén la marca en `on`; antes de enviar: (a) cambia el modo a `off` y a `shadow`; (b) haz que aparezca precio para esa versión; (c) lo mismo en una «No llegó» reaparecida; y tu vía de la otra vez (solicitud creada en `off`, cotización que aparece entre el aviso y el envío). En pantalla: no se guarda nada, se lee la frase EXACTA del contrato, vuelve el desplegable «Por qué baja» y la fila queda sin su aviso; el vendedor no recibe correo ni ve nada en su portal. Después de eso, «Aprobar al pactado» ¿lleva a un resultado que se entiende? Y el camino feliz sigue igual: marca ⇒ monto ⇒ `version_mismatch`, nota en correo y portal, tope = lo tecleado.
2. **MV-Q6 cerrado (regla 10, criterio 18):** desde «Por pagar», por «Aprobar al pactado» y por «Bajar precio»: sale el aviso de página con el folio y el botón «Ir a «Verificando»», la pestaña NO cambia sola y el botón lleva a la solicitud. Desde «Verificando» y desde las demás pestañas: igual que antes de esta vuelta. ¿El aviso se queda lo suficiente para leerlo?, ¿se anuncia a un lector de pantalla (si no puedes medirlo, NO MEDIDO)?
3. **MV-Q8 cerrado:** en el panel con la marca, «Nota para el vendedor (opcional)» queda ANTES de «Enviar propuesta» a 390 y a 1280. El panel SIN la marca: ¿cambió algo respecto de `283eed78`? (captura de antes y después).
4. **Nada más cambió:** con las mismas entradas, `283eed78` (segunda instancia SOLO del backend) y la cabeza dan los mismos estados y centavos en: aprobar lo declarado, aprobar una versión menor, «Bajar precio» sin la marca, rechazar, «No llegó», (A) y (B) de tu vuelta anterior. Una llamada a `revise-price` sin `manualPrice` responde EXACTAMENTE como antes.
5. **Pruebas:** ¿17 y 18 tienen prueba que falle si se rompen? 2 mutaciones tuyas en TU carpeta (una de servidor, una de pantalla). La prueba S6: ¿sigue comprobando que cada correo trae su plazo?

## Añadido tras construir (contrato, líneas 80 a 86: léelas antes de medir)
6. **Regla 11, criterio 19 (nuevo, solo pantalla):** tras el `409` de la regla 9, «Enviar propuesta al vendedor» queda deshabilitado mientras el panel siga montado; cambiar monto, motivo, nota o versión no lo reactiva ni borra la frase; hubo 1 solo envío. «Cancelar» sigue activo; al reabrir «Bajar precio» es el panel normal que, con monto válido y versión elegida, envía sin `manualPrice`. es y en, 390 y 1280. ¿Se entiende qué hacer después?
7. **Precisión del 17(b) (línea 83):** «aparece precio ⇒ `409`» vale donde la referencia se lee viva; si la cotización congeló «sin precio» para esa versión, un precio posterior no le llega y el envío sigue siendo salida a mano (`200`, `version_mismatch`). Mide los DOS casos y di si el servidor hace lo que dice esa línea. El arquitecto solo LEYÓ que salir de `on` da `409` también con «sin precio» congelado (salvo versión ya guardada a mano): mídelo.
8. **Sin decisión, a tu juicio:** la frase del tope («Lo que envíes queda como tope de esta carta: después solo se puede bajar.») sigue debajo de los botones; la nota ya va antes. ¿Estorba o se pierde a 390?

## Entrega
Tu sección `## QA`: sustituye, no crezcas (tope 150 líneas; `bash scripts/check-doc-size.sh` rc=0). Commit `[skip ci]` SOLO de esa ruta, sin `push`. Di de MV-Q6, MV-Q7 y MV-Q8: CERRADO o SIGUE, con su medida. Hallazgos nuevos desde `MV-Q10`. No pierdas los ids abiertos de tu sección. Limpieza con `ls`, `ps` y `lsof` pegados.

## Informe (≤ 10 líneas)
VEREDICTO de la cabeza nueva (APROBADO / CON OBSERVACIONES / RECHAZADO) y si algo condiciona publicar; paso 0; puntos 1 a 8 con k/N; hallazgos nuevos; lo NO MEDIDO; SHA de tu commit; limpieza.
