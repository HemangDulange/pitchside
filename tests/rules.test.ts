// A new game must satisfy every rule before a ball is kicked.
import { describe, expect, it } from 'vitest';
import { allProblems, squadProblems } from '../src/engine/checks';
import { SUPER_CUPS, cupState } from '../src/engine/cups';
import { freshGame } from './helpers';

describe('a new career', () => {
  for (const club of ['Arsenal', 'Real Madrid', 'Bayern Munich', 'SSC Napoli']) {
    it(`starts clean at ${club}`, () => {
      const g = freshGame(club);
      expect(allProblems(g)).toEqual([]);
      expect(g.clubs[g.userClubId].managerId).toBeUndefined();
      expect(g.finance.ledger).toBeDefined();
      expect(g.version).toBe(12);
    });
  }

  it('has the pre-season super cups and the UEFA Super Cup ready, with two different clubs each', () => {
    const g = freshGame('Arsenal');
    for (const c of SUPER_CUPS) {
      if (c === 'cwc') { expect(cupState(g, c)).toBeFalsy(); continue; }
      const cup = cupState(g, c);
      expect(cup, c).toBeTruthy();
      const first = cup!.fixtures.filter((f) => f.slot === 0);
      expect(first.length, c).toBeGreaterThan(0);
      for (const f of first) expect(f.home, c).not.toBe(f.away);
    }
  });

  it('gives every AI club a squad of at least 16 (the 25-senior limit is applied when the window closes)', () => {
    const g = freshGame('Arsenal');
    expect(squadProblems(g).filter((p) => p.includes('only'))).toEqual([]);
  });
});
