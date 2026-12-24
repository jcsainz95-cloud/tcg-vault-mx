"""Comprueba una unión resuelta a mano: ninguna línea de ninguno de los dos lados falta y no quedan marcas.
Uso (dentro de la copia, con la unión aún sin commitear): python3 _verify_union.py <archivo>"""
import subprocess
import sys
from collections import Counter

path = sys.argv[1]


def side(ref):
    out = subprocess.run(["git", "show", f"{ref}:{path}"], capture_output=True, check=True)
    return out.stdout.decode("utf-8").split("\n")


result = open(path, encoding="utf-8").read().split("\n")
have = Counter(result)
for name, ref in (("ours", "HEAD"), ("theirs", "MERGE_HEAD")):
    want = Counter(side(ref))
    missing = sum(max(0, n - have.get(line, 0)) for line, n in want.items())
    print(f"líneas de {name} ausentes: {missing}")
marks = [i + 1 for i, line in enumerate(result) if line.startswith(("<<<<<<< ", ">>>>>>> ")) or line == "======="]
print("marcas de conflicto:", len(marks), marks[:5])
print("líneas del resultado:", len(result) - 1)
