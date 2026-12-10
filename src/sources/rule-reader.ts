import { sourceSiteOrigin } from './site-policy';
import { parseDocument } from 'htmlparser2';
import { selectAll } from 'css-select';
import type { Book, Chapter, ChapterMeta, RuleSourceDocument } from '../domain/books';
import { compileFieldRule, compileListRule, UnsupportedSearchRule } from './legado-rules';
import { ruleSourceId } from './legado';
import { bookUrlFromId, fetchReadingPage, paragraphsFromHtml } from './reading';
import { manhuahaoImages } from './manga-pages';

function ruleObject(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null;
}

export function idFromUrl(url: string): string {
  return 'web-' + Array.from(url).map(char => char.charCodeAt(0).toString(16).padStart(4, '0')).join('');
}

function httpUrl(value: string, base: string): string {
  const url = new URL(value, base);
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) throw new Error('书源返回了无效链接。');
  return url.toString();
}

function root(body: string) {
  return (body.trim().startsWith('{') || body.trim().startsWith('[') ? compileListRule('$')(body) : compileListRule('body')(`<body>${body}</body>`))[0];
}

export function imageUrlsFromRule(body: string, expression: string, baseUrl: string): string[] {
  const payload = manhuahaoImages(body, baseUrl);
  if (payload) return [...new Set(payload)];
  const direct = !expression.includes('@') && !expression.startsWith('$') ? compileListRule(expression)(body)
    .map(node => compileFieldRule('@data-original')(node) || compileFieldRule('@data-src')(node) || compileFieldRule('@data-lazy-src')(node) || compileFieldRule('@src')(node)).filter(Boolean) : [];
  const node = root(body);
  if (!node) return [];
  const value = compileFieldRule(expression)(node);
  const candidates: string[] = [...direct];
  if (/<(?:img|source)\b/i.test(value)) {
    for (const image of selectAll('img,source', parseDocument(value))) {
      if ('attribs' in image) {
        const attrs = image.attribs as Record<string, string>;
        candidates.push(attrs['data-original'] || attrs['data-src'] || attrs['data-lazy-src'] || attrs.srcset?.split(',')[0]?.trim().split(/\s+/)[0] || attrs.src || '');
      }
    }
  } else if (/@(?:src|data-src|data-original)(?:##|$)/i.test(expression) || /^\$/.test(expression)) {
    candidates.push(...value.split(/\s+/));
  } else if (!direct.length && expression && !expression.includes('@') && !expression.startsWith('$')) {
    return imageUrlsFromRule(body, `${expression}@html`, baseUrl);
  }
  const urls = new Set<string>();
  if (candidates.length > 5000) throw new Error('单话图片超过 5000 张，暂不支持。');
  for (const item of candidates) {
    if (!item || /^data:|^javascript:/i.test(item)) continue;
    try { urls.add(httpUrl(item, baseUrl)); } catch { /* Skip malformed optional images. */ }
  }
  return [...urls];
}

export function createRuleReader(document: RuleSourceDocument) {
  const info = ruleObject(document.ruleBookInfo);
  const toc = ruleObject(document.ruleToc);
  const content = ruleObject(document.ruleContent);
  if (!info || !toc || !content) return undefined;
  try {
    const title = compileFieldRule(info.name);
    const author = compileFieldRule(info.author);
    const summary = compileFieldRule(info.intro);
    const cover = compileFieldRule(info.coverUrl);
    const tocUrl = compileFieldRule(info.tocUrl);
    const chapterList = compileListRule(toc.chapterList);
    const chapterName = compileFieldRule(toc.chapterName);
    const chapterUrl = compileFieldRule(toc.chapterUrl);
    const contentRule = content.content;
    if (typeof contentRule !== 'string' || !contentRule.trim()) return undefined;
    compileFieldRule(contentRule);
    const sourceId = ruleSourceId(document);
    const manmanApp = new URL(document.bookSourceUrl).hostname === 'www.manmanapp.com';
    const siteOrigin = sourceSiteOrigin(document);
    const readPage = (url: string, signal?: AbortSignal) => {
      const target = new URL(url);
      if (target.hostname.endsWith('manhuahao.com') && /\.html$/i.test(target.pathname)) target.searchParams.set('__noval_ts', String(Date.now()));
      return fetchReadingPage(target.href, signal, 20000, siteOrigin);
    };
    const isManga = document.bookSourceType === 2;
    const details = new Map<string, Promise<{ book: Book; chaptersUrl: string }>>();
    const catalogs = new Map<string, ChapterMeta[]>();
    async function detail(bookId: string, signal?: AbortSignal) {
      const old = details.get(bookId);
      if (old) return old;
      const promise = (async () => {
        const url = bookUrlFromId(bookId).toString();
        const node = root(await readPage(url, signal));
        if (!node) throw new Error('书源未返回作品详情。');
        let coverUrl: string | undefined;
        try { if (cover(node)) coverUrl = httpUrl(cover(node), url); } catch { /* Cover is optional. */ }
        const book: Book = {
          id: bookId, sourceId, title: title(node).slice(0, 512) || '未命名作品', author: author(node).slice(0, 256) || '未知作者',
          summary: summary(node).slice(0, 4000), category: isManga ? '漫画' : '网络书源', status: '状态未知', accent: isManga ? '#455D6B' : '#526C63',
          ...(isManga ? { mediaType: 'manga' as const } : {}), ...(coverUrl ? { coverUrl } : {}),
        };
        const chaptersUrl = tocUrl(node) ? httpUrl(tocUrl(node), url) : url;
        return { book, chaptersUrl };
      })().catch(error => { details.delete(bookId); throw error; });
      details.set(bookId, promise);
      while (details.size > 10) details.delete(details.keys().next().value!);
      return promise;
    }
    return {
      async getBook(bookId: string, signal?: AbortSignal): Promise<Book | null> { return (await detail(bookId, signal)).book; },
      async getChapters(bookId: string, signal?: AbortSignal): Promise<ChapterMeta[]> {
        const cached = catalogs.get(bookId);
        if (cached) return cached;
        const { chaptersUrl } = await detail(bookId, signal);
        const body = await readPage(chaptersUrl, signal);
        const seen = new Set<string>();
        const chapters = chapterList(body).slice(0, 20000).flatMap(item => {
          const name = chapterName(item).trim();
          const link = chapterUrl(item).trim();
          if (!name || !link) return [];
          let url: string;
          try { url = httpUrl(link, chaptersUrl); } catch { return []; }
          const id = idFromUrl(url);
          if (seen.has(id)) return [];
          seen.add(id);
          const locked = manmanApp && item.format === 'html' && selectAll('.start_read img[src*="lock"],.start_read img[alt*="lock" i]', item.value).length > 0;
          return [{ id, bookId, title: name.slice(0, 512), ...(locked ? { locked: true } : {}) }];
        });
        if (toc.reverse === true) chapters.reverse();
        if (!chapters.length) throw new Error('未能读取章节目录，请检查书源目录规则或网站是否限制访问。');
        catalogs.set(bookId, chapters);
        while (catalogs.size > 5) catalogs.delete(catalogs.keys().next().value!);
        return chapters;
      },
      async getChapter(bookId: string, chapterId: string, signal?: AbortSignal): Promise<Chapter | null> {
        const chapters = await this.getChapters(bookId, signal);
        const chapter = chapters.find(item => item.id === chapterId);
        if (!chapter) return null;
        const url = bookUrlFromId(chapterId).toString();
        const body = await readPage(url, signal);
        if (isManga) {
          if (manmanApp && /\/images\/pay_end\.jpg/i.test(body)) throw new Error('漫漫漫画此章节需要在官方客户端订阅，无法直接读取。');
          const imageUrls = imageUrlsFromRule(body, contentRule, url);
          if (!imageUrls.length) throw new Error('此话没有可读取的图片，请检查漫画正文规则。');
          const fallbacks = new Map(selectAll('#noval-site-images img', parseDocument(body)).flatMap(node => {
            if (!('attribs' in node)) return [];
            const attrs = node.attribs as Record<string, string>;
            try { return attrs['data-original'] && attrs['data-fallback-src'] ? [[httpUrl(attrs['data-original'], url), httpUrl(attrs['data-fallback-src'], url)] as const] : []; } catch { return []; }
          }));
          const imageFallbackUrls = imageUrls.map(image => fallbacks.get(image) ?? '');
          return { ...chapter, paragraphs: [], imageUrls, ...(imageFallbackUrls.some(Boolean) ? { imageFallbackUrls } : {}) };
        }
        const node = root(body);
        const value = node ? compileFieldRule(contentRule)(node) : '';
        const paragraphs = paragraphsFromHtml(value);
        if (!paragraphs.length) throw new Error('此章没有可读取的正文。');
        return { ...chapter, paragraphs };
      },
    };
  } catch (error) {
    if (error instanceof UnsupportedSearchRule) return undefined;
    throw error;
  }
}
