import { Directory, File, Paths } from 'expo-file-system';
import { isPlaybackRestricted } from './deviceClient';
import { getDramaPlayback } from './dramaService';
import type { DramaDetail } from './hongguo';
import type { DramaPlayback } from './playback';

const MAX_BYTES = 160 * 1024 * 1024;
const ready = new Map<string, DramaPlayback>();
let initialized = false;
let serial = 0;

function remove(file: File) {
  try { if (file.exists) file.delete(); } catch { /* Temporary files can also be purged by the OS. */ }
}

export function discardEpisode(seriesId: string, id: string) {
  const key = `${seriesId}:${id}`;
  const hit = ready.get(key);
  if (!hit) return;
  ready.delete(key);
  remove(new File(hit.url));
}

export function cachedEpisode(seriesId: string, id: string) {
  const key = `${seriesId}:${id}`;
  const hit = ready.get(key);
  if (!hit) return;
  try {
    if (new File(hit.url).exists) return hit;
  } catch { /* Fall back to normal playback if the cache is unavailable. */ }
  ready.delete(key);
}

async function download(video: DramaPlayback, signal: AbortSignal) {
  const directory = new Directory(Paths.cache, 'drama-prefetch');
  directory.create({ intermediates: true, idempotent: true });
  if (!initialized) {
    for (const entry of directory.list()) if (entry instanceof File) remove(entry);
    initialized = true;
  }
  const file = new File(directory, `${Date.now()}-${++serial}.mp4`);
  const controller = new AbortController();
  const cancel = () => controller.abort();
  signal.addEventListener('abort', cancel, { once: true });
  const timer = setTimeout(cancel, 60000);
  let expected = 0;
  try {
    await File.downloadFileAsync(video.url, file, {
      signal: controller.signal,
      onProgress: ({ bytesWritten, totalBytes }) => {
        if (totalBytes > 0) expected = totalBytes;
        if (bytesWritten > MAX_BYTES || totalBytes > MAX_BYTES) cancel();
      },
    });
    controller.signal.throwIfAborted();
    const size = file.size;
    if (!size || size > MAX_BYTES || (expected && size !== expected)) throw new Error('缓存视频大小无效');
    return { ...video, url: file.uri };
  } catch (error) {
    remove(file);
    throw error;
  } finally {
    clearTimeout(timer);
    signal.removeEventListener('abort', cancel);
  }
}

// Keep the playing file until the next player is ready, even when the window moves.
export async function prefetchEpisodes(detail: DramaDetail, index: number, count: number, signal: AbortSignal) {
  const current = detail.episodes[index];
  if (!current || signal.aborted) return;
  const upcoming = detail.episodes.slice(index + 1).filter(episode => episode.playable !== false).slice(0, count);
  const keep = new Set([current, ...upcoming].map(episode => `${detail.id}:${episode.id}`));
  for (const [key, value] of ready) {
    if (!keep.has(key)) {
      ready.delete(key);
      remove(new File(value.url));
    }
  }
  for (const episode of upcoming) {
    if (signal.aborted || Paths.availableDiskSpace < MAX_BYTES * 2) return;
    if (cachedEpisode(detail.id, episode.id)) continue;
    try {
      const video = await getDramaPlayback(detail.id, episode.id, signal, 'prefetch');
      if (signal.aborted) return;
      const local = await download(video, signal);
      if (signal.aborted) { remove(new File(local.url)); return; }
      ready.set(`${detail.id}:${episode.id}`, local);
    } catch (cause) {
      if (signal.aborted || isPlaybackRestricted(cause)) return;
      // A single unavailable episode must not interrupt the current player.
    }
  }
}
