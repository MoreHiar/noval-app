import { assertSiteTarget, normalizeSiteHomepage } from '../sources/site-policy';
import { relayScopedSource } from './source-fetch';

export async function handleSourceSite(request: Request): Promise<Response> {
  const json = (data: unknown, status = 200) => Response.json(data, { status, headers: { 'Cache-Control': 'no-store' } });
  const origin = request.headers.get('origin');
  if ((origin && origin !== new URL(request.url).origin) || request.headers.get('sec-fetch-site') === 'cross-site') return json({ error: '仅允许应用同源请求。' }, 403);
  if (!request.headers.get('content-type')?.startsWith('application/json')) return json({ error: '请求必须使用 JSON。' }, 415);
  const controller = new AbortController();
  const cancel = () => controller.abort();
  request.signal.addEventListener('abort', cancel, { once: true });
  if (request.signal.aborted) cancel();
  const timer = setTimeout(cancel, 22000);
  try {
    const text = await request.text();
    if (text.length > 16384) return json({ error: '网站请求参数过大。' }, 413);
    const input = JSON.parse(text);
    if (!input || typeof input.siteOrigin !== 'string' || typeof input.url !== 'string' || !['GET', 'POST'].includes(input.method)) return json({ error: '网站请求参数无效。' }, 400);
    let homepage: string;
    try { homepage = normalizeSiteHomepage(input.siteOrigin); assertSiteTarget(homepage, input.url); }
    catch (error) { return json({ error: error instanceof Error ? error.message : '网站地址无效。' }, 403); }
    if (input.method === 'POST' && (!/\/(?:search|sousuo|so|s)(?:[/.]|$)/i.test(new URL(input.url).pathname) || typeof input.body !== 'string' || input.body.length > 4096)) return json({ error: '网站解析仅支持读取页面与提交站内搜索。' }, 400);
    const result = await relayScopedSource(homepage, { url: input.url, method: input.method, headers: { Referer: homepage, 'Cache-Control': 'no-cache', Pragma: 'no-cache', ...(input.method === 'POST' ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {}) }, ...(input.method === 'POST' ? { body: input.body } : {}) }, controller.signal);
    if (result.status < 400 && !/^(?:text\/html|application\/(?:xhtml\+xml|json))/i.test(result.contentType)) return json({ error: '此地址没有返回可解析的网页。' }, 415);
    return json(result);
  } catch (error) {
    return json({ error: controller.signal.aborted ? '网站连接超时或已取消，请重试。' : error instanceof Error ? error.message : '网站加载失败。' }, 502);
  } finally { clearTimeout(timer); request.signal.removeEventListener('abort', cancel); }
}
