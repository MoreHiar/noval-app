const assert = require('node:assert/strict');
const fs = require('node:fs');
const { test } = require('node:test');
const ts = require('typescript');

require.extensions['.ts'] = (module, filename) => module._compile(ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText, filename);

function library(t, initial = null) {
  const storagePath = require.resolve('@react-native-async-storage/async-storage');
  const libraryPath = require.resolve('../src/dramas/library.ts');
  const previous = require.cache[storagePath];
  let stored = initial;
  require.cache[storagePath] = { exports: { __esModule: true, default: {
    getItem: async () => stored,
    setItem: async (_key, value) => { stored = value; },
  } } };
  delete require.cache[libraryPath];
  t.after(() => {
    if (previous) require.cache[storagePath] = previous; else delete require.cache[storagePath];
    delete require.cache[libraryPath];
  });
  return { ...require(libraryPath), stored: async () => { await new Promise(resolve => setImmediate(resolve)); return JSON.parse(stored); } };
}
const drama = { id: '7703109492040272921', title: '测试短剧', cover: 'https://image.example/cover.jpg', summary: '简介', category: '奇幻', episodeCount: 3 };
const episodes = [1, 2, 3].map(number => ({ id: `770311110992593205${number}`, number, playable: number !== 2 }));
const detail = { ...drama, episodes, accessibleCount: 2 };
const entry = { drama: detail, episodeId: episodes[0].id, number: 1, position: 42, duration: 120, updatedAt: 100 };

test('watch progress, favorites and speed persist together without storing the episode catalog', async t => {
  const api = library(t);
  await api.rememberEpisode(entry);
  await api.toggleDramaFavorite(detail);
  await api.savePlaybackSpeed(1.5);
  const stored = await api.stored();
  assert.equal(api.watchEntry(drama.id).position, 42);
  assert.equal(stored.history[drama.id].position, 42);
  assert.equal(stored.favorites[drama.id].title, drama.title);
  assert.equal(stored.speed, 1.5);
  assert.equal(stored.history[drama.id].drama.episodes, undefined);
  assert.equal(stored.favorites[drama.id].episodes, undefined);
  await api.savePlaybackSpeed(999);
  assert.equal((await api.stored()).speed, 1.5);
  await api.toggleDramaFavorite(drama);
  assert.equal((await api.stored()).favorites[drama.id], undefined);
});

test('resume preserves an unfinished episode and skips unavailable episodes after completion', t => {
  const api = library(t);
  assert.equal(api.resumeEpisode(detail, entry).id, episodes[0].id);
  assert.equal(api.resumeEpisode(detail, { ...entry, position: 120 }).id, episodes[2].id);
  assert.equal(api.resumeEpisode(detail, { ...entry, episodeId: episodes[2].id, position: 120 }).id, episodes[2].id);
  assert.equal(api.resumeEpisode(detail, { ...entry, episodeId: 'deleted' }).id, episodes[0].id);
});

test('unreadable local history does not block recording new progress', async t => {
  const api = library(t, '{broken');
  await api.loadDramaLibrary();
  await api.rememberEpisode(entry);
  assert.equal((await api.stored()).history[drama.id].position, 42);
});

test('older libraries default to three upcoming episodes and remember disabling prefetch', async t => {
  const api = library(t, JSON.stringify({ speed: 1.25 }));
  await api.savePlaybackSpeed(1.5);
  assert.equal((await api.stored()).prefetchEpisodes, 3);
  await api.savePrefetchEpisodes(0);
  await api.savePrefetchEpisodes(99);
  await api.rememberEpisode(entry);
  assert.equal((await api.stored()).prefetchEpisodes, 0);
  const restored = library(t, JSON.stringify(await api.stored()));
  await restored.savePlaybackSpeed(1);
  assert.equal((await restored.stored()).prefetchEpisodes, 0);
});
