// Season predictions: progress while the worker runs, then title / top-4 / relegation odds.
import { Link } from 'react-router-dom';
import { LEAGUE_INFO } from '../engine/leagues';
import type { GameState, LeagueId, PredictionRow } from '../engine/types';
import { usePredictionJob } from '../store/predictions';
import { ClubLink } from './Links';

const pct = (x: number) => (x >= 0.995 ? '>99%' : x > 0 && x < 0.005 ? '<1%' : `${Math.round(x * 100)}%`);

function Progress() {
  const job = usePredictionJob();
  if (job.error) return <div className="alert bad">Predictions failed: {job.error}</div>;
  if (!job.running) return null;
  return (
    <div>
      <div className="muted small">Simulating the season {job.total} times… {job.done}/{job.total}</div>
      <div className="pred-bar"><span style={{ width: `${(100 * job.done) / Math.max(1, job.total)}%` }} /></div>
    </div>
  );
}

/** The hub card: your club's odds, the title race and the Champions League favourites. */
export function PredictionsCard({ game }: { game: GameState }) {
  usePredictionJob();
  const pr = game.predictions?.season === game.season ? game.predictions : null;
  const lg = (game.clubs[game.userClubId]?.league ?? 'GB1') as LeagueId;
  const rows = pr?.leagues[lg] ?? [];
  const mine = rows.find((r) => r.clubId === game.userClubId);
  return (
    <section className="panel">
      <div className="panel-head">
        <h3>Predictions</h3>
        {pr && <Link className="small" to={`/leagues/${lg}?tab=predictions`}>All odds →</Link>}
      </div>
      <Progress />
      {pr && (
        <>
          {mine && (
            <div className="small" style={{ marginBottom: 8 }}>
              <b>{game.clubs[game.userClubId].shortName}</b>: title <b className="pct">{pct(mine.title)}</b> · top 4 <b className="pct">{pct(mine.top4)}</b> ·
              {' '}relegation <b className="pct">{pct(mine.rel)}</b> · average finish {mine.avgPos.toFixed(1)}
            </div>
          )}
          <div className="group-label">{LEAGUE_INFO[lg].name} title</div>
          <div className="leaders">
            {[...rows].sort((a, b) => b.title - a.title).slice(0, 5).map((r) => (
              <div key={r.clubId} className={`leader small ${r.clubId === game.userClubId ? 'me' : ''}`}>
                <span className="grow"><ClubLink game={game} id={r.clubId} badge size={16} /></span><span className="strong pct">{pct(r.title)}</span>
              </div>
            ))}
          </div>
          {pr.cl.length > 0 && (
            <>
              <div className="group-label">Champions League winner</div>
              <div className="leaders">
                {pr.cl.slice(0, 5).map((r) => (
                  <div key={r.clubId} className={`leader small ${r.clubId === game.userClubId ? 'me' : ''}`}>
                    <span className="grow"><ClubLink game={game} id={r.clubId} badge size={16} /></span><span className="strong pct">{pct(r.win)}</span>
                  </div>
                ))}
              </div>
            </>
          )}
          <p className="muted tiny">
            {pr.runs} simulated seasons {pr.fromRound === 0 ? 'before a ball was kicked' : `from round ${pr.fromRound + 1}`} ({(pr.ms / 1000).toFixed(1)} s). A quick score model fitted to the match engine.
          </p>
        </>
      )}
    </section>
  );
}

/** Full odds for one league (Leagues page). */
export function PredictionsTable({ game, league, relLabel }: { game: GameState; league: LeagueId; relLabel: string }) {
  usePredictionJob();
  const pr = game.predictions?.season === game.season ? game.predictions : null;
  const rows: PredictionRow[] = pr?.leagues[league] ?? [];
  return (
    <div>
      <Progress />
      {pr && (
        <table className="data-table">
          <thead><tr><th className="left">#</th><th className="left">Club</th><th>Average finish</th><th>Title</th><th>Top 4</th><th>{relLabel}</th></tr></thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={r.clubId} className={r.clubId === game.userClubId ? 'me' : ''}>
                <td className="left muted">{i + 1}</td>
                <td className="left"><ClubLink game={game} id={r.clubId} badge size={16} /></td>
                <td>{r.avgPos.toFixed(1)}</td><td className="pct">{pct(r.title)}</td><td className="pct">{pct(r.top4)}</td><td className="pct">{pct(r.rel)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {pr && <p className="muted tiny">{pr.runs} simulated seasons {pr.fromRound === 0 ? 'made in pre-season' : `made at round ${pr.fromRound + 1}`}, in {(pr.ms / 1000).toFixed(1)} s.</p>}
    </div>
  );
}

export function ClOdds({ game }: { game: GameState }) {
  const pr = game.predictions?.season === game.season ? game.predictions : null;
  if (!pr || pr.cl.length === 0) return null;
  return (
    <table className="data-table">
      <thead><tr><th className="left">Club</th><th>Reach the final</th><th>Win it</th></tr></thead>
      <tbody>
        {pr.cl.slice(0, 16).map((r) => (
          <tr key={r.clubId} className={r.clubId === game.userClubId ? 'me' : ''}>
            <td className="left"><ClubLink game={game} id={r.clubId} badge size={16} /></td><td className="pct">{pct(r.final)}</td><td className="pct">{pct(r.win)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
