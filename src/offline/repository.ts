import { rateLimitInfo } from '../sources/request-policy';
import { openDatabaseAsync } from 'expo-sqlite';
import type { Book, Chapter, ChapterMeta, ReadingProgress } from '../domain/books';
import { hasAsset, removeAssets, resolveAsset, storeAsset, type AssetScope } from './assets';
import { createOfflineDatabase } from './database';

export type Download = { book: Book; sourceName: string; chapters: ChapterMeta[]; completed: string[]; updatedAt: number };
export const offlineKey = (sourceId: string, bookId: string) => `${sourceId}/${bookId}`;
let repository: ReturnType<typeof createOfflineDatabase> | undefined;
function database() {
  repository ??= openDatabaseAsync('noval-offline.db').then(createOfflineDatabase).catch(error => { repository = undefined; throw error; });
  return repository;
}
export async function listDownloads() { return (await database()).list(); }
export async function getDownload(sourceId: string, bookId: string) { return (await database()).get(sourceId, bookId); }
export async function saveDownload(download: Download) { return (await database()).save(download); }
export async function commitOfflineChapter(download: Download, chapter: Chapter) { return (await database()).commit(download, chapter); }
export async function localizeChapter(chapter: Chapter, scope: AssetScope, owner: string, signal?: AbortSignal): Promise<Chapter> {
  const imageUrls: string[] = [];
  // Serial transfers bound memory usage even for very long comic chapters.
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
  return { ...chapter,
    ...(chapter.imageUrls ? { imageUrls: await Promise.all(chapter.imageUrls.map(resolveAsset)) } : {}),
    ...(chapter.fontUrl ? { fontUrl: await resolveAsset(chapter.fontUrl) } : {}),
  };
}
export async function readOfflineChapter(sourceId: string, bookId: string, chapterId: string) {
  const chapter = await (await database()).chapter(sourceId, bookId, chapterId);
  return chapter ? resolveChapter(chapter) : null;
}
export async function deleteDownload(download: Download) {
  const { sourceId, id } = download.book;
  await removeAssets('downloads', offlineKey(sourceId, id));
  await (await database()).remove(sourceId, id);
}

export async function hasOfflineChapter(sourceId: string, bookId: string, chapterId: string) {
  const chapter = await (await database()).chapter(sourceId, bookId, chapterId);
  if (!chapter) return false;
  for (const uri of [...(chapter.imageUrls ?? []), ...(chapter.fontUrl ? [chapter.fontUrl] : [])]) if (!await hasAsset(uri)) return false;
  return true;
}

export async function loadOfflineProgress(sourceId: string, bookId: string) { return (await database()).progress(sourceId, bookId); }
export async function saveOfflineProgress(progress: ReadingProgress) { return (await database()).saveProgress(progress); }

export async function updateOfflineCatalog(sourceId: string, bookId: string, chapters: ChapterMeta[]) { return (await database()).updateCatalog(sourceId, bookId, chapters); }
