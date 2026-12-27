# Encargo: `arquitecto`, §CARDSHOW-BOLETOS (turno 14) — vender en línea el boleto de visitante del Card Show y entregar un QR

Eres un agente nuevo. Rol `arquitecto` (PO + arquitecto): aterrizas el pedido del dueño en contrato y criterios; no construyes. No tienes Bash: yo mido y commiteo. DINERO y DATOS PERSONALES (incluidos menores): cada entrega pasará por `qa` y `seguridad-lead`.

## Dónde
Copia NUEVA `/home/user/tcg-vault-mx/.claude/worktrees/cardshow-boletos`, rama `claude/cardshow-boletos`, creada desde lo publicado (`543ce8c5304665e0b39086e4fff9266c38dbfed7`). ⛔ No escribas en la copia principal `/home/user/tcg-vault-mx` (ahí solo LEES `HECHOS.md`).

## El pedido (palabras del dueño)
Lee ENTERA la fila `/home/user/tcg-vault-mx/HECHOS.md:684` (27-dic) y las de diciembre `:448` a `:460`. Lo esencial de hoy: cobrar en línea el boleto de visitante y entregar un QR «donde se pueda checar que ya está pagado»; «El costo inicial será de 60 pesos como Early Bird» y el mismo día «alrededor de 100» («lo podemos subir a 80»); «que yo tenga la flexibilidad de mover el precio» (los dos); «que sepa solito cuánto cobrar»; «que te dejen todos los datos»; «A los niños menores de 12 años no se cobra»; «El boleto es por día».

## Lo que ya existe (medido por mí en lo publicado)
- Contrato vigente: `docs/API_CONTRACT_CARDSHOW_EVENTOS.md` (273 líneas, 25,005 B) y `docs/API_CONTRACT_CARDSHOW_EVENTOS_CRITERIOS.md` (286 líneas; §A entregas). Publicadas las entregas 1 (panel) y 2 (página y avisos). SIN construir: 3 (compra con tarjeta, boletos con QR), 4 (mostrador con lector de QR y alta en la puerta), 5 (efectivo y corte), 6 (finanzas).
- Lo de hoy SUSTITUYE tres decisiones de su §0: «Una sola Entrada general (vale todos los días)», un solo precio, y «Sin entrada niño». Lo demás de §0 sigue vigente y no se le vuelve a preguntar. Su §D dejaba fuera «más de un tipo de entrada».
- Esquema (`backend/prisma/schema.prisma`; la migración `20261223100000_card_show_eventos` YA está aplicada en producción y no se puede cambiar): `CardShowEvent` (`:4147`; UN precio `entryPriceCents`, `entryCapacity`, `maxPerOrder`, `salesOpenAt`, `salesCloseAt`, `timezone`, `doorCardEnabled`, `cashEnabled`), `CardShowEventDay` (`:4194`), `CardShowTicketOrder` (`:4340`), `CardShowTicket` (`:4383`; sin día; `entryPriceCents`, `isMinor`, `guardianConsentAt`, `codeHash` único, `status`), `CardShowArrival` (`:4423`; única por boleto y día), `CardShowCashCut` (`:4435`).
- Código: el módulo `backend/src/modules/card-show` NO tiene controlador ni servicio de compras o boletos; sí el mostrador de diciembre (`card-show-mostrador.controller.ts`, `frontend/src/app/card-show/mostrador/`). La venta se apaga con `CS_SALES_ENABLED` (`eventos/card-show-events.service.ts:59`, `eventos/card-show-page.service.ts:66,261`). El panel ya captura precio de entrada, cupo, máximo por compra y fechas de venta (`frontend/src/app/[locale]/(admin)/admin/card-show/_cs/TournamentsTab.tsx:34-35`, `EventEditor.tsx:129-131`).
- No hay librería de QR en ningún `package.json`. Hay un lector de códigos con cámara para el sellado: `frontend/src/lib/photo/barcode.ts`.
- Cobro de la tienda: `backend/src/modules/payments/stripe.service.ts:231` (métodos automáticos); el código no fuerza ni evita la verificación del banco (0 menciones de `three_d_secure` en `backend/src`).

## Qué te pido
1. Un anexo NUEVO `docs/API_CONTRACT_CARDSHOW_BOLETOS.md` (tope: 130 líneas y 21,000 B) que mande sobre §CARDSHOW-EVENTOS en lo que toque. Tú decides su forma; tiene que dejar resuelto, sin huecos de dinero: qué precio rige en cada momento y con qué reloj y zona; qué pasa si el precio o la etapa cambian mientras alguien compra; qué se congela en la compra; boleto por día; menores de 12; qué datos se piden y cuáles NO (de menores, lo mínimo); qué lleva el QR y qué ve quien lo revisa; cómo se evita que un boleto entre dos veces o en otro día; qué se le manda al comprador y qué pasa si no le llega; qué mueve el dueño desde el panel; qué decide solo el sistema; errores y límites de intentos; criterios numerados, cada uno con su rojo; reparto `backend` / `frontend`; y las ENTREGAS.
2. Entregas chicas (`HECHOS.md:537`: una cosa por publicación), cada una publicable sola y con la venta APAGADA hasta que el dueño la prenda. Di cuáles del plan viejo quedan dentro, cuáles después, y qué tiene que estar publicado antes de abrir la venta y antes de abrir puertas.
3. Migración SOLO aditiva (di tablas y columnas, y por qué nada existente se toca).
4. En `docs/API_CONTRACT_CARDSHOW_EVENTOS.md` §0: solo una remisión al anexo nuevo junto a cada decisión sustituida (el archivo no debe crecer más de 300 B ni cambiar de número de líneas). Y UNA línea en `docs/DECISIONES.md` (≈450 KB: solo `Grep` + `Edit`).
5. ⛔ No toques `PROJECT.md` (12,273 de 12,288 B) ni `docs/API_CONTRACT.md`. Si hace falta una regla ahí, dímelo en el informe.

## Preguntas ya hechas al dueño por su otro chat (rige el valor por defecto si no contesta)
Diseña con el defecto y de modo que cambiar de opción sea un ajuste del panel o un cambio chico, no otra migración:
1. ¿Hasta cuándo se cobra Early Bird? Defecto: hasta la víspera del primer día del evento; durante el evento se cobra el precio del día, también por el boleto del otro día; con una fecha opcional para terminarlo antes.
2. Menores de 12: defecto: entran acompañados de un adulto con boleto; quien compra dice cuántos lleva y cada uno recibe su pase sin costo con QR; la edad es de palabra; sin tope por adulto.
3. ¿Mismo precio sábado y domingo? Defecto: sí. Un cambio de precio nunca toca lo ya vendido.
4. ¿Reingreso el mismo día? Defecto: sí, con sello o pulsera; el sistema registra la primera entrada.
5. ¿Torneos en este trabajo? Defecto: no; después, en entrega propia.
6. Fecha en que quiere abrir la venta de abril: sin respuesta todavía.
Si tu diseño necesita otra decisión suya, escríbela como pregunta con su defecto; no decidas por él precios, cobros ni reembolsos.

## Supuestos que NADIE ha medido (márcalos como Paso 0 del constructor o como pregunta; no los des por ciertos)
- Internet en el celular de la puerta.
- Que la cámara del navegador lea QR en los celulares del personal (iPhone y Android).
- Cómo llega la imagen del QR en los clientes de correo (incrustada, adjunta o liga).
- El otro chat dice que el dueño «no quiere 3D Secure en la tienda»: NO está en `HECHOS.md`; no lo des por decidido ni cambies cómo cobra la tienda.
- Las fechas de 2027 (17-18 abr, 21-22 ago, 27-28 nov) son dato del otro chat; el evento lo da de alta el dueño en su panel.

## Vocabulario
El contrato viejo prohíbe «gratis», «IVA» y «confirma tu correo» en textos al cliente. Propón cómo decir que el menor de 12 no paga, con las palabras del dueño.

## Informe (≤ 12 líneas)
Archivos y tamaños; lista de entregas en orden con qué habilita cada una; la migración; preguntas NUEVAS al dueño con defecto; supuestos por medir; lo que queda fuera; y si el tope del anexo no alcanzó, qué quedó sin escribir (no recortes criterios de dinero para caber: dímelo).
