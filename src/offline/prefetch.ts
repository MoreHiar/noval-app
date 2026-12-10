import { beginBackgroundRequests, rateLimitInfo } from '../sources/request-policy';
import type { Chapter, ChapterMeta, SourceAdapter } from '../domain/books';
import { removeAssets } from './assets';
import { localizeChapter, hasOfflineChapter, resolveChapter } from './repository';

const chapters = new Map<string, Chapter>();
const owners = new Set<string>();
let controller: AbortController | undefined;
let activeSource = '';
const suspended = new Map<string, number>();
export function suspendPrefetch(sourceId: string) {
  suspended.set(sourceId, (suspended.get(sourceId) ?? 0) + 1);
  if (activeSource === sourceId) controller?.abort();
  return () => { const count = (suspended.get(sourceId) ?? 1) - 1; if (count > 0) suspended.set(sourceId, count); else suspended.delete(sourceId); };
}
let work: Promise<unknown> = Promise.resolve();
const keyOf = (sourceId: string, bookId: string, chapterId: string) => JSON.stringify([sourceId, bookId, chapterId]);
export function clearPrefetch() {
  controller?.abort(); controller = undefined; chapters.clear(); owners.clear();
  // Wait for cancelled file writes before deleting the session directory.
  const operation = work.catch(() => undefined).then(() => removeAssets('prefetch'));
  work = operation.catch(() => undefined);
  return operation;
}
export async function readPrefetchedChapter(sourceId: string, bookId: string, chapterId: string) {
  const chapter = chapters.get(keyOf(sourceId, bookId, chapterId));
  if (!chapter) return null;
  try { return await resolveChapter(chapter); } catch { return null; }
}
export function prefetchNext(source: SourceAdapter, bookId: string, catalog: ChapterMeta[], chapterId: string, count: number) {
  if (suspended.has(source.info.id)) return () => {};
  controller?.abort();
  activeSource = source.info.id;
  const request = new AbortController(); controller = request;
  const index = catalog.findIndex(item => item.id === chapterId);
  const targets = index < 0 ? [] : catalog.slice(index + 1, index + 1 + count).filter(item => !item.locked);
  // Retain the two previous chapters while a virtualized comic list still displays them.
  const keep = new Set(catalog.slice(Math.max(0, index - 2), index + 1 + count).map(item => keyOf(source.info.id, bookId, item.id)));
  for (const key of chapters.keys()) if (!keep.has(key)) chapters.delete(key);
  const operation = work.catch(() => undefined).then(async () => {
    request.signal.throwIfAborted();
    for (const key of owners) if (!keep.has(key)) { await removeAssets('prefetch', key); owners.delete(key); }
    const endBackground = beginBackgroundRequests(bookId);
    try {
      for (const meta of targets) {
        request.signal.throwIfAborted();
        const key = keyOf(source.info.id, bookId, meta.id);
        if (chapters.has(key)) continue;
        try {
          // Downloaded chapters already include their images and fonts.
          if (await hasOfflineChapter(source.info.id, bookId, meta.id)) continue;
          const chapter = await source.getChapter(bookId, meta.id, request.signal);
          if (!chapter) continue;
          owners.add(key);
          const local = await localizeChapter(chapter, 'prefetch', key, request.signal);
          if (!request.signal.aborted) chapters.set(key, local);
        } catch (error) { if (request.signal.aborted || rateLimitInfo(error)) break; }
      }
    } finally { endBackground(); }
  });
  work = operation.catch(() => undefined);
  return () => request.abort();
}
