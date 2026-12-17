// Zustand game store. Engine functions mutate the GameState in place; `rev` is bumped
// after every change so components re-render.
import { create } from 'zustand';
import { acceptJob as engineAcceptJob, declineJob as engineDeclineJob, endCareer as engineEndCareer, migrateGame, newGame as engineNewGame, rolloverSeason } from '../engine/career';
import type { NewGameOptions } from '../engine/career';
import { completeUserMatch, createLiveMatch, playUserMatchInstant, prepareUserMatch } from '../engine/game';
import type { PreparedMatch } from '../engine/game';
import type { DraftState } from '../engine/draft';
import type { MatchSim } from '../engine/match';
import type { Difficulty, GameState, LeagueId, StaticData } from '../engine/types';
import { loadStaticData } from '../data/loadData';
import { loadGame, parseSaveFile, saveGame } from './saves';
import type { Slot } from './saves';

export interface LiveMatch {
  sim: MatchSim;
  prep: PreparedMatch;
}

export interface NewGameDraft {
  mode: GameState['mode'];
  start: GameState['start'];
  relegation: boolean;
  slot: Slot;
  difficulty: Difficulty;
  league: LeagueId;          // the division the club is picked from
}

interface Store {
  data: StaticData | null;
  dataError: string | null;
  game: GameState | null;
  rev: number;
  slot: Slot | null;
  draft: NewGameDraft;
  live: LiveMatch | null;
  liveRev: number;
  /** Why the last startMatch() could not kick off (null when it did, or before any attempt). */
  matchErrors: string[] | null;
  saving: boolean;
  lastSavedAt: string | null;
  draftState: DraftState | null;
  setDraftState(d: DraftState | null): void;

  loadData(): Promise<StaticData | null>;
  setDraft(d: Partial<NewGameDraft>): void;
  startNewGame(clubId: number): Promise<void>;
  loadSlot(slot: Slot): Promise<boolean>;
  /** Check a backup file, upgrade it with migrateGame and write it into a slot (throws a readable Error). */
  importToSlot(slot: Slot, text: string): Promise<void>;
  save(): Promise<void>;
  mutate(fn: (g: GameState) => void): void;
  quit(): void;

  startMatch(): string[] | null;
  bumpLive(): void;
  finishMatch(): Promise<void>;
  abandonMatch(): void;
  quickSim(): Promise<string[] | null>;
  rollover(): Promise<void>;
  acceptJob(clubId: number): Promise<void>;
  declineJob(): Promise<void>;
  endCareer(): Promise<void>;
}

export const useStore = create<Store>((set, get) => ({
  data: null,
  dataError: null,
  game: null,
  rev: 0,
  slot: null,
  draft: { mode: 'career', start: 'existing', relegation: false, slot: 1, difficulty: { patience: 'normal', budgetMult: 1, aiForm: true }, league: 'GB1' },
  live: null,
  liveRev: 0,
  matchErrors: null,
  saving: false,
  lastSavedAt: null,
  draftState: null,
  setDraftState(d) {
    set({ draftState: d });
  },

  async loadData() {
    if (get().data) return get().data;
    try {
      const data = await loadStaticData();
      set({ data, dataError: null });
      return data;
    } catch (e) {
      set({ dataError: e instanceof Error ? e.message : String(e) });
      return null;
    }
  },

  setDraft(d) {
    set({ draft: { ...get().draft, ...d } });
  },

  async startNewGame(clubId) {
    const data = await get().loadData();
    if (!data) return;
    const d = get().draft;
    const opts: NewGameOptions = {
      mode: d.mode,
      start: d.start,
      relegation: d.mode === 'career' ? d.relegation : false,
      userClubId: clubId,
      difficulty: { ...d.difficulty },
    };
    const game = engineNewGame(data, opts);
    set({ game, slot: d.slot, rev: get().rev + 1, live: null, draftState: null });
    await get().save();
  },

  async loadSlot(slot) {
    const loaded = await loadGame(slot);
    if (!loaded) return false;
    const data = await get().loadData();
    const game = data ? migrateGame(loaded, data) : loaded;
    set({ game, slot, rev: get().rev + 1, live: null });
    return true;
  },

  async importToSlot(slot, text) {
    const parsed = parseSaveFile(text);
    const data = await get().loadData();
    if (!data) throw new Error('The game data has not loaded, so the save cannot be checked. Reload the page and try again.');
    let game;
    try {
      game = migrateGame(parsed, data);
    } catch (e) {
      throw new Error(`This save could not be upgraded to the current version (${e instanceof Error ? e.message : String(e)}).`);
    }
    await saveGame(slot, game);
  },

  async save() {
    const { game, slot } = get();
    if (!game || !slot) return;
    set({ saving: true });
    try {
      const meta = await saveGame(slot, game);
      set({ lastSavedAt: meta.savedAt });
    } finally {
      set({ saving: false });
    }
  },

  mutate(fn) {
    const g = get().game;
    if (!g) return;
    fn(g);
    set({ rev: get().rev + 1 });
  },

  quit() {
    set({ game: null, slot: null, live: null, draftState: null });
  },

  startMatch() {
    const g = get().game;
    if (!g) {
      set({ matchErrors: ['No game loaded.'] });
      return ['No game loaded.'];
    }
    if (get().live) {
      set({ matchErrors: null });
      return null;
    }
    const prep = prepareUserMatch(g);
    if ('error' in prep) {
      set({ rev: get().rev + 1, matchErrors: prep.error });
      return prep.error;
    }
    const sim = createLiveMatch(prep);
    set({ live: { sim, prep }, liveRev: 0, rev: get().rev + 1, matchErrors: null });
    return null;
  },

  bumpLive() {
    set({ liveRev: get().liveRev + 1 });
  },

  async finishMatch() {
    const { game, live } = get();
    if (!game || !live || !live.sim.finished) return;
    completeUserMatch(game, live.prep, live.sim.result());
    set({ live: null, rev: get().rev + 1 });
    await get().save();
  },

  abandonMatch() {
    set({ live: null });
  },

  async quickSim() {
    const g = get().game;
    if (!g) return ['No game loaded.'];
    const out = playUserMatchInstant(g);
    set({ rev: get().rev + 1 });
    if ('error' in out) return out.error;
    await get().save();
    return null;
  },

  async rollover() {
    const g = get().game;
    if (!g) return;
    rolloverSeason(g);
    set({ rev: get().rev + 1 });
    await get().save();
  },

  async acceptJob(clubId) {
    const g = get().game;
    if (!g || (g.phase !== 'sacked' && g.phase !== 'seasonEnd') || !g.jobOffers.includes(clubId)) return;
    engineAcceptJob(g, clubId);
    rolloverSeason(g);
    set({ rev: get().rev + 1 });
    await get().save();
  },

  async declineJob() {
    const g = get().game;
    if (!g) return;
    engineDeclineJob(g);
    set({ rev: get().rev + 1 });
    await get().save();
  },

  async endCareer() {
    const g = get().game;
    if (!g) return;
    engineEndCareer(g);
    set({ rev: get().rev + 1 });
    await get().save();
  },
}));

/** Subscribe to game changes and return the current game (or null). */
export function useGame(): GameState | null {
  useStore((s) => s.rev);
  return useStore((s) => s.game);
}
