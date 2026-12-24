"""Resuelve choques de docs/DECISIONES.md: por cada bloque, 'ours', 'theirs', 'ours+theirs' o 'theirs+ours'.
Uso: _resolve.py <archivo> show | <archivo> apply <elección> [<elección>...]"""
import sys
p=sys.argv[1]; mode=sys.argv[2]; choices=sys.argv[3:]
L=open(p,encoding='utf-8').read().split('\n')
blocks=[]; i=0; out=[]; cur=None
for l in L:
    if l.startswith('<<<<<<< '):
        assert cur is None; cur={'ours':[], 'theirs':[], 'side':'ours'}
    elif l=='=======' and cur is not None and cur['side']=='ours':
        cur['side']='theirs'
    elif l.startswith('>>>>>>> ') and cur is not None:
        blocks.append(cur); out.append(('B', len(blocks)-1)); cur=None
    elif cur is not None:
        cur[cur['side']].append(l)
    else:
        out.append(('L', l))
assert cur is None
if mode=='show':
    print('bloques:', len(blocks))
    for n,b in enumerate(blocks):
        print(f'--- bloque {n}: ours {len(b["ours"])} líneas / theirs {len(b["theirs"])} líneas')
        for s in ('ours','theirs'):
            for l in b[s]: print(f'   [{s}] {l[:110]!r}')
    sys.exit(0)
assert mode=='apply' and len(choices)==len(blocks), (len(choices), len(blocks))
def strip(b):
    b=list(b)
    while b and b[-1]=='': b.pop()
    while b and b[0]=='': b.pop(0)
    return b
res=[]
for kind,v in out:
    if kind=='L': res.append(v); continue
    b=blocks[v]; c=choices[v]
    o=strip(b['ours']); t=strip(b['theirs'])
    parts={'ours':[o], 'theirs':[t], 'ours+theirs':[o,t], 'theirs+ours':[t,o]}[c]
    parts=[x for x in parts if x]
    while res and res[-1]=='': res.pop()
    for x in parts:
        res.append(''); res.extend(x)
    res.append('')
while res and res[-1]=='': res.pop()
t='\n'.join(res)+'\n'
assert not any(l.startswith('<<<<<<< ') or l.startswith('>>>>>>> ') or l=='=======' for l in res)
open(p,'w',encoding='utf-8').write(t)
print('ok', len(res), 'líneas')
