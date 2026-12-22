import { useCallback, useState } from 'react';
import { router, useFocusEffect } from 'expo-router';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { BrandLogo } from '../../components/BrandLogo';
import { NumberSetting } from '../../components/NumberSetting';
import { ProfileIcon } from '../../components/ProfileIcon';
import { useThemedStyles, type AppTheme } from '../../components/theme';
import { isActiveDownload, useDownloadJobs } from '../../offline/downloads';
import { listDownloads } from '../../offline/repository';
import { useReaderPreferences } from '../../reader/useReaderPreferences';
import { isRuleSource } from '../../sources/legado';
import { useLibrary } from '../../state/library';
import { useAppTheme, type AppearanceMode } from '../../state/appearance';

const appearanceOptions: { mode: AppearanceMode; label: string; symbol: string }[] = [
  { mode: 'system', label: '跟随系统', symbol: '◐' },
  { mode: 'light', label: '浅色', symbol: '☀' },
  { mode: 'dark', label: '深色', symbol: '☾' },
];
export default function ProfileScreen() {
  const styles = useThemedStyles(createStyles);
  const { theme, mode, setMode, error, ready } = useAppTheme();
  const { shelf, sourceDefinitions } = useLibrary();
  const reading = useReaderPreferences();
  const insets = useSafeAreaInsets();
  const [sheet, setSheet] = useState<'cache' | 'appearance' | null>(null);
  const [downloadCount, setDownloadCount] = useState(0);
  const [downloadError, setDownloadError] = useState('');
  const activeJobs = useDownloadJobs().filter(isActiveDownload).length;
  const enabledCount = sourceDefinitions.filter(isRuleSource).filter(source => source.enabled).length;
  const currentAppearance = appearanceOptions.find(option => option.mode === mode)?.label ?? '跟随系统';
  useFocusEffect(useCallback(() => {
    let active = true;
    void listDownloads().then(items => { if (active) { setDownloadCount(items.length); setDownloadError(''); } }).catch(() => { if (active) setDownloadError('离线缓存暂时无法读取'); });
    return () => { active = false; };
  }, []));
  return <>
    <ScrollView style={styles.page} contentContainerStyle={[styles.content, { paddingTop: insets.top + 24, paddingBottom: Math.max(insets.bottom + 110, 132) }]} showsVerticalScrollIndicator={false}>
      <View style={styles.header}><View><Text style={styles.eyebrow}>NOVAL · READING SPACE</Text><Text style={styles.heading}>我的阅读</Text></View><BrandLogo size={48} /></View>
      <View style={styles.libraryCard}>
        <View style={styles.libraryHeading}><Text style={styles.libraryTitle}>故事，都在这里</Text><Text style={styles.libraryCaption}>阅读有自己的节奏</Text></View>
        <Pressable style={styles.shelfLink} onPress={() => router.navigate('/')} accessibilityRole="button" accessibilityLabel="查看我的书架"><View style={styles.shelfValue}><Text style={styles.number}>{shelf.length}</Text><Text style={styles.unit}>本收藏</Text></View><View style={styles.shelfArrow}><ProfileIcon name="arrow" color="#F7F0DF" size={18} /></View></Pressable>
      </View>
      <View style={styles.quickActions}>
        <Pressable style={({ pressed }) => [styles.quickCard, pressed && styles.pressed]} onPress={() => router.push('/downloads')} accessibilityRole="button" accessibilityLabel="离线缓存">
          <View style={styles.quickTop}><View style={styles.iconSoft}><ProfileIcon name="download" color={theme.success} /></View>{activeJobs ? <View style={styles.activityDot} /> : <ProfileIcon name="arrow" size={14} color={theme.muted} />}</View>
          <Text style={styles.quickTitle}>离线缓存</Text><Text style={styles.quickHint}>{activeJobs ? `${activeJobs} 项下载进行中` : downloadError || `${downloadCount} 部作品 · 随时阅读`}</Text>
        </Pressable>
        <Pressable style={({ pressed }) => [styles.quickCard, pressed && styles.pressed]} onPress={() => router.push('/source')} accessibilityRole="button" accessibilityLabel="书源管理">
          <View style={styles.quickTop}><View style={[styles.iconSoft, styles.sourceTint]}><ProfileIcon name="source" color={theme.accent} /></View><ProfileIcon name="arrow" size={14} color={theme.muted} /></View>
          <Text style={styles.quickTitle}>书源管理</Text><Text style={styles.quickHint}>{enabledCount} 个已启用 · 自由排序</Text>
        </Pressable>
      </View>
      <Text style={styles.sectionLabel}>阅读偏好</Text>
      <View style={styles.group}>
        <Pressable style={styles.row} onPress={() => setSheet('cache')} accessibilityRole="button" accessibilityLabel="提前缓存设置"><View style={styles.rowIcon}><ProfileIcon name="cache" color={theme.success} size={20} /></View><View style={styles.rowCopy}><Text style={styles.rowTitle}>提前缓存</Text><Text style={styles.rowHint}>下一章，提前准备好</Text></View><Text style={styles.rowValue}>{reading.preferences.prefetchChapters ? `${reading.preferences.prefetchChapters} 章` : '已关闭'}</Text><ProfileIcon name="arrow" color={theme.muted} size={14} /></Pressable>
        <View style={styles.separator} />
        <Pressable style={styles.row} onPress={() => setSheet('appearance')} accessibilityRole="button" accessibilityLabel={`外观设置，${currentAppearance}`}><View style={styles.rowIcon}><ProfileIcon name="appearance" color={theme.success} size={20} /></View><View style={styles.rowCopy}><Text style={styles.rowTitle}>外观</Text><Text style={styles.rowHint}>让明暗，适合此刻</Text></View><Text style={styles.rowValue}>{currentAppearance}</Text><ProfileIcon name="arrow" color={theme.muted} size={14} /></Pressable>
      </View>
      {/* <Text style={styles.sectionLabel}>换一种故事</Text> */}
			{/* <View style={styles.group}><Pressable style={styles.row} onPress={() => router.push('/drama')} accessibilityRole="button" accessibilityLabel="打开短剧"><View style={[styles.rowIcon, styles.sourceTint]}><ProfileIcon name="drama" color={theme.accent} size={20} /></View><View style={styles.rowCopy}><Text style={styles.rowTitle}>短剧时光</Text><Text style={styles.rowHint}>发现好剧，接着看</Text></View><ProfileIcon name="arrow" color={theme.muted} size={14} /></Pressable></View> */}
      {/* {error || reading.error ? <Text accessibilityRole="alert" style={styles.error}>{error || reading.error}</Text> : null} */}
      <View style={styles.footer}><ProfileIcon name="book" size={14} color={theme.muted} /><Text style={styles.footerText}>每一页，都是自己的时间</Text></View>
    </ScrollView>
    <Modal visible={sheet !== null} transparent animationType="fade" onRequestClose={() => setSheet(null)}>
      <View style={styles.overlay}><Pressable style={StyleSheet.absoluteFill} onPress={() => setSheet(null)} accessibilityRole="button" accessibilityLabel="关闭偏好设置" /><View style={[styles.sheet, { paddingBottom: Math.max(insets.bottom, 20) }]}>
        <View style={styles.handle} /><View style={styles.sheetHeader}><Text style={styles.sheetTitle}>{sheet === 'cache' ? '提前缓存' : '外观'}</Text><Pressable style={styles.closeButton} onPress={() => setSheet(null)} accessibilityRole="button" accessibilityLabel="完成偏好设置"><Text style={styles.doneText}>完成</Text></Pressable></View>
        {sheet === 'cache' ? <><NumberSetting label="章节数量" value={reading.preferences.prefetchChapters} min={0} max={20} suffix="章" onChange={prefetchChapters => reading.update({ prefetchChapters })} /><Text style={styles.sheetHint}>小说与漫画通用，0 为关闭。离开应用后清除临时缓存，主动下载的作品会保留。</Text>{reading.error ? <Text style={styles.error}>{reading.error}</Text> : null}</> : <View style={styles.appearanceOptions}>{appearanceOptions.map(option => <Pressable key={option.mode} disabled={!ready} accessibilityRole="radio" accessibilityState={{ checked: mode === option.mode, disabled: !ready }} accessibilityLabel={option.label} onPress={() => setMode(option.mode)} style={[styles.appearanceOption, mode === option.mode && styles.selectedOption]}><Text style={styles.modeSymbol}>{option.symbol}</Text><Text style={[styles.modeLabel, mode === option.mode && styles.selectedText]}>{option.label}</Text>{mode === option.mode ? <Text style={styles.selectedText}>✓</Text> : null}</Pressable>)}</View>}
      </View></View>
    </Modal>
  </>;
}
const createStyles = (theme: AppTheme) => StyleSheet.create({
  page: { flex: 1, backgroundColor: theme.background },
  content: { width: '100%', maxWidth: 600, alignSelf: 'center', paddingHorizontal: 22 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 23 },
  eyebrow: { color: theme.muted, fontSize: 9, letterSpacing: 1.4, marginBottom: 7 },
  heading: { color: theme.ink, fontSize: 27, fontWeight: '700', letterSpacing: 1 },
  libraryCard: { backgroundColor: '#29483B', borderRadius: 20, padding: 20, flexDirection: 'row', alignItems: 'center', gap: 12 },
  libraryHeading: { flex: 1 }, libraryTitle: { color: '#F7F0DF', fontSize: 17, fontWeight: '600', marginBottom: 8 }, libraryCaption: { color: '#CAD4C7', fontSize: 11 },
  shelfLink: { flexDirection: 'row', alignItems: 'center', gap: 15, minHeight: 55 }, shelfValue: { alignItems: 'center', gap: 3 }, number: { color: '#F7F0DF', fontSize: 29, fontWeight: '500', fontVariant: ['tabular-nums'] }, unit: { color: '#CAD4C7', fontSize: 9 }, shelfArrow: { width: 26, height: 26, borderRadius: 13, backgroundColor: '#FFFFFF12', alignItems: 'center', justifyContent: 'center' },
  quickActions: { flexDirection: 'row', gap: 12, marginTop: 13 }, quickCard: { flex: 1, borderRadius: 18, padding: 16, backgroundColor: theme.paper, borderWidth: StyleSheet.hairlineWidth, borderColor: theme.line }, quickTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }, iconSoft: { width: 38, height: 38, borderRadius: 12, backgroundColor: theme.successSoft, justifyContent: 'center', alignItems: 'center' }, sourceTint: { backgroundColor: theme.accentSoft }, activityDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: theme.success }, quickTitle: { color: theme.ink, fontSize: 15, fontWeight: '600', marginBottom: 6 }, quickHint: { color: theme.muted, fontSize: 10, lineHeight: 17 },
  sectionLabel: { color: theme.muted, fontSize: 11, letterSpacing: 0.7, marginTop: 26, marginBottom: 11, marginLeft: 4 }, group: { backgroundColor: theme.paper, borderRadius: 18, overflow: 'hidden', borderWidth: StyleSheet.hairlineWidth, borderColor: theme.line }, row: { minHeight: 78, paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center', gap: 11 }, rowIcon: { width: 34, height: 34, borderRadius: 11, backgroundColor: theme.successSoft, alignItems: 'center', justifyContent: 'center' }, rowCopy: { flex: 1 }, rowTitle: { color: theme.ink, fontSize: 14, fontWeight: '500' }, rowHint: { color: theme.muted, fontSize: 10, marginTop: 5 }, rowValue: { color: theme.muted, fontSize: 11 }, separator: { height: StyleSheet.hairlineWidth, backgroundColor: theme.line, marginLeft: 61 },
  footer: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 7, marginTop: 30, opacity: 0.7 }, footerText: { color: theme.muted, fontSize: 10, letterSpacing: 0.4 }, error: { color: theme.danger, fontSize: 11, lineHeight: 18, marginTop: 12 }, pressed: { opacity: 0.72 },
  overlay: { flex: 1, justifyContent: 'flex-end', backgroundColor: '#121B174D' }, sheet: { backgroundColor: theme.readerPaper, borderTopLeftRadius: 24, borderTopRightRadius: 24, paddingHorizontal: 24, paddingBottom: 20, width: '100%', maxWidth: 600, alignSelf: 'center' }, handle: { width: 32, height: 4, backgroundColor: theme.readerLine, borderRadius: 2, alignSelf: 'center', marginTop: 10 }, sheetHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 58 }, sheetTitle: { color: theme.readerInk, fontSize: 17, fontWeight: '700' }, closeButton: { minHeight: 44, justifyContent: 'center', paddingLeft: 18 }, doneText: { color: theme.success, fontSize: 13, fontWeight: '600' }, sheetHint: { color: theme.readerMuted, fontSize: 11, lineHeight: 19, marginTop: 10, marginBottom: 10 }, appearanceOptions: { flexDirection: 'row', gap: 10, paddingVertical: 12 }, appearanceOption: { flex: 1, minHeight: 100, alignItems: 'center', justifyContent: 'center', gap: 8, borderRadius: 15, backgroundColor: theme.readerControl, borderWidth: 1, borderColor: 'transparent' }, selectedOption: { borderColor: theme.success, backgroundColor: theme.successSoft }, modeSymbol: { color: theme.readerInk, fontSize: 24 }, modeLabel: { color: theme.readerInk, fontSize: 12 }, selectedText: { color: theme.success, fontWeight: '600' },
});
