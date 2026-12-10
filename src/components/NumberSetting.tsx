import { useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { useAppTheme } from '../state/appearance';
export function NumberSetting({ label, value, min, max, step = 1, suffix = '', onChange }: { label: string; value: number; min: number; max: number; step?: number; suffix?: string; onChange(value: number): void }) {
  const { theme } = useAppTheme();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(String(value));
  const commit = () => {
    const number = Number(draft);
    if (draft.trim() && Number.isFinite(number)) onChange(Math.max(min, Math.min(max, number)));
    else setDraft(String(value));
    setEditing(false);
  };
  return <View style={styles.row}><Text style={[styles.label, { color: theme.readerMuted }]}>{label}</Text><View style={styles.controls}>
    <Pressable accessibilityRole="button" accessibilityLabel={`减小${label}`} disabled={value <= min} onPress={() => onChange(Math.max(min, Number((value - step).toFixed(2))))} style={[styles.button, { backgroundColor: theme.readerControl, opacity: value <= min ? 0.35 : 1 }]}><Text style={{ color: theme.readerInk, fontSize: 20 }}>−</Text></Pressable>
    <TextInput value={editing ? draft : String(value)} onFocus={() => { setDraft(String(value)); setEditing(true); }} onChangeText={setDraft} onBlur={commit} onSubmitEditing={commit} selectTextOnFocus keyboardType="decimal-pad" accessibilityLabel={`${label}，范围${min}至${max}${suffix}`} style={[styles.input, { color: theme.readerInk, borderColor: theme.readerLine }]} />
    <Pressable accessibilityRole="button" accessibilityLabel={`增大${label}`} disabled={value >= max} onPress={() => onChange(Math.min(max, Number((value + step).toFixed(2))))} style={[styles.button, { backgroundColor: theme.readerControl, opacity: value >= max ? 0.35 : 1 }]}><Text style={{ color: theme.readerInk, fontSize: 20 }}>＋</Text></Pressable>
    {suffix ? <Text style={{ color: theme.readerMuted, fontSize: 11 }}>{suffix}</Text> : null}
  </View></View>;
}
const styles = StyleSheet.create({ row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 12, paddingVertical: 10 }, label: { fontSize: 13, minWidth: 60 }, controls: { flex: 1, minWidth: 190, flexDirection: 'row', alignItems: 'center', gap: 8 }, button: { minWidth: 44, minHeight: 44, justifyContent: 'center', alignItems: 'center', borderRadius: 8 }, input: { flex: 1, minWidth: 50, minHeight: 44, borderWidth: 1, borderRadius: 8, textAlign: 'center', padding: 6, fontSize: 15 } });
