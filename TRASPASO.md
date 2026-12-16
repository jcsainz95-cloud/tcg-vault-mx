# TRASPASO — arranque de la sesión nueva (2026-12-16)

> Lo escribió el orquestador de `session_01S6V7FxMfGf3yXLTBeDUZ4r` al cerrar una sesión demasiado larga para
> guardar secretos. Todo se comprueba con `git`. Versiones anteriores: `git show <sha>:TRASPASO.md`.

Eres el **orquestador** de TCG HUNT. Manual: `CLAUDE.md`. Al arrancar: `git status`, `git log --oneline -5`,
`HECHOS.md` (las últimas ~15 filas son de hoy) e índice de `PENDIENTES.md`. Rama de trabajo: `claude/exciting-mayer-kcarzm` (contiene `claude/charming-fermat-mek5o5`, que es el head de la PR #199: **ojo**, una sesión nueva arranca desde `production` y ve un TRASPASO viejo; hay que traer esta rama).

## 1 · Abierto ahora
- **PR #199 (freno de precios de 3 días) → `production`: EN VERDE, falta el botón del dueño.** Head 418712b3
  (código de freno aprobado por qa y seguridad-lead + arreglo solo de pruebas E2E-MED-LOAD): 103/103 checks,
  `mergeable_state: clean` (medido 2026-12-16 16:01 UTC). Sesión suscrita a la PR. Tras el merge: medir prod
  (Railway/Vercel `success`, health 200), fila HECHOS «#199 publicado», y recordarle al dueño que el 1.er
  barrido puede liberar varios precios (un correo cada uno) y que el Mewtwo VSTAR pgo-31 debe bajar de MX$2,088.

## 2 · Motor de precios — §PPT-MEMORIA-TECHO (decidido por el dueño el 2026-12-16; ver HECHOS, últimas filas)
- Decisiones: se queda con PokemonPriceTracker (opción A, «memoria y techo» de TCGplayer, sin proveedor nuevo);
  sigue con la licencia actual; 18 000 créditos/día para la memoria (sin quitarle a lo que ya corre).
  Sin respuesta: N2, cancelar «TCGplayer directo» (en pausa; `docs/API_CONTRACT_TCGPLAYER_DIRECTO.md`).
- Contrato: `docs/API_CONTRACT_PPT_MEMORIA_TECHO.md` (PPT-1..24). Lotes: **1+1b «Casado exacto»** (PPT-1..5,
  22..24; sin migración) → **2 «Memoria y techo en sombra»** (migración aditiva; ≥ 7 días de sombra) →
  **3 «Freno y liberación activos»** (ahí se liberan solas las WotC; hasta entonces el dueño las cotiza a mano).
- **Lote 1+1b: código de backend en `claude/exciting-mayer-kcarzm` @ f33f1ab (commits e4a95d5, cccd306,
  0508de4), en gates qa ∥ seguridad-lead lanzados el 2026-12-16 ~16:05 UTC, cada uno en su worktree
  (`.claude/worktrees/`).** Si la sesión murió antes de sus veredictos: relanzar ambos sobre f33f1ab.
- Efecto de negocio a explicar en la PR: una pieza publicada cuyo único precio era una fila PPT de carta sin
  enlace deja de mostrarse en Compra y de recibir oferta de buylist hasta tener otra fuente (PPT-22).
- **Antes de publicar el lote:** el dueño corre la consulta M1/M2 en Railway → Postgres → Data → Query
  (`backend` la dejó en el informe; seguridad-lead valida que sea ligera; pedírsela a backend de nuevo si se
  perdió: está descrita en el contrato §5). Publicar = PR de esta rama → `production` DESPUÉS de fusionada la #199.
- La llave de PPT está en el entorno «Internet Access» (`POKEMONPRICETRACKER_API_KEY`); no pedirla.

## 3 · Cola (un lote por publicación; HECHOS «Forma de trabajo»)
1. Motor de precios (sección 2). 2. «Precios por revisar» en dos pestañas (FRENO-10..14). 3. Burbujas del
binder (`API_CONTRACT_BINDER_BURBUJAS.md`). 4. §DECKS-POKEMON (`API_CONTRACT_DECKS_POKEMON.md`). 5. SPEI-L6-i,
FRENO-S4-IMPUTA, LOTE5-MENORES (PENDIENTES).

## 4 · Pendientes del dueño
Revisar «Saldos a favor SPEI» y probar Recoger en Lak en producción; agrandar el disco de Postgres en Railway;
añadir la llave de PPT (sección 2).
