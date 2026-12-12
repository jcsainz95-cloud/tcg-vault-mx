#!/usr/bin/env bash
#
# check-ball-single-classifier.sh — DO-1 (§BALL, BALL-20): UN solo clasificador de patrón y UNA sola «variante efectiva» · devops
# =============================================================================
# Norma: docs/API_CONTRACT_BALL.md (BALL-20 y fila «devops: DO-1»): «una sola `parsePatternSuffix` (falla si su regex
# aparece fuera de `common/variant-product.ts`) y una de «variante efectiva»». Un segundo regex de patrón (en otro módulo,
# en el front o en SQL `~*`) diverge del primero con acentos o con un sufijo nuevo y el precio de la Ball vuelve a
# disfrazarse de Holofoil. Un segundo cálculo de «variante efectiva» hace lo mismo con el precio de venta.
#
# Qué comprueba (solo código de producción: fuera specs/tests/node_modules/dist; comentarios fuera, documentar no pone rojo):
#   (A) El regex de patrón vive SOLO en backend/src/common/variant-product.ts. Huellas, sin distinguir mayúsculas:
#       A1 clase+cuantificador pegada a «ball» (`[a-z]*ball`, `\w+ball`…);
#       A2 una alternancia que junta «pattern» y «ball» (`(pattern|…ball)`, `(Ball|Pattern)`), en JS, RegExp o SQL;
#       A3 «energy symbol» como alternativa (`|energy symbol` / `energy symbol|`).
#       Y el propio fichero tiene que dar al menos una huella (si no, el extractor está ciego ⇒ rojo).
#   (B) `parsePatternSuffix` y `VARIANT_WORDS` se DEFINEN una sola vez, en variant-product.ts.
#   (C) «Variante efectiva»: `effectiveVariantKeys` se define una sola vez, en variant-product.ts; nadie más define
#       `[compute|calc|get|resolve|pick|build|find|select|is|has]effectiveVariant[s][Key|Keys|Set|Id|Ids|Map]`;
#       y todo fichero de backend/src/modules/pricing que la LLAMA la importa de `common/variant-product` (≥ 1 en
#       pricing; si no hay ninguno, el candado no tiene blanco ⇒ rojo).
#   Nombres estables (contrato y función ⭐ ÚNICA del propio fichero), no números de línea.
#
# Uso:   ./scripts/check-ball-single-classifier.sh [--root DIR]   (--root: sobre una COPIA; lo usa el canario)
# Sale 0 si se cumple; 1 con fichero:línea. Sin red, sin Docker, sin node. Canario: check-ball-single-classifier-canary.sh.
# =============================================================================
set -uo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
if [ "${1:-}" = "--root" ]; then
  [ -n "${2:-}" ] || { echo "--root necesita un directorio"; exit 2; }
  ROOT_DIR="$(cd "$2" && pwd)"
fi
cd "$ROOT_DIR" || exit 2

HOME_FILE="backend/src/common/variant-product.ts"
rc=0
bad() { echo "::error::$*"; rc=1; }
ok()  { echo "  ok  $*"; }

[ -f "$HOME_FILE" ] || { bad "no existe $HOME_FILE: el candado no tiene blanco."; exit 1; }

# Ficheros de código de producción en alcance.
files() {
  local d
  for d in backend/src backend/prisma backend/scripts frontend/src; do
    [ -d "$d" ] || continue
    find "$d" \( -name node_modules -o -name dist -o -name .next -o -name __tests__ -o -name __mocks__ \) -prune -o \
      -type f \( -name '*.ts' -o -name '*.tsx' -o -name '*.js' -o -name '*.mjs' -o -name '*.cjs' -o -name '*.sql' \) \
      ! -name '*.spec.ts' ! -name '*.spec.tsx' ! -name '*.test.ts' ! -name '*.test.tsx' ! -name '*.e2e-spec.ts' \
      ! -name '*.d.ts' -print
  done
}

# Código sin comentarios: `fichero:línea:texto`. Quita bloques /* … */ (también multilínea), `// …` precedido de
# espacio o a inicio de línea (no toca `https://`) y líneas SQL `-- …`.
CODE="$(files | sort | xargs -r awk '
  FNR==1 { blk=0 }
  {
    l=$0
    if (blk) { e=index(l,"*/"); if (e) { l=substr(l,e+2); blk=0 } else next }
    while ((s=index(l,"/*"))>0) {
      rest=substr(l,s+2); e=index(rest,"*/")
      if (e>0) { l=substr(l,1,s-1) substr(rest,e+2) } else { l=substr(l,1,s-1); blk=1; break }
    }
    sub(/(^|[ \t])\/\/.*$/,"",l)
    sub(/^[ \t]*--.*$/,"",l)
    if (l ~ /[^ \t]/) print FILENAME ":" FNR ":" l
  }')"
[ -n "$CODE" ] || { bad "el extractor no leyó ningún fichero de código: candado sin blanco."; exit 1; }

# ---- (A) huellas del regex de patrón ------------------------------------------------------------------------------
A1='(\[[^]]*\]|\\w|\.)[*+]\??ball'
A2='\((\?:)?[^()]*(pattern[^()]*\|[^()]*ball|ball[^()]*\|[^()]*pattern)'
A3='(\|[[:space:]]*energy([[:space:]]|\\s)+symbol|energy([[:space:]]|\\s)+symbol[[:space:]]*\|)'
HUELLA="($A1|$A2|$A3)"
hits="$(grep -iE "$HUELLA" <<<"$CODE" || true)"
home_hits="$(grep -E "^${HOME_FILE}:" <<<"$hits" || true)"
fuera="$(grep -vE "^${HOME_FILE}:" <<<"$hits" | grep -v '^$' || true)"
if [ -z "$home_hits" ]; then
  bad "(A) $HOME_FILE no da ninguna huella del regex de patrón: o se movió o el extractor está ciego (candado sin blanco)."
else
  ok "(A) el regex de patrón está en $HOME_FILE ($(grep -c . <<<"$home_hits") línea(s))."
fi
if [ -n "$fuera" ]; then
  while IFS= read -r h; do
    bad "(A) regex de patrón fuera de $HOME_FILE — ${h:0:200}  (usa parsePatternSuffix/isVariantProductName; prohibido un segundo regex)"
  done <<<"$fuera"
else
  ok "(A) ningún otro fichero de código lleva el regex de patrón."
fi

# ---- (B)/(C) definiciones únicas -----------------------------------------------------------------------------------
# Definiciones: `function N`, `const|let|var N =`/`N:` tipado, y métodos de clase `N(...) {` (con modificadores).
defs_of() {  # $1 = regex del NOMBRE (ERE, sin anclas)
  grep -E "(function[[:space:]*]+($1)[[:space:]]*[<(]|(const|let|var)[[:space:]]+($1)[[:space:]]*[:=]|^[^:]+:[0-9]+:[[:space:]]*((public|private|protected|static|async|readonly|export|override)[[:space:]]+)*($1)[[:space:]]*(<[^>]*>)?\(.*\)[[:space:]]*(:[^{;=]*)?\{[[:space:]]*\$)" <<<"$CODE" || true
}
unica() {  # $1 rótulo  $2 regex nombre
  local d n otros
  d="$(defs_of "$2")"; n="$(grep -c . <<<"$d")"
  otros="$(grep -vE "^${HOME_FILE}:" <<<"$d" | grep -v '^$' || true)"
  if ! grep -qE "^${HOME_FILE}:" <<<"$d"; then
    bad "$1 \`$2\` no está definida en $HOME_FILE (¿renombrada? el candado no tiene blanco)."
  elif [ -n "$otros" ]; then
    while IFS= read -r h; do bad "$1 segunda definición de \`$2\` — ${h:0:200}"; done <<<"$otros"
  elif [ "$n" -ne 1 ]; then
    bad "$1 \`$2\` está definida $n veces en $HOME_FILE."
  else
    ok "$1 \`$2\` definida una sola vez, en $HOME_FILE."
  fi
}
unica "(B)" 'parsePatternSuffix'
unica "(B)" 'VARIANT_WORDS'
unica "(C)" 'effectiveVariantKeys'

# (C) ningún otro cálculo con nombre de «variante efectiva» (los cargadores `load…Rows` y los tipos no son cálculos).
FAM='(compute|calc|calculate|get|resolve|pick|build|find|select|is|has)?[Ee]ffectiveVariants?(Key|Keys|Set|Id|Ids|Map)?'
fam="$(defs_of "$FAM" | grep -vE "^${HOME_FILE}:" | grep -v '^$' || true)"
if [ -n "$fam" ]; then
  while IFS= read -r h; do bad "(C) segundo cálculo de «variante efectiva» — ${h:0:200}  (llama a effectiveVariantKeys de common/variant-product)"; done <<<"$fam"
else
  ok "(C) nadie fuera de $HOME_FILE define otra función de «variante efectiva»."
fi

# (C) pricing la usa y la importa del sitio único.
PR="backend/src/modules/pricing"
llamadores="$(grep -E "^${PR}/[^:]+:[0-9]+:.*\beffectiveVariantKeys[[:space:]]*\(" <<<"$CODE" | cut -d: -f1 | sort -u || true)"
if [ -z "$llamadores" ]; then
  bad "(C) ningún fichero de $PR llama a effectiveVariantKeys: o pricing la reimplementó o se renombró (candado sin blanco)."
else
  while IFS= read -r f; do
    # Los `import … ;` del fichero aplanados a una línea cada uno (aguanta imports en varias líneas).
    imps="$(tr '\n' ' ' <"$f" | grep -oE "import[[:space:]][^;]*;" || true)"
    if grep -E "\beffectiveVariantKeys\b" <<<"$imps" | grep -qE "from[[:space:]]*['\"][./]*common/variant-product['\"]"; then
      ok "(C) $f llama a effectiveVariantKeys importada de common/variant-product."
    else
      bad "(C) $f llama a effectiveVariantKeys sin importarla de common/variant-product (¿copia local?)."
    fi
  done <<<"$llamadores"
fi

[ "$rc" -eq 0 ] && echo "OK: un solo regex de patrón, una sola parsePatternSuffix y una sola «variante efectiva» (DO-1)."
exit "$rc"
