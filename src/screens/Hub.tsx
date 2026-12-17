import { useMemo, useState } from 'react';
import { PlayerLink } from '../components/Links';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { FormPills, LeagueTable, TrackerBanner } from '../components/Bits';
import { Kit } from '../components/Kit';
import { Layout } from '../components/Layout';
import { Badge, PlayerPhoto } from '../components/Media';
import { Pitch } from '../components/Pitch';
import { aiPickTeam } from '../engine/ai';
import { slotRoles } from '../engine/positions';
import { activeEuro, clStageReached, clTable, compOf, euroCfg, euroState } from '../engine/europe';
import { CompTag } from '../components/CompTag';
import { compShort } from '../engine/comps';
import { activeCups, cupCfg, cupEntryNote, cupOpponentInput, cupRoundLabel, cupSlots, cupStageReached, cupState as domCupState, isDomCup, rotationCount } from '../engine/cups';
import { nextUserEvent } from '../engine/game';
import { PredictionsCard } from '../components/Predictions';
import { BoardMeetingModal } from '../components/BoardMeeting';
import { LEAGUE_INFO, clubStanding, hasPlayoff, leagueName, leagueScorers, otherLeagues, relegationSpots, tableOf } from '../engine/leagues';
import { CL, UECL, UEL } from '../engine/config';
import { leagueTable, mainLeague, ordinal, squadOf, userSetupProblems } from '../engine/season';
import { currentWindow, windowLabel } from '../engine/transfers';
import type { Competition, CupRoundId, GameState, PlayerState } from '../engine/types';
import { useGame, useStore } from '../store/gameStore';
import { startSim } from '../store/simRunner';
import { openAlerts, resolveAlert } from '../engine/alerts';
import { isRival, managerOf, managerPref } from '../engine/managers';
import { SIM_TARGETS } from '../engine/sim';
import type { SimTarget } from '../engine/sim';
import { money, seasonLabel, shortDate } from '../ui/format';

function surname(name: string): string {
  const parts = name.split(' ');
  return parts.length > 1 ? parts.slice(1).join(' ') : name;
}

function NextMatch({ game }: { game: GameState }) {
  const navigate = useNavigate();
  const quickSim = useStore((s) => s.quickSim);
  const [errors, setErrors] = useState<string[] | null>(null);
  const [busy, setBusy] = useState(false);
  const rev = useStore((s) => s.rev);
  const ev = useMemo(() => { void rev; return nextUserEvent(game); }, [game, rev]);
  const table = useMemo(() => { void rev; return leagueTable(game); }, [game, rev]);
  const cupState = ev?.kind === 'cup' && (ev.comp === 'ucl' || ev.comp === 'uel' || ev.comp === 'uecl') ? euroState(game, ev.comp) : null;
  const clRows = useMemo(() => { void rev; return cupState ? clTable(cupState) : []; }, [cupState, rev]);
  const oppXi = useMemo(() => {
    void rev;
    if (!ev) return null;
    const f = ev.fixture;
    const oppId = f.home === game.userClubId ? f.away : f.home;
    // domestic cups: the generated lower-league sides, and the AI's rotated cup XI
    if (ev.kind === 'cup' && isDomCup(ev.comp)) {
      const input = cupOpponentInput(game, ev.comp, ev.fixture, oppId);
      return { oppId, formation: input.formation, style: game.clubs[oppId].minnow ? 'cup underdog' : 'cup', players: input.xi.map((p) => (p ? { name: p.name, ovr: p.ovr } : null)) };
    }
    const comp: Competition = ev.kind === 'cup' ? ev.comp : 'league';
    const pick = aiPickTeam(squadOf(game, oppId).filter((p) => p.loanFrom !== game.userClubId), game.clubs[oppId].reputation, game.clubs[game.userClubId].reputation, f.home === oppId, undefined, comp, managerPref(game, oppId));
    return {
      oppId, formation: pick.setup.formation, style: pick.style,
      players: pick.setup.lineup.map((id) => (id != null && game.players[id] ? { name: game.players[id].name, ovr: game.players[id].ovr } : null)),
    };
  }, [game, ev, rev]);
  if (!ev || !oppXi) return null;
  const f = ev.fixture;
  const domCup = ev.kind === 'cup' && isDomCup(ev.comp) ? domCupState(game, ev.comp) : null;
  const isCl = ev.kind === 'cup';
  const comp: Competition = ev.kind === 'cup' ? ev.comp : 'league';
  const home = game.clubs[f.home];
  const away = game.clubs[f.away];
  const opp = game.clubs[oppXi.oppId];
  const oppRow = table.find((r) => r.clubId === opp.id);
  const oppPos = table.findIndex((r) => r.clubId === opp.id) + 1;
  const clPos = clRows.findIndex((r) => r.clubId === opp.id) + 1;
  const oppHome = isCl ? clubStanding(game, opp.id) : null;
  const oppHomeAny = clubStanding(game, opp.id);
  const cupRotation = domCup && cupSlots(domCup.comp)[ev.kind === 'cup' ? ev.fixture.slot : 0]?.round.rotate
    ? rotationCount(opp.reputation, game.clubs[game.userClubId].reputation) : 0;
  const problems = userSetupProblems(game, comp);
  const roles = slotRoles(oppXi.formation);
  const legSource = cupState ?? domCup;
  const firstLeg = ev.kind === 'cup' && ev.fixture.leg === 2 && legSource
    ? legSource.fixtures.find((x) => x.tieId === ev.fixture.tieId && x.leg === 1) : undefined;

  return (
    <section className={`panel next-match ${isCl ? `ucl comp-${comp}` : ''}`}>
      <div className="panel-head">
        <h3><CompTag comp={comp} /> Next match · {ev.label.split(' · ').slice(1).join(' · ')}</h3>
        <span className="muted small">{shortDate(ev.date)}</span>
      </div>
      <div className="fixture-line">
        <div className="fx-team">
          <Badge src={home.badge} name={home.shortName} clubId={home.id} size={52} />
          <Kit clubId={home.id} shortName={home.shortName} size={34} />
          <div className="strong">{home.shortName}</div>
        </div>
        <div className="fx-vs">{ev.kind === 'cup' && ev.fixture.neutral ? (ev.fixture.stage === 'final' ? 'Final' : 'Neutral') : 'vs'}</div>
        <div className="fx-team">
          <Badge src={away.badge} name={away.shortName} clubId={away.id} size={52} />
          <Kit clubId={away.id} shortName={away.shortName} size={34} />
          <div className="strong">{away.shortName}</div>
        </div>
      </div>
      <div className="opp-info">
        {opp.minnow ? (
          <div><span className="muted small">Opponent</span> <b>{opp.name}</b> · lower-league club · rating {opp.reputation.toFixed(0)}</div>
        ) : domCup ? (
          <>
            <div><span className="muted small">Opponent</span> <b>{opp.shortName}</b> · {oppHomeAny && oppHomeAny.played > 0 ? `${ordinal(oppHomeAny.pos)} in ${leagueName(oppHomeAny.league)}` : leagueName(opp.league)} · rep {opp.reputation.toFixed(1)}</div>
            {cupRotation > 0 && <div className="muted small">Expect {cupRotation} of their regulars to be rested.</div>}
          </>
        ) : isCl ? (
          <>
            <div>
              <span className="muted small">Opponent</span> <b>{opp.shortName}</b> · {oppHome && oppHome.played > 0 ? `${ordinal(oppHome.pos)} in ${leagueName(oppHome.league)}` : leagueName(opp.league)} · rep {opp.reputation.toFixed(1)}
              {clPos > 0 && ev.kind === 'cup' && ev.fixture.stage === 'league' ? ` · ${ordinal(clPos)} in the league phase` : ''}
            </div>
            {oppHome && oppHome.played > 0 && (
              <div><span className="muted small">League form</span> <FormPills form={tableOf(game, oppHome.league).find((r) => r.clubId === opp.id)?.form ?? []} /></div>
            )}
          </>
        ) : (
          <>
            <div><span className="muted small">Opponent</span> <b>{opp.shortName}</b> · {ordinal(oppPos)} · rep {opp.reputation.toFixed(1)}</div>
            <div><span className="muted small">Form</span> <FormPills form={oppRow?.form ?? []} /></div>
          </>
        )}
        {firstLeg && (
          <div><span className="muted small">First leg</span> {game.clubs[firstLeg.home].shortName} {firstLeg.hg}-{firstLeg.ag} {game.clubs[firstLeg.away].shortName}</div>
        )}
        {(() => {
          const m = managerOf(game, opp.id);
          if (!m) return null;
          const n = m.h2h.w + m.h2h.d + m.h2h.l;
          return <div className="small"><span className="muted small">Manager</span> <Link to={`/manager/${m.id}`} className="name-link">{m.name}</Link>{isRival(m) ? <span className="status warn"> your rival</span> : null}{n ? <span className="muted small"> · you {m.h2h.l}-{m.h2h.d}-{m.h2h.w} against him</span> : null}</div>;
        })()}
        <div className="muted small">Likely {oppXi.formation}, {oppXi.style} approach</div>
      </div>
      <Pitch
        compact
        formation={oppXi.formation}
        slots={oppXi.players.map((p, i) => ({ role: roles[i], label: p ? surname(p.name) : '—', sub: p ? String(p.ovr) : undefined, empty: !p }))}
      />
      {problems.length > 0 && (
        <div className="alert warn">
          {problems.map((p) => <div key={p}>{p}</div>)}
          <Link to="/squad">Fix in Squad &amp; Tactics →</Link>
        </div>
      )}
      {errors && <div className="alert bad">{errors.map((e) => <div key={e}>{e}</div>)}</div>}
      <div className="row gap">
        <Link className="btn" to="/squad">Squad &amp; Tactics</Link>
        <button className="btn primary grow" disabled={busy} onClick={() => navigate('/match')}>Play match</button>
        <button
          className="btn ghost"
          disabled={busy}
          title="Simulate instantly. Your assistant makes substitutions."
          onClick={async () => {
            setBusy(true);
            const err = await quickSim();
            setBusy(false);
            setErrors(err);
            const g = useStore.getState().game;
            if (!err && g && (g.phase === 'seasonEnd' || g.phase === 'sacked' || g.phase === 'gameOver')) navigate('/season-end');
          }}
        >
          Quick sim
        </button>
      </div>
      <SimControls disabled={busy} />
    </section>
  );
}

/** "Sim to…": pick a target and play the matches in the background (store/simRunner.ts). */
function SimControls({ disabled }: { disabled: boolean }) {
  const [target, setTarget] = useState<SimTarget>('week');
  return (
    <span className="sim-controls">
      <select value={target} onChange={(e) => setTarget(e.target.value as SimTarget)} aria-label="Sim to">
        {SIM_TARGETS.filter((t) => t.id !== 'match').map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
      </select>
      <button className="btn ghost" disabled={disabled} title="Play your matches one after another (your assistant picks the subs) until the target or something needs you." onClick={() => startSim(target)}>
        Sim to…
      </button>
    </span>
  );
}

function LastRound({ game }: { game: GameState }) {
  const lm = game.lastMatch;
  if (!lm) return null;
  const res = [{ home: lm.home, away: lm.away, hg: lm.hg, ag: lm.ag, pens: lm.pens ?? null }, ...lm.roundResults];
  return (
    <section className="panel">
      <h3><CompTag comp={lm.comp} /> Latest results{lm.label ? ` · ${lm.label.split(' · ').slice(1).join(' · ')}` : ''}</h3>
      <div className="results">
        {res.map((r) => {
          const h = game.clubs[r.home];
          const a = game.clubs[r.away];
          const mine = r.home === game.userClubId || r.away === game.userClubId;
          return (
            <div key={`${r.home}-${r.away}`} className={`result-row ${mine ? 'me' : ''}`}>
              <span className="rr-team right">{h.shortName} <Badge src={h.badge} name={h.shortName} clubId={h.id} size={16} /></span>
              <span className="rr-score">{r.hg} - {r.ag}{r.pens ? <span className="tiny"> ({r.pens[0]}-{r.pens[1]}p)</span> : null}</span>
              <span className="rr-team"><Badge src={a.badge} name={a.shortName} clubId={a.id} size={16} /> {a.shortName}</span>
            </div>
          );
        })}
      </div>
    </section>
  );
}

interface CalendarRow {
  id: string;
  date: string;
  home: number;
  away: number;
  hg: number;
  ag: number;
  played: boolean;
  pens: [number, number] | null;
  neutral: boolean;
  ucl: boolean;
  comp: Competition;
  tag: string;
  next: boolean;
}

/** League, European and cup fixtures for your club, in date order, around today. */
function userCalendar(game: GameState): CalendarRow[] {
  const me = game.userClubId;
  const ev = nextUserEvent(game);
  const rows: CalendarRow[] = [];
  for (const f of game.fixtures) {
    if (f.home !== me && f.away !== me) continue;
    rows.push({ id: f.id, date: f.date, home: f.home, away: f.away, hg: f.hg, ag: f.ag, played: f.played, pens: null, neutral: false, ucl: false, comp: 'league', tag: `R${f.round + 1}`, next: ev?.fixture.id === f.id });
  }
  for (const cl of activeEuro(game)) {
    const comp = compOf(cl);
    const short = comp === 'ucl' ? 'CL' : comp === 'uel' ? 'EL' : 'ECL';
    for (const f of cl.fixtures) {
      if (f.home !== me && f.away !== me) continue;
      const tag = f.stage === 'league' ? `${short}${f.matchday}` : f.stage === 'final' ? `${short} F` : `${short} ${f.stage.toUpperCase()}`;
      rows.push({ id: f.id, date: f.date, home: f.home, away: f.away, hg: f.hg, ag: f.ag, played: f.played, pens: f.pens, neutral: f.neutral, ucl: true, comp, tag, next: ev?.fixture.id === f.id });
    }
  }
  for (const cup of activeCups(game)) {
    const short = cup.comp === 'fac' ? 'FA' : cup.comp === 'efl' ? 'LC' : compShort(cup.comp);
    for (const f of cup.fixtures) {
      if (f.home !== me && f.away !== me) continue;
      const st = f.stage === 'final' ? 'F' : f.stage === 'sf' ? `SF${f.leg || ''}` : f.stage === 'qf' ? 'QF' : f.stage.replace('r', 'R');
      rows.push({ id: f.id, date: f.date, home: f.home, away: f.away, hg: f.hg, ag: f.ag, played: f.played, pens: f.pens, neutral: f.neutral, ucl: true, comp: cup.comp, tag: `${short} ${st}`, next: ev?.fixture.id === f.id });
    }
  }
  rows.sort((a, b) => a.date.localeCompare(b.date));
  const nextIdx = Math.max(0, rows.findIndex((r) => !r.played));
  return rows.slice(Math.max(0, nextIdx - 3), nextIdx + 5);
}

function ClCard({ game }: { game: GameState }) {
  const rev = useStore((s) => s.rev);
  const cl = useMemo(() => { void rev; return activeEuro(game).find((x) => x.clubs.includes(game.userClubId)) ?? null; }, [game, rev]);
  const rows = useMemo(() => { void rev; return cl ? clTable(cl) : []; }, [cl, rev]);
  if (!cl) return null;
  const comp = compOf(cl);
  const cfg = euroCfg(comp);
  const pos = rows.findIndex((r) => r.clubId === game.userClubId) + 1;
  const row = rows[pos - 1];
  const stage = clStageReached(cl, game.userClubId);
  const earned = cl.earnings[game.userClubId] ?? 0;
  return (
    <Link to={`/europe?comp=${comp}`} className={`panel ucl-card comp-${comp}`}>
      <div className="panel-head">
        <h3><CompTag comp={comp} /> {cfg.name}</h3>
        <span className="muted small">Prize money {money(earned)}</span>
      </div>
      {!cl.rank ? (
        <div>League phase: <b>{ordinal(pos)}</b> of {cl.clubs.length} · {row.p} played, {row.pts} pts <span className="muted small">(top {cfg.directToR16} go straight to the last 16, {cfg.directToR16 + 1}th-{cfg.playoffTo}th to the play-offs)</span></div>
      ) : (
        <div>{stage}</div>
      )}
    </Link>
  );
}

/** Where you stand in the domestic cups. */
function CupsCard({ game }: { game: GameState }) {
  // the cups the user is in (or will enter)
  const cups = activeCups(game).filter((c) => c.entered.includes(game.userClubId) || cupEntryNote(game, c, game.userClubId));
  if (!cups.length) return null;
  return (
    <section className="panel">
      <div className="panel-head">
        <h3>Cups</h3>
        <Link className="small" to="/cups">Draws & results →</Link>
      </div>
      <div className="cup-status">
        {cups.map((cup) => {
          const stage = cupStageReached(cup, game.userClubId);
          const next = cup.fixtures.filter((f) => !f.played && (f.home === game.userClubId || f.away === game.userClubId)).sort((a, b) => a.date.localeCompare(b.date))[0];
          const opp = next ? game.clubs[next.home === game.userClubId ? next.away : next.home] : null;
          return (
            <Link key={cup.comp} to={`/cups?cup=${cup.comp}`} className="small">
              <CompTag comp={cup.comp} /> {cupCfg(cup.comp).name}:{' '}
              {cup.winner === game.userClubId ? <b className="good-text">Winners! 🏆</b>
                : next && opp ? <>{cupRoundLabel(cup.comp, next.stage as CupRoundId)} v <b>{opp.shortName}</b> ({next.neutral ? 'N' : next.home === game.userClubId ? 'H' : 'A'}), {shortDate(next.date).split(' ').slice(0, 3).join(' ')}</>
                  : <span className="muted">{stage ?? cupEntryNote(game, cup, game.userClubId) ?? 'Not in it'}{cup.winner ? ` · won by ${game.clubs[cup.winner]?.shortName}` : ''}</span>}
            </Link>
          );
        })}
      </div>
    </section>
  );
}

function Leaders({ game }: { game: GameState }) {
  const rev = useStore((s) => s.rev);
  // Premier League goals and assists only (from the PL fixtures)
  const tallies = useMemo(() => { void rev; return leagueScorers(game.fixtures); }, [game, rev]);
  const top = (key: 'goals' | 'assists') => tallies
    .filter((t) => t[key] > 0 && game.players[t.pid])
    .sort((a, b) => b[key] - a[key] || (key === 'goals' ? b.assists - a.assists : b.goals - a.goals))
    .slice(0, 8);
  const list = (arr: ReturnType<typeof top>, key: 'goals' | 'assists') => (
    <div className="leaders">
      {arr.length === 0 && <div className="muted small">Nothing yet.</div>}
      {arr.map((t, i) => {
        const p: PlayerState = game.players[t.pid];
        const c = game.clubs[p.clubId];
        return (
          <div key={p.id} className={`leader ${p.clubId === game.userClubId ? 'me' : ''}`}>
            <span className="muted">{i + 1}</span>
            <PlayerPhoto src={p.img} name={p.name} size={26} />
            <span className="grow"><PlayerLink game={game} pid={p.id} /></span>
            {c && <Badge src={c.badge} name={c.shortName} clubId={c.id} size={16} />}
            <span className="strong">{t[key]}</span>
          </div>
        );
      })}
    </div>
  );
  return (
    <section className="panel">
      <div className="two-col">
        <div><h3>Top scorers</h3>{list(top('goals'), 'goals')}</div>
        <div><h3>Top assists</h3>{list(top('assists'), 'assists')}</div>
      </div>
    </section>
  );
}

function AroundEurope({ game }: { game: GameState }) {
  const rev = useStore((s) => s.rev);
  const tops = useMemo(() => {
    void rev;
    return otherLeagues(game).map((id) => ({ id, rows: tableOf(game, id).slice(0, 3) }));
  }, [game, rev]);
  if (!game.leagues?.length) return null;
  return (
    <section className="panel">
      <div className="panel-head">
        <h3>Around Europe</h3>
        <Link className="small" to="/leagues">All leagues →</Link>
      </div>
      <div className="around">
        {tops.map(({ id, rows }) => (
          <Link key={id} to={`/leagues/${id}`} className="around-league">
            <div className="group-label">{LEAGUE_INFO[id].name}{rows[0]?.p ? ` · ${rows[0].p} played` : ''}</div>
            {rows.map((r, i) => {
              const c = game.clubs[r.clubId];
              return (
                <div key={r.clubId} className="leader small">
                  <span className="muted">{i + 1}</span>
                  <Badge src={c.badge} name={c.shortName} clubId={c.id} size={16} />
                  <span className="grow">{c.shortName}</span>
                  <span className="strong">{r.pts}</span>
                </div>
              );
            })}
          </Link>
        ))}
      </div>
    </section>
  );
}

function Warnings({ game }: { game: GameState }) {
  const squad = squadOf(game, game.userClubId);
  const tired = game.userSetup.lineup.map((id) => (id != null ? game.players[id] : null))
    .filter((p): p is PlayerState => !!p && p.fitness < 70);
  const expiring = squad.filter((p) => p.contractYears <= 1);
  const injured = squad.filter((p) => p.injuryWeeks > 0);
  const gkId = game.userSetup.lineup[0];
  const noKeeper = gkId != null && game.players[gkId]?.sub !== 'Goalkeeper';
  if (!tired.length && !expiring.length && !injured.length && !noKeeper) return null;
  return (
    <section className="panel">
      <h3>Squad status</h3>
      <ul className="plain">
        {noKeeper && <li className="bad-text">⚠ {game.players[gkId!].name} is in goal but isn't a keeper (−40). Fix it in <Link to="/squad">Squad</Link>.</li>}
        {tired.length > 0 && <li>⚠ {tired.length} starter{tired.length > 1 ? 's' : ''} below 70 fitness: {tired.map((p) => p.name).join(', ')}</li>}
        {injured.length > 0 && <li>✚ Injured: {injured.map((p) => `${p.name} (${p.injuryWeeks} wk)`).join(', ')}</li>}
        {game.mode === 'career' && expiring.length > 0 && (
          <li>✎ {expiring.length} contract{expiring.length > 1 ? 's' : ''} expire this season. Renew them in <Link to="/squad">Squad</Link> or they leave on a free.</li>
        )}
      </ul>
    </section>
  );
}

/** Things waiting for your answer (alerts.ts): contract talks, pre-contract approaches, loans, the board. */
function AlertsCard({ game }: { game: GameState }) {
  const mutate = useStore((s) => s.mutate);
  const list = openAlerts(game);
  if (!list.length) return null;
  return (
    <section className="panel alerts-card">
      <h3>Needs your attention</h3>
      <ul className="plain">
        {list.slice(-6).reverse().map((a) => (
          <li key={a.id} className={a.stop ? 'alert-row urgent' : 'alert-row'}>
            <span className="grow small">{a.text}</span>
            {a.pid != null && game.players[a.pid] && <Link className="btn tiny-btn" to={`/player/${a.pid}#contract`}>Open</Link>}
            {a.kind === 'wages' && <Link className="btn tiny-btn" to="/transfers">Wages</Link>}
            {(a.kind === 'finance' || a.kind === 'sponsor') && <Link className="btn tiny-btn" to="/finances">Finances</Link>}
            <button className="btn tiny-btn ghost" title="Dismiss" onClick={() => mutate((g) => resolveAlert(g, a.id))}>×</button>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function Hub() {
  const game = useGame();
  if (!game) return <Navigate to="/" replace />;
  if (game.start === 'draft' && !game.draft) return <Navigate to="/draft" replace />;
  if (game.phase === 'seasonEnd' || game.phase === 'gameOver') return <Navigate to="/season-end" replace />;
  if (game.phase === 'sacked') return <Navigate to="/sacked" replace />;
  const table = leagueTable(game);
  const w = currentWindow(game);
  const club = game.clubs[game.userClubId];
  return (
    <Layout>
      <div className="hub">
        <div className="hub-col">
          <TrackerBanner game={game} />
          {w && (
            <Link to="/transfers" className="window-banner">
              <b>{windowLabel(w)} is open.</b> It closes with your next league game. Budget available on the Transfers page →
            </Link>
          )}
          <BoardMeetingModal game={game} />
          <AlertsCard game={game} />
          <NextMatch game={game} />
          <ClCard game={game} />
          <CupsCard game={game} />
          <Warnings game={game} />
          <section className="panel">
            <h3>News</h3>
            <ul className="news">
              {game.news.length === 0 && <li className="muted">Welcome to {club.shortName}, boss. The board expects a {ordinal(game.expectedPos)}-place finish in {seasonLabel(game.season)}.</li>}
              {game.news.slice(0, 10).map((n, i) => <li key={i}><span className="muted small">R{n.round}</span> {n.text}</li>)}
            </ul>
          </section>
        </div>
        <div className="hub-col">
          <section className="panel">
            <div className="panel-head">
              <h3>{leagueName(mainLeague(game))} {seasonLabel(game.season)}</h3>
              <span className="muted small">Board target: {game.expectedPos} · <Link to={`/leagues/${mainLeague(game)}`}>Full table →</Link></span>
            </div>
            <LeagueTable rows={table} game={game} relegation={game.relegation}
              ucl={CL.allocation[mainLeague(game)] ?? 0} uel={UEL.allocation[mainLeague(game)] ?? 0} uecl={UECL.allocation[mainLeague(game)] ?? 0}
              relSpots={relegationSpots(mainLeague(game))} playoffSpot={hasPlayoff(mainLeague(game))} />
          </section>
          <AroundEurope game={game} />
        </div>
        <div className="hub-col">
          <PredictionsCard game={game} />
          <LastRound game={game} />
          <Leaders game={game} />
          <section className="panel">
            <h3>Your fixtures</h3>
            <div className="results">
              {userCalendar(game).map((f) => {
                const oppId = f.home === game.userClubId ? f.away : f.home;
                const o = game.clubs[oppId];
                const gf = f.home === game.userClubId ? f.hg : f.ag;
                const ga = f.home === game.userClubId ? f.ag : f.hg;
                const pensWon = f.pens ? (f.home === game.userClubId ? f.pens[0] > f.pens[1] : f.pens[1] > f.pens[0]) : null;
                const res = !f.played ? '' : gf > ga || pensWon === true ? 'W' : gf === ga && pensWon === null ? 'D' : 'L';
                return (
                  <div key={f.id} className={`fixture-row ${f.next ? 'next' : ''} ${f.ucl ? `ucl comp-${f.comp}` : ''}`}>
                    <span className="muted small fx-tag">{f.tag}</span>
                    <span className="muted small">{f.neutral ? 'N' : f.home === game.userClubId ? 'H' : 'A'}</span>
                    <Badge src={o.badge} name={o.shortName} clubId={o.id} size={16} />
                    <span className="grow">{o.shortName}</span>
                    {f.played
                      ? <span className={`pill ${res}`}>{gf}-{ga}{f.pens ? 'p' : ''}</span>
                      : <span className="muted small">{shortDate(f.date).split(' ').slice(0, 3).join(' ')}</span>}
                  </div>
                );
              })}
            </div>
          </section>
        </div>
      </div>
    </Layout>
  );
}
