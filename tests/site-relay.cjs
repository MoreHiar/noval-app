const assert = require('node:assert/strict');
const fs = require('node:fs');
const { test } = require('node:test');
const ts = require('typescript');
require.extensions['.ts'] = (module, filename) => module._compile(ts.transpileModule(fs.readFileSync(filename, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText, filename);
const { handleSourceSite } = require('../src/server/source-site.ts');
const { validateSourceTarget } = require('../src/server/source-fetch.ts');
const request = (overrides = {}, headers = {}) => new Request('http://localhost/api/source-site', { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify({ siteOrigin: 'https://books.example', url: 'https://books.example/story', method: 'GET', ...overrides }) });
function upstream(t, response = {}) {
  const dns = require('node:dns/promises');
  const https = require('node:https');
  const { EventEmitter } = require('node:events');
  const { PassThrough } = require('node:stream');
  const calls = [];
  t.mock.method(dns, 'lookup', async () => [{ address: '8.8.8.8', family: 4 }]);
  t.mock.method(https, 'request', (url, options, callback) => {
    const outgoing = new EventEmitter();
    outgoing.end = body => {
      calls.push({ url: url.href, options, body });
      const incoming = new PassThrough(); incoming.statusCode = response.status ?? 200; incoming.headers = { 'content-type': 'text/html; charset=utf-8', ...response.headers }; callback(incoming); incoming.end(response.body ?? '<html><body>作品内容</body></html>');
    };
    return outgoing;
  });
  return calls;
}

test('a user-selected site is scoped to its homepage and pins public DNS while the existing relay stays restricted', async t => {
  const calls = upstream(t);
  assert.throws(() => validateSourceTarget('https://books.example/story'));
  const response = await handleSourceSite(request());
  assert.equal(response.status, 200);
  assert.match((await response.json()).body, /作品内容/);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].options.headers.Referer, 'https://books.example/');
  calls[0].options.lookup('books.example', {}, (_error, address) => assert.equal(address, '8.8.8.8'));
  calls[0].options.lookup('books.example', { all: true }, (_error, addresses) => assert.deepEqual(addresses, [{ address: '8.8.8.8', family: 4 }]));
  assert.equal(calls[0].options.autoSelectFamily, true);
});

test('site relay refuses local networks, cross-site callers, other origins and non-search POST operations before network access', async t => {
  const calls = upstream(t);
  assert.equal((await handleSourceSite(request({ siteOrigin: 'http://127.0.0.1/', url: 'http://127.0.0.1/' }))).status, 403);
  assert.equal((await handleSourceSite(request({ url: 'https://other.example/story' }))).status, 403);
  assert.equal((await handleSourceSite(request({}, { Origin: 'https://foreign.example' }))).status, 403);
  assert.equal((await handleSourceSite(request({ method: 'POST', body: 'delete=1' }))).status, 400);
  assert.equal((await handleSourceSite(request({ method: 'DELETE' }))).status, 400);
  assert.equal(calls.length, 0);
});

test('site relay blocks an otherwise valid domain resolving to private DNS addresses', async t => {
  const calls = upstream(t);
  t.mock.method(require('node:dns/promises'), 'lookup', async () => [{ address: '192.168.1.5', family: 4 }]);
  const response = await handleSourceSite(request());
  assert.equal(response.status, 502);
  assert.match((await response.json()).error, /公网/);
  assert.equal(calls.length, 0);
});

test('site relay revalidates redirects and supports public form searches without forwarding cookies', async t => {
  const calls = upstream(t, { status: 302, headers: { location: 'https://foreign.example/redirect' } });
  const response = await handleSourceSite(request({ url: 'https://books.example/search', method: 'POST', body: 'q=test', headers: { Cookie: 'secret', Authorization: 'secret' } }));
  assert.equal(response.status, 502);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].options.headers.Cookie, undefined);
  assert.equal(calls[0].options.headers.Authorization, undefined);
  assert.equal(calls[0].body, 'q=test');
});
