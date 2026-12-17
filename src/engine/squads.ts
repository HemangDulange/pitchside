// Squad size rules (SQUAD in config.ts): at most 25 senior players (aged 22 or over) and, for AI
// clubs, 32 in all (your club: a ceiling of 40).
// AI clubs trim to the limits when a window closes and in the summer: surplus young seniors go on
// loan, older ones are sold to smaller clubs with room or released. The user's club registers its
// 25 best seniors when a window closes; the rest can't play until the next window. Players aged 21
// or under don't count against the 25. Pure TypeScript.
import { addAlert } from './alerts';
import { AI_NEEDS, LOANS, SQUAD } from './config';
import { groupCounts, posGroup6 } from './needs';
import { roleForRank, wageFor } from './contracts';
import { hashSeed, mulberry32 } from './rng';
import type { Rng } from './rng';
import { squadsByClub } from './season';
import { currentWindow, executeTransfer } from './transfers';
import type { GameState, PlayerState } from './types';

export const isSenior = (p: PlayerState) => p.age >= SQUAD.seniorAge;

/** Players a club holds (not counting its own players out on loan; counting loanees with it). */
function holding(state: GameState, clubId: number): PlayerState[] {
  return Object.values(state.players).filter((p) => p.clubId === clubId);
}

export function squadCounts(state: GameState, clubId: number): { total: number; seniors: number } {
  const sq = holding(state, clubId);
  return { total: sq.length, seniors: sq.filter(isSenior).length };
}

/** Can this player join the user's club? (null = yes; a warning about registration is not a block) */
export function squadRoomProblem(state: GameState, _p?: PlayerState): string | null {
  const { total } = squadCounts(state, state.userClubId);
  if (total >= SQUAD.userMaxTotal) return `Your squad is full (${total} of ${SQUAD.userMaxTotal} players). Sell, release or loan someone out first.`;
  return null;
}

/** A note when a signing would push the seniors past 25 (someone will not be registered). */
export function registrationWarning(state: GameState, p: PlayerState): string | null {
  if (!isSenior(p)) return null;
  const { seniors } = squadCounts(state, state.userClubId);
  if (seniors < SQUAD.maxSenior) return null;
  return `You already have ${seniors} senior players: when the window closes only your best ${SQUAD.maxSenior} are registered.`;
}

/**
 * The user's registration, when a window closes: the best 25 seniors by OVR (and every player aged
 * 21 or under) are registered; the rest can't play until the next window.
 */
export function registerUserSquad(state: GameState): void {
  const sq = holding(state, state.userClubId);
  for (const p of sq) p.unregistered = false;
  const seniors = sq.filter(isSenior).sort((a, b) => b.ovr - a.ovr);
  const out = seniors.slice(SQUAD.maxSenior);
  for (const p of out) p.unregistered = true;
  if (out.length) {
    const names = out.map((p) => p.name).join(', ');
    const text = `Squad registration: only ${SQUAD.maxSenior} senior players can be registered, so ${names} ${out.length === 1 ? 'is' : 'are'} left out until the next window.`;
    state.news.unshift({ season: state.season, round: state.currentRound, text });
    addAlert(state, { id: `reg-${state.season}-${state.currentRound}`, kind: 'squad', text, stop: false });
  }
}

/** At the start of a season / window: everyone can play until the registration at the window's close. */
export function openRegistration(state: GameState): void {
  for (const id in state.players) {
    const p = state.players[id];
    if (p.unregistered) p.unregistered = false;
  }
  const { seniors } = squadCounts(state, state.userClubId);
  if (seniors > SQUAD.maxSenior) {
    addAlert(state, {
      id: `squad-size-${state.season}-${state.currentRound}`, kind: 'squad', stop: false,
      text: `You have ${seniors} senior players (aged ${SQUAD.seniorAge}+) and only ${SQUAD.maxSenior} can be registered. When the window closes, only your best ${SQUAD.maxSenior} are; sell, loan out or release the rest before then.`,
    });
  }
}

/** Release one of the user's players: his contract is paid off (half the wages left on it). */
export function releaseCost(p: PlayerState): number {
  return Math.round((p.wage ?? 0) * SQUAD.weeksPerSeason * Math.max(0, p.contractYears) * SQUAD.payOffShare / 100_000) * 100_000;
}

export function releasePlayer(state: GameState, pid: number): string {
  const p = state.players[pid];
  if (!p || p.clubId !== state.userClubId || p.loanFrom) return 'Not your player.';
  const club = state.clubs[state.userClubId];
  const cost = releaseCost(p);
  if (cost > club.budget) return `Paying off his contract costs €${(cost / 1e6).toFixed(1)}m and your budget is €${(club.budget / 1e6).toFixed(1)}m.`;
  club.budget -= cost;
  state.finance.severance = (state.finance.severance ?? 0) + cost;
  state.transferLog.push({ season: state.season, window: currentWindow(state) ?? 'rollover', pid, name: p.name, from: state.userClubId, to: 0, fee: 0, type: 'release', user: true });
  p.clubId = 0;
  p.contractYears = 0;
  p.wage = 0;
  p.listed = false;
  p.unregistered = false;
  p.preContract = null;
  state.userSetup.lineup = state.userSetup.lineup.map((id) => (id === pid ? null : id));
  state.userSetup.bench = state.userSetup.bench.filter((id) => id !== pid);
  return `${p.name} is released${cost ? ` (his contract is paid off: €${(cost / 1e6).toFixed(1)}m)` : ''}.`;
}

/** Who an AI club lets go first: low OVR for his age, little potential left. */
function keepScore(p: PlayerState): number {
  return p.ovr + Math.max(0, p.pot - p.ovr) * 0.3 - Math.max(0, p.age - 29) * 0.8;
}

/**
 * AI clubs over the limits: surplus seniors aged 23 or under go on loan, older ones are sold to a
 * smaller club with room (or released); then, over 32 in all, the weakest youngsters go on loan.
 */
export function trimAiSquads(state: GameState, rng?: Rng): number {
  const r = rng ?? mulberry32(hashSeed(state.seed, 'trim', state.season, state.currentRound));
  const squads = squadsByClub(state);
  const counts = new Map<number, { total: number; seniors: number }>();
  for (const [cid, sq] of squads) counts.set(cid, { total: sq.length, seniors: sq.filter(isSenior).length });
  const hasRoom = (cid: number, senior: boolean) => {
    const c = counts.get(cid) ?? { total: 0, seniors: 0 };
    return c.total < SQUAD.maxTotal - 1 && (!senior || c.seniors < SQUAD.maxSenior - 1);
  };
  const move = (p: PlayerState, from: number, to: number) => {
    const s = isSenior(p);
    const a = counts.get(from)!; a.total--; if (s) a.seniors--;
    const b = counts.get(to) ?? { total: 0, seniors: 0 }; b.total++; if (s) b.seniors++;
    counts.set(to, b);
  };
  const aiClubs = Object.values(state.clubs).filter((c) => !c.minnow && c.league !== 'WLD' && c.id !== state.userClubId);
  let moved = 0;
  for (const [cid, sq] of squads) {
    const club = state.clubs[cid];
    if (cid === state.userClubId || club.minnow) continue;
    const c = counts.get(cid)!;
    if (c.seniors <= SQUAD.maxSenior && c.total <= SQUAD.maxTotal) continue;
    const own = sq.filter((p) => !p.loanFrom);   // loanees go back in the summer
    const seniors = own.filter(isSenior).sort((a, b) => keepScore(a) - keepScore(b));
    const young = own.filter((p) => !isSenior(p)).sort((a, b) => keepScore(a) - keepScore(b));
    const out: PlayerState[] = [];
    // never trim a position group below its minimum (needs.ts)
    const groups = groupCounts(sq, true);
    const canGo = (p: PlayerState) => groups[posGroup6(p.sub)] > AI_NEEDS.minimums[posGroup6(p.sub)];
    const take = (p: PlayerState) => { out.push(p); groups[posGroup6(p.sub)]--; };
    for (const p of seniors) { if (c.seniors - out.length <= SQUAD.maxSenior) break; if (canGo(p)) take(p); }
    let total = c.total - out.length;
    for (const p of young) { if (total <= SQUAD.maxTotal) break; if (canGo(p)) { take(p); total--; } }
    // still too many (the young ones are all needed in their groups): more seniors go
    for (const p of seniors) { if (total <= SQUAD.maxTotal) break; if (!out.includes(p) && canGo(p)) { take(p); total--; } }
    for (const p of out) {
      const senior = isSenior(p);
      const near = aiClubs.filter((d) => d.id !== cid && hasRoom(d.id, senior) && Math.abs(d.reputation - (p.ovr + 2)) <= 5);
      if (p.age <= LOANS.loanInMaxAge && near.length) {
        const to = r.pick(near);
        executeTransfer(state, p.id, to.id, 0, 'loan', r);
        const role = roleForRank(Object.values(state.players).filter((q) => q.clubId === to.id && q.ovr > p.ovr).length + 1);
        p.loan = { from: cid, to: to.id, role, wageShare: LOANS.shareByRole[role], until: 'summer', half: currentWindow(state) === 'january', ovrStart: p.ovr, season: state.season, recallable: false };
        (p.loanSpells ??= []).push({ season: state.season, from: cid, to: to.id, league: to.league, role, apps: 0, minutes: 0, goals: 0, assists: 0, ratingSum: 0, ovrStart: p.ovr, ovrEnd: null });
        move(p, cid, to.id);
      } else {
        const buyers = near.filter((d) => d.budget >= p.value * SQUAD.surplusFeeShare);
        if (buyers.length) {
          const to = r.pick(buyers);
          const fee = Math.round(p.value * SQUAD.surplusFeeShare / 100_000) * 100_000;
          executeTransfer(state, p.id, to.id, fee, 'transfer', r);
          move(p, cid, to.id);
        } else {
          state.transferLog.push({ season: state.season, window: currentWindow(state) ?? 'rollover', pid: p.id, name: p.name, from: cid, to: 0, fee: 0, type: 'release', user: false });
          p.clubId = 0;
          p.contractYears = 0;
          p.wage = 0;
          p.listed = false;
          const a = counts.get(cid)!; a.total--; if (senior) a.seniors--;
        }
      }
      moved++;
    }
  }
  return moved;
}

/** A free agent joining an AI club gets that club's going rate. */
export function signFreeAgentWage(state: GameState, p: PlayerState, clubId: number): void {
  p.wage = wageFor(state, p, clubId);
}

