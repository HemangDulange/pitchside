// Team line strengths (GK, DEF, MID, ATT) from the XI's effective ratings.
import {
  CENTRAL_ATTACK_ROLES, LINE_COUNT_BONUS, LINE_REFERENCE_WEIGHT, LINE_SUBRATING_BLEND,
  LINE_WEIGHTS, TACTIC_EFFECTS, WIDE_ROLES,
} from './config';
import { fitnessPenalty, positionPenalty } from './positions';
import type { EnginePlayer, LineStrengths, Role, Tactics } from './types';

const EMPTY_KEEPER = 30;

/**
 * @param xi    players aligned with roles; null = slot empty (sent off / injured with no subs left)
 * @param roles formation slot roles
 */
export function computeLines(
  xi: (EnginePlayer | null)[],
  roles: Role[],
  tactics: Tactics,
): LineStrengths {
  const width = TACTIC_EFFECTS.width[tactics.width];
  let gk = EMPTY_KEEPER;
  let dSum = 0, dW = 0, mSum = 0, mW = 0, aSum = 0, aW = 0, aCount = 0;
  const b = LINE_SUBRATING_BLEND;

  for (let i = 0; i < roles.length; i++) {
    const p = xi[i];
    const role = roles[i];
    if (!p) continue;
    const pen = positionPenalty(role, p.sub) - fitnessPenalty(p.fitness);
    if (role === 'GK') {
      gk = (p.sub === 'Goalkeeper' ? p.gk : p.gk) + pen;
      continue;
    }
    const eff = p.ovr + pen;
    const w = LINE_WEIGHTS[role];
    if (w.def > 0) {
      dSum += w.def * ((1 - b) * eff + b * (p.def + pen));
      dW += w.def;
    }
    if (w.mid > 0) {
      mSum += w.mid * ((1 - b) * eff + b * (p.pas + pen));
      mW += w.mid;
    }
    if (w.att > 0) {
      let aw = w.att;
      if (WIDE_ROLES.includes(role)) aw *= width.wideWeight;
      else if (CENTRAL_ATTACK_ROLES.includes(role)) aw *= width.centralWeight;
      aSum += aw * ((1 - b) * eff + b * (p.att + pen));
      aW += aw;
      aCount += w.att;
    }
  }

  const avg = (s: number, w: number) => (w > 0 ? s / w : 40);
  return {
    GK: gk,
    DEF: avg(dSum, dW) + LINE_COUNT_BONUS * (dW - LINE_REFERENCE_WEIGHT.def),
    MID: avg(mSum, mW) + LINE_COUNT_BONUS * (mW - LINE_REFERENCE_WEIGHT.mid),
    ATT: avg(aSum, aW) + LINE_COUNT_BONUS * (aCount - LINE_REFERENCE_WEIGHT.att),
  };
}

/** Simple single-number team strength (used by the AI and the UI). */
export function teamStrength(lines: LineStrengths): number {
  return 0.1 * lines.GK + 0.3 * lines.DEF + 0.3 * lines.MID + 0.3 * lines.ATT;
}
