#!/usr/bin/env bash
#
# check-mkt-diag-artifact.sh — ¿el diagnóstico del servidor (E2E-MED-LOAD) se puede subir?  · devops
# =============================================================================
# El repo es PÚBLICO y sus artefactos se descargan. Falla CERRADO (rc 1) si en la carpeta hay:
#   · un fichero que no sea de los que produce la instrumentación, o algo que no sea un fichero normal
#     (enlace simbólico, subcarpeta);
#   · el bloque de entorno o la línea de comandos de un informe de Node;
#   · algo con forma de secreto;
#   · el VALOR (tal cual o en base64) de una variable de entorno cuyo nombre suene a credencial
#     (sin distinguir mayúsculas; ≥ 6 caracteres).
# Mira cada fichero tal cual y DECODIFICADO (\uXXXX, escapes JSON y %XX, dos vueltas).
# NO ve: valores de menos de 6 caracteres, secretos sin forma conocida que no estén en el entorno,
# variables con otro nombre, ni codificaciones distintas de las dichas (hex, comprimido, troceado).
# Nunca imprime lo encontrado: solo el fichero y la regla.
# Uso: ./scripts/check-mkt-diag-artifact.sh <carpeta>     · Canario: mkt-server-diag-canary.sh
# =============================================================================
set -uo pipefail
DIR="${1:-}"
[ -n "$DIR" ] && [ -d "$DIR" ] && [ ! -L "$DIR" ] || { echo "uso: $0 <carpeta>"; exit 2; }
# Si node falla por lo que sea, el guion sale distinto de 0: falla cerrado.
exec node - "$DIR" <<'JS'
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const dir = process.argv[2];
let mal = false;
const falla = (m) => { mal = true; console.log(`::error title=Diagnóstico NO publicable::${m}`); };

const PERMITIDO = /^(requests\.ndjson|final\.txt|\.mkt-diag-propia|snapshot-\d\d(-node-report)?\.json)$/;
const FORMAS = [
  ['bloque de entorno o línea de comandos', /"(environmentVariables|commandLine)"/],
  ['forma de secreto', /(sk|rk)_(live|test)_[A-Za-z0-9]{8,}|whsec_[A-Za-z0-9]{8,}|(?<![A-Za-z0-9])sk-ant-[A-Za-z0-9_-]{8,}|gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|AKIA[0-9A-Z]{16}|eyJ[A-Za-z0-9_-]{10,}\.eyJ|-----BEGIN [A-Z ]*PRIVATE KEY|[Bb]earer [A-Za-z0-9._-]{16,}/],
  ['URL con clave', /[a-z][a-z0-9+.-]{1,20}:\/\/[^/"'\s@]*:[^/"'\s@]+@/i],
];
const NOMBRE = /KEY|TOKEN|SECRET|PASS(WORD|WD|PHRASE)?($|_)|PEPPER|SALT|CREDENTIAL|DATABASE_URL|REDIS_URL|COOKIE|DSN/i;
const valores = Object.entries(process.env)
  .filter(([n, v]) => NOMBRE.test(n) && !/^(OLD)?PWD$/.test(n) && v.length >= 6)
  .flatMap(([n, v]) => [[n, v], [n, Buffer.from(v).toString('base64').replace(/=+$/, '')]]);

const decodifica = (t) => {
  for (let i = 0; i < 2; i += 1) {
    t = t
      .replace(/\\u([0-9a-fA-F]{4})/g, (_, h) => String.fromCharCode(parseInt(h, 16)))
      .replace(/\\(["\\/])/g, '$1')
      .replace(/%([0-9a-fA-F]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16)));
  }
  return t;
};

for (const nombre of fs.readdirSync(dir)) {
  const f = path.join(dir, nombre);
  if (!fs.lstatSync(f).isFile()) { falla(`no es un fichero normal (enlace o carpeta): ${nombre}`); continue; }
  if (!PERMITIDO.test(nombre)) { falla(`fichero no esperado: ${nombre}`); continue; }
  const crudo = fs.readFileSync(f, 'utf8');
  const textos = [crudo, decodifica(crudo)];
  for (const [regla, re] of FORMAS) if (textos.some((t) => re.test(t))) falla(`${regla} en: ${nombre}`);
  for (const [n, v] of valores) {
    if (textos.some((t) => t.includes(v))) falla(`aparece el valor de la variable de entorno ${n} en: ${nombre}`);
  }
}
if (!mal) console.log('diagnóstico publicable: sin entorno, sin línea de comandos, sin formas de secreto.');
process.exit(mal ? 1 : 0);
JS
