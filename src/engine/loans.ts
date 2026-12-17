// Loans (prompt 9): loan out to a club you choose (promised role, wage share), loan in young
// players who are not in their club's best XI, January recalls when the promised role is not kept,
// loan spells with stats, a monthly loan report, and AI clubs loaning out their surplus youngsters.
// Loanees at clubs in the seven top divisions play real matches; at a promotion-pool club (which
// plays no fixtures) his appearances are simulated each week from his role. Pure TypeScript.
import { addAlert, resolveAlertsFor } from './alerts';
import { LOANS, SEASON, TRANSFERS, AI_NEEDS } from './config';
import { groupCounts, posGroup6 } from './needs';
import { roleForRank, userWageBudget, wageBill } from './contracts';
import { roundDate } from './calendar';
import { isTopLeague } from './leagues';
import { SUB_GROUP } from './positions';
import { hashSeed, mulberry32 } from './rng';
import { emptySeasonStats, squadsByClub } from './season';
import { currentWindow, executeTransfer, squadRank } from './transfers';
import { squadRoomProblem } from './squads';
import type { GameState, LoanSpell, PlayerState, SquadRole } from './types';

export interface LoanOffer {
  clubId: number;
  league: string;
  role: SquadRole;
  wageShare: number;       // share of his wage the borrowing club pays
}

function rankIn(state: GameState, p: PlayerState, clubId: number): number {
  let r = 1;
  for (const id in state.players) {
    const q = state.players[id];
    if (q.clubId === clubId && q.id !== p.id && q.ovr > p.ovr) r++;
  }
  return r;
}

const ROLE_SHARE: Record<SquadRole, number> = { key: 0, regular: 1, squad: 2 };

/** Clubs that would take him on loan, with the role they promise and how much of his wage they pay. */
export function loanOffers(state: GameState, pid: number): LoanOffer[] {
  const p = state.players[pid];
  const rng = mulberry32(hashSeed(state.seed, 'loan-offers', pid, state.season, state.currentRound));
  const squads = squadsByClub(state);
  const open = Object.values(state.clubs).filter((c) => !c.minnow && c.id !== state.userClubId && c.league !== 'WLD'
    && (squads.get(c.id)?.length ?? 0) < TRANSFERS.aiMaxSquad);
  let cands = open.filter((c) => c.reputation >= p.ovr - LOANS.repBelow && c.reputation <= p.ovr + LOANS.repAbove);
  // nobody at his level (a raw youngster, or a star): the clubs nearest to it
  if (cands.length < 2) cands = [...open].sort((a, b) => Math.abs(a.reputation - (p.ovr + 2)) - Math.abs(b.reputation - (p.ovr + 2))).slice(0, LOANS.offers * 2);
  const scored = cands.map((c) => {
    const role = roleForRank(rankIn(state, p, c.id));
    // a club that needs him pays more of his wage
    const share = Math.min(1, Math.max(LOANS.shareRange[0], LOANS.shareByRole[role] + rng.range(-0.1, 0.1)));
    return { clubId: c.id, league: c.league, role, wageShare: Math.round(share * 20) / 20, score: -ROLE_SHARE[role] * 10 + c.reputation - p.ovr + rng.range(0, 3) };
  });
  scored.sort((a, b) => b.score - a.score);
  // a few offers, mixing roles and leagues
  const out: LoanOffer[] = [];
  const leagues = new Set<string>();
  for (const s of scored) {
    if (out.length >= LOANS.offers) break;
    if (leagues.has(s.league) && out.length >= 2 && scored.length > LOANS.offers * 2) continue;
    leagues.add(s.league);
    out.push({ clubId: s.clubId, league: s.league, role: s.role, wageShare: s.wageShare });
  }
  return out;
}

function snapshot(p: PlayerState) {
  return { apps: p.season.apps, minutes: p.season.minutes, goals: p.season.goals, assists: p.season.assists, ratingSum: p.season.ratingSum };
}

/** The stats base when a spell started (season stats before it), kept on the spell. */
type SpellWithBase = LoanSpell & { base?: ReturnType<typeof snapshot>; round?: number };

function startSpell(state: GameState, p: PlayerState, from: number, to: number, role: SquadRole): void {
  const spell: SpellWithBase = {
    season: state.season, from, to, league: state.clubs[to]?.league ?? '', role,
    apps: 0, minutes: 0, goals: 0, assists: 0, ratingSum: 0, ovrStart: p.ovr, ovrEnd: null, base: snapshot(p), round: state.currentRound,
  };
  (p.loanSpells ??= []).push(spell);
}

/** The running spell's stats (real matches: this season's stats since the loan began). */
export function spellStats(p: PlayerState, s: LoanSpell): LoanSpell {
  const b = (s as SpellWithBase).base;
  if (s.ovrEnd != null || !b || !isTopLeague(s.league)) return s;
  return {
    ...s,
    apps: p.season.apps - b.apps, minutes: p.season.minutes - b.minutes, goals: p.season.goals - b.goals,
    assists: p.season.assists - b.assists, ratingSum: p.season.ratingSum - b.ratingSum,
  };
}

function currentSpell(p: PlayerState): SpellWithBase | undefined {
  const s = p.loanSpells?.[p.loanSpells.length - 1];
  return s && s.ovrEnd == null ? s : undefined;
}

/** Send a player on loan to a club from his offers. */
export function loanOut(state: GameState, pid: number, clubId?: number): string {
  const p = state.players[pid];
  const w = currentWindow(state);
  if (!w) return 'The transfer window is closed.';
  if (p.clubId !== state.userClubId || p.loanFrom) return 'Not your player (or already on loan).';
  if (p.age > TRANSFERS.loanMaxAge) return `Only players aged ${TRANSFERS.loanMaxAge} or under can be loaned out.`;
  const offers = loanOffers(state, pid);
  const offer = clubId != null ? offers.find((o) => o.clubId === clubId) : offers[0];
  if (!offer) return `No club wants ${p.name} on loan right now.`;
  const club = state.clubs[offer.clubId];
  executeTransfer(state, pid, offer.clubId, 0, 'loan');
  p.loan = { from: state.userClubId, to: offer.clubId, role: offer.role, wageShare: offer.wageShare, until: 'summer', half: w === 'january', ovrStart: p.ovr, season: state.season, recallable: false };
  startSpell(state, p, state.userClubId, offer.clubId, offer.role);
  return `${p.name} joins ${club.shortName} on loan until the summer as a ${offer.role === 'key' ? 'key player' : offer.role === 'regular' ? 'regular starter' : 'squad player'} (they pay ${Math.round(offer.wageShare * 100)}% of his wage).`;
}

// ------------------------------------------------------------------ loan in
/** Can the user borrow him? (null = yes) */
export function loanInProblem(state: GameState, p: PlayerState): string | null {
  if (!currentWindow(state)) return 'Loans are agreed in a transfer window.';
  if (!p.clubId || p.clubId === state.userClubId) return 'Not available on loan.';
  if (p.loanFrom) return `${p.name} is already out on loan.`;
  if (p.age > LOANS.loanInMaxAge) return `Only players aged ${LOANS.loanInMaxAge} or under are loaned out by their clubs.`;
  if (squadRank(state, p) <= LOANS.loanInMinRank) return `${state.clubs[p.clubId].shortName} will not loan out a member of their best XI.`;
  if (state.clubs[p.clubId].minnow) return 'Not available on loan.';
  return null;
}

/** What the parent club asks: the share of his wage the user pays, and the role he would have. */
export function loanInTerms(state: GameState, pid: number): { wageShare: number; role: SquadRole } {
  const p = state.players[pid];
  const role = roleForRank(rankIn(state, p, state.userClubId));
  const share = Math.min(1, Math.max(LOANS.shareRange[0], LOANS.shareByRole[role]));
  return { wageShare: Math.round(share * 20) / 20, role };
}

export function loanIn(state: GameState, pid: number): string {
  const p = state.players[pid];
  const why = loanInProblem(state, p) ?? squadRoomProblem(state, p);
  if (why) return why;
  const terms = loanInTerms(state, pid);
  const extra = Math.round((p.wage ?? 0) * terms.wageShare);
  if (wageBill(state, state.userClubId) + extra > userWageBudget(state)) return `His wage share (€${Math.round(extra / 1000)}k a week) would take you over your wage budget.`;
  const parent = p.clubId;
  executeTransfer(state, pid, state.userClubId, 0, 'loan');
  p.loan = { from: parent, to: state.userClubId, role: terms.role, wageShare: terms.wageShare, until: 'summer', half: currentWindow(state) === 'january', ovrStart: p.ovr, season: state.season, recallable: false };
  startSpell(state, p, parent, state.userClubId, terms.role);
  return `${p.name} joins on loan from ${state.clubs[parent].shortName} until the summer (you pay ${Math.round(terms.wageShare * 100)}% of his wage). He cannot play against them.`;
}

// ------------------------------------------------------------------ recall
export function recallLoan(state: GameState, pid: number): string {
  const p = state.players[pid];
  if (currentWindow(state) !== 'january') return 'Recalls happen in the January window.';
  if (p.loanFrom !== state.userClubId || !p.loan) return 'He is not out on loan from you.';
  if (!p.loan.recallable) return `${state.clubs[p.clubId].shortName} are keeping their promise: no recall.`;
  const spell = currentSpell(p);
  if (spell) { Object.assign(spell, spellStats(p, spell)); spell.ovrEnd = p.ovr; spell.recalled = true; delete spell.base; }
  const from = p.clubId;
  state.transferLog.push({ season: state.season, window: 'january', pid, name: p.name, from, to: state.userClubId, fee: 0, type: 'loan-return', user: true });
  p.clubId = state.userClubId;
  p.loanFrom = null;
  p.loan = null;
  resolveAlertsFor(state, pid, 'recall');
  state.news.unshift({ season: state.season, round: state.currentRound, text: `${p.name} is recalled from his loan at ${state.clubs[from].shortName}.` });
  return `${p.name} is back from ${state.clubs[from].shortName}.`;
}

// ------------------------------------------------------------------ weekly
function expectedShare(role: SquadRole): number {
  return LOANS.promisedShare[role];
}

/** Minutes share so far at the loan club (for the role check). */
function loanMinutesShare(state: GameState, p: PlayerState): number {
  const s = currentSpell(p);
  if (!s) return 1;
  const st = spellStats(p, s);
  const weeks = Math.max(1, state.currentRound - (s.round ?? 0));
  return st.minutes / (weeks * 90);
}

/**
 * Each league week: simulated appearances for loanees at clubs that play no fixtures (promotion
 * pools), the January role check (recalls), and the monthly loan report.
 */
export function weeklyLoans(state: GameState, round: number): void {
  const rng = mulberry32(hashSeed(state.seed, 'loan-week', state.season, round));
  const loanees = Object.values(state.players).filter((p) => p.loan && p.loanFrom);
  for (const p of loanees) {
    const club = state.clubs[p.clubId];
    if (!club || isTopLeague(club.league)) continue;
    // a promotion-pool club: simulate this week's game for him
    const sp = currentSpell(p);
    if (!sp) continue;
    const chance = LOANS.simAppearance[p.loan!.role];
    if (p.injuryWeeks > 0 || !rng.chance(chance)) continue;
    const start = rng.chance(LOANS.simStartShare[p.loan!.role]);
    const minutes = start ? rng.int(70, 90) : rng.int(10, 30);
    const attacker = SUB_GROUP[p.sub] === 'Attack' || p.sub === 'Attacking Midfield';
    const goals = rng.chance(attacker ? LOANS.simGoal.attacker * (minutes / 90) : LOANS.simGoal.other * (minutes / 90)) ? 1 : 0;
    const assists = rng.chance(LOANS.simAssist * (minutes / 90)) ? 1 : 0;
    const rating = Math.round((6.4 + (p.ovr - club.reputation) * 0.05 + rng.normal(0, 0.5) + goals * 0.6 + assists * 0.3) * 10) / 10;
    const s = p.season ?? (p.season = emptySeasonStats());
    s.apps++; if (start) s.starts++; s.minutes += minutes; s.goals += goals; s.assists += assists; s.ratingSum += rating;
    sp.apps++; sp.minutes += minutes; sp.goals += goals; sp.assists += assists; sp.ratingSum += rating;
  }
  if (state.mode !== 'career') return;
  // January: promised roles that are not being kept can be ended by a recall
  if (state.currentRound === SEASON.januaryAfterRound) {
    for (const p of loanees) {
      if (p.loanFrom !== state.userClubId || !p.loan || p.loan.half) continue;
      const share = loanMinutesShare(state, p);
      if (share < expectedShare(p.loan.role) * LOANS.recallBelow) {
        p.loan.recallable = true;
        const text = `${p.name} is not getting the minutes promised at ${state.clubs[p.clubId].shortName} (${Math.round(share * 100)}% so far). You can recall him in the January window.`;
        addAlert(state, { id: `recall-${p.id}-${state.season}`, kind: 'recall', pid: p.id, stop: true, text });
        state.news.unshift({ season: state.season, round: state.currentRound, text });
      }
    }
  }
  // monthly loan report (the first league week of a month)
  const now = roundDate(state, round);
  const prev = round > 0 ? roundDate(state, round - 1) : null;
  if (now && prev && now.slice(0, 7) !== prev.slice(0, 7)) {
    const mine = loanees.filter((p) => p.loanFrom === state.userClubId);
    for (const p of mine) {
      const sp = currentSpell(p);
      if (!sp) continue;
      const st = spellStats(p, sp);
      const avg = st.apps ? (st.ratingSum / st.apps).toFixed(2) : '-';
      state.news.unshift({ season: state.season, round: state.currentRound, text: `Loan report: ${p.name} at ${state.clubs[p.clubId].shortName}: ${st.apps} apps, ${st.goals} goals, ${st.assists} assists, average rating ${avg} (OVR ${sp.ovrStart} → ${p.ovr}).` });
    }
    state.news = state.news.slice(0, 40);
  }
}

// ------------------------------------------------------------------ the summer
/**
 * Loans end: every loanee goes back to his club. Returns each one's minutes share at the loan club
 * times the loan league's quality (LOANS.leagueQuality), which replaces the plain minutes share for
 * his progression this summer.
 */
export function endLoans(state: GameState, gamesOf: (clubId: number) => number): Map<number, number> {
  const out = new Map<number, number>();
  for (const id in state.players) {
    const p = state.players[id];
    if (!p.loanFrom) continue;
    const loanClub = p.clubId;
    const sp = currentSpell(p);
    if (sp) { Object.assign(sp, spellStats(p, sp)); delete sp.base; }
    const minutes = sp ? sp.minutes : p.season.minutes;
    const games = sp && p.loan?.half ? Math.ceil(gamesOf(loanClub) / 2) : gamesOf(loanClub);
    const q = LOANS.leagueQuality[state.clubs[loanClub]?.league ?? ''] ?? LOANS.leagueQuality.other;
    out.set(p.id, Math.min(1, minutes / Math.max(1, games * 90)) * q);
  }
  return out;
}

/** After progression: close the spells with the new OVR. */
export function closeSpells(state: GameState, ids: Iterable<number>): void {
  for (const id of ids) {
    const p = state.players[id];
    const sp = p ? currentSpell(p) : undefined;
    if (sp) sp.ovrEnd = p.ovr;
    if (p) p.loan = null;
  }
}

// ------------------------------------------------------------------ AI loans
/** A few loans between AI clubs each window: big clubs' surplus youngsters to smaller clubs. */
export function runAiLoans(state: GameState, window: 'summer' | 'january'): number {
  const rng = mulberry32(hashSeed(state.seed, 'ai-loans', state.season, window));
  const target = rng.int(LOANS.aiPerWindow[0], LOANS.aiPerWindow[1]);
  const squads = squadsByClub(state);
  const rank = new Map<number, number>();
  for (const [, sq] of squads) [...sq].sort((a, b) => b.ovr - a.ovr).forEach((p, i) => rank.set(p.id, i + 1));
  const pool = Object.values(state.players).filter((p) => p.clubId && p.clubId !== state.userClubId && !p.loanFrom
    && p.age <= TRANSFERS.loanMaxAge && (rank.get(p.id) ?? 0) > LOANS.aiSurplusRank && !state.clubs[p.clubId]?.minnow
    && (squads.get(p.clubId)?.length ?? 0) > TRANSFERS.aiMinSquad);
  rng.shuffle(pool);
  let done = 0;
  for (const p of pool) {
    if (done >= target) break;
    // a club does not loan out a player it needs to keep a position group at its minimum (needs.ts)
    if (groupCounts(squads.get(p.clubId!) ?? [], true)[posGroup6(p.sub)] <= AI_NEEDS.minimums[posGroup6(p.sub)]) continue;
    const dest = Object.values(state.clubs).filter((c) => !c.minnow && c.league !== 'WLD' && c.id !== p.clubId && c.id !== state.userClubId
      && c.reputation >= p.ovr - 2 && c.reputation <= p.ovr + 5 && (squads.get(c.id)?.length ?? 0) < TRANSFERS.aiMaxSquad - 2);
    if (!dest.length) continue;
    const to = rng.pick(dest);
    const from = p.clubId;
    executeTransfer(state, p.id, to.id, 0, 'loan', rng);
    const role = roleForRank(rankIn(state, p, to.id));
    p.loan = { from, to: to.id, role, wageShare: LOANS.shareByRole[role], until: 'summer', half: window === 'january', ovrStart: p.ovr, season: state.season, recallable: false };
    startSpell(state, p, from, to.id, role);
    squads.set(from, (squads.get(from) ?? []).filter((x) => x.id !== p.id));
    squads.set(to.id, [...(squads.get(to.id) ?? []), p]);
    done++;
  }
  return done;
}
