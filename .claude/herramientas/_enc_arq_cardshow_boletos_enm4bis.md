# Encargo · arquitecto · §CARDSHOW-BOLETOS, enmienda 4-bis (corta)

Copia: `/home/user/tcg-vault-mx/.claude/worktrees/cardshow-boletos` (⛔ no escribas en la copia principal `/home/user/tcg-vault-mx`). Tuyos y solo esos: `docs/API_CONTRACT_CARDSHOW_BOLETOS.md` (hoy 144 líneas y 28,419 B; TOPE de esta ronda: 150 líneas y 28,800 B, cuéntalo antes de entregar) y la sección `## §CARDSHOW-BOLETOS` al final de `docs/DECISIONES.md` (archivo enorme: solo Grep + Edit). No tienes Bash: no commiteas, lo hago yo. Hay un `backend` trabajando en esa copia: no toques nada más.

La enmienda 4 quedó guardada en `623e6236`. Al leerla entera y comprobarla contra el código salieron seis puntos. No te dicto la solución: decide tú, y deja en DECISIONES lo que descartes. No vuelvas a compactar lo que no toques.

## 1. Un «Paso 0» que nadie puede hacer (§6, «Avisos de Stripe», línea 66)
Dice «**Paso 0:** listar por API los tipos suscritos». Ningún constructor ni compuerta tiene llave de Stripe (entorno limpio; aquí solo se usa el doble local de la suite, y en producción Stripe cobra de verdad). Medido en el repo:
- `security/stripe-webhook-events.txt`: los 16 tipos que el punto de entrada de producción DEBE tener encendidos. Los enciende el dueño A MANO en su panel de Stripe (`scripts/check-stripe-webhook-events.sh:7-12`).
- Ese guion corre en la CI (`.github/workflows/ci.yml:757`) y exige que todo `case '<evento>':` de `backend/src` esté en la lista. Solo lee esa forma (`case '…':`).
- La tienda ya maneja en `backend/src/modules/payments/payments.service.ts:227-274` esos 16, entre ellos todos los que nombra el anexo (`payment_intent.succeeded|payment_failed|canceled|requires_action|processing`, `charge.refunded`, `charge.refund.updated`, `refund.created|updated|failed`, `charge.dispute.created|closed|funds_reinstated`).
- Si el panel real los tiene encendidos NO ES MEDIBLE desde aquí.
Decide: qué sustituye a ese Paso 0 con algo que sí se pueda medir; qué pasa si el Card Show llegara a necesitar un tipo que no está en la lista; si el desvío deja algún tipo fuera de la vista de ese guion; y qué puede hacer el dueño, en su compra de prueba, para saber que un reembolso hecho en Stripe sí le llega a la tienda (hasta P2 esa es su única forma de cancelar, §8).

## 2. «sin manejador, falla y Stripe reintenta» (§6, línea 66) se lee de dos maneras
(a) el puerto del Card Show no está conectado; (b) llega un aviso de una compra del Card Show de un tipo que el anexo no trata (lo hay: `charge.dispute.funds_reinstated` está en la lista y §6 no lo nombra). Con (b) ese aviso fallaría una y otra vez sin llegar a tener manejador. Deja una sola lectura y di qué hace un aviso del Card Show CON compra y de un tipo no nombrado (hoy solo está dicho para «`card_show` sin compra»).

## 3. §10 (línea 143) dice «Las demás, cerradas con su defecto»
El dueño solo contestó la 5 y la 7 (`/home/user/tcg-vault-mx/HECHOS.md:692`). Las otras siguen abiertas, con su defecto en vigor, y van en la PR (la lista completa la conservo yo en el borrador de la PR; no la vuelvas a escribir). «Cerradas» afirma una decisión que no existe.

## 4. Ratificaciones que salieron del anexo sin quedar en otro lado
Al compactar se fueron «Ratificados `MX$50.00`, «[monto al guardar]» y `/card-show` solo en español» (estaba en §8, «E2 además») y «lo no dicho sigue en EV» (cabecera). Si siguen valiendo, déjalas donde una compuerta las encuentre; si alguna ya no vale, dilo.

## 5. Primera edición cancelada ANTES de abrir la venta del pase
Con la prioridad de motivos de §5 (línea 53), el pase da `notOpenYet` hasta el día de apertura y `closed` después (`backend/test/integration/card-show-boletos-e1.e2e-spec.ts:500`). Con los textos de la línea 54, la página diría «La venta abre pronto» de un pase que ya no se va a vender (§3: el último día se deriva aunque se cancele, no se alarga). ¿Es lo que quieres que lea la gente?

## 6. Dos cosas que el `backend` dejó «por ratificar»
- §5 (línea 52) ya no dice que `page` puede atrasar. Con más de un proceso, el que no guardó sirve el dato viejo hasta 60 s (`backend/src/modules/card-show/eventos/card-show-page.cache.ts:6`; prueba `card-show-boletos-e1.e2e-spec.ts:559`). Que el anexo no prometa más de lo que hay.
- `CHECK ("noticeAttempts" >= 0)` en `backend/prisma/migrations/20270118000000_card_show_boletos/migration.sql:187` (lo puso por analogía con `mailAttempts`).

## Entrega (máximo 12 líneas)
Por punto: qué cambiaste y en qué línea; tamaño final (líneas y bytes); lo descartado; qué debe rehacer cada rol, con `fichero:línea`. Di NO MEDIDO lo que no puedas comprobar.
