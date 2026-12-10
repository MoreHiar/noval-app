const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { test } = require('node:test');
const ts = require('typescript');
const { chromium } = require('playwright');

// Run the production IndexedDB code in a browser, including transaction aborts
// and separate tabs. Asset transfer is outside this storage test's scope.
test('web storage persists across tabs and rolls back partial offline writes', async t => {
  const modules = {
    '/storage/browser-store': 'src/storage/browser-store.ts',
    '/storage/browser-migration': 'src/storage/browser-migration.ts',
    '/offline/repository': 'src/offline/repository.web.ts',
    '/sources/request-policy': 'src/sources/request-policy.ts',
  };
  const server = http.createServer((req, res) => {
    if (modules[req.url]) {
      res.setHeader('Content-Type', 'text/javascript');
      return res.end(ts.transpileModule(fs.readFileSync(path.join(__dirname, '..', modules[req.url]), 'utf8'), { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText);
    }
    if (req.url === '/offline/assets') {
      res.setHeader('Content-Type', 'text/javascript');
      return res.end('export const hasAsset = async () => true, removeAssets = async () => {}, resolveAsset = async uri => uri, storeAsset = async () => { throw Error("unexpected asset transfer"); };');
    }
    res.setHeader('Content-Type', 'text/html');
    res.end('<!doctype html><title>Storage regression</title>');
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const browser = await chromium.launch({ headless: true, ...(process.env.NOVAL_CHROME_CHANNEL ? { channel: process.env.NOVAL_CHROME_CHANNEL } : {}) });
  t.after(() => browser.close());
  const context = await browser.newContext();
  const pages = await Promise.all([context.newPage(), context.newPage()]);
  const origin = `http://127.0.0.1:${server.address().port}`;
  await Promise.all(pages.map(page => page.goto(origin)));
  const [one, two] = pages;

  await t.test('concurrent tabs preserve every update and a reload restores data', async () => {
    await Promise.all(pages.map(page => page.evaluate(async () => {
      const store = await import('/storage/browser-store');
      for (let i = 0; i < 20; i++) await store.browserUpdate('counter', value => (value ?? 0) + 1);
    })));
    await one.reload();
    assert.equal(await one.evaluate(async () => (await import('/storage/browser-store')).browserRead('counter')), 40);
  });

  await t.test('an uncloneable chapter rolls back its completion marker', async () => {
    const result = await one.evaluate(async () => {
      const store = await import('/storage/browser-store');
      await store.browserBatch([['atomic', { completed: [] }]]);
      let failed = false;
      try { await store.browserUpdate('atomic', () => ({ completed: ['bad'] }), () => ({ entries: [['bad-chapter', () => {}]] })); }
      catch { failed = true; }
      return { failed, record: await store.browserRead('atomic'), chapter: await store.browserRead('bad-chapter') };
    });
    assert.equal(result.failed, true);
    assert.deepEqual(result.record, { completed: [] });
    assert.equal(result.chapter, undefined);
  });

  await t.test('offline commits retain concurrent chapters and already localized images', async () => {
    await Promise.all(pages.map((page, index) => page.evaluate(async id => {
      const repo = await import('/offline/repository');
      await repo.commitOfflineChapter({ book: { sourceId: 'source', id: 'book' }, chapters: [], completed: [], sourceName: '测试', updatedAt: 0 }, { id, bookId: 'book', title: id, paragraphs: [], imageUrls: ['noval-asset:downloads/local-image'] });
    }, String(index))));
    await two.reload();
    const result = await two.evaluate(async () => {
      const repo = await import('/offline/repository');
      const download = await repo.getDownload('source', 'book');
      return { completed: download.completed.sort(), first: await repo.readOfflineChapter('source', 'book', '0'), second: await repo.readOfflineChapter('source', 'book', '1') };
    });
    assert.deepEqual(result.completed, ['0', '1']);
    assert.deepEqual(result.first.imageUrls, ['noval-asset:downloads/local-image']);
    assert.equal(result.second.id, '1');
  });

  await t.test('a page without isolation headers leaves old SQLite migration pending', async () => {
    assert.equal(await one.evaluate(async () => {
      await (await import('/storage/browser-migration')).ensureBrowserMigration();
      return (await import('/storage/browser-store')).browserRead('sqlite-migrated');
    }), undefined);
  });
});
