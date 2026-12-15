"""Wo genau fehlt es? Läuft eine feste Ausstattung zwei Welttage (Speicher eingeschwungen) und listet die Fehlsekunden."""
import sys, numpy as np
from gegensim import takt, kapaz, P, N
def analyse(sol, sp, kab, tage=3):
    sol, sp, kab = map(lambda x: np.array(x, float)[None], (sol, sp, kab))
    lad = np.zeros((1, N)); fehl = []
    for t in range(tage * P['TAG']):
        g, v, lokal, d = takt(sol, sp, kapaz(kab[0])[None], lad, t, 1.0)
        if t >= (tage - 1) * P['TAG'] and not v[0]:
            ph = ((t / P['TAG'] + np.arange(N) / N) % 1.0)
            fehl.append((t % P['TAG'], round(float(d.sum() - g[0]), 2), [round(float(x), 3) for x in ph]))
    return fehl
if __name__ == '__main__':
    for name, cfg in {
        'orig gierig60 (haengt)': ([56, 57, 56, 56, 56], [13, 13, 12, 11, 11], [5, 5, 5, 4, 4]),
        'orig ohne_sp (haengt)': ([54, 65, 53, 69, 57], [0]*5, [5, 4, 4, 5, 5]),
        'gierig Endausstattung': ([54, 69, 55, 70, 62], [18, 13, 20, 15, 23], [5, 5, 4, 4, 5]),
    }.items():
        f = analyse(*cfg)
        print(name, 'Fehlsekunden/Tag:', len(f), 'max Fehlbetrag GW:', max([x[1] for x in f], default=0))
        for x in f[:6]: print('   t%720=', x[0], 'fehlt', x[1], 'Phasen', x[2])
