// Finances, step 2 (prompt 11): stadium upgrades, the summer sponsor deal and the mid-season
// board meeting. All of it is your club's (AI clubs have none). Pure TypeScript.
//
// Stadium: three levels (FINANCE.stadium). Each is paid from the transfer budget when work starts,
// takes some weeks to build (one build at a time) and, once finished, raises every home gate. The
// board does not expect the extra gate money, so it shows as beating their expectation.
// Sponsor: each summer two offers: a safe flat fee, or a lower fee plus a bonus for finishing at or
// above the board's target. Paid weekly, the bonus at the end of the season. The board expects the
// safe deal's money. Not chosen by the first week of the season = the safe deal.
// Board meeting: halfway through the league season the board gives its view of the money and the
// results. You may ask for an emergency transfer boost: granted only when the finances are on
// course, and it costs you: the board's target place goes up by one.
import { addAlert, resolveAlert } from './alerts';
import { FINANCE, SEASON } from './config';
import { hashSeed, mulberry32 } from './rng';
import type { GameState, SponsorDeal } from './types';

// ------------------------------------------------------------------ stadium
export interface StadiumInfo {
  level: number;                                   // finished levels (0-3)
  build: { to: number; weeksLeft: number } | null; // work in progress
  boost: number;                                   // matchday income x (1 + boost)
  seats: number;                                   // capacity now (the club's seats x levels)
  next: { level: number; cost: number; weeks: number; boost: number; seats: number } | null;
}

function stadiumState(state: GameState, clubId = state.userClubId) {
  return state.stadiums?.[clubId] ?? { level: 0, build: null };
}

export function stadiumInfo(state: GameState, clubId = state.userClubId): StadiumInfo {
  const s = stadiumState(state, clubId);
  const levels = FINANCE.stadium.levels;
  const baseSeats = state.clubs[clubId]?.stadiumSeats ?? 0;
  const boost = s.level > 0 ? levels[s.level - 1].matchday : 0;
  const seats = Math.round(baseSeats * (1 + (s.level > 0 ? levels[s.level - 1].seats : 0)));
  const nx = s.level < levels.length ? levels[s.level] : null;
  const base = state.finance.base ?? 0;
  return {
    level: s.level, build: s.build, boost, seats,
    next: nx ? {
      level: s.level + 1, cost: Math.round((nx.cost * base) / 100_000) * 100_000, weeks: nx.weeks,
      boost: nx.matchday, seats: Math.round(baseSeats * (1 + nx.seats)),
    } : null,
  };
}

/** Start the next stadium level. A string = why not. */
export function startStadiumWork(state: GameState): string | null {
  const info = stadiumInfo(state);
  if (info.build) return 'Work on the stadium is already under way.';
  if (!info.next) return 'The stadium is fully developed.';
  const club = state.clubs[state.userClubId];
  if (club.budget < info.next.cost) return `The work costs ${eurShort(info.next.cost)}: more than your transfer budget (${eurShort(club.budget)}).`;
  club.budget -= info.next.cost;
  state.finance.stadiumSpend = (state.finance.stadiumSpend ?? 0) + info.next.cost;
  (state.stadiums ??= {})[state.userClubId] = { level: info.level, build: { to: info.next.level, weeksLeft: info.next.weeks } };
  state.news.unshift({ season: state.season, round: state.currentRound, text: `Work starts on the stadium (level ${info.next.level}, ${eurShort(info.next.cost)}): ${info.next.weeks} weeks to build.` });
  return null;
}

/** One week of building (weeklyFinances). */
export function stadiumWeek(state: GameState): void {
  const s = state.stadiums?.[state.userClubId];
  if (!s?.build) return;
  s.build.weeksLeft--;
  if (s.build.weeksLeft > 0) return;
  s.level = s.build.to;
  s.build = null;
  const info = stadiumInfo(state);
  const text = `The stadium work is finished: level ${s.level}, ${info.seats.toLocaleString('en-GB')} seats. Home gates are up ${Math.round(info.boost * 100)}%.`;
  state.news.unshift({ season: state.season, round: state.currentRound, text });
  addAlert(state, { id: `stadium-${state.season}-${s.level}`, kind: 'finance', text, stop: false });
}

/** Gate money multiplier for your home games. */
export function stadiumGateMult(state: GameState): number {
  return 1 + stadiumInfo(state).boost;
}

// ------------------------------------------------------------------ sponsor
/** What the board expects from the shirt sponsor in a season (the safe deal). */
export function expectedSponsor(state: GameState): number {
  return (state.finance.base ?? 0) * FINANCE.sponsor.safeShare;
}

/** The summer's two offers (openBooks; career and single season alike). */
export function makeSponsorOffers(state: GameState): void {
  const base = state.finance.base ?? 0;
  const rng = mulberry32(hashSeed(state.seed, 'sponsor', state.season, state.userClubId));
  const names = [...FINANCE.sponsor.names];
  rng.shuffle(names);
  const round = (x: number) => Math.round(x / 100_000) * 100_000;
  const target = Math.max(1, state.expectedPos || 10);
  state.sponsorOffers = [
    { season: state.season, name: names[0], kind: 'safe', perSeason: round(base * FINANCE.sponsor.safeShare), bonus: 0, target },
    { season: state.season, name: names[1], kind: 'bonus', perSeason: round(base * FINANCE.sponsor.bonusBaseShare), bonus: round(base * FINANCE.sponsor.bonusShare), target },
  ];
  state.sponsor = null;
}

export function chooseSponsor(state: GameState, kind: SponsorDeal['kind']): string | null {
  const offer = state.sponsorOffers?.find((o) => o.kind === kind);
  if (!offer) return 'There is no sponsor offer to choose.';
  if (state.sponsor?.season === state.season) return 'This season\'s sponsor deal is already signed.';
  state.sponsor = { ...offer };
  state.sponsorOffers = null;
  resolveAlert(state, `sponsor-${state.season}`);
  state.news.unshift({ season: state.season, round: state.currentRound, text: kind === 'safe'
    ? `${offer.name} become the shirt sponsor: ${eurShort(offer.perSeason)} for the season.`
    : `${offer.name} become the shirt sponsor: ${eurShort(offer.perSeason)} for the season, plus ${eurShort(offer.bonus)} if you ${targetText(offer.target)}.` });
  return null;
}

/** The sponsor's weekly payment (weeklyFinances); the safe deal is signed if nobody chose. */
export function sponsorWeek(state: GameState): number {
  if (state.sponsor?.season !== state.season && state.sponsorOffers?.length) {
    chooseSponsor(state, 'safe');
    state.news.unshift({ season: state.season, round: state.currentRound, text: 'No sponsor deal was chosen, so the board signed the safe offer.' });
  }
  const s = state.sponsor;
  if (!s || s.season !== state.season) return 0;
  return s.perSeason / SEASON.rounds;
}

/** The end-of-season bonus (closeBooks): paid when you finish at or above the target. */
export function sponsorBonus(state: GameState, pos: number): number {
  const s = state.sponsor;
  if (!s || s.season !== state.season || s.kind !== 'bonus') return 0;
  s.paidBonus = pos <= s.target;
  return s.paidBonus ? s.bonus : 0;
}

// ------------------------------------------------------------------ the mid-season board meeting
/** Called each week (weeklyFinances): the meeting halfway through the league season. */
export function maybeBoardMeeting(state: GameState, info: { projected: number; expected: number; pos: number }): void {
  if (state.mode !== 'career') return;
  if (state.currentRound < Math.floor(SEASON.rounds * FINANCE.board.atSeasonShare)) return;
  if (state.boardMeeting?.season === state.season) return;
  state.boardMeeting = {
    season: state.season, round: state.currentRound, status: 'pending',
    pos: info.pos, expectedPos: state.expectedPos, projected: Math.round(info.projected), expected: Math.round(info.expected),
    boost: Math.round(((state.finance.base ?? 0) * FINANCE.board.boostShare) / 100_000) * 100_000,
  };
  addAlert(state, { id: `board-${state.season}`, kind: 'board', text: 'The board wants to meet you: halfway through the season, they have their view of the money and the results.', stop: true });
}

/** The board's view, in words. */
export function boardMeetingText(state: GameState): { money: string; results: string; onCourse: boolean } {
  const m = state.boardMeeting!;
  const diff = m.projected - m.expected;
  const onCourse = diff >= 0;
  const money = onCourse
    ? `The finances are on course: an operating result of about ${eurShort(m.projected)} against the ${eurShort(m.expected)} they expect.`
    : `The finances are off course: about ${eurShort(m.projected)} against the ${eurShort(m.expected)} they expect (${eurShort(-diff)} short).`;
  const gap = m.pos - m.expectedPos;
  const results = gap <= 0
    ? `You are ${ordinalShort(m.pos)} in the league; they expected ${ordinalShort(m.expectedPos)}. They are pleased.`
    : gap <= 3
      ? `You are ${ordinalShort(m.pos)} in the league; they expected ${ordinalShort(m.expectedPos)}. There is time to put it right.`
      : `You are ${ordinalShort(m.pos)} in the league; they expected ${ordinalShort(m.expectedPos)}. They are worried.`;
  return { money, results, onCourse };
}

/** Your answer: ask for the emergency transfer boost, or leave it. Returns the board's reply. */
export function answerBoardMeeting(state: GameState, ask: boolean): string {
  const m = state.boardMeeting;
  if (!m || m.status !== 'pending') return 'There is no board meeting.';
  m.status = 'done';
  resolveAlert(state, `board-${state.season}`);
  if (!ask) {
    m.outcome = 'You thanked the board and went back to work.';
    return m.outcome;
  }
  const { onCourse } = boardMeetingText(state);
  if (!onCourse) {
    m.outcome = 'The board turned down your request: the finances are not on course for extra spending.';
  } else {
    state.clubs[state.userClubId].budget += m.boost;
    state.finance.boardBoost = (state.finance.boardBoost ?? 0) + m.boost;
    const before = state.expectedPos;
    state.expectedPos = Math.max(1, state.expectedPos - FINANCE.board.targetTighten);
    m.outcome = `The board agreed: ${eurShort(m.boost)} more for transfers in January. In return they now expect ${ordinalShort(state.expectedPos)}${state.expectedPos !== before ? ` (not ${ordinalShort(before)})` : ''}.`;
  }
  state.news.unshift({ season: state.season, round: state.currentRound, text: `Board meeting: ${m.outcome}` });
  return m.outcome;
}

// ------------------------------------------------------------------ helpers
function eurShort(x: number): string {
  const sign = x < 0 ? '-' : '';
  const a = Math.abs(x);
  return a >= 1e6 ? `${sign}€${(a / 1e6).toFixed(1)}m` : `${sign}€${Math.round(a / 1000)}k`;
}

/** "win the league" for a target of 1st, "finish 4th or higher" otherwise. */
export function targetText(n: number): string {
  return n <= 1 ? 'win the league' : `finish ${ordinalShort(n)} or higher`;
}

function ordinalShort(n: number): string {
  const s = ['th', 'st', 'nd', 'rd'];
  const v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
}
