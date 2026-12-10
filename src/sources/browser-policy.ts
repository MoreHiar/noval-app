export const DESKTOP_SITE_USER_AGENT = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
export type BrowserSource = 'linovelib' | 'biquting' | 'bg94' | 'washai' | 'manhuahao';
export type BrowserPageRequest = { source: BrowserSource; name: string; url: string; selector: string; purpose: string };
export type BrowserPage = { url: string; html: string };

const hosts: Record<BrowserSource, string[]> = {
  linovelib: ['w.linovelib.com', 'www.linovelib.com', 'tw.linovelib.com', 'www.bilinovel.com', 'www.bilinovel.net'],
  biquting: ['m.biquting.org', 'www.biquting.org'],
  bg94: ['m.bg94.cc', 'www.bg94.cc'],
  washai: ['book.washai.net'],
  manhuahao: ['www.manhuahao.com', 'manhuahao.com', 'm.manhuahao.com'],
};
export function browserSource(url: string): BrowserSource | undefined {
  try { const host = new URL(url).hostname; return (Object.keys(hosts) as BrowserSource[]).find(key => hosts[key].includes(host)); }
  catch { return undefined; }
}
export function allowedBrowserUrl(source: BrowserSource, input: string): boolean {
  try { const url = new URL(input); return url.protocol === 'https:' && !url.username && !url.password && !url.port && hosts[source].includes(url.hostname); }
  catch { return false; }
}
export function browserPageMatches(request: BrowserPageRequest, input: string): boolean {
  try {
    const expected = new URL(request.url);
    const actual = new URL(input);
    return expected.origin === actual.origin && expected.pathname === actual.pathname &&
      [...expected.searchParams].every(([key, value]) => actual.searchParams.get(key) === value);
  } catch { return false; }
}
export const browserPageReady = (title: string, found: boolean, text: string) =>
  !/验证码|搜索验证|人机验证|Just a moment|Attention Required|Access denied/i.test(title) &&
  (found || /没有找到|未找到相关|没有相关|搜索结果为空|暂无搜索结果/.test(text));

export type BrowserSnapshot = BrowserPage & { title: string; found: boolean; text: string; manual?: boolean; challenge?: boolean };

export function browserPagePresentation(page: BrowserSnapshot, elapsedMs: number): 'ready' | 'background' | 'interactive' {
  if (!page.manual && browserPageReady(page.title, page.found, page.text)) return 'ready';
  // Allow the site's ordinary JavaScript checks to finish before asking for input.
  if ((page.manual && elapsedMs >= 6000) || (page.challenge && elapsedMs >= 25000)) return 'interactive';
  return 'background';
}

// Fixed app-owned DOM extraction, never evaluates source-supplied JavaScript.
export function snapshotScript(selector: string, source?: BrowserSource) {
  return `(() => {
    let found = !!document.querySelector(${JSON.stringify(selector)});
    const text = document.body?.innerText.slice(0,3000)||'';
    const visible = node => !!node && node.getClientRects().length > 0 && getComputedStyle(node).visibility !== 'hidden' && getComputedStyle(node).display !== 'none';
    const input = Array.from(document.querySelectorAll('input[name*="captcha" i],input[id*="captcha" i],input[name*="verify" i],input[autocomplete="one-time-code"]')).some(visible);
    const frame = Array.from(document.querySelectorAll('iframe[src*="challenges.cloudflare.com"],iframe[src*="recaptcha"],iframe[src*="hcaptcha"],.cf-turnstile')).some(visible);
    const manual = input || (frame && /verify you are human|confirm you are human|验证您是真人|确认您是真人|请完成.*验证|请.*点击|我不是机器人/i.test(text));
    const challenge = manual || /Just a moment|Attention Required|验证码|搜索验证|人机验证/i.test(document.title);
    let html = document.documentElement.outerHTML;
    if (${JSON.stringify(source === 'manhuahao')}) {
      const data = window.params;
      const urls = [];
      if (data && !Array.isArray(data) && typeof data === 'object' && data.comic_status !== 'down' && Array.isArray(data.chapter_images)) {
        const base = typeof data.images_domain === 'string' && data.images_domain || (Array.isArray(data.images_hosts) && typeof data.images_hosts[0] === 'string' && data.images_hosts[0]) || (typeof data.cdnurl === 'string' && data.cdnurl) || '';
        const resolveImage = (entry, local) => {
          if (typeof entry !== 'string' || !entry || entry.length > 8192) return '';
          let path = entry;
          if (!/^(?:[a-z][a-z0-9+.-]*:|\\/\\/)/i.test(path) && base) {
            if (!local && data.images_base64) path = btoa(Array.from(new TextEncoder().encode(path), byte => String.fromCharCode(byte)).join(''));
            path = base.replace(/\\/+$/, '') + '/' + path.replace(/^\\/+/, '');
          }
          try {
            const url = new URL(path, location.href);
            return ['https:','http:'].includes(url.protocol) && !url.username && !url.password ? url.href : '';
          } catch { return ''; }
        };
        for (const [index, primary] of data.chapter_images.slice(0,300).entries()) {
          const local = Array.isArray(data.chapter_local_images) ? data.chapter_local_images[index] : '';
          const original = resolveImage(primary, false);
          const fallback = resolveImage(local, true);
          if (original || fallback) urls.push({original:original || fallback, fallback:original && fallback !== original ? fallback : ''});
        }
      }
      found = urls.length > 0;
      const escape = value => value.replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
      html += '<div id="noval-site-images">' + urls.map(image => '<img data-original="' + escape(image.original) + '" data-fallback-src="' + escape(image.fallback) + '">').join('') + '</div>';
    }
    return {url:location.href,title:document.title,found,text,manual,challenge,html};
  })()`;
}
