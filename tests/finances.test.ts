// Club finances: the books add up and the board's verdict moves the budget the right way.
import { describe, expect, it } from 'vitest';
import { FINANCE } from '../src/engine/config';
import { closeBooks, matchdayIncome, revenueBase, seasonBooks, weeklyFinances } from '../src/engine/finances';
import { freshGame } from './helpers';

describe('finances', () => {
  it('books a week of wages, running costs, commercial income and the equal TV share', () => {
    const g = freshGame('Arsenal');
    weeklyFinances(g);
    const l = g.finance.ledger!;
    const base = revenueBase(g, g.userClubId);
    const s = FINANCE.streams.GB1;
    expect(l.commercial).toBeCloseTo((base * s.commercial) / 38, 0);
    expect(l.tv).toBeCloseTo((base * s.tv * (1 - FINANCE.tvMeritShare)) / 38, 0);
    expect(l.running).toBeCloseTo((base * FINANCE.runningShare) / 38, 0);
    expect(l.wages).toBeGreaterThan(0);
  });

  it('pays a European home night more than a league game, and a neutral final half', () => {
    const g = freshGame('Arsenal');
    const league = matchdayIncome(g, 'league', true, false);
    const europe = matchdayIncome(g, 'ucl', true, false);
    const final = matchdayIncome(g, 'fac', false, true);
    const away = matchdayIncome(g, 'league', false, false);
    expect(europe).toBeCloseTo(league * FINANCE.europeGate, 0);
    expect(final).toBeCloseTo(league * FINANCE.cupGate * FINANCE.neutralGate, 0);
    expect(away).toBe(0);
  });

  it('a club on budget is close to what the board expects; one far over it loses transfer budget', () => {
    const run = (wageFactor: number) => {
      const g = freshGame('SSC Napoli');
      for (let w = 0; w < 38; w++) {
        weeklyFinances(g);
        g.finance.ledger!.wages += (wageFactor - 1) * (g.finance.ledger!.wages / (w + 1));
        g.currentRound = w + 1;
      }
      for (let h = 0; h < 19; h++) matchdayIncome(g, 'league', true, false);
      return closeBooks(g, g.expectedPos, 0);
    };
    const fair = run(1);
    const over = run(1.4);
    expect(over.budgetEffect).toBeLessThan(fair.budgetEffect);
    expect(over.budgetEffect).toBeLessThan(0);
    const cap = FINANCE.maxEffectShare * revenueBase(freshGame('SSC Napoli'), freshGame('SSC Napoli').userClubId);
    expect(Math.abs(over.budgetEffect)).toBeLessThanOrEqual(cap + 100_000);
  });

  it('every number in the books is finite', () => {
    const g = freshGame('Ajax Amsterdam');
    for (let w = 0; w < 5; w++) weeklyFinances(g);
    const b = seasonBooks(g);
    for (const v of [b.income, b.costs, b.operating, b.expected, b.projectedOperating, b.result]) expect(Number.isFinite(v)).toBe(true);
  });
});
