# Encargo: `seguridad-lead`, §CORREOS-RESUMEN — pasada CORTA sobre la ronda 3 (toca `pricing`: el freno de precios)

Rol `seguridad-lead`. NO corriges código. Escribes SOLO tu sección de `docs/STATUS.md`. Antes de nada lee ENTERO `/home/user/tcg-vault-mx/.claude/herramientas/_reglas_compuertas.md`.

## Dónde
- Copia compartida `/home/user/tcg-vault-mx/.claude/worktrees/correos-resumen`, rama `claude/correos-resumen`. Cabeza a medir, tu carpeta, datos y puertos: en el mensaje de arranque. Solo servidor. UNA pila.
- Tu alcance es CORTO: `git diff f395d019 112a0666 -- backend` (5 archivos de `backend/src`, 2 de pruebas; léelo ENTERO) y la enmienda 4 del contrato (`git diff 1ab3db56 b2fa2916 -- docs/API_CONTRACT_CORREOS_RESUMEN.md`). Lo demás de la rama ya tiene tu veredicto sobre `1ab3db56` (tu sección del tablero lo cuenta) y lo que trae `f395d019` es lo ya publicado: no lo repitas.

## Qué cambió
Tus hallazgos COR-S1 y COR-S2 y tres de calidad: (a) el freno de precios atrapa el error POR VARIANTE en sus dos recorridos (`price-ingest.service.ts`, `auto-link-price-gate.service.ts`); (b) el reintento solo del resumen tiene tope de 6 intentos por día resumido (1 a 3 en cualquier hora, 4 a 6 con 23 h entre ellos; el reenvío a mano con `day` no tiene tope); (c) el resumen atrasado dice «Ventas del {fecha}» y va sin línea operativa; (d) el cierre del bloque de precios liberados nombra la ruta de pantalla y lleva liga a `/admin/m1`; (e) CR-1 con hora fija.

## Paso 0 (si falla, PARA e informa)
`tsc` 0; e2e `correos-resumen`, `freno-precio`, `sales-analytics` y `auto-link-job`; unitarias de `pricing` y `spend-alerts`.

## Lo que atacas y mides (k/N)
1. **Dinero, COR-S1.** Con una variante cuya escritura falla (en la bitácora, en el cierre del caso, en la lectura del detalle), ¿las demás reciben su freno en los DOS recorridos? ¿La que falla sigue retenida, sin precio publicado a medias y sin fila suelta? ¿Atrapar por variante esconde una falla general (base caída: N renglones de error y nada más)? Di si alguien se entera.
2. **Copias, COR-S2.** Busca cómo recibir MÁS de 6 copias del mismo día resumido sin usar el reenvío a mano: dos procesos reclamando a la vez (la reserva lee y luego escribe: ¿hay candado?), fila atascada reclamada a los 30 min con el envío vivo, fila sin hora, reloj que salta. Cuenta el máximo que logres. ¿Quién puede disparar el reenvío a mano sin tope y cuántas veces?
3. **Lo que se pierde.** Con 6 intentos gastados, ¿ese día se queda sin resumen para siempre? ¿Qué ve el dueño (solo un renglón de error por hora en el registro: cuéntalos)? Di gravedad; no lo des por bueno ni por malo sin medirlo.
4. **Liga y textos.** La liga «Abrir Inventario» sale de la configuración del servidor: ¿puede apuntar fuera de la tienda con un valor hostil de la variable? ¿Sin variable, qué sale? ¿El renglón de error del freno imprime algo que no deba (datos, llaves)?
5. **Calidad.** ¿El cambio es el mínimo? ¿Las pruebas nuevas muerden? 3 mutaciones tuyas (una por (a), (b) y (c)). En CR-1 la prueba reescribe la hora de TODAS las filas de liberación de la base: ¿debilita algo o contamina otras pruebas del archivo?

## Entrega
Tu sección del tablero: sustituye, no crezcas (148 líneas hoy; tope 150; `bash scripts/check-doc-size.sh` rc=0). Commit `[skip ci]` SOLO de esa ruta, sin `push`. Conserva tus abiertos. Hallazgos nuevos desde `COR-S6`, cada uno con gravedad, rol dueño y si CONDICIONA publicar. Di expresamente si COR-S1 y COR-S2 quedan CERRADOS. Limpieza con `ls`, `ps` y `lsof` pegados.

## Informe (≤ 10 líneas)
VEREDICTO de SEGURIDAD y de CALIDAD y si algo condiciona publicar; Paso 0; puntos 1 a 5 con k/N; COR-S1 y COR-S2 cerrados o no; hallazgos nuevos; lo NO MEDIDO; SHA de tu commit; limpieza.
