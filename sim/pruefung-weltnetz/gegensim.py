"""Unabhängige Gegensimulation zum Weltnetz-Finale (Prüfung von sim/weltnetz.py).

Eigene Umsetzung des Modells aus dem Docstring von sim/weltnetz.py, kein kopierter Code:
- Max-Fluss über den Ring als Min-Schnitt: alle 2^5 Teilmengen der Länder werden als Quellseite aufgezählt
  (numpy, gleichzeitig für alle Kaufkandidaten). Für Spielregeln reicht die Summe des Flusses: Einnahmen,
  Ziel (alle voll <=> Fluss == Summe Mangel) und Speicherladen hängen nur von der Summe ab.
- Spieler-Heuristik "voll gedeckte Länder" ebenfalls über Schnitte: größte Zahl Länder, die sich gleichzeitig
  voll decken lassen (Teilmengen-Machbarkeit), statt der zufälligen Aufteilung eines Augmentierungsverfahrens.

Aufruf: python3 sim/pruefung-weltnetz/gegensim.py [spieler] [--NAME=wert ...]
spieler: gierig | naiv | naiv_sp | gierig60 | ohne_sp | ohne_kab | ohne_sol_rest  (Standard gierig)
"""
import sys, math
import numpy as np

P = dict(TAG=720, N=5, D=100.0, B=40.0, SOL=4.0, SOL_PREIS=400.0, SOL_FAKTOR=1.06,
         SP=240.0, SP_RATE=4.0, SP_PREIS=900.0, SP_FAKTOR=1.10, ETA=0.85,
         KAB_CAP=12.0, KAB_PREIS=2500.0, KAB_FAKTOR=2.6, KAB_MAX=6, VERL=0.05,
         PREIS=1.4, START=2000.0, VG=0.5, SPITZE=1.35, SP_A=0.50, SP_E=0.62,
         INTERVALL=15, MAXT=4 * 3600, FEIN=1, BIAS=3.0, TOL=0.0, ZR=8.0)

N = 5
TEIL = np.array([[(a >> k) & 1 for k in range(N)] for a in range(1 << N)], dtype=float)  # (32,N) Quellseite
KREUZ = np.array([[float(TEIL[a, i] != TEIL[a, (i + 1) % N]) for i in range(N)] for a in range(1 << N)])  # (32,E)


def sonne(t):
    p = (t / P['TAG'] + np.arange(N) / N) % 1.0
    return np.where(p < 0.5, np.sin(np.pi * np.minimum(p, 0.5) / 0.5), 0.0), p


def bedarf(p):
    return np.where((p >= P['SP_A']) & (p < P['SP_E']), P['D'] * P['SPITZE'], P['D'])


def kapaz(kab):
    return np.where(kab > 0, P['KAB_CAP'] * 2.0 ** (kab - 1), 0.0)


def takt(sol, sp, cap, lad, t, dt, zaehlen=False):
    """sol, sp, cap, lad: (Bt,N). Verändert lad. Gibt gedeckt-Summe (Bt,), alle_voll (Bt,), [voll_anzahl (Bt,)]"""
    s, p = sonne(t)
    d = bedarf(p)
    g = P['B'] + sol * P['SOL'] * s
    ueber = np.maximum(g - d, 0.0)
    mangel = np.maximum(d - g, 0.0)
    lokal = np.minimum(g, d)
    ent = np.minimum(np.minimum(mangel, lad / dt), sp * P['SP_RATE'])
    lad -= ent * dt
    mangel = mangel - ent
    lokal = lokal + ent
    m = np.where(mangel > 0, mangel / (1 - P['VERL']), 0.0)
    kanten = cap @ KREUZ.T                                   # (Bt,32)
    schnitt = ueber @ (1 - TEIL).T + m @ TEIL.T + kanten     # (Bt,32)
    fluss = schnitt.min(axis=1)
    fluss = np.minimum(fluss, np.minimum(ueber.sum(1), m.sum(1)))
    imp = fluss * (1 - P['VERL'])
    useum = ueber.sum(1)
    anteil = np.where(useum > 0, 1 - fluss / np.where(useum > 0, useum, 1), 0.0)
    rest = ueber * anteil[:, None]
    lad += np.where(sp > 0, np.minimum(rest, sp * P['SP_RATE']) * P['ETA'] * dt, 0.0)
    np.minimum(lad, sp * P['SP'], out=lad)
    gedeckt = lokal.sum(1) + imp
    voll = fluss >= m.sum(1) - 1e-6
    if P['TOL'] > 0:  # Ziel mit Toleranz: je Land reicht (1-TOL) des Bedarfs
        mt = np.maximum(mangel - P['TOL'] * d, 0.0) / (1 - P['VERL'])
        ft = (ueber @ (1 - TEIL).T + mt @ TEIL.T + kanten).min(axis=1)
        voll = ft >= mt.sum(1) - 1e-6
    if not zaehlen:
        return gedeckt, voll, lokal, d
    # größte Zahl gleichzeitig voll deckbarer Länder: Senken nur in Q, machbar wenn min_A Schnitt_Q(A) >= Summe m_Q
    mq = m[:, None, :] * TEIL[None, :, :]                    # (Bt,32Q,N)
    schnQ = (ueber @ (1 - TEIL).T)[:, None, :] + np.einsum('bqn,an->bqa', mq, TEIL) + kanten[:, None, :]
    machbar = schnQ.min(axis=2) >= mq.sum(2) - 1e-6          # (Bt,32Q)
    ok = ((TEIL[None, :, :] > 0) | (m[:, None, :] <= 0)).sum(2)  # Länder voll bei Wahl Q
    anz = np.where(machbar, ok, 0).max(1)
    return gedeckt, voll, anz


class Welt:
    def __init__(self):
        self.t = 0
        self.geld = P['START']
        self.sol = np.zeros(N); self.sp = np.zeros(N); self.kab = np.zeros(N)
        self.lad = np.zeros(N)
        self.voll_seit = None; self.ende = None; self.verdient = 0.0
        self.erste_100 = None; self.abbrueche = []; self.kaeufe = []; self.ausgaben = {'sol': 0.0, 'sp': 0.0, 'kab': 0.0}

    def preis(self, art, k):
        if art == 'sol': return P['SOL_PREIS'] * P['SOL_FAKTOR'] ** self.sol[k]
        if art == 'sp': return P['SP_PREIS'] * P['SP_FAKTOR'] ** self.sp[k]
        return P['KAB_PREIS'] * P['KAB_FAKTOR'] ** self.kab[k] if self.kab[k] < P['KAB_MAX'] else None

    def sekunde(self):
        lad = self.lad[None].copy()
        g, v, lokal, d = takt(self.sol[None], self.sp[None], kapaz(self.kab)[None], lad, self.t, 1.0)
        self.lad = lad[0]
        ein = g[0] * P['PREIS']
        self.geld += ein; self.verdient += ein
        if g[0] >= d.sum() - 1e-6 and self.erste_100 is None: self.erste_100 = self.t
        if v[0]:
            if self.voll_seit is None: self.voll_seit = self.t
            if self.t - self.voll_seit + 1 >= P['TAG'] and self.ende is None: self.ende = self.t
        else:
            if self.voll_seit is not None and self.t - self.voll_seit > 60:
                self.abbrueche.append((self.t, self.t - self.voll_seit, round(d.sum() - g[0], 2)))
            self.voll_seit = None
        self.t += 1

    def werte(self, kand):
        """Wert über zwei Welttage (15-s-Schritte) für Basis + Kandidaten (art,k). Rückgabe (len+1,)"""
        Bt = len(kand) + 1
        sol = np.repeat(self.sol[None], Bt, 0); sp = np.repeat(self.sp[None], Bt, 0); kab = np.repeat(self.kab[None], Bt, 0)
        for i, (art, k) in enumerate(kand, 1):
            {'sol': sol, 'sp': sp, 'kab': kab}[art][i, k] += 1
        cap = kapaz(kab)
        lad = np.repeat(self.lad[None], Bt, 0)
        w = np.zeros(Bt)
        for i in range(2 * P['TAG'] // 15):
            g, v, anz = takt(sol, sp, cap, lad, self.t + i * 15, 15.0, zaehlen=True)
            w += 15 * (g + anz * P['D'] * P['VG'])
        return w

    def fein(self, kand):
        """Rückfall des aufmerksamen Spielers: 1-s-Auflösung über zwei Welttage, zählt Sekunden mit allen Ländern voll
        plus fehlende Energie (sieht auch kurze Lücken, die das 15-s-Raster verpasst)."""
        Bt = len(kand) + 1
        sol = np.repeat(self.sol[None], Bt, 0); sp = np.repeat(self.sp[None], Bt, 0); kab = np.repeat(self.kab[None], Bt, 0)
        for i, (art, k) in enumerate(kand, 1):
            {'sol': sol, 'sp': sp, 'kab': kab}[art][i, k] += 1
        cap = kapaz(kab)
        lad = np.repeat(self.lad[None], Bt, 0)
        w = np.zeros(Bt)
        for i in range(2 * P['TAG']):
            g, v, _, d = takt(sol, sp, cap, lad, self.t + i, 1.0)
            w += g + v * P['D'] * N
        return w

    def kaufe(self, art, k):
        pr = self.preis(art, k)
        self.geld -= pr; self.ausgaben[art] += pr
        {'sol': self.sol, 'sp': self.sp, 'kab': self.kab}[art][k] += 1
        self.kaeufe.append((self.t, art, k))


def arten(sp_typ):
    a = ['sol', 'sp', 'kab']
    if sp_typ == 'ohne_sp': a.remove('sp')
    if sp_typ == 'ohne_kab': a.remove('kab')
    return a


def gierig(w, typ):
    for _ in range(50):
        kand = [(a, k) for a in arten(typ) for k in range(N)
                if w.preis(a, k) is not None and w.preis(a, k) <= w.geld * 4]
        if not kand: return
        val = w.werte(kand)
        q = [(val[i + 1] - val[0]) / w.preis(a, k) for i, (a, k) in enumerate(kand)]
        i = int(np.argmax(q))
        if q[i] <= 1e-12 and P['FEIN']:
            val = w.fein(kand)
            q = [(val[j + 1] - val[0]) / w.preis(a, k) for j, (a, k) in enumerate(kand)]
            i = int(np.argmax(q))
            w.fein_kaeufe = getattr(w, 'fein_kaeufe', 0) + (q[i] > 1e-12 and w.preis(*kand[i]) <= w.geld)
        if q[i] <= 1e-12 or w.preis(*kand[i]) > w.geld: return
        w.kaufe(*kand[i])


def naiv(w, typ):
    """naiv: kauft reihum Sonne (Land für Land, gleichmäßig). Kabel (bzw. bei naiv_sp erst Speicher, dann Kabel)
    nur, wenn Sonne nichts mehr bringt ODER das beste andere Teil mindestens BIAS-mal mehr Wert je Taler bringt.
    Spart auf das gewählte Teil."""
    if not hasattr(w, 'rr'): w.rr = 0
    for _ in range(50):
        c_sol = ('sol', w.rr)
        reihen = (['sp'] if typ == 'naiv_sp' else []) + ['kab']
        kand = [c_sol] + [(a, k) for a in reihen for k in range(N) if w.preis(a, k) is not None]
        val = w.werte(kand)
        q = {c: (val[i + 1] - val[0]) / w.preis(*c) for i, c in enumerate(kand)}
        wahl = c_sol
        for art in reihen:
            alt = [c for c in kand if c[0] == art and q[c] > 1e-12]
            if not alt: continue
            beste = max(alt, key=lambda c: q[c])
            if q[c_sol] <= 1e-12 or q[beste] >= P['BIAS'] * q[c_sol]:
                wahl = beste; break
        if q[wahl] <= 1e-12:
            if P['FEIN']:
                v2 = w.fein(kand); q2 = [(v2[i + 1] - v2[0]) / w.preis(*c) for i, c in enumerate(kand)]
                j = int(np.argmax(q2))
                if q2[j] <= 1e-12: return
                wahl = kand[j]
            else:
                return
        if w.preis(*wahl) > w.geld: return
        w.kaufe(*wahl)
        if wahl[0] == 'sol': w.rr = (w.rr + 1) % N


def lauf(typ='gierig', zeigen=False):
    w = Welt()
    intervall = 60 if typ == 'gierig60' else P['INTERVALL']
    log = []
    while w.ende is None and w.t < P['MAXT']:
        w.sekunde()
        if w.t % intervall == 0:
            (naiv if typ.startswith('naiv') else gierig)(w, typ)
        if zeigen and w.t % 300 == 0:
            log.append(f"{w.t // 60:4d} min Geld {w.geld:11.0f} Sonne {w.sol.astype(int).tolist()} "
                       f"Speicher {w.sp.astype(int).tolist()} Kabel {w.kab.astype(int).tolist()}")
    return w, log


def fmt(s):
    return f"{int(s) // 60} min {int(s) % 60:02d} s" if s is not None else "nicht erreicht"


if __name__ == '__main__':
    typ = 'gierig'
    for a in sys.argv[1:]:
        if a.startswith('--') and '=' in a:
            k, v = a[2:].split('=')
            P[k] = type(P[k])(float(v)) if k in P else float(v)
        elif not a.startswith('--'):
            typ = a
    w, log = lauf(typ, '--zeigen' in sys.argv)
    for l in log: print(l)
    print(f"[{typ}] Ende: {fmt(w.ende)} | erste Sekunde 100 %: {fmt(w.erste_100)} | Sonne {w.sol.astype(int).tolist()} "
          f"Speicher {w.sp.astype(int).tolist()} Kabel {w.kab.astype(int).tolist()} | Ausgaben "
          + ", ".join(f"{k} {v:.0f}" for k, v in w.ausgaben.items()) + f" | verdient {w.verdient:.0f}")
    if w.ende is not None:
        st = w.ende - P['TAG'] + 1
        print(f"Start des Ziel-Welttags: {fmt(st)} | letzter Kauf: {fmt(w.kaeufe[-1][0])} | Wartezeit danach: {w.ende - w.kaeufe[-1][0]} s"
              f" | Ende mit Zeitraffer x{P['ZR']:g} für den Beweistag: {fmt(st + P['TAG'] / P['ZR'])}")
    print("Rückfall-Käufe (1-s-Prüfung):", getattr(w, 'fein_kaeufe', 0))
    if w.abbrueche:
        print("Abbrüche voller Serien (>60 s): t, Serienlänge, Fehlbetrag GW:", w.abbrueche[-8:], f"({len(w.abbrueche)} insgesamt)")
