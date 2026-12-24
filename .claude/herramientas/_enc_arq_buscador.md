# Encargo URGENTE: `arquitecto`, §BUSCADOR-MOVIL — ratificar tres puntos del constructor (decisión corta)

Eres un agente nuevo. Tus rutas: `PROJECT.md`, `docs/ARCHITECTURE.md`, `docs/API_CONTRACT.md`, `docs/DECISIONES.md`. No tienes Bash: lo que cites, léelo con Grep/Read (⛔ Read completo de archivos de más de 120 líneas; `docs/DECISIONES.md` pesa 400 KB: solo Grep y Edit). Trabajas en la copia `/home/user/tcg-vault-mx/.claude/worktrees/buscador-movil` (rama `claude/buscador-movil`, cabeza `069041ea`, nacida de lo publicado `f70f5949`). No hay cambio de contrato ni de base de datos: **solo decides y dejas UNA entrada en `docs/DECISIONES.md`** (≤ 12 líneas, al estilo de las últimas; `PROJECT.md` tiene 15 bytes libres: no lo toques). El commit lo hace el orquestador.

## El pedido del dueño (literal; 2026-12-24)
Está entero en `/home/user/tcg-vault-mx/.claude/herramientas/_enc_fe_buscador.md` (sección «El pedido del dueño»). Lo que importa aquí: «Campo de búsqueda siempre visible en el celular, a todo lo ancho, debajo de la barra de arriba y en todas las páginas.» · «CUIDADO - La barra de arriba es fija y crece de 77 a unos 137 px. La fila de FILTROS y Novedades también es fija: bájenla lo mismo para que no quede tapada.» · «URGENTE… Háganlo y publíquenlo ya.»

## Lo construido (medido por `frontend`; dicho por él)
`frontend/src/components/layout/HeaderSearch.tsx` (93 líneas) dentro de `StorefrontHeader.tsx`, solo en `< lg`: fila de 60 px (campo de 46 px + 14 de margen inferior) ⇒ barra de 77 a 137 px. Sin API nueva.

## Punto 1 — choca con una decisión anterior del dueño (el que importa)
`HECHOS.md:211` (2026-11-01, opción «A»): el dueño quitó el estimado PSA de la teja en celular porque «con el aviso de cookies abierto no cabía ninguna teja completa»; de ahí el criterio 943 «margen ≥ 20 px a 360×740» que vigila `frontend/e2e/measurement-on.spec.ts` (bloque «L-8 / L-10 · catálogo con el banner abierto», desde `:730`; la medida es `catalogGeometry`, `:689`: una teja es «completa» si su borde inferior queda 8 px o más por encima del aviso).
Con la barra 60 px más alta, a 360×740 y con el aviso de cookies abierto (solo primera visita):
- tejas SIN insignias: siguen 2 completas, margen 10.5 px (antes ≥ 20);
- tejas CON insignias (peor caso): margen −13.5 px, es decir, la primera fila queda 5.5 px detrás del aviso y ya no cuenta como «completa».
El constructor ajustó la prueba (POR RATIFICAR): tope del arranque de la rejilla 250 → 310 (`:745`, `:762`); margen 20 → 10 (`:751`); y en el caso con insignias QUITÓ «≥ 2 tejas completas» y dejó margen ≥ −14 (`:875`). A 390 px (iPhone) no hay problema.
Opciones:
- **(a) Se queda como está** (137 px, lo que pidió el dueño con cifra): el criterio 943 se reescribe con lo medido y se le DICE al dueño en la publicación, con pregunta de si quiere recuperar el margen en un lote aparte (p. ej. aviso de cookies más compacto en celular chico).
- **(b) Compactar ahora** la barra a unos 120 px (campo de 44 px y menos relleno) para conservar «2 tejas completas» también con insignias (margen ≈ 3 px; sin insignias ≥ 20): otra vuelta de `frontend` (unos 30 minutos más) y se aparta de «unos 137 px».
- (c) Recuperar los 34 px completos exige rediseñar la cabecera del catálogo o el aviso: fuera de un lote urgente.
Recomendación del orquestador: (a), por la cifra explícita y la urgencia, diciéndoselo al dueño. Decide tú (PROJECT.md > contrato > código) y, si eliges (b), da las cifras objetivo y los umbrales de la prueba.

## Punto 2 — la fila de FILTROS no es fija en celular
El dueño la da por fija. Medido por el constructor y leído por el orquestador (`frontend/src/app/[locale]/(storefront)/catalog/CatalogView.tsx:502`: no lleva `sticky` en `< lg`): en celular nunca lo fue; se va con la página y no queda tapada. El constructor NO la hizo fija. ¿Se ratifica (no ampliar alcance) y se le dice al dueño?

## Punto 3 — tope de textos de la portada
`frontend/src/app/[locale]/layout.messages.test.tsx:45`: `HOME_MESSAGES_MAX_BYTES` 49,850 → 50,000 (medido 49,954 con los tres textos nuevos del campo, que salen en todas las páginas). ¿Se ratifica el tope nuevo o exiges recortar en otro lado?

## Además (una línea cada uno)
- `/card-show` tiene cabecera propia y queda SIN buscador («en todas las páginas»): ¿se acepta en este lote?
- Interpretaciones del orquestador ya dichas al dueño: el campo sale solo en celular (`< lg`) y solo en la tienda (no en `/admin`); el campo de dentro de FILTROS se queda y enseña lo mismo.

## Entrega (≤ 10 líneas)
Tu decisión en cada punto (1: a, b o c, con una frase de por qué; 2; 3; los dos de «además»), qué debe decirse al dueño en lenguaje llano, y la entrada escrita en `docs/DECISIONES.md` (dime el encabezado exacto para que yo lo compruebe con grep). Si algo necesita la palabra del dueño antes de publicar, dilo como PREGUNTA con su valor por defecto. Es URGENTE: no abras otros temas.
