// Small coloured tag for a cup competition: ★ UCL, UEL, UECL (and later the domestic cups).
import { compShort } from '../engine/comps';
import type { Competition } from '../engine/types';

export function CompTag({ comp }: { comp: Competition | undefined }) {
  if (!comp || comp === 'league') return null;
  return <span className={`ucl-tag comp-${comp}`}>{comp === 'ucl' ? '★ ' : ''}{compShort(comp)}</span>;
}
