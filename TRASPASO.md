# TRASPASO — arranque de la sesión nueva (2026-12-16)

> Lo escribió el orquestador de `session_01S6V7FxMfGf3yXLTBeDUZ4r` al cerrar una sesión demasiado larga para
> guardar secretos. Todo se comprueba con `git`. Versiones anteriores: `git show <sha>:TRASPASO.md`.

Eres el **orquestador** de TCG HUNT. Manual: `CLAUDE.md`. Al arrancar: `git status`, `git log --oneline -5`,
`HECHOS.md` (las últimas ~15 filas son de hoy) e índice de `PENDIENTES.md`. Rama de trabajo: `claude/exciting-mayer-kcarzm` (contiene `claude/charming-fermat-mek5o5`, que es el head de la PR #199: **ojo**, una sesión nueva arranca desde `production` y ve un TRASPASO viejo; hay que traer esta rama).

## 1 · Abierto ahora
- **No hay PR abierta.** #199 (freno de 3 días) publicada el 2026-12-16 16:28 UTC y medida (HECHOS). Pendiente
  del dueño al día siguiente: correos de «precio liberado» y Mewtwo VSTAR pgo-31 cerca de MX$150–200.

## 2 · Motor de precios — §PPT-MEMORIA-TECHO (decidido por el dueño el 2026-12-16; ver HECHOS, últimas filas)
- Decisiones: se queda con PokemonPriceTracker (opción A, «memoria y techo» de TCGplayer, sin proveedor nuevo);
  sigue con la licencia actual; 18 000 créditos/día para la memoria (sin quitarle a lo que ya corre).
  Sin respuesta: N2, cancelar «TCGplayer directo» (en pausa; `docs/API_CONTRACT_TCGPLAYER_DIRECTO.md`).
- Contrato: `docs/API_CONTRACT_PPT_MEMORIA_TECHO.md` (PPT-1..24). Lotes: **1+1b «Casado exacto»** (PPT-1..5,
  22..24; sin migración) → **2 «Memoria y techo en sombra»** (migración aditiva; ≥ 7 días de sombra) →
  **3 «Freno y liberación activos»** (ahí se liberan solas las WotC; hasta entonces el dueño las cotiza a mano).
- **Lote 1+1b+1c en `claude/exciting-mayer-kcarzm` (código en 93c470c; backend e4a95d5, cccd306, 0508de4,
  f4eaefd, 4113dab; frontend PPT-28 aacef1c, a15e77c, 79aff44; devops censo d73ccea). GATES CERRADOS sobre
  93c470c (2026-12-16): qa R3 APROBADO (c2ae8fe; 0 bloqueantes, C1..C3 cerradas con mutación; jest 682/682
  suites, integración ppt-*+supply-f4 57/57) y seguridad-lead R3 APROBADO CON CONDICIONES (5428dcf; 0
  críticos/altos/medias; por lectura).** Bajas en `PENDIENTES.md`: PPT-S7, PPT-S8, PPT-INGEST-TAMANO (caducan
  2027-01-31) y PPT-28-FOCO-VACIO. NO MEDIDO por qa: el job BullMQ real (se midió el servicio) y pago real.
- Efecto de negocio a explicar en la PR: una pieza publicada cuyo único precio era una fila PPT de carta sin
  enlace (o con enlace y > 30 días) deja de mostrarse en Compra y de recibir oferta de buylist; entra en
  «precios pendientes» y dispara alarma por correo si son ≥ 50 en un día (PPT-22, PPT-25).
- **Antes de publicar el lote:** el dueño corre la consulta v6 (un solo SELECT de lectura, 14 columnas m1..m8) en
  Railway → Postgres → Data → Query; ya se le dio en el chat el 2026-12-16 y aún no manda los números. Sin ellos
  no se le pide publicar (m4 debe ser 0; si m8 muestra muchas filas de más de 30 días, arquitecto sube la
  ventana).
- **PR #200 → `production` LISTA PARA REVISIÓN (sin borrador desde 2026-12-17 18:54 UTC), vigilada por eventos.**
  Números del dueño en HECHOS (filas del 2026-12-17): ninguna pieza pierde precio; PPT no trae suelta desde
  2026-08-24. Sobre 06ef2f0 pasó 103/103. Después entró 7d3fe07 (segunda prueba inestable de
  `piso-costo-m8`, solo test): confirmar verde en el head actual y avisar al dueño; el botón es suyo. Arreglos de
  CI del día: vite 7.3.8 (fba762f), ráfaga (55453b9), conteo de consultas (7d3fe07). Tras fusionar: medir
  producción, fila en HECHOS, HISTORIAL y rama nueva desde `production`.
- **Dueño 2026-12-17: sigue con PPT (US$10/mes) y delega («tu dime»).** Lote 2 ya ajustado por arquitecto
  (PPT-6, 15, 16, 22, 25, 29, 30): captura nueva desde el catálogo. Primer paso tras publicar la #200: backend
  mide M10, M3, M6, M4, M5 (`PENDIENTES.md` PPT-LOTE2-MEDIR), en rama nueva desde `production`.
- La llave de PPT está en el entorno «Internet Access» (`POKEMONPRICETRACKER_API_KEY`); no pedirla.

## 3 · Cola (un lote por publicación; HECHOS «Forma de trabajo»)
1. Motor de precios (sección 2). 2. «Precios por revisar» en dos pestañas (FRENO-10..14). 3. Burbujas del
binder (`API_CONTRACT_BINDER_BURBUJAS.md`). 4. §DECKS-POKEMON (`API_CONTRACT_DECKS_POKEMON.md`). 5. SPEI-L6-i,
FRENO-S4-IMPUTA, LOTE5-MENORES (PENDIENTES).

## 4 · Pendientes del dueño
Revisar «Saldos a favor SPEI» y probar Recoger en Lak en producción; agrandar el disco de Postgres en Railway;
añadir la llave de PPT (sección 2).
