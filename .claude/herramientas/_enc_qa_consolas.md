# Encargo: `qa`, §CONSOLAS-ANCLA — los paneles dicen lo que la tienda paga (módulos `pricing`, `inventory`, `buylist`: dinero a la vista)

Rol `qa`: revisas el diff, corres pruebas y recorres las pantallas en navegador real contra una pila real tuya. NO corriges código. Escribes SOLO tu sección `## QA` de `docs/STATUS.md`. Antes de nada lee ENTERO `/home/user/tcg-vault-mx/.claude/herramientas/_reglas_compuertas.md` (reglas duras).

## Dónde
- Copia compartida `/home/user/tcg-vault-mx/.claude/worktrees/consolas-ancla`, rama `claude/consolas-ancla`. Cabeza a medir, base del lote y lo publicado: vienen en el mensaje de arranque. El diff del lote es `git diff <base del lote> <cabeza>`; la rama trae además otros lotes ya revisados que esperan publicación (no son tu encargo). Contrato: `docs/API_CONTRACT_CONSOLAS_ANCLA.md` (102 líneas; léelo ENTERO).
- Tu carpeta `/tmp/claude-0/s/336600705582/scratchpad/qa-consolas`; datos de Postgres `/var/tmp/qa-consolas-pg`; puertos: los del mensaje de arranque. UNA sola pila (API + tienda + Postgres + Redis). El «antes» se mide con una segunda instancia SOLO del backend de la base del lote, o por lectura; no compiles dos tiendas.
- Tus capturas: `/tmp/claude-0/s/336600705582/scratchpad/consolas-capturas-qa` (no las borres). Las de `frontend`: `/tmp/claude-0/s/336600705582/scratchpad/consolas-capturas` (míralas; son de la tienda simulada).

## Qué es
Con «Precios con evidencia» en «Activa» (`on`), la cotización de compra ya usa el precio comprobado (lote L4), pero los paneles del dueño y de quien atiende seguían calculando la compra sobre el precio de mercado sin comprobar: decían que la tienda paga algo que no paga, y dos altas anotaban el costo con esa cifra. Este lote hace que ficha del binder, Bounties, controles, «Versiones» / «Comprar», «Alta por lote», alta por foto y la mesa lean la MISMA referencia que la cotización. Cuando la carta no tiene precio comprobado: la compra sale vacía (o el precio a mano), el bounty queda «EN PAUSA» y las altas piden teclear el costo. En `off` y `shadow` nada cambia.
Lo que nadie ha medido todavía y es lo principal de tu encargo: **la pantalla real contra el servidor real**, por rol. `backend` midió por HTTP; `frontend`, con la tienda simulada.

## Paso 0 (si algo falla, PARA e informa)
`tsc` de servidor y de tienda 0; las suites que el diff toca o añade (lístalas con `git diff --stat`) más `alta-lote-preview`, `alta-lote-subida`, `photo`, `photo-stock`, `price-evidence-l4`, `patron-compra`, `mesa-version`, `admin-bounties`, `bounty-cap`, `bounty-guard`; vitest de las carpetas tocadas; paridad de claves es/en; censo E2E (`./scripts/check-e2e-skip-census.sh`) rc=0. Di k/N y duración. **S3 (tuyo, del contrato):** un `vault_operator` entra a «Alta por lote» y sube una compra con `on`; si no puede, PARA.

## Lo que mides (cada punto con k/N; navegador real en es y en, a 390 y a 1280 de ancho)
1. **Criterios 1 a 16 del contrato**, uno por uno: conforme / no conforme / NO MEDIDO (6, 14 y 16 son de navegador).
2. **Cada fila de la tabla «Superficies»**, en `on` y sin precio comprobado: lo que la pantalla enseña es el «Después» y ninguna cifra de compra sale del precio sin comprobar. Y con precio comprobado A: la cifra del panel es LA MISMA que paga una cotización real de esa carta hecha en tu pila (compáralas en centavos; mínimo: normal, liga, patrón, español).
3. **El panel no miente:** una carta con bounty «EN PAUSA» ¿de verdad no paga el bounty al cotizarla y no aparece en Top Bounties de la tienda pública (lo afirma el texto `en_pausaAria`)? Un bounty «topado por el precio comprobado»: ¿la cotización paga exactamente la cifra del rótulo?
4. **«Comprar» de punta a punta, súper-admin:** sin comprobado y sin precio a mano ⇒ campo vacío con su frase, no guarda sin monto; con precio a mano ⇒ lo prellena y dice además su ayuda; lo tecleado se guarda tal cual (el servidor no rechaza ni recorta).
5. **«Alta por lote» de punta a punta, por rol:** la tabla del contrato celda por celda (súper-admin y operador × comprobado / sin comprobar sin precio a mano / sin comprobar con precio a mano). Operador: pantalla igual que antes del lote, SIN nota y sin ninguna cifra de mercado o sugerido (mira también lo que llega por la red). «Se venderá en», «se venderán en» y «pagaste» dicen lo mismo que antes del lote. Recarga a media captura: ¿algo nuevo quedó guardado en el navegador?
6. **Alta por foto, por rol:** operador sin precio comprobado ⇒ no guarda NADA del envío y el texto le dice qué hacer (¿se entiende?, ¿pierde las fotos que ya subió?, ¿qué pasa si el envío trae 5 cartas y solo 1 no tiene precio comprobado?); operador con comprobado menor que el mercado ⇒ costo al 70 % del comprobado; súper-admin sin comprobado ⇒ no confirma sin teclear costo; súper-admin con costo entre el comprobado y el mercado ⇒ pide confirmación y, confirmada, guarda. En español: el caso del criterio 15 con sus centavos.
7. **La mesa («Solicitudes de venta»):** línea con bounty en pausa ⇒ la frase del contrato y el consejo ya no usa la meta del bounty. «Precios por revisar»: una solicitud sin comprobado y con mercado ⇒ 0 entradas nuevas.
8. **`off` y `shadow`: igual que antes.** Mismas entradas contra la base del lote y contra la cabeza ⇒ mismas respuestas (mismas claves y centavos) en las ocho superficies; en pantalla, ninguna frase nueva.
9. **Uso real (UX):** frases EXACTAS del contrato (es y en); «EN PAUSA» se distingue de «rebasado» y de «precio explícito»; 390 de ancho; foco y teclado; lector de pantalla si puedes (si no, NO MEDIDO); coherencia con `docs/DESIGN_SYSTEM.md`. Di la fricción aunque no sea defecto: sobre todo, ¿entiende el dueño POR QUÉ un bounty está en pausa y qué puede hacer?
10. **Pruebas del lote:** ¿cada criterio tiene prueba que falle si se rompe (mira su «Rojo»)? 4 mutaciones tuyas en TU carpeta (dos de servidor, dos de pantalla) y cuántas pruebas caen. Lo que la tienda simulada añada para este lote: ¿aparece o hace algo en la tienda compilada sin simulación?

## Entrega
- Tu sección `## QA` de `docs/STATUS.md` en la copia compartida: sustituye, no crezcas (tope 150 líneas; `bash scripts/check-doc-size.sh` rc=0). Commit `[skip ci]` SOLO de esa ruta, sin `push`. Hallazgos con id `CA-Q1…`, severidad, rol dueño y fecha. No pierdas los ids abiertos que tu sección ya trae.
- Limpieza: tus procesos por PID, tu carpeta y tus datos borrados (`rm -rf` con ruta literal, sin barra final), con `ls`, `ps` y `lsof` pegados.

## Informe (≤ 14 líneas)
VEREDICTO (APROBADO / CON OBSERVACIONES / RECHAZADO) y si algo condiciona publicar; paso 0 y S3; criterios 1 a 16; puntos 2 a 8 con centavos; UX; mutaciones; hallazgos nuevos con id; lo NO MEDIDO; SHA de tu commit; limpieza.
