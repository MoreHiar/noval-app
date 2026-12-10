import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { BookCover } from '../components/BookCover';
import { useThemedStyles, type AppTheme } from '../components/theme';
import { cancelDownload, dismissDownloadJob, startDownload, useDownloadJobs, waitForDownload } from '../offline/downloads';
import { deleteDownload, listDownloads, offlineKey, type Download } from '../offline/repository';
import { useLibrary } from '../state/library';
import { loadReadingProgress } from '../storage/library';

export default function DownloadsScreen() {
  const styles = useThemedStyles(createStyles);
  const insets = useSafeAreaInsets();
  const { getOnlineSource } = useLibrary();
  const jobs = useDownloadJobs();
  const [items, setItems] = useState<Download[]>([]);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState('');
  const [removing, setRemoving] = useState<Download | null>(null);
  const [busy, setBusy] = useState(false);
  const loadVersion = useRef(0);
  const refresh = useCallback(() => {
    const version = ++loadVersion.current;
    void listDownloads().then(value => { if (version === loadVersion.current) { setItems(value.sort((a, b) => b.updatedAt - a.updatedAt)); setReady(true); } })
      .catch(() => { if (version === loadVersion.current) { setError('读取离线缓存失败，请重试。'); setReady(true); } });
  }, []);
  useFocusEffect(useCallback(() => { refresh(); return () => { loadVersion.current++; }; }, [refresh]));
  useEffect(refresh, [refresh, jobs]);
  async function open(item: Download) {
    try {
      const progress = await loadReadingProgress(item.book.sourceId, item.book.id);
      const chapterId = progress && item.completed.includes(progress.chapterId) ? progress.chapterId : item.chapters.find(chapter => item.completed.includes(chapter.id))?.id;
      if (!chapterId) throw new Error('还没有下载完成的章节。');
      router.push({ pathname: item.book.mediaType === 'manga' ? '/comic/[sourceId]/[bookId]/[chapterId]' : '/reader/[sourceId]/[bookId]/[chapterId]', params: { sourceId: item.book.sourceId, bookId: item.book.id, chapterId } });
    } catch (cause) { setError(cause instanceof Error ? cause.message : '打开失败。'); }
  }
  async function remove() {
    if (!removing) return;
    setBusy(true);
    try { await waitForDownload(offlineKey(removing.book.sourceId, removing.book.id)); await deleteDownload(removing); dismissDownloadJob(offlineKey(removing.book.sourceId, removing.book.id)); setRemoving(null); refresh(); }
    catch { setError('删除失败，请重试。'); }
    finally { setBusy(false); }
  }
  return <View style={styles.page}>
    <FlatList data={items} keyExtractor={item => offlineKey(item.book.sourceId, item.book.id)} contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 24 }]} initialNumToRender={10}
      ListHeaderComponent={<View style={styles.intro}><Text style={styles.title}>随时打开，继续阅读</Text><Text style={styles.hint}>下载内容长期保留。下载中可暂停，失败后可继续；已解锁且可读取的章节才会下载。</Text>{error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}<Pressable style={styles.action} accessibilityRole="button" onPress={() => { setError(''); refresh(); }}><Text style={styles.actionText}>↻ 刷新列表</Text></Pressable></View>}
      ListEmptyComponent={ready ? <Text style={styles.empty}>还没有离线缓存，可在小说或漫画详情页点击「离线下载」。</Text> : <ActivityIndicator />}
      renderItem={({ item }) => {
        const key = offlineKey(item.book.sourceId, item.book.id);
        const job = jobs.find(value => value.key === key);
        const source = getOnlineSource(item.book.sourceId);
        const downloading = job?.state === 'downloading';
        const total = item.chapters.filter(chapter => !chapter.locked).length;
        return <View style={styles.card}>
          <View style={styles.book}><BookCover book={item.book} /><View style={styles.copy}><Text style={styles.bookTitle}>{item.book.title}</Text><Text style={styles.hint}>{item.book.mediaType === 'manga' ? '漫画' : '小说'} · {item.sourceName}</Text><Text style={styles.hint}>已下载 {item.completed.length} / {total} 章{item.chapters.some(chapter => chapter.locked) ? '（不含未解锁章节）' : ''}</Text><Text style={styles.hint}>{downloading ? '正在下载…' : job?.state === 'paused' ? '已暂停' : item.completed.length >= total && total > 0 ? '下载完成' : '未完成，可继续下载'}</Text></View></View>
          {job?.error ? <Text style={styles.error}>{job.error}</Text> : null}
          <View style={styles.actions}>
            <Pressable style={styles.action} disabled={!item.completed.length} accessibilityRole="button" onPress={() => { void open(item); }}><Text style={styles.actionText}>离线阅读</Text></Pressable>
            <Pressable style={styles.action} disabled={!downloading && !source} accessibilityRole="button" onPress={() => {
              if (downloading) cancelDownload(key);
              else if (source) void (async () => { try { const chapters = await source.getChapters(item.book.id); await startDownload(source, item.book, chapters); } catch (cause) { setError(cause instanceof Error ? cause.message : '获取目录失败。'); } })();
            }}><Text style={styles.actionText}>{downloading ? '暂停' : '继续 / 更新'}</Text></Pressable>
            <Pressable style={styles.action} accessibilityRole="button" onPress={() => setRemoving(item)}><Text style={styles.error}>删除</Text></Pressable>
          </View>
        </View>;
      }} />
    <Modal visible={!!removing} transparent animationType="fade" onRequestClose={() => { if (!busy) setRemoving(null); }}><View style={styles.overlay}><View style={styles.dialog}><Text style={styles.title}>删除「{removing?.book.title}」的离线缓存？</Text><Text style={styles.hint}>删除后需要重新下载才能离线阅读。</Text><View style={styles.actions}><Pressable style={styles.action} disabled={busy} onPress={() => setRemoving(null)} accessibilityRole="button"><Text style={styles.actionText}>取消</Text></Pressable><Pressable style={styles.action} disabled={busy} onPress={() => { void remove(); }} accessibilityRole="button"><Text style={styles.error}>{busy ? '删除中…' : '确认删除'}</Text></Pressable></View>{error ? <Text style={styles.error}>{error}</Text> : null}</View></View></Modal>
  </View>;
}
const createStyles = (theme: AppTheme) => StyleSheet.create({
  page: { flex: 1, backgroundColor: theme.background }, content: { padding: 20, width: '100%', maxWidth: 760, alignSelf: 'center' }, intro: { gap: 10, marginBottom: 18 }, title: { color: theme.ink, fontSize: 19, fontWeight: '700', lineHeight: 28 }, hint: { color: theme.muted, fontSize: 12, lineHeight: 21 }, empty: { color: theme.muted, paddingVertical: 40, textAlign: 'center', lineHeight: 24 }, card: { padding: 16, borderRadius: 14, backgroundColor: theme.paper, marginBottom: 14, gap: 12 }, book: { flexDirection: 'row', gap: 16 }, copy: { flex: 1, gap: 5 }, bookTitle: { color: theme.ink, fontSize: 17, fontWeight: '600' }, actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 }, action: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 10 }, actionText: { color: theme.success, fontSize: 13 }, error: { color: theme.danger, fontSize: 12, lineHeight: 20 }, overlay: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, backgroundColor: '#00000070' }, dialog: { width: '100%', maxWidth: 420, padding: 24, borderRadius: 20, backgroundColor: theme.paper, gap: 14 },
});
