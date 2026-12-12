#!/usr/bin/env bash
# check-ball-single-classifier-canary.sh — «¿el candado DO-1 (§BALL) MUERDE?» · devops
# Ejercita scripts/check-ball-single-classifier.sh sobre una COPIA del código (nunca el árbol vivo; el backend
# puede estar editando backend/src en paralelo). Cada caso planta o muta UN fichero, mide y lo deshace.
#   VERDE: copia intacta · prosa «(… Pattern|Ball|Energy Symbol)» en un comentario · regex en un *.spec.ts
#          · import de effectiveVariantKeys en varias líneas.
#   ROJO : el regex de patrón copiado tal cual en pricing, en el front y en un .sql de migración · reescrito
#          `(Pattern|Ball)` · `new RegExp('[a-z]*ball')` · SQL `~*` con `(pattern|ball)` · `|energy symbol` ·
#          segunda parsePatternSuffix · segunda effectiveVariantKeys · `computeEffectiveVariants` en pricing ·
#          método `getEffectiveVariantKeys() {` · pricing importa effectiveVariantKeys de otro sitio ·
#          extractor ciego (VARIANT_WORDS fuera del fichero único) · effectiveVariantKeys renombrada.
set -uo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
GATE="scripts/check-ball-single-classifier.sh"
VP="backend/src/common/variant-product.ts"
PS="backend/src/modules/pricing/pricing.service.ts"
F=0; N=0
ok(){ printf '  ok  %s\n' "$*"; }; bad(){ printf '  MAL %s\n' "$*"; F=$((F+1)); }
B="$(mktemp -d -t ball-classifier-canario-XXXXXX)"; trap 'rm -rf "$B"' EXIT
T="$B/t"; mkdir -p "$T/scripts"
cp "$ROOT/$GATE" "$T/scripts/"
( cd "$ROOT" && tar --exclude=node_modules --exclude=dist --exclude=.next -cf - \
    $(for d in backend/src backend/prisma backend/scripts frontend/src; do [ -d "$d" ] && echo "$d"; done) ) | ( cd "$T" && tar -xf - )
[ -f "$T/$VP" ] && [ -f "$T/$PS" ] || { echo "canario: la copia no tiene $VP o $PS (no concluye)"; exit 2; }

run() { "$T/$GATE" --root "$T" >/dev/null 2>&1; }

# caso <VERDE|ROJO> <nombre> <fichero relativo> <modo: plant|append|sed> <contenido|expresión sed>
caso() {
  local esperado="$1" nombre="$2" rel="$3" modo="$4" arg="$5" f="$T/$3" existed=0 rc
  N=$((N+1))
  [ -f "$f" ] && { existed=1; cp "$f" "$B/bak"; }
  mkdir -p "$(dirname "$f")"
  case "$modo" in
    plant)  printf '%s\n' "$arg" > "$f" ;;
    append) printf '%s\n' "$arg" >> "$f" ;;
    sed)    sed -i -E "$arg" "$f"
            if cmp -s "$f" "$B/bak"; then bad "'$nombre': la mutación no cambió nada (canario ciego)"; cp "$B/bak" "$f"; return; fi ;;
  esac
  run; rc=$?
  if [ "$existed" = 1 ]; then cp "$B/bak" "$f"; else rm -f "$f"; fi
  if [ "$esperado" = VERDE ]; then
    [ "$rc" -eq 0 ] && ok "$nombre ⇒ verde" || bad "$nombre debía salir VERDE (rc=$rc): falso rojo"
  else
    [ "$rc" -ne 0 ] && ok "$nombre ⇒ ROJO" || bad "$nombre debía salir ROJO: el candado NO muerde"
  fi
}

REGEX="$(grep -E '^const VARIANT_WORDS' "$T/$VP" | sed -E 's/^const VARIANT_WORDS = //; s/;[[:space:]]*$//')"
[ -n "$REGEX" ] || { echo "canario: no encuentro el regex real en $VP (no concluye)"; exit 2; }

run && ok "copia intacta ⇒ verde" || { bad "la copia intacta sale ROJA: el canario no concluye"; echo "canario: $F fallo(s)"; exit 1; }
N=1
caso VERDE "prosa «(… Pattern|Ball|Energy Symbol)» en comentarios" backend/src/modules/pricing/zz-canario.ts plant \
  "/** Candidatos «(… Pattern|Ball|Energy Symbol)». */
// «X (… Pattern|Ball)» es versión alterna
export const zz = 1;"
caso VERDE "regex copiado en un *.spec.ts (los tests no clasifican en producción)" backend/src/modules/pricing/zz-canario.spec.ts plant \
  "const RE = $REGEX;"
caso VERDE "import de effectiveVariantKeys en varias líneas" "$PS" sed \
  's#^(import \{[^}]*)\beffectiveVariantKeys\b([^}]*\} from .\.\./\.\./common/variant-product.;)$#\1\n  effectiveVariantKeys,\n\2#'
caso ROJO  "regex real copiado en pricing" backend/src/modules/pricing/zz-canario.ts plant "export const RE = $REGEX;"
caso ROJO  "regex real copiado en el front" frontend/src/lib/zz-canario.ts plant "export const RE = $REGEX;"
caso ROJO  "regex reescrito (Pattern|Ball) en catalog" backend/src/modules/catalog/zz-canario.ts plant \
  'export const isBall = (n: string) => /\((.*)(Pattern|Ball)\)$/i.test(n);'
caso ROJO  "new RegExp('[a-z]*ball')" backend/src/modules/pricing/zz-canario.ts plant \
  "export const RE = new RegExp('\\\\((?:[a-z]*ball)\\\\)\$', 'i');"
caso ROJO  "SQL ~* con (pattern|ball) en un \$queryRaw" backend/src/modules/pricing/zz-canario.ts plant \
  'export const SQL = `SELECT id FROM "CardProduct" WHERE name ~* '"'"'\((.* )?(pattern|ball)\)$'"'"'`;'
caso ROJO  "SQL ~* en una migración" backend/prisma/migrations/29990101000000_zz_canario/migration.sql plant \
  "UPDATE \"CardProduct\" SET kind = 'variant' WHERE name ~* '\\((.*)(ball|pattern)\\)\$';"
caso ROJO  "alternativa |energy symbol" backend/src/modules/pricing/zz-canario.ts plant \
  "export const RE = /\\((?:master ball pattern|energy symbol)\\)/i;"
caso ROJO  "segunda parsePatternSuffix en pricing" backend/src/modules/pricing/zz-canario.ts plant \
  "export function parsePatternSuffix(name: string) { return name ? null : null; }"
caso ROJO  "segunda effectiveVariantKeys en pricing" backend/src/modules/pricing/zz-canario.ts plant \
  "export const effectiveVariantKeys = (rows: unknown[]) => new Set<string>();"
caso ROJO  "computeEffectiveVariants en pricing" backend/src/modules/pricing/zz-canario.ts plant \
  "export function computeEffectiveVariants(rows: unknown[]): Set<string> { return new Set(); }"
caso ROJO  "método getEffectiveVariantKeys() { en una clase" backend/src/modules/pricing/zz-canario.ts plant \
  "export class Zz {
  private getEffectiveVariantKeys(rows: unknown[]): Set<string> {
    return new Set();
  }
}"
caso ROJO  "pricing importa effectiveVariantKeys de una copia local" "$PS" sed \
  "s#from '\\.\\./\\.\\./common/variant-product';#from './zz-copia';#"
caso ROJO  "extractor ciego: VARIANT_WORDS fuera del fichero único" "$VP" sed \
  's#^const VARIANT_WORDS = .*$#const VARIANT_WORDS = { test: (s: string) => s.length > 0 };#'
caso ROJO  "effectiveVariantKeys renombrada (candado sin blanco)" "$VP" sed \
  's#^export function effectiveVariantKeys\(#export function effectiveVariantKeysV2(#'

echo "Canario DO-1: $((N-F))/$N casos como se esperaba."
[ "$F" -eq 0 ] && { echo "canario: el candado muerde donde debe"; exit 0; } || { echo "canario: $F fallo(s)"; exit 1; }
