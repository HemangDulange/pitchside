// The slow group (npx vitest run --project season, a few minutes): a whole season and a summer.
import { beforeAll, describe, expect, it } from 'vitest';
import { rolloverSeason } from '../../src/engine/career';
import { allProblems, europeEntrantProblems, managerProblems, seasonCompleteProblems, squadProblems } from '../../src/engine/checks';
import { TOP_LEAGUES, leagueFixtures } from '../../src/engine/leagues';
import { simUntilSync } from '../../src/engine/sim';
import type { GameState } from '../../src/engine/types';
import { freshGame } from '../helpers';

describe('a full season and the summer', () => {
  let g: GameState;
  let endOfSeason: string[] = [];
  let goals = 0, games = 0;
  beforeAll(() => {
    g = freshGame('SSC Napoli', 17);
    for (let i = 0; i < 80 && g.phase !== 'seasonEnd' && g.phase !== 'sacked'; i++) {
      const out = simUntilSync(g, { target: 'season', stopBeforeBig: false });
      if (out.errors) throw new Error(out.errors.join(' '));
    }
    endOfSeason = seasonCompleteProblems(g);
    for (const lg of TOP_LEAGUES) for (const f of leagueFixtures(g, lg)) { goals += f.hg + f.ag; games++; }
    rolloverSeason(g);
  });

  it('plays every fixture once and crowns one winner in every cup', () => {
    expect(endOfSeason).toEqual([]);
  });

  it('scores a believable number of goals (2.5 to 2.95 a game across the seven leagues)', () => {
    expect(goals / games).toBeGreaterThan(2.5);
    expect(goals / games).toBeLessThan(2.95);
  });

  it('keeps every rule after the summer: calendar, fixtures, managers, money, Europe', () => {
    expect(allProblems(g)).toEqual([]);
    expect(managerProblems(g)).toEqual([]);
    expect(europeEntrantProblems(g)).toEqual([]);
  });

  it('brings every AI squad inside the limits', () => {
    expect(squadProblems(g)).toEqual([]);
  });

  it('ends last season\'s loans and closes its books', () => {
    for (const p of Object.values(g.players)) {
      for (const sp of p.loanSpells ?? []) if (sp.season < g.season) expect(sp.ovrEnd, p.name).not.toBeNull();
    }
    expect(g.financeHistory?.some((f) => f.season === g.season - 1)).toBe(true);
    expect(g.heldVacancies ?? []).toEqual([]);
  });
});
