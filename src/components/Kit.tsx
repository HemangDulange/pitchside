// SVG shirt in club colours with plain / stripes / hoops / halves patterns.
import { useId } from 'react';
import { kitFor } from '../data/kits';
import type { KitDef } from '../data/kits';

const BODY = 'M30 8 L42 4 Q50 10 58 4 L70 8 L94 22 L84 42 L74 37 L74 96 L26 96 L26 37 L16 42 L6 22 Z';
const TORSO = 'M26 30 L30 8 L42 4 Q50 10 58 4 L70 8 L74 30 L74 96 L26 96 Z';
const LEFT_SLEEVE = 'M30 8 L6 22 L16 42 L26 37 L28 20 Z';
const RIGHT_SLEEVE = 'M70 8 L94 22 L84 42 L74 37 L72 20 Z';

export function KitSvg({ kit, size = 48, title }: { kit: KitDef; size?: number; title?: string }) {
  const uid = useId().replace(/:/g, '');
  const clip = `kit-clip-${uid}`;
  const stripes: number[] = [];
  for (let x = 26; x < 74; x += 8) stripes.push(x);
  const hoops: number[] = [];
  for (let y = 14; y < 96; y += 12) hoops.push(y);
  return (
    <svg width={size} height={size} viewBox="0 0 100 100" role="img" aria-label={title ?? 'Club kit'}>
      {title && <title>{title}</title>}
      <defs>
        <clipPath id={clip}>
          <path d={TORSO} />
        </clipPath>
      </defs>
      <path d={BODY} fill={kit.primary} />
      <g clipPath={`url(#${clip})`}>
        {kit.pattern === 'stripes' && stripes.map((x, i) => (i % 2 === 1 ? <rect key={x} x={x} y={0} width={8} height={100} fill={kit.secondary} /> : null))}
        {kit.pattern === 'hoops' && hoops.map((y, i) => (i % 2 === 0 ? <rect key={y} x={0} y={y} width={100} height={6} fill={kit.secondary} /> : null))}
        {kit.pattern === 'halves' && <rect x={50} y={0} width={50} height={100} fill={kit.secondary} />}
      </g>
      <path d={LEFT_SLEEVE} fill={kit.sleeves ?? (kit.pattern === 'halves' ? kit.primary : kit.primary)} />
      <path d={RIGHT_SLEEVE} fill={kit.sleeves ?? (kit.pattern === 'halves' ? kit.secondary : kit.primary)} />
      {/* cuffs */}
      <path d="M6 22 L16 42 L13 43.5 L3 23.5 Z" fill={kit.trim} />
      <path d="M94 22 L84 42 L87 43.5 L97 23.5 Z" fill={kit.trim} />
      {/* collar */}
      <path d="M42 4 Q50 10 58 4 L60 6 Q50 15 40 6 Z" fill={kit.trim} />
      <path d={BODY} fill="none" stroke="rgba(0,0,0,0.45)" strokeWidth={1.5} strokeLinejoin="round" />
    </svg>
  );
}

export function Kit({ clubId, shortName, size = 48 }: { clubId: number; shortName?: string; size?: number }) {
  return <KitSvg kit={kitFor(clubId, shortName)} size={size} title={shortName ? `${shortName} home kit` : undefined} />;
}
