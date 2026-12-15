"""Spielertypen (b)-(d) mit dem ORIGINAL-Modell und -Spieler aus sim/weltnetz.py (nur importiert, nichts geändert)."""
import sys, os
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..'))
import weltnetz as W
typ = sys.argv[1]
W.param(sys.argv[2:])
orig_preise = W.Welt.preise
def preise(self):
    p = orig_preise(self)
    if typ == 'ohne_sp': p = {k: v for k, v in p.items() if k[0] != 'sp'}
    if typ == 'ohne_kab': p = {k: v for k, v in p.items() if k[0] != 'kab'}
    return p
W.Welt.preise = preise
iv = 60 if typ == 'gierig60' else 15
w = W.Welt()
while w.ende is None and w.t < 4 * 3600:
    w.schritt()
    if w.t % iv == 0: w.entscheide('gierig')
e = w.ende
print(typ, 'Ende', f"{e//60} min {e%60} s" if e else 'nicht erreicht', w.sol, w.sp, w.kab, round(w.geld))
