import { useEvent } from 'expo';
import { openURL } from 'expo-linking';
import { useFocusEffect } from 'expo-router';
import { useVideoPlayer, VideoView } from 'expo-video';
import { useCallback, useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { officialEpisode } from '../../dramas/hongguo';
import { dramaColors as c, DramaEmpty } from './DramaUI';

function PublicPreview({ url, sheetOpen }: { url: string; sheetOpen: boolean }) {
  const player = useVideoPlayer(url, instance => instance.play());
  const { status } = useEvent(player, 'statusChange', { status: player.status });
  useFocusEffect(useCallback(() => () => player.pause(), [player]));
  useEffect(() => {
    if (sheetOpen) player.pause();
  }, [player, sheetOpen]);
  if (status === 'error') return <DramaEmpty title="公开预览加载失败" message="可前往红果官网查看本集。" />;
  return <VideoView player={player} style={styles.video} contentFit="contain" nativeControls />;
}

export function PlaybackFailure({ seriesId, number, message, sheetOpen, retry }: {
  seriesId: string; number: number; message: string; sheetOpen: boolean; retry: () => void;
}) {
  const [official, setOfficial] = useState<{ url: string; preview?: string }>({ url: `https://hongguoduanju.com/player/${seriesId}` });
  const [previewing, setPreviewing] = useState(false);
  const [linkError, setLinkError] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    void officialEpisode(seriesId, number, controller.signal).then(value => {
      if (!controller.signal.aborted) setOfficial(value);
    }).catch(() => { /* Keep the official series link if the episode page is unavailable. */ });
    return () => controller.abort();
  }, [seriesId, number]);

  return <View style={styles.container}>
    {previewing && official.preview ? <>
      <Text style={styles.label}>第 {number} 集 · 公开预览</Text>
      <PublicPreview url={official.preview} sheetOpen={sheetOpen} />
      <Pressable style={styles.button} accessibilityRole="button" onPress={retry}><Text style={styles.label}>重试正片</Text></Pressable>
    </> : <DramaEmpty title="正片暂时无法播放" message={message} action="重新加载" onPress={retry} />}
    <View style={styles.actions}>
      {!previewing && official.preview ? <Pressable style={styles.button} accessibilityRole="button" onPress={() => setPreviewing(true)}><Text style={styles.label}>观看公开预览</Text></Pressable> : null}
      <Pressable style={[styles.button, styles.official]} accessibilityRole="link" onPress={() => { void openURL(official.url).catch(() => setLinkError(true)); }}>
        <Text style={styles.officialText}>前往红果官网</Text>
      </Pressable>
    </View>
    {linkError ? <Text style={styles.label} accessibilityRole="alert">无法打开浏览器，请在红果官方应用中观看。</Text> : null}
  </View>;
}

const styles = StyleSheet.create({
  container: { flex: 1, alignItems: 'center', paddingTop: 10 },
  video: { flex: 1, width: '100%', marginVertical: 8 },
  label: { color: c.text, fontSize: 13 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 10, marginTop: 12 },
  button: { backgroundColor: c.raised, borderRadius: 24, minHeight: 44, justifyContent: 'center', paddingHorizontal: 18 },
  official: { backgroundColor: c.accent },
  officialText: { fontWeight: '700', color: '#251912', fontSize: 14 },
});
