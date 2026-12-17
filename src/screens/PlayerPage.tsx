// A player's page: ratings, Overall over the seasons, stats per season and competition, transfers, honours.
import { compLabel } from '../engine/comps';
import { useEffect } from 'react';
import { Navigate, useLocation, useNavigate, useParams } from 'react-router-dom';
import { Layout } from '../components/Layout';
import { ClubLink } from '../components/Links';
import { PlayerPhoto } from '../components/Media';
import { RatingForm } from '../components/Bits';
import { playerCareer, playerHonours } from '../engine/history';
import { retiredLine } from '../engine/compact';
import { isTopLeague, leagueName } from '../engine/leagues';
import { spellStats } from '../engine/loans';
import { ROLE_LABEL } from '../engine/contracts';
import type { CareerRow, CupComp, GameState } from '../engine/types';
import { useGame, useStore } from '../store/gameStore';
import { matchRatingClass, money, ratingClass, seasonLabel, weekly } from '../ui/format';
import { ContractTalks } from '../components/ContractTalks';
import { CONTRACTS } from '../engine/config';

function OvrChart({ points }: { points: { season: number; ovr: number }[] }) {
  if (points.length < 2) return <p className="muted small">The chart fills in season by season: one point per finished season, plus today.</p>;
  const W = 560, H = 170, padL = 34, padR = 12, padT = 12, padB = 26;
  const lo = Math.min(...points.map((p) => p.ovr)) - 2;
  const hi = Math.max(...points.map((p) => p.ovr)) + 2;
  const x = (i: number) => padL + (i * (W - padL - padR)) / (points.length - 1);
  const y = (v: number) => padT + ((hi - v) * (H - padT - padB)) / Math.max(1, hi - lo);
  const ticks = [lo, Math.round((lo + hi) / 2), hi].map(Math.round);
  return (
    <svg className="ovr-chart" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" aria-label="Overall by season">
      {ticks.map((t) => (
        <g key={t}>
          <line className="grid" x1={padL} x2={W - padR} y1={y(t)} y2={y(t)} />
          <text x={4} y={y(t) + 4}>{t}</text>
        </g>
      ))}
      <polyline className="line" points={points.map((p, i) => `${x(i)},${y(p.ovr)}`).join(' ')} />
      {points.map((p, i) => (
        <g key={i}>
          <circle className="dot" cx={x(i)} cy={y(p.ovr)} r={3.5} />
          <text x={x(i)} y={y(p.ovr) - 8} textAnchor="middle">{p.ovr}</text>
          <text x={x(i)} y={H - 6} textAnchor="middle">{i === points.length - 1 ? 'now' : seasonLabel(p.season).slice(2)}</text>
        </g>
      ))}
    </svg>
  );
}

function StatsRows({ game, rows }: { game: GameState; rows: CareerRow[] }) {
  const lines: { key: string; season: number; club: number; comp: string; a: number; g: number; as: number; r: number; cs: number }[] = [];
  for (const r of rows) {
    if (r.a > 0 || r.ca === 0) lines.push({ key: `${r.s}-l`, season: r.s, club: r.c, comp: r.lg ? leagueName(r.lg) : '-', a: r.a, g: r.g, as: r.as, r: r.r, cs: r.cs });
    if (r.ca > 0) lines.push({ key: `${r.s}-c`, season: r.s, club: r.c, comp: 'Champions League', a: r.ca, g: r.cg, as: r.cas, r: r.cr, cs: r.ccs });
    for (const [comp, v] of Object.entries(r.x ?? {})) {
      if (v) lines.push({ key: `${r.s}-${comp}`, season: r.s, club: r.c, comp: compLabel(comp as CupComp), a: v[0], g: v[1], as: v[2], r: v[3], cs: v[4] });
    }
  }
  const tot = lines.reduce((t, l) => ({ a: t.a + l.a, g: t.g + l.g, as: t.as + l.as, cs: t.cs + l.cs }), { a: 0, g: 0, as: 0, cs: 0 });
  return (
    <table className="data-table">
      <thead><tr><th className="left">Season</th><th className="left">Club</th><th className="left">Competition</th><th>Apps</th><th>Goals</th><th>Assists</th><th>Avg rating</th><th>Clean sheets</th></tr></thead>
      <tbody>
        {[...lines].reverse().map((l) => (
          <tr key={l.key}>
            <td className="left">{seasonLabel(l.season)}</td>
            <td className="left">{l.club ? <ClubLink game={game} id={l.club} badge size={16} /> : <span className="muted">-</span>}</td>
            <td className="left">{l.comp}</td>
            <td>{l.a}</td><td>{l.g}</td><td>{l.as}</td>
            <td className={l.a ? matchRatingClass(l.r) : ''}>{l.a ? l.r.toFixed(2) : '-'}</td>
            <td>{l.cs}</td>
          </tr>
        ))}
        <tr className="strong"><td className="left" colSpan={3}>Total in this save</td><td>{tot.a}</td><td>{tot.g}</td><td>{tot.as}</td><td /><td>{tot.cs}</td></tr>
      </tbody>
    </table>
  );
}

/** Wage, contract, pre-contract news and the talks box (renewal for yours, pre-contract or free for others). */
function ContractPanel({ game, pid }: { game: GameState; pid: number }) {
  const p = game.players[pid];
  const mine = p.clubId === game.userClubId || p.loanFrom === game.userClubId;
  const pc = p.preContract;
  const kind = mine ? 'renewal' : !p.clubId ? 'free' : 'precontract';
  const showTalks = mine ? p.contractYears <= CONTRACTS.renewFromYearsLeft
    : !p.clubId || (p.contractYears <= 1 && game.currentRound >= CONTRACTS.preContractFromRound && !p.loanFrom);
  return (
    <section className="panel" id="contract">
      <h3>Contract</h3>
      <div className="row gap wrap small">
        <span>Wage <b>{p.clubId ? `${weekly(p.wage ?? 0)} a week` : '-'}</b></span>
        <span>Contract <b>{p.clubId ? `${p.contractYears} season${p.contractYears === 1 ? '' : 's'} left (to ${game.season + p.contractYears})` : 'free agent'}</b></span>
        {pc && <span className={pc.status === 'agreed' ? 'bad-text' : 'warn-text'}>
          {pc.status === 'agreed' ? `Agreed to join ${game.clubs[pc.clubId]?.shortName} in the summer` : `${game.clubs[pc.clubId]?.shortName} have approached him about a free move`}
        </span>}
      </div>
      {showTalks && <ContractTalks game={game} pid={pid} kind={kind} />}
      {!showTalks && mine && <p className="muted small">Renewal talks open when {CONTRACTS.renewFromYearsLeft} or fewer seasons are left.</p>}
      {!showTalks && !mine && p.clubId > 0 && p.contractYears <= 1 && <p className="muted small">In the last year of his contract: you can offer him a pre-contract from January.</p>}
    </section>
  );
}

export function PlayerPage() {
  const game = useGame();
  const { hash } = useLocation();
  useEffect(() => {
    if (hash) document.getElementById(hash.slice(1))?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [hash]);
  const rev = useStore((s) => s.rev);
  const { id } = useParams();
  const navigate = useNavigate();
  void rev;
  if (!game) return <Navigate to="/" replace />;
  const p = game.players[Number(id)];
  const gone = !p ? game.retired?.[Number(id)] : undefined;
  if (gone) {
    const t = retiredLine(gone);
    return (
      <Layout>
        <div className="page narrow">
          <div className="page-head"><button className="btn ghost small" onClick={() => navigate(-1)}>← Back</button></div>
          <section className="panel">
            <h3>{gone.name}</h3>
            <p className="muted">{gone.sub}{gone.nation ? ` · ${gone.nation}` : ''} · retired in the summer of {gone.retired + 1}, aged {gone.age}</p>
            <p>In this save: <b>{t.apps}</b> appearances, <b>{t.goals}</b> goals, <b>{t.assists}</b> assists over {t.seasons} season{t.seasons === 1 ? '' : 's'} (all competitions).</p>
            <table className="table">
              <thead><tr><th className="left">Club</th><th>Apps</th><th>Goals</th><th>Assists</th><th>Seasons</th></tr></thead>
              <tbody>
                {gone.clubs.map((c) => {
                  const l = retiredLine(gone, c);
                  return <tr key={c}><td className="left"><ClubLink game={game} id={c} /></td><td>{l.apps}</td><td>{l.goals}</td><td>{l.assists}</td><td>{l.seasons}</td></tr>;
                })}
              </tbody>
            </table>
          </section>
        </div>
      </Layout>
    );
  }
  if (!p) {
    return (
      <Layout>
        <div className="page narrow"><section className="panel"><h3>Player not found</h3><p className="muted">This player has left the game world.</p>
          <button className="btn" onClick={() => navigate(-1)}>← Back</button></section></div>
      </Layout>
    );
  }
  const club = game.clubs[p.clubId];
  const rows = playerCareer(game, p);
  const chart = [...(p.career ?? []).map((r) => ({ season: r.s, ovr: r.ov })), { season: game.season, ovr: p.ovr }];
  const moves = (game.transferLog ?? []).filter((t) => t.pid === p.id).sort((a, b) => b.season - a.season);
  const honours = playerHonours(game, p);
  const subs: [string, number][] = [['ATT', p.att], ['PAS', p.pas], ['DEF', p.def], ['PHY', p.phy], ['GK', p.gk]];
  return (
    <Layout>
      <div className="page">
        <div className="page-head"><button className="btn ghost small" onClick={() => navigate(-1)}>← Back</button></div>
        <section className="panel">
          <div className="profile-head">
            <PlayerPhoto src={p.img} name={p.name} size={84} />
            <div className="grow">
              <h2>{p.name}</h2>
              <div className="muted">
                {p.sub} · age {p.age}{p.nation ? ` · ${p.nation}` : ''}{p.foot ? ` · ${p.foot} foot` : ''}{p.height ? ` · ${p.height} cm` : ''}
              </div>
              <div className="row gap wrap small" style={{ marginTop: 6 }}>
                {club ? <ClubLink game={game} id={club.id} badge size={20} short={false} /> : <span className="muted">Free agent</span>}
                {p.loanFrom ? <span className="muted">on loan from <ClubLink game={game} id={p.loanFrom} /></span> : null}
                <span>Value <b>{money(p.value)}</b></span>
                <span>Contract <b>{p.clubId ? `${p.contractYears} season${p.contractYears === 1 ? '' : 's'} left` : '-'}</b></span>
                {p.injuryWeeks > 0 && <span className="bad-text">Injured: {p.injury} ({p.injuryWeeks} wk)</span>}
                {p.suspension > 0 && <span className="bad-text">Suspended ({p.suspension})</span>}
              </div>
            </div>
          </div>
          <div className="profile-ratings">
            <div><div className="muted tiny">OVERALL</div><div className={`big ${ratingClass(p.ovr)}`}>{p.ovr}</div></div>
            {subs.map(([k, v]) => <div key={k}><div className="muted tiny">{k}</div><div className={`big ${ratingClass(v)}`}>{v}</div></div>)}
            <div><div className="muted tiny">POTENTIAL</div><div className={`big ${ratingClass(p.pot)}`}>{p.pot}</div></div>
          </div>
          {p.form.length > 0 && <div className="small" style={{ marginTop: 10 }}>Recent match ratings <RatingForm ratings={p.form} /></div>}
        </section>

        <div className="europe-grid">
          <section className="panel">
            <h3>Overall by season</h3>
            <OvrChart points={chart} />
          </section>
          <section className="panel">
            <h3>Honours</h3>
            {honours.length === 0 && <p className="muted small">No trophies or awards in this save yet.</p>}
            <div className="honours">
              {honours.map((h, i) => <div key={i} className="small"><span className="muted">{seasonLabel(h.season)}</span> · {h.title}</div>)}
            </div>
          </section>
        </div>

        {game.mode === 'career' && <ContractPanel game={game} pid={p.id} />}
        {(p.loanSpells?.length ?? 0) > 0 && (
          <section className="panel">
            <h3>Loan spells</h3>
            <table className="data-table">
              <thead><tr><th className="left">Season</th><th className="left">Club</th><th className="left">League</th><th>Role</th><th>Apps</th><th>Mins</th><th>G</th><th>A</th><th>Avg</th><th>OVR</th></tr></thead>
              <tbody>
                {[...(p.loanSpells ?? [])].reverse().map((sp0, i) => {
                  const sp = spellStats(p, sp0);
                  return (
                    <tr key={i}>
                      <td className="left">{seasonLabel(sp.season)}{sp.recalled ? ' (recalled)' : sp.ovrEnd == null ? ' (now)' : ''}</td>
                      <td className="left"><ClubLink game={game} id={sp.to} badge size={16} /></td>
                      <td className="left muted small">{leagueName(sp.league)}{isTopLeague(sp.league) ? '' : ' (simulated)'}</td>
                      <td className="small">{ROLE_LABEL[sp.role]}</td>
                      <td>{sp.apps}</td><td>{sp.minutes}</td><td>{sp.goals}</td><td>{sp.assists}</td>
                      <td>{sp.apps ? (sp.ratingSum / sp.apps).toFixed(2) : '-'}</td>
                      <td>{sp.ovrStart} → {sp.ovrEnd ?? p.ovr}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <p className="muted tiny">Clubs in the seven top divisions play real matches; a promotion-pool club plays no fixtures, so his games there are simulated from his role.</p>
          </section>
        )}

        <section className="panel">
          <h3>Stats by season</h3>
          <StatsRows game={game} rows={rows} />
          <p className="muted tiny">League, Champions League, Europa League and Conference League. A season is credited to the club the player was at when it ended.</p>
        </section>

        <section className="panel">
          <h3>Transfer history</h3>
          {moves.length === 0 && <p className="muted small">No moves in this save.</p>}
          <table className="data-table">
            <tbody>
              {moves.map((t, i) => (
                <tr key={i}>
                  <td className="left">{seasonLabel(t.season)} · {t.window === 'rollover' ? 'summer' : t.window}</td>
                  <td className="left">{t.from ? <ClubLink game={game} id={t.from} badge size={16} /> : <span className="muted">Free agent</span>}</td>
                  <td>→</td>
                  <td className="left">{t.to ? <ClubLink game={game} id={t.to} badge size={16} /> : <span className="muted">Free agency</span>}</td>
                  <td>{t.type === 'loan' ? 'Loan' : t.type === 'loan-return' ? 'Loan return' : t.type === 'release' ? 'Released' : t.fee > 0 ? money(t.fee) : 'Free'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      </div>
    </Layout>
  );
}
