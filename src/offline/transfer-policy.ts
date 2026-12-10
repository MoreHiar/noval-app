import { abortableDelay, rateLimitInfo, SourceHttpError } from '../sources/request-policy';

type RetryOptions = {
  signal: AbortSignal;
  onWait(info: { retryAt: number; retryAttempt: number }): void;
  onResume(): void;
  delay?: typeof abortableDelay;
  now?: () => number;
  random?: () => number;
};
export async function withRateLimitRetry<T>(operation: () => Promise<T>, options: RetryOptions): Promise<T> {
  const now = options.now ?? Date.now;
  const delay = options.delay ?? abortableDelay;
  for (let attempt = 0; ; attempt++) {
    options.signal.throwIfAborted();
    try { return await operation(); }
    catch (error) {
      if (options.signal.aborted) throw error;
      const info = rateLimitInfo(error);
      if (!info) throw error;
      if (attempt >= 3) throw new SourceHttpError(429);
      const wait = Math.max(info.retryAfterMs ?? 0, 15000 * 2 ** attempt) + Math.floor((options.random ?? Math.random)() * 1000);
      options.onWait({ retryAt: now() + wait, retryAttempt: attempt + 1 });
      await delay(wait, options.signal);
      options.onResume();
    }
  }
}
