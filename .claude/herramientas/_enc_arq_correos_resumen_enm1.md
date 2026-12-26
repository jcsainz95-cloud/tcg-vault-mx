# Enmienda corta a §CORREOS-RESUMEN (anexo `docs/API_CONTRACT_CORREOS_RESUMEN.md`, commit `374d3d71`)

Rol `arquitecto` (sin Bash). Copia `/home/user/tcg-vault-mx/.claude/worktrees/correos-resumen`, rama `claude/correos-resumen`. ⛔ No escribas en la copia principal. Lee ENTERO el anexo (78 líneas) y su entrada §CORREOS-RESUMEN al final de `docs/DECISIONES.md` (solo sus últimas 12 líneas). El encargo original está en `/home/user/tcg-vault-mx/.claude/herramientas/_enc_arq_correos_resumen.md`.

El diseño se queda salvo tres casos que devuelvo. Decide tú; no te dicto la solución.

## 1. «Precios corregidos: N» no está en lo que el dueño aprobó
- La nota del otro chat ata «cambios de precio» a «Precios: mañana cambian N precios», que el propio anexo deja suelto. De «Precios corregidos» no dice nada.
- El anexo (§1, §2 «C. Corregidos», §5 C, §7) lo mete al lote y además: baja lo que el dueño ve de «la cuenta y los 10 mayores cortes del día» (`pricing/price-evidence.service.ts:876-899`, criterio aprobado de «Precios con evidencia») a «el mayor», cuando la entrada de DECISIONES reconoce que no se conoce pantalla que los liste; retira la prueba A20 (`price-evidence-rondaA.e2e-spec.ts:169-194`); y toca `price-evidence.service.ts`, que también tocan la publicación abierta hoy (PR 227) y la siguiente en fila.
- «Precios con evidencia» está apagada y con condiciones pendientes para encenderse: hoy ese correo no se manda, así que no es parte del ruido que el dueño pidió quitar.
- Vuelve a decidirlo de modo que el dueño no pierda la vista de lo que la revisión automática le cortó y que este lote no se mezcle con esa función.

## 2. Un bloque que no se puede leer deja al dueño sin ningún resumen
§3: «Si la lectura de A, B o C lanza ⇒ `failed`», con reintentos cada hora que fallarán igual. El resumen también lleva el gasto, las ventas y la línea operativa. Di qué recibe el dueño y quién se entera cuando un bloque lleva varios intentos fallando: tal como está, ese día no hay resumen y nadie lo sabe. No vale perder un bloque en silencio; tampoco retener todo en silencio.

## 3. El §4 descansa en dos valores que nadie puede leer
La variable de destinatarios en producción y qué buzón lee el dueño. Medido por el orquestador en el código: `DEFAULT_INTERNAL_TO` e `INTERNAL_NOTICE_CC` son dos buzones distintos del dominio de la tienda. Ya se le preguntó al otro chat a qué «Para» salieron los 13 avisos; si contesta, se te pasa. Mientras tanto, deja escrito: (a) qué pasa si la variable trae un buzón que no es ni el de omisión ni una cuenta de dueño; (b) el paso EXACTO con que el dueño comprueba en su tienda, tras publicar, que dejó de recibir el correo suelto y que la otra dirección lo sigue recibiendo (va a la PR).

## Dónde escribes
El mismo anexo (tope: 90 líneas y 12 KB; hoy 78 líneas y 9,922 B) y AÑADE renglones a la entrada §CORREOS-RESUMEN de `docs/DECISIONES.md` (no reescribas los que hay). No borres encabezados ni pegues dos líneas en una. Sin direcciones de correo ni nombres de personas. Cada nombre de código que cites, compruébalo con Grep.

## Informe (≤ 6 líneas)
Qué decidiste en 1, 2 y 3 y por qué; qué secciones cambiaste; cómo queda la lista cerrada de `expect`; preguntas al dueño con su defecto (máximo 3 en total); lo NO comprobado.
