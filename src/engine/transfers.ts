// Transfers: windows, asking prices, bid negotiation, selling, loans and AI market activity.
import { AI_NEEDS, CAREER, SEASON, TRANSFERS, WAGES } from './config';
import { resetUserSetup } from './career';
import { checkWageBudget, closeWindowTalks, openTalks, wageBills, wageFor } from './contracts';
import { runAiLoans } from './loans';
import { registerUserSquad, trimAiSquads } from './squads';
import { groupCounts, posGroup6, runNeedsPass } from './needs';
import { SUB_GROUP } from './positions';
import { hashSeed, mulberry32 } from './rng';
import type { Rng } from './rng';
import { squadsByClub } from './season';
import type { GameState, Negotiation, PlayerState, PosGroup, SaleOffer, TransferRecord } from './types';

export type WindowName = 'summer' | 'january';

export function currentWindow(state: GameState): WindowName | null {
  if (state.phase === 'preseason' && state.currentRound === 0) return 'summer';
  if (state.phase === 'season' && state.currentRound === SEASON.januaryAfterRound) return 'january';
  return null;
}

export function roundFee(x: number): number {
  return Math.max(TRANSFERS.minFee, Math.round(x / TRANSFERS.roundTo) * TRANSFERS.roundTo);
}

function tableMod(table: { maxAge: number; mod: number }[], age: number): number {
  for (const t of table) if (age <= t.maxAge) return t.mod;
  return table[table.length - 1].mod;
}

export function squadRank(state: GameState, p: PlayerState): number {
  let rank = 1;
  for (const id in state.players) {
    const q = state.players[id];
    if (q.clubId === p.clubId && q.id !== p.id && (q.ovr > p.ovr || (q.ovr === p.ovr && q.id < p.id))) rank++;
  }
  return rank;
}

export interface PriceBreakdown {
  value: number;
  ageMod: number;
  contractMod: number;
  rankMod: number;
  rank: number;
  asking: number;
}

/** Asking price = market value x age modifier x contract modifier x squad-rank modifier. */
export function askingPrice(state: GameState, p: PlayerState, buyerId: number, rank?: number): PriceBreakdown {
  if (!p.clubId) return { value: p.value, ageMod: 1, contractMod: 1, rankMod: 1, rank: 0, asking: 0 };
  const r = rank ?? squadRank(state, p);
  const ageMod = tableMod(TRANSFERS.ageMods, p.age);
  const contractMod = TRANSFERS.contractMods[Math.min(5, Math.max(0, p.contractYears))];
  const seller = state.clubs[p.clubId];
  const buyer = state.clubs[buyerId];
  let rankMod = 1;
  if (r <= 3) {
    rankMod = buyer && seller && seller.reputation <= buyer.reputation - TRANSFERS.muchWeakerClubGap
      ? TRANSFERS.muchWeakerTopThreeMod : TRANSFERS.topThreeMod;
  } else if (r <= 11) {
    rankMod = TRANSFERS.firstTeamMod;
  }
  return { value: p.value, ageMod, contractMod, rankMod, rank: r, asking: roundFee(p.value * ageMod * contractMod * rankMod) };
}

/** Null if the player would join, otherwise the reason he refuses. */
export function refusalReason(state: GameState, p: PlayerState, buyerId: number): string | null {
  if (!p.clubId) return null;
  const seller = state.clubs[p.clubId];
  const buyer = state.clubs[buyerId];
  if (buyer.reputation < seller.reputation - TRANSFERS.refuseReputationGap) {
    return `${p.name} is not interested in joining. ${buyer.shortName} (rep ${buyer.reputation.toFixed(1)}) is too far below ${seller.shortName} (rep ${seller.reputation.toFixed(1)}).`;
  }
  return null;
}

function squadSize(state: GameState, clubId: number): number {
  let n = 0;
  for (const id in state.players) if (state.players[id].clubId === clubId) n++;
  return n;
}

export function windowLabel(w: WindowName | null): string {
  return w === 'summer' ? 'Summer window' : w === 'january' ? 'January window' : 'Window closed';
}

// ------------------------------------------------------------------ executing moves
export function executeTransfer(
  state: GameState, pid: number, to: number, fee: number, type: TransferRecord['type'], rng?: Rng,
): void {
  const p = state.players[pid];
  const from = p.clubId;
  const user = from === state.userClubId || to === state.userClubId;
  if (from && state.clubs[from]) state.clubs[from].budget += fee;
  if (to && state.clubs[to]) state.clubs[to].budget -= fee;
  if (to === state.userClubId) state.finance.purchases += fee;
  if (from === state.userClubId) state.finance.sales += fee;
  state.transferLog.push({
    season: state.season, window: currentWindow(state) ?? 'summer', pid, name: p.name, from, to, fee, type, user,
  });
  if (type === 'loan') {
    p.loanFrom = from;
  } else {
    const r = rng ?? mulberry32(hashSeed(state.seed, 'contract', pid, state.season));
    p.contractYears = Math.max(p.contractYears, r.int(CAREER.newContractYears[0], CAREER.newContractYears[1]));
    p.loanFrom = null;
    p.loan = null;
    p.preContract = null;
    // a new AI club pays its going rate (the user's signings agree their wage in talks)
    if (to && to !== state.userClubId) p.wage = wageFor(state, p, to);
  }
  p.clubId = to;
  p.listed = false;
  p.form = [];
  state.offers = state.offers.filter((o) => o.pid !== pid);
  delete state.negotiations[pid];
  if (from === state.userClubId) {
    const s = state.userSetup;
    s.lineup = s.lineup.map((id) => (id === pid ? null : id));
    s.bench = s.bench.filter((id) => id !== pid);
  }
  if (user) {
    const fromName = from ? state.clubs[from].shortName : 'free agency';
    const toName = to ? state.clubs[to].shortName : 'free agency';
    const what = type === 'loan' ? 'on loan' : fee > 0 ? `for €${(fee / 1e6).toFixed(1)}m` : 'on a free';
    state.news.unshift({ season: state.season, round: state.currentRound, text: `${p.name} moves from ${fromName} to ${toName} ${what}.` });
  }
}

// ------------------------------------------------------------------ buying (user)
export function startNegotiation(state: GameState, pid: number): Negotiation {
  const existing = state.negotiations[pid];
  if (existing) return existing;
  const p = state.players[pid];
  const price = askingPrice(state, p, state.userClubId);
  const n: Negotiation = { pid, round: 0, asking: price.asking, lastBid: 0, counter: null, status: 'open', message: '' };
  state.negotiations[pid] = n;
  return n;
}

/** User bid. Returns the updated negotiation. */
export function submitBid(state: GameState, pid: number, amount: number): Negotiation {
  const p = state.players[pid];
  const n = startNegotiation(state, pid);
  const fail = (msg: string, status: Negotiation['status'] = n.status) => {
    n.message = msg;
    n.status = status;
    return n;
  };
  if (n.status !== 'open') return n;
  if (p.clubId === state.userClubId) return fail('He already plays for you.');
  // free agents can sign at any time: straight to personal terms
  if (!p.clubId) {
    const t = openTalks(state, pid, 'free');
    if (typeof t === 'string') return fail(t);
    n.status = 'accepted';
    n.message = `${p.name} is a free agent: agree personal terms with him. ${t.message}`;
    return n;
  }
  if (!currentWindow(state)) return fail('The transfer window is closed.');
  if (p.loanFrom) return fail(`${p.name} is on loan and cannot be bought until he returns to his club.`);
  const refuse = refusalReason(state, p, state.userClubId);
  if (refuse) return fail(refuse, 'refused');
  if (squadSize(state, state.userClubId) >= TRANSFERS.userMaxSquad) return fail(`Your squad is full (${TRANSFERS.userMaxSquad}). Sell or loan someone first.`);

  const bid = roundFee(amount);
  if (bid > state.clubs[state.userClubId].budget) return fail('You cannot afford that bid.');

  if (n.round >= TRANSFERS.maxRounds) {
    return fail(`${state.clubs[p.clubId].shortName} refuse to discuss ${p.name} again until the next window.`, 'closed');
  }
  n.round++;
  n.lastBid = bid;
  const seller = state.clubs[p.clubId];
  const floor = n.asking * TRANSFERS.minAcceptShare;
  const thr = Math.max(floor, (n.counter ?? n.asking) * (1 - TRANSFERS.acceptDropPerRound * (n.round - 1)));
  if (bid >= thr) {
    // the fee is agreed: now personal terms with the player (contracts.ts)
    const t = openTalks(state, pid, 'transfer', bid);
    n.status = 'accepted';
    n.message = typeof t === 'string'
      ? `${seller.shortName} accept €${(bid / 1e6).toFixed(1)}m, but ${t}`
      : `${seller.shortName} accept €${(bid / 1e6).toFixed(1)}m. Now agree personal terms: ${t.message}`;
    state.negotiations[pid] = n; // keep the record for the negotiations list
    return n;
  }
  if (n.round >= TRANSFERS.maxRounds) {
    return fail(`Third bid rejected. ${seller.shortName} refuse to discuss ${p.name} again until the next window.`, 'closed');
  }
  if (bid < n.asking * TRANSFERS.counterThreshold) {
    n.message = `${seller.shortName} reject the bid outright: nowhere near their €${(n.asking / 1e6).toFixed(1)}m valuation. (${TRANSFERS.maxRounds - n.round} bid${TRANSFERS.maxRounds - n.round === 1 ? '' : 's'} left)`;
    return n;
  }
  const counter = roundFee(Math.max(floor, bid + TRANSFERS.roundTo, (bid + (n.counter ?? n.asking)) / 2));
  n.counter = counter;
  n.message = `${seller.shortName} counter at €${(counter / 1e6).toFixed(1)}m. (${TRANSFERS.maxRounds - n.round} bid${TRANSFERS.maxRounds - n.round === 1 ? '' : 's'} left)`;
  return n;
}

// ------------------------------------------------------------------ selling (user)
function groupNeed(clubId: number, group: PosGroup, squads: Map<number, PlayerState[]>): number {
  const sq = squads.get(clubId) ?? [];
  const k = group === 'Goalkeeper' ? 1 : group === 'Defender' ? 4 : group === 'Midfield' ? 3 : 3;
  const best = sq.filter((p) => SUB_GROUP[p.sub] === group).map((p) => p.ovr).sort((a, b) => b - a).slice(0, k);
  while (best.length < k) best.push(50);
  return best[best.length - 1]; // weakest starter in that group
}

/** Generate AI bids when the user lists a player. */
export function generateOffers(state: GameState, pid: number): SaleOffer[] {
  const p = state.players[pid];
  const rng = mulberry32(hashSeed(state.seed, 'offers', pid, state.season, state.currentRound));
  const squads = squadsByClub(state);
  const group = SUB_GROUP[p.sub];
  const ageMod = TRANSFERS.ageMods.find((a) => p.age <= a.maxAge)?.mod ?? 1;
  const interested = Object.values(state.clubs).filter((c) => {
    if (c.id === state.userClubId || c.minnow) return false;
    if (c.reputation > p.ovr + 6 || c.reputation < p.ovr - 10) return false;
    if ((squads.get(c.id)?.length ?? 0) >= TRANSFERS.aiMaxSquad) return false;
    if (groupNeed(c.id, group, squads) >= p.ovr) return false;
    if (c.budget < p.value * 0.6) return false;
    return true;
  });
  rng.shuffle(interested);
  const n = Math.min(interested.length, rng.int(TRANSFERS.aiBidsOnListed[0], TRANSFERS.aiBidsOnListed[1]) + (p.ovr >= 75 ? 1 : 0));
  const offers: SaleOffer[] = [];
  for (const c of interested.slice(0, n)) {
    const fee = roundFee(Math.min(c.budget, p.value * ageMod * rng.range(TRANSFERS.aiBidValueRange[0], TRANSFERS.aiBidValueRange[1])));
    offers.push({ id: `${pid}-${c.id}-${state.currentRound}`, pid, clubId: c.id, fee, type: 'transfer' });
  }
  return offers;
}

export function listPlayer(state: GameState, pid: number): string {
  const p = state.players[pid];
  if (!currentWindow(state)) return 'The transfer window is closed.';
  if (p.clubId !== state.userClubId) return 'Not your player.';
  p.listed = true;
  const offers = generateOffers(state, pid);
  state.offers = state.offers.filter((o) => o.pid !== pid).concat(offers);
  return offers.length
    ? `${offers.length} club${offers.length > 1 ? 's' : ''} made an offer for ${p.name}.`
    : `No offers for ${p.name} yet. He stays listed; try again later in the window or lower expectations by loaning him out.`;
}

export function unlistPlayer(state: GameState, pid: number): void {
  const p = state.players[pid];
  p.listed = false;
  state.offers = state.offers.filter((o) => o.pid !== pid);
}

export function acceptOffer(state: GameState, offerId: string): string {
  const o = state.offers.find((x) => x.id === offerId);
  if (!o) return 'Offer no longer available.';
  if (!currentWindow(state)) return 'The transfer window is closed.';
  const p = state.players[o.pid];
  const club = state.clubs[o.clubId];
  if (club.budget < o.fee) {
    state.offers = state.offers.filter((x) => x.id !== offerId);
    return `${club.shortName} can no longer afford the fee.`;
  }
  executeTransfer(state, o.pid, o.clubId, o.fee, 'transfer');
  resetIfBroken(state);
  return `${p.name} sold to ${club.shortName} for €${(o.fee / 1e6).toFixed(1)}m.`;
}

export function rejectOffer(state: GameState, offerId: string): void {
  state.offers = state.offers.filter((x) => x.id !== offerId);
}

export function resetIfBroken(state: GameState): void {
  const filled = state.userSetup.lineup.filter((x) => x != null).length;
  if (filled < 11) {
    // keep the existing picks where possible, then fill gaps on the squad screen;
    // if the XI is badly broken, auto-pick a fresh one
    if (filled < 9) resetUserSetup(state, true);
  }
}

// ------------------------------------------------------------------ AI market
interface Need {
  group: PosGroup;
  weakest: number;
}

function clubNeeds(sq: PlayerState[], rep: number): Need[] {
  const groups: [PosGroup, number, number][] = [
    ['Goalkeeper', 1, 2], ['Defender', 4, 7], ['Midfield', 3, 6], ['Attack', 3, 5],
  ];
  const needs: (Need & { score: number })[] = [];
  for (const [g, k, minCount] of groups) {
    const ovrs = sq.filter((p) => SUB_GROUP[p.sub] === g && !p.loanFrom).map((p) => p.ovr).sort((a, b) => b - a);
    const starters = ovrs.slice(0, k);
    while (starters.length < k) starters.push(45);
    const weakest = starters[starters.length - 1];
    const shortage = Math.max(0, minCount - ovrs.length);
    needs.push({ group: g, weakest, score: (rep - weakest) + shortage * 6 });
  }
  return needs.sort((a, b) => b.score - a.score).map(({ group, weakest }) => ({ group, weakest }));
}

/** 15-30 transfers among AI clubs: fill weak positions, sell surplus. */
export function runAiWindow(state: GameState, window: WindowName): TransferRecord[] {
  const rng = mulberry32(hashSeed(state.seed, 'aiwindow', state.season, window));
  const target = rng.int(TRANSFERS.aiTransfersPerWindow[0], TRANSFERS.aiTransfersPerWindow[1]);
  const before = state.transferLog.length;
  const squads = squadsByClub(state);
  const aiClubs = Object.values(state.clubs).filter((c) => c.id !== state.userClubId && !c.minnow);
  const rankCache = new Map<number, number>();
  for (const [, sq] of squads) [...sq].sort((a, b) => b.ovr - a.ovr).forEach((p, i) => rankCache.set(p.id, i + 1));
  const allPlayers = Object.values(state.players);
  const bills = wageBills(state);
  // first the clubs with gaps in their squad (needs.ts): the biggest gap, a lost keeper or striker
  let done = runNeedsPass(state, rng, squads, bills,
    (p, buyerId) => askingPrice(state, p, buyerId, rankCache.get(p.id)).asking,
    (p, to, fee, free) => {
      if (!free) return executeTransfer(state, p.id, to, fee, 'transfer', rng);
      state.transferLog.push({ season: state.season, window, pid: p.id, name: p.name, from: 0, to, fee: 0, type: 'free', user: false });
      p.clubId = to;
      p.contractYears = rng.int(1, 2);
      p.wage = wageFor(state, p, to);
      p.listed = false;
      p.form = [];
    });
  for (let attempt = 0; attempt < target * 12 && done < target; attempt++) {
    const buyer = aiClubs[rng.weighted(aiClubs.map((c) => Math.max(1, c.budget / 1e6)))];
    const bsq = squads.get(buyer.id) ?? [];
    if (bsq.length >= TRANSFERS.aiMaxSquad) continue;
    const need = clubNeeds(bsq, buyer.reputation)[rng.chance(0.7) ? 0 : 1];
    const lo = need.weakest + 2;
    const hi = buyer.reputation + 4;
    if (lo > hi) continue;
    const candidates: { p: PlayerState; fee: number }[] = [];
    const room = (buyer.wageBudget ?? Infinity) * WAGES.aiSlack - (bills.get(buyer.id) ?? 0);
    for (const p of allPlayers) {
      if (!p.clubId || p.clubId === buyer.id || p.clubId === state.userClubId || p.loanFrom) continue;
      if (SUB_GROUP[p.sub] !== need.group || p.ovr < lo || p.ovr > hi || p.age > 31) continue;
      const seller = state.clubs[p.clubId];
      if (!seller || buyer.reputation < seller.reputation - TRANSFERS.refuseReputationGap) continue;
      const ssq = squads.get(p.clubId) ?? [];
      if (ssq.length <= TRANSFERS.aiMinSquad) continue;
      // nor into a gap of the seller's own (needs.ts)
      if (groupCounts(ssq, true)[posGroup6(p.sub)] <= AI_NEEDS.minimums[posGroup6(p.sub)]) continue;
      const price = askingPrice(state, p, buyer.id, rankCache.get(p.id));
      if (price.asking > buyer.budget) continue;
      if (wageFor(state, p, buyer.id) > room) continue;   // the wage bill has to allow it
      candidates.push({ p, fee: price.asking });
    }
    if (!candidates.length) continue;
    candidates.sort((a, b) => (b.p.ovr - b.fee / 2e7) - (a.p.ovr - a.fee / 2e7));
    const pick = candidates[rng.int(0, Math.min(4, candidates.length - 1))];
    const fee = roundFee(pick.fee * rng.range(0.9, 1.05));
    const from = pick.p.clubId;
    const oldWage = pick.p.wage ?? 0;
    executeTransfer(state, pick.p.id, buyer.id, Math.min(fee, buyer.budget), 'transfer', rng);
    bills.set(from, (bills.get(from) ?? 0) - oldWage);
    bills.set(buyer.id, (bills.get(buyer.id) ?? 0) + (pick.p.wage ?? 0));
    squads.set(from, (squads.get(from) ?? []).filter((x) => x.id !== pick.p.id));
    squads.set(buyer.id, [...bsq, pick.p]);
    done++;

    // the buyer sells surplus in the same position if the squad is bloated
    const nsq = squads.get(buyer.id)!;
    if (nsq.length > TRANSFERS.aiMaxSquad - 2) {
      const surplus = nsq.filter((x) => SUB_GROUP[x.sub] === need.group && x.id !== pick.p.id)
        .sort((a, b) => a.ovr - b.ovr)[0];
      if (surplus) {
        const dest = aiClubs.filter((c) => c.id !== buyer.id && Math.abs(c.reputation - surplus.ovr) <= 4
          && (squads.get(c.id)?.length ?? 0) < TRANSFERS.aiMaxSquad - 2 && c.budget >= surplus.value * 0.5);
        if (dest.length) {
          const d = rng.pick(dest);
          const sfee = roundFee(Math.min(d.budget, surplus.value * rng.range(0.6, 0.9)));
          executeTransfer(state, surplus.id, d.id, sfee, 'transfer', rng);
          squads.set(buyer.id, nsq.filter((x) => x.id !== surplus.id));
          squads.set(d.id, [...(squads.get(d.id) ?? []), surplus]);
          done++;
        }
      }
    }
  }
  state.aiWindowDone[window] = true;
  return state.transferLog.slice(before);
}

/**
 * Targeted signings for one AI club (used for newly promoted sides):
 * buy up to `n` players who would walk into the XI, best value first.
 */
export function aiStrengthenClub(state: GameState, clubId: number, n: number, rng: Rng): number {
  const buyer = state.clubs[clubId];
  let bought = 0;
  for (let i = 0; i < n * 3 && bought < n; i++) {
    const squads = squadsByClub(state);
    const bsq = squads.get(clubId) ?? [];
    const need = clubNeeds(bsq, buyer.reputation)[0];
    const lo = Math.max(need.weakest + 2, Math.round(buyer.reputation));
    const hi = buyer.reputation + 6;
    const cands = Object.values(state.players).filter((p) => p.clubId && p.clubId !== clubId
      && p.clubId !== state.userClubId && !p.loanFrom && SUB_GROUP[p.sub] === need.group
      && p.ovr >= lo && p.ovr <= hi && p.age <= 31
      && state.clubs[p.clubId]?.league !== state.clubs[clubId]?.league
      && (squads.get(p.clubId)?.length ?? 0) > TRANSFERS.aiMinSquad
      && buyer.reputation >= state.clubs[p.clubId].reputation - TRANSFERS.refuseReputationGap)
      .map((p) => ({ p, fee: askingPrice(state, p, clubId).asking }))
      .filter((x) => x.fee <= buyer.budget)
      .sort((a, b) => a.fee / Math.max(1, a.p.ovr - lo + 1) - b.fee / Math.max(1, b.p.ovr - lo + 1));
    if (!cands.length) continue;
    const pick = cands[rng.int(0, Math.min(2, cands.length - 1))];
    executeTransfer(state, pick.p.id, clubId, pick.fee, 'transfer', rng);
    bought++;
  }
  return bought;
}

/** Should the AI window run now? (when the user leaves a window by playing the next match) */
export function closeWindowIfOpen(state: GameState): TransferRecord[] {
  const w = currentWindow(state);
  if (!w || state.aiWindowDone[w]) return [];
  const moves = runAiWindow(state, w);
  runAiLoans(state, w);
  // squad limits: AI clubs trim, the user's best 25 seniors are registered
  trimAiSquads(state);
  registerUserSquad(state);
  // the wage check (a warning, then a budget cut) and fee-agreed deals without personal terms lapse
  closeWindowTalks(state);
  checkWageBudget(state);
  // listed players nobody bought stay; offers expire with the window
  state.offers = [];
  state.negotiations = {};
  for (const id in state.players) state.players[id].listed = false;
  return moves;
}
