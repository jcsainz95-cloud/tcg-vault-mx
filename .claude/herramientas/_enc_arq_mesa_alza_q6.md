# Enmienda corta a §MESA-ALZA: el alza no debe poder confirmarse sin tiempo de leer la cifra (MA-Q6, MA-S3)

Rol `arquitecto` (sin Bash). Copia `/home/user/tcg-vault-mx/.claude/worktrees/mesa-alza`, rama `claude/mesa-alza`, cabeza `740c50f84b3aadd3aac795abc749ae7ef8337980`. ⛔ No escribas en la copia principal. Contrato: `docs/API_CONTRACT_MESA_ALZA.md` (109 líneas). Lee la «Regla» 6 (línea 17), «Señales para la pantalla» (30-38), «Textos» (39-54) y «Aceptación» 12 a 14 y 19 (83-90); no hace falta leerlo entero.

## El hallazgo (medido por las dos compuertas el 26-dic sobre `354fd8e0`; tienda compilada y servidor real)
La regla 6 pide confirmar un alza con un segundo toque que ya lleva la cifra (`expectedApprovedCents`). Ese segundo toque puede llegar antes de que nadie pueda leer la cifra:
- doble clic (120 y 300 ms entre clics), con sitio en pantalla: guarda el alza 60 de 60;
- doble Enter a 120 ms: 10 de 10; Enter sostenido 0.5 s: 3 de 3;
- la cifra estuvo a la vista entre 71 y 453 ms antes de guardarse;
- guarda la cifra exacta (el servidor cumple la regla 6) y no paga por sí solo: pagar es otro paso;
- si la pantalla se desplaza al salir el aviso, el segundo clic no guarda (0 de 60) y puede caer en «Bajar precio ▾».
Calidad lo anotó como MA-Q6 (MEDIA); seguridad, como MA-S3 (BAJA: Enter mantenido, o dos Enter separados por más tiempo que la respuesta, 10 de 10 y 10 de 10).
Hoy, al llegar el `409`, la pantalla pone el foco en el mismo botón, que ya dice «Aprobar y pagar {amount}» (`frontend/src/app/[locale]/(admin)/admin/m5/M5View.tsx:684-690`): un Enter repetido confirma.

## Lo que decides (no te dicto la solución)
1. Qué cuenta como confirmación válida, de modo que quien aprueba haya podido leer la cifra: la regla en una o dos frases, para ratón, toque y teclado; y si vive en la pantalla, en el servidor o en ambos. Sin migración.
2. Qué ve o nota quien aprueba si su segundo toque llega demasiado pronto (texto exacto en español e inglés si hay texto; si no lo hay, dilo).
3. El segundo clic que, tras el desplazamiento, cae en otro control («Bajar precio ▾»): cubierto por tu regla o límite conocido.
4. Un criterio de aceptación NUEVO (el 20) con su rojo, medible en navegador (es/en, 390 y 1280) y, si aplica, en servidor. Di si algún `expect` existente puede cambiar (lista CERRADA).

Restricciones: no cambies las reglas 1 a 12 ni los criterios 1 a 19 salvo lo imprescindible; lote CHICO; accesible (teclado y lector de pantalla: nada que dependa solo del ratón ni de ver un color); no alargues el camino normal (aprobar al pactado sigue siendo un toque); la confirmación sigue llevando la cifra exacta.

## Dónde escribes
`docs/API_CONTRACT_MESA_ALZA.md` (hoy 109 líneas y 21,745 B; tope 116 líneas y 23,000 B) y UNA entrada corta al final de `docs/DECISIONES.md` (unos 3 renglones; pasa de 440 KB: solo Grep + Edit). No borres encabezados ni pegues dos líneas en una. Cada nombre de código o de pantalla que cites, compruébalo con Grep. Sin nombres de personas ni correos.

## Informe (≤ 5 líneas)
La regla y dónde vive; texto o textos; criterio 20 y su rojo; `expect` que cambian; preguntas al dueño (máximo 1, con su defecto); lo NO comprobado.
