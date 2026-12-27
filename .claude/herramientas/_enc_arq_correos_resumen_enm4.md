# Encargo — arquitecto — §CORREOS-RESUMEN, enmienda 4 (tras las dos compuertas)

Copia: `/home/user/tcg-vault-mx/.claude/worktrees/correos-resumen` (rama `claude/correos-resumen`, cabeza `40011018`; código aprobado `1ab3db56`). No escribas en la copia principal.
Editas SOLO `docs/API_CONTRACT_CORREOS_RESUMEN.md` (hoy 95 líneas y 14,163 B; tope de esta enmienda: 110 líneas y 16,800 B) y tu entrada de `docs/DECISIONES.md`. Sin código, sin `API_CONTRACT.md` (le quedan 9 B).
Las dos compuertas aprobaron con observaciones sobre `1ab3db56`. Esto es lo que vuelve a ti. Te describo el problema y lo medido; la solución la decides tú. Textos nuevos o cambiados: exactos, ES y EN. Cada criterio nuevo con su «Rojo».

## Se arreglan antes de publicar (MEDIOS del comportamiento nuevo)
1. **COR-S1 (seguridad; lo arregla `backend`).** `runPriceCandado` (`backend/src/modules/pricing/price-ingest.service.ts:1305-1363`) usa un solo `try` para todo el lote de variantes. Si al caducar el caso de una variante falla su fila `pricing.hold_released` (va en la misma transacción que el cierre, `price-review.service.ts:269`: para ESA variante es la dirección segura), el barrido se corta y las variantes siguientes se quedan sin freno: un salto nuevo queda sin caso (medido 0 contra 1 del control, 1/1). Antes del lote ese fallo no existía porque el aviso era un correo fuera de la transacción. Falta en la aceptación un criterio que lo cubra.
2. **COR-Q1 (calidad; `backend`).** Un resumen atrasado (los reintentos de §3 llegan hasta 7 días antes de ayer) lleva el rótulo fijo «Ventas de ayer» / «Yesterday's sales» (`backend/src/modules/spend-alerts/spend-alert.mail.ts:252-257`) sobre las ventas de un día viejo. El asunto sí trae la fecha. Revisa también qué otros renglones de un resumen atrasado hablan de un día distinto al del asunto (tu §8 ya dice que «por recoger» y devoluciones son las de hoy).
3. **COR-Q2 (calidad; arquitecto + `backend`).** El bloque A cierra con «Si alguno no te parece, ponle «Precio a mano» a esa carta.» (anexo `:47`). El liberado ya no está en «Precios por revisar» (su caso se cerró), que es donde la acción se llama «Precio a mano» (`admin.m10.priceReview.actions.manual`); en la consola de precios de la carta se llama «Precio manual — pisa la curva» (`admin.pricing.console.manualTitle`). El correo no dice dónde ni trae liga. Traza con `fichero:línea` dónde le pone el dueño un precio a una carta ya liberada y cómo se llama ahí en pantalla.

## Prometido al dueño
4. **COR-S2 = COR-Q5 (BAJO).** §3 acepta «al menos una vez» sin cota. Medido: si el proveedor acepta y no se anota `sent`, sale una copia por hora (seguridad: 121 copias; calidad: 4 ciclos, 4 copias; teórico 128 por día resumido en 8 días; antes del lote: 1); `sending` colgado más de 30 min: 2 copias. No hay llave de idempotencia ni tope de intentos. Al dueño ya se le dijo que habrá un tope. Además, calidad leyó que el caso «2 cuentas de dueño y falla la segunda» de §3 no puede ocurrir: compruébalo leyendo y corrige o quita la frase.

## BAJOS: decide o acéptalos por escrito (límite conocido con fecha)
5. **COR-Q4.** (a) Con A, B o C presentes, las alarmas de dinero («Lo inmediato», «Por tipo») quedan debajo de ellos (muestra: `/tmp/claude-0/s/336600705582/scratchpad/correos-muestra/resumen_es.txt`, datos inventados). (b) Asunto «Resumen de gasto del …» y título «Lo que nos costó dinero el …» en un correo que puede traer solo precios y vendedores. (c) «mercado {antes} → {ahora}» del bloque A se puede leer como precio de venta. (a) y (b) las decidiste en `:40` y `:93`: confírmalas o cámbialas.
6. **COR-S3.** 200 altas falsas y 3 reales ⇒ 0 de 3 reales a la vista en el bloque B («Y 173 más»); 406 correos. Límite actual: 5 por hora por IP y 600 por hora en total.
7. **COR-S4.** El nombre del negocio llega tal cual al correo: dominio sin «http», `www.`, teléfono y el carácter U+3164 pasan (HTML, saltos, control y RLO sí dan `400`).

## Fuera de esta enmienda (no los toques)
COR-S5 (previo al lote; fila propia con fecha), COR-T1 = COR-Q6 y COR-Q3 (son de `backend`, sin contrato).

## Entrega
Informe de 10 líneas como máximo: qué decidiste en cada punto (1 a 7), qué líneas del anexo tocaste, qué criterios nuevos hay, y lo que quede NO COMPROBADO. Sin commit (lo hago yo tras medir).
