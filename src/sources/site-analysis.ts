import type { Book, RuleSourceDocument } from '../domain/books';
import { buildSearchRequest, createLegadoSearchAdapter } from './legado-search';
import { createRuleReader, idFromUrl, imageUrlsFromRule } from './rule-reader';
import { normalizeSiteHomepage, assertSiteTarget } from './site-policy';
import { fetchSearchResponse, type SearchRequest } from './search-transport';
import { beginBackgroundRequests, rateLimitInfo, SourceHttpError } from './request-policy';
import { testSiteImage } from './site-image';
import { firstCatalogUrl, inferCatalog, inferCatalogLink, inferContent, inferDetails, inferListing, inferMedia, inferSearch, inferSiteName, sourceFromInference, type SiteMedia } from './site-inference';

export type AnalysisCheck = { id: string; label: string; state: 'pending' | 'running' | 'passed' | 'failed'; detail: string };
export type TestedSiteSource = { inputHomepage: string; homepage: string; requestedMedia: SiteMedia; document: RuleSourceDocument; checks: AnalysisCheck[]; sample: Book; chapterCount: number; contentCount: number; testedAt: number };
const verified = new WeakMap<TestedSiteSource, string>();
const fingerprint = (result: TestedSiteSource) => JSON.stringify(result);
export function verifiedSourceJson(result: TestedSiteSource, input?: string, media?: SiteMedia): string {
  if (verified.get(result) !== fingerprint(result) || !result.checks.length || !result.checks.every(check => check.state === 'passed') || (input !== undefined && normalizeSiteHomepage(input) !== result.inputHomepage) || (media !== undefined && media !== result.requestedMedia)) throw new Error('解析结果尚未通过完整测试，或网址、类型、规则已发生变化，请重新解析测试。');
  return JSON.stringify(result.document);
}

async function fetchPage(request: SearchRequest, homepage: string, signal: AbortSignal): Promise<{ html: string; url: string }> {
  const target = assertSiteTarget(homepage, request.url);
  if (target.hostname.endsWith('manhuahao.com') && /\.html$/i.test(target.pathname)) target.searchParams.set('__noval_ts', String(Date.now()));
  const controller = new AbortController();
  const cancel = () => controller.abort();
  signal.addEventListener('abort', cancel, { once: true });
  if (signal.aborted) cancel();
  const timer = setTimeout(cancel, 25000);
  try {
    const response = await fetchSearchResponse({ ...request, url: target.href, siteOrigin: new URL(homepage).origin }, controller.signal);
    if (!response.ok) throw new SourceHttpError(response.status, response.headers.get('retry-after'));
    const url = assertSiteTarget(homepage, response.url || request.url).href;
    if (Number(response.headers.get('content-length')) > 5 * 1024 * 1024) throw new Error('网页超过 5 MB，无法自动解析。');
    const charset = response.headers.get('content-type')?.match(/charset\s*=\s*["']?([^;\s"']+)/i)?.[1];
    if (charset && !/^utf-?8$/i.test(charset)) throw new Error(`网站使用 ${charset} 编码，当前自动解析仅支持 UTF-8。`);
    const html = await response.text();
    if (html.length > 5 * 1024 * 1024) throw new Error('网页超过 5 MB，无法自动解析。');
    signal.throwIfAborted();
    if (/<title[^>]*>\s*(?:Just a moment|Attention Required|Access denied)|验证码|人机验证/i.test(html.slice(0, 4000))) throw new Error('网站需要验证，当前无法完成自动解析测试。');
    return { html, url };
  } catch (error) {
    if (signal.aborted) throw error;
    if (controller.signal.aborted) throw new Error('网站加载超时，请稍后重新解析。');
    throw error;
  } finally { clearTimeout(timer); signal.removeEventListener('abort', cancel); }
}
const getRequest = (url: string): SearchRequest => ({ url, init: { method: 'GET', headers: {}, credentials: 'omit' } });
const sameBook = (first: string, second: string) => first.replace(/\/$/, '') === second.replace(/\/$/, '');
export async function analyzeSiteSource(input: string, requestedMedia: SiteMedia, options: { signal?: AbortSignal; onProgress?(checks: AnalysisCheck[]): void } = {}): Promise<TestedSiteSource> {
  const inputHomepage = normalizeSiteHomepage(input);
  const checks: AnalysisCheck[] = [
    ['home', '连接网站首页'], ['rules', '识别作品与阅读规则'], ['search', '测试站内搜索'], ['detail', '测试作品详情'], ['catalog', '测试章节目录'], ['content', '测试正文与图片'],
  ].map(([id, label]) => ({ id, label, state: 'pending', detail: '' }));
  const publish = () => options.onProgress?.(checks.map(check => ({ ...check })));
  const controller = new AbortController();
  const cancel = () => controller.abort();
  options.signal?.addEventListener('abort', cancel, { once: true });
  if (options.signal?.aborted) cancel();
  const timer = setTimeout(cancel, 180000);
  const endBackground = beginBackgroundRequests(inputHomepage);
  const signal = controller.signal;
  async function step<T>(id: string, operation: () => Promise<{ value: T; detail: string }>): Promise<T> {
    signal.throwIfAborted();
    const check = checks.find(item => item.id === id)!;
    check.state = 'running'; publish();
    try { const result = await operation(); signal.throwIfAborted(); check.state = 'passed'; check.detail = result.detail; publish(); return result.value; }
    catch (error) { check.state = 'failed'; check.detail = signal.aborted ? '已取消或测试超时，请重新解析。' : error instanceof Error ? error.message : '测试失败。'; publish(); throw new Error(check.detail); }
  }
  publish();
  try {
    const home = await step('home', async () => { const page = await fetchPage(getRequest(inputHomepage), inputHomepage, signal); return { value: page, detail: `首页可访问 · ${new URL(page.url).hostname}` }; });
    const homepage = new URL(home.url).origin + '/';
    const inferred = await step('rules', async () => {
      const listing = inferListing(home.html, homepage);
      const search = inferSearch(home.html, homepage);
      const tryMultipleSamples = new URL(homepage).hostname.endsWith('manhuahao.com');
      const candidates = listing.samples.slice(0, tryMultipleSamples ? 15 : 1);
      let selected: { sample: (typeof listing.samples)[number]; details: Record<string, string>; catalog: Record<string, unknown>; content: ReturnType<typeof inferContent> } | undefined;
      let lastError: unknown;
      for (const sample of candidates) {
        try {
          const detail = await fetchPage(getRequest(sample.url), homepage, signal);
          const details = inferDetails(detail.html);
          let catalogHtml = detail.html;
          let catalog = inferCatalog(catalogHtml, homepage, detail.url);
          if (!catalog) { const separate = inferCatalogLink(detail.html, detail.url); details.tocUrl = separate.rule; const page = await fetchPage(getRequest(separate.url), homepage, signal); catalogHtml = page.html; catalog = inferCatalog(catalogHtml, homepage, detail.url); }
          if (!catalog) throw new Error('未找到有效章节目录。');
          const chapterUrl = firstCatalogUrl(catalogHtml, catalog, homepage);
          const chapter = await fetchPage(getRequest(chapterUrl), homepage, signal);
          const content = inferContent(chapter.html, homepage, inferMedia(home.html, requestedMedia));
          if (content.media === 'manga' && tryMultipleSamples) {
            const images = imageUrlsFromRule(chapter.html, content.rule, chapter.url);
            if (!images.length) throw new Error('测试章节没有漫画图片。');
            let readable = false;
            for (const image of images.slice(0, 2)) {
              try { await testSiteImage(image, signal); readable = true; break; }
              catch (error) { if (signal.aborted) throw error; lastError = error; }
            }
            if (!readable) continue;
          }
          selected = { sample, details, catalog, content };
          break;
        } catch (error) { if (signal.aborted) throw error; lastError = error; }
      }
      if (!selected) throw lastError instanceof Error ? lastError : new Error('没有找到同时具备目录和可读取正文的作品。');
      const { sample, details, catalog, content } = selected;
      const document = sourceFromInference(homepage, inferSiteName(home.html, homepage), listing.rules, search.url, details, catalog, content);
      const discover = await createLegadoSearchAdapter(document).discover?.(signal);
      if (!discover?.some(book => sameBook(book.id, idFromUrl(sample.url)))) throw new Error('生成的首页规则未能通过作品列表测试。');
      return { value: { document, sample, search }, detail: `${content.media === 'manga' ? '漫画' : '小说'} · 首页识别到 ${discover.length} 部作品` };
    });
    const document = await step('search', async () => {
      let lastError: unknown;
      // Prefer a working public GET search; retain POST for sites whose forms require it.
      const candidates = [...new Set([inferred.search.getUrl, inferred.search.url].filter((value): value is string => !!value))];
      for (const searchUrl of candidates) {
        try {
          const candidate = { ...inferred.document, searchUrl };
          const query = Array.from(inferred.sample.title).slice(0, 30).join('');
          const page = await fetchPage(buildSearchRequest(candidate, query), homepage, signal);
          candidate.ruleSearch = inferListing(page.html, homepage, '搜索页').rules;
          const results = await createLegadoSearchAdapter(candidate).search(query, signal);
          if (!results.some(book => sameBook(book.id, idFromUrl(inferred.sample.url)) || book.title === inferred.sample.title)) throw new Error('搜索未返回测试作品，无法确认搜索规则有效。');
          return { value: candidate, detail: `搜索「${query}」通过 · ${results.length} 个结果` };
        } catch (error) { if (signal.aborted || rateLimitInfo(error)) throw error; lastError = error; }
      }
      throw lastError instanceof Error ? lastError : new Error('搜索规则测试失败。');
    });
    const reader = createRuleReader(document);
    if (!reader) throw new Error('生成的阅读规则无法运行。');
    const bookId = idFromUrl(inferred.sample.url);
    const sample = await step('detail', async () => {
      const book = await reader.getBook(bookId, signal);
      if (!book || !book.title.trim() || book.title === '未命名作品' || book.title.replace(/\s/g, '') !== inferred.sample.title.replace(/\s/g, '')) throw new Error('详情页书名与首页作品不匹配，不能导入。');
      return { value: book, detail: `作品：${book.title}` };
    });
    const chapters = await step('catalog', async () => {
      const chapters = await reader.getChapters(bookId, signal);
      if (!chapters.length) throw new Error('目录没有有效章节，不能导入。');
      return { value: chapters, detail: `读取到 ${chapters.length} 个章节 · ${chapters[0].title}` };
    });
    const contentCount = await step('content', async () => {
      const chapter = await reader.getChapter(bookId, chapters[0].id, signal);
      if (document.bookSourceType === 2) {
        if (!chapter?.imageUrls?.length) throw new Error('测试章节没有漫画图片。');
        let imageReady = false;
        let lastError: unknown;
        for (const image of chapter.imageUrls.slice(0, 8)) {
          for (const candidate of [image, chapter.imageFallbackUrls?.[chapter.imageUrls.indexOf(image)]].filter((value): value is string => !!value)) {
            try { await testSiteImage(candidate, signal); imageReady = true; break; }
            catch (error) { if (signal.aborted) throw error; lastError = error; }
          }
          if (imageReady) break;
        }
        if (!imageReady) throw lastError instanceof Error ? lastError : new Error('漫画图片加载失败。');
        return { value: chapter.imageUrls.length, detail: `提取 ${chapter.imageUrls.length} 张图片，抽样图片可正常显示` };
      }
      const count = chapter?.paragraphs.join('').length ?? 0;
      if (count < 40) throw new Error('小说正文过短或为空，无法通过阅读测试。');
      return { value: count, detail: `测试章节可阅读 · ${count} 字` };
    });
    signal.throwIfAborted();
    const result: TestedSiteSource = { inputHomepage, homepage, requestedMedia, document, checks: checks.map(check => ({ ...check })), sample, chapterCount: chapters.length, contentCount, testedAt: Date.now() };
    verified.set(result, fingerprint(result));
    return result;
  } finally { clearTimeout(timer); options.signal?.removeEventListener('abort', cancel); endBackground(); }
}
