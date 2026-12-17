// Display helpers.

export function money(eur: number): string {
  const sign = eur < 0 ? '-' : '';
  const a = Math.abs(eur);
  if (a >= 1_000_000) return `${sign}€${(a / 1_000_000).toFixed(a >= 100_000_000 ? 0 : 1)}m`;
  if (a >= 1_000) return `${sign}€${Math.round(a / 1_000)}k`;
  return `${sign}€${a}`;
}

/** Reputation (avg top-15 Overall) to 0.5-5 stars. */
export function starsFor(rep: number): number {
  const s = (rep - 70) / 2.8;
  return Math.max(0.5, Math.min(5, Math.round(s * 2) / 2));
}

export function ratingClass(v: number): string {
  if (v >= 85) return 'r-elite';
  if (v >= 80) return 'r-great';
  if (v >= 75) return 'r-good';
  if (v >= 68) return 'r-ok';
  return 'r-low';
}

export function matchRatingClass(v: number): string {
  if (v >= 8) return 'mr-top';
  if (v >= 7) return 'mr-good';
  if (v >= 6) return 'mr-ok';
  return 'mr-bad';
}

export function fitnessClass(f: number): string {
  if (f >= 85) return 'fit-high';
  if (f >= 70) return 'fit-mid';
  return 'fit-low';
}

export function seasonLabel(year: number): string {
  return `${year}/${String(year + 1).slice(2)}`;
}

export function shortDate(iso: string): string {
  const d = new Date(iso + 'T12:00:00Z');
  return d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
}

/** A weekly wage: €85k, €1.20m. */
export function weekly(x: number): string {
  const sign = x < 0 ? '-' : '';
  const a = Math.abs(x);
  return a >= 1e6 ? `${sign}€${(a / 1e6).toFixed(2)}m` : `${sign}€${Math.round(a / 1000)}k`;
}
