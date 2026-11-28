import { Directory, File, Paths } from 'expo-file-system';
import CryptoJS from 'crypto-js';
import { planCenc } from './cenc';
import { decryptSample } from './mediaCrypto';

export type DramaPlayback = { url: string; duration: number; quality: string };
const tasks = new Map<string, Promise<DramaPlayback>>();
const ready = new Map<string, DramaPlayback>();
let cacheInitialized = false;

async function downloadMedia(url: string, file: File) {
  const partSize = 512 * 1024;
  const read = async (start: number, end: number) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 20000);
    try {
      const response = await fetch(url, { headers: { Range: `bytes=${start}-${end}` }, signal: controller.signal });
      const match = /^bytes (\d+)-(\d+)\/(\d+)$/.exec(response.headers.get('content-range') ?? '');
      if (response.status !== 206 || !match || Number(match[1]) !== start) throw new Error('片源未返回有效的视频分段');
      const total = Number(match[3]);
      if (total <= 0 || total > 160 * 1024 * 1024) throw new Error('当前视频过大或长度无效');
      const bytes = new Uint8Array(await response.arrayBuffer());
      if (bytes.length !== Math.min(end + 1, total) - start || Number(match[2]) !== start + bytes.length - 1) throw new Error('视频分段不完整，请重试');
      return { bytes, total };
    } finally { clearTimeout(timer); }
  };
  const first = await read(0, partSize - 1);
  file.create();
  const handle = file.open();
  try {
    await handle.writeBytes(first.bytes);
    // Three bounded requests keep CDN transfers moving without holding the whole video in JS.
    for (let start = partSize; start < first.total; start += partSize * 3) {
      const offsets = [start, start + partSize, start + partSize * 2].filter(offset => offset < first.total);
      const parts = await Promise.all(offsets.map(offset => read(offset, Math.min(offset + partSize, first.total) - 1)));
      for (let i = 0; i < parts.length; i++) {
        if (parts[i].total !== first.total) throw new Error('片源已变化，请重新加载');
        handle.offset = offsets[i]; await handle.writeBytes(parts[i].bytes);
      }
    }
  } finally { handle.close(); }
}

// CENC samples are independent AES-CTR messages. Process bounded samples on device,
// yielding between batches so preparation does not freeze the player interface.
async function decryptMedia(file: File, key: string, plan: ReturnType<typeof planCenc>, moovOffset: number) {
  if (!/^[a-fA-F0-9]{32}$/.test(key)) throw new Error('视频播放信息无效');
  const handle = file.open();
  try {
    const aesKey = CryptoJS.enc.Hex.parse(key);
    for (let i = 0; i < plan.samples.length;) {
      const sample = plan.samples[i];
      let end = i + 1;
      while (end < plan.samples.length && plan.samples[end].offset + plan.samples[end].size - sample.offset <= 512 * 1024) end++;
      const last = plan.samples[end - 1];
      handle.offset = sample.offset;
      const bytes = await handle.readBytes(last.offset + last.size - sample.offset);
      for (let j = i; j < end; j++) {
        const current = plan.samples[j];
        const offset = current.offset - sample.offset;
        decryptSample(bytes.subarray(offset, offset + current.size), current.iv, current.parts, aesKey);
      }
      handle.offset = sample.offset; await handle.writeBytes(bytes);
      i = end;
      await new Promise(resolve => setTimeout(resolve, 0));
    }
    for (const patch of plan.patches) { handle.offset = moovOffset + patch.offset; await handle.writeBytes(Uint8Array.from(patch.value, char => char.charCodeAt(0))); }
  } finally { handle.close(); }
}

export async function preparePlayback(id: string, url: string, key: string | undefined, duration: number, quality: string): Promise<DramaPlayback> {
  if (!/^\d{6,30}$/.test(id)) throw new Error('剧集编号无效');
  if (!key) return { url, duration, quality };
  const existing = ready.get(id);
  if (existing && new File(existing.url).exists) return existing;
  const pending = tasks.get(id);
  if (pending) return pending;
  const task = (async () => {
    const cache = new Directory(Paths.cache, 'drama-playback');
    cache.create({ intermediates: true, idempotent: true });
    if (!cacheInitialized) {
      cacheInitialized = true;
      const files = cache.list().filter((entry): entry is File => entry instanceof File)
        .sort((a, b) => (b.modificationTime ?? 0) - (a.modificationTime ?? 0));
      for (const [index, file] of files.entries()) {
        if (index >= 2 || Date.now() - (file.modificationTime ?? 0) > 6 * 60 * 60 * 1000) file.delete();
      }
    }
    const destination = new File(cache, `${id}-${Date.now()}.mp4`);
    let output: string | undefined;
    try {
      await downloadMedia(url, destination);
      if (destination.size > 160 * 1024 * 1024) throw new Error('当前视频过大，请选择其他剧集');
      const handle = destination.open();
      try {
        let offset = 0;
        while (offset + 8 <= destination.size) {
          handle.offset = offset;
          const header = await handle.readBytes(Math.min(16, destination.size - offset));
          const view = new DataView(header.buffer, header.byteOffset, header.byteLength);
          let size = view.getUint32(0);
          if (size === 1) size = view.getUint32(8) * 2 ** 32 + view.getUint32(12);
          if (!size) size = destination.size - offset;
          if (size < 8 || offset + size > destination.size) throw new Error('视频文件不完整');
          if (String.fromCharCode(...header.subarray(4, 8)) === 'moov') {
            if (size > 12 * 1024 * 1024) throw new Error('视频索引过大');
            handle.offset = offset;
            const moov = await handle.readBytes(size);
            const plan = planCenc(moov, destination.size);
            await decryptMedia(destination, key, plan, offset);
            output = destination.uri;
            const value = { url: output, duration, quality };
            ready.set(id, value);
            // Only retain three prepared episodes in this session.
            while (ready.size > 3) {
              const oldest = ready.keys().next().value!;
              const old = ready.get(oldest)!;
              ready.delete(oldest);
              const file = new File(old.url);
              if (file.exists) file.delete();
            }
            return value;
          }
          offset += size;
        }
        throw new Error('当前片源暂不支持设备内播放');
      } finally { handle.close(); }
    } finally {
      if (!output && destination.exists) destination.delete();
    }
  })();
  tasks.set(id, task);
  try { return await task; } finally { tasks.delete(id); }
}
