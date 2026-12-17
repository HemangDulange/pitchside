// 38-round double round-robin with balanced home/away and weekend dates.
import { SEASON } from './config';
import { mulberry32 } from './rng';
import type { Fixture } from './types';

const pad = (n: number) => String(n).padStart(2, '0');
const iso = (d: Date) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;

/**
 * Match dates for a season starting in `year` (2026 = 2026/27).
 * Saturdays from the first Saturday on or after 14 August; three international
 * break weekends skipped; the final round moves to Sunday.
 * 2026/27: 15 Aug 2026 ... 23 May 2027.
 */
export function seasonDates(year: number, rounds = SEASON.rounds): string[] {
  const d = new Date(Date.UTC(year, 7, 14));
  while (d.getUTCDay() !== 6) d.setUTCDate(d.getUTCDate() + 1);
  const dates: string[] = [];
  let week = 0;
  while (dates.length < rounds) {
    if (!SEASON.internationalBreakWeeks.includes(week) && !SEASON.cupWeekends.includes(week)) {
      const x = new Date(d.getTime() + week * 7 * 86400000);
      dates.push(iso(x));
    }
    week++;
  }
  const last = new Date(dates[dates.length - 1] + 'T00:00:00Z');
  last.setUTCDate(last.getUTCDate() + 1);
  dates[dates.length - 1] = iso(last);
  return dates;
}

/** Circle-method round robin; venues assigned to avoid long home/away runs; second half mirrored. */
export function generateFixtures(clubIds: number[], year: number, seed: number): Fixture[] {
  const rng = mulberry32(seed);
  const teams = rng.shuffle([...clubIds]);
  if (teams.length % 2 === 1) teams.push(-1);
  const n = teams.length;
  const half = n - 1;
  const homeCount = new Map<number, number>();
  const lastVenue = new Map<number, number[]>(); // 1 home, 0 away
  const firstHalf: [number, number][][] = [];

  const arr = [...teams];
  for (let r = 0; r < half; r++) {
    const pairs: [number, number][] = [];
    for (let i = 0; i < n / 2; i++) {
      const a = arr[i];
      const b = arr[n - 1 - i];
      if (a === -1 || b === -1) continue;
      const va = lastVenue.get(a) ?? [];
      const vb = lastVenue.get(b) ?? [];
      const runA = va.length >= 2 && va[va.length - 1] === va[va.length - 2] ? va[va.length - 1] : -1;
      const runB = vb.length >= 2 && vb[vb.length - 1] === vb[vb.length - 2] ? vb[vb.length - 1] : -1;
      let aHome: boolean;
      if (runA === 1 || runB === 0) aHome = false;
      else if (runA === 0 || runB === 1) aHome = true;
      else if ((va[va.length - 1] ?? -1) !== (vb[vb.length - 1] ?? -1)) aHome = va[va.length - 1] === 0;
      else {
        const ha = homeCount.get(a) ?? 0;
        const hb = homeCount.get(b) ?? 0;
        aHome = ha === hb ? rng.chance(0.5) : ha < hb;
      }
      const [h, w] = aHome ? [a, b] : [b, a];
      homeCount.set(h, (homeCount.get(h) ?? 0) + 1);
      lastVenue.set(h, [...(lastVenue.get(h) ?? []), 1]);
      lastVenue.set(w, [...(lastVenue.get(w) ?? []), 0]);
      pairs.push([h, w]);
    }
    firstHalf.push(pairs);
    // rotate all but the first
    arr.splice(1, 0, arr.pop()!);
  }

  const dates = seasonDates(year, half * 2);
  const fixtures: Fixture[] = [];
  const add = (round: number, h: number, a: number) => fixtures.push({
    id: `${year}-${round}-${h}-${a}`, round, date: dates[round], home: h, away: a,
    played: false, hg: 0, ag: 0, goals: [],
  });
  firstHalf.forEach((pairs, r) => pairs.forEach(([h, a]) => add(r, h, a)));
  firstHalf.forEach((pairs, r) => pairs.forEach(([h, a]) => add(r + half, a, h)));
  return fixtures;
}
