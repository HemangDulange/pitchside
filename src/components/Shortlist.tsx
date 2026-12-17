// Star button: adds or removes a player from the scouting shortlist (kept in the save).
import type { GameState } from '../engine/types';
import { useStore } from '../store/gameStore';

export function StarButton({ game, pid }: { game: GameState; pid: number }) {
  const mutate = useStore((s) => s.mutate);
  const save = useStore((s) => s.save);
  const on = (game.shortlist ?? []).includes(pid);
  return (
    <button className={`star-btn ${on ? 'on' : ''}`} title={on ? 'Remove from shortlist' : 'Add to shortlist'}
      aria-label={on ? 'Remove from shortlist' : 'Add to shortlist'}
      onClick={(e) => {
        e.stopPropagation();
        mutate((g) => {
          const list = g.shortlist ?? (g.shortlist = []);
          const i = list.indexOf(pid);
          if (i >= 0) list.splice(i, 1);
          else list.unshift(pid);
        });
        void save();
      }}>
      {on ? '★' : '☆'}
    </button>
  );
}
