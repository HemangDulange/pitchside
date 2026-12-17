// All seven top divisions: tables, results by matchday, scorers and champions.
import { useMemo, useState } from 'react';
import { Link, Navigate, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { LeagueTable } from '../components/Bits';
import { Layout } from '../components/Layout';
import { Badge, PlayerPhoto } from '../components/Media';
import { AI_MANAGERS, AWARDS, CL, UECL, UEL } from '../engine/config';
import { seasonDates } from '../engine/fixtures';
import { LEAGUE_INFO, TOP_LEAGUES, hasPlayoff, relegationSpots, leagueClubs, leagueFixtures, leagueScorers, splitTables, tableOf } from '../engine/leagues';
import { ClubLink, PlayerLink } from '../components/Links';
import { ClOdds, PredictionsTable } from '../components/Predictions';
import { PotyList, TotsCard } from './Records';
import { isRival, managerOf, sackRace } from '../engine/managers';
import type { Fixture, GameState, LeagueId, RelegationPlayoff } from '../engine/types';
import { useGame, useStore } from '../store/gameStore';
import { seasonLabel, shortDate } from '../ui/format';
import { mainLeague, ordinal } from '../engine/season';

type Tab = 'table' | 'more' | 'results' | 'scorers' | 'predictions' | 'awards' | 'champions' | 'managers';
type More = 'form' | 'home' | 'away' | 'xg';

const BADGE_URL = (id: number) => `https://tmssl.akamaized.net/images/wappen/head/${id}.png`;

function ClubName({ game, id, bold = false }: { game: GameState; id: number; bold?: boolean }) {
  const c = game.clubs[id];
  return (
    <span className={`club-cell ${bold ? 'strong' : ''}`}>
      <Badge src={c?.badge ?? BADGE_URL(id)} name={c?.shortName ?? String(id)} clubId={id} size={18} />
      <span>{c?.shortName ?? id}</span>
    </span>
  );
}

function ResultLine({ game, f }: { game: GameState; f: Fixture }) {
  const mine = f.home === game.userClubId || f.away === game.userClubId;
  const h = game.clubs[f.home];
  const a = game.clubs[f.away];
  return (
    <div className={`result-row ${mine ? 'me' : ''}`}>
      <span className="rr-team right"><ClubLink game={game} id={h.id} /> <Badge src={h.badge} name={h.shortName} clubId={h.id} size={16} /></span>
      <span className="rr-score">{f.played ? `${f.hg} - ${f.ag}` : <span className="muted tiny">{shortDate(f.date).split(' ').slice(1, 3).join(' ')}</span>}</span>
      <span className="rr-team"><Badge src={a.badge} name={a.shortName} clubId={a.id} size={16} /> <ClubLink game={game} id={a.id} /></span>
    </div>
  );
}

/** The latest relegation play-off of a league: both legs, aggregate, who stays up. */
export function PlayoffCard({ game, po }: { game: GameState; po: RelegationPlayoff }) {
  const name = (id: number) => game.clubs[id]?.shortName ?? String(id);
  const topAgg = po.legs.reduce((s, l) => s + (l.home === po.topClub ? l.hg : l.ag), 0);
  const poolAgg = po.legs.reduce((s, l) => s + (l.home === po.poolClub ? l.hg : l.ag), 0);
  const last = po.legs[po.legs.length - 1];
  return (
    <div className="playoff-card">
      <div className="group-label">Relegation play-off {seasonLabel(po.season)}</div>
      {po.legs.map((l, i) => (
        <div key={i} className="small">
          Leg {i + 1}: {name(l.home)} {l.hg} - {l.ag} {name(l.away)}
          {l.aet ? ' (aet)' : ''}{l.pens ? `, ${l.pens[0]}-${l.pens[1]} on penalties` : ''}
        </div>
      ))}
      <div className="small">
        Aggregate {name(po.topClub)} {topAgg} - {poolAgg} {name(po.poolClub)}{last?.pens ? ' (penalties)' : ''}:{' '}
        <b className={po.winner === po.topClub ? '' : 'good-text'}>
          {po.winner === po.topClub ? `${name(po.topClub)} stay up` : `${name(po.poolClub)} promoted, ${name(po.topClub)} relegated`}
        </b>
      </div>
    </div>
  );
}

/** Matchdays of a league in calendar order (an 18-club league has 34 of the PL's 38 weekends). */
function matchdays(fixtures: Fixture[]): number[] {
  return [...new Set(fixtures.map((f) => f.round))].sort((a, b) => a - b);
}

/** Current managers of the division, the sack race and who is out of work. */
function ManagersTab({ game, lg }: { game: GameState; lg: LeagueId }) {
  const table = tableOf(game, lg);
  const started = table.some((r) => r.p > 0);
  const race = started ? sackRace(game, lg).filter((r) => r.gap > 0).slice(0, 6) : [];
  const free = Object.values(game.managers ?? {}).filter((m) => m.clubId == null && !m.retired).sort((a, b) => b.reputation - a.reputation).slice(0, 12);
  const link = (id: number, name: string) => <Link to={`/manager/${id}`} className="name-link">{name}</Link>;
  return (
    <div className="europe-grid">
      <section className="panel">
        <h3>Managers</h3>
        <table className="table">
          <thead><tr><th>#</th><th className="left">Club</th><th className="left">Manager</th><th>Since</th><th>Rep</th><th>Style</th><th>v you</th></tr></thead>
          <tbody>
            {table.map((row, i) => {
              const m = managerOf(game, row.clubId);
              const me = row.clubId === game.userClubId;
              return (
                <tr key={row.clubId} className={me ? 'me' : ''}>
                  <td>{i + 1}</td>
                  <td className="left"><ClubLink game={game} id={row.clubId} badge size={16} /></td>
                  <td className="left">{me ? <b>You</b> : m ? <>{link(m.id, m.name)}{isRival(m) ? <span className="status warn"> rival</span> : null}</> : <span className="muted">vacant</span>}</td>
                  <td className="muted small">{m?.since ? seasonLabel(m.since.season) : me ? '' : '-'}</td>
                  <td>{m ? m.reputation.toFixed(1) : me ? (game.manager?.reputation ?? 0).toFixed(1) : '-'}</td>
                  <td className="small">{m?.style ?? ''}</td>
                  <td className="small">{m && m.h2h.w + m.h2h.d + m.h2h.l > 0 ? `${m.h2h.l}-${m.h2h.d}-${m.h2h.w}` : ''}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
        <p className="muted tiny">"v you": your wins, draws and losses against his teams. Managers are generated, not real people.</p>
      </section>
      <div className="hub-col">
        <section className="panel">
          <h3>Sack race</h3>
          {race.length === 0 && <p className="muted small">{started ? "Nobody is below their board's target yet." : 'The sack race starts once the season does.'}</p>}
          <div className="leaders">
            {race.map((r) => (
              <div key={r.m.id} className="leader">
                <span className="strong">{link(r.m.id, r.m.name)}</span>
                <span className="muted small grow"><ClubLink game={game} id={r.clubId} /> · {ordinal(r.pos)}, target {ordinal(r.expected)}</span>
              </div>
            ))}
          </div>
          <p className="muted tiny">Boards look at the table after rounds {AI_MANAGERS.checkpoints.join(', ')} and in the summer.</p>
        </section>
        <section className="panel">
          <h3>Out of work</h3>
          <div className="leaders">
            {free.map((m) => (
              <div key={m.id} className="leader">
                <span className="strong">{link(m.id, m.name)}</span>
                <span className="muted small grow">{m.nation}, {m.age} · rep {m.reputation.toFixed(1)}{m.spells.length ? ` · last at ${game.clubs[m.spells[m.spells.length - 1].clubId]?.shortName}` : ''}</span>
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}

export function Leagues() {
  const game = useGame();
  const data = useStore((s) => s.data);
  const rev = useStore((s) => s.rev);
  const navigate = useNavigate();
  const params = useParams();
  const lg = (TOP_LEAGUES.includes(params.id as LeagueId) ? params.id : game ? mainLeague(game) : 'GB1') as LeagueId;
  const [search] = useSearchParams();
  const [tab, setTab] = useState<Tab>((search.get('tab') as Tab) || 'table');
  const [more, setMore] = useState<More>('form');
  const [pick, setPick] = useState<{ lg: LeagueId; md: number } | null>(null);

  const view = useMemo(() => {
    void rev;
    if (!game) return null;
    const fixtures = leagueFixtures(game, lg);
    const rounds = matchdays(fixtures);
    const played = rounds.filter((r) => fixtures.some((f) => f.round === r && f.played));
    const scorers = leagueScorers(fixtures);
    return {
      split: splitTables(fixtures, leagueClubs(game, lg)),
      fixtures,
      rounds,
      played: played.length,
      table: tableOf(game, lg),
      goals: [...scorers].filter((s) => s.goals > 0).sort((a, b) => b.goals - a.goals || b.assists - a.assists).slice(0, 20),
      assists: [...scorers].filter((s) => s.assists > 0).sort((a, b) => b.assists - a.assists || b.goals - a.goals).slice(0, 20),
      lastIdx: Math.max(0, played.length - 1),
    };
  }, [game, lg, rev]);

  if (!game || !view) return <Navigate to="/" replace />;
  const info = LEAGUE_INFO[lg];
  const clubs = leagueClubs(game, lg);
  const clClubs = new Set(game.cl?.clubs ?? []);
  const ucl = CL.allocation[lg] ?? 0;
  const uel = UEL.allocation[lg] ?? 0;
  const uecl = UECL.allocation[lg] ?? 0;
  const placeLabel = (from: number, n: number) => (n === 1 ? ordinal(from) : `${ordinal(from)}-${ordinal(from + n - 1)}`);
  const relSpots = relegationSpots(lg);
  const pool = info.pool ? LEAGUE_INFO[info.pool].name : '';
  const playoff = hasPlayoff(lg) && relSpots > 0;
  const lastPlayoff = [...(game.playoffs ?? [])].reverse().find((p) => p.league === lg);
  const latestAwards = [...(game.awardsHistory ?? [])].sort((a, b) => b.season - a.season)[0];
  const mdIdx = pick && pick.lg === lg ? pick.md : view.lastIdx;
  const mdRound = view.rounds[mdIdx];
  const mdFixtures = view.fixtures.filter((f) => f.round === mdRound);
  const latest = view.fixtures.filter((f) => f.round === view.rounds[view.lastIdx] && f.played);
  const next = view.fixtures.filter((f) => f.round === view.rounds[view.played]);
  const saveHistory = (game.leagueHistory ?? []).filter((h) => h.league === lg).sort((a, b) => b.season - a.season);
  const realHistory = [...(data?.leagueHistory?.[lg] ?? [])].reverse();
  const player = (pid: number) => game.players[pid];
  const total = view.rounds.length;
  // weekends off for an 18-club league (the PL's last weekend aside): the winter break
  const plDates = seasonDates(game.season);
  const breakDates = plDates.filter((_, i) => i < plDates.length - 1 && !view.rounds.includes(i));

  const scorerList = (rows: typeof view.goals, key: 'goals' | 'assists') => (
    <div className="leaders">
      {rows.length === 0 && <div className="muted small">Nothing yet.</div>}
      {rows.map((r, i) => {
        const p = player(r.pid);
        const c = game.clubs[p?.clubId ?? r.clubId] ?? game.clubs[r.clubId];
        return (
          <div key={r.pid} className={`leader ${p?.clubId === game.userClubId ? 'me' : ''}`}>
            <span className="muted">{i + 1}</span>
            <PlayerPhoto src={p?.img} name={p?.name ?? '?'} size={26} />
            <span className="grow">{p ? <PlayerLink game={game} pid={p.id} /> : 'Retired player'}</span>
            {c && <Badge src={c.badge} name={c.shortName} clubId={c.id} size={16} />}
            <span className="muted small">{key === 'goals' ? `${r.assists} ast` : `${r.goals} gls`}</span>
            <span className="strong">{r[key]}</span>
          </div>
        );
      })}
    </div>
  );

  return (
    <Layout>
      <div className="page wide">
        <div className="segmented wrap league-picker">
          {TOP_LEAGUES.map((id) => (
            <button key={id} className={id === lg ? 'on' : ''} onClick={() => navigate(`/leagues/${id}`)}>
              <span className="muted tiny">{LEAGUE_INFO[id].short}</span> {LEAGUE_INFO[id].name}
            </button>
          ))}
        </div>

        <section className="panel europe-head">
          <div>
            <h2>{info.name} {seasonLabel(game.season)}</h2>
            <div className="muted">
              {clubs.length} clubs · matchday {Math.min(view.played, total)} of {total}
              {total < 38 && breakDates.length > 0 && ` · winter break: no games ${shortDate(breakDates[0]).split(' ').slice(1, 3).join(' ')} - ${shortDate(breakDates[breakDates.length - 1]).split(' ').slice(1, 3).join(' ')}`}
            </div>
          </div>
          <div className="muted small league-key">
            <div><span className="key ucl" /> Top {ucl}: Champions League</div>
            {uel > 0 && <div><span className="key uel" /> {placeLabel(ucl + 1, uel)}: Europa League</div>}
            {uecl > 0 && <div><span className="key uecl" /> {placeLabel(ucl + uel + 1, uecl)}: Conference League{lg !== 'GB1' ? ' (more clubs can fill leftover places)' : ''}</div>}
            {game.relegation && relSpots > 0 && (playoff ? (
              <>
                <div><span className="key uel" /> {ordinal(clubs.length - relSpots + 1)}: relegation play-off against a {pool} club</div>
                <div><span className="key rel" /> Bottom {relSpots - 1}: drop into the {pool} pool</div>
              </>
            ) : <div><span className="key rel" /> Bottom {relSpots}: drop into the {pool} pool</div>)}
            <div><span className="ucl-star">★</span> In this season's Champions League</div>
          </div>
        </section>

        <div className="tabs">
          {([['table', 'Table'], ['more', 'Form, home & away, xG'], ['results', 'Results & fixtures'], ['scorers', 'Scorers'], ['predictions', 'Predictions'], ['awards', 'Awards'], ['champions', 'Champions'], ['managers', 'Managers']] as [Tab, string][])
            .map(([k, l]) => <button key={k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{l}</button>)}
        </div>

        {tab === 'table' && (
          <div className="europe-grid">
            <section className="panel">
              <LeagueTable rows={view.table} game={game} relegation={game.relegation} ucl={ucl} uel={uel} uecl={uecl} relSpots={relSpots} playoffSpot={playoff} mark={clClubs} />
              {lastPlayoff && <PlayoffCard game={game} po={lastPlayoff} />}
            </section>
            <div className="hub-col">
              <section className="panel">
                <h3>Latest results{latest.length ? ` · matchday ${view.lastIdx + 1}` : ''}</h3>
                <div className="results">
                  {latest.length === 0 && <p className="muted small">The season hasn't started yet.</p>}
                  {latest.map((f) => <ResultLine key={f.id} game={game} f={f} />)}
                </div>
                {next.length > 0 && (
                  <>
                    <h3 className="mt">Next · matchday {view.played + 1} · {shortDate(next[0].date)}</h3>
                    <div className="results">{next.map((f) => <ResultLine key={f.id} game={game} f={f} />)}</div>
                  </>
                )}
              </section>
              <section className="panel">
                <h3>Top scorers</h3>
                {scorerList(view.goals.slice(0, 5), 'goals')}
              </section>
            </div>
          </div>
        )}

        {tab === 'results' && (
          <section className="panel">
            <div className="panel-head">
              <h3>Matchday {mdIdx + 1}{mdFixtures[0] ? ` · ${shortDate(mdFixtures[0].date)}` : ''}</h3>
              <div className="row gap">
                <button className="btn small" disabled={mdIdx <= 0} onClick={() => setPick({ lg, md: mdIdx - 1 })}>← Prev</button>
                <button className="btn small" disabled={mdIdx >= total - 1} onClick={() => setPick({ lg, md: mdIdx + 1 })}>Next →</button>
              </div>
            </div>
            <div className="segmented wrap md-picker">
              {view.rounds.map((_, i) => (
                <button key={i} className={`${i === mdIdx ? 'on' : ''} ${i < view.played ? '' : 'future'}`} onClick={() => setPick({ lg, md: i })}>{i + 1}</button>
              ))}
            </div>
            <div className="results mt">
              {mdFixtures.map((f) => <ResultLine key={f.id} game={game} f={f} />)}
            </div>
          </section>
        )}

        {tab === 'scorers' && (
          <section className="panel">
            <div className="two-col">
              <div><h3>Top scorers</h3>{scorerList(view.goals, 'goals')}</div>
              <div><h3>Top assists</h3>{scorerList(view.assists, 'assists')}</div>
            </div>
          </section>
        )}

        {tab === 'more' && (
          <section className="panel">
            <div className="segmented keep-case">
              {([['form', 'Form (last 6)'], ['home', 'Home'], ['away', 'Away'], ['xg', 'xG']] as [More, string][])
                .map(([k, l]) => <button key={k} className={more === k ? 'on' : ''} onClick={() => setMore(k)}>{l}</button>)}
            </div>
            <table className="data-table mt">
              <thead>
                {more === 'xg'
                  ? <tr><th className="left">#</th><th className="left">Club</th><th>P</th><th>GF</th><th>xG for</th><th>GA</th><th>xG against</th><th>xG diff</th><th>Goals - xG</th></tr>
                  : <tr><th className="left">#</th><th className="left">Club</th><th>P</th><th>W</th><th>D</th><th>L</th><th>GF</th><th>GA</th><th>GD</th><th>Pts</th></tr>}
              </thead>
              <tbody>
                {view.split[more].map((r, i) => (
                  <tr key={r.clubId} className={r.clubId === game.userClubId ? 'me' : ''}>
                    <td className="left muted">{i + 1}</td>
                    <td className="left"><ClubLink game={game} id={r.clubId} badge size={16} /></td>
                    {more === 'xg' ? (
                      <>
                        <td>{r.p}</td><td>{r.gf}</td><td>{r.xgf.toFixed(1)}</td><td>{r.ga}</td><td>{r.xga.toFixed(1)}</td>
                        <td className={r.xgf - r.xga >= 0 ? 'good-text' : 'bad-text'}>{(r.xgf - r.xga >= 0 ? '+' : '') + (r.xgf - r.xga).toFixed(1)}</td>
                        <td className="muted">{(r.gf - r.xgf >= 0 ? '+' : '') + (r.gf - r.xgf).toFixed(1)}</td>
                      </>
                    ) : (
                      <>
                        <td>{r.p}</td><td>{r.w}</td><td>{r.d}</td><td>{r.l}</td><td>{r.gf}</td><td>{r.ga}</td>
                        <td>{r.gf - r.ga > 0 ? `+${r.gf - r.ga}` : r.gf - r.ga}</td><td className="strong">{r.pts}</td>
                      </>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
            {more === 'xg' && view.split.xg.every((r) => r.xgn === 0) && <p className="muted small">xG is recorded from now on: it fills in as games are played.</p>}
            {more === 'xg' && <p className="muted tiny">Goals - xG: positive means scoring more than the chances deserved (finishing or luck).</p>}
          </section>
        )}

        {tab === 'predictions' && (
          <div className="europe-grid">
            <section className="panel">
              <h3>{info.name} {seasonLabel(game.season)}: predictions</h3>
              <PredictionsTable game={game} league={lg} relLabel={`Bottom ${relSpots || 3}`} />
            </section>
            <section className="panel">
              <h3>Champions League winner</h3>
              <ClOdds game={game} />
              {!(game.predictions?.cl.length) && <p className="muted small">Odds for the Champions League are made before its knockout draw.</p>}
            </section>
          </div>
        )}

        {tab === 'managers' && <ManagersTab game={game} lg={lg} />}

        {tab === 'awards' && (
          <div className="europe-grid">
            {latestAwards ? (
              <>
                <section className="panel">
                  <h3>{info.name} Team of the Season {seasonLabel(latestAwards.season)}</h3>
                  {(latestAwards.tots[lg] ?? []).length === 11 ? <TotsCard game={game} xi={latestAwards.tots[lg]} /> : <p className="muted small">Not enough regulars to pick a full XI.</p>}
                  <p className="muted tiny">Best average rating at each position, minimum {Math.round(AWARDS.totsMinMinutesShare * 100)}% of the league's minutes. All seasons: <Link to="/records">Records → Awards</Link>.</p>
                </section>
                <section className="panel">
                  <h3>European Player of the Year {seasonLabel(latestAwards.season)}</h3>
                  <PotyList game={game} aw={latestAwards} />
                </section>
              </>
            ) : <section className="panel"><p className="muted">The Team of the Season and the European Player of the Year are picked at the end of each season.</p></section>}
          </div>
        )}

        {tab === 'champions' && (
          <div className="europe-grid">
            <section className="panel">
              <h3>In this save</h3>
              {saveHistory.length === 0 && <p className="muted small">No finished seasons yet. Champions appear here at the end of each season.</p>}
              <div className="leaders">
                {saveHistory.map((h) => (
                  <div key={h.season} className={`leader ${h.champion === game.userClubId ? 'me' : ''}`}>
                    <span className="muted small">{seasonLabel(h.season)}</span>
                    <ClubName game={game} id={h.champion} bold />
                    <span className="muted small">{h.championPts} pts · 2nd {game.clubs[h.runnerUp]?.shortName}</span>
                    <span className="grow" />
                    {h.topScorer && <span className="small">⚽ {h.topScorer.name} {h.topScorer.goals}</span>}
                  </div>
                ))}
              </div>
            </section>
            <section className="panel">
              <h3>Before your save</h3>
              {realHistory.length === 0 && <p className="muted small">Run the data pipeline to add the real champions since 2012/13.</p>}
              <div className="leaders">
                {realHistory.map((h) => (
                  <div key={h.season} className="leader">
                    <span className="muted small">{h.label}</span>
                    <span className="club-cell strong">
                      <Badge src={game.clubs[h.champion.id]?.badge ?? BADGE_URL(h.champion.id)} name={h.champion.name} clubId={h.champion.id} size={18} />
                      <span>{game.clubs[h.champion.id]?.shortName ?? h.champion.name}</span>
                    </span>
                    <span className="muted small grow">{h.pts} pts · 2nd {game.clubs[h.runnerUp.id]?.shortName ?? h.runnerUp.name}</span>
                  </div>
                ))}
              </div>
            </section>
          </div>
        )}

        <p className="muted small">
          All seven leagues play the same weekends with the same match engine (an 18-club league has a winter break): fatigue, injuries and suspensions carry into the cups and Europe. <Link to="/europe">Europe →</Link>
        </p>
      </div>
    </Layout>
  );
}
