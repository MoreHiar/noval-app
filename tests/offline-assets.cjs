const assert = require('node:assert/strict');
const fs = require('node:fs');
const Module = require('node:module');
const { test } = require('node:test');
const ts = require('typescript');
const MD5 = require('crypto-js/md5');
require.extensions['.ts'] = (module, filename) => module._compile(ts.transpileModule(fs.readFileSync(filename, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText, filename);

test('native assets discard interrupted writes and atomically promote complete files to relocatable identifiers', async t => {
  const disk = new Map();
  const join = parts => parts.map(part => typeof part === 'string' ? part : part.uri).join('/');
  let shouldFail = true;
  let requests = 0;
  class Directory {
    constructor(...parts) { this.uri = join(parts); }
    get exists() { return [...disk.keys()].some(key => key.startsWith(this.uri + '/')); }
    create() {}
    delete() { for (const key of disk.keys()) if (key.startsWith(this.uri + '/')) disk.delete(key); }
  }
  class File {
    constructor(...parts) { this.uri = join(parts); }
    get name() { return this.uri.split('/').at(-1); }
    get exists() { return disk.has(this.uri); }
    get size() { return disk.get(this.uri)?.length ?? 0; }
    delete() { disk.delete(this.uri); }
    async copy(destination) { disk.set(destination.uri, disk.get(this.uri)); }
    async move(destination) {
      disk.set(destination.uri, disk.get(this.uri)); disk.delete(this.uri);
      this.uri = destination.uri; // Expo updates a moved File's URI.
    }
    static async downloadFileAsync(_url, destination, options) {
      requests++; options.signal.throwIfAborted();
      disk.set(destination.uri, 'partial');
      if (shouldFail) throw new Error('connection reset');
      disk.set(destination.uri, 'complete image');
      return destination;
    }
  }
  const load = Module._load;
  t.mock.method(Module, '_load', function(request, parent, isMain) {
    if (request === 'expo-file-system') return { Directory, File, Paths: { document: 'file:/documents', cache: 'file:/cache' } };
    return load.call(this, request, parent, isMain);
  });
  const { storeAsset, resolveAsset, hasAsset, removeAssets } = require('../src/offline/assets.ts');
  const owner = 'source/book';
  const url = 'https://cdn.example/page.png';
  await assert.rejects(storeAsset('downloads', owner, url), /connection reset/);
  assert.equal(disk.size, 0);
  // Simulate an app killed before the rejection/cleanup handler could run.
  const staging = `file:/documents/noval-downloads/${MD5(owner)}/${MD5(url)}.png.partial`;
  disk.set(staging, 'truncated image');
  shouldFail = false;
  const identifier = await storeAsset('downloads', owner, url);
  assert.equal(disk.has(staging), false);
  assert.match(identifier, /^noval-asset:downloads\//);
  const uri = await resolveAsset(identifier);
  assert.equal(disk.get(uri), 'complete image');
  assert.equal(await hasAsset(identifier), true);
  await storeAsset('downloads', owner, url);
  assert.equal(requests, 2);
  await removeAssets('prefetch');
  assert.equal(await hasAsset(identifier), true);
  await removeAssets('downloads', owner);
  assert.equal(await hasAsset(identifier), false);
  await assert.rejects(resolveAsset(identifier), /丢失/);
});
