// Real recent form (prompt 11). Squad ratings explain only part of how good a club really is:
// some clubs have out- or under-performed their ratings for seasons (a good coach, a settled
// side, a club in turmoil). The pipeline's league_form.json holds every club's real points per game
// in the last three seasons; here each top-division club's recent points per game is compared with
// what its reputation (squad rating) predicts in its league, and part of the gap becomes "form
// points" (in Overall points, clamped). They are blended into club strength for the first seasons
// of a new game and fade out, so the world drifts away from real life as a career goes on.
// AI clubs only (the user's club is whatever the user makes of it). Pure TypeScript.
import { FORM } from './config';
import type { GameState, LeagueFormData, StaticData } from './types';

/** Form points for every top-division club with real data, from league_form.json. */
export function computeRealForm(data: StaticData, clubs: GameState['clubs']): Record<number, number> {
  const out: Record<number, number> = {};
  const form = data.leagueForm;
  if (!form) return out;
  for (const [lg, bySeason] of Object.entries(form.leagues) as [string, LeagueFormData][]) {
    const ids = Object.values(clubs).filter((c) => c.league === lg && !c.minnow).map((c) => c.id);
    // recent points per game: the last FORM.seasonWeights.length seasons, newest first
    const seasons = Object.keys(bySeason).map(Number).sort((a, b) => b - a).slice(0, FORM.seasonWeights.length);
    const recent = new Map<number, number>();
    for (const id of ids) {
      let s = 0, w = 0;
      seasons.forEach((season, i) => {
        const row = bySeason[String(season)]?.find((r) => r.clubId === id);
        if (row && row.played > 0) { s += FORM.seasonWeights[i] * row.ppg; w += FORM.seasonWeights[i]; }
      });
      if (w > 0) recent.set(id, s / w);
    }
    if (recent.size < FORM.minClubs) continue;
    // least squares: recent ppg = a + b * reputation, within the league
    const xs = [...recent.keys()].map((id) => clubs[id].reputation);
    const ys = [...recent.values()];
    const mx = xs.reduce((a, b) => a + b, 0) / xs.length;
    const my = ys.reduce((a, b) => a + b, 0) / ys.length;
    let sxy = 0, sxx = 0;
    xs.forEach((x, i) => { sxy += (x - mx) * (ys[i] - my); sxx += (x - mx) ** 2; });
    const b = sxx > 0 ? sxy / sxx : 0;
    if (b <= 0.01) continue;
    for (const [id, ppg] of recent) {
      const resid = ppg - (my + b * (clubs[id].reputation - mx));   // points per game above the rating
      const pts = FORM.weight * (resid / b);                         // ... as Overall points, partly
      out[id] = Math.round(Math.max(-FORM.maxPoints, Math.min(FORM.maxPoints, pts)) * 10) / 10;
    }
  }
  return out;
}

/** How much of the real form still counts this season (1 in the first season, fading to 0). */
export function formDecay(state: GameState): number {
  const i = Math.max(0, (state.seasonNo ?? 1) - 1);
  return FORM.decay[i] ?? 0;
}

/** A club's real-form points this season (Overall points; 0 once it has faded or with no data). */
export function realFormPoints(state: GameState, clubId: number): number {
  const pts = state.realForm?.[clubId];
  if (!pts) return 0;
  return pts * formDecay(state);
}

/** Reputation with this season's real form blended in: what the strength of a club looks like
 *  (season expectations). The stored reputation (budgets, wages) is untouched. */
export function strengthRating(state: GameState, clubId: number): number {
  return state.clubs[clubId].reputation + realFormPoints(state, clubId);
}
