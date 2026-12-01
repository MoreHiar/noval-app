import { Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import Svg, { Path } from 'react-native-svg';

export const dramaColors = { background: '#131315', surface: '#202023', raised: '#2B2B2F', line: '#36363B', text: '#F6F5F3', muted: '#A5A4AA', accent: '#FF916E', softAccent: '#3E2A25' };
const paths = {
  back: 'm14.5 5-7 7 7 7', close: 'm6 6 12 12M6 18 18 6', search: 'M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0Zm-2 5 6 6',
  play: 'm8 5 11 7-11 7Z', pause: 'M8 5v14M16 5v14', next: 'm5 5 10 7-10 7ZM19 5v14',
  heart: 'M20.8 4.8a5.5 5.5 0 0 0-7.8 0L12 5.9l-1.1-1.1a5.5 5.5 0 0 0-7.8 7.8L12 21l8.8-8.4a5.5 5.5 0 0 0 0-7.8Z',
  grid: 'M4 4h6v6H4ZM14 4h6v6h-6ZM4 14h6v6H4ZM14 14h6v6h-6Z',
  fullscreen: 'M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5', chevron: 'm9 5 7 7-7 7', down: 'm6 9 6 6 6-6',
  settings: 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8ZM10 3h4l1 3 3 1 3-1 2 4-2 2v3l1 2-3 3-3-1-2 1-1 3h-4l-1-3-3-1-3 1-2-4 2-2v-3l-1-2 3-3 3 1Z',
  clock: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18ZM12 7v5l3 2', sort: 'M7 4v16m-4-4 4 4 4-4M17 20V4m-4 4 4-4 4 4',
};
export type DramaIconName = keyof typeof paths;
export function DramaIcon({ name, size = 22, color = dramaColors.text, filled = false }: { name: DramaIconName; size?: number; color?: string; filled?: boolean }) {
  return <Svg width={size} height={size} viewBox="0 0 24 24" fill={filled ? color : 'none'} stroke={color} strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round" accessible={false}><Path d={paths[name]} /></Svg>;
}
export function DramaIconButton({ name, label, onPress, color, filled, style }: { name: DramaIconName; label: string; onPress: () => void; color?: string; filled?: boolean; style?: StyleProp<ViewStyle> }) {
  return <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} style={({ pressed }) => [styles.iconButton, style, pressed && styles.pressed]}><DramaIcon name={name} color={color} filled={filled} /></Pressable>;
}
export function DramaEmpty({ title, message, action, onPress }: { title: string; message: string; action?: string; onPress?: () => void }) {
  return <View style={styles.empty}><View style={styles.emptyIcon}><DramaIcon name="play" size={28} color={dramaColors.muted} /></View><Text style={styles.emptyTitle}>{title}</Text><Text style={styles.emptyMessage}>{message}</Text>{action && onPress ? <Pressable onPress={onPress} style={styles.emptyAction} accessibilityRole="button"><Text style={styles.actionText}>{action}</Text></Pressable> : null}</View>;
}
const styles = StyleSheet.create({ iconButton: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' }, pressed: { opacity: 0.55 }, empty: { flex: 1, minHeight: 280, alignItems: 'center', justifyContent: 'center', padding: 28 }, emptyIcon: { width: 64, height: 64, borderRadius: 22, backgroundColor: dramaColors.surface, alignItems: 'center', justifyContent: 'center', marginBottom: 18 }, emptyTitle: { fontSize: 17, fontWeight: '700', color: dramaColors.text }, emptyMessage: { fontSize: 13, lineHeight: 21, color: dramaColors.muted, textAlign: 'center', marginTop: 10 }, emptyAction: { marginTop: 22, borderRadius: 22, backgroundColor: dramaColors.raised, paddingHorizontal: 26, paddingVertical: 12 }, actionText: { color: dramaColors.text, fontSize: 14, fontWeight: '600' } });
