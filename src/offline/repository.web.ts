import type { Chapter, ChapterMeta, ReadingProgress } from '../domain/books';
import { rateLimitInfo } from '../sources/request-policy';
import { ensureBrowserMigration } from '../storage/browser-migration';
import { browserRead, browserUpdate } from '../storage/browser-store';
import { hasAsset, removeAssets, resolveAsset, storeAsset, type AssetScope } from './assets';

export type Download = { book: import('../domain/books').Book; sourceName: string; chapters: ChapterMeta[]; completed: string[]; updatedAt: number };
export const offlineKey = (sourceId: string, bookId: string) => `${sourceId}/${bookId}`;
type Downloads = Download[];
const ready = ensureBrowserMigration;

export async function listDownloads() { await ready(); return await browserRead<Downloads>('downloads') ?? []; }
export async function getDownload(sourceId: string, bookId: string) { return (await listDownloads()).find(item => item.book.sourceId === sourceId && item.book.id === bookId); }
export async function saveDownload(download: Download) {
  await ready();
  await browserUpdate<Downloads>('downloads', current => [...(current ?? []).filter(item => item.book.sourceId !== download.book.sourceId || item.book.id !== download.book.id), download]);
}
export async function commitOfflineChapter(download: Download, chapter: Chapter) {
  await ready();
  const owner = offlineKey(download.book.sourceId, chapter.bookId);
  await browserUpdate<Downloads>('downloads', current => {
    const previous = current?.find(item => offlineKey(item.book.sourceId, item.book.id) === owner);
    const updated = { ...download, completed: [...new Set([...(previous?.completed ?? []), ...download.completed, chapter.id])], updatedAt: Date.now() };
    return [...(current ?? []).filter(item => offlineKey(item.book.sourceId, item.book.id) !== owner), updated];
  }, () => ({ entries: [[`chapter/${download.book.sourceId}/${download.book.id}/${chapter.id}`, chapter]] }));
}
export async function localizeChapter(chapter: Chapter, scope: AssetScope, owner: string, signal?: AbortSignal): Promise<Chapter> {
  const imageUrls: string[] = [];
  for (const [index, url] of (chapter.imageUrls ?? []).entries()) {
    try { imageUrls.push(await storeAsset(scope, owner, url, signal)); }
    catch (error) {
      const fallback = chapter.imageFallbackUrls?.[index];
      if (signal?.aborted || rateLimitInfo(error) || !fallback) throw error;
      imageUrls.push(await storeAsset(scope, owner, fallback, signal));
    }
  }
  const fontUrl = chapter.fontUrl ? await storeAsset(scope, owner, chapter.fontUrl, signal) : undefined;
  signal?.throwIfAborted();
  return { ...chapter, imageFallbackUrls: undefined, ...(chapter.imageUrls ? { imageUrls } : {}), ...(fontUrl ? { fontUrl } : {}) };
}
export async function resolveChapter(chapter: Chapter): Promise<Chapter> {
  return { ...chapter, ...(chapter.imageUrls ? { imageUrls: await Promise.all(chapter.imageUrls.map(resolveAsset)) } : {}), ...(chapter.fontUrl ? { fontUrl: await resolveAsset(chapter.fontUrl) } : {}) };
}
export async function readOfflineChapter(sourceId: string, bookId: string, chapterId: string) {
  await ready();
  const chapter = await browserRead<Chapter>(`chapter/${sourceId}/${bookId}/${chapterId}`);
  return chapter ? resolveChapter(chapter) : null;
}
export async function deleteDownload(download: Download) {
  await ready();
  await removeAssets('downloads', offlineKey(download.book.sourceId, download.book.id));
  const owner = offlineKey(download.book.sourceId, download.book.id);
  let removed: string[] = [];
  await browserUpdate<Downloads>('downloads', current => {
    removed = (current ?? []).filter(item => offlineKey(item.book.sourceId, item.book.id) === owner).flatMap(item => item.completed.map(id => `chapter/${owner}/${id}`));
    return (current ?? []).filter(item => offlineKey(item.book.sourceId, item.book.id) !== owner);
  }, () => ({ remove: [...removed, `progress/${owner}`] }));
}
export async function hasOfflineChapter(sourceId: string, bookId: string, chapterId: string) {
  await ready();
  const chapter = await browserRead<Chapter>(`chapter/${sourceId}/${bookId}/${chapterId}`);
  if (!chapter) return false;
  for (const uri of [...(chapter.imageUrls ?? []), ...(chapter.fontUrl ? [chapter.fontUrl] : [])]) if (!await hasAsset(uri)) return false;
  return true;
}
export async function loadOfflineProgress(sourceId: string, bookId: string) { await ready(); return await browserRead<ReadingProgress>(`progress/${sourceId}/${bookId}`) ?? null; }
export async function saveOfflineProgress(progress: ReadingProgress) {
  await ready();
  if (!Number.isSafeInteger(progress.offset) || progress.offset < 0 || !Number.isSafeInteger(progress.updatedAt) || progress.updatedAt < 0) throw new Error('阅读进度格式无效。');
  await browserUpdate<ReadingProgress>(`progress/${progress.sourceId}/${progress.bookId}`, old => !old || old.updatedAt <= progress.updatedAt ? progress : old);
}
export async function updateOfflineCatalog(sourceId: string, bookId: string, chapters: ChapterMeta[]) {
  const download = await getDownload(sourceId, bookId);
  if (download) await saveDownload({ ...download, chapters });
}
