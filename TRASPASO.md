# TRASPASO — arranque de la sesión nueva (2026-12-16)

> Lo escribió el orquestador de `session_01S6V7FxMfGf3yXLTBeDUZ4r` al cerrar una sesión demasiado larga para
> guardar secretos. Todo se comprueba con `git`. Versiones anteriores: `git show <sha>:TRASPASO.md`.

Eres el **orquestador** de TCG HUNT. Manual: `CLAUDE.md`. Al arrancar: `git status`, `git log --oneline -5`,
`HECHOS.md` (las últimas ~15 filas son de hoy) e índice de `PENDIENTES.md`. Rama de trabajo: `claude/exciting-mayer-kcarzm` (contiene `claude/charming-fermat-mek5o5`, que es el head de la PR #199: **ojo**, una sesión nueva arranca desde `production` y ve un TRASPASO viejo; hay que traer esta rama).

## 1 · Abierto ahora
- **PR #199 (freno de precios de 3 días) → `production`.** Código aprobado por qa y seguridad-lead (head de código
  97d44f9d); CI 100/100 en verde sobre 97d44f9d. El 2026-12-16 se le sumaron 11 commits SOLO de documentos
  (HECHOS, contratos TCGPLAYER_DIRECTO y AUTOENLACE_WOTC, DECISIONES) hasta ea3a0cd9 ⇒ CI corre de nuevo.
  Vigilar CI (suscribirse con `subscribe_pr_activity`). 2026-12-16 14:46: rojo 1/39 en `measurement-e2e (on)` por una foto de `images.pokemontcg.io` a 61.9 s (PENDIENTES E2E-MED-LOAD, no es del freno); se permite UNA repetición del job. `piso-costo-rendimiento.e2e-spec.ts:196` es una
  medición de tiempo que falló 1 vez y pasó al re-correr. El botón es del dueño. Tras el merge: medir prod y
  fila HECHOS «#199 publicado»; recordarle que el 1.er barrido puede liberar varios precios (un correo cada
  uno) y que el Mewtwo VSTAR pgo-31 debe bajar de MX$2,088.

## 2 · Motor de precios — Fable ya midió; falta la decisión del dueño
- La llave de PPT ya está en el entorno «Internet Access» (variable `POKEMONPRICETRACKER_API_KEY`); no pedirla.
- Resultado (HECHOS, última fila del 2026-12-16 «PPT NO es un tercer mercado independiente»): eBay sin gradear
  0/77; precio = eco de TCGplayer 115/118; Gym Heroes/Challenge con un solo mercado 56/56; PPT sí sirve de
  historia de 90 días y techo por ventas gradeadas (×100 y ×10 frenados 54/54 en la muestra). El informe vivía
  en un scratchpad efímero: **rehacerlo** si hace falta (243 créditos).
- **Preguntado al dueño el 2026-12-16, sin respuesta aún:** A (PPT como «memoria y techo», sin proveedor nuevo,
  2 lotes con qa + seguridad-lead) o B (A + medir un mercado de eBay sin gradear, p. ej. PriceCharting, antes de
  pagarlo); si se cancela el lote «TCGplayer directo» (Fable: cuarta tubería del mismo mercado); y la licencia
  de PPT (su página pide plan Business US$99/mes para poner precio a inventario).
- **En pausa hasta esa decisión:** lote «TCGplayer directo» (`docs/API_CONTRACT_TCGPLAYER_DIRECTO.md`) y lote WotC
  §15 (`docs/API_CONTRACT_AUTOENLACE_WOTC.md`; §15.7 revocado). No hay código de ellos en ninguna rama.
- Mientras tanto: el dueño cotiza a mano las cartas WotC del buylist.

## 3 · Cola (un lote por publicación; HECHOS «Forma de trabajo»)
1. Motor de precios (sección 2). 2. «Precios por revisar» en dos pestañas (FRENO-10..14). 3. Burbujas del
binder (`API_CONTRACT_BINDER_BURBUJAS.md`). 4. §DECKS-POKEMON (`API_CONTRACT_DECKS_POKEMON.md`). 5. SPEI-L6-i,
FRENO-S4-IMPUTA, LOTE5-MENORES (PENDIENTES).

## 4 · Pendientes del dueño
Revisar «Saldos a favor SPEI» y probar Recoger en Lak en producción; agrandar el disco de Postgres en Railway;
añadir la llave de PPT (sección 2).
