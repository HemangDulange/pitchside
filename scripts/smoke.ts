// End-to-end career smoke test (no UI): 3 seasons, relegation on, transfers and rollovers.
//   npx tsx scripts/smoke.ts
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { autoPick } from '../src/engine/ai';
import { VALUE_FEATURES, acceptJob, modelValue, newGame, rolloverSeason } from '../src/engine/career';
import { EURO_COMPS, clStageReached, euroCfg, euroState } from '../src/engine/europe';
import { DOM_CUPS, cupCfg, cupStageReached, cupState } from '../src/engine/cups';
import { leagueName, tableOf } from '../src/engine/leagues';
import { nextComp, playUserMatchInstant } from '../src/engine/game';
import { leagueTable, mainLeague, ordinal, squadOf, tracker } from '../src/engine/season';
import { askingPrice, currentWindow, listPlayer, squadRank, submitBid } from '../src/engine/transfers';
import { offerTerms, openTalks, talkOf, userWageBudget, wageBill } from '../src/engine/contracts';
import { loanIn, loanInProblem, loanOffers, loanOut } from '../src/engine/loans';
import { playUserMatchInstant as quick } from '../src/engine/game';
import { simUntilSync } from '../src/engine/sim';
import { createHash } from 'node:crypto';
import type { ClubData, PlayerData } from '../src/engine/types';

const here = dirname(fileURLToPath(import.meta.url));
const dataDir = resolve(here, '..', 'public', 'data');
const clubs: ClubData[] = JSON.parse(readFileSync(resolve(dataDir, 'clubs.json'), 'utf8')).clubs;
const players: PlayerData[] = JSON.parse(readFileSync(resolve(dataDir, 'players.json'), 'utf8')).players;
const tables2025 = JSON.parse(readFileSync(resolve(dataDir, 'league_tables_2025.json'), 'utf8')).tables;

// any club of the seven top divisions: exact name first, then the start of its name, case-insensitive
//   npx tsx scripts/smoke.ts 3 "Real Madrid"
const CLUB = (process.argv[3] ?? 'Brentford').toLowerCase();
const TOPS = ['GB1', 'ES1', 'IT1', 'L1', 'FR1', 'NL1', 'PO1'];
const topClubs = clubs.filter((c) => TOPS.includes(c.league));
const userClub = topClubs.find((c) => c.shortName.toLowerCase() === CLUB || c.name.toLowerCase() === CLUB)
  ?? topClubs.find((c) => c.shortName.toLowerCase().startsWith(CLUB) || c.name.toLowerCase().startsWith(CLUB))
  ?? topClubs.find((c) => c.shortName.toLowerCase().includes(CLUB) || c.name.toLowerCase().includes(CLUB));
if (!userClub) {
  console.log(`No club matching "${process.argv[3]}" in the seven top divisions.`);
  process.exit(1);
}
const state = newGame({ clubs, players, tables2025 }, { mode: 'career', start: 'existing', relegation: true, userClubId: userClub.id, seed: 42 });
const name = (id: number) => state.clubs[id]?.shortName ?? 'free agency';
// market value model (fitted on real Transfermarkt values at new game)
const vm = state.valueModel;
console.log(`Value model (n=${vm.n}, R²=${vm.r2.toFixed(3)}): log10(value) = ` +
  vm.coef.map((c, i) => `${c >= 0 && i ? '+' : ''}${c.toFixed(i === 3 ? 6 : 4)}${i ? '·' + VALUE_FEATURES[i] : ''}`).join(' '));
for (const [age, ovr, pot] of [[18, 70, 84], [24, 80, 80], [31, 80, 80], [34, 78, 78], [21, 85, 90]]) {
  console.log(`  age ${String(age).padStart(2)}  ${ovr}/${pot}  ->  €${(modelValue(vm, ovr, age, pot) / 1e6).toFixed(1)}m`);
}

console.log(`Managing ${userClub.name} (${leagueName(mainLeague(state))}), budget €${(state.clubs[userClub.id].budget / 1e6).toFixed(1)}m, expected ${ordinal(state.expectedPos)}`);

// "Sim to…" runs the same loop as Quick sim: a copy simmed to the end of the month (structured
// clone, as the web worker gets it) must match the same number of Quick sims, byte for byte
{
  const hash = (x: unknown) => createHash('md5').update(JSON.stringify(x)).digest('hex');
  const json = JSON.stringify(state);
  const a = structuredClone(state);
  const t0 = Date.now();
  const out = simUntilSync(a, { target: 'month', stopBeforeBig: false });
  const ms = Date.now() - t0;
  const b = structuredClone(state);
  for (let i = 0; i < out.steps.length; i++) quick(b);
  console.log(`Determinism check: Sim to end of month played ${out.steps.length} matches; same state as ${out.steps.length} Quick sims: ${hash(a) === hash(b) ? 'YES' : 'NO'}`);
  console.log(`State size: ${(json.length / 1e6).toFixed(1)} MB of JSON; ${(out.steps.length / (ms / 1000)).toFixed(1)} matches/s on this thread`);
  if (hash(a) !== hash(b)) process.exit(1);
}

const SEASONS = Number(process.argv[2] ?? 3);
const managerChanges: Record<string, number> = {};
for (let season = 0; season < SEASONS; season++) {
  console.log(`\n=== Season ${state.season}/${String(state.season + 1).slice(2)} (${currentWindow(state)}) ===`);
  // summer business: bid for a decent player, list the worst, loan a youngster
  const squad = squadOf(state, state.userClubId).sort((a, b) => a.ovr - b.ovr);
  console.log(listPlayer(state, squad[0].id));
  // renewals: open talks with the best of the expiring players and meet their demands (auto-decided)
  for (const p of squad.filter((x) => x.contractYears <= 1).sort((a, b) => b.ovr - a.ovr).slice(0, 3)) {
    const t = openTalks(state, p.id, 'renewal');
    if (typeof t === 'string') { console.log(`Renewal ${p.name}: ${t}`); continue; }
    const r = offerTerms(state, p.id, { wage: t.ask.wage * 0.9, years: t.ask.years, role: t.ask.role });
    const r2 = r.status === 'open' ? offerTerms(state, p.id, { wage: r.ask.wage, years: t.ask.years, role: t.ask.role }) : r;
    console.log(`Renewal ${p.name}: ${r2.status} (${r2.message})`);
  }
  // loans: the youngest out to the first club that asks, and a youngster in
  const young = squad.filter((p) => p.age <= 21 && !p.loanFrom).sort((a, b) => a.ovr - b.ovr)[0];
  if (young) {
    const offers = loanOffers(state, young.id);
    console.log(`Loan offers for ${young.name}: ${offers.map((o) => `${name(o.clubId)} (${o.role}, ${Math.round(o.wageShare * 100)}%)`).join(', ') || 'none'}`);
    if (offers.length) console.log(loanOut(state, young.id, offers[0].clubId));
  }
  const borrow = Object.values(state.players).filter((p) => p.clubId && p.clubId !== state.userClubId && !loanInProblem(state, p) && p.ovr >= state.clubs[state.userClubId].reputation - 6)
    .sort((a, b) => b.ovr - a.ovr)[0];
  if (borrow) console.log(`Loan in: ${loanIn(state, borrow.id)} (rank ${squadRank(state, borrow)} at his club)`);
  const target = Object.values(state.players)
    .filter((p) => p.clubId && p.clubId !== state.userClubId && p.sub === 'Centre-Forward' && p.ovr >= 76 && p.ovr <= 80)
    .sort((a, b) => b.ovr - a.ovr)[0];
  if (target) {
    const price = askingPrice(state, target, state.userClubId);
    console.log(`Target ${target.name} (${target.ovr}) at ${name(target.clubId)}: asking €${(price.asking / 1e6).toFixed(1)}m (rank ${price.rank}, x${price.ageMod}*${price.contractMod}*${price.rankMod})`);
    let n = submitBid(state, target.id, price.asking * 0.75);
    console.log('  bid 1:', n.message);
    if (n.status === 'open') { n = submitBid(state, target.id, (n.counter ?? price.asking) * 0.97); console.log('  bid 2:', n.message); }
    if (n.status === 'open') { n = submitBid(state, target.id, n.counter ?? price.asking); console.log('  bid 3:', n.message); }
    const t = talkOf(state, target.id);
    if (t?.status === 'open') {
      const r = offerTerms(state, target.id, { wage: t.ask.wage, years: t.ask.years, role: t.ask.role });
      console.log('  terms:', r.message);
    }
  }
  console.log(`Wage bill €${Math.round(wageBill(state, state.userClubId) / 1000)}k of €${Math.round(userWageBudget(state) / 1000)}k a week`);
  for (const c of EURO_COMPS) {
    const cl = euroState(state, c);
    if (!cl) continue;
    console.log(`${euroCfg(c).name} ${state.season}/${String(state.season + 1).slice(2)}: ${cl.clubs.length} clubs, ${cl.fixtures.length} league-phase games. From your league: ${cl.clubs.filter((id) => state.leagueClubIds.includes(id)).map(name).join(', ') || 'none'}`);
  }
  const userGames: Record<string, number> = {};
  const spellsBefore = new Map(Object.values(state.managers ?? {}).map((m) => [m.id, m.spells.length]));
  for (let guard = 0; guard < 80 && (state.phase === 'season' || state.phase === 'preseason'); guard++) {
    // a sensible manager re-picks the XI before every game (rests tired players)
    Object.assign(state.userSetup, autoPick(state.userSetup.formation, squadOf(state, state.userClubId), nextComp(state)));
    const out = playUserMatchInstant(state);
    if ('error' in out) { console.log('ERROR', out.error); process.exit(1); }
    userGames[out.prep.comp] = (userGames[out.prep.comp] ?? 0) + 1;
    if (out.prep.aiMoves.length) console.log(`AI window moves: ${out.prep.aiMoves.length}`);
  }
  for (const c of EURO_COMPS) {
    const cl = euroState(state, c);
    if (!cl) continue;
    const w = cl.winner;
    console.log(`${euroCfg(c).short} winner: ${w ? name(w) : '-'}; you played ${userGames[c] ?? 0} games (${clStageReached(cl, state.userClubId) ?? 'not in it'}); your prize money €${((cl.earnings[state.userClubId] ?? 0) / 1e6).toFixed(1)}m`);
  }
  {
    // managerial changes this season (mid-season and summer) by league
    const changes: Record<string, number> = {};
    for (const m of Object.values(state.managers ?? {})) {
      for (const sp of m.spells.slice(spellsBefore.get(m.id) ?? 0)) {
        if (sp.from !== state.season) continue;
        const lg = state.clubs[sp.clubId]?.league;
        if (lg && ['GB1', 'ES1', 'IT1', 'L1', 'FR1', 'NL1', 'PO1'].includes(lg)) changes[lg] = (changes[lg] ?? 0) + 1;
      }
    }
    for (const [lg, n] of Object.entries(changes)) managerChanges[lg] = (managerChanges[lg] ?? 0) + n;
    console.log(`Managerial changes this season: ${Object.entries(changes).map(([lg, n]) => `${lg} ${n}`).join(', ') || 'none'}`);
    const pcs = Object.values(state.players).filter((p) => p.preContract?.status === 'agreed');
    console.log(`Pre-contracts agreed: ${pcs.length} (${pcs.filter((p) => p.clubId === state.userClubId).map((p) => `${p.name} -> ${name(p.preContract!.clubId)}`).join(', ') || 'none of yours'})`);
    const loans = Object.values(state.players).filter((p) => p.loanFrom);
    console.log(`Players on loan: ${loans.length} (${loans.filter((p) => p.loanFrom === state.userClubId || p.clubId === state.userClubId).map((p) => `${p.name} at ${name(p.clubId)}`).join(', ')})`);
  }
  for (const c of DOM_CUPS) {
    const cup = cupState(state, c);
    if (!cup) continue;
    console.log(`${cupCfg(c).name}: winner ${cup.winner ? name(cup.winner) : '-'} (beat ${cup.runnerUp ? name(cup.runnerUp) : '-'}); you: ${cupStageReached(cup, state.userClubId) ?? 'not in it'}; ${cup.fixtures.length} games`);
  }
  // no club plays twice within 2 days, in any competition
  {
    const dates = new Map<number, string[]>();
    const add = (id: number, d: string) => { if (!state.clubs[id]?.minnow) (dates.get(id) ?? dates.set(id, []).get(id)!).push(d); };
    for (const f of state.fixtures) { add(f.home, f.date); add(f.away, f.date); }
    for (const lg of state.leagues) for (const f of lg.fixtures) { add(f.home, f.date); add(f.away, f.date); }
    for (const c of EURO_COMPS) for (const f of euroState(state, c)?.fixtures ?? []) { add(f.home, f.date); add(f.away, f.date); }
    for (const c of DOM_CUPS) for (const f of cupState(state, c)?.fixtures ?? []) { add(f.home, f.date); add(f.away, f.date); }
    let clashes = 0;
    for (const ds of dates.values()) { ds.sort(); for (let i = 1; i < ds.length; i++) if ((Date.parse(ds[i]) - Date.parse(ds[i - 1])) / 86400000 < 2) clashes++; }
    console.log(`Calendar check: ${clashes} cases of a club playing twice within 2 days`);
  }
  console.log(`Your games: ${Object.entries(userGames).map(([k, n]) => `${k} ${n}`).join(', ')}`);
  for (const h of state.leagueHistory.filter((x) => x.season === state.season && x.league !== 'GB1')) {
    const t = tableOf(state, h.league);
    const games = t.reduce((s, r) => s + r.p, 0) / 2;
    const goals = t.reduce((s, r) => s + r.gf, 0);
    console.log(`  ${leagueName(h.league).padEnd(14)} ${name(h.champion)} ${h.championPts} pts (2nd ${name(h.runnerUp)}), last ${t[t.length - 1].pts} pts, ${(goals / games).toFixed(2)} goals/game; top scorer ${h.topScorer ? `${h.topScorer.name} ${h.topScorer.goals}` : '-'}`);
  }
  const table = leagueTable(state);
  const t = tracker(state);
  const h = state.history[state.history.length - 1];
  const L = table.length;
  console.log(`${leagueName(mainLeague(state))} champions: ${name(table[0].clubId)} ${table[0].pts} pts; 4th ${table[3].pts}; ${L - 3}th ${table[L - 4].pts}; last: ${name(table[L - 1].clubId)} ${table[L - 1].pts}`);
  const sizes = state.leagueClubIds.map((id) => squadOf(state, id).length);
  console.log(`${leagueName(mainLeague(state))} squad sizes: min ${Math.min(...sizes)}, max ${Math.max(...sizes)}; reputations ${state.leagueClubIds.map((id) => state.clubs[id].reputation).sort((a, b) => b - a).map((x) => x.toFixed(0)).join(' ')}`);
  console.log(`You: ${ordinal(h.userPos)} (expected ${ordinal(h.expectedPos)}), W${t.w} D${t.d} L${t.l}. ${h.verdict}`);
  for (const a of h.awards) console.log(`  ${a.title}: ${state.players[a.pid]?.name} (${name(state.players[a.pid]?.clubId)}) ${a.value}`);
  if (state.phase === 'sacked') {
    console.log(`SACKED. Job offers: ${state.jobOffers.map((id) => `${name(id)} (rep ${state.clubs[id].reputation.toFixed(1)})`).join(', ')}`);
    acceptJob(state, state.jobOffers[0]);
    console.log(`Took the ${name(state.userClubId)} job.`);
  }
  if (state.phase === 'gameOver') { console.log('Game over.'); break; }
  const rep = rolloverSeason(state);
  console.log(`Rollover -> ${rep.toSeason}: ${rep.retirements.length} league retirements, ${rep.youth.length} youth for you, budget €${(rep.budget.total / 1e6).toFixed(1)}m (base ${(rep.budget.base / 1e6).toFixed(1)} + prize ${(rep.budget.prize / 1e6).toFixed(1)} + net sales ${(rep.budget.netSales / 1e6).toFixed(1)})`);
  console.log(`  Relegated: ${rep.relegated.map(name).join(', ') || '-'}; promoted: ${rep.promoted.map(name).join(', ') || '-'}`);
  for (const m of rep.leagues) {
    console.log(`    ${leagueName(m.league).padEnd(14)} down ${m.relegated.map(name).join(', ') || '-'}; up ${m.promoted.map(name).join(', ') || '-'}`);
    if (m.playoff) {
      const po = m.playoff;
      console.log(`      play-off: ${po.legs.map((l) => `${name(l.home)} ${l.hg}-${l.ag} ${name(l.away)}${l.aet ? ' aet' : ''}${l.pens ? ` (${l.pens[0]}-${l.pens[1]} pens)` : ''}`).join(', ')} -> ${name(po.winner)}`);
    }
  }
  if (rep.europe) console.log(`  Europe: champions ${rep.europe.champions.map((c) => `${c.league} ${name(c.clubId)}`).join(', ')}; next CL from ${leagueName(rep.league ?? 'GB1')}: ${rep.europe.plQualifiers.map(name).join(', ')}; budget incl. CL €${(rep.budget.europe / 1e6).toFixed(1)}m`);
  console.log(`  Top riser: ${rep.risers[0]?.name} ${rep.risers[0]?.from}->${rep.risers[0]?.to}; top faller: ${rep.fallers[0]?.name} ${rep.fallers[0]?.from}->${rep.fallers[0]?.to}`);
  console.log(`  Next season: ${leagueName(mainLeague(state))} with ${name(state.userClubId)} (${state.leagueClubIds.length} clubs, ${state.fixtures.length} fixtures)`);
  console.log(`  Players in world: ${Object.keys(state.players).length}, your squad: ${squadOf(state, state.userClubId).length}`);
}
console.log(`\nManagerial changes per season (top divisions): ${Object.entries(managerChanges).map(([lg, n]) => `${lg} ${(n / SEASONS).toFixed(1)}`).join(', ')}`);
