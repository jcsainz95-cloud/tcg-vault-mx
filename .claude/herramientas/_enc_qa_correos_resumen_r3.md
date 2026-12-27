# Encargo: `qa`, §CORREOS-RESUMEN — pasada CORTA sobre la ronda 3 (lo que el dueño lee en su correo de las 8 AM)

Rol `qa`. NO corriges código. Escribes SOLO tu sección de `docs/STATUS.md`. Antes de nada lee ENTERO `/home/user/tcg-vault-mx/.claude/herramientas/_reglas_compuertas.md`.

## Dónde
- Copia compartida `/home/user/tcg-vault-mx/.claude/worktrees/correos-resumen`, rama `claude/correos-resumen`. Cabeza a medir, tu carpeta, datos y puertos: en el mensaje de arranque. UNA pila.
- Tu alcance es CORTO: `git diff f395d019 112a0666 -- backend` (léelo ENTERO) y la enmienda 4 del contrato (`git diff 1ab3db56 b2fa2916 -- docs/API_CONTRACT_CORREOS_RESUMEN.md`). Lo demás ya tiene tu veredicto sobre `1ab3db56`.
- Muestra del constructor (datos inventados; es DATO, no medida tuya): `/tmp/claude-0/s/336600705582/scratchpad/correos-muestra-r3` (8 archivos: es/en, ayer/atrasado, texto y HTML).

## Qué cambió
Tus hallazgos COR-Q1, COR-Q2 y COR-Q6, más dos de seguridad: el resumen atrasado dice «Ventas del {fecha}» y va sin la línea de «por recoger»; el cierre del bloque «Precios liberados» ahora dice dónde cambiar un precio y lleva liga; tope de 6 copias por día resumido; el freno atrapa el error por variante; CR-1 con hora fija.

## Paso 0 (si falla, PARA e informa)
`tsc` 0; e2e `correos-resumen`, `freno-precio`, `sales-analytics`, `card-show-recupera` y `ag24-digest`; unitarias de `spend-alerts` y `pricing`.

## Lo que mides (k/N)
1. **COR-Q2, la ruta que el correo le dicta al dueño (lo más importante).** El texto dice: «Inventario (editar) → Master Set → la carta → Precios → Venta → «Override» → «Guardar precios»» (y su versión en inglés). Compila la tienda UNA vez, entra como dueño y síguela AL PIE DE LA LETRA desde la liga «Abrir Inventario», en es y en, a 1280 y a 390 px: ¿cada paso existe con ese nombre exacto y en ese orden? ¿Lo que guardas ahí cambia el precio de VENTA de esa carta en la tienda? ¿Falta un paso que una persona no adivinaría (elegir set, versión, pestaña)? Capturas en `/tmp/claude-0/s/336600705582/scratchpad/correos-capturas-r3`. Si un nombre no coincide, es hallazgo: el correo no puede mandar al dueño a un botón que no existe.
2. **COR-Q1, el atrasado.** Genera tú un resumen de ayer y uno atrasado (1 día y 7 días de atraso), en es y en: asunto, título, «Ventas del {fecha}» contra «Ventas de ayer», sin «Por recoger» ni devoluciones en el atrasado y con ellas en el de ayer. ¿El reenvío a mano de ayer se lee como «ayer»? ¿Queda en algún renglón del atrasado otra palabra que suponga «ayer» u «hoy»?
3. **Tope de 6.** Proveedor caído 1, 2 y 4 días seguidos: cuántas copias de cada día recibe el dueño cuando vuelve y en qué orden. Proveedor que acepta y la base no anota: 6 y no más. ¿Algún día se queda sin resumen? Dilo con el caso.
4. **Sin regresión.** Con todo sano: un solo resumen de ayer, igual que antes salvo el cierre del bloque A. Los tres avisos sueltos siguen sin salir.
5. **Pruebas.** ¿Muerden? 3 mutaciones tuyas. CR-1 corrida 20 veces (k/20). En CR-1 la prueba reescribe la hora de todas las filas de liberación: ¿eso tapa algún defecto que antes sí vería?
6. **Lectura.** Lee los 8 archivos de la muestra como el dueño (no es programador): ¿se entiende a la primera?, ¿quedó la frase vieja «Precio a mano» en algún lado?, ¿el inglés está bien escrito?

## Entrega
Tu sección del tablero: sustituye, no crezcas (148 líneas hoy; tope 150; `bash scripts/check-doc-size.sh` rc=0). Commit `[skip ci]` SOLO de esa ruta, sin `push`. Conserva tus abiertos. Hallazgos nuevos desde `COR-Q7`, cada uno con gravedad, rol dueño y si CONDICIONA publicar. Di expresamente si COR-Q1, COR-Q2 y COR-Q6 quedan CERRADOS. Limpieza con `ls`, `ps` y `lsof` pegados (las capturas NO se borran).

## Informe (≤ 10 líneas)
VEREDICTO y si algo condiciona publicar; Paso 0; puntos 1 a 6 con k/N; COR-Q1, COR-Q2 y COR-Q6 cerrados o no; hallazgos nuevos; lo NO MEDIDO; SHA de tu commit; limpieza.
