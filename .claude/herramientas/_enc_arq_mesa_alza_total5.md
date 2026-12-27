# Encargo: `arquitecto`, §MESA-ALZA-TOTAL — enmienda corta: los dos botones que confirman frente al doble toque (antes de construir la pantalla)

Rol `arquitecto` (sin Bash). Copia `/home/user/tcg-vault-mx/.claude/worktrees/mesa-alza-total`, rama `claude/mesa-alza-total`, cabeza `3598257bc631130896a6e8ccbad381dca8ab83dd` (servidor del lote con sus rondas 1 a 3, más la unión del turno 9 ya aprobado). ⛔ No escribas en la copia principal ni en otras copias. Tú no commiteas.

Editas SOLO `docs/API_CONTRACT_MESA_ALZA_TOTAL.md` (hoy 106 líneas y 17,694 B; tope de esta enmienda: 112 líneas y 18,400 B) y UNA línea en tu entrada de `docs/DECISIONES.md` (archivo de ≈450 KB: Grep y Edit, nunca Read completo; sin pegar líneas ajenas).

## El hueco
El anexo se escribió antes de que existiera en pantalla la casilla «Leí la cifra» del turno 9 (`docs/API_CONTRACT_MESA_ALZA.md:32`, `:52`, criterio 20 en `:92`, y `:95`; construida en `frontend/src/app/[locale]/(admin)/admin/m5/price-increase.tsx` y `M5View.tsx`). Esa casilla nació de un hallazgo medido por calidad y seguridad: un doble toque (o doble Enter, o Enter sostenido) sobre el botón que confirma guardaba el alza sin que nadie leyera la cifra (60 de 90 veces antes de la casilla; 0 de 90 después).

Este anexo define dos confirmaciones más y no dice qué les pasa con un doble toque:
- **«Confirmar {amount} y pedir su INE»** (`:19`, `:48`, `:55`): reenvía con `expectedApprovedCents`. Con eso el servidor le pide la INE al vendedor (correo, campana, `ineRequired` encendido para siempre en esa solicitud) o, si la INE llegó entretanto, APRUEBA el alza. La regla 9 dice «nada sale hacia el vendedor sin que alguien confirme la cifra».
- **«Aprobar y pagar {amount}» con `overRequestCap`** (`:12`, `:48`, `:59`): reenvía con los dos campos y el súper-admin autoriza pasar el máximo por solicitud.

## Qué te pido (decide tú; no te dicto la respuesta)
1. Para CADA una de las dos: qué debe pasar ante un doble toque, un doble Enter o un Enter sostenido, y qué tiene que hacer la persona para confirmar de verdad. Si reutilizas la casilla del turno 9, di con qué texto (la de hoy dice «Leí la cifra: quiero pagar {amount}.» y en el caso de la INE todavía no se paga nada) y qué pasa con la marca cuando llega otro `409` o cambia `G`.
2. El «Rojo» que le falta al criterio 13 para cuidarlo, y qué mide `qa` en navegador.
3. Si el servidor ya construido tiene que cambiar por esto (lo esperado es que no): dilo con `fichero:línea`.
4. Textos EXACTOS es/en de lo que añadas, en llano.

## Límites
- Lo mínimo: no reabras reglas ya ratificadas ni lo construido en el servidor, salvo que encuentres un hueco de dinero (entonces dilo primero en el informe).
- Todo nombre de código con `fichero:línea`; nombres de PANTALLA como están en `frontend/messages/es.json` (⛔ abrirlo entero).
- Lo que no puedas comprobar leyendo va como SUPUESTO para que lo mida `frontend` en su Paso 0.

## Informe (≤ 8 líneas)
Lo decidido para cada botón; el «Rojo» nuevo; si cambia el servidor; textos añadidos; qué renglones tocaste. No midas líneas ni bytes: los mido yo.
