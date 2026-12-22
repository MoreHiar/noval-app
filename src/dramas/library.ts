import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect, useSyncExternalStore } from 'react';
import type { Drama, DramaDetail } from './hongguo';

export type WatchEntry = { drama: Drama; episodeId: string; number: number; position: number; duration: number; updatedAt: number };
type DramaLibrary = { history: Record<string, WatchEntry>; favorites: Record<string, Drama>; speed: number; prefetchEpisodes: number };
const KEY = 'noval.drama.library.v1';
export const DEFAULT_PREFETCH = 3;
const validPrefetch = (count: number) => Number.isInteger(count) && count >= 0 && count <= DEFAULT_PREFETCH;
let state: DramaLibrary = { history: {}, favorites: {}, speed: 1, prefetchEpisodes: DEFAULT_PREFETCH };
let loading: Promise<void> | undefined;
let writes = Promise.resolve();
const listeners = new Set<() => void>();
const emit = () => { for (const listener of listeners) listener(); };
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
const snapshot = () => state;

function validDrama(value: unknown): value is Drama {
  if (!value || typeof value !== 'object') return false;
  const row = value as Partial<Drama>;
  return typeof row.id === 'string' && /^\d{6,30}$/.test(row.id) && typeof row.title === 'string' && typeof row.cover === 'string';
}

export function loadDramaLibrary() {
  if (!loading) loading = (async () => {
    try {
      const raw = await AsyncStorage.getItem(KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw);
      const history: DramaLibrary['history'] = {};
      const favorites: DramaLibrary['favorites'] = {};
      for (const [id, value] of Object.entries(parsed.history ?? {}).slice(0, 80)) {
        const entry = value as WatchEntry;
        if (validDrama(entry?.drama) && entry.drama.id === id && typeof entry.episodeId === 'string' && /^\d{6,30}$/.test(entry.episodeId) && Number.isFinite(entry.number) && Number.isFinite(entry.position) && entry.position >= 0 && Number.isFinite(entry.duration) && entry.duration >= 0 && Number.isFinite(entry.updatedAt)) history[id] = entry;
      }
      for (const [id, drama] of Object.entries(parsed.favorites ?? {}).slice(0, 200)) if (validDrama(drama) && drama.id === id) favorites[id] = drama;
      state = {
        history, favorites,
        speed: [0.75, 1, 1.25, 1.5, 2].includes(parsed.speed) ? parsed.speed : 1,
        prefetchEpisodes: validPrefetch(parsed.prefetchEpisodes) ? parsed.prefetchEpisodes : DEFAULT_PREFETCH,
      };
      emit();
    } catch { /* A damaged optional history must never block playback. */ }
  })();
  return loading;
}

export const watchEntry = (seriesId: string) => state.history[seriesId];

function persist() {
  const raw = JSON.stringify(state);
  writes = writes.catch(() => undefined).then(() => AsyncStorage.setItem(KEY, raw));
  void writes.catch(() => undefined);
  emit();
}

export function useDramaLibrary() {
  const value = useSyncExternalStore(subscribe, snapshot, snapshot);
  useEffect(() => { void loadDramaLibrary(); }, []);
  return value;
}

export async function rememberEpisode(entry: WatchEntry) {
  await loadDramaLibrary();
  if (!Number.isFinite(entry.position) || !Number.isFinite(entry.duration)) return;
  const history = { ...state.history, [entry.drama.id]: { ...entry, drama: summary(entry.drama) } };
  const recent = Object.values(history).sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 80);
  state = { ...state, history: Object.fromEntries(recent.map(value => [value.drama.id, value])) };
  persist();
}

export async function toggleDramaFavorite(drama: Drama) {
  await loadDramaLibrary();
  const favorites = { ...state.favorites };
  if (favorites[drama.id]) delete favorites[drama.id]; else favorites[drama.id] = summary(drama);
  state = { ...state, favorites }; persist();
}

function summary(drama: Drama): Drama {
  return { id: drama.id, title: drama.title, cover: drama.cover, category: drama.category, summary: drama.summary, episodeCount: drama.episodeCount };
}

export async function savePlaybackSpeed(speed: number) {
  if (![0.75, 1, 1.25, 1.5, 2].includes(speed)) return;
  await loadDramaLibrary(); state = { ...state, speed }; persist();
}

export async function savePrefetchEpisodes(count: number) {
  if (!validPrefetch(count)) return;
  await loadDramaLibrary();
  state = { ...state, prefetchEpisodes: count };
  persist();
}

export function resumeEpisode(detail: DramaDetail, entry?: WatchEntry) {
  const found = detail.episodes.findIndex(episode => episode.id === entry?.episodeId && episode.playable !== false);
  if (found >= 0) {
    if (entry && entry.duration > 0 && entry.position >= entry.duration - 2) return detail.episodes.slice(found + 1).find(e => e.playable !== false) ?? detail.episodes[found];
    return detail.episodes[found];
  }
  return detail.episodes.find(episode => episode.playable !== false);
}
