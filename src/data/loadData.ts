// Loads the pipeline output from /data/ (served from public/data).
import type { HistoryIndex, HistorySeason } from '../engine/draft';
import type { ClubData, PlayerData, StaticData } from '../engine/types';

let cache: Promise<StaticData> | null = null;

async function getJson<T>(url: string): Promise<T> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}. Run "py pipeline\\build_data.py" first.`);
  return res.json() as Promise<T>;
}

export function loadStaticData(): Promise<StaticData> {
  if (!cache) {
    cache = Promise.all([
      getJson<{ clubs: ClubData[] }>('/data/clubs.json'),
      getJson<{ players: PlayerData[] }>('/data/players.json'),
      // optional: without it there is no Champions League in season 1
      getJson<{ tables: StaticData['tables2025'] }>('/data/league_tables_2025.json').catch(() => ({ tables: undefined })),
      // optional: real past champions on the Leagues screen
      getJson<{ leagues: StaticData['leagueHistory'] }>('/data/league_history.json').catch(() => ({ leagues: undefined })),
      // optional: real recent form (club strength in the first seasons)
      getJson<NonNullable<StaticData['leagueForm']>>('/data/league_form.json').catch(() => undefined),
    ]).then(([c, p, t, h, f]) => ({
      clubs: c.clubs, players: p.players, tables2025: t.tables, leagueHistory: h.leagues,
      leagueForm: f ? { seasons: f.seasons, leagues: f.leagues } : undefined,
    }));
    cache.catch(() => { cache = null; });
  }
  return cache;
}

// ---------------------------------------------------------------- draft-mode history

let historyIndex: Promise<HistoryIndex> | null = null;
const seasonCache = new Map<number, Promise<HistorySeason>>();

export function loadHistoryIndex(): Promise<HistoryIndex> {
  if (!historyIndex) {
    historyIndex = getJson<HistoryIndex>('/data/history/index.json');
    historyIndex.catch(() => { historyIndex = null; });
  }
  return historyIndex;
}

export function loadHistorySeason(season: number): Promise<HistorySeason> {
  let p = seasonCache.get(season);
  if (!p) {
    p = getJson<HistorySeason>(`/data/history/${season}.json`);
    p.catch(() => seasonCache.delete(season));
    seasonCache.set(season, p);
  }
  return p;
}
