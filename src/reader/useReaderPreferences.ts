import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect, useSyncExternalStore } from 'react';
import { DEFAULT_READER_PREFERENCES, parseReaderPreferences, type ReaderPreferences } from './preferences';

const STORAGE_KEY = 'noval.reader.preferences.v1';
let writes: Promise<unknown> = Promise.resolve();
let loading: Promise<void> | undefined;
let snapshot = { preferences: DEFAULT_READER_PREFERENCES, ready: false, error: '' };
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
const getSnapshot = () => snapshot;
function publish(patch: Partial<typeof snapshot>) { snapshot = { ...snapshot, ...patch }; listeners.forEach(listener => listener()); }
function load() {
  loading ??= AsyncStorage.getItem(STORAGE_KEY).then(raw => {
    publish({ preferences: parseReaderPreferences(raw ? JSON.parse(raw) : null), ready: true });
  }).catch(() => publish({ ready: true, error: '阅读设置读取失败，暂时使用默认设置。' }));
}
function update(patch: Partial<ReaderPreferences>) {
  if (!snapshot.ready) return;
  const preferences = parseReaderPreferences({ ...snapshot.preferences, ...patch });
  publish({ preferences });
  const operation = writes.then(() => AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(preferences)));
  writes = operation.catch(() => undefined);
  operation.then(() => publish({ error: '' })).catch(() => publish({ error: '阅读设置保存失败，请检查存储空间后重新设置。' }));
}
export function useReaderPreferences() {
  const state = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
  useEffect(load, []);
  return { ...state, update };
}
