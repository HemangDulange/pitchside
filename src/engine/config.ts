// =============================================================================
// Pitchside tuning constants. Every balance number in the game lives here.
// Pure data: no imports from React. Change values, re-run
//   npx tsx scripts/calibrate.ts
// and compare against the 2025/26 targets.
// =============================================================================
import type { PosGroup, Role, SubPosition, Tactics } from './types';

// ----------------------------------------------------------------- positions
/** Out-of-position penalties applied to Overall (effective rating). */
export const POSITION_PENALTY = {
  natural: 0,
  adjacent: -4,
  unrelated: -12,
  outfieldInGoal: -40,
  keeperOutfield: -40,
};

/** Which sub-positions are natural / adjacent for each formation slot role. */
export const POSITION_FIT: Record<Role, { natural: SubPosition[]; adjacent: SubPosition[] }> = {
  GK: { natural: ['Goalkeeper'], adjacent: [] },
  CB: { natural: ['Centre-Back'], adjacent: ['Defensive Midfield', 'Left-Back', 'Right-Back'] },
  LB: { natural: ['Left-Back'], adjacent: ['Right-Back', 'Centre-Back', 'Left Midfield', 'Left Winger'] },
  RB: { natural: ['Right-Back'], adjacent: ['Left-Back', 'Centre-Back', 'Right Midfield', 'Right Winger'] },
  LWB: { natural: ['Left-Back', 'Left Midfield'], adjacent: ['Left Winger', 'Right-Back', 'Centre-Back'] },
  RWB: { natural: ['Right-Back', 'Right Midfield'], adjacent: ['Right Winger', 'Left-Back', 'Centre-Back'] },
  DM: { natural: ['Defensive Midfield'], adjacent: ['Central Midfield', 'Centre-Back'] },
  CM: { natural: ['Central Midfield'], adjacent: ['Defensive Midfield', 'Attacking Midfield', 'Left Midfield', 'Right Midfield'] },
  AM: { natural: ['Attacking Midfield', 'Second Striker'], adjacent: ['Central Midfield', 'Left Winger', 'Right Winger', 'Centre-Forward'] },
  LM: { natural: ['Left Midfield', 'Left Winger'], adjacent: ['Central Midfield', 'Left-Back', 'Right Midfield', 'Attacking Midfield', 'Right Winger'] },
  RM: { natural: ['Right Midfield', 'Right Winger'], adjacent: ['Central Midfield', 'Right-Back', 'Left Midfield', 'Attacking Midfield', 'Left Winger'] },
  LW: { natural: ['Left Winger'], adjacent: ['Right Winger', 'Left Midfield', 'Attacking Midfield', 'Centre-Forward', 'Second Striker'] },
  RW: { natural: ['Right Winger'], adjacent: ['Left Winger', 'Right Midfield', 'Attacking Midfield', 'Centre-Forward', 'Second Striker'] },
  ST: { natural: ['Centre-Forward', 'Second Striker'], adjacent: ['Left Winger', 'Right Winger', 'Attacking Midfield'] },
};

// ----------------------------------------------------------------- squads
export const XI_SIZE = 11;
export const BENCH_SIZE = 7;
export const MAX_SUBS = 3;

// ----------------------------------------------------------------- fitness
export const FITNESS = {
  penaltyThreshold: 70,        // below this, each point costs ratings
  penaltyPerPoint: 0.3,
  drainPerMinute: 0.22,        // outfield, mid press, normal tempo (~21 per match vs +22 weekly recovery)
  keeperDrainFactor: 0.35,
  phyDrainSlope: 0.006,        // each PHY point above 70 reduces drain by 0.6%
  weeklyRecovery: 38,          // per week: one game a week (~21 drain) recovers fully; two a week (~42) wears players down slowly, so rotate
  minFitness: 25,
  injuredRecoveryCap: 85,      // fitness on return from injury is capped here
};

// ----------------------------------------------------------------- line strengths
/** How much each role contributes to each team line (GK handled separately). */
export const LINE_WEIGHTS: Record<Role, { def: number; mid: number; att: number }> = {
  GK: { def: 0, mid: 0, att: 0 },
  CB: { def: 1.0, mid: 0.1, att: 0.05 },
  LB: { def: 0.8, mid: 0.25, att: 0.15 },
  RB: { def: 0.8, mid: 0.25, att: 0.15 },
  LWB: { def: 0.6, mid: 0.4, att: 0.25 },
  RWB: { def: 0.6, mid: 0.4, att: 0.25 },
  DM: { def: 0.5, mid: 0.7, att: 0.1 },
  CM: { def: 0.2, mid: 1.0, att: 0.25 },
  AM: { def: 0.05, mid: 0.8, att: 0.6 },
  LM: { def: 0.15, mid: 0.7, att: 0.45 },
  RM: { def: 0.15, mid: 0.7, att: 0.45 },
  LW: { def: 0.05, mid: 0.3, att: 0.9 },
  RW: { def: 0.05, mid: 0.3, att: 0.9 },
  ST: { def: 0.02, mid: 0.15, att: 1.0 },
};
/** Share of the line value taken from the matching sub-rating (rest = effective Overall). */
export const LINE_SUBRATING_BLEND = 0.5;
/** Extra line strength per unit of total weight above the reference (more bodies in a line). */
export const LINE_COUNT_BONUS = 0.8;
export const LINE_REFERENCE_WEIGHT = { def: 4.6, mid: 4.15, att: 3.8 }; // 4-3-3 totals
export const WIDE_ROLES: Role[] = ['LB', 'RB', 'LWB', 'RWB', 'LM', 'RM', 'LW', 'RW'];
export const CENTRAL_ATTACK_ROLES: Role[] = ['ST', 'AM', 'CM'];

// ----------------------------------------------------------------- match engine
export const MATCH = {
  firstHalfStoppage: [1, 4] as [number, number],
  secondHalfStoppage: [3, 7] as [number, number],

  // possession
  possessionBase: 0.5,
  possessionK: 0.011,            // per point of (saturated) MID difference
  homePossessionBonus: 0.02,
  possessionClamp: [0.25, 0.75] as [number, number],

  // chances
  chancePerMinute: 0.207,        // chance prob per minute for the side in possession at parity
  chanceK: 0.025,                // exp(K * sat(ATT - DEF))
  diffSaturation: 6,             // sat(d) = S * tanh(d / S): big mismatches are softened (keeps the bottom of the table realistic)
  homeChanceMult: 1.12,
  chanceProbMax: 0.6,
  // game state: sides in front manage the game, sides behind push (more draws, fewer blowouts)
  leadingChanceFor: 0.83,
  // level late on: both sides settle for a point a little more often (real draw rate ~27%)
  levelLateFromMinute: 70,
  levelLateChanceMult: 0.85,
  trailingChanceFor: 1.1,

  // shot quality (xG)
  xgMean: 0.102,                 // mean xG at parity before clamping
  xgSkillK: 0.025,               // exp(K * (shooter ATT - keeper GK))
  xgMin: 0.03,
  xgMax: 0.6,
  bigChanceXg: [0.3, 0.6] as [number, number],
  onTargetGivenMiss: 0.27,       // share of non-goal shots that are saved (on target)
  woodworkGivenMiss: 0.03,
  assistedShare: 0.76,
  // shot share: in each open-play shot pick, the part of any one player's weight above this share
  // of the team's total counts only `damping` as much (keeps the Golden Boot near real totals)
  shooterShareCap: 0.22,
  shooterShareDamping: 0.4,

  // hidden season form of AI clubs (season.ts clubForm), drawn once a season from a normal
  // distribution with this SD: the club makes e^form times the chances and concedes e^-form times.
  // Ratings only explain part of how good a team really is; without this the engine has to
  // over-weight ratings (chanceK, possessionK, xgSkillK) to get a realistic spread of points.
  seasonFormSd: 0.15,

  // pressing turnovers: extra chances for the pressing side per opponent-possession minute
  turnoverPerMinute: { low: 0.004, mid: 0.009, high: 0.017 } as Record<Tactics['pressing'], number>,
  turnoverXgBonus: 1.25,

  // man down
  redCardChanceFor: 0.82,        // per player missing
  redCardChanceAgainst: 1.18,
  redCardPossession: -0.04,

  // set pieces / flavour
  cornersPerShot: 0.4,
};

/** Shooter selection weight by role (multiplied by (ATT/70)^shooterAttPower). */
export const SHOOTER_WEIGHTS: Record<Role, number> = {
  GK: 0, CB: 0.1, LB: 0.07, RB: 0.07, LWB: 0.12, RWB: 0.12,
  DM: 0.1, CM: 0.28, AM: 0.55, LM: 0.35, RM: 0.35, LW: 0.7, RW: 0.7, ST: 0.66,
};
export const SHOOTER_ATT_POWER = 2;
/** Assist selection weight by role (multiplied by (PAS/70)^assistPasPower). */
export const ASSIST_WEIGHTS: Record<Role, number> = {
  GK: 0.01, CB: 0.15, LB: 0.5, RB: 0.5, LWB: 0.6, RWB: 0.6,
  DM: 0.4, CM: 0.8, AM: 1.0, LM: 0.8, RM: 0.8, LW: 0.9, RW: 0.9, ST: 0.5,
};
export const ASSIST_PAS_POWER = 3;

// ----------------------------------------------------------------- tactics
/**
 * Tactic effect table. For each option:
 *  chanceFor / chanceAgainst : multipliers on chance probability
 *  xgFor / xgAgainst         : multipliers on chance quality
 *  possession                : added to own possession share
 *  fatigue                   : multiplier on fitness drain
 *  cards                     : multiplier on own yellow-card rate
 *  wideWeight / centralWeight: shooter/assist/ATT-line multipliers for wide or central roles
 *  highLineBigChance         : (line only) base prob that a conceded chance becomes a big chance,
 *                              scaled by the opposing attackers' PHY
 */
export interface TacticEffect {
  chanceFor: number;
  chanceAgainst: number;
  xgFor: number;
  xgAgainst: number;
  possession: number;
  fatigue: number;
  cards: number;
  wideWeight: number;
  centralWeight: number;
  highLineBigChance: number;
}
const NEUTRAL: TacticEffect = {
  chanceFor: 1, chanceAgainst: 1, xgFor: 1, xgAgainst: 1, possession: 0,
  fatigue: 1, cards: 1, wideWeight: 1, centralWeight: 1, highLineBigChance: 0,
};
const fx = (o: Partial<TacticEffect>): TacticEffect => ({ ...NEUTRAL, ...o });

export const TACTIC_EFFECTS = {
  mentality: {
    defensive: fx({ chanceFor: 0.8, chanceAgainst: 0.76, possession: -0.03 }),
    balanced: fx({}),
    attacking: fx({ chanceFor: 1.18, chanceAgainst: 1.12, possession: 0.02 }),
  },
  pressing: {
    low: fx({ fatigue: 0.85, possession: -0.03, cards: 0.85, chanceAgainst: 1.04 }),
    mid: fx({}),
    high: fx({ fatigue: 1.25, possession: 0.03, cards: 1.2 }),
  },
  tempo: {
    slow: fx({ chanceFor: 0.9, chanceAgainst: 0.95, possession: 0.04, fatigue: 0.95 }),
    normal: fx({}),
    fast: fx({ chanceFor: 1.12, chanceAgainst: 1.04, possession: -0.04, fatigue: 1.08 }),
  },
  width: {
    narrow: fx({ wideWeight: 0.7, centralWeight: 1.3, chanceAgainst: 0.96, chanceFor: 0.97 }),
    normal: fx({}),
    wide: fx({ wideWeight: 1.5, centralWeight: 0.85, chanceFor: 1.03, chanceAgainst: 1.02 }),
  },
  line: {
    deep: fx({ chanceAgainst: 1.06, xgAgainst: 0.85, chanceFor: 0.95, possession: -0.02 }),
    normal: fx({ highLineBigChance: 0.02 }),
    high: fx({ chanceAgainst: 0.94, possession: 0.02, highLineBigChance: 0.09 }),
  },
};
/** Opposing attackers' average PHY at which the high-line big-chance risk is 1x; +10 PHY doubles it. */
export const HIGH_LINE_PHY_PIVOT = 75;

export const DEFAULT_TACTICS: Tactics = {
  mentality: 'balanced', pressing: 'mid', tempo: 'normal', width: 'normal', line: 'normal',
};

// ----------------------------------------------------------------- discipline & injuries
export const DISCIPLINE = {
  yellowsPerMatch: 3.1,          // both teams together, at neutral pressing (sim lands ~3.5 incl. press/trailing)
  bookedCaution: 0.25,           // booked players are this much less likely to be carded again
  straightRedPerMatch: 0.04,
  trailingCardMult: 1.15,        // losing side fouls a bit more
  yellowBanThreshold: 5,         // 5 league yellows = 1 match ban
  redBanMatches: [1, 3] as [number, number],
  secondYellowBan: 1,
};
/** Card weight by role. */
export const CARD_ROLE_WEIGHTS: Record<Role, number> = {
  GK: 0.15, CB: 1.3, LB: 1.1, RB: 1.1, LWB: 1.0, RWB: 1.0,
  DM: 1.5, CM: 1.1, AM: 0.8, LM: 0.9, RM: 0.9, LW: 0.7, RW: 0.7, ST: 0.8,
};

export const INJURIES = {
  perTeamPerMatch: 0.12,
  weeksWeights: [30, 22, 15, 10, 8, 6, 5, 4], // 1..8 weeks
  lowFitnessRisk: 1.8,             // weight multiplier for players below the fitness threshold
  types: ['hamstring strain', 'ankle knock', 'calf strain', 'groin strain', 'knee injury',
    'thigh problem', 'back spasm', 'foot injury', 'muscle fatigue', 'shoulder knock'],
};

// ----------------------------------------------------------------- player match ratings
export const RATINGS = {
  base: 6.2,
  min: 4.0,
  max: 10.0,
  goal: 1.0,
  assist: 0.6,
  shotOnTarget: 0.1,
  bigChanceMissed: -0.2,
  keeperSave: 0.18,
  concededPerGoalDefence: -0.22,   // GK and defenders
  concededPerGoalMidfield: -0.08,
  cleanSheetDefence: 0.5,
  win: 0.3,
  loss: -0.3,
  yellow: -0.3,
  red: -1.6,
  qualitySlope: 0.025,             // per effective-rating point above 75
  noiseSd: 0.4,
  minMinutesForFullRating: 30,
};

// ----------------------------------------------------------------- AI
export const AI = {
  strongerThreshold: 3,           // reputation difference (incl. home edge) to play on the front foot
  weakerThreshold: -3,
  homeEdge: 1.5,
  subWindow: [58, 84] as [number, number],
  tiredFitness: 62,
  chaseFromMinute: 70,            // switch to attacking when losing
  protectFromMinute: 80,          // switch to defensive when winning by one
  rotateBelowFitness: 72,         // AI benches starters below this pre-match fitness if a decent backup exists
  rotateMaxDrop: 6,               // ...and the backup is at most this many points worse
  formationsByStyle: {
    attacking: ['4-3-3', '4-2-3-1', '3-4-3'],
    balanced: ['4-2-3-1', '4-3-3', '4-4-2', '3-5-2'],
    defensive: ['5-3-2', '4-4-2', '4-2-3-1', '3-5-2'],
  } as const,
};

// ----------------------------------------------------------------- season
export const SEASON = {
  rounds: 38,
  januaryAfterRound: 20,          // window opens after round 20 is played
  internationalBreakWeeks: [3, 8, 13], // weekend indices (0-based) skipped for breaks
  /** League-free weekends for domestic cups (weekend indices): week 21 = early January, the
   *  FA Cup third round. With it the 38 rounds end on the last Sunday of May. */
  cupWeekends: [21],
  formLength: 5,
};

export const BOARD = {
  // finished position minus expected position (negative = better than expected)
  outstanding: -3,
  met: 2,
  disappointing: 5,
};

/**
 * Difficulty (chosen on the New Game screen, stored in the save). 'normal' and x1 and AI form on
 * are the original behaviour.
 * Board patience:
 *   met / disappointing : how many places below the board's target still count as "expectations
 *                         met" / "disappointing" (worse is "unacceptable"), as BOARD above
 *   sackBelowTarget     : career only. Finishing this many places or more below the target gets
 *                         you sacked (null = never for a poor finish). Relegation always does.
 *   offerRepShift       : job offers after a sacking come from clubs around your old club's
 *                         reputation plus this much.
 */
export const DIFFICULTY = {
  patience: {
    relaxed: { met: 4, disappointing: 8, sackBelowTarget: null as number | null, offerRepShift: 2 },
    normal: { met: BOARD.met, disappointing: BOARD.disappointing, sackBelowTarget: null as number | null, offerRepShift: 0 },
    ruthless: { met: 1, disappointing: 3, sackBelowTarget: 4 as number | null, offerRepShift: -1 },
  },
  budgetMultipliers: [0.5, 1, 2],
};

/** Manager reputation (same scale as club reputation). Job offers after a sacking come from clubs
 *  within CAREER.jobOfferRepRange of it (plus the board-patience shift). */
export const MANAGER = {
  startOffset: -2,            // starting reputation = your first club's reputation + this
  perPlaceAboveTarget: 0.5,   // each place better than the board's target
  perPlaceBelowTarget: -0.4,  // each place worse
  leagueTitle: 2.5,
  clWin: 3,
  clFinal: 1,
  /** Winning another competition (Europa League, Conference League, domestic cups). */
  cupWin: { uel: 2, uecl: 1.2, fac: 1.2, efl: 0.8, csh: 0.3, sce: 0.3, sci: 0.3, dfls: 0.3, tdc: 0.3, jcs: 0.3, stp: 0.3, usc: 0.6, cwc: 1.5 } as Record<string, number>,
  domesticCupWin: 1,          // the other countries' cups (Copa del Rey, Coppa Italia ...)
  sacked: -3,
  min: 55,
  max: 92,
};

/**
 * AI managers (managers.ts). Every AI club has one. Boards compare the table with the place the
 * club's reputation says it should be (rank in its league) at a few checkpoints and in the summer.
 */
export const AI_MANAGERS = {
  unemployedPool: 40,             // out-of-work managers kept available for vacancies
  startAge: [38, 62] as [number, number],
  repVsClub: [-3, 2] as [number, number],   // a manager's reputation: his club's +/- this
  min: 55,
  max: 92,
  styleShift: 1,                  // an attacking manager plays as if this much stronger (defensive: weaker)
  styleWeights: { attacking: 0.35, balanced: 0.5, defensive: 0.15 },   // calibrated: more defensive managers mean more draws and fewer goals
  /** Mid-season checks (after these rounds): sacked with this chance when this far below target. */
  checkpoints: [12, 19, 27],
  midGap: 5,
  midBase: 0.05,
  midPerPlace: 0.05,
  midDropZoneBonus: 0.12,         // in the relegation places (and at least 2 below target)
  midMax: 0.6,
  /** End of season. */
  endGap: 3,
  endBase: 0.11,
  endPerPlace: 0.08,
  endRelegated: 0.75,
  endMax: 0.85,
  resignChance: 0.02,             // any manager, any summer (a new challenge, a falling-out)
  honeymoonRounds: 8,             // no mid-season sacking this soon after an appointment
  /** Reputation each summer: per place above/below target, a title, a cup, a sacking. */
  repPerPlace: 0.25,
  repTitle: 2,
  repCup: 0.5,
  repSacked: -1.5,
  /** Retirement chance by age (summer). */
  retirement: [{ age: 63, p: 0.12 }, { age: 66, p: 0.3 }, { age: 69, p: 0.6 }, { age: 72, p: 1 }],
  /** Hiring: candidates within this reputation of the club (below it), poaching from clubs this much smaller. */
  hireBelow: 5,
  poachGap: 3,
  poachChance: 0.12,              // a vacancy goes to a manager poached from a smaller club
  /** You on the job market: you beat the AI candidates if your reputation (+/- noise) is this close. */
  userEdge: 1,
  userNoise: 2,
  /** A bigger club approaches you in the summer if your reputation is at least theirs minus this. */
  approachRepGap: 1,
  approachMinStep: 2,             // ...and they are at least this much bigger than your club
  /** Rivals: managers with a score of at least this (games/10 + finals x 2 + title races x 2). */
  rivalScore: 1.2,
};

/** End-of-season awards. */
export const AWARDS = {
  totsMinMinutesShare: 0.45,  // Team of the Season: at least this share of the league's minutes
  // Europe-wide Player of the Year: score = league avg rating x ratingWeight + (goals + assists)
  // x contributionWeight + Champions League bonus (by stage reached by the player's club)
  potyRatingWeight: 10,
  potyContributionWeight: 0.15,
  potyClBonus: { Winners: 3, 'Runners-up': 2, 'Out in the semi-finals': 1 } as Record<string, number>,
  potyMinMinutesShare: 0.5,
};

/** Quick season predictions (predict.ts): a Poisson score model fitted to the match engine. */
export const PREDICT = {
  runs: 500,
  slope: 0.067,               // log-goals per Overall point of squad gap (calibrate.ts measures the engine)
  homeAdvantage: 0.2,         // log of home/away goals ratio
  formSd: 0.15,               // = MATCH.seasonFormSd
  squadTopN: 15,              // a club's strength = average Overall of its best N fit players
  // goals per game the engine produces in each league (calibrate.ts); Champions League uses 2.9
  goalsPerGame: { GB1: 2.72, ES1: 2.57, IT1: 2.6, L1: 3.16, FR1: 2.82, NL1: 3.05, PO1: 2.64 } as Record<string, number>,
};

// ----------------------------------------------------------------- transfers
export const TRANSFERS = {
  ageMods: [
    { maxAge: 21, mod: 1.25 },
    { maxAge: 24, mod: 1.15 },
    { maxAge: 28, mod: 1.0 },
    { maxAge: 30, mod: 0.85 },
    { maxAge: 32, mod: 0.65 },
    { maxAge: 99, mod: 0.45 },
  ],
  contractMods: [0.6, 0.6, 0.85, 1.0, 1.15, 1.2], // index = years left (capped at 5)
  topThreeMod: 1.5,
  firstTeamMod: 1.15,               // squad rank 4-11
  muchWeakerClubGap: 5,             // seller this much weaker (reputation) -> top-3 premium waived
  muchWeakerTopThreeMod: 1.15,
  refuseReputationGap: 6,           // player refuses if my reputation is this much lower
  maxRounds: 3,                     // bids per player per window; after the 3rd rejection talks are off until the next window
  acceptDropPerRound: 0.04,         // club's floor drops 4% per round...
  minAcceptShare: 0.85,             // ...but never below 85% of the original asking price
  counterThreshold: 0.65,           // bids below this share of asking are rejected outright
  roundTo: 500_000,
  minFee: 250_000,
  aiTransfersPerWindow: [15, 30] as [number, number],
  aiMaxSquad: 32,
  aiMinSquad: 22,
  aiBidsOnListed: [0, 3] as [number, number],
  aiBidValueRange: [0.75, 1.1] as [number, number],
  loanMaxAge: 23,
  userMaxSquad: 40,
};

// ----------------------------------------------------------------- career
export const CAREER = {
  // yearly progression: growth = gap to potential * rate(age) * minutesFactor
  growthRateByAge: [
    { maxAge: 19, rate: 0.38 },
    { maxAge: 21, rate: 0.32 },
    { maxAge: 23, rate: 0.25 },
    { maxAge: 26, rate: 0.12 },
    { maxAge: 99, rate: 0 },
  ],
  minutesFactorFloor: 0.35,       // 0 minutes -> 35% of normal growth
  minutesShareForFull: 0.6,       // 60% of available minutes -> full growth
  declineByAge: [                 // [age, mean change, spread]
    { minAge: 28, mean: 0, spread: 1 },
    { minAge: 31, mean: -1.2, spread: 1 },
    { minAge: 33, mean: -2.6, spread: 1.5 },
    { minAge: 35, mean: -3.8, spread: 1.5 },
  ],
  progressionNoise: 1.5,
  phyExtraDeclineFromAge: 31,
  retirement: [                   // probability by age
    { age: 34, p: 0.15 }, { age: 35, p: 0.3 }, { age: 36, p: 0.5 },
    { age: 37, p: 0.7 }, { age: 38, p: 0.85 }, { age: 39, p: 1 },
  ],
  aiRenewMaxAge: 33,
  aiRenewSquadRank: 22,
  renewYears: 2,
  newContractYears: [2, 5] as [number, number],

  youthPerClub: [2, 3] as [number, number],
  youthOvr: [48, 62] as [number, number],
  youthPotentialCap: 85,
  youthPotentialGap: [6, 20] as [number, number],
  wonderkidChance: 0.02,          // per youth player
  wonderkidOvr: [60, 66] as [number, number],
  wonderkidPot: [86, 92] as [number, number],
  youthAge: [16, 18] as [number, number],

  budgetShareOfSquadValue: 0.15,
  prizeMoneyFirst: 55_000_000,
  prizeMoneyStep: 2_600_000,      // per place lower
  minBudget: 5_000_000,
  promotedBudgetBonus: 30_000_000,
  promotedSignings: 5,            // AI signings for each newly promoted club at rollover

  userMinSquad: 18,               // academy call-ups top the user's squad up to this at rollover
  jobOffers: [2, 3] as [number, number],
  jobOfferRepRange: 5,            // offers come from clubs within 5 reputation of your old club
  relegationSpots: 3,
  promotionSpots: 3,
};

// ----------------------------------------------------------------- wages and contracts (prompt 9)
/**
 * Weekly wages (EUR). wage = wageAtRef x 10^((OVR - ovrRef) / ovrPer10x) x league x club x age,
 * +/- noise (fixed per player). A club's wage budget = budgetMultiple x the wage of a player as good
 * as the club (OVR = its reputation) there: about the bill of a squad of that level, with a little
 * room. Top stars land around EUR 350-450k a week in the PL and LaLiga.
 */
export const WAGES = {
  ovrRef: 75,
  wageAtRef: 52_000,
  ovrPer10x: 18,                  // 18 OVR points = 10x the wage
  league: {
    GB1: 1, ES1: 0.85, IT1: 0.72, L1: 0.75, FR1: 0.6, NL1: 0.3, PO1: 0.3,
    ENG2: 0.32, ES2: 0.2, IT2: 0.2, L2: 0.24, FR2: 0.16, NL2: 0.08, PO2: 0.08,
  } as Record<string, number>,
  otherLeague: 0.1,
  clubRepRef: 78,                 // a club this good pays the base rate...
  clubPerPoint: 0.02,             // ...+/- 2% per reputation point
  clubRange: [0.8, 1.2] as [number, number],
  age: [{ maxAge: 20, f: 0.5 }, { maxAge: 23, f: 0.8 }, { maxAge: 30, f: 1 }, { maxAge: 99, f: 0.92 }],
  noise: 0.15,
  min: 1_000,
  roundTo: 500,
  budgetMultiple: 21,             // calibrated on the 2026/27 squads: the typical PL club at ~92% of its budget
  /** Per-league correction of the budget (squads in some leagues are paid more for their level). */
  budgetLeague: {
    GB1: 1, ES1: 1.1, IT1: 1.09, L1: 1.01, FR1: 0.99, NL1: 1.06, PO1: 1.08,
    ENG2: 0.96, ES2: 0.98, IT2: 0.96, L2: 0.9, FR2: 0.99, NL2: 1.55, PO2: 1.5,
  } as Record<string, number>,
  newGameHeadroom: 1.04,          // a new game never starts a club over budget: at least its bill x this
  yearlyBlend: 0.5,               // each summer the budget moves halfway to the formula
  aiSlack: 1.05,                  // AI clubs renew or sign free agents while the bill stays under budget x this
  /** EUR of transfer budget per EUR of weekly wage room (one season). */
  weeksPerSeason: 52,
  /** Wage budget slider: how far either way (share of the wage budget). */
  shiftRange: 0.25,
  /** Over the wage budget when a window closes: a warning, then at the next window the transfer
   *  budget loses this many weeks of the overspend. */
  overspendCutWeeks: 52,
};

/** Contract talks with players (renewals, signings, pre-contracts, free agents). */
export const CONTRACTS = {
  maxRounds: 3,                   // offers per talk; after the 3rd rejection he walks away
  acceptDropPerRound: 0.04,       // he accepts this much less with each round...
  walkAwayShare: 0.75,            // ...but an offer below this share of his demand ends the talks
  demandFormBonus: 0.12,          // average rating 7.2+ this season: asks this much more
  keyPlayerBonus: 0.1,            // top-3 in his squad: asks this much more
  moveBonus: 0.15,                // joining a new club: asks this much more than his rate there
  yearsByAge: [{ maxAge: 23, years: 5 }, { maxAge: 28, years: 4 }, { maxAge: 30, years: 3 }, { maxAge: 32, years: 2 }, { maxAge: 99, years: 1 }],
  fewerYearsPremium: 0.05,        // each year fewer than he asks (under 31) costs this much more a week
  renewFromYearsLeft: 2,          // renewal talks open with this many years (or fewer) left
  ambitionGap: 8,                 // he won't stay at / join a club whose reputation is this far below his OVR...
  eliteWithin: 4,                 // ...unless it is within this of the best club in the game (nowhere bigger to go)
  roles: ['key', 'regular', 'squad'] as const,
  roleForRank: [{ maxRank: 3, role: 'key' }, { maxRank: 13, role: 'regular' }, { maxRank: 99, role: 'squad' }] as { maxRank: number; role: 'key' | 'regular' | 'squad' }[],
  /** Pre-contracts: from the January window, AI clubs approach the user's final-year players. */
  preContractFromRound: 20,
  approachChance: 0.12,           // per week for a player as good as the club (more for better ones)
  approachChancePerOvr: 0.015,    // +/- per OVR point above/below the club's reputation
  approachMinOvrGap: -8,          // players more than 8 below the club's level don't get approached
  decideWeeks: 3,                 // weeks after an approach before he agrees (unless renewed)
};

/**
 * Club finances (finances.ts, your club). Everything is sized from the club's revenue base: a year
 * of its formula wage budget / wageToRevenue (so wages are about 62% of income for a club using its
 * whole budget). The streams split that income by league; TV is an equal weekly share plus a merit
 * payment for the final position.
 */
export const FINANCE = {
  weeks: 52,
  wageToRevenue: 0.62,
  runningShare: 0.3,              // staff, facilities, travel: a share of the revenue base
  streams: {
    GB1: { tv: 0.5, matchday: 0.17, commercial: 0.33 },
    ES1: { tv: 0.42, matchday: 0.2, commercial: 0.38 },
    IT1: { tv: 0.45, matchday: 0.15, commercial: 0.4 },
    L1: { tv: 0.33, matchday: 0.22, commercial: 0.45 },
    FR1: { tv: 0.38, matchday: 0.15, commercial: 0.47 },
    NL1: { tv: 0.2, matchday: 0.3, commercial: 0.5 },
    PO1: { tv: 0.25, matchday: 0.3, commercial: 0.45 },
    other: { tv: 0.25, matchday: 0.3, commercial: 0.45 },
  } as Record<string, { tv: number; matchday: number; commercial: number }>,
  tvMeritShare: 0.3,              // 30% of TV money is paid at the end of the season by final position
  leagueHomeGames: { L1: 17, FR1: 17, NL1: 17, PO1: 17 } as Record<string, number>,   // 19 otherwise
  cupGate: 0.8,                   // a domestic cup home game earns this x a league home game
  europeGate: 1.4,                // a European home night
  neutralGate: 0.5,               // a final or super cup at a neutral ground: half a gate each
  expectedWageUsage: 0.92,        // the board expects you to use ~92% of the wage budget
  profitToBudget: 0.5,            // half the difference from the board's expectation goes to next summer's budget
  maxEffectShare: 0.15,           // capped at 15% of the revenue base either way
  warnFromRound: 10,
  warnShare: 0.06,                // projected 6% of revenue short of expectation: a warning
  bigLossShare: 0.08,             // a loss bigger than 8% of revenue (after prize money) worries the board
  ruthlessLossSeasons: 2,         // on Ruthless, this many big losses in a row is a sacking
  /** Stadium upgrades (business.ts): cost as a share of the revenue base (from the transfer
   *  budget), weeks to build, then home gates x (1 + matchday) and seats x (1 + seats). Cumulative. */
  stadium: {
    levels: [
      { cost: 0.15, weeks: 12, matchday: 0.1, seats: 0.06 },
      { cost: 0.3, weeks: 26, matchday: 0.22, seats: 0.14 },
      { cost: 0.5, weeks: 44, matchday: 0.4, seats: 0.25 },
    ],
  },
  /** Shirt sponsor (business.ts): shares of the revenue base for a season. The board expects the
   *  safe deal's money; the bonus deal pays less unless you finish at or above the board's target. */
  sponsor: {
    safeShare: 0.06,
    bonusBaseShare: 0.03,
    bonusShare: 0.08,
    names: ['Northgate Insurance', 'Bluefin Air', 'Corvane Energy', 'Halden Bank', 'Sundial Travel', 'Kestrel Motors',
      'Meridian Freight', 'Larkspur Mobile', 'Orrin Brewing', 'Tallis Software', 'Quayside Homes', 'Vantor Telecom'],
  },
  /** The mid-season board meeting (business.ts). */
  board: {
    atSeasonShare: 0.5,             // after half the calendar weeks
    boostShare: 0.05,               // an emergency boost: 5% of the revenue base for transfers
    targetTighten: 1,               // ... and the board's target place goes up by one
  },
};

/**
 * Squad size (squads.ts): at most `maxSenior` players aged `seniorAge` or over and `maxTotal` in all.
 * AI clubs trim to it when a window closes and in the summer; the user's best 25 seniors are
 * registered when a window closes and the rest can't play until the next window.
 */
export const SQUAD = {
  seniorAge: 22,
  maxSenior: 25,
  maxTotal: 32,                   // AI clubs (housekeeping: they trim to it)
  userMaxTotal: 40,               // your club: a hard ceiling on signings (the 25-senior registration is the real rule)
  weeksPerSeason: 52,
  payOffShare: 0.5,               // releasing a player pays off half the wages left on his contract
  surplusFeeShare: 0.5,           // AI surplus sold for half its value
};

/**
 * AI squad needs (needs.ts, prompt 11): minimum players per position group. At the start of each
 * window AI clubs buy for the biggest gap first (at most maxBuysPerClub); a club whose best keeper
 * or striker is more than starterDrop below its reputation buys a starter there first. Trimming
 * to the squad limits never takes a group below its minimum.
 */
export const AI_NEEDS = {
  enabled: true,
  minimums: { GK: 2, CB: 4, FB: 3, CM: 4, W: 3, ST: 2 } as Record<'GK' | 'CB' | 'FB' | 'CM' | 'W' | 'ST', number>,
  starterDrop: 6,                 // best GK/ST this far below the club's reputation = a lost starter
  fillerBelow: 8,                 // a gap filler: from reputation - 8 up
  fillerFloor: 16,                // a real gap nobody at the usual level can fill: down to reputation - 16
  freeAgentBelow: 18,             // free agents from reputation - 18 (when nobody at the usual level is for sale)
  fillerWageShare: 0.03,          // ... at up to this share of its weekly wage budget even when over it
  overLimit: 2,                   // a better starter only while the squad is under the 32-player limit + this
  freeAgentMaxAge: 32,
  freeAgentSlack: 6,              // a free agent this close to the usual level is signed before paying a fee
  longInjuryWeeks: 8,             // out this long = doesn't count for the window's needs
  maxBuysPerClub: 2,
};

/**
 * Smaller saves after long careers (compact.ts, prompt 11). Retiring players who matter to the
 * records are kept (name, nationality, position, clubs, season rows), and folded into totals after
 * retiredFullSeasons seasons. Old seasons keep their summary line only; old transfers of players
 * no longer in the save are dropped (yours stay).
 */
export const SAVE_COMPACT = {
  enabled: true,                  // off: nothing is compacted (retired players are still kept)
  keepSeasons: 5,                 // full detail for this many past seasons
  retiredFullSeasons: 3,          // a retired player's season rows, then totals only
  overallList: 15,                // a retired player is kept while he is in the all-time top 15 (Records)...
  clubList: 10,                   // ... or a club's top 10 (its club page) ... or won an award
};

/** Loans (loans.ts). */
export const LOANS = {
  offers: 4,                      // clubs offering to take a player
  repBelow: 4,                    // borrowing clubs: reputation from his OVR - 4...
  repAbove: 8,                    // ...to his OVR + 8
  shareByRole: { key: 1, regular: 0.75, squad: 0.4 } as Record<'key' | 'regular' | 'squad', number>,
  shareRange: [0.25, 1] as [number, number],
  loanInMaxAge: 23,
  loanInMinRank: 11,              // a club's best XI (by OVR) is not loaned out
  /** Promised role: the share of minutes it means, and the recall check in January. */
  promisedShare: { key: 0.8, regular: 0.55, squad: 0.2 } as Record<'key' | 'regular' | 'squad', number>,
  recallBelow: 0.6,               // under 60% of the promised share by January = recallable
  /** Promotion-pool clubs play no fixtures: his appearances there are simulated each week. */
  simAppearance: { key: 0.92, regular: 0.75, squad: 0.35 } as Record<'key' | 'regular' | 'squad', number>,
  simStartShare: { key: 0.95, regular: 0.75, squad: 0.3 } as Record<'key' | 'regular' | 'squad', number>,
  simGoal: { attacker: 0.3, other: 0.06 },
  simAssist: 0.12,
  /** Progression of a loanee: minutes share there x this (a tougher league counts for more). */
  leagueQuality: {
    GB1: 1.1, ES1: 1.05, IT1: 1.05, L1: 1.05, FR1: 1, NL1: 0.95, PO1: 0.95,
    ENG2: 0.95, ES2: 0.9, IT2: 0.9, L2: 0.9, FR2: 0.85, NL2: 0.8, PO2: 0.8, other: 0.8,
  } as Record<string, number>,
  aiPerWindow: [25, 45] as [number, number],   // across all AI clubs
  aiSurplusRank: 20,              // AI clubs loan out youngsters ranked below this in their squad
};

// ----------------------------------------------------------------- value model
export const VALUE = {
  // log10(value) = c0 + c1*OVR + c2*age + c3*age^2 + c4*(POT - OVR),
  // least-squares fit on the real Transfermarkt values at new game (src/engine/career.ts)
  ageClamp: [16, 38] as [number, number], // ages outside the data are clamped before the quadratic
  minValue: 100_000,
  maxValue: 300_000_000,
  yearlyBlendToModel: 0.6,        // new value = 60% model + 40% old value scaled by rating change
};

// ----------------------------------------------------------------- generated players
/** Sub-rating offsets from Overall [ATT, PAS, DEF, PHY, GK] (same as pipeline/build_data.py). */
export const SUB_TEMPLATES: Record<SubPosition, [number, number, number, number, number | null]> = {
  'Goalkeeper': [-40, -12, -20, -8, 2],
  'Centre-Back': [-22, -8, 4, 2, null],
  'Left-Back': [-10, -3, 1, 0, null],
  'Right-Back': [-10, -3, 1, 0, null],
  'Defensive Midfield': [-12, 1, -1, 1, null],
  'Central Midfield': [-6, 4, -6, -1, null],
  'Attacking Midfield': [1, 4, -18, -6, null],
  'Left Midfield': [-2, 2, -12, -3, null],
  'Right Midfield': [-2, 2, -12, -3, null],
  'Left Winger': [2, 0, -22, -5, null],
  'Right Winger': [2, 0, -22, -5, null],
  'Second Striker': [3, 0, -24, -4, null],
  'Centre-Forward': [4, -6, -26, 1, null],
};
export const SUB_NOISE = 3;
export const OUTFIELD_GK_BASE = 10;
/** Youth position mix (weights) for generated intakes. */
export const YOUTH_POSITION_WEIGHTS: [SubPosition, number][] = [
  ['Goalkeeper', 9], ['Centre-Back', 16], ['Left-Back', 7], ['Right-Back', 7],
  ['Defensive Midfield', 8], ['Central Midfield', 12], ['Attacking Midfield', 8],
  ['Left Winger', 9], ['Right Winger', 9], ['Centre-Forward', 15],
];

// ----------------------------------------------------------------- draft mode
export const DRAFT = {
  rerolls: 2,                     // total rerolls per draft
  contractYears: 3,
  depthPlayers: 12,               // leftovers added behind the XI (7 bench + 5 reserves)
  minKeepers: 2,                  // keepers in the whole squad
  minPerGroup: [['Defender', 7], ['Midfield', 6], ['Attack', 4]] as [PosGroup, number][],
};

// ----------------------------------------------------------------- Champions League
export type ClScheduleSlot = {
  stage: 'league' | 'playoff' | 'r16' | 'qf' | 'sf' | 'final';
  leg: 0 | 1 | 2;
  matchday: number;
  afterRound: number;   // played in the midweek after this PL round index (0-based)
  dayOffset: number;    // days after that round's date (Sat -> Tue = 3)
};

/** One UEFA club competition. The Champions League, Europa League and Conference League share it. */
export interface EuroConfig {
  name: string;
  short: string;
  /** Places per league, taken in table order after the earlier competitions' places. */
  allocation: Record<string, number>;
  teams: number;
  potSize: number;
  gamesPerPot: 1 | 2;    // league-phase opponents from each pot (UCL/UEL 2 -> 8 games, UECL 1 -> 6)
  maxOpponentsPerLeague: number;
  directToR16: number;
  playoffTo: number;
  schedule: ClScheduleSlot[];
  prize: { participation: number; leagueWin: number; leagueDraw: number; r16: number; qf: number; sf: number; final: number; winner: number };
  yellowBanThreshold: number;
}

export const CL: EuroConfig = {
  name: 'Champions League',
  short: 'UCL',
  /** Places per league (sums to 36). The 5th-6th Dutch/Portuguese sides stand in for the
   *  smaller nations' champions that are not in the dataset. */
  allocation: { GB1: 4, ES1: 5, IT1: 5, L1: 5, FR1: 5, PO1: 6, NL1: 6 } as Record<string, number>,
  teams: 36,
  potSize: 9,
  gamesPerPot: 2,
  maxOpponentsPerLeague: 2,
  directToR16: 8,        // league phase 1-8 -> round of 16
  playoffTo: 24,         // 9-24 -> knockout play-offs; 25-36 out
  /** Calendar: 2026/27 dates line up with the real UEFA calendar (MD1 15 Sep ... final 29 May). */
  schedule: [
    { stage: 'league', leg: 0, matchday: 1, afterRound: 3, dayOffset: 3 },
    { stage: 'league', leg: 0, matchday: 2, afterRound: 5, dayOffset: 3 },
    { stage: 'league', leg: 0, matchday: 3, afterRound: 7, dayOffset: 3 },
    { stage: 'league', leg: 0, matchday: 4, afterRound: 9, dayOffset: 3 },
    { stage: 'league', leg: 0, matchday: 5, afterRound: 11, dayOffset: 3 },
    { stage: 'league', leg: 0, matchday: 6, afterRound: 13, dayOffset: 3 },
    { stage: 'league', leg: 0, matchday: 7, afterRound: 19, dayOffset: 3 },
    { stage: 'league', leg: 0, matchday: 8, afterRound: 20, dayOffset: 3 },
    { stage: 'playoff', leg: 1, matchday: 0, afterRound: 23, dayOffset: 3 },
    { stage: 'playoff', leg: 2, matchday: 0, afterRound: 24, dayOffset: 3 },
    { stage: 'r16', leg: 1, matchday: 0, afterRound: 26, dayOffset: 3 },
    { stage: 'r16', leg: 2, matchday: 0, afterRound: 27, dayOffset: 3 },
    { stage: 'qf', leg: 1, matchday: 0, afterRound: 30, dayOffset: 3 },
    { stage: 'qf', leg: 2, matchday: 0, afterRound: 31, dayOffset: 3 },
    { stage: 'sf', leg: 1, matchday: 0, afterRound: 33, dayOffset: 3 },
    { stage: 'sf', leg: 2, matchday: 0, afterRound: 34, dayOffset: 3 },
    // the final is the second Saturday after the league season: the FA Cup final has the first
    { stage: 'final', leg: 0, matchday: 0, afterRound: 37, dayOffset: 13 },
  ] as ClScheduleSlot[],
  /** Prize money (EUR), paid into the budget as it is earned. */
  prize: {
    participation: 18_600_000,
    leagueWin: 2_100_000,
    leagueDraw: 700_000,
    r16: 11_000_000,
    qf: 12_500_000,
    sf: 15_000_000,
    final: 18_500_000,
    winner: 6_500_000,
  },
  yellowBanThreshold: 3,          // UEFA: every 3rd yellow = 1-match ban
};

/** Thursday slots in the Champions League midweeks (Sat + 5). */
const thursday = (stage: ClScheduleSlot['stage'], leg: 0 | 1 | 2, matchday: number, afterRound: number): ClScheduleSlot =>
  ({ stage, leg, matchday, afterRound, dayOffset: 5 });

/**
 * Europa League: 36 clubs, 8 league-phase games (2 per pot), then the same knockout path as the
 * Champions League. Thursdays of the Champions League midweeks; the final is the Wednesday after
 * the second-last league weekend (as in the real 2026 calendar).
 * Places: the next club(s) in each table after its Champions League places (PL: 5th). Places
 * left over (there are only seven leagues in the game) go to the next-best clubs across the leagues.
 */
export const UEL: EuroConfig = {
  name: 'Europa League',
  short: 'UEL',
  allocation: { GB1: 1, ES1: 2, IT1: 2, L1: 2, FR1: 2, NL1: 2, PO1: 2 },
  teams: 36,
  potSize: 9,
  gamesPerPot: 2,
  maxOpponentsPerLeague: 2,
  directToR16: 8,
  playoffTo: 24,
  schedule: [
    thursday('league', 0, 1, 3), thursday('league', 0, 2, 5), thursday('league', 0, 3, 7), thursday('league', 0, 4, 9),
    thursday('league', 0, 5, 11), thursday('league', 0, 6, 13), thursday('league', 0, 7, 19), thursday('league', 0, 8, 20),
    thursday('playoff', 1, 0, 23), thursday('playoff', 2, 0, 24), thursday('r16', 1, 0, 26), thursday('r16', 2, 0, 27),
    thursday('qf', 1, 0, 30), thursday('qf', 2, 0, 31), thursday('sf', 1, 0, 33), thursday('sf', 2, 0, 34),
    { stage: 'final', leg: 0, matchday: 0, afterRound: 36, dayOffset: 4 },
  ],
  /** Prize money (EUR), roughly the real 2025/26 Europa League scale. */
  prize: {
    participation: 4_300_000, leagueWin: 450_000, leagueDraw: 150_000,
    r16: 1_750_000, qf: 2_500_000, sf: 3_300_000, final: 6_500_000, winner: 6_000_000,
  },
  yellowBanThreshold: 3,
};

/**
 * Conference League: 36 clubs in 6 pots of 6, one opponent from each pot (6 games, 3 at home),
 * matchdays on the Thursdays of six Champions League midweeks, then the same knockout path. The
 * final is the Wednesday after the last league weekend.
 */
export const UECL: EuroConfig = {
  name: 'Conference League',
  short: 'UECL',
  allocation: { GB1: 1, ES1: 1, IT1: 1, L1: 1, FR1: 1, NL1: 1, PO1: 1 },
  teams: 36,
  potSize: 6,
  gamesPerPot: 1,
  maxOpponentsPerLeague: 2,
  directToR16: 8,
  playoffTo: 24,
  schedule: [
    thursday('league', 0, 1, 5), thursday('league', 0, 2, 7), thursday('league', 0, 3, 9),
    thursday('league', 0, 4, 11), thursday('league', 0, 5, 13), thursday('league', 0, 6, 19),
    thursday('playoff', 1, 0, 23), thursday('playoff', 2, 0, 24), thursday('r16', 1, 0, 26), thursday('r16', 2, 0, 27),
    thursday('qf', 1, 0, 30), thursday('qf', 2, 0, 31), thursday('sf', 1, 0, 33), thursday('sf', 2, 0, 34),
    { stage: 'final', leg: 0, matchday: 0, afterRound: 37, dayOffset: 3 },
  ],
  /** Prize money (EUR), roughly the real 2025/26 Conference League scale. */
  prize: {
    participation: 3_200_000, leagueWin: 400_000, leagueDraw: 133_000,
    r16: 800_000, qf: 1_300_000, sf: 2_500_000, final: 4_000_000, winner: 3_000_000,
  },
  yellowBanThreshold: 3,
};

export const EURO = { ucl: CL, uel: UEL, uecl: UECL } as const;
/**
 * Strength offset of a league's clubs in European games only (log chances made, the opposite for
 * chances conceded; like a club's hidden form). Premier League clubs' ratings sit a little high
 * against the rest of Europe: without it they win the Champions League ~33% of seasons (real ~27%).
 */
export const EURO_LEAGUE_FORM: Record<string, number> = { GB1: -0.05 };
/** The order places are handed out in: Champions League first, then Europa, then Conference League. */
export const EURO_ORDER = ['ucl', 'uel', 'uecl'] as const;

/** Leftover European places: who can fill them. */
export const EURO_FILL = {
  /** Clubs in the relegation places of their table never get a leftover place. */
  skipRelegated: true,
  /** Leagues whose clubs never get a leftover place (the PL has its real allocation only). */
  excludeLeagues: ['GB1'] as string[],
};

// ----------------------------------------------------------------- calendar and recovery
/**
 * Fitness recovery between two games is spread over the days between them: a club that plays on
 * Thursday has 2 of the week's 7 days before the weekend, a Tuesday club 4. Each league week still
 * adds up to exactly one week of recovery. shortRestBoost adds extra recovery (fraction of a week)
 * to players who played in a midweek game followed by a game 2 days or less later (sports-science
 * staff manage the short turnaround). Tuned with calibrate.ts.
 */
export const CALENDAR = {
  shortRestDays: 2,
  shortRestBoost: 0,
};

// ----------------------------------------------------------------- the run-in
/**
 * The run-in (season.ts runInDrive): in the last lastRounds weeks of a league season an AI club
 * within dangerPoints of the last safe place (and no more than hopeGap below it) plays with form
 * +fight; one safe by more than safeBy and more than chaseGap off the europePlaces-th place plays
 * with -coast. League games only; the user's club is the user's business.
 */
export const MATCH_RUN_IN = {
  enabled: true,
  lastRounds: 10,
  dangerPoints: 3,
  hopeGap: 12,
  safeBy: 8,
  europePlaces: 6,
  chaseGap: 6,
  fight: 0.3,
  coast: 0.12,
};

// ----------------------------------------------------------------- real recent form (prompt 11)
/**
 * Real form (form.ts): each club's real points per game over the last seasons (league_form.json)
 * against what its reputation predicts in its league. Part of the gap is blended into its strength
 * (as Overall points) for the first seasons of a new game, then it fades out.
 */
export const FORM = {
  seasonWeights: [0.5, 0.3, 0.2],  // 2025/26, 2024/25, 2023/24 (a club's missing seasons are skipped)
  weight: 0.5,                     // share of the gap (points per game above the rating) that counts
  maxPoints: 3,                    // clamp, Overall points
  pointsToForm: 0.066,             // match strength per Overall point (chances x e^, conceded x e^-)
  decay: [1, 0.6, 0.3],            // share still counting in seasons 1, 2, 3 of a game (0 after)
  minClubs: 6,                     // fewer clubs with data in a league -> no form there
};

// ----------------------------------------------------------------- the other top divisions
/** LaLiga, Serie A, Bundesliga, Ligue 1, Eredivisie and Liga Portugal play every weekend with the PL. */
export const FOREIGN = {
  /** Relegated each season (when relegation is on). 3 everywhere: the 16th-place play-off spots
   *  in Germany, France, the Netherlands and Portugal count as straight relegation. */
  relegation: { ES1: 3, IT1: 3, L1: 3, FR1: 3, NL1: 3, PO1: 3 } as Record<string, number>,
  /** 18-club leagues play 34 rounds: no game on these PL round indexes (a three-week winter
   *  break from 26 Dec, and the final weekend: their season ends a week before the PL's). */
  blankRounds: [16, 17, 18, 37],
  /** Relegation play-offs (when relegation is on). In these leagues only the bottom
   *  relegation - 1 go down directly; the next club up (16th) plays the best remaining pool club
   *  over two legs (first leg at the pool club; aggregate, extra time, penalties). Off = the old
   *  straight relegation of FOREIGN.relegation clubs. */
  relegationPlayoff: true,
  playoffLeagues: ['L1', 'FR1', 'NL1', 'PO1'] as string[],
  promotedBudgetBonus: 10_000_000,   // newly promoted clubs in those leagues
  /** Each league's scoring character: multiplies every chance's xG in its league games
   *  (Bundesliga and Eredivisie games are goal-fests, Serie A tighter). Champions League games use 1. */
  //  Tuned so each league's goals/game matches its 2021/22-2025/26 average in the dataset:
  //  LaLiga 2.59, Serie A 2.61, Bundesliga 3.18, Ligue 1 2.82, Eredivisie 3.06, Liga Portugal 2.65.
  goalScale: { ES1: 0.92, IT1: 0.99, L1: 1.21, FR1: 1.04, NL1: 1.22, PO1: 1.06 } as Record<string, number>,
  /**
   * Lower-half lift: market-value ratings make the bottom half of these leagues look weaker than it
   * plays (revenue gaps are wider than in England). A club below its league's median reputation
   * plays as if this share of the gap were closed (in Overall points, through its match form; every
   * competition, the user's club too). 0 = none.
   */
  lowerHalfLift: { GB1: 0, ES1: 0, IT1: 0, L1: 0.8, FR1: 0.3, NL1: 0.3, PO1: 0.4 } as Record<string, number>,
  /**
   * Squeeze: below each league's top squeezeTop clubs, AI clubs play this share of the way to the
   * league's median reputation (through their match form): the mid-table a little weaker, the
   * bottom a little stronger. Real leagues are tighter from 5th place down than the ratings say.
   */
  squeeze: { GB1: 0, ES1: 0, IT1: 0, L1: 0, FR1: 0, NL1: 0, PO1: 0 } as Record<string, number>,
  squeezeTop: 3,
  /** Each league's drawing character: chance rate while level from MATCH.levelLateFromMinute
   *  (default MATCH.levelLateChanceMult). Empty: tried for LaLiga's tight lower half (ES1 0.7),
   *  it cost goals and title points without lifting 17th place. */
  levelLate: {} as Record<string, number>,
  /** Prize money by finishing position: first place, minus this much per place lower. */
  prizeMoneyFirst: 30_000_000,
  prizeMoneyStep: 1_500_000,
  /** Prize (TV) money scale by division: LaLiga and Serie A pay more than the Eredivisie. */
  prizeScale: { ES1: 1, IT1: 0.9, L1: 0.9, FR1: 0.6, NL1: 0.3, PO1: 0.3 } as Record<string, number>,
};

// ----------------------------------------------------------------- league tables
/**
 * How clubs level on points are separated, per league.
 * 'gd'  : goal difference, then goals scored (Premier League, Bundesliga, Ligue 1, Eredivisie,
 *         Liga Portugal, Champions League).
 * 'h2h' : head-to-head points, then head-to-head goal difference (a mini-league between all the
 *         level clubs), then overall goal difference, then goals scored (LaLiga, Serie A). As in
 *         LaLiga, head-to-head only counts once every game between the level clubs has been played;
 *         until then goal difference decides.
 */
export const TIEBREAK: Record<string, 'gd' | 'h2h'> = { ES1: 'h2h', IT1: 'h2h' };

// ----------------------------------------------------------------- extra time & penalties
export const KNOCKOUT = {
  extraTimeSubs: 1,               // extra substitution allowed in extra time
  penBase: 0.76,                  // conversion at ATT == GK
  penSkill: 0.004,                // per point of (taker ATT - keeper GK)
  penClamp: [0.6, 0.9] as [number, number],
};

// ---------------------------------------------------------------- set pieces and captain
/**
 * Set pieces. A small slice of chances become penalties or direct free kicks, taken by the chosen
 * taker (or the best one on the pitch). Corners do not add chances: some assisted goals are
 * credited to the corner taker instead. Open-play chances are scaled down by openPlayXgComp so the
 * total goals per game stay where calibration put them.
 */
export const SET_PIECES = {
  penaltyShare: 0.0105,           // share of chances that are penalties (~0.27 a game, as in the PL)
  freeKickShare: 0.03,            // share of chances that are direct free-kick shots (~0.8 a game)
  penBase: 0.76,                  // penalty conversion at taker skill == keeper GK
  penSkill: 0.003,                // per point of (taker skill - keeper GK)
  penClamp: [0.62, 0.88] as [number, number],
  fkXg: 0.065,                    // direct free-kick xG at taker skill == keeper GK
  fkSkillK: 0.02,                 // exp(K * (taker skill - keeper GK))
  cornerAssistShare: 0.1,         // share of assisted open-play goals that come from a corner
  refXgPerShot: 0.102,            // effective open-play xG per chance for the compensation below (fitted
                                  // with calibrate.ts: the xG clamps blunt a plain rescale, so it sits below the raw 0.114)
  /** Skill blends (ATT, PAS) for each job. */
  penaltyBlend: [0.8, 0.2] as [number, number],
  freeKickBlend: [0.5, 0.5] as [number, number],
  cornerBlend: [0.1, 0.9] as [number, number],
  /** Captain pick: OVR plus this per year of age over 24 (experience). */
  captainAgeBonus: 0.6,
};
/** Scale on open-play xG that keeps goals per game unchanged once penalties and free kicks exist. */
export const OPEN_PLAY_XG_COMP = (() => {
  const s = SET_PIECES;
  const m = s.refXgPerShot;
  const setPieceXg = s.penaltyShare * s.penBase + s.freeKickShare * s.fkXg;
  return (m - setPieceXg) / ((1 - s.penaltyShare - s.freeKickShare) * m);
})();

// ----------------------------------------------------------------- domestic cups
/**
 * Domestic knockout cups. Each round lists who enters there:
 *   top        every club of the cup's top division
 *   topEuro    top-division clubs playing in a European competition this season
 *   topNonEuro the other top-division clubs
 *   pool       the clubs of its second-division pool
 *   minnows    generated lower-league clubs: a number, or 'fill' (as many as the bracket needs)
 * Dates: [afterRound, dayOffset] per leg, like the European slots (Sat + 4 = Wednesday; +7 = the
 * next Saturday, a league-free weekend). `rotate`: AI clubs rest players against weaker opponents.
 * `extraTime` false = a draw goes straight to penalties. `prize`: paid to every club that wins a tie
 * in this round (EUR); `winner`/`runnerUp` for the final.
 */
export type CupEntry = 'top' | 'topEuro' | 'topNonEuro' | 'pool';
export interface CupRoundConfig {
  id: 'r1' | 'r2' | 'r3' | 'r4' | 'r5' | 'r16' | 'qf' | 'sf' | 'final';
  label: string;
  dates: [number, number][];      // one per leg (afterRound -1 = before the first league weekend)
  enter?: CupEntry[];
  minnows?: number | 'fill';
  neutral?: boolean;
  extraTime: boolean;
  rotate: boolean;
  prize: number;
}
export interface CupConfig {
  name: string;
  short: string;
  /** Fixed-entry one-off trophies (prompt 9): 'super2' champions v cup winners; 'super4' league 1st
   *  and 2nd plus the cup finalists; 'usc' Champions League v Europa League winners; 'cwc' the Club
   *  World Cup. Missing = an ordinary knockout cup with a draw. */
  kind?: 'super2' | 'super4' | 'usc' | 'cwc';
  fromCup?: string;               // super2/super4: the national cup whose finalists qualify
  league: string;                 // the top division whose clubs play in it ('EUR'/'WLD' for usc/cwc)
  minnowLeague: string;           // where its generated clubs "play" (never simulated)
  rounds: CupRoundConfig[];
  winnerPrize: number;
  runnerUpPrize: number;
  yellowBanThreshold: number;     // every Nth yellow in this cup = a one-match ban in it
}

export const CUPS = {
  /** FA Cup (2026/27 dates). Rounds 1-2 are lower-league clubs only (the first on the November
   *  international weekend); PL and Championship-pool clubs enter in round 3 on the league-free
   *  first weekend of January. Single games, extra time then penalties; semi-finals and the final
   *  at a neutral ground. The final is the Saturday after the last league weekend. */
  fac: {
    name: 'FA Cup', short: 'FAC', league: 'GB1', minnowLeague: 'ENG3', yellowBanThreshold: 5,
    winnerPrize: 2_300_000, runnerUpPrize: 1_150_000,
    rounds: [
      { id: 'r1', label: 'First round', dates: [[10, 7]], minnows: 'fill', extraTime: true, rotate: false, prize: 47_000 },
      { id: 'r2', label: 'Second round', dates: [[14, 1]], minnows: 36, extraTime: true, rotate: false, prize: 78_000 },
      { id: 'r3', label: 'Third round', dates: [[17, 7]], enter: ['top', 'pool'], extraTime: true, rotate: true, prize: 122_000 },
      { id: 'r4', label: 'Fourth round', dates: [[22, 4]], extraTime: true, rotate: true, prize: 140_000 },
      { id: 'r5', label: 'Fifth round', dates: [[25, 4]], extraTime: true, rotate: false, prize: 260_000 },
      { id: 'qf', label: 'Quarter-finals', dates: [[29, 4]], extraTime: true, rotate: false, prize: 520_000 },
      { id: 'sf', label: 'Semi-finals', dates: [[32, 4]], neutral: true, extraTime: true, rotate: false, prize: 1_150_000 },
      { id: 'final', label: 'Final', dates: [[37, 6]], neutral: true, extraTime: true, rotate: false, prize: 0 },
    ],
  },
  /** League Cup (2026/27 dates, Wednesdays in midweeks with no European games). PL clubs in Europe
   *  enter in round 3, everyone else in round 2 with generated lower-league clubs filling the
   *  bracket. Single games go straight to penalties; two-legged semi-finals (aggregate, then
   *  penalties); the final at a neutral ground with extra time. */
  efl: {
    name: 'League Cup', short: 'EFL', league: 'GB1', minnowLeague: 'ENG3', yellowBanThreshold: 5,
    winnerPrize: 120_000, runnerUpPrize: 60_000,
    rounds: [
      { id: 'r2', label: 'Second round', dates: [[1, 4]], enter: ['topNonEuro', 'pool'], minnows: 'fill', extraTime: false, rotate: true, prize: 30_000 },
      { id: 'r3', label: 'Third round', dates: [[4, 4]], enter: ['topEuro'], extraTime: false, rotate: true, prize: 35_000 },
      { id: 'r4', label: 'Fourth round', dates: [[8, 4]], extraTime: false, rotate: true, prize: 50_000 },
      { id: 'qf', label: 'Quarter-finals', dates: [[14, 4]], extraTime: false, rotate: false, prize: 100_000 },
      { id: 'sf', label: 'Semi-finals', dates: [[18, 4], [21, 4]], extraTime: false, rotate: false, prize: 200_000 },
      { id: 'final', label: 'Final', dates: [[28, 4]], neutral: true, extraTime: true, rotate: false, prize: 0 },
    ],
  },
  // ---- the other six countries (formats simplified; see each note)
  /** Copa del Rey: 64-club first round (LaLiga, the LaLiga 2 pool, lower-league clubs), single games
   *  with extra time and penalties, two-legged semi-finals, final at a neutral ground in late April. */
  cdr: {
    name: 'Copa del Rey', short: 'CDR', league: 'ES1', minnowLeague: 'ES3', yellowBanThreshold: 5,
    winnerPrize: 1_600_000, runnerUpPrize: 800_000,
    rounds: [
      { id: 'r1', label: 'First round', dates: [[8, 4]], enter: ['top', 'pool'], minnows: 'fill', extraTime: true, rotate: true, prize: 30_000 },
      { id: 'r2', label: 'Round of 32', dates: [[12, 4]], extraTime: true, rotate: true, prize: 60_000 },
      { id: 'r3', label: 'Round of 16', dates: [[17, 4]], extraTime: true, rotate: true, prize: 120_000 },
      { id: 'qf', label: 'Quarter-finals', dates: [[21, 4]], extraTime: true, rotate: false, prize: 250_000 },
      { id: 'sf', label: 'Semi-finals', dates: [[22, 4], [25, 4]], extraTime: true, rotate: false, prize: 500_000 },
      { id: 'final', label: 'Final', dates: [[32, 4]], neutral: true, extraTime: true, rotate: false, prize: 0 },
    ],
  },
  /** Coppa Italia: 32 clubs (Serie A, the Serie B pool, a few lower-league clubs) from August,
   *  single games with extra time and penalties, two-legged semi-finals, final in mid-May. */
  cit: {
    name: 'Coppa Italia', short: 'CIT', league: 'IT1', minnowLeague: 'IT3', yellowBanThreshold: 5,
    winnerPrize: 4_500_000, runnerUpPrize: 2_000_000,
    rounds: [
      { id: 'r1', label: 'First round', dates: [[0, 4]], enter: ['top', 'pool'], minnows: 'fill', extraTime: true, rotate: true, prize: 100_000 },
      { id: 'r3', label: 'Round of 16', dates: [[14, 4]], extraTime: true, rotate: true, prize: 200_000 },
      { id: 'qf', label: 'Quarter-finals', dates: [[22, 4]], extraTime: true, rotate: false, prize: 400_000 },
      { id: 'sf', label: 'Semi-finals', dates: [[25, 4], [29, 4]], extraTime: true, rotate: false, prize: 800_000 },
      { id: 'final', label: 'Final', dates: [[35, 4]], neutral: true, extraTime: true, rotate: false, prize: 0 },
    ],
  },
  /** DFB-Pokal: 64-club first round in August, single games with extra time and penalties, final at
   *  a neutral ground on the Saturday the 18-club Bundesliga has finished (the Berlin final). */
  dfb: {
    name: 'DFB-Pokal', short: 'DFB', league: 'L1', minnowLeague: 'L3', yellowBanThreshold: 5,
    winnerPrize: 4_300_000, runnerUpPrize: 2_900_000,
    rounds: [
      { id: 'r1', label: 'First round', dates: [[0, 4]], enter: ['top', 'pool'], minnows: 'fill', extraTime: true, rotate: true, prize: 200_000 },
      { id: 'r2', label: 'Second round', dates: [[8, 4]], extraTime: true, rotate: true, prize: 400_000 },
      { id: 'r3', label: 'Round of 16', dates: [[14, 4]], extraTime: true, rotate: true, prize: 800_000 },
      { id: 'qf', label: 'Quarter-finals', dates: [[25, 4]], extraTime: true, rotate: false, prize: 1_600_000 },
      { id: 'sf', label: 'Semi-finals', dates: [[32, 4]], extraTime: true, rotate: false, prize: 3_200_000 },
      { id: 'final', label: 'Final', dates: [[36, 7]], neutral: true, extraTime: true, rotate: false, prize: 0 },
    ],
  },
  /** Coupe de France: Ligue 1 and the Ligue 2 pool enter the round of 64 in December with
   *  lower-league clubs; drawn games go straight to penalties (extra time in the final only). */
  cdf: {
    name: 'Coupe de France', short: 'CDF', league: 'FR1', minnowLeague: 'FR3', yellowBanThreshold: 5,
    winnerPrize: 1_500_000, runnerUpPrize: 750_000,
    rounds: [
      { id: 'r1', label: 'Round of 64', dates: [[15, 4]], enter: ['top', 'pool'], minnows: 'fill', extraTime: false, rotate: true, prize: 20_000 },
      { id: 'r2', label: 'Round of 32', dates: [[18, 4]], extraTime: false, rotate: true, prize: 40_000 },
      { id: 'r3', label: 'Round of 16', dates: [[22, 4]], extraTime: false, rotate: true, prize: 80_000 },
      { id: 'qf', label: 'Quarter-finals', dates: [[25, 4]], extraTime: false, rotate: false, prize: 160_000 },
      { id: 'sf', label: 'Semi-finals', dates: [[29, 4]], extraTime: false, rotate: false, prize: 400_000 },
      { id: 'final', label: 'Final', dates: [[36, 7]], neutral: true, extraTime: true, rotate: false, prize: 0 },
    ],
  },
  /** KNVB Beker: 32 clubs (Eredivisie, the Eerste Divisie pool, lower-league clubs) from October,
   *  single games with extra time and penalties, final at a neutral ground in late April. */
  knvb: {
    name: 'KNVB Beker', short: 'KNV', league: 'NL1', minnowLeague: 'NL3', yellowBanThreshold: 5,
    winnerPrize: 1_000_000, runnerUpPrize: 400_000,
    rounds: [
      { id: 'r1', label: 'First round', dates: [[8, 4]], enter: ['top', 'pool'], minnows: 'fill', extraTime: true, rotate: true, prize: 20_000 },
      { id: 'r3', label: 'Round of 16', dates: [[14, 4]], extraTime: true, rotate: true, prize: 40_000 },
      { id: 'qf', label: 'Quarter-finals', dates: [[21, 4]], extraTime: true, rotate: false, prize: 80_000 },
      { id: 'sf', label: 'Semi-finals', dates: [[25, 4]], extraTime: true, rotate: false, prize: 160_000 },
      { id: 'final', label: 'Final', dates: [[32, 4]], neutral: true, extraTime: true, rotate: false, prize: 0 },
    ],
  },
  /** Taça de Portugal: 32 clubs (Liga Portugal, the Liga Portugal 2 pool, lower-league clubs) from
   *  October, single games with extra time and penalties, two-legged semi-finals, final at a neutral
   *  ground on the Saturday after the 18-club league has finished. */
  tdp: {
    name: 'Taça de Portugal', short: 'TDP', league: 'PO1', minnowLeague: 'PO3', yellowBanThreshold: 5,
    winnerPrize: 1_000_000, runnerUpPrize: 400_000,
    rounds: [
      { id: 'r1', label: 'Third round', dates: [[8, 4]], enter: ['top', 'pool'], minnows: 'fill', extraTime: true, rotate: true, prize: 15_000 },
      { id: 'r3', label: 'Round of 16', dates: [[14, 4]], extraTime: true, rotate: true, prize: 30_000 },
      { id: 'qf', label: 'Quarter-finals', dates: [[21, 4]], extraTime: true, rotate: false, prize: 60_000 },
      { id: 'sf', label: 'Semi-finals', dates: [[25, 4], [29, 4]], extraTime: true, rotate: false, prize: 120_000 },
      { id: 'final', label: 'Final', dates: [[36, 7]], neutral: true, extraTime: true, rotate: false, prize: 0 },
    ],
  },
  // ---------------------------------------------------------------- one-off trophies (prompt 9)
  // Single games at a neutral ground that go straight to penalties after 90 minutes. Pre-season ones
  // use afterRound -1: the Sunday (-6) or Saturday (-7) before the first league weekend.
  /** Community Shield: league champions v FA Cup winners (the runners-up if one club won both). */
  csh: {
    fromCup: 'fac', kind: 'super2', name: 'Community Shield', short: 'CSH', league: 'GB1', minnowLeague: 'ENG3', yellowBanThreshold: 99,
    winnerPrize: 1_000_000, runnerUpPrize: 500_000,
    rounds: [{ id: 'final', label: 'Final', dates: [[-1, -6]], neutral: true, extraTime: false, rotate: false, prize: 0 }],
  },
  /** Supercopa de España: four clubs (league 1st and 2nd, Copa del Rey finalists), semi-finals on the
   *  Friday and the final on the Sunday of the league-free weekend in January. */
  sce: {
    fromCup: 'cdr', kind: 'super4', name: 'Supercopa de España', short: 'SCE', league: 'ES1', minnowLeague: 'ES3', yellowBanThreshold: 99,
    winnerPrize: 4_000_000, runnerUpPrize: 2_000_000,
    rounds: [
      { id: 'sf', label: 'Semi-finals', dates: [[17, 6]], neutral: true, extraTime: false, rotate: false, prize: 1_000_000 },
      { id: 'final', label: 'Final', dates: [[17, 8]], neutral: true, extraTime: false, rotate: false, prize: 0 },
    ],
  },
  /** Supercoppa Italiana: the same four-club format, Wednesday semi-finals and a Sunday final. */
  sci: {
    fromCup: 'cit', kind: 'super4', name: 'Supercoppa Italiana', short: 'SCI', league: 'IT1', minnowLeague: 'IT3', yellowBanThreshold: 99,
    winnerPrize: 3_500_000, runnerUpPrize: 1_700_000,
    rounds: [
      { id: 'sf', label: 'Semi-finals', dates: [[17, 4]], neutral: true, extraTime: false, rotate: false, prize: 800_000 },
      { id: 'final', label: 'Final', dates: [[17, 8]], neutral: true, extraTime: false, rotate: false, prize: 0 },
    ],
  },
  /** DFL-Supercup: Bundesliga champions v DFB-Pokal winners, the Saturday before the season. */
  dfls: {
    fromCup: 'dfb', kind: 'super2', name: 'DFL-Supercup', short: 'DFL', league: 'L1', minnowLeague: 'L3', yellowBanThreshold: 99,
    winnerPrize: 1_000_000, runnerUpPrize: 500_000,
    rounds: [{ id: 'final', label: 'Final', dates: [[-1, -7]], neutral: true, extraTime: false, rotate: false, prize: 0 }],
  },
  /** Trophée des Champions: Ligue 1 champions v Coupe de France winners. */
  tdc: {
    fromCup: 'cdf', kind: 'super2', name: 'Trophée des Champions', short: 'TDC', league: 'FR1', minnowLeague: 'FR3', yellowBanThreshold: 99,
    winnerPrize: 1_000_000, runnerUpPrize: 500_000,
    rounds: [{ id: 'final', label: 'Final', dates: [[-1, -6]], neutral: true, extraTime: false, rotate: false, prize: 0 }],
  },
  /** Johan Cruijff Schaal: Eredivisie champions v KNVB Beker winners. */
  jcs: {
    fromCup: 'knvb', kind: 'super2', name: 'Johan Cruijff Schaal', short: 'JCS', league: 'NL1', minnowLeague: 'NL3', yellowBanThreshold: 99,
    winnerPrize: 500_000, runnerUpPrize: 250_000,
    rounds: [{ id: 'final', label: 'Final', dates: [[-1, -6]], neutral: true, extraTime: false, rotate: false, prize: 0 }],
  },
  /** Supertaça Cândido de Oliveira: Liga Portugal champions v Taça de Portugal winners. */
  stp: {
    fromCup: 'tdp', kind: 'super2', name: 'Supertaça', short: 'STP', league: 'PO1', minnowLeague: 'PO3', yellowBanThreshold: 99,
    winnerPrize: 500_000, runnerUpPrize: 250_000,
    rounds: [{ id: 'final', label: 'Final', dates: [[-1, -6]], neutral: true, extraTime: false, rotate: false, prize: 0 }],
  },
  /** UEFA Super Cup: Champions League winners v Europa League winners, the Wednesday before the season. */
  usc: {
    kind: 'usc', name: 'UEFA Super Cup', short: 'USC', league: 'EUR', minnowLeague: 'ENG3', yellowBanThreshold: 99,
    winnerPrize: 5_000_000, runnerUpPrize: 4_000_000,
    rounds: [{ id: 'final', label: 'Final', dates: [[-1, -3]], neutral: true, extraTime: false, rotate: false, prize: 0 }],
  },
  /** Club World Cup (every four years, CLUB_WORLD_CUP): 16 clubs in June after the European
   *  finals, single games at neutral grounds. */
  cwc: {
    kind: 'cwc', name: 'Club World Cup', short: 'CWC', league: 'WLD', minnowLeague: 'WLD', yellowBanThreshold: 2,
    winnerPrize: 30_000_000, runnerUpPrize: 15_000_000,
    rounds: [
      { id: 'r16', label: 'Round of 16', dates: [[37, 19]], neutral: true, extraTime: false, rotate: false, prize: 7_000_000 },
      { id: 'qf', label: 'Quarter-finals', dates: [[37, 23]], neutral: true, extraTime: false, rotate: false, prize: 10_000_000 },
      { id: 'sf', label: 'Semi-finals', dates: [[37, 27]], neutral: true, extraTime: false, rotate: false, prize: 12_000_000 },
      { id: 'final', label: 'Final', dates: [[37, 32]], neutral: true, extraTime: false, rotate: false, prize: 0 },
    ],
  },
} satisfies Record<string, CupConfig>;
export type DomCupId = keyof typeof CUPS;

/**
 * Club World Cup: every `everyYears` seasons from `firstSeason` (2028 = the 2028/29 season, played in
 * June 2029). 8 European clubs: the last `recentWinners` Champions League winners, then the best
 * by reputation, at most `maxPerCountry` from one league. 8 rest-of-the-world clubs (not in the
 * data, so their squads are generated like the cup minnows, around `rating`).
 */
export const CLUB_WORLD_CUP = {
  firstSeason: 2028,
  everyYears: 4,
  european: 8,
  recentWinners: 4,
  maxPerCountry: 2,
  world: [
    { name: 'Flamengo', nation: 'Brazil', rating: 76 },
    { name: 'Palmeiras', nation: 'Brazil', rating: 75 },
    { name: 'Al Hilal', nation: 'Saudi Arabia', rating: 76 },
    { name: 'River Plate', nation: 'Argentina', rating: 74 },
    { name: 'Boca Juniors', nation: 'Argentina', rating: 73 },
    { name: 'Monterrey', nation: 'Mexico', rating: 71 },
    { name: 'Al Ahly', nation: 'Egypt', rating: 70 },
    { name: 'Urawa Red Diamonds', nation: 'Japan', rating: 68 },
  ],
};

/**
 * Generated lower-league clubs for the cups. Ratings are well below the promotion pools: the first
 * `tiers[0].n` play at League One level, the next at League Two level, the rest are non-league.
 * Their squads are generated from the club's seed for each match (they never play a league game).
 */
export const MINNOWS = {
  count: 108,
  /** Ratings below the country's promotion-pool average (England's pool is ~72: 62-66, 58-62, 48-57). */
  tiers: [
    { n: 24, below: [6, 10] as [number, number] },
    { n: 24, below: [10, 14] as [number, number] },
    { n: 60, below: [15, 24] as [number, number] },
  ],
  squadSpread: 4,                 // player Overall = club rating +/- this
  formation: '4-4-2' as const,
  parkTheBusGap: 3,               // sit deep when the opponent's rating is this much higher
};

/**
 * Cup squad rotation (AI clubs, rounds with rotate: true). A club stronger than its opponent by
 * more than `startGap` reputation points rests one more of its best players for every `perPlayer`
 * points, up to `max` (the keeper is rested from `keeperFrom` players on).
 */
export const CUP_ROTATION = {
  startGap: 2,
  perPlayer: 1.5,
  max: 7,
  keeperFrom: 4,
};
