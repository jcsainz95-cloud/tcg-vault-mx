# Encargo: `qa`, §CORREOS-RESUMEN — los avisos internos del dueño dentro del resumen de las 08:00 (solo servidor; sin pantalla)

Rol `qa`. NO corriges código. Escribes SOLO tu sección `## QA` de `docs/STATUS.md`. Antes de nada lee ENTERO `/home/user/tcg-vault-mx/.claude/herramientas/_reglas_compuertas.md`.

## Dónde
- Copia `/home/user/tcg-vault-mx/.claude/worktrees/correos-resumen`, rama `claude/correos-resumen`. Cabeza a medir: en el mensaje de arranque.
- Tu alcance: `git diff 279efabb <cabeza>` (toda la rama es este lote: 8 archivos de código en `backend/src`, 5 de pruebas, el anexo, un bloque de `docs/DECISIONES.md` y el tablero). «Antes» = `279efabb`.
- Contrato: `docs/API_CONTRACT_CORREOS_RESUMEN.md` (95 líneas: léelo ENTERO). Criterios CR-1 a CR-10 y la lista CERRADA de `expect` del §7.
- Tu carpeta, datos y puertos: en el mensaje de arranque. Solo SERVIDOR (no compiles la tienda). UNA pila.

## Qué es
Al dueño le llegaban demasiados correos internos. Tres dejan de salir sueltos («Precio retenido liberado», «Precio retenido sin asentarse» y, para él, «Nuevo VENDEDOR en Avísame del Card Show») y van dentro del «Resumen de gasto» de las 08:00 de México, en tres bloques. El aviso suelto de vendedor sigue saliendo solo a la otra dirección de la tienda (`INTERNAL_NOTICE_CC`). El resumen ahora se reintenta solo cada hora (09:00 a 23:00) y reintenta días `failed` de los 7 anteriores. Sin migración, sin endpoints nuevos, sin variable nueva.

## Paso 0 (si falla, PARA e informa)
`tsc` del servidor 0; unitarias completas del backend (dicho por `backend`: 12102/12102); e2e `correos-resumen`, `freno-precio`, `card-show-recupera`, `sales-analytics`, `ag24-digest`, `sdx-c1-jobs`, `sdx-d2g-watch`, `price-evidence-etapa2` y `price-evidence-rondaA`. Lee el diff ENTERO: ¿cada línea está justificada?, ¿algún `expect` EXISTENTE cambió fuera de la lista cerrada del §7?, ¿algún `skip` nuevo?

## Lo que mides (k/N, con un servidor real tuyo y datos TUYOS; no vale solo repetir las pruebas del constructor)
1. **CR-1 a CR-10**, uno por uno, con su «rojo».
2. **De punta a punta por HTTP:** alta de VENDEDOR por la ruta pública del formulario «Avísame del próximo» ⇒ el aviso suelto sale solo a `INTERNAL_NOTICE_CC` (0 al dueño) y al día siguiente el vendedor está en el bloque B; PATROCINADOR y ASISTENTE, igual que en `279efabb`; la confirmación al vendedor no cambia. Precio retenido que se libera con el barrido real ⇒ 0 correos, 1 fila y sale en el bloque A; «sin asentarse» ⇒ bloque C.
3. **Lo que NO cambió frente a `279efabb`:** «Precios corregidos: N», «Precios: mañana cambian N precios», alarmas inmediatas, resumen semanal y correos a clientes: mismos destinatarios, asunto y cuerpo. El resumen de un día sin nada de lo nuevo: idéntico al de antes (compara texto y HTML).
4. **El día de México:** filas a las 23:59:59 y 00:00:00 de México caen en su día; nada se cuenta dos veces ni se pierde entre dos resúmenes seguidos. Límite escrito del §8 (la primera mañana puede repetir vendedores): ¿es exactamente eso y nada más?
5. **Reintentos y hora:** envío que falla ⇒ sale completo en el intento siguiente y no se repite; dos `run()` a la vez ⇒ 1 correo; días `failed` de hace 7 y 8; `sending` atascado; con `SPEND_DIGEST_CRON` posterior a las 09:00, ¿pasa lo que dice el §8 y nada más? ¿Puede el dueño recibir DOS veces el mismo resumen en algún caso? Dilo con el caso.
6. **Lo que lee el dueño (no es programador):** arma UN resumen completo en español con datos inventados (alertas, ventas, los tres bloques, 6 liberados, un vendedor sin negocio, «Falta una parte» y «Lo que faltaba») y guárdalo en `/tmp/claude-0/s/336600705582/scratchpad/correos-muestra/` como `resumen_es.txt` y `resumen_es.html` (esa carpeta NO la borres). Júzgalo: ¿se entiende a la primera?, ¿el orden ayuda?, ¿algún texto promete algo que no pasa o dice una cifra que pueda leerse mal (por ejemplo «mercado antes → ahora»)?, ¿las dos ligas llevan a donde dicen? En inglés, lo mismo en corto.
7. **Pruebas:** 3 mutaciones tuyas en TU carpeta (contar el día en UTC en vez de México; no escapar el nombre del negocio; dejar de mandar el aviso de vendedor a `INTERNAL_NOTICE_CC`) y cuántas pruebas caen. ¿Alguna prueba nueva depende del reloj real, de la medianoche de México o de la velocidad de la máquina? (mira CR-1: usa la fecha real).

## Entrega
Tu sección `## QA`: sustituye, no crezcas (el tablero tiene 149 líneas; tope 150; `bash scripts/check-doc-size.sh` rc=0). Commit `[skip ci]` SOLO de esa ruta, sin `push`. No pierdas los ids abiertos de tu sección. Hallazgos nuevos desde `COR-Q1`, cada uno con gravedad, rol dueño y si CONDICIONA publicar. Limpieza con `ls`, `ps` y `lsof` pegados.

## Informe (≤ 12 líneas)
VEREDICTO (APROBADO / CON OBSERVACIONES / RECHAZADO) y si algo condiciona publicar; Paso 0; puntos 1 a 7 con k/N; hallazgos nuevos; lo NO MEDIDO; SHA de tu commit; limpieza.
