"""Aplica notas a PENDIENTES.md, HECHOS.md y TRASPASO.md desde un JSON.
Uso (desde la copia principal): python3 _pend.py HH:MM notas.json
JSON: {"pend": {"ID": "texto"}, "nuevas": [["ID-TRAS-EL-QUE-VA", "ID-NUEVO", "qué", "medido", "dueño", "comprobación"]],
       "hechos": [["celda1", "celda3"]], "traspaso": "línea"}"""
import datetime
import json
import sys

T = sys.argv[1]
D = json.load(open(sys.argv[2], encoding="utf-8"))
BAR = chr(124)
NOW = datetime.datetime.now(datetime.timezone.utc)
MD = NOW.strftime("%m-%d")
YMD = NOW.strftime("%Y-%m-%d")
DIA = str(NOW.day)
EMPTY = ""

if D.get("pend") or D.get("nuevas"):
    p = open("PENDIENTES.md", encoding="utf-8").read().split("\n")

    def row(key):
        k = [i for i, l in enumerate(p) if l.startswith(BAR + " ") and l.split(BAR)[1].strip().strip("*") == key]
        assert len(k) == 1, (key, len(k))
        return k[0]

    for key, text in (D.get("pend") or {}).items():
        assert BAR not in text, key
        i = row(key)
        c = p[i].split(BAR)
        n = len(c)
        c[2] = " **" + T + " UTC " + MD + ": " + text + "** " + c[2].lstrip()
        p[i] = BAR.join(c)
        assert len(p[i].split(BAR)) == n
    for after, new_id, que, medido, dueno, comp in D.get("nuevas") or []:
        for cell in (new_id, que, medido, dueno, comp):
            assert BAR not in cell, new_id
        i = row(after)
        nueva = BAR + " **" + new_id + "** " + BAR + " **" + T + " UTC " + MD + ": " + que + "** " + BAR + " " + medido + " " + BAR + " " + dueno + " " + BAR + " " + comp + " " + BAR
        assert nueva.count(BAR) == 6
        p.insert(i + 1, nueva)
    open("PENDIENTES.md", "w", encoding="utf-8").write("\n".join(p))

if D.get("hechos"):
    h = open("HECHOS.md", encoding="utf-8").read().split("\n")
    assert h[-1] == EMPTY
    for c1, c3 in D["hechos"]:
        c1 = c1.replace("{T}", T)
        c3 = c3.replace("{T}", T)
        assert BAR not in c1 and BAR not in c3
        fila = BAR + " " + c1 + " " + BAR + " " + YMD + " " + BAR + " " + c3 + " " + BAR
        assert fila.count(BAR) == 4
        h.insert(len(h) - 1, fila)
    open("HECHOS.md", "w", encoding="utf-8").write("\n".join(h))

if D.get("traspaso"):
    open("TRASPASO.md", "a", encoding="utf-8").write("- " + T + " UTC del " + DIA + ": " + D["traspaso"] + "\n")

print("ok", T, "pend", len(D.get("pend") or {}), "nuevas", len(D.get("nuevas") or []), "hechos", len(D.get("hechos") or []))
