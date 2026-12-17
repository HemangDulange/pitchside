// Small shared UI pieces: form pills, tooltips, league table, 38-0 tracker banner.
import { leagueRoundOf } from '../engine/leagues';
import type { ReactNode } from 'react';
import { ClubLink } from './Links';
import { seasonGames, tracker } from '../engine/season';
import type { GameState, TableRow } from '../engine/types';
import { fitnessClass, matchRatingClass } from '../ui/format';
import { Badge } from './Media';

export function FormPills({ form }: { form: ('W' | 'D' | 'L')[] }) {
  return (
    <span className="form-pills">
      {form.length === 0 && <span className="muted small">–</span>}
      {form.map((r, i) => <span key={i} className={`pill ${r}`}>{r}</span>)}
    </span>
  );
}

export function RatingForm({ ratings }: { ratings: number[] }) {
  return (
    <span className="rating-form">
      {ratings.length === 0 && <span className="muted small">–</span>}
      {ratings.map((r, i) => <span key={i} className={`mr ${matchRatingClass(r)}`}>{r.toFixed(1)}</span>)}
    </span>
  );
}

export function FitnessBar({ value }: { value: number }) {
  return (
    <span className="fitness" title={`Fitness ${Math.round(value)}`}>
      <span className={`fitness-fill ${fitnessClass(value)}`} style={{ width: `${Math.max(0, Math.min(100, value))}%` }} />
      <span className="fitness-num">{Math.round(value)}</span>
    </span>
  );
}

export function Tip({ text, children }: { text: string; children?: ReactNode }) {
  return (
    <span className="tip" tabIndex={0}>
      {children ?? <span className="tip-icon">i</span>}
      <span className="tip-text" role="tooltip">{text}</span>
    </span>
  );
}

export function LeagueTable({
  rows, game, compact = false, relegation, ucl = 4, uel = 1, uecl = 1, relSpots = 3, playoffSpot = false, mark,
}: {
  rows: TableRow[];
  game: GameState;
  compact?: boolean;
  relegation?: boolean;
  ucl?: number;              // Champions League places (green edge)
  uel?: number;              // Europa League places after those (orange edge)
  uecl?: number;             // Conference League places after those (teal edge)
  relSpots?: number;         // relegation places (red edge) when `relegation` is on
  playoffSpot?: boolean;     // the place above them is a relegation play-off (orange edge)
  mark?: Set<number>;        // clubs to tag with a star (e.g. this season's Champions League clubs)
}) {
  return (
    <table className={`table league ${compact ? 'compact' : ''}`}>
      <thead>
        <tr>
          <th>#</th><th className="left">Club</th><th>P</th><th>W</th><th>D</th><th>L</th>
          {!compact && <><th>GF</th><th>GA</th></>}
          <th>GD</th><th>Pts</th>{!compact && <th>Form</th>}
        </tr>
      </thead>
      <tbody>
        {rows.map((r, i) => {
          const c = game.clubs[r.clubId];
          const zone = i < ucl ? 'zone-ucl' : i < ucl + uel ? 'zone-uel' : i < ucl + uel + uecl ? 'zone-uecl'
            : relegation && i >= rows.length - relSpots ? (playoffSpot && i === rows.length - relSpots ? 'zone-uel' : 'zone-rel') : '';
          return (
            <tr key={r.clubId} className={`${r.clubId === game.userClubId ? 'me' : ''} ${zone}`}>
              <td>{i + 1}</td>
              <td className="left">
                <span className="club-cell">
                  <Badge src={c.badge} name={c.shortName} clubId={c.id} size={18} />
                  <ClubLink game={game} id={c.id} />
                  {mark?.has(c.id) && <span className="ucl-star tiny" title="In this season's Champions League">★</span>}
                </span>
              </td>
              <td>{r.p}</td><td>{r.w}</td><td>{r.d}</td><td>{r.l}</td>
              {!compact && <><td>{r.gf}</td><td>{r.ga}</td></>}
              <td>{r.gd > 0 ? `+${r.gd}` : r.gd}</td>
              <td className="strong">{r.pts}</td>
              {!compact && <td><FormPills form={r.form} /></td>}
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

export function TrackerBanner({ game }: { game: GameState }) {
  const t = tracker(game);
  const challenge = game.mode === 'single';
  const n = seasonGames(game);
  const seq: string[] = [];
  for (const f of game.fixtures) {
    if (!f.played || (f.home !== game.userClubId && f.away !== game.userClubId)) continue;
    const gf = f.home === game.userClubId ? f.hg : f.ag;
    const ga = f.home === game.userClubId ? f.ag : f.hg;
    seq[leagueRoundOf(game.leagueClubIds.length, f.round) - 1] = gf > ga ? 'w' : gf === ga ? 'd' : 'l';
  }
  let status: string;
  let tone: string;
  if (t.played === 0) {
    status = challenge ? `${n} wins from ${n}. Every point dropped ends the dream.` : 'A clean slate. No games played yet.';
    tone = 'neutral';
  } else if (t.perfectAlive) {
    status = t.played === n ? `PERFECT SEASON! ${n}-0!` : `Still perfect: W${t.w}. ${n - t.played} to go.`;
    tone = 'perfect';
  } else if (t.invincibleAlive) {
    status = `Perfect season gone, but still unbeaten: ${t.unbeaten} games.`;
    tone = 'good';
  } else {
    status = t.unbeaten > 0 ? `Unbeaten in ${t.unbeaten}.` : 'Beaten last time out.';
    tone = 'neutral';
  }
  return (
    <div className={`tracker ${tone} ${challenge ? 'challenge' : ''}`}>
      <div className="tracker-title">{challenge ? `${n}-0 Challenge` : `${n}-0 Tracker`}</div>
      <div className="tracker-record">
        <span className="w">{t.w}</span>-<span className="d">{t.d}</span>-<span className="l">{t.l}</span>
      </div>
      <div className="tracker-status">{status}</div>
      <div className="tracker-bar">
        {Array.from({ length: n }, (_, i) => <span key={i} className={`tb ${seq[i] ?? ''}`} title={`Round ${i + 1}`} />)}
      </div>
      {!t.perfectAlive && t.perfectEnded && (
        <div className="small">
          Perfect run ended at W{t.perfectEnded.game - 1}: {t.perfectEnded.result === 'D' ? 'drew' : 'lost'} {t.perfectEnded.gf}-{t.perfectEnded.ga} with {game.clubs[t.perfectEnded.opp]?.shortName} in game {t.perfectEnded.game}.
        </div>
      )}
      <div className="muted small">
        Now: win run {t.winRun} · unbeaten {t.unbeaten}
        {!t.perfectAlive && <> · Best this season: {t.bestWinRun} wins in a row, {t.bestUnbeaten} unbeaten</>}
      </div>
    </div>
  );
}
