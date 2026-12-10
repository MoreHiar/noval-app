const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Module = require('node:module');
const { DatabaseSync } = require('node:sqlite');
const { test } = require('node:test');
const ts = require('typescript');
require.extensions['.ts'] = (module, filename) => module._compile(ts.transpileModule(fs.readFileSync(filename, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText, filename);
const { createOfflineDatabase } = require('../src/offline/database.ts');
const book = { sourceId: 'source', id: 'book', title: '离线作品', author: '作者', summary: '', category: '小说', status: '连载中', accent: '#123456' };
const meta = (id, locked = false) => ({ id, bookId: book.id, title: `第${id}章`, locked });
const chapter = id => ({ ...meta(id), paragraphs: [`正文${id}`] });
const adapter = (overrides = {}) => ({ info: { id: book.sourceId, name: '书源', kind: 'builtin' }, search: async () => [], getBook: async () => book, getChapters: async () => ['1', '2', '3', '4', '5', '6'].map(id => meta(id)), getChapter: async (_bookId, id) => chapter(id), ...overrides });
function sqlDatabase(filename = ':memory:') {
  const raw = new DatabaseSync(filename);
  let fail = false;
  return { raw, setFail: value => { fail = value; }, db: {
    execAsync: async sql => raw.exec(sql),
    runAsync: async (sql, ...args) => { if (fail && sql.startsWith('INSERT INTO downloads')) throw new Error('disk full'); return raw.prepare(sql).run(...args); },
    getFirstAsync: async (sql, ...args) => raw.prepare(sql).get(...args) ?? null,
    getAllAsync: async (sql, ...args) => raw.prepare(sql).all(...args),
    withTransactionAsync: async action => { raw.exec('BEGIN'); try { await action(); raw.exec('COMMIT'); } catch (error) { raw.exec('ROLLBACK'); throw error; } },
  } };
}
async function harness(t) {
  const sql = sqlDatabase();
  const resources = new Map();
  const assets = {
    storeAsset: async (scope, owner, url, signal) => { signal?.throwIfAborted(); const key = `noval-asset:${scope}/${encodeURIComponent(owner)}/${encodeURIComponent(url)}`; resources.set(key, url); return key; },
    resolveAsset: async key => { if (!key.startsWith('noval-asset:')) return key; if (!resources.has(key)) throw new Error('missing file'); return `file:${key}`; },
    hasAsset: async key => !key.startsWith('noval-asset:') || resources.has(key),
    removeAssets: async (scope, owner) => { for (const key of resources.keys()) if (key.startsWith(`noval-asset:${scope}/${owner === undefined ? '' : `${encodeURIComponent(owner)}/`}`)) resources.delete(key); },
  };
  const files = ['assets', 'repository', 'prefetch', 'reading', 'downloads'].map(name => require.resolve(`../src/offline/${name}.ts`));
  const original = files.map(filename => require.cache[filename]);
  files.forEach(filename => { delete require.cache[filename]; });
  require.cache[files[0]] = { id: files[0], filename: files[0], loaded: true, exports: assets };
  const load = Module._load;
  t.mock.method(Module, '_load', function(request, parent, isMain) {
    if (request === 'expo-sqlite') return { openDatabaseAsync: async () => sql.db };
    return load.call(this, request, parent, isMain);
  });
  const repository = require('../src/offline/repository.ts');
  const prefetch = require('../src/offline/prefetch.ts');
  const reading = require('../src/offline/reading.ts');
  const downloads = require('../src/offline/downloads.ts');
  t.after(async () => {
    await prefetch.clearPrefetch();
    sql.raw.close();
    files.forEach((filename, index) => { if (original[index]) require.cache[filename] = original[index]; else delete require.cache[filename]; });
  });
  return { ...sql, resources, repository, prefetch, reading, downloads };
}
async function eventually(check) {
  for (let index = 0; index < 100; index++) { if (await check()) return; await new Promise(setImmediate); }
  assert.fail('operation did not settle');
}

test('download bodies and catalog survive closing SQLite; failed commit rolls back completion and body together', async t => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'noval-offline-'));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const filename = path.join(directory, 'offline.db');
  const first = sqlDatabase(filename);
  const store = await createOfflineDatabase(first.db);
  const manifest = { book, sourceName: '书源', chapters: [meta('1'), meta('2')], completed: ['1'], updatedAt: 1 };
  await store.commit(manifest, chapter('1'));
  first.setFail(true);
  await assert.rejects(store.commit({ ...manifest, completed: ['1', '2'] }, chapter('2')), /disk full/);
  assert.equal(await store.chapter(book.sourceId, book.id, '2'), null);
  assert.deepEqual((await store.get(book.sourceId, book.id)).completed, ['1']);
  first.raw.close();
  const second = sqlDatabase(filename);
  t.after(() => second.raw.close());
  const cold = await createOfflineDatabase(second.db);
  assert.deepEqual(await cold.chapter(book.sourceId, book.id, '1'), chapter('1'));
  assert.deepEqual(await cold.list(), [manifest]);
  const progress = { sourceId: book.sourceId, bookId: book.id, chapterId: '1', chapterTitle: '第一章', offset: 42, updatedAt: 200 };
  await cold.saveProgress(progress);
  await cold.saveProgress({ ...progress, offset: 0, updatedAt: 100 });
  assert.deepEqual(await cold.progress(book.sourceId, book.id), progress);
  await cold.remove(book.sourceId, book.id);
  assert.equal(await cold.progress(book.sourceId, book.id), null);
  assert.deepEqual(await cold.list(), []);
  assert.equal(await cold.chapter(book.sourceId, book.id, '1'), null);
});

test('manga images and companion font are downloaded; a removed source reads from disk without network', async t => {
  const { repository, reading, downloads, resources } = await harness(t);
  const manga = { ...book, mediaType: 'manga' };
  const content = { ...chapter('1'), paragraphs: [], imageUrls: ['https://cdn/a.png', 'https://cdn/b.png'], fontUrl: 'https://cdn/font.otf' };
  await downloads.startDownload(adapter({ getChapters: async () => [meta('1'), meta('2', true)], getChapter: async () => content }), manga, [meta('1'), meta('2', true)]);
  assert.equal(resources.size, 3);
  const source = reading.offlineSource(book.sourceId);
  assert.equal((await source.getBook(book.id)).mediaType, 'manga');
  assert.equal((await source.getChapters(book.id)).length, 2);
  const local = await source.getChapter(book.id, '1');
  assert.ok(local.imageUrls.every(url => url.startsWith('file:noval-asset:downloads/')));
  assert.match(local.fontUrl, /^file:noval-asset:/);
  assert.deepEqual((await repository.getDownload(book.sourceId, book.id)).completed, ['1']);
  await assert.rejects(source.getChapter(book.id, '2'), /尚未下载/);
  const cancel = new AbortController(); cancel.abort();
  await assert.rejects(source.getChapter(book.id, '1', cancel.signal), { name: 'AbortError' });
});

test('partial failures can resume, valid chapters are skipped, and missing images are repaired', async t => {
  const { repository, downloads, resources } = await harness(t);
  const calls = [];
  let fail = true;
  const source = adapter({ getChapters: async () => [meta('1'), meta('2'), meta('3', true)], getChapter: async (_bookId, id) => { calls.push(id); if (id === '2' && fail) throw new Error('network offline'); return { ...chapter(id), imageUrls: [`https://cdn/${id}.png`] }; } });
  const catalog = [meta('1'), meta('2'), meta('3', true)];
  await downloads.startDownload(source, book, catalog);
  assert.deepEqual((await repository.getDownload(book.sourceId, book.id)).completed, ['1']);
  fail = false;
  await downloads.startDownload(source, book, catalog);
  assert.deepEqual(calls, ['1', '2', '2']);
  assert.deepEqual((await repository.getDownload(book.sourceId, book.id)).completed, ['1', '2']);
  resources.clear();
  await downloads.startDownload(source, book, catalog);
  assert.deepEqual(calls, ['1', '2', '2', '1', '2']);
  assert.equal(resources.size, 2);
});

test('cancellation preserves completed chapters and deletion waits for in-flight transfers', async t => {
  const { repository, downloads } = await harness(t);
  let entered;
  const started = new Promise(resolve => { entered = resolve; });
  const source = adapter({ getChapter: async (_bookId, id, signal) => {
    if (id === '1') return chapter(id);
    entered();
    return new Promise((_resolve, reject) => signal.addEventListener('abort', () => reject(new DOMException('cancelled', 'AbortError')), { once: true }));
  } });
  const task = downloads.startDownload(source, book, [meta('1'), meta('2')]);
  await started;
  await downloads.waitForDownload(repository.offlineKey(book.sourceId, book.id));
  await task;
  const saved = await repository.getDownload(book.sourceId, book.id);
  assert.deepEqual(saved.completed, ['1']);
  await repository.deleteDownload(saved);
  assert.deepEqual(await repository.listDownloads(), []);
  assert.equal(await repository.readOfflineChapter(book.sourceId, book.id, '1'), null);
});

test('prefetch follows the selected count, skips locked chapters, and background clearing preserves downloads', async t => {
  const { repository, downloads, prefetch, resources } = await harness(t);
  await downloads.startDownload(adapter({ getChapters: async () => [meta('1')] }), book, [meta('1')]);
  const calls = [];
  const source = adapter({ getChapter: async (_bookId, id) => { calls.push(id); return { ...chapter(id), imageUrls: [`https://cdn/${id}.png`] }; } });
  const catalog = [meta('1'), meta('2'), meta('3', true), meta('4'), meta('5')];
  prefetch.prefetchNext(source, book.id, catalog, '1', 3);
  await eventually(async () => !!await prefetch.readPrefetchedChapter(book.sourceId, book.id, '4'));
  assert.deepEqual(calls, ['2', '4']);
  assert.equal(await prefetch.readPrefetchedChapter(book.sourceId, book.id, '5'), null);
  assert.equal(resources.size, 2);
  await prefetch.clearPrefetch();
  assert.equal(await prefetch.readPrefetchedChapter(book.sourceId, book.id, '2'), null);
  assert.equal(resources.size, 0);
  assert.deepEqual((await repository.readOfflineChapter(book.sourceId, book.id, '1')).paragraphs, ['正文1']);
  calls.length = 0;
  prefetch.prefetchNext(source, book.id, catalog, '1', 0);
  await new Promise(setImmediate);
  assert.deepEqual(calls, []);
});

test('clearing a session aborts a prefetch and waits before deleting partially written assets', async t => {
  const { prefetch, resources } = await harness(t);
  let entered;
  const started = new Promise(resolve => { entered = resolve; });
  const source = adapter({ getChapter: async (_bookId, id, signal) => {
    entered();
    await new Promise(resolve => signal.addEventListener('abort', resolve, { once: true }));
    return chapter(id); // Simulate a source that resolves just after cancellation.
  } });
  prefetch.prefetchNext(source, book.id, [meta('1'), meta('2')], '1', 1);
  await started;
  await prefetch.clearPrefetch();
  assert.equal(await prefetch.readPrefetchedChapter(book.sourceId, book.id, '2'), null);
  assert.equal(resources.size, 0);
});

test('a persistent 429 pauses the book at the same chapter, preserves progress and never requests later chapters', async t => {
  const { downloads, repository } = await harness(t);
  const transfer = require('../src/offline/transfer-policy.ts');
  const { SourceHttpError } = require('../src/sources/request-policy.ts');
  const original = transfer.withRateLimitRetry;
  const waitingStates = [];
  t.mock.method(transfer, 'withRateLimitRetry', (operation, options) => original(operation, { ...options, random: () => 0, delay: async () => {
    waitingStates.push(downloads.getDownloadJobs().find(job => job.key === repository.offlineKey(book.sourceId, book.id)).state);
  } }));
  const calls = [];
  const source = adapter({ getChapters: async () => [meta('1'), meta('2'), meta('3')], getChapter: async (_bookId, id) => { calls.push(id); if (id === '2') throw new SourceHttpError(429, '30'); return chapter(id); } });
  await downloads.startDownload(source, book, [meta('1'), meta('2'), meta('3')]);
  assert.deepEqual(calls, ['1', '2', '2', '2', '2']);
  assert.deepEqual(waitingStates, ['waiting', 'waiting', 'waiting']);
  assert.deepEqual((await repository.getDownload(book.sourceId, book.id)).completed, ['1']);
  const job = downloads.getDownloadJobs().find(job => job.key === repository.offlineKey(book.sourceId, book.id));
  assert.equal(job.state, 'paused');
  assert.equal(job.completed, 1);
  assert.match(job.error, /限流/);
});

test('same-source books queue and queued cancellation does not block the active book', async t => {
  const { downloads, repository, prefetch } = await harness(t);
  let entered, finish;
  const started = new Promise(resolve => { entered = resolve; });
  const gate = new Promise(resolve => { finish = resolve; });
  const source = adapter({ getChapters: async bookId => [{ ...meta('1'), bookId }], getChapter: async (bookId, id) => { entered(); await gate; return { ...chapter(id), bookId }; } });
  const first = downloads.startDownload(source, book, [meta('1')]);
  await started;
  const other = { ...book, id: 'book-2' };
  const second = downloads.startDownload(source, other, [{ ...meta('1'), bookId: other.id }]);
  await eventually(async () => !!await repository.getDownload(other.sourceId, other.id));
  assert.equal(downloads.getDownloadJobs().find(job => job.key === repository.offlineKey(other.sourceId, other.id)).state, 'queued');
  const prefetchCalls = [];
  prefetch.prefetchNext(adapter({ getChapter: async (_bookId, id) => { prefetchCalls.push(id); return chapter(id); } }), book.id, [meta('1'), meta('2')], '1', 1);
  await new Promise(setImmediate);
  assert.deepEqual(prefetchCalls, []);
  await downloads.waitForDownload(repository.offlineKey(other.sourceId, other.id));
  await second;
  const thirdBook = { ...book, id: 'book-3' };
  const third = downloads.startDownload(source, thirdBook, [{ ...meta('1'), bookId: thirdBook.id }]);
  await eventually(async () => !!await repository.getDownload(thirdBook.sourceId, thirdBook.id));
  assert.equal(downloads.getDownloadJobs().find(job => job.key === repository.offlineKey(thirdBook.sourceId, thirdBook.id)).state, 'queued');
  finish(); await first; await third;
  assert.deepEqual((await repository.getDownload(book.sourceId, book.id)).completed, ['1']);
});

test('cached manga images use their public backup on failure and retain rate-limit backoff', async t => {
  const { repository } = await harness(t);
  const assets = require('../src/offline/assets.ts');
  const store = assets.storeAsset;
  const attempts = [];
  t.mock.method(assets, 'storeAsset', async (scope, owner, url, signal) => {
    attempts.push(url);
    if (url.includes('/expired')) throw new Error('HTTP 403');
    if (url.includes('/limited')) { const error = new Error('HTTP 429'); error.status = 429; throw error; }
    return store(scope, owner, url, signal);
  });
  const local = await repository.localizeChapter({ ...chapter('1'), imageUrls: ['https://cdn/expired'], imageFallbackUrls: ['https://backup/image'] }, 'downloads', 'owner');
  assert.deepEqual(attempts, ['https://cdn/expired', 'https://backup/image']);
  assert.equal(local.imageFallbackUrls, undefined);
  assert.equal(local.imageUrls.length, 1);
  attempts.length = 0;
  await assert.rejects(repository.localizeChapter({ ...chapter('2'), imageUrls: ['https://cdn/limited'], imageFallbackUrls: ['https://backup/image'] }, 'downloads', 'owner'), /429/);
  assert.deepEqual(attempts, ['https://cdn/limited']);
});
