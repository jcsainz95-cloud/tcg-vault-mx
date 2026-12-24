"""Comprueba una unión YA commiteada: ninguna línea de ninguno de los dos padres falta en el archivo y no quedan marcas.
Uso (dentro de la copia): python3 _verify_union_commit.py <archivo> <commit de fusión> [<commit a leer, por defecto el de fusión>]"""
import subprocess
import sys
from collections import Counter

path, merge = sys.argv[1], sys.argv[2]
read_at = sys.argv[3] if len(sys.argv) > 3 else merge


def at(ref):
    out = subprocess.run(["git", "show", f"{ref}:{path}"], capture_output=True, check=True)
    return out.stdout.decode("utf-8").split("\n")


result = at(read_at)
have = Counter(result)
for name, ref in (("primer padre", f"{merge}^1"), ("segundo padre", f"{merge}^2")):
    want = Counter(at(ref))
    missing = sum(max(0, n - have.get(line, 0)) for line, n in want.items())
    print(f"líneas del {name} ausentes: {missing}")
marks = [i + 1 for i, line in enumerate(result) if line.startswith(("<<<<<<< ", ">>>>>>> ")) or line == "======="]
print("marcas de conflicto:", len(marks), marks[:5])
print("líneas del resultado:", len(result) - 1)
