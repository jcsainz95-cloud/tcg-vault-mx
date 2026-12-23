#!/usr/bin/env bash
#
# check-mkt-diag-artifact.sh — ¿el diagnóstico del servidor (E2E-MED-LOAD) se puede subir?  · devops
# =============================================================================
# El repo es PÚBLICO y sus artefactos se descargan. Falla CERRADO (rc 1) si en la carpeta hay:
#   · un fichero que no sea de los cuatro tipos que produce la instrumentación;
#   · el bloque de entorno o la línea de comandos de un informe de Node;
#   · algo con forma de secreto;
#   · el VALOR de una variable de entorno cuyo nombre suene a credencial (≥ 8 caracteres).
# Nunca imprime lo encontrado: solo el fichero y la regla.
# Uso: ./scripts/check-mkt-diag-artifact.sh <carpeta>     · Canario: mkt-server-diag-canary.sh
# =============================================================================
set -uo pipefail
DIR="${1:-}"
[ -n "$DIR" ] && [ -d "$DIR" ] || { echo "uso: $0 <carpeta>"; exit 2; }
MAL=0
falla() { MAL=1; echo "::error title=Diagnóstico NO publicable::$1"; }

while IFS= read -r -d '' f; do
  case "${f#"$DIR"/}" in
    requests.ndjson|final.txt) ;;
    snapshot-[0-9][0-9].json|snapshot-[0-9][0-9]-node-report.json) ;;
    *) falla "fichero no esperado: ${f#"$DIR"/}" ;;
  esac
done < <(find "$DIR" -mindepth 1 -print0)

busca() { # <regla> <regex extendida>
  local hits; hits="$(grep -rlaE -e "$2" "$DIR" 2>/dev/null)"
  [ -z "$hits" ] || falla "$1 en: $(tr '\n' ' ' <<<"$hits")"
}
busca "bloque de entorno o línea de comandos" '"(environmentVariables|commandLine)"'
busca "forma de secreto" '(sk|rk)_(live|test)_[A-Za-z0-9]{8,}|whsec_[A-Za-z0-9]{8,}|gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|AKIA[0-9A-Z]{16}|eyJ[A-Za-z0-9_-]{10,}\.eyJ|-----BEGIN [A-Z ]*PRIVATE KEY|(postgres(ql)?|redis)://[^/" ]*:[^/" ]*@|[Bb]earer [A-Za-z0-9._-]{16,}'

while IFS= read -r nombre; do
  [[ "$nombre" =~ (KEY|TOKEN|SECRET|PASSWORD|PASSWD|CREDENTIAL|DATABASE_URL|REDIS_URL|COOKIE) ]] || continue
  valor="${!nombre-}"
  [ "${#valor}" -ge 8 ] || continue
  if grep -rqaF -e "$valor" "$DIR"; then falla "aparece el valor de la variable de entorno $nombre"; fi
done < <(compgen -e)

[ "$MAL" -eq 0 ] && echo "diagnóstico publicable: sin entorno, sin línea de comandos, sin formas de secreto."
exit "$MAL"
