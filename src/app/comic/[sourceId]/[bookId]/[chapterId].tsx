import { useAppTheme } from '../../../../state/appearance';
import { releaseResolvedAssets } from '../../../../offline/assets';
import { router, useLocalSearchParams } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, AppState, FlatList, Modal, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { Chapter, ChapterMeta } from '../../../../domain/books';
import { RemoteImage } from '../../../../components/RemoteImage';
import { NumberSetting } from '../../../../components/NumberSetting';
import { useReaderPreferences } from '../../../../reader/useReaderPreferences';
import { usePrefetch } from '../../../../offline/usePrefetch';
import { useLibrary } from '../../../../state/library';
import { loadReadingProgress, saveReadingProgress } from '../../../../storage/library';

type Params = { sourceId: string; bookId: string; chapterId: string; offset?: string };
type ComicImage = { uri: string; fallbackUri?: string; chapterId: string; title: string; page: number; count: number };
export default function ComicReaderScreen() {
  const params = useLocalSearchParams<Params>();
  return <Session key={`${params.sourceId}/${params.bookId}/${params.chapterId}/${params.offset ?? ''}`} params={params} />;
}
function Session({ params }: { params: Params }) {
  const { sourceId, bookId, chapterId } = params;
  const { theme } = useAppTheme();
  const { getSource } = useLibrary();
  const source = getSource(sourceId);
  const preferences = useReaderPreferences();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const list = useRef<FlatList<ComicImage>>(null);
  const [loaded, setLoaded] = useState<Chapter[]>([]);
  const [chapters, setChapters] = useState<ChapterMeta[]>([]);
  const [visible, setVisible] = useState<ComicImage | null>(null);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [imageError, setImageError] = useState('');
  const [restoreIndex, setRestoreIndex] = useState(0);
  const restored = useRef(false);
  const [positionReady, setPositionReady] = useState(false);
  const [loadingNext, setLoadingNext] = useState(false);
  const [nextError, setNextError] = useState('');
  const [controlsVisible, setControlsVisible] = useState(false);
  const [settings, setSettings] = useState(false);
  const nextRequest = useRef<AbortController | null>(null);
  const lastVisible = useRef<ComicImage | null>(null);
  const restoreTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => { clearTimeout(restoreTimer.current); }, []);
  const currentChapterId = visible?.chapterId ?? chapterId;
  usePrefetch(source, bookId, chapters, currentChapterId, preferences.ready ? preferences.preferences.prefetchChapters : 0);
  const images = useMemo(() => loaded.flatMap(chapter => (chapter.imageUrls ?? []).map((uri, page) => ({ uri, fallbackUri: chapter.imageFallbackUrls?.[page], chapterId: chapter.id, title: chapter.title, page, count: chapter.imageUrls!.length }))), [loaded]);

  const resolvedImages = useRef<string[]>([]);
  useEffect(() => {
    const retained = new Set(images.map(item => item.uri));
    releaseResolvedAssets(resolvedImages.current.filter(uri => !retained.has(uri)));
    resolvedImages.current = [...retained];
  }, [images]);
  useEffect(() => () => releaseResolvedAssets(resolvedImages.current), []);
  useEffect(() => {
    if (!source) return;
    const controller = new AbortController();
    restored.current = false;
    const resume = lastVisible.current;
    const targetId = resume?.chapterId ?? chapterId;
    Promise.all([source.getChapters(bookId, controller.signal), source.getChapter(bookId, targetId, controller.signal), loadReadingProgress(sourceId, bookId)])
      .then(([items, value, progress]) => {
        if (controller.signal.aborted) return;
        if (!value?.imageUrls?.length) throw new Error('此话没有可读取的图片。');
        setChapters(items); setLoaded([value]); setError(''); setNextError('');
        const requested = resume ? resume.page : params.offset !== undefined ? Number(params.offset) : progress?.chapterId === targetId ? progress.offset : 0;
        const page = Number.isSafeInteger(requested) && requested >= 0 ? Math.min(requested, value.imageUrls.length - 1) : 0;
        setRestoreIndex(page); restored.current = page === 0; setPositionReady(page === 0);
        setVisible({ uri: value.imageUrls[page], chapterId: targetId, title: value.title, page, count: value.imageUrls.length });
      }).catch(cause => { if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : '漫画加载失败。'); });
    return () => { controller.abort(); nextRequest.current?.abort(); };
  }, [source, sourceId, bookId, chapterId, params.offset, attempt]);
  useEffect(() => {
    if (!loaded.length || restored.current || restoreIndex === 0) return;
    const timer = setTimeout(() => list.current?.scrollToIndex({ index: restoreIndex, animated: false }), 100);
    return () => clearTimeout(timer);
  }, [loaded.length, restoreIndex]);
  useEffect(() => {
    if (!visible || !positionReady) return;
    const progress = { sourceId, bookId, chapterId: visible.chapterId, chapterTitle: visible.title, offset: visible.page, updatedAt: Date.now() };
    let saved = false;
    const save = () => { if (!saved) { saved = true; void saveReadingProgress(progress).catch(() => setError('阅读进度保存失败。')); } };
    const timer = setTimeout(save, 400);
    const subscription = AppState.addEventListener('change', state => { if (state !== 'active') save(); });
    return () => { clearTimeout(timer); subscription.remove(); save(); };
  }, [sourceId, bookId, visible, positionReady]);
  const onViewableItemsChanged = useCallback(({ viewableItems }: { viewableItems: { item: ComicImage; index?: number | null }[] }) => {
    const first = viewableItems.find(item => item.index !== null && item.index !== undefined);
    if (!first) return;
    if (!restored.current && first.index! < restoreIndex) return;
    restored.current = true; setPositionReady(true);
    lastVisible.current = first.item;
    setVisible(current => current?.chapterId === first.item.chapterId && current.page === first.item.page ? current : first.item);
  }, [restoreIndex]);
  const loadNext = useCallback(async (retry = false) => {
    if (!source || nextRequest.current || !restored.current || (nextError && !retry)) return;
    const last = loaded.at(-1);
    const index = chapters.findIndex(item => item.id === last?.id);
    const next = index >= 0 ? chapters[index + 1] : undefined;
    if (!next || next.locked) return;
    const controller = new AbortController(); nextRequest.current = controller;
    setLoadingNext(true); setNextError('');
    try {
      const chapter = await source.getChapter(bookId, next.id, controller.signal);
      if (!chapter?.imageUrls?.length) throw new Error('下一话没有可读取的图片。');
      if (!controller.signal.aborted) setLoaded(current => current.some(item => item.id === chapter.id) ? current : [...current, chapter].slice(-3));
    } catch (cause) { if (!controller.signal.aborted) setNextError(cause instanceof Error ? cause.message : '下一话加载失败。'); }
    finally { if (nextRequest.current === controller) { nextRequest.current = null; setLoadingNext(false); } }
  }, [source, bookId, loaded, chapters, nextError]);
  const chapterIndex = chapters.findIndex(item => item.id === currentChapterId);
  const tailIndex = chapters.findIndex(item => item.id === loaded.at(-1)?.id);
  const next = chapters[tailIndex + 1];
  const go = (chapter: ChapterMeta | undefined) => {
    if (chapter && !chapter.locked) router.replace({ pathname: '/comic/[sourceId]/[bookId]/[chapterId]', params: { sourceId, bookId, chapterId: chapter.id, offset: '0' } });
  };
  const back = () => router.canGoBack() ? router.back() : router.replace({ pathname: '/book/[sourceId]/[bookId]', params: { sourceId, bookId } });
  const showHeader = controlsVisible || !loaded.length;
  return <View style={styles.page}>
    <StatusBar hidden={!showHeader} style="light" />
    {!loaded.length ? <View style={styles.center}>{!error ? <ActivityIndicator color="#CBD8CE" /> : null}<Text style={styles.message}>{error || '正在加载漫画…'}</Text>{error ? <Pressable style={styles.retry} onPress={() => { setError(''); setAttempt(value => value + 1); }} accessibilityRole="button"><Text style={styles.buttonText}>重试</Text></Pressable> : null}</View> : <>
      <FlatList
        ref={list}
        style={styles.list}
        data={images}
        keyExtractor={item => `${item.chapterId}/${item.page}`}
        initialNumToRender={3}
        maxToRenderPerBatch={3}
        windowSize={5}
        maintainVisibleContentPosition={{ minIndexForVisible: 0 }}
        onViewableItemsChanged={onViewableItemsChanged}
        viewabilityConfig={{ itemVisiblePercentThreshold: 30 }}
        onScroll={controlsVisible ? () => setControlsVisible(false) : undefined}
        onEndReached={() => { void loadNext(); }}
        onEndReachedThreshold={0.6}
        onScrollToIndexFailed={info => {
          list.current?.scrollToOffset({ offset: info.averageItemLength * info.index, animated: false });
          clearTimeout(restoreTimer.current);
          restoreTimer.current = setTimeout(() => list.current?.scrollToIndex({ index: info.index, animated: false }), 250);
        }}
        renderItem={({ item }) => (
          <Pressable
            style={styles.images}
            onPress={() => setControlsVisible(current => !current)}
            accessibilityRole="button"
            accessibilityLabel={`第 ${item.page + 1} 张漫画图片，${controlsVisible ? '隐藏' : '显示'}阅读菜单`}>
            {item.page === 0 ? <Text style={styles.chapterDivider}>{item.title}</Text> : null}
            <ComicPage key={item.uri} uri={item.uri} fallbackUri={item.fallbackUri} width={Math.min(width, 760)} index={item.page} onError={() => setImageError(`${item.title} 第 ${item.page + 1} 张图片加载失败。`)} />
          </Pressable>
        )}
        ListFooterComponent={<View style={styles.tail}>{loadingNext ? <ActivityIndicator color="#CBD8CE" /> : null}<Text style={styles.message}>{nextError || (loadingNext ? '正在加载下一话…' : next?.locked ? '下一话尚未解锁' : next ? '继续下滑，自动加载下一话' : '已读至最新一话')}</Text>{nextError ? <Pressable style={styles.retry} accessibilityRole="button" onPress={() => { void loadNext(true); }}><Text style={styles.buttonText}>重试下一话</Text></Pressable> : null}</View>} />
      {controlsVisible || imageError || error ? (
        <View style={[styles.overlay, { bottom: 0, paddingBottom: insets.bottom }]}>
          {imageError || error ? <Pressable onPress={() => { setImageError(''); setError(''); setAttempt(value => value + 1); }} accessibilityRole="button"><Text accessibilityRole="alert" style={styles.imageError}>{imageError || error} 点击重试</Text></Pressable> : null}
          {controlsVisible ? (
            <View style={styles.footer}>
              <Pressable style={styles.chapterButton} onPress={() => go(chapters[chapterIndex - 1])} disabled={chapterIndex <= 0} accessibilityRole="button"><Text style={styles.buttonText}>上一话</Text></Pressable>
              <Text style={styles.position}>第 {chapterIndex + 1} / {chapters.length} 话</Text>
              <Pressable style={[styles.chapterButton, styles.next]} onPress={() => go(chapters[chapterIndex + 1])} disabled={!chapters[chapterIndex + 1] || chapters[chapterIndex + 1]?.locked} accessibilityRole="button"><Text style={styles.buttonText}>下一话 ›</Text></Pressable>
            </View>
          ) : null}
        </View>
      ) : null}
    </>}
    {showHeader ? (
      <View style={[styles.overlay, { top: 0, paddingTop: insets.top }]}>
        <View style={styles.header}>
          <Pressable style={styles.back} onPress={back} accessibilityRole="button" accessibilityLabel="返回漫画详情"><Text style={styles.backText}>‹</Text></Pressable>
          <Text style={styles.heading} numberOfLines={1}>{visible?.title ?? '漫画阅读'}</Text>
          <Text style={styles.counter}>{visible ? `${visible.page + 1}/${visible.count}` : ''}</Text>
          <Pressable style={styles.chapterButton} onPress={() => setSettings(true)} accessibilityRole="button" accessibilityLabel="漫画阅读设置"><Text style={styles.buttonText}>设置</Text></Pressable>
        </View>
      </View>
    ) : null}
    <Modal visible={settings} transparent animationType="fade" onRequestClose={() => setSettings(false)}><View style={styles.modal}><View style={[styles.settings, { backgroundColor: theme.readerPaper }]}><Text style={[styles.settingsTitle, { color: theme.readerInk }]}>漫画阅读设置</Text><NumberSetting label="提前缓存" value={preferences.preferences.prefetchChapters} min={0} max={20} suffix="章" onChange={prefetchChapters => preferences.update({ prefetchChapters })} /><Text style={[styles.settingsHint, { color: theme.readerMuted }]}>默认提前缓存 3 章，0 为关闭。离开应用后清除。</Text>{preferences.error ? <Text style={[styles.settingsHint, { color: theme.readerMuted }]}>{preferences.error}</Text> : null}<Pressable style={styles.retry} onPress={() => setSettings(false)} accessibilityRole="button"><Text style={styles.buttonText}>完成</Text></Pressable></View></View></Modal>
  </View>;
}
function ComicPage({ uri, fallbackUri, width, index, onError }: { uri: string; fallbackUri?: string; width: number; index: number; onError(): void }) {
  const [ratio, setRatio] = useState(0.7);
  const [useFallback, setUseFallback] = useState(false);
  return <RemoteImage uri={useFallback && fallbackUri ? fallbackUri : uri} style={{ width, height: width / ratio, backgroundColor: '#3C4842' }} contentFit="contain" recyclingKey={uri} onLoad={(imageWidth, imageHeight) => { if (imageWidth > 0 && imageHeight > 0) setRatio(imageWidth / imageHeight); }} onError={() => { if (!useFallback && fallbackUri && fallbackUri !== uri) setUseFallback(true); else onError(); }} accessibilityLabel={`第 ${index + 1} 张漫画图片`} />;
}
const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: '#222927' },
  overlay: { position: 'absolute', left: 0, right: 0, backgroundColor: '#222927' },
  header: { minHeight: 54, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, gap: 8 }, back: { width: 38, height: 44, justifyContent: 'center' }, backText: { color: '#FFFFFF', fontSize: 28 }, heading: { flex: 1, color: '#FFFFFF', fontSize: 13 }, counter: { color: '#C7D1C8', fontSize: 11 }, center: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: 24, gap: 15 }, message: { color: '#FFFFFF', fontSize: 13, textAlign: 'center' }, retry: { minHeight: 44, paddingHorizontal: 20, justifyContent: 'center', alignItems: 'center', backgroundColor: '#41584E', borderRadius: 6 }, list: { flex: 1 }, images: { alignItems: 'center' }, imageError: { color: '#FFFFFF', backgroundColor: '#A34436', padding: 8, textAlign: 'center', fontSize: 11 }, footer: { minHeight: 60, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, gap: 8 }, chapterButton: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 10 }, next: { backgroundColor: '#41584E', borderRadius: 6 }, buttonText: { color: '#FFFFFF', fontSize: 12 }, position: { flex: 1, color: '#C7D1C8', textAlign: 'center', fontSize: 11 }, chapterDivider: { color: '#FFFFFF', textAlign: 'center', padding: 20, backgroundColor: '#222927' }, tail: { padding: 28, minHeight: 110, gap: 16 }, modal: { flex: 1, justifyContent: 'center', padding: 20, backgroundColor: '#00000080' }, settings: { padding: 20, borderRadius: 14, backgroundColor: '#EDE6D6', gap: 16 }, settingsTitle: { fontSize: 18, color: '#222927', fontWeight: '700' }, settingsHint: { fontSize: 12, color: '#41584E', lineHeight: 20 },
});
