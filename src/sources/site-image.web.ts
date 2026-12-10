import { publicSiteUrl } from './site-policy';
export function testSiteImage(uri: string, signal: AbortSignal): Promise<void> {
  publicSiteUrl(uri);
  signal.throwIfAborted();
  return new Promise((resolve, reject) => {
    const image = new Image();
    const done = (error?: Error) => { clearTimeout(timer); signal.removeEventListener('abort', cancel); image.onload = null; image.onerror = null; if (error) { image.src = ''; reject(error); } else resolve(); };
    const cancel = () => done(new DOMException('已取消图片测试。', 'AbortError'));
    const timer = setTimeout(() => done(new Error('漫画图片加载超时。')), 20000);
    signal.addEventListener('abort', cancel, { once: true });
    image.referrerPolicy = 'no-referrer';
    image.onload = () => done(image.naturalWidth > 0 && image.naturalHeight > 0 ? undefined : new Error('漫画图片无法显示。'));
    image.onerror = () => done(new Error('漫画图片加载失败。'));
    try {
      const target = new URL(uri);
      image.src = (target.hostname === 's3-sign.gimg.top' && target.searchParams.has('__noval_referrer') || /p[1-9]-zhuxiaobang-sign\.shimolife\.com$/.test(target.hostname))
        ? `/api/offline-asset?url=${encodeURIComponent(uri)}` : uri;
    } catch { image.src = uri; }
  });
}
