// Squad needs by position (prompt 11). AI clubs look at six position groups (GK, CB, FB, DM/CM,
// AM/W, ST) against minimum numbers (AI_NEEDS.minimums) and, at the start of each window, buy for
// the biggest gap first, within their budget, their wage bill and the squad limits (25 seniors,
// 32 in all). A club whose best keeper or striker is far below its standard (sold, retired, out
// injured for months) goes first for that position. Free agents fill a gap when nobody affordable
// is for sale. Pure TypeScript.
import { AI_NEEDS, SQUAD, TRANSFERS, WAGES } from './config';
import { wageFor } from './contracts';
import type { Rng } from './rng';
import type { GameState, PlayerState, SubPosition } from './types';

export type PosGroup6 = 'GK' | 'CB' | 'FB' | 'CM' | 'W' | 'ST';
export const POS6: PosGroup6[] = ['GK', 'CB', 'FB', 'CM', 'W', 'ST'];
export const POS6_LABEL: Record<PosGroup6, string> = { GK: 'goalkeepers', CB: 'centre-backs', FB: 'full-backs', CM: 'central midfielders', W: 'wide/attacking midfielders', ST: 'strikers' };

const SUB6: Record<SubPosition, PosGroup6> = {
  Goalkeeper: 'GK',
  'Centre-Back': 'CB',
  'Left-Back': 'FB', 'Right-Back': 'FB',
  'Defensive Midfield': 'CM', 'Central Midfield': 'CM',
  'Attacking Midfield': 'W', 'Left Midfield': 'W', 'Right Midfield': 'W', 'Left Winger': 'W', 'Right Winger': 'W',
  'Centre-Forward': 'ST', 'Second Striker': 'ST',
};

export function posGroup6(sub: SubPosition): PosGroup6 {
  return SUB6[sub] ?? 'CM';
}

/** How many players of each group a squad holds (long-term injured players don't count). */
export function groupCounts(sq: PlayerState[], countInjured = false): Record<PosGroup6, number> {
  const c: Record<PosGroup6, number> = { GK: 0, CB: 0, FB: 0, CM: 0, W: 0, ST: 0 };
  for (const p of sq) if (countInjured || (p.injuryWeeks ?? 0) < AI_NEEDS.longInjuryWeeks) c[posGroup6(p.sub)]++;
  return c;
}

/** Groups below their minimum at the end of a season (the calibration check: injuries count). */
export function groupsShort(sq: PlayerState[]): PosGroup6[] {
  const c = groupCounts(sq, true);
  return POS6.filter((g) => c[g] < AI_NEEDS.minimums[g]);
}

export interface Gap { group: PosGroup6; gap: number; priority: boolean }

/** A club's gaps, biggest first (a lost first-choice keeper or striker goes to the front). */
export function squadGaps(sq: PlayerState[], reputation: number): Gap[] {
  const c = groupCounts(sq);
  const gaps: Gap[] = [];
  for (const g of POS6) {
    const gap = AI_NEEDS.minimums[g] - c[g];
    let priority = false;
    if (g === 'GK' || g === 'ST') {
      const best = Math.max(0, ...sq.filter((p) => posGroup6(p.sub) === g && (p.injuryWeeks ?? 0) < AI_NEEDS.longInjuryWeeks).map((p) => p.ovr));
      priority = best < reputation - AI_NEEDS.starterDrop;
    }
    if (gap > 0 || priority) gaps.push({ group: g, gap: Math.max(gap, priority ? 1 : 0), priority });
  }
  return gaps.sort((a, b) => Number(b.priority) - Number(a.priority) || b.gap - a.gap);
}

/**
 * The needs pass at the start of an AI window. Returns the number of signings. `squads` and
 * `bills` are kept up to date for the rest of the window.
 */
export function runNeedsPass(
  state: GameState, rng: Rng, squads: Map<number, PlayerState[]>, bills: Map<number, number>,
  askingFee: (p: PlayerState, buyerId: number) => number,
  move: (p: PlayerState, to: number, fee: number, free: boolean) => void,
): number {
  if (!AI_NEEDS.enabled) return 0;
  const clubs = Object.values(state.clubs).filter((c) => c.id !== state.userClubId && !c.minnow && c.league !== 'WLD');
  const gapsOf = new Map(clubs.map((c) => [c.id, squadGaps(squads.get(c.id) ?? [], c.reputation)]));
  // the neediest clubs first (priority, then the size of the biggest gap)
  const order = clubs.filter((c) => gapsOf.get(c.id)!.length)
    .sort((a, b) => {
      const ga = gapsOf.get(a.id)![0], gb = gapsOf.get(b.id)![0];
      return Number(gb.priority) - Number(ga.priority) || gb.gap - ga.gap || a.id - b.id;
    });
  const all = Object.values(state.players);
  let signed = 0;
  for (const buyer of order) {
    let buys = 0;
    for (const need of gapsOf.get(buyer.id)!) {
      if (buys >= AI_NEEDS.maxBuysPerClub) break;
      const sq = squads.get(buyer.id) ?? [];
      // over the limits is fine for a moment: the window's trim (squads.ts) sells or loans a
      // surplus player from a group that can spare one. A real gap is always filled; a better
      // starter only while there is room
      if (need.gap === 0 && sq.length >= SQUAD.maxTotal + AI_NEEDS.overLimit) continue;
      // a club over its wage bill still finds the wage of a cheap player to fill a real gap
      const room0 = (buyer.wageBudget ?? Infinity) * WAGES.aiSlack - (bills.get(buyer.id) ?? 0);
      const room = need.gap > 0 ? Math.max(room0, (buyer.wageBudget ?? 0) * AI_NEEDS.fillerWageShare) : room0;
      // a priority buy aims at a starter; a gap filler at a squad player
      const lo = need.priority ? buyer.reputation - AI_NEEDS.starterDrop + 1 : buyer.reputation - AI_NEEDS.fillerBelow;
      const hi = buyer.reputation + 4;
      const fits = (p: PlayerState, floor: number) => posGroup6(p.sub) === need.group && p.ovr >= floor && p.ovr <= hi
        && (p.injuryWeeks ?? 0) === 0;
      let pick: { p: PlayerState; fee: number } | null = null;
      const cands: { p: PlayerState; fee: number }[] = [];
      // a real gap that nobody at the usual level can fill: a cheaper squad player will do
      const floor = need.gap > 0 ? buyer.reputation - AI_NEEDS.fillerFloor : lo;
      for (const p of all) {
        if (!p.clubId || p.clubId === buyer.id || p.clubId === state.userClubId || p.loanFrom || p.age > 31) continue;
        if (!fits(p, floor)) continue;
        const seller = state.clubs[p.clubId];
        if (!seller || seller.minnow || buyer.reputation < seller.reputation - TRANSFERS.refuseReputationGap) continue;
        const ssq = squads.get(p.clubId) ?? [];
        if (ssq.length <= TRANSFERS.aiMinSquad) continue;
        // the seller does not sell into a gap of its own
        if (groupCounts(ssq)[need.group] <= AI_NEEDS.minimums[need.group]) continue;
        const fee = askingFee(p, buyer.id);
        if (fee > buyer.budget || wageFor(state, p, buyer.id) > room) continue;
        cands.push({ p, fee });
      }
      // a real gap: a free agent close to the usual level first (no fee, and the market stays calm),
      // then a player for sale at the usual level, then whoever fits down to the floor
      const freeAgents = need.gap > 0
        ? all.filter((p) => !p.clubId && p.age <= AI_NEEDS.freeAgentMaxAge && posGroup6(p.sub) === need.group
          && p.ovr >= buyer.reputation - AI_NEEDS.freeAgentBelow && p.ovr <= hi && (p.injuryWeeks ?? 0) === 0 && wageFor(state, p, buyer.id) <= room)
          .sort((a, b) => b.ovr - a.ovr)
        : [];
      const usual = cands.filter((x) => x.p.ovr >= lo);
      const best = (pool: typeof cands) => {
        pool.sort((a, b) => (b.p.ovr - b.fee / 2e7) - (a.p.ovr - a.fee / 2e7));
        return pool[rng.int(0, Math.min(3, pool.length - 1))];
      };
      if (freeAgents.length && freeAgents[0].ovr >= lo - AI_NEEDS.freeAgentSlack) pick = { p: freeAgents[0], fee: 0 };
      else if (usual.length) pick = best(usual);
      else if (freeAgents.length) pick = { p: freeAgents[0], fee: 0 };
      else if (cands.length && need.gap > 0) pick = best(cands);
      if (!pick) continue;
      const from = pick.p.clubId;
      const oldWage = pick.p.wage ?? 0;
      move(pick.p, buyer.id, Math.min(pick.fee, buyer.budget), !from);
      if (from) {
        bills.set(from, (bills.get(from) ?? 0) - oldWage);
        squads.set(from, (squads.get(from) ?? []).filter((x) => x.id !== pick!.p.id));
      }
      bills.set(buyer.id, (bills.get(buyer.id) ?? 0) + (pick.p.wage ?? 0));
      squads.set(buyer.id, [...sq, pick.p]);
      buys++;
      signed++;
    }
  }
  return signed;
}
