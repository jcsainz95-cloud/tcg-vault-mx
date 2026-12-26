# Encargo: compuerta de CALIDAD de §EVIDENCIA-L5 tras unirle L4 y lo publicado (pasada CORTA)

Módulo `pricing` (dinero) y panel del dueño. Eres un agente nuevo: no conoces los lotes. `seguridad-lead` mide a la vez, por su cuenta (la fusión, permisos, la carrera del encendido automático, mutantes): no lo repitas. Lo tuyo: que lo ya aprobado de L5 siga valiendo en la unión, que con el interruptor apagado no aparezca nada, y que nada de lo publicado desde tu pasada descoloque el aviso.

Lee primero ENTERO `/home/user/tcg-vault-mx/.claude/herramientas/_reglas_compuertas.md` (reglas duras). Tu carpeta: `/tmp/claude-0/s/336600705582/scratchpad/qa-l5-u`; datos de Postgres: `/var/tmp/qa-l5-u-pg`; puertos SOLO 60000-60499. UNA sola pila. Compilas la tienda UNA vez (eres el único que compila ahora; comprueba antes `pgrep -fc 'next/dist/bin/next'` = 0). Hay otros dos agentes en la máquina (puertos 61000-62499): no toques nada suyo.

## Dónde
Copia compartida `/home/user/tcg-vault-mx/.claude/worktrees/evidencia-l5`, rama `claude/evidencia-l5`. CABEZA a medir: `bcd6de78cd380ca36a6ca6d1d42ce294ed57da7c` (fusión del orquestador: padres `679ae8df` = L5 tal como se aprobó, y `6090228d` = L4 ya unido con `production` `3f9b8f89` y con la PR 223). Lee ENTERO `docs/API_CONTRACT_EVIDENCIA_L5.md` (60 líneas: contrato, reglas 1 a 9, textos, criterios 1 a 15). Tu veredicto anterior (3.ª pasada, sobre `fac824c9`): `git show 679ae8df:docs/STATUS.md`, sección `## QA`.

## Qué cambió desde tu veredicto
El código de L5 NO cambió (lo propio de L5 frente a `6090228d`: 22 archivos, +1298/−28; `git diff --stat 6090228d bcd6de78`). Lo nuevo es lo que entró por el otro lado (PR 216 a 222 y la 223; `git diff --stat d3b5a75f 6090228d`). De los archivos que L5 toca, el otro lado solo tocó `frontend/src/lib/api.ts` (+7) y `frontend/src/types/contract.ts` (+13), medido por el orquestador. Lo que no es choque de líneas y sí puede cruzarse: §BUSCADOR-MOVIL (PR 220) puso en celular un buscador fijo en la cabecera de la tienda (barra de 137 px). Comprueba si el panel de administración comparte esa cabecera: si la comparte, la llegada con `#precios-evidencia` (regla 6, `scroll-mt-24`) a 390 px es lo primero que mides.

## Paso 0 (si falla, PARA e informa de inmediato: vuelve al rol dueño)
`tsc --noEmit` de backend y typecheck de frontend; `price-evidence-health` y `price-evidence-rondaB` (backend); los `*.test.tsx` que L5 tocó (`AdminDashboard.evidence`, `PriceEvidenceSection.failure`, `PriceEvidenceSection`).

## Qué mides (k/N)
1. SUITES sobre la unión: las `price-evidence-*` del backend en los dos órdenes (incluyen las de L4) y vitest de `m10`, Inicio y lo que use `QueryState`.
2. PANTALLA (tienda compilada sin simulados; es y en; 390 y 1280 px; UNA pasada por combinación): criterio 7 (aviso `now` con la tabla rota de verdad y aviso `recorded`, en Inicio y en la sección; texto igual al contrato; cada variante con su enlace) y criterio 9 (llegada desde el enlace de Inicio con lo de arriba retrasado ≥ 1 s: título «Precios con evidencia» y aviso enteros en la ventana, sin scroll horizontal, «Guardar modo» pulsable). Di si algo publicado desde tu pasada lo descoloca.
3. APAGADO (es lo que rige hoy: el dueño dijo el 23 que apagó «Precios con evidencia»): con el modo en `off` y en `shadow`, `health` responde `readFailure: null` sin leer evidencia ni bitácora, aun con la tabla rota; 0 avisos en Inicio y en la sección; el selector marca lo guardado y guardar `off` → `shadow` → `off` funciona con el informe caído (regla 3); operador y `super_admin` no dueño: 0 avisos y 0 peticiones a `health`.
4. HUMO de lo publicado con el aviso `now` a la vista: Inicio y «Solicitudes de venta» (`/admin/m5`, pestañas «Verificando» y «Por pagar») cargan sin errores de consola. Una pasada.
5. EL TEXTO PARA EL DUEÑO: lee `/home/user/tcg-vault-mx/.claude/borradores-pr/body_evidencia_l5.md` (58 líneas; solo lectura) y marca cada frase FALSA, imprecisa o que ya no aplique, con la frase corregida y tu medida. Se escribió el 24: desde entonces se publicaron las PR 216 a 222, la 223 espera el botón del dueño, y el cuarto arreglo (L4) se publicará ANTES que este; esta PR se abrirá cuando L4 esté publicada.

## Conocido y ajeno (no es hallazgo salvo que resulte PEOR de lo declarado)
L5-Q7, L5-Q8, L5-S3; lo abierto de L4 que ya está en el tablero (L4-S2, L4-S3, L4-S6, L4-S7, L4-S8, L4-Q1, L4-Q4, L4-Q5, L4-Q6, L4-P1); PN-O2; DT-A28 (`price-evidence-falla` A28 al cruzar la medianoche UTC).

## Tu sección de STATUS
La que hay en la copia es la de L4 unido (`6090228d`). SUSTITUYE el veredicto por el de este lote y conserva compactos los abiertos que sigan abiertos: los `L4-Q…` de hoy y tus `L5-Q7` y `L5-Q8` (su texto: `git show 679ae8df:docs/STATUS.md`; la herramienta de ids no detecta esos prefijos). El archivo mide 149 líneas y el tope es 150: no añadas líneas netas.

## Informe (≤12 líneas)
VEREDICTO (APROBADO / APROBADO CON OBSERVACIONES / RECHAZADO) y si algo CONDICIONA publicar L5 con el interruptor apagado; k/N de los puntos 1 a 4; si el panel comparte la cabecera del buscador y qué pasó a 390 px; frases del borrador a corregir; hallazgos nuevos con id (siguiendo `L5-Q…`), severidad, rol dueño y fecha; lo NO MEDIDO; SHA de tu commit; limpieza hecha.
