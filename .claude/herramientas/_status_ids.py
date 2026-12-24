#!/usr/bin/env python3
"""Lista, por sección de docs/STATUS.md, los ids de hallazgo que están en OTRA versión y ya no
aparecen en ninguna parte de la versión actual.

Uso: python3 _status_ids.py <copia> <ref-otra> [<ref-actual=HEAD>]

Solo lee (git show). Sirve tras una unión en la que se eligió UNA versión de STATUS (`--ours`):
la lista se le pasa a cada rol para que conserve en su sección los que sigan ABIERTOS.
El orquestador no escribe STATUS; la lista incluye cerrados y nombres de regla: decide el rol dueño.
"""
import re
import subprocess
import sys

if len(sys.argv) < 3:
    sys.exit(__doc__)
copia, otra = sys.argv[1], sys.argv[2]
actual = sys.argv[3] if len(sys.argv) > 3 else 'HEAD'
PAT = re.compile(r'\b[A-Z]{2,4}-[A-Z]{0,2}\d{1,3}\b')


def secciones(ref):
    r = subprocess.run(['git', '-C', copia, 'show', ref + ':docs/STATUS.md'], capture_output=True, text=True)
    if r.returncode != 0:
        sys.exit('no pude leer ' + ref + ': ' + r.stderr.strip()[:200])
    out, cur = {}, '(inicio)'
    for linea in r.stdout.split('\n'):
        if linea.startswith('## '):
            cur = linea[3:].strip()
        out.setdefault(cur, []).append(linea)
    return out


A, H = secciones(otra), secciones(actual)
todos = set()
for v in H.values():
    todos |= set(PAT.findall('\n'.join(v)))
total = 0
for k, v in A.items():
    faltan = sorted(set(PAT.findall('\n'.join(v))) - todos)
    total += len(faltan)
    print(f'{k[:60]} | ausentes: {len(faltan)} | ' + ' '.join(faltan))
print(f'total ausentes: {total}')
