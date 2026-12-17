// The season calendar: 38 league weekends (SEASON.rounds) plus the cup competitions' midweek (or
// free-weekend) slots between them. Every slot is anchored to a league round (`afterRound`) and a
// day offset, so all competitions share one clock. Fitness recovery is spread over the days between
// games (CALENDAR in config.ts): a Thursday club has less time before the weekend than a Tuesday club.
import { CALENDAR, FITNESS, SEASON } from './config';
import {
  activeEuro, compOf, dueEuroSlots, euroCfg, euroSlotsAfterRound, euroState, knockoutOptions, playEuroSlot, slotLabel,
  userEuroFixture,
} from './europe';
import {
  cupCfg, cupKnockoutOptions, cupSlotLabel, cupSlotsAfterRound, cupState, dueCupSlots, isDomCup, playCupSlot, userCupFixture,
} from './cups';
import type { MatchOptions } from './match';
import { seasonDates } from './fixtures';
import { betweenRounds } from './season';
import type { CupComp, CupFixture, EuroComp, GameState, MatchResult } from './types';

export interface SlotRef {
  comp: CupComp;
  slot: number;
  date: string;
}

const isEuro = (c: CupComp): c is EuroComp => c === 'ucl' || c === 'uel' || c === 'uecl';

/** Cup slots due before the next league round (already-played league round = currentRound - 1), in date order. */
export function dueSlots(state: GameState): SlotRef[] {
  return [...dueEuroSlots(state), ...dueCupSlots(state)].sort((a, b) => a.date.localeCompare(b.date));
}

/** Unplayed cup slots between league round `round` and the next one, in date order. */
export function slotsAfterRound(state: GameState, round: number): SlotRef[] {
  return [...euroSlotsAfterRound(state, round), ...cupSlotsAfterRound(state, round)].sort((a, b) => a.date.localeCompare(b.date));
}

export function slotFixtures(state: GameState, ref: { comp: CupComp; slot: number }): CupFixture[] {
  if (isEuro(ref.comp)) return euroState(state, ref.comp)?.fixtures.filter((f) => f.slot === ref.slot) ?? [];
  return cupState(state, ref.comp)?.fixtures.filter((f) => f.slot === ref.slot) ?? [];
}

export function userSlotFixture(state: GameState, ref: { comp: CupComp; slot: number }): CupFixture | undefined {
  if (isEuro(ref.comp)) return userEuroFixture(state, ref.comp, ref.slot);
  return userCupFixture(state, ref.comp, ref.slot);
}

export function slotName(ref: { comp: CupComp; slot: number }): string {
  if (isEuro(ref.comp)) return slotLabel(ref.slot, ref.comp);
  return cupSlotLabel(ref.comp, ref.slot);
}

export function compName(comp: CupComp | 'league', leagueName = 'Premier League'): string {
  if (comp === 'league') return leagueName;
  if (isEuro(comp)) return euroCfg(comp).name;
  if (isDomCup(comp)) return cupCfg(comp).name;
  return comp;
}

export function cupKnockout(state: GameState, comp: CupComp, f: CupFixture): MatchOptions['knockout'] {
  if (isEuro(comp)) return knockoutOptions(euroState(state, comp)!, f);
  return cupKnockoutOptions(cupState(state, comp)!, f);
}

/** Play a slot (every fixture except the user's, unless userAi). */
export function playSlot(
  state: GameState, ref: { comp: CupComp; slot: number },
  user?: { fixtureId: string; result: MatchResult }, userAi = false,
): { f: CupFixture; res: MatchResult }[] {
  if (isEuro(ref.comp)) return playEuroSlot(state, ref.comp, ref.slot, user, userAi);
  return playCupSlot(state, ref.comp, ref.slot, user, userAi);
}

/** Winner of a competition this season once its final is played. */
export function compWinner(state: GameState, comp: CupComp): number | null {
  if (isEuro(comp)) return euroState(state, comp)?.winner ?? null;
  return cupState(state, comp)?.winner ?? null;
}

export function anyEuro(state: GameState): boolean {
  return activeEuro(state).length > 0;
}

// ------------------------------------------------------------------ recovery clock
function addDays(iso: string, n: number): string {
  const d = new Date(iso + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 86400000);
}

export function roundDate(state: GameState, round: number): string {
  const dates = seasonDates(state.season);
  if (round < dates.length) return dates[Math.max(0, round)];
  return addDays(dates[dates.length - 1], 7 * (round - dates.length + 1));
}

/** Days between league round `round` and the next one (the "week" the recovery is spread over). */
function weekLength(state: GameState, round: number): number {
  return Math.max(1, daysBetween(roundDate(state, round), roundDate(state, round + 1)));
}

/**
 * Recover fitness from the clock's date up to `date`: a share of a week's recovery equal to the
 * share of the league week's days that pass. `tick` counts down injuries (once per league week).
 * Players whose club played on the clock's date and play again within CALENDAR.shortRestDays get
 * CALENDAR.shortRestBoost extra.
 */
export function recoverUntil(state: GameState, date: string, tick: boolean): void {
  const round = Math.max(0, state.currentRound - 1);
  const clock = state.clock ?? { date: roundDate(state, round), clubs: [] };
  const days = Math.max(0, daysBetween(clock.date, date));
  if (days === 0 && !tick) return;   // same day (two competitions on one evening)
  const frac = days / weekLength(state, round);
  betweenRounds(state, frac, tick);
  if (CALENDAR.shortRestBoost > 0 && days <= CALENDAR.shortRestDays && clock.clubs.length) {
    const clubs = new Set(clock.clubs);
    for (const id in state.players) {
      const p = state.players[id];
      if (clubs.has(p.clubId) && p.injuryWeeks <= 0) p.fitness = Math.min(100, p.fitness + FITNESS.weeklyRecovery * CALENDAR.shortRestBoost);
    }
  }
  state.clock = { date, clubs: [] };
}

/** After a league round: the clock stands on that weekend, every club in action. */
export function clockAfterRound(state: GameState, round: number, clubs: number[]): void {
  state.clock = { date: roundDate(state, round), clubs };
}

/** After a cup slot: the clock stands on its date, with the clubs that played. */
export function clockAfterSlot(state: GameState, ref: SlotRef, clubs: number[]): void {
  const prev = state.clock?.date === ref.date ? state.clock.clubs : [];
  state.clock = { date: ref.date, clubs: [...prev, ...clubs] };
}

export const SEASON_ROUNDS = SEASON.rounds;
export { compOf };
