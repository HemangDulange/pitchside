// Club finances (your club). Income: TV (an equal share each week plus a merit payment for the
// final position), matchday (each home game; cup and European nights earn more), commercial deals
// (each week) and prize money (league position, cups and Europe). Costs: the wage bill and running
// costs, paid each week, and contracts paid off. All of it is sized from the club's revenue base:
// its wage budget for a year divided by FINANCE.wageToRevenue, so a bigger club earns and spends
// more. The board compares the operating result (income without prize money, minus wages and
// running costs) with what it expected (your wage budget, your target position): half the
// difference is added to or cut from next summer's transfer budget. Big losses worry the board;
// on Ruthless two in a row get you sacked. Pure TypeScript.
import { addAlert } from './alerts';
import { expectedSponsor, makeSponsorOffers, maybeBoardMeeting, sponsorBonus, sponsorWeek, stadiumGateMult, stadiumWeek } from './business';
import { computeTable, mainLeague, tieRule } from './season';
import { FINANCE, SEASON } from './config';
import { activeCups } from './cups';
import { userWageBudget, wageBill, wageBudgetFor } from './contracts';
import { activeEuro } from './europe';
import type { FinanceLedger, FinanceSeason, GameState } from './types';

export const emptyLedger = (): FinanceLedger => ({ tv: 0, matchday: 0, commercial: 0, prize: 0, wages: 0, running: 0, sponsor: 0 });

function shares(league: string) {
  return FINANCE.streams[league] ?? FINANCE.streams.other;
}

/** A club's revenue base for a season: a year of its formula wage budget / FINANCE.wageToRevenue. */
export function revenueBase(state: GameState, clubId: number): number {
  return (wageBudgetFor(state.clubs[clubId]) * FINANCE.weeks) / FINANCE.wageToRevenue;
}

/** Start the books for a season (new game, rollover, or a save migrated mid-season). */
export function openBooks(state: GameState, fromRound = 0): void {
  state.finance.ledger = emptyLedger();
  state.finance.fromRound = fromRound;
  state.finance.base = revenueBase(state, state.userClubId);
  state.finance.wageBudgetSum = 0;
  state.finance.homeGames = 0;
  state.finance.warnedLoss = false;
  // the summer's sponsor offers (business.ts)
  makeSponsorOffers(state);
  if (state.sponsorOffers?.length && state.mode === 'career') {
    addAlert(state, { id: `sponsor-${state.season}`, kind: 'sponsor', text: 'Two sponsors want their name on your shirt this season: choose a deal on the Finances page.', stop: false });
  }
}

function ledger(state: GameState): FinanceLedger {
  if (!state.finance.ledger) openBooks(state, state.currentRound);
  return state.finance.ledger!;
}

/** Each of the 38 calendar weeks: wages, running costs, commercial income and the equal TV share. */
export function weeklyFinances(state: GameState): void {
  const l = ledger(state);
  const base = state.finance.base ?? revenueBase(state, state.userClubId);
  const s = shares(state.clubs[state.userClubId].league);
  l.wages += wageBill(state, state.userClubId);
  l.running += (base * FINANCE.runningShare) / SEASON.rounds;
  l.commercial += (base * s.commercial) / SEASON.rounds;
  l.tv += (base * s.tv * (1 - FINANCE.tvMeritShare)) / SEASON.rounds;
  l.sponsor = (l.sponsor ?? 0) + sponsorWeek(state);
  stadiumWeek(state);
  state.finance.wageBudgetSum = (state.finance.wageBudgetSum ?? 0) + userWageBudget(state);
  // the board keeps an eye on it: a warning once a season when the projection is well short
  if (state.mode === 'career' && !state.finance.warnedLoss && state.currentRound >= FINANCE.warnFromRound) {
    const b = seasonBooks(state);
    if (b.projectedOperating < b.expected - FINANCE.warnShare * base) {
      state.finance.warnedLoss = true;
      const text = `The board is worried about the finances: the club is heading for ${eur(b.projectedOperating)} against the ${eur(b.expected)} they expected. Bring the wage bill down or it will cost you transfer budget.`;
      state.news.unshift({ season: state.season, round: state.currentRound, text });
      addAlert(state, { id: `fin-${state.season}`, kind: 'finance', text, stop: false });
    }
  }
  // halfway: the board meeting (business.ts)
  if (state.mode === 'career' && state.boardMeeting?.season !== state.season && state.currentRound >= Math.floor(SEASON.rounds * FINANCE.board.atSeasonShare)) {
    const b = seasonBooks(state);
    const pos = computeTable(state.fixtures, state.leagueClubIds, state.clubs, tieRule(mainLeague(state))).findIndex((r) => r.clubId === state.userClubId) + 1;
    maybeBoardMeeting(state, { projected: b.projectedOperating, expected: b.expected, pos });
  }
}

/** Gate money for one of your matches (home games, and half a neutral-ground gate). */
export function matchdayIncome(state: GameState, comp: string, home: boolean, neutral: boolean): number {
  if (!home && !neutral) return 0;
  const base = state.finance.base ?? revenueBase(state, state.userClubId);
  const s = shares(state.clubs[state.userClubId].league);
  const perLeagueHome = (base * s.matchday) / (FINANCE.leagueHomeGames[state.clubs[state.userClubId].league] ?? 19);
  const gate = comp === 'league' ? 1 : comp === 'ucl' || comp === 'uel' || comp === 'uecl' ? FINANCE.europeGate : FINANCE.cupGate;
  const x = perLeagueHome * gate * (neutral ? FINANCE.neutralGate : stadiumGateMult(state));
  const l = ledger(state);
  l.matchday += x;
  if (comp === 'league' && home) state.finance.homeGames = (state.finance.homeGames ?? 0) + 1;
  return x;
}

/** Prize money from cups and Europe so far this season (paid as it is earned). */
function cupPrize(state: GameState): number {
  let x = 0;
  for (const c of [...activeEuro(state), ...activeCups(state)]) x += c.earnings[state.userClubId] ?? 0;
  return x;
}

/** The TV merit payment for a final position (the average place earns the average payment). */
export function tvMerit(state: GameState, pos: number, clubs: number): number {
  const base = state.finance.base ?? revenueBase(state, state.userClubId);
  const s = shares(state.clubs[state.userClubId].league);
  const merit = clubs > 1 ? 1 - (pos - 1) / (clubs - 1) : 0.5;
  return base * s.tv * FINANCE.tvMeritShare * 2 * merit;
}

export interface Books {
  ledger: FinanceLedger;   // with cup and European prize money included in `prize`
  income: number;
  costs: number;
  operating: number;       // income without prize money - wages - running costs
  expected: number;        // what the board expects for the whole season
  projectedOperating: number;
  weeks: number;           // calendar weeks booked so far
  totalWeeks: number;
  sales: number;
  purchases: number;
  severance: number;
  result: number;          // operating + prize - contracts paid off (transfers are the board's budget)
}

/** The season so far, the board's expectation and a projection to the end of the season. */
export function seasonBooks(state: GameState): Books {
  const l0 = ledger(state);
  const base = state.finance.base ?? revenueBase(state, state.userClubId);
  const s = shares(state.clubs[state.userClubId].league);
  const fromRound = state.finance.fromRound ?? 0;
  const totalWeeks = SEASON.rounds - fromRound;
  const weeks = Math.max(0, Math.min(totalWeeks, state.currentRound - fromRound));
  const done = state.phase === 'seasonEnd' || state.phase === 'sacked' || state.phase === 'gameOver';
  const l: FinanceLedger = { ...l0, prize: l0.prize + (state.finance.closed ? 0 : cupPrize(state)) };
  const operating = l.tv + l.matchday + l.commercial + (l.sponsor ?? 0) - l.wages - l.running;
  // the board: the season's income at your target position, your wage budget used to ~92%, the
  // safe sponsor deal (not the stadium's extra gates: that is your investment)
  const share = totalWeeks / SEASON.rounds;
  const n = mainClubs(state);
  const expMerit = tvMerit(state, state.expectedPos || Math.ceil(n / 2), n);
  const avgWageBudget = weeks > 0 ? (state.finance.wageBudgetSum ?? 0) / weeks : userWageBudget(state);
  const expected = share * (base * (s.tv * (1 - FINANCE.tvMeritShare) + s.matchday + s.commercial - FINANCE.runningShare) + expectedSponsor(state))
    + (fromRound === 0 ? expMerit : expMerit * share)
    - avgWageBudget * totalWeeks * FINANCE.expectedWageUsage;
  // projection: the rest of the weeks at this season's rates and today's wage bill, the rest of the
  // league home games, the merit payment at the target position until it is paid
  const left = done ? 0 : totalWeeks - weeks;
  // the weeks to come at this season's rates and today's wage bill
  const sponsorPerWeek = state.sponsor?.season === state.season ? state.sponsor.perSeason / SEASON.rounds : expectedSponsor(state) / SEASON.rounds;
  const perWeek = (base * (s.tv * (1 - FINANCE.tvMeritShare) + s.commercial - FINANCE.runningShare)) / SEASON.rounds + sponsorPerWeek - wageBill(state, state.userClubId);
  const leagueHomeLeft = done ? 0 : Math.max(0, (FINANCE.leagueHomeGames[state.clubs[state.userClubId].league] ?? 19) * share - (state.finance.homeGames ?? 0));
  const perHome = ((base * s.matchday) / (FINANCE.leagueHomeGames[state.clubs[state.userClubId].league] ?? 19)) * stadiumGateMult(state);
  const projectedOperating = operating + perWeek * left + perHome * leagueHomeLeft + (state.finance.closed ? 0 : expMerit);
  const income = l.tv + l.matchday + l.commercial + (l.sponsor ?? 0) + l.prize;
  const costs = l.wages + l.running + (state.finance.severance ?? 0);
  return {
    ledger: l, income, costs, operating, expected, projectedOperating, weeks, totalWeeks,
    sales: state.finance.sales, purchases: state.finance.purchases, severance: state.finance.severance ?? 0,
    result: operating + l.prize - (state.finance.severance ?? 0),
  };
}

function mainClubs(state: GameState): number {
  return state.leagueClubIds.length || 20;
}

/**
 * End of the season: the TV merit payment and league prize money go in, the books are closed and
 * the board's verdict (and next summer's budget effect) is recorded. Returns the verdict line.
 */
export function closeBooks(state: GameState, pos: number, leaguePrize: number): FinanceSeason {
  const l = ledger(state);
  const n = mainClubs(state);
  l.tv += tvMerit(state, pos, n);
  l.sponsor = (l.sponsor ?? 0) + sponsorBonus(state, pos);
  l.prize += leaguePrize + cupPrize(state);
  state.finance.closed = true;
  const b = seasonBooks(state);
  const base = state.finance.base ?? revenueBase(state, state.userClubId);
  const cap = FINANCE.maxEffectShare * base;
  const effect = Math.round(Math.max(-cap, Math.min(cap, FINANCE.profitToBudget * (b.operating - b.expected))) / 100_000) * 100_000;
  const entry: FinanceSeason = {
    season: state.season, clubId: state.userClubId, ledger: { ...b.ledger }, sales: b.sales, purchases: b.purchases,
    severance: b.severance, operating: Math.round(b.operating), expected: Math.round(b.expected), budgetEffect: effect,
  };
  state.financeHistory = [...(state.financeHistory ?? []).filter((f) => f.season !== state.season), entry];
  // the board on money: a big loss (after prize money and pay-offs) worries them
  if (b.result < -FINANCE.bigLossShare * base) state.lossSeasons = (state.lossSeasons ?? 0) + 1;
  else state.lossSeasons = 0;
  return entry;
}

/** The season review's line about money. */
export function financeVerdict(state: GameState, f: FinanceSeason): string {
  const diff = f.operating - f.expected;
  const what = diff >= 0 ? `${eur(diff)} better than the board expected` : `${eur(-diff)} worse than the board expected`;
  const eff = f.budgetEffect === 0 ? 'no change to your budget' : f.budgetEffect > 0 ? `${eur(f.budgetEffect)} more transfer budget` : `${eur(-f.budgetEffect)} less transfer budget`;
  const worry = (state.lossSeasons ?? 0) > 0 ? ` The club made a big loss${(state.lossSeasons ?? 0) > 1 ? ` for the ${state.lossSeasons === 2 ? 'second' : `${state.lossSeasons}th`} season running` : ''}, and the board is worried.` : '';
  return `Finances: an operating result of ${eur(f.operating)}, ${what}: ${eff} next summer.${worry}`;
}

export function eur(x: number): string {
  const sign = x < 0 ? '-' : '';
  const a = Math.abs(x);
  return a >= 1e6 ? `${sign}€${(a / 1e6).toFixed(1)}m` : `${sign}€${Math.round(a / 1000)}k`;
}

/** Old saves and new games: start the books now. */
export function ensureBooks(state: GameState): void {
  if (!state.finance.ledger) openBooks(state, state.currentRound);
  state.financeHistory ??= [];
}

