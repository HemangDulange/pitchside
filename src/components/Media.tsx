// Club badges and player photos (Transfermarkt image URLs) with graceful fallbacks.
import { useState } from 'react';
import { kitFor } from '../data/kits';

export function Badge({ src, name, clubId, size = 28 }: { src?: string | null; name: string; clubId: number; size?: number }) {
  const [failed, setFailed] = useState(false);
  if (!src || failed) {
    const kit = kitFor(clubId, name);
    return (
      <span className="badge-fallback" style={{ width: size, height: size, background: kit.primary, color: kit.trim, fontSize: size * 0.32 }} title={name}>
        {kit.abbr}
      </span>
    );
  }
  return (
    <img
      className="badge"
      src={src}
      alt={name}
      title={name}
      width={size}
      height={size}
      loading="lazy"
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
    />
  );
}

export function PlayerPhoto({ src, name, size = 36 }: { src?: string | null; name: string; size?: number }) {
  const [failed, setFailed] = useState(false);
  const initials = name.split(' ').map((s) => s[0]).filter(Boolean).slice(0, 2).join('').toUpperCase();
  if (!src || failed) {
    return <span className="photo-fallback" style={{ width: size, height: size, fontSize: size * 0.36 }}>{initials}</span>;
  }
  return (
    <img
      className="photo"
      src={src}
      alt={name}
      width={size}
      height={size}
      loading="lazy"
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
    />
  );
}

export function Stars({ value }: { value: number }) {
  const full = Math.floor(value);
  const half = value - full >= 0.5;
  return (
    <span className="stars" title={`${value} / 5`}>
      {'★'.repeat(full)}
      {half && <span className="half">★</span>}
      <span className="empty">{'★'.repeat(5 - full - (half ? 1 : 0))}</span>
    </span>
  );
}
