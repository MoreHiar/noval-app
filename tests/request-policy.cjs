const assert = require('node:assert/strict');
const fs = require('node:fs');
const { test } = require('node:test');
const ts = require('typescript');
require.extensions['.ts'] = (module, filename) => module._compile(ts.transpileModule(fs.readFileSync(filename, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText, filename);
const { createSourceRequestPolicy, parseRetryAfter, SourceHttpError, abortableDelay } = require('../src/sources/request-policy.ts');
const { withRateLimitRetry } = require('../src/offline/transfer-policy.ts');

test('Retry-After accepts seconds and HTTP dates without turning malformed values into immediate retries', () => {
  const now = Date.parse('2026-12-10T12:00:00Z');
  assert.equal(parseRetryAfter('45', now), 45000);
  assert.equal(parseRetryAfter('Thu, 10 Dec 2026 12:01:00 GMT', now), 60000);
  assert.equal(parseRetryAfter('Thu, 10 Dec 2026 11:00:00 GMT', now), 0);
  assert.equal(parseRetryAfter('-3', now), undefined);
  assert.equal(parseRetryAfter('invalid', now), undefined);
  assert.equal(parseRetryAfter('', now), undefined);
});

test('background requests are serialized and paced by hostname while other hosts remain independent', async () => {
  let now = 1000;
  const waits = [], calls = [];
  const policy = createSourceRequestPolicy({ now: () => now, delay: async ms => { waits.push(ms); now += ms; }, intervalMs: 1800 });
  const end = policy.background('https://book.example/book/1');
  const signal = new AbortController().signal;
  await Promise.all([1, 2, 3].map(value => policy.run(`https://book.example/chapter/${value}`, signal, async () => { calls.push([value, now]); return { status: 200 }; })));
  assert.deepEqual(calls, [[1, 1000], [2, 2800], [3, 4600]]);
  assert.deepEqual(waits, [1800, 1800]);
  await policy.run('https://other.example/chapter/1', signal, async () => { calls.push(['other', now]); return { status: 200 }; });
  assert.equal(waits.length, 2);
  end();
});

test('source cooldown is shared with concurrent readers and does not spend the HTTP timeout waiting', async () => {
  let now = 0, calls = 0;
  const policy = createSourceRequestPolicy({ now: () => now, delay: async ms => { now += ms; } });
  const signal = new AbortController().signal;
  const end = policy.background('https://book.example/book/1');
  await policy.run('https://book.example/1', signal, async () => { calls++; return { status: 429, headers: new Headers({ 'Retry-After': '60' }) }; });
  await assert.rejects(policy.run('https://book.example/2', signal, async () => { calls++; return { status: 200 }; }), error => error.status === 429 && error.retryAfterMs >= 60000);
  assert.equal(calls, 1);
  now = 60001;
  await policy.run('https://book.example/2', signal, async () => { calls++; return { status: 200 }; });
  assert.equal(calls, 2);
  end();
});

test('rate-limit retries honor server delays, back off, and return to the same operation', async () => {
  let attempts = 0, now = 0;
  const waits = [], notices = [];
  const result = await withRateLimitRetry(async () => {
    attempts++;
    if (attempts <= 3) throw new SourceHttpError(429, attempts === 1 ? '45' : null);
    return 'chapter';
  }, { signal: new AbortController().signal, now: () => now, random: () => 0, delay: async ms => { waits.push(ms); now += ms; }, onWait: info => notices.push(info), onResume() {} });
  assert.equal(result, 'chapter');
  assert.deepEqual(waits, [45000, 30000, 60000]);
  assert.deepEqual(notices.map(info => info.retryAttempt), [1, 2, 3]);
  assert.equal(attempts, 4);
});

test('persistent limits stop after three retries and ordinary chapter failures are not retried', async () => {
  let attempts = 0;
  await assert.rejects(withRateLimitRetry(async () => { attempts++; throw new SourceHttpError(429); }, { signal: new AbortController().signal, delay: async () => {}, onWait() {}, onResume() {} }), error => error.status === 429);
  assert.equal(attempts, 4);
  attempts = 0;
  await assert.rejects(withRateLimitRetry(async () => { attempts++; throw new SourceHttpError(404); }, { signal: new AbortController().signal, delay: async () => {}, onWait() {}, onResume() {} }), error => error.status === 404);
  assert.equal(attempts, 1);
});

test('pausing while waiting cancels the timer immediately and never sends the retry', async () => {
  const controller = new AbortController();
  let attempts = 0;
  const operation = withRateLimitRetry(async () => { attempts++; throw new SourceHttpError(429); }, { signal: controller.signal, onWait() { queueMicrotask(() => controller.abort()); }, onResume() { assert.fail('cancelled retry resumed'); } });
  await assert.rejects(operation, { name: 'AbortError' });
  assert.equal(attempts, 1);
  const cancel = new AbortController(); cancel.abort();
  assert.throws(() => abortableDelay(60000, cancel.signal), { name: 'AbortError' });
});
