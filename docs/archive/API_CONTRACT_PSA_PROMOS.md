# API_CONTRACT — §4 PSA-ACABADO (archivado; vigente en `docs/specs/PSA_ACABADO.md`)
HECHOS 2026-11-09; dinero. Sin rutas nuevas:
- `GradedEstimateDTO` suma `finish: Finish`; acabado sin estimado ⇒ sin entrada.
- `GET /admin/pricing/graded-estimates/review`: cifras del `finish` de la fila; `reason` suma `NO_RAW`, `LEGACY_MANUAL`; resumen suma `noFinishSplit:int`.
- **Rompiente:** `POST /admin/pricing/override` con `intent:'graded_estimate'` y `DELETE …/graded-estimates/:cardId/:gradeValue` (query) exigen `finish` (si falta ⇒ 400 `VALIDATION_ERROR`, `details.field='finish'`; SELECTOR, dominio `Finish`); borra solo ese acabado.
- Barrido graded: nuevo `no_finish_split` (ARCH §5.15).
