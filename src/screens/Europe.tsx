import { useMemo, useState } from 'react';
import { ClubLink, PlayerLink } from '../components/Links';
import { Navigate, useSearchParams } from 'react-router-dom';
import { CompTag } from '../components/CompTag';
import { compStatsIfAny } from '../engine/comps';
import { Layout } from '../components/Layout';
import { Badge, PlayerPhoto } from '../components/Media';
import { EURO } from '../engine/config';
import { EURO_COMPS, STAGE_LABEL, clStageReached, clTable, clubEuro, compOf, euroState, slotLabel, tieScore } from '../engine/europe';
import { LEAGUE_INFO, TOP_LEAGUES, tableOf } from '../engine/leagues';
import { ordinal } from '../engine/season';
import type { ClState, ClTie, CupFixture, EuroComp, GameState } from '../engine/types';
import { useGame, useStore } from '../store/gameStore';
import { money, seasonLabel, shortDate } from '../ui/format';

type Tab = 'table' | 'matchdays' | 'bracket' | 'mine' | 'scorers' | 'history';

function ClubCell({ game, id, bold = false }: { game: GameState; id: number; bold?: boolean }) {
  const c = game.clubs[id];
  return (
    <span className={`club-cell ${bold ? 'strong' : ''}`}>
      <Badge src={c?.badge} name={c?.shortName ?? '?'} clubId={id} size={18} />
      {c ? <ClubLink game={game} id={id} /> : <span>{id}</span>}
      <span className="muted tiny">{c ? LEAGUE_INFO[c.league]?.short ?? '' : ''}</span>
    </span>
  );
}

function ResultLine({ game, f }: { game: GameState; f: CupFixture }) {
  const mine = f.home === game.userClubId || f.away === game.userClubId;
  const h = game.clubs[f.home];
  const a = game.clubs[f.away];
  return (
    <div className={`result-row ${mine ? 'me' : ''}`}>
      <span className="rr-team right">{h.shortName} <Badge src={h.badge} name={h.shortName} clubId={h.id} size={16} /></span>
      <span className="rr-score">
        {f.played ? <>{f.hg} - {f.ag}{f.aet && !f.pens ? <span className="tiny"> aet</span> : null}{f.pens ? <span className="tiny"> ({f.pens[0]}-{f.pens[1]}p)</span> : null}</> : <span className="muted tiny">{shortDate(f.date).split(' ').slice(1, 3).join(' ')}</span>}
      </span>
      <span className="rr-team"><Badge src={a.badge} name={a.shortName} clubId={a.id} size={16} /> {a.shortName}</span>
    </div>
  );
}

function TieCard({ game, cl, tie }: { game: GameState; cl: ClState; tie: ClTie }) {
  const s = tieScore(cl, tie);
  const legs = cl.fixtures.filter((f) => f.tieId === tie.id).sort((a, b) => a.leg - b.leg);
  const mine = tie.high === game.userClubId || tie.low === game.userClubId;
  const row = (id: number, goals: number, pens: number | null) => (
    <div className={`tie-row ${tie.winner === id ? 'won' : tie.winner ? 'lost' : ''}`}>
      <ClubCell game={game} id={id} bold={tie.winner === id} />
      <span className="tie-score">{s.played ? goals : '–'}{pens !== null ? <span className="tiny"> ({pens}p)</span> : null}</span>
    </div>
  );
  return (
    <div className={`tie ${mine ? 'me' : ''}`}>
      {row(tie.low, s.low, s.pens ? s.pens[1] : null)}
      {row(tie.high, s.high, s.pens ? s.pens[0] : null)}
      <div className="muted tiny tie-legs">
        {legs.map((f) => (f.played
          ? `${game.clubs[f.home].shortName.slice(0, 12)} ${f.hg}-${f.ag}${f.aet ? ' aet' : ''}`
          : `${f.leg ? `Leg ${f.leg}` : 'Final'}: ${shortDate(f.date).split(' ').slice(1, 3).join(' ')}`)).join(' · ')}
      </div>
    </div>
  );
}

export function Europe() {
  const game = useGame();
  const rev = useStore((s) => s.rev);
  const [params, setParams] = useSearchParams();
  const [tab, setTab] = useState<Tab>('table');
  const [md, setMd] = useState<number | null>(null);
  const mineCl = game ? clubEuro(game, game.userClubId) : null;
  const userComp: EuroComp | null = mineCl ? compOf(mineCl) : null;
  const asked = params.get('comp') as EuroComp | null;
  const comp: EuroComp = asked && EURO_COMPS.includes(asked) ? asked : (userComp ?? 'ucl');
  const cfg = EURO[comp];
  const cl = game ? euroState(game, comp) : null;
  const table = useMemo(() => { void rev; return cl ? clTable(cl) : []; }, [cl, rev]);
  // every club's position in its own league (the "Domestic" column)
  const domestic = useMemo(() => {
    void rev;
    const m = new Map<number, number>();
    if (!game) return m;
    for (const id of TOP_LEAGUES) tableOf(game, id).forEach((r, i) => { if (r.p > 0) m.set(r.clubId, i + 1); });
    return m;
  }, [game, rev]);
  const scorers = useMemo(() => {
    void rev;
    if (!game || !cl) return [];
    return Object.values(game.players)
      .map((p) => ({ p, s: compStatsIfAny(p, comp) }))
      .filter((x): x is { p: typeof x.p; s: NonNullable<typeof x.s> } => !!x.s && x.s.goals > 0)
      .sort((a, b) => b.s.goals - a.s.goals || b.s.assists - a.s.assists).slice(0, 20);
  }, [game, cl, comp, rev]);

  if (!game) return <Navigate to="/" replace />;
  const history = [...(comp === 'ucl' ? game.clHistory : game.cupHistory?.[comp] ?? [])].reverse();
  const pick = (c: EuroComp) => { setParams({ comp: c }); setMd(null); };

  const picker = (
    <div className="segmented wrap league-picker">
      {EURO_COMPS.map((c) => (
        <button key={c} className={c === comp ? 'on' : ''} onClick={() => pick(c)}>
          <CompTag comp={c} /> {EURO[c].name}{c === userComp ? ' · you' : ''}
        </button>
      ))}
    </div>
  );

  if (!cl) {
    return (
      <Layout>
        <div className="page wide">
          {picker}
          <section className="panel">
            <h2>{cfg.name}</h2>
            <p className="muted">No {cfg.name} this season. It starts next season, with qualification from this season's final tables.</p>
          </section>
        </div>
      </Layout>
    );
  }

  const userIn = cl.clubs.includes(game.userClubId);
  const userStage = clStageReached(cl, game.userClubId);
  const nextSlot = cfg.schedule.findIndex((_, i) => cl.fixtures.some((f) => f.slot === i && !f.played));
  const mds = cfg.schedule.filter((x) => x.stage === 'league').length;
  const leagueMd = md ?? Math.max(1, Math.min(mds, (cl.fixtures.filter((f) => f.stage === 'league' && f.played).at(-1)?.matchday ?? 1)));
  const mineFx = cl.fixtures.filter((f) => f.home === game.userClubId || f.away === game.userClubId).sort((a, b) => a.date.localeCompare(b.date));
  const stages: ClTie['stage'][] = ['playoff', 'r16', 'qf', 'sf', 'final'];
  const strip = (label: string) => label.replace(`${cfg.name} · `, '');

  return (
    <Layout>
      <div className="page wide">
        {picker}
        <section className={`panel europe-head comp-${comp}`}>
          <div>
            <h2><CompTag comp={comp} /> {cfg.name} {seasonLabel(cl.season)}</h2>
            <div className="muted">
              {cl.winner
                ? <>Winners: <b>{game.clubs[cl.winner].name}</b></>
                : nextSlot >= 0 ? <>Next: {strip(slotLabel(nextSlot, comp))} · {shortDate(cl.fixtures.find((f) => f.slot === nextSlot)!.date)}</> : 'Waiting for the next round'}
            </div>
            <div className="muted small">{cl.clubs.length} clubs · {mds} league-phase games each ({cfg.gamesPerPot === 1 ? 'one opponent from each pot' : 'two opponents from each pot'}) · {comp === 'ucl' ? 'Tuesdays' : 'Thursdays'}</div>
          </div>
          <div className="money-boxes">
            <div><div className="muted tiny">Your status</div><div className="strong">{userIn ? userStage : 'Not in it'}</div></div>
            {userIn && <div><div className="muted tiny">Prize money</div><div className="big">{money(cl.earnings[game.userClubId] ?? 0)}</div></div>}
          </div>
        </section>

        <div className="tabs">
          {([['table', 'Table'], ['matchdays', 'Matchdays'], ['bracket', 'Bracket'], ['mine', userIn ? 'Your matches' : 'Knockout results'], ['scorers', 'Scorers'], ['history', 'Past winners']] as [Tab, string][])
            .map(([k, l]) => <button key={k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{l}</button>)}
        </div>

        {tab === 'table' && (
          <section className="panel">
            <div className="panel-head">
              <h3>League phase</h3>
              <span className="muted small">1-{cfg.directToR16}: round of 16 · {cfg.directToR16 + 1}-{cfg.playoffTo}: play-offs · {cfg.playoffTo + 1}-{cl.clubs.length}: out</span>
            </div>
            <table className="table league">
              <thead><tr><th>#</th><th className="left">Club</th><th>P</th><th>W</th><th>D</th><th>L</th><th>GF</th><th>GA</th><th>GD</th><th>Pts</th><th title="Position in its own league">Dom.</th></tr></thead>
              <tbody>
                {table.map((r, i) => (
                  <tr key={r.clubId} className={`${r.clubId === game.userClubId ? 'me' : ''} ${i < cfg.directToR16 ? 'zone-ucl' : i < cfg.playoffTo ? 'zone-uel' : 'zone-out'}`}>
                    <td>{i + 1}</td>
                    <td className="left"><ClubCell game={game} id={r.clubId} /></td>
                    <td>{r.p}</td><td>{r.w}</td><td>{r.d}</td><td>{r.l}</td><td>{r.gf}</td><td>{r.ga}</td>
                    <td>{r.gd > 0 ? `+${r.gd}` : r.gd}</td><td className="strong">{r.pts}</td>
                    <td className="muted small">{domestic.has(r.clubId) ? ordinal(domestic.get(r.clubId)!) : '–'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        )}

        {tab === 'matchdays' && (
          <div className="europe-grid">
            <section className="panel">
              <div className="panel-head">
                <h3>Matchday {leagueMd} · {shortDate(cl.fixtures.find((f) => f.stage === 'league' && f.matchday === leagueMd)?.date ?? '')}</h3>
                <div className="segmented">
                  {Array.from({ length: mds }, (_, i) => i + 1).map((m) => (
                    <button key={m} className={leagueMd === m ? 'on' : ''} onClick={() => setMd(m)}>{m}</button>
                  ))}
                </div>
              </div>
              <div className="results">
                {cl.fixtures.filter((f) => f.stage === 'league' && f.matchday === leagueMd).map((f) => <ResultLine key={f.id} game={game} f={f} />)}
              </div>
            </section>
            <section className="panel">
              <h3>Pots</h3>
              <div className="pots">
                {cl.pots.map((pot, i) => (
                  <div key={i}>
                    <div className="group-label">Pot {i + 1}</div>
                    {pot.map((id) => <div key={id} className="small"><ClubCell game={game} id={id} bold={id === game.userClubId} /></div>)}
                  </div>
                ))}
              </div>
            </section>
          </div>
        )}

        {tab === 'bracket' && (
          <section className="panel">
            {!cl.rank && <p className="muted">The knockout draw happens after matchday {mds}. Top {cfg.directToR16} go straight to the round of 16; {cfg.directToR16 + 1}th-{cfg.playoffTo}th meet in two-legged play-offs.</p>}
            <div className="bracket">
              {stages.map((st) => {
                const ties = cl.ties.filter((t) => t.stage === st).sort((a, b) => a.order - b.order);
                return (
                  <div key={st} className="bracket-col">
                    <div className="group-label">{STAGE_LABEL[st]}</div>
                    {ties.length === 0 && <div className="muted tiny">To be decided</div>}
                    {ties.map((t) => <TieCard key={t.id} game={game} cl={cl} tie={t} />)}
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {tab === 'mine' && (
          <div className="europe-grid">
            {userIn && (
              <section className="panel">
                <h3>Your {cfg.name}</h3>
                <div className="results">
                  {mineFx.map((f) => (
                    <div key={f.id}>
                      <div className="muted tiny">{strip(slotLabel(f.slot, comp))}</div>
                      <ResultLine game={game} f={f} />
                    </div>
                  ))}
                </div>
                {cl.rank && <p className="muted small">League phase: finished {ordinal(cl.rank[game.userClubId])}.</p>}
              </section>
            )}
            <section className="panel">
              <h3>Knockout results</h3>
              <div className="results">
                {cl.fixtures.filter((f) => f.stage !== 'league').sort((a, b) => a.date.localeCompare(b.date)).map((f) => (
                  <div key={f.id}>
                    <ResultLine game={game} f={f} />
                  </div>
                ))}
                {cl.fixtures.every((f) => f.stage === 'league') && <p className="muted small">No knockout games yet.</p>}
              </div>
            </section>
          </div>
        )}

        {tab === 'scorers' && (
          <section className="panel">
            <h3>Top scorers</h3>
            {scorers.length === 0 && <p className="muted">No goals yet.</p>}
            <div className="leaders">
              {scorers.map(({ p, s: st }, i) => {
                const c = game.clubs[p.clubId];
                return (
                  <div key={p.id} className={`leader ${p.clubId === game.userClubId ? 'me' : ''}`}>
                    <span className="muted">{i + 1}</span>
                    <PlayerPhoto src={p.img} name={p.name} size={26} />
                    <span className="grow"><PlayerLink game={game} pid={p.id} /></span>
                    {c && <ClubCell game={game} id={c.id} />}
                    <span className="muted small">{st.assists} ast · {st.apps} apps</span>
                    <span className="strong">{st.goals}</span>
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {tab === 'history' && (
          <section className="panel">
            <h3>Past winners in this save</h3>
            {history.length === 0 && <p className="muted">No {cfg.name} finished in this save yet.</p>}
            <div className="leaders">
              {history.map((h) => (
                <div key={h.season} className="leader">
                  <span className="muted small">{seasonLabel(h.season)}</span>
                  <ClubCell game={game} id={h.winner} bold />
                  <span className="muted small grow">beat {game.clubs[h.runnerUp]?.shortName}</span>
                  {h.userStage && <span className="small">You: {h.userStage}</span>}
                </div>
              ))}
            </div>
          </section>
        )}
      </div>
    </Layout>
  );
}
