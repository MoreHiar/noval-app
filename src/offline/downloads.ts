import { useSyncExternalStore } from 'react';
import type { Book, ChapterMeta, SourceAdapter } from '../domain/books';
import { abortable, beginBackgroundRequests, rateLimitInfo } from '../sources/request-policy';
import { suspendPrefetch } from './prefetch';
import { withRateLimitRetry } from './transfer-policy';
import { getDownload, localizeChapter, offlineKey, hasOfflineChapter, saveDownload, commitOfflineChapter } from './repository';

export type DownloadJob = {
  key: string;
  completed: number;
  total: number;
  state: 'queued' | 'downloading' | 'waiting' | 'paused' | 'complete' | 'error';
  error: string;
  retryAt?: number;
  retryAttempt?: number;
};
let jobs: DownloadJob[] = [];
const controllers = new Map<string, AbortController>();
const sourceQueues = new Map<string, Promise<unknown>>();
const listeners = new Set<() => void>();
function publish(job: DownloadJob) {
  jobs = [...jobs.filter(item => item.key !== job.key), { ...job }];
  listeners.forEach(listener => listener());
}
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
export const getDownloadJobs = () => jobs;
export function useDownloadJobs() { return useSyncExternalStore(subscribe, getDownloadJobs, getDownloadJobs); }
export function isActiveDownload(job?: DownloadJob) { return !!job && ['queued', 'downloading', 'waiting'].includes(job.state); }
export function dismissDownloadJob(key: string) { jobs = jobs.filter(item => item.key !== key); listeners.forEach(listener => listener()); }
export function cancelDownload(key: string) { controllers.get(key)?.abort(); }
export async function waitForDownload(key: string) {
  cancelDownload(key);
  if (!controllers.has(key)) return;
  await new Promise<void>(resolve => {
    const listener = () => { if (!controllers.has(key)) { listeners.delete(listener); resolve(); } };
    listeners.add(listener);
  });
}
export async function startDownload(source: SourceAdapter, book: Book, chapters: ChapterMeta[]) {
  const key = offlineKey(book.sourceId, book.id);
  if (controllers.has(key)) return;
  const controller = new AbortController();
  controllers.set(key, controller);
  const previous = sourceQueues.get(book.sourceId) ?? Promise.resolve();
  let release = () => {};
  const done = new Promise<void>(resolve => { release = resolve; });
  const tail = previous.catch(() => undefined).then(() => done);
  const queued = sourceQueues.has(book.sourceId);
  sourceQueues.set(book.sourceId, tail);
  const resumePrefetch = suspendPrefetch(book.sourceId);
  let endBackground = () => {};
  const job: DownloadJob = { key, completed: 0, total: chapters.filter(item => !item.locked).length, state: queued ? 'queued' : 'downloading', error: '' };
  publish(job);
  const retry = <T,>(operation: () => Promise<T>) => withRateLimitRetry(operation, {
    signal: controller.signal,
    onWait: info => { job.state = 'waiting'; job.error = ''; Object.assign(job, info); publish(job); },
    onResume: () => { job.state = 'downloading'; job.retryAt = undefined; publish(job); },
  });
  try {
    // Register queued books immediately so they can also be paused or removed from the list.
    const old = await getDownload(book.sourceId, book.id);
    const download = { book, sourceName: source.info.name, chapters, completed: old?.completed ?? [], updatedAt: Date.now() };
    await saveDownload(download);
    job.completed = download.completed.filter(id => chapters.some(item => item.id === id && !item.locked)).length;
    publish(job);
    await abortable(previous, controller.signal);
    controller.signal.throwIfAborted();
    endBackground = beginBackgroundRequests(book.id);
    job.state = 'downloading'; publish(job);
    const latest = await retry(() => source.getChapters(book.id, controller.signal));
    if (latest.length) chapters = latest;
    download.chapters = chapters;
    await saveDownload(download);
    job.total = chapters.filter(item => !item.locked).length;
    job.completed = download.completed.filter(id => chapters.some(item => item.id === id && !item.locked)).length;
    publish(job);
    for (const meta of chapters) {
      controller.signal.throwIfAborted();
      if (meta.locked) continue;
      if (download.completed.includes(meta.id)) {
        try { if (await hasOfflineChapter(book.sourceId, book.id, meta.id)) continue; } catch { /* Repair missing files. */ }
        download.completed = download.completed.filter(id => id !== meta.id); job.completed--;
        await saveDownload(download);
      }
      try {
        const local = await retry(async () => {
          const chapter = await source.getChapter(book.id, meta.id, controller.signal);
          if (!chapter || (!chapter.paragraphs.length && !chapter.imageUrls?.length)) throw new Error('本章没有可下载的内容。');
          return localizeChapter(chapter, 'downloads', key, controller.signal);
        });
        const nextCompleted = [...download.completed, meta.id];
        await commitOfflineChapter({ ...download, completed: nextCompleted, updatedAt: Date.now() }, local);
        download.completed = nextCompleted; download.updatedAt = Date.now();
        job.completed++; publish(job);
      } catch (error) {
        // A persistent 429 stops the book; never hammer the following chapters.
        if (controller.signal.aborted || rateLimitInfo(error)) throw error;
        job.error = `${meta.title}：${error instanceof Error ? error.message : '下载失败'}`;
        publish(job);
      }
    }
    job.state = job.completed === job.total ? 'complete' : 'error';
  } catch (error) {
    const limited = rateLimitInfo(error);
    job.state = controller.signal.aborted || limited ? 'paused' : 'error';
    if (limited) job.error = '书源仍在限流，已暂停下载。已缓存章节已保留，稍后可继续。';
    else if (!controller.signal.aborted) job.error = error instanceof Error ? error.message : '下载失败，请重试。';
  } finally {
    job.retryAt = undefined;
    endBackground(); resumePrefetch(); release();
    // A cancelled queued book must retain its predecessor's lock until that book finishes.
    void tail.then(() => { if (sourceQueues.get(book.sourceId) === tail) sourceQueues.delete(book.sourceId); });
    controllers.delete(key); publish(job);
  }
}
