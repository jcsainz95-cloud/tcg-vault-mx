# Encargo: `arquitecto`, §MESA-ALZA-TOTAL (10.º) — tras un alza en la mesa, el TOTAL de la solicitud vuelve a pasar por la INE y por el tope por solicitud (módulo `buylist`: DINERO)

Rol `arquitecto` (sin Bash). Diseñas; no construyes. Escribes SOLO: el anexo NUEVO `docs/API_CONTRACT_MESA_ALZA_TOTAL.md` (≤ 16 KB) y UNA entrada en `docs/DECISIONES.md` (≈468 KB: Grep + Edit junto a las de §MESA-ALZA; nunca lo abras entero). No toques `docs/API_CONTRACT.md` (al tope), `PROJECT.md` (12,273 de 12,288 B) ni `docs/ARCHITECTURE.md`: si crees que hace falta, dilo en el informe en vez de escribirlo.

## Dónde
Copia `/home/user/tcg-vault-mx/.claude/worktrees/mesa-alza-total`, rama `claude/mesa-alza-total` (= `claude/mesa-alza` en `04798db6`: servidor y pantalla de §MESA-ALZA ya construidos, AÚN SIN pasar sus compuertas). Usa rutas ABSOLUTAS de esa copia; no escribas en `/home/user/tcg-vault-mx` (copia principal). Yo mido tamaños, leo tu diff y commiteo.

## El problema (LEÍDO en código por dos arquitectos y por mí; NADIE lo ejecutó)
Llega una versión que vale más que la pactada y se aprueba (desde §MESA-ALZA: viendo la cifra, y el operador dentro de su tope). El TOTAL de la solicitud sube y no se vuelve a comparar ni con el umbral de INE ni con el tope por solicitud: esas dos comprobaciones solo existen al cotizar y al emitir la oferta; al aprobar solo se mira el tope por línea y al pagar solo el mensual (referencias en la sección «Fuera» de `docs/API_CONTRACT_MESA_ALZA.md`: son de una base anterior, RE-LOCALÍZALAS con Grep). Un vendedor que declara versiones baratas y manda las caras puede acabar cobrando por encima del umbral de INE sin INE en el expediente, o por encima del tope por solicitud. Visto de paso (va en este lote): al emitir la oferta no se mira si la INE del expediente está rechazada; al cotizar sí.

## Lo ya decidido (no se re-pregunta)
- `docs/API_CONTRACT_MESA_ALZA.md` (108 líneas: léelo ENTERO; es el contrato del lote anterior). Su «Fuera» dice qué haría falta y su pregunta 4 al dueño trae el defecto que RIGE: «Tú sí, el operador no. La INE se exige siempre, sin excepción.»
- `/home/user/tcg-vault-mx/HECHOS.md` línea 22: la INE la ve y la verifica solo el súper-admin; los topes NO se le muestran al cliente (política interna). Línea 537: lotes chicos, una cosa por publicación; este lote es SOLO esto.
- `PROJECT.md:14-15`: el operador ofrece «hasta su tope»; el súper-admin «autoriza ofertas sobre tope».
- Diales de fábrica (`backend/src/modules/settings/settings.constants.ts:562-564, 718`): tope por solicitud 300000, umbral de INE 300000, mensual 1000000, operador 150000. Los de la tienda real: NO MEDIBLE (nadie lee su base).

## Lo que te pido
Un contrato que `backend` y `frontend` puedan construir sin preguntarte:
1. **La regla**, en centavos y con ejemplos numéricos: qué se compara contra qué (di si es el mismo bruto de las reglas 2, 4 y 5 de §MESA-ALZA u otro, y por qué), en qué actos (los del alza: decisión por carta y recibir con versiones; di si algún otro camino sube el total), para qué roles, dentro de qué transacción y en qué ORDEN frente a los errores de §MESA-ALZA (`409 CONCURRENT_UPDATE`, `403 OVER_OPERATOR_CAP`, `409 PRICE_INCREASE_NOT_CONFIRMED`). Qué pasa con una solicitud «en persona» (allí la INE se coteja al recibir) y con una línea «No llegó» que reaparece.
2. **INE:** qué cuenta como «tiene INE» (en expediente, verificada, rechazada, borrada por retención) y que signifique lo MISMO al cotizar, al ofertar y en el alza; incluye el hueco visto de paso. Qué ve quien atiende, qué se le dice al vendedor y por dónde (la regla AUTO del proyecto para avisos automáticos: léela donde esté escrita), y cómo se destraba (el vendedor sube su INE: ¿la carta queda esperando?, ¿en qué estado?, ¿con qué plazo?, ¿quién la retoma?).
3. **Tope por solicitud:** con el defecto de la pregunta 4 (el súper-admin sí, confirmando la cifra; el operador no). Cómo se entera el súper-admin de que está pasando el tope (hoy solo ve la cifra) y qué queda en la bitácora. El override por vendedor solo se escribe por API: di si entra en la cuenta.
4. **Lo que NO cambia:** aprobar al pactado, bajas, rechazos, cotizar y ofertar sin alza; `off`, `shadow` y `on` de «Precios con evidencia».
5. **Textos** es/en exactos (tabla), sin enseñarle topes al cliente; nombres de pantalla EXACTOS como están hoy (Grep en `frontend/messages/es.json`; nunca lo abras entero).
6. **Supuestos** que el constructor debe MEDIR antes de construir (Paso 0: el primero, reproducir el problema); **criterios de aceptación** numerados, cada uno con su prueba «en rojo»; reparto `backend` / `frontend` / `qa`; **base de datos** (evita migración; si hace falta, dilo arriba); **reversa**; y **preguntas al dueño** con su defecto (solo las que sean suyas: dinero o texto que ve el vendedor).
7. Lo que dejas **fuera** y por qué.

## Cuidados
- Es dinero y es identidad. Si ves un caso en que se pague de más, o en que una carta quede atorada (ni se puede pagar ni devolver), dilo PRIMERO en tu informe.
- No inventes nombres de código: cada función, constante o clave que cites, con `fichero:línea` de ESTA copia.
- §MESA-ALZA aún puede cambiar en sus compuertas: marca qué partes de tu contrato dependen de su código.
- No abras enteros `buylist.service.ts` (≈12,000 líneas), `es.json`, `en.json` ni `api.ts`: Grep + Read con `offset`/`limit`.

## Informe (≤ 12 líneas)
Archivos escritos (líneas y tamaño aproximado); la regla en dos frases; casos de dinero o de carta atorada que viste; supuestos por medir; preguntas al dueño con su defecto; qué depende del código de §MESA-ALZA; lo que NO pudiste comprobar.
