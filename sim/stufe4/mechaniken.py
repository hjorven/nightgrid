"""Nightgrid Stufe 4 - Mechaniken der Laender 2 bis 5 mit Zahlen, simuliert.

Baut auf ../stufe3/laender.py (Wetter, Patente, Vorsprung, Kostenfaktor K) und ../wirtschaft.py (Regeln, Spieler
"folgt dem Balken") auf und fuegt je Land die neue Mechanik hinzu (Zahlen: 04-design-pruefung.md Abschnitt 3):

  2 Coastland : Gezeitenbecken statt Wasserkraftwerk (ab Flussdoerfer, Leistung 1 +/- 0,6 im 12-min-Takt, Preis x0,8),
                Sturmfluten (nur anwesend, alle 240-360 s ab Flussdoerfer, eine Kuestenregion halber Ertrag bis 5 Kurbeltipps,
                hoechstens 45 s; das Skript rechnet 12 s Reaktionszeit), Deich je Kuestenregion (1,0 x Umspannwerk) schuetzt dauerhaft.
  3 Dunes     : Hitze: Leitungsverlust x (1 + 0,8 x Sonnenstand), Tagesbedarf 100 % statt 90 % (Kuehlung der Haeuser),
                Leitungskuehlung (0,5 x Umspannwerk Kleinstaedte) halbiert den Hitzeaufschlag; Akkuhalle x0,6.
  4 Highlands : Pumpspeicher schon ab Kleinstaedte, Preis x0,5, Kapazitaet x2.
                Paesse vor Flussdoerfer, Kleinstaedte, Grossstaedte: +8 Prozentpunkte Verlust auf den Bedarf der Region
                direkt hinter dem Pass, bis die Passleitung (0,5 x Umspannwerk der Region) gekauft ist.
  5 Isles     : Inseln beginnen mit Flussdoerfer, Kleinstaedte, Grossstaedte (Hauptstadt liegt auf der Grossstadt-Insel). Jede braucht ein Seekabel
                (0,35 x Umspannwerk, das Skript kauft es mit der Region, also obere Schranke) und hat danach
                +4 Prozentpunkte Kabelverlust auf ihren Bedarf.

Aufruf:
    python3 mechaniken.py                # K je Land mit Mechanik suchen, 12 Windlagen pruefen (einige Minuten)
    python3 mechaniken.py --nur-check    # nur eingetragene K pruefen
    python3 mechaniken.py --ohne-mech    # Vergleich: K aus Stufe 3 ohne Mechanik (wie laender.py)
    PATENTE=25 python3 mechaniken.py --nur-check
"""
import importlib.util, math, os, random, sys

HIER = os.path.dirname(os.path.abspath(__file__))
spec = importlib.util.spec_from_file_location("laender", os.path.join(HIER, "..", "stufe3", "laender.py"))
LA = importlib.util.module_from_spec(spec); spec.loader.exec_module(LA)
W = LA.W

OHNE_MECH = "--ohne-mech" in sys.argv
# eingetragene K mit Mechanik (Ergebnis der Suche, gerundet auf 0,05)
K_MECH = {1: 1.0, 2: 1.05, 3: 1.25, 4: 1.3, 5: 1.5}

MECH = {
    2: dict(kueste={3, 4, 5, 7}, sturm=(240, 360), sturm_dauer=12, deich=1.0, gezeit_amp=0.6, gezeit_T=720.0, gezeit_preis=0.8),
    3: dict(hitze=0.8, kuehlung=0.5, tag_bedarf=1.0, akku_preis=0.6),
    4: dict(pump_ab=5, pump_preis=0.5, pump_cap=2.0, paesse={3, 5, 7}, pass_verlust=0.08, pass_preis=0.5),
    5: dict(inseln={3, 5, 7}, inseln_verlust={3, 5, 7, 8}, kabel=0.35, kabel_verlust=0.04),
}
KAUF_REGEL = 300   # Mechanik-Kaeufe (Deich, Kuehlung, Passleitung), sobald sie hoechstens 5 min Ertrag kosten

class Netz(W.Netz):
    land = 1; M = {}; umw = None
    def __init__(s):
        super().__init__()
        s.sturm_bis = {}; s.naechster_sturm = None; s.deich = set(); s.kuehl = False; s.pass_ = set()
        s.sonne_jetzt = 0.0; s.mech_kosten = 0.0; s.sturm_n = 0; s.rng = random.Random(1234)
    def umwelt(s):
        wind, sonne, dfak, pfak, zeit = s.umw(s)
        s.sonne_jetzt = sonne
        if "tag_bedarf" in s.M and zeit == "tag": dfak = s.M["tag_bedarf"]
        return wind, sonne, dfak, pfak, zeit
    def leistung(s, i, wind, sonne):
        e = W.ERZ[i]; n = s.erz[i]
        if e["art"] == "gezeit":
            f = 1 + s.M["gezeit_amp"] * math.sin(2 * math.pi * s.t / s.M["gezeit_T"])
        else:
            f = {"wind": wind, "konst": 1.0, "gas": 1.0, "sonne": sonne}[e["art"]]
        return n * e["W"] * s.mult(n) * f
    def anteil(s, stufen):
        D = sum(s.ver[j] * W.VER[j]["D"] * 2 ** s.aus[j] for j in range(9))
        d = sum(s.ver[j] * W.VER[j]["D"] * 2 ** s.aus[j] for j in stufen)
        return d / D if D > 0 else 0.0
    def verlust(s):
        v = W.LEIT[s.leit][0]
        if "hitze" in s.M:
            v *= 1 + s.M["hitze"] * (s.M["kuehlung"] if s.kuehl else 1.0) * s.sonne_jetzt
        if "paesse" in s.M:
            offen = [k for k in s.M["paesse"] if k not in s.pass_]
            if offen: v += s.M["pass_verlust"] * s.anteil(offen)
        if "inseln" in s.M:
            v += s.M["kabel_verlust"] * s.anteil(s.M["inseln_verlust"])   # Hauptstadt liegt auf der Grossstadt-Insel
        return min(v, 0.9)
    def bedarf(s):
        D, P = super().bedarf()
        if s.sturm_bis:
            for j, bis in list(s.sturm_bis.items()):
                if s.t >= bis: del s.sturm_bis[j]; continue
                P -= 0.5 * s.ver[j] * W.VER[j]["p"] * 2.5 ** s.aus[j] * 1.15 ** W.PRESTIGE
        return D, P
    def schritt(s, aktiv, kurbeln, faktor):
        if "kueste" in s.M and aktiv and s.region >= 3:
            if s.naechster_sturm is None: s.naechster_sturm = s.t + s.rng.randint(*s.M["sturm"])
            if s.t >= s.naechster_sturm:
                s.naechster_sturm = s.t + s.rng.randint(*s.M["sturm"])
                ziele = [j for j in s.M["kueste"] if j <= s.region and s.ver[j] > 0 and j not in s.deich]
                if ziele:
                    s.sturm_bis[s.rng.choice(ziele)] = s.t + s.M["sturm_dauer"]; s.sturm_n += 1
        return super().schritt(aktiv, kurbeln, faktor)
    def mech_kauf(s, preis, text):
        s.geld -= preis; s.mech_kosten += preis; s.letzter_kauf = s.t; s.max_preis = max(s.max_preis, preis)
        s.log.append((s.t, text))
    def entscheide(s, nur_automatik=False, max_kaeufe=200):
        if not nur_automatik:
            grenze = s.ertrag_s * KAUF_REGEL
            if "kueste" in s.M:
                for j in sorted(s.M["kueste"]):
                    p = s.M["deich"] * W.REGION[j]
                    if j <= s.region and j not in s.deich and s.ver[j] > 0 and p <= min(s.geld, grenze):
                        s.deich.add(j); s.mech_kauf(p, "Deich %s" % W.RNAME[j])
            if "kuehlung" in s.M and s.region >= 5 and not s.kuehl:
                p = s.M["kuehlung"] * W.REGION[5]
                if p <= min(s.geld, grenze): s.kuehl = True; s.mech_kauf(p, "Leitungskuehlung")
            if "paesse" in s.M:
                for j in sorted(s.M["paesse"]):
                    p = s.M["pass_preis"] * W.REGION[j]
                    if j <= s.region and j not in s.pass_ and s.ver[j] > 0 and p <= min(s.geld, grenze):
                        s.pass_.add(j); s.mech_kauf(p, "Passleitung %s" % W.RNAME[j])
        super().entscheide(nur_automatik, max_kaeufe)

def konfiguriere(land, K):
    Ld = LA.LAENDER[land]; t = LA.techs(land)
    LA.konfiguriere(Ld, K, t)
    M = {} if OHNE_MECH else MECH.get(land, {})
    if "gezeit_amp" in M:
        W.ERZ[3]["art"] = "gezeit"; W.ERZ[3]["name"] = "Gezeitenbecken"; W.ERZ[3]["c"] *= M["gezeit_preis"]
    if "akku_preis" in M:
        n, cap, c, f, r = W.SPEICHER[0]; W.SPEICHER[0] = (n, cap, c * M["akku_preis"], f, r)
    if "pump_ab" in M:
        n, cap, c, f, r = W.SPEICHER[1]; W.SPEICHER[1] = (n, cap * M["pump_cap"], c * M["pump_preis"], f, M["pump_ab"])
    if "inseln" in M:
        for j in M["inseln"]: W.REGION[j] *= 1 + M["kabel"]
    Netz.land = land; Netz.M = M; Netz.umw = staticmethod(LA.umwelt_fuer(Ld))
    return t

def lauf(land, K, phase):
    t = konfiguriere(land, K)
    W.WIND_PHASE = phase
    s = Netz()
    if t["vorsprung"]: s.region = 2; s.geld = 1000.0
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

fmt = LA.fmt
ZIEL_FAKTOR = 0.95   # nur noch Ausgleich der schwaecheren Patentwirkung, Mechanik ist jetzt mitgerechnet

if __name__ == "__main__":
    nur_check = "--nur-check" in sys.argv
    vier = [0, 0.25, 0.5, 0.75]; zwoelf = [k / 12 for k in range(12)]
    for land in range(1, 6):
        Ld = LA.LAENDER[land]
        if land == 1: K = 1.0
        elif OHNE_MECH: K = Ld["K"]
        elif nur_check: K = K_MECH[land]
        else:
            ziel = Ld["ziel"] * 60 * ZIEL_FAKTOR; lo, hi = 0.5, 4.0
            for _ in range(30):
                mid = math.sqrt(lo * hi)
                if median(land, mid, vier) < ziel: lo = mid
                else: hi = mid
                if hi / lo < 1.02: break
            K = math.sqrt(lo * hi)
        erg = [lauf(land, K, p) for p in zwoelf]
        ende = sorted(x[0] or 9e9 for x in erg); pause = sorted(x[1] for x in erg)
        s = erg[0][2]
        extra = ""
        if s.M:
            extra = "| Mechanik-Kaeufe %s, Sturmfluten %d | Log: %s" % (W.zahl(s.mech_kosten), s.sturm_n,
                    ", ".join("%s @%d min" % (txt, tt // 60) for tt, txt in s.log if txt.split()[0] in ("Deich", "Leitungskuehlung", "Passleitung")))
        print("Land %d %-10s K=%.3f %s" % (land, Ld["name"], K, "(ohne Mechanik)" if OHNE_MECH else ""))
        print("   Ende %s bis %s, Median %s (Spielziel %d min) | Pause %d bis %d s | teuerster Kauf %s | Erzeuger %s Speicher %s %s"
              % (fmt(ende[0]), fmt(ende[-1]), fmt((ende[5] + ende[6]) / 2), Ld["ziel"], pause[0], pause[-1],
                 W.zahl(max(x[2].max_preis for x in erg)), s.erz, s.sp, extra))
        sys.stdout.flush()
