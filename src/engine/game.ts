// High-level game flow shared by the UI store and Node scripts.
// The calendar is the 38 league rounds plus the cup competitions' slots between them (calendar.ts):
// the Champions League (Tuesdays), Europa League and Conference League (Thursdays).
// The six other top divisions play their rounds on the same weekends (leagues.ts).
import { jobOffersAfterSacking, userLeaguePrize } from './career';
import { weeklyContracts } from './contracts';
import { weeklyLoans } from './loans';
import { managersSeasonEnd, managersWeekly, recordUserMatch } from './managers';
import { addAlert } from './alerts';
import { closeBooks, financeVerdict, matchdayIncome, weeklyFinances } from './finances';
import { DIFFICULTY, SEASON, FINANCE } from './config';
import {
  clockAfterRound, clockAfterSlot, compName, compWinner, cupKnockout, dueSlots, playSlot, recoverUntil, roundDate,
  slotFixtures, slotName, userSlotFixture,
} from './calendar';
import type { SlotRef } from './calendar';
import { banIn } from './comps';
import { activeCups, createClubWorldCup, cupOpponentInput, cupRoundLabel, cupStageReached, cupState, isDomCup } from './cups';
import { activeEuro, clStageReached, compOf, euroCfg, euroState } from './europe';
import { archiveSeason } from './history';
import { leagueName, leagueRoundOf, playForeignRound, recordLeagueHistory } from './leagues';
import { MatchSim, simulateMatch } from './match';
import type { MatchOptions } from './match';
import { hashSeed } from './rng';
import {
  aiTeamInput, applyResult, buildSeasonSummary, difficultyOf, leagueMatchOptions, mainLeague, userRelegationPlaces, ordinal, repairUserSetup, serveSuspensions,
  simulateOtherFixtures, userFixture, userSetupProblems, userTeamInput,
} from './season';
import { closeWindowIfOpen } from './transfers';
import type {
  Competition, CupComp, CupFixture, Fixture, GameState, MatchResult, SeasonSummary, TeamInput, TransferRecord,
} from './types';

export type NextEvent =
  | { kind: 'league'; fixture: Fixture; label: string; date: string }
  | { kind: 'cup'; comp: CupComp; fixture: CupFixture; slot: number; label: string; date: string };

/** The user's next match: a due cup slot first (in date order), otherwise the next league round. */
export function nextUserEvent(state: GameState): NextEvent | null {
  if (state.phase === 'seasonEnd' || state.phase === 'sacked' || state.phase === 'gameOver') return null;
  for (const ref of dueSlots(state)) {
    const f = userSlotFixture(state, ref);
    if (f) return { kind: 'cup', comp: ref.comp, fixture: f, slot: ref.slot, label: slotName(ref), date: f.date };
    break;   // an earlier slot without the user is played first (advanceCalendar)
  }
  if (state.currentRound < SEASON.rounds) {
    const f = userFixture(state);
    if (f) return { kind: 'league', fixture: f, label: leagueLabel(state, f.round), date: f.date };
  }
  return null;
}

/** "LaLiga · Round 12" for a week of the user's division (18-club leagues skip some weeks). */
export function leagueLabel(state: GameState, week: number): string {
  return `${leagueName(mainLeague(state))} · Round ${leagueRoundOf(state.leagueClubIds.length, week)}`;
}

export function nextComp(state: GameState): Competition {
  const ev = nextUserEvent(state);
  return ev?.kind === 'cup' ? ev.comp : 'league';
}

export interface PreparedMatch {
  comp: Competition;
  label: string;
  slot: number | null;
  fixture: Fixture | CupFixture;
  home: TeamInput;
  away: TeamInput;
  userSide: 0 | 1;
  seed: number;
  options: MatchOptions;
  aiMoves: TransferRecord[];
}

const isOver = (s: GameState) => s.phase === 'seasonEnd' || s.phase === 'sacked' || s.phase === 'gameOver';

function note(state: GameState, text: string): void {
  state.news.unshift({ season: state.season, round: state.currentRound, text });
}

/** Close any open window (league matches only), check the XI and build both teams. */
export function prepareUserMatch(state: GameState): PreparedMatch | { error: string[] } {
  if (state.phase === 'seasonEnd' || state.phase === 'sacked' || state.phase === 'gameOver') return { error: ['The season is over.'] };
  if (state.start === 'draft' && !state.draft) return { error: ['Finish your draft first.'] };
  // cup slots without the user that are due first (the pre-season super cups) are played now
  advanceCalendar(state);
  endIfDone(state);
  if (isOver(state)) return { error: ['The season is over.'] };
  if (!nextUserEvent(state)) skipBlankWeeks(state);
  const ev = nextUserEvent(state);
  if (!ev) return { error: ['No match to play.'] };
  const comp: Competition = ev.kind === 'cup' ? ev.comp : 'league';
  // a player on loan at the user's club cannot face his parent club: he is left out
  const oppOf = ev.fixture.home === state.userClubId ? ev.fixture.away : ev.fixture.home;
  const s0 = state.userSetup;
  const blocked = new Set([...s0.lineup, ...s0.bench].filter((id): id is number => id != null && state.players[id]?.loanFrom === oppOf));
  if (blocked.size) {
    for (const id of blocked) note(state, `${state.players[id].name} cannot play against his parent club ${state.clubs[oppOf].shortName}.`);
    s0.lineup = s0.lineup.map((id) => (id != null && blocked.has(id) ? null : id));
    s0.bench = s0.bench.filter((id) => !blocked.has(id));
    for (const n of repairUserSetup(state, comp, blocked)) note(state, n);
  }
  const problems = userSetupProblems(state, comp);
  if (problems.length) return { error: problems };
  const aiMoves = comp === 'league' ? closeWindowIfOpen(state) : [];
  for (const n of repairUserSetup(state, comp, blocked)) note(state, n);
  const again = userSetupProblems(state, comp);
  if (again.length) return { error: again };
  // a pre-season super cup keeps the summer window open (it closes with the first league game)
  if (!(state.phase === 'preseason' && comp !== 'league')) state.phase = 'season';
  const f = ev.fixture;
  const userSide: 0 | 1 = f.home === state.userClubId ? 0 : 1;
  const user = userTeamInput(state, false, comp);
  const oppId = userSide === 0 ? f.away : f.home;
  const neutral = ev.kind === 'cup' ? ev.fixture.neutral : false;
  const opp = ev.kind === 'cup' && isDomCup(ev.comp)
    ? cupOpponentInput(state, ev.comp, ev.fixture, oppId)
    : aiTeamInput(state, oppId, state.userClubId, userSide === 1 && !neutral, undefined, undefined, comp);
  const options: MatchOptions = ev.kind === 'cup'
    ? { neutral, knockout: cupKnockout(state, ev.comp, ev.fixture) }
    : leagueMatchOptions(mainLeague(state));
  return {
    comp, label: ev.label, slot: ev.kind === 'cup' ? ev.slot : null, fixture: f,
    home: userSide === 0 ? user : opp,
    away: userSide === 0 ? opp : user,
    userSide,
    seed: hashSeed(state.seed, state.season, f.id),
    options,
    aiMoves,
  };
}

export function createLiveMatch(prep: PreparedMatch): MatchSim {
  return new MatchSim(prep.home, prep.away, prep.seed, { commentary: true, ...prep.options });
}

function userMatchNews(state: GameState, result: MatchResult, comp: Competition): void {
  for (const inj of result.injuries) {
    const p = state.players[inj.pid];
    if (p && p.clubId === state.userClubId) {
      note(state, `${p.name} will miss ${inj.weeks} week${inj.weeks > 1 ? 's' : ''} with a ${inj.injury}.`);
    }
  }
  for (const line of result.players) {
    const p = state.players[line.pid];
    if (!p || p.clubId !== state.userClubId || !(line.red || line.yellow)) continue;
    const ban = banIn(p, comp);
    if (ban > 0) note(state, `${p.name} is suspended for ${ban} ${comp === 'league' ? '' : `${compName(comp)} `}match${ban > 1 ? 'es' : ''}.`);
  }
  state.news = state.news.slice(0, 40);
}

function slotClubs(state: GameState, ref: { comp: CupComp; slot: number }): number[] {
  return slotFixtures(state, ref).flatMap((f) => [f.home, f.away]);
}

/** Play due cup slots that don't involve the user (in date order), with recovery between them. */
export function advanceCalendar(state: GameState): void {
  for (let guard = 0; guard < 60; guard++) {
    const ref = dueSlots(state)[0];
    if (!ref) break;
    recoverUntil(state, ref.date, false);
    if (userSlotFixture(state, ref)) return;   // the user's match is next
    const before = compWinner(state, ref.comp);
    playSlot(state, ref);
    clockAfterSlot(state, ref, slotClubs(state, ref));
    const after = compWinner(state, ref.comp);
    if (after && !before) note(state, `${state.clubs[after].shortName} win the ${compName(ref.comp)}!`);
  }
  // nothing left this week: recover up to the next league weekend
  if (state.currentRound <= SEASON.rounds) recoverUntil(state, roundDate(state, state.currentRound), false);
}

function endIfDone(state: GameState): void {
  if (state.currentRound >= SEASON.rounds && dueSlots(state).length === 0
    && state.phase !== 'seasonEnd' && state.phase !== 'sacked' && state.phase !== 'gameOver') {
    // every fourth June: the Club World Cup, drawn once the European finals are done
    if (state.mode === 'career' && createClubWorldCup(state)) {
      note(state, `The Club World Cup draw is made${state.cups?.cwc?.entered.includes(state.userClubId) ? ': you are in it!' : '.'}`);
      advanceCalendar(state);
      if (dueSlots(state).length > 0) return;
    }
    endSeason(state);
  }
}

/**
 * League week: apply the user's result, simulate the rest of the round (and the other six divisions)
 * and move the calendar on. `fixture` null = a week the user's division does not play (the winter
 * break of an 18-club league): everything else is played and the calendar moves on.
 */
export function completeRound(state: GameState, fixture: Fixture | null, result: MatchResult | null, userSide: 0 | 1): void {
  const round = state.currentRound;
  const others = simulateOtherFixtures(state, round, fixture?.id ?? null);
  serveSuspensions(state, new Set(state.leagueClubIds.filter((id) => others.some(({ f }) => f.home === id || f.away === id) || fixture?.home === id || fixture?.away === id)));
  if (fixture && result) applyResult(state, fixture, result, hashSeed(state.seed, 'disc', fixture.id));
  for (const { f, res } of others) applyResult(state, f, res, hashSeed(state.seed, 'disc', f.id));
  // the same weekend in the other six divisions
  playForeignRound(state, round);
  if (fixture && result) userMatchNews(state, result, 'league');
  else {
    state.currentRound++;
    afterWeek(state, round);
    return;
  }

  state.lastMatch = {
    comp: 'league',
    label: leagueLabel(state, round),
    fixtureId: fixture.id,
    home: fixture.home,
    away: fixture.away,
    hg: result.homeGoals,
    ag: result.awayGoals,
    stats: result.stats,
    ratings: result.players.filter((l) => l.side === userSide).map((l) => ({ pid: l.pid, rating: l.rating, clubId: state.userClubId })),
    roundResults: others.map(({ f }) => ({ home: f.home, away: f.away, hg: f.hg, ag: f.ag })),
  };

  state.currentRound++;
  afterWeek(state, round);
}

/** After a league weekend: recovery up to the next game, the midweek slots, blank weeks, season end. */
function afterWeek(state: GameState, round: number): void {
  weeklyFinances(state);
  weeklyContracts(state);
  weeklyLoans(state, round);
  managersWeekly(state);
  // recovery runs on the calendar: up to the first midweek game, or the next weekend (calendar.ts)
  clockAfterRound(state, round, []);
  const first = dueSlots(state)[0];
  recoverUntil(state, first ? first.date : roundDate(state, state.currentRound), true);
  advanceCalendar(state);
  skipBlankWeeks(state);
  for (const n of repairUserSetup(state, nextComp(state))) note(state, n);
  endIfDone(state);
}

/** Weeks where the user's division has no round (an 18-club league's winter break): play them on. */
export function skipBlankWeeks(state: GameState): void {
  for (let guard = 0; guard < SEASON.rounds; guard++) {
    if (state.phase === 'seasonEnd' || state.phase === 'sacked' || state.phase === 'gameOver') return;
    if (state.currentRound >= SEASON.rounds || dueSlots(state).length > 0 || userFixture(state)) return;
    if (state.fixtures.some((f) => f.round === state.currentRound && !f.played && (f.home === state.userClubId || f.away === state.userClubId))) return;
    closeWindowIfOpen(state);
    completeRoundNoUser(state);
  }
}

function completeRoundNoUser(state: GameState): void {
  const round = state.currentRound;
  const others = simulateOtherFixtures(state, round, null);
  serveSuspensions(state, new Set(others.flatMap(({ f }) => [f.home, f.away])));
  for (const { f, res } of others) applyResult(state, f, res, hashSeed(state.seed, 'disc', f.id));
  playForeignRound(state, round);
  state.currentRound++;
  weeklyFinances(state);
  weeklyContracts(state);
  weeklyLoans(state, round);
  managersWeekly(state);
  clockAfterRound(state, round, []);
  const first = dueSlots(state)[0];
  recoverUntil(state, first ? first.date : roundDate(state, state.currentRound), true);
  advanceCalendar(state);
}

/** Cup match (any competition): apply the user's result and play the rest of the slot. */
export function completeCupMatch(state: GameState, prep: PreparedMatch, result: MatchResult): void {
  const f = prep.fixture as CupFixture;
  const comp = prep.comp as CupComp;
  const ref: SlotRef = { comp, slot: prep.slot!, date: f.date };
  const name = compName(comp);
  const before = compWinner(state, comp);
  const all = playSlot(state, ref, { fixtureId: f.id, result });
  clockAfterSlot(state, ref, slotClubs(state, ref));
  userMatchNews(state, result, comp);
  state.lastMatch = {
    comp,
    label: prep.label,
    fixtureId: f.id,
    home: f.home,
    away: f.away,
    hg: result.homeGoals,
    ag: result.awayGoals,
    stats: result.stats,
    pens: result.pens,
    aet: result.aet,
    ratings: result.players.filter((l) => l.side === prep.userSide).map((l) => ({ pid: l.pid, rating: l.rating, clubId: state.userClubId })),
    roundResults: all.filter((x) => x.f.id !== f.id).map(({ f: x }) => ({ home: x.home, away: x.away, hg: x.hg, ag: x.ag, pens: x.pens })),
  };
  const cl = comp === 'ucl' || comp === 'uel' || comp === 'uecl' ? euroState(state, comp) : null;
  if (cl && f.tieId) {
    const tie = cl.ties.find((t) => t.id === f.tieId);
    if (tie?.winner) {
      note(state, tie.winner === state.userClubId
        ? (tie.stage === 'final'
          ? (comp === 'ucl' ? 'CHAMPIONS OF EUROPE! You have won the Champions League!' : `TROPHY! You have won the ${name}!`)
          : `Through! ${state.clubs[state.userClubId].shortName} reach the next round of the ${name}.`)
        : `Knocked out of the ${name} by ${state.clubs[tie.winner].shortName}.`);
    }
  }
  if (cl && f.stage === 'league' && cl.rank && !cl.fixtures.some((x) => x.stage === 'league' && !x.played)
    && !cl.fixtures.some((x) => x.stage !== 'league' && x.played)) {
    const cfg = euroCfg(compOf(cl));
    const r = cl.rank[state.userClubId];
    note(state, r <= cfg.directToR16 ? `${name} league phase finished ${r}th: straight into the round of 16!`
      : r <= cfg.playoffTo ? `${name} league phase finished ${r}th: into the knockout play-offs.`
        : `${name} league phase finished ${r}th: out of the ${name}.`);
  }
  const dom = isDomCup(comp) ? cupState(state, comp) : null;
  if (dom && f.tieId) {
    const tie = dom.ties.find((t) => t.id === f.tieId);
    if (tie?.winner) {
      const opp = state.clubs[tie.winner === tie.high ? tie.low : tie.high]?.shortName;
      note(state, tie.winner === state.userClubId
        ? (tie.round === 'final' ? `TROPHY! You have won the ${name}!` : `Through to the next round of the ${name} after beating ${opp}.`)
        : `Knocked out of the ${name} in the ${cupRoundLabel(dom.comp, tie.round).toLowerCase()} by ${state.clubs[tie.winner].shortName}.`);
    }
  }
  const after = compWinner(state, comp);
  if (after && !before && after !== state.userClubId) note(state, `${state.clubs[after].shortName} win the ${name}!`);
  advanceCalendar(state);
  skipBlankWeeks(state);
  for (const n of repairUserSetup(state, nextComp(state))) note(state, n);
  endIfDone(state);
}

/** @deprecated name kept for old callers */
export const completeClMatch = completeCupMatch;

export function completeUserMatch(state: GameState, prep: PreparedMatch, result: MatchResult): void {
  // the head-to-head with the opposing manager (managers.ts)
  {
    const f = prep.fixture;
    const oppId = prep.userSide === 0 ? f.away : f.home;
    const gf = prep.userSide === 0 ? result.homeGoals : result.awayGoals;
    const ga = prep.userSide === 0 ? result.awayGoals : result.homeGoals;
    const final = prep.comp !== 'league' && (f as CupFixture).stage === 'final';
    const pensLost = result.pens ? (prep.userSide === 0 ? result.pens[0] < result.pens[1] : result.pens[1] < result.pens[0]) : false;
    recordUserMatch(state, oppId, gf, ga, final, gf < ga || (gf === ga && pensLost));
    const neutral = prep.comp !== 'league' && !!(f as CupFixture).neutral;
    matchdayIncome(state, prep.comp, prep.userSide === 0 && !neutral, neutral);
  }
  if (prep.comp !== 'league') completeCupMatch(state, prep, result);
  else completeRound(state, prep.fixture as Fixture, result, prep.userSide);
}

export function endSeason(state: GameState): SeasonSummary {
  const summary = buildSeasonSummary(state, state.expectedPos);
  recordLeagueHistory(state);
  if (state.cl) {
    summary.clStage = clStageReached(state.cl, state.userClubId);
    summary.clWinner = state.cl.winner;
  }
  summary.cups = [
    ...activeEuro(state).filter((cl) => compOf(cl) !== 'ucl').map((cl) => ({
      comp: compOf(cl), stage: clStageReached(cl, state.userClubId), winner: cl.winner,
    })),
    ...activeCups(state).map((c) => ({ comp: c.comp, stage: cupStageReached(c, state.userClubId), winner: c.winner })),
  ];
  state.history.push(summary);
  state.phase = 'seasonEnd';
  if (state.mode === 'career' && state.relegation) {
    const bottom = summary.table.slice(-userRelegationPlaces(state)).map((r) => r.clubId);
    if (bottom.includes(state.userClubId)) {
      summary.verdict = `Relegated. Finishing ${summary.userPos}th means the drop, and the board has sacked you.`;
      summary.verdictTone = 'awful';
      state.phase = 'sacked';
    }
  }
  // Ruthless board: a finish far enough below the target is a sacking too
  const sackAt = DIFFICULTY.patience[difficultyOf(state).patience].sackBelowTarget;
  if (state.mode === 'career' && state.phase === 'seasonEnd' && sackAt !== null && summary.userPos - state.expectedPos >= sackAt) {
    summary.verdict = `Sacked. The board expected ${ordinal(state.expectedPos)} and ${ordinal(summary.userPos)} is not good enough for them.`;
    summary.verdictTone = 'awful';
    state.phase = 'sacked';
  }
  // the books: TV merit payment and league prize money in, the board's verdict on money; on
  // Ruthless, big losses two seasons running are a sacking too
  {
    const f = closeBooks(state, summary.userPos, userLeaguePrize(state, summary.userPos));
    summary.financeNote = financeVerdict(state, f);
    if (state.mode === 'career' && state.phase === 'seasonEnd' && difficultyOf(state).patience === 'ruthless'
      && (state.lossSeasons ?? 0) >= FINANCE.ruthlessLossSeasons) {
      summary.verdict = `Sacked. ${state.lossSeasons} seasons of big losses in a row is too much for the board.`;
      summary.verdictTone = 'awful';
      state.phase = 'sacked';
    }
  }
  archiveSeason(state, summary);
  // the AI managers' summer (sackings, retirements, Manager of the Season) and your job market:
  // after a sacking, offers from clubs whose manager has just gone; otherwise maybe an approach
  const sacked = state.phase === 'sacked';
  const centre = (state.manager?.reputation ?? state.clubs[state.userClubId].reputation)
    + DIFFICULTY.patience[difficultyOf(state).patience].offerRepShift;
  const offers = managersSeasonEnd(state, sacked, () => jobOffersAfterSacking(state, summary), centre);
  if (sacked) state.jobOffers = offers;
  else if (offers.length && state.mode === 'career') {
    state.jobOffers = offers;
    const club = state.clubs[offers[0]];
    const text = `${club.shortName} want you as their new manager. Accept or turn them down on the season review.`;
    note(state, text);
    addAlert(state, { id: `approach-${state.season}-${club.id}`, kind: 'approach', clubId: club.id, stop: true, text });
  }
  return summary;
}

/** Play the user's next match instantly (AI makes the user's subs). */
export function playUserMatchInstant(state: GameState): { result: MatchResult; prep: PreparedMatch } | { error: string[] } {
  const prep = prepareUserMatch(state);
  if ('error' in prep) return prep;
  const home = { ...prep.home, ai: true };
  const away = { ...prep.away, ai: true };
  const result = simulateMatch(home, away, prep.seed, { commentary: false, ...prep.options });
  completeUserMatch(state, prep, result);
  return { result, prep };
}
