// Rules that must always hold, as functions that return what is wrong (an empty list = all good).
// Used by the engine tests (tests/) and the smoke script. Pure TypeScript.
import { EURO_FILL, SQUAD } from './config';
import { DOM_CUPS, cupState } from './cups';
import { EURO_COMPS, euroState } from './europe';
import { LEAGUE_INFO, TOP_LEAGUES } from './leagues';
import { squadsByClub } from './season';
import type { GameState } from './types';

/** No club plays twice within 2 days, in any competition (played or scheduled). */
export function calendarClashes(state: GameState): string[] {
  const dates = new Map<number, string[]>();
  const add = (id: number, d: string) => { if (!state.clubs[id]?.minnow) (dates.get(id) ?? dates.set(id, []).get(id)!).push(d); };
  for (const f of state.fixtures) { add(f.home, f.date); add(f.away, f.date); }
  for (const lg of state.leagues) for (const f of lg.fixtures) { add(f.home, f.date); add(f.away, f.date); }
  for (const c of EURO_COMPS) for (const f of euroState(state, c)?.fixtures ?? []) { add(f.home, f.date); add(f.away, f.date); }
  for (const c of DOM_CUPS) for (const f of cupState(state, c)?.fixtures ?? []) { add(f.home, f.date); add(f.away, f.date); }
  const out: string[] = [];
  for (const [id, ds] of dates) {
    ds.sort();
    for (let i = 1; i < ds.length; i++) {
      if ((Date.parse(ds[i]) - Date.parse(ds[i - 1])) / 86400000 < 2) out.push(`${state.clubs[id].shortName} plays on ${ds[i - 1]} and ${ds[i]}`);
    }
  }
  return out;
}

/** Every league is a double round robin: each pair meets twice, once at each ground. */
export function leagueFixtureProblems(state: GameState): string[] {
  const out: string[] = [];
  const check = (name: string, clubIds: number[], fixtures: { home: number; away: number }[]) => {
    const n = clubIds.length;
    if (fixtures.length !== n * (n - 1)) out.push(`${name}: ${fixtures.length} fixtures, expected ${n * (n - 1)}`);
    const seen = new Set<string>();
    for (const f of fixtures) {
      const k = `${f.home}-${f.away}`;
      if (seen.has(k)) out.push(`${name}: ${k} twice`);
      seen.add(k);
      if (f.home === f.away) out.push(`${name}: a club plays itself`);
    }
  };
  check('main league', state.leagueClubIds, state.fixtures);
  for (const lg of state.leagues) check(lg.id, lg.clubIds, lg.fixtures);
  return out;
}

/** Every fixture is played exactly once by the end of the season, and every cup has one winner. */
export function seasonCompleteProblems(state: GameState): string[] {
  const out: string[] = [];
  if (state.fixtures.some((f) => !f.played)) out.push('main league: unplayed fixtures');
  for (const lg of state.leagues) if (lg.fixtures.some((f) => !f.played)) out.push(`${lg.id}: unplayed fixtures`);
  for (const c of DOM_CUPS) {
    const cup = cupState(state, c);
    if (!cup) continue;
    if (cup.fixtures.some((f) => !f.played)) out.push(`${c}: unplayed fixtures`);
    if (!cup.winner) out.push(`${c}: no winner`);
    if (cup.winner && cup.winner === cup.runnerUp) out.push(`${c}: winner and runner-up are the same club`);
  }
  for (const c of EURO_COMPS) {
    const e = euroState(state, c);
    if (!e) continue;
    if (e.fixtures.some((f) => !f.played)) out.push(`${c}: unplayed fixtures`);
    if (!e.winner) out.push(`${c}: no winner`);
  }
  return out;
}

/** Each AI club has exactly one manager, no manager has two clubs, your club has none. */
export function managerProblems(state: GameState): string[] {
  if (!state.managers) return [];
  const out: string[] = [];
  const byClub = new Map<number, number[]>();
  for (const m of Object.values(state.managers)) {
    if (m.clubId == null) continue;
    if (m.retired) out.push(`${m.name} is retired but manages a club`);
    byClub.set(m.clubId, [...(byClub.get(m.clubId) ?? []), m.id]);
    if (state.clubs[m.clubId]?.managerId !== m.id) out.push(`${m.name} thinks he manages ${state.clubs[m.clubId]?.shortName}, the club disagrees`);
    if (m.spells.filter((s) => s.to === null).length !== 1) out.push(`${m.name} has ${m.spells.filter((s) => s.to === null).length} open spells`);
  }
  for (const [cid, ids] of byClub) if (ids.length > 1) out.push(`${state.clubs[cid].shortName} has ${ids.length} managers`);
  for (const c of Object.values(state.clubs)) {
    if (c.minnow || c.league === 'WLD') continue;
    if (c.id === state.userClubId) { if (c.managerId != null) out.push('your club has an AI manager'); continue; }
    if ((state.heldVacancies ?? []).includes(c.id)) continue;
    if (c.managerId == null) out.push(`${c.shortName} has no manager`);
  }
  return out;
}

/** AI squads within the limits (25 seniors, 32 in all) and at least the minimum. */
export function squadProblems(state: GameState, minTotal = 16): string[] {
  const out: string[] = [];
  for (const [cid, sq] of squadsByClub(state)) {
    const c = state.clubs[cid];
    if (!c || c.minnow || cid === state.userClubId) continue;
    const seniors = sq.filter((p) => p.age >= SQUAD.seniorAge).length;
    if (seniors > SQUAD.maxSenior) out.push(`${c.shortName}: ${seniors} seniors`);
    if (sq.length > SQUAD.maxTotal) out.push(`${c.shortName}: ${sq.length} players`);
    if (sq.length < minTotal) out.push(`${c.shortName}: only ${sq.length} players`);
  }
  return out;
}

/** Money and contracts make sense: no negative budgets, wages set, loans pointing both ways. */
export function moneyProblems(state: GameState): string[] {
  const out: string[] = [];
  for (const c of Object.values(state.clubs)) {
    if (c.minnow) continue;
    if (!(c.budget >= 0)) out.push(`${c.shortName}: budget ${c.budget}`);
    if (c.wageBudget != null && !(c.wageBudget > 0)) out.push(`${c.shortName}: wage budget ${c.wageBudget}`);
  }
  for (const p of Object.values(state.players)) {
    if (p.clubId && (p.wage == null || !(p.wage >= 0) || Number.isNaN(p.wage))) out.push(`${p.name}: wage ${p.wage}`);
    if (p.loanFrom && !p.loan) out.push(`${p.name}: on loan without loan details`);
    if (p.loanFrom && p.loanFrom === p.clubId) out.push(`${p.name}: on loan at his own club`);
  }
  const l = state.finance.ledger;
  if (l) for (const [k, v] of Object.entries(l)) if (!Number.isFinite(v)) out.push(`ledger ${k} is ${v}`);
  return out;
}

/** Europe: top-division clubs, plus (when there are not enough) second-division clubs standing in
 *  for the smaller nations, never from an excluded league's pool (EURO_FILL), never a cup minnow. */
export function europeEntrantProblems(state: GameState): string[] {
  const out: string[] = [];
  for (const c of EURO_COMPS) {
    const e = euroState(state, c);
    if (!e) continue;
    const ids = new Set<number>();
    for (const f of e.fixtures) { ids.add(f.home); ids.add(f.away); }
    for (const id of ids) {
      const club = state.clubs[id];
      if (!club || club.minnow) { out.push(`${c}: club ${id} is not a real club`); continue; }
      if (TOP_LEAGUES.includes(club.league)) continue;
      const parent = LEAGUE_INFO[club.league]?.parent;
      if (!parent || EURO_FILL.excludeLeagues.includes(parent)) out.push(`${c}: ${club.shortName} (${club.league}) should not be in Europe`);
    }
  }
  return out;
}

/** Everything that must hold at any point of a season. */
export function allProblems(state: GameState): string[] {
  return [...calendarClashes(state), ...leagueFixtureProblems(state), ...managerProblems(state), ...moneyProblems(state), ...europeEntrantProblems(state)];
}
