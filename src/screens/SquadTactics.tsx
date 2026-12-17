import { useMemo, useState } from 'react';
import { PlayerLink } from '../components/Links';
import { Link, Navigate } from 'react-router-dom';
import { FitnessBar, RatingForm, Tip } from '../components/Bits';
import { Kit } from '../components/Kit';
import { Layout } from '../components/Layout';
import { PlayerPhoto } from '../components/Media';
import { Pitch } from '../components/Pitch';
import { SetPiecesPanel } from '../components/SetPiecesPanel';
import { autoPick, isAvailable } from '../engine/ai';
import { BENCH_SIZE, CONTRACTS } from '../engine/config';
import { FORMATION_IDS, SUB_SHORT, fitLevel, greedyAssign, positionPenalty, slotRating, slotRoles } from '../engine/positions';
import { squadOf } from '../engine/season';
import type { CupComp, FormationId, PlayerState, Tactics } from '../engine/types';
import { compShort } from '../engine/comps';
import { useGame, useStore } from '../store/gameStore';
import { ratingClass, weekly } from '../ui/format';

type Sel = { kind: 'xi' | 'bench'; index: number } | null;
type SortKey = 'role' | 'name' | 'pos' | 'age' | 'ovr' | 'pot' | 'fitness' | 'form' | 'contract';

const POS_ORDER = ['GK', 'CB', 'LB', 'RB', 'DM', 'CM', 'AM', 'LM', 'RM', 'LW', 'RW', 'SS', 'CF'];

const TACTIC_ROWS: { key: keyof Tactics; label: string; tip: string; options: { v: string; label: string }[] }[] = [
  {
    key: 'mentality', label: 'Mentality',
    tip: 'Attacking: more chances for you and for them. Defensive: fewer chances at both ends.',
    options: [{ v: 'defensive', label: 'Defensive' }, { v: 'balanced', label: 'Balanced' }, { v: 'attacking', label: 'Attacking' }],
  },
  {
    key: 'pressing', label: 'Pressing',
    tip: 'High: win the ball high for extra chances, but more fatigue and cards. Low: saves legs, cedes possession.',
    options: [{ v: 'low', label: 'Low' }, { v: 'mid', label: 'Mid' }, { v: 'high', label: 'High' }],
  },
  {
    key: 'tempo', label: 'Tempo',
    tip: 'Fast: more chances, but you keep the ball less. Slow: more possession, fewer chances.',
    options: [{ v: 'slow', label: 'Slow' }, { v: 'normal', label: 'Normal' }, { v: 'fast', label: 'Fast' }],
  },
  {
    key: 'width', label: 'Width',
    tip: 'Wide: wingers and full-backs see more of the ball. Narrow: strikers and central players do, and you are harder to break down.',
    options: [{ v: 'narrow', label: 'Narrow' }, { v: 'normal', label: 'Normal' }, { v: 'wide', label: 'Wide' }],
  },
  {
    key: 'line', label: 'Defensive line',
    tip: 'High: squeezes the pitch but gives up big chances to quick, physical forwards. Deep: concedes more shots, but poorer ones.',
    options: [{ v: 'deep', label: 'Deep' }, { v: 'normal', label: 'Normal' }, { v: 'high', label: 'High' }],
  },
];

function surname(name: string): string {
  const parts = name.split(' ');
  return parts.length > 1 ? parts.slice(1).join(' ') : name;
}

function statusOf(p: PlayerState): { text: string; cls: string } | null {
  if (p.injuryWeeks > 0) return { text: `Injured ${p.injuryWeeks}w`, cls: 'bad' };
  if (p.unregistered) return { text: 'Not registered', cls: 'bad' };
  if (p.suspension > 0) return { text: `Suspended ${p.suspension}`, cls: 'bad' };
  if ((p.clSuspension ?? 0) > 0) return { text: `UCL ban ${p.clSuspension}`, cls: 'warn' };
  for (const [c, n] of Object.entries(p.cupBans ?? {})) if (n && n > 0) return { text: `${compShort(c as CupComp)} ban ${n}`, cls: 'warn' };
  if (p.listed) return { text: 'Listed', cls: 'warn' };
  return null;
}

export function SquadTactics() {
  const game = useGame();
  const mutate = useStore((s) => s.mutate);
  const rev = useStore((s) => s.rev);
  const [sel, setSel] = useState<Sel>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: 'role', dir: 1 });

  const squad = useMemo(() => { void rev; return game ? squadOf(game, game.userClubId) : []; }, [game, rev]);

  if (!game) return <Navigate to="/" replace />;
  if (game.start === 'draft' && !game.draft) return <Navigate to="/draft" replace />;
  const setup = game.userSetup;
  const roles = slotRoles(setup.formation);
  const club = game.clubs[game.userClubId];

  const roleOf = (id: number): { label: string; order: number } => {
    const xi = setup.lineup.indexOf(id);
    if (xi >= 0) return { label: roles[xi], order: xi };
    const b = setup.bench.indexOf(id);
    if (b >= 0) return { label: `SUB ${b + 1}`, order: 20 + b };
    return { label: 'RES', order: 40 };
  };

  const assign = (pid: number) => {
    if (!sel) return;
    const p = game.players[pid];
    if (!isAvailable(p)) {
      setMsg(`${p.name} is ${p.injuryWeeks > 0 ? 'injured' : p.unregistered ? 'not registered (only 25 seniors can be)' : 'suspended'} and cannot be selected.`);
      return;
    }
    mutate((g) => {
      const s = g.userSetup;
      const inXi = s.lineup.indexOf(pid);
      const inBench = s.bench.indexOf(pid);
      if (sel.kind === 'xi') {
        const displaced = s.lineup[sel.index];
        if (inXi >= 0) {
          s.lineup[inXi] = displaced;
          s.lineup[sel.index] = pid;
        } else if (inBench >= 0) {
          if (displaced != null) s.bench[inBench] = displaced;
          else s.bench.splice(inBench, 1);
          s.lineup[sel.index] = pid;
        } else {
          s.lineup[sel.index] = pid;
        }
      } else {
        const displaced = s.bench[sel.index];
        if (inXi >= 0) {
          s.lineup[inXi] = displaced ?? null;
          if (sel.index < s.bench.length) s.bench[sel.index] = pid;
          else s.bench.push(pid);
        } else if (inBench >= 0) {
          if (sel.index < s.bench.length) {
            s.bench[inBench] = displaced;
            s.bench[sel.index] = pid;
          }
        } else if (sel.index < s.bench.length) {
          s.bench[sel.index] = pid;
        } else if (s.bench.length < BENCH_SIZE) {
          s.bench.push(pid);
        }
      }
      s.bench = s.bench.filter((x, i, arr) => x != null && arr.indexOf(x) === i && !s.lineup.includes(x));
    });
    setSel(null);
    setMsg(null);
  };

  const clickSlot = (index: number) => {
    if (sel && sel.kind === 'xi' && sel.index !== index) {
      // swap two pitch slots
      mutate((g) => {
        const s = g.userSetup;
        [s.lineup[sel.index], s.lineup[index]] = [s.lineup[index], s.lineup[sel.index]];
      });
      setSel(null);
      return;
    }
    if (sel && sel.kind === 'bench') {
      const benchPid = setup.bench[sel.index];
      if (benchPid != null) {
        assignFromBench(benchPid, index);
        return;
      }
    }
    setSel(sel && sel.kind === 'xi' && sel.index === index ? null : { kind: 'xi', index });
  };

  const assignFromBench = (pid: number, index: number) => {
    mutate((g) => {
      const s = g.userSetup;
      const b = s.bench.indexOf(pid);
      const displaced = s.lineup[index];
      s.lineup[index] = pid;
      if (displaced != null) s.bench[b] = displaced;
      else s.bench.splice(b, 1);
    });
    setSel(null);
  };

  const changeFormation = (f: FormationId) => {
    mutate((g) => {
      const s = g.userSetup;
      const current = s.lineup.filter((x): x is number => x != null).map((id) => g.players[id]);
      const newRoles = slotRoles(f);
      const picked = greedyAssign(newRoles, current, false);
      s.formation = f;
      s.lineup = picked.map((p) => (p ? p.id : null));
      const left = current.filter((p) => !s.lineup.includes(p.id)).map((p) => p.id);
      s.bench = [...left, ...s.bench].filter((x, i, arr) => arr.indexOf(x) === i).slice(0, BENCH_SIZE);
    });
    setSel(null);
  };

  const sorted = [...squad].sort((a, b) => {
    const d = sort.dir;
    switch (sort.key) {
      case 'role': return (roleOf(a.id).order - roleOf(b.id).order) * d || b.ovr - a.ovr;
      case 'name': return a.name.localeCompare(b.name) * d;
      case 'pos': return (POS_ORDER.indexOf(SUB_SHORT[a.sub]) - POS_ORDER.indexOf(SUB_SHORT[b.sub])) * d || b.ovr - a.ovr;
      case 'age': return (a.age - b.age) * d;
      case 'ovr': return (b.ovr - a.ovr) * d;
      case 'pot': return (b.pot - a.pot) * d;
      case 'fitness': return (b.fitness - a.fitness) * d;
      case 'form': {
        const av = (p: PlayerState) => (p.form.length ? p.form.reduce((x, y) => x + y, 0) / p.form.length : 0);
        return (av(b) - av(a)) * d;
      }
      case 'contract': return (a.contractYears - b.contractYears) * d;
    }
    return 0;
  });
  const th = (key: SortKey, label: string, cls = '') => (
    <th className={`sortable ${cls} ${sort.key === key ? 'sorted' : ''}`} onClick={() => setSort((s) => ({ key, dir: s.key === key ? (s.dir === 1 ? -1 : 1) : 1 }))}>
      {label}{sort.key === key ? (sort.dir === 1 ? ' ▾' : ' ▴') : ''}
    </th>
  );

  const xiTotal = setup.lineup.reduce<number>((sum, id, i) => sum + (id != null ? slotRating(game.players[id], roles[i]) : 0), 0);

  return (
    <Layout>
      <div className="squad-page">
        <div className="squad-left">
          <section className="panel">
            <div className="panel-head">
              <h3>Formation</h3>
              <span className="muted small">XI average {(xiTotal / 11).toFixed(1)}</span>
            </div>
            <div className="segmented wrap">
              {FORMATION_IDS.map((f) => (
                <button key={f} className={setup.formation === f ? 'on' : ''} onClick={() => changeFormation(f)}>{f}</button>
              ))}
            </div>
            <Pitch
              formation={setup.formation}
              selected={sel?.kind === 'xi' ? sel.index : null}
              onSlotClick={clickSlot}
              slots={setup.lineup.map((id, i) => {
                const p = id != null ? game.players[id] : null;
                if (!p) return { role: roles[i], label: 'Empty', empty: true };
                const pen = positionPenalty(roles[i], p.sub);
                const eff = p.ovr + pen;
                return {
                  role: roles[i],
                  token: <Kit clubId={club.id} shortName={club.shortName} size={26} />,
                  label: surname(p.name),
                  sub: (
                    <span className={pen === 0 ? 'fit-ok' : pen >= -4 ? 'fit-adj' : 'fit-bad'} title={`${fitLevel(roles[i], p.sub)} (${pen})`}>
                      {eff}{pen !== 0 ? ` (${pen})` : ''}
                    </span>
                  ),
                  warn: !isAvailable(p) || p.fitness < 70,
                };
              })}
            />
            <div className="bench">
              <div className="muted small">Bench ({setup.bench.length}/{BENCH_SIZE}): click a slot, then a player in the list</div>
              <div className="bench-slots">
                {Array.from({ length: BENCH_SIZE }, (_, i) => {
                  const id = setup.bench[i];
                  const p = id != null ? game.players[id] : null;
                  const active = sel?.kind === 'bench' && sel.index === i;
                  return (
                    <div key={i} className={`bench-slot ${active ? 'selected' : ''} ${p ? '' : 'empty'}`} onClick={() => setSel(active ? null : { kind: 'bench', index: Math.min(i, setup.bench.length) })}>
                      {p ? (
                        <>
                          <span className="muted tiny">{SUB_SHORT[p.sub]}</span>
                          <span className="bench-name">{surname(p.name)}</span>
                          <span className={`ovr ${ratingClass(p.ovr)}`}>{p.ovr}</span>
                          <button className="x" title="Remove from bench" onClick={(e) => {
                            e.stopPropagation();
                            mutate((g) => { g.userSetup.bench = g.userSetup.bench.filter((b) => b !== id); });
                          }}>×</button>
                        </>
                      ) : <span className="muted tiny">Empty</span>}
                    </div>
                  );
                })}
              </div>
            </div>
            <div className="row gap">
              <button className="btn primary" onClick={() => {
                mutate((g) => {
                  const pick = autoPick(g.userSetup.formation, squadOf(g, g.userClubId));
                  g.userSetup.lineup = pick.lineup;
                  g.userSetup.bench = pick.bench;
                });
                setSel(null);
                setMsg('Best XI picked (effective rating, fitness included).');
              }}>Auto-pick best XI</button>
              {sel && <button className="btn ghost" onClick={() => setSel(null)}>Cancel selection</button>}
            </div>
            {msg && <div className="alert info">{msg}</div>}
          </section>

          <section className="panel">
            <h3>Tactics</h3>
            <div className="tactics">
              {TACTIC_ROWS.map((row) => (
                <div key={row.key} className="tactic-row">
                  <div className="tactic-label">{row.label} <Tip text={row.tip} /></div>
                  <div className="segmented">
                    {row.options.map((o) => (
                      <button key={o.v} className={setup.tactics[row.key] === o.v ? 'on' : ''}
                        onClick={() => mutate((g) => { (g.userSetup.tactics as unknown as Record<string, string>)[row.key] = o.v; })}>
                        {o.label}
                      </button>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </section>

          <SetPiecesPanel game={game} squad={squad} />
        </div>

        <section className="panel squad-list">
          <div className="panel-head">
            <h3>Squad ({squad.length})</h3>
            <span className="muted small">
              {sel ? `Pick a player for ${sel.kind === 'xi' ? roles[sel.index] : `bench slot ${sel.index + 1}`}` : 'Select a pitch or bench slot, then click a player'}
            </span>
          </div>
          <div className="table-wrap">
            <table className="table players">
              <thead>
                <tr>
                  {th('role', 'Role')}<th />{th('name', 'Name', 'left')}{th('pos', 'Pos')}{th('age', 'Age')}
                  {th('ovr', 'OVR')}{th('pot', 'POT')}<th title="ATT / PAS / DEF / PHY / GK">Sub-ratings</th>
                  {th('fitness', 'Fitness')}{th('form', 'Form')}<th>Status</th>
                  {game.mode === 'career' && th('contract', 'Contract')}
                </tr>
              </thead>
              <tbody>
                {sorted.map((p) => {
                  const r = roleOf(p.id);
                  const st = statusOf(p);
                  const slotRole = sel?.kind === 'xi' ? roles[sel.index] : null;
                  const pen = slotRole ? positionPenalty(slotRole, p.sub) : 0;
                  return (
                    <tr key={p.id} className={`${r.order < 11 ? 'in-xi' : r.order < 40 ? 'on-bench' : ''} ${sel ? 'pickable' : ''} ${!isAvailable(p) ? 'unavailable' : ''}`}
                      onClick={() => sel && assign(p.id)}>
                      <td><span className={`role-chip ${r.order < 11 ? 'xi' : r.order < 40 ? 'sub' : 'res'}`}>{r.label}</span></td>
                      <td><PlayerPhoto src={p.img} name={p.name} size={30} /></td>
                      <td className="left">
                        <div className="strong"><PlayerLink game={game} pid={p.id} />{setup.setPieces?.captain === p.id && <span className="tag" title="Captain">C</span>}</div>
                        <div className="muted tiny">{p.nation ?? ''}{p.youth ? ' · Academy' : ''}</div>
                      </td>
                      <td>{SUB_SHORT[p.sub]}</td>
                      <td>{p.age}</td>
                      <td>
                        <span className={`ovr ${ratingClass(p.ovr)}`}>{p.ovr}</span>
                        {slotRole && <div className={`tiny ${pen === 0 ? 'fit-ok' : pen >= -4 ? 'fit-adj' : 'fit-bad'}`}>{slotRole} {p.ovr + pen}</div>}
                      </td>
                      <td className="muted">{p.pot}</td>
                      <td className="subr">{p.att}/{p.pas}/{p.def}/{p.phy}{p.sub === 'Goalkeeper' ? `/${p.gk}` : ''}</td>
                      <td><FitnessBar value={p.fitness} /></td>
                      <td><RatingForm ratings={p.form} /></td>
                      <td>{st && <span className={`status ${st.cls}`}>{st.text}</span>}</td>
                      {game.mode === 'career' && (
                        <td>
                          <span className={p.contractYears <= 1 ? 'warn-text' : ''}>{p.contractYears}y</span>
                          <div className="tiny muted">{weekly(p.wage ?? 0)}/wk</div>
                          {p.contractYears <= CONTRACTS.renewFromYearsLeft && (
                            <Link className="btn tiny-btn" to={`/player/${p.id}#contract`} onClick={(e) => e.stopPropagation()}>Renew…</Link>
                          )}
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </Layout>
  );
}
