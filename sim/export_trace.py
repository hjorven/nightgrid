"""Export reference traces for the parity test (03-design.md 10.1).

Runs the reference simulation (wirtschaft.py for land 1, stufe4/mechaniken.py for lands 2-5) and writes for each
profile the purchases (second, kind, index, new count), money every 60 s and the end time to
test/parity/traces/<name>.json.

Changes against the copies in the project folder, all documented here:
  - OFFLINE_DECKEL_VOR = 12 h (01-gameplay.md Fassung 4; wirtschaft.py still had 8 h, Gegenlesung M5).
  - Storm surges use the mulberry32 generator of src/core/rng.ts instead of Python's random.Random(1234),
    so TypeScript and Python draw the same numbers.

Usage: python3 sim/export_trace.py
"""
import importlib.util, json, math, os, sys

HIER = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HIER, "..", "test", "parity", "traces")
os.makedirs(OUT, exist_ok=True)


def load(name, path):
    spec = importlib.util.spec_from_file_location(name, path)
    m = importlib.util.module_from_spec(spec); spec.loader.exec_module(m); return m


class Mulberry:
    def __init__(self, seed): self.r = seed & 0xFFFFFFFF
    def nxt(self):
        a = (self.r + 0x6D2B79F5) & 0xFFFFFFFF
        self.r = a
        def imul(x, y): return (x * y) & 0xFFFFFFFF
        t = imul(a ^ (a >> 15), 1 | a)
        t = ((t + imul(t ^ (t >> 7), 61 | t)) & 0xFFFFFFFF) ^ t
        return ((t ^ (t >> 14)) & 0xFFFFFFFF) / 4294967296
    def randint(self, a, b): return a + int(math.floor(self.nxt() * (b - a + 1)))
    def choice(self, arr): return arr[int(math.floor(self.nxt() * len(arr)))]


def snap(s):
    return (s.region, s.leit, list(s.erz), list(s.ver), list(s.aus), list(s.sp),
            sorted(getattr(s, "deich", set())), bool(getattr(s, "kuehl", False)), sorted(getattr(s, "pass_", set())))


def diff(t, a, b, log):
    if b[0] != a[0]: log.append([t, "region", b[0], b[0]])
    if b[1] != a[1]: log.append([t, "line", b[1], b[1]])
    for name, ia in (("gen", 2), ("con", 3), ("up", 4), ("sto", 5)):
        for i, (x, y) in enumerate(zip(a[ia], b[ia])):
            if y != x: log.append([t, name, i, y])
    for j in b[6]:
        if j not in a[6]: log.append([t, "dike", j, 1])
    if b[7] and not a[7]: log.append([t, "cooling", 5, 1])
    for j in b[8]:
        if j not in a[8]: log.append([t, "pass", j, 1])


def land1(modus, phase, ohne_gas=False):
    W = load("wirtschaft", os.path.join(HIER, "wirtschaft.py"))
    W.OFFLINE_DECKEL_VOR = 12 * 3600
    W.OHNE_GAS = ohne_gas
    W.WIND_PHASE = phase
    W.baue(0, 0)
    s = W.Netz(); log = []; money = []
    abwesend_seit = None
    ende = None
    while s.t < 30 * 86400:
        if modus == "aktiv": aktiv = True
        elif modus == "gemischt": aktiv = (s.t % 10800) < 1200
        else: aktiv = s.t < 600 or (s.t % 28800) < 120
        kurbeln = aktiv and s.erz[0] < 1
        if aktiv:
            abwesend_seit = None; faktor = 1.0
        else:
            if abwesend_seit is None: abwesend_seit = s.t
            deckel = W.OFFLINE_DECKEL_NACH if s.region >= W.LEITSTELLE_AB else W.OFFLINE_DECKEL_VOR
            faktor = 0.0 if s.t - abwesend_seit > deckel else (W.OFFLINE_NACH if s.region >= W.LEITSTELLE_AB else W.OFFLINE_VOR)
        S, D, mangel = s.schritt(aktiv, kurbeln, faktor)
        a = snap(s)
        if aktiv and s.t % 15 == 0: s.entscheide()
        elif not aktiv and s.region >= W.BAUTRUPP_AB and s.t % 600 == 0:
            s.entscheide(nur_automatik=True, max_kaeufe=1)
        diff(s.t, a, snap(s), log)
        if s.t % 60 == 0: money.append([s.t, s.geld])
        if s.ver[8] == 4:
            s.voll = s.voll + 1 if not mangel else 0
            if s.voll >= W.TAG: ende = s.t; break
        s.t += 1
    return dict(land=1, mode=modus, phase=phase, noGas=ohne_gas, end=ende, buys=log, money=money)


def landN(land, phase):
    M = load("mechaniken", os.path.join(HIER, "stufe4", "mechaniken.py"))
    W = M.W
    K = M.K_MECH[land]
    t = M.konfiguriere(land, K)
    W.WIND_PHASE = phase
    s = M.Netz()
    s.rng = Mulberry(1234)
    if t["vorsprung"]: s.region = 2; s.geld = 1000.0
    log = []; money = []; ende = None
    while s.t < 6 * 3600:
        kurbeln = s.erz[0] < 1
        S, D, mangel = s.schritt(True, kurbeln, 1.0)
        a = snap(s)
        if s.t % 15 == 0: s.entscheide()
        diff(s.t, a, snap(s), log)
        if s.t % 60 == 0: money.append([s.t, s.geld])
        if s.ver[8] == 4:
            s.voll = s.voll + 1 if not mangel else 0
            if s.voll >= W.TAG: ende = s.t; break
        s.t += 1
    return dict(land=land, mode="aktiv", phase=phase, techs=t, K=K, end=ende, buys=log, money=money)


if __name__ == "__main__":
    jobs = []
    for k in (0, 3, 6, 9):
        jobs.append(("land1-aktiv-%d" % k, lambda k=k: land1("aktiv", k / 12)))
    jobs.append(("land1-aktiv-ohnegas-0", lambda: land1("aktiv", 0.0, True)))
    jobs.append(("land1-gemischt-0", lambda: land1("gemischt", 0.0)))
    jobs.append(("land1-idle-0", lambda: land1("idle", 0.0)))
    for land in (2, 3, 4, 5):
        jobs.append(("land%d-aktiv-0" % land, lambda land=land: landN(land, 0.0)))
    only = sys.argv[1:]
    for name, fn in jobs:
        if only and name not in only: continue
        r = fn()
        with open(os.path.join(OUT, name + ".json"), "w") as f: json.dump(r, f)
        e = r["end"]
        print("%-24s end %s, %d buys" % (name, "%d:%02d:%02d" % (e // 3600, e % 3600 // 60, e % 60) if e else "none", len(r["buys"])))
        sys.stdout.flush()
