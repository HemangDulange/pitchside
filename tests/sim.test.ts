// "Sim to…" plays exactly what Quick sim plays; the first weeks of a season keep every rule.
import { describe, expect, it } from 'vitest';
import { allProblems, squadProblems } from '../src/engine/checks';
import { SQUAD } from '../src/engine/config';
import { SUPER_CUPS, cupState } from '../src/engine/cups';
import { playUserMatchInstant } from '../src/engine/game';
import { simUntilSync } from '../src/engine/sim';
import { freshGame, hash } from './helpers';

describe('Sim to…', () => {
  it('gives the same state as the same number of Quick sims (as the web worker does)', () => {
    const g = freshGame('SSC Napoli', 11);
    const a = structuredClone(g);
    const out = simUntilSync(a, { target: 'week', stopBeforeBig: false });
    expect(out.errors).toBeNull();
    expect(out.steps.length).toBeGreaterThan(0);
    const b = structuredClone(g);
    for (let i = 0; i < out.steps.length; i++) playUserMatchInstant(b);
    expect(hash(a)).toBe(hash(b));
  });

  it('is deterministic: the same seed twice gives the same month', () => {
    const a = freshGame('Arsenal', 5);
    const b = freshGame('Arsenal', 5);
    simUntilSync(a, { target: 'month', stopBeforeBig: false });
    simUntilSync(b, { target: 'month', stopBeforeBig: false });
    expect(hash(a)).toBe(hash(b));
  });
});

describe('the first month of a season', () => {
  const g = freshGame('Real Madrid', 3);
  simUntilSync(g, { target: 'month', stopBeforeBig: false });

  it('keeps every rule', () => {
    expect(allProblems(g)).toEqual([]);
  });

  it('plays every pre-season super cup (they sit before the first league weekend)', () => {
    for (const c of SUPER_CUPS) {
      const cup = cupState(g, c);
      if (!cup || c === 'sce' || c === 'sci' || c === 'cwc') continue;   // January / June
      expect(cup.winner, c).toBeTruthy();
    }
  });

  it('closes the summer window with every AI squad inside the limits, and registers yours', () => {
    expect(g.currentRound).toBeGreaterThan(0);
    expect(squadProblems(g)).toEqual([]);
    const mine = Object.values(g.players).filter((p) => p.clubId === g.userClubId);
    const registered = mine.filter((p) => p.age >= SQUAD.seniorAge && !p.unregistered);
    expect(registered.length).toBeLessThanOrEqual(SQUAD.maxSenior);
  });

  it('pays wages and running costs every week', () => {
    const l = g.finance.ledger!;
    expect(l.wages).toBeGreaterThan(0);
    expect(l.running).toBeGreaterThan(0);
    expect(l.tv).toBeGreaterThan(0);
    expect(l.commercial).toBeGreaterThan(0);
  });
});
