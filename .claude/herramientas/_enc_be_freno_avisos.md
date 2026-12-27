# Encargo: `backend`, §FRENO-RETENCION — los avisos del resumen de las 08:00 (COR-Q11, COR-Q12, COR-Q13)

Copia: `/home/user/tcg-vault-mx/.claude/worktrees/freno-retencion` (rama `claude/freno-retencion`, cabeza `8e0feef0`; el código que ya pasó compuertas es `01ee2fe2`). No escribas en la copia principal. Reglas duras: lee ENTERO `/home/user/tcg-vault-mx/.claude/herramientas/_reglas_constructores.md` (26 líneas). Tu carpeta: `/tmp/claude-0/s/336600705582/scratchpad/be-fr2` (con su `tmp`); datos de Postgres en `/var/tmp/be-fr2-pg`; puertos SOLO 62000-62499.

Contrato: `docs/API_CONTRACT_FRENO_RETENCION.md` de esa copia (64 líneas: léelo entero). Lo nuevo: §2 (líneas 15-31), §3 (33-34), FR-14 a FR-17 (50-53) y §5. En `docs/DECISIONES.md`, las dos entradas que empiezan «Avisos (COR-Q11» y «`ready` solo si» (búscalas con `Grep`).

## Qué halló calidad sobre `01ee2fe2` (su tablero: `docs/STATUS.md` de esa copia, sección QA)
- COR-Q11 IMPORTANTE: los renglones `unheld` y `run` no dicen qué hacer; «Y {m} más» deja cartas sin nombrar y ninguna pantalla las lista; un salto no retenido NO lo retiene la corrida del día siguiente (0 de 10).
- COR-Q12 MEDIA: el correo sigue diciendo «no se pudo retener» aunque una corrida posterior ya retuvo (1 de 1); un fallo de las 06:00 MX se avisa 26 h después.
- COR-Q13 BAJA: la misma variante cuenta doble y entra la ya retenida (1 de 1).

## Paso 0 (antes de escribir código; con `fichero:línea` y cifras; si algo no se puede, PARA e informa)
a) Renglones `run` (anexo línea 29): «mercado anterior (misma fuente) → vigente». ¿De dónde se lee el mercado ANTERIOR de la misma fuente de una variante cuyo precio ya se escribió? Di tabla, índice y cuántas consultas cuesta para N claves (por tandas, no una por carta). Si ese dato no existe o no se puede leer sin recorrer tablas enteras, PARA: no inventes un sustituto (vuelve al arquitecto).
b) Tamaño del correo: arma el resumen (HTML y texto) con 15, 300 y 3,000 cartas en `run` más 7 `unheld`, y da los bytes de cada uno. Gmail recorta lo que pasa de unos 102 KB. No decidas tú un tope: da las cifras; si 300 cartas no caben en 102 KB, dilo ARRIBA del informe como POR RATIFICAR.
c) Ventana (anexo línea 24: «de las 08:00 MX del día resumido a las 08:00 del siguiente»): mídela por la hora en que la fila se ESCRIBIÓ (`createdAt`), no por `after.at`. Motivo: una fila que no se pudo escribir y entra en la corrida siguiente (FR-8) lleva un `at` viejo; con la ventana por `at` no saldría nunca. `at` solo sirve para saber si el caso «cubre» el fallo. Si lees el contrato de otro modo, PARA y dilo (POR RATIFICAR).
d) A qué hora exacta se arma y se manda hoy el resumen, y qué pasa con una fila escrita entre las 08:00 y el envío real: no debe perderse ni salir dos veces. Dilo y fíjalo con una prueba.

## Qué construir (solo `backend/`; sin migración, endpoints, job ni `frontend`)
1. Fila `pricing.brake_failed`: en la fila `run` de lectura común, `after.keys` (las `variantKey` de la tanda) en lugar de `variants`; en todas, `after.at` = hora del fallo. R1 a R5 NO se tocan: en `pricing/price-review.service.ts` solo cambia lo que escribe la fila.
2. Bloque C al armar el correo (`spend-alerts/spend-digest-sections.ts`): junta las variantes distintas, consulta `vigenteReviewCases` y clasifica cada una UNA vez en `held`, `ready`, `unheld` o `run` como dice la línea 24, con la regla de «cubrir» (`unheld`: la base del caso = `fromCents` de la fila más antigua; `run`: el caso nació antes de su `at`). En FR-16, «`run` con caso posterior, igual» quiere decir que tampoco pasa a `ready`: se queda en `run`.
3. Textos ES y EN EXACTOS del anexo (líneas 25-30), con `{ruta}` / `{path}` y sus singulares. TODAS las cartas en `unheld` y en `run` (ya no hay «Y {m} más»). `run`: de mayor a menor cambio en proporción, suba o baje (una baja a la décima parte sale antes que un alza del doble); las que no tienen anterior, al final. `Abrir Inventario` cuando hay `unheld` o `run`.
4. Fila ilegible o consulta fallida ⇒ TODO el bloque «sin leer», como el A; no se salta.

## Pruebas (rojo primero; ⛔ `skip`/`only`; ⛔ `new RegExp(` armado con argumentos: lo marca Semgrep)
- FR-14, FR-15, FR-16 y FR-17, cada uno con su rojo (el del anexo). Lo repetido, como k/N.
- Paso 0 c: fila escrita tarde con `at` viejo ⇒ sale en el resumen de la ventana en que se escribió (rojo: se pierde). Paso 0 d.
- Las `freno-retencion*` que ya existen cambian solo por el contrato (textos, `keys`, ventana): lista CADA `expect` cambiado con `fichero:línea`, antes y después. Ninguna otra prueba existente cambia (FR-3).
- Dos casos que te pido fijar tal como quedan escritos, sin cambiarlos: (1) consulta `vigenteReviewCases` caída al armar ⇒ bloque «sin leer», y di si esas filas vuelven a salir otro día o no; (2) variante `unheld` sin base (`fromCents` nulo) con caso vigente ⇒ no está «cubierta» ⇒ sigue `unheld`.

## Correr (como la CI: `NODE_ENV=test`; integración con `--runInBand`, por tandas)
Unitarias de `pricing` y `spend-alerts`; integración de freno, evidencia, resumen, `price-review*` y `price-ingest*` (di cuáles y k/N); `tsc --noEmit` (4 GB) y lint rc 0. Deja una muestra del correo en ES y en EN (HTML a archivo, datos inventados) con 2 `held`, 1 `ready`, 3 `unheld` y 8 `run` en `/tmp/claude-0/s/336600705582/scratchpad/freno-muestras` (esa carpeta NO se borra).

## Etapas y commits
E1 fila (`keys`, `at`) con sus pruebas · E2 ventana y clasificación con FR-14, FR-16, FR-17 · E3 textos y listas con FR-15 y la muestra · tu sección «Backend» de `docs/STATUS.md` SUSTITUYENDO (el tablero está en 148 de 150 líneas), en commit propio `[skip ci]`. Tu último commit, de código y sin `[skip ci]`.

## Informe (≤ 15 líneas)
LISTO / NO LISTO / PARÉ EN EL PASO 0 · Paso 0 a-d con `fichero:línea` y cifras · commits · FR-14 a FR-17: qué mediste y su rojo · `expect` cambiados · k/N de cada suite · POR RATIFICAR · NO MEDIDO · limpieza (`ps` y `lsof` resumidos; carpeta y datos borrados, salvo `freno-muestras`).
