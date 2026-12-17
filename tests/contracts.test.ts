// Contract talks, the wage budget slider and releasing players.
import { describe, expect, it } from 'vitest';
import { CONTRACTS, WAGES } from '../src/engine/config';
import { offerTerms, openTalks, shiftWageBudget, talksRefusal, userWageBudget, wageBill, wageShiftLimit } from '../src/engine/contracts';
import { releaseCost, releasePlayer } from '../src/engine/squads';
import { freshGame } from './helpers';

describe('renewal talks', () => {
  it('lets the biggest clubs keep their stars (the "too good for you" rule spares them)', () => {
    const g = freshGame('Real Madrid');
    const stars = Object.values(g.players).filter((p) => p.clubId === g.userClubId).sort((a, b) => b.ovr - a.ovr).slice(0, 3);
    for (const p of stars) {
      const why = talksRefusal(g, { ...p, contractYears: 1 }, 'renewal');
      expect(why, p.name).toBeNull();
    }
  });

  it('a smaller club cannot keep a player far better than it', () => {
    const g = freshGame('Burnley');
    const star = Object.values(g.players).filter((p) => p.clubId && p.clubId !== g.userClubId).sort((a, b) => b.ovr - a.ovr)[0];
    const why = talksRefusal(g, { ...star, clubId: g.userClubId, contractYears: 1 }, 'renewal');
    expect(why).toMatch(/too good/);
  });

  it('counters a low offer, accepts his demand, and the new deal sets wage and years', () => {
    const g = freshGame('SSC Napoli');
    const p = Object.values(g.players).find((x) => x.clubId === g.userClubId && x.contractYears <= 1 && x.age < 31)!;
    const t = openTalks(g, p.id, 'renewal');
    expect(typeof t).not.toBe('string');
    if (typeof t === 'string') return;
    const ask = t.ask.wage;
    const r1 = offerTerms(g, p.id, { wage: ask * 0.85, years: t.ask.years, role: t.ask.role });
    expect(r1.status).toBe('open');
    expect(r1.ask.wage).toBeLessThanOrEqual(ask);
    const r2 = offerTerms(g, p.id, { wage: r1.ask.wage, years: t.ask.years, role: t.ask.role });
    expect(r2.status).toBe('agreed');
    expect(g.players[p.id].wage).toBe(Math.round(r1.ask.wage / WAGES.roundTo) * WAGES.roundTo);
    expect(g.players[p.id].contractYears).toBeGreaterThanOrEqual(t.ask.years);
  });

  it('ends the talks on an insulting offer, and on a smaller role than he expects', () => {
    const g = freshGame('SSC Napoli');
    const ps = Object.values(g.players).filter((x) => x.clubId === g.userClubId && x.contractYears <= 1 && x.age < 31);
    const a = openTalks(g, ps[0].id, 'renewal');
    if (typeof a !== 'string') expect(offerTerms(g, ps[0].id, { wage: a.ask.wage * (CONTRACTS.walkAwayShare - 0.1), years: a.ask.years, role: a.ask.role }).status).toBe('failed');
    const key = Object.values(g.players).filter((x) => x.clubId === g.userClubId).sort((x, y) => y.ovr - x.ovr)[0];
    key.contractYears = 1;
    const b = openTalks(g, key.id, 'renewal');
    if (typeof b !== 'string') {
      expect(b.ask.role).toBe('key');
      expect(offerTerms(g, key.id, { wage: b.ask.wage, years: b.ask.years, role: 'squad' }).status).toBe('failed');
    }
  });
});

describe('the wage budget slider', () => {
  it('costs EUR 52 of transfer budget per EUR 1 a week, both ways, within the limit', () => {
    const g = freshGame('Arsenal');
    const club = g.clubs[g.userClubId];
    const budget0 = club.budget;
    const wb0 = userWageBudget(g);
    expect(shiftWageBudget(g, 20_000)).toBeNull();
    expect(userWageBudget(g)).toBe(wb0 + 20_000);
    expect(club.budget).toBe(budget0 - 20_000 * WAGES.weeksPerSeason);
    expect(shiftWageBudget(g, 0)).toBeNull();
    expect(club.budget).toBe(budget0);
    shiftWageBudget(g, 10 * wageShiftLimit(g));
    expect(Math.abs(g.finance.wageShift ?? 0)).toBeLessThanOrEqual(wageShiftLimit(g));
  });
});

describe('releasing a player', () => {
  it('pays off half the wages left and takes him off the wage bill', () => {
    const g = freshGame('Arsenal');
    const p = Object.values(g.players).filter((x) => x.clubId === g.userClubId && x.contractYears >= 2).sort((a, b) => a.ovr - b.ovr)[0];
    const cost = releaseCost(p);
    expect(cost).toBeGreaterThan(0);
    const bill = wageBill(g, g.userClubId);
    const budget = g.clubs[g.userClubId].budget;
    releasePlayer(g, p.id);
    expect(g.players[p.id].clubId).toBe(0);
    expect(g.clubs[g.userClubId].budget).toBe(budget - cost);
    expect(wageBill(g, g.userClubId)).toBeLessThan(bill);
    expect(g.finance.severance).toBe(cost);
  });
});
