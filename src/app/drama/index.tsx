import { router } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, Platform, Pressable, StyleSheet, Text, TextInput, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { RemoteImage } from '../../components/RemoteImage';
import { dramaColors as c, DramaEmpty, DramaIcon, DramaIconButton } from '../../components/drama/DramaUI';
import { discoverDramas, searchDramas, type Drama } from '../../dramas/hongguo';
import { useDramaLibrary } from '../../dramas/library';

type Result = { items: Drama[]; hasMore: boolean; error: string; page: number };
const initial: Result = { items: [], hasMore: false, error: '', page: 0 };
const openDrama = (item: Drama) => router.push({ pathname: '/drama/[seriesId]', params: { seriesId: item.id } });

export default function DramasScreen() {
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const library = useDramaLibrary();
  const [tab, setTab] = useState<'discover' | 'saved'>('discover');
  const [input, setInput] = useState('');
  const [query, setQuery] = useState('');
  const [revision, setRevision] = useState(0);
  const [result, setResult] = useState<Result>(initial);
  const [loading, setLoading] = useState(true);
  const [moreLoading, setMoreLoading] = useState(false);
  const generation = useRef(0);
  const columns = width < 350 ? 2 : width >= 700 ? 4 : 3;
  const cardWidth = (Math.min(width, 760) - 40 - (columns - 1) * 12) / columns;
  const recent = Object.values(library.history).sort((a, b) => b.updatedAt - a.updatedAt)[0];
  const favorites = Object.values(library.favorites);
  const items = tab === 'saved' ? favorites.filter(item => !query || item.title.includes(query)) : result.items;

  useEffect(() => {
    const current = ++generation.current;
    if (Platform.OS === 'web') { setLoading(false); setResult({ ...initial, error: '请在 Android 或 iOS 应用中浏览短剧。' }); return; }
    const controller = new AbortController();
    setLoading(true); setMoreLoading(false); setResult(initial);
    const request = query ? searchDramas(query, 1, controller.signal).then(page => ({ ...page, error: '' }))
      : discoverDramas(controller.signal).then(items => ({ items, page: 1, hasMore: false, error: '' }));
    request.then(value => { if (current === generation.current && !controller.signal.aborted) setResult(value); })
      .catch(error => { if (current === generation.current && !controller.signal.aborted) setResult({ ...initial, error: error instanceof Error ? error.message : '短剧加载失败' }); })
      .finally(() => { if (current === generation.current && !controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [query, revision]);

  const loadMore = useCallback(async () => {
    if (tab !== 'discover' || !query || loading || moreLoading || !result.hasMore || result.page >= 50) return;
    const current = generation.current;
    setMoreLoading(true);
    try {
      const page = await searchDramas(query, result.page + 1);
      if (current === generation.current) setResult(previous => ({ items: [...previous.items, ...page.items.filter(item => !previous.items.some(row => row.id === item.id))], page: page.page, hasMore: page.hasMore, error: '' }));
    } catch (error) {
      if (current === generation.current) setResult(previous => ({ ...previous, hasMore: false, error: error instanceof Error ? error.message : '下一页加载失败' }));
    } finally { if (current === generation.current) setMoreLoading(false); }
  }, [tab, query, loading, moreLoading, result.hasMore, result.page]);
  const submit = () => { const value = input.trim(); if (value === query) setRevision(n => n + 1); else setQuery(value); };

  return <View style={[styles.screen, { paddingTop: insets.top }]}>
    <StatusBar style="light" />
    <View style={styles.header}><DramaIconButton name="back" label="返回我的" onPress={() => router.back()} /><View style={styles.tabs}>{(['discover', 'saved'] as const).map(value => <Pressable key={value} onPress={() => setTab(value)} accessibilityRole="tab" accessibilityState={{ selected: tab === value }} style={styles.tab}><Text style={[styles.tabText, tab === value && styles.activeText]}>{value === 'discover' ? '发现' : '我的追剧'}</Text><View style={[styles.indicator, tab === value && styles.activeIndicator]} /></Pressable>)}</View><DramaIconButton name="settings" label="短剧设置" onPress={() => router.push('/drama/settings')} /></View>
    <View style={styles.search}><DramaIcon name="search" size={18} color={c.muted} /><TextInput value={input} onChangeText={setInput} onSubmitEditing={submit} style={styles.input} placeholder="搜索你想看的故事" placeholderTextColor="#79787F" returnKeyType="search" accessibilityLabel="搜索短剧" />{input ? <DramaIconButton name="close" label="清空搜索" onPress={() => { setInput(''); setQuery(''); }} /> : null}<Pressable onPress={submit} style={styles.searchButton} accessibilityRole="button"><Text style={styles.searchText}>搜索</Text></Pressable></View>
    <FlatList key={columns} data={items} numColumns={columns} keyExtractor={item => item.id} style={styles.list} contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 28 }]} columnWrapperStyle={styles.row}
      onEndReached={loadMore} onEndReachedThreshold={0.5} initialNumToRender={12} showsVerticalScrollIndicator={false}
      ListHeaderComponent={<>
        {!query && recent ? <Pressable style={styles.continue} onPress={() => openDrama(recent.drama)} accessibilityRole="button" accessibilityLabel={`继续观看${recent.drama.title}`}><View style={styles.continuePoster}><RemoteImage uri={recent.drama.cover} style={StyleSheet.absoluteFill} accessibilityLabel={recent.drama.title} /></View><View style={styles.continueCopy}><Text style={styles.eyebrow}>接着上次的故事</Text><Text style={styles.continueTitle} numberOfLines={1}>{recent.drama.title}</Text><Text style={styles.continueMeta}>看到第 {recent.number} 集 · 继续观看</Text></View><View style={styles.continuePlay}><DramaIcon name="play" size={16} color="#211813" filled /></View></Pressable> : null}
        <View style={styles.heading}><Text style={styles.title}>{query ? `“${query}”` : tab === 'saved' ? '我的收藏' : '精选好剧'}</Text><Text style={styles.count}>{items.length ? `${items.length} 部` : ''}</Text></View>
        {loading && tab === 'discover' ? <ActivityIndicator color={c.accent} style={styles.loading} /> : null}
        {!loading && result.error && tab === 'discover' ? <DramaEmpty title="暂时没有加载出来" message={result.error} action="重新加载" onPress={() => setRevision(n => n + 1)} /> : null}
      </>}
      ListEmptyComponent={tab === 'saved' ? <DramaEmpty title={query ? '没有匹配的收藏' : '好故事，值得留下'} message="播放时点一下爱心，就能在这里找到它。" /> : !loading && !result.error ? <DramaEmpty title="没有找到这部剧" message="换个剧名或关键词试试。" /> : undefined}
      renderItem={({ item }) => <Pressable style={[styles.card, { width: cardWidth }]} onPress={() => openDrama(item)} accessibilityRole="button" accessibilityLabel={`查看短剧${item.title}`}><View style={styles.poster}>{item.cover ? <RemoteImage uri={item.cover} style={StyleSheet.absoluteFill} recyclingKey={item.id} accessibilityLabel={item.title} /> : null}<View style={styles.posterBadge}><Text style={styles.posterBadgeText}>{item.episodeCount} 集</Text></View></View><Text style={styles.cardTitle} numberOfLines={2}>{item.title}</Text><Text style={styles.cardMeta} numberOfLines={1}>{item.category || '精彩故事'}</Text></Pressable>}
      ListFooterComponent={moreLoading ? <ActivityIndicator color={c.accent} style={styles.loading} /> : items.length ? <Text style={styles.footer}>把时间留给喜欢的故事</Text> : undefined} />
  </View>;
}
const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: c.background }, header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 8, height: 58, maxWidth: 760, width: '100%', alignSelf: 'center' }, tabs: { flex: 1, flexDirection: 'row', justifyContent: 'center', gap: 26 }, tab: { minHeight: 50, justifyContent: 'center', alignItems: 'center' }, tabText: { color: c.muted, fontSize: 17 }, activeText: { color: c.text, fontWeight: '700' }, indicator: { width: 19, height: 3, borderRadius: 2, backgroundColor: 'transparent', marginTop: 8 }, activeIndicator: { backgroundColor: c.accent },
  search: { flexDirection: 'row', alignItems: 'center', gap: 9, backgroundColor: c.surface, marginHorizontal: 20, borderRadius: 12, paddingLeft: 14, marginTop: 8, marginBottom: 8, maxWidth: 720, alignSelf: 'center', width: '90%' }, input: { flex: 1, minWidth: 0, fontSize: 14, color: c.text, minHeight: 48 }, searchButton: { minHeight: 48, paddingHorizontal: 15, justifyContent: 'center' }, searchText: { color: c.text, fontSize: 13, fontWeight: '600' },
  list: { flex: 1 }, content: { paddingHorizontal: 20, maxWidth: 760, width: '100%', alignSelf: 'center' }, row: { gap: 12 }, heading: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingTop: 24, paddingBottom: 16 }, title: { color: c.text, fontSize: 20, fontWeight: '700', flex: 1 }, count: { fontSize: 12, color: c.muted }, card: { marginBottom: 23 }, poster: { aspectRatio: 0.7, borderRadius: 10, backgroundColor: c.surface, overflow: 'hidden' }, posterBadge: { position: 'absolute', right: 5, bottom: 5, backgroundColor: 'rgba(0,0,0,0.65)', paddingHorizontal: 6, paddingVertical: 3, borderRadius: 4 }, posterBadgeText: { fontSize: 10, color: '#FFFFFF' }, cardTitle: { fontSize: 13, lineHeight: 19, color: c.text, marginTop: 9, minHeight: 38, fontWeight: '600' }, cardMeta: { fontSize: 10, color: c.muted, marginTop: 4 },
  continue: { backgroundColor: c.surface, borderRadius: 14, padding: 12, flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 18 }, continuePoster: { width: 40, height: 55, borderRadius: 6, overflow: 'hidden' }, continueCopy: { flex: 1 }, eyebrow: { fontSize: 10, color: c.accent, marginBottom: 5 }, continueTitle: { fontSize: 13, color: c.text, fontWeight: '600' }, continueMeta: { fontSize: 11, color: c.muted, marginTop: 5 }, continuePlay: { width: 34, height: 34, borderRadius: 17, backgroundColor: c.accent, justifyContent: 'center', alignItems: 'center' }, loading: { marginVertical: 45 }, footer: { color: '#626167', fontSize: 11, textAlign: 'center', paddingVertical: 20 },
});
