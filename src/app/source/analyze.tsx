import { router } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, View } from 'react-native';
import { Page } from '../../components/Page';
import { SourceButton, SourceMessage, useSourceStyles } from '../../components/SourceControls';
import { useThemedStyles, type AppTheme } from '../../components/theme';
import { ruleSourceId, definitionId } from '../../sources/legado';
import { analyzeSiteSource, verifiedSourceJson, type AnalysisCheck, type TestedSiteSource } from '../../sources/site-analysis';
import type { SiteMedia } from '../../sources/site-inference';
import { useAppTheme } from '../../state/appearance';
import { useLibrary } from '../../state/library';

const mediaOptions: { value: SiteMedia; label: string }[] = [{ value: 'auto', label: '自动识别' }, { value: 'manga', label: '漫画' }, { value: 'novel', label: '小说' }];
export default function SourceAnalysisScreen() {
  const styles = useThemedStyles(createStyles);
  const s = useSourceStyles();
  const { theme } = useAppTheme();
  const { ready, storageError, sourceDefinitions, importAnalyzedSource } = useLibrary();
  const [url, setUrl] = useState('');
  const [media, setMedia] = useState<SiteMedia>('auto');
  const [checks, setChecks] = useState<AnalysisCheck[]>([]);
  const [result, setResult] = useState<TestedSiteSource | null>(null);
  const [running, setRunning] = useState(false);
  const [saving, setSaving] = useState(false);
  const [replace, setReplace] = useState(false);
  const [showRules, setShowRules] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const request = useRef<AbortController | null>(null);
  const mounted = useRef(false);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; request.current?.abort(); request.current = null; }; }, []);
  const locked = running || saving;
  const reset = () => { setResult(null); setChecks([]); setError(''); setMessage(''); setReplace(false); setShowRules(false); };
  const duplicate = result ? sourceDefinitions.some(entry => definitionId(entry) === ruleSourceId(result.document)) : false;
  async function analyze() {
    if (request.current) return;
    reset(); setRunning(true);
    const controller = new AbortController(); request.current = controller;
    try {
      const value = await analyzeSiteSource(url, media, { signal: controller.signal, onProgress: value => { if (request.current === controller) setChecks(value); } });
      if (request.current === controller && !controller.signal.aborted) setResult(value);
    } catch (cause) {
      if (request.current === controller) setError(controller.signal.aborted ? '已取消解析与测试，尚未导入任何书源。' : cause instanceof Error ? cause.message : '解析失败，请检查首页地址后重试。');
    } finally { if (request.current === controller) { request.current = null; setRunning(false); } }
  }
  async function importNow() {
    if (!result || locked) return;
    setSaving(true); setError('');
    try {
      verifiedSourceJson(result, url, media);
      const summary = await importAnalyzedSource(result, replace);
      if (!mounted.current) return;
      setMessage(summary.added ? '测试通过的书源已导入并启用。' : summary.updated ? '测试通过的规则已更新。' : '该书源已存在，已保留原有规则。');
      setResult(null);
    } catch (cause) { if (mounted.current) setError(cause instanceof Error ? cause.message : '导入失败，请重试。'); }
    finally { if (mounted.current) setSaving(false); }
  }
  const passed = checks.filter(check => check.state === 'passed').length;
  return <KeyboardAvoidingView style={styles.fill} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
    <Page title="从首页，发现书源" eyebrow="输入网址 · 自动解析 · 实测导入">
      <Text style={styles.intro}>填写浏览器中的小说或漫画网站首页。系统会识别规则并自动测试，通过后即可导入。</Text>
      <Text style={s.label}>网站首页地址</Text>
      <TextInput style={s.input} placeholderTextColor={theme.muted} placeholder="https://www.manhuahao.com/" value={url} editable={!locked} onChangeText={value => { reset(); setUrl(value); }} accessibilityLabel="网站首页地址" autoCorrect={false} autoCapitalize="none" keyboardType="url" returnKeyType="go" onSubmitEditing={() => { if (!locked && ready && url.trim()) void analyze(); }} />
      <View style={styles.urlHint}><Text style={styles.hint}>使用网站首页，搜索页或章节链接无法解析。</Text><Pressable disabled={locked} onPress={() => { reset(); setUrl('https://www.manhuahao.com/'); }} accessibilityRole="button" accessibilityLabel="填入漫画号首页" style={styles.example}><Text style={styles.exampleText}>试试漫画号 ↗</Text></Pressable></View>
      <View style={styles.types} accessibilityRole="radiogroup" accessibilityLabel="书源类型">{mediaOptions.map(option => <Pressable key={option.value} accessibilityRole="radio" accessibilityState={{ checked: media === option.value, disabled: locked }} disabled={locked} onPress={() => { reset(); setMedia(option.value); }} style={[styles.type, media === option.value && styles.activeType]}><Text style={[styles.typeText, media === option.value && styles.activeText]}>{option.label}</Text></Pressable>)}</View>
      <SourceButton onPress={() => { void analyze(); }} disabled={locked || !ready || !url.trim()}>{running ? '正在解析与测试…' : checks.length ? '重新解析并测试' : '开始解析并自动测试'}</SourceButton>
      {running ? <SourceButton secondary onPress={() => request.current?.abort()} style={styles.cancel}>取消解析</SourceButton> : null}
      {checks.length ? <View style={styles.tests}>
        <View style={styles.testsHeading}><Text style={styles.testsTitle}>自动测试</Text><Text style={styles.hint}>{passed} / {checks.length} 项通过</Text></View>
        {checks.map((check, index) => <View key={check.id} style={styles.checkRow}>
          <View style={[styles.badge, check.state === 'passed' && styles.passedBadge, check.state === 'failed' && styles.failedBadge]}>{check.state === 'running' ? <ActivityIndicator size="small" color={theme.success} /> : <Text style={[styles.badgeText, check.state === 'passed' && styles.activeText, check.state === 'failed' && styles.errorText]}>{check.state === 'passed' ? '✓' : check.state === 'failed' ? '!' : index + 1}</Text>}</View>
          <View style={styles.checkCopy}><Text style={[styles.checkLabel, check.state === 'pending' && styles.pending]}>{check.label}</Text>{check.detail ? <Text style={[styles.checkDetail, check.state === 'failed' && styles.errorText]}>{check.detail}</Text> : null}</View>
        </View>)}
      </View> : null}
      {storageError ? <SourceMessage error>{storageError}</SourceMessage> : null}
      {error ? <SourceMessage error>{error}</SourceMessage> : null}
      {message ? <><SourceMessage>{message}</SourceMessage><SourceButton onPress={() => router.dismissTo('/source')}>返回书源管理</SourceButton></> : null}
      {result ? <View style={styles.preview}>
        <View style={styles.previewHeading}><Text style={styles.previewTitle}>{result.document.bookSourceName}</Text><Text style={styles.mediaBadge}>{result.document.bookSourceType === 2 ? '漫画' : '小说'}</Text></View>
        <Text selectable style={styles.previewUrl}>{result.document.bookSourceUrl}</Text>
        <Text style={styles.sample}>已实测「{result.sample.title}」 · {result.chapterCount} 个章节</Text>
        <Text style={styles.hint}>所有测试通过，可导入并启用该书源。</Text>
        {duplicate ? <View style={s.switchRow}><View style={s.switchCopy}><Text style={s.switchLabel}>更新已有书源</Text><Text style={s.switchHint}>该网站已在书源列表中。关闭时保留原规则，开启后使用本次测试通过的规则。</Text></View><Switch disabled={locked} value={replace} onValueChange={setReplace} accessibilityLabel="更新已有书源" trackColor={{ true: theme.success }} /></View> : null}
        <Pressable onPress={() => setShowRules(value => !value)} style={styles.rulesToggle} accessibilityRole="button" accessibilityState={{ expanded: showRules }}><Text style={styles.exampleText}>{showRules ? '收起书源规则' : '查看生成的书源规则'} {showRules ? '⌃' : '⌄'}</Text></Pressable>
        {showRules ? <ScrollView style={styles.rules}><Text selectable style={styles.code}>{JSON.stringify(result.document, null, 2)}</Text></ScrollView> : null}
        <SourceButton onPress={() => { void importNow(); }} disabled={locked || !ready}>{saving ? '正在导入…' : duplicate && replace ? '导入并更新书源' : '导入测试通过的书源'}</SourceButton>
      </View> : !message ? <Text style={styles.bottomHint}>只有所有测试通过才会开放导入。需要特殊接口、登录或尚未支持的脚本时，会显示失败原因。</Text> : null}
    </Page>
  </KeyboardAvoidingView>;
}
const createStyles = (theme: AppTheme) => StyleSheet.create({
  fill: { flex: 1 }, intro: { fontSize: 13, color: theme.muted, lineHeight: 22, marginBottom: 24 }, urlHint: { marginTop: -13, marginBottom: 14 }, hint: { fontSize: 11, lineHeight: 18, color: theme.muted }, example: { alignSelf: 'flex-start', minHeight: 40, justifyContent: 'center' }, exampleText: { color: theme.success, fontSize: 12, fontWeight: '500' }, types: { flexDirection: 'row', backgroundColor: theme.secondary, padding: 4, borderRadius: 12, marginBottom: 18 }, type: { flex: 1, minHeight: 42, alignItems: 'center', justifyContent: 'center', borderRadius: 9 }, activeType: { backgroundColor: theme.paper }, typeText: { color: theme.muted, fontSize: 12 }, activeText: { color: theme.success, fontWeight: '700' }, cancel: { marginTop: 10 }, tests: { padding: 17, borderRadius: 18, backgroundColor: theme.paper, borderWidth: StyleSheet.hairlineWidth, borderColor: theme.line, marginVertical: 22 }, testsHeading: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 9 }, testsTitle: { color: theme.ink, fontSize: 15, fontWeight: '600' }, checkRow: { flexDirection: 'row', gap: 11, paddingVertical: 10, alignItems: 'flex-start' }, badge: { width: 27, height: 27, borderRadius: 14, backgroundColor: theme.background, justifyContent: 'center', alignItems: 'center' }, passedBadge: { backgroundColor: theme.successSoft }, failedBadge: { backgroundColor: theme.dangerSoft }, badgeText: { color: theme.muted, fontSize: 11 }, checkCopy: { flex: 1, gap: 4, paddingTop: 4 }, checkLabel: { color: theme.ink, fontSize: 12, fontWeight: '500' }, checkDetail: { color: theme.muted, fontSize: 11, lineHeight: 18 }, pending: { color: theme.muted }, errorText: { color: theme.danger }, preview: { padding: 18, backgroundColor: theme.paper, borderRadius: 18, borderWidth: StyleSheet.hairlineWidth, borderColor: theme.line, marginBottom: 20 }, previewHeading: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 9 }, previewTitle: { color: theme.ink, fontSize: 18, fontWeight: '700', flex: 1 }, mediaBadge: { color: theme.success, backgroundColor: theme.successSoft, fontSize: 10, paddingHorizontal: 9, paddingVertical: 5, borderRadius: 8 }, previewUrl: { color: theme.muted, fontSize: 11, marginBottom: 16 }, sample: { color: theme.ink, fontSize: 12, lineHeight: 21, marginBottom: 7 }, rulesToggle: { minHeight: 44, justifyContent: 'center', marginTop: 7 }, rules: { maxHeight: 260, backgroundColor: theme.background, borderRadius: 10, padding: 12, marginBottom: 14 }, code: { color: theme.muted, fontSize: 10, lineHeight: 17 }, bottomHint: { color: theme.muted, fontSize: 11, lineHeight: 19, marginTop: 18 },
});
