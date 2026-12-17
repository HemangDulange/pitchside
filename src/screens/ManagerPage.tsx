// An AI manager: career (clubs, from-to, how it ended), trophies, and his record against you.
import { Navigate, useNavigate, useParams } from 'react-router-dom';
import { Layout } from '../components/Layout';
import { ClubLink } from '../components/Links';
import { isRival, rivalScore, roundsInCharge } from '../engine/managers';
import { leagueName } from '../engine/leagues';
import { useGame } from '../store/gameStore';
import { seasonLabel } from '../ui/format';

const HOW: Record<string, string> = { sacked: 'sacked', left: 'left', poached: 'moved on', retired: 'retired', replaced: 'replaced by you' };

export function ManagerPage() {
  const game = useGame();
  const navigate = useNavigate();
  const { id } = useParams();
  if (!game) return <Navigate to="/" replace />;
  const m = game.managers?.[Number(id)];
  if (!m) {
    return (
      <Layout>
        <div className="page narrow"><section className="panel"><h3>Manager not found</h3>
          <button className="btn" onClick={() => navigate(-1)}>← Back</button></section></div>
      </Layout>
    );
  }
  const club = m.clubId != null ? game.clubs[m.clubId] : null;
  const games = m.h2h.w + m.h2h.d + m.h2h.l;
  return (
    <Layout>
      <div className="page">
        <div className="page-head"><button className="btn ghost small" onClick={() => navigate(-1)}>← Back</button></div>
        <section className="panel">
          <h2>{m.name}{isRival(m) ? <span className="status warn"> your rival</span> : null}</h2>
          <div className="row gap wrap small">
            <span className="muted">{m.nation} · age {m.age}</span>
            <span>Reputation <b>{m.reputation.toFixed(1)}</b></span>
            <span>Style <b>{m.style}</b>{m.formation ? ` · usual shape ${m.formation}` : ''}</span>
            <span>{m.retired ? 'Retired' : club ? <>Manager of <ClubLink game={game} id={club.id} badge size={18} /> ({leagueName(club.league)}, {Math.round(roundsInCharge(game, m))} rounds in charge)</> : 'Out of work'}</span>
            {m.sacked > 0 && <span className="muted">Sacked {m.sacked} time{m.sacked === 1 ? '' : 's'} in this save</span>}
          </div>
        </section>

        <div className="europe-grid">
          <section className="panel">
            <h3>Against you</h3>
            {games === 0 ? <p className="muted small">You have not met yet.</p> : (
              <>
                <div className="verdict-record"><span className="w">{m.h2h.l}</span>-<span className="d">{m.h2h.d}</span>-<span className="l">{m.h2h.w}</span></div>
                <p className="muted small">Your wins, draws and losses in {games} game{games === 1 ? '' : 's'} against his teams.
                  {m.finals > 0 ? ` He has beaten you in ${m.finals} final${m.finals === 1 ? '' : 's'}.` : ''}
                  {m.races > 0 ? ` ${m.races} title race${m.races === 1 ? '' : 's'} between you.` : ''} Rivalry score {rivalScore(m).toFixed(1)}.</p>
              </>
            )}
          </section>
          <section className="panel">
            <h3>Trophies</h3>
            {m.trophies.length === 0 && <p className="muted small">None in this save yet.</p>}
            <div className="honours">
              {[...m.trophies].reverse().map((t, i) => <div key={i} className="small"><span className="muted">{seasonLabel(t.season)}</span> · {t.title} <span className="muted">({game.clubs[t.clubId]?.shortName})</span></div>)}
            </div>
          </section>
        </div>

        <section className="panel">
          <h3>Career in this save</h3>
          <table className="data-table">
            <thead><tr><th className="left">Club</th><th className="left">From</th><th className="left">To</th><th className="left">How it ended</th></tr></thead>
            <tbody>
              {[...m.spells].reverse().map((s, i) => (
                <tr key={i}>
                  <td className="left"><ClubLink game={game} id={s.clubId} badge size={16} /></td>
                  <td className="left">{seasonLabel(s.from)}</td>
                  <td className="left">{s.to == null ? 'now' : seasonLabel(s.to)}</td>
                  <td className="left muted">{s.how ? HOW[s.how] : s.to == null ? '' : '-'}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="muted tiny">Managers are generated: names and careers are fictional.</p>
        </section>
      </div>
    </Layout>
  );
}
