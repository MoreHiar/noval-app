import type { SQLiteDatabase } from 'expo-sqlite';
import type { Chapter, ChapterMeta, ReadingProgress } from '../domain/books';
import type { Download } from './repository';
type Database = Pick<SQLiteDatabase, 'execAsync' | 'runAsync' | 'getFirstAsync' | 'getAllAsync' | 'withTransactionAsync'>;

export async function createOfflineDatabase(db: Database) {
  await db.execAsync(`
    PRAGMA journal_mode = WAL;
    PRAGMA journal_size_limit = 1048576;
    CREATE TABLE IF NOT EXISTS downloads (
      source_id TEXT NOT NULL, book_id TEXT NOT NULL, metadata TEXT NOT NULL,
      PRIMARY KEY (source_id, book_id)
    );
    CREATE TABLE IF NOT EXISTS offline_progress (
      source_id TEXT NOT NULL, book_id TEXT NOT NULL, metadata TEXT NOT NULL, updated_at INTEGER NOT NULL,
      PRIMARY KEY (source_id, book_id)
    );
    CREATE TABLE IF NOT EXISTS offline_chapters (
      source_id TEXT NOT NULL, book_id TEXT NOT NULL, chapter_id TEXT NOT NULL, content TEXT NOT NULL,
      PRIMARY KEY (source_id, book_id, chapter_id)
    );
  `);
  let queue: Promise<unknown> = Promise.resolve();
  function serialize<T>(action: () => Promise<T>) {
    const operation = queue.then(action);
    queue = operation.catch(() => undefined);
    return operation;
  }
  async function write(download: Download) {
    await db.runAsync('INSERT INTO downloads (source_id, book_id, metadata) VALUES (?, ?, ?) ON CONFLICT(source_id, book_id) DO UPDATE SET metadata = excluded.metadata', download.book.sourceId, download.book.id, JSON.stringify(download));
  }
  return {
    list: () => serialize(async () => (await db.getAllAsync<{ metadata: string }>('SELECT metadata FROM downloads')).map(row => JSON.parse(row.metadata) as Download)),
    get: (sourceId: string, bookId: string) => serialize(async () => {
      const row = await db.getFirstAsync<{ metadata: string }>('SELECT metadata FROM downloads WHERE source_id = ? AND book_id = ?', sourceId, bookId);
      return row ? JSON.parse(row.metadata) as Download : undefined;
    }),
    save: (download: Download) => serialize(() => write(download)),
    chapter: (sourceId: string, bookId: string, chapterId: string) => serialize(async () => {
      const row = await db.getFirstAsync<{ content: string }>('SELECT content FROM offline_chapters WHERE source_id = ? AND book_id = ? AND chapter_id = ?', sourceId, bookId, chapterId);
      return row ? JSON.parse(row.content) as Chapter : null;
    }),
    commit: (download: Download, chapter: Chapter) => serialize(() => db.withTransactionAsync(async () => {
      await db.runAsync('INSERT INTO offline_chapters (source_id, book_id, chapter_id, content) VALUES (?, ?, ?, ?) ON CONFLICT(source_id, book_id, chapter_id) DO UPDATE SET content = excluded.content', download.book.sourceId, chapter.bookId, chapter.id, JSON.stringify(chapter));
      await write(download);
    })),
    updateCatalog: (sourceId: string, bookId: string, chapters: ChapterMeta[]) => serialize(async () => {
      const row = await db.getFirstAsync<{ metadata: string }>('SELECT metadata FROM downloads WHERE source_id = ? AND book_id = ?', sourceId, bookId);
      if (row) await write({ ...JSON.parse(row.metadata) as Download, chapters });
    }),
    progress: (sourceId: string, bookId: string) => serialize(async () => {
      const row = await db.getFirstAsync<{ metadata: string }>('SELECT metadata FROM offline_progress WHERE source_id = ? AND book_id = ?', sourceId, bookId);
      return row ? JSON.parse(row.metadata) as ReadingProgress : null;
    }),
    saveProgress: (progress: ReadingProgress) => serialize(async () => {
      if (!Number.isSafeInteger(progress.offset) || progress.offset < 0 || !Number.isSafeInteger(progress.updatedAt) || progress.updatedAt < 0) throw new Error('阅读进度格式无效。');
      await db.runAsync('INSERT INTO offline_progress (source_id, book_id, metadata, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT(source_id, book_id) DO UPDATE SET metadata = excluded.metadata, updated_at = excluded.updated_at WHERE excluded.updated_at >= updated_at', progress.sourceId, progress.bookId, JSON.stringify(progress), progress.updatedAt);
    }),
    remove: (sourceId: string, bookId: string) => serialize(() => db.withTransactionAsync(async () => {
      await db.runAsync('DELETE FROM offline_chapters WHERE source_id = ? AND book_id = ?', sourceId, bookId);
      await db.runAsync('DELETE FROM offline_progress WHERE source_id = ? AND book_id = ?', sourceId, bookId);
      await db.runAsync('DELETE FROM downloads WHERE source_id = ? AND book_id = ?', sourceId, bookId);
    })),
  };
}
