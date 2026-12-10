import type { SourceAdapter } from '../domain/books';
import { getDownload, readOfflineChapter } from './repository';
import { readPrefetchedChapter } from './prefetch';

// Persisted content is immediately available even without a network connection.
export function withOfflineReading(source: SourceAdapter): SourceAdapter {
  return { ...source,
    async getBook(bookId, signal) {
      signal?.throwIfAborted();
      const local = await getDownload(source.info.id, bookId);
      if (local) return local.book;
      return source.getBook(bookId, signal);
    },
    async getChapters(bookId, signal) {
      signal?.throwIfAborted();
      const local = await getDownload(source.info.id, bookId);
      if (local) return local.chapters;
      return source.getChapters(bookId, signal);
    },
    async getChapter(bookId, chapterId, signal) {
      signal?.throwIfAborted();
      try {
        const local = await readOfflineChapter(source.info.id, bookId, chapterId);
        if (local) { signal?.throwIfAborted(); return local; }
      } catch (error) { if (signal?.aborted) throw error; }
      const prefetched = await readPrefetchedChapter(source.info.id, bookId, chapterId);
      signal?.throwIfAborted();
      if (prefetched) return prefetched;
      return source.getChapter(bookId, chapterId, signal);
    },
  };
}
export function offlineSource(sourceId: string): SourceAdapter {
  const unavailable = async () => { throw new Error('书源已删除，此章节尚未下载。'); };
  return withOfflineReading({ info: { id: sourceId, name: '离线缓存', kind: 'builtin', description: '' }, search: async () => [], getBook: unavailable, getChapters: unavailable, getChapter: unavailable });
}
