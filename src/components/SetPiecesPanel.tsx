// Set-piece takers and captain (Squad & Tactics). Choices are kept in userSetup.setPieces.
import { captainScore, resolveTaker, setPieceSkill } from '../engine/setpieces';
import type { SetPieceJob } from '../engine/setpieces';
import { suggestSetPieces } from '../engine/career';
import { toEngine } from '../engine/ai';
import type { GameState, PlayerState, SetPieces } from '../engine/types';
import { useStore } from '../store/gameStore';
import { Tip } from './Bits';

const ROWS: { key: keyof SetPieces; label: string; job: SetPieceJob | null; tip: string }[] = [
  { key: 'penalty', label: 'Penalties', job: 'penalty', tip: 'Takes penalties in games and goes first in a shoot-out. Skill = mostly ATT, some PAS.' },
  { key: 'freeKick', label: 'Free kicks', job: 'freeKick', tip: 'Takes direct free kicks in shooting range. Skill = ATT and PAS equally.' },
  { key: 'corner', label: 'Corners', job: 'corner', tip: 'Gets the assist when a goal comes from a corner. Skill = mostly PAS.' },
  { key: 'captain', label: 'Captain', job: null, tip: 'Goes second in a shoot-out, after the penalty taker. Suggested by Overall and experience.' },
];

export function SetPiecesPanel({ game, squad }: { game: GameState; squad: PlayerState[] }) {
  const mutate = useStore((s) => s.mutate);
  const sp = game.userSetup.setPieces ?? { penalty: null, freeKick: null, corner: null, captain: null };
  const xi = game.userSetup.lineup.filter((id): id is number => id != null).map((id) => game.players[id]).filter(Boolean);
  const xiEngine = xi.map(toEngine);
  const score = (p: PlayerState, job: SetPieceJob | null) => Math.round(job ? setPieceSkill(p, job) : captainScore(p));

  return (
    <section className="panel">
      <div className="panel-head">
        <h3>Set pieces &amp; captain</h3>
        <button className="btn ghost small" onClick={() => mutate((g) => { g.userSetup.setPieces = suggestSetPieces(g); })}>Auto-pick</button>
      </div>
      <div className="setpiece-grid">
        {ROWS.map((row) => {
          const chosen = sp[row.key];
          const options = [...squad]
            .filter((p) => row.job === null || p.sub !== 'Goalkeeper')
            .sort((a, b) => score(b, row.job) - score(a, row.job));
          // who actually does it if the choice is not in the XI
          let note: string | null = null;
          if (chosen != null && !game.userSetup.lineup.includes(chosen) && row.job) {
            const stand = resolveTaker(xiEngine, null, row.job);
            if (stand) note = `Not in the XI: ${stand.name} takes them.`;
          } else if (chosen != null && !game.userSetup.lineup.includes(chosen)) {
            note = 'Not in the XI.';
          }
          return (
            <div key={row.key} className="setpiece-row">
              <div className="tactic-label">{row.label} <Tip text={row.tip} /></div>
              <div>
                <select value={chosen ?? ''} onChange={(e) => {
                  const v = e.target.value === '' ? null : Number(e.target.value);
                  mutate((g) => {
                    g.userSetup.setPieces = { ...(g.userSetup.setPieces ?? sp), [row.key]: v };
                  });
                }}>
                  <option value="">Best on the pitch</option>
                  {options.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} ({score(p, row.job)}){game.userSetup.lineup.includes(p.id) ? '' : ' · not in XI'}
                    </option>
                  ))}
                </select>
                {note && <div className="tiny warn-text">{note}</div>}
              </div>
            </div>
          );
        })}
      </div>
      <p className="muted tiny">If a chosen player is not on the pitch (benched, subbed off, sent off), the next best player on the pitch takes over. Effects are small: a better taker turns a few more penalties and free kicks into goals.</p>
    </section>
  );
}
