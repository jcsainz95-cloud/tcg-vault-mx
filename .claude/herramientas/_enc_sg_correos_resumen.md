# Encargo: `seguridad-lead`, §CORREOS-RESUMEN — los avisos internos del dueño dentro del resumen de las 08:00 (toca `pricing` y datos de vendedores)

Rol `seguridad-lead` (tech lead + ataque + defensa). NO corriges código. Escribes SOLO tu sección de `docs/STATUS.md`. Antes de nada lee ENTERO `/home/user/tcg-vault-mx/.claude/herramientas/_reglas_compuertas.md`.

## Dónde
- Copia `/home/user/tcg-vault-mx/.claude/worktrees/correos-resumen`, rama `claude/correos-resumen`. Cabeza a medir: en el mensaje de arranque.
- Tu alcance: `git diff 279efabb <cabeza>` (toda la rama es este lote: 8 archivos de código en `backend/src`, 5 de pruebas, el anexo, un bloque de `docs/DECISIONES.md` y el tablero). «Antes» = `279efabb`.
- Contrato: `docs/API_CONTRACT_CORREOS_RESUMEN.md` (95 líneas: léelo ENTERO).
- Tu carpeta, datos y puertos: en el mensaje de arranque. Solo servidor. UNA pila.

## Qué es
Tres correos internos dejan de salir sueltos y van dentro del «Resumen de gasto» de las 08:00 de México: «Precio retenido liberado» y «sin asentarse» pasan a ser filas de `AuditLog` (`pricing.hold_released` va en la MISMA transacción que el cierre del caso; `pricing.hold_stuck`, una por cadena y edad) y el resumen las lee; el aviso de VENDEDOR del Card Show deja de ir al dueño (va solo a `INTERNAL_NOTICE_CC`) y el resumen lista a los vendedores del día sin teléfono ni correo. El resumen se reintenta solo cada hora (09:00 a 23:00) y reintenta días `failed` de los 7 anteriores. Sin migración, sin endpoints nuevos.

## Paso 0 (si falla, PARA e informa)
`tsc` del servidor 0; unit de `pricing`, `spend-alerts`, `card-show`, `jobs` y `test/sealed-display-guard.spec.ts`; e2e `correos-resumen`, `freno-precio` y `card-show-recupera`. Lee el diff ENTERO.

## Lo que atacas y mides (k/N)
1. **Dinero (freno de precios):** el cierre `auto_expire` y su fila en una transacción normal con escritura condicionada (ratificado: no `SERIALIZABLE`). Carrera real entre el barrido y el dueño que acepta o conserva (`resolve()`), N≥50: exactamente un ganador, 0 doble publicación, 1 fila solo si ganó el barrido. Si la fila no se puede escribir, el caso no se cierra: ¿eso puede dejar un precio retenido para siempre o publicar algo sin registro? Di cuál dirección falla y si es la segura.
2. **Datos de vendedores:** qué columnas lee el bloque B y qué sale en texto y en HTML; nunca teléfono, correo, apellido completo ni identificadores. El contrato deja como LÍMITE que el nombre del negocio sale como lo escribió el vendedor (puede traer un teléfono; el formulario no admite arroba ni «http»): di gravedad y si condiciona. ¿Quién recibe el resumen (`ownerRecipients`)?, ¿puede recibirlo alguien que no sea el dueño?, ¿la regla de `@jakomi.mx` se puede burlar (mayúsculas, subdominio, espacios, nombre con ángulos)?
3. **Texto del vendedor dentro del correo del dueño:** negocio, nombre e inicial vienen de un formulario PÚBLICO. Intenta por la ruta pública real (no sembrando la tabla): HTML, saltos de línea, cabeceras, caracteres de control o de dirección de escritura, y un dominio sin «http» que el lector de correo convierta en liga. ¿Qué llega al correo del dueño?
4. **A quién va el aviso suelto:** con la variable de destinatarios vacía, con un tercero y con valores hostiles (comas, saltos, `@jakomi.mx`), el de VENDEDOR va solo a `INTERNAL_NOTICE_CC` y sin copia; PATROCINADOR, igual que en `279efabb`. ¿Algún camino viejo (formulario anterior, reintentos de la cola) sigue mandando datos de un vendedor al dueño o a un tercero?
5. **Abuso:** 200 altas falsas de vendedor por la ruta pública en un día: qué recibe el dueño (tope de 30 y «Y N más»), si las falsas pueden tapar a los vendedores reales, cuántos correos salen a `INTERNAL_NOTICE_CC` y qué límite de peticiones lo frena hoy.
6. **Reintentos sin llave de idempotencia:** el resumen se manda sin `idempotencyKey` y ahora se reintenta solo. Busca el caso en que el dueño reciba el mismo resumen dos o más veces (proveedor acepta y la base falla al marcar `sent`; `sending` reclamado a los 30 min con el envío aún vivo; dos instancias). Cuántas veces como máximo y durante cuántos días.
7. **Volumen:** con 1,000,000 de filas en `AuditLog` y 50,000 contactos, tiempo de armar el resumen (3 corridas) y del `findFirst` de «sin asentarse» dentro del barrido de precios; ¿alguna consulta nueva recorre la tabla entera?
8. **Calidad (tech lead):** `spend-alerts` ahora importa de `pricing/price-evidence.service` y de `card-show`, y `pricing/price-review.service` importa de `spend-alerts`: ¿hay ciclo de módulos o riesgo al arrancar? ¿El cambio en `price-review.service.ts` es el mínimo? Lo publicado después de `279efabb` (hoy `10957435`) y las ramas en fila tocan `pricing/price-evidence.*`, `listing-price`, `price-ingest`, `pricing.service` y `sale-decision`: ensaya `git merge-tree --write-tree --name-only 10957435 <cabeza>` y di qué choca. ¿Alguna prueba nueva depende del reloj real o de la medianoche de México (mira CR-1)? 3 mutaciones tuyas (escribir la fila fuera de la transacción; leer el teléfono en el bloque B; pintar el bloque B a un destinatario `@jakomi.mx`) y cuántas pruebas caen.

## Entrega
Tu sección del tablero: sustituye, no crezcas (149 líneas hoy; tope 150; `bash scripts/check-doc-size.sh` rc=0). Commit `[skip ci]` SOLO de esa ruta, sin `push`. No pierdas los ids abiertos de tu sección. Hallazgos nuevos desde `COR-S1`, cada uno con gravedad, rol dueño y si CONDICIONA publicar. Limpieza con `ls`, `ps` y `lsof` pegados.

## Informe (≤ 12 líneas)
VEREDICTO de SEGURIDAD y de CALIDAD, y si algo condiciona publicar; Paso 0; puntos 1 a 8 con k/N y tiempos; hallazgos nuevos; lo NO MEDIDO; SHA de tu commit; limpieza.
