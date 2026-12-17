// Pitch view with formation slots.
import type { ReactNode } from 'react';
import { FORMATIONS } from '../engine/positions';
import type { FormationId } from '../engine/types';

export interface SlotView {
  label: ReactNode;      // usually the player's surname
  sub?: ReactNode;       // secondary line (e.g. effective rating)
  role: string;
  empty?: boolean;
  warn?: boolean;
  token?: ReactNode;     // kit / photo
}

export function Pitch({
  formation, slots, selected, onSlotClick, compact = false,
}: {
  formation: FormationId;
  slots: SlotView[];
  selected?: number | null;
  onSlotClick?: (i: number) => void;
  compact?: boolean;
}) {
  const layout = FORMATIONS[formation];
  return (
    <div className={`pitch ${compact ? 'compact' : ''}`}>
      <div className="pitch-lines">
        <div className="pl-half" />
        <div className="pl-circle" />
        <div className="pl-box top" />
        <div className="pl-box bottom" />
        <div className="pl-six top" />
        <div className="pl-six bottom" />
      </div>
      {layout.map((pos, i) => {
        const s = slots[i];
        return (
          <button
            type="button"
            key={i}
            className={`slot-token ${selected === i ? 'selected' : ''} ${s?.empty ? 'empty' : ''} ${s?.warn ? 'warn' : ''}`}
            style={{ left: `${pos.x}%`, top: `${6 + (100 - pos.y) * 0.86}%` }}
            onClick={() => onSlotClick?.(i)}
            disabled={!onSlotClick}
          >
            <span className="slot-role">{s?.role ?? pos.role}</span>
            {s?.token}
            <span className="slot-name">{s?.label ?? 'Empty'}</span>
            {s?.sub != null && <span className="slot-sub">{s.sub}</span>}
          </button>
        );
      })}
    </div>
  );
}
