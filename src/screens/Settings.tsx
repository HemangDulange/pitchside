// In-game settings: this save's options and difficulty (fixed when the game was created), and a backup.
import { useState } from 'react';
import { Navigate } from 'react-router-dom';
import { Layout } from '../components/Layout';
import { DIFFICULTY } from '../engine/config';
import { difficultyOf } from '../engine/season';
import { useGame, useStore } from '../store/gameStore';
import { exportSlot } from '../store/saves';
import { seasonLabel } from '../ui/format';

const PATIENCE_LABEL = { relaxed: 'Relaxed', normal: 'Normal', ruthless: 'Ruthless' } as const;

export function Settings() {
  const game = useGame();
  const slot = useStore((s) => s.slot);
  const save = useStore((s) => s.save);
  const mutate = useStore((s) => s.mutate);
  const [msg, setMsg] = useState<string | null>(null);
  if (!game) return <Navigate to="/" replace />;
  const d = difficultyOf(game);
  const p = DIFFICULTY.patience[d.patience];
  const club = game.clubs[game.userClubId];

  const backup = async () => {
    if (!slot) return;
    await save();
    const name = await exportSlot(slot);
    setMsg(name ? `Saved and downloaded ${name}. Load it again from the main menu (Load / Backup → Import).` : 'Nothing to export.');
  };

  return (
    <Layout>
      <div className="page narrow">
        <div className="page-head"><h2>Settings</h2></div>

        <section className="panel">
          <h3>This save</h3>
          <div className="settings-grid">
            <span className="muted">Club</span><span>{club.name}</span>
            <span className="muted">Mode</span><span>{game.mode === 'single' ? 'Single Season (38-0 Challenge)' : `Career, season ${game.seasonNo} (${seasonLabel(game.season)})`}</span>
            <span className="muted">Start</span><span>{game.start === 'draft' ? 'Draft' : 'Existing club'}</span>
            <span className="muted">Relegation</span><span>{game.relegation ? 'On' : 'Off'}</span>
            <span className="muted">Save slot</span><span>{slot ?? '-'}</span>
          </div>
        </section>

        <section className="panel">
          <h3>Difficulty</h3>
          <div className="settings-grid">
            <span className="muted">Board patience</span>
            <span>
              <b>{PATIENCE_LABEL[d.patience]}</b>: up to {p.met} place{p.met === 1 ? '' : 's'} below the target is acceptable;{' '}
              {p.sackBelowTarget === null ? 'only relegation gets you sacked' : `${p.sackBelowTarget}+ places below it gets you sacked`}
              {game.mode === 'single' ? ' (sackings only happen in Career mode)' : ''}.
            </span>
            <span className="muted">Transfer budget</span><span><b>x{d.budgetMult}</b> of your club's normal budget, applied every summer</span>
            <span className="muted">AI season form</span><span><b>{d.aiForm ? 'On' : 'Off'}</b>{d.aiForm ? ': AI clubs have hidden good and bad seasons' : ': AI clubs play exactly to their ratings'}</span>
          </div>
          <p className="muted small">Difficulty is fixed when a game is created. Start a new game to change it.</p>
        </section>

        <section className="panel">
          <h3>Sim to…</h3>
          <label className="check">
            <input type="checkbox" checked={game.options?.stopBeforeBig ?? true}
              onChange={(e) => { const on = e.target.checked; mutate((g) => { g.options = { ...(g.options ?? { stopBeforeBig: true }), stopBeforeBig: on }; }); void save(); }} />
            {' '}Stop before a cup final or the first leg of a two-legged knockout tie
          </label>
          <p className="muted small">A run also stops when a club approaches one of your players, a loan can be recalled, the January window opens, a club wants you as manager, or the board acts.</p>
        </section>

        <section className="panel">
          <h3>Backup</h3>
          <p className="small">Your saves live in this browser only. Clearing browser data or switching browser loses them, so download a backup now and then.</p>
          <button className="btn primary" disabled={!slot} onClick={() => void backup()}>Save &amp; download backup (.json)</button>
          {msg && <div className="alert good">{msg}</div>}
        </section>
      </div>
    </Layout>
  );
}
