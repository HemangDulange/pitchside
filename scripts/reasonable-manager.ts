// The "reasonable" test manager for calibrate.ts --career --manager reasonable (prompt 11): what a
// sensible player does, through the same functions the game's screens use (bids, personal terms,
// renewals, listing players), so every rule (budgets, wage budget, squad limits) applies.
//   - renews every expiring key player (best 18 of the squad, aged 32 or under) at his asking terms
//   - each window: fills position gaps (AI_NEEDS minimums) and replaces starters well below the
//     club's level, best value first, within the transfer budget and the wage budget
//   - in the summer, sells the weakest senior players above the 25 that can be registered
import { AI_NEEDS } from '../src/engine/config';
import { offerTerms, openTalks, userWageBudget, wageBill } from '../src/engine/contracts';
import { POS6, posGroup6, squadGaps } from '../src/engine/needs';
import type { PosGroup6 } from '../src/engine/needs';
import { squadOf } from '../src/engine/season';
import { acceptOffer, askingPrice, listPlayer, refusalReason, submitBid } from '../src/engine/transfers';
import type { WindowName } from '../src/engine/transfers';
import type { GameState, PlayerState } from '../src/engine/types';

/** Starters per group in a typical XI, and how far below the club's level a starter may be. */
const STARTERS: Record<PosGroup6, number> = { GK: 1, CB: 2, FB: 2, CM: 2, W: 3, ST: 1 };
const WEAK_STARTER = 4;
const MAX_SUMMER = 3;
const MAX_JANUARY = 1;

export function renewKeyPlayers(st: GameState): void {
  const squad = squadOf(st, st.userClubId).sort((a, b) => b.ovr - a.ovr);
  const key = new Set(squad.slice(0, 18).map((p) => p.id));
  for (const p of squad.filter((x) => x.contractYears <= 1 && key.has(x.id) && x.age <= 32)) {
    const t = openTalks(st, p.id, 'renewal');
    if (typeof t !== 'string') offerTerms(st, p.id, { wage: t.ask.wage, years: t.ask.years, role: t.ask.role });
  }
}

function weakStarters(sq: PlayerState[], rep: number): PosGroup6[] {
  const out: PosGroup6[] = [];
  for (const g of POS6) {
    const best = sq.filter((p) => posGroup6(p.sub) === g && !p.unregistered).map((p) => p.ovr).sort((a, b) => b - a).slice(0, STARTERS[g]);
    while (best.length < STARTERS[g]) best.push(0);
    if (best[best.length - 1] < rep - WEAK_STARTER) out.push(g);
  }
  // the weakest group first
  return out;
}

/** Try to sign one player for a group. Returns true on success. */
function signFor(st: GameState, group: PosGroup6, lo: number, hi: number): boolean {
  const uid = st.userClubId;
  const budget = st.clubs[uid].budget;
  const wageRoom = userWageBudget(st) - wageBill(st, uid);
  const cands = Object.values(st.players)
    .filter((p) => p.clubId !== uid && !p.loanFrom && posGroup6(p.sub) === group && p.ovr >= lo && p.ovr <= hi && p.age <= 30
      && (p.injuryWeeks ?? 0) === 0 && (!p.clubId || (!st.clubs[p.clubId]?.minnow && !refusalReason(st, p, uid))))
    .map((p) => ({ p, fee: p.clubId ? askingPrice(st, p, uid).asking : 0 }))
    .filter((x) => x.fee <= budget)
    .sort((a, b) => (b.p.ovr - b.fee / 1e7) - (a.p.ovr - a.fee / 1e7))
    .slice(0, 6);
  for (const { p, fee } of cands) {
    const n = submitBid(st, p.id, p.clubId ? fee : 0);
    if (n.status !== 'accepted') continue;
    const t = st.talks?.[p.id];
    if (!t || t.status !== 'open' || t.ask.wage > wageRoom) continue;
    offerTerms(st, p.id, { wage: t.ask.wage, years: t.ask.years, role: t.ask.role });
    if (st.players[p.id].clubId === uid) return true;
  }
  return false;
}

/** The window's business. Returns the number of signings. */
export function windowBusiness(st: GameState, w: WindowName): number {
  const uid = st.userClubId;
  const rep = st.clubs[uid].reputation;
  let signed = 0;
  const max = w === 'summer' ? MAX_SUMMER : MAX_JANUARY;
  // gaps first (a lost keeper or striker at the front), then weak starters
  for (const gap of squadGaps(squadOf(st, uid), rep)) {
    if (signed >= max) break;
    if (signFor(st, gap.group, rep - (gap.priority ? AI_NEEDS.starterDrop - 1 : AI_NEEDS.fillerBelow), rep + 6)) signed++;
  }
  for (const g of weakStarters(squadOf(st, uid), rep)) {
    if (signed >= max) break;
    if (signFor(st, g, rep - 1, rep + 6)) signed++;
  }
  // surplus seniors (beyond the 25 that can be registered) are sold in the summer
  if (w === 'summer') {
    const seniors = squadOf(st, uid).filter((p) => p.age >= 22 && !p.loanFrom).sort((a, b) => a.ovr - b.ovr);
    for (const p of seniors.slice(0, Math.max(0, seniors.length - 25))) {
      listPlayer(st, p.id);
      const best = st.offers.filter((o) => o.pid === p.id).sort((a, b) => b.fee - a.fee)[0];
      if (best) acceptOffer(st, best.id);
    }
  }
  return signed;
}
