// Records for this save, your club's trophy cabinet, your manager profile and the awards history.
import { useMemo, useState } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { Layout } from '../components/Layout';
import { ClubLink, PlayerLink } from '../components/Links';
import { allTimeTotals, clubTrophies, liveManager, liveRecords, trophyCounts } from '../engine/history';
import { isSuperCup } from '../engine/cups';
import { LEAGUE_INFO, TOP_LEAGUES, leagueName } from '../engine/leagues';
import { ordinal } from '../engine/season';
import type { GameState, RunRef, SeasonAwards } from '../engine/types';
import { useGame, useStore } from '../store/gameStore';
import { seasonLabel } from '../ui/format';
import { ResultLine } from './ClubPage';

type Tab = 'records' | 'cabinet' | 'manager' | 'awards';

function Runs({ game, runs, label }: { game: GameState; runs: RunRef[]; label: string }) {
  return (
    <div className="leaders">
      {runs.length === 0 && <div className="muted small">Nothing yet.</div>}
      {runs.map((r, i) => (
        <div key={i} className="leader">
          <span className="muted">{i + 1}</span>
          <span className="grow"><ClubLink game={game} id={r.clubId} badge size={16} /> <span className="muted small">{leagueName(r.league)} {seasonLabel(r.season)}</span></span>
          <span className="strong">{r.n}</span><span className="muted small">{label}</span>
        </div>
      ))}
    </div>
  );
}

export function TotsCard({ game, xi }: { game: GameState; xi: number[] }) {
  const rows = [xi.slice(8, 11), xi.slice(5, 8), xi.slice(1, 5), xi.slice(0, 1)];
  return (
    <div className="tots">
      {rows.map((row, i) => (
        <div key={i} className="tots-row">
          {row.map((pid) => {
            const p = game.players[pid];
            return (
              <div key={pid} className="tots-card">
                <div><PlayerLink game={game} pid={pid} /></div>
                <div className="muted">{p ? <ClubLink game={game} id={p.clubId} /> : ''}</div>
              </div>
            );
          })}
        </div>
      ))}
    </div>
  );
}

export function PotyList({ game, aw }: { game: GameState; aw: SeasonAwards }) {
  return (
    <div className="leaders">
      {aw.poty.map((x, i) => (
        <div key={x.pid} className="leader">
          <span className={i === 0 ? 'strong' : 'muted'}>{i + 1}</span>
          <span className="grow"><PlayerLink game={game} pid={x.pid} /> <span className="muted small">{x.note}</span></span>
          <ClubLink game={game} id={x.clubId} badge size={16}><span /></ClubLink>
        </div>
      ))}
    </div>
  );
}

export function Records() {
  const game = useGame();
  const rev = useStore((s) => s.rev);
  const loc = useLocation();
  const [tab, setTab] = useState<Tab>(loc.pathname === '/manager' ? 'manager' : 'records');
  const [awSeason, setAwSeason] = useState<number | null>(null);
  const data = useMemo(() => {
    void rev;
    if (!game) return null;
    const totals = allTimeTotals(game);
    return {
      rec: liveRecords(game),
      goals: [...totals].sort((a, b) => b.goals - a.goals || a.apps - b.apps).slice(0, 15),
      assists: [...totals].sort((a, b) => b.assists - a.assists || a.apps - b.apps).slice(0, 15),
      apps: [...totals].sort((a, b) => b.apps - a.apps).slice(0, 15),
      counts: trophyCounts(game).slice(0, 12),
      mgr: liveManager(game),
    };
  }, [game, rev]);
  if (!game || !data) return <Navigate to="/" replace />;
  const { rec, mgr } = data;
  const cabinet = clubTrophies(game, game.userClubId);
  const awards = [...(game.awardsHistory ?? [])].sort((a, b) => b.season - a.season);
  const aw = awards.find((a) => a.season === awSeason) ?? awards[0];
  const winPct = mgr.games ? (100 * mgr.w) / mgr.games : 0;

  const totalsList = (rows: typeof data.goals, key: 'goals' | 'assists' | 'apps') => (
    <div className="leaders">
      {rows.filter((r) => r[key] > 0).map((r, i) => {
        const p = game.players[r.pid];
        return (
          <div key={r.pid} className={`leader ${p?.clubId === game.userClubId ? 'me' : ''}`}>
            <span className="muted">{i + 1}</span>
            <span className="grow"><PlayerLink game={game} pid={r.pid} /> {p && <span className="muted small"><ClubLink game={game} id={p.clubId} /></span>}</span>
            <span className="muted small">{key === 'apps' ? `${r.goals} gls` : `${r.apps} apps`}</span>
            <span className="strong">{r[key]}</span>
          </div>
        );
      })}
    </div>
  );

  return (
    <Layout>
      <div className="page wide">
        <div className="tabs">
          {([['records', 'Records'], ['cabinet', 'Trophy cabinet'], ['manager', 'Manager'], ['awards', 'Awards']] as [Tab, string][])
            .map(([k, l]) => <button key={k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{l}</button>)}
        </div>

        {tab === 'records' && (
          <>
            <p className="muted small">All seven leagues and the three European competitions, this save only (the season in progress included). Goals, assists and appearances count every competition.</p>
            <div className="europe-grid three">
              <section className="panel"><h3>Top scorers</h3>{totalsList(data.goals, 'goals')}</section>
              <section className="panel"><h3>Most assists</h3>{totalsList(data.assists, 'assists')}</section>
              <section className="panel"><h3>Most appearances</h3>{totalsList(data.apps, 'apps')}</section>
            </div>
            <div className="europe-grid three">
              <section className="panel">
                <h3>Biggest wins</h3>
                <div className="honours">{rec.biggestWins.map((r, i) => <div key={i}><ResultLine game={game} r={r} /></div>)}</div>
                {rec.biggestWins.length === 0 && <p className="muted small">Nothing yet.</p>}
              </section>
              <section className="panel"><h3>Longest unbeaten runs</h3><Runs game={game} runs={rec.longestUnbeaten} label="games" /></section>
              <section className="panel"><h3>Longest winning runs</h3><Runs game={game} runs={rec.longestWinning} label="wins" /></section>
            </div>
            <section className="panel">
              <h3>Most trophies</h3>
              {data.counts.length === 0 && <p className="muted small">The first champions are crowned at the end of this season.</p>}
              <table className="data-table">
                <thead><tr><th className="left">Club</th><th>League titles</th><th>Champions Leagues</th><th>Europa Leagues</th><th>Conference Leagues</th><th title="FA Cup, League Cup, Copa del Rey, Coppa Italia, DFB-Pokal, Coupe de France, KNVB Beker, Taça de Portugal">Domestic cups</th><th title="Community Shield, Supercopa, Supercoppa, DFL-Supercup, Trophée des Champions, Johan Cruijff Schaal, Supertaça, UEFA Super Cup">Super cups</th><th>Club World Cups</th><th>Total</th></tr></thead>
                <tbody>
                  {data.counts.map((c) => (
                    <tr key={c.clubId} className={c.clubId === game.userClubId ? 'me' : ''}>
                      <td className="left"><ClubLink game={game} id={c.clubId} badge size={16} /></td><td>{c.league}</td><td>{c.cl}</td><td>{c.other.uel ?? 0}</td><td>{c.other.uecl ?? 0}</td><td>{Object.entries(c.other).filter(([k]) => k !== 'uel' && k !== 'uecl' && !isSuperCup(k)).reduce((n, [, v]) => n + (v ?? 0), 0)}</td><td>{Object.entries(c.other).filter(([k]) => isSuperCup(k) && k !== 'cwc').reduce((n, [, v]) => n + (v ?? 0), 0)}</td><td>{c.other.cwc ?? 0}</td><td className="strong">{c.total}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="muted tiny">Runs count league games within one season.</p>
            </section>
          </>
        )}

        {tab === 'cabinet' && (
          <section className="panel">
            <h3>{game.clubs[game.userClubId].name}: trophy cabinet</h3>
            {cabinet.length === 0 && <p className="muted">Empty so far. Win the league, a cup or a European trophy to fill it.</p>}
            <div className="honours">{cabinet.map((t, i) => <div key={i}>🏆 <b>{t.title}</b> <span className="muted">{seasonLabel(t.season)}</span></div>)}</div>
          </section>
        )}

        {tab === 'manager' && (
          <>
            <section className="panel">
              <h3>Manager profile</h3>
              <div className="profile-ratings">
                <div><div className="muted tiny">REPUTATION</div><div className="big">{mgr.reputation.toFixed(1)}</div></div>
                <div><div className="muted tiny">GAMES</div><div className="big">{mgr.games}</div></div>
                <div><div className="muted tiny">WON</div><div className="big good-text">{mgr.w}</div></div>
                <div><div className="muted tiny">DRAWN</div><div className="big">{mgr.d}</div></div>
                <div><div className="muted tiny">LOST</div><div className="big bad-text">{mgr.l}</div></div>
                <div><div className="muted tiny">WIN %</div><div className="big">{winPct.toFixed(1)}</div></div>
                <div><div className="muted tiny">TROPHIES</div><div className="big">{mgr.trophies.length}</div></div>
              </div>
              <p className="muted small">
                League and European games. Reputation goes up for trophies and for beating the board's target, down for missing it and for sackings.
                {game.mode === 'career' && ' After a sacking, job offers come from clubs around your reputation.'}
                {mgr.sackings > 0 && ` Sacked ${mgr.sackings} time${mgr.sackings === 1 ? '' : 's'}.`}
              </p>
            </section>
            <div className="europe-grid">
              <section className="panel">
                <h3>Seasons</h3>
                {mgr.seasons.length === 0 && <p className="muted small">Your first season is still under way.</p>}
                <table className="data-table">
                  <thead><tr><th className="left">Season</th><th className="left">Club</th><th>Finish</th><th>Target</th><th>W-D-L</th><th className="left">Board verdict</th></tr></thead>
                  <tbody>
                    {[...mgr.seasons].reverse().map((s) => (
                      <tr key={s.season}>
                        <td className="left">{seasonLabel(s.season)}</td>
                        <td className="left"><ClubLink game={game} id={s.clubId} badge size={16} /></td>
                        <td>{ordinal(s.pos)}</td><td>{ordinal(s.expected)}</td><td>{s.w}-{s.d}-{s.l}</td>
                        <td className={`left small ${s.tone === 'great' || s.tone === 'good' ? 'good-text' : s.tone === 'awful' || s.tone === 'bad' ? 'bad-text' : ''}`}>{s.verdict}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </section>
              <div className="hub-col">
                <section className="panel">
                  <h3>Clubs managed</h3>
                  {mgr.spells.map((s, i) => (
                    <div key={i} className="small"><ClubLink game={game} id={s.clubId} badge size={16} /> <span className="muted">{seasonLabel(s.from)} - {s.to === null ? 'now' : seasonLabel(s.to)}</span></div>
                  ))}
                </section>
                <section className="panel">
                  <h3>Trophies</h3>
                  {mgr.trophies.length === 0 && <p className="muted small">None yet.</p>}
                  {mgr.trophies.map((t, i) => <div key={i} className="small">🏆 {t.title} <span className="muted">{seasonLabel(t.season)}, {game.clubs[t.clubId]?.shortName}</span></div>)}
                </section>
              </div>
            </div>
          </>
        )}

        {tab === 'awards' && (
          <>
            {!aw && <section className="panel"><p className="muted">Awards are handed out at the end of each season.</p></section>}
            {aw && (
              <>
                <div className="segmented wrap">
                  {awards.map((a) => <button key={a.season} className={a.season === aw.season ? 'on' : ''} onClick={() => setAwSeason(a.season)}>{seasonLabel(a.season)}</button>)}
                </div>
                <section className="panel">
                  <h3>European Player of the Year {seasonLabel(aw.season)}</h3>
                  <PotyList game={game} aw={aw} />
                </section>
                <div className="europe-grid">
                  {TOP_LEAGUES.map((lg) => (
                    <section key={lg} className="panel">
                      <h3>{LEAGUE_INFO[lg].name} Team of the Season</h3>
                      {(aw.tots[lg] ?? []).length === 11 ? <TotsCard game={game} xi={aw.tots[lg]} /> : <p className="muted small">Not enough regulars to pick a full XI.</p>}
                    </section>
                  ))}
                </div>
              </>
            )}
          </>
        )}
      </div>
    </Layout>
  );
}
