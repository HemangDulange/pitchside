import { useEffect, useState } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { Layout } from '../components/Layout';
import { Badge, PlayerPhoto } from '../components/Media';
import { Pitch } from '../components/Pitch';
import { DRAFT } from '../engine/config';
import {
  applyDraft, bestSlotFor, draftComplete, draftedIds, makeSpin, newDraft, openSlots, pickSpinTarget, rolesFor,
} from '../engine/draft';
import type { DraftState, HistoryIndex, HistoryPlayer } from '../engine/draft';
import { FORMATION_IDS, SUB_SHORT, effectiveRating, positionPenalty } from '../engine/positions';
import { mulberry32 } from '../engine/rng';
import type { FormationId } from '../engine/types';
import { loadHistoryIndex, loadHistorySeason } from '../data/loadData';
import { useGame, useStore } from '../store/gameStore';
import { ratingClass } from '../ui/format';

function surname(name: string): string {
  const parts = name.split(' ');
  return parts.length > 1 ? parts.slice(1).join(' ') : name;
}

export function Draft() {
  const game = useGame();
  const navigate = useNavigate();
  const mutate = useStore((s) => s.mutate);
  const save = useStore((s) => s.save);
  const draft = useStore((s) => s.draftState);
  const setDraft = useStore((s) => s.setDraftState);
  const [index, setIndex] = useState<HistoryIndex | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [formation, setFormation] = useState<FormationId>('4-3-3');
  const [sel, setSel] = useState<number | null>(null);
  const [spinning, setSpinning] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    loadHistoryIndex().then(setIndex).catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)));
  }, []);

  if (!game) return <Navigate to="/" replace />;
  if (game.draft) return <Navigate to="/hub" replace />;
  const club = game.clubs[game.userClubId];

  const update = (d: DraftState) => setDraft({ ...d });

  const spin = async (reroll: boolean) => {
    if (!index || !draft) return;
    if (reroll && draft.rerollsLeft <= 0) return;
    setSel(null);
    // a short "slot machine" flicker through random club-seasons
    const names = index.seasons.flatMap((s) => s.clubs.map((c) => `${c.shortName} ${s.label}`));
    let k = 0;
    const flick = setInterval(() => setSpinning(names[Math.floor(Math.random() * names.length)] + '…'.repeat((k++ % 3) + 1)), 70);
    try {
      const target = pickSpinTarget(index, mulberry32((Math.random() * 2 ** 32) >>> 0));
      const [season] = await Promise.all([loadHistorySeason(target.season), new Promise((r) => setTimeout(r, 750))]);
      const current = makeSpin(season, target.clubId);
      update({ ...draft, current, rerollsLeft: reroll ? draft.rerollsLeft - 1 : draft.rerollsLeft });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      clearInterval(flick);
      setSpinning(null);
    }
  };

  const place = (p: HistoryPlayer, slot: number) => {
    if (!draft || !draft.current || draft.picks[slot]) return;
    const picks = [...draft.picks];
    picks[slot] = {
      slot, player: p, season: draft.current.season, label: draft.current.label,
      clubId: draft.current.clubId, clubName: draft.current.clubName,
    };
    update({ ...draft, picks, spins: [...draft.spins, draft.current], current: null });
    setSel(null);
  };

  if (error) {
    return (
      <Layout>
        <div className="page narrow"><div className="alert bad">Could not load draft data: {error}</div></div>
      </Layout>
    );
  }

  // ---- step 1: formation
  if (!draft) {
    return (
      <Layout>
        <div className="page narrow">
          <section className="panel">
            <h2>Draft your {club.shortName} XI</h2>
            <p className="muted">
              Each spin gives you a random Premier League squad from 2012/13 to 2025/26. Pick one player per spin into your
              formation: 11 picks, {DRAFT.rerolls} rerolls in total. Your squad depth comes from the leftovers of the clubs you spun.
              Ratings are relative to each player's own season, so the 2013/14 Suárez and the 2017/18 Salah are comparable.
              {game && game.clubs[game.userClubId]?.league !== 'GB1' ? ' The draft only has Premier League history data, so your club gets an XI of former PL players.' : ''}
            </p>
            <h3>Formation</h3>
            <div className="segmented wrap">
              {FORMATION_IDS.map((f) => <button key={f} className={formation === f ? 'on' : ''} onClick={() => setFormation(f)}>{f}</button>)}
            </div>
            <Pitch formation={formation} slots={rolesFor(formation).map((r) => ({ role: r, label: '?', empty: true }))} />
            <button className="btn primary big full" disabled={!index} onClick={() => setDraft(newDraft(formation))}>
              {index ? `Start drafting in a ${formation}` : 'Loading seasons…'}
            </button>
          </section>
        </div>
      </Layout>
    );
  }

  const roles = rolesFor(draft.formation);
  const done = draftComplete(draft);
  const taken = draftedIds(draft);
  const picked = draft.picks.filter(Boolean).length;
  const selPlayer = sel != null ? draft.current?.players.find((p) => p.id === sel) ?? null : null;
  const open = new Set(openSlots(draft));
  const avg = draft.picks.reduce((s, p) => s + (p ? p.player.ovr + positionPenalty(roles[p.slot], p.player.sub) : 0), 0) / Math.max(1, picked);

  return (
    <Layout>
      <div className="draft-page">
        <section className="panel">
          <div className="panel-head">
            <h3>{club.shortName} draft · {draft.formation}</h3>
            <span className="muted small">{picked}/11 picked · {draft.rerollsLeft} reroll{draft.rerollsLeft === 1 ? '' : 's'} left{picked ? ` · XI avg ${avg.toFixed(1)}` : ''}</span>
          </div>
          <Pitch
            formation={draft.formation}
            onSlotClick={(i) => { if (selPlayer && open.has(i)) place(selPlayer, i); }}
            slots={roles.map((role, i) => {
              const pk = draft.picks[i];
              if (pk) {
                const pen = positionPenalty(role, pk.player.sub);
                return {
                  role,
                  token: <PlayerPhoto src={pk.player.img} name={pk.player.name} size={26} />,
                  label: surname(pk.player.name),
                  sub: <span className={pen === 0 ? 'fit-ok' : pen >= -4 ? 'fit-adj' : 'fit-bad'}>{pk.player.ovr + pen} · {pk.clubName.slice(0, 10)} {pk.label.slice(2)}</span>,
                };
              }
              if (selPlayer) {
                const v = Math.round(effectiveRating({ ...selPlayer, fitness: 100 }, role));
                const pen = positionPenalty(role, selPlayer.sub);
                return { role, label: 'Place here', empty: true, sub: <span className={pen === 0 ? 'fit-ok' : pen >= -4 ? 'fit-adj' : 'fit-bad'}>{v}</span> };
              }
              return { role, label: 'Open', empty: true };
            })}
          />
          {done && (
            <div className="draft-done">
              <p>Your XI is complete. The best leftovers from the clubs you spun fill the bench and reserves ({DRAFT.depthPlayers} players), and the whole squad replaces {club.shortName}'s.</p>
              <button className="btn primary big full" disabled={busy} onClick={async () => {
                setBusy(true);
                mutate((g) => applyDraft(g, draft));
                await save();
                setDraft(null);
                navigate('/hub');
              }}>Confirm squad and start the season</button>
            </div>
          )}
        </section>

        <section className="panel spin-panel">
          {!done && (
            <div className="row gap">
              <button className="btn primary big grow" disabled={!!draft.current || !!spinning} onClick={() => void spin(false)}>
                {draft.current ? 'Pick a player first' : `Spin (pick ${picked + 1} of 11)`}
              </button>
              <button className="btn big" disabled={!draft.current || draft.rerollsLeft <= 0 || !!spinning} onClick={() => void spin(true)}>
                Reroll ({draft.rerollsLeft})
              </button>
            </div>
          )}
          {spinning && <div className="spin-flicker">{spinning}</div>}
          {!spinning && draft.current && (
            <>
              <div className="spin-head">
                <Badge src={draft.current.badge} name={draft.current.clubName} clubId={draft.current.clubId} size={54} />
                <div>
                  <div className="spin-club">{draft.current.clubName}</div>
                  <div className="spin-season">{draft.current.label}</div>
                </div>
              </div>
              <div className="muted small">Click a player, then an open slot on the pitch (or use “Best slot”).</div>
              {open.has(0) && open.size <= 2 && (
                <div className="alert warn">You still need a goalkeeper: an outfielder in goal plays at −40. Pick a keeper or reroll.</div>
              )}
              <div className="table-wrap">
                <table className="table players">
                  <thead><tr><th /><th className="left">Player</th><th>Pos</th><th>Age</th><th>OVR</th><th>Apps</th><th>G</th><th>A</th><th /></tr></thead>
                  <tbody>
                    {draft.current.players.map((p) => {
                      const dup = taken.has(p.id);
                      const best = bestSlotFor(draft, p);
                      return (
                        <tr key={p.id} className={`${dup ? 'unavailable' : 'pickable'} ${sel === p.id ? 'selected-row' : ''}`}
                          onClick={() => !dup && setSel(sel === p.id ? null : p.id)}>
                          <td><PlayerPhoto src={p.img} name={p.name} size={28} /></td>
                          <td className="left"><span className="strong">{p.name}</span>{dup && <span className="status warn"> already drafted</span>}</td>
                          <td>{SUB_SHORT[p.sub]}</td>
                          <td>{p.age}</td>
                          <td><span className={`ovr ${ratingClass(p.ovr)}`}>{p.ovr}</span></td>
                          <td className="muted">{p.apps}</td>
                          <td className="muted">{p.goals}</td>
                          <td className="muted">{p.assists}</td>
                          <td>
                            {!dup && best >= 0 && (
                              <button className="btn tiny-btn" onClick={(e) => { e.stopPropagation(); place(p, best); }}>
                                Best slot: {roles[best]}
                              </button>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </>
          )}
          {!spinning && !draft.current && !done && <p className="muted">Spin to reveal a club and season.</p>}
          {draft.picks.some(Boolean) && (
            <>
              <h3>Your picks</h3>
              <div className="leaders">
                {draft.picks.map((pk, i) => pk && (
                  <div key={i} className="leader">
                    <span className="muted tiny">{roles[i]}</span>
                    <span className="grow">{pk.player.name}</span>
                    <span className="muted small">{pk.clubName} {pk.label}</span>
                    <span className={`ovr ${ratingClass(pk.player.ovr)}`}>{pk.player.ovr}</span>
                  </div>
                ))}
              </div>
            </>
          )}
        </section>
      </div>
    </Layout>
  );
}
