const assert = require('node:assert/strict');
const fs = require('node:fs');
const { test } = require('node:test');
const ts = require('typescript');
require.extensions['.ts'] = (module, filename) => module._compile(ts.transpileModule(fs.readFileSync(filename, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText, filename);
const imageModule = require.resolve('../src/sources/site-image.ts');
const probes = [];
let imageFailure = false;
require.cache[imageModule] = { id: imageModule, filename: imageModule, loaded: true, exports: { testSiteImage: async url => { probes.push(url); if (imageFailure) throw new Error('图片加载失败'); } } };
const { normalizeSiteHomepage, assertSiteTarget } = require('../src/sources/site-policy.ts');
const { inferSearch, inferListing, inferContent } = require('../src/sources/site-inference.ts');
const { analyzeSiteSource, verifiedSourceJson } = require('../src/sources/site-analysis.ts');
const { createLegadoSearchAdapter, buildSearchRequest } = require('../src/sources/legado-search.ts');
const policy = require('../src/sources/request-policy.ts');
const browser = require('../src/sources/browser-session.ts');
const CryptoJS = require('crypto-js');
const root = 'https://www.manhuahao.com';
const novelRoot = 'https://novels.example';
const listing = (name = '测试漫画') => `<article class="comic-card"><a class="comic-cover" href="/story" title="${name}"><img src="https://img.manhuahao.com/cover.webp" alt="${name}"></a><h3><a href="/story">${name}</a></h3></article>`;
const home = (name = '测试漫画') => `<html><head><title>漫画号 - 漫画阅读</title></head><body><form action="/search" method="get"><input type="search" name="q"></form>${listing(name)}</body></html>`;
const detail = (name = '测试漫画') => `<html><body><h1>${name}</h1><dl><div><dt>作者</dt><dd>测试作者</dd></div></dl><div class="detail-cover"><img src="https://img.manhuahao.com/cover.webp"></div><div data-chapter-list><a href="/story/2.html">第2话</a><a href="/story/1.html">第1话</a></div></body></html>`;
const dynamic = (path = '/story/1.html') => {
  const data = { host: 'www.manhuahao.com', chapter_url: path, comic_status: 'normal', chapter_images: ['https://img.manhuahao.com/1.webp', 'https://img.manhuahao.com/2.webp'], chapter_local_images: [], images_hosts: [], images_base64: false };
  const iv = CryptoJS.enc.Utf8.parse('1234567890abcdef');
  const encrypted = CryptoJS.AES.encrypt(JSON.stringify(data), CryptoJS.enc.Utf8.parse('5V&RoR%Jf@pJPydF'), { iv });
  const payload = CryptoJS.lib.WordArray.create(iv.words.concat(encrypted.ciphertext.words), iv.sigBytes + encrypted.ciphertext.sigBytes).toString(CryptoJS.enc.Base64);
  return `<html><body><div id="chapter-images">加载中</div><script>var params='${payload}';CMS.chapter.init();</script></body></html>`;
};
const rendered = '<html><body><div id="noval-site-images"><img data-src="https://img.manhuahao.com/1.webp"><img src="https://img.manhuahao.com/2.webp"></div></body></html>';
function setup(t, options = {}) {
  probes.length = 0; imageFailure = false;
  t.mock.method(policy.sourceRequestPolicy, 'run', async (_url, _signal, operation) => operation());
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (input, init) => {
    const url = new URL(String(input)); calls.push({ url: url.href, method: init.method, body: init.body });
    const isNovel = url.hostname === 'novels.example';
    let html = url.pathname === '/' ? isNovel ? home('测试小说').replace('漫画号 - 漫画阅读', '小说书屋') : home()
      : url.pathname === '/search' ? options.searchEmpty ? '<html><body>未找到</body></html>' : listing(isNovel ? '测试小说' : '测试漫画')
        : url.pathname === '/story' ? detail(isNovel ? '测试小说' : '测试漫画')
          : url.pathname.startsWith('/story/') ? isNovel ? `<div id="content"><p>${'这是一段真实可见的测试小说正文。'.repeat(8)}</p><p>第二段内容。</p></div>` : dynamic(url.pathname)
            : '<html><body>404</body></html>';
    if (options.formPost) html = html.replace('method="get"', 'method="post"');
    if (options.postOnly && url.pathname === '/search' && init.method === 'GET') html = '<html><body>请提交搜索表单</body></html>';
    return new Response(html, { headers: { 'content-type': 'text/html; charset=utf-8' } });
  });
  t.mock.method(browser, 'loadBrowserPage', async request => {
    assert.equal(request.source, 'manhuahao'); assert.equal(request.selector, '#noval-site-images img');
    return { url: request.url, html: rendered };
  });
  return calls;
}

test('homepage input rejects book/chapter/search URLs, private addresses and cross-site targets', () => {
  assert.equal(normalizeSiteHomepage('www.manhuahao.com'), root + '/');
  assert.equal(normalizeSiteHomepage(' https://www.manhuahao.com/ '), root + '/');
  for (const input of ['https://www.manhuahao.com/story', 'https://www.manhuahao.com/search?q=test', 'http://127.1', 'http://2130706433', 'http://[::1]', 'https://reader.local', 'https://user:pass@books.example', 'https://books.example:8443']) assert.throws(() => normalizeSiteHomepage(input), input);
  assert.equal(assertSiteTarget(root, 'https://manhuahao.com/story').hostname, 'manhuahao.com');
  for (const url of ['https://www.manhuahao.com.evil.example/story', 'https://other.example/story', 'http://www.manhuahao.com/story', 'javascript:alert(1)']) assert.throws(() => assertSiteTarget(root, url));
});

test('search inference preserves ordinary hidden fields and POST form semantics without copying CSRF tokens', () => {
  const result = inferSearch('<form action="/search" method="post"><input type="hidden" name="type" value="novel"><input type="hidden" name="csrf_token" value="secret"><input name="keyword" type="search"></form>', novelRoot);
  const request = buildSearchRequest({ bookSourceName: '书屋', bookSourceUrl: novelRoot, searchUrl: result.url, novalParser: { version: 1 } }, '你好 世界');
  assert.equal(request.init.method, 'POST');
  assert.equal(request.siteOrigin, novelRoot);
  assert.equal(new URLSearchParams(request.init.body).get('keyword'), '你好 世界');
  assert.equal(new URLSearchParams(request.init.body).get('type'), 'novel');
  assert.equal(new URLSearchParams(request.init.body).has('csrf_token'), false);
  assert.match(result.getUrl, /keyword=\{\{key\}\}/);
});

test('homepage listings use reusable rules and Manhuahao placeholders decode public image data', () => {
  const result = inferListing(home(), root);
  assert.equal(result.samples[0].title, '测试漫画');
  assert.equal(result.samples[0].url, root + '/story');
  assert.deepEqual(inferContent(dynamic('/story/1.html'), root, 'manga'), { media: 'manga', rule: '#noval-site-images img' });
  assert.throws(() => inferContent(dynamic('/story/1.html'), 'https://unknown.example', 'manga'), /没有提取/);
});

test('automatic manga tests run the production reader and verify an actual image before releasing import', async t => {
  setup(t);
  const progress = [];
  const result = await analyzeSiteSource(root, 'auto', { onProgress: checks => progress.push(checks) });
  assert.ok(result.checks.every(check => check.state === 'passed'));
  assert.equal(result.document.bookSourceType, 2);
  assert.equal(result.document.novalParser.browser, undefined);
  assert.equal(result.chapterCount, 2); assert.equal(result.contentCount, 2);
  assert.ok(probes.length >= 1);
  const parsed = JSON.parse(verifiedSourceJson(result, root, 'auto'));
  const adapter = createLegadoSearchAdapter(parsed);
  const books = await adapter.search('测试漫画');
  const chapters = await adapter.getChapters(books[0].id);
  assert.equal(chapters[0].title, '第1话');
  assert.equal((await adapter.getChapter(books[0].id, chapters[0].id)).imageUrls.length, 2);
  assert.ok(progress.some(checks => checks.some(check => check.state === 'running')));
  assert.throws(() => verifiedSourceJson(result, novelRoot, 'auto'), /重新解析/);
  assert.throws(() => verifiedSourceJson(result, root, 'novel'), /重新解析/);
  result.document.searchUrl = '/changed';
  assert.throws(() => verifiedSourceJson(result), /重新解析/);
});

test('novel homepages produce reusable sources after full text and search tests', async t => {
  setup(t);
  const result = await analyzeSiteSource(novelRoot, 'novel');
  assert.equal(result.document.bookSourceType, 0);
  assert.ok(result.contentCount > 40);
  assert.equal(result.document.novalParser.browser, undefined);
  assert.ok(result.checks.every(check => check.state === 'passed'));
  assert.equal(probes.length, 0);
  assert.equal(JSON.parse(verifiedSourceJson(result)).bookSourceUrl, novelRoot);
});

test('failed search or unreadable images never provide an importable result', async t => {
  setup(t, { searchEmpty: true });
  let progress;
  await assert.rejects(analyzeSiteSource(root, 'manga', { onProgress: value => { progress = value; } }), /作品列表|搜索/);
  assert.equal(progress.find(check => check.id === 'search').state, 'failed');
  assert.equal(progress.find(check => check.id === 'content').state, 'pending');
  assert.throws(() => verifiedSourceJson({ document: {}, checks: [{ state: 'passed' }] }), /重新解析/);
});

test('image-load failures and cancellation keep the import gate closed', async t => {
  setup(t); imageFailure = true;
  let progress;
  await assert.rejects(analyzeSiteSource(root, 'manga', { onProgress: value => { progress = value; } }), /图片加载失败/);
  assert.equal(progress.find(check => check.id === 'rules').state, 'failed');
  assert.equal(progress.find(check => check.id === 'content').state, 'pending');
  const controller = new AbortController(); controller.abort();
  await assert.rejects(analyzeSiteSource(root, 'manga', { signal: controller.signal }), { name: 'AbortError' });
});

test('Manhuahao snapshots extract public image URLs from decoded page data without exporting temporary blob URLs', () => {
  const { snapshotScript } = require('../src/sources/browser-policy.ts');
  const vm = require('node:vm');
  const snapshot = vm.runInNewContext(snapshotScript('#noval-site-images img', 'manhuahao'), {
    document: { title: '漫画正文', querySelector: () => null, querySelectorAll: () => [], body: { innerText: '' }, documentElement: { outerHTML: '<html><body><div id="chapter-images"><img src="blob:temporary"></div></body></html>' } },
    window: { params: { comic_status: 'up', chapter_images: ['book/1.jpg', 'https://img.manhuahao.com/direct.webp'], images_domain: 'https://img.manhuahao.com/', images_base64: true } },
    location: new URL(root + '/story/1.html'), URL, TextEncoder, btoa,
  });
  assert.equal(snapshot.found, true);
  assert.ok(snapshot.html.includes('https://img.manhuahao.com/' + Buffer.from('book/1.jpg').toString('base64')));
  const { imageUrlsFromRule } = require('../src/sources/rule-reader.ts');
  const images = imageUrlsFromRule(snapshot.html, '#noval-site-images img', root);
  assert.equal(images.length, 2);
  assert.ok(images.every(url => url.startsWith('https://img.manhuahao.com/')));
});

test('Manhuahao snapshots retain both upstream and refreshed image links for runtime fallback', () => {
  const { snapshotScript } = require('../src/sources/browser-policy.ts');
  const { imageUrlsFromRule } = require('../src/sources/rule-reader.ts');
  const vm = require('node:vm');
  const snapshot = vm.runInNewContext(snapshotScript('#noval-site-images img', 'manhuahao'), {
    document: { title: '漫画正文', querySelector: () => null, querySelectorAll: () => [], body: { innerText: '' }, documentElement: { outerHTML: '<html></html>' } },
    window: { params: { chapter_images: ['https://expired.example/image.jpg'], chapter_local_images: ['/comic/image?e=1796973734&s=signature'], images_hosts: ['https://s3-sign.gimg.top'], images_base64: true } },
    location: new URL(root + '/story/1.html'), URL, TextEncoder, btoa,
  });
  assert.deepEqual(imageUrlsFromRule(snapshot.html, '#noval-site-images img', root), ['https://expired.example/image.jpg']);
  assert.match(snapshot.html, /data-fallback-src="https:\/\/s3-sign\.gimg\.top\/comic\/image\?e=1796973734&amp;s=signature"/);
});


test('POST home forms can use a verified GET search and fall back to POST when required', async t => {
  const calls = setup(t, { formPost: true });
  const result = await analyzeSiteSource(root, 'manga');
  assert.ok(!result.document.searchUrl.includes(',{'));
  assert.ok(calls.every(call => call.method === 'GET'));
});

test('searches that require POST are tested and retain their request body after import', async t => {
  setup(t, { formPost: true, postOnly: true });
  const result = await analyzeSiteSource(root, 'manga');
  assert.match(result.document.searchUrl, /"method":"POST"/);
  assert.ok(result.checks.every(check => check.state === 'passed'));
  const imported = JSON.parse(verifiedSourceJson(result));
  assert.equal((await createLegadoSearchAdapter(imported).search('测试漫画')).length, 1);
});

test('the production manga reader decodes image URLs without opening a verification browser', async t => {
  setup(t);
  let browserLoads = 0;
  t.mock.method(browser, 'loadBrowserPage', async request => { browserLoads++; return { url: request.url, html: '<div id="noval-site-images"><img src="https://img.manhuahao.com/1.webp"></div>' }; });
  const result = await analyzeSiteSource(root, 'manga');
  const adapter = createLegadoSearchAdapter(JSON.parse(verifiedSourceJson(result)));
  const books = await adapter.search('测试漫画');
  const chapters = await adapter.getChapters(books[0].id);
  const content = await adapter.getChapter(books[0].id, chapters[0].id);
  assert.deepEqual(content.imageUrls, ['https://img.manhuahao.com/1.webp', 'https://img.manhuahao.com/2.webp']);
  assert.equal(browserLoads, 0);
});


test('edited or imported generated sources are validated before adapter construction', () => {
  const { parseRuleSource } = require('../src/sources/legado.ts');
  assert.throws(() => parseRuleSource({ bookSourceName: '测试', bookSourceUrl: root + '/story', novalParser: { version: 1 } }), /首页/);
  assert.throws(() => parseRuleSource({ bookSourceName: '测试', bookSourceUrl: 'http://127.0.0.1/', novalParser: { version: 1 } }), /公开网站/);
  assert.throws(() => parseRuleSource({ bookSourceName: '测试', bookSourceUrl: novelRoot, novalParser: { version: 1, browser: 'manhuahao' } }), /仅支持/);
});
