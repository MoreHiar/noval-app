import { router, useLocalSearchParams } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { RemoteImage } from '../../components/RemoteImage';
import { dramaColors as c, DramaEmpty, DramaIcon, DramaIconButton } from '../../components/drama/DramaUI';
import { EpisodeSelector } from '../../components/drama/EpisodeSelector';
import type { DramaDetail } from '../../dramas/hongguo';
import { getDrama } from '../../dramas/dramaService';
import { resumeEpisode, toggleDramaFavorite, useDramaLibrary } from '../../dramas/library';

export default function DramaDetailScreen() {
  const insets = useSafeAreaInsets();
  const { seriesId } = useLocalSearchParams<{ seriesId: string }>();
  const library = useDramaLibrary();
  const [result, setResult] = useState<{ key: string; detail: DramaDetail | null; error: string } | null>(null);
  const [revision, setRevision] = useState(0);
  const [expanded, setExpanded] = useState(false);
  const key = `${seriesId}:${revision}`;
  const loading = Platform.OS !== 'web' && result?.key !== key;
  const detail = result?.key === key ? result.detail : null;
  const error = Platform.OS === 'web' ? '请在 Android 或 iOS 应用中查看短剧。' : result?.key === key ? result.error : '';
  const history = library.history[seriesId];
  const saved = !!library.favorites[seriesId];
  useEffect(() => {
    if (Platform.OS === 'web') return;
    const controller = new AbortController();
    getDrama(seriesId, controller.signal).then(value => { if (!controller.signal.aborted) setResult({ key, detail: value, error: '' }); })
      .catch(cause => { if (!controller.signal.aborted) setResult({ key, detail: null, error: cause instanceof Error ? cause.message : '详情加载失败' }); });
    return () => controller.abort();
  }, [seriesId, key]);
  const play = (videoId: string) => router.push({ pathname: '/drama/[seriesId]/[videoId]', params: { seriesId, videoId } });
  const resume = detail ? resumeEpisode(detail, history) : null;
  return <View style={[styles.screen, { paddingTop: insets.top }]}>
    <StatusBar style="light" />
    {detail?.cover ? <View style={styles.backdrop} pointerEvents="none"><RemoteImage uri={detail.cover} style={StyleSheet.absoluteFill} accessibilityLabel={detail.title} /><View style={styles.backdropTint} /></View> : null}
    <View style={styles.header}><DramaIconButton name="back" label="返回短剧列表" onPress={() => router.back()} /><Text style={styles.headerTitle}>剧集详情</Text><DramaIconButton name="heart" label={saved ? '取消收藏' : '收藏这部剧'} color={saved ? c.accent : c.text} filled={saved} onPress={() => { if (detail) void toggleDramaFavorite(detail); }} /></View>
    {loading ? <View style={styles.loading}><ActivityIndicator color={c.accent} /></View> : !detail || error ? <DramaEmpty title="暂时无法打开" message={error || '短剧详情暂不可用'} action="重新加载" onPress={() => setRevision(n => n + 1)} /> : <>
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.content}>
        <View style={styles.hero}><View style={styles.poster}>{detail.cover ? <RemoteImage uri={detail.cover} style={StyleSheet.absoluteFill} accessibilityLabel={detail.title} /> : null}</View><View style={styles.heroCopy}><Text style={styles.title}>{detail.title}</Text><Text style={styles.meta}>共 {detail.episodeCount} 集</Text>{detail.category ? <Text style={styles.category}>{detail.category}</Text> : null}<View style={styles.tag}><Text style={styles.tagText}>连续观看</Text></View></View></View>
        <View style={styles.introHeading}><Text style={styles.sectionTitle}>剧情简介</Text><Pressable onPress={() => setExpanded(value => !value)} style={styles.expand} accessibilityRole="button" accessibilityState={{ expanded }}><Text style={styles.expandText}>{expanded ? '收起' : '展开'}</Text><DramaIcon name="down" size={13} color={c.muted} /></Pressable></View>
        <Text style={styles.summary} numberOfLines={expanded ? undefined : 3}>{detail.summary || '暂无剧情简介'}</Text>
        <View style={styles.divider} /><Text style={styles.sectionTitle}>选集</Text><EpisodeSelector key={detail.id} detail={detail} currentId={history?.episodeId} onSelect={play} />
      </ScrollView>
      <View style={[styles.bottom, { paddingBottom: Math.max(insets.bottom, 14) }]}><Pressable style={styles.favorite} onPress={() => void toggleDramaFavorite(detail)} accessibilityRole="button" accessibilityLabel={saved ? '取消收藏' : '收藏'}><DramaIcon name="heart" size={19} color={saved ? c.accent : c.text} filled={saved} /><Text style={styles.favoriteText}>{saved ? '已收藏' : '收藏'}</Text></Pressable><Pressable style={styles.play} disabled={!resume} onPress={() => { if (resume) play(resume.id); }} accessibilityRole="button"><DramaIcon name="play" size={19} color="#241712" filled /><Text style={styles.playText}>{history && resume ? `继续看 · 第 ${resume.number} 集` : '开始观看'}</Text></Pressable></View>
    </>}
  </View>;
}
const styles = StyleSheet.create({ screen: { flex: 1, backgroundColor: c.background }, backdrop: { position: 'absolute', top: 0, left: 0, right: 0, height: 320, opacity: 0.2 }, backdropTint: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, backgroundColor: 'rgba(19,19,21,0.75)' }, header: { height: 56, paddingHorizontal: 8, flexDirection: 'row', alignItems: 'center' }, headerTitle: { color: c.text, fontSize: 15, flex: 1, textAlign: 'center' }, loading: { flex: 1, justifyContent: 'center' }, content: { padding: 20, paddingBottom: 40, maxWidth: 760, width: '100%', alignSelf: 'center' }, hero: { flexDirection: 'row', gap: 18, marginVertical: 12 }, poster: { width: 105, aspectRatio: 0.69, borderRadius: 10, backgroundColor: c.surface, overflow: 'hidden' }, heroCopy: { flex: 1, paddingTop: 4 }, title: { color: c.text, fontSize: 21, lineHeight: 29, fontWeight: '700' }, meta: { color: c.muted, fontSize: 12, marginTop: 12 }, category: { color: '#C8C3C0', fontSize: 12, marginTop: 8 }, tag: { backgroundColor: c.softAccent, alignSelf: 'flex-start', paddingHorizontal: 9, paddingVertical: 5, borderRadius: 5, marginTop: 14 }, tagText: { color: c.accent, fontSize: 10 }, introHeading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 25 }, sectionTitle: { fontSize: 16, fontWeight: '700', color: c.text }, expand: { flexDirection: 'row', gap: 5, alignItems: 'center', minHeight: 38 }, expandText: { color: c.muted, fontSize: 12 }, summary: { color: '#AAA8AD', fontSize: 13, lineHeight: 23, marginTop: 5 }, divider: { height: StyleSheet.hairlineWidth, backgroundColor: c.line, marginVertical: 25 }, bottom: { flexDirection: 'row', gap: 12, borderTopColor: c.line, borderTopWidth: StyleSheet.hairlineWidth, paddingHorizontal: 20, paddingTop: 12, backgroundColor: c.background }, favorite: { minWidth: 82, minHeight: 48, borderRadius: 24, backgroundColor: c.raised, flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 6 }, favoriteText: { color: c.text, fontSize: 13 }, play: { flex: 1, borderRadius: 24, minHeight: 48, backgroundColor: c.accent, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 }, playText: { fontSize: 15, color: '#241712', fontWeight: '700' } });
