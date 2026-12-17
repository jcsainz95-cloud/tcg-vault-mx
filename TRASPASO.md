# TRASPASO — estado para la sesión siguiente (2026-12-17)

> Lo mantiene el orquestador. Todo se comprueba con `git`. Versiones anteriores: `git show <sha>:TRASPASO.md`.

Eres el **orquestador** de TCG HUNT. Manual: `CLAUDE.md`. Al arrancar: `git status`, `git log --oneline -5`,
`HECHOS.md` (las últimas ~12 filas son del 2026-12-16/17) e índice de `PENDIENTES.md`. Rama de trabajo:
`claude/exciting-mayer-kcarzm` (**ojo**: una sesión nueva arranca desde `production` y ve un TRASPASO viejo; hay
que traer esta rama).

## 1 · Abierto ahora
- **No hay PR abierta.** #200 (PPT lote 1+1b+1c, vite 7.3.8, dos arreglos de pruebas) publicada el 2026-12-17
  20:57 UTC (`production` = c1f2ce7) y medida (HECHOS, última fila). Impacto medido antes de publicar: 5 casillas
  pierden precio automático, 0 piezas a la venta. La rama de trabajo ya avanzó a c1f2ce7.
- **En curso (lanzado 21:00 UTC, base c1f2ce7), cada agente en su worktree:**
  - `backend` mide PPT-LOTE2-MEDIR (M10, M3, M6, M4, M5; tope 1 000 créditos; solo escribe su bloque de STATUS).
  - `backend` construye PA-1 de §PRECIOS-AUTO (sombra + `GET /admin/pricing/tray`).
  - `frontend` entregó PA-1 en f590f32 (rama `worktree-agent-a17948fd1561cbeee`, sin fusionar): bandeja única y
    promos ocultas; vitest m2 367/367. Falta: captura, mutación del filtro A3.
  - `arquitecto` resuelve tres dudas de contrato de PA-1: (a) textos de la bandeja localizados o por código;
    (b) quién filtra B2; (c) convivencia con la «Cola de precio pendiente». Su respuesta vuelve a backend y frontend.
- **Siguiente:** fusionar las ramas de los agentes (`git merge --no-edit worktree-agent-<id>`), cotejar la forma
  de la bandeja entre backend y frontend, luego `qa` ∥ `seguridad-lead` (`pricing`/`inventory`), y PR
  `→ production` con PA-1 (sin migración; la autoconfirmación va en sombra, 0 efecto en precios).
- **Pendiente del dueño (no bloquea PA-1):** tres preguntas de §PRECIOS-AUTO (anexo, sección E), planteadas el
  2026-12-17 sin respuesta; valen los valores por defecto: (1) raras casi sin valor siguen retenidas (recomendado:
  publicarlas a MX$25 si dos mercados coinciden; solo con su sí → PA-4); (2) tope MX$3 000 para detener caras
  recién enlazadas con una sola fuente; (3) un correo diario 12:00 CDMX, lunes siempre. También: correr en Railway
  la consulta que entregue backend para M10/M3; y de la #199, correos de «precio liberado» y Mewtwo VSTAR pgo-31
  cerca de MX$150–200.

## 2 · Motor de precios
- **§PPT-MEMORIA-TECHO** (`docs/API_CONTRACT_PPT_MEMORIA_TECHO.md`, PPT-1..30). Dueño: se queda con PPT (US$10/mes),
  licencia actual, 18 000 créditos/día para la memoria, y delega («tu dime»). Lote 1 publicado (#200). **Lote 2
  «Memoria y techo en sombra»:** primero las mediciones de PPT-30; si M4 > 5 créditos/carta o M5 < 30 % de señal
  válida, no se construye y vuelve al arquitecto. Migración aditiva `PptHistorySnapshot`. **Lote 3:** freno y
  liberación activos. En producción PPT no trae carta suelta desde 2026-08-24 (solo estimados PSA 9/10); el valor
  real de `price_provider` está NO MEDIDO (M10).
- **§PRECIOS-AUTO** (`docs/API_CONTRACT_PRECIOS_AUTO.md`): pedido del dueño 2026-12-17 de automatizar la revisión
  de precios. Lotes PA-1..PA-5 (`PENDIENTES.md` PRECIOS-AUTO). PA-2 solo se enciende si la regla coincide k = N
  con lo que el dueño ya confirmó a mano.
- La llave de PPT está en el entorno «Internet Access» (`POKEMONPRICETRACKER_API_KEY`); no pedirla ni imprimirla.
  Sin respuesta del dueño: N2, cancelar «TCGplayer directo» (en pausa).
- Deudas bajas en `PENDIENTES.md`: PPT-S7, PPT-S8, PPT-INGEST-TAMANO (caducan 2027-01-31), PPT-28-FOCO-VACIO,
  PRECIO-SIN-TOPE-EDAD, E2E-MED-LOAD (dos clases de fallo).

## 3 · Cola (un lote por publicación; HECHOS «Forma de trabajo»)
1. Motor de precios (sección 2). 2. «Precios por revisar» en dos pestañas (FRENO-10..14). 3. Burbujas del
binder (`API_CONTRACT_BINDER_BURBUJAS.md`). 4. §DECKS-POKEMON (`API_CONTRACT_DECKS_POKEMON.md`). 5. SPEI-L6-i,
FRENO-S4-IMPUTA, LOTE5-MENORES (PENDIENTES).

## 4 · Pendientes del dueño
Revisar «Saldos a favor SPEI» y probar Recoger en Lak en producción; agrandar el disco de Postgres en Railway;
las tres preguntas de §PRECIOS-AUTO (sección 1).
