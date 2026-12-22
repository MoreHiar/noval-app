type Pending = { resolve: (value: unknown) => void; reject: (error: Error) => void; timer: ReturnType<typeof setTimeout> };
const listeners = new Set<() => void>();
const pending = new Map<number, Pending>();
let requested = 0;
let send: ((message: string) => void) | null = null;
let sequence = 0;

export const subscribeDramaRuntime = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
export const dramaRuntimeRequested = () => requested;

export function connectDramaRuntime(sender: (message: string) => void) {
  send = sender;
  for (const [id] of pending) sender(JSON.stringify({ type: 'call', id, ...queued.get(id) }));
}
const queued = new Map<number, { method: string; args: unknown[] }>();

export function disconnectDramaRuntime(message = '播放服务已重置，请重试') {
  send = null;
  for (const task of pending.values()) { clearTimeout(task.timer); task.reject(new Error(message)); }
  pending.clear(); queued.clear();
}

export function finishDramaCall(id: number, value: unknown, error?: string, code?: string) {
  const task = pending.get(id);
  if (!task) return;
  clearTimeout(task.timer); pending.delete(id); queued.delete(id);
  if (error) task.reject(Object.assign(new Error(error), { code })); else task.resolve(value);
}

export function callDramaRuntime<T>(method: string, ...args: unknown[]): Promise<T> {
  if (!requested || (!send && pending.size === 0)) { requested++; for (const listener of listeners) listener(); }
  const id = ++sequence;
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => { pending.delete(id); queued.delete(id); reject(new Error('短剧请求超时，请检查网络后重试')); }, 90000);
    pending.set(id, { resolve: value => resolve(value as T), reject, timer });
    queued.set(id, { method, args });
    send?.(JSON.stringify({ type: 'call', id, method, args }));
  });
}
