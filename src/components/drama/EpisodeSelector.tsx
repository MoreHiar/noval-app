import { useState } from 'react';
import { FlatList, Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { DramaDetail } from '../../dramas/hongguo';
import { RemoteImage } from '../RemoteImage';
import { dramaColors as c, DramaIcon, DramaIconButton } from './DramaUI';

export function EpisodeSelector({ detail, currentId, onSelect }: { detail: DramaDetail; currentId?: string; onSelect: (id: string) => void }) {
  const active = Math.max(0, detail.episodes.findIndex(e => e.id === currentId));
  const [group, setGroup] = useState(Math.floor(active / 30));
  const [reversed, setReversed] = useState(false);
  const groups = Array.from({ length: Math.ceil(detail.episodes.length / 30) }, (_, index) => index);
  const page = detail.episodes.slice(group * 30, (group + 1) * 30);
  const episodes = reversed ? [...page].reverse() : page;
  return <View style={styles.selector}>
    <View style={styles.selectorHeading}><Text style={styles.count}>共 {detail.episodes.length} 集</Text><Pressable style={styles.sort} onPress={() => setReversed(value => !value)} accessibilityRole="button" accessibilityLabel={reversed ? '切换正序' : '切换倒序'}><DramaIcon name="sort" size={14} color={c.muted} /><Text style={styles.count}>{reversed ? '倒序' : '正序'}</Text></Pressable></View>
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.ranges}>
      {groups.map(value => <Pressable key={value} onPress={() => setGroup(value)} style={[styles.range, value === group && styles.rangeActive]} accessibilityRole="button" accessibilityState={{ selected: value === group }}><Text style={[styles.rangeText, value === group && styles.accent]}>{detail.episodes[value * 30].number}–{detail.episodes[Math.min((value + 1) * 30, detail.episodes.length) - 1].number}</Text></Pressable>)}
    </ScrollView>
    <FlatList scrollEnabled={false} data={episodes} keyExtractor={item => item.id} numColumns={5} columnWrapperStyle={styles.row} renderItem={({ item }) => <Pressable onPress={() => onSelect(item.id)} disabled={item.playable === false} accessibilityRole="button" accessibilityLabel={`播放第${item.number}集`} accessibilityState={{ selected: item.id === currentId, disabled: item.playable === false }} style={[styles.episode, item.id === currentId && styles.episodeActive, item.playable === false && styles.disabled]}>{item.id === currentId ? <View style={styles.playing}><View style={[styles.bar, { height: 7 }]} /><View style={[styles.bar, { height: 14 }]} /><View style={[styles.bar, { height: 10 }]} /></View> : <Text style={styles.episodeNumber}>{item.number}</Text>}</Pressable>} />
  </View>;
}

export function EpisodeSheet({ detail, currentId, initialTab = 'episodes', onClose, onSelect }: { detail: DramaDetail; currentId?: string; initialTab?: 'episodes' | 'intro'; onClose: () => void; onSelect: (id: string) => void }) {
  const insets = useSafeAreaInsets();
  const [tab, setTab] = useState(initialTab);
  return <Modal visible transparent animationType="slide" statusBarTranslucent onRequestClose={onClose} supportedOrientations={['portrait', 'landscape-left', 'landscape-right']}>
    <View style={styles.overlay}><Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityRole="button" accessibilityLabel="关闭选集面板" />
      <View style={[styles.sheet, { paddingBottom: Math.max(insets.bottom, 16) }]}><View style={styles.handle} />
        <View style={styles.header}><View style={styles.poster}>{detail.cover ? <RemoteImage uri={detail.cover} style={StyleSheet.absoluteFill} accessibilityLabel={detail.title} /> : null}</View><View style={styles.heading}><Text numberOfLines={2} style={styles.title}>{detail.title}</Text><Text style={styles.meta}>{detail.episodeCount} 集{detail.category ? ` · ${detail.category}` : ''}</Text></View><DramaIconButton name="close" label="关闭选集" onPress={onClose} /></View>
        <View style={styles.tabs}>{(['episodes', 'intro'] as const).map(value => <Pressable key={value} style={[styles.tab, tab === value && styles.tabActive]} onPress={() => setTab(value)} accessibilityRole="tab" accessibilityState={{ selected: tab === value }}><Text style={[styles.tabText, tab === value && styles.tabTextActive]}>{value === 'episodes' ? '选集' : '剧情简介'}</Text></Pressable>)}</View>
        <ScrollView style={styles.scroll} contentContainerStyle={styles.sheetContent} showsVerticalScrollIndicator={false}>{tab === 'episodes' ? <EpisodeSelector detail={detail} currentId={currentId} onSelect={onSelect} /> : <Text style={styles.summary}>{detail.summary || '暂无剧情简介'}</Text>}</ScrollView>
      </View>
    </View>
  </Modal>;
}
const styles = StyleSheet.create({
  selector: { paddingTop: 8 }, selectorHeading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 9 }, count: { color: c.muted, fontSize: 12 }, sort: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 38, paddingLeft: 12 }, ranges: { gap: 10, paddingBottom: 18 }, range: { minHeight: 36, paddingHorizontal: 15, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: c.surface }, rangeActive: { backgroundColor: c.softAccent }, rangeText: { fontSize: 12, color: c.muted }, accent: { color: c.accent }, row: { gap: 9, marginBottom: 9 }, episode: { flex: 1, flexBasis: 0, maxWidth: '20%', height: 48, borderRadius: 9, backgroundColor: c.raised, justifyContent: 'center', alignItems: 'center' }, episodeActive: { backgroundColor: c.softAccent, borderWidth: 1, borderColor: c.accent }, episodeNumber: { color: c.text, fontSize: 14 }, disabled: { opacity: 0.3 }, playing: { flexDirection: 'row', alignItems: 'flex-end', height: 16, gap: 3 }, bar: { width: 3, borderRadius: 2, backgroundColor: c.accent },
  overlay: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.55)' }, sheet: { width: '100%', maxWidth: 760, alignSelf: 'center', maxHeight: '78%', backgroundColor: c.surface, borderTopLeftRadius: 24, borderTopRightRadius: 24 }, handle: { width: 32, height: 4, backgroundColor: '#5A595E', borderRadius: 2, alignSelf: 'center', marginTop: 10, marginBottom: 20 }, header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 20, gap: 12 }, poster: { width: 46, height: 63, borderRadius: 6, overflow: 'hidden', backgroundColor: c.raised }, heading: { flex: 1 }, title: { fontSize: 16, lineHeight: 23, color: c.text, fontWeight: '700' }, meta: { fontSize: 12, color: c.muted, marginTop: 6 }, tabs: { flexDirection: 'row', gap: 24, paddingHorizontal: 20, marginTop: 19, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: c.line }, tab: { minHeight: 46, justifyContent: 'center', borderBottomWidth: 2, borderBottomColor: 'transparent' }, tabActive: { borderBottomColor: c.accent }, tabText: { fontSize: 14, color: c.muted }, tabTextActive: { color: c.text, fontWeight: '700' }, scroll: { flexGrow: 0 }, sheetContent: { paddingHorizontal: 20, paddingBottom: 20 }, summary: { color: '#D4D1D0', fontSize: 14, lineHeight: 25, paddingTop: 20, paddingBottom: 35 },
});
