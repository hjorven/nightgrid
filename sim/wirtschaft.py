"""Lichtnetz - Zeitsimulation der Wirtschaft von Land 1 (Talland), Fassung 3.

Stufe 1 (Gameplay-Planung). Kein Spielcode, nur Balancing-Pruefung.
Fassung 2 und 3 arbeiten die unabhaengigen Pruefungen ein (sim/pruefung/, sim/pruefung2/): Wind als Mittelwert,
Ertrag bei Mangel quadratisch, Reservebonus, Export, Abendpreis, Gas mit Brennstoff,
Speicherstufen, Kurbel ohne Leitungsverlust, Kugelblitz 25 s, Offline-Automatik,
Hauptstadt in 4 Bezirken. Fassung 1 liegt als wirtschaft_v1.py daneben.

Aufruf:
    python3 wirtschaft.py aktiv|gemischt|idle [--nw N] [--ing N] [--ohne-gas] [--blick S] [--spanne] [--lang]
"""
import math, sys

# ---------------- Regeln ----------------
BEDARF = [20, 150, 1.5e3, 20e3, 300e3, 4e6, 60e6, 1e9, 3.75e9]
VNAME  = ["Gluehbirne", "Haus", "Hof", "Dorf", "Fabrik", "Kleinstadt", "Bahnstrecke", "Grossstadt", "Hauptstadt-Bezirk"]
VMAX   = [8, 24, 16, 12, 12, 8, 6, 4, 4]
VFAKT  = [1.25, 1.18, 1.18, 1.18, 1.18, 1.20, 1.20, 1.22, 1.15]
AUSBAU_MAX = [3, 3, 3, 3, 3, 3, 3, 1, 0]      # Grossstadt nur 1 Stufe (Einzelpreise bleiben unter 1 Bio)
AUSBAU_K = 8.0                                # Kosten = 8 x Preis naechstes Exemplar x 3^Stufe
ENAME  = ["Windrad", "Wassermuehle", "Dampfmaschine", "Wasserkraftwerk", "Gaskraftwerk", "Solarfeld", "Windpark", "Gezeitenwerk"]
EART   = ["wind", "konst", "konst", "konst", "gas", "sonne", "wind", "konst"]
EFAKT  = [1.12, 1.13, 1.13, 1.14, 1.14, 1.14, 1.15, 1.15]
SKAL   = [1, 1, 1, 1.5, 0.6, 1.3, 1.8, 1.7, 2.2]
RNAME  = ["Huette", "Weiler", "Talhoefe", "Flussdoerfer", "Industrieebene", "Kleinstaedte", "Bahnland", "Grossstaedte", "Hauptstadt"]
LEIT   = [(0.30, 0, 0), (0.22, 800, 1), (0.15, 2e5, 3), (0.08, 3e7, 4), (0.04, 2e10, 7)]  # Verlust, Kosten, ab Region
# Speicher: Name, Kapazitaet J, Grundkosten, Faktor, ab Region
SPEICHER = [("Akkuhalle", 20e9, 1.5e8, 1.12, 5), ("Pumpspeicher", 300e9, 1.2e9, 1.12, 6), ("Wasserstoffspeicher", 4.5e12, 1.2e10, 1.12, 7)]
WIRKUNGSGRAD = 0.85
MEILENSTEINE = [10, 25, 50, 100, 150, 200]
TAG = 360.0                 # Sekunden pro Spieltag ab Kleinstaedte
SOLAR_SPITZE = 3.0          # Solar: Spitze = 3 x Regelwert, Mittel ueber den Tag 0,382 x Spitze = 1,15 x Regelwert
KURBEL_W_PRO_SCHWUNG = 3.0  # Kurbel: Schwung +1 pro Tipp, -25 %/s, ohne Leitungsverlust (haengt direkt an der Birne)
EXPORT = 0.20               # Ueberschuss wird zu 20 % des Preises ins Nachbarland verkauft (ab Industrieebene)
RESERVE_BONUS = (0.05, 0.25, 0.10)  # Reserve 5 bis 25 % -> +10 % Ertrag
GAS_BRENNSTOFF = 0.5        # Gas kostet 50 % des Erloeses seines Stroms
GAS_KOSTEN = 2.0            # Gaskraftwerk-Grundkosten x2
LEIT_MIN = 300              # Leitungsstufe, sobald sie hoechstens 5 min Ertrag kostet
PREIS_ABEND, PREIS_NACHT = 2.0, 1.3
OFFLINE_VOR, OFFLINE_NACH = 0.6, 1.0
OFFLINE_DECKEL_VOR, OFFLINE_DECKEL_NACH = 8 * 3600, 24 * 3600
BAUTRUPP_AB, LEITSTELLE_AB = 3, 7   # Region-Index
KUGELBLITZ = (240, 25)              # alle 240 s, 25 s Ertrag, nur aktiv

def q(k): return 0.025 * 1.25 ** k

def baue(nw=0, ing=0):
    """nw = Stufen Netzwissen (Ertrag x1,15^nw), ing = Stufen Ingenieursschule (Erzeugerkosten x0,9^ing)."""
    global VER, ERZ, REGION, PRESTIGE, ING
    PRESTIGE = nw; ING = ing
    VER = [dict(name=VNAME[k], D=BEDARF[k], p=BEDARF[k] * q(k), c=BEDARF[k] * q(k) * 10 * 1.45 ** k * SKAL[k],
                f=VFAKT[k], n=VMAX[k], r=k) for k in range(9)]
    # Hauptstadt-Bezirke: Kosten so, dass alle 4 zusammen etwa der alten Hauptstadt entsprechen
    VER[8]["c"] = 15e9 * q(8) * 10 * 1.45 ** 8 * SKAL[8] / ((1.15 ** 4 - 1) / 0.15)
    ERZ = []
    for k in range(8):
        regel = 1.6 * BEDARF[k]
        ERZ.append(dict(name=ENAME[k], W=regel * (SOLAR_SPITZE if EART[k] == "sonne" else 1),
                        c=regel * 0.75 * q(k) * 22 * 1.45 ** k * SKAL[k], f=EFAKT[k], r=k, art=EART[k]))
    ERZ[0]["c"] = 8.0   # Ausnahme: Windrad-Grundkosten 8 (statt 13,2), erstes Windrad nach etwa 20 s
    ERZ[4]["c"] *= GAS_KOSTEN   # Ausnahme: Gaskraftwerk teurer, damit Speicher eine echte Wahl sind
    ERZ[7]["c"] = 40e9          # Ausnahme: Gezeitenwerk 40 Mrd (verhindert Wand vor den Grossstaedten)
    REGION = [0.0]
    deckel = 0.0
    for k in range(1, 9):
        deckel += VMAX[k - 1] * VER[k - 1]["p"]
        REGION.append(deckel * 60 * 1.3 ** k * SKAL[k])
OHNE_GAS = False
WIND_PHASE = 0.0
baue()

def fmt(t): return "%3d h %02d min" % (t // 3600, t % 3600 // 60)

def zahl(x):
    for g, n in ((1e12, "Bio"), (1e9, "Mrd"), (1e6, "Mio"), (1e3, "Tsd")):
        if x >= g: return "%.3g %s" % (x / g, n)
    return "%.3g" % x

class Netz:
    def __init__(s):
        s.t = 0; s.geld = 0.0; s.region = 0; s.leit = 0
        s.erz = [0] * 8; s.ver = [0] * 9; s.ver[0] = 1; s.aus = [0] * 9; s.sp = [0] * 3; s.ladung = 0.0
        s.schwung = 0.0; s.log = []; s.mangel_fenster = []; s.voll = 0; s.ertrag_s = 0.0
        s.gas_kosten = 0.0; s.max_pause = 0; s.letzter_kauf = 0; s.tag_start = 0; s.max_preis = 0.0; s.gas_am_ende = False
        s.ausgaben = {"erz": 0, "ver": 0, "speicher": 0, "region": 0, "leit": 0, "aus": 0}

    def umwelt(s):
        tn = s.region >= 5
        wind = 1.0 + 0.45 * math.sin(2 * math.pi * (s.t / 1700.0 + WIND_PHASE))   # Mittel 1,0 = Tabellenwert
        if not tn: return wind, 0.0, 1.0, 1.0, "nacht"
        ph = ((s.t - s.tag_start) % TAG) / TAG   # 0 = Sonnenaufgang, Uhr startet beim Kauf der Kleinstaedte
        sonne = math.sin(math.pi * ph / 0.6) if ph < 0.6 else 0.0
        if 0.6 <= ph < 0.72: return wind, sonne, 1.35, PREIS_ABEND, "abend"
        if ph < 0.6: return wind, sonne, 0.9, 1.0, "tag"
        return wind, 0.0, 0.75, PREIS_NACHT, "nacht"

    def mult(s, n): return 2 ** sum(1 for m in MEILENSTEINE if n >= m)
    def verlust(s): return LEIT[s.leit][0]
    def leistung(s, i, wind, sonne):
        e = ERZ[i]; n = s.erz[i]
        f = {"wind": wind, "konst": 1.0, "gas": 1.0, "sonne": sonne}[e["art"]]
        return n * e["W"] * s.mult(n) * f
    def bedarf(s):
        D = sum(s.ver[j] * VER[j]["D"] * 2 ** s.aus[j] for j in range(9))
        P = sum(s.ver[j] * VER[j]["p"] * 2.5 ** s.aus[j] for j in range(9))
        return D, P * (1.15 ** PRESTIGE)   # Netzwissen multiplikativ

    def schritt(s, aktiv, kurbeln, offline_faktor):
        wind, sonne, dfak, pfak, zeit = s.umwelt()
        D0, P = s.bedarf(); D = D0 * dfak
        fest = sum(s.leistung(i, wind, sonne) for i in range(8) if ERZ[i]["art"] != "gas")
        gas_max = s.leistung(4, wind, sonne) * (1 - s.verlust())   # auch Gas hat Leitungsverlust
        S = fest * (1 - s.verlust())
        s.schwung = s.schwung * 0.75 + (3 if kurbeln else 0)       # Gleichgewicht 12 -> 36 W
        S += s.schwung * KURBEL_W_PRO_SCHWUNG
        cap = sum(s.sp[i] * SPEICHER[i][1] for i in range(3))
        grenze = cap if (aktiv or s.region >= LEITSTELLE_AB) else cap * 0.5
        S_ohne_speicher = S
        geladen = 0.0
        if S > D:
            if s.ladung < grenze:   # laedt hoechstens bis zur Grenze, vorhandene Ladung bleibt
                geladen = min(S - D, (grenze - s.ladung) / WIRKUNGSGRAD)
                s.ladung += geladen * WIRKUNGSGRAD
        else:
            ent = min(D - S, s.ladung); s.ladung -= ent; S += ent
        gas = 0.0
        S_moeglich = S + gas_max
        qavg = P / max(D0, 1)
        def ertrag(S_):
            f = min(1.0, S_ / D) if D > 0 else 0
            e = P * f * f * pfak
            r = (S_ - D) / D if D > 0 else 0
            if RESERVE_BONUS[0] <= r <= RESERVE_BONUS[1]: e *= 1 + RESERVE_BONUS[2]
            if s.region >= 4 and S_ - geladen > D: e += (S_ - geladen - D) * qavg * EXPORT   # Export ohne Tageszeitzuschlag
            return e
        e = ertrag(S)
        if S < D * 1.05 and gas_max > 0:
            gas = min(gas_max, D * 1.05 - S)
            e_gas = ertrag(S + gas)
            # Brennstoff = 50 % des Mehrertrags, den das Gas bringt -> Gas lohnt sich immer ein wenig
            brenn = (e_gas - e) * GAS_BRENNSTOFF
            e = e_gas - brenn; S += gas; s.gas_kosten += brenn
        if s.erz[4] and gas > 0 and s.ver[8] == 4: s.gas_am_ende = True
        s.ertrag_s = e * offline_faktor          # ohne Kugelblitz, fuer Entscheidungen
        if aktiv and s.t % KUGELBLITZ[0] == 7 and s.t > 0: e += KUGELBLITZ[1] * e
        e *= offline_faktor
        s.geld += e
        mangel = S < D * 0.999
        # Fenster: Reserve mit voller Gasleistung; x[4] = Gas lief, x[5] = Gasenergie
        s.mangel_fenster.append([mangel, zeit, S_moeglich - D, D, gas > 0, gas])
        if len(s.mangel_fenster) > (TAG if s.region >= 5 else 20): s.mangel_fenster.pop(0)
        return S, D, mangel

    def k_erz(s, i): return ERZ[i]["c"] * ERZ[i]["f"] ** s.erz[i] * (0.9 ** ING)
    def k_ver(s, j): return VER[j]["c"] * VER[j]["f"] ** s.ver[j]
    def k_aus(s, j): return AUSBAU_K * VER[j]["c"] * VER[j]["f"] ** s.ver[j] * 3 ** s.aus[j]
    def k_sp(s, i): return SPEICHER[i][2] * SPEICHER[i][3] ** s.sp[i]

    def kaufe(s, art, preis, text=None):
        s.geld -= preis; s.ausgaben[art] += preis; s.letzter_kauf = s.t
        s.max_preis = max(s.max_preis, preis)
        if text: s.log.append((s.t, text))

    def verschiebe(s, dS=0.0, dD=0.0):
        """Fenster nach einem Kauf fortschreiben statt loeschen (Pruefung 2, B1)."""
        for x in s.mangel_fenster:
            x[2] += dS - dD; x[3] += dD; x[0] = x[2] < 0

    def entscheide(s, nur_automatik=False, max_kaeufe=200):
        """Spieler, der dem Balken folgt. nur_automatik: Bautrupp (nur Verbraucher, Reserve danach >= 5 %),
        ab Netzleitstelle auch Erzeuger und Speicher."""
        leitstelle = s.region >= LEITSTELLE_AB
        for _ in range(max_kaeufe):
            if not nur_automatik and s.region < 8 and s.geld >= REGION[s.region + 1]:
                s.kaufe("region", REGION[s.region + 1], "Region %s (Ertrag %s/s)" % (RNAME[s.region + 1], zahl(s.ertrag_s)))
                s.region += 1
                if s.region == 5: s.tag_start = s.t   # Sonnenaufgang beim Kauf der Kleinstaedte
                s.mangel_fenster = []; continue
            if (not nur_automatik and s.leit + 1 < len(LEIT) and LEIT[s.leit + 1][2] <= s.region
                    and LEIT[s.leit + 1][1] <= min(s.geld, s.ertrag_s * LEIT_MIN)):
                alt = s.verlust(); s.leit += 1; s.kaufe("leit", LEIT[s.leit][1], "Leitung Stufe %d" % s.leit)
                continue
            fenster = s.mangel_fenster
            if not fenster: break   # erst beobachten
            mangel = [x for x in fenster if x[0]]
            gas_lief = [x for x in fenster if x[4]]
            knapp = [x for x in fenster if x[2] < 0.10 * x[3]]
            erzeuger_erlaubt = (not nur_automatik) or leitstelle
            if (mangel or knapp) and erzeuger_erlaubt:
                abends = [x for x in (mangel or gas_lief or knapp) if x[1] != "tag"]
                nur_nachts = s.region >= 5 and abends and all(x[1] != "tag" for x in (mangel or knapp))
                ueberschuss_tag = any(x[1] == "tag" and x[2] > 0.05 * x[3] for x in fenster)
                cap = sum(s.sp[i] * SPEICHER[i][1] for i in range(3))
                defizit_J = -sum(x[2] - 0.1 * x[3] for x in fenster if x[2] < 0.1 * x[3] and x[1] != "tag")
                gas_J = sum(x[5] for x in fenster if x[1] != "tag")
                speicher_sinnvoll = s.region >= 5 and ueberschuss_tag and (
                    (nur_nachts and cap < defizit_J * 1.3) or (gas_J > 0 and cap < gas_J * 1.3))
                if speicher_sinnvoll:
                    opts = [(s.k_sp(i) / SPEICHER[i][1], i) for i in range(3) if SPEICHER[i][4] <= s.region]
                    if opts:
                        _, i = min(opts)
                        if s.geld >= s.k_sp(i):
                            s.kaufe("speicher", s.k_sp(i)); s.sp[i] += 1
                            rest = SPEICHER[i][1] * WIRKUNGSGRAD
                            for x in s.mangel_fenster:
                                if x[1] == "tag": x[2] -= SPEICHER[i][1] / 216.0
                                elif x[5] > 0 and rest > 0:
                                    d = min(x[5], rest); x[5] -= d; rest -= d
                            continue
                        break
                opts = []
                for i, e in enumerate(ERZ):
                    if e["r"] > s.region: continue
                    if nur_nachts and e["art"] == "sonne": continue
                    if OHNE_GAS and e["art"] == "gas": continue
                    mw = e["W"] * (0.382 if e["art"] == "sonne" else 1)
                    aufschlag = 1.6 if e["art"] == "gas" else 1.0   # Spieler rechnet Brennstoff ein
                    opts.append((s.k_erz(i) / mw * aufschlag, i))
                _, i = min(opts)
                if s.geld >= s.k_erz(i):
                    e = ERZ[i]; vor = s.erz[i]
                    s.kaufe("erz", s.k_erz(i)); s.erz[i] += 1
                    mw = e["W"] * (0.382 if e["art"] == "sonne" else 1)
                    dS = (s.erz[i] * s.mult(s.erz[i]) - vor * s.mult(vor)) * mw * (1 - s.verlust())
                    s.verschiebe(dS=dS)
                    continue
                break
            opts = []
            for j, v in enumerate(VER):
                if j == 0 and s.ver[0] >= 1 and s.erz[0] == 0: continue   # zweite Birne erst nach dem ersten Windrad
                if v["r"] <= s.region and s.ver[j] < v["n"]: opts.append((s.k_ver(j), "ver", j))
                if s.ver[j] == v["n"] and s.aus[j] < AUSBAU_MAX[j] and not nur_automatik: opts.append((s.k_aus(j), "aus", j))
            if not opts: break
            preis, art, j = min(opts)
            if s.geld < preis: break
            dD = VER[j]["D"] * 2 ** s.aus[j] if art == "ver" else s.ver[j] * VER[j]["D"] * 2 ** s.aus[j]
            if nur_automatik and any(x[2] - dD < 0.05 * (x[3] + dD) for x in s.mangel_fenster): break  # Bautrupp-Regel
            s.kaufe(art, preis)
            if art == "ver":
                s.ver[j] += 1
                if s.ver[j] == VER[j]["n"]: s.log.append((s.t, "  alle %s angeschlossen" % VER[j]["name"]))
            else:
                s.aus[j] += 1; s.log.append((s.t, "  Ausbau %s Stufe %d" % (VER[j]["name"], s.aus[j])))
            s.verschiebe(dD=dD)
            if nur_automatik: s.log.append((s.t, "  (Automatik offline)"))

def simuliere(modus, nw=0, ing=0, wind_phase=0.0, blick=15, idle_iv=28800):
    global WIND_PHASE
    WIND_PHASE = wind_phase
    baue(nw, ing)
    s = Netz()
    abwesend_seit = None
    while s.t < 30 * 86400:
        if modus == "aktiv": aktiv = True
        elif modus == "gemischt": aktiv = (s.t % 10800) < 1200
        else: aktiv = s.t < 600 or (s.t % idle_iv) < 120
        kurbeln = aktiv and s.erz[0] < 1
        if aktiv:
            abwesend_seit = None; faktor = 1.0
        else:
            if abwesend_seit is None: abwesend_seit = s.t
            deckel = OFFLINE_DECKEL_NACH if s.region >= LEITSTELLE_AB else OFFLINE_DECKEL_VOR
            faktor = 0.0 if s.t - abwesend_seit > deckel else (OFFLINE_NACH if s.region >= LEITSTELLE_AB else OFFLINE_VOR)
        S, D, mangel = s.schritt(aktiv, kurbeln, faktor)
        if aktiv and s.t % blick == 0: s.entscheide()
        elif not aktiv and s.region >= BAUTRUPP_AB and s.t % 600 == 0:
            s.entscheide(nur_automatik=True, max_kaeufe=1)
        if aktiv: s.max_pause = max(s.max_pause, s.t - s.letzter_kauf)
        if s.ver[8] == 4:
            s.voll = s.voll + 1 if not mangel else 0
            if s.voll >= TAG:
                s.log.append((s.t, "Ein ganzer Spieltag ohne Flackern -> Land 1 komplett")); return s, s.t
        s.t += 1
    return s, None

if __name__ == "__main__":
    import argparse
    ap = argparse.ArgumentParser()
    ap.add_argument("modus", nargs="?", default="aktiv", choices=["aktiv", "gemischt", "idle"])
    ap.add_argument("--nw", type=int, default=0, help="Stufen Netzwissen")
    ap.add_argument("--ing", type=int, default=0, help="Stufen Ingenieursschule")
    ap.add_argument("--ohne-gas", action="store_true", help="nie ein Gaskraftwerk bauen (Stern a)")
    ap.add_argument("--blick", type=int, default=15, help="Sekunden zwischen zwei Blicken des Spielers")
    ap.add_argument("--wind", type=float, default=0.0, help="Windphase 0..1")
    ap.add_argument("--spanne", action="store_true", help="12 Windphasen rechnen und Spanne ausgeben")
    ap.add_argument("--lang", action="store_true", help="alle Kaeufe im Protokoll")
    a = ap.parse_args()
    OHNE_GAS = a.ohne_gas
    if a.spanne:
        erg = []
        for k in range(12):
            s, ende = simuliere(a.modus, a.nw, a.ing, k / 12, a.blick)
            erg.append((ende or 1e9, s.max_pause))
            print("Windphase %2d/12: Ende %s, laengste Pause %d s" % (k, fmt(ende) if ende else "nie", s.max_pause))
        e = sorted(x[0] for x in erg); p = sorted(x[1] for x in erg)
        print("Spanne Ende: %s bis %s, Median %s | Pause %d bis %d s, ueber 10 min: %d von 12"
              % (fmt(e[0]), fmt(e[-1]), fmt((e[5] + e[6]) / 2), p[0], p[-1], sum(1 for x in p if x > 600)))
    else:
        s, ende = simuliere(a.modus, a.nw, a.ing, a.wind, a.blick)
        print("Modus:", a.modus, "| Netzwissen", a.nw, "| Ingenieursschule", a.ing, "| ohne Gas" if a.ohne_gas else "")
        for t, txt in s.log:
            if a.lang or not txt.startswith("  "): print(fmt(t), " ", txt)
        print("Ende:", fmt(ende) if ende else "nicht erreicht")
        print("Erzeuger", s.erz, "| Verbraucher", s.ver, "| Ausbau", s.aus, "| Speicher", s.sp)
        print("Laengste Pause ohne Kauf (aktiv): %d s" % s.max_pause, "| Gas-Brennstoff gesamt", zahl(s.gas_kosten),
              "| teuerster Einzelkauf", zahl(s.max_preis))
        print("Ausgaben", {k: zahl(v) for k, v in s.ausgaben.items()})
