# Encargo: `seguridad-lead`, §MESA-ALZA — pasada CORTA sobre el arreglo de pantalla MA-Q2 (dinero: confirmación de un alza)

Rol `seguridad-lead` (tech lead + ataque + defensa). NO corriges código. Escribes SOLO tu sección de `docs/STATUS.md`. Antes de nada lee ENTERO `/home/user/tcg-vault-mx/.claude/herramientas/_reglas_compuertas.md`.

## Dónde
- Copia `/home/user/tcg-vault-mx/.claude/worktrees/mesa-alza`, rama `claude/mesa-alza`. Cabeza a medir: en el mensaje de arranque.
- Tu alcance es SOLO `git diff 49eeebdd 354fd8e0` (5 archivos: `M5View.tsx` +53, `price-increase.tsx` 7, una prueba vitest +15, la spec Playwright +57 y el tablero). El servidor NO cambió (0 líneas en `backend/` desde `fa3fc3a3`): tu veredicto del lote (tablero `49eeebdd`, sobre `590d375c`) sigue vigente y no se repite.
- Tu carpeta y puertos: en el mensaje de arranque. Es una pasada de LECTURA con las pruebas de la tienda; levanta una pila solo si una duda lo exige (y dilo).

## Qué cambió (dicho por `frontend`)
Tras el primer toque de un alza la pantalla desplaza lo justo para que el aviso y el botón «Aprobar y pagar {amount}» queden por encima de la barra de pago; con el tope del operador el foco va al aviso; tras «la carta cambió» el foco va a su aviso y la pestaña fijada por ese aviso se suelta al buscar. No cambian textos, contrato ni servidor.

## Lo que respondes (con `fichero:línea` o k/N)
1. **¿Cambia qué se envía al servidor o cuándo?** Lee el diff ENTERO. ¿Alguna ruta nueva dispara `decisionMutation` sin un clic explícito? ¿Se toca `expectedApprovedCents`, `expectedRevisionProposedAt` o el cuerpo de la petición?
2. **Confirmar sin haber visto la cifra.** El foco va al botón que confirma y la página se mueve sola. ¿Un doble clic o un doble Enter rápidos pueden guardar el alza sin que la cifra haya estado a la vista? ¿El desplazamiento puede dejar el botón de confirmar justo bajo el puntero donde antes estaba otra cosa? Compáralo con el comportamiento anterior al arreglo (`49eeebdd`): di si el arreglo lo empeora, lo deja igual o lo mejora. Mídelo si puedes (vitest o la spec Playwright con la tienda simulada); si no, razónalo sobre el código.
3. **Operador sobre su tope:** tras el `403`, ¿la pantalla ofrece algún camino nuevo para insistir o confirmar? ¿El botón sigue apagado?
4. **Calidad (tech lead):** ¿el cambio es mínimo y vive en un solo sitio? ¿El código de producto depende de atributos de prueba (`data-testid`) más que antes? ¿Los candados nuevos (vitest y Playwright) pueden fallar en la CI sin defecto? 2 mutaciones tuyas (quitar `revealAboveBar`; que el foco vaya siempre al botón) y cuántas pruebas caen.
5. **Errata de tu sección:** al compactar quedó escrito «3-S-5» donde decía `L3-S-5`. Repón el id (sigue abierto).

## Entrega
Tu sección del tablero: sustituye, no crezcas (el archivo está en 150 líneas, que es el tope; `bash scripts/check-doc-size.sh` rc=0). Commit `[skip ci]` SOLO de esa ruta, sin `push`. No pierdas los ids abiertos de tu sección (MA-S1, MA-S2, S7, PC-T1 y los previos). Hallazgos nuevos desde `MA-S3`, cada uno con gravedad, rol dueño y si CONDICIONA publicar. Limpieza con `ls`, `ps` y `lsof` pegados.

## Informe (≤ 8 líneas)
VEREDICTO del arreglo en SEGURIDAD y en CALIDAD, y si algo condiciona publicar; puntos 1 a 5; hallazgos nuevos; lo NO MEDIDO; SHA de tu commit; limpieza.
