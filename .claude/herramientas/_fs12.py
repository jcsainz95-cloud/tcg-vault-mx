"""Recalcula la huella de migraciones de FS-12 igual que `migrationsDigest()` de photo-stock.e2e-spec.ts.
Uso: python3 _fs12.py <carpeta backend>"""
import hashlib
import os
import sys

root = sys.argv[1].rstrip("/")


def sha(b):
    return hashlib.sha256(b).hexdigest()


entries = []
for d, _dirs, files in os.walk(root + "/prisma/migrations"):
    for f in files:
        full = os.path.join(d, f)
        rel = full[len(root) + 1:]
        entries.append(rel + " " + sha(open(full, "rb").read()))
entries.sort()
print("archivos:", len(entries))
print("huella de migraciones:", sha("\n".join(entries).encode("utf-8")))
print("huella de schema.prisma:", sha(open(root + "/prisma/schema.prisma", "rb").read()))
