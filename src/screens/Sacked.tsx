import { LEAGUE_INFO, leagueName, tableOf } from '../engine/leagues';
import { mainLeague } from '../engine/season';
import { useState } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { Kit } from '../components/Kit';
import { Layout } from '../components/Layout';
import { Badge, PlayerPhoto, Stars } from '../components/Media';
import { SUB_SHORT } from '../engine/positions';
import { ordinal, squadOf } from '../engine/season';
import { useGame, useStore } from '../store/gameStore';
import { money, ratingClass, seasonLabel, starsFor } from '../ui/format';

export function Sacked() {
  const game = useGame();
  const navigate = useNavigate();
  const acceptJob = useStore((s) => s.acceptJob);
  const endCareer = useStore((s) => s.endCareer);
  const quit = useStore((s) => s.quit);
  const [busy, setBusy] = useState(false);
  if (!game) return <Navigate to="/" replace />;
  if (game.phase !== 'sacked') return <Navigate to="/hub" replace />;
  const summary = game.history[game.history.length - 1];
  const old = game.clubs[game.userClubId];
  const lastTable = summary.table.map((r) => r.clubId);

  return (
    <Layout>
      <div className="page">
        <section className="panel verdict awful sacked-head">
          <div className="verdict-top">
            <Badge src={old.badge} name={old.shortName} clubId={old.id} size={64} />
            <div>
              <div className="verdict-pos">Sacked</div>
              <div className="muted">
                {old.shortName} finished {ordinal(summary.userPos)} in {seasonLabel(summary.season)} and went down. The board has relieved you of your duties.
              </div>
            </div>
          </div>
          <p>Your phone hasn't stopped ringing, though. {game.jobOffers.length} club{game.jobOffers.length === 1 ? '' : 's'} want to talk:</p>
        </section>

        <div className="job-grid">
          {game.jobOffers.map((id) => {
            const c = game.clubs[id];
            const pos = lastTable.indexOf(id);
            const parent = LEAGUE_INFO[c.league]?.parent;
            const inPool = !!parent;
            const t = inPool ? [] : tableOf(game, c.league).map((r) => r.clubId);
            const pos2 = inPool ? -1 : (c.league === mainLeague(game) ? pos : t.indexOf(id));
            const top = squadOf(game, id).sort((a, b) => b.ovr - a.ovr).slice(0, 5);
            return (
              <section key={id} className="panel job">
                <div className="preview-head">
                  <Badge src={c.badge} name={c.shortName} clubId={c.id} size={52} />
                  <div>
                    <h3>{c.name}</h3>
                    <div className="muted small">
                      {inPool ? `Promoted to the ${leagueName(parent)} for ${seasonLabel(game.season + 1)}` : `${leagueName(c.league)}, finished ${ordinal(pos2 + 1)}`}
                    </div>
                    <div className="preview-stats">
                      <span><Stars value={starsFor(c.reputation)} /> {c.reputation.toFixed(1)}</span>
                      <span>Budget <b>{money(c.budget)}</b></span>
                    </div>
                  </div>
                  <Kit clubId={c.id} shortName={c.shortName} size={44} />
                </div>
                <div className="group-label">Key players</div>
                {top.map((p) => (
                  <div key={p.id} className="mini-player">
                    <PlayerPhoto src={p.img} name={p.name} size={26} />
                    <span className="grow">{p.name}</span>
                    <span className="muted small">{SUB_SHORT[p.sub]} · {p.age}</span>
                    <span className={`ovr ${ratingClass(p.ovr)}`}>{p.ovr}</span>
                  </div>
                ))}
                <button className="btn primary full" disabled={busy} onClick={async () => {
                  setBusy(true);
                  await acceptJob(id);
                  navigate('/rollover');
                }}>
                  Take the {c.shortName} job
                </button>
              </section>
            );
          })}
        </div>

        <section className="panel">
          <div className="row gap wrap">
            <button className="btn ghost" disabled={busy} onClick={async () => {
              if (!confirm('End your career here? The save is kept as a finished career.')) return;
              await endCareer();
              quit();
              navigate('/');
            }}>End my career here</button>
            <span className="muted small">Your history ({game.history.length} season{game.history.length === 1 ? '' : 's'}) stays in this save.</span>
          </div>
        </section>
      </div>
    </Layout>
  );
}
