import { dramaClient, deviceDrama, playbackError } from './deviceClient';
import { preparePlayback } from './playback';
import type { DramaDetail } from './hongguo';

const SERIES_ID = /^\d{6,30}$/;

export async function getDrama(seriesId: string, signal?: AbortSignal): Promise<DramaDetail> {
  if (!SERIES_ID.test(seriesId)) throw new Error('短剧编号无效');
  signal?.throwIfAborted();
  try {
    const detail = await deviceDrama(seriesId);
    signal?.throwIfAborted();
    return detail;
  } catch (cause) { throw playbackError(cause); }
}

export async function getDramaPlayback(seriesId: string, episodeId: string, signal?: AbortSignal, mode: 'watch' | 'prefetch' = 'watch') {
  if (!SERIES_ID.test(seriesId) || !SERIES_ID.test(episodeId)) throw new Error('剧集编号无效，请返回详情重新选集');
  try {
    signal?.throwIfAborted();
    const detail = await getDrama(seriesId, signal);
    const episode = detail.episodes.find(e => e.id === episodeId);
    if (!episode || episode.playable === false) throw new Error('当前集暂不可播放');
    const api = await dramaClient();
    const { playback, contentKey } = await api.resolvePlayback(episodeId);
    signal?.throwIfAborted();
    if (playback.episode_id !== episodeId) throw new Error('播放地址与当前集不匹配');
    const streams = playback.streams.filter(s => s.url && !s.dash && !/bytevc2|bvc2/i.test(s.codec ?? ''))
      .sort((a, b) => Math.abs((parseInt(a.definition ?? '', 10) || a.height || 720) - 720) - Math.abs((parseInt(b.definition ?? '', 10) || b.height || 720) - 720));
    if (mode === 'prefetch') {
      const direct = streams.find(item => item.protected === false && item.url && /^https:\/\//i.test(item.url) && !/\.(m3u8|mpd)(?:[?#]|$)/i.test(item.url));
      if (!direct?.url) throw new Error('本集不支持提前缓存');
      return { url: direct.url, duration: playback.duration_seconds ?? 0, quality: direct.definition ?? '自动' };
    }
    const stream = streams[0];
    if (!stream?.url) throw new Error('当前集没有兼容的播放格式');
    if (stream.protected && !contentKey) throw new Error('当前集未返回完整播放信息');
    let result;
    try {
      result = await preparePlayback(episodeId, stream.url, stream.protected ? contentKey?.key : undefined, playback.duration_seconds ?? 0, stream.definition ?? '自动');
    } catch (cause) {
      signal?.throwIfAborted();
      if (!stream.backup_url || stream.backup_url === stream.url) throw cause;
      result = await preparePlayback(episodeId, stream.backup_url, stream.protected ? contentKey?.key : undefined, playback.duration_seconds ?? 0, stream.definition ?? '自动');
    }
    signal?.throwIfAborted();
    return result;
  } catch (cause) { throw playbackError(cause); }
}
