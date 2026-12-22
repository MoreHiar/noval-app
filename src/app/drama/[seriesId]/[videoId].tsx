import { router, useLocalSearchParams } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useVideoPlayer, VideoView } from 'expo-video';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, AppState, Modal, PanResponder, Platform, Pressable, StyleSheet, Text, View, type GestureResponderEvent } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { dramaColors as c, DramaEmpty, DramaIcon, DramaIconButton } from '../../../components/drama/DramaUI';
import { PlaybackFailure } from '../../../components/drama/PlaybackFailure';
import { isPlaybackRestricted } from '../../../dramas/deviceClient';
import { cachedEpisode, discardEpisode, prefetchEpisodes } from '../../../dramas/episodeCache';
import { EpisodeSheet } from '../../../components/drama/EpisodeSelector';
import type { DramaDetail } from '../../../dramas/hongguo';
import { getDrama, getDramaPlayback } from '../../../dramas/dramaService';
import { loadDramaLibrary, rememberEpisode, savePlaybackSpeed, toggleDramaFavorite, useDramaLibrary, watchEntry } from '../../../dramas/library';
import type { DramaPlayback } from '../../../dramas/playback';

function clock(seconds: number) {
  const whole = Number.isFinite(seconds) ? Math.max(0, Math.floor(seconds)) : 0;
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`;
}

function EpisodeVideo({ preview, detail, index, cacheCount, fromCache, startAt, sheetOpen, speed, saved, onStep, onPick, onSpeed, onBack, onRetry }: {
  preview: DramaPlayback; detail: DramaDetail; index: number; cacheCount: number; fromCache: boolean; startAt: number; sheetOpen: boolean; speed: number; saved: boolean;
  onStep: (direction: number) => boolean; onPick: (tab: 'episodes' | 'intro') => void; onSpeed: () => void; onBack: () => void; onRetry: () => void;
}) {
  const insets = useSafeAreaInsets();
  const videoRef = useRef<VideoView>(null);
  const player = useVideoPlayer(preview.url, instance => {
    instance.timeUpdateEventInterval = 0.5;
    instance.audioMixingMode = 'doNotMix';
    instance.keepScreenOnWhilePlaying = true;
    instance.playbackRate = speed;
    instance.play();
  });
  const [playing, setPlaying] = useState(true);
  const [position, setPosition] = useState(startAt);
  const [duration, setDuration] = useState(preview.duration);
  const [controls, setControls] = useState(false);
  const [buffering, setBuffering] = useState(true);
  const [ended, setEnded] = useState(false);
  const [error, setError] = useState('');
  const [progressWidth, setProgressWidth] = useState(0);
  const [stage, setStage] = useState({ width: 0, height: 0 });
  const [ratio, setRatio] = useState(16 / 9);
  const advanced = useRef(false);
  const scrubbing = useRef(false);
  const resumeAfterScrub = useRef(false);
  const resumeAfterSheet = useRef(false);
  const fullscreen = useRef(false);
  const step = useRef(onStep);
  useEffect(() => { step.current = onStep; }, [onStep]);
  const episode = detail.episodes[index];
  useEffect(() => {
    if (buffering || error || ended) return;
    let task: AbortController | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const stop = () => { clearTimeout(timer); task?.abort(); };
    const schedule = () => {
      stop();
      const controller = new AbortController();
      task = controller;
      timer = setTimeout(() => {
        void prefetchEpisodes(detail, index, cacheCount, controller.signal).catch(() => {
          // Storage or network failures must not interrupt foreground playback.
        });
      }, 1200);
    };
    if (AppState.currentState === 'active') schedule();
    const listener = AppState.addEventListener('change', state => state === 'active' ? schedule() : stop());
    return () => { listener.remove(); stop(); };
  }, [detail, index, cacheCount, buffering, error, ended]);
  const record = useCallback((at: number, total: number) => {
    void rememberEpisode({ drama: detail, episodeId: episode.id, number: episode.number, position: Math.max(0, at), duration: total, updatedAt: Date.now() });
  }, [detail, episode.id, episode.number]);

  useEffect(() => {
    let restored = false;
    let lastSaved = -10;
    const ready = () => {
      setBuffering(false); setDuration(player.duration || preview.duration);
      const size = player.videoTrack?.size;
      if (size?.width && size?.height) setRatio(size.width / size.height);
      if (!restored) {
        restored = true;
        if (startAt > 0 && startAt < (player.duration || preview.duration) - 2) player.seekBy(startAt - player.currentTime);
        record(player.currentTime, player.duration || preview.duration);
      }
    };
    const finish = () => {
      if (advanced.current) return;
      advanced.current = true; setPlaying(false);
      record(player.duration, player.duration);
      if (!step.current(1)) { setEnded(true); setControls(true); }
    };
    const fail = () => {
      if (fromCache) {
        discardEpisode(detail.id, episode.id);
        onRetry();
      } else setError('这段视频暂时无法播放，请重新加载。');
    };
    const status = player.addListener('statusChange', event => {
      setBuffering(event.status === 'loading');
      if (event.status === 'error') fail();
      if (event.status === 'readyToPlay') ready();
    });
    const time = player.addListener('timeUpdate', event => {
      if (!scrubbing.current) setPosition(event.currentTime);
      if (restored && Math.abs(event.currentTime - lastSaved) >= 10) { lastSaved = event.currentTime; record(event.currentTime, player.duration || preview.duration); }
    });
    const playback = player.addListener('playingChange', event => setPlaying(event.isPlaying));
    const end = player.addListener('playToEnd', finish);
    const background = AppState.addEventListener('change', state => {
      if (state !== 'active' && !fullscreen.current) { if (restored) record(player.currentTime, player.duration || preview.duration); player.pause(); }
    });
    if (player.status === 'readyToPlay') ready();
    if (player.status === 'error') fail();
    return () => {
      if (restored) record(player.currentTime, player.duration || preview.duration);
      status.remove(); time.remove(); playback.remove(); end.remove(); background.remove(); player.pause();
    };
  }, [player, record, startAt, preview.duration, fromCache, detail.id, episode.id, onRetry]);
  useEffect(() => {
    // VideoPlayer is a native handle; Expo exposes playback speed as a writable property.
    // eslint-disable-next-line react-hooks/immutability
    player.playbackRate = speed;
  }, [player, speed]);
  useEffect(() => {
    if (sheetOpen) { resumeAfterSheet.current = player.playing; player.pause(); }
    else if (resumeAfterSheet.current) { player.play(); resumeAfterSheet.current = false; }
  }, [sheetOpen, player]);
  useEffect(() => {
    if (!controls || !playing) return;
    const timer = setTimeout(() => setControls(false), 3000);
    return () => clearTimeout(timer);
  }, [controls, playing]);
  const toggle = () => {
    if (playing) { player.pause(); record(player.currentTime, player.duration); }
    else { if (ended) { advanced.current = false; setEnded(false); player.replay(); } player.play(); }
    setControls(true);
  };
  const gestures = useMemo(() => PanResponder.create({
    onMoveShouldSetPanResponder: (_event, gesture) => Math.abs(gesture.dy) > 30 && Math.abs(gesture.dy) > Math.abs(gesture.dx) * 1.5,
    onPanResponderRelease: (_event, gesture) => {
      if (Math.abs(gesture.dy) > 65 && onStep(gesture.dy < 0 ? 1 : -1)) player.pause();
    },
  }), [player, onStep]);
  const scrub = (event: GestureResponderEvent) => {
    const at = Math.max(0, Math.min(1, event.nativeEvent.locationX / Math.max(1, progressWidth))) * duration;
    setPosition(at); return at;
  };
  const percent = duration > 0 ? Math.max(0, Math.min(100, position / duration * 100)) : 0;
  const fullscreenBottom = Math.max(10, (stage.height - stage.width / ratio) / 2 - 38);

  return <View style={[styles.player, { paddingTop: insets.top, paddingBottom: Math.max(insets.bottom, 12) }]}>
    <View style={styles.top}><DramaIconButton name="back" label="返回短剧详情" onPress={onBack} /><Text style={styles.topTitle}>第 {episode.number} 集</Text><Pressable style={styles.speedButton} onPress={onSpeed} accessibilityRole="button" accessibilityLabel="播放倍速"><DramaIcon name="clock" size={16} /><Text style={styles.speedText}>{speed === 1 ? '倍速' : `${speed}×`}</Text></Pressable><DramaIconButton name="grid" label="打开选集" onPress={() => onPick('episodes')} /></View>
    <View style={styles.stage} onLayout={event => setStage(event.nativeEvent.layout)} {...gestures.panHandlers}>
      <VideoView ref={videoRef} player={player} style={StyleSheet.absoluteFill} contentFit="contain" nativeControls={false} surfaceType="textureView" fullscreenOptions={{ enable: true }} onFullscreenExit={() => { fullscreen.current = false; if (player.duration > 0 && player.currentTime >= player.duration - 0.5 && !advanced.current) { advanced.current = true; record(player.duration, player.duration); setPosition(player.duration); setPlaying(false); if (!step.current(1)) { setEnded(true); setControls(true); } } }} />
      <Pressable style={StyleSheet.absoluteFill} onPress={() => setControls(value => !value)} accessibilityRole="button" accessibilityLabel="显示播放控件" />
      {buffering && !error ? <ActivityIndicator size="large" color="#FFFFFF" /> : null}
      {(controls || !playing) && !buffering && !error ? <Pressable onPress={toggle} style={styles.centerPlay} accessibilityRole="button" accessibilityLabel={playing ? '暂停' : '播放'}><DramaIcon name={playing ? 'pause' : 'play'} size={33} filled={!playing} /></Pressable> : null}
      {error ? <View style={styles.playerError}><Text style={styles.errorText}>{error}</Text><Pressable onPress={onRetry} style={styles.retryButton}><Text style={styles.speedText}>重新加载</Text></Pressable></View> : null}
      <Pressable style={[styles.fullscreen, { bottom: fullscreenBottom }]} accessibilityRole="button" accessibilityLabel="全屏观看" onPress={() => { fullscreen.current = true; void videoRef.current?.enterFullscreen().catch(() => { fullscreen.current = false; setError('暂时无法进入全屏，请重试'); }); }}><DramaIcon name="fullscreen" size={13} /><Text style={styles.fullscreenText}>全屏观看</Text></Pressable>
    </View>
    <View style={styles.metadata}><View style={styles.copy}><Pressable style={styles.titleRow} onPress={() => onPick('intro')} accessibilityRole="button" accessibilityLabel="展开剧情简介"><Text numberOfLines={1} style={styles.title}>{detail.title}</Text><DramaIcon name="chevron" size={15} color="#D9D6D4" /></Pressable><View style={styles.tags}><Text style={styles.episodeTag}>第 {episode.number} 集</Text>{detail.category ? <Text numberOfLines={1} style={styles.category}>{detail.category}</Text> : <Text style={styles.category}>连续观看 · 上下滑动切集</Text>}</View><Pressable onPress={() => onPick('intro')} accessibilityRole="button" accessibilityLabel="查看简介"><Text numberOfLines={2} style={styles.summary}>{detail.summary || '点此查看剧集信息'}</Text></Pressable></View><Pressable onPress={() => void toggleDramaFavorite(detail)} style={styles.favorite} accessibilityRole="button" accessibilityLabel={saved ? '取消收藏' : '收藏这部剧'}><DramaIcon name="heart" size={26} color={saved ? c.accent : '#FFFFFF'} filled={saved} /><Text style={[styles.favoriteLabel, saved && styles.accent]}>{saved ? '已收藏' : '收藏'}</Text></Pressable></View>
    <View style={styles.timeline}><Text style={styles.time}>{clock(position)}</Text><View style={styles.seekTouch} onLayout={event => setProgressWidth(event.nativeEvent.layout.width)} onStartShouldSetResponder={() => true} onResponderGrant={event => { scrubbing.current = true; resumeAfterScrub.current = player.playing; player.pause(); scrub(event); }} onResponderMove={scrub} onResponderRelease={event => { const at = scrub(event); player.seekBy(at - player.currentTime); scrubbing.current = false; advanced.current = false; setEnded(false); record(at, duration); if (resumeAfterScrub.current) player.play(); }} onResponderTerminate={() => { scrubbing.current = false; if (resumeAfterScrub.current) player.play(); }} accessible accessibilityRole="adjustable" accessibilityLabel="播放进度" accessibilityValue={{ min: 0, max: Math.ceil(duration), now: Math.floor(position) }} accessibilityActions={[{ name: 'increment', label: '快进十秒' }, { name: 'decrement', label: '后退十秒' }]} onAccessibilityAction={event => { player.seekBy(Math.max(0, Math.min(duration, player.currentTime + (event.nativeEvent.actionName === 'increment' ? 10 : -10))) - player.currentTime); }}><View pointerEvents="none" style={styles.seekTrack}><View style={[styles.seekFill, { width: `${percent}%` }]} /></View><View pointerEvents="none" style={[styles.seekDot, { left: `${percent}%` }]} /></View><Text style={styles.time}>{clock(duration)}</Text></View>
    <View style={styles.footer}><Pressable style={styles.episodeButton} onPress={() => onPick('episodes')} accessibilityRole="button" accessibilityLabel="打开选集"><DramaIcon name="grid" size={16} color="#C6C2C0" /><Text style={styles.footerText}>选集 · 全 {detail.episodes.length} 集</Text><Text style={styles.autoLabel}>{ended ? '已看完' : '自动连播'}</Text><DramaIcon name="down" size={15} /></Pressable><Pressable style={styles.nextButton} onPress={() => { if (step.current(1)) player.pause(); }} accessibilityRole="button" accessibilityLabel="下一集" disabled={index === detail.episodes.length - 1}><DramaIcon name="next" size={20} /></Pressable></View>
  </View>;
}

type PlayerResult = { key: string; detail: DramaDetail | null; preview: DramaPlayback | null; startAt: number; error: string; restricted?: boolean; fromCache?: boolean };
export default function DramaPlayerScreen() {
  const insets = useSafeAreaInsets();
  const { seriesId, videoId } = useLocalSearchParams<{ seriesId: string; videoId: string }>();
  const library = useDramaLibrary();
  const [result, setResult] = useState<PlayerResult | null>(null);
  const [revision, setRevision] = useState(0);
  const [sheet, setSheet] = useState<'episodes' | 'intro' | 'speed' | null>(null);
  const key = `${seriesId}:${videoId}:${revision}`;
  const current = result?.key === key ? result : null;
  const detail = current?.detail;
  const index = detail?.episodes.findIndex(episode => episode.id === videoId) ?? -1;
  useEffect(() => {
    if (Platform.OS === 'web') return;
    const controller = new AbortController();
    const load = async () => {
      await loadDramaLibrary();
      const drama = await getDrama(seriesId, controller.signal);
      if (controller.signal.aborted) return;
      setResult({ key, detail: drama, preview: null, startAt: 0, error: '' });
      try {
        const episode = drama.episodes.find(item => item.id === videoId);
        const cached = !revision && episode && episode.playable !== false ? cachedEpisode(seriesId, videoId) : undefined;
        const video = cached ?? await getDramaPlayback(seriesId, videoId, controller.signal);
        if (controller.signal.aborted) return;
        const history = watchEntry(seriesId);
        const startAt = history?.episodeId === videoId && history.position < video.duration - 2 ? history.position : 0;
        setResult({ key, detail: drama, preview: video, fromCache: !!cached, startAt, error: '' });
      } catch (cause) {
        if (!controller.signal.aborted) setResult({ key, detail: drama, preview: null, startAt: 0, restricted: isPlaybackRestricted(cause), error: cause instanceof Error ? cause.message : '剧集加载失败' });
      }
    };
    void load().catch(cause => { if (!controller.signal.aborted) setResult({ key, detail: null, preview: null, startAt: 0, error: cause instanceof Error ? cause.message : '剧集加载失败' }); });
    return () => controller.abort();
  }, [seriesId, videoId, key, revision]);
  const pick = (id: string) => { setSheet(null); if (id !== videoId) router.replace({ pathname: '/drama/[seriesId]/[videoId]', params: { seriesId, videoId: id } }); };
  const step = (direction: number) => {
    if (!detail) return false;
    for (let nextIndex = index + direction; nextIndex >= 0 && nextIndex < detail.episodes.length; nextIndex += direction) {
      if (detail.episodes[nextIndex].playable !== false) { pick(detail.episodes[nextIndex].id); return true; }
    }
    return false;
  };
  const error = Platform.OS === 'web' ? '请在 Android 或 iOS 应用中播放短剧。' : current?.error;
  const retry = useCallback(() => setRevision(n => n + 1), []);
  return <View style={styles.screen}>
    <StatusBar style="light" />
    {current?.preview && detail && index >= 0 ? (
      <EpisodeVideo key={key} preview={current.preview} fromCache={!!current.fromCache} detail={detail} index={index} cacheCount={library.prefetchEpisodes}
        startAt={current.startAt} sheetOpen={!!sheet} speed={library.speed} saved={!!library.favorites[seriesId]}
        onStep={step} onPick={setSheet} onSpeed={() => setSheet('speed')} onBack={() => router.back()} onRetry={retry} />
    ) : (
      <View style={[styles.player, { paddingTop: insets.top, paddingBottom: Math.max(insets.bottom, 12) }]}>
        <View style={styles.top}>
          <DramaIconButton name="back" label="返回短剧详情" onPress={() => router.back()} />
          <Text style={styles.topTitle}>{index >= 0 ? `第 ${detail?.episodes[index].number} 集` : '短剧播放'}</Text>
        </View>
        {error ? current?.restricted && detail && index >= 0 ? (
          <PlaybackFailure key={key} seriesId={seriesId} number={detail.episodes[index].number} message={error} sheetOpen={!!sheet} retry={retry} />
        ) : (
          <DramaEmpty title="暂时无法播放" message={error} action="重新加载" onPress={retry} />
        ) : (
          <View style={styles.loading}><ActivityIndicator color={c.accent} /><Text style={styles.loadingTitle}>好故事，马上开始</Text><Text style={styles.loadingHint}>正在准备本集视频…</Text></View>
        )}
        <View style={styles.failureActions}>
          {detail ? <Pressable onPress={() => setSheet('episodes')} style={styles.retryButton}><Text style={styles.speedText}>选择其他集数</Text></Pressable> : null}
          {error ? <Pressable onPress={() => router.push('/drama/settings')} style={styles.retryButton}><Text style={styles.speedText}>播放设置</Text></Pressable> : null}
        </View>
      </View>
    )}
    {detail && (sheet === 'episodes' || sheet === 'intro') ? <EpisodeSheet key={`${videoId}:${sheet}`} detail={detail} currentId={videoId} initialTab={sheet} onClose={() => setSheet(null)} onSelect={pick} /> : null}
    {sheet === 'speed' ? <Modal visible transparent animationType="slide" statusBarTranslucent onRequestClose={() => setSheet(null)}><View style={styles.modalOverlay}><Pressable style={StyleSheet.absoluteFill} onPress={() => setSheet(null)} accessibilityRole="button" accessibilityLabel="关闭倍速设置" /><View style={[styles.speedSheet, { paddingBottom: Math.max(insets.bottom, 20) }]}><View style={styles.speedHeading}><Text style={styles.speedTitle}>播放速度</Text><DramaIconButton name="close" label="关闭倍速设置" onPress={() => setSheet(null)} /></View><View style={styles.speedOptions}>{[0.75, 1, 1.25, 1.5, 2].map(value => <Pressable key={value} style={[styles.speedOption, value === library.speed && styles.speedSelected]} onPress={() => { void savePlaybackSpeed(value); setSheet(null); }} accessibilityRole="button" accessibilityLabel={`${value}倍速`} accessibilityState={{ selected: value === library.speed }}><Text style={[styles.speedText, value === library.speed && styles.accent]}>{value === 1 ? '正常' : `${value}×`}</Text></Pressable>)}</View></View></View></Modal> : null}
  </View>;
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: c.background }, player: { flex: 1, backgroundColor: c.background }, top: { flexDirection: 'row', alignItems: 'center', minHeight: 50, paddingHorizontal: 9 }, topTitle: { color: c.text, fontSize: 14, flex: 1, marginLeft: 2 }, speedButton: { minHeight: 44, paddingHorizontal: 12, flexDirection: 'row', alignItems: 'center', gap: 6 }, speedText: { color: c.text, fontSize: 13 },
  stage: { flex: 1, alignItems: 'center', justifyContent: 'center', minHeight: 150 }, centerPlay: { width: 64, height: 64, borderRadius: 32, backgroundColor: 'rgba(0,0,0,0.4)', justifyContent: 'center', alignItems: 'center' }, fullscreen: { position: 'absolute', flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 10, minHeight: 30, borderRadius: 15, backgroundColor: 'rgba(50,50,53,0.8)' }, fullscreenText: { fontSize: 10, color: '#E0DDDB' }, playerError: { padding: 24, alignItems: 'center', gap: 12 }, errorText: { color: c.text, fontSize: 13, lineHeight: 21, textAlign: 'center' },
  metadata: { flexDirection: 'row', gap: 15, alignItems: 'center', paddingHorizontal: 20, paddingTop: 10 }, copy: { flex: 1 }, titleRow: { flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 30 }, title: { color: '#FFFFFF', fontWeight: '700', fontSize: 16, lineHeight: 23, flexShrink: 1 }, tags: { flexDirection: 'row', gap: 7, alignItems: 'center', marginTop: 5 }, episodeTag: { color: '#D7D4D2', fontSize: 10, paddingVertical: 3, paddingHorizontal: 6, backgroundColor: '#303034', borderRadius: 4 }, category: { color: '#A6A3A7', fontSize: 10, flex: 1 }, summary: { color: '#A6A3A7', fontSize: 11, lineHeight: 18, marginTop: 7 }, favorite: { alignItems: 'center', justifyContent: 'center', minWidth: 44, minHeight: 62, gap: 6 }, favoriteLabel: { color: '#C5C0BD', fontSize: 10 },
  timeline: { paddingHorizontal: 20, marginTop: 9, flexDirection: 'row', alignItems: 'center', gap: 9 }, time: { color: '#9C989D', fontSize: 10, fontVariant: ['tabular-nums'], minWidth: 28 }, seekTouch: { flex: 1, height: 28, justifyContent: 'center' }, seekTrack: { height: 2, borderRadius: 2, backgroundColor: '#4E4B50', overflow: 'hidden' }, seekFill: { height: 2, backgroundColor: '#E4E0DE' }, seekDot: { position: 'absolute', width: 5, height: 5, borderRadius: 3, backgroundColor: '#FFFFFF', marginLeft: -2.5 },
  footer: { flexDirection: 'row', gap: 8, paddingHorizontal: 16, marginTop: 3 }, episodeButton: { flex: 1, flexDirection: 'row', alignItems: 'center', minHeight: 43, paddingHorizontal: 12, gap: 8, backgroundColor: '#262528', borderRadius: 9 }, footerText: { color: '#E3DFDC', fontSize: 12 }, autoLabel: { color: '#929097', fontSize: 10, flex: 1, textAlign: 'right' }, nextButton: { width: 43, height: 43, alignItems: 'center', justifyContent: 'center', backgroundColor: '#262528', borderRadius: 9 },
  loading: { flex: 1, alignItems: 'center', justifyContent: 'center' }, loadingTitle: { color: '#D8D4D2', fontSize: 15, marginTop: 20 }, loadingHint: { color: '#79757E', fontSize: 12, marginTop: 8 }, failureActions: { padding: 20, flexDirection: 'row', justifyContent: 'center', gap: 12 }, retryButton: { minHeight: 44, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 22, borderRadius: 22, backgroundColor: c.raised },
  modalOverlay: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.5)' }, speedSheet: { backgroundColor: c.surface, borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 20 }, speedHeading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }, speedTitle: { color: c.text, fontSize: 17, fontWeight: '700' }, speedOptions: { flexDirection: 'row', gap: 8, marginTop: 16, marginBottom: 12 }, speedOption: { flex: 1, minHeight: 44, justifyContent: 'center', alignItems: 'center', borderRadius: 10, backgroundColor: c.raised }, speedSelected: { backgroundColor: c.softAccent, borderWidth: 1, borderColor: c.accent }, accent: { color: c.accent },
});
