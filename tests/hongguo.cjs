const assert = require('node:assert/strict');
const fs = require('node:fs');
const { test } = require('node:test');
const ts = require('typescript');

require.extensions['.ts'] = (module, filename) => {
  const source = fs.readFileSync(filename, 'utf8');
  const result = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } });
  module._compile(result.outputText, filename);
};

const { parseDiscover, parseSearch, parseDetail, parsePreview } = require('../src/dramas/hongguo.ts');
const id = '7703109492040272921';
const vid = 'v1_LT3aQba_O_qfWJm5yb8sXH-KIKI';
const otherVid = 'v1_PNFCZ-o8upgsLsrllUwEeHN2uOQ';
const series = { series_id: id, series_name: '测试短剧', series_title: '测试短剧', episode_cnt: 20, vid_list: [vid, otherVid], accessible_episode_cnt: 2 };
const router = value => `<script>_ROUTER_DATA = ${JSON.stringify({ loaderData: value })};</script>`;

test('the profile drama entry resolves to the catalog rather than a series named index', () => {
  const path = require('node:path');
  const { getRoutes } = require('expo-router/build/getRoutesCore');
  const { getReactNavigationConfig } = require('expo-router/build/getReactNavigationConfig');
  const { getStateFromPath } = require('expo-router/build/fork/getStateFromPath');
  const appRoot = path.resolve(__dirname, '../src/app');
  function routeFiles(directory) {
    return fs.readdirSync(directory, { withFileTypes: true }).flatMap(entry => {
      const filename = path.join(directory, entry.name);
      return entry.isDirectory() ? routeFiles(filename) : /\.[jt]sx?$/.test(entry.name)
        ? ['./' + path.relative(appRoot, filename).replaceAll('\\', '/')] : [];
    });
  }
  const context = () => ({ default: () => null });
  context.keys = () => routeFiles(appRoot);
  const source = ts.createSourceFile('profile.tsx', fs.readFileSync(path.join(appRoot, '(tabs)/profile.tsx'), 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const destinations = [];
  function visit(node) {
    if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) && node.expression.getText(source) === 'router.push' && ts.isStringLiteral(node.arguments[0]) && node.arguments[0].text.startsWith('/drama')) {
      destinations.push(node.arguments[0].text);
    }
    ts.forEachChild(node, visit);
  }
  visit(source);
  assert.equal(destinations.length, 1, 'the profile must expose one drama catalog entry');
  for (const platform of ['android', 'ios']) {
    const routes = getRoutes(context, { platform, ignoreEntryPoints: true, skipGenerated: true });
    const config = getReactNavigationConfig(routes, true);
    const state = getStateFromPath(destinations[0], config);
    let focused = state.routes[state.index ?? 0];
    while (focused.state) focused = focused.state.routes[focused.state.index ?? 0];
    assert.equal(focused.name, 'drama/index', `${platform}: entry must open the catalog`);
    assert.equal(focused.params?.seriesId, undefined);
    const detail = getStateFromPath(`/drama/${id}`, config);
    assert.equal(detail.routes[0].params.seriesId, id);
  }
});

test('home, search and detail keep the requested series and its public episode list', () => {
  const home = router({ page: { isSuccess: true, homeSections: [{ tab_type: 'all', video_list: [series, series, { ...series, series_id: 'bad' }] }] } });
  assert.deepEqual(parseDiscover(home).map(item => item.id), [id]);
  assert.deepEqual(parseSearch({ searchList: [{ video_data: series }], hasMore: true }, 1).items.map(item => item.id), [id]);
  const detail = parseDetail(router({ detail_page: { isSuccess: true, seriesDetail: series } }), id);
  assert.equal(detail.episodeCount, 20);
  assert.deepEqual(detail.episodes.map(item => item.id), [vid, otherVid]);
  assert.throws(() => parseDetail(router({ detail_page: { isSuccess: true, seriesDetail: series } }), '7700000000000000000'), /不匹配/);
});

test('preview accepts only the current episode media and preserves its preview status', () => {
  const page = { isSuccess: true, series_id: id, vid, protectedPlayback: true, publicVideoSeo: { available: true, seriesId: id, itemId: vid } };
  const video = { '@type': 'VideoObject', url: `https://hongguoduanju.com/player/${id}/${vid}`, contentUrl: `https://hongguoduanju.com/video/public/${vid}/360p.mp4` };
  const html = `${router({ 'player_(series_id)/(vid)/page': page })}<script type="application/ld+json">${JSON.stringify(video)}</script>`;
  assert.deepEqual(parsePreview(html, id, vid), { url: video.contentUrl, previewOnly: true });
  assert.throws(() => parsePreview(html, id, otherVid), /没有可用/);
  assert.throws(() => parsePreview(html.replace('hongguoduanju.com/video/public', 'evil.example/video/public'), id, vid), /没有可播放/);
});

const crypto = require('node:crypto');
const CryptoJS = require('crypto-js');
const { decryptSample } = require('../src/dramas/mediaCrypto.ts');
const { planCenc } = require('../src/dramas/cenc.ts');

test('CENC subsamples preserve clear bytes and continue CTR across non-block-aligned parts', () => {
  const key = Buffer.from('00112233445566778899aabbccddeeff', 'hex');
  const iv = Buffer.from('01020304050607080000000000000000', 'hex');
  const plain = Buffer.from(Array.from({ length: 47 }, (_, i) => i));
  const parts = [5, 7, 3, 19, 2, 11];
  const cipher = crypto.createCipheriv('aes-128-ctr', key, iv);
  const encrypted = Buffer.from(plain);
  let offset = 0;
  for (let i = 0; i < parts.length; i += 2) {
    offset += parts[i];
    cipher.update(plain.subarray(offset, offset + parts[i + 1])).copy(encrypted, offset);
    offset += parts[i + 1];
  }
  decryptSample(encrypted, iv.toString('hex'), parts, CryptoJS.enc.Hex.parse(key.toString('hex')));
  assert.deepEqual(encrypted, plain);
});

function u32(n) { const b = Buffer.alloc(4); b.writeUInt32BE(n); return b; }
function box(type, ...parts) { const body = Buffer.concat(parts); return Buffer.concat([u32(body.length + 8), Buffer.from(type), body]); }
function cencIndex({ sampleOffset = 1024, ivSize = 8, sampleCount = 1 } = {}) {
  const tenc = box('tenc', Buffer.from([0, 0, 0, 0, 0, 0, 1, ivSize]), Buffer.alloc(16));
  const sampleEntry = box('encv', Buffer.alloc(78), box('sinf', box('frma', Buffer.from('hvc1')), box('schi', tenc)));
  const stbl = box('stbl',
    box('stsd', u32(0), u32(1), sampleEntry),
    box('stsz', u32(0), u32(32), u32(1)),
    box('stco', u32(0), u32(1), u32(sampleOffset)),
    box('stsc', u32(0), u32(1), u32(1), u32(1), u32(1)),
    box('senc', u32(0), u32(sampleCount), Buffer.from('0102030405060708', 'hex')));
  return box('moov', box('trak', box('mdia', box('minf', stbl))));
}

test('CENC index reads the IV-size byte after the protected flag and patches sample entries', () => {
  const index = cencIndex();
  const plan = planCenc(index, 2048);
  assert.deepEqual(plan.samples, [{ offset: 1024, size: 32, iv: '01020304050607080000000000000000', parts: [] }]);
  assert.equal(plan.patches.filter(p => p.value === 'hvc1').length, 1);
  assert.equal(plan.patches.filter(p => p.value === 'free').length, 2);
  assert.throws(() => planCenc(cencIndex({ sampleOffset: 2040 }), 2048), /范围无效/);
  assert.throws(() => planCenc(cencIndex({ sampleCount: 2 }), 2048), /不匹配/);
  assert.throws(() => planCenc(cencIndex({ ivSize: 0 }), 2048), /加密格式/);
});

test('device runtime rejects stale replies after disconnect and reconnects for retry', async () => {
  const { callDramaRuntime, connectDramaRuntime, disconnectDramaRuntime, finishDramaCall } = require('../src/dramas/runtimeSession.ts');
  const messages = [];
  const first = callDramaRuntime('getSeries', id);
  connectDramaRuntime(message => messages.push(JSON.parse(message)));
  finishDramaCall(messages[0].id, { id });
  assert.deepEqual(await first, { id });
  const interrupted = callDramaRuntime('resolvePlayback', vid);
  const rejected = assert.rejects(interrupted, /重置/);
  disconnectDramaRuntime();
  await rejected;
  finishDramaCall(messages[1].id, { ignored: true });
  const retry = callDramaRuntime('getSeries', id);
  connectDramaRuntime(message => messages.push(JSON.parse(message)));
  finishDramaCall(messages.at(-1).id, { id, retry: true });
  assert.deepEqual(await retry, { id, retry: true });
  disconnectDramaRuntime();
});

test('playback service loads its media preparer and retries the backup for the same episode', async t => {
  const devicePath = require.resolve('../src/dramas/deviceClient.ts');
  const mediaPath = require.resolve('../src/dramas/playback.ts');
  const servicePath = require.resolve('../src/dramas/dramaService.ts');
  const saved = [devicePath, mediaPath, servicePath].map(path => [path, require.cache[path]]);
  t.after(() => { for (const [path, entry] of saved) { if (entry) require.cache[path] = entry; else delete require.cache[path]; } });
  const episodeId = '7703111109925932056';
  const prepared = [];
  let requested = 0;
  require.cache[devicePath] = { exports: {
    deviceDrama: async () => ({ id, episodes: [{ id: episodeId, number: 2, playable: true }] }),
    playbackError: cause => cause,
    dramaClient: async () => ({ resolvePlayback: async () => {
      requested++;
      return { playback: { episode_id: episodeId, duration_seconds: 151, streams: [
        { url: 'https://media.example/main.mp4', backup_url: 'https://media.example/backup.mp4', definition: '720p', protected: true },
      ] }, contentKey: { key: '00112233445566778899aabbccddeeff' } };
    } }),
  } };
  require.cache[mediaPath] = { exports: { preparePlayback: async (...args) => {
    prepared.push(args);
    if (prepared.length === 1) throw new Error('CDN unavailable');
    return { url: 'file:///ready.mp4', duration: args[3], quality: args[4] };
  } } };
  delete require.cache[servicePath];
  const { getDramaPlayback } = require(servicePath);
  const video = await getDramaPlayback(id, episodeId, new AbortController().signal);
  assert.deepEqual(video, { url: 'file:///ready.mp4', duration: 151, quality: '720p' });
  assert.equal(requested, 1);
  assert.equal(prepared.length, 2);
  assert.equal(prepared[1][0], episodeId);
  assert.equal(prepared[1][1], 'https://media.example/backup.mp4');
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(getDramaPlayback(id, episodeId, controller.signal), { name: 'AbortError' });
  assert.equal(requested, 1, 'cancelled requests must not resolve a new playback model');
});

test('runtime preserves distinct access errors for the playback screen', async () => {
  const runtime = require('../src/dramas/runtimeSession.ts');
  const { playbackError, isPlaybackRestricted } = require('../src/dramas/deviceClient.ts');
  for (const [code, message] of [['ANONYMOUS_LIMITED', /匿名/], ['DEVICE_REJECTED', /设备/], ['SIGNATURE_REJECTED', /签名/]]) {
    const request = runtime.callDramaRuntime('test');
    runtime.connectDramaRuntime(raw => runtime.finishDramaCall(JSON.parse(raw).id, null, 'internal message', code));
    await assert.rejects(request, cause => {
      const shown = playbackError(cause);
      assert.ok(isPlaybackRestricted(shown));
      assert.match(shown.message, message);
      return true;
    });
    runtime.disconnectDramaRuntime();
  }
  assert.equal(isPlaybackRestricted(new Error('timeout')), false);
});

test('official fallback matches the website episode and never reuses the first preview for later episodes', async t => {
  const { officialEpisode } = require('../src/dramas/hongguo.ts');
  const page = { isSuccess: true, seriesDetail: series, series_id: id, vid, publicVideoSeo: { available: true, seriesId: id, itemId: vid } };
  const video = { '@type': 'VideoObject', url: `https://hongguoduanju.com/player/${id}/${vid}`, contentUrl: `https://hongguoduanju.com/video/public/${vid}/360p.mp4` };
  const html = router({ 'player_(series_id)/page': page }) + `<script type="application/ld+json">${JSON.stringify(video)}</script>`;
  t.mock.method(global, 'fetch', async () => new Response(html));
  const controller = new AbortController();
  assert.deepEqual(await officialEpisode(id, 1, controller.signal), { url: video.url, preview: video.contentUrl });
  assert.deepEqual(await officialEpisode(id, 2, controller.signal), { url: `https://hongguoduanju.com/player/${id}/${otherVid}` });
  controller.abort();
  await assert.rejects(officialEpisode(id, 1, controller.signal), { name: 'AbortError' });
});

function episodeCacheFixture(t) {
  const paths = ['expo-file-system', '../src/dramas/deviceClient.ts', '../src/dramas/playback.ts', '../src/dramas/dramaService.ts', '../src/dramas/episodeCache.ts'].map(name => require.resolve(name));
  const saved = paths.map(path => [path, require.cache[path]]);
  t.after(() => { for (const [path, entry] of saved) { if (entry) require.cache[path] = entry; else delete require.cache[path]; } });
  const [fsPath, devicePath, playbackPath, servicePath, cachePath] = paths;
  const files = new Map();
  const requests = [];
  const downloads = [];
  const episodes = Array.from({ length: 7 }, (_, i) => ({ id: String(100001 + i), number: i + 1, playable: i !== 2 }));
  const detail = { id, episodes };
  const media = new Map(episodes.map(e => [e.id, { url: `https://example.org/${e.number}.mp4`, protected: false }]));
  class File {
    constructor(...parts) { this.uri = parts.length > 1 ? 'file:///' + parts[1] : parts[0]; }
    get exists() { return files.has(this.uri); }
    get size() { return files.get(this.uri); }
    delete() { files.delete(this.uri); }
    static async downloadFileAsync(url, file, options) {
      downloads.push(url);
      files.set(file.uri, 1024);
      options.signal.throwIfAborted();
      return file;
    }
  }
  class Directory { create() {} list() { return []; } }
  const Paths = { cache: 'file:///cache', availableDiskSpace: 1024 ** 3 };
  require.cache[fsPath] = { exports: { File, Directory, Paths } };
  require.cache[devicePath] = { exports: {
    ...require(devicePath),
    deviceDrama: async () => detail,
    dramaClient: async () => ({ resolvePlayback: async episodeId => {
      requests.push(episodeId);
      const source = media.get(episodeId);
      if (source instanceof Error) throw source;
      return { playback: { episode_id: episodeId, duration_seconds: 96, streams: [source] } };
    } }),
  } };
  require.cache[playbackPath] = { exports: {} };
  delete require.cache[servicePath];
  delete require.cache[cachePath];
  const { cachedEpisode, prefetchEpisodes } = require(cachePath);
  return {
    File, Paths, media, files, requests, downloads,
    prefetch: (index, count = 3, signal = new AbortController().signal) => prefetchEpisodes(detail, index, count, signal),
    hit: number => cachedEpisode(id, episodes[number - 1].id),
  };
}

test('cache skips unavailable episodes, reuses the next three, and only evicts earlier files after switching', async t => {
  const cache = episodeCacheFixture(t);
  await cache.prefetch(0);
  assert.deepEqual(cache.requests, ['100002', '100004', '100005']);
  assert.equal(cache.files.size, 3);
  const second = cache.hit(2);
  assert.match(second.url, /^file:/);
  await cache.prefetch(1);
  assert.equal(cache.downloads.length, 4);
  assert.equal(cache.hit(2), second);
  assert.ok(cache.hit(6));
  await cache.prefetch(3);
  assert.equal(cache.hit(2), undefined);
  assert.equal(cache.files.size, 4);
  await cache.prefetch(3, 0);
  assert.equal(cache.files.size, 1);
  cache.files.clear();
  assert.equal(cache.hit(4), undefined);
  await cache.prefetch(6);
  assert.equal(cache.files.size, 0);
});

test('prefetch skips protected media and playlists, and stops on a platform restriction or low disk space', async t => {
  const cache = episodeCacheFixture(t);
  cache.media.get('100002').protected = true;
  cache.media.get('100004').url = 'https://example.org/index.m3u8?test=1';
  await cache.prefetch(0);
  assert.deepEqual(cache.downloads, ['https://example.org/5.mp4']);
  cache.media.set('100002', Object.assign(new Error(), { code: 'ANONYMOUS_LIMITED' }));
  await cache.prefetch(0);
  assert.equal(cache.requests.length, 4);
  cache.Paths.availableDiskSpace = 100;
  await cache.prefetch(4);
  assert.equal(cache.requests.length, 4);
});

test('leaving the player aborts the current download, deletes partial data and stops the queue', async t => {
  const cache = episodeCacheFixture(t);
  const controller = new AbortController();
  const started = Promise.withResolvers();
  cache.File.downloadFileAsync = async (url, file, { signal }) => {
    cache.files.set(file.uri, 32);
    started.resolve();
    await new Promise((resolve, reject) => signal.addEventListener('abort', () => reject(signal.reason)));
  };
  const task = cache.prefetch(0, 3, controller.signal);
  await started.promise;
  controller.abort();
  await task;
  assert.equal(cache.files.size, 0);
  assert.equal(cache.hit(2), undefined);
  assert.equal(cache.requests.length, 1);
});

test('truncated downloads never become cache hits and do not block the next episode', async t => {
  const cache = episodeCacheFixture(t);
  const download = cache.File.downloadFileAsync;
  cache.File.downloadFileAsync = async (url, file, options) => {
    if (!url.endsWith('/2.mp4')) return download(url, file, options);
    cache.files.set(file.uri, 32);
    options.onProgress({ bytesWritten: 32, totalBytes: 1024 });
    return file;
  };
  await cache.prefetch(0);
  assert.equal(cache.hit(2), undefined);
  assert.ok(cache.hit(4));
  assert.equal(cache.files.size, 2);
  require('../src/dramas/episodeCache.ts').discardEpisode(id, '100004');
  assert.equal(cache.hit(4), undefined);
  assert.equal(cache.files.size, 1);
});
