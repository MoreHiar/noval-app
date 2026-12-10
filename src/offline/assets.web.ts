import { sourceRequestPolicy, SourceHttpError } from '../sources/request-policy';
import MD5 from 'crypto-js/md5';
export type AssetScope = 'downloads' | 'prefetch';
let database: Promise<IDBDatabase> | undefined;
const urls = new Map<string, string>();
function db() {
  database ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('noval-offline-assets', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('assets');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  }).catch(error => { database = undefined; throw error; });
  return database;
}
async function operation<T>(mode: IDBTransactionMode, action: (store: IDBObjectStore) => IDBRequest<T>) {
  const database = await db();
  return new Promise<T>((resolve, reject) => {
    const transaction = database.transaction('assets', mode);
    const request = action(transaction.objectStore('assets'));
    transaction.oncomplete = () => resolve(request.result);
    transaction.onerror = () => reject(transaction.error);
    transaction.onabort = () => reject(transaction.error);
  });
}
export async function storeAsset(scope: AssetScope, owner: string, url: string, signal?: AbortSignal) {
  const key = `noval-asset:${scope}/${MD5(owner)}/${MD5(url)}`;
  signal?.throwIfAborted();
  if (!await operation('readonly', store => store.getKey(key))) {
    const controller = new AbortController();
    const cancel = () => controller.abort();
    signal?.addEventListener('abort', cancel, { once: true });
    const timer = setTimeout(cancel, 45000);
    let response: Response;
    try {
      const endBackground = sourceRequestPolicy.background(url);
      try {
        // These CDNs omit CORS headers; avoid sending the same asset request twice.
        const target = /^https:\/\/(?:img\.guazicdn\.com|img\.manhuahao\.com|s3-sign\.gimg\.top|img\.dongmanhi\.com|images\.(?:manmanapp|tmanga)\.com|p[1-9]-zhuxiaobang-sign\.shimolife\.com|lf[36]-awef\.bytetos\.com)\//.test(url) ? `/api/offline-asset?url=${encodeURIComponent(url)}` : url;
        response = await sourceRequestPolicy.run(url, controller.signal, () => fetch(target, { signal: controller.signal, referrerPolicy: 'no-referrer' }));
        if (!response.ok) throw new SourceHttpError(response.status, response.headers.get('retry-after'));
        const blob = await response.blob();
        if (!blob.size) throw new Error('资源内容为空。');
        signal?.throwIfAborted();
        await operation('readwrite', store => store.put(blob, key));
      } finally { endBackground(); }
    } finally { clearTimeout(timer); signal?.removeEventListener('abort', cancel); }
  }
  return key;
}
export async function resolveAsset(uri: string): Promise<string> {
  if (!uri.startsWith('noval-asset:')) return uri;
  const existing = urls.get(uri);
  if (existing) return existing;
  const blob = await operation('readonly', store => store.get(uri)) as Blob | undefined;
  if (!blob) throw new Error('缓存文件已丢失，请重新下载。');
  const url = URL.createObjectURL(blob);
  urls.set(uri, url);
  return url;
}
export async function removeAssets(scope: AssetScope, owner?: string) {
  const prefix = `noval-asset:${scope}/${owner === undefined ? '' : `${MD5(owner)}/`}`;
  await operation('readwrite', store => store.delete(IDBKeyRange.bound(prefix, prefix + '\uffff')));
  for (const [key, url] of urls) if (key.startsWith(prefix)) { URL.revokeObjectURL(url); urls.delete(key); }
}

export async function hasAsset(uri: string): Promise<boolean> {
  return !uri.startsWith('noval-asset:') || !!await operation('readonly', store => store.getKey(uri));
}
export function releaseResolvedAssets(uris: string[]) {
  const released = new Set(uris);
  for (const [key, url] of urls) if (released.has(url)) { URL.revokeObjectURL(url); urls.delete(key); }
}
