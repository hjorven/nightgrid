"""Nightgrid Stufe 3 - Skalierung der Laender 2 bis 5 (nur Wetter, Patente, Vorsprung, Kostenfaktor).

Nutzt die Regeln und das Spielermodell aus ../wirtschaft.py unveraendert und setzt pro Land:
  - Wetter: Wind-, Sonnen- und Wasser-Faktor auf die Erzeugerleistung, Windschwankung, Tageslaenge
  - Patente nach festem Einkaufsplan (Netzwissen, Ingenieursschule, Vorsprung, Kupferwissen, Bessere Akkus, Fruehe Leitstelle)
  - einen Kostenfaktor K auf ALLE Preise (Verbraucher, Erzeuger, Ausbau, Umspannwerke, Leitungen, Speicher)
Die neue Mechanik jedes Landes (Sturmflut, Hitze, Paesse, Seekabel) ist NICHT simuliert.

Aufruf:
    python3 laender.py              # K je Land suchen und mit 12 Windlagen pruefen
    python3 laender.py --nur-check  # nur die eingetragenen K pruefen
"""
import importlib.util, math, os, sys

HIER = os.path.dirname(os.path.abspath(__file__))
spec = importlib.util.spec_from_file_location("wirtschaft", os.path.join(HIER, "..", "wirtschaft.py"))
W = importlib.util.module_from_spec(spec); spec.loader.exec_module(W)

ORIG_LEIT = list(W.LEIT); ORIG_SP = list(W.SPEICHER)
WASSER = {1, 3}  # Wassermuehle, Wasserkraftwerk

# Land: Wind, Sonne, Wasser, Windschwankung, Tagesanteil, Zielzeit (min), eingetragenes K
LAENDER = {
    1: dict(name="Vale",      wind=1.0, sonne=1.0, wasser=1.0, amp=0.45, tag=0.60, ziel=150, K=1.0),
    2: dict(name="Coastland", wind=2.0, sonne=0.7, wasser=1.0, amp=0.45, tag=0.60, ziel=120, K=1.0),
    3: dict(name="Dunes",     wind=1.0, sonne=2.5, wasser=0.3, amp=0.45, tag=0.75, ziel=120, K=1.15),
    4: dict(name="Highlands", wind=1.0, sonne=1.0, wasser=2.0, amp=0.80, tag=0.60, ziel=105, K=1.25),
    5: dict(name="Isles",     wind=1.2, sonne=1.0, wasser=0.8, amp=0.65, tag=0.60, ziel=105, K=1.35),
}
# Patente: 25 je Land + 2 Sterne (10) = 35 je abgeschlossenem Land (Annahme: mittlerer Spieler), Umgebungsvariable PATENTE 25..40
# Hinweis: "Fruehe Leitstelle" wirkt im aktiven Lauf nicht (Leitstelle aendert nur Offline-Regeln), "Schnelle Bautrupps" ebenso.
PATENTE_JE_LAND = min(40, int(os.environ.get("PATENTE", 35)))  # hoechstens 25 + 3 Sterne x 5
PLAN = [("nw", 5), ("nw", 10), ("ing", 8), ("vorsprung", 8), ("nw", 15), ("ing", 8), ("kupfer", 6),
        ("nw", 20), ("ing", 8), ("akkus", 6), ("leitstelle", 10), ("nw", 25), ("bautrupp", 5)]

def techs(land):
    budget = PATENTE_JE_LAND * (land - 1); t = dict(nw=0, ing=0, vorsprung=0, kupfer=0, akkus=0, leitstelle=0, bautrupp=0)
    for name, kosten in PLAN:
        if budget < kosten: break
        budget -= kosten; t[name] += 1
    return t

# Ziel fuer das Skript: Mittel aus beiden Simulationen (Patente wirken in gegensim3 schwaecher, Faktor ~1,05)
# und 10 % Zeitbudget fuer die neue Mechanik.
ZIEL_FAKTOR = 0.95 * 0.90

def konfiguriere(L, K, t):
    W.LEIT[:] = [(max(0.0, v - (0.03 if t["kupfer"] else 0)), c * K, r) for v, c, r in ORIG_LEIT]
    W.SPEICHER[:] = [(n, cap, c * K, f, r) for n, cap, c, f, r in ORIG_SP]
    W.WIRKUNGSGRAD = 0.95 if t["akkus"] else 0.85
    W.LEITSTELLE_AB = 5 if t["leitstelle"] else 7
    W.BAUTRUPP_AB = 1 if t["bautrupp"] else 3
    W.baue(t["nw"], t["ing"])
    for i, e in enumerate(W.ERZ):
        f = L["wind"] if e["art"] == "wind" else L["sonne"] if e["art"] == "sonne" else L["wasser"] if i in WASSER else 1.0
        e["W"] *= f; e["c"] *= K
    for v in W.VER: v["c"] *= K
    W.REGION[:] = [r * K for r in W.REGION]

def umwelt_fuer(L):
    amp, tagant = L["amp"], L["tag"]
    def umwelt(s):
        wind = 1.0 + amp * math.sin(2 * math.pi * (s.t / 1700.0 + W.WIND_PHASE))
        if s.region < 5: return wind, 0.0, 1.0, 1.0, "nacht"
        ph = ((s.t - s.tag_start) % W.TAG) / W.TAG
        sonne = math.sin(math.pi * ph / tagant) if ph < tagant else 0.0
        abend_ende = tagant + 0.12
        if tagant <= ph < abend_ende: return wind, sonne, 1.35, W.PREIS_ABEND, "abend"
        if ph < tagant: return wind, sonne, 0.9, 1.0, "tag"
        return wind, 0.0, 0.75, W.PREIS_NACHT, "nacht"
    return umwelt

ORIG_INIT = W.Netz.__init__

def lauf(land, K, phase):
    L = LAENDER[land]; t = techs(land)
    konfiguriere(L, K, t)
    W.Netz.umwelt = umwelt_fuer(L)
    def init(s):
        ORIG_INIT(s)
        if t["vorsprung"]:
            s.region = 2; s.geld = 1000.0
    W.Netz.__init__ = init
    # simuliere() ruft baue() erneut auf -> eigene Schleife wie simuliere('aktiv')
    W.WIND_PHASE = phase
    s = W.Netz()
    while s.t < 6 * 3600:
        kurbeln = s.erz[0] < 1
        S, D, mangel = s.schritt(True, kurbeln, 1.0)
        if s.t % 15 == 0: s.entscheide()
        s.max_pause = max(s.max_pause, s.t - s.letzter_kauf)
        if s.ver[8] == 4:
            s.voll = s.voll + 1 if not mangel else 0
            if s.voll >= W.TAG: return s.t, s.max_pause, s
        s.t += 1
    return None, s.max_pause, s

def median(land, K, phasen):
    e = sorted((lauf(land, K, p)[0] or 9e9) for p in phasen)
    n = len(e); return (e[(n - 1) // 2] + e[n // 2]) / 2

def fmt(t): return "%d h %02d min" % (t // 3600, t % 3600 // 60) if t < 9e9 else "nie"

if __name__ == "__main__":
    nur_check = "--nur-check" in sys.argv
    vier = [0, 0.25, 0.5, 0.75]; zwoelf = [k / 12 for k in range(12)]
    for land, L in LAENDER.items():
        t = techs(land)
        if land == 1:
            K = 1.0
        elif nur_check and L["K"]:
            K = L["K"]
        else:
            ziel = L["ziel"] * 60 * ZIEL_FAKTOR
            lo, hi = 0.5, 1e6
            for _ in range(40):   # Bisektion in log(K)
                mid = math.sqrt(lo * hi)
                if median(land, mid, vier) < ziel: lo = mid
                else: hi = mid
                if hi / lo < 1.02: break
            K = float("%.3g" % math.sqrt(lo * hi))
        erg = [lauf(land, K, p) for p in zwoelf]
        ende = sorted(x[0] or 9e9 for x in erg); pause = sorted(x[1] for x in erg)
        s = erg[0][2]
        print("Land %d %-10s K=%-10s Technik %s" % (land, L["name"], ("%.3g" % K), {k: v for k, v in t.items() if v}))
        print("   Ende %s bis %s (Skript-Ziel %s, Spielziel %d min) | Pause %d bis %d s, ueber 10 min %d/12 | Erzeuger (Windlage 0) %s | teuerster Kauf (12 Windlagen) %s"
              % (fmt(ende[0]), fmt(ende[-1]), fmt(L["ziel"] * 60 * (ZIEL_FAKTOR if land > 1 else 1)), L["ziel"],
                 pause[0], pause[-1], sum(1 for p in pause if p > 600), s.erz, W.zahl(max(x[2].max_preis for x in erg))))
