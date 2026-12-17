// Three save slots in IndexedDB via idb-keyval.
import { del, get, set } from 'idb-keyval';
import { SAVE_VERSION } from '../engine/career';
import type { GameState } from '../engine/types';

export const SLOTS = [1, 2, 3] as const;
export type Slot = (typeof SLOTS)[number];

export interface SaveMeta {
  slot: Slot;
  clubId: number;
  clubName: string;
  season: number;
  round: number;
  mode: GameState['mode'];
  phase: GameState['phase'];
  savedAt: string;
}

const dataKey = (slot: Slot) => `pitchside-save-${slot}`;
const metaKey = (slot: Slot) => `pitchside-meta-${slot}`;

export function metaFor(slot: Slot, game: GameState): SaveMeta {
  return {
    slot,
    clubId: game.userClubId,
    clubName: game.clubs[game.userClubId]?.name ?? '?',
    season: game.season,
    round: game.currentRound,
    mode: game.mode,
    phase: game.phase,
    savedAt: new Date().toISOString(),
  };
}

export async function saveGame(slot: Slot, game: GameState): Promise<SaveMeta> {
  const meta = metaFor(slot, game);
  await set(dataKey(slot), game);
  await set(metaKey(slot), meta);
  return meta;
}

export async function loadGame(slot: Slot): Promise<GameState | null> {
  return ((await get(dataKey(slot))) as GameState | undefined) ?? null;
}

export async function listSaves(): Promise<Record<Slot, SaveMeta | null>> {
  const out = { 1: null, 2: null, 3: null } as Record<Slot, SaveMeta | null>;
  for (const s of SLOTS) out[s] = ((await get(metaKey(s))) as SaveMeta | undefined) ?? null;
  return out;
}

export async function deleteSave(slot: Slot): Promise<void> {
  await del(dataKey(slot));
  await del(metaKey(slot));
}

// ------------------------------------------------------------------ backup files
/** What an exported save file holds. Import also accepts a bare GameState. */
export interface SaveFile {
  format: 'pitchside-save';
  exportedAt: string;
  game: GameState;
}

function slug(s: string): string {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

/** pitchside-<club>-<season>.json, e.g. pitchside-arsenal-2026-27.json */
export function exportFileName(game: GameState): string {
  const club = game.clubs[game.userClubId]?.shortName ?? 'club';
  return `pitchside-${slug(club)}-${game.season}-${String((game.season + 1) % 100).padStart(2, '0')}.json`;
}

/** Download the save in a slot as a .json file. Returns the file name, or null for an empty slot. */
export async function exportSlot(slot: Slot): Promise<string | null> {
  const game = await loadGame(slot);
  if (!game) return null;
  const file: SaveFile = { format: 'pitchside-save', exportedAt: new Date().toISOString(), game };
  const blob = new Blob([JSON.stringify(file)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = exportFileName(game);
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return a.download;
}

/**
 * Read a backup file and check it really is a Pitchside save. Throws an Error with a message fit to
 * show the player. The caller runs migrateGame on the result.
 */
export function parseSaveFile(text: string): GameState {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error('That file is not valid JSON, so it is not a Pitchside save.');
  }
  const obj = raw as Partial<SaveFile> & Partial<GameState>;
  const game = (obj && obj.format === 'pitchside-save' ? obj.game : obj) as Partial<GameState> | undefined;
  const problems: string[] = [];
  if (!game || typeof game !== 'object') throw new Error('That file does not contain a Pitchside save.');
  if (typeof game.version !== 'number') problems.push('no save version');
  if (typeof game.season !== 'number') problems.push('no season');
  if (typeof game.userClubId !== 'number') problems.push('no club');
  if (!game.clubs || typeof game.clubs !== 'object') problems.push('no clubs');
  else if (game.userClubId != null && !game.clubs[game.userClubId]) problems.push('your club is missing');
  if (!game.players || typeof game.players !== 'object') problems.push('no players');
  if (!Array.isArray(game.fixtures)) problems.push('no fixtures');
  if (!Array.isArray(game.leagueClubIds)) problems.push('no league');
  if (game.mode !== 'career' && game.mode !== 'single') problems.push('unknown game mode');
  if (problems.length) throw new Error(`This is not a valid Pitchside save (${problems.join(', ')}).`);
  if ((game.version as number) > SAVE_VERSION) {
    throw new Error(`This save comes from a newer version of Pitchside (save version ${game.version}). Update the game first.`);
  }
  return game as GameState;
}
