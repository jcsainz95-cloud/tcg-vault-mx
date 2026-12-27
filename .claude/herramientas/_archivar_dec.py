# Traslado mecánico de secciones de docs/DECISIONES.md a docs/archive (decisión del arquitecto ac052727).
import sys, hashlib
from collections import Counter
copy, mode = sys.argv[1], (sys.argv[2] if len(sys.argv) > 2 else 'check')
P = copy + '/docs/DECISIONES.md'
A = copy + '/docs/archive/DECISIONES_publicadas_2026-12.md'
PRE = ['## §BUSCADOR-CARTAS', '## §BOVEDA-COBRADA-SIN-PIEZAS', '## §DECKS-NOMBRE', '## §DECKS-POKEMON', '## §IMAGENES-REPARA']
POINTER = ['## Archivado: §BUSCADOR-CARTAS, §BOVEDA-COBRADA-SIN-PIEZAS, §DECKS-NOMBRE, §DECKS-POKEMON, §IMAGENES-REPARA',
           'Siguen vigentes; su texto completo, sin cambios, está en docs/archive/DECISIONES_publicadas_2026-12.md (buscar ahí el encabezado por su §).',
           '']
HEADER = ['# Decisiones ya publicadas, movidas tal cual desde docs/DECISIONES.md (diciembre 2026)',
          'Siguen vigentes. Quien cite «docs/DECISIONES.md §X» con X en este archivo lo encuentra aquí.',
          '']
POINTER = [x.encode('utf-8') for x in POINTER]; HEADER = [x.encode('utf-8') for x in HEADER]
raw = open(P, 'rb').read()
L = raw.split(b'\n')   # el final del archivo se conserva tal cual al volver a unir
H = [i for i, l in enumerate(L) if l.startswith(b'## ')]
blocks = []
for pre in PRE:
    hits = [i for i in H if L[i].startswith(pre.encode('utf-8'))]
    assert len(hits) == 1, (pre, len(hits))
    i = hits[0]; nxt = [h for h in H if h > i]; assert nxt, 'la sección no puede ser la última'
    j = nxt[0]
    assert L[j - 1] == b'', ('el bloque no termina en línea en blanco', pre)
    blocks.append((i, j, pre))
blocks.sort()
first = blocks[0][0]
gone = set()
for i, j, _ in blocks: gone.update(range(i, j))
new = L[:first] + POINTER + [l for k, l in enumerate(L) if k >= first and k not in gone]
arch = list(HEADER)
for i, j, _ in blocks: arch += L[i:j]
assert arch[-1] == b''; arch.pop()   # la última línea en blanco era separador, no contenido
# comprobación: no se pierde ni se inventa ninguna línea
assert Counter(L) + Counter(POINTER) + Counter(HEADER) == Counter(new) + Counter(arch) + Counter([b'']), 'no cuadra el conteo de líneas'
# cada bloque, byte por byte, dentro del archivo nuevo
ab = b'\n'.join(arch) + b'\n'
for i, j, pre in blocks:
    blk = b'\n'.join(L[i:j - 1]) + b'\n'
    assert ab.count(blk) == 1, ('bloque no hallado íntegro', pre)
    print('  %-34s líneas %4d-%4d (%3d) sha256 %s' % (pre, i + 1, j, j - i, hashlib.sha256(b'\n'.join(L[i:j])).hexdigest()[:8]))
moved = sum(j - i for i, j, _ in blocks)
print('antes %d líneas · se mueven %d · aviso +%d · después %d · archivo %d líneas / %d B' % (raw.count(b'\n'), moved, len(POINTER), b'\n'.join(new).count(b'\n'), len(arch), len(ab)))
assert len(new) == len(L) - moved + len(POINTER)
if mode == 'apply':
    import os
    assert not os.path.exists(A), 'el archivo ya existe'
    out = b'\n'.join(new)
    assert out[-40:] == raw[-40:], 'cambió el final del archivo'
    open(P, 'wb').write(out); open(A, 'wb').write(ab); print('ESCRITO')
else: print('solo comprobación')
