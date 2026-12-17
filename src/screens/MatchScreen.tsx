import { useEffect, useMemo, useState } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { FitnessBar } from '../components/Bits';
import { Kit } from '../components/Kit';
import { Layout } from '../components/Layout';
import { Badge } from '../components/Media';
import { formatMinute } from '../engine/commentary';
import { DEFAULT_TACTICS } from '../engine/config';
import { SUB_SHORT, effectiveRating } from '../engine/positions';
import type { MatchEvent, MatchResult, Tactics } from '../engine/types';
import { useGame, useStore } from '../store/gameStore';
import { matchRatingClass } from '../ui/format';

const SPEEDS: { label: string; ms: number }[] = [
  { label: '1x', ms: 800 },
  { label: '4x', ms: 200 },
];

const ICON: Partial<Record<MatchEvent['type'], string>> = {
  goal: '⚽', yellow: '🟨', red: '🟥', secondyellow: '🟥', injury: '✚', sub: '⇄', save: '🧤',
  woodwork: '▮', bigmiss: '✗', kickoff: '▶', halftime: '⏸', secondhalf: '▶', fulltime: '■', tactic: '♟', turnover: '↯',
  etbreak: '⏸', extratime: '▶', penalties: '◎', penscore: '⚽', penmiss: '✗',
};

const TACTIC_OPTS: { key: keyof Tactics; label: string; values: string[] }[] = [
  { key: 'mentality', label: 'Mentality', values: ['defensive', 'balanced', 'attacking'] },
  { key: 'pressing', label: 'Pressing', values: ['low', 'mid', 'high'] },
  { key: 'tempo', label: 'Tempo', values: ['slow', 'normal', 'fast'] },
  { key: 'width', label: 'Width', values: ['narrow', 'normal', 'wide'] },
  { key: 'line', label: 'Line', values: ['deep', 'normal', 'high'] },
];

function StatRow({ label, h, a, fmt = (x: number) => String(x) }: { label: string; h: number; a: number; fmt?: (x: number) => string }) {
  const total = h + a || 1;
  return (
    <div className="stat-row">
      <span className="stat-v">{fmt(h)}</span>
      <div className="stat-mid">
        <div className="stat-label">{label}</div>
        <div className="stat-bar"><span style={{ width: `${(100 * h) / total}%` }} /></div>
      </div>
      <span className="stat-v">{fmt(a)}</span>
    </div>
  );
}

export function MatchScreen() {
  const game = useGame();
  const navigate = useNavigate();
  const live = useStore((s) => s.live);
  useStore((s) => s.liveRev);
  const startMatch = useStore((s) => s.startMatch);
  const bumpLive = useStore((s) => s.bumpLive);
  const finishMatch = useStore((s) => s.finishMatch);
  const errors = useStore((s) => s.matchErrors);
  const [speed, setSpeed] = useState(0);
  const [running, setRunning] = useState(false);
  const [panel, setPanel] = useState(false);
  const [subOut, setSubOut] = useState<number | null>(null);
  const [subIn, setSubIn] = useState<number | null>(null);
  const [subMsg, setSubMsg] = useState<string | null>(null);
  const [assistant, setAssistant] = useState(false);
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    if (!game) return;
    // Kicking off lives in the store (it does nothing if a match is already live); any reasons it
    // can't are read back as matchErrors, and cleared on the way out so they don't flash next time.
    startMatch();
    return () => useStore.setState({ matchErrors: null });
  }, [game, startMatch]);

  useEffect(() => {
    if (!running || !live) return;
    const t = setInterval(() => {
      const sim = live.sim;
      sim.step();
      if (sim.isBreak) {
        setRunning(false);
        setPanel(true);
      }
      if (sim.finished) setRunning(false);
      bumpLive();
    }, SPEEDS[speed].ms);
    return () => clearInterval(t);
  }, [running, speed, live, bumpLive]);

  const finished = !!live?.sim.finished;
  const result: MatchResult | null = useMemo(() => (live && finished ? live.sim.result() : null), [live, finished]);

  if (!game) return <Navigate to="/" replace />;
  if (errors) {
    return (
      <Layout>
        <div className="page narrow">
          <section className="panel">
            <h3>Can't kick off yet</h3>
            <div className="alert warn">{errors.map((e) => <div key={e}>{e}</div>)}</div>
            <Link className="btn primary" to="/squad">Go to Squad &amp; Tactics</Link>
          </section>
        </div>
      </Layout>
    );
  }
  if (!live) return <Layout><div className="page"><p className="muted">Preparing match…</p></div></Layout>;

  const { sim, prep } = live;
  const us = prep.userSide;
  const them = (1 - us) as 0 | 1;
  const home = game.clubs[prep.home.clubId];
  const away = game.clubs[prep.away.clubId];
  const [hg, ag] = sim.score;
  const st = sim.stats();
  const phase = sim.phase;
  const minuteLabel = phase === 'pre' ? 'KO' : phase === 'ht' ? 'HT' : phase === 'etbreak' ? 'ET' : phase === 'pens' ? 'PENS'
    : phase === 'ft' ? (sim.penaltyScore ? 'FT (pens)' : sim.inExtraTime ? 'AET' : 'FT') : formatMinute(sim.minute, sim.extra);
  const inPlay = phase === 'first' || phase === 'second' || phase === 'et' || phase === 'pens';
  const agg = sim.aggregate;
  const pensScore = sim.penaltyScore;
  const events = [...sim.events].reverse().filter((e) => e.text);
  const myTactics: Tactics = phase === 'pre' ? prep[us === 0 ? 'home' : 'away'].tactics : sim.tacticsFor(us);

  const kickOff = () => {
    sim.step();
    setRunning(true);
    bumpLive();
  };
  const instant = () => {
    if (phase === 'pre') sim.step();
    sim.runToBreak();
    setRunning(false);
    if (sim.isBreak) setPanel(true);
    bumpLive();
  };
  const resume = () => {
    setPanel(false);
    if (sim.isBreak) sim.step();
    setRunning(true);
    bumpLive();
  };
  const doSub = () => {
    if (subOut == null || subIn == null) return;
    const err = sim.makeSub(us, subOut, subIn);
    setSubMsg(err ?? 'Substitution made.');
    setSubOut(null);
    setSubIn(null);
    bumpLive();
  };
  const setTactic = (key: keyof Tactics, v: string) => {
    sim.setTactics(us, { ...myTactics, [key]: v } as Tactics);
    bumpLive();
  };

  const lineup = (side: 0 | 1) => sim.onPitch(side);

  return (
    <Layout>
      <div className="match-page">
        <section className="panel scoreboard">
          <div className="sb-team">
            <Badge src={home.badge} name={home.shortName} clubId={home.id} size={56} />
            <Kit clubId={home.id} shortName={home.shortName} size={30} />
            <div className="sb-name">{home.shortName}</div>
          </div>
          <div className="sb-center">
            <div className={`sb-label comp-${prep.comp}`}>{prep.label}</div>
            <div className="sb-score">{hg} <span>-</span> {ag}</div>
            <div className={`sb-minute ${inPlay ? 'live' : ''}`}>{minuteLabel}</div>
            {agg && <div className="sb-agg">Aggregate {agg[0]}-{agg[1]}</div>}
            {pensScore && <div className="sb-pens">Penalties {pensScore[0]}-{pensScore[1]}</div>}
            <div className="sb-scorers">
              {sim.events.filter((e) => e.type === 'goal').map((e, i) => (
                <div key={i} className={e.side === 0 ? 'left' : 'right'}>
                  {sim.nameOf(e.pid)} {formatMinute(e.minute, e.extra)}
                </div>
              ))}
            </div>
          </div>
          <div className="sb-team">
            <Badge src={away.badge} name={away.shortName} clubId={away.id} size={56} />
            <Kit clubId={away.id} shortName={away.shortName} size={30} />
            <div className="sb-name">{away.shortName}</div>
          </div>
        </section>

        <div className="match-controls panel">
          {phase === 'pre' && <button className="btn primary" onClick={kickOff}>Kick off</button>}
          {inPlay && (
            <button className="btn" onClick={() => { setRunning((r) => !r); bumpLive(); }}>{running ? 'Pause' : 'Resume'}</button>
          )}
          {phase === 'ht' && <button className="btn primary" onClick={resume}>Start second half</button>}
          {phase === 'etbreak' && <button className="btn primary" onClick={resume}>Start extra time</button>}
          {phase !== 'ft' && (
            <>
              <div className="segmented">
                {SPEEDS.map((s, i) => <button key={s.label} className={speed === i ? 'on' : ''} onClick={() => setSpeed(i)}>{s.label}</button>)}
                <button onClick={instant} title="Jump to the next break (half-time or full-time)">Instant</button>
              </div>
              <button className="btn ghost" onClick={() => { setRunning(false); setPanel((p) => !p); }}>
                {panel ? 'Hide changes' : `Changes (${sim.subsLeft(us)} subs left)`}
              </button>
              <label className="check">
                <input type="checkbox" checked={assistant} onChange={(e) => { setAssistant(e.target.checked); sim.setAi(us, e.target.checked); }} />
                Assistant makes subs
              </label>
            </>
          )}
          {phase === 'ft' && (
            <button className="btn primary" disabled={saving} onClick={async () => {
              setSaving(true);
              await finishMatch();
              const g = useStore.getState().game;
              navigate(g && (g.phase === 'seasonEnd' || g.phase === 'sacked' || g.phase === 'gameOver') ? '/season-end' : '/hub');
            }}>
              {saving ? 'Saving…' : 'Continue (other results & autosave)'}
            </button>
          )}
        </div>

        {panel && phase !== 'ft' && (
          <section className="panel changes">
            <div className="panel-head">
              <h3>{phase === 'ht' ? 'Half-time team talk' : phase === 'etbreak' ? 'Before extra time (one extra sub allowed)' : 'Changes'}</h3>
              <span className="muted small">{sim.subsLeft(us)} substitution{sim.subsLeft(us) === 1 ? '' : 's'} left</span>
            </div>
            <div className="changes-grid">
              <div>
                <div className="group-label">Off</div>
                {lineup(us).map(({ player, role }, i) => player && (
                  <button key={i} className={`pick-row ${subOut === player.id ? 'on' : ''}`} onClick={() => setSubOut(player.id)}>
                    <span className="muted tiny">{role}</span>
                    <span className="grow">{player.name}</span>
                    {player.yellow && <span>🟨</span>}
                    <FitnessBar value={player.fitness} />
                  </button>
                ))}
              </div>
              <div>
                <div className="group-label">On</div>
                {sim.benchFor(us).map((p) => {
                  const outRole = lineup(us).find((x) => x.player?.id === subOut)?.role;
                  return (
                    <button key={p.id} className={`pick-row ${subIn === p.id ? 'on' : ''}`} onClick={() => setSubIn(p.id)}>
                      <span className="muted tiny">{SUB_SHORT[p.sub]}</span>
                      <span className="grow">{p.name}</span>
                      <span className="ovr">{outRole ? Math.round(effectiveRating(p, outRole)) : p.ovr}</span>
                    </button>
                  );
                })}
                <button className="btn primary full" disabled={subOut == null || subIn == null || sim.subsLeft(us) === 0} onClick={doSub}>Make substitution</button>
                {subMsg && <div className="muted small">{subMsg}</div>}
              </div>
              <div>
                <div className="group-label">Tactics</div>
                {TACTIC_OPTS.map((t) => (
                  <div key={t.key} className="tactic-row small">
                    <div className="tactic-label">{t.label}</div>
                    <div className="segmented">
                      {t.values.map((v) => (
                        <button key={v} className={myTactics[t.key] === v ? 'on' : ''} onClick={() => setTactic(t.key, v)}>{v}</button>
                      ))}
                    </div>
                  </div>
                ))}
                <button className="btn ghost small" onClick={() => sim.setTactics(us, { ...DEFAULT_TACTICS })}>Reset to balanced</button>
              </div>
            </div>
          </section>
        )}

        <div className="match-grid">
          <section className="panel commentary">
            <h3>Commentary</h3>
            <div className="feed">
              {events.length === 0 && <div className="muted">The teams are in the tunnel…</div>}
              {events.map((e, i) => (
                <div key={sim.events.length - i} className={`ev ev-${e.type} ${e.side === us ? 'mine' : e.side === them ? 'theirs' : ''}`}>
                  <span className="ev-min">{e.type === 'kickoff' ? '' : formatMinute(e.minute, e.extra)}</span>
                  <span className="ev-icon">{ICON[e.type] ?? '·'}</span>
                  <span className="ev-text">{e.text}</span>
                </div>
              ))}
            </div>
          </section>

          <div className="match-side">
            <section className="panel">
              <h3>Stats</h3>
              <StatRow label="Possession %" h={st.possession[0]} a={st.possession[1]} />
              <StatRow label="Shots" h={st.shots[0]} a={st.shots[1]} />
              <StatRow label="On target" h={st.onTarget[0]} a={st.onTarget[1]} />
              <StatRow label="xG" h={st.xg[0]} a={st.xg[1]} fmt={(x) => x.toFixed(2)} />
              <StatRow label="Corners" h={st.corners[0]} a={st.corners[1]} />
              <StatRow label="Yellow cards" h={st.yellows[0]} a={st.yellows[1]} />
              <StatRow label="Red cards" h={st.reds[0]} a={st.reds[1]} />
            </section>

            <section className="panel">
              <h3>{result ? 'Player ratings' : 'On the pitch'}</h3>
              <div className="two-col">
                {[0, 1].map((side) => (
                  <div key={side}>
                    <div className="group-label">{side === 0 ? home.shortName : away.shortName}</div>
                    {result
                      ? result.players.filter((l) => l.side === side).sort((a, b) => Number(b.started) - Number(a.started) || b.minutes - a.minutes).map((l) => {
                        const p = game.players[l.pid];
                        return (
                          <div key={l.pid} className="mini-player">
                            <span className="grow">{p?.name ?? sim.nameOf(l.pid) ?? l.pid}{l.goals ? ` ⚽${l.goals > 1 ? `×${l.goals}` : ''}` : ''}{l.assists ? ' 🅰' : ''}{l.red ? ' 🟥' : l.yellow ? ' 🟨' : ''}</span>
                            <span className={`mr ${matchRatingClass(l.rating)}`}>{l.rating.toFixed(1)}</span>
                          </div>
                        );
                      })
                      : lineup(side as 0 | 1).map(({ player, role }, i) => (
                        <div key={i} className="mini-player">
                          <span className="muted tiny">{role}</span>
                          <span className="grow">{player ? player.name : <i className="muted">—</i>}{player?.yellow ? ' 🟨' : ''}</span>
                          {player && <FitnessBar value={player.fitness} />}
                        </div>
                      ))}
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
