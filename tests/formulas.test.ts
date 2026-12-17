// Formula snapshots: change a number in config.ts and these show exactly which outputs moved.
// After a deliberate change, update the snapshots with: npx vitest run --project fast -u
import { describe, expect, it } from 'vitest';
import { wageBudgetFor, wageRate } from '../src/engine/contracts';
import { revenueBase, tvMerit } from '../src/engine/finances';
import { freshGame } from './helpers';

describe('formulas', () => {
  const g = freshGame('Arsenal');
  const clubs = ['Arsenal', 'Burnley', 'Real Madrid', 'SSC Napoli', 'Bayern Munich', 'Ajax Amsterdam', 'SL Benfica']
    .map((n) => Object.values(g.clubs).find((c) => !c.minnow && (c.name === n || c.name.includes(n)))!);

  it('weekly wages by OVR and age at a few clubs', () => {
    const grid: Record<string, number[]> = {};
    for (const c of clubs) grid[c.shortName] = [60, 70, 75, 80, 85, 90].map((ovr) => Math.round(wageRate(ovr, 26, c)));
    grid.ageAt80 = [18, 21, 23, 27, 31, 34].map((age) => Math.round(wageRate(80, age, clubs[0])));
    expect(grid).toMatchSnapshot();
  });

  it('wage budgets and revenue bases', () => {
    const out: Record<string, { wageBudget: number; revenue: number }> = {};
    for (const c of clubs) out[c.shortName] = { wageBudget: wageBudgetFor(c), revenue: Math.round(revenueBase(g, c.id)) };
    expect(out).toMatchSnapshot();
  });

  it('the TV merit payment by final position', () => {
    expect([1, 5, 10, 15, 20].map((pos) => Math.round(tvMerit(g, pos, 20)))).toMatchSnapshot();
  });
});
