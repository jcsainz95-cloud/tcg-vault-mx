# Encargo: `backend`, §CORREOS-RESUMEN — ronda 2: lo que decidió la enmienda 3 del contrato (CHICO)

Rol `backend`. Copia `/home/user/tcg-vault-mx/.claude/worktrees/correos-resumen`, rama `claude/correos-resumen`, cabeza `486c2cfe1746709af00b56ed845040eaf5abf89e` (lo construido hasta `ee1088bb` + la enmienda 3). ⛔ No escribas en `/home/user/tcg-vault-mx` (copia principal). Reglas duras: `/home/user/tcg-vault-mx/.claude/herramientas/_reglas_constructores.md` (léelas ENTERAS).
Tu carpeta: `/tmp/claude-0/s/336600705582/scratchpad/be-correos2` (con su `tmp` como `TMPDIR`). Datos de Postgres: `/var/tmp/be-correos2-pg`. Puertos: SOLO 63000-63499. Hay otro agente pesado en la máquina (compila la tienda): corre SOLO las suites de este encargo, nunca la integración completa.

## Contrato (del arquitecto; no lo edites)
`docs/API_CONTRACT_CORREOS_RESUMEN.md` (95 líneas: léelo ENTERO). Lo nuevo de la enmienda 3: §2 A y C, §3 «Ventas ilegibles», §5 (orden, «El otro», límite del negocio, renglón de ventas, bloque recuperado), §7 (CR-2, CR-6, CR-10 y la lista cerrada) y §8. Lo ya construido por el `backend` anterior: `git -C <copia> log --oneline aa2bdd9e..ee1088bb` (9 commits). Lee su código antes de tocarlo: `backend/src/modules/spend-alerts/spend-digest.service.ts` (líneas 96-260), `spend-digest-sections.ts` (214 líneas, por tramos) y `spend-alert.mail.ts:287-345`.

## Etapas (rojo primero; commitea al cerrar cada una)
1. **Candado de sellados.** Hoy `backend/test/sealed-display-guard.spec.ts` da 1 roja: reprodúcela y pega su mensaje. Borra SOLO la entrada de `ALLOWLIST` de `:295-300` (la línea de `price-review.service.ts` que el lote quitó). ⛔ No añadas entradas ni toques otras. Verde después.
2. **«El otro» (§5 A, CR-2).** Con 6 liberados: `El otro también quedó publicado.` / `The other one was published too.`; con 7 o más queda como está. Prueba nueva en `backend/test/integration/correos-resumen.e2e-spec.ts` (rojo: «Los otros 1»), en español e inglés.
3. **Ventas ilegibles con 0 alertas (§3, §5, CR-10).** Intentos 1 y 2 ⇒ `failed`; desde el 3 ⇒ sale con lo demás (o solo con el aviso) y `sent`, con el renglón EXACTO del §5 en los dos idiomas; sin marca ni recuperación; con alertas, igual que hoy. Pon al día el comentario de cabecera del servicio. Prueba CR-10 como la escribe el §7 (rojo: `failed` sin correo), más el caso «solo el aviso». `AN-B-18b` (`backend/test/integration/sales-analytics.e2e-spec.ts:405`) debe seguir verde SIN tocarse.
4. **Medición.** Unitarias completas del backend (0 rojas; hoy 12101/12102); e2e `correos-resumen`, `freno-precio`, `card-show-recupera`, `sales-analytics`, `ag24-digest`, `sdx-c1-jobs`, `sdx-d2g-watch`; `tsc --noEmit`; lint de lo tocado. Mutaciones (k/N): «El otro», CR-10 (dos formas de romperlo) y la entrada del candado (repuesta ⇒ roja).

## Límites
- Solo lo de arriba. ⛔ No cambies nada más de lo ya construido: si ves un defecto, va como HALLAZGO en tu informe. ⛔ `pricing/price-evidence.*`, `.env.example`, `frontend/`; `backend/prisma` IDÉNTICO a `279efabb`.
- Ningún `expect` EXISTENTE (anterior al lote) cambia en esta ronda, salvo borrar la entrada del candado. Las pruebas del propio lote (`correos-resumen.*`) sí se amplían.
- Dinero en centavos enteros. Datos de prueba inventados; ⛔ direcciones reales (constantes o dominios `.test`).
- `./scripts/check-secret-defaults.sh` rc=0.
- Tablero: tu sección de `docs/STATUS.md` (hoy 149 líneas; tope 150: SUSTITUYE, no añadas), commit propio con `[skip ci]` y solo esa ruta; tu ÚLTIMO commit es de código, sin `[skip ci]`.

## Informe (≤ 10 líneas)
SHAs por etapa; el rojo de cada una (mensaje); k/N de cada suite y de las mutaciones; `expect` existentes cambiados (debe ser solo la entrada del candado, con `fichero:línea`); HALLAZGOS; POR RATIFICAR; NO MEDIDO; limpieza (salidas de `ps` y `lsof` resumidas).
