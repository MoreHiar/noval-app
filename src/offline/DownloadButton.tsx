import { router } from 'expo-router';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { Book, ChapterMeta, SourceAdapter } from '../domain/books';
import { useAppTheme } from '../state/appearance';
import { isActiveDownload, startDownload, useDownloadJobs } from './downloads';
import { offlineKey } from './repository';
export function DownloadButton({ source, book, chapters }: { source: SourceAdapter; book: Book; chapters: ChapterMeta[] }) {
  const { theme } = useAppTheme();
  const job = useDownloadJobs().find(item => item.key === offlineKey(book.sourceId, book.id));
  const busy = isActiveDownload(job);
  return <View style={{ gap: 5 }}><Pressable onPress={() => { if (busy) router.push('/downloads'); else void startDownload(source, book, chapters); }} disabled={!busy && !chapters.some(item => !item.locked)} accessibilityRole="button" accessibilityLabel={busy ? '查看下载进度' : '下载作品供离线阅读'} style={[styles.button, { backgroundColor: theme.secondary }]}><Text style={{ color: theme.ink, fontSize: 13 }}>{busy ? job?.state === 'waiting' ? '等待重试 · 查看进度' : job?.state === 'queued' ? '已排队 · 查看进度' : `下载中 ${job!.completed}/${job!.total}` : job?.state === 'complete' ? '已缓存 · 检查更新' : '↓ 离线下载'}</Text></Pressable>{job?.error && !busy ? <Text accessibilityRole="alert" style={{ color: theme.danger, fontSize: 11, maxWidth: 260 }}>{job.error || '部分章节下载失败，可重试继续下载。'}</Text> : null}</View>;
}
const styles = StyleSheet.create({ button: { minHeight: 50, paddingHorizontal: 16, borderRadius: 12, justifyContent: 'center', alignItems: 'center' } });
