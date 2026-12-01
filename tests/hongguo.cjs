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
