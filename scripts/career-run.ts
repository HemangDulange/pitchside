// One career-mode calibration run (calibrate.ts --career): N seasons of the real game flow with
// rollovers, the user's club on Quick sim. Returns plain numbers so several runs (different seeds,
// worker threads) can be merged. Used in-process for one run and by career-worker.ts for several.
//
// The test manager:
//   passive    (default) picks the best available XI and renews his 4 best expiring players. No
//              signings, so over a long career his squad runs down: sackings are mostly his fault.
//   reasonable also signs for gaps and weak starters within the budget (the AI's needs logic),
//              renews every key player and sells surplus seniors in the summer.
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { isTopLeague } from '../src/engine/leagues';
import type { ClubData, PlayerData, PlayerState, SubPosition } from '../src/engine/types';

export type ManagerKind = 'passive' | 'reasonable';

export interface LeagueRow {
  changes: number; free: number; released: number; loans: number; transfers: number;
  ratio: number[]; over: number; clubs: number; belowMin: number; clubSeasons: number;
}

export interface CareerStats {
  seasons: number;
  ms: number;
  clubName: string;
  lastClub: string;
  superCups: number;
  cwc: number;
  sacked: number;
  trophies: number;
  leagueTitles: number;
  squadSum: number;
  squadN: number;
  squadMax: number;
  overSenior: number;
  belowMin: number;
  belowMinBy: Record<string, number>;
  clubSeasons: number;
  signings: number;
  finance: { op: number; exp: number; effect: number }[];
  leagues: Record<string, LeagueRow>;
}

export interface CareerOptions {
  dataDir: string;
  club: string;
  seasons: number;
  seed: number;
  manager: ManagerKind;
  leagueForm?: { seasons: number[]; leagues: unknown };
  onProgress?: (done: number, managing: string, ms: number) => void;
  /** A file to save progress to every few seasons and resume from (environment restarts). */
  checkpoint?: string;
  /** After each season's rollover (save-size checks and the like). */
  onSeason?: (state: import('../src/engine/types').GameState, done: number) => void | Promise<void>;
}

// position groups for the squad check (the same six groups as the engine's needs.ts, kept here so
// the runner also works against older engines)
const SUB6: Record<string, string> = {
  Goalkeeper: 'GK', 'Centre-Back': 'CB', 'Left-Back': 'FB', 'Right-Back': 'FB',
  'Defensive Midfield': 'CM', 'Central Midfield': 'CM',
  'Attacking Midfield': 'W', 'Left Midfield': 'W', 'Right Midfield': 'W', 'Left Winger': 'W', 'Right Winger': 'W',
  'Centre-Forward': 'ST', 'Second Striker': 'ST',
};
const MIN6: Record<string, number> = { GK: 2, CB: 4, FB: 3, CM: 4, W: 3, ST: 2 };
function shortGroups(sq: { sub: SubPosition }[]): string[] {
  const c: Record<string, number> = { GK: 0, CB: 0, FB: 0, CM: 0, W: 0, ST: 0 };
  for (const p of sq) c[SUB6[p.sub] ?? 'CM']++;
  return Object.keys(MIN6).filter((g) => c[g] < MIN6[g]);
}

export async function runCareerSim(o: CareerOptions): Promise<CareerStats> {
  const { rolloverSeason, acceptJob, newGame: ng } = await import('../src/engine/career');
  const { playUserMatchInstant, nextComp } = await import('../src/engine/game');
  const { autoPick } = await import('../src/engine/ai');
  const { offerTerms, openTalks, wageBills } = await import('../src/engine/contracts');
  const { squadOf } = await import('../src/engine/season');
  const { TOP_LEAGUES } = await import('../src/engine/leagues');
  const { currentWindow } = await import('../src/engine/transfers');
  const clubsD: ClubData[] = JSON.parse(readFileSync(resolve(o.dataDir, 'clubs.json'), 'utf8')).clubs;
  const playersD: PlayerData[] = JSON.parse(readFileSync(resolve(o.dataDir, 'players.json'), 'utf8')).players;
  const tables = JSON.parse(readFileSync(resolve(o.dataDir, 'league_tables_2025.json'), 'utf8')).tables;
  const want = o.club.toLowerCase();
  const club = clubsD.find((c) => isTopLeague(c.league) && (c.shortName.toLowerCase() === want || c.name.toLowerCase() === want))
    ?? clubsD.find((c) => isTopLeague(c.league) && (c.shortName.toLowerCase().startsWith(want) || c.name.toLowerCase().startsWith(want)));
  if (!club) throw new Error(`No top-division club matches ${o.club}`);
  const data = { clubs: clubsD, players: playersD, tables2025: tables, ...(o.leagueForm ? { leagueForm: o.leagueForm } : {}) };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const st = ng(data as any, { mode: 'career', start: 'existing', relegation: true, userClubId: club.id, seed: o.seed });
  const reasonable = o.manager === 'reasonable' ? await import('./reasonable-manager') : null;
  const leagues: Record<string, LeagueRow> = {};
  for (const lg of TOP_LEAGUES) leagues[lg] = { changes: 0, free: 0, released: 0, loans: 0, transfers: 0, ratio: [], over: 0, clubs: 0, belowMin: 0, clubSeasons: 0 };
  const t0 = Date.now();
  const out: CareerStats = {
    seasons: o.seasons, ms: 0, clubName: club.name, lastClub: club.shortName, superCups: 0, cwc: 0, sacked: 0, trophies: 0, leagueTitles: 0,
    squadSum: 0, squadN: 0, squadMax: 0, overSenior: 0, belowMin: 0, belowMinBy: {}, clubSeasons: 0, signings: 0, finance: [], leagues,
  };
  // resume from a checkpoint of the same run (state and numbers so far)
  let startAt = 0;
  let msBefore = 0;
  const key = `${o.club}|${o.seed}|${o.manager}|${o.seasons}`;
  if (o.checkpoint && existsSync(o.checkpoint)) {
    const cp = JSON.parse(readFileSync(o.checkpoint, 'utf8'));
    if (cp.key === key) {
      startAt = cp.done;
      Object.assign(out, cp.out);
      msBefore = cp.out.ms;
      for (const k of Object.keys(st)) delete (st as unknown as Record<string, unknown>)[k];
      Object.assign(st, cp.state);
      console.log(`  (resumed after ${startAt} seasons from ${o.checkpoint})`);
    }
  }
  for (let s = startAt; s < o.seasons; s++) {
    const season = st.season;
    const spellsBefore = new Map(Object.values(st.managers ?? {}).map((m) => [m.id, m.spells.length]));
    const trophiesBefore = st.manager?.trophies.length ?? 0;
    if (reasonable) {
      reasonable.renewKeyPlayers(st);
    } else {
      // the user's best expiring players are offered what they ask (a sensible manager)
      for (const p of squadOf(st, st.userClubId).filter((x) => x.contractYears <= 1).sort((a, b) => b.ovr - a.ovr).slice(0, 4)) {
        const t = openTalks(st, p.id, 'renewal');
        if (typeof t !== 'string') offerTerms(st, p.id, { wage: t.ask.wage, years: t.ask.years, role: t.ask.role });
      }
    }
    const windowsDone = new Set<string>();
    for (let g = 0; g < 90 && (st.phase === 'season' || st.phase === 'preseason'); g++) {
      const w = currentWindow(st);
      if (reasonable && w && !windowsDone.has(w)) {
        windowsDone.add(w);
        out.signings += reasonable.windowBusiness(st, w);
      }
      Object.assign(st.userSetup, autoPick(st.userSetup.formation, squadOf(st, st.userClubId), nextComp(st)));
      const res = playUserMatchInstant(st);
      if ('error' in res) { console.log(`season ${season}: ${res.error.join(' ')}`); break; }
    }
    if (st.cups?.cwc) out.cwc++;
    out.superCups += Object.values(st.cups ?? {}).filter((c) => c && ['csh', 'sce', 'sci', 'dfls', 'tdc', 'jcs', 'stp', 'usc'].includes(c.comp) && c.winner).length;
    const won = (st.manager?.trophies ?? []).slice(trophiesBefore);
    out.trophies += won.length;
    const last = st.history[st.history.length - 1];
    if (last && last.season === season && last.userPos === 1) out.leagueTitles++;
    // per league: managerial changes (new spells this season), free transfers and loans out of its clubs
    for (const m of Object.values(st.managers ?? {})) {
      for (const sp of m.spells.slice(spellsBefore.get(m.id) ?? 0)) {
        const lg = st.clubs[sp.clubId]?.league;
        if (lg && leagues[lg] && sp.from === season) leagues[lg].changes++;
      }
    }
    // wage bills against budgets (AI clubs, end of season)
    const bills = wageBills(st);
    for (const lg of TOP_LEAGUES) {
      const row = leagues[lg];
      for (const c of Object.values(st.clubs)) {
        if (c.league !== lg || c.id === st.userClubId || c.minnow || !c.wageBudget) continue;
        const r = (bills.get(c.id) ?? 0) / c.wageBudget;
        row.ratio.push(r);
        if (r > 1) row.over++;
        row.clubs++;
      }
    }
    // squad sizes and position groups at the end of the season (AI clubs in the top divisions), your books
    const byClub = new Map<number, PlayerState[]>();
    for (const p of Object.values(st.players)) if (p.clubId) (byClub.get(p.clubId) ?? byClub.set(p.clubId, []).get(p.clubId)!).push(p);
    for (const c of Object.values(st.clubs)) {
      if (c.minnow || c.id === st.userClubId || !TOP_LEAGUES.includes(c.league)) continue;
      const sq = byClub.get(c.id) ?? [];
      out.squadSum += sq.length; out.squadN++; out.squadMax = Math.max(out.squadMax, sq.length);
      if (sq.filter((p) => p.age >= 22).length > 25) out.overSenior++;
      const short = shortGroups(sq);
      out.clubSeasons++;
      leagues[c.league].clubSeasons++;
      if (short.length) { out.belowMin++; leagues[c.league].belowMin++; }
      for (const g of short) out.belowMinBy[g] = (out.belowMinBy[g] ?? 0) + 1;
    }
    const fin = st.financeHistory?.find((f) => f.season === season);
    if (fin) out.finance.push({ op: fin.operating, exp: fin.expected, effect: fin.budgetEffect });
    if (st.phase === 'sacked') { out.sacked++; acceptJob(st, st.jobOffers[0]); }
    else if (st.jobOffers.length && !reasonable) acceptJob(st, st.jobOffers[0]);   // a bigger club came calling
    const lgOf = new Map<number, string>();
    for (const c of Object.values(st.clubs)) lgOf.set(c.id, c.league);
    rolloverSeason(st);
    // this season's moves (by season: the summer's compaction drops old entries from the log)
    for (const t of st.transferLog) {
      if (t.season !== season) continue;
      const lg = lgOf.get(t.from);
      if (!lg || !leagues[lg]) continue;
      if (t.type === 'free' && t.to) leagues[lg].free++;
      if ((t.type === 'free' || t.type === 'release') && !t.to) leagues[lg].released++;
      if (t.type === 'loan') leagues[lg].loans++;
      if (t.type === 'transfer' && t.to && !t.user) leagues[lg].transfers++;
    }
    if (o.checkpoint && ((s + 1) % 5 === 0 || s + 1 === o.seasons)) {
      out.ms = msBefore + Date.now() - t0;
      writeFileSync(o.checkpoint + '.part', JSON.stringify({ key, done: s + 1, state: st, out }));
      renameSync(o.checkpoint + '.part', o.checkpoint);
    }
    out.lastClub = st.clubs[st.userClubId].shortName;
    o.onProgress?.(s + 1, out.lastClub, msBefore + Date.now() - t0);
    await o.onSeason?.(st, s + 1);
  }
  out.ms = msBefore + Date.now() - t0;
  return out;
}

/** Several runs as one: sums, and the lists joined. */
export function mergeStats(all: CareerStats[]): CareerStats {
  const m: CareerStats = JSON.parse(JSON.stringify(all[0]));
  for (const s of all.slice(1)) {
    for (const k of ['seasons', 'superCups', 'cwc', 'sacked', 'trophies', 'leagueTitles', 'squadSum', 'squadN', 'overSenior', 'belowMin', 'clubSeasons', 'signings'] as const) m[k] += s[k];
    m.ms = Math.max(m.ms, s.ms);
    m.squadMax = Math.max(m.squadMax, s.squadMax);
    m.finance.push(...s.finance);
    for (const [g, n] of Object.entries(s.belowMinBy)) m.belowMinBy[g] = (m.belowMinBy[g] ?? 0) + n;
    for (const [lg, r] of Object.entries(s.leagues)) {
      const a = m.leagues[lg];
      for (const k of ['changes', 'free', 'released', 'loans', 'transfers', 'over', 'clubs', 'belowMin', 'clubSeasons'] as const) a[k] += r[k];
      a.ratio.push(...r.ratio);
    }
  }
  return m;
}
