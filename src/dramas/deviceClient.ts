import type { Drama, DramaDetail } from './hongguo';
import { callDramaRuntime } from './runtimeSession';

type SeriesSummary = { id: string; title: string; cover_url?: string; description?: string; category?: string; episode_count?: number };
type Episode = { id: string; series_id: string; number: number; playable: boolean };
type EpisodePage = { items: Episode[]; cursor?: string; has_more: boolean };
type PlaybackResult = { playback: { episode_id: string; duration_seconds?: number; streams: { url?: string; backup_url?: string; codec?: string; height?: number; definition?: string; protected: boolean; dash?: boolean }[] }; contentKey?: { key: string } };
const api = {
  getSeries: (id: string) => callDramaRuntime<SeriesSummary>('getSeries', id),
  listEpisodes: (id: string, options = {}) => callDramaRuntime<EpisodePage>('listEpisodes', id, options),
  resolvePlayback: (id: string) => callDramaRuntime<PlaybackResult>('resolvePlayback', id),
};

export function dramaClient() {
  return Promise.resolve(api);
}

export function fromSeries(row: SeriesSummary): Drama {
  return { id: row.id, title: row.title, cover: row.cover_url ?? '', summary: row.description ?? '', category: row.category ?? '', episodeCount: row.episode_count ?? 0 };
}

const details = new Map<string, { expires: number; value: DramaDetail }>();
export async function deviceDrama(id: string): Promise<DramaDetail> {
  const cached = details.get(id);
  if (cached && cached.expires > Date.now()) return cached.value;
  const api = await dramaClient();
  const [series, page] = await Promise.all([api.getSeries(id), api.listEpisodes(id)]);
  const episodes = [...page.items];
  let cursor = page.cursor;
  let more = page.has_more;
  const visited = new Set<string>();
  while (more) {
    if (!cursor || visited.has(cursor) || visited.size >= 100) throw new Error('剧集目录不完整，请稍后重试');
    visited.add(cursor);
    const next = await api.listEpisodes(id, { cursor });
    episodes.push(...next.items); cursor = next.cursor; more = next.has_more;
  }
  if (series.id !== id || !episodes.length || episodes.some(e => e.series_id !== id)) throw new Error('剧集目录与请求不匹配');
  const seen = new Set<string>();
  const value: DramaDetail = {
    ...fromSeries(series),
    episodes: episodes.filter(e => { if (seen.has(e.id)) return false; seen.add(e.id); return true; })
      .sort((a, b) => a.number - b.number).map(e => ({ id: e.id, number: e.number, playable: e.playable })),
    accessibleCount: episodes.filter(e => e.playable).length,
  };
  details.set(id, { expires: Date.now() + 5 * 60 * 1000, value });
  while (details.size > 20) details.delete(details.keys().next().value!);
  return value;
}

const accessErrors = new Map([
  ['ANONYMOUS_LIMITED', '红果限制了匿名观看，请在红果登录后观看。'],
  ['DEVICE_REJECTED', '红果未通过当前设备的验证，请在支持的设备上观看。'],
  ['SIGNATURE_REJECTED', '红果未通过播放请求的签名校验，请在红果官方平台观看。'],
  ['AUTHENTICATION_REQUIRED', '本集需要在红果官方应用中登录。'],
  ['CHALLENGE_REQUIRED', '本集需要在红果官方应用中完成验证。'],
]);

export function isPlaybackRestricted(cause: unknown) {
  return accessErrors.has((cause as { code?: string })?.code ?? '');
}

export function playbackError(cause: unknown): Error {
  const code = (cause as { code?: string })?.code;
  const message = accessErrors.get(code ?? '');
  if (message) return Object.assign(new Error(message), { code });
  if (code === 'CONTENT_UNAVAILABLE') return new Error('当前剧集暂不可播放');
  if (cause instanceof Error && cause.message) return cause;
  return new Error('短剧加载失败，请检查网络后重试');
}
