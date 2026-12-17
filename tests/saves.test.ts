// Old saves keep working: real saves from earlier versions load, migrate and play on.
import { describe, expect, it } from 'vitest';
import { SAVE_VERSION, migrateGame } from '../src/engine/career';
import { allProblems } from '../src/engine/checks';
import { simUntilSync } from '../src/engine/sim';
import { compactSave, keepLine, retirePlayer } from '../src/engine/compact';
import { SAVE_COMPACT } from '../src/engine/config';
import { allTimeTotals } from '../src/engine/history';
import type { CareerRow } from '../src/engine/types';
import { data, freshGame, hash, oldSave } from './helpers';

describe('old saves', () => {
  for (const file of ['save-v9.json.gz', 'save-v10.json.gz', 'save-v11.json.gz']) {
    it(`${file} migrates to v${SAVE_VERSION} and plays a week`, () => {
      const { raw, game } = oldSave(file);
      expect(raw.version).toBeLessThan(SAVE_VERSION);
      expect(game.version).toBe(SAVE_VERSION);
      expect(game.finance.ledger).toBeDefined();
      expect(Object.keys(game.managers ?? {}).length).toBeGreaterThan(100);
      expect(allProblems(game)).toEqual([]);
      const out = simUntilSync(game, { target: 'week', stopBeforeBig: false });
      expect(out.errors).toBeNull();
      expect(out.steps.length).toBeGreaterThan(0);
      expect(allProblems(game)).toEqual([]);
    });
  }

  it('save-v11 (mid-season) gets stadium capacities and real form, and books the sponsor from next summer', () => {
    const { game } = oldSave('save-v11.json.gz');
    const club = game.clubs[game.userClubId];
    expect(club.stadiumSeats).toBeGreaterThan(10_000);
    expect(Object.keys(game.realForm ?? {}).length).toBeGreaterThan(100);
    expect(game.sponsor ?? null).toBeNull();
    const out = simUntilSync(game, { target: 'week', stopBeforeBig: false });
    expect(out.errors).toBeNull();
    expect(Number.isFinite(game.finance.ledger!.sponsor ?? 0)).toBe(true);
  });

  it('a current save survives a JSON round trip and a second migration unchanged', () => {
    const g = freshGame('SSC Napoli');
    simUntilSync(g, { target: 'week', stopBeforeBig: false });
    const back = migrateGame(JSON.parse(JSON.stringify(g)), data());
    expect(hash(back)).toBe(hash(g));
  });

  it('long careers: retired players keep their records, compacted to the same totals', () => {
    const g = freshGame('Arsenal');
    const [p, q, ...others] = Object.values(g.players).filter((x) => x.clubId === g.userClubId);
    const row = (season: number, club: number, a: number, goals: number): CareerRow => ({
      s: season, c: club, lg: 'GB1', ov: 80, a, g: goals, as: 3, r: 7, cs: 0, m: a * 80, ca: 4, cg: 1, cas: 0, cr: 7, ccs: 0, x: { fac: [2, 1, 0, 7, 0] },
    });
    // twenty team-mates with a few seasons each fill the club's top 10 and the all-time top 15
    for (const o of others.slice(0, 20)) o.career = [row(2026, g.userClubId, 40, 3)];
    p.career = [row(2026, g.userClubId, 30, 12), row(2027, g.userClubId, 34, 15), row(2028, 281, 30, 9)];
    q.career = [{ ...row(2026, g.userClubId, 3, 0), as: 0, cg: 0, x: {} }];   // in none of the lists: not kept
    const before = allTimeTotals(g).find((x) => x.pid === p.id)!;
    const beforeClub = allTimeTotals(g, g.userClubId).find((x) => x.pid === p.id)!;
    const line = keepLine(g);
    retirePlayer(g, p, line);
    retirePlayer(g, q, line);
    expect(g.players[p.id]).toBeUndefined();
    expect(g.retired?.[p.id]?.name).toBe(p.name);
    expect(g.retired?.[q.id]).toBeUndefined();
    expect(allTimeTotals(g).find((x) => x.pid === p.id)).toEqual(before);
    // after a few seasons only totals are left: the records look the same
    g.season += SAVE_COMPACT.retiredFullSeasons;
    compactSave(g);
    expect(g.retired![p.id].career).toBeUndefined();
    expect(g.retired![p.id].clubs.sort()).toEqual([g.userClubId, 281].sort());
    expect(allTimeTotals(g).find((x) => x.pid === p.id)).toEqual(before);
    expect(allTimeTotals(g, g.userClubId).find((x) => x.pid === p.id)).toEqual(beforeClub);
    // and it survives a save and a second compaction
    const back = migrateGame(JSON.parse(JSON.stringify(g)), data());
    compactSave(back);
    expect(allTimeTotals(back).find((x) => x.pid === p.id)).toEqual(before);
  });

  it('long careers: old seasons keep their summary line; old transfers of players who left the game go', () => {
    const g = freshGame('Arsenal');
    const pid = Object.values(g.players)[0].id;
    g.history = [2026, 2035].map((season) => ({
      season, clubId: g.userClubId, table: [{ clubId: 1, p: 38, w: 1, d: 1, l: 1, gf: 1, ga: 1, gd: 0, pts: 4, form: [] }], userPos: 3, expectedPos: 4,
      verdict: 'ok', verdictTone: 'good' as const, awards: [], champion: 1, relegated: [2], promoted: [3], record: { w: 20, d: 9, l: 9 },
    }));
    g.transferLog = [
      { season: 2026, window: 'summer', pid: 99_999_999, name: 'Gone', from: 1, to: 2, fee: 1, type: 'transfer', user: false },
      { season: 2026, window: 'summer', pid: 99_999_998, name: 'Yours', from: 1, to: g.userClubId, fee: 1, type: 'transfer', user: true },
      { season: 2026, window: 'summer', pid, name: 'Still here', from: 1, to: 2, fee: 1, type: 'transfer', user: false },
      { season: 2035, window: 'summer', pid: 99_999_997, name: 'Recent', from: 1, to: 2, fee: 1, type: 'transfer', user: false },
    ];
    g.season = 2036;
    compactSave(g);
    expect(g.history[0].table).toEqual([]);
    expect(g.history[0].compact).toBe(true);
    expect(g.history[0].userPos).toBe(3);
    expect(g.history[0].record).toEqual({ w: 20, d: 9, l: 9 });
    expect(g.history[1].table.length).toBe(1);
    expect(g.transferLog.map((t) => t.name)).toEqual(['Yours', 'Still here', 'Recent']);
  });
});
