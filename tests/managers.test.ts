// AI managers: one per club, the summer merry-go-round keeps it that way, nobody is poached on the
// day he is hired, and a foreign cup is worth reputation.
import { describe, expect, it } from 'vitest';
import { MANAGER } from '../src/engine/config';
import { managerProblems } from '../src/engine/checks';
import { fillVacancies, managerOf } from '../src/engine/managers';
import { mulberry32 } from '../src/engine/rng';
import { freshGame } from './helpers';

describe('AI managers', () => {
  it('a manager hired today is not poached the same day', () => {
    const g = freshGame('Arsenal');
    // sack eight managers at once: the vacancies fill, some by poaching
    const clubs = Object.values(g.clubs).filter((c) => !c.minnow && c.managerId != null && c.reputation > 80).slice(0, 8);
    for (const c of clubs) {
      const m = managerOf(g, c.id)!;
      m.clubId = null;
      const sp = m.spells.find((s) => s.to === null)!;
      sp.to = g.season; sp.toRound = 0; sp.how = 'sacked';
      c.managerId = undefined;
    }
    const before = new Map(Object.values(g.managers!).map((m) => [m.id, m.spells.length]));
    fillVacancies(g, clubs.map((c) => c.id), mulberry32(1));
    expect(managerProblems(g)).toEqual([]);
    let hired = 0;
    for (const m of Object.values(g.managers!)) {
      for (const sp of m.spells.slice(before.get(m.id) ?? 0)) {
        hired++;
        expect(sp.to, `${m.name} was hired and moved on the same day`).toBeNull();
      }
    }
    expect(hired).toBeGreaterThanOrEqual(clubs.length);
  });

  it('every cup without its own value is still worth the domestic cup reputation', () => {
    for (const c of ['cdr', 'cit', 'dfb', 'cdf', 'knvb', 'tdp']) expect(MANAGER.cupWin[c] ?? MANAGER.domesticCupWin, c).toBeGreaterThan(0);
  });
});
