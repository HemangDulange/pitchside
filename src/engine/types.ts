// Shared engine types. Pure TypeScript: no React, no DOM.

export type PosGroup = 'Goalkeeper' | 'Defender' | 'Midfield' | 'Attack';

export type SubPosition =
  | 'Goalkeeper'
  | 'Centre-Back'
  | 'Left-Back'
  | 'Right-Back'
  | 'Defensive Midfield'
  | 'Central Midfield'
  | 'Attacking Midfield'
  | 'Left Midfield'
  | 'Right Midfield'
  | 'Left Winger'
  | 'Right Winger'
  | 'Second Striker'
  | 'Centre-Forward';

export type Role =
  | 'GK' | 'CB' | 'LB' | 'RB' | 'LWB' | 'RWB'
  | 'DM' | 'CM' | 'AM' | 'LM' | 'RM'
  | 'LW' | 'RW' | 'ST';

export type FormationId = '4-3-3' | '4-2-3-1' | '4-4-2' | '3-5-2' | '3-4-3' | '5-3-2';

export type Mentality = 'defensive' | 'balanced' | 'attacking';
export type Pressing = 'low' | 'mid' | 'high';
export type Tempo = 'slow' | 'normal' | 'fast';
export type Width = 'narrow' | 'normal' | 'wide';
export type DefLine = 'deep' | 'normal' | 'high';

export interface Tactics {
  mentality: Mentality;
  pressing: Pressing;
  tempo: Tempo;
  width: Width;
  line: DefLine;
}

/** Top divisions, plus the promotion pool each one relegates into (ENG2, ES2, ...). */
export type LeagueId =
  | 'GB1' | 'ES1' | 'IT1' | 'L1' | 'FR1' | 'NL1' | 'PO1'
  | 'ENG2' | 'ES2' | 'IT2' | 'L2' | 'FR2' | 'NL2' | 'PO2'
  | 'ENG3' | 'ES3' | 'IT3' | 'L3' | 'FR3' | 'NL3' | 'PO3'    // generated lower-league clubs (cups only)
  | 'WLD';                                                   // generated rest-of-the-world clubs (Club World Cup)

// ---------------------------------------------------------------- static JSON
export interface ClubData {
  id: number;
  name: string;
  shortName: string;
  code: string;
  league: LeagueId;
  leagueName: string;
  badge: string;
  stadium: string | null;
  stadiumSeats: number | null;
  coach: string | null;
  budget: number;
  squadValue: number;
  reputation: number;
  squadSize: number;
}

export interface PlayerData {
  id: number;
  name: string;
  clubId: number;
  league: LeagueId;
  age: number;
  dob: string | null;
  pos: PosGroup;
  sub: SubPosition;
  foot: string | null;
  height: number | null;
  contractUntil: string | null;
  value: number;
  valueEstimated: boolean;
  img: string | null;
  nation: string | null;
  ovr: number;
  pot: number;
  att: number;
  pas: number;
  def: number;
  phy: number;
  gk: number;
  youth: boolean;
  minutes2y: number;
  goals2y: number;
  assists2y: number;
}

export interface ResultData {
  id: number;
  date: string;
  round: string;
  home: number;
  away: number;
  hg: number;
  ag: number;
}

export interface TableEntry {
  clubId: number;
  pts: number;
  gd: number;
  gf: number;
}

/** A real champion from the dataset (league_history.json). */
export interface RealChampion {
  season: number;
  label: string;
  champion: { id: number; name: string };
  runnerUp: { id: number; name: string };
  pts: number;
}

export interface StaticData {
  clubs: ClubData[];
  players: PlayerData[];
  tables2025?: Partial<Record<LeagueId, TableEntry[]>>; // real 2025/26 final tables (CL qualification in season 1)
  leagueHistory?: Partial<Record<LeagueId, RealChampion[]>>; // real champions 2012/13 - 2025/26
  leagueForm?: { seasons: number[]; leagues: Partial<Record<LeagueId, LeagueFormData>> }; // real form 2023/24 - 2025/26 (prompt 11)
}

/** One league's real final tables by season ("2025" = 2025/26): position, points, points per game. */
export type LeagueFormData = Record<string, { clubId: number; pos: number; pts: number; played: number; ppg: number }[]>;

// ---------------------------------------------------------------- competitions
/** The three UEFA club competitions (same 36-team league-phase format; config EURO). */
export type EuroComp = 'ucl' | 'uel' | 'uecl';
/** Every competition outside the league. Domestic cups are added in cups.ts. */
export type DomCupId = 'fac' | 'efl' | 'cdr' | 'cit' | 'dfb' | 'cdf' | 'knvb' | 'tdp'
  | 'csh' | 'sce' | 'sci' | 'dfls' | 'tdc' | 'jcs' | 'stp' | 'usc' | 'cwc';   // one-off trophies (v10)
export type CupComp = EuroComp | DomCupId;
/** Rounds of a domestic cup. */
export type CupRoundId = 'r1' | 'r2' | 'r3' | 'r4' | 'r5' | 'r16' | 'qf' | 'sf' | 'final';
export type Competition = 'league' | CupComp;
export type ClStage = 'league' | 'playoff' | 'r16' | 'qf' | 'sf' | 'final';

export interface CupFixture {
  id: string;
  stage: ClStage | CupRoundId;
  slot: number;            // index into CL.schedule (config.ts)
  matchday: number;        // league phase 1-8, otherwise 0
  leg: 0 | 1 | 2;          // 0 = single match
  tieId: string | null;
  date: string;
  home: number;
  away: number;
  neutral: boolean;
  played: boolean;
  hg: number;
  ag: number;
  aet: boolean;
  pens: [number, number] | null;
  goals: GoalRecord[];
}

export interface ClTie {
  id: string;
  stage: Exclude<ClStage, 'league'>;
  order: number;           // bracket position
  high: number;            // better league-phase rank: hosts the 2nd leg
  low: number;
  winner: number | null;
}

export interface ClState {
  comp?: EuroComp;          // missing = 'ucl' (saves before v7)
  season: number;
  clubs: number[];
  pots: number[][];
  fixtures: CupFixture[];
  ties: ClTie[];
  rank: Record<number, number> | null;   // league-phase final position (1-36)
  winner: number | null;
  earnings: Record<number, number>;      // prize money paid this season
}

/** A domestic cup tie (single game, or two legs: leg 1 at `low`, leg 2 at `high`). */
export interface CupTie {
  id: string;
  round: CupRoundId;
  order: number;
  high: number;            // home in a single game / the 2nd leg
  low: number;
  winner: number | null;
}

/** A domestic cup this season (FA Cup, League Cup; config CUPS). */
export interface DomCupState {
  comp: DomCupId;
  season: number;
  fixtures: CupFixture[];   // slot = index into the cup's flattened leg list (cups.ts)
  ties: CupTie[];
  entered: number[];        // every club that has entered so far
  winner: number | null;
  runnerUp: number | null;
  earnings: Record<number, number>;
}

/** One of the other top divisions, played round by round alongside the Premier League. */
export interface ForeignLeague {
  id: LeagueId;            // ES1, IT1, L1, FR1, NL1, PO1
  clubIds: number[];
  poolIds: number[];       // its promotion pool (ES2, ...): relegated clubs wait here
  fixtures: Fixture[];     // round = the Premier League round index it is played alongside
}

/** One leg of a relegation play-off. */
export interface PlayoffLeg {
  home: number;
  away: number;
  hg: number;
  ag: number;
  aet: boolean;
  pens: [number, number] | null;
}

/** Two-legged relegation play-off: a top-flight club against a club from its league's pool. */
export interface RelegationPlayoff {
  season: number;          // the season that just finished
  league: LeagueId;
  topClub: number;         // the top-flight club (16th)
  poolClub: number;        // the challenger from the promotion pool
  legs: PlayoffLeg[];      // leg 1 at the pool club, leg 2 at the top-flight club
  winner: number;          // plays in the top flight next season
}

/** A finished season of any top division in this save. */
export interface LeagueHistoryEntry {
  season: number;
  league: LeagueId;
  champion: number;
  runnerUp: number;
  championPts: number;
  topScorer: { pid: number; name: string; clubId: number; goals: number } | null;
}

export interface ClHistoryEntry {
  season: number;
  winner: number;
  runnerUp: number;
  userStage: string | null;              // how far your club got (null = not in it)
}

// ---------------------------------------------------------------- game state
export interface SeasonStats {
  apps: number;
  starts: number;
  minutes: number;
  goals: number;
  assists: number;
  yellows: number;
  reds: number;
  ratingSum: number;
  cleanSheets: number;
}

export interface PlayerState {
  id: number;
  name: string;
  clubId: number;          // 0 = free agent / left the game world
  age: number;
  dob: string | null;
  pos: PosGroup;
  sub: SubPosition;
  foot: string | null;
  height: number | null;
  nation: string | null;
  img: string | null;
  ovr: number;
  pot: number;
  att: number;
  pas: number;
  def: number;
  phy: number;
  gk: number;
  value: number;
  contractYears: number;    // seasons left including the current one
  fitness: number;          // 0-100
  form: number[];           // last 5 match ratings, newest last
  injuryWeeks: number;
  injury: string | null;
  suspension: number;       // matches left to serve
  seasonYellows: number;    // league yellows this season (for 5-yellow bans)
  loanFrom: number | null;  // parent club while out on loan
  wage?: number;            // EUR a week (v10; contracts.ts)
  /** A free move agreed (or being discussed) for when his contract ends (v10). */
  preContract?: { clubId: number; status: 'approach' | 'agreed'; round: number; wage?: number; years?: number } | null;
  loan?: LoanInfo | null;   // the current loan (v10; loans.ts)
  loanSpells?: LoanSpell[]; // past and current loan spells (v10)
  unregistered?: boolean;   // left out of the user's 25 registered seniors until the next window (v11)
  listed: boolean;          // transfer listed by the user
  youth: boolean;           // generated youth player
  season: SeasonStats;
  prevSeasonMinutes: number;
  clStats: SeasonStats;     // Champions League stats this season
  clYellows: number;        // Champions League yellows (3 = one-match UEFA ban)
  clSuspension: number;     // Champions League matches left to serve
  /** Stats, yellow-card counts and bans in the other cup competitions (Europa League, Conference
   *  League, domestic cups), keyed by competition. Each competition's bans are separate. */
  cupStats?: Partial<Record<CupComp, SeasonStats>>;
  cupYellows?: Partial<Record<CupComp, number>>;
  cupBans?: Partial<Record<CupComp, number>>;
  career?: CareerRow[];     // one row per finished season in this save (history.ts)
}

/** A player's finished season: club at the end of it, Overall, league and Champions League stats. */
export interface CareerRow {
  s: number;     // season (start year)
  c: number;     // club at the end of the season (0 = none)
  lg: string;    // that club's league
  ov: number;    // Overall at the end of the season (before summer progression)
  a: number; g: number; as: number; r: number; cs: number; m: number;   // league: apps, goals, assists, avg rating, clean sheets, minutes
  ca: number; cg: number; cas: number; cr: number; ccs: number;          // Champions League
  /** Other competitions: [apps, goals, assists, avg rating, clean sheets] (v7). */
  x?: Partial<Record<CupComp, [number, number, number, number, number]>>;
}

/** A result kept for the records (comp = league id or 'UCL'). */
export interface ResultRef {
  season: number;
  comp: string;
  home: number;
  away: number;
  hg: number;
  ag: number;
}

/** A run of league games within one season. */
export interface RunRef {
  clubId: number;
  season: number;
  league: string;
  n: number;
}

export interface SaveRecords {
  biggestWins: ResultRef[];       // the 10 biggest wins in this save (margin, then goals)
  longestUnbeaten: RunRef[];      // the 10 longest unbeaten league runs
  longestWinning: RunRef[];       // the 10 longest winning league runs
  clubs: Record<number, { bigWin?: ResultRef; bigLoss?: ResultRef }>;
}

/** A finished league table, kept compact for club pages (order = club ids from 1st). */
export interface SeasonTable {
  season: number;
  league: string;
  order: number[];
  pts: number[];
}

export interface ManagerSeason {
  season: number;
  clubId: number;
  league: string;
  pos: number;
  expected: number;
  verdict: string;
  tone: string;
  w: number; d: number; l: number;     // league and Champions League together
}

/** You, the manager: totals over finished seasons (the current season is added live). */
export interface ManagerState {
  reputation: number;
  games: number;
  w: number;
  d: number;
  l: number;
  trophies: { season: number; title: string; clubId: number }[];
  spells: { clubId: number; from: number; to: number | null }[];
  seasons: ManagerSeason[];
  sackings: number;
}

/** End-of-season awards beyond the PL awards in SeasonSummary. */
export interface SeasonAwards {
  season: number;
  tots: Record<string, number[]>;                                  // league -> 11 player ids (GK, 4 DEF, 3 MID, 3 ATT)
  poty: { pid: number; clubId: number; score: number; note: string }[];   // Europe-wide Player of the Year, top 3
  /** Manager of the Season in each top division (managerId -1 = you). */
  managers?: { league: string; managerId: number; clubId: number; note: string }[];
}

export interface PredictionRow {
  clubId: number;
  title: number;      // probabilities 0-1
  top4: number;
  rel: number;
  avgPos: number;
}

/** Odds from quick-simulating the rest of the season many times (predict.ts). */
export interface Predictions {
  season: number;
  runs: number;
  fromRound: number;        // the PL round the odds were made at (0 = pre-season)
  ms: number;               // how long it took
  leagues: Record<string, PredictionRow[]>;
  cl: { clubId: number; win: number; final: number }[];
}

export interface ClubState {
  id: number;
  name: string;
  shortName: string;
  code: string;
  league: LeagueId;
  badge: string;
  stadium: string | null;
  stadiumSeats?: number | null;  // capacity (v12; stadium upgrades)
  budget: number;
  reputation: number;
  minnow?: boolean;          // generated lower-league club (cups only: no players, no league)
  wageBudget?: number;       // EUR a week (v10)
  managerId?: number;        // its AI manager (v10; none for your club)
  nation?: string;           // generated rest-of-the-world club: where its players come from
}

export interface TeamSetup {
  formation: FormationId;
  lineup: (number | null)[]; // player ids aligned with formation slots (11)
  bench: number[];           // up to BENCH_SIZE
  tactics: Tactics;
  setPieces?: SetPieces;     // chosen takers and captain (missing on saves before v6: auto)
}

/** Chosen set-piece takers and captain (player ids). null = let the engine pick the best on the pitch. */
export interface SetPieces {
  penalty: number | null;
  freeKick: number | null;
  corner: number | null;
  captain: number | null;
}

export interface GoalRecord {
  pid: number;
  assist: number | null;
  minute: number;
  clubId: number;
}

export interface Fixture {
  id: string;
  round: number;   // 0-based
  date: string;    // ISO yyyy-mm-dd
  home: number;
  away: number;
  played: boolean;
  hg: number;
  ag: number;
  goals: GoalRecord[];
  xg?: [number, number];   // expected goals (home, away); fixtures played before v5 have none
}

export interface TableRow {
  clubId: number;
  p: number;
  w: number;
  d: number;
  l: number;
  gf: number;
  ga: number;
  gd: number;
  pts: number;
  form: ('W' | 'D' | 'L')[];
}

export type TransferType = 'transfer' | 'loan' | 'loan-return' | 'free' | 'release';

export interface TransferRecord {
  season: number;
  window: 'summer' | 'january' | 'rollover';
  pid: number;
  name: string;
  from: number;
  to: number;
  fee: number;
  type: TransferType;
  user: boolean;
}

export interface Negotiation {
  pid: number;
  round: number;          // bids made so far (max 3)
  asking: number;
  lastBid: number;
  counter: number | null;
  status: 'open' | 'accepted' | 'rejected' | 'refused' | 'closed';
  message: string;
}

export interface SaleOffer {
  id: string;
  pid: number;
  clubId: number;
  fee: number;
  type: 'transfer' | 'loan';
}

export interface Award {
  title: string;
  pid: number;
  value: string;
}

export interface SeasonSummary {
  season: number;
  clubId?: number;          // the club you managed that season
  league?: LeagueId;        // its division (v9; missing = the Premier League)
  table: TableRow[];
  userPos: number;
  expectedPos: number;
  verdict: string;
  verdictTone: 'great' | 'good' | 'bad' | 'awful';
  financeNote?: string;    // the board on money (v11)
  awards: Award[];
  champion: number;
  relegated: number[];
  promoted: number[];
  record: { w: number; d: number; l: number };
  runs?: { bestUnbeaten: number; bestWinRun: number; perfectTo: number };   // perfectTo = wins before the first dropped points
  clStage?: string | null;  // how far you got in the Champions League
  clWinner?: number | null;
  /** How far you got in each other competition, and who won it (v7). */
  cups?: { comp: CupComp; stage: string | null; winner: number | null }[];
  compact?: boolean;        // an old season: the final table and awards were dropped (compact.ts; v12)
}

/** A retired player the records still need (compact.ts; v12). */
export interface RetiredPlayer {
  id: number;
  name: string;
  nation: string | null;
  sub: SubPosition;
  pos: PosGroup;
  retired: number;          // the season he retired after
  age: number;
  clubs: number[];          // clubs he played for in this save
  career?: CareerRow[];     // season rows (the first seasons after retiring)...
  /** ...then only totals, all competitions: overall and per club [apps, goals, assists, seasons]. */
  totals?: { apps: number; goals: number; assists: number; seasons: number; byClub: Record<number, [number, number, number, number]> };
}

export interface ProgressionChange {
  pid: number;
  name: string;
  clubId: number;
  age: number;
  from: number;
  to: number;
}

export interface RolloverReport {
  fromSeason: number;
  toSeason: number;
  retirements: { pid: number; name: string; clubId: number; age: number; ovr: number }[];
  risers: ProgressionChange[];
  fallers: ProgressionChange[];
  userChanges: ProgressionChange[];
  youth: { pid: number; name: string; ovr: number; pot: number; sub: SubPosition }[];
  expired: { pid: number; name: string; to: number; pre?: boolean }[];   // pre = a pre-contract
  loanReturns: { pid: number; name: string }[];
  budget: { base: number; prize: number; europe: number; netSales: number; total: number; finances?: number };
  relegated: number[];
  promoted: number[];
  /** The other top divisions: who went down and who came up. */
  leagues: { league: LeagueId; champion: number; relegated: number[]; promoted: number[]; playoff?: RelegationPlayoff }[];
  /** FA Cup and League Cup this season (v8). */
  cups?: { comp: DomCupId; winner: number | null; runnerUp: number | null; userStage: string | null }[];
  league?: LeagueId;        // the division the user played in this season (v9)
  europe: {
    winner: number | null;
    userStage: string | null;
    champions: { league: LeagueId; clubId: number }[];
    plQualifiers: number[];
    userQualified: boolean;
    /** Every competition: who won it, how far you got, next season's qualifiers from your league,
     *  and which one you are in next season (v7). */
    comps?: { comp: EuroComp; winner: number | null; userStage: string | null; qualifiers: number[] }[];
    userNext?: EuroComp | null;
  } | null;
}

export interface NewsItem {
  season: number;
  round: number;
  text: string;
}

export interface LastMatchInfo {
  comp?: Competition;
  label?: string;
  fixtureId: string;
  home: number;
  away: number;
  hg: number;
  ag: number;
  stats: MatchStats;
  ratings: { pid: number; rating: number; clubId: number }[];
  roundResults: { home: number; away: number; hg: number; ag: number; pens?: [number, number] | null }[];
  pens?: [number, number] | null;
  aet?: boolean;
}

export type GameMode = 'career' | 'single';
export type StartMode = 'existing' | 'draft';
export type Phase = 'preseason' | 'season' | 'seasonEnd' | 'sacked' | 'gameOver';

/** log10(value) = c0 + c1*OVR + c2*age + c3*age^2 + c4*(POT - OVR) */
export interface ValueModel {
  coef: number[];
  n: number;
  r2: number;
}

export interface GameState {
  version: number;
  mode: GameMode;
  start: StartMode;
  relegation: boolean;
  userClubId: number;
  season: number;           // 2026 = 2026/27
  seasonNo: number;         // 1-based
  /** Real recent form of AI clubs in Overall points (form.ts; v12), fading over the first seasons. */
  realForm?: Record<number, number>;
  /** Your clubs' stadiums (business.ts; v12): finished levels and work in progress. */
  stadiums?: Record<number, { level: number; build: { to: number; weeksLeft: number } | null }>;
  sponsor?: SponsorDeal | null;
  sponsorOffers?: SponsorDeal[] | null;
  boardMeeting?: BoardMeeting | null;
  /** Retired players the records still need (compact.ts; v12). */
  retired?: Record<number, RetiredPlayer>;
  phase: Phase;
  currentRound: number;     // next round to play, 0..38
  expectedPos: number;      // board expectation (reputation rank at season start)
  clubs: Record<number, ClubState>;
  players: Record<number, PlayerState>;
  /** The division the user manages in (v9; missing = the Premier League). state.fixtures,
   *  leagueClubIds and poolClubIds are that league's; the other six are in `leagues`. */
  leagueId?: LeagueId;
  leagueClubIds: number[];
  poolClubIds: number[];
  fixtures: Fixture[];
  userSetup: TeamSetup;
  transferLog: TransferRecord[];
  negotiations: Record<number, Negotiation>;
  offers: SaleOffer[];
  finance: {
    startBudget: number; sales: number; purchases: number; wageShift?: number; wageWarned?: boolean;
    severance?: number;      // contracts paid off this season (v11)
    ledger?: FinanceLedger;  // this season's income and running costs so far (v11; finances.ts)
    expected?: number;       // the operating result the board expects this season
    fromRound?: number;      // the books start at this round (a save migrated mid-season)
    warnedLoss?: boolean;    // the board has warned you about losses this season
    base?: number;           // this season's revenue base (finances.ts)
    wageBudgetSum?: number;  // your wage budget summed over the weeks booked (the board's yardstick)
    homeGames?: number;      // league home games so far
    closed?: boolean;        // the season's books are closed (merit payment and prize money in)
    stadiumSpend?: number;   // stadium work paid from the transfer budget this season (v12)
    boardBoost?: number;     // emergency transfer money from the board this season (v12)
  };
  history: SeasonSummary[];
  lastRollover: RolloverReport | null;
  lastMatch: LastMatchInfo | null;
  /** Recovery clock: the date fitness has been recovered up to, and the clubs that played then. */
  clock?: { date: string; clubs: number[] };
  news: NewsItem[];
  nextPlayerId: number;
  valueModel: ValueModel;
  seed: number;
  aiWindowDone: { summer: boolean; january: boolean };
  jobOffers: number[];      // club ids offering you a job after a sacking
  draft?: DraftInfo;        // set once a Draft-mode squad is confirmed
  cl: ClState | null;       // this season's Champions League
  uel?: ClState | null;     // this season's Europa League (v7)
  uecl?: ClState | null;    // this season's Conference League (v7)
  /** This season's domestic cups (v8; empty for older saves until next season). */
  cups?: Partial<Record<DomCupId, DomCupState>>;
  /** Past winners of the competitions other than the Champions League (clHistory), by competition. */
  cupHistory?: Partial<Record<CupComp, ClHistoryEntry[]>>;
  clHistory: ClHistoryEntry[];
  leagues: ForeignLeague[]; // the other six top divisions, played alongside the PL
  leagueHistory: LeagueHistoryEntry[];
  playoffs?: RelegationPlayoff[];   // relegation play-offs, most recent last
  difficulty?: Difficulty;           // absent in old saves = DEFAULT_DIFFICULTY
  // v5: history and records
  records?: SaveRecords;
  seasonTables?: SeasonTable[];
  manager?: ManagerState;
  awardsHistory?: SeasonAwards[];
  predictions?: Predictions | null;
  shortlist?: number[];              // starred players (scouting), shown on the Transfers screen
  archivedSeason?: number;           // last season whose player/record history was written
  // v10
  alerts?: Alert[];                  // waiting for your answer (alerts.ts)
  options?: { stopBeforeBig: boolean };   // "Sim to…" stops before finals and first legs
  talks?: Record<number, ContractTalk>;   // contract talks this season (contracts.ts)
  managers?: Record<number, AiManager>;   // every AI manager, employed or not (managers.ts)
  nextManagerId?: number;
  heldVacancies?: number[];  // jobs kept open for your answer (offers after a sacking, an approach)
  financeHistory?: FinanceSeason[];   // your club's books, season by season (v11)
  lossSeasons?: number;      // seasons in a row with a big loss (the board's patience)
}

/** Something waiting for the user's answer (alerts.ts). `stop` = halt a "Sim to…" run. */
export interface Alert {
  id: string;
  kind: 'renewal' | 'precontract' | 'recall' | 'bid' | 'approach' | 'loan' | 'wages' | 'squad' | 'finance' | 'board' | 'sponsor';
  text: string;
  season: number;
  round: number;
  pid?: number;
  clubId?: number;
  stop: boolean;
  resolved?: boolean;
}

/** This season's income and running costs for your club (finances.ts). EUR. */
export interface FinanceLedger {
  tv: number;
  matchday: number;
  commercial: number;
  prize: number;          // league position, cups and Europe (as earned)
  wages: number;          // paid each week (a cost: positive number)
  running: number;        // staff, facilities, travel (a cost)
  sponsor?: number;       // the shirt sponsor deal, weekly, and its bonus at the end (v12)
}

/** The summer's shirt sponsor deal (business.ts; v12). */
export interface SponsorDeal {
  season: number;
  name: string;
  kind: 'safe' | 'bonus';
  perSeason: number;      // paid weekly over the season
  bonus: number;          // paid at the end when you finish at or above `target`
  target: number;
  paidBonus?: boolean;
}

/** The mid-season board meeting (business.ts; v12). */
export interface BoardMeeting {
  season: number;
  round: number;
  status: 'pending' | 'done';
  pos: number;
  expectedPos: number;
  projected: number;
  expected: number;
  boost: number;          // what an emergency boost would be
  outcome?: string;
}

/** One finished season of your club's books. */
export interface FinanceSeason {
  season: number;
  clubId: number;
  ledger: FinanceLedger;
  sales: number;
  purchases: number;
  severance: number;
  operating: number;      // tv + matchday + commercial + prize - wages - running
  expected: number;       // what the board expected
  budgetEffect: number;   // added to (or cut from) next summer's transfer budget
}

/** An AI manager (managers.ts). */
export interface AiManager {
  id: number;
  name: string;
  nation: string;
  age: number;
  reputation: number;
  style: 'attacking' | 'balanced' | 'defensive';
  formation?: FormationId;   // his preferred shape (balanced games)
  clubId: number | null;     // null = out of work
  since?: { season: number; round: number };
  spells: { clubId: number; from: number; to: number | null; fromRound: number; toRound?: number; how?: 'sacked' | 'left' | 'poached' | 'retired' | 'replaced' }[];
  trophies: { season: number; title: string; clubId: number }[];
  h2h: { w: number; d: number; l: number };   // against you (his wins, draws, losses)
  finals: number;            // finals he has beaten you in
  races: number;             // title races against you (you and he finished 1st and 2nd)
  sacked: number;
  retired?: boolean;
}

export type SquadRole = 'key' | 'regular' | 'squad';

/** Contract talks with a player (contracts.ts). */
export interface ContractTalk {
  pid: number;
  kind: 'renewal' | 'transfer' | 'free' | 'precontract';
  clubId: number;          // the club he would sign for (yours)
  fee: number;             // agreed transfer fee (kind 'transfer')
  ask: { wage: number; years: number; role: SquadRole };
  round: number;           // offers made
  status: 'open' | 'agreed' | 'failed';
  message: string;
  last?: { wage: number; years: number; role: SquadRole };
}

/** A loan in progress (loans.ts). */
export interface LoanInfo {
  from: number;            // parent club
  to: number;              // borrowing club
  role: SquadRole;         // promised role
  wageShare: number;       // share of his wage the borrowing club pays (0-1)
  until: 'summer';         // loans end in the summer
  half: boolean;           // a January loan (half a season)
  ovrStart: number;
  season: number;
  recallable: boolean;     // the promised role is not being kept (January)
}

/** A loan spell for the player page: real stats in the user's league, simulated elsewhere. */
export interface LoanSpell {
  season: number;
  from: number;
  to: number;
  league: string;
  role: SquadRole;
  apps: number;
  minutes: number;
  goals: number;
  assists: number;
  ratingSum: number;
  ovrStart: number;
  ovrEnd: number | null;   // null while it runs
  recalled?: boolean;
}

export type BoardPatience = 'relaxed' | 'normal' | 'ruthless';

export interface Difficulty {
  patience: BoardPatience;
  budgetMult: number;      // multiplies your transfer budget (new game and every summer)
  aiForm: boolean;         // AI clubs' hidden season form (MATCH.seasonFormSd)
}

export interface DraftInfo {
  formation: FormationId;
  picks: { slot: number; pid: number; name: string; ovr: number; from: string; fromId: number; season: string }[];
}

// ---------------------------------------------------------------- match engine
export interface EnginePlayer {
  id: number;
  name: string;
  sub: SubPosition;
  ovr: number;
  att: number;
  pas: number;
  def: number;
  phy: number;
  gk: number;
  fitness: number;
}

export interface TeamInput {
  clubId: number;
  name: string;
  shortName: string;
  formation: FormationId;
  xi: (EnginePlayer | null)[]; // aligned with formation slots
  bench: EnginePlayer[];
  tactics: Tactics;
  ai: boolean;              // AI makes substitutions and in-game tactic changes
  setPieces?: SetPieces;    // takers and captain; missing = best on the pitch
  form?: number;            // hidden season form of an AI club: chances made x e^form, conceded x e^-form
}

export interface LineStrengths {
  GK: number;
  DEF: number;
  MID: number;
  ATT: number;
}

export type MatchEventType =
  | 'kickoff' | 'halftime' | 'secondhalf' | 'fulltime'
  | 'goal' | 'miss' | 'save' | 'bigmiss' | 'woodwork'
  | 'yellow' | 'red' | 'secondyellow'
  | 'injury' | 'sub' | 'tactic' | 'possession' | 'turnover'
  | 'etbreak' | 'extratime' | 'penalties' | 'penscore' | 'penmiss';

export interface MatchEvent {
  minute: number;     // 1..90 (+ stoppage expressed via extra)
  extra: number;      // stoppage minute (45+2 => minute 45, extra 2)
  type: MatchEventType;
  side: 0 | 1 | -1;   // 0 home, 1 away, -1 neutral
  pid?: number;
  pid2?: number;      // assist provider / player coming on
  xg?: number;
  weeks?: number;
  injury?: string;
  text: string;
}

export interface MatchStats {
  possession: [number, number];
  shots: [number, number];
  onTarget: [number, number];
  xg: [number, number];
  corners: [number, number];
  yellows: [number, number];
  reds: [number, number];
}

export interface PlayerMatchLine {
  pid: number;
  side: 0 | 1;
  minutes: number;
  started: boolean;
  rating: number;
  goals: number;
  assists: number;
  yellow: boolean;
  red: boolean;
  fitnessEnd: number;
  fitnessDrain: number;
}

export interface MatchResult {
  homeGoals: number;
  awayGoals: number;
  events: MatchEvent[];
  stats: MatchStats;
  players: PlayerMatchLine[];
  injuries: { pid: number; side: 0 | 1; weeks: number; injury: string }[];
  goals: { pid: number; assist: number | null; minute: number; side: 0 | 1 }[];
  aet: boolean;                    // went to extra time
  pens: [number, number] | null;   // shoot-out score (home, away)
}
