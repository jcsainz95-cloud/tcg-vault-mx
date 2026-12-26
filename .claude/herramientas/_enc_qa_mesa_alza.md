# Encargo: `qa`, §MESA-ALZA — ningún alza se aprueba sin ver la cifra ni por encima del tope de quien atiende (módulo `buylist`: DINERO)

Rol `qa`. NO corriges código. Escribes SOLO tu sección `## QA` de `docs/STATUS.md`. Antes de nada lee ENTERO `/home/user/tcg-vault-mx/.claude/herramientas/_reglas_compuertas.md`.

## Dónde
- Copia `/home/user/tcg-vault-mx/.claude/worktrees/mesa-alza`, rama `claude/mesa-alza`. Cabeza a medir: en el mensaje de arranque.
- Tu alcance: `git diff f4c4a553 <cabeza>` (sin `docs/STATUS.md`): servidor (`backend/src/modules/buylist/`, su DTO y su bitácora) y pantalla (`frontend/src/app/[locale]/(admin)/admin/m5/`, textos es/en). «Antes» = `5c9e3bb9` (lo que estará publicado cuando este lote salga).
- Contrato: `docs/API_CONTRACT_MESA_ALZA.md` (109 líneas: léelo ENTERO; trae la ratificación hecha tras construir, commit `e1c03139`). De `docs/API_CONTRACT_MESA_VERSION.md`, solo las reglas 8, 9 y 12 (Grep).
- Tu carpeta, datos, puertos y carpeta de capturas: en el mensaje de arranque. UNA pila con la tienda compilada SIN simulación. El «antes» se mide por HTTP con una segunda instancia SOLO del servidor en `5c9e3bb9`.

## Qué es
En «Solicitudes de venta» (`/admin/m5`), cuando llega una versión que vale MÁS que la pactada, hoy «Aprobar al pactado» paga el valor de la versión sin enseñar la cifra y sin mirar el tope del operador. Con el lote: (a) el tope del operador se mira también al subir un pago (`403`); (b) TODO rol confirma la cifra exacta antes de que un alza se guarde (`409` y segundo toque en «Aprobar y pagar {amount}»); (c) «Aprobar» dice qué baja vio la persona y, si la carta cambió mientras la miraba, no se guarda nada, la mesa recarga y lo dice; (d) la bitácora de «Bajar precio» anota lo guardado.

## Paso 0 (si falla, PARA e informa)
`tsc` de servidor y de tienda 0; las suites nuevas del lote 3 corridas seguidas; `mesa-version`, `patron-compra`, `no-llego-aprobada`, `price-evidence-l4`, `buylist-pay-verdicts`; unitarias de `buylist`; vitest de `admin/m5`. Lee el diff ENTERO. Lista de pruebas EXISTENTES tocadas (`fichero:línea`, antes y después): el contrato solo deja añadir `expectedApprovedCents` a una aprobación que ya era un alza, las claves nuevas de bitácora, `expectedRevisionProposedAt` en cuerpos esperados de pantalla y los textos de su tabla. Otra cosa ⇒ hallazgo.

## Lo que mides (k/N, con datos TUYOS)
1. **Criterios 1 a 19 del contrato**, uno por uno, con sus centavos. Los de carrera (7, 15, 16b) con orden FORZADO por ti y además 20 rondas sin forzar.
2. **En navegador, contra el servidor real** (es y en; 390 y 1280), con capturas: criterios 12, 13, 14 y 19. En cada uno: qué dice el botón antes del primer toque, el aviso con sus cifras, que el primer toque NO guarda (míralo en la base), que cambiar la elección borra aviso y cifra, que nunca se reenvía solo, y qué queda en la barra «Bruto − Envío = Se deposita» después de confirmar. En 19, dos pestañas de verdad.
3. **Nada más cambia:** 40 recorridos TUYOS de la mesa que NO son un alza (al pactado, baja, rechazo, «No llegó», repetir un monto aprobado, recibir sin versiones), en `off`, `shadow` y `on`: mismas respuestas, mismos montos, mismo número de correos que en `5c9e3bb9`. Di cuántos idénticos de N y cada diferencia.
4. **Mezcla durante la publicación** (servidor y tienda no cambian a la vez): (a) pantalla de ANTES contra el servidor nuevo: qué ve quien atiende ante el `409` del alza, ante el `403` y al aprobar con una baja viva (texto exacto; ¿se queda sin salida?); (b) pantalla NUEVA contra el servidor de antes: ¿el servidor rechaza los campos nuevos o los ignora?, ¿se puede aprobar?
5. **Textos:** cada frase de la tabla «Textos» del contrato, exacta, en es y en; mismas claves en los dos idiomas; ninguna frase vieja que siga nombrando «Aprobar al pactado» donde ya no toca. ¿Se entienden sin saber de sistemas? ¿El aviso del `403` le dice al operador qué hacer?
6. **Accesible y usable:** el aviso se anuncia, el foco va al botón nuevo, todo con teclado; sin desbordes a 390; una fila sin alza se ve idéntica a antes (captura de antes y después).
7. **Lo que verá el dueño:** un paso de revisión que NO mande correos reales ni mueva dinero (no le pidas probar una baja: cada propuesta manda un correo al vendedor). Nombres EXACTOS de menú, pestaña y botón.
8. **Lo ratificado tras construir, en navegador:** (a) la carta cambió y, al recargar, su solicitud ya NO está en la pestaña abierta (en la otra pestaña muévela: p. ej. decide la última carta) ⇒ advertencia arriba de la lista con `errors.cardChangedGone`, exacta en es y en, anunciada, y nada en verde; con la fila aún a la vista ⇒ solo el aviso de la fila. ¿Cuándo se quita? ¿Se queda pegada al cambiar de pestaña? (b) Tras el `403` de un «Aprobar», el botón de esa fila queda apagado: ¿quien atiende entiende qué hacer y tiene salida (cambiar la elección, bajar precio, no aceptar)? (c) Versión YA escrita más cara (llega tras «Bajar precio» sobre una versión más cara): el botón sigue diciendo «al pactado» y el `409` enseña la cifra sin guardar nada. (d) ¿Cuánto vive el aviso con la cifra? Mide si la lista se recarga sola (por tiempo, al volver a la ventana) y si eso borra el aviso o cambia el botón sin que la persona toque nada; nunca debe quedar a la vista una cifra que el servidor ya no confirmaría.
9. **Pruebas:** 4 mutaciones tuyas en TU carpeta (quitar el tope en `approve`; no exigir la confirmación; evaluar `403`/`409` antes del candado; ignorar `expectedRevisionProposedAt`) y cuántas pruebas caen con cada una. ¿Alguna prueba nueva depende del reloj o del minuto?

## Entrega
Tu sección `## QA`: sustituye, no crezcas (tope 150 líneas; `bash scripts/check-doc-size.sh` rc=0). Commit `[skip ci]` SOLO de esa ruta, sin `push`. No pierdas los ids abiertos de tu sección. Hallazgos nuevos desde `MA-Q1`, cada uno con gravedad, rol dueño y si CONDICIONA publicar. Limpieza con `ls`, `ps` y `lsof` pegados; las capturas NO se borran.

## Informe (≤ 14 líneas)
VEREDICTO (APROBADO / CON OBSERVACIONES / RECHAZADO) y si algo condiciona publicar; Paso 0; puntos 1 a 9 con k/N y centavos; textos exactos de 4 y 7; hallazgos nuevos; lo NO MEDIDO; SHA de tu commit; limpieza.
