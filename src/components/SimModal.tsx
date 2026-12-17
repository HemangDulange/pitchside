// Progress of a "Sim to…" run: a bar, your results as they come in, and Stop (finishes the current
// match and keeps everything played so far).
import { useNavigate } from 'react-router-dom';
import { SIM_TARGETS } from '../engine/sim';
import { closeSim, stopSim, useSimRun } from '../store/simRunner';
import { useGame } from '../store/gameStore';
import { shortDate } from '../ui/format';
import { CompTag } from './CompTag';

export function SimModal() {
  const run = useSimRun();
  const game = useGame();
  const navigate = useNavigate();
  if (!run.target || !game) return null;
  const label = SIM_TARGETS.find((t) => t.id === run.target)?.label ?? '';
  const total = Math.max(run.expected, run.steps.length, 1);
  const pct = run.running ? Math.min(99, Math.round((run.steps.length / total) * 100)) : 100;
  const uid = game.userClubId;
  const done = !run.running;
  const close = () => {
    closeSim();
    if (game.phase === 'seasonEnd' || game.phase === 'sacked' || game.phase === 'gameOver') navigate('/season-end');
  };
  return (
    <div className="modal-back" role="dialog" aria-modal="true" aria-label="Simulating">
      <div className="modal">
        <h3>Sim to: {label.toLowerCase()}</h3>
        <div className="sim-bar"><div className="sim-fill" style={{ width: `${pct}%` }} /></div>
        <div className="muted small">
          {run.running
            ? `${run.steps.length} of about ${total} match${total === 1 ? '' : 'es'} played${run.where === 'worker' ? ' (in the background)' : ''}${run.stopping ? ' · stopping after this match…' : ''}`
            : `${run.steps.length} match${run.steps.length === 1 ? '' : 'es'} played in ${(run.ms / 1000).toFixed(1)} s`}
        </div>
        <ul className="sim-list">
          {run.steps.slice().reverse().map((s, i) => {
            const mine = s.home === uid ? s.hg - s.ag : s.ag - s.hg;
            const pensMine = s.pens ? (s.home === uid ? s.pens[0] - s.pens[1] : s.pens[1] - s.pens[0]) : 0;
            const res = mine > 0 || pensMine > 0 ? 'W' : mine < 0 || pensMine < 0 ? 'L' : 'D';
            return (
              <li key={`${s.date}-${i}`}>
                <span className="muted small sim-date">{shortDate(s.date).split(" ").slice(0, 3).join(" ")}</span>
                {s.comp === 'league' ? <span className="ucl-tag comp-league">LG</span> : <CompTag comp={s.comp} />}
                <span className="grow">{game.clubs[s.home]?.shortName} {s.hg}-{s.ag}{s.pens ? ` (${s.pens[0]}-${s.pens[1]} p)` : ''} {game.clubs[s.away]?.shortName}</span>
                <span className={`pill ${res}`}>{res}</span>
              </li>
            );
          })}
        </ul>
        {run.error && <div className="alert bad">{run.error}</div>}
        {done && run.outcome?.errors && <div className="alert warn">{run.outcome.errors.map((e) => <div key={e}>{e}</div>)}</div>}
        {done && run.outcome?.stop && <div className="alert warn">{run.outcome.stop}</div>}
        <div className="row gap">
          {run.running
            ? <button className="btn" disabled={run.stopping} onClick={stopSim}>Stop</button>
            : <button className="btn primary" onClick={close}>Continue</button>}
        </div>
      </div>
    </div>
  );
}
