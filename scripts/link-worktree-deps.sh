#!/usr/bin/env bash
#
# link-worktree-deps.sh — enlaza node_modules del árbol principal en un worktree, sin anidar · devops
# =============================================================================
# Por qué existe (PISO-F1-MENORES, re-gate qa 2026-11-30): los worktrees de agentes compartían
# `node_modules` con un `ln -s /ruta/absoluta/frontend/node_modules <wt>/frontend/node_modules` a mano.
# Si ese `ln -s` se repite y el destino ya es el enlace, `ln` lo sigue y crea el enlace DENTRO
# del directorio real: aparece `frontend/node_modules/node_modules` (absoluto, se apunta a sí mismo)
# en el árbol principal. Ningún script, Dockerfile, CI ni postinstall del repo lo crea: `npm ci`
# limpio deja 0 enlaces absolutos (medido 2026-12-02).
#
# Este script es la forma única de hacerlo:
#   - enlace RELATIVO (`realpath --relative-to`), `ln -sfn` (nunca desciende a un directorio);
#   - idempotente: si el enlace ya apunta al sitio, no toca nada;
#   - si en el worktree hay un `node_modules` REAL (npm ci propio), lo respeta y no enlaza;
#   - borra el enlace anidado `<app>/node_modules/node_modules` del árbol principal si lo encuentra
#     (solo si es un ENLACE; un directorio real no se toca).
#
# Uso:
#   ./scripts/link-worktree-deps.sh <ruta-del-worktree> [frontend backend]   # enlaza
#   ./scripts/link-worktree-deps.sh --check                                  # rc 1 si hay enlace anidado
# =============================================================================
set -euo pipefail
ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

anidados() { # imprime los enlaces anidados <app>/node_modules/node_modules del árbol principal
  local app
  for app in frontend backend; do
    [ -L "$ROOT_DIR/$app/node_modules/node_modules" ] && echo "$ROOT_DIR/$app/node_modules/node_modules"
  done
  return 0
}

if [ "${1:-}" = "--check" ]; then
  malos="$(anidados)"
  if [ -n "$malos" ]; then
    printf '✗ enlace anidado (lo crea un `ln -s` repetido sobre un enlace a directorio):\n%s\n' "$malos"
    exit 1
  fi
  echo "✔ sin enlaces anidados node_modules/node_modules"; exit 0
fi

WT="${1:?uso: $0 <ruta-del-worktree> [apps...] | --check}"; shift
WT="$(cd "$WT" && pwd)"
[ "$WT" = "$ROOT_DIR" ] && { echo "✗ el worktree es el árbol principal: no hay nada que enlazar"; exit 2; }
[ $# -gt 0 ] || set -- frontend backend

while IFS= read -r l; do rm -f -- "$l"; echo "· borrado enlace anidado $l"; done < <(anidados)

for app in "$@"; do
  src="$ROOT_DIR/$app/node_modules"; dst="$WT/$app/node_modules"
  [ -d "$WT/$app" ] || { echo "· $app: no existe en el worktree, se salta"; continue; }
  [ -d "$src" ] || { echo "✗ $app: falta $src (npm ci en el árbol principal)"; exit 2; }
  if [ -e "$dst" ] && [ ! -L "$dst" ]; then echo "· $app: node_modules propio en el worktree, no se enlaza"; continue; fi
  rel="$(realpath --relative-to="$WT/$app" "$src")"
  if [ -L "$dst" ] && [ "$(readlink "$dst")" = "$rel" ]; then echo "· $app: ya enlazado ($rel)"; continue; fi
  ln -sfn -- "$rel" "$dst"
  echo "✔ $app: $dst -> $rel"
done

malos="$(anidados)"; [ -z "$malos" ] || { printf '✗ quedó un enlace anidado:\n%s\n' "$malos"; exit 1; }
