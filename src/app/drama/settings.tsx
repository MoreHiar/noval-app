import { useEffect, useState } from 'react';
import { ActivityIndicator, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { router } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { dramaColors as c, DramaIconButton } from '../../components/drama/DramaUI';
import { readDramaIdentity, saveDramaIdentity } from '../../dramas/deviceIdentity';
import { savePrefetchEpisodes, useDramaLibrary } from '../../dramas/library';

export default function DramaSettingsScreen() {
  const insets = useSafeAreaInsets();
  const { prefetchEpisodes } = useDramaLibrary();
  const [deviceId, setDeviceId] = useState('');
  const [userId, setUserId] = useState('');
  const [loading, setLoading] = useState(Platform.OS !== 'web');
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    if (Platform.OS === 'web') return;
    let mounted = true;
    readDramaIdentity().then(value => {
      if (mounted) { setDeviceId(value.deviceId); setUserId(value.userId); }
    }).catch(() => { if (mounted) setError('本机设备信息读取失败'); })
      .finally(() => { if (mounted) setLoading(false); });
    return () => { mounted = false; };
  }, []);

  const save = async (clear = false) => {
    setSaving(true);
    setError('');
    setMessage('');
    try {
      const value = await saveDramaIdentity(clear ? { deviceId: '', userId: '' } : { deviceId, userId });
      setDeviceId(value.deviceId);
      setUserId(value.userId);
      setMessage(clear ? '已删除本机设备信息' : '已保存在本机');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '保存失败');
    } finally { setSaving(false); }
  };

  return <View style={[styles.page, { paddingTop: insets.top }]}><StatusBar style="light" /><View style={styles.header}><DramaIconButton name="back" label="返回短剧" onPress={() => router.back()} /><Text style={styles.headerTitle}>播放设置</Text><View style={{ width: 44 }} /></View><ScrollView contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 40 }]} keyboardShouldPersistTaps="handled">
    <Text style={styles.title}>提前缓存</Text>
    <View style={styles.options}>
      {[0, 1, 2, 3].map(count => (
        <Pressable key={count} accessibilityRole="button" accessibilityState={{ selected: count === prefetchEpisodes }}
          style={[styles.option, count === prefetchEpisodes && styles.selected]} onPress={() => void savePrefetchEpisodes(count)}>
          <Text style={[styles.optionText, count === prefetchEpisodes && styles.selectedText]}>{count ? `${count} 集` : '关闭'}</Text>
        </Pressable>
      ))}
    </View>
    <Text style={styles.explanation}>播放后依次缓存后续可直接下载的剧集，默认 3 集。使用移动网络时也会消耗流量，切到后台会停止下载。</Text>
    <Text style={styles.title}>设备信息</Text>
    <Text style={styles.explanation}>取不到播放地址时，可填写红果中的设备与用户编号。信息保存在本机，仅用于向红果请求播放地址。</Text>
    {Platform.OS === 'web' ? <Text style={styles.error}>请在 Android 或 iOS 应用中填写。</Text> : loading ? <ActivityIndicator style={styles.loader} /> : <>
      <View style={styles.field}>
        <Text style={styles.label}>did · 设备编号</Text>
        <TextInput style={styles.input} value={deviceId} onChangeText={value => { setDeviceId(value); setMessage(''); }} keyboardType="number-pad" maxLength={30} autoCorrect={false} autoCapitalize="none" placeholder="设备编号" placeholderTextColor={styles.placeholder.color} accessibilityLabel="deviceId" />
      </View>
      <View style={styles.field}>
        <Text style={styles.label}>uid · 用户编号</Text>
        <TextInput style={styles.input} value={userId} onChangeText={value => { setUserId(value); setMessage(''); }} keyboardType="number-pad" maxLength={30} autoCorrect={false} autoCapitalize="none" placeholder="用户编号" placeholderTextColor={styles.placeholder.color} accessibilityLabel="userId" />
      </View>
      <Pressable style={[styles.save, saving && styles.disabled]} onPress={() => void save()} disabled={saving} accessibilityRole="button"><Text style={styles.saveText}>保存到本机</Text></Pressable>
      {(deviceId || userId) ? <Pressable style={styles.clear} onPress={() => void save(true)} disabled={saving} accessibilityRole="button"><Text style={styles.clearText}>删除本机信息</Text></Pressable> : null}
      {message ? <Text accessibilityRole="alert" style={styles.success}>{message}</Text> : null}
      {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
      <Text style={styles.note}>修改后重新打开剧集即可生效。留空时使用本机生成的设备信息；片源是否可播以平台返回结果为准。</Text>
    </>}
  </ScrollView></View>;
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: c.background },
  header: { flexDirection: 'row', alignItems: 'center', height: 56, paddingHorizontal: 8 },
  headerTitle: { flex: 1, textAlign: 'center', color: c.text, fontSize: 16 },
  content: { padding: 20, paddingBottom: 50, maxWidth: 600, width: '100%', alignSelf: 'center' },
  title: { color: c.text, fontSize: 22, fontWeight: '700' },
  explanation: { color: c.muted, fontSize: 13, lineHeight: 21, marginTop: 10, marginBottom: 28 },
  options: { flexDirection: 'row', gap: 8, marginTop: 16 },
  option: { flex: 1, minHeight: 44, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: c.surface },
  selected: { backgroundColor: c.accent },
  optionText: { fontSize: 14, color: c.text },
  selectedText: { color: '#251912', fontWeight: '700' },
  field: { marginBottom: 20 },
  label: { color: c.text, fontSize: 13, fontWeight: '700', marginBottom: 9 },
  input: { minHeight: 52, borderWidth: 1, borderColor: c.line, borderRadius: 12, backgroundColor: c.surface, color: c.text, fontSize: 15, paddingHorizontal: 14 },
  placeholder: { color: c.muted },
  save: { height: 50, borderRadius: 25, backgroundColor: c.accent, alignItems: 'center', justifyContent: 'center', marginTop: 5 },
  saveText: { color: '#251912', fontSize: 14, fontWeight: '700' },
  clear: { minHeight: 48, alignItems: 'center', justifyContent: 'center', marginTop: 8 },
  clearText: { color: '#E8AD9D', fontSize: 13, fontWeight: '600' },
  disabled: { opacity: 0.5 },
  loader: { marginVertical: 40 },
  note: { color: c.muted, fontSize: 12, lineHeight: 20, marginTop: 28 },
  success: { color: c.accent, fontSize: 12, marginTop: 12 },
  error: { color: '#FFABA0', fontSize: 12, marginTop: 12 },
});
