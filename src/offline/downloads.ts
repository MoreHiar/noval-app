import { useSyncExternalStore } from 'react';
import type { Book, ChapterMeta, SourceAdapter } from '../domain/books';
import { getDownload, localizeChapter, offlineKey, hasOfflineChapter, saveDownload, commitOfflineChapter } from './repository';

export type DownloadJob = { key: string; completed: number; total: number; state: 'downloading' | 'paused' | 'complete' | 'error'; error: string };
let jobs: DownloadJob[] = [];
const controllers = new Map<string, AbortController>();
const listeners = new Set<() => void>();
function publish(job: DownloadJob) { jobs = [...jobs.filter(item => item.key !== job.key), { ...job }]; listeners.forEach(listener => listener()); }
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
const snapshot = () => jobs;
export function useDownloadJobs() { return useSyncExternalStore(subscribe, snapshot, snapshot); }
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
  const job: DownloadJob = { key, completed: 0, total: chapters.filter(item => !item.locked).length, state: 'downloading', error: '' };
  publish(job);
  try {
    const latest = await source.getChapters(book.id, controller.signal);
    if (latest.length) chapters = latest;
    job.total = chapters.filter(item => !item.locked).length;
    const old = await getDownload(book.sourceId, book.id);
    const download = { book, sourceName: source.info.name, chapters, completed: old?.completed ?? [], updatedAt: Date.now() };
    await saveDownload(download);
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
        const chapter = await source.getChapter(book.id, meta.id, controller.signal);
        if (!chapter || (!chapter.paragraphs.length && !chapter.imageUrls?.length)) throw new Error('本章没有可下载的内容。');
        const local = await localizeChapter(chapter, 'downloads', key, controller.signal);
        const nextCompleted = [...download.completed, meta.id];
        await commitOfflineChapter({ ...download, completed: nextCompleted, updatedAt: Date.now() }, local);
        download.completed = nextCompleted; download.updatedAt = Date.now();
        job.completed++; publish(job);
      } catch (error) {
        if (controller.signal.aborted) throw error;
        job.error = `${meta.title}：${error instanceof Error ? error.message : '下载失败'}`;
        publish(job);
      }
    }
    job.state = job.completed === job.total ? 'complete' : 'error';
  } catch (error) {
    job.state = controller.signal.aborted ? 'paused' : 'error';
    if (!controller.signal.aborted) job.error = error instanceof Error ? error.message : '下载失败，请重试。';
  } finally {
    controllers.delete(key); publish(job);
  }
}
