import { sourceRequestPolicy } from '../sources/request-policy';
import { Directory, File, Paths } from 'expo-file-system';
import MD5 from 'crypto-js/md5';

export type AssetScope = 'downloads' | 'prefetch';
const root = (scope: AssetScope) => new Directory(scope === 'downloads' ? Paths.document : Paths.cache, `noval-${scope}`);
const folder = (scope: AssetScope, owner: string) => new Directory(root(scope), MD5(owner).toString());

export async function storeAsset(scope: AssetScope, owner: string, url: string, signal?: AbortSignal): Promise<string> {
  signal?.throwIfAborted();
  const controller = new AbortController();
  const cancel = () => controller.abort();
  signal?.addEventListener('abort', cancel, { once: true });
  const timer = setTimeout(cancel, 45000);
  try {
    const directory = folder(scope, owner);
    directory.create({ intermediates: true, idempotent: true });
    const extension = new URL(url).pathname.match(/\.(png|jpe?g|webp|gif|avif|otf|ttf|woff2?)$/i)?.[0] ?? '.bin';
    const file = new File(directory, `${MD5(url)}${extension}`);
    if (!file.exists || file.size === 0) {
      // A killed Android process can leave a partial download behind. Only promote complete files.
      const staging = new File(directory, `${file.name}.partial`);
      const stagingUri = staging.uri;
      if (staging.exists) staging.delete();
      try {
        if (url.startsWith('file:')) await new File(url).copy(staging, { overwrite: true });
        else {
          const finish = sourceRequestPolicy.background(url);
          try { await sourceRequestPolicy.run(url, controller.signal, () => File.downloadFileAsync(url, staging, { idempotent: true, signal: controller.signal })); }
          finally { finish(); }
        }
        controller.signal.throwIfAborted();
        if (!staging.size) throw new Error('资源内容为空。');
        await staging.move(file, { overwrite: true });
      } catch (error) {
        const incomplete = new File(stagingUri);
        if (incomplete.exists) incomplete.delete();
        throw error;
      }
    }
    signal?.throwIfAborted();
    // Store a relative identifier so downloads survive iOS sandbox path changes.
    return `noval-asset:${scope}/${MD5(owner)}/${file.name}`;
  } finally { clearTimeout(timer); signal?.removeEventListener('abort', cancel); }
}
export async function resolveAsset(uri: string): Promise<string> {
  if (!uri.startsWith('noval-asset:')) return uri;
  const [scope, owner, name] = uri.slice(12).split('/');
  const file = new File(root(scope as AssetScope), owner, name);
  if (!file.exists || !file.size) throw new Error('缓存文件已丢失，请重新下载。');
  return file.uri;
}
export async function removeAssets(scope: AssetScope, owner?: string) {
  const directory = owner === undefined ? root(scope) : folder(scope, owner);
  if (directory.exists) directory.delete();
}

export async function hasAsset(uri: string): Promise<boolean> {
  if (!uri.startsWith('noval-asset:')) return true;
  const [scope, owner, name] = uri.slice(12).split('/');
  const file = new File(root(scope as AssetScope), owner, name);
  return file.exists && file.size > 0;
}
export function releaseResolvedAssets(_uris: string[]) { /* Native file URIs hold no JS bitmap buffers. */ }
