import AsyncStorage from '@react-native-async-storage/async-storage';
import type { Book, ReadingProgress } from '../domain/books';
import { defaultSourceBundles } from '../sources/defaults';
import { definitionId } from '../sources/legado';
import { bookKey, getShelfBooks, mergeSources, parseLibraryData, type LibraryData } from '../sources/management';
import { getDownload, loadOfflineProgress, saveOfflineProgress } from '../offline/repository';
import { browserRead, browserUpdate } from './browser-store';
import { ensureBrowserMigration, type BrowserLibrary } from './browser-migration';

export async function loadLibrary(initial: LibraryData): Promise<LibraryData> {
  await ensureBrowserMigration();
  const old = await browserRead<BrowserLibrary>('library');
  const legacy = old ? null : await AsyncStorage.getItem('noval.library.v1');
  const restored = parseLibraryData(JSON.stringify(old?.data ?? (legacy === null ? initial : JSON.parse(legacy))));
  const result = await browserUpdate<BrowserLibrary>('library', current => {
    let data = current ? parseLibraryData(JSON.stringify(current.data)) : restored;
    const bundles = new Set(current?.bundles ?? []);
    for (const bundle of defaultSourceBundles) if (!bundles.has(bundle.id)) {
      data = mergeSources(data, bundle.sources, false).data;
      bundles.add(bundle.id);
    }
    return { data, bundles: [...bundles], progress: current?.progress ?? [] };
  });
  return result.data;
}

export async function saveLibrary(data: LibraryData): Promise<void> {
  const validated = parseLibraryData(JSON.stringify(data));
  await browserUpdate<BrowserLibrary>('library', current => {
    if (!current) throw new Error('书源尚未加载完成。');
    const sources = new Set(validated.definitions.map(definitionId));
    const removed = new Set(current.data.shelf.filter(key => !validated.shelf.includes(key)));
    return { ...current, data: validated, progress: current.progress.filter(item => sources.has(item.sourceId) && !removed.has(bookKey({ sourceId: item.sourceId, id: item.bookId }))) };
  });
}

export async function loadShelfBook(sourceId: string, bookId: string): Promise<Book | null> {
  const current = await browserRead<BrowserLibrary>('library');
  return current ? getShelfBooks(current.data).find(book => book.sourceId === sourceId && book.id === bookId) ?? null : null;
}

export async function loadReadingProgress(sourceId: string, bookId: string): Promise<ReadingProgress | null> {
  const current = await browserRead<BrowserLibrary>('library');
  const online = current?.progress.find(item => item.sourceId === sourceId && item.bookId === bookId);
  const offline = await loadOfflineProgress(sourceId, bookId);
  return offline && (!online || offline.updatedAt >= online.updatedAt) ? offline : online ?? null;
}

export async function saveReadingProgress(progress: ReadingProgress): Promise<void> {
  if (!progress.sourceId || !progress.bookId || !progress.chapterId || !Number.isSafeInteger(progress.offset) || progress.offset < 0 || !Number.isSafeInteger(progress.updatedAt) || progress.updatedAt < 0 || typeof progress.chapterTitle !== 'string') throw new Error('阅读进度格式无效。');
  if (await getDownload(progress.sourceId, progress.bookId)) return saveOfflineProgress(progress);
  await browserUpdate<BrowserLibrary>('library', current => {
    if (!current?.data.definitions.some(entry => definitionId(entry) === progress.sourceId)) throw new Error('书源已被删除，无法保存进度。');
    const previous = current.progress.find(item => item.sourceId === progress.sourceId && item.bookId === progress.bookId);
    if (previous && previous.updatedAt > progress.updatedAt) return current;
    const items = [...current.progress.filter(item => item !== previous), { ...progress, chapterTitle: progress.chapterTitle.slice(0, 512) }].sort((a, b) => b.updatedAt - a.updatedAt);
    let recent = 0;
    return { ...current, progress: items.filter(item => current.data.shelf.includes(bookKey({ sourceId: item.sourceId, id: item.bookId })) || recent++ < 200) };
  });
}
