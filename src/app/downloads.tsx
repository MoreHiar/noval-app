import { ProfileIcon } from '../components/ProfileIcon';
import { DownloadStatus } from '../offline/DownloadStatus';
import { useAppTheme } from '../state/appearance';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { BookCover } from '../components/BookCover';
import { useThemedStyles, type AppTheme } from '../components/theme';
import { cancelDownload, dismissDownloadJob, isActiveDownload, startDownload, useDownloadJobs, waitForDownload } from '../offline/downloads';
import { deleteDownload, listDownloads, offlineKey, type Download } from '../offline/repository';
import { useLibrary } from '../state/library';
import { loadReadingProgress } from '../storage/library';

export default function DownloadsScreen() {
  const { theme } = useAppTheme();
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
      ListHeaderComponent={<View style={styles.intro}><View style={styles.headingRow}><View style={styles.headingCopy}><Text style={styles.title}>留在本机的故事</Text><Text style={styles.hint}>{items.length ? `${items.length} 部作品 · 下载后随时阅读` : '在作品详情页下载，随时打开阅读'}</Text></View><Pressable style={styles.refresh} accessibilityRole="button" accessibilityLabel="刷新离线缓存" onPress={() => { setError(''); refresh(); }}><ProfileIcon name="refresh" size={19} color={theme.success} /></Pressable></View>{error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}</View>}
      ListEmptyComponent={ready ? <Text style={styles.empty}>还没有离线缓存，可在小说或漫画详情页点击「离线下载」。</Text> : <ActivityIndicator />}
      renderItem={({ item }) => {
        const key = offlineKey(item.book.sourceId, item.book.id);
        const job = jobs.find(value => value.key === key);
        const source = getOnlineSource(item.book.sourceId);
        const downloading = isActiveDownload(job);
        const total = item.chapters.filter(chapter => !chapter.locked).length;
        const completed = item.chapters.filter(chapter => !chapter.locked && item.completed.includes(chapter.id)).length;
        const percent = total ? Math.min(100, Math.round(completed / total * 100)) : 0;
        return <View style={styles.card}>
          <View style={styles.book}><BookCover book={item.book} /><View style={styles.copy}><Text style={styles.bookTitle} numberOfLines={2}>{item.book.title}</Text><Text style={styles.hint}>{item.book.mediaType === 'manga' ? '漫画' : '小说'} · {item.sourceName}</Text><View style={styles.progressCopy}><Text style={styles.hint}>{completed} / {total} {item.book.mediaType === 'manga' ? '话' : '章'}</Text><Text style={styles.percent}>{percent}%</Text></View><View style={styles.track}><View style={[styles.progress, { width: `${percent}%` }]} /></View></View></View>
          <DownloadStatus job={job} complete={completed >= total && total > 0} />
          {job?.error && !downloading ? <Text style={job.state === 'paused' ? styles.hint : styles.error}>{job.error}</Text> : null}
          <View style={styles.actions}>
            <Pressable style={[styles.action, styles.readAction, !completed && styles.disabled]} disabled={!completed} accessibilityRole="button" onPress={() => { void open(item); }}><Text style={styles.readText}>离线阅读</Text></Pressable>
            <Pressable style={styles.action} disabled={!downloading && !source} accessibilityRole="button" onPress={() => {
              if (downloading) cancelDownload(key);
              else if (source) void startDownload(source, item.book, item.chapters);
            }}><Text style={styles.actionText}>{downloading ? '暂停下载' : completed >= total ? '检查更新' : '继续下载'}</Text></Pressable>
            <Pressable style={[styles.action, styles.deleteAction]} accessibilityRole="button" onPress={() => setRemoving(item)}><Text style={styles.error}>删除</Text></Pressable>
          </View>
        </View>;
      }} />
    <Modal visible={!!removing} transparent animationType="fade" onRequestClose={() => { if (!busy) setRemoving(null); }}><View style={styles.overlay}><View style={styles.dialog}><Text style={styles.title}>删除「{removing?.book.title}」的离线缓存？</Text><Text style={styles.hint}>删除后需要重新下载才能离线阅读。</Text><View style={styles.actions}><Pressable style={styles.action} disabled={busy} onPress={() => setRemoving(null)} accessibilityRole="button"><Text style={styles.actionText}>取消</Text></Pressable><Pressable style={styles.action} disabled={busy} onPress={() => { void remove(); }} accessibilityRole="button"><Text style={styles.error}>{busy ? '删除中…' : '确认删除'}</Text></Pressable></View>{error ? <Text style={styles.error}>{error}</Text> : null}</View></View></Modal>
  </View>;
}
const createStyles = (theme: AppTheme) => StyleSheet.create({
  page: { flex: 1, backgroundColor: theme.background },
  content: { paddingHorizontal: 20, paddingTop: 16, width: '100%', maxWidth: 680, alignSelf: 'center' },
  intro: { gap: 10, marginBottom: 20 }, headingRow: { flexDirection: 'row', alignItems: 'center', gap: 12 }, headingCopy: { flex: 1, gap: 6 }, title: { color: theme.ink, fontSize: 18, fontWeight: '700', lineHeight: 26 }, hint: { color: theme.muted, fontSize: 11, lineHeight: 18 }, refresh: { width: 44, height: 44, borderRadius: 14, justifyContent: 'center', alignItems: 'center', backgroundColor: theme.paper, borderWidth: StyleSheet.hairlineWidth, borderColor: theme.line },
  empty: { color: theme.muted, paddingVertical: 50, paddingHorizontal: 16, textAlign: 'center', fontSize: 13, lineHeight: 24 },
  card: { padding: 16, borderRadius: 20, borderWidth: StyleSheet.hairlineWidth, borderColor: theme.line, backgroundColor: theme.paper, marginBottom: 14, gap: 13 }, book: { flexDirection: 'row', gap: 15 }, copy: { flex: 1, justifyContent: 'center', gap: 6 }, bookTitle: { color: theme.ink, fontSize: 17, fontWeight: '600', lineHeight: 24 }, progressCopy: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 4 }, percent: { color: theme.success, fontSize: 11, fontVariant: ['tabular-nums'] }, track: { height: 4, borderRadius: 2, backgroundColor: theme.secondary, overflow: 'hidden' }, progress: { height: 4, borderRadius: 2, backgroundColor: theme.success },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, alignItems: 'center' }, action: { minHeight: 42, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 12, borderRadius: 11 }, actionText: { color: theme.success, fontSize: 12 }, readAction: { backgroundColor: theme.successSoft, paddingHorizontal: 16 }, readText: { color: theme.success, fontSize: 12, fontWeight: '600' }, deleteAction: { marginLeft: 'auto' }, disabled: { opacity: 0.4 }, error: { color: theme.danger, fontSize: 11, lineHeight: 19 }, overlay: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, backgroundColor: '#00000070' }, dialog: { width: '100%', maxWidth: 420, padding: 24, borderRadius: 20, backgroundColor: theme.paper, gap: 14 },
});
