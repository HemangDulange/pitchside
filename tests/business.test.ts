// Finances, step 2 (prompt 11): stadium upgrades, the sponsor deal and the mid-season board meeting.
import { describe, expect, it } from 'vitest';
import { answerBoardMeeting, chooseSponsor, maybeBoardMeeting, sponsorBonus, stadiumInfo, startStadiumWork, stadiumWeek } from '../src/engine/business';
import { FINANCE, SEASON } from '../src/engine/config';
import { closeBooks, matchdayIncome, seasonBooks, weeklyFinances } from '../src/engine/finances';
import { freshGame } from './helpers';

describe('stadium', () => {
  it('costs the transfer budget, takes its weeks, then raises home gates (not neutral ones)', () => {
    const g = freshGame('Arsenal');
    const before = matchdayIncome(g, 'league', true, false);
    const info = stadiumInfo(g);
    expect(info.level).toBe(0);
    const budget = g.clubs[g.userClubId].budget;
    expect(startStadiumWork(g)).toBeNull();
    expect(g.clubs[g.userClubId].budget).toBe(budget - info.next!.cost);
    expect(startStadiumWork(g)).toMatch(/already under way/);
    // nothing changes while it is being built
    expect(matchdayIncome(g, 'league', true, false)).toBeCloseTo(before, 0);
    for (let w = 0; w < FINANCE.stadium.levels[0].weeks; w++) stadiumWeek(g);
    expect(stadiumInfo(g).level).toBe(1);
    expect(matchdayIncome(g, 'league', true, false)).toBeCloseTo(before * (1 + FINANCE.stadium.levels[0].matchday), 0);
    // a neutral final is still half a gate of the old ground
    expect(matchdayIncome(g, 'fac', false, true)).toBeCloseTo(before * FINANCE.cupGate * FINANCE.neutralGate, 0);
  });

  it('is refused when the transfer budget cannot pay for it', () => {
    const g = freshGame('Burnley');
    g.clubs[g.userClubId].budget = 0;
    expect(startStadiumWork(g)).toMatch(/costs/);
    expect(stadiumInfo(g).build).toBeNull();
  });

  it('extra gate money beats the board\'s expectation (they do not count on it)', () => {
    const books = (upgrade: boolean) => {
      const g = freshGame('Arsenal');
      if (upgrade) { g.stadiums = { [g.userClubId]: { level: 2, build: null } }; }
      for (let h = 0; h < 19; h++) matchdayIncome(g, 'league', true, false);
      const b = seasonBooks(g);
      return b.operating - b.expected;
    };
    expect(books(true)).toBeGreaterThan(books(false));
  });
});

describe('sponsor', () => {
  it('two offers each summer; the safe deal is signed if nobody chooses', () => {
    const g = freshGame('Arsenal');
    expect(g.sponsorOffers?.map((o) => o.kind)).toEqual(['safe', 'bonus']);
    weeklyFinances(g);
    expect(g.sponsor?.kind).toBe('safe');
    expect(g.finance.ledger!.sponsor).toBeCloseTo(g.sponsor!.perSeason / SEASON.rounds, 0);
  });

  it('the bonus deal pays its bonus only at or above the target', () => {
    const g = freshGame('Arsenal');
    expect(chooseSponsor(g, 'bonus')).toBeNull();
    const target = g.sponsor!.target;
    expect(sponsorBonus(g, target)).toBe(g.sponsor!.bonus);
    expect(g.sponsor!.paidBonus).toBe(true);
    expect(sponsorBonus(g, target + 1)).toBe(0);
    expect(g.sponsor!.paidBonus).toBe(false);
  });

  it('the bonus is booked at the end of the season', () => {
    const g = freshGame('Arsenal');
    chooseSponsor(g, 'bonus');
    for (let w = 0; w < SEASON.rounds; w++) { weeklyFinances(g); g.currentRound = w + 1; }
    const before = g.finance.ledger!.sponsor ?? 0;
    const f = closeBooks(g, 1, 0);
    expect((f.ledger.sponsor ?? 0) - before).toBeCloseTo(g.sponsor!.bonus, 0);
  });
});

describe('board meeting', () => {
  const halfway = Math.floor(SEASON.rounds * FINANCE.board.atSeasonShare);

  it('is called halfway through the season, once', () => {
    const g = freshGame('Arsenal');
    g.currentRound = halfway - 1;
    maybeBoardMeeting(g, { projected: 1, expected: 0, pos: 3 });
    expect(g.boardMeeting ?? null).toBeNull();
    g.currentRound = halfway;
    maybeBoardMeeting(g, { projected: 1, expected: 0, pos: 3 });
    expect(g.boardMeeting?.status).toBe('pending');
    expect(g.alerts?.some((a) => a.kind === 'board' && a.stop && !a.resolved)).toBe(true);
    const first = g.boardMeeting;
    maybeBoardMeeting(g, { projected: -5, expected: 0, pos: 9 });
    expect(g.boardMeeting).toBe(first);
  });

  it('grants the boost when the finances are on course, and raises the target', () => {
    const g = freshGame('Arsenal');
    g.currentRound = halfway;
    g.expectedPos = 4;
    maybeBoardMeeting(g, { projected: 30e6, expected: 20e6, pos: 3 });
    const budget = g.clubs[g.userClubId].budget;
    const boost = g.boardMeeting!.boost;
    expect(answerBoardMeeting(g, true)).toMatch(/agreed/);
    expect(g.clubs[g.userClubId].budget).toBe(budget + boost);
    expect(g.expectedPos).toBe(3);
    expect(g.boardMeeting!.status).toBe('done');
    expect(g.alerts?.some((a) => a.kind === 'board' && !a.resolved)).toBe(false);
  });

  it('turns it down when the finances are off course (and nothing changes)', () => {
    const g = freshGame('Arsenal');
    g.currentRound = halfway;
    g.expectedPos = 4;
    maybeBoardMeeting(g, { projected: 10e6, expected: 20e6, pos: 3 });
    const budget = g.clubs[g.userClubId].budget;
    expect(answerBoardMeeting(g, true)).toMatch(/turned down/);
    expect(g.clubs[g.userClubId].budget).toBe(budget);
    expect(g.expectedPos).toBe(4);
  });

  it('is not held in single-season mode', () => {
    const g = freshGame('Arsenal', 7, 'single');
    g.currentRound = halfway;
    maybeBoardMeeting(g, { projected: 1, expected: 0, pos: 3 });
    expect(g.boardMeeting ?? null).toBeNull();
  });
});
