# Encargo: `seguridad-lead`, §MESA-VERSION — la mesa de compra paga la versión que de verdad llegó (módulo `buylist`: toca dinero)

Rol `seguridad-lead` (tech lead + ataque + defensa) sobre el diff y las rutas tocadas. NO corriges código. Escribes SOLO tu sección de `docs/STATUS.md`, con veredicto de SEGURIDAD y de CALIDAD. Antes de nada lee ENTERO `/home/user/tcg-vault-mx/.claude/herramientas/_reglas_compuertas.md` (reglas duras; 28 líneas).

## Dónde
- Copia compartida `/home/user/tcg-vault-mx/.claude/worktrees/mesa-version`, rama `claude/mesa-version`. Cabeza a medir, base del lote y lo publicado: vienen en el mensaje de arranque. El diff del lote es `git diff <base del lote> <cabeza>`; la rama trae además otros lotes ya revisados que esperan publicación (no son tu encargo).
- Tu carpeta `/tmp/claude-0/s/336600705582/scratchpad/sg-mesa`; datos de Postgres `/var/tmp/sg-mesa-pg`; puertos SOLO 61500-61999. UNA sola pila; compila la tienda solo si un ataque lo necesita (hay otra revisión en la máquina).

## Qué es
Dos cambios en la compra de cartas a clientes (`backend/src/modules/buylist/buylist.service.ts`, +326/-33; `admin-buylist.controller.ts`; `buylist-flujo-mail.templates.ts`; pantalla `frontend/src/app/[locale]/(admin)/admin/m5/`). **(A, solo modo `on`)** si la versión que llegó no tiene precio, «Bajar precio» (`POST /admin/buylist/items/:itemId/revise-price`) acepta el monto TECLEADO por quien atiende: siempre menor que lo ofertado, queda como tope y el vendedor decide. **(B, todos los modos)** la línea comprada y marcada «No llegó» que sí llega («reaparecida») se trata como no vista: si lo llegado vale menos, aprobar abre una baja al vendedor en vez de pagar lo declarado. Además `pay-spei` ahora relee la baja viva DENTRO de su transacción (regla 8i). Contrato: `docs/API_CONTRACT_MESA_VERSION.md` (66 líneas; léelo ENTERO). Sin migración.

## Paso 0 (si falla, PARA e informa)
`tsc` de servidor 0; `mesa-version.e2e-spec`, `patron-compra.e2e-spec`, `no-llego-aprobada.e2e-spec` y `buylist-pay-verdicts`: k/N. `git diff <lo publicado> <cabeza> -- backend/prisma` vacío.

## Lo que atacas y mides (k/N en cada uno)
1. **Pagar de más por cualquier orden de actos.** Sobre una línea reaparecida y sobre una con monto tecleado: repetir, rechazar, «No llegó» otra vez, dejar vencer, aceptar y volver a marcar, cambiar el modo a `off` o `shadow` DESPUÉS de proponer, aprobar por lote, reenviar con otra versión. En ningún camino queda `approvedPriceCents` mayor que lo que vale lo llegado sin el «sí» del vendedor, ni mayor que lo ofertado. Lista lo que el contrato declara que «queda pagando de más» y di si encontraste algún caso FUERA de esa lista.
2. **Carreras (orden forzado y 20 rondas):** las de los criterios 6 y 14; aprobar la reaparecida contra `pay-spei` (¿puede quedar una solicitud pagada con una baja abierta, o un pago por el total viejo?); contra «No llegó» otra vez; contra `reject-items`; dos «Bajar precio»; aceptar del vendedor contra una nueva propuesta de la mesa. Nada se paga dos veces ni queda a medias.
3. **Abrir lo que debe seguir cerrado.** `wrong_card` (producto de OTRA carta) nunca recibe la marca ni la salida; una `rechazada` por otra causa, una ya recogida, una `convertida`, una solicitud cerrada o pagada: siguen en su `409`. La marca `manualPriceAllowed` solo sale cuando la regla 1 aplica (no en `off`/`shadow`, no con versión ya escrita distinta).
4. **Quién puede.** Con sesión de `vault_operator` y de súper-admin: teclear el monto, reabrir la reaparecida, `pay-spei` (solo súper-admin). El monto tecleado siempre baja: ¿hay forma de que el operador SUBA un pago por este camino o se salte su tope? La «Bitácora de auditoría»: ¿queda quién, qué versión y cuánto en cada acto nuevo?
5. **Lo que ve el vendedor.** `manual:true` y cualquier dato interno: ¿salen en algún DTO, listado o correo del vendedor? Otro vendedor: ¿puede leer o contestar la baja ajena?
6. **La nota tecleada ahora sale también en el correo de cambio de versión** (`buylist-flujo-mail.templates.ts:336-343`): con HTML, comillas, saltos de línea o 2,000 caracteres, ¿se escapa en HTML y en texto?, ¿rompe el asunto? Igual el nombre de la versión.
7. **El correo repetido:** ¿puede la mesa (o un operador con malas intenciones) inundar al vendedor de correos repitiendo «Bajar precio» o reabriendo? Cuenta correos por acto y di si hay límite.
8. **Lo demás no cambia:** mismas entradas contra la base del lote ⇒ mismas respuestas y centavos en filas normales, en los tres modos. Lista toda diferencia no declarada.
9. **Calidad (tech lead):** `buylist.service.ts` crece otra vez: ¿lo añadido (`isReappeared`, `planReappeared`, `reopenReappeared`, `reviseReappeared`, `manualVersionPlan`, `manualPriceOpen`) es mantenible y está en un solo sitio cada regla? ¿La definición de «reaparecida» de la pantalla puede divergir de la del servidor? Elige 5 mutaciones de dinero o permisos y di cuántas pruebas caen. La prueba A29 de `price-evidence-falla.e2e-spec.ts` dejó de sortear identificadores: ¿puede chocar todavía?

## Entrega
- Tu sección de `docs/STATUS.md` en la copia compartida: sustituye, no crezcas (tope 150 líneas; `bash scripts/check-doc-size.sh` rc=0). Commit `[skip ci]` SOLO de esa ruta, sin `push`. Hallazgos con id `MV-S1…`, severidad, rol dueño y fecha. No pierdas ids abiertos de tu sección (PC-S1 y PC-T1 siguen abiertos). Un hallazgo de seguridad queda abierto hasta que el dueño decida.
- Limpieza: procesos por PID, carpeta y datos borrados (`rm -rf` con ruta literal, sin barra final), con `ls`, `ps` y `lsof` pegados.

## Informe (≤ 14 líneas)
VEREDICTO de seguridad y de calidad, y si algo condiciona publicar; paso 0; puntos 1 a 9 con k/N; hallazgos nuevos con id, severidad y dueño; lo NO MEDIDO; SHA de tu commit; limpieza.
