import type { Book, Chapter, ReadingProgress } from '../domain/books';
import type { Download } from '../offline/repository';
import { browserBatch, browserRead } from './browser-store';
import type { LibraryData } from '../sources/management';

export type BrowserLibrary = { data: LibraryData; bundles: string[]; progress: ReadingProgress[] };
let migrating: Promise<void> | undefined;

async function migrate() {
  if (await browserRead<boolean>('sqlite-migrated')) return;
  // A deployment may restore isolation headers later. Do not permanently mark
  // inaccessible SQLite data as migrated or replace newer IndexedDB records.
  if (!globalThis.crossOriginIsolated) return;
  const entries: [string, unknown][] = [];
  // Old SQLite data exists only on secure origins with OPFS. Fresh installs and
  // LAN HTTP pages use IndexedDB without loading a WASM worker or shared memory.
  let oldFiles = false;
  if (globalThis.crossOriginIsolated && navigator.storage?.getDirectory) {
    const root = await navigator.storage.getDirectory();
    try { await root.getDirectoryHandle('expo-sqlite'); oldFiles = true; }
    catch (error) { if (!(error instanceof DOMException && error.name === 'NotFoundError')) throw error; }
  }
  if (oldFiles) {
    const { openDatabaseAsync } = await import('expo-sqlite');
    for (const name of ['noval-library.db', 'noval-offline.db']) {
      const db = await openDatabaseAsync(name);
      try {
        const tables = new Set((await db.getAllAsync<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table'")).map(row => row.name));
        if (name === 'noval-library.db' && tables.has('library_settings')) {
          const row = await db.getFirstAsync<{ version: number; definitions: string }>('SELECT version, definitions FROM library_settings WHERE id = 1');
          if (row) {
            if (row.version !== 1) throw new Error('本地书源版本无效，请更新应用。');
            const shelf = await db.getAllAsync<{ source_id: string; book_id: string; metadata: string | null }>('SELECT source_id, book_id, metadata FROM shelf_books ORDER BY position');
            const progress = tables.has('reading_progress') ? await db.getAllAsync<ReadingProgress>('SELECT source_id AS sourceId, book_id AS bookId, chapter_id AS chapterId, chapter_title AS chapterTitle, offset, updated_at AS updatedAt FROM reading_progress') : [];
            const bundles = tables.has('default_source_bundles') ? (await db.getAllAsync<{ id: string }>('SELECT id FROM default_source_bundles')).map(item => item.id) : [];
            entries.push(['library', { data: { version: 1, definitions: JSON.parse(row.definitions), shelf: shelf.map(item => `${item.source_id}/${item.book_id}`), shelfBooks: shelf.flatMap(item => item.metadata ? [JSON.parse(item.metadata) as Book] : []) }, bundles, progress } satisfies BrowserLibrary]);
          }
        }
        if (name === 'noval-offline.db') {
          if (tables.has('downloads')) entries.push(['downloads', (await db.getAllAsync<{ metadata: string }>('SELECT metadata FROM downloads')).map(row => JSON.parse(row.metadata) as Download)]);
          if (tables.has('offline_chapters')) for (const row of await db.getAllAsync<{ source_id: string; book_id: string; chapter_id: string; content: string }>('SELECT * FROM offline_chapters')) entries.push([`chapter/${row.source_id}/${row.book_id}/${row.chapter_id}`, JSON.parse(row.content) as Chapter]);
          if (tables.has('offline_progress')) for (const row of await db.getAllAsync<{ source_id: string; book_id: string; metadata: string }>('SELECT * FROM offline_progress')) entries.push([`progress/${row.source_id}/${row.book_id}`, JSON.parse(row.metadata) as ReadingProgress]);
        }
      } finally { await db.closeAsync(); }
    }
  }
  // Keep old databases and AsyncStorage intact, including when this transaction fails.
  const missing: [string, unknown][] = [];
  for (const entry of entries) if (await browserRead(entry[0]) === undefined) missing.push(entry);
  await browserBatch([...missing, ['sqlite-migrated', true]]);
}

export function ensureBrowserMigration(): Promise<void> {
  migrating ??= (navigator.locks ? navigator.locks.request('noval-storage-migration', migrate) : migrate()).catch(error => { migrating = undefined; throw error; });
  return migrating;
}
