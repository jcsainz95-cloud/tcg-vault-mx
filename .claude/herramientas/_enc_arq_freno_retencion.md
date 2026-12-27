# Encargo: `arquitecto`, lote 12-bis FRENO-RETENCION-PERDIDA (hallazgo COR-S6 de seguridad; módulo de DINERO `pricing`) — DISEÑO

Eres un agente nuevo. Rol `arquitecto`: decides y escribes contrato; no construyes ni tocas código.

Copia `/home/user/tcg-vault-mx/.claude/worktrees/freno-retencion`, rama `claude/freno-retencion`, cabeza `c5a822f7e3b9f2339bb0e1c7131a99118fe4dd40` (es la rama de «correos en el resumen de las 8 AM», turno 12, ya aprobada y en fila; este lote se publica justo después y toca el mismo archivo). ⛔ No escribas en la copia principal `/home/user/tcg-vault-mx`.

Escribes SOLO:
- un anexo NUEVO `docs/API_CONTRACT_FRENO_RETENCION.md` (tope: 60 líneas y 9,000 B), o, si lo ves mejor, una sección en `docs/API_CONTRACT_FRENO_PRECIO.md` (hoy 36 líneas y 11,082 B; tope entonces: 50 líneas y 14,500 B). Elige uno y di cuál;
- UNA entrada corta en `docs/DECISIONES.md` (≈450 KB: Grep y Edit, nunca Read completo; sin pegar líneas ajenas);
- si hay que corregir una frase que hoy no es verdad: las líneas 19 y 87 de `docs/API_CONTRACT_CORREOS_RESUMEN.md` (hoy 106 líneas y 16,666 B; tope: 106 líneas y 16,900 B).
No toques `docs/API_CONTRACT.md` ni `PROJECT.md` (están al tope).

## El hallazgo (dicho por `seguridad-lead`; el tramo lo leí yo)
`backend/src/modules/pricing/price-review.service.ts`, `recordArbiterDecision` (`:122-230`): cuando llega un candidato distinto, cierra el caso vigente (`:176-181`, pasa a `superseded`) y DESPUÉS da de alta el nuevo (`:201-218`), sin transacción. Si el alta falla, el caso viejo ya está cerrado y no nace otro: la retención del precio se pierde (en la prueba de seguridad la variante pasó a leerse en 9000 contra una base de 168504, y el barrido siguiente no la reabrió; 2 de 2 recorridos). El cierre de `:137-143` tiene la misma forma. Con un salto NUEVO cuya alta falla: sin retención hasta el barrido siguiente. Con la base rechazando todo: 100 variantes, 100 errores en el registro, 0 avisos; nadie se entera.
El lote de correos dejó renglones de error y un §2 que dicen «sigue retenida» (`docs/API_CONTRACT_CORREOS_RESUMEN.md:19` y `:87`; `backend/src/modules/pricing/auto-link-price-gate.service.ts:260-266`; `backend/src/modules/pricing/price-ingest.service.ts:1330-1364`): en esos casos no es verdad. El tramo está igual en lo publicado: es anterior a correos. Nadie midió con qué frecuencia falla una escritura en la tienda real (NO MEDIBLE: nadie lee su base).

## Qué decidir (no te doy la solución)
1. La regla: qué debe quedar SIEMPRE cierto de una retención cuando una escritura falla a medias, en los tres casos (caso vigente con candidato nuevo; cierre por referencia vieja seguido de alta; salto nuevo).
2. La base caída (todas las variantes fallan): quién se entera y por dónde. Ya existe el resumen de las 8 AM del turno 12; no inventes un canal nuevo si uno existente sirve.
3. Qué textos dejan de ser falsos y cómo quedan (los renglones de error del servidor y las dos líneas del contrato de correos).
4. Criterios de aceptación numerados, cada uno con su «Rojo» (la mutación que debe ponerlo en rojo), y el PASO 0 que el `backend` mide antes de tocar nada (reproducir la pérdida) con su condición de PARAR.
5. Migración: por defecto NO (una migración publicada no se puede cambiar y el lote debe ser chico). Si crees que hace falta, di por qué y qué alternativa sin migración descartas.
Lote chico: una cosa por publicación. Las carreras que el código ya resuelve (`:180-181` y `:184-198`, y `holdExpiry` en `:271-356`) no se rompen: que conste en los criterios.

## Qué leer
`price-review.service.ts:100-360` por tramos; los dos llamadores citados; `docs/API_CONTRACT_CORREOS_RESUMEN.md` y `docs/API_CONTRACT_FRENO_PRECIO.md` enteros; en `docs/STATUS.md`, la sección de Seguridad (COR-S6). No hay palabra del dueño sobre este punto: es el arreglo de algo ya publicado. Si tu diseño cambia algo que él ve, va como pregunta con respuesta por defecto, al final del anexo.

Si lo escrito se lee en pantalla o en un correo: sin primera persona, es y en parejos, sin jerga para quien no es programador.

## Informe (≤ 10 líneas)
La regla en una frase; los criterios (número y rojo); el PASO 0; si hay migración; qué textos cambian; qué archivo y qué renglones tocaste; los supuestos que el constructor debe medir. No midas líneas ni bytes: los mido yo.
