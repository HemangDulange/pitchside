// A club's page: squad, finishing position season by season, trophies, top scorers in this save,
// biggest win and defeat.
import { resultCompName } from '../engine/comps';
import { Link, Navigate, useNavigate, useParams } from 'react-router-dom';
import { Layout } from '../components/Layout';
import { managerOf } from '../engine/managers';
import { ClubLink, PlayerLink } from '../components/Links';
import { Badge, PlayerPhoto } from '../components/Media';
import { allTimeTotals, clubSeasons, clubTrophies, liveRecords } from '../engine/history';
import { leagueName } from '../engine/leagues';
import { ordinal } from '../engine/season';
import type { GameState, PosGroup, ResultRef } from '../engine/types';
import { useGame, useStore } from '../store/gameStore';
import { money, ratingClass, seasonLabel, weekly } from '../ui/format';

const GROUPS: PosGroup[] = ['Goalkeeper', 'Defender', 'Midfield', 'Attack'];

export function ResultLine({ game, r }: { game: GameState; r: ResultRef }) {
  return (
    <span className="small">
      <span className="muted">{seasonLabel(r.season)} · {resultCompName(r.comp, leagueName)}:</span>{' '}
      <ClubLink game={game} id={r.home} /> <b>{r.hg}-{r.ag}</b> <ClubLink game={game} id={r.away} />
    </span>
  );
}

export function ClubPage() {
  const game = useGame();
  const rev = useStore((s) => s.rev);
  const { id } = useParams();
  const navigate = useNavigate();
  void rev;
  if (!game) return <Navigate to="/" replace />;
  const club = game.clubs[Number(id)];
  if (!club) return <Navigate to="/hub" replace />;
  const squad = Object.values(game.players).filter((p) => p.clubId === club.id).sort((a, b) => b.ovr - a.ovr);
  const seasons = clubSeasons(game, club.id);
  const trophies = clubTrophies(game, club.id);
  const totals = allTimeTotals(game, club.id);
  const scorers = [...totals].filter((t) => t.goals > 0).sort((a, b) => b.goals - a.goals || b.assists - a.assists).slice(0, 10);
  const apps = [...totals].sort((a, b) => b.apps - a.apps).slice(0, 10);
  const rec = liveRecords(game).clubs[club.id];
  const top15 = squad.slice(0, 15);
  return (
    <Layout>
      <div className="page">
        <div className="page-head"><button className="btn ghost small" onClick={() => navigate(-1)}>← Back</button></div>
        <section className="panel">
          <div className="profile-head">
            <Badge src={club.badge} name={club.shortName} clubId={club.id} size={72} />
            <div className="grow">
              <h2>{club.name}{club.id === game.userClubId ? ' (your club)' : ''}</h2>
              <div className="muted">{leagueName(club.league)} · {club.stadium ?? ''} · reputation {club.reputation.toFixed(1)} · budget {money(club.budget)}{club.wageBudget ? ` · wages ${weekly(club.wageBudget)} a week` : ''}</div>
              <div className="small">Manager: {club.id === game.userClubId ? <b>you</b> : managerOf(game, club.id) ? <Link to={`/manager/${managerOf(game, club.id)!.id}`} className="name-link strong">{managerOf(game, club.id)!.name}</Link> : <span className="muted">vacant</span>}</div>
              <div className="small" style={{ marginTop: 6 }}>
                Squad {squad.length} · best XI average {top15.length ? (top15.slice(0, 11).reduce((s, p) => s + p.ovr, 0) / Math.min(11, top15.length)).toFixed(1) : '-'} ·
                {' '}{trophies.length} trophie{trophies.length === 1 ? '' : 's'} in this save
              </div>
            </div>
          </div>
        </section>

        <div className="europe-grid">
          <section className="panel">
            <h3>Squad</h3>
            {GROUPS.map((g) => (
              <div key={g}>
                <div className="group-label">{g === 'Attack' ? 'Attackers' : g === 'Midfield' ? 'Midfielders' : `${g}s`}</div>
                <div className="leaders">
                  {squad.filter((p) => p.pos === g).map((p) => (
                    <div key={p.id} className="leader">
                      <PlayerPhoto src={p.img} name={p.name} size={24} />
                      <span className="grow"><PlayerLink game={game} pid={p.id} /> <span className="muted small">{p.sub} · {p.age}</span></span>
                      {p.injuryWeeks > 0 && <span className="bad-text small">inj</span>}
                      <span className="muted small">{money(p.value)}</span>
                      <span className={`strong ${ratingClass(p.ovr)}`}>{p.ovr}</span>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </section>
          <div className="hub-col">
            <section className="panel">
              <h3>Season by season</h3>
              {seasons.length === 0 && <p className="muted small">Finishing positions appear here from the end of the first season.</p>}
              <table className="data-table">
                <tbody>
                  {[...seasons].reverse().map((s) => (
                    <tr key={`${s.season}-${s.league}`}>
                      <td className="left">{seasonLabel(s.season)}{s.live ? ' (now)' : ''}</td>
                      <td className="left">{leagueName(s.league)}</td>
                      <td className={s.pos === 1 ? 'good-text strong' : ''}>{ordinal(s.pos)} of {s.of}</td>
                      <td>{s.pts} pts</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
            <section className="panel">
              <h3>Trophies</h3>
              {trophies.length === 0 && <p className="muted small">None in this save yet.</p>}
              {trophies.map((t, i) => <div key={i} className="small">🏆 {seasonLabel(t.season)} · {t.title}</div>)}
            </section>
            <section className="panel">
              <h3>Biggest win and defeat</h3>
              <div className="small">Win: {rec?.bigWin ? <ResultLine game={game} r={rec.bigWin} /> : <span className="muted">-</span>}</div>
              <div className="small">Defeat: {rec?.bigLoss ? <ResultLine game={game} r={rec.bigLoss} /> : <span className="muted">-</span>}</div>
              <p className="muted tiny">League and European games in this save.</p>
            </section>
            <section className="panel">
              <h3>Top scorers in this save</h3>
              {scorers.length === 0 && <p className="muted small">No goals yet.</p>}
              <div className="leaders">
                {scorers.map((t, i) => (
                  <div key={t.pid} className="leader">
                    <span className="muted">{i + 1}</span>
                    <span className="grow"><PlayerLink game={game} pid={t.pid} /></span>
                    <span className="muted small">{t.apps} apps · {t.assists} ast</span>
                    <span className="strong">{t.goals}</span>
                  </div>
                ))}
              </div>
              <h3 className="mt">Most appearances</h3>
              <div className="leaders">
                {apps.map((t, i) => (
                  <div key={t.pid} className="leader">
                    <span className="muted">{i + 1}</span>
                    <span className="grow"><PlayerLink game={game} pid={t.pid} /></span>
                    <span className="strong">{t.apps}</span>
                  </div>
                ))}
              </div>
            </section>
          </div>
        </div>
      </div>
    </Layout>
  );
}
