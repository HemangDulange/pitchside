// Wages, wage budgets and contract talks (prompt 9). Every player has a weekly wage from a formula
// (WAGES in config.ts); every club a weekly wage budget. Renewals, signings, free agents and
// pre-contracts go through talks: the player asks for a wage, years and a role; the user can accept,
// counter (up to CONTRACTS.maxRounds offers) or walk away. Pure TypeScript.
import { addAlert, resolveAlertsFor } from './alerts';
import { CONTRACTS, SEASON, WAGES } from './config';
import { hashSeed, mulberry32 } from './rng';
import { executeTransfer, squadRank } from './transfers';
import { squadRoomProblem } from './squads';
import type { ClubState, ContractTalk, GameState, PlayerState, SquadRole } from './types';

// ------------------------------------------------------------------ wages
function ageFactor(age: number): number {
  for (const a of WAGES.age) if (age <= a.maxAge) return a.f;
  return 1;
}

function leagueScale(league: string | undefined): number {
  return (league ? WAGES.league[league] : undefined) ?? WAGES.otherLeague;
}

function clubScale(club: ClubState | undefined): number {
  const rep = club?.reputation ?? WAGES.clubRepRef;
  const f = 1 + (rep - WAGES.clubRepRef) * WAGES.clubPerPoint;
  return Math.min(WAGES.clubRange[1], Math.max(WAGES.clubRange[0], f));
}

function roundWage(x: number): number {
  return Math.max(WAGES.min, Math.round(x / WAGES.roundTo) * WAGES.roundTo);
}

/** The going rate for a player of this OVR and age at this club (no personal noise). */
export function wageRate(ovr: number, age: number, club: ClubState | undefined): number {
  return WAGES.wageAtRef * Math.pow(10, (ovr - WAGES.ovrRef) / WAGES.ovrPer10x) * leagueScale(club?.league) * clubScale(club) * ageFactor(age);
}

/** What this player earns at this club (with his own fixed +/- noise). */
export function wageFor(state: GameState, p: PlayerState, clubId: number): number {
  const rng = mulberry32(hashSeed(state.seed, 'wage', p.id));
  const noise = 1 + (rng.next() * 2 - 1) * WAGES.noise;
  return roundWage(wageRate(p.ovr, p.age, state.clubs[clubId]) * noise);
}

/** A club's weekly wage budget from its reputation and league. */
export function wageBudgetFor(club: ClubState): number {
  return roundWage(WAGES.budgetMultiple * (WAGES.budgetLeague[club.league] ?? 1) * wageRate(club.reputation, 26, club));
}

/** Weekly wage bill: the club's own players (its share for loanees), and its share of players it has loaned out. */
export function wageBill(state: GameState, clubId: number): number {
  let bill = 0;
  for (const id in state.players) {
    const p = state.players[id];
    const w = p.wage ?? 0;
    if (p.clubId === clubId) bill += p.loan && p.loanFrom ? w * p.loan.wageShare : w;
    else if (p.loanFrom === clubId) bill += p.loan ? w * (1 - p.loan.wageShare) : 0;
  }
  return Math.round(bill);
}

/** Wage bills of every club in one pass. */
export function wageBills(state: GameState): Map<number, number> {
  const m = new Map<number, number>();
  const add = (id: number, x: number) => m.set(id, (m.get(id) ?? 0) + x);
  for (const id in state.players) {
    const p = state.players[id];
    if (!p.clubId) continue;
    const w = p.wage ?? 0;
    if (p.loanFrom && p.loan) {
      add(p.clubId, w * p.loan.wageShare);
      add(p.loanFrom, w * (1 - p.loan.wageShare));
    } else add(p.clubId, w);
  }
  return m;
}

/** Wages for players without one (new game, old saves, generated players) and budgets for every club. */
export function assignWages(state: GameState): void {
  for (const id in state.players) {
    const p = state.players[id];
    if (p.wage == null) p.wage = p.clubId ? wageFor(state, p, p.loanFrom ?? p.clubId) : 0;
  }
  // a new game (or an old save) never starts a club over its budget
  const bills = wageBills(state);
  for (const id in state.clubs) {
    const c = state.clubs[id];
    if (c.minnow || c.wageBudget != null) continue;
    c.wageBudget = roundWage(Math.max(wageBudgetFor(c), (bills.get(c.id) ?? 0) * WAGES.newGameHeadroom));
  }
}

/** Each summer: budgets move part of the way to the formula (reputations have changed). */
export function updateWageBudgets(state: GameState): void {
  for (const id in state.clubs) {
    const c = state.clubs[id];
    if (c.minnow) continue;
    const prev = (c.wageBudget ?? wageBudgetFor(c)) - (c.id === state.userClubId ? (state.finance.wageShift ?? 0) : 0);
    c.wageBudget = roundWage(prev + (wageBudgetFor(c) - prev) * WAGES.yearlyBlend);
  }
}

/** The user's wage budget (with this season's slider shift included). */
export function userWageBudget(state: GameState): number {
  const c = state.clubs[state.userClubId];
  return c.wageBudget ?? wageBudgetFor(c);
}

// ------------------------------------------------------------------ the wage budget slider
/** Move money between the transfer budget and the wage room: +EUR 1 a week costs EUR 52 of budget. */
export function shiftWageBudget(state: GameState, shift: number): string | null {
  const club = state.clubs[state.userClubId];
  const base = (club.wageBudget ?? wageBudgetFor(club)) - (state.finance.wageShift ?? 0);
  const limit = Math.round(base * WAGES.shiftRange);
  const s = Math.max(-limit, Math.min(limit, Math.round(shift / 1000) * 1000));
  const delta = s - (state.finance.wageShift ?? 0);
  const cost = delta * WAGES.weeksPerSeason;
  if (cost > club.budget) return `That needs ${fmt(cost)} of transfer budget and you have ${fmt(club.budget)}.`;
  club.budget -= cost;
  club.wageBudget = base + s;
  state.finance.wageShift = s;
  return null;
}

/** The slider's range for this season (weekly EUR either way). */
export function wageShiftLimit(state: GameState): number {
  const club = state.clubs[state.userClubId];
  const base = (club.wageBudget ?? wageBudgetFor(club)) - (state.finance.wageShift ?? 0);
  return Math.round(base * WAGES.shiftRange / 1000) * 1000;
}

function fmt(x: number): string {
  return Math.abs(x) >= 1e6 ? `€${(x / 1e6).toFixed(1)}m` : `€${Math.round(x / 1000)}k`;
}

/** Called when a window closes: over the wage budget = a warning, still over next window = a budget cut. */
export function checkWageBudget(state: GameState): void {
  if (state.mode !== 'career') return;
  const bill = wageBill(state, state.userClubId);
  const budget = userWageBudget(state);
  if (bill <= budget) {
    state.finance.wageWarned = false;
    return;
  }
  const over = bill - budget;
  if (!state.finance.wageWarned) {
    state.finance.wageWarned = true;
    const text = `The board warn you: the wage bill (${fmt(bill)} a week) is ${fmt(over)} over budget. Bring it down by the next window or the transfer budget will be cut.`;
    state.news.unshift({ season: state.season, round: state.currentRound, text });
    addAlert(state, { id: `wages-${state.season}-${state.currentRound}`, kind: 'wages', text, stop: false });
  } else {
    const club = state.clubs[state.userClubId];
    const cut = Math.min(club.budget, over * WAGES.overspendCutWeeks);
    club.budget -= cut;
    state.news.unshift({ season: state.season, round: state.currentRound, text: `Still ${fmt(over)} a week over the wage budget: the board cut ${fmt(cut)} from your transfer budget.` });
    state.finance.wageWarned = false;
  }
}

// ------------------------------------------------------------------ demands
export function roleForRank(rank: number): SquadRole {
  for (const r of CONTRACTS.roleForRank) if (rank <= r.maxRank) return r.role;
  return 'squad';
}

const ROLE_ORDER: Record<SquadRole, number> = { key: 0, regular: 1, squad: 2 };
export const ROLE_LABEL: Record<SquadRole, string> = { key: 'Key player', regular: 'Regular starter', squad: 'Squad player' };

function yearsForAge(age: number): number {
  for (const y of CONTRACTS.yearsByAge) if (age <= y.maxAge) return y.years;
  return 1;
}

/** His rank if he played for `clubId` (1 = best). */
function rankAt(state: GameState, p: PlayerState, clubId: number): number {
  if (p.clubId === clubId) return squadRank(state, p);
  let rank = 1;
  for (const id in state.players) {
    const q = state.players[id];
    if (q.clubId === clubId && q.ovr > p.ovr) rank++;
  }
  return rank;
}

/** What he asks for to sign at (or stay with) the user's club. */
export function demandFor(state: GameState, p: PlayerState, kind: ContractTalk['kind']): ContractTalk['ask'] {
  const clubId = state.userClubId;
  const rate = wageFor(state, p, clubId);
  let wage = kind === 'renewal' ? Math.max(p.wage ?? 0, rate) : rate * (1 + CONTRACTS.moveBonus);
  const ratings = p.season.apps > 0 ? p.season.ratingSum / p.season.apps : 0;
  if (ratings >= 7.2) wage *= 1 + CONTRACTS.demandFormBonus;
  const rank = rankAt(state, p, clubId);
  if (rank <= 3) wage *= 1 + CONTRACTS.keyPlayerBonus;
  return { wage: roundWage(wage), years: yearsForAge(p.age), role: roleForRank(rank) };
}

/** Why he won't talk (null = he will). */
export function talksRefusal(state: GameState, p: PlayerState, kind: ContractTalk['kind']): string | null {
  const club = state.clubs[state.userClubId];
  if (state.mode !== 'career') return 'There are no contracts in Single Season mode.';
  if (p.preContract?.status === 'agreed' && p.preContract.clubId !== state.userClubId) {
    return `${p.name} has already agreed to join ${state.clubs[p.preContract.clubId]?.shortName} in the summer.`;
  }
  const best = Math.max(...Object.values(state.clubs).filter((c) => !c.minnow).map((c) => c.reputation));
  if (p.ovr - club.reputation > CONTRACTS.ambitionGap && club.reputation < best - CONTRACTS.eliteWithin) {
    return `${p.name} feels he is too good for ${club.shortName} (rep ${club.reputation.toFixed(1)}) and wants a bigger club.`;
  }
  if (kind === 'renewal') {
    if (p.clubId !== state.userClubId && p.loanFrom !== state.userClubId) return 'Not your player.';
    if (p.contractYears > CONTRACTS.renewFromYearsLeft) return `${p.name} still has ${p.contractYears} years left: talks open with ${CONTRACTS.renewFromYearsLeft} or fewer.`;
  }
  if (kind === 'precontract') {
    if (!p.clubId || p.clubId === state.userClubId) return 'Pre-contracts are for other clubs\' players.';
    if (p.contractYears > 1) return `${p.name} is not in the last year of his contract.`;
    if (state.currentRound < CONTRACTS.preContractFromRound) return 'Players in their final year can agree a free summer move from January.';
    if (p.loanFrom) return `${p.name} is on loan.`;
  }
  return null;
}

// ------------------------------------------------------------------ talks
export function talkOf(state: GameState, pid: number): ContractTalk | undefined {
  return state.talks?.[pid];
}

/** Open talks (or return the open ones). A string = why not. */
export function openTalks(state: GameState, pid: number, kind: ContractTalk['kind'], fee = 0): ContractTalk | string {
  const p = state.players[pid];
  if (!p) return 'No such player.';
  const existing = state.talks?.[pid];
  if (existing && existing.status === 'open' && existing.kind === kind) return existing;
  if (existing && existing.status === 'failed' && existing.kind === kind && kind !== 'transfer') return existing;
  const refuse = talksRefusal(state, p, kind);
  if (refuse) return refuse;
  if (kind === 'transfer' || kind === 'free') {
    const full = squadRoomProblem(state, p);
    if (full) return full;
  }
  const ask = demandFor(state, p, kind);
  const talk: ContractTalk = {
    pid, kind, clubId: state.userClubId, fee, ask, round: 0, status: 'open',
    message: `${p.name} asks for ${fmt(ask.wage)} a week for ${ask.years} year${ask.years === 1 ? '' : 's'} as a ${ROLE_LABEL[ask.role].toLowerCase()}.`,
  };
  (state.talks ??= {})[pid] = talk;
  return talk;
}

/** Would this wage fit the user's wage budget? (null = yes) */
export function wageRoomProblem(state: GameState, p: PlayerState, wage: number, kind: ContractTalk['kind']): string | null {
  const budget = userWageBudget(state);
  let bill = wageBill(state, state.userClubId);
  if (kind === 'renewal') bill -= p.wage ?? 0;
  if (kind === 'precontract') {
    // starts next season: the wages of the user's players whose contracts run out make room
    for (const id in state.players) {
      const q = state.players[id];
      if (q.clubId === state.userClubId && q.contractYears <= 1 && !(state.talks?.[q.id]?.kind === 'renewal' && state.talks[q.id].status === 'agreed')) bill -= q.wage ?? 0;
    }
  }
  if (bill + wage > budget) return `That would take your wage bill to ${fmt(bill + wage)} a week: over your budget of ${fmt(budget)}. Free up wages or move money with the wage slider.`;
  return null;
}

/** Make an offer: he accepts, counters, or walks away. */
export function offerTerms(state: GameState, pid: number, offer: { wage: number; years: number; role: SquadRole }): ContractTalk {
  const p = state.players[pid];
  const t = state.talks?.[pid];
  if (!t || !p) throw new Error('No talks with that player.');
  if (t.status !== 'open') return t;
  const wage = roundWage(offer.wage);
  const years = Math.max(1, Math.min(5, Math.round(offer.years)));
  const room = wageRoomProblem(state, p, wage, t.kind);
  if (room) { t.message = room; return t; }
  if (ROLE_ORDER[offer.role] > ROLE_ORDER[t.ask.role]) {
    t.round++;
    t.last = { wage, years, role: offer.role };
    t.status = 'failed';
    t.message = `${p.name} will not accept a smaller role: he expects to be a ${ROLE_LABEL[t.ask.role].toLowerCase()}. Talks are over.`;
    return t;
  }
  // the wage he needs: fewer years than he asked costs more (players under 31 want security)
  let needed = t.ask.wage;
  if (years < t.ask.years && p.age < 31) needed *= 1 + CONTRACTS.fewerYearsPremium * (t.ask.years - years);
  if (p.age >= 33 && years > 1) needed *= 0.97;   // a veteran is glad of a longer deal
  t.round++;
  t.last = { wage, years, role: offer.role };
  const threshold = needed * (1 - CONTRACTS.acceptDropPerRound * (t.round - 1));
  if (wage >= threshold) {
    agree(state, t, p, { wage, years, role: offer.role });
    return t;
  }
  if (wage < needed * CONTRACTS.walkAwayShare || t.round >= CONTRACTS.maxRounds) {
    t.status = 'failed';
    t.message = wage < needed * CONTRACTS.walkAwayShare
      ? `${p.name} is insulted by ${fmt(wage)} a week and ends the talks.`
      : `${p.name} rejects your final offer. Talks are over for this season.`;
    return t;
  }
  const counter = roundWage((wage + needed) / 2 + WAGES.roundTo);
  t.ask = { ...t.ask, wage: Math.max(counter, Math.round(threshold * 0.98)) };
  t.message = `${p.name} wants more: he would accept ${fmt(t.ask.wage)} a week. (${CONTRACTS.maxRounds - t.round} offer${CONTRACTS.maxRounds - t.round === 1 ? '' : 's'} left)`;
  return t;
}

/** Walk away from the talks. */
export function walkAway(state: GameState, pid: number): void {
  const t = state.talks?.[pid];
  if (!t || t.status !== 'open') return;
  t.status = 'failed';
  t.message = 'You walked away from the talks.';
}

function agree(state: GameState, t: ContractTalk, p: PlayerState, terms: { wage: number; years: number; role: SquadRole }): void {
  const club = state.clubs[state.userClubId];
  if (t.kind === 'transfer') {
    if (t.fee > club.budget) {
      t.status = 'failed';
      t.message = `You can no longer afford the ${fmt(t.fee)} fee.`;
      return;
    }
    executeTransfer(state, p.id, state.userClubId, t.fee, 'transfer');
  } else if (t.kind === 'free') {
    executeTransfer(state, p.id, state.userClubId, 0, 'free');
  }
  if (t.kind === 'precontract') {
    p.preContract = { clubId: state.userClubId, status: 'agreed', round: state.currentRound, wage: terms.wage, years: terms.years };
    state.news.unshift({ season: state.season, round: state.currentRound, text: `${p.name} agrees to join you on a free transfer in the summer (${fmt(terms.wage)} a week, ${terms.years} years).` });
  } else {
    p.wage = terms.wage;
    // a new deal runs `years` seasons from the next summer (in pre-season it includes this one)
    const thisSeason = state.phase === 'preseason' && state.currentRound === 0 ? 0 : 1;
    p.contractYears = terms.years + thisSeason;
    if (t.kind === 'renewal') {
      p.preContract = null;
      state.news.unshift({ season: state.season, round: state.currentRound, text: `${p.name} signs a new ${terms.years}-year deal (${fmt(terms.wage)} a week).` });
    }
  }
  resolveAlertsFor(state, p.id);
  t.status = 'agreed';
  t.message = t.kind === 'renewal' ? `${p.name} signs a new ${terms.years}-year contract.`
    : t.kind === 'precontract' ? `${p.name} will join you in the summer.`
      : `${p.name} signs for ${fmt(terms.wage)} a week until ${state.season + p.contractYears}.`;
}

// ------------------------------------------------------------------ the week: pre-contract approaches
/**
 * From January, AI clubs approach the user's players in the last year of their contract. After
 * CONTRACTS.decideWeeks weeks without a new deal the player agrees a free summer move.
 */
export function weeklyContracts(state: GameState): void {
  if (state.mode !== 'career' || state.currentRound < CONTRACTS.preContractFromRound || state.currentRound >= SEASON.rounds) return;
  const rng = mulberry32(hashSeed(state.seed, 'precontract', state.season, state.currentRound));
  const user = state.clubs[state.userClubId];
  const mine = Object.values(state.players).filter((p) => (p.clubId === state.userClubId && !p.loanFrom) || p.loanFrom === state.userClubId)
    .filter((p) => p.contractYears === 1);
  for (const p of mine) {
    const pc = p.preContract;
    const renewing = state.talks?.[p.id]?.kind === 'renewal' && state.talks[p.id].status === 'agreed';
    if (renewing) continue;
    if (pc?.status === 'approach' && state.currentRound - pc.round >= CONTRACTS.decideWeeks) {
      const club = state.clubs[pc.clubId];
      pc.status = 'agreed';
      pc.wage = wageFor(state, p, pc.clubId);
      pc.years = yearsForAge(p.age);
      resolveAlertsFor(state, p.id, 'precontract');
      state.news.unshift({ season: state.season, round: state.currentRound, text: `${p.name} has agreed to join ${club.shortName} on a free transfer in the summer.` });
      addAlert(state, { id: `pc-agreed-${p.id}-${state.season}`, kind: 'precontract', pid: p.id, clubId: pc.clubId, stop: false, text: `${p.name} has agreed a pre-contract with ${club.shortName} and leaves in the summer.` });
      continue;
    }
    if (pc) continue;
    const gap = p.ovr - user.reputation;
    if (gap < CONTRACTS.approachMinOvrGap) continue;
    const chance = Math.min(0.5, Math.max(0.02, CONTRACTS.approachChance + gap * CONTRACTS.approachChancePerOvr));
    if (!rng.chance(chance)) continue;
    const suitors = Object.values(state.clubs).filter((c) => !c.minnow && c.id !== state.userClubId
      && c.reputation >= p.ovr - 4 && c.reputation <= p.ovr + 6 && c.league !== 'WLD');
    if (!suitors.length) continue;
    const club = rng.pick(suitors);
    p.preContract = { clubId: club.id, status: 'approach', round: state.currentRound };
    const text = `${club.shortName} have approached ${p.name} (contract ends this summer) about a free move. Offer him a new deal within ${CONTRACTS.decideWeeks} weeks or he is likely to agree.`;
    state.news.unshift({ season: state.season, round: state.currentRound, text });
    addAlert(state, { id: `pc-${p.id}-${state.season}`, kind: 'precontract', pid: p.id, clubId: club.id, stop: true, text });
  }
}

/** Close talks that belong to a window (fee agreed, terms not) when it shuts. */
export function closeWindowTalks(state: GameState): void {
  for (const t of Object.values(state.talks ?? {})) {
    if (t.kind === 'transfer' && t.status === 'open') { t.status = 'failed'; t.message = 'The window closed before personal terms were agreed.'; }
  }
}
