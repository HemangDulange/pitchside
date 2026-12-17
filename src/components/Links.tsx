// Clickable player and club names: every name opens its page (/player/:id, /club/:id).
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import type { GameState } from '../engine/types';
import { Badge } from './Media';

export function PlayerLink({ game, pid, children, className = '' }: { game: GameState; pid: number; children?: ReactNode; className?: string }) {
  const p = game.players[pid];
  return (
    <Link to={`/player/${pid}`} className={`name-link ${className}`} onClick={(e) => e.stopPropagation()}>
      {children ?? p?.name ?? game.retired?.[pid]?.name ?? 'Unknown player'}
    </Link>
  );
}

export function ClubLink({
  game, id, badge = false, size = 18, short = true, children, className = '',
}: { game: GameState; id: number; badge?: boolean; size?: number; short?: boolean; children?: ReactNode; className?: string }) {
  const c = game.clubs[id];
  if (!c) return <span>{children ?? 'Free agent'}</span>;
  return (
    <Link to={`/club/${id}`} className={`name-link ${badge ? 'club-cell' : ''} ${className}`} onClick={(e) => e.stopPropagation()}>
      {badge && <Badge src={c.badge} name={c.shortName} clubId={c.id} size={size} />}
      {children ?? <span>{short ? c.shortName : c.name}</span>}
    </Link>
  );
}
