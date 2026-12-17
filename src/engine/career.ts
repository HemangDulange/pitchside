// New game setup, player values, aging, youth intake, contracts, relegation and season rollover.
import { autoPick, bestFormation } from './ai';
import {
  CAREER, DEFAULT_TACTICS, DIFFICULTY, FOREIGN, FORM, OUTFIELD_GK_BASE, SUB_NOISE, SUB_TEMPLATES, TRANSFERS, VALUE, WAGES,
  YOUTH_POSITION_WEIGHTS,
} from './config';
import { activeEuro, clSlotDate, clStageReached, createEuro, EURO_COMPS, euroState, qualifyForEurope, setEuroState, tablesFromStatic } from './europe';
import { archiveSeason, emptyRecords, managerFromHistory, newManager } from './history';
import {
  LEAGUE_INFO, TOP_LEAGUES, createForeignLeagues, relegationSpots, tableOf, finishForeignLeagues, foreignPrizeMoney, foreignRelegation, isTopLeague,
  mainAsLeague, mainLeagueFixtures, newForeignSeason, playForeignRound, recordLeagueHistory, setMainLeague,
} from './leagues';
import { youthName } from './names';
import { activeCups, createCups, cupStageReached } from './cups';
import type { SuperCupSeed } from './cups';
import { seasonDates } from './fixtures';
import { autoSetPieces } from './setpieces';
import { aiStrengthenClub } from './transfers';
import { addAlert } from './alerts';
import { assignWages, updateWageBudgets, wageBills, wageFor } from './contracts';
import { closeSpells, endLoans } from './loans';
import { createManagers, releaseHeldJobs, userTakesJob } from './managers';
import { openRegistration, signFreeAgentWage, trimAiSquads } from './squads';
import { ensureBooks, openBooks } from './finances';
import { computeRealForm } from './form';
import { compactSave, keepLine, retirePlayer } from './compact';
import { makeSponsorOffers } from './business';
import { SUB_GROUP } from './positions';
import { hashSeed, mulberry32 } from './rng';
import type { Rng } from './rng';
import {
  DEFAULT_DIFFICULTY, mainLeague, seasonGames, computeTable, difficultyOf, emptyClFields, tieRule, emptySeasonStats, expectedPosition, leagueTable, squadsByClub,
} from './season';
import type {
  ClubState, Difficulty, GameMode, GameState, LeagueId, PlayerData, PlayerState, PosGroup, ProgressionChange,
  RolloverReport, SetPieces, StartMode, StaticData, SubPosition, ValueModel,
} from './types';

export const SAVE_VERSION = 12;
export const FIRST_SEASON = 2026;

// ------------------------------------------------------------------ values
export const VALUE_FEATURES = ['intercept', 'OVR', 'age', 'age^2', 'POT-OVR'];

function valueFeatures(ovr: number, age: number, pot: number): number[] {
  const a = Math.min(VALUE.ageClamp[1], Math.max(VALUE.ageClamp[0], age));
  return [1, ovr, a, a * a, Math.max(0, pot - ovr)];
}

/** Solve A x = b (small dense system) by Gaussian elimination with partial pivoting. */
function solve(A: number[][], b: number[]): number[] {
  const n = b.length;
  const M = A.map((row, i) => [...row, b[i]]);
  for (let c = 0; c < n; c++) {
    let piv = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[piv][c])) piv = r;
    [M[c], M[piv]] = [M[piv], M[c]];
    for (let r = c + 1; r < n; r++) {
      const f = M[r][c] / M[c][c];
      for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k];
    }
  }
  const x = new Array(n).fill(0);
  for (let r = n - 1; r >= 0; r--) {
    let s = M[r][n];
    for (let k = r + 1; k < n; k++) s -= M[r][k] * x[k];
    x[r] = s / M[r][r];
  }
  return x;
}

/** Least-squares fit of log10(value) on OVR, age, age^2 and (POT - OVR) using real Transfermarkt values. */
export function fitValueModel(players: { value: number; valueEstimated: boolean; league: string; ovr: number; age: number; pot: number }[]): ValueModel {
  const pts = players.filter((p) => !p.valueEstimated && p.value > 0 && isTopLeague(p.league));
  const k = VALUE_FEATURES.length;
  const XtX = Array.from({ length: k }, () => new Array(k).fill(0));
  const Xty = new Array(k).fill(0);
  for (const p of pts) {
    const x = valueFeatures(p.ovr, p.age, p.pot);
    const y = Math.log10(p.value);
    for (let i = 0; i < k; i++) {
      Xty[i] += x[i] * y;
      for (let j = 0; j < k; j++) XtX[i][j] += x[i] * x[j];
    }
  }
  const coef = solve(XtX, Xty);
  let ssRes = 0, ssTot = 0, mean = 0;
  for (const p of pts) mean += Math.log10(p.value);
  mean /= pts.length;
  for (const p of pts) {
    const x = valueFeatures(p.ovr, p.age, p.pot);
    const pred = x.reduce((s, xi, i) => s + xi * coef[i], 0);
    const y = Math.log10(p.value);
    ssRes += (y - pred) ** 2;
    ssTot += (y - mean) ** 2;
  }
  return { coef, n: pts.length, r2: 1 - ssRes / ssTot };
}

export function modelValue(model: ValueModel, ovr: number, age: number, pot: number): number {
  const x = valueFeatures(ovr, age, pot);
  const v = Math.pow(10, x.reduce((s, xi, i) => s + xi * model.coef[i], 0));
  return Math.min(VALUE.maxValue, Math.max(VALUE.minValue, Math.round(v / 50_000) * 50_000));
}

/** Upgrade saves from older versions. */
export function migrateGame(game: GameState, data: StaticData): GameState {
  const vm = game.valueModel as unknown as Partial<ValueModel>;
  if (!vm || !Array.isArray(vm.coef)) game.valueModel = fitValueModel(data.players);
  if (!game.jobOffers) game.jobOffers = [];
  // v3: Champions League (starts next season for saves made before it existed)
  if (game.cl === undefined) game.cl = null;
  if (!game.clHistory) game.clHistory = [];
  for (const id in game.players) {
    const p = game.players[id];
    if (!p.clStats) Object.assign(p, emptyClFields());
  }
  // v4: the other top divisions play week by week. Older saves get the new promotion-pool clubs
  // (and their players), this season's fixtures, and the rounds already gone are played instantly.
  if (!game.leagues) {
    for (const c of data.clubs) {
      if (game.clubs[c.id]) continue;
      game.clubs[c.id] = clubFromData(c);
      for (const p of data.players) if (p.clubId === c.id && !game.players[p.id]) game.players[p.id] = toPlayerState(p);
    }
    game.leagues = createForeignLeagues(game);
    for (let r = 0; r < game.currentRound; r++) playForeignRound(game, r, true);
  }
  if (!game.leagueHistory) game.leagueHistory = [];
  if (!game.playoffs) game.playoffs = [];
  if (!game.difficulty) game.difficulty = { ...DEFAULT_DIFFICULTY };
  // v5: history and records start now; the manager's career is rebuilt from the season summaries
  if (!game.records) game.records = emptyRecords();
  if (!game.seasonTables) game.seasonTables = [];
  if (!game.awardsHistory) game.awardsHistory = [];
  if (game.predictions === undefined) game.predictions = null;
  if (!game.manager) game.manager = managerFromHistory(game);
  // v7: Europa League and Conference League (they start next season for older saves)
  if (game.uel === undefined) game.uel = null;
  if (game.uecl === undefined) game.uecl = null;
  if (!game.cupHistory) game.cupHistory = {};
  for (const id in game.players) {
    const p = game.players[id];
    if (!p.cupStats) { p.cupStats = {}; p.cupYellows = {}; p.cupBans = {}; }
  }
  // v8: domestic cups (from next season) and the calendar with a league-free FA Cup weekend:
  // this season's dates are redrawn from the new calendar (results are untouched)
  if ((game.version ?? 0) < 8) {
    if (game.cups === undefined) game.cups = {};
    const dates = seasonDates(game.season);
    for (const f of game.fixtures) if (dates[f.round]) f.date = dates[f.round];
    for (const lg of game.leagues ?? []) for (const f of lg.fixtures) if (dates[f.round]) f.date = dates[f.round];
    for (const cl of activeEuro(game)) for (const f of cl.fixtures) f.date = clSlotDate(cl.season, f.slot, cl.comp ?? 'ucl');
    game.clock = undefined;
  }
  // v9: the user's division can be any of the seven (older saves: the Premier League); the other
  // countries' cups start next season
  if (!game.leagueId) game.leagueId = 'GB1';
  // v10: wages and wage budgets, AI managers, alerts, talks and the Sim options. The super cups and
  // the new loan rules start with the next season (this season's cups stay as they are).
  if ((game.version ?? 0) < 10) {
    game.finance = { ...game.finance, wageShift: game.finance.wageShift ?? 0, wageWarned: false };
    assignWages(game);
    if (!game.managers) createManagers(game);
    game.alerts ??= [];
    game.talks ??= {};
    game.options ??= { stopBeforeBig: true };
    for (const id in game.players) {
      const p = game.players[id];
      if (p.loanFrom && !p.loan) {
        p.loan = { from: p.loanFrom, to: p.clubId, role: 'regular', wageShare: 0.75, until: 'summer', half: false, ovrStart: p.ovr, season: game.season, recallable: false };
      }
    }
    expiringAlert(game);
  }
  // v11: club finances (the books start now: a save mid-season gets a part season) and the squad
  // limits (registration happens when the next window closes)
  if ((game.version ?? 0) < 11) {
    ensureBooks(game);
    game.lossSeasons ??= 0;
  }
  // v12: stadium capacities (stadium upgrades), real recent form for a game still in its first
  // seasons; sponsor offers come with the next season's books
  if ((game.version ?? 0) < 12) {
    const seats = new Map(data.clubs.map((c) => [c.id, c.stadiumSeats ?? null]));
    for (const c of Object.values(game.clubs)) if (c.stadiumSeats === undefined) c.stadiumSeats = seats.get(c.id) ?? null;
    if (game.start === 'existing' && (game.seasonNo ?? 1) <= FORM.decay.length && !game.realForm) game.realForm = computeRealForm(data, game.clubs);
    // a save in the summer gets this season's sponsor offers now (mid-season: from next summer)
    if (game.phase === 'preseason' && game.currentRound === 0 && !game.sponsorOffers && game.finance.ledger) makeSponsorOffers(game);
    // long careers: old seasons and old transfers compacted (retired players are kept from now on)
    compactSave(game);
  }
  // v6: scouting shortlist; set-piece takers and captain (auto-picked from the current XI)
  if (!game.shortlist) game.shortlist = [];
  if (!game.userSetup.setPieces) game.userSetup.setPieces = suggestSetPieces(game);
  game.version = SAVE_VERSION;
  return game;
}

export function contractYearsFrom(contractUntil: string | null, season: number): number {
  if (!contractUntil) return 1;
  const y = Number(contractUntil.slice(0, 4));
  const m = Number(contractUntil.slice(5, 7));
  return Math.max(1, y - season + (m > 6 ? 1 : 0));
}

// ------------------------------------------------------------------ sub-ratings for generated players
export function subRatingsFor(ovr: number, sub: SubPosition, rng: Rng) {
  const t = SUB_TEMPLATES[sub];
  const n = () => rng.int(-SUB_NOISE, SUB_NOISE);
  const c = (x: number) => Math.max(1, Math.min(99, Math.round(x)));
  return {
    att: c(ovr + t[0] + n()),
    pas: c(ovr + t[1] + n()),
    def: c(ovr + t[2] + n()),
    phy: c(ovr + t[3] + n()),
    gk: c(t[4] === null ? OUTFIELD_GK_BASE + n() : ovr + t[4] + n()),
  };
}

// ------------------------------------------------------------------ new game
export interface NewGameOptions {
  mode: GameMode;
  start: StartMode;
  relegation: boolean;
  userClubId: number;
  seed?: number;
  difficulty?: Difficulty;
}

function toPlayerState(p: PlayerData): PlayerState {
  return {
    id: p.id, name: p.name, clubId: p.clubId, age: p.age, dob: p.dob, pos: p.pos, sub: p.sub,
    foot: p.foot, height: p.height, nation: p.nation, img: p.img,
    ovr: p.ovr, pot: p.pot, att: p.att, pas: p.pas, def: p.def, phy: p.phy, gk: p.gk,
    value: p.value, contractYears: contractYearsFrom(p.contractUntil, FIRST_SEASON),
    fitness: 100, form: [], injuryWeeks: 0, injury: null, suspension: 0, seasonYellows: 0,
    loanFrom: null, listed: false, youth: p.youth, season: emptySeasonStats(), prevSeasonMinutes: 0, ...emptyClFields(),
  };
}

function clubFromData(c: StaticData['clubs'][number]): ClubState {
  return {
    id: c.id, name: c.name, shortName: c.shortName, code: c.code, league: c.league,
    badge: c.badge, stadium: c.stadium, stadiumSeats: c.stadiumSeats ?? null, budget: c.budget, reputation: c.reputation,
  };
}

export function newGame(data: StaticData, opts: NewGameOptions): GameState {
  const seed = opts.seed ?? Math.floor(Math.random() * 2 ** 31);
  const clubs: Record<number, ClubState> = {};
  for (const c of data.clubs) clubs[c.id] = clubFromData(c);
  const difficulty = opts.difficulty ?? { ...DEFAULT_DIFFICULTY };
  clubs[opts.userClubId].budget = Math.round((clubs[opts.userClubId].budget * difficulty.budgetMult) / 500_000) * 500_000;
  const players: Record<number, PlayerState> = {};
  for (const p of data.players) players[p.id] = toPlayerState(p);
  // the user's division: the league of the chosen club (any of the seven)
  const leagueId = (clubs[opts.userClubId]?.league && isTopLeague(clubs[opts.userClubId].league) ? clubs[opts.userClubId].league : 'GB1') as LeagueId;
  const leagueClubIds = data.clubs.filter((c) => c.league === leagueId).map((c) => c.id);
  const poolClubIds = data.clubs.filter((c) => c.league === LEAGUE_INFO[leagueId].pool).map((c) => c.id);

  const state: GameState = {
    version: SAVE_VERSION,
    mode: opts.mode,
    start: opts.start,
    relegation: opts.relegation,
    userClubId: opts.userClubId,
    season: FIRST_SEASON,
    seasonNo: 1,
    phase: 'preseason',
    currentRound: 0,
    expectedPos: 0,
    clubs,
    players,
    leagueClubIds,
    poolClubIds,
    leagueId,
    fixtures: [],
    userSetup: { formation: '4-3-3', lineup: [], bench: [], tactics: { ...DEFAULT_TACTICS } },
    transferLog: [],
    negotiations: {},
    offers: [],
    finance: { startBudget: clubs[opts.userClubId].budget, sales: 0, purchases: 0 },
    history: [],
    lastRollover: null,
    lastMatch: null,
    news: [],
    nextPlayerId: 10_000_000,
    valueModel: fitValueModel(data.players),
    seed,
    aiWindowDone: { summer: false, january: false },
    jobOffers: [],
    cl: null,
    uel: null,
    uecl: null,
    cupHistory: {},
    clHistory: [],
    leagues: [],
    leagueHistory: [],
    playoffs: [],
    difficulty,
    records: emptyRecords(),
    seasonTables: [],
    awardsHistory: [],
    predictions: null,
    shortlist: [],
  };
  state.fixtures = mainLeagueFixtures(state, leagueId, leagueClubIds, FIRST_SEASON);
  state.manager = newManager(state);
  // real recent form of the clubs (fades over the first seasons; real squads only)
  if (opts.start === 'existing') state.realForm = computeRealForm(data, clubs);
  state.leagues = createForeignLeagues(state);
  state.expectedPos = expectedPosition(state, opts.userClubId);
  // 2026/27 Champions League, Europa League and Conference League from the real 2025/26 final tables
  const tables = tablesFromStatic(data.tables2025);
  if (Object.keys(tables).length) {
    const q = qualifyForEurope(state, tables);
    for (const comp of EURO_COMPS) setEuroState(state, comp, createEuro(state, comp, q[comp], seed));
  }
  // the domestic cups (after Europe: League Cup entry depends on it) and the super cups, whose
  // entrants come from the real 2025/26 tables (cup winners are not in the data: see superCupEntrants)
  createCups(state, { tables, cups: {}, ucl: null, uel: null });
  assignWages(state);
  createManagers(state);
  openBooks(state, 0);
  state.financeHistory = [];
  state.alerts = [];
  state.talks = {};
  state.options = { stopBeforeBig: true };
  resetUserSetup(state);
  expiringAlert(state);
  return state;
}

export function resetUserSetup(state: GameState, keepTactics = true): void {
  const squad = Object.values(state.players).filter((p) => p.clubId === state.userClubId);
  const formation = keepTactics && state.userSetup.lineup.length ? state.userSetup.formation : bestFormation('balanced', squad);
  const { lineup, bench } = autoPick(formation, squad);
  const prev = state.userSetup.setPieces;
  state.userSetup = {
    formation,
    lineup,
    bench,
    tactics: keepTactics ? state.userSetup.tactics : { ...DEFAULT_TACTICS },
  };
  // keep the user's set-piece choices for players still at the club; auto-pick the rest
  const auto = suggestSetPieces(state);
  const stays = (id: number | null | undefined) => id != null && state.players[id]?.clubId === state.userClubId;
  state.userSetup.setPieces = keepTactics && prev
    ? {
      penalty: stays(prev.penalty) ? prev.penalty : auto.penalty,
      freeKick: stays(prev.freeKick) ? prev.freeKick : auto.freeKick,
      corner: stays(prev.corner) ? prev.corner : auto.corner,
      captain: stays(prev.captain) ? prev.captain : auto.captain,
    }
    : auto;
}

/** Auto-picked takers and captain from the user's starting XI (the whole squad if no XI yet). */
export function suggestSetPieces(state: GameState): SetPieces {
  const xi = state.userSetup.lineup.filter((id): id is number => id != null).map((id) => state.players[id]).filter(Boolean);
  const pool = xi.length ? xi : Object.values(state.players).filter((p) => p.clubId === state.userClubId);
  return autoSetPieces(pool);
}

// ------------------------------------------------------------------ youth
export function makeYouthPlayer(state: GameState, clubId: number, rng: Rng, forcedSub?: SubPosition): PlayerState {
  const club = state.clubs[clubId];
  const sub = forcedSub ?? YOUTH_POSITION_WEIGHTS[rng.weighted(YOUTH_POSITION_WEIGHTS.map((w) => w[1]))][0];
  const wonder = rng.chance(CAREER.wonderkidChance);
  const ovr = wonder ? rng.int(CAREER.wonderkidOvr[0], CAREER.wonderkidOvr[1]) : rng.int(CAREER.youthOvr[0], CAREER.youthOvr[1]);
  const pot = wonder
    ? rng.int(CAREER.wonderkidPot[0], CAREER.wonderkidPot[1])
    : Math.min(CAREER.youthPotentialCap, ovr + rng.int(CAREER.youthPotentialGap[0], CAREER.youthPotentialGap[1]));
  const age = rng.int(CAREER.youthAge[0], CAREER.youthAge[1]);
  const { name, nation } = youthName(club.league as LeagueId, rng);
  const id = state.nextPlayerId++;
  const year = state.season - age;
  const dob = `${year}-${String(rng.int(1, 12)).padStart(2, '0')}-${String(rng.int(1, 28)).padStart(2, '0')}`;
  return {
    id, name, clubId, age, dob, pos: SUB_GROUP[sub], sub,
    foot: rng.chance(0.25) ? 'left' : 'right', height: rng.int(168, 194), nation, img: null,
    ovr, pot, ...subRatingsFor(ovr, sub, rng),
    value: modelValue(state.valueModel, ovr, age, pot), contractYears: 3,
    fitness: 100, form: [], injuryWeeks: 0, injury: null, suspension: 0, seasonYellows: 0,
    loanFrom: null, listed: false, youth: true, season: emptySeasonStats(), prevSeasonMinutes: 0, ...emptyClFields(),
  };
}

/** Generated senior player (used to keep AI squads at a playable size). */
function makeSeniorPlayer(state: GameState, clubId: number, sub: SubPosition, rng: Rng): PlayerState {
  const club = state.clubs[clubId];
  const ovr = Math.max(50, Math.round(club.reputation - rng.range(5, 10)));
  const age = rng.int(23, 30);
  const { name, nation } = youthName(club.league as LeagueId, rng);
  const id = state.nextPlayerId++;
  return {
    id, name, clubId, age, dob: `${state.season - age}-${String(rng.int(1, 12)).padStart(2, '0')}-${String(rng.int(1, 28)).padStart(2, '0')}`,
    pos: SUB_GROUP[sub], sub, foot: rng.chance(0.25) ? 'left' : 'right', height: rng.int(170, 193), nation, img: null,
    ovr, pot: ovr, ...subRatingsFor(ovr, sub, rng),
    value: modelValue(state.valueModel, ovr, age, ovr), contractYears: rng.int(1, 3),
    fitness: 100, form: [], injuryWeeks: 0, injury: null, suspension: 0, seasonYellows: 0,
    loanFrom: null, listed: false, youth: false, season: emptySeasonStats(), prevSeasonMinutes: 0, ...emptyClFields(),
  };
}

const MIN_BY_GROUP: [PosGroup, number, SubPosition[]][] = [
  ['Goalkeeper', 2, ['Goalkeeper']],
  ['Defender', 7, ['Centre-Back', 'Left-Back', 'Right-Back', 'Centre-Back']],
  ['Midfield', 6, ['Central Midfield', 'Defensive Midfield', 'Attacking Midfield']],
  ['Attack', 4, ['Centre-Forward', 'Left Winger', 'Right Winger']],
];

/**
 * Keep every AI club playable: minimum squad size and position counts.
 * Free agents near the club's level are signed first; otherwise generated players fill the gap.
 */
export function ensureSquadMinimums(state: GameState, rng: Rng): number {
  const squads = squadsByClub(state);
  const free = Object.values(state.players).filter((p) => !p.clubId);
  let added = 0;
  for (const cidStr of Object.keys(state.clubs)) {
    const cid = Number(cidStr);
    if (state.clubs[cid].minnow) continue;   // generated cup clubs have no squad
    const isUser = cid === state.userClubId;
    const club = state.clubs[cid];
    const sq = squads.get(cid) ?? [];
    const sign = (sub: SubPosition, group: PosGroup) => {
      // the user's club only gets academy call-ups, never automatic signings
      const fi = isUser ? -1 : free.findIndex((p) => SUB_GROUP[p.sub] === group && Math.abs(p.ovr - (club.reputation - 5)) <= 6);
      let p: PlayerState;
      if (isUser) {
        p = makeYouthPlayer(state, cid, rng, sub);
        state.players[p.id] = p;
        state.news.unshift({ season: state.season, round: 0, text: `Academy call-up: ${p.name} (${p.sub}, ${p.ovr}) joins the first-team squad to make up the numbers.` });
      } else if (fi >= 0) {
        p = free.splice(fi, 1)[0];
        p.clubId = cid;
        p.contractYears = rng.int(1, 3);
        signFreeAgentWage(state, p, cid);
        state.transferLog.push({ season: state.season, window: 'rollover', pid: p.id, name: p.name, from: 0, to: cid, fee: 0, type: 'free', user: false });
      } else {
        p = makeSeniorPlayer(state, cid, sub, rng);
        state.players[p.id] = p;
      }
      sq.push(p);
      added++;
    };
    for (const [group, min, subs] of MIN_BY_GROUP) {
      let have = sq.filter((p) => SUB_GROUP[p.sub] === group).length;
      let k = 0;
      while (have < min) { sign(subs[k++ % subs.length], group); have++; }
    }
    const order: [PosGroup, SubPosition][] = [['Defender', 'Centre-Back'], ['Midfield', 'Central Midfield'], ['Attack', 'Centre-Forward'], ['Defender', 'Right-Back'], ['Midfield', 'Defensive Midfield'], ['Attack', 'Left Winger']];
    let k = 0;
    while (sq.length < (isUser ? CAREER.userMinSquad : TRANSFERS.aiMinSquad)) {
      const [g, sub] = order[k++ % order.length];
      sign(sub, g);
    }
  }
  return added;
}

// ------------------------------------------------------------------ progression
function growthRate(age: number): number {
  for (const g of CAREER.growthRateByAge) if (age <= g.maxAge) return g.rate;
  return 0;
}

function declineFor(age: number): { mean: number; spread: number } {
  let d = { mean: 0, spread: 0 };
  for (const x of CAREER.declineByAge) if (age >= x.minAge) d = { mean: x.mean, spread: x.spread };
  return d;
}

function retireProb(age: number): number {
  let p = 0;
  for (const r of CAREER.retirement) if (age >= r.age) p = r.p;
  return p;
}

/** Yearly progression. Returns the change in Overall. */
export function progressPlayer(p: PlayerState, minutesShare: number, rng: Rng): number {
  const mf = CAREER.minutesFactorFloor + (1 - CAREER.minutesFactorFloor)
    * Math.min(1, minutesShare / CAREER.minutesShareForFull);
  let delta = 0;
  const gap = Math.max(0, p.pot - p.ovr);
  const rate = growthRate(p.age);
  if (rate > 0 && gap > 0) {
    delta += gap * rate * mf + rng.normal(0, CAREER.progressionNoise * 0.6);
  }
  const dec = declineFor(p.age);
  if (p.age >= CAREER.declineByAge[0].minAge) delta += rng.normal(dec.mean, dec.spread);
  else if (rate === 0 || gap === 0) delta += rng.normal(0, 0.8);
  const d = Math.round(delta);
  const old = p.ovr;
  p.ovr = Math.max(40, Math.min(95, p.ovr + d));
  const real = p.ovr - old;
  const c = (x: number) => Math.max(1, Math.min(99, x));
  p.att = c(p.att + real);
  p.pas = c(p.pas + real);
  p.def = c(p.def + real);
  p.phy = c(p.phy + real - (p.age >= CAREER.phyExtraDeclineFromAge ? 1 : 0));
  if (p.sub === 'Goalkeeper') p.gk = c(p.gk + real);
  if (p.age >= 24) p.pot = Math.max(p.ovr, Math.min(p.pot, p.ovr + Math.max(0, 27 - p.age) * 2));
  else p.pot = Math.max(p.pot, p.ovr);
  return real;
}

// ------------------------------------------------------------------ rollover
/** League games a club played this season (0 for a promotion-pool club: it plays no fixtures). */
function leagueGamesOf(state: GameState, clubId: number): number {
  if (state.leagueClubIds.includes(clubId)) return seasonGames(state);
  for (const lg of state.leagues) if (lg.clubIds.includes(clubId)) return (lg.clubIds.length - 1) * 2;
  return seasonGames(state);
}

function prizeMoney(pos: number): number {
  return Math.max(0, CAREER.prizeMoneyFirst - CAREER.prizeMoneyStep * (pos - 1));
}

/** League prize money for your final position (the same as next summer's budget gets). */
export function userLeaguePrize(state: GameState, pos: number): number {
  const lg = mainLeague(state);
  return lg === 'GB1' ? prizeMoney(pos) : foreignPrizeMoney(pos, lg);
}

/**
 * Season rollover (career mode). Call after the season summary has been pushed to history.
 * Mutates the state and returns a report for the rollover screen.
 */
export function rolloverSeason(state: GameState): RolloverReport {
  const rng = mulberry32(hashSeed(state.seed, 'rollover', state.season));
  const from = state.season;
  const summary = state.history[state.history.length - 1];
  const table = summary?.table ?? leagueTable(state);
  const report: RolloverReport = {
    fromSeason: from, toSeason: from + 1, retirements: [], risers: [], fallers: [], userChanges: [],
    youth: [], expired: [], loanReturns: [],
    budget: { base: 0, prize: 0, europe: 0, netSales: 0, total: 0 }, relegated: [], promoted: [],
    leagues: [], europe: null,
  };

  // an approach left unanswered lapses: the job goes to an AI manager
  if (state.phase !== 'sacked' && (state.heldVacancies?.length ?? 0) > 0 && state.jobOffers.length) declineJob(state);
  // 0. Europe: finish the books on this season's Champions League and decide next season's 36
  //    qualifiers from the final tables of all seven leagues (before relegation changes them)
  finishForeignLeagues(state);
  recordLeagueHistory(state);
  if (state.archivedSeason !== state.season) archiveSeason(state);
  const foreignTables: Partial<Record<LeagueId, number[]>> = {};
  const leagueGames = new Map<number, number>();
  const foreignPos = new Map<number, number>();
  const foreignLeagueOf = new Map<number, LeagueId>();
  for (const id of state.leagueClubIds) leagueGames.set(id, seasonGames(state));
  for (const lg of state.leagues) {
    const order = computeTable(lg.fixtures, lg.clubIds, state.clubs, tieRule(lg.id)).map((r) => r.clubId);
    foreignTables[lg.id] = order;
    order.forEach((id, i) => {
      foreignPos.set(id, i + 1);
      foreignLeagueOf.set(id, lg.id);
      leagueGames.set(id, (lg.clubIds.length - 1) * 2);
    });
  }
  // prize money from every European competition this season goes into next season's budget
  const clEarnings: Record<number, number> = {};
  for (const cl of [...activeEuro(state), ...activeCups(state)]) for (const [id, v] of Object.entries(cl.earnings)) clEarnings[Number(id)] = (clEarnings[Number(id)] ?? 0) + v;
  // domestic cups: winners into the history, the summer report
  report.cups = activeCups(state).map((c) => {
    if (c.winner && c.runnerUp) (state.cupHistory ??= {})[c.comp] = [...(state.cupHistory?.[c.comp] ?? []), { season: from, winner: c.winner, runnerUp: c.runnerUp, userStage: cupStageReached(c, state.userClubId) }];
    return { comp: c.comp, winner: c.winner, runnerUp: c.runnerUp, userStage: cupStageReached(c, state.userClubId) };
  });
  const plOrder = table.map((r) => r.clubId);
  const nextEuro = qualifyForEurope(state, { ...foreignTables, [mainLeague(state)]: plOrder });
  // next season's super cups: this season's final tables, cup finalists and European winners
  const superSeed: SuperCupSeed = {
    tables: { ...foreignTables, [mainLeague(state)]: plOrder },
    cups: Object.fromEntries((report.cups ?? []).filter((c) => c.winner && c.runnerUp).map((c) => [c.comp, { winner: c.winner!, runnerUp: c.runnerUp! }])),
    ucl: euroState(state, 'ucl')?.winner ?? null,
    uel: euroState(state, 'uel')?.winner ?? null,
  };
  const nextClClubs = nextEuro.ucl;
  {
    const comps: NonNullable<RolloverReport['europe']>['comps'] = [];
    for (const comp of EURO_COMPS) {
      const cl = euroState(state, comp);
      const final = cl?.ties.find((t) => t.stage === 'final');
      const userStage = cl ? clStageReached(cl, state.userClubId) : null;
      if (cl?.winner && final) {
        const entry = { season: from, winner: cl.winner, runnerUp: final.high === cl.winner ? final.low : final.high, userStage };
        if (comp === 'ucl') state.clHistory.push(entry);
        else (state.cupHistory ??= {})[comp] = [...(state.cupHistory?.[comp] ?? []), entry];
      }
      comps!.push({
        comp, winner: cl?.winner ?? null, userStage,
        qualifiers: nextEuro[comp].filter((id) => state.leagueClubIds.includes(id)),
      });
    }
    report.europe = {
      winner: state.cl?.winner ?? null, userStage: state.cl ? clStageReached(state.cl, state.userClubId) : null,
      champions: [{ league: mainLeague(state), clubId: plOrder[0] }, ...Object.entries(foreignTables).map(([lg, ids]) => ({ league: lg as LeagueId, clubId: ids![0] }))]
        .sort((a, b) => TOP_LEAGUES.indexOf(a.league) - TOP_LEAGUES.indexOf(b.league)),
      plQualifiers: nextClClubs.filter((id) => state.leagueClubIds.includes(id)),
      userQualified: nextClClubs.includes(state.userClubId),
      comps,
      userNext: EURO_COMPS.find((c) => nextEuro[c].includes(state.userClubId)) ?? null,
    };
  }
  // 1. relegation / promotion in all seven divisions, the user's own included, each with its own
  //    rules (relegation places, play-offs). A pool club the user has just taken over goes up first.
  const oldMain = mainLeague(state);
  report.league = oldMain;
  const mainRec = mainAsLeague(state);
  const userLg = state.clubs[state.userClubId]?.league;
  const forceUp = userLg && LEAGUE_INFO[userLg]?.parent ? state.userClubId : null;
  const moves = foreignRelegation(state, rng, state.relegation, [mainRec, ...state.leagues], forceUp);
  state.leagueClubIds = mainRec.clubIds;
  state.poolClubIds = mainRec.poolIds;
  report.leagues = moves.slice(1);
  report.relegated = moves[0].relegated;
  report.promoted = moves[0].promoted;
  if (summary) summary.promoted = moves[0].promoted;
  const foreignPromoted = new Set(report.leagues.flatMap((l) => l.promoted));
  // next season's division follows the user's club (a job abroad, or a promoted pool club)
  {
    const lg = state.clubs[state.userClubId].league;
    const target = isTopLeague(lg) ? lg : LEAGUE_INFO[lg]?.parent ?? oldMain;
    if (target !== oldMain) setMainLeague(state, target);
  }

  // 2. loans return: each loanee's minutes share at the loan club (x the league's quality) is his
  //    progression share this summer (loans.ts)
  const loanShare = endLoans(state, (cid) => leagueGamesOf(state, cid));
  for (const id in state.players) {
    const p = state.players[id];
    if (p.loanFrom) {
      const user = p.loanFrom === state.userClubId || p.clubId === state.userClubId;
      if (user) report.loanReturns.push({ pid: p.id, name: p.name });
      state.transferLog.push({ season: from, window: 'rollover', pid: p.id, name: p.name, from: p.clubId, to: p.loanFrom, fee: 0, type: 'loan-return', user });
      p.clubId = p.loanFrom;
      p.loanFrom = null;
      p.prevSeasonMinutes = -1; // marks "played on loan" (share from loanShare)
    }
  }

  // 3. progression + aging
  const squads = squadsByClub(state);
  const rankIn = new Map<number, number>();
  for (const [, sq] of squads) {
    [...sq].sort((a, b) => b.ovr - a.ovr).forEach((p, i) => rankIn.set(p.id, i + 1));
  }
  const league = new Set(state.leagueClubIds.concat(report.relegated));
  const changes: ProgressionChange[] = [];
  for (const id in state.players) {
    const p = state.players[id];
    if (!p.clubId) { p.age++; continue; }
    let share: number;
    if (p.prevSeasonMinutes === -1) share = loanShare.get(p.id) ?? 0.7;
    else if (league.has(p.clubId) || p.season.minutes > 0) share = Math.min(1, p.season.minutes / ((leagueGames.get(p.clubId) ?? 38) * 90));
    else {
      const r = rankIn.get(p.id) ?? 30;
      share = r <= 11 ? 0.75 : r <= 16 ? 0.45 : 0.15;
    }
    const before = p.ovr;
    progressPlayer(p, share, rng);
    p.age++;
    if (p.ovr !== before) {
      const ch = { pid: p.id, name: p.name, clubId: p.clubId, age: p.age, from: before, to: p.ovr };
      changes.push(ch);
      if (p.clubId === state.userClubId) report.userChanges.push(ch);
    }
    p.prevSeasonMinutes = p.season.minutes;
  }
  closeSpells(state, loanShare.keys());
  const leagueChanges = changes.filter((c) => league.has(c.clubId) || c.clubId === state.userClubId);
  report.risers = [...leagueChanges].sort((a, b) => (b.to - b.from) - (a.to - a.from)).slice(0, 10);
  report.fallers = [...leagueChanges].sort((a, b) => (a.to - a.from) - (b.to - b.from)).slice(0, 10);
  report.userChanges.sort((a, b) => (b.to - b.from) - (a.to - a.from));

  // 4. retirements (the records keep the ones in their lists: compact.ts)
  const keep = keepLine(state);
  for (const id of Object.keys(state.players)) {
    const p = state.players[Number(id)];
    if (rng.chance(retireProb(p.age))) {
      if (league.has(p.clubId) || p.clubId === state.userClubId) {
        report.retirements.push({ pid: p.id, name: p.name, clubId: p.clubId, age: p.age, ovr: p.ovr });
      }
      retirePlayer(state, p, keep);
    }
  }

  // 5. contracts
  const squads2 = squadsByClub(state);
  const rank2 = new Map<number, number>();
  for (const [, sq] of squads2) [...sq].sort((a, b) => b.ovr - a.ovr).forEach((p, i) => rank2.set(p.id, i + 1));
  const aiClubs = Object.keys(state.clubs).map(Number).filter((id) => id !== state.userClubId && !state.clubs[id].minnow);
  const bills = wageBills(state);
  const room = (cid: number, wage: number) => (bills.get(cid) ?? 0) + wage <= (state.clubs[cid].wageBudget ?? Infinity) * WAGES.aiSlack;
  for (const id in state.players) {
    const p = state.players[id];
    if (!p.clubId) continue;
    p.contractYears--;
    if (p.contractYears > 0) continue;
    // a free move agreed in the spring (pre-contract): to the user's club or an AI club
    const pc = p.preContract;
    if (pc?.status === 'agreed' && state.clubs[pc.clubId] && pc.clubId !== p.clubId) {
      const fromClub = p.clubId;
      if (fromClub === state.userClubId) report.expired.push({ pid: p.id, name: p.name, to: pc.clubId, pre: true });
      state.transferLog.push({ season: from, window: 'rollover', pid: p.id, name: p.name, from: fromClub, to: pc.clubId, fee: 0, type: 'free', user: fromClub === state.userClubId || pc.clubId === state.userClubId });
      bills.set(fromClub, (bills.get(fromClub) ?? 0) - (p.wage ?? 0));
      p.clubId = pc.clubId;
      p.wage = pc.wage ?? wageFor(state, p, pc.clubId);
      p.contractYears = pc.years ?? 2;
      bills.set(pc.clubId, (bills.get(pc.clubId) ?? 0) + p.wage);
      p.preContract = null;
      p.listed = false;
      continue;
    }
    p.preContract = null;
    if (p.clubId !== state.userClubId && p.age <= CAREER.aiRenewMaxAge && (rank2.get(p.id) ?? 99) <= CAREER.aiRenewSquadRank) {
      // AI renewal at the going rate (an ageing player may take a cut), if the wage bill allows it
      const wage = wageFor(state, p, p.clubId);
      if (room(p.clubId, wage - (p.wage ?? 0))) {
        bills.set(p.clubId, (bills.get(p.clubId) ?? 0) + wage - (p.wage ?? 0));
        p.wage = wage;
        p.contractYears = rng.int(CAREER.newContractYears[0], CAREER.newContractYears[1] - 1);
        continue;
      }
    }
    // leaves on a free: to a plausible club in another league that can pay him, or into free agency
    const candidates = aiClubs.filter((cid) => cid !== p.clubId && !league.has(cid)
      && Math.abs(state.clubs[cid].reputation - p.ovr) <= 6 && (squads2.get(cid)?.length ?? 0) < TRANSFERS.aiMaxSquad
      && room(cid, wageFor(state, p, cid)));
    const to = candidates.length && p.age <= 33 ? rng.pick(candidates) : 0;
    if (p.clubId === state.userClubId) report.expired.push({ pid: p.id, name: p.name, to });
    state.transferLog.push({ season: from, window: 'rollover', pid: p.id, name: p.name, from: p.clubId, to, fee: 0, type: 'free', user: p.clubId === state.userClubId });
    bills.set(p.clubId, (bills.get(p.clubId) ?? 0) - (p.wage ?? 0));
    p.clubId = to;
    p.contractYears = to ? rng.int(1, 3) : 0;
    p.wage = to ? wageFor(state, p, to) : 0;
    if (to) bills.set(to, (bills.get(to) ?? 0) + p.wage);
    p.listed = false;
  }

  // free agents who have nowhere to go retire after a year
  for (const id of Object.keys(state.players)) {
    const p = state.players[Number(id)];
    if (!p.clubId && (p.age >= 33 || p.ovr < 58)) retirePlayer(state, p, keep);
  }

  // 6. youth intake
  state.season = from + 1;
  for (const cidStr of Object.keys(state.clubs)) {
    const cid = Number(cidStr);
    if (state.clubs[cid].minnow) continue;
    const n = rng.int(CAREER.youthPerClub[0], CAREER.youthPerClub[1]);
    for (let i = 0; i < n; i++) {
      const y = makeYouthPlayer(state, cid, rng);
      state.players[y.id] = y;
      if (cid === state.userClubId) report.youth.push({ pid: y.id, name: y.name, ovr: y.ovr, pot: y.pot, sub: y.sub });
    }
  }

  // 7. AI squad limits (25 seniors, 32 in all: squads.ts)
  trimAiSquads(state, rng);

  ensureSquadMinimums(state, rng);

  // 8. values, reputations
  for (const id in state.players) {
    const p = state.players[id];
    const m = modelValue(state.valueModel, p.ovr, p.age, p.pot);
    p.value = Math.max(VALUE.minValue, Math.round((VALUE.yearlyBlendToModel * m + (1 - VALUE.yearlyBlendToModel) * p.value) / 50_000) * 50_000);
  }
  const squads4 = squadsByClub(state);
  for (const [cid, sq] of squads4) {
    const top = [...sq].sort((a, b) => b.ovr - a.ovr).slice(0, 15);
    if (top.length) state.clubs[cid].reputation = Math.round((top.reduce((s, p) => s + p.ovr, 0) / top.length) * 10) / 10;
  }

  // 9. budgets
  const posOf = new Map(table.map((r, i) => [r.clubId, i + 1]));
  for (const [cid, sq] of squads4) {
    const base = CAREER.budgetShareOfSquadValue * sq.reduce((s, p) => s + p.value, 0);
    const prize = posOf.has(cid) ? (oldMain === 'GB1' ? prizeMoney(posOf.get(cid)!) : foreignPrizeMoney(posOf.get(cid)!, oldMain))
      : foreignPos.has(cid) ? foreignPrizeMoney(foreignPos.get(cid)!, foreignLeagueOf.get(cid)) : 0;
    const europe = clEarnings[cid] ?? 0;
    let total = base + prize + europe;
    if (cid === state.userClubId) {
      const net = state.finance.sales - state.finance.purchases;
      // the board on last season's books (finances.ts): +/- half the difference from expectation
      const fin = state.financeHistory?.find((f) => f.season === from)?.budgetEffect ?? 0;
      total += net + fin;
      report.budget = {
        base: Math.round(base / 500_000) * 500_000,
        prize,
        europe,
        netSales: net,
        total: 0,
        finances: fin,
      };
    }
    if (report.promoted.includes(cid)) total += oldMain === 'GB1' ? CAREER.promotedBudgetBonus : FOREIGN.promotedBudgetBonus;
    if (foreignPromoted.has(cid)) total += FOREIGN.promotedBudgetBonus;
    if (cid === state.userClubId) total *= difficultyOf(state).budgetMult;
    total = Math.max(CAREER.minBudget, Math.round(total / 500_000) * 500_000);
    state.clubs[cid].budget = total;
    if (cid === state.userClubId) report.budget.total = total;
  }

  // promoted clubs strengthen with the parachute of their promotion bonus
  const allPromoted = [...report.promoted, ...foreignPromoted];
  for (const id of allPromoted) {
    if (id !== state.userClubId) aiStrengthenClub(state, id, CAREER.promotedSignings, rng);
  }
  for (const id of allPromoted) {
    const top = Object.values(state.players).filter((p) => p.clubId === id).sort((a, b) => b.ovr - a.ovr).slice(0, 15);
    if (top.length) state.clubs[id].reputation = Math.round((top.reduce((s, p) => s + p.ovr, 0) / top.length) * 10) / 10;
  }

  // 10. reset season state
  for (const id in state.players) {
    const p = state.players[id];
    p.season = emptySeasonStats();
    Object.assign(p, emptyClFields());
    p.seasonYellows = 0;
    p.suspension = 0;
    p.injuryWeeks = 0;
    p.injury = null;
    p.fitness = 100;
    p.form = [];
    p.listed = false;
  }
  state.seasonNo++;
  state.currentRound = 0;
  state.phase = 'preseason';
  state.fixtures = mainLeagueFixtures(state, mainLeague(state), state.leagueClubIds, state.season);
  newForeignSeason(state);
  state.negotiations = {};
  state.offers = [];
  state.aiWindowDone = { summer: false, january: false };
  // wages: budgets follow the new reputations; new and moved players get theirs; talks start afresh
  updateWageBudgets(state);
  assignWages(state);
  state.talks = {};
  state.finance = { startBudget: state.clubs[state.userClubId].budget, sales: 0, purchases: 0, wageShift: 0, wageWarned: false, severance: 0 };
  openBooks(state, 0);
  state.expectedPos = expectedPosition(state, state.userClubId);
  state.lastMatch = null;
  state.clock = undefined;
  for (const comp of EURO_COMPS) setEuroState(state, comp, createEuro(state, comp, nextEuro[comp].filter((id) => state.clubs[id]), state.seed));
  createCups(state, superSeed);
  resetUserSetup(state, true);
  // the limits again after the promoted clubs' signings and everyone getting a year older
  trimAiSquads(state, rng);
  expiringAlert(state);
  openRegistration(state);
  // long careers stay light: old seasons, old transfers and retired players compacted
  compactSave(state);
  state.lastRollover = report;
  return report;
}

// ------------------------------------------------------------------ sacking & job offers
/**
 * After a sacking: 2-3 offers from lower-half clubs of any of the seven divisions or promotion-pool
 * clubs (not the relegated sides), whose reputation is within CAREER.jobOfferRepRange of the
 * manager's reputation (MANAGER). Moving abroad is allowed. Falls back to the closest clubs.
 */
export function jobOffersAfterSacking(state: GameState, summary: { table: { clubId: number }[] }): number[] {
  const rng = mulberry32(hashSeed(state.seed, 'jobs', state.season));
  const old = state.clubs[state.userClubId];
  // any of the seven divisions: lower-half clubs (not the relegation places) and, with relegation on,
  // promotion-pool clubs (a pool club the manager joins goes up that summer)
  const candidates: number[] = [];
  for (const lg of TOP_LEAGUES) {
    const table = lg === mainLeague(state) ? summary.table.map((r) => r.clubId) : tableOf(state, lg).map((r) => r.clubId);
    const spots = state.relegation ? relegationSpots(lg) : 0;
    candidates.push(...table.slice(Math.floor(table.length / 2), table.length - spots));
    const pool = LEAGUE_INFO[lg].pool;
    if (state.relegation && pool) candidates.push(...Object.values(state.clubs).filter((c) => c.league === pool).map((c) => c.id));
  }
  const unique = [...new Set(candidates)].filter((id) => id !== old.id && !state.clubs[id]?.minnow);
  // offers come from clubs around the manager's reputation (MANAGER in config.ts)
  const managerRep = state.manager?.reputation ?? old.reputation;
  const centre = managerRep + DIFFICULTY.patience[difficultyOf(state).patience].offerRepShift;
  const dist = (id: number) => Math.abs(state.clubs[id].reputation - centre);
  let eligible = unique.filter((id) => dist(id) <= CAREER.jobOfferRepRange);
  if (eligible.length < 2) eligible = [...unique].sort((a, b) => dist(a) - dist(b)).slice(0, 2);
  const n = Math.min(eligible.length, rng.int(CAREER.jobOffers[0], CAREER.jobOffers[1]));
  return rng.shuffle([...eligible]).slice(0, n).sort((a, b) => state.clubs[b].reputation - state.clubs[a].reputation);
}

/** Take a job offer: same save, new club. Call rolloverSeason() afterwards. */
export function acceptJob(state: GameState, clubId: number): void {
  const old = state.clubs[state.userClubId];
  const club = state.clubs[clubId];
  const wasSacked = state.phase === 'sacked';
  state.userClubId = clubId;
  state.jobOffers = [];
  // the AI manager market: his job is yours (a fallback offer: he leaves), your old club and the
  // other held jobs get AI managers
  userTakesJob(state, clubId, old.id);
  for (const a of state.alerts ?? []) if (a.kind === 'approach') a.resolved = true;
  if (state.manager) {
    const open = state.manager.spells.find((s) => s.to === null);
    if (open) open.to = state.season;
    state.manager.spells.push({ clubId, from: state.season + 1, to: null });
  }
  state.phase = 'seasonEnd';
  state.finance = { startBudget: club.budget, sales: 0, purchases: 0 };
  state.offers = [];
  state.negotiations = {};
  for (const id in state.players) state.players[id].listed = false;
  state.userSetup = { formation: '4-3-3', lineup: [], bench: [], tactics: { ...DEFAULT_TACTICS } };
  state.news.unshift({ season: state.season, round: 38, text: wasSacked ? `After the sacking at ${old.shortName}, you are the new manager of ${club.shortName}.` : `You leave ${old.shortName} to become the new manager of ${club.shortName}.` });
}

/** Turn down an approach from another club (the job goes to an AI manager). */
export function declineJob(state: GameState): void {
  state.jobOffers = [];
  releaseHeldJobs(state);
  for (const a of state.alerts ?? []) if (a.kind === 'approach') a.resolved = true;
}

export function endCareer(state: GameState): void {
  state.jobOffers = [];
  releaseHeldJobs(state);
  state.phase = 'gameOver';
}

/** Start of a season: one note listing the user's players in the last year of their contract. */
export function expiringAlert(state: GameState): void {
  if (state.mode !== 'career') return;
  const last = Object.values(state.players).filter((p) => (p.clubId === state.userClubId && !p.loanFrom) || p.loanFrom === state.userClubId)
    .filter((p) => p.contractYears === 1).sort((a, b) => b.ovr - a.ovr);
  if (!last.length) return;
  const names = last.slice(0, 4).map((p) => p.name).join(', ') + (last.length > 4 ? ` and ${last.length - 4} more` : '');
  addAlert(state, {
    id: `expiring-${state.season}`, kind: 'renewal', stop: false,
    text: `${last.length} of your players are in the last year of their contract (${names}). Open renewal talks from their player pages before other clubs move in from January.`,
  });
}
