// Smaller saves after long careers (prompt 11). Pure TypeScript.
//
// Retired players: until now a retiring player was simply deleted, so the all-time records and the
// awards forgot him ("Unknown player"). Now the ones the records need (in the all-time top 15, a
// club's top 10, or an award winner) are kept in state.retired: name, nationality, position, the
// clubs they played for and their season rows. After SAVE_COMPACT.retiredFullSeasons seasons their
// rows are folded into career totals (all competitions, overall and per club), which is all the
// Records pages and the club pages need; one who drops out of every list is let go.
// Old season history: finished seasons older than SAVE_COMPACT.keepSeasons keep their summary line
// (club, position, target, record, champion, verdict, cups) but drop the full final table and awards.
// Old transfers: moves older than that of players no longer in the save are dropped (your own
// moves are always kept).
import { SAVE_COMPACT } from './config';
import type { CareerRow, GameState, PlayerState, RetiredPlayer } from './types';

function rowTotals(r: CareerRow): [number, number, number] {
  let a = r.a + r.ca, g = r.g + r.cg, as = r.as + r.cas;
  for (const v of Object.values(r.x ?? {})) if (v) { a += v[0]; g += v[1]; as += v[2]; }
  return [a, g, as];
}

/** Career totals (all competitions) overall and per club, from season rows. */
export function careerTotals(rows: CareerRow[]): NonNullable<RetiredPlayer['totals']> {
  const t = { apps: 0, goals: 0, assists: 0, seasons: 0, byClub: {} as Record<number, [number, number, number, number]> };
  for (const r of rows) {
    const [a, g, as] = rowTotals(r);
    t.apps += a; t.goals += g; t.assists += as;
    if (a > 0) t.seasons++;
    const c = (t.byClub[r.c] ??= [0, 0, 0, 0]);
    c[0] += a; c[1] += g; c[2] += as;
    if (a > 0) c[3]++;
  }
  return t;
}

/** What it takes to be in the records' lists: the all-time top 15 (goals, assists, appearances)
 *  and each club's top 10 (goals, appearances), over everyone in the save, living or retired. */
export interface KeepLine {
  overall: { goals: number; assists: number; apps: number };
  club: Map<number, { goals: number; apps: number }>;
  awards: Set<number>;
}

function kth(values: number[], k: number): number {
  if (values.length < k) return 1;   // the list is not full: anyone with a number in it is in
  values.sort((a, b) => b - a);
  return Math.max(1, values[k - 1]);
}

export function keepLine(state: GameState): KeepLine {
  const goals: number[] = [], assists: number[] = [], apps: number[] = [];
  const byClub = new Map<number, { goals: number[]; apps: number[] }>();
  const add = (t: NonNullable<RetiredPlayer['totals']>) => {
    goals.push(t.goals); assists.push(t.assists); apps.push(t.apps);
    for (const [c, v] of Object.entries(t.byClub)) {
      const e = byClub.get(Number(c)) ?? byClub.set(Number(c), { goals: [], apps: [] }).get(Number(c))!;
      e.goals.push(v[1]); e.apps.push(v[0]);
    }
  };
  for (const p of Object.values(state.players)) if (p.career?.length) add(careerTotals(p.career));
  for (const r of Object.values(state.retired ?? {})) add(r.totals ?? careerTotals(r.career ?? []));
  const club = new Map<number, { goals: number; apps: number }>();
  for (const [c, e] of byClub) club.set(c, { goals: kth(e.goals, SAVE_COMPACT.clubList), apps: kth(e.apps, SAVE_COMPACT.clubList) });
  const awards = new Set<number>();
  for (const aw of state.awardsHistory ?? []) {
    for (const x of aw.poty) awards.add(x.pid);
    for (const xi of Object.values(aw.tots)) for (const pid of xi) awards.add(pid);
  }
  return {
    overall: { goals: kth(goals, SAVE_COMPACT.overallList), assists: kth(assists, SAVE_COMPACT.overallList), apps: kth(apps, SAVE_COMPACT.overallList) },
    club, awards,
  };
}

/** In any of the records' lists (or an award winner, whose name the awards pages show)? */
function inRecords(line: KeepLine, pid: number, t: NonNullable<RetiredPlayer['totals']>): boolean {
  if (line.awards.has(pid)) return true;
  const o = line.overall;
  if ((t.goals > 0 && t.goals >= o.goals) || (t.assists > 0 && t.assists >= o.assists) || (t.apps > 0 && t.apps >= o.apps)) return true;
  for (const [c, v] of Object.entries(t.byClub)) {
    const th = line.club.get(Number(c));
    if (!th) continue;
    if ((v[1] > 0 && v[1] >= th.goals) || (v[0] > 0 && v[0] >= th.apps)) return true;
  }
  return false;
}

/** A player leaves the game (retirement): keep him in state.retired if the records need him.
 *  `line`: the records' cut-offs this summer (keepLine; worked out once for all the retirements). */
export function retirePlayer(state: GameState, p: PlayerState, line?: KeepLine): void {
  if (state.mode === 'career' && p.career?.length && inRecords(line ?? keepLine(state), p.id, careerTotals(p.career))) {
    const rows = p.career;
    (state.retired ??= {})[p.id] = {
      id: p.id, name: p.name, nation: p.nation, sub: p.sub, pos: p.pos, retired: state.season, age: p.age,
      clubs: [...new Set(rows.map((r) => r.c).filter((c) => c > 0))], career: rows,
    };
  }
  delete state.players[p.id];
}

/** The season rows or totals of a retired player, as all-time lines (all clubs or one). */
export function retiredLine(r: RetiredPlayer, clubId?: number): { apps: number; goals: number; assists: number; seasons: number } {
  const t = r.totals ?? careerTotals(r.career ?? []);
  if (clubId === undefined) return { apps: t.apps, goals: t.goals, assists: t.assists, seasons: t.seasons };
  const c = t.byClub[clubId];
  return c ? { apps: c[0], goals: c[1], assists: c[2], seasons: c[3] } : { apps: 0, goals: 0, assists: 0, seasons: 0 };
}

/** The compaction, after each summer and when an old save is loaded. Safe to run twice. */
export function compactSave(state: GameState, force = false): void {
  if (!SAVE_COMPACT.enabled && !force) return;
  const keepFrom = state.season - SAVE_COMPACT.keepSeasons;
  // retired players: season rows folded into totals after a few seasons; the ones no longer in any
  // of the records' lists (others have passed them) are let go
  if (state.retired) {
    const line = keepLine(state);
    for (const r of Object.values(state.retired)) {
      const t = r.totals ?? careerTotals(r.career ?? []);
      if (!inRecords(line, r.id, t)) { delete state.retired[r.id]; continue; }
      if (r.career && r.retired <= state.season - SAVE_COMPACT.retiredFullSeasons) {
        r.totals = t;
        delete r.career;
      }
    }
  }
  // the season history: old seasons keep their summary line only
  for (const h of state.history ?? []) {
    if (h.season >= keepFrom || h.compact) continue;
    h.table = [];
    h.awards = [];
    h.relegated = [];
    h.promoted = [];
    delete h.runs;
    h.compact = true;
  }
  // old transfers of players no longer in the save (yours stay)
  if (state.transferLog?.length) {
    state.transferLog = state.transferLog.filter((t) => t.season >= keepFrom || t.user || !!state.players[t.pid]);
  }
}
