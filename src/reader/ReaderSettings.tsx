import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { NumberSetting } from '../components/NumberSetting';
import { useThemedStyles, type AppTheme } from '../components/theme';
import { READER_FONT_OPTIONS, TURN_ANIMATION_OPTIONS, type ReaderPreferences } from './preferences';

const categories = [
  { key: 'text', label: '文字' },
  { key: 'spacing', label: '排版' },
  { key: 'turn', label: '翻页' },
  { key: 'cache', label: '缓存' },
] as const;
type Category = typeof categories[number]['key'];
export function ReaderSettings({ preferences, onPreferences, onClose, error }: {
  preferences: ReaderPreferences;
  onPreferences(patch: Partial<ReaderPreferences>): void;
  onClose(): void;
  error: string;
}) {
  const styles = useThemedStyles(createStyles);
  const [category, setCategory] = useState<Category>('text');
  return <View style={styles.panel} accessibilityLabel="阅读设置面板">
    <View style={styles.handle} />
    <View style={styles.header}><Text style={styles.title}>阅读设置</Text><Pressable onPress={onClose} style={styles.done} accessibilityRole="button" accessibilityLabel="完成阅读设置"><Text style={styles.doneText}>完成</Text></Pressable></View>
    <View style={styles.tabs} accessibilityRole="tablist" accessibilityLabel="阅读设置分类">
      {categories.map(item => <Pressable key={item.key} accessibilityRole="tab" accessibilityState={{ selected: category === item.key }} accessibilityLabel={item.label} onPress={() => setCategory(item.key)} style={[styles.tab, category === item.key && styles.activeTab]}><Text style={[styles.tabText, category === item.key && styles.activeText]}>{item.label}</Text></Pressable>)}
    </View>
    <ScrollView style={styles.scroll} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag">
      {category === 'text' ? <>
        <NumberSetting label="字号" value={preferences.fontSize} min={14} max={30} onChange={fontSize => onPreferences({ fontSize })} />
        <View style={styles.fontHeading}><Text style={styles.label}>正文字体</Text><Text style={styles.hint}>选择后即时预览</Text></View>
        <View style={styles.fonts}>{READER_FONT_OPTIONS.map(option => <Pressable key={option.value} onPress={() => onPreferences({ font: option.value })} accessibilityRole="radio" accessibilityState={{ checked: option.value === preferences.font }} style={[styles.font, option.value === preferences.font && styles.selected]}><Text style={[styles.choiceText, option.value === preferences.font && styles.activeText]}>{option.label}</Text>{option.value === preferences.font ? <Text style={styles.check}>✓</Text> : null}</Pressable>)}</View>
      </> : category === 'spacing' ? <>
        <NumberSetting label="行间距" value={preferences.lineSpacing} min={1} max={3} step={0.05} suffix="倍" onChange={lineSpacing => onPreferences({ lineSpacing })} />
        <NumberSetting label="段间距" value={preferences.paragraphSpacing} min={0} max={80} suffix="点" onChange={paragraphSpacing => onPreferences({ paragraphSpacing })} />
        <Text style={styles.note}>可直接输入数值，调整后保留当前阅读位置。</Text>
      </> : category === 'turn' ? <>
        <Text style={styles.label}>翻页动画</Text>
        <View style={styles.animations}>{TURN_ANIMATION_OPTIONS.map(option => <Pressable key={option.value} onPress={() => onPreferences({ animation: option.value })} accessibilityRole="radio" accessibilityState={{ checked: option.value === preferences.animation }} style={[styles.animation, option.value === preferences.animation && styles.selected]}><Text style={[styles.choiceText, option.value === preferences.animation && styles.activeText]}>{option.label}</Text></Pressable>)}</View>
        <Text style={styles.note}>点击屏幕两侧或左右滑动，继续阅读。</Text>
      </> : <>
        <NumberSetting label="提前缓存" value={preferences.prefetchChapters} min={0} max={20} suffix="章" onChange={prefetchChapters => onPreferences({ prefetchChapters })} />
        <Text style={styles.note}>0 为关闭。离开应用后自动清除，主动下载的作品会保留。</Text>
      </>}
      {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
    </ScrollView>
  </View>;
}
const createStyles = (theme: AppTheme) => StyleSheet.create({
  panel: { flexShrink: 1, paddingHorizontal: 20, paddingBottom: 6 },
  handle: { width: 32, height: 4, borderRadius: 2, backgroundColor: theme.readerLine, alignSelf: 'center', marginTop: 9 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 48 },
  title: { fontSize: 16, fontWeight: '700', color: theme.readerInk },
  done: { minHeight: 44, paddingLeft: 18, justifyContent: 'center' },
  doneText: { fontSize: 13, fontWeight: '600', color: theme.success },
  tabs: { flexDirection: 'row', backgroundColor: theme.readerControl, borderRadius: 12, padding: 3, marginBottom: 8 },
  tab: { flex: 1, minHeight: 40, alignItems: 'center', justifyContent: 'center', borderRadius: 9 },
  activeTab: { backgroundColor: theme.readerPaper },
  tabText: { fontSize: 13, color: theme.readerMuted },
  activeText: { color: theme.success, fontWeight: '700' },
  scroll: { flexShrink: 1 },
  content: { paddingBottom: 8 },
  fontHeading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 5, marginBottom: 10 },
  label: { fontSize: 12, color: theme.readerMuted, marginTop: 6 },
  hint: { fontSize: 10, color: theme.readerMuted },
  fonts: { flexDirection: 'row', flexWrap: 'wrap', gap: 7 },
  font: { flexGrow: 1, minWidth: '30%', minHeight: 40, paddingHorizontal: 10, flexDirection: 'row', gap: 6, alignItems: 'center', justifyContent: 'center', borderRadius: 10, borderWidth: 1, borderColor: 'transparent', backgroundColor: theme.readerControl },
  selected: { borderColor: theme.success, backgroundColor: theme.successSoft },
  choiceText: { fontSize: 12, color: theme.readerInk },
  check: { color: theme.success, fontSize: 11 },
  animations: { flexDirection: 'row', gap: 8, marginTop: 14, marginBottom: 8 },
  animation: { flex: 1, minHeight: 48, paddingHorizontal: 5, alignItems: 'center', justifyContent: 'center', borderRadius: 10, borderWidth: 1, borderColor: 'transparent', backgroundColor: theme.readerControl },
  note: { fontSize: 11, lineHeight: 18, color: theme.readerMuted, marginTop: 10, marginBottom: 8 },
  error: { color: theme.danger, fontSize: 11, lineHeight: 18, marginTop: 10 },
});
