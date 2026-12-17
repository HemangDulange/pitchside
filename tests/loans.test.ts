// Loans: offers for everyone who can go, loan in and out, and a loanee never faces his parent club.
import { describe, expect, it } from 'vitest';
import { TRANSFERS } from '../src/engine/config';
import { loanIn, loanInProblem, loanOffers, loanOut } from '../src/engine/loans';
import { aiTeamInput } from '../src/engine/season';
import { freshGame } from './helpers';

describe('loans', () => {
  for (const club of ['SSC Napoli', 'Burnley', 'Ajax Amsterdam']) {
    it(`every young player at ${club} gets at least one loan offer`, () => {
      const g = freshGame(club);
      const young = Object.values(g.players).filter((p) => p.clubId === g.userClubId && p.age <= TRANSFERS.loanMaxAge && !p.loanFrom);
      expect(young.length).toBeGreaterThan(0);
      for (const p of young) expect(loanOffers(g, p.id).length, `${p.name} (${p.ovr})`).toBeGreaterThan(0);
    });
  }

  it('loans out to the chosen club with its promised role and wage share', () => {
    const g = freshGame('SSC Napoli');
    const p = Object.values(g.players).filter((x) => x.clubId === g.userClubId && x.age <= TRANSFERS.loanMaxAge).sort((a, b) => a.ovr - b.ovr)[0];
    const offer = loanOffers(g, p.id)[0];
    loanOut(g, p.id, offer.clubId);
    expect(g.players[p.id].clubId).toBe(offer.clubId);
    expect(g.players[p.id].loanFrom).toBe(g.userClubId);
    expect(g.players[p.id].loan?.role).toBe(offer.role);
    expect(g.players[p.id].loan?.wageShare).toBe(offer.wageShare);
    expect(g.players[p.id].loanSpells?.length).toBe(1);
  });

  it('borrows a youngster outside his club\'s best XI, who then cannot face that club', () => {
    const g = freshGame('Burnley');
    const p = Object.values(g.players).filter((x) => x.clubId && x.clubId !== g.userClubId && !g.clubs[x.clubId].minnow && !loanInProblem(g, x))
      .sort((a, b) => (a.wage ?? 0) - (b.wage ?? 0))[0];
    expect(p).toBeTruthy();
    const parent = p.clubId;
    expect(loanIn(g, p.id)).toMatch(/joins on loan/);
    expect(g.players[p.id].clubId).toBe(g.userClubId);
    expect(g.players[p.id].loanFrom).toBe(parent);
    // and the other way round: an AI club picking its team against his parent leaves him out
    const g2 = freshGame('Burnley');
    const q = Object.values(g2.players).filter((x) => x.clubId === g2.userClubId && x.age <= TRANSFERS.loanMaxAge).sort((a, b) => b.ovr - a.ovr)[0];
    const to = loanOffers(g2, q.id)[0].clubId;
    loanOut(g2, q.id, to);
    const vsParent = aiTeamInput(g2, to, g2.userClubId, true);
    expect([...vsParent.xi, ...vsParent.bench].some((x) => x?.id === q.id)).toBe(false);
  });
});
