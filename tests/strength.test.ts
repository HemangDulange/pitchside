// Prompt 11: real recent form in club strength, and AI squads filling their position gaps.
import { describe, expect, it } from 'vitest';
import { AI_NEEDS, FORM, MATCH_RUN_IN } from '../src/engine/config';
import { formDecay, realFormPoints, strengthRating } from '../src/engine/form';
import { groupCounts, posGroup6, squadGaps } from '../src/engine/needs';
import { computeTable, runInDrive, squadOf } from '../src/engine/season';
import { closeWindowIfOpen } from '../src/engine/transfers';
import { clubId, freshGame } from './helpers';

describe('real recent form', () => {
  const g = freshGame('Arsenal');

  it('is computed for the top divisions and stays within its clamp', () => {
    const vals = Object.values(g.realForm ?? {});
    expect(vals.length).toBeGreaterThan(120);
    for (const v of vals) expect(Math.abs(v)).toBeLessThanOrEqual(FORM.maxPoints);
  });

  it('lifts clubs that beat their ratings and drops the ones that did not', () => {
    // 2023/24-2025/26: Fulham and Aston Villa did better than their squads, Tottenham worse
    expect(g.realForm![clubId('Fulham')]).toBeGreaterThan(0);
    expect(g.realForm![clubId('Aston Villa')]).toBeGreaterThan(0);
    expect(g.realForm![clubId('Tottenham Hotspur')]).toBeLessThan(0);
  });

  it('fades over the first seasons', () => {
    const h = freshGame('Arsenal');
    const id = clubId('Fulham');
    const first = realFormPoints(h, id);
    h.seasonNo = 2;
    expect(realFormPoints(h, id)).toBeCloseTo(first * FORM.decay[1], 5);
    h.seasonNo = FORM.decay.length + 1;
    expect(formDecay(h)).toBe(0);
    expect(strengthRating(h, id)).toBe(h.clubs[id].reputation);
  });
});

describe('AI squad needs', () => {
  it('maps every sub-position to one of six groups', () => {
    expect(posGroup6('Goalkeeper')).toBe('GK');
    expect(posGroup6('Left-Back')).toBe('FB');
    expect(posGroup6('Defensive Midfield')).toBe('CM');
    expect(posGroup6('Right Winger')).toBe('W');
    expect(posGroup6('Second Striker')).toBe('ST');
  });

  it('a club that loses its keepers signs one in the window, first', () => {
    const g = freshGame('Arsenal');
    const victim = clubId('Brentford');
    const keepers = squadOf(g, victim).filter((p) => posGroup6(p.sub) === 'GK');
    expect(keepers.length).toBeGreaterThanOrEqual(2);
    for (const p of keepers) p.clubId = 0;   // gone (retired, released)
    const gaps = squadGaps(squadOf(g, victim), g.clubs[victim].reputation);
    expect(gaps[0].group).toBe('GK');
    expect(gaps[0].priority).toBe(true);
    closeWindowIfOpen(g);   // the summer window closes: the AI market runs
    expect(groupCounts(squadOf(g, victim), true).GK).toBeGreaterThanOrEqual(1);
  });

  it('after the summer window no AI club in the top divisions is short of keepers or strikers', () => {
    const g = freshGame('Arsenal');
    closeWindowIfOpen(g);
    const short: string[] = [];
    for (const c of Object.values(g.clubs)) {
      if (c.minnow || c.id === g.userClubId || !['GB1', 'ES1', 'IT1', 'L1', 'FR1', 'NL1', 'PO1'].includes(c.league)) continue;
      const n = groupCounts(squadOf(g, c.id), true);
      if (n.GK < AI_NEEDS.minimums.GK || n.ST < AI_NEEDS.minimums.ST) short.push(c.shortName);
    }
    expect(short).toEqual([]);
  });
});

describe('the run-in', () => {
  it('lifts clubs fighting relegation and drops the ones with nothing to play for, late in the season only', () => {
    const g = freshGame('Arsenal');
    const rounds = Math.max(...g.fixtures.map((f) => f.round)) + 1;
    let n = 1;
    const play = (upTo: number) => {
      for (const f of g.fixtures) {
        if (f.round >= upTo || f.played) continue;
        f.played = true; f.hg = (n * 7) % 4; f.ag = (n * 3) % 3; n++;
      }
    };
    play(rounds - MATCH_RUN_IN.lastRounds - 2);
    const any = g.leagueClubIds.find((id) => id !== g.userClubId)!;
    expect(runInDrive(g, any)).toBe(0);                  // too early
    play(rounds - 4);
    const table = computeTable(g.fixtures, g.leagueClubIds);
    const safety = table[g.leagueClubIds.length - 4].pts;
    const europe = table[MATCH_RUN_IN.europePlaces - 1].pts;
    for (const row of table) {
      if (row.clubId === g.userClubId) { expect(runInDrive(g, row.clubId)).toBe(0); continue; }
      const d = runInDrive(g, row.clubId);
      if (row.pts <= safety + MATCH_RUN_IN.dangerPoints && safety - row.pts <= MATCH_RUN_IN.hopeGap) expect(d).toBe(MATCH_RUN_IN.fight);
      else if (row.pts > safety + MATCH_RUN_IN.safeBy && row.pts < europe - MATCH_RUN_IN.chaseGap) expect(d).toBe(-MATCH_RUN_IN.coast);
      else expect(d).toBe(0);
      expect(runInDrive(g, row.clubId, 'fac')).toBe(0);  // league games only
    }
  });
});
