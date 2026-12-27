# Encargo: `arquitecto`, §FRENO-RETENCION — que los avisos del correo digan la verdad y qué hacer (COR-Q11, COR-Q12, COR-Q13)

Copia: `/home/user/tcg-vault-mx/.claude/worktrees/freno-retencion` (rama `claude/freno-retencion`, código `01ee2fe2`; encima solo dos commits de tablero). No escribas en la copia principal. Escribes SOLO documentos de arquitecto en esa copia; yo mido y commiteo.

## Qué halló calidad (sobre `01ee2fe2`; veredicto «aprobado con observaciones»; está en `docs/STATUS.md` de esa copia, sección QA)
- **COR-Q11 IMPORTANTE:** los renglones `unheld` y `run` del bloque C (anexo `docs/API_CONTRACT_FRENO_RETENCION.md`, líneas 26 y 27) no dicen QUÉ HACER; el bloque A sí lo dice. Medido: un salto que no quedó retenido y llega al día siguiente ⇒ 0 de 10 retenidas: solo lo arregla el dueño a mano. «Ver precios por revisar» no lista esas cartas; el correo nombra hasta 5 y «Y {m} más.», y el renglón `run` no nombra ninguna. La excepción a lo automático (límite FRENO-D3, anexo línea 52) no está escrita en `PROJECT.md`.
- **COR-Q12 MEDIA:** si una corrida posterior del mismo día ya abrió el caso (ya quedó retenido), el correo sigue diciendo «No se pudo retener… puede estar publicado» (1 de 1). Y, por código (`mxDaysRange(day, day)` en `backend/src/modules/spend-alerts/spend-digest-sections.ts:89` y los horarios por defecto), un fallo de las 06:00 de México se avisa 26 horas después.
- **COR-Q13 BAJA:** lectura caída 2 veces con 3 variantes (1 retenida, sin cambios) ⇒ el correo dice «no pudo correr para 6 precios… publicado sin revisar» (1 de 1): cuenta doble e incluye la que sí está retenida.

## Por qué vuelve a ti
Son avisos de dinero que lee el dueño, que no es programador. Hoy pueden (a) decirle que un precio «puede estar publicado» cuando ya está retenido, (b) darle un número mayor que el real, y (c) avisarle de un problema sin decirle qué hacer ni dónde están TODAS las cartas afectadas. Del dueño: `/home/user/tcg-vault-mx/HECHOS.md:305` («Arregla antes de publicar»).

## Qué decides (no te dicto la solución)
1. Para cada renglón (`held`, `unheld`, `run`): qué debe hacer el dueño al leerlo, dicho en una frase llana, y por dónde llega a TODAS las cartas afectadas (no solo a 5). Si para un caso el sistema no sabe cuáles son (la fila `run:{uuid}`), di qué se le dice sin mentir.
2. COR-Q12: qué dice el correo cuando una corrida posterior ya lo retuvo, y si el aviso de un fallo puede salir antes (¿por qué 26 horas?). Regla, texto y criterio con su rojo.
3. COR-Q13: qué cuenta exactamente cada número (precios distintos que de verdad están sin revisar). Criterio con su rojo.
4. La excepción a lo automático: dónde debe quedar escrita. `PROJECT.md` mide 12,273 B de 12,288: si debe vivir ahí, tendrás que hacer sitio sin perder nada (yo comparo el diff entero); si basta el anexo, di por qué.
5. FRENO-D3 (juzgar ANTES de escribir el precio) sigue siendo lote aparte: no lo diseñes aquí. Solo que el aviso sea honrado sobre eso (hoy nadie lo retiene solo).

## Límites
- Anexo: hoy 59 líneas y 10,141 B; tope nuevo 70 líneas y 11,600 B. No muevas de sitio las líneas existentes si puedes evitarlo: edita en su línea y añade al final (criterios desde FR-15, cada uno con su «Rojo:»).
- Textos literales en es y en, con su singular, como ya hiciste en las líneas 25 a 27.
- Sin migración ni job nuevo salvo que lo justifiques (anexo línea 51).
- No toques `docs/API_CONTRACT.md` (está al tope).

## Informe (≤ 10 líneas)
Qué decidiste en cada punto; `fichero:línea` de lo escrito; qué cambia `backend` (en palabras) y si toca alguna pantalla (`frontend`); si queda pregunta para el dueño (con valor por defecto); y lo que NO pudiste comprobar por lectura.
