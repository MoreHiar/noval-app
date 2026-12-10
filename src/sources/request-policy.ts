const BACKGROUND_INTERVAL_MS = 1800;
const DEFAULT_COOLDOWN_MS = 15000;

type RateLimitError = { status?: number; retryAfterMs?: number; message?: string };
export class SourceHttpError extends Error {
  readonly status: number;
  readonly retryAfterMs?: number;
  constructor(status: number, retryAfter?: string | null) {
    super(status === 429 ? '书源请求较频繁，请稍后重试。' : `书源返回 HTTP ${status}，请稍后重试。`);
    this.name = 'SourceHttpError';
    this.status = status;
    this.retryAfterMs = parseRetryAfter(retryAfter);
  }
}
export function parseRetryAfter(value?: string | null, now = Date.now()): number | undefined {
  if (!value?.trim()) return;
  const number = Number(value);
  if (Number.isFinite(number)) return number >= 0 ? Math.ceil(number * 1000) : undefined;
  const date = Date.parse(value);
  return Number.isFinite(date) ? Math.max(0, date - now) : undefined;
}
export function rateLimitInfo(error: unknown): { retryAfterMs?: number } | undefined {
  if (!error || typeof error !== 'object') return;
  const value = error as RateLimitError;
  if (value.status === 429 || /\b429\b/.test(value.message ?? '')) return { retryAfterMs: value.retryAfterMs };
}
export function abortableDelay(ms: number, signal?: AbortSignal): Promise<void> {
  signal?.throwIfAborted();
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const cancel = () => { clearTimeout(timer); signal?.removeEventListener('abort', cancel); reject(signal?.reason ?? new Error('已取消。')); };
    const timer = setTimeout(() => { signal?.removeEventListener('abort', cancel); resolve(); }, ms);
    signal?.addEventListener('abort', cancel, { once: true });
  });
}
export function abortable<T>(promise: Promise<T>, signal: AbortSignal): Promise<T> {
  signal.throwIfAborted();
  return new Promise((resolve, reject) => {
    const cancel = () => { signal.removeEventListener('abort', cancel); reject(signal.reason); };
    signal.addEventListener('abort', cancel, { once: true });
    promise.then(value => { signal.removeEventListener('abort', cancel); resolve(value); }, error => { signal.removeEventListener('abort', cancel); reject(error); });
  });
}

type Lane = { background: number; nextAt: number; cooldownUntil: number; tail: Promise<unknown> };
type ResponseInfo = { status?: number; headers?: { get(name: string): string | null } };
export function createSourceRequestPolicy(options: { now?: () => number; delay?: typeof abortableDelay; intervalMs?: number } = {}) {
  const lanes = new Map<string, Lane>();
  const now = options.now ?? Date.now;
  const delay = options.delay ?? abortableDelay;
  const interval = options.intervalMs ?? BACKGROUND_INTERVAL_MS;
  const laneFor = (url: string) => {
    const host = new URL(url).hostname;
    let lane = lanes.get(host);
    if (!lane) { lane = { background: 0, nextAt: 0, cooldownUntil: 0, tail: Promise.resolve() }; lanes.set(host, lane); }
    return lane;
  };
  return {
    background(url: string) {
      const lane = laneFor(url); lane.background++;
      let released = false;
      return () => { if (!released) { released = true; lane.background--; } };
    },
    async run<T>(url: string, signal: AbortSignal, operation: () => Promise<T>): Promise<T> {
      signal.throwIfAborted();
      const lane = laneFor(url);
      const scheduled = lane.background > 0 || Math.max(lane.cooldownUntil, lane.nextAt) > now();
      const previous = scheduled ? lane.tail : Promise.resolve();
      let release = () => {};
      if (scheduled) {
        const done = new Promise<void>(resolve => { release = resolve; });
        lane.tail = previous.catch(() => undefined).then(() => done);
      }
      try {
        if (scheduled) await abortable(previous, signal);
        // Report cooldowns to the download retry loop so they do not consume a chapter's HTTP timeout.
        const checkCooldown = () => { if (lane.cooldownUntil > now()) throw new SourceHttpError(429, String((lane.cooldownUntil - now()) / 1000)); };
        checkCooldown();
        while (lane.nextAt > now()) { await delay(lane.nextAt - now(), signal); checkCooldown(); }
        signal.throwIfAborted();
        const response = await operation();
        const info = response as ResponseInfo | null;
        if (info?.status === 429) lane.cooldownUntil = Math.max(lane.cooldownUntil, now() + Math.max(DEFAULT_COOLDOWN_MS, parseRetryAfter(info.headers?.get('retry-after'), now()) ?? 0));
        return response;
      } catch (error) {
        const limited = rateLimitInfo(error);
        if (limited) lane.cooldownUntil = Math.max(lane.cooldownUntil, now() + Math.max(DEFAULT_COOLDOWN_MS, limited.retryAfterMs ?? 0));
        throw error;
      } finally {
        if (scheduled) lane.nextAt = now() + interval;
        release();
      }
    },
  };
}
export const sourceRequestPolicy = createSourceRequestPolicy();

export function beginBackgroundRequests(bookId: string): () => void {
  try {
    const address = /^web-(?:[0-9a-f]{4})+$/i.test(bookId) && bookId.length <= 32772
      ? bookId.slice(4).match(/.{4}/g)!.map(part => String.fromCharCode(parseInt(part, 16))).join('') : bookId;
    const url = new URL(address);
    if (['http:', 'https:'].includes(url.protocol)) return sourceRequestPolicy.background(url.href);
  } catch { /* Static offline sources have no network URL. */ }
  return () => {};
}
