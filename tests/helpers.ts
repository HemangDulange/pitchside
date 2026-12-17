// Shared test helpers: the real data files, a fresh game for a club, a hash of a state.
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import { migrateGame, newGame } from '../src/engine/career';
import type { GameState, StaticData } from '../src/engine/types';

const root = resolve(import.meta.dirname, '..');
let cache: StaticData | null = null;

export function data(): StaticData {
  if (!cache) {
    const read = (f: string) => JSON.parse(readFileSync(resolve(root, 'public/data', f), 'utf8'));
    const form = read('league_form.json');
    cache = {
      clubs: read('clubs.json').clubs, players: read('players.json').players, tables2025: read('league_tables_2025.json').tables,
      leagueForm: { seasons: form.seasons, leagues: form.leagues },
    };
  }
  return cache;
}

export function clubId(name: string): number {
  const c = data().clubs.find((x) => x.name === name || x.shortName === name) ?? data().clubs.find((x) => x.name.includes(name));
  if (!c) throw new Error(`no club ${name}`);
  return c.id;
}

/** A new career save (relegation on) managing `club`. */
export function freshGame(club: string, seed = 7, mode: 'career' | 'single' = 'career'): GameState {
  return newGame(data(), { mode, start: 'existing', relegation: true, userClubId: clubId(club), seed });
}

/** An old save from tests/fixtures (gzipped JSON), migrated to the current version. */
export function oldSave(file: string): { raw: { version?: number }; game: GameState } {
  const raw = JSON.parse(gunzipSync(readFileSync(resolve(root, 'tests/fixtures', file))).toString('utf8'));
  const copy = structuredClone(raw);
  return { raw, game: migrateGame(copy, data()) };
}

export const hash = (x: unknown) => createHash('md5').update(JSON.stringify(x)).digest('hex');
