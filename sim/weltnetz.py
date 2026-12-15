"""Weltnetz-Finale (03-design.md 11.4): Zahlen und Simulation.

Modell
- 5 Länder auf dem Globus, gleichmäßig verteilt (Längengrad 0, 72, 144, 216, 288). Ein Weltentag dauert TAG s.
- Jedes Land hat Bedarf D (mit Abendspitze x1,35 im Abschnitt 0,50-0,62 des lokalen Tages)
  und eine Grundlast B aus dem eigenen, fertigen Land (rund um die Uhr).
- Kaufbar: Sonnengürtel je Land (Spitze SOL W je Stück, nur am lokalen Tag, Sinusbogen),
  Speicher je Land (Kapazität SP Ws, Wirkungsgrad 85 %),
  Verbindungen im Ring zwischen Nachbarn (5 Strecken, Stufen mit doppelter Leistung).
- Fluss: maximaler Fluss über das Netz (Quelle -> Land mit Überschuss, Land -> Senke mit Bedarf),
  Verlust VERL einmal je Import (vereinfacht: Abzug am Empfänger, unabhängig von der Zahl der Sprünge).
- Einnahmen je s: gedeckter Bedarf x PREIS.
- Ziel: ein ganzer Weltentag (TAG s am Stück), in dem jedes Land voll gedeckt ist.
- Spieler (aktiv): alle 15 s kauft er den Kauf mit dem besten Verhältnis (zusätzliche gedeckte Energie über
  zwei Welttage in 15-s-Schritten ab dem echten Speicherstand, voll gedeckte Länder zählen extra) / Preis, solange Geld reicht.

Aufruf: python3 sim/weltnetz.py [--zeigen] [--spieler gierig|gleichmaessig]
"""
import math, sys

TAG = 720
N = 5
LON = [k / N for k in range(N)]
D = 100.0          # Bedarf je Land (Einheit "GW" im Spiel)
B = 40.0           # Grundlast je Land
SOL = 4.0          # Spitze je Sonnengürtel
SOL_PREIS = 400.0
SOL_FAKTOR = 1.06
SP = 4.0 * 120     # Speicher je Stück: 4 GW für 120 s (Prüfung: 60 s machten Speicher zur Falle)
SP_PREIS = 900.0
SP_FAKTOR = 1.10
ETA = 0.85
KAB_CAP = 12.0     # Stufe 1
KAB_PREIS = 2500.0
KAB_FAKTOR = 2.6   # Preis je Stufe
KAB_MAX = 6
VERL = 0.05
PREIS = 0.85       # Taler je GW und s (mit Zeitraffer-Beweistag ca. 1 h aktiv)
RAFFER = 8         # Beweistag läuft 8-fach, sobald die Prognose einen vollen Welttag sichert
START = 2000.0
VOLL_GEWICHT = 0.5

def phase(k, t):
    return (t / TAG + LON[k]) % 1.0

def sonne(k, t):
    p = phase(k, t)
    return math.sin(math.pi * p / 0.5) if p < 0.5 else 0.0

def bedarf(k, t):
    p = phase(k, t)
    return D * (1.35 if 0.5 <= p < 0.62 else 1.0)

def kanten():
    return [(k, (k + 1) % N) for k in range(N)]

def maxfluss(ueber, mangel, cap):
    """ueber/mangel je Land (>=0), cap je Ringkante (beide Richtungen). Gibt gedeckten Mangel je Land zurück.
    Kleines Netz: Edmonds-Karp auf 7 Knoten."""
    S, T = N, N + 1
    V = N + 2
    c = [[0.0] * V for _ in range(V)]
    for k in range(N):
        c[S][k] = ueber[k]
        c[k][T] = mangel[k] / (1 - VERL) if mangel[k] > 0 else 0.0  # Verlust vorab eingerechnet
    for i, (a, b) in enumerate(kanten()):
        c[a][b] += cap[i]
        c[b][a] += cap[i]
    f = [[0.0] * V for _ in range(V)]
    while True:
        prev = [-1] * V
        prev[S] = S
        q = [S]
        while q and prev[T] < 0:
            u = q.pop(0)
            for v in range(V):
                if prev[v] < 0 and c[u][v] - f[u][v] > 1e-9:
                    prev[v] = u
                    q.append(v)
        if prev[T] < 0:
            break
        v, bott = T, 1e18
        while v != S:
            u = prev[v]; bott = min(bott, c[u][v] - f[u][v]); v = u
        v = T
        while v != S:
            u = prev[v]; f[u][v] += bott; f[v][u] -= bott; v = u
    return [f[k][T] * (1 - VERL) for k in range(N)]

class Welt:
    def __init__(self):
        self.t = 0
        self.geld = START
        self.sol = [0] * N
        self.sp = [0] * N
        self.lad = [0.0] * N
        self.kab = [0] * N   # Stufe je Ringkante (0 = keine)
        self.voll_seit = None
        self.ende = None
        self.verdient = 0.0

    def cap(self):
        return [KAB_CAP * 2 ** (l - 1) if l > 0 else 0.0 for l in self.kab]

    def schritt(self, echt=True, t=None, lad=None, dt=1.0):
        t = self.t if t is None else t
        lad = self.lad if lad is None else lad
        ueber = [0.0] * N; mangel = [0.0] * N; lokal = [0.0] * N; dem = [0.0] * N
        for k in range(N):
            g = B + self.sol[k] * SOL * sonne(k, t)
            d = bedarf(k, t)
            dem[k] = d
            lokal[k] = min(g, d)
            if g >= d: ueber[k] = g - d
            else: mangel[k] = d - g
        # Speicher entladen bei eigenem Mangel
        for k in range(N):
            if mangel[k] > 0 and lad[k] > 0:
                x = min(mangel[k], lad[k] / dt, self.sp[k] * 4.0)
                lad[k] -= x * dt; mangel[k] -= x; lokal[k] += x
        imp = maxfluss(ueber, mangel, self.cap())
        # Rest-Überschuss lädt Speicher (vereinfacht: Überschuss minus Export anteilig)
        export_ges = sum(imp) / (1 - VERL)
        ueb_ges = sum(ueber)
        for k in range(N):
            rest = ueber[k] * (1 - export_ges / ueb_ges) if ueb_ges > 0 else 0.0
            if rest > 0 and self.sp[k] > 0:
                lad[k] = min(self.sp[k] * SP, lad[k] + min(rest, self.sp[k] * 4.0) * ETA * dt)
        gedeckt = [lokal[k] + imp[k] for k in range(N)]
        voll = all(gedeckt[k] >= dem[k] - 1e-6 for k in range(N))
        if echt:
            ein = sum(gedeckt) * PREIS
            self.geld += ein; self.verdient += ein
            if voll:
                if self.voll_seit is None: self.voll_seit = self.t
                if self.t - self.voll_seit + 1 >= TAG and self.ende is None: self.ende = self.t
            else:
                self.voll_seit = None
            self.t += 1
        return gedeckt, dem, voll

    def preise(self):
        p = {}
        for k in range(N):
            p[('sol', k)] = SOL_PREIS * SOL_FAKTOR ** self.sol[k]
            p[('sp', k)] = SP_PREIS * SP_FAKTOR ** self.sp[k]
            if self.kab[k] < KAB_MAX:
                p[('kab', k)] = KAB_PREIS * KAB_FAKTOR ** self.kab[k]
        return p

    def tageswert(self):
        """gedeckte Energie über die nächsten zwei Tage in 15-s-Schritten, ab dem echten Speicherstand"""
        s = 0.0
        lad = list(self.lad)
        for i in range(2 * TAG // 15):
            g, d, _ = self.schritt(echt=False, t=self.t + i * 15, lad=lad, dt=15.0)
            s += sum(min(g[k], d[k]) for k in range(N)) * 15
            # voll gedeckte Länder zählen extra: der Spieler sieht den Balken und schließt Lücken gezielt
            s += sum(1 for k in range(N) if g[k] >= d[k] - 1e-6) * D * 15 * VOLL_GEWICHT
        return s

    def kaufe(self, art, k):
        p = self.preise()[(art, k)]
        self.geld -= p
        if art == 'sol': self.sol[k] += 1
        elif art == 'sp': self.sp[k] += 1
        else: self.kab[k] += 1

    def entscheide(self, spieler):
        for _ in range(50):
            p = self.preise()
            basis = self.tageswert()
            best = None
            for (art, k), preis in p.items():
                if preis > self.geld * 4:  # nur, was in Reichweite ist (spart auf bis 4x Geld)
                    continue
                alt = (list(self.sol), list(self.sp), list(self.kab))
                if art == 'sol': self.sol[k] += 1
                elif art == 'sp': self.sp[k] += 1
                else: self.kab[k] += 1
                wert = self.tageswert() - basis
                self.sol, self.sp, self.kab = alt
                if spieler == 'gleichmaessig' and art == 'sol':
                    wert *= 1.0
                q = wert / preis
                if best is None or q > best[0]:
                    best = (q, art, k, preis)
            if not best or best[0] <= 0 or best[3] > self.geld:
                return
            self.kaufe(best[1], best[2])

def prognose(w):
    """erste Sekunde im nächsten Welttag, in der ein Land nicht voll gedeckt ist: (s, land, fehlt) oder None"""
    lad = list(w.lad)
    for i in range(TAG):
        g, d, _ = w.schritt(echt=False, t=w.t + i, lad=lad)
        for k in range(N):
            if g[k] < d[k] - 1e-6:
                return (i, k, d[k] - g[k])
    return None

def lauf(spieler='gierig', zeigen=False, takt=15):
    """gibt die Welt und die echte Spielzeit (s) zurück; der Beweistag läuft im Zeitraffer"""
    w = Welt()
    log = []
    echt = 0
    raffer = False
    while w.ende is None and echt < 4 * 3600:
        for _ in range(RAFFER if raffer else 1):
            w.schritt()
            if w.ende is not None:
                break
        echt += 1
        if not raffer and echt % takt == 0:
            w.entscheide(spieler)
            raffer = prognose(w) is None
        if zeigen and echt % 300 == 0:
            g, d, _ = w.schritt(echt=False, lad=list(w.lad))
            log.append(f"{echt//60:3d} min  Geld {w.geld:12.0f}  Sonne {w.sol}  Speicher {w.sp}  Kabel {w.kab}  Deckung {sum(g)/sum(d):.2f}")
    w.echt = echt
    return w, log

def param(argv):
    for a in argv:
        if a.startswith('--') and '=' in a:
            k, v = a[2:].split('=')
            globals()[k] = float(v)

if __name__ == '__main__':
    param(sys.argv)
    zeigen = '--zeigen' in sys.argv
    sp = 'gleichmaessig' if 'gleichmaessig' in sys.argv else 'gierig'
    w, log = lauf(sp, zeigen)
    for l in log: print(l)
    e = w.echt if w.ende is not None else None
    print(f"Ende: {e//60 if e else '-'} min {e%60 if e else ''} s (Weltzeit {w.ende}) | Sonne {w.sol} Speicher {w.sp} Kabel {w.kab} | verdient {w.verdient:.0f}")
