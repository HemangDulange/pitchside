"""
Pitchside data pipeline.

Builds public/data/clubs.json, public/data/players.json and
public/data/pl_2025_results.json from the Transfermarkt open dataset
(snapshot to 6 July 2026, squads = end of 2025/26).

Run from the project folder:
    py pipeline\\build_data.py
"""

from __future__ import annotations

import hashlib
import json
import math
import sys
import urllib.request
from datetime import date
from pathlib import Path
from statistics import NormalDist

import numpy as np
import pandas as pd

# --------------------------------------------------------------------------
# Paths and constants
# --------------------------------------------------------------------------
ROOT = Path(__file__).resolve().parent.parent
RAW_DIR = ROOT / "pipeline" / "raw"
OUT_DIR = ROOT / "public" / "data"

BASE_URL = "https://pub-e682421888d945d684bcae8890b0ec20.r2.dev/data"
RAW_FILES = ["players", "clubs", "appearances", "games", "competitions",
             "player_valuations", "transfers"]

LEAGUES = ["GB1", "ES1", "IT1", "L1", "FR1", "NL1", "PO1"]
EURO_CUPS = ["CL", "EL"]
LEAGUE_NAMES = {
    "GB1": "Premier League", "ES1": "LaLiga", "IT1": "Serie A",
    "L1": "Bundesliga", "FR1": "Ligue 1", "NL1": "Eredivisie",
    "PO1": "Liga Portugal", "ENG2": "Championship (promotion pool)",
    "ES2": "LaLiga 2 (promotion pool)", "IT2": "Serie B (promotion pool)",
    "L2": "2. Bundesliga (promotion pool)", "FR2": "Ligue 2 (promotion pool)",
    "NL2": "Eerste Divisie (promotion pool)", "PO2": "Liga Portugal 2 (promotion pool)",
}
# each top division and the pool its relegated clubs drop into
POOL_OF = {"GB1": "ENG2", "ES1": "ES2", "IT1": "IT2", "L1": "L2", "FR1": "FR2", "NL1": "NL2", "PO1": "PO2"}
PARENT_OF = {v: k for k, v in POOL_OF.items()}
POOL_LEAGUES = list(POOL_OF.values())
SEASON = 2025                      # 2025/26
AGE_REF_DATE = date(2026, 7, 1)
PERF_WINDOW_START = "2024-07-01"
BADGE_URL = "https://tmssl.akamaized.net/images/wappen/head/{club_id}.png"

# Promotion pools (used when relegation is switched on in a new game).
# England: a fixed list. The other six leagues: the clubs most recently relegated from
# that league that the dataset still tracks (POOL_AUTO_SIZE of them, last top-flight
# season within POOL_AUTO_SEASONS of 2025/26).
POOL_CLUB_IDS = [1003, 180, 677, 350, 1031, 1123, 1010, 984]
POOL_AUTO_SIZE = 6
POOL_AUTO_SEASONS = 4
POOL_COUNTRY = {"ENG2": "England", "ES2": "Spain", "IT2": "Italy", "L2": "Germany",
                "FR2": "France", "NL2": "Netherlands", "PO2": "Portugal"}
POOL_SQUAD_SIZE = 25
POOL_MAX_SQUAD = 30
POOL_RETIRE_AGE = 36               # players this old (or older) in 2026 are dropped
POOL_GAP_MIN, POOL_GAP_MAX = 2.0, 4.0   # pool top-15 avg is this far below weakest PL club

# --- rating model ---------------------------------------------------------
VALUE_WEIGHT = 0.7
PERF_WEIGHT = 0.3
YOUNG_AGE = 23
YOUNG_PENALTY_PER_YEAR = 0.025
GA_BLEND = {"Attack": 0.40, "Midfield": 0.20}   # share of perf from (G+A)/90 percentile
GA_SHRINK_MINUTES = 270            # (G+A)/90 = (G+A)*90 / (minutes + this) -> shrinks tiny samples
# Market value multiplier before the log (keepers are cheap on Transfermarkt).
# Keepers get 1.3x so the best ones land around 86-89 Overall.
POSITION_VALUE_MULTIPLIER = {"Goalkeeper": 1.3, "Defender": 1.0, "Midfield": 1.0,
                             "Attack": 1.0, "Missing": 1.0}

# Overall curve: rank -> normal quantile z -> piecewise-linear anchors.
# Convex in percentile terms: flat in the middle, steep at the very top.
# "ZMAX" is replaced at runtime by the z of the best-ranked player.
OVR_ANCHORS = [("-ZMAX", 50.0), (-2.0, 56.0), (-1.0, 62.0), (0.0, 68.0),
               (1.0, 76.0), (2.0, 83.0), (3.1, 89.5), ("ZMAX", 92.0)]

# Sub-ratings: offsets from Overall for ATT, PAS, DEF, PHY, GK per sub_position
SUB_TEMPLATES = {
    "Goalkeeper":         (-40, -12, -20, -8, +2),
    "Centre-Back":        (-22, -8, +4, +2, None),
    "Left-Back":          (-10, -3, +1, 0, None),
    "Right-Back":         (-10, -3, +1, 0, None),
    "Defensive Midfield": (-12, +1, -1, +1, None),
    "Central Midfield":   (-6, +4, -6, -1, None),
    "Attacking Midfield": (+1, +4, -18, -6, None),
    "Left Midfield":      (-2, +2, -12, -3, None),
    "Right Midfield":     (-2, +2, -12, -3, None),
    "Left Winger":        (+2, 0, -22, -5, None),
    "Right Winger":       (+2, 0, -22, -5, None),
    "Second Striker":     (+3, 0, -24, -4, None),
    "Centre-Forward":     (+4, -6, -26, +1, None),
}
DEFAULT_SUB_BY_POSITION = {"Goalkeeper": "Goalkeeper", "Defender": "Centre-Back",
                           "Midfield": "Central Midfield", "Attack": "Centre-Forward",
                           "Missing": "Central Midfield"}
SUB_NOISE = 3
OUTFIELD_GK_BASE = 10              # outfielders' GK rating = 10 +/- 3
ATT_GOALS_NUDGE_MAX = 4            # max ATT bonus for top goals/90 (outfield)
ATT_GOALS_NUDGE_FROM_PCT = 0.70    # bonus starts above this goals/90 percentile

# Potential
POT_MAX_GROWTH = 12
POT_FULL_GROWTH_AGE = 18
POT_NO_GROWTH_AGE = 24

# Draft mode history (public/data/history/{season}.json)
HISTORY_SEASONS = list(range(2012, 2026))   # 2012/13 ... 2025/26
HISTORY_MIN_APPS = 5                        # GB1 appearances for that club that season
HISTORY_VALUE_LOOKBACK_DAYS = 400           # valuation must be at most this old at season end

# League strength offsets. Market values are not on one scale across leagues, so each league's
# Overalls can be shifted by a fitted offset (PL = 0). Fit: Poisson goals in Champions League and
# Europa League games between clubs of the seven leagues, with home advantage, a club term from
# each club's top-15 average Overall, and one offset per league. Each offset is shrunk towards 0
# by a normal prior (LEAGUE_OFFSET_PRIOR_SD Overall points), then rounded.
LEAGUE_OFFSET_SEASONS = [2022, 2023, 2024, 2025]   # 2022/23 ... 2025/26
LEAGUE_OFFSET_PRIOR_SD = 1.0
LEAGUE_OFFSET_MIN_GAMES = 40       # fewer games against other leagues than this -> offset 0
LEAGUE_OFFSET_OVERRIDE: dict = {}  # e.g. {"FR1": -1} forces a league's offset (Overall points)

# Lower-half spread per league. Market values track a club's revenue as much as its quality, and
# outside England the gap in revenue between a league's top and bottom clubs is much wider (the
# median top-15 player at Getafe or Heidenheim is worth ~3.5m, at Burnley or Wolves ~12m). That
# makes the bottom half of those leagues look weaker on Overall than it plays. Every club below its
# league's median club has its distance below that median multiplied by this factor (its players'
# Overalls move together, rounded). 1.0 = no change. The top half, and so Europe, is untouched.
# Set by calibration (calibrate.ts vs league_targets.json): the Bundesliga's bottom two were ~6 pts
# a season short; LaLiga is left alone because lifting its lower half did not move its 17th place.
LEAGUE_LOWER_HALF_SPREAD = {"GB1": 1.0, "ES1": 1.0, "IT1": 1.0, "L1": 0.25, "FR1": 0.85, "NL1": 0.7, "PO1": 0.7}

# Calibration targets (league_targets.json): average points by finishing position over these
# seasons. Seasons whose league size differs from 2025/26 are skipped (Ligue 1 had 20 clubs
# until 2022/23, so it averages 2023/24 - 2025/26 only).
TARGET_SEASONS = list(range(2021, 2026))   # 2021/22 ... 2025/26

# Recent real form (league_form.json): each club's final league position and points per game in
# these seasons. The game blends it into club strength for the first seasons of a new game
# (config FORM), so clubs that out- or under-perform their squad ratings keep doing so for a while.
FORM_SEASONS = [2023, 2024, 2025]          # 2023/24 ... 2025/26

# Clubs / budgets
BUDGET_SHARE = 0.15
BUDGET_ROUND = 500_000
REPUTATION_TOP_N = 15


# --------------------------------------------------------------------------
# Helpers
# --------------------------------------------------------------------------
def log(msg: str = "") -> None:
    print(msg, flush=True)


def download_raw() -> None:
    RAW_DIR.mkdir(parents=True, exist_ok=True)
    for name in RAW_FILES:
        target = RAW_DIR / f"{name}.csv.gz"
        if target.exists() and target.stat().st_size > 0:
            log(f"  skip  {target.name} (already downloaded)")
            continue
        url = f"{BASE_URL}/{name}.csv.gz"
        tmp = target.with_suffix(".gz.part")
        log(f"  fetch {url}")
        req = urllib.request.Request(url, headers={"User-Agent": "pitchside-pipeline/1.0"})
        with urllib.request.urlopen(req, timeout=120) as resp, open(tmp, "wb") as fh:
            while True:
                chunk = resp.read(1 << 20)
                if not chunk:
                    break
                fh.write(chunk)
        tmp.replace(target)
        log(f"        {target.stat().st_size / 1e6:.1f} MB")


def stable_int(*parts: object) -> int:
    """Deterministic integer from any values (stable across runs, OS and numpy versions)."""
    h = hashlib.md5(":".join(str(p) for p in parts).encode("utf-8")).hexdigest()
    return int(h[:12], 16)


def noise(player_id: int, key: str, spread: int = SUB_NOISE) -> int:
    return stable_int(player_id, key) % (2 * spread + 1) - spread


def age_on(dob: pd.Series, ref: date = AGE_REF_DATE) -> pd.Series:
    d = pd.to_datetime(dob, errors="coerce")
    return (pd.Timestamp(ref) - d).dt.days / 365.25


def none_if_nan(v):
    if v is None:
        return None
    if isinstance(v, float) and math.isnan(v):
        return None
    if isinstance(v, (np.floating,)):
        return None if np.isnan(v) else float(v)
    if isinstance(v, (np.integer,)):
        return int(v)
    return v


def date_str(v) -> str | None:
    if v is None or (isinstance(v, float) and math.isnan(v)):
        return None
    s = str(v)
    return s[:10] if len(s) >= 10 else None


def short_club_name(name: str) -> str:
    s = name.strip()
    for suffix in [" Football Club", " FC", " CF", " AFC"]:
        if s.endswith(suffix):
            s = s[: -len(suffix)]
    for prefix in ["AFC ", "FC "]:
        if s.startswith(prefix):
            s = s[len(prefix):]
    return s.strip()


def overall_curve(raw: pd.Series, ids: pd.Series) -> pd.Series:
    """Rank players by raw score, convert rank to a normal quantile and map
    it through the OVR_ANCHORS curve. Ties broken by player_id."""
    n = len(raw)
    order = pd.DataFrame({"raw": raw.values, "pid": ids.values}, index=raw.index)
    order = order.sort_values(["raw", "pid"], ascending=[False, True])
    ranks = np.arange(1, n + 1)
    q = 1.0 - (ranks - 0.5) / n
    nd = NormalDist()
    z = np.array([nd.inv_cdf(float(x)) for x in q])
    zmax = float(z[0])
    xs, ys = [], []
    for x, y in OVR_ANCHORS:
        if x == "ZMAX":
            x = zmax
        elif x == "-ZMAX":
            x = -zmax
        xs.append(float(x))
        ys.append(y)
    pts = sorted(zip(xs, ys))
    # drop anchors that fall outside [-zmax, zmax] (only matters for tiny n)
    pts = [(x, y) for x, y in pts if -zmax <= x <= zmax]
    ovr = np.interp(z, [p[0] for p in pts], [p[1] for p in pts])
    return pd.Series(np.rint(ovr).astype(int), index=order.index).reindex(raw.index)


def sub_ratings(df: pd.DataFrame, goals_pct: pd.Series) -> pd.DataFrame:
    att, pas, dfn, phy, gk = [], [], [], [], []
    for idx, row in df.iterrows():
        pid = int(row.player_id)
        ovr = int(row.overall)
        sub = row.sub_position if row.sub_position in SUB_TEMPLATES else \
            DEFAULT_SUB_BY_POSITION.get(row.position, "Central Midfield")
        t = SUB_TEMPLATES[sub]
        a = ovr + t[0] + noise(pid, "att")
        p = ovr + t[1] + noise(pid, "pas")
        d = ovr + t[2] + noise(pid, "def")
        h = ovr + t[3] + noise(pid, "phy")
        if sub == "Goalkeeper":
            g = ovr + t[4] + noise(pid, "gk")
        else:
            g = OUTFIELD_GK_BASE + noise(pid, "gk")
            gp = goals_pct.get(idx, 0.0)
            if gp > ATT_GOALS_NUDGE_FROM_PCT:
                frac = (gp - ATT_GOALS_NUDGE_FROM_PCT) / (1 - ATT_GOALS_NUDGE_FROM_PCT)
                a += int(round(ATT_GOALS_NUDGE_MAX * min(1.0, frac)))
        att.append(a); pas.append(p); dfn.append(d); phy.append(h); gk.append(g)
    out = pd.DataFrame({"att": att, "pas": pas, "def": dfn, "phy": phy, "gk": gk}, index=df.index)
    return out.clip(1, 99).astype(int)


def potential_for(age: pd.Series, overall: pd.Series, pid: pd.Series) -> pd.Series:
    span = POT_NO_GROWTH_AGE - POT_FULL_GROWTH_AGE
    frac = ((POT_NO_GROWTH_AGE - age) / span).clip(0, 1)
    growth = POT_MAX_GROWTH * frac
    # a little deterministic spread so not every 18-year-old is exactly +12
    jitter = pid.map(lambda x: noise(int(x), "pot", 2)) * frac
    pot = overall + np.rint(growth + jitter).astype(int)
    return np.maximum(pot, overall).clip(upper=99).astype(int)


# --------------------------------------------------------------------------
# Youth generator for topping up promotion-pool squads
# --------------------------------------------------------------------------
YOUTH_NAMES = {
    "England": (["Jack", "Harry", "Charlie", "George", "Oliver", "Alfie", "Freddie", "Archie",
                 "Leo", "Oscar", "Tommy", "Jacob", "Ethan", "Mason", "Kai", "Reece", "Callum",
                 "Lewis", "Ben", "Josh", "Ryan", "Tyler", "Jayden", "Rhys", "Kieran", "Luca"],
                ["Smith", "Jones", "Taylor", "Brown", "Williams", "Wilson", "Johnson", "Davies",
                 "Robinson", "Wright", "Thompson", "Evans", "Walker", "White", "Roberts", "Green",
                 "Hall", "Wood", "Jackson", "Clarke", "Hughes", "Turner", "Hill", "Mitchell",
                 "Ward", "Cooper", "Morris", "Bennett", "Adeyemi", "Okafor", "Mensah", "Boateng"]),
    "Spain": (["Pablo", "Hugo", "Alvaro", "Mario", "Daniel", "Adrian", "Sergio", "Iker", "Marc",
               "Javier", "Unai", "Aitor", "Ruben", "Diego", "Gonzalo", "Nico", "Pau", "Martin"],
              ["Garcia", "Fernandez", "Lopez", "Martinez", "Sanchez", "Perez", "Gomez", "Ruiz",
               "Hernandez", "Diaz", "Moreno", "Munoz", "Romero", "Navarro", "Torres", "Gil",
               "Serrano", "Ortega", "Castillo", "Dominguez"]),
    "Italy": (["Lorenzo", "Francesco", "Alessandro", "Leonardo", "Mattia", "Andrea", "Gabriele",
               "Riccardo", "Tommaso", "Edoardo", "Federico", "Davide", "Simone", "Luca", "Matteo"],
              ["Rossi", "Russo", "Ferrari", "Esposito", "Bianchi", "Romano", "Colombo", "Ricci",
               "Marino", "Greco", "Bruno", "Gallo", "Conti", "De Luca", "Mancini", "Costa",
               "Giordano", "Rizzo", "Lombardi", "Moretti"]),
    "Germany": (["Lukas", "Leon", "Finn", "Jonas", "Paul", "Felix", "Elias", "Noah", "Luca", "Ben",
                 "Tim", "Jan", "Niklas", "Moritz", "Julian", "Maximilian", "Tom", "Kilian"],
                ["Muller", "Schmidt", "Schneider", "Fischer", "Weber", "Meyer", "Wagner", "Becker",
                 "Schulz", "Hoffmann", "Koch", "Richter", "Klein", "Wolf", "Schroder", "Neumann",
                 "Braun", "Kruger", "Hartmann", "Lange"]),
    "France": (["Lucas", "Hugo", "Theo", "Nathan", "Mathis", "Enzo", "Louis", "Rayan", "Yanis",
                "Adam", "Kylian", "Mohamed", "Noah", "Ibrahim", "Moussa", "Ethan", "Bastien"],
               ["Martin", "Bernard", "Dubois", "Thomas", "Robert", "Richard", "Petit", "Durand",
                "Leroy", "Moreau", "Simon", "Laurent", "Lefebvre", "Michel", "Diallo", "Traore",
                "Kone", "Camara", "Fofana", "Mendy", "Diop"]),
    "Netherlands": (["Daan", "Sem", "Lucas", "Milan", "Levi", "Luuk", "Bram", "Thijs", "Jesse",
                     "Ruben", "Stijn", "Joep", "Tijn", "Sven", "Jayden", "Xavi"],
                    ["de Jong", "Jansen", "de Vries", "van den Berg", "van Dijk", "Bakker", "Visser",
                     "Smit", "Meijer", "de Boer", "Mulder", "de Groot", "Bos", "Vos", "Peters",
                     "Hendriks", "Dekker", "Brouwer"]),
    "Portugal": (["Joao", "Rodrigo", "Martim", "Tiago", "Diogo", "Goncalo", "Francisco", "Afonso",
                  "Rafael", "Tomas", "Duarte", "Gustavo", "Pedro", "Vasco", "Ruben", "Nuno"],
                 ["Silva", "Santos", "Ferreira", "Pereira", "Oliveira", "Costa", "Rodrigues",
                  "Martins", "Sousa", "Fernandes", "Goncalves", "Gomes", "Lopes", "Marques",
                  "Almeida", "Ribeiro", "Pinto", "Carvalho"]),
}
POOL_POSITION_NEEDS = [("Goalkeeper", "Goalkeeper", 3), ("Defender", "Centre-Back", 4),
                       ("Defender", "Left-Back", 2), ("Defender", "Right-Back", 2),
                       ("Midfield", "Defensive Midfield", 2), ("Midfield", "Central Midfield", 3),
                       ("Midfield", "Attacking Midfield", 2), ("Attack", "Left Winger", 2),
                       ("Attack", "Right Winger", 2), ("Attack", "Centre-Forward", 3)]


def make_youth(club_id: int, n_existing_by_sub: dict, count: int, next_id: int,
               country: str = "England") -> list[dict]:
    first_names, last_names = YOUTH_NAMES[country]
    rows = []
    seq = 0
    while len(rows) < count:
        # fill the position with the biggest shortfall first
        best, best_gap = None, -99
        for pos, sub, need in POOL_POSITION_NEEDS:
            gap = need - n_existing_by_sub.get(sub, 0)
            if gap > best_gap:
                best, best_gap = (pos, sub), gap
        pos, sub = best
        n_existing_by_sub[sub] = n_existing_by_sub.get(sub, 0) + 1
        k = stable_int(club_id, "youth", seq)
        first = first_names[k % len(first_names)]
        last = last_names[(k // 97) % len(last_names)]
        age_years = 17 + (k // 7) % 3                       # 17-19
        dob = date(2026 - age_years, 1 + (k // 11) % 12, 1 + (k // 13) % 28)
        ovr = 50 + (k // 17) % 11                           # 50-60 before squad scaling
        rows.append({
            "player_id": next_id + seq, "name": f"{first} {last}", "current_club_id": club_id,
            "date_of_birth": dob.isoformat(), "position": pos, "sub_position": sub,
            "foot": "left" if (k // 19) % 4 == 0 else "right", "height_in_cm": 172 + (k // 23) % 20,
            "contract_expiration_date": "2029-06-30", "market_value_in_eur": np.nan,
            "highest_market_value_in_eur": np.nan, "image_url": None,
            "country_of_citizenship": country, "is_youth": True, "youth_ovr": ovr,
        })
        seq += 1
    return rows


# --------------------------------------------------------------------------
# Draft-mode history export
# --------------------------------------------------------------------------
def export_history(players_all: pd.DataFrame, clubs_all: pd.DataFrame, games: pd.DataFrame,
                   apps: pd.DataFrame, current_pl_ovr: np.ndarray) -> None:
    """One file per PL season: every club's squad (>= HISTORY_MIN_APPS league apps),
    rated by that season's market value percentile within the PL. The percentile goes
    through the same rank -> Overall curve, positioned where PL players sit on it today
    (quantiles of the current PL Overall distribution), so eras are comparable."""
    vals = pd.read_csv(RAW_DIR / "player_valuations.csv.gz",
                       usecols=["player_id", "date", "market_value_in_eur"])
    vals["date"] = pd.to_datetime(vals.date, errors="coerce")
    vals = vals.dropna(subset=["date"]).sort_values("date")
    pinfo = players_all.set_index("player_id")
    club_name = dict(zip(clubs_all.club_id, clubs_all.name))
    out_dir = OUT_DIR / "history"
    out_dir.mkdir(parents=True, exist_ok=True)
    index = []
    sorted_pl = np.sort(current_pl_ovr)

    for season in HISTORY_SEASONS:
        sg = games[(games.competition_id == "GB1") & (games.season == season)]
        a = apps[apps.game_id.isin(sg.game_id) & (apps.competition_id == "GB1")]
        grp = a.groupby(["player_id", "player_club_id"]).agg(
            apps=("game_id", "nunique"), minutes=("minutes_played", "sum"),
            goals=("goals", "sum"), assists=("assists", "sum")).reset_index()
        grp = grp[grp.apps >= HISTORY_MIN_APPS]
        grp = grp[grp.player_id.isin(pinfo.index)].copy()
        if grp.empty:
            continue
        info = pinfo.loc[grp.player_id]
        for col in ["name", "position", "sub_position", "date_of_birth", "image_url",
                    "country_of_citizenship", "foot", "height_in_cm"]:
            grp[col] = info[col].values
        grp["sub_position"] = grp.sub_position.where(
            grp.sub_position.isin(SUB_TEMPLATES.keys()),
            grp.position.map(DEFAULT_SUB_BY_POSITION).fillna("Central Midfield"))
        mid = date(season + 1, 1, 1)
        grp["age_f"] = age_on(grp.date_of_birth, mid).fillna(26)

        # market value at the end of that season (latest valuation on or before 30 June)
        season_end = pd.Timestamp(date(season + 1, 6, 30))
        look = vals[(vals.date <= season_end)
                    & (vals.date >= season_end - pd.Timedelta(days=HISTORY_VALUE_LOOKBACK_DAYS))]
        last = look.groupby("player_id").market_value_in_eur.last()
        grp["value_eur"] = grp.player_id.map(last)
        p25 = grp.groupby("sub_position").value_eur.quantile(0.25)
        grp["value_eur"] = grp.value_eur.fillna(grp.sub_position.map(p25)).fillna(grp.value_eur.quantile(0.25))
        grp["value_eur"] = grp.value_eur.fillna(250_000)

        # same scoring as the main model (keeper multiplier, young-player adjustment), value only
        mult = grp.position.map(POSITION_VALUE_MULTIPLIER).fillna(1.0)
        grp["value_score"] = np.log10(grp.value_eur.clip(lower=10_000) * mult).rank(pct=True)
        y = grp.age_f < YOUNG_AGE
        grp.loc[y, "value_score"] -= YOUNG_PENALTY_PER_YEAR * (YOUNG_AGE - grp.loc[y, "age_f"])
        order = grp.sort_values(["value_score", "player_id"], ascending=[False, True]).index
        n = len(grp)
        q = 1.0 - (np.arange(1, n + 1) - 0.5) / n
        grp.loc[order, "overall"] = np.rint(np.quantile(sorted_pl, q)).astype(int)
        grp["overall"] = grp.overall.astype(int)

        grp["g90"] = grp.goals * 90 / (grp.minutes + GA_SHRINK_MINUTES)
        outfield = grp.sub_position != "Goalkeeper"
        g_pct = grp.loc[outfield, "g90"].rank(pct=True)
        grp = grp.join(sub_ratings(grp, g_pct))
        grp["potential"] = potential_for(grp.age_f, grp.overall, grp.player_id)

        clubs_out = []
        for cid, sq in grp.groupby("player_club_id"):
            sq = sq.sort_values("overall", ascending=False)
            name = club_name.get(cid, f"Club {cid}")
            clubs_out.append({
                "id": int(cid), "name": name, "shortName": short_club_name(name),
                "badge": BADGE_URL.format(club_id=int(cid)),
                "players": [{
                    "id": int(r.player_id), "name": r["name"],
                    "pos": r.position if r.position in ("Goalkeeper", "Defender", "Midfield", "Attack") else "Midfield",
                    "sub": r.sub_position, "age": int(r.age_f), "ovr": int(r.overall), "pot": int(r.potential),
                    "att": int(r.att), "pas": int(r.pas), "def": int(r["def"]), "phy": int(r.phy), "gk": int(r.gk),
                    "img": None if pd.isna(r.image_url) or "default.jpg" in str(r.image_url) else r.image_url,
                    "nation": none_if_nan(r.country_of_citizenship), "foot": none_if_nan(r.foot),
                    "height": None if pd.isna(r.height_in_cm) else int(r.height_in_cm),
                    "apps": int(r.apps), "goals": int(r.goals), "assists": int(r.assists), "value": int(r.value_eur),
                } for _, r in sq.iterrows()],
            })
        clubs_out.sort(key=lambda c: c["shortName"])
        label = f"{season}/{str(season + 1)[2:]}"
        with open(out_dir / f"{season}.json", "w", encoding="utf-8") as fh:
            json.dump({"season": season, "label": label, "clubs": clubs_out}, fh, ensure_ascii=False, separators=(",", ":"))
        index.append({"season": season, "label": label,
                      "clubs": [{"id": c["id"], "shortName": c["shortName"], "players": len(c["players"])} for c in clubs_out]})
        best = grp.sort_values("overall", ascending=False).head(3)
        log(f"      {label}: {len(clubs_out)} clubs, {n} players, top: "
            + ", ".join(f"{r['name']} {int(r.overall)}" for _, r in best.iterrows()))
    with open(out_dir / "index.json", "w", encoding="utf-8") as fh:
        json.dump({"seasons": index}, fh, ensure_ascii=False, separators=(",", ":"))
    log(f"  Wrote {len(index)} seasons to {out_dir}")


# --------------------------------------------------------------------------
# Real league champions (shown as "past champions" on the Leagues screen)
# --------------------------------------------------------------------------
def export_league_history(games: pd.DataFrame, clubs_all: pd.DataFrame) -> dict:
    """Champion and runner-up of each top division, 2012/13 - 2025/26, from the dataset's results
    (3 points a win, then goal difference, then goals scored)."""
    club_name = dict(zip(clubs_all.club_id, clubs_all.name))
    out = {}
    for lg_id in LEAGUES:
        rows = []
        for season in HISTORY_SEASONS:
            g = games[(games.competition_id == lg_id) & (games.season == season) & games.home_club_goals.notna()]
            if len(g) < 100:
                continue
            pts: dict = {}
            for h, a, hg, ag in zip(g.home_club_id, g.away_club_id, g.home_club_goals, g.away_club_goals):
                for club, gf, ga in ((int(h), int(hg), int(ag)), (int(a), int(ag), int(hg))):
                    t = pts.setdefault(club, [0, 0, 0])
                    t[0] += 3 if gf > ga else 1 if gf == ga else 0
                    t[1] += gf - ga
                    t[2] += gf
            order = sorted(pts, key=lambda c: (-pts[c][0], -pts[c][1], -pts[c][2], c))
            name = lambda c: short_club_name(club_name.get(c, f"Club {c}"))
            rows.append({
                "season": season, "label": f"{season}/{str(season + 1)[2:]}",
                "champion": {"id": order[0], "name": name(order[0])},
                "runnerUp": {"id": order[1], "name": name(order[1])},
                "pts": pts[order[0]][0],
            })
        out[lg_id] = rows
    return out


def fit_league_offsets(games: pd.DataFrame, club_rep: dict, club_lg: dict) -> dict:
    """League strength offsets in Overall points (PL = 0) from European results.
    Returns {league: {raw, se, games, shrunk, applied}} plus "_model" (intercept, home, slope)."""
    others = [lg for lg in LEAGUES if lg != "GB1"]
    g = games[games.competition_id.isin(EURO_CUPS) & games.season.isin(LEAGUE_OFFSET_SEASONS)
              & games.home_club_goals.notna() & games.home_club_id.isin(club_rep) & games.away_club_id.isin(club_rep)]
    rows, y = [], []
    for h, a, hg, ag, rd in zip(g.home_club_id, g.away_club_id, g.home_club_goals, g.away_club_goals, g["round"]):
        home = 0 if str(rd).strip().lower() == "final" else 1   # finals are at a neutral ground
        for team, opp, goals, is_home in ((h, a, hg, home), (a, h, ag, 0)):
            d = [(club_lg[team] == lg) - (club_lg[opp] == lg) for lg in others]
            rows.append([1.0, is_home, club_rep[team] - club_rep[opp]] + d)
            y.append(goals)
    X = np.array(rows, float)
    yv = np.array(y, float)
    beta = np.zeros(X.shape[1])
    beta[0] = np.log(yv.mean())
    for _ in range(100):                       # IRLS for a Poisson GLM
        mu = np.exp(X @ beta)
        z = X @ beta + (yv - mu) / mu
        xtw = X.T * mu
        new = np.linalg.solve(xtw @ X, xtw @ z)
        done = np.max(np.abs(new - beta)) < 1e-10
        beta = new
        if done:
            break
    cov = np.linalg.inv((X.T * np.exp(X @ beta)) @ X)
    slope = beta[2]
    out: dict = {"_model": {"intercept": float(beta[0]), "home": float(beta[1]), "slope": float(slope),
                            "slopeSe": float(np.sqrt(cov[2, 2])), "games": int(len(g))}}
    out["GB1"] = {"raw": 0.0, "se": 0.0, "games": int(((g.home_club_id.map(club_lg) == "GB1")
                                                       ^ (g.away_club_id.map(club_lg) == "GB1")).sum()),
                  "shrunk": 0.0, "applied": 0}
    for i, lg in enumerate(others):
        j = 3 + i
        raw = beta[j] / slope
        grad = np.zeros(len(beta))
        grad[j] = 1 / slope
        grad[2] = -beta[j] / slope ** 2
        se = float(np.sqrt(grad @ cov @ grad))
        n = int(((g.home_club_id.map(club_lg) == lg) ^ (g.away_club_id.map(club_lg) == lg)).sum())
        shrunk = raw * LEAGUE_OFFSET_PRIOR_SD ** 2 / (LEAGUE_OFFSET_PRIOR_SD ** 2 + se ** 2) \
            if n >= LEAGUE_OFFSET_MIN_GAMES else 0.0
        applied = LEAGUE_OFFSET_OVERRIDE.get(lg, int(round(shrunk)))
        out[lg] = {"raw": float(raw), "se": se, "games": n, "shrunk": float(shrunk), "applied": int(applied)}
    return out


def season_points(g: pd.DataFrame) -> dict:
    """club_id -> [pts, gd, gf] from a set of league results (3 for a win)."""
    pts: dict = {}
    for h, a, hg, ag in zip(g.home_club_id, g.away_club_id, g.home_club_goals, g.away_club_goals):
        for club, gf, ga in ((int(h), int(hg), int(ag)), (int(a), int(ag), int(hg))):
            t = pts.setdefault(club, [0, 0, 0])
            t[0] += 3 if gf > ga else 1 if gf == ga else 0
            t[1] += gf - ga
            t[2] += gf
    return pts


def export_league_targets(games: pd.DataFrame, apps: pd.DataFrame | None = None) -> dict:
    """Average points by finishing position, goals per game and the top scorer's league goals,
    TARGET_SEASONS, per league. Points come straight from results (deductions such as Juventus
    2022/23 are ignored)."""
    season_of = dict(zip(games.game_id, games.season)) if apps is not None else {}
    out = {}
    for lg_id in LEAGUES:
        per = []
        for season in TARGET_SEASONS:
            g = games[(games.competition_id == lg_id) & (games.season == season) & games.home_club_goals.notna()]
            if len(g) < 100:
                continue
            pts = season_points(g)
            per.append((season, len(pts), sorted((v[0] for v in pts.values()), reverse=True),
                        float((g.home_club_goals + g.away_club_goals).mean())))
        if not per:
            continue
        n = per[-1][1]
        use = [r for r in per if r[1] == n]
        out[lg_id] = {
            "clubs": n,
            "seasons": [r[0] for r in use],
            "pts": [round(float(x), 1) for x in np.mean([r[2] for r in use], axis=0)],
            "goalsPerGame": round(float(np.mean([r[3] for r in use])), 3),
        }
        if apps is not None:
            a = apps[apps.competition_id == lg_id]
            a = a.assign(season=a.game_id.map(season_of))
            tops = [int(a[a.season == s].groupby("player_id").goals.sum().max())
                    for s in out[lg_id]["seasons"] if (a.season == s).any()]
            if tops:
                out[lg_id]["topScorer"] = round(float(np.mean(tops)), 1)
    return out


def export_league_form(games: pd.DataFrame) -> dict:
    """Final position, points and points per game of every club, FORM_SEASONS, per league."""
    out = {}
    for lg_id in LEAGUES:
        per = {}
        for season in FORM_SEASONS:
            g = games[(games.competition_id == lg_id) & (games.season == season) & games.home_club_goals.notna()]
            if len(g) < 100:
                continue
            pts = season_points(g)
            played: dict = {}
            for h, a in zip(g.home_club_id, g.away_club_id):
                played[int(h)] = played.get(int(h), 0) + 1
                played[int(a)] = played.get(int(a), 0) + 1
            order = sorted(pts, key=lambda c: (-pts[c][0], -pts[c][1], -pts[c][2], c))
            per[str(season)] = [{"clubId": c, "pos": i + 1, "pts": pts[c][0], "played": played[c],
                                 "ppg": round(pts[c][0] / max(1, played[c]), 3)} for i, c in enumerate(order)]
        out[lg_id] = per
    return out


# --------------------------------------------------------------------------
# Main
# --------------------------------------------------------------------------
def meta_placeholder() -> dict:
    return {"snapshot": "2026-07-06", "season": "2025/26", "ageRef": AGE_REF_DATE.isoformat()}


def main() -> None:
    try:
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    except Exception:
        pass

    log("== 1. Download raw files")
    download_raw()

    log("\n== 2. Load")
    clubs_all = pd.read_csv(RAW_DIR / "clubs.csv.gz")
    players_all = pd.read_csv(RAW_DIR / "players.csv.gz")
    games = pd.read_csv(RAW_DIR / "games.csv.gz",
                        usecols=["game_id", "competition_id", "season", "round", "date",
                                 "home_club_id", "away_club_id", "home_club_goals",
                                 "away_club_goals"])
    apps = pd.read_csv(RAW_DIR / "appearances.csv.gz",
                       usecols=["game_id", "player_id", "player_club_id", "date", "competition_id",
                                "goals", "assists", "minutes_played"])
    log(f"  clubs {len(clubs_all):,}  players {len(players_all):,}  games {len(games):,}  "
        f"appearances {len(apps):,}")

    # ---- clubs -----------------------------------------------------------
    clubs = clubs_all[clubs_all.domestic_competition_id.isin(LEAGUES)
                      & (clubs_all.last_season == SEASON)].copy()
    club_ids = set(clubs.club_id)
    club_league = dict(zip(clubs.club_id, clubs.domestic_competition_id))
    log(f"  selected clubs: {len(clubs)} (PL: {(clubs.domestic_competition_id == 'GB1').sum()})")

    # ---- players ---------------------------------------------------------
    keep_cols = ["player_id", "name", "current_club_id", "date_of_birth", "position",
                 "sub_position", "foot", "height_in_cm", "contract_expiration_date",
                 "market_value_in_eur", "highest_market_value_in_eur", "image_url",
                 "country_of_citizenship"]
    players = players_all[players_all.current_club_id.isin(club_ids)
                          & (players_all.last_season == SEASON)][keep_cols].copy()
    players["is_youth"] = False
    players["league"] = players.current_club_id.map(club_league)
    log(f"  selected players: {len(players):,}")

    # ---- performance window ---------------------------------------------
    window_comps = LEAGUES + EURO_CUPS
    a = apps[(apps.date >= PERF_WINDOW_START) & apps.competition_id.isin(window_comps)]
    perf = a.groupby("player_id").agg(minutes=("minutes_played", "sum"),
                                      goals=("goals", "sum"),
                                      assists=("assists", "sum"))
    lg = games[(games.date >= PERF_WINDOW_START) & games.competition_id.isin(LEAGUES)
               & games.home_club_goals.notna()]
    club_games = pd.concat([lg.home_club_id, lg.away_club_id]).value_counts()

    # ---- pool (promotion) clubs and players ------------------------------
    # England's pool is a fixed list; the other leagues take their most recently relegated clubs
    pool_league = {cid: "ENG2" for cid in POOL_CLUB_IDS}
    tracked = players_all.groupby("current_club_id").size()
    for lg in LEAGUES:
        if lg == "GB1":
            continue
        cand = clubs_all[(clubs_all.domestic_competition_id == lg) & (clubs_all.last_season < SEASON)
                         & (clubs_all.last_season >= SEASON - POOL_AUTO_SEASONS)
                         & ~clubs_all.club_id.isin(club_ids)].copy()
        cand["tracked"] = cand.club_id.map(tracked).fillna(0)
        cand = cand.sort_values(["last_season", "tracked"], ascending=False).head(POOL_AUTO_SIZE)
        for cid in cand.club_id:
            pool_league[int(cid)] = POOL_OF[lg]
    pool_clubs = clubs_all[clubs_all.club_id.isin(list(pool_league))].copy()
    pool_last = dict(zip(pool_clubs.club_id, pool_clubs.last_season))
    pp = players_all[players_all.current_club_id.isin(list(pool_league))][keep_cols + ["last_season"]].copy()
    # keep the club's last tracked squad plus anyone tracked recently; drop the retired
    pp = pp[(pp.last_season >= pp.current_club_id.map(pool_last)) | (pp.last_season >= SEASON - 1)]
    pp = pp[age_on(pp.date_of_birth) < POOL_RETIRE_AGE].drop(columns=["last_season"])
    pp["is_youth"] = False
    pp["league"] = pp.current_club_id.map(pool_league)

    # combine for a single rating pass (pool players get re-scaled afterwards)
    allp = pd.concat([players, pp], ignore_index=True)
    allp["age_f"] = age_on(allp.date_of_birth)
    allp["age_f"] = allp.age_f.fillna(allp.age_f.median())
    allp["sub_position"] = allp.sub_position.where(
        allp.sub_position.isin(SUB_TEMPLATES.keys()),
        allp.position.map(DEFAULT_SUB_BY_POSITION).fillna("Central Midfield"))

    # ---- market value fill ----------------------------------------------
    mv = allp.market_value_in_eur.where(allp.market_value_in_eur > 0)
    src = pd.Series(np.where(mv.notna(), "tm", ""), index=allp.index)
    peak_fill = 0.35 * allp.highest_market_value_in_eur.where(allp.highest_market_value_in_eur > 0)
    use_peak = mv.isna() & peak_fill.notna()
    mv = mv.where(~use_peak, peak_fill)
    src[use_peak] = "peak"
    main_mask = ~allp.league.isin(POOL_LEAGUES)
    p25 = allp[main_mask & allp.market_value_in_eur.gt(0)] \
        .groupby("sub_position").market_value_in_eur.quantile(0.25)
    global_p25 = allp[main_mask & allp.market_value_in_eur.gt(0)].market_value_in_eur.quantile(0.25)
    use_p25 = mv.isna()
    mv = mv.where(~use_p25, allp.sub_position.map(p25).fillna(global_p25))
    src[use_p25] = "pos_p25"
    allp["value_eur"] = mv.round(-3)
    allp["value_source"] = src

    # ---- performance -----------------------------------------------------
    allp = allp.join(perf, on="player_id")
    for c in ["minutes", "goals", "assists"]:
        allp[c] = allp[c].fillna(0)
    denom = allp.current_club_id.map(club_games).fillna(38).clip(lower=1) * 90
    allp["minutes_share"] = (allp.minutes / denom).clip(0, 1)
    allp["ga90"] = (allp.goals + allp.assists) * 90 / (allp.minutes + GA_SHRINK_MINUTES)
    allp["g90"] = allp.goals * 90 / (allp.minutes + GA_SHRINK_MINUTES)

    # Rating pass is done on the main population only; pool players are
    # scored against it afterwards (percentiles from the main set).
    main = allp[main_mask].copy()
    mult = main.position.map(POSITION_VALUE_MULTIPLIER).fillna(1.0)
    main["log_val"] = np.log10(main.value_eur * mult)
    main["value_score"] = main.log_val.rank(pct=True)
    young = main.age_f < YOUNG_AGE
    main.loc[young, "value_score"] -= YOUNG_PENALTY_PER_YEAR * (YOUNG_AGE - main.loc[young, "age_f"])

    main["perf_score"] = main.minutes_share
    for pos, w in GA_BLEND.items():
        m = main.position == pos
        ga_pct = main.loc[m, "ga90"].rank(pct=True)
        main.loc[m, "perf_score"] = (1 - w) * main.loc[m, "minutes_share"] + w * ga_pct
    main["raw"] = VALUE_WEIGHT * main.value_score + PERF_WEIGHT * main.perf_score
    main["overall"] = overall_curve(main.raw, main.player_id)
    main["ovr_curve"] = main.overall      # before league adjustments: the scale pool players are mapped onto

    # ---- league strength offsets (fitted on European results, PL = 0) ------
    pre_rep = main.sort_values("overall", ascending=False).groupby("current_club_id") \
        .overall.apply(lambda s: s.head(REPUTATION_TOP_N).mean()).to_dict()
    league_offsets = fit_league_offsets(games, pre_rep, club_league)
    off = main.league.map({lg: v["applied"] for lg, v in league_offsets.items() if lg != "_model"}).fillna(0)
    main["overall"] = (main.overall + off).clip(40, 99).astype(int)

    # ---- lower-half spread (LEAGUE_LOWER_HALF_SPREAD) -----------------------
    lift_rep = main.sort_values("overall", ascending=False).groupby("current_club_id") \
        .overall.apply(lambda s: s.head(REPUTATION_TOP_N).mean())
    lifts = {}
    for lg_id in LEAGUES:
        k = LEAGUE_LOWER_HALF_SPREAD.get(lg_id, 1.0)
        ids = [c for c in clubs.club_id if club_league[c] == lg_id]
        med = float(lift_rep.reindex(ids).median())
        for cid in ids:
            r = float(lift_rep.get(cid, med))
            if k != 1.0 and r < med:
                lifts[cid] = int(round((med - k * (med - r)) - r))
    lift = main.current_club_id.map(lifts).fillna(0).astype(int)
    main["overall"] = (main.overall + lift).clip(40, 99).astype(int)

    outfield = main.position != "Goalkeeper"
    g_pct = main.loc[outfield, "g90"].rank(pct=True)

    # ---- pool players: score against the main distribution ---------------
    pool = allp[~main_mask].copy()
    if len(pool):
        main_sorted_raw = np.sort(main.raw.values)
        main_sorted_ovr = np.sort(main.ovr_curve.values)
        pmult = pool.position.map(POSITION_VALUE_MULTIPLIER).fillna(1.0)
        pool_log = np.log10(pool.value_eur * pmult)
        pool["value_score"] = np.searchsorted(np.sort(main.log_val.values), pool_log) / len(main)
        y = pool.age_f < YOUNG_AGE
        pool.loc[y, "value_score"] -= YOUNG_PENALTY_PER_YEAR * (YOUNG_AGE - pool.loc[y, "age_f"])
        pool["perf_score"] = pool.minutes_share
        pool["raw"] = VALUE_WEIGHT * pool.value_score + PERF_WEIGHT * pool.perf_score
        pct = np.searchsorted(main_sorted_raw, pool.raw.values) / len(main)
        pool["overall"] = np.quantile(main_sorted_ovr, np.clip(pct, 0, 1)).round().astype(int)

    # ---- reputation of PL clubs (needed to scale the pool) ---------------
    def top_mean(df: pd.DataFrame) -> pd.Series:
        return df.sort_values("overall", ascending=False).groupby("current_club_id") \
            .overall.apply(lambda s: s.head(REPUTATION_TOP_N).mean())

    main_rep = top_mean(main)
    pl_ids = [c for c in clubs.club_id if club_league[c] == "GB1"]
    weakest_pl = float(main_rep.reindex(pl_ids).min())
    weakest_by_league = {lg: float(main_rep.reindex([c for c in clubs.club_id if club_league[c] == lg]).min())
                         for lg in LEAGUES}

    # ---- pool: trim, top up with youth, scale ----------------------------
    pool_rows = []
    next_youth_id = 9_000_000
    for cid, pool_lg in pool_league.items():
        sq = pool[pool.current_club_id == cid].sort_values("overall", ascending=False)
        sq = sq.head(POOL_MAX_SQUAD)
        need = max(0, POOL_SQUAD_SIZE - len(sq))
        if need:
            counts = sq.sub_position.value_counts().to_dict()
            youth = pd.DataFrame(make_youth(cid, counts, need, next_youth_id, POOL_COUNTRY[pool_lg]))
            next_youth_id += 1000
            youth["league"] = pool_lg
            youth["age_f"] = age_on(youth.date_of_birth)
            youth["overall"] = youth.youth_ovr
            for c in ["minutes", "goals", "assists", "minutes_share", "ga90", "g90"]:
                youth[c] = 0.0
            youth["value_source"] = "youth"
            youth["value_eur"] = np.nan
            sq = pd.concat([sq, youth.drop(columns=["youth_ovr"])], ignore_index=True)
        target = weakest_by_league[PARENT_OF[pool_lg]] - (POOL_GAP_MIN + (stable_int(cid, "gap") % 101) / 100
                               * (POOL_GAP_MAX - POOL_GAP_MIN))
        cur = sq.sort_values("overall", ascending=False).overall.head(REPUTATION_TOP_N).mean()
        shift = int(round(target - cur))
        sq["overall"] = (sq.overall + shift).clip(45, 90).astype(int)
        # value for pool players: what a player of this Overall is worth in the main set
        ovr_to_val = main.groupby("ovr_curve").value_eur.median()
        est = sq.overall.map(ovr_to_val).fillna(main.value_eur.quantile(0.25))
        sq["value_eur"] = np.where(sq.value_eur.isna() | (sq.value_source != "tm"),
                                   est, np.minimum(sq.value_eur, est * 2)).round(-3)
        sq.loc[sq.value_source != "youth", "value_source"] = \
            np.where(sq.loc[sq.value_source != "youth", "value_source"] == "tm", "tm_scaled", "estimated")
        # stale contracts -> at least one season left
        ce = pd.to_datetime(sq.contract_expiration_date, errors="coerce")
        sq["contract_expiration_date"] = np.where(ce.isna() | (ce < pd.Timestamp("2027-06-30")),
                                                  "2027-06-30", ce.dt.strftime("%Y-%m-%d"))
        pool_rows.append(sq)
    pool = pd.concat(pool_rows, ignore_index=True) if pool_rows else pool.iloc[0:0]

    # ---- sub-ratings and potential --------------------------------------
    main_sub = sub_ratings(main, g_pct)
    main = main.join(main_sub)
    pool_sub = sub_ratings(pool, pd.Series(dtype=float))
    pool = pool.join(pool_sub)
    final = pd.concat([main, pool], ignore_index=True)
    final["age"] = np.floor(final.age_f).astype(int)
    final["potential"] = potential_for(final.age_f, final.overall, final.player_id)

    # ---- clubs output -----------------------------------------------------
    squad_val = final.groupby("current_club_id").value_eur.sum()
    rep = top_mean(final)
    squad_n = final.groupby("current_club_id").size()

    def club_record(row, league: str) -> dict:
        cid = int(row.club_id)
        budget = BUDGET_SHARE * float(squad_val.get(cid, 0))
        return {
            "id": cid,
            "name": row["name"],
            "shortName": short_club_name(row["name"]),
            "code": row.club_code,
            "league": league,
            "leagueName": LEAGUE_NAMES.get(league, league),
            "badge": BADGE_URL.format(club_id=cid),
            "stadium": none_if_nan(row.stadium_name),
            "stadiumSeats": none_if_nan(row.stadium_seats),
            "coach": none_if_nan(row.coach_name),
            "budget": int(round(budget / BUDGET_ROUND) * BUDGET_ROUND),
            "squadValue": int(squad_val.get(cid, 0)),
            "reputation": round(float(rep.get(cid, 60)), 1),
            "squadSize": int(squad_n.get(cid, 0)),
        }

    club_out = [club_record(r, r.domestic_competition_id) for _, r in clubs.iterrows()]
    club_out += [club_record(r, pool_league[int(r.club_id)]) for _, r in pool_clubs.iterrows()]
    club_out.sort(key=lambda c: (c["league"], -c["reputation"]))

    # ---- players output ---------------------------------------------------
    def player_record(r) -> dict:
        img = none_if_nan(r.image_url)
        if img and "default.jpg" in img:
            img = None
        return {
            "id": int(r.player_id),
            "name": r["name"],
            "clubId": int(r.current_club_id),
            "league": r.league,
            "age": int(r.age),
            "dob": date_str(r.date_of_birth),
            "pos": r.position if r.position in ("Goalkeeper", "Defender", "Midfield", "Attack") else
                   {"Goalkeeper": "Goalkeeper"}.get(r.sub_position, "Midfield"),
            "sub": r.sub_position,
            "foot": none_if_nan(r.foot),
            "height": None if pd.isna(r.height_in_cm) else int(r.height_in_cm),
            "contractUntil": date_str(r.contract_expiration_date),
            "value": int(r.value_eur),
            "valueEstimated": r.value_source not in ("tm", "tm_scaled"),
            "img": img,
            "nation": none_if_nan(r.country_of_citizenship),
            "ovr": int(r.overall),
            "pot": int(r.potential),
            "att": int(r.att), "pas": int(r.pas), "def": int(r["def"]),
            "phy": int(r.phy), "gk": int(r.gk),
            "youth": bool(r.is_youth),
            "minutes2y": int(r.minutes), "goals2y": int(r.goals), "assists2y": int(r.assists),
        }

    final = final.sort_values(["current_club_id", "overall"], ascending=[True, False])
    player_out = [player_record(r) for _, r in final.iterrows()]

    # ---- PL results 2025/26 ---------------------------------------------
    pl = games[(games.competition_id == "GB1") & (games.season == SEASON)].copy()
    pl = pl[pl.home_club_goals.notna()].sort_values(["date", "game_id"])
    results = [{
        "id": int(g.game_id), "date": str(g.date)[:10], "round": str(g["round"]),
        "home": int(g.home_club_id), "away": int(g.away_club_id),
        "hg": int(g.home_club_goals), "ag": int(g.away_club_goals),
    } for _, g in pl.iterrows()]

    # ---- final 2025/26 tables for all 7 leagues (Champions League qualification in season 1)
    tables = {}
    for lg_id in LEAGUES:
        lg_clubs = [int(c) for c in clubs[clubs.domestic_competition_id == lg_id].club_id]
        g = games[(games.competition_id == lg_id) & (games.season == SEASON) & games.home_club_goals.notna()]
        pts = {c: [0, 0, 0] for c in lg_clubs}            # points, goal difference, goals for
        for _, r in g.iterrows():
            h, a, hg, ag = int(r.home_club_id), int(r.away_club_id), int(r.home_club_goals), int(r.away_club_goals)
            for club, gf, ga in ((h, hg, ag), (a, ag, hg)):
                if club not in pts:
                    continue
                pts[club][0] += 3 if gf > ga else 1 if gf == ga else 0
                pts[club][1] += gf - ga
                pts[club][2] += gf
        order = sorted(lg_clubs, key=lambda c: (-pts[c][0], -pts[c][1], -pts[c][2], c))
        tables[lg_id] = [{"clubId": c, "pts": pts[c][0], "gd": pts[c][1], "gf": pts[c][2]} for c in order]

    league_history = export_league_history(games, clubs_all)
    league_targets = export_league_targets(games, apps)
    league_form = export_league_form(games)

    # ---- write ------------------------------------------------------------
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    with open(OUT_DIR / "league_targets.json", "w", encoding="utf-8") as fh:
        json.dump({"meta": meta_placeholder(), "leagues": league_targets}, fh, ensure_ascii=False, separators=(",", ":"))
    with open(OUT_DIR / "league_form.json", "w", encoding="utf-8") as fh:
        json.dump({"meta": meta_placeholder(), "seasons": FORM_SEASONS, "leagues": league_form}, fh,
                  ensure_ascii=False, separators=(",", ":"))
    with open(OUT_DIR / "league_history.json", "w", encoding="utf-8") as fh:
        json.dump({"meta": meta_placeholder(), "leagues": league_history}, fh, ensure_ascii=False, separators=(",", ":"))
    with open(OUT_DIR / "league_tables_2025.json", "w", encoding="utf-8") as fh:
        json.dump({"meta": meta_placeholder(), "tables": tables}, fh, ensure_ascii=False, separators=(",", ":"))
    meta = {"snapshot": "2026-07-06", "season": "2025/26", "ageRef": AGE_REF_DATE.isoformat()}
    with open(OUT_DIR / "clubs.json", "w", encoding="utf-8") as fh:
        json.dump({"meta": meta, "clubs": club_out}, fh, ensure_ascii=False, separators=(",", ":"))
    with open(OUT_DIR / "players.json", "w", encoding="utf-8") as fh:
        json.dump({"meta": meta, "players": player_out}, fh, ensure_ascii=False, separators=(",", ":"))
    with open(OUT_DIR / "pl_2025_results.json", "w", encoding="utf-8") as fh:
        json.dump({"meta": meta, "results": results}, fh, ensure_ascii=False, separators=(",", ":"))

    # ---- sanity checks -----------------------------------------------------
    names = {c["id"]: c["shortName"] for c in club_out}
    m = final[~final.league.isin(POOL_LEAGUES)]
    log("\n== 3. Sanity checks")
    log(f"  clubs: {len(clubs)} main + {len(pool_clubs)} pool   (expect 132 main, 20 PL; pool 8 English + 6 per other league)")
    log(f"  players: {len(m):,} main + {len(final) - len(m)} pool")
    vs = m.value_source.value_counts().to_dict()
    log(f"  market value source: {vs}")
    log(f"  Overall: min {m.overall.min()}  median {m.overall.median():.0f}  "
        f"max {m.overall.max()}  top5 {sorted(m.overall, reverse=True)[:5]}")
    log(f"  PL 2025/26 results: {len(results)} (expect 380)")
    log("\n  2025/26 final tables (top 6) - Champions League 2026/27 qualification")
    for lg_id, rows in tables.items():
        log(f"      {lg_id:<4} " + ", ".join(f"{names.get(r['clubId'], r['clubId'])} {r['pts']}" for r in rows[:6]))

    lm = league_offsets["_model"]
    log(f"\n  League strength offsets (Overall points, PL = 0) from {lm['games']} CL/EL games "
        f"{LEAGUE_OFFSET_SEASONS[0]}/{str(LEAGUE_OFFSET_SEASONS[0] + 1)[2:]} - "
        f"{LEAGUE_OFFSET_SEASONS[-1]}/{str(LEAGUE_OFFSET_SEASONS[-1] + 1)[2:]}")
    log(f"      model: home advantage x{np.exp(lm['home']):.2f} goals, "
        f"+1 Overall point of squad = x{np.exp(lm['slope']):.3f} goals (slope {lm['slope']:.3f} +/- {lm['slopeSe']:.3f})")
    log(f"      {'':<5} {'fitted':>7} {'+/- se':>7}  {'games':>5}  {'shrunk':>7}  applied")
    for lg_id in LEAGUES:
        v = league_offsets[lg_id]
        log(f"      {lg_id:<5} {v['raw']:>+7.2f} {v['se']:>7.2f}  {v['games']:>5}  {v['shrunk']:>+7.2f}  {v['applied']:>+4d}"
            + ("  (override)" if lg_id in LEAGUE_OFFSET_OVERRIDE else ""))

    if lifts:
        log("\n  Lower-half lift (LEAGUE_LOWER_HALF_SPREAD), Overall points per player:")
        for lg_id in LEAGUES:
            moved = [(c, v) for c, v in lifts.items() if club_league[c] == lg_id and v]
            if moved:
                log(f"      {lg_id:<5} k={LEAGUE_LOWER_HALF_SPREAD[lg_id]}: " + ", ".join(
                    f"{short_club_name(clubs.loc[clubs.club_id == c, 'name'].iloc[0])} +{v}" for c, v in
                    sorted(moved, key=lambda x: -x[1])))

    log(f"\n  Calibration targets (league_targets.json): average points, {TARGET_SEASONS[0]}/{str(TARGET_SEASONS[0] + 1)[2:]}"
        f" - {TARGET_SEASONS[-1]}/{str(TARGET_SEASONS[-1] + 1)[2:]}")
    log(f"      {'':<5} seasons  1st   4th   last safe   last   goals/game")
    for lg_id, t in league_targets.items():
        n = t["clubs"]
        log(f"      {lg_id:<5} {len(t['seasons']):>4}    {t['pts'][0]:>4.0f}  {t['pts'][3]:>4.0f}  {t['pts'][n - 4]:>6.0f}"
            f"      {t['pts'][-1]:>4.0f}   {t['goalsPerGame']:.2f}")

    log("\n  Real champions 2012/13 - 2025/26 (league_history.json)")
    for lg_id, rows in league_history.items():
        log(f"      {lg_id:<4} " + ", ".join(f"{r['label'][2:]} {r['champion']['name']}" for r in rows[-5:]))

    log("\n  Top 25 players by Overall")
    log(f"  {'#':>3} {'Name':<26} {'Club':<20} {'Pos':<19} {'Age':>3} {'Value':>8} "
        f"{'OVR':>4} {'POT':>4}  ATT PAS DEF PHY  GK")
    top = m.sort_values(["overall", "value_eur"], ascending=False).head(25)
    for i, (_, r) in enumerate(top.iterrows(), 1):
        log(f"  {i:>3} {r['name'][:26]:<26} {names.get(int(r.current_club_id), '?')[:20]:<20} "
            f"{r.sub_position[:19]:<19} {int(r.age):>3} {r.value_eur / 1e6:>7.0f}m "
            f"{int(r.overall):>4} {int(r.potential):>4}  {int(r.att):>3} {int(r.pas):>3} "
            f"{int(r['def']):>3} {int(r.phy):>3} {int(r.gk):>3}")

    log("\n  Top 10 goalkeepers")
    gks = m[m.sub_position == "Goalkeeper"].sort_values(["overall", "value_eur"], ascending=False).head(10)
    for i, (_, r) in enumerate(gks.iterrows(), 1):
        log(f"  {i:>3} {r['name'][:26]:<26} {names.get(int(r.current_club_id), '?')[:20]:<20} "
            f"{int(r.age):>3} {r.value_eur / 1e6:>6.0f}m  OVR {int(r.overall):>3}  GK {int(r.gk):>3}")

    log("\n  Premier League: no.1 keeper vs best outfield player")
    pl_ids_sorted = [c["id"] for c in sorted([c for c in club_out if c["league"] == "GB1"], key=lambda c: -c["reputation"])]
    gk_ovr, out_ovr = [], []
    for cid in pl_ids_sorted:
        sq = m[m.current_club_id == cid]
        gk = sq[sq.sub_position == "Goalkeeper"].sort_values("overall", ascending=False).head(1)
        of = sq[sq.sub_position != "Goalkeeper"].sort_values("overall", ascending=False).head(1)
        if gk.empty or of.empty:
            continue
        g, o = gk.iloc[0], of.iloc[0]
        gk_ovr.append(int(g.overall)); out_ovr.append(int(o.overall))
        log(f"      {names[cid][:22]:<22} GK {g['name'][:22]:<22} {int(g.overall):>3}   best outfield "
            f"{o['name'][:22]:<22} {int(o.overall):>3}   gap {int(o.overall) - int(g.overall):>+3}")
    log(f"      average no.1 keeper {np.mean(gk_ovr):.1f}  vs  best outfield {np.mean(out_ovr):.1f}  "
        f"(gap {np.mean(out_ovr) - np.mean(gk_ovr):.1f})")

    log("\n  Premier League clubs by average top-15 Overall")
    pl_rows = sorted([c for c in club_out if c["league"] == "GB1"], key=lambda c: -c["reputation"])
    for i, c in enumerate(pl_rows, 1):
        log(f"  {i:>3} {c['shortName']:<26} {c['reputation']:>5.1f}   budget "
            f"EUR {c['budget'] / 1e6:>6.1f}m   squad {c['squadSize']}")

    log("\n  Promotion pool clubs")
    for lg_id in LEAGUES:
        pool_lg = POOL_OF[lg_id]
        rows = sorted([c for c in club_out if c["league"] == pool_lg], key=lambda c: -c["reputation"])
        log(f"    {LEAGUE_NAMES[pool_lg]} (weakest {lg_id} club top-15 avg {weakest_by_league[lg_id]:.1f})")
        for c in rows:
            log(f"      {c['shortName']:<26} {c['reputation']:>5.1f}   squad {c['squadSize']}")

    log("\n  Players per league")
    for lgid, n in m.league.value_counts().reindex(LEAGUES).items():
        avg = m[m.league == lgid].overall.mean()
        log(f"      {lgid:<4} {LEAGUE_NAMES[lgid]:<16} {n:>5}   avg OVR {avg:.1f}")

    log("\n== 4. Draft-mode history (PL squads 2012/13 - 2025/26)")
    export_history(players_all, clubs_all, games, apps, m[m.league == "GB1"].overall.values)

    log(f"\nWrote {OUT_DIR / 'clubs.json'}")
    log(f"Wrote {OUT_DIR / 'players.json'}")
    log(f"Wrote {OUT_DIR / 'pl_2025_results.json'}")
    log(f"Wrote {OUT_DIR / 'league_tables_2025.json'}")
    log(f"Wrote {OUT_DIR / 'league_history.json'}")
    log(f"Wrote {OUT_DIR / 'league_targets.json'}")


if __name__ == "__main__":
    main()
