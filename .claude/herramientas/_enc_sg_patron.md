# Encargo: `seguridad-lead`, §PATRON-COMPRA — cartas con patrón (Poké Ball, Master Ball) en la compra de cartas a clientes (módulo `buylist`: toca dinero)

Rol `seguridad-lead` (tech lead + ataque + defensa) sobre el diff y las rutas tocadas. NO corriges código. Escribes SOLO tu sección de `docs/STATUS.md`, con veredicto de SEGURIDAD y de CALIDAD. Antes de nada lee ENTERO `/home/user/tcg-vault-mx/.claude/herramientas/_reglas_compuertas.md` (reglas duras; 28 líneas).

## Dónde
- Copia compartida `/home/user/tcg-vault-mx/.claude/worktrees/patron-compra`, rama `claude/patron-compra`. Cabeza a medir, base del lote y lo publicado: vienen en el mensaje de arranque. El diff del lote es `git diff <base del lote> <cabeza>`; la rama trae además otros lotes ya revisados que esperan publicación (no son tu encargo).
- Tu carpeta `/tmp/claude-0/s/336600705582/scratchpad/sg-patron`; datos de Postgres `/var/tmp/sg-patron-pg`; puertos SOLO 61500-61999. UNA sola pila; compila la tienda solo si un ataque lo necesita (hay otras dos revisiones en la máquina).

## Qué es
Una carta puede venderse a la tienda en versión con patrón. Antes del lote el servidor nombraba el patrón «De liga» en los correos y no mandaba a las pantallas con qué elegirlo; la mesa solo podía mandar `receivedProductId:null` («llegó la normal»). El lote: nombres de versión sin repetir (regla 9a-9c; `backend/src/modules/buylist/buylist-version-names.ts`, tabla compartida en `backend/src/modules/orders/mail/order-notice.templates.ts`), campos nuevos en el DTO (9d: `pattern.productId`, `receivedPattern`, `pattern` en `versions[]`/`versionOptions[]`; `primeStamps` ahora lee del catálogo toda versión congelada), y pantallas (mesa `frontend/src/app/[locale]/(admin)/admin/m5/ReceivedVersion.tsx`, portal del vendedor, `frontend/src/lib/buylist-version.ts`). Contrato: `docs/API_CONTRACT_PATRON_COMPRA.md` (39 líneas; léelo ENTERO). Sin migración. Dicho por `backend` y leído por el orquestador: no toca `planReceivedVersion` ni ningún cálculo. Tú lo atacas.

## Paso 0 (si falla, PARA e informa)
`tsc` de servidor 0; `patron-compra.e2e-spec` y `buylist-version-names.spec`: k/N. `git diff <lo publicado> <cabeza> -- backend/prisma` vacío.

## Lo que atacas y mides (k/N en cada uno)
1. **Pagar de más eligiendo versión.** Con sesión de operador y de súper-admin, en `approve` y en las demás acciones de la mesa que aceptan `receivedProductId`: el del patrón declarado, el del otro patrón, `null`, ausente, el de una liga, el de un producto de OTRA carta, uno que no está en lo congelado, uno inexistente, negativo, enorme, texto, lista. En ningún caso se paga más que la oferta congelada de la versión elegida, ni se acepta un producto ajeno a la carta. Compara cada respuesta y cada monto con la base del lote: deben ser IGUALES (el lote no cambia el cálculo). Lista toda diferencia.
2. **El alza sin «sí» del vendedor.** Quien atiende la mesa ya podía, por la API, declarar recibida una versión más cara y subir el pago; ahora la pantalla se lo ofrece también con patrones. ¿Qué rol puede?, ¿queda en la «Bitácora de auditoría» con quién, qué versión y cuánto?, ¿hay tope? Di si el lote abre algo NUEVO o solo lo hace visible, y qué recomendarías (sin construirlo).
3. **Baja indebida al vendedor.** ¿Queda algún camino (pantalla vieja abierta en una pestaña, tienda vieja con servidor nuevo, tienda nueva con servidor de la base, acciones por lote, «No llegó», «Carta distinta») en el que una línea declarada con patrón se apruebe como «Normal» sin que nadie lo elija?
4. **Lo que ve el vendedor.** ¿El DTO del vendedor gana algo que no deba ver (ofertas de otras versiones, `versions[]`, `versionOptions[]`, costos)? `pattern.productId`, `receivedPattern` y el «(ref. N)» del desempate: ¿qué identificador es y qué permite hacer con él? Otro vendedor: ¿puede leer la línea ajena?
5. **Texto que viene del catálogo.** El rótulo del patrón o de la liga (`label`) sale en correos y pantallas: con HTML, comillas, saltos de línea o 500 caracteres, ¿se escapa en el correo (HTML y texto) y en pantalla?, ¿rompe el asunto?
6. **Costo y consistencia.** `primeStamps` lee más productos: cuenta consultas y tiempo del listado de la mesa con 50 solicitudes de varias líneas, base contra cabeza. El rechazo por lote ahora proyecta la respuesta DESPUÉS de la transacción: ¿puede responder error habiendo guardado?, ¿y repetir el envío duplica algo? Dos personas aprobando la misma línea con versiones distintas a la vez: una gana, nada se paga dos veces.
7. **Lo que no es patrón no cambia:** ligas, normal y cambio de idioma: mismas respuestas que la base salvo lo declarado en 9d (`stamp` en `versions[]` de ligas no declaradas ni recibidas). Lista cualquier otra diferencia.
8. **El interruptor de la tienda simulada** (`frontend/src/lib/api/buylist-pattern-mock.ts`, llave `tcg.mock.buylistPattern`, enganchado en `frontend/src/lib/api.ts`): ¿tiene algún efecto, o deja datos inventados, en la tienda compilada para producción? Mídelo en el compilado si lo tienes; si no, por lectura y dilo.
9. **Calidad (tech lead):** la regla 9c está escrita dos veces (servidor y pantalla): ¿hay algo que las mantenga iguales (mismos casos de prueba)? `buylist.service.ts`: ¿lo añadido es mantenible (`adminItemRow`, `primeStamps`)? Elige 5 mutaciones de dinero, nombres o permisos y di cuántas pruebas caen.

## Entrega
- Tu sección de `docs/STATUS.md` en la copia compartida: sustituye, no crezcas (tope 150 líneas; hoy 148; `bash scripts/check-doc-size.sh` rc=0). Commit `[skip ci]` SOLO de esa ruta, sin `push`. Hallazgos con id `PC-S1…`, severidad, rol dueño y fecha. Un hallazgo de seguridad queda abierto hasta que el dueño decida.
- Limpieza: procesos por PID, carpeta y datos borrados (`rm -rf` con ruta literal, sin barra final), con `ls`, `ps` y `lsof` pegados.

## Informe (≤ 14 líneas)
VEREDICTO de seguridad y de calidad, y si algo condiciona publicar; paso 0; puntos 1 a 9 con k/N; hallazgos nuevos con id, severidad y dueño; lo NO MEDIDO; SHA de tu commit; limpieza.
