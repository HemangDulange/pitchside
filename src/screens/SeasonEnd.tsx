import { CompTag } from '../components/CompTag';
import { compLabel } from '../engine/comps';
import { useState } from 'react';
import { ClubLink, PlayerLink } from '../components/Links';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { LeagueTable } from '../components/Bits';
import { Layout } from '../components/Layout';
import { Badge, PlayerPhoto } from '../components/Media';
import { ShareCard } from '../components/ShareCard';
import { leagueName } from '../engine/leagues';
import { PotyList, TotsCard } from './Records';
import { ordinal } from '../engine/season';
import { useGame, useStore } from '../store/gameStore';
import { seasonLabel } from '../ui/format';

export function SeasonEnd() {
  const game = useGame();
  const navigate = useNavigate();
  const rollover = useStore((s) => s.rollover);
  const acceptJob = useStore((s) => s.acceptJob);
  const declineJob = useStore((s) => s.declineJob);
  const save = useStore((s) => s.save);
  const quit = useStore((s) => s.quit);
  const [busy, setBusy] = useState(false);
  if (!game) return <Navigate to="/" replace />;
  const summary = game.history[game.history.length - 1];
  if (!summary || (game.phase !== 'seasonEnd' && game.phase !== 'sacked' && game.phase !== 'gameOver')) return <Navigate to="/hub" replace />;
  const club = game.clubs[summary.clubId ?? game.userClubId];
  const champ = game.clubs[summary.champion];
  const games = (summary.table.length - 1) * 2;
  const perfect = summary.record.w === games;
  const lg = summary.league ?? 'GB1';
  const awardsNow = (game.awardsHistory ?? []).find((a) => a.season === summary.season);
  const invincible = summary.record.l === 0;

  return (
    <Layout>
      <div className="page">
        <div className="season-end-head">
          <h2>Season {seasonLabel(summary.season)}: final whistle</h2>
          <div className="muted">Champions: <Badge src={champ.badge} name={champ.shortName} clubId={champ.id} size={18} /> {champ.name}</div>
        </div>
        <div className="season-end-grid">
          <div>
            <section className={`panel verdict ${summary.verdictTone}`}>
              <div className="verdict-top">
                <Badge src={club.badge} name={club.shortName} clubId={club.id} size={64} />
                <div>
                  <div className="verdict-pos">{ordinal(summary.userPos)}</div>
                  <div className="muted">{summary.table.find((r) => r.clubId === (summary.clubId ?? game.userClubId))?.pts ?? 0} points · board target {ordinal(summary.expectedPos)}</div>
                </div>
                <div className="verdict-record">
                  <span className="w">{summary.record.w}</span>-<span className="d">{summary.record.d}</span>-<span className="l">{summary.record.l}</span>
                </div>
              </div>
              <h3>Board verdict</h3>
              <p>{summary.verdict}</p>
              {summary.financeNote && <p className="small"><Link to="/finances" className="name-link">{summary.financeNote}</Link></p>}
              {(summary.clStage || summary.clWinner) && (
                <p className="small">
                  <span className="ucl-tag">★ UCL</span>
                  {summary.clStage ? <>Champions League: <b>{summary.clStage}</b>. </> : null}
                  {summary.clWinner ? <>Winners: {game.clubs[summary.clWinner]?.shortName}.</> : null}
                </p>
              )}
              {(summary.cups ?? []).filter((c) => c.stage || c.winner === game.userClubId).map((c) => (
                <p key={c.comp} className={`small ${c.winner === game.userClubId ? 'good-text strong' : ''}`}>
                  <CompTag comp={c.comp} />
                  {c.winner === game.userClubId ? <>🏆 {compLabel(c.comp)} winners!</> : <>{compLabel(c.comp)}: <b>{c.stage}</b>. {c.winner ? <>Winners: {game.clubs[c.winner]?.shortName}.</> : null}</>}
                </p>
              ))}
              {game.mode === 'single' && (
                <p className={perfect ? 'good-text strong' : 'muted'}>
                  {perfect ? `${games}-0. The perfect season. Immortal.` : invincible ? `Unbeaten, but ${summary.record.d} draw${summary.record.d === 1 ? '' : 's'} cost you perfection.` : `The ${games}-0 dream ended. Final record ${summary.record.w}-${summary.record.d}-${summary.record.l}.`}
                </p>
              )}
              {summary.runs && (
                <p className="small">
                  {!perfect && <>Perfect start: <b>{summary.runs.perfectTo}</b> win{summary.runs.perfectTo === 1 ? '' : 's'} · </>}
                  Longest winning run: <b>{summary.runs.bestWinRun}</b> · Longest unbeaten run: <b>{summary.runs.bestUnbeaten}</b>
                </p>
              )}
            </section>

            <section className="panel">
              <h3>Awards</h3>
              <div className="awards">
                {summary.awards.map((a) => {
                  const p = game.players[a.pid];
                  const c = p ? game.clubs[p.clubId] : null;
                  return (
                    <div key={a.title} className="award">
                      <div className="award-title">{a.title}</div>
                      <PlayerPhoto src={p?.img} name={p?.name ?? '?'} size={56} />
                      <div className="strong">{p ? <PlayerLink game={game} pid={p.id} /> : 'Retired player'}</div>
                      <div className="muted small">{c && <Badge src={c.badge} name={c.shortName} clubId={c.id} size={14} />} {c?.shortName}</div>
                      <div className="award-value">{a.value}</div>
                    </div>
                  );
                })}
              </div>
            </section>

            {awardsNow && (
              <section className="panel">
                <h3>European Player of the Year</h3>
                <PotyList game={game} aw={awardsNow} />
                {(awardsNow.tots[lg] ?? []).length === 11 && (
                  <>
                    <h3 className="mt">{leagueName(lg)} Team of the Season</h3>
                    <TotsCard game={game} xi={awardsNow.tots[lg]} />
                  </>
                )}
                <p className="muted tiny">Every league's Team of the Season: <Link to="/records">Records → Awards</Link>.</p>
              </section>
            )}

            {(game.leagueHistory ?? []).some((h) => h.season === summary.season && h.league !== lg) && (
              <section className="panel">
                <h3>Around Europe</h3>
                <div className="leaders">
                  {game.leagueHistory.filter((h) => h.season === summary.season && h.league !== lg).map((h) => {
                    const c = game.clubs[h.champion];
                    return (
                      <div key={h.league} className="leader">
                        <span className="muted small around-name">{leagueName(h.league)}</span>
                        {c && <Badge src={c.badge} name={c.shortName} clubId={c.id} size={16} />}
                        <span className="strong">{c && <ClubLink game={game} id={c.id} />}</span>
                        <span className="muted small grow">{h.championPts} pts</span>
                        {h.topScorer && <span className="small">⚽ {h.topScorer.name} {h.topScorer.goals}</span>}
                      </div>
                    );
                  })}
                </div>
              </section>
            )}

            {game.phase === 'seasonEnd' && game.mode === 'career' && game.jobOffers.length > 0 && (
              <section className="panel approach">
                <h3>An approach</h3>
                {game.jobOffers.map((id) => {
                  const c = game.clubs[id];
                  return (
                    <div key={id} className="offer">
                      <Badge src={c.badge} name={c.shortName} clubId={c.id} size={36} />
                      <div className="grow">
                        <div className="strong">{c.name} want you as their manager</div>
                        <div className="muted small">{leagueName(c.league)} · reputation {c.reputation.toFixed(1)} (your club {club.reputation.toFixed(1)}) · their manager has just gone</div>
                      </div>
                      <button className="btn primary small" disabled={busy} onClick={async () => { setBusy(true); await acceptJob(id); navigate('/rollover'); }}>Take the job</button>
                      <button className="btn ghost small" disabled={busy} onClick={() => void declineJob()}>Stay at {club.shortName}</button>
                    </div>
                  );
                })}
              </section>
            )}

            {(awardsNow?.managers?.length ?? 0) > 0 && (
              <section className="panel">
                <h3>Managers of the Season</h3>
                <div className="leaders">
                  {awardsNow!.managers!.map((a) => {
                    const m = a.managerId === -1 ? null : game.managers?.[a.managerId];
                    return (
                      <div key={a.league} className="leader">
                        <span className="muted small around-name">{leagueName(a.league)}</span>
                        <span className="strong">{a.managerId === -1 ? 'You' : m ? <Link to={`/manager/${m.id}`} className="name-link">{m.name}</Link> : 'Unknown'}</span>
                        <span className="muted small grow"><ClubLink game={game} id={a.clubId} /> · {a.note}</span>
                      </div>
                    );
                  })}
                </div>
              </section>
            )}

            <section className="panel">
              <div className="row gap wrap">
                {game.phase === 'sacked' && (
                  <button className="btn primary big" onClick={() => navigate('/sacked')}>You've been sacked: see job offers →</button>
                )}
                {game.phase === 'seasonEnd' && game.mode === 'career' && (
                  <button className="btn primary big" disabled={busy} onClick={async () => {
                    setBusy(true);
                    await rollover();
                    navigate('/rollover');
                  }}>
                    {busy ? 'Processing summer…' : `Continue to ${seasonLabel(game.season + 1)} →`}
                  </button>
                )}
                {(game.mode === 'single' || game.phase === 'gameOver') && (
                  <button className="btn primary big" onClick={async () => { await save(); quit(); navigate('/new'); }}>
                    {game.mode === 'single' ? `New ${games}-0 challenge` : 'Start a new game'}
                  </button>
                )}
                <button className="btn ghost" onClick={async () => { await save(); quit(); navigate('/'); }}>Main menu</button>
              </div>
            </section>

            {game.history.length > 1 && (
              <section className="panel">
                <h3>Career history</h3>
                <table className="table">
                  <thead><tr><th>Season</th><th className="left">Club</th><th>Pos</th><th>Target</th><th>W-D-L</th><th className="left">Champions</th></tr></thead>
                  <tbody>
                    {game.history.map((h) => (
                      <tr key={h.season}>
                        <td>{seasonLabel(h.season)}</td><td className="left">{game.clubs[h.clubId ?? game.userClubId]?.shortName}</td><td className="strong">{ordinal(h.userPos)}</td><td>{ordinal(h.expectedPos)}</td>
                        <td>{h.record.w}-{h.record.d}-{h.record.l}</td><td className="left">{game.clubs[h.champion]?.shortName}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </section>
            )}
          </div>
          <div>
            <section className="panel">
              <h3>Share card</h3>
              <ShareCard game={game} summary={summary} />
            </section>
            <section className="panel">
              <h3>Final table</h3>
              <LeagueTable rows={summary.table} game={game} relegation={game.relegation} />
            </section>
          </div>
        </div>
      </div>
    </Layout>
  );
}
