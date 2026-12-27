# Encargo: `arquitecto`, §CARDSHOW-BOLETOS — fijar E4 (finanzas) antes de construirla

Rol `arquitecto` (sin Bash). Copia `/home/user/tcg-vault-mx/.claude/worktrees/cardshow-boletos` (rama `claude/cardshow-boletos`, cabeza `d20001d1` o posterior). ⛔ No escribas en la copia principal `/home/user/tcg-vault-mx`. Solo tus documentos de esa copia. No commiteas: lo hago yo tras medir.

## Por qué
E3 («ver ventas») ya está construida en el servidor (commits `01668de4` a `88f458a6`). Lo que sigue en P1 es E4 «finanzas» (`backend`: línea `pnl`, desglose IVA · `frontend`: Finanzas), que se construye con `backend` y `frontend` EN PARALELO contra tu contrato. Hoy E4 son dos renglones (`docs/API_CONTRACT_CARDSHOW_BOLETOS.md` líneas 72 y 73), CSB-17 (línea 118), CSB-39 (línea 135) y la remisión a EV §F (`docs/API_CONTRACT_CARDSHOW_EVENTOS_CRITERIOS.md` líneas 61 a 75; `CardShowResult` en `docs/API_CONTRACT_CARDSHOW_EVENTOS.md` líneas 261 a 269). Con eso dos constructores no llegan a la misma forma, y es dinero: lo que el dueño lee en su estado de resultados.

Palabras del dueño (`HECHOS.md:688` de la copia principal, solo `Grep`): «Que la tienda esté preparada para meter esos ingresos como otra línea en el p&l» · «En el mes de la venta». `HECHOS.md:454`: Card Show como línea de negocio en Finanzas. Precios finales con IVA incluido y sin mencionar el IVA al cliente (`HECHOS.md:70`, `:161` a `:163`, `:298`).

## Qué necesito que quede escrito (decides tú; no te dicto la solución)
1. La forma EXACTA de lo que `GET /admin/finance/pnl` gana (`cardShow`, `passCents`, `withCardShow`): campos, signos, y qué entra en P1 y qué se queda para E8. Mesas, patrocinios, gastos, efectivo y faltante ya existen en el módulo de eventos (`backend/src/modules/card-show/eventos/event-result.util.ts`). Que un mes con solo un reembolso tenga respuesta definida.
2. Las reglas de mes como criterios medibles (verde y ROJO): con qué zona horaria corta hoy `pnl` el mes (léelo en `backend/src/modules/admin/admin.service.ts:1826` y `backend/src/modules/admin/pnl-core.ts`), venta en el mes de `paidAt`, reembolso y disputa en su mes, comisión en el de la venta, comisión del pago no honrado (`auto`) en el mes del reembolso, y qué cifra sale mientras Stripe no entrega la comisión (E3 ya cuenta `feeMissing`: `backend/src/modules/card-show/eventos/card-show-sales.service.ts`).
3. La forma del desglose `cardShow` en `GET /admin/finance/iva` (`admin.service.ts:2047`) y de dónde sale (el `ivaCents` congelado al pagar; di si el pase lo lleva igual).
4. Qué pasa con todo lo que hoy es «igual a `pnl`»: `pnl/series`, la comparación con el periodo anterior (`admin.service.ts:1850` a `1900`), `reports-finance.*` y el CONECTOR de lectura (`backend/src/modules/lectura/lectura.service.ts:52` a `58`: `finanzas.pnl` ≡ `GET /admin/finance/pnl`). Del conector el dueño pidió (`HECHOS.md:608`): «Solo lectura, sin datos de clientes, en centavos MXN y con su entrada en el contrato». Si el conector cambia, su entrada del contrato también; si no debe cambiar, di cómo se evita. `own` y `total` no cambian (CSE-6.3).
5. La pantalla: dónde ve el dueño la línea en Finanzas (hoy `/admin/m7`: `frontend/src/app/[locale]/(admin)/admin/m7/M7View.tsx`, `Consolidated.tsx`, `PnlByLine.tsx`), con sus textos LITERALES en español y en inglés en `docs/DECISIONES.md` (no solo en tu informe), incluido qué lee cuando la comisión aún no llega y cuando un mes sale negativo. Di si la pestaña «Finanzas» de `/admin/card-show` (CSE-6.5) es de E4 o de E8.
6. Criterios nuevos numerados desde CSB-55 (el último usado es CSB-54), con [B], [F] y [SEG] como en §9.

## Límites
- El anexo de boletos mide 167 líneas / 35,392 B y su tope es 168 / 35,400: ahí NO cabe. Abre un anexo propio y corto para E4 (precedente: `docs/API_CONTRACT_CARDSHOW_E2_FORMAS.md`), con tope de 60 líneas y 12,000 B, y deja en el de boletos solo la remisión, sin añadir líneas. Si necesitas más, dímelo con el motivo.
- ⚠ Hay un `backend` vivo que cita §11 por número de línea (150 a 163): NO insertes ni borres renglones en el anexo de boletos (editar dentro de un renglón sí).
- `docs/DECISIONES.md`: 1316 líneas (tope 1500). `docs/API_CONTRACT.md` y `PROJECT.md` están al tope: no los toques.
- Comprueba en el código cada nombre que cites (campos, rutas, `fichero:línea`) y cada texto de pantalla que ya exista contra `frontend/messages/es.json` y `en.json` (solo `Grep`; nunca los abras enteros).
- Si algo exige una decisión del dueño que no está en `HECHOS.md`, NO la inventes: escríbela como pregunta con valor por defecto (el borrador `/home/user/tcg-vault-mx/.claude/borradores-pr/body_cardshow_vender.md` ya lleva 17; la siguiente es la 18) y dímela en el informe.
- Ningún nombre ni correo de personas en los documentos.

## Informe (≤ 15 líneas)
Qué decidiste (forma, meses, IVA, conector, pantalla), archivos y renglones tocados, criterios nuevos, preguntas al dueño con su defecto, y lo que NO pudiste comprobar leyendo código (NO MEDIDO).
