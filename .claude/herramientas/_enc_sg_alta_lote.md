# Encargo: `seguridad-lead`, §ALTA-LOTE — la página nueva «Alta por lote» de Inventario (módulo `inventory`: toca dinero)

Rol `seguridad-lead` (tech lead + ataque + defensa) sobre el diff y las rutas tocadas. NO corriges código. Escribes SOLO tu sección de `docs/STATUS.md`, con veredicto de SEGURIDAD y de CALIDAD.

## Dónde
- Copia `/home/user/tcg-vault-mx/.claude/worktrees/alta-lote`, rama `claude/alta-lote`. Cabeza a medir: la del mensaje de arranque. Base de comparación (lo publicado): `3f9b8f894a14b34281280e95796aff1162f23adc`.
- En la copia compartida no se arranca nada: `git archive <cabeza>` a TU carpeta `/tmp/claude-0/s/336600705582/scratchpad/sg-alta`; datos de Postgres en `/var/tmp/sg-alta-pg` (con `ulimit -v 3000000`); puertos SOLO 61000-61499. `node_modules` se COPIAN con `cp -a` (⛔ `npm ci` / `npm install`).
- Entorno PROPIO limpio (`env -i PATH="$PATH" HOME="$HOME" …` + archivo tuyo con valores inventados). ⛔ usar, listar o imprimir llaves del entorno de la sesión. ANTES del primer arranque, veta la salida a proveedores. Stripe: solo el doble local. Nada contra la tienda real.
- Jest como la CI: `NODE_ENV=test`. Una API tuya levantada aparte NO corre en `test`: ahí los límites de peticiones sí aplican.

## Qué es
«Alta por lote» pasa de ventana a página (`/[locale]/admin/m1/alta`). Servidor nuevo: `POST /admin/inventory/items/batch/preview` (solo lectura), `GET /admin/inventory/items/batch/:batchKey`, huella del cuerpo y campo `onBodyMismatch`, publicación por línea (`published`, `publishedCount`, `unpublishedReason`), `422 LOCATION_NOT_FOUND`, job `batch-publish-retry` cada 5 minutos. Contrato: `docs/API_CONTRACT_ALTA_LOTE.md` (léelo ENTERO; AL-16, AL-21 a AL-32 son los de dinero y permisos). Sin migración.

## Paso 0 (si falla, PARA e informa)
`tsc` de servidor 0; `alta-lote-*` y `photo.e2e-spec` de integración: k/N. `git diff 3f9b8f89 <cabeza> -- backend/prisma` vacío.

## Lo que atacas y mides (k/N en cada uno)
1. **Dinero por rol.** El operador NO debe recibir, en ninguna respuesta ni guardado en su dispositivo: precio de venta, mercado, sugerido, ni el costo de una aportación. Pruébalo en `preview`, en el alta fresca, en la repetición (misma llave, mismo cuerpo), en la repetición con OTRO cuerpo sin `onBodyMismatch` (criterio 19: repetir con `compra` una llave de aportación), en el `GET` del lote y en lo que la página guarda en `localStorage`. Claves AUSENTES, no en cero.
2. **De quién es el lote.** `GET …/batch/:batchKey`: solo el autor o un súper-admin; otro operador ⇒ 404 (sin distinguir «no existe» de «no es tuyo»). Llaves adivinables: ¿se puede enumerar?
3. **Llaves y duplicados.** Doble envío simultáneo; dos pestañas; misma llave con otro cuerpo con y sin `onBodyMismatch:"reject"`; valor inválido del campo; llave de un lote de foto usada sin foto y al revés; lote viejo sin huella. En ningún caso piezas de más ni costo de más.
4. **El job contra todo lo demás.** `batch-publish-retry` mientras se sube, mientras alguien retira una pieza a mano, tras una venta, con el lote a medias: nunca republica lo retirado, nunca publica dos veces, nunca deja «A la venta» algo que la tienda oculta. Motivo `removed` (AL-32) antes que lo guardado.
5. **Abuso.** `preview` con 200 cartas repetido (costo en SQL y tiempo; ¿límite de peticiones?); lote de 200 líneas con cantidades máximas (¿cuántas piezas deja crear UNA petición y cuánto bloquea la base?); ubicación de otro tipo o inexistente (`LOCATION_NOT_FOUND`: ¿qué revela `details`?); nombres de carta con HTML en «Listo» y en los motivos de fallo.
6. **Tres dudas del orquestador (contéstalas una por una):**
   a. ¿El alta de UNA pieza (`POST /admin/inventory/items`) también le devuelve al operador el costo de una aportación? (Si es previo, dilo como previo.)
   b. La página guarda el lote, con los costos tecleados, en `localStorage` por usuario y sin caducidad. En un dispositivo compartido, ¿quién más puede leerlo? ¿Se borra al cerrar sesión?
   c. ¿El motivo `cost_floor` («el precio quedaría frenado por el costo») le dice al operador algo del precio que no debe saber?
7. **Lo que ya existía no cambia:** alta tipo binder, alta rápida, alta por foto y «Agregar gradeada»: mismas respuestas que en la base salvo lo declarado en el contrato (AL-22, AL-25, AL-31). Lista cualquier otra diferencia.
8. **Calidad (tech lead):** ¿la consulta de solo lectura reutiliza el decisor de versiones o hay una segunda copia de la regla? `inventory.service.ts`: ¿lo añadido es mantenible? Pruebas: elige 5 mutaciones de dinero o permisos y di cuántas caen.

## Entrega
- Tu sección de `docs/STATUS.md` en la copia compartida: sustituye, no crezcas (tope 150 líneas; `bash scripts/check-doc-size.sh` rc=0). Commit `[skip ci]` SOLO de esa ruta, sin `push`. Hallazgos con id `AL-S1…`, severidad, rol dueño y fecha. Un hallazgo de seguridad queda abierto hasta que el dueño decida.
- Limpieza: procesos detenidos por PID, carpeta y datos borrados (`rm -rf` con ruta literal, sin barra final), comprobado con `ls`.

## Informe (≤ 14 líneas)
VEREDICTO de seguridad y de calidad, y si algo condiciona publicar; paso 0; puntos 1 a 8 con k/N; respuesta a las tres dudas; hallazgos nuevos con id, severidad y dueño; lo NO MEDIDO; SHA de tu commit; limpieza.
