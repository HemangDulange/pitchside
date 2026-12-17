import { CompTag } from '../components/CompTag';
import { compLabel } from '../engine/comps';
import { CUPS } from '../engine/config';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { Layout } from '../components/Layout';
import { Badge } from '../components/Media';
import { leagueName } from '../engine/leagues';
import { PlayoffCard } from './Leagues';
import { SUB_SHORT } from '../engine/positions';
import type { GameState, ProgressionChange } from '../engine/types';
import { useGame } from '../store/gameStore';
import { money, seasonLabel } from '../ui/format';

function ChangeList({ game, rows, empty }: { game: GameState; rows: ProgressionChange[]; empty: string }) {
  if (!rows.length) return <p className="muted small">{empty}</p>;
  return (
    <div className="leaders">
      {rows.map((c) => {
        const club = game.clubs[c.clubId];
        const d = c.to - c.from;
        return (
          <div key={c.pid} className={`leader ${c.clubId === game.userClubId ? 'me' : ''}`}>
            {club && <Badge src={club.badge} name={club.shortName} clubId={club.id} size={16} />}
            <span className="grow">{c.name} <span className="muted small">({c.age})</span></span>
            <span className="muted">{c.from} → {c.to}</span>
            <span className={d > 0 ? 'good-text strong' : 'bad-text strong'}>{d > 0 ? `+${d}` : d}</span>
          </div>
        );
      })}
    </div>
  );
}

export function Rollover() {
  const game = useGame();
  const navigate = useNavigate();
  if (!game) return <Navigate to="/" replace />;
  const r = game.lastRollover;
  if (!r) return <Navigate to="/hub" replace />;
  const name = (id: number) => game.clubs[id]?.shortName ?? 'free agency';

  // the cups of the user's country, and any other cup the user played in
  const myCups = (r.cups ?? []).filter((c) => c.userStage || CUPS[c.comp].league === (r.league ?? 'GB1'));
  return (
    <Layout>
      <div className="page">
        <div className="page-head">
          <h2>Summer {r.toSeason}: welcome to {seasonLabel(r.toSeason)}</h2>
          <button className="btn primary" onClick={() => navigate('/hub')}>Start pre-season →</button>
        </div>
        <div className="rollover-grid">
          <section className="panel">
            <h3>New budget</h3>
            <table className="table kv">
              <tbody>
                <tr><td>Base (15% of squad value)</td><td>{money(r.budget.base)}</td></tr>
                <tr><td>League prize money</td><td>{money(r.budget.prize)}</td></tr>
                <tr><td>European and cup prize money</td><td>{money(r.budget.europe ?? 0)}</td></tr>
                <tr><td>Net sales last season</td><td className={r.budget.netSales >= 0 ? 'good-text' : 'bad-text'}>{money(r.budget.netSales)}</td></tr>
                {r.budget.finances != null && <tr><td>The board on last season's books</td><td className={r.budget.finances >= 0 ? 'good-text' : 'bad-text'}>{money(r.budget.finances)}</td></tr>}
                <tr className="strong"><td>Transfer budget</td><td>{money(r.budget.total)}</td></tr>
              </tbody>
            </table>
            {game.sponsorOffers?.length ? (
              <p className="small">
                <b>Shirt sponsor:</b> {game.sponsorOffers.map((o) => o.kind === 'safe'
                  ? `${o.name} offer a flat ${money(o.perSeason)}`
                  : `${o.name} offer ${money(o.perSeason)} plus ${money(o.bonus)} for finishing at or above the board's target`).join('; ')}. <Link to="/finances">Choose on the Finances page →</Link>
              </p>
            ) : game.sponsor?.season === game.season ? <p className="small"><b>Shirt sponsor:</b> {game.sponsor.name}, {money(game.sponsor.perSeason)} this season.</p> : null}
            {(r.relegated.length > 0 || r.promoted.length > 0) && (
              <>
                <h3>Ins and outs</h3>
                <p><span className="bad-text">Relegated:</span> {r.relegated.map(name).join(', ')}</p>
                <p><span className="good-text">Promoted:</span> {r.promoted.map(name).join(', ')}</p>
              </>
            )}
          </section>

          {myCups.length > 0 && (
            <section className="panel">
              <h3>Cups</h3>
              {myCups.map((c) => (
                <p key={c.comp}><CompTag comp={c.comp} /> {compLabel(c.comp)}: {c.winner ? <><b>{name(c.winner)}</b> beat {c.runnerUp ? name(c.runnerUp) : '?'} in the final</> : 'not finished'}{c.userStage ? <> · you: {c.userStage}</> : null}</p>
              ))}
            </section>
          )}

          {r.europe && (
            <section className="panel">
              <h3>Europe</h3>
              {(r.europe.comps ?? [{ comp: 'ucl' as const, winner: r.europe.winner, userStage: r.europe.userStage, qualifiers: r.europe.plQualifiers }]).map((c) => (
                <p key={c.comp}><CompTag comp={c.comp} /> {c.winner ? <>{compLabel(c.comp)} winners: <b>{name(c.winner)}</b></> : <>{compLabel(c.comp)}: no winner</>}{c.userStage ? <> · you: {c.userStage}</> : null}</p>
              ))}
              <div className="leaders">
                {r.europe.champions.map((c) => (
                  <div key={c.league} className="leader">
                    <span className="muted small grow">{leagueName(c.league)} champions</span>
                    <Badge src={game.clubs[c.clubId]?.badge} name={name(c.clubId)} clubId={c.clubId} size={16} />
                    <span className="strong">{name(c.clubId)}</span>
                  </div>
                ))}
              </div>
              {(r.europe.comps ?? []).length > 0
                ? (r.europe.comps ?? []).map((c) => <p key={c.comp} className="small">{leagueName(r.league ?? 'GB1')} clubs in next season's {compLabel(c.comp)}: {c.qualifiers.map(name).join(', ') || 'none'}.</p>)
                : <p className="small">{leagueName(r.league ?? 'GB1')} clubs in next season's Champions League: {r.europe.plQualifiers.map(name).join(', ')}.</p>}
              <p className={r.europe.userQualified || r.europe.userNext ? 'good-text strong' : 'muted'}>
                {r.europe.userNext ? `You are in the ${compLabel(r.europe.userNext)} this season!` : r.europe.userQualified ? 'You are in the Champions League this season!' : 'No European football for you this season.'}
              </p>
            </section>
          )}

          {(r.leagues ?? []).some((l) => l.relegated.length || l.promoted.length) && (
            <section className="panel">
              <h3>Around Europe: ups and downs</h3>
              <div className="leaders">
                {r.leagues.map((l) => (
                  <div key={l.league} className="league-moves">
                    <div className="group-label">{leagueName(l.league)}</div>
                    <div className="small"><span className="bad-text">Down:</span> {l.relegated.map(name).join(', ') || '-'}</div>
                    <div className="small"><span className="good-text">Up:</span> {l.promoted.map(name).join(', ') || '-'}</div>
                    {l.playoff && <PlayoffCard game={game} po={l.playoff} />}
                  </div>
                ))}
              </div>
            </section>
          )}

          <section className="panel">
            <h3>Your squad: progression</h3>
            <ChangeList game={game} rows={r.userChanges} empty="No rating changes." />
          </section>

          <section className="panel">
            <h3>Youth intake</h3>
            {r.youth.length === 0 && <p className="muted small">No new academy players.</p>}
            <div className="leaders">
              {r.youth.map((y) => (
                <div key={y.pid} className="leader">
                  <span className="muted tiny">{SUB_SHORT[y.sub]}</span>
                  <span className="grow">{y.name}</span>
                  <span>{y.ovr}</span>
                  <span className={y.pot >= 80 ? 'good-text strong' : 'muted'}>POT {y.pot}{y.pot >= 86 ? ' ★' : ''}</span>
                </div>
              ))}
            </div>
            {r.loanReturns.length > 0 && (
              <>
                <h3>Back from loan</h3>
                <ul className="plain">{r.loanReturns.map((l) => <li key={l.pid}>{l.name}</li>)}</ul>
              </>
            )}
            {r.expired.length > 0 && (
              <>
                <h3>Left on a free</h3>
                <ul className="plain">{r.expired.map((e) => <li key={e.pid}>{e.name} → {name(e.to)}{e.pre ? <span className="muted small"> (pre-contract agreed in the spring)</span> : null}</li>)}</ul>
              </>
            )}
          </section>

          <section className="panel">
            <h3>Biggest risers</h3>
            <ChangeList game={game} rows={r.risers} empty="—" />
            <h3>Biggest fallers</h3>
            <ChangeList game={game} rows={r.fallers} empty="—" />
          </section>

          <section className="panel">
            <h3>Retirements</h3>
            {r.retirements.length === 0 && <p className="muted small">Nobody hung up their boots.</p>}
            <div className="leaders">
              {r.retirements.map((x) => (
                <div key={x.pid} className={`leader ${x.clubId === game.userClubId ? 'me' : ''}`}>
                  {game.clubs[x.clubId] && <Badge src={game.clubs[x.clubId].badge} name={name(x.clubId)} clubId={x.clubId} size={16} />}
                  <span className="grow">{x.name}</span>
                  <span className="muted">age {x.age} · {x.ovr}</span>
                </div>
              ))}
            </div>
          </section>
        </div>
      </div>
    </Layout>
  );
}
