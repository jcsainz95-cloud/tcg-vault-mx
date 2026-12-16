# TRASPASO — arranque de la sesión nueva (2026-12-16)

> Lo escribió el orquestador de `session_01S6V7FxMfGf3yXLTBeDUZ4r` al cerrar una sesión demasiado larga para
> guardar secretos. Todo se comprueba con `git`. Versiones anteriores: `git show <sha>:TRASPASO.md`.

Eres el **orquestador** de TCG HUNT. Manual: `CLAUDE.md`. Al arrancar: `git status`, `git log --oneline -5`,
`HECHOS.md` (las últimas ~15 filas son de hoy) e índice de `PENDIENTES.md`. Rama: `claude/charming-fermat-mek5o5`.

## 1 · Abierto ahora
- **PR #199 (freno de precios de 3 días) → `production`.** Código aprobado por qa y seguridad-lead (head de código
  97d44f9d); CI 100/100 en verde sobre 97d44f9d. El 2026-12-16 se le sumaron 11 commits SOLO de documentos
  (HECHOS, contratos TCGPLAYER_DIRECTO y AUTOENLACE_WOTC, DECISIONES) hasta ea3a0cd9 ⇒ CI corre de nuevo.
  Vigilar CI (suscribirse con `subscribe_pr_activity`). `piso-costo-rendimiento.e2e-spec.ts:196` es una
  medición de tiempo que falló 1 vez y pasó al re-correr. El botón es del dueño. Tras el merge: medir prod y
  fila HECHOS «#199 publicado»; recordarle que el 1.er barrido puede liberar varios precios (un correo cada
  uno) y que el Mewtwo VSTAR pgo-31 debe bajar de MX$2,088.

## 2 · Motor de precios — esperando al dueño
- Pedido del dueño: comparar **3 proveedores** para detectar errores/outliers; «no suena a que esto sea la
  solución definitiva»; quiere que lo revise **Fable** (modelo `fable` en Agent).
- Fable (sin la llave de pago) midió: 2 mercados que votan (TCGplayer, eco por tcgcsv+tcgdex; Cardmarket por
  tcgdex); lector tcgdex ciego a WotC (`tcgdex-shape.ts:32`), Gym Heroes+Challenge 0/528 aunque la fuente trae
  1 257/1 269; la mediana de 2 promedia (`robust-market.ts:217-222`); `poketrace` vacío; leer TCGplayer directo
  da la misma señal y no arregla Gym Heroes. Recomendó A (arreglar lector + «TCGplayer pone el precio, los demás
  atestiguan», 0 USD) y B (PriceCharting 49 USD/mes en sombra). Detalle en HECHOS fila «Motor de precios: el
  dueño corrige…». El informe estaba en un scratchpad efímero: **rehacerlo** si hace falta.
- El dueño corrigió: **ya paga un tercero, PokemonPriceTracker (PPT)**, hoy sin voto (`robust-market.ts:36`,
  criterio 883). Trae `ebay.salesByGrade`. **Siguiente paso:** con la llave de PPT en Network secrets del entorno
  (host `www.pokemonpricetracker.com`, Bearer), que Fable mida si PPT trae ventas de eBay SIN gradear (WotC con
  1st Edition y modernas) y rehaga la recomendación con 3 fuentes, A/B para el dueño. Nunca pedir la llave por chat.
- **En pausa hasta esa decisión:** el lote «TCGplayer directo» (contrato `docs/API_CONTRACT_TCGPLAYER_DIRECTO.md`,
  TPD-*) y el lote WotC §15 (`docs/API_CONTRACT_AUTOENLACE_WOTC.md`; §15.7 revocado). Su código vivía solo en
  clones de `/var/tmp` de la sesión vieja: no existe en la nueva; no hay nada que recuperar ni publicar.
- Mientras tanto: el dueño cotiza a mano las cartas WotC del buylist.

## 3 · Cola (un lote por publicación; HECHOS «Forma de trabajo»)
1. Motor de precios (sección 2). 2. «Precios por revisar» en dos pestañas (FRENO-10..14). 3. Burbujas del
binder (`API_CONTRACT_BINDER_BURBUJAS.md`). 4. §DECKS-POKEMON (`API_CONTRACT_DECKS_POKEMON.md`). 5. SPEI-L6-i,
FRENO-S4-IMPUTA, LOTE5-MENORES (PENDIENTES).

## 4 · Pendientes del dueño
Revisar «Saldos a favor SPEI» y probar Recoger en Lak en producción; agrandar el disco de Postgres en Railway;
añadir la llave de PPT (sección 2).
