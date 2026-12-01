import { Asset } from 'expo-asset';
import { File } from 'expo-file-system';
import * as SecureStore from 'expo-secure-store';
import { useEffect, useRef, useSyncExternalStore } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import WebView, { WebViewProps } from 'react-native-webview';
import CryptoJS from 'crypto-js';
import { runtimeHtml } from '../dramas/runtimeHtml';
import { readDramaIdentity } from '../dramas/deviceIdentity';
import { connectDramaRuntime, disconnectDramaRuntime, dramaRuntimeRequested, finishDramaCall, subscribeDramaRuntime } from '../dramas/runtimeSession';

const PROFILE = 'noval.drama.profile.v1';
const allowedHosts = new Set(['api5-normal-sinfonlinea.fqnovel.com', 'api5-normal-sinfonlineb.fqnovel.com', 'log5-applog-lq.fqnovel.com']);
type Message = { type: string; id: number; value?: unknown; error?: string; code?: string; json?: string; request?: { url: string; method: string; headers: Record<string, string>; body: string } };

export function DramaRuntime() {
  const requested = useSyncExternalStore(subscribeDramaRuntime, dramaRuntimeRequested, () => 0);
  return requested && Platform.OS !== 'web' ? <Runtime key={requested} /> : null;
}

function Runtime() {
  const ref = useRef<WebView<WebViewProps>>(null);
  const alive = useRef(true);
  const controllers = useRef(new Set<AbortController>());
  const send = (message: string) => { if (alive.current) ref.current?.injectJavaScript(`window.novalReceive(${message});true;`); };
  useEffect(() => {
    alive.current = true;
    const active = controllers.current;
    return () => { alive.current = false; for (const controller of active) controller.abort(); disconnectDramaRuntime(); };
  }, []);
  const receive = async (message: Message) => {
    if (message.type === 'boot') {
      // Metro requires a static require for bundled binary assets.
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const asset = await Asset.fromModule(require('../../assets/hongguo/openhongguo.wasm')).downloadAsync();
      if (!asset.localUri) throw new Error('播放组件文件加载失败');
      const base64 = await new File(asset.localUri).base64();
      if (alive.current) ref.current?.injectJavaScript(`window.novalBoot(${JSON.stringify(base64)});true;`);
      return;
    }
    if (message.type === 'ready') { connectDramaRuntime(send); return; }
    if (message.type === 'fatal') { disconnectDramaRuntime(message.error); return; }
    if (message.type === 'result') {
      const error = message.error && (['ANONYMOUS_LIMITED', 'DEVICE_REJECTED', 'SIGNATURE_REJECTED'].includes(message.code ?? '')
        ? '红果暂未返回本集播放地址，请稍后重试或检查设备设置' : message.code === 'AUTHENTICATION_REQUIRED' || message.code === 'CHALLENGE_REQUIRED'
          ? '本集需要在红果官方应用中完成验证' : message.error);
      finishDramaCall(message.id, message.value, error || undefined); return;
    }
    let value: unknown;
    try {
      if (message.type === 'identity') value = await readDramaIdentity();
      else if (message.type === 'profileLoad') value = await SecureStore.getItemAsync(PROFILE);
      else if (message.type === 'profileSave' && typeof message.json === 'string' && message.json.length < 12000) { await SecureStore.setItemAsync(PROFILE, message.json); value = null; }
      else if (message.type === 'profileReset') { await SecureStore.deleteItemAsync(PROFILE); value = null; }
      else if (message.type === 'http' && message.request) {
        const req = message.request;
        const url = new URL(req.url);
        if (url.protocol !== 'https:' || !allowedHosts.has(url.hostname) || url.username || url.password) throw new Error('短剧接口地址无效');
        const controller = new AbortController(); controllers.current.add(controller);
        const timeout = setTimeout(() => controller.abort(), 25000);
        try {
          const headers = { ...req.headers, 'Accept-Encoding': 'identity' };
          const body = req.body ? CryptoJS.enc.Base64.parse(req.body) : null;
          const bytes = body ? new Uint8Array(body.sigBytes) : undefined;
          if (body && bytes) for (let i = 0; i < bytes.length; i++) bytes[i] = (body.words[i >>> 2] >>> (24 - (i % 4) * 8)) & 255;
          const response = await fetch(req.url, { method: req.method, headers, body: bytes, signal: controller.signal, redirect: 'error' });
          const buffer = await response.arrayBuffer();
          if (buffer.byteLength > 8 * 1024 * 1024) throw new Error('短剧响应过大');
          const resultHeaders: Record<string, string> = {};
          response.headers.forEach((v, k) => { if (!['content-encoding', 'content-length', 'set-cookie'].includes(k.toLowerCase())) resultHeaders[k] = v; });
          const cookies: Record<string, string> = {};
          for (const match of (response.headers.get('set-cookie') ?? '').matchAll(/(?:^|,\s*)(ttreq|store-region|store-region-src)=([^;,]*)/g)) cookies[match[1]] = match[2];
          value = { status: response.status, headers: resultHeaders, cookies, body: CryptoJS.lib.WordArray.create(new Uint8Array(buffer)).toString(CryptoJS.enc.Base64) };
        } finally { clearTimeout(timeout); controllers.current.delete(controller); }
      } else throw new Error('未知短剧请求');
      send(JSON.stringify({ type: 'reply', id: message.id, value }));
    } catch { send(JSON.stringify({ type: 'reply', id: message.id, error: '短剧网络请求失败，请检查网络后重试' })); }
  };
  return <View pointerEvents="none" style={styles.hidden} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
    <WebView<WebViewProps> ref={ref} source={{ html: runtimeHtml, baseUrl: 'https://localhost' }} originWhitelist={['https://localhost']} javaScriptEnabled
      onShouldStartLoadWithRequest={event => event.url === 'about:blank' || event.url.startsWith('https://localhost')}
      onMessage={event => { try { void receive(JSON.parse(event.nativeEvent.data)).catch(() => disconnectDramaRuntime('播放组件加载失败，请重新进入短剧')); } catch { /* Ignore invalid messages. */ } }}
      onContentProcessDidTerminate={() => { disconnectDramaRuntime(); ref.current?.reload(); }} onRenderProcessGone={() => { disconnectDramaRuntime(); ref.current?.reload(); }}
      onError={() => disconnectDramaRuntime('播放组件加载失败，请重新进入短剧')} />
  </View>;
}
const styles = StyleSheet.create({ hidden: { position: 'absolute', width: 1, height: 1, opacity: 0, overflow: 'hidden', bottom: 0 } });
