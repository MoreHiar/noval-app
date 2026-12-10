import { parseDocument } from 'htmlparser2';
import { selectAll } from 'css-select';
import { textContent } from 'domutils';
import type { RuleSourceDocument } from '../domain/books';
import { compileFieldRule, compileListRule } from './legado-rules';
import { assertSiteTarget } from './site-policy';
import { imageUrlsFromRule } from './rule-reader';
import { paragraphsFromHtml } from './reading';
import { manhuahaoImages } from './manga-pages';

export type SiteMedia = 'auto' | 'novel' | 'manga';
type Node = ReturnType<ReturnType<typeof compileListRule>>[number];
const field = (node: Node, rule: string) => compileFieldRule(rule)(node).trim();
const rootNode = (html: string) => ({ format: 'html' as const, value: parseDocument(html) });
function pickField(node: Node, rules: string[], min = 1) {
  return rules.find(rule => field(node, rule).length >= min) ?? '';
}
const attrs = (node: unknown): Record<string, string> => node && typeof node === 'object' && 'attribs' in node ? (node as { attribs: Record<string, string> }).attribs : {};
function bookLink(value: string, homepage: string) {
  try {
    const url = assertSiteTarget(homepage, value);
    if (url.pathname === '/' || url.hash || /\/(?:search|category|rank\w*|update|login|register|privacy|dmca|tag|sort)(?:[/.]|$)/i.test(url.pathname) || /\.(?:jpg|png|webp|css|js|svg)$/i.test(url.pathname)) return '';
    return url.href;
  } catch { return ''; }
}
export function inferListing(html: string, homepage: string, context = '首页'): { rules: Record<string, string>; samples: { title: string; url: string }[] } {
  const selectors = ['.comic-card', '.manga-item', '.comic-item', '.bookbox', '.book-card', '.book-item', '.book-img-text li', '.book-list li', '.booklist li', '.novels li', '.result-list li', '.search-list li', 'table.grid tr', '.item:has(img)', 'article:has(img)', 'li:has(img)', 'a:has(img)', '.book-list dd', '.listmain dd'];
  for (const selector of selectors) {
    const nodes = compileListRule(selector)(html).slice(0, 100);
    if (!nodes.length) continue;
    const sample = nodes.find(node => {
      const link = pickField(node, ['h3 a@href', 'h2 a@href', 'h4 a@href', '.bookname a@href', '.title a@href', 'a.0@href', 'a@href', 'href']);
      return link && bookLink(field(node, link), homepage);
    });
    if (!sample) continue;
    const name = pickField(sample, ['h3 a@text', 'h2 a@text', 'h4 a@text', '.bookname a@text', '.book-name a@text', '.title a@text', 'a@title', 'img@alt', '@title', 'a.0@text', 'a@text', 'text']);
    const bookUrl = pickField(sample, ['h3 a@href', 'h2 a@href', 'h4 a@href', '.bookname a@href', '.title a@href', 'a.0@href', 'a@href', 'href']);
    if (!name || !bookUrl) continue;
    const samples = [...new Map(nodes.flatMap(node => {
      const title = field(node, name).replace(/\s+/g, ' ').trim();
      const url = bookLink(field(node, bookUrl), homepage);
      return title && title.length < 150 && !/^(?:更多|首页|下一页|上一页|搜索|立即阅读)$/.test(title) && url ? [[url, { title, url }] as const] : [];
    })).values()];
    if (!samples.length) continue;
    return { rules: { bookList: selector, name, bookUrl, coverUrl: pickField(sample, ['img@data-original', 'img@data-src', 'img@src']), author: pickField(sample, ['.author@text', '.book-author@text']), intro: pickField(sample, ['.intro@text', '.desc@text']) }, samples };
  }
  throw new Error(`未能识别${context}中的作品列表。网站可能需要特殊接口或脚本，当前无法生成可测试的书源。`);
}
export function inferSearch(html: string, homepage: string): { url: string; getUrl?: string } {
  const forms = selectAll('form', parseDocument(html));
  for (const form of forms) {
    const inputs = selectAll('input[name]', form);
    const query = inputs.find(input => (attrs(input).type === 'search' || /^(?:q|s|searchkey|searchword|keyword|keywords|query|search|key|wd|word|k)$/i.test(attrs(input).name || '')));
    if (!query) continue;
    const action = assertSiteTarget(homepage, attrs(form).action || homepage);
    const values = new URLSearchParams();
    for (const input of inputs) if (attrs(input).type === 'hidden' && !/token|csrf|password/i.test(attrs(input).name)) values.set(attrs(input).name, attrs(input).value || '');
    values.set(attrs(query).name, 'NOVAL_SEARCH_KEY');
    const get = new URL(action); values.forEach((value, key) => get.searchParams.set(key, value));
    const getUrl = get.href.replace('NOVAL_SEARCH_KEY', '{{key}}');
    if ((attrs(form).method || 'get').toLowerCase() !== 'post') return { url: getUrl };
    const body = values.toString().replace('NOVAL_SEARCH_KEY', '{{key}}');
    return { url: `${action.href},${JSON.stringify({ method: 'POST', body })}`, getUrl };
  }
  throw new Error('首页未找到可用的站内搜索表单，无法完成搜索测试。');
}
export function inferSiteName(html: string, homepage: string) {
  const root = rootNode(html);
  return (field(root, 'meta[property="og:site_name"]@content') || field(root, '.site-brand@title') || field(root, 'title@text').split(/\s[-_|—]\s|[｜|]/)[0] || new URL(homepage).hostname).slice(0, 80);
}
export function inferMedia(html: string, requested: SiteMedia): SiteMedia {
  if (requested !== 'auto') return requested;
  const root = rootNode(html);
  const description = `${field(root, 'title@text')} ${field(root, 'meta[name="keywords"]@content')}`;
  return /漫画|manhua|manga|comic/i.test(description) ? 'manga' : /小说|书屋|novel/i.test(description) ? 'novel' : 'auto';
}
export function inferDetails(html: string): Record<string, string> {
  const root = rootNode(html);
  const name = pickField(root, ['h1@text', 'meta[property="og:novel:book_name"]@content', 'meta[property="og:title"]@content']);
  if (!name) throw new Error('作品详情页没有有效书名，请检查首页作品链接。');
  return { name, author: pickField(root, ['dt:contains("作者") + dd@text', '.author@text', 'meta[property="og:novel:author"]@content', '.book-author@text']), intro: pickField(root, ['.detail-desc@text', '#intro@text', '.intro@text', '.book-intro@text', '.description@text', 'meta[name="description"]@content'], 8), coverUrl: pickField(root, ['.detail-cover img@src', '.book-cover img@src', '#fmimg img@src', 'meta[property="og:image"]@content']), tocUrl: '' };
}
export function inferCatalog(html: string, homepage: string, detailUrl: string): Record<string, unknown> | null {
  for (const selector of ['[data-chapter-list] a', '.chapter-grid a', '.chapter-list a', '#chapterlist a', '#list dd a', '.listmain dd a', '.book-chapter-list a', '.chapters a', '#catalog a', '.catalog a', '.volume-list a', 'dd a']) {
    const nodes = compileListRule(selector)(html).filter(node => {
      const title = field(node, 'text');
      try { return title.length < 150 && !!title && assertSiteTarget(homepage, field(node, 'href')).href !== detailUrl; } catch { return false; }
    });
    if (!nodes.length) continue;
    const ordinal = (node: Node) => Number(field(node, 'text').match(/(?:第\s*)?(\d+(?:\.\d+)?)/)?.[1] ?? NaN);
    const first = ordinal(nodes[0]), last = ordinal(nodes.at(-1)!);
    return { chapterList: selector, chapterName: 'text', chapterUrl: 'href', ...(Number.isFinite(first) && Number.isFinite(last) && first > last ? { reverse: true } : {}) };
  }
  return null;
}
export function inferCatalogLink(html: string, homepage: string) {
  const root = rootNode(html);
  for (const rule of ['.catalog@href', 'a:contains("全部章节")@href', 'a:contains("目录")@href', '#catalog-link@href']) {
    const value = field(root, rule);
    if (value) return { url: assertSiteTarget(homepage, value).href, rule };
  }
  throw new Error('详情页未找到目录，也没有独立目录链接。');
}
export function firstCatalogUrl(html: string, rules: Record<string, unknown>, homepage: string): string {
  const nodes = compileListRule(rules.chapterList)(html);
  if (rules.reverse === true) nodes.reverse();
  const first = nodes.find(node => field(node, String(rules.chapterUrl)));
  if (!first) throw new Error('目录中没有可测试的章节。');
  return assertSiteTarget(homepage, field(first, String(rules.chapterUrl))).href;
}
export function inferContent(html: string, homepage: string, requested: SiteMedia): { media: 'novel' | 'manga'; rule: string } {
  const host = new URL(homepage).hostname;
  if (requested !== 'novel' && ['www.manhuahao.com', 'manhuahao.com', 'm.manhuahao.com'].includes(host) && /id=["']chapter-images["']/.test(html) && /CMS\.chapter\.init/.test(html)) {
    if (!manhuahaoImages(html, homepage)) throw new Error('漫画号页面没有图片数据，请确认该话可公开阅读。');
    return { media: 'manga', rule: '#noval-site-images img' };
  }
  if (requested !== 'novel') for (const selector of ['#chapter-images img', '.chapter-images img', '.reading-content img', '#comic img', '.comic-content img', '.comicpage img', '#manga img', '#content img', '.chapter-content img', '.read-content img']) {
    if (imageUrlsFromRule(html, selector, homepage).length) return { media: 'manga', rule: selector };
  }
  if (requested !== 'manga') {
    const root = rootNode(html);
    for (const selector of ['#chaptercontent', '#content', '.read-content', '.chapter-content', '#BookText', '.txt_cont', '.content_read', '.reading-content', 'article .content', 'article']) {
      const content = field(root, `${selector}@html`);
      if (content && paragraphsFromHtml(content).join('').length >= 40 && !/^(?:请先登录|本章需要订阅|正文加载中)/.test(textContent(parseDocument(content)).trim())) return { media: 'novel', rule: `${selector}@html` };
    }
  }
  throw new Error(requested === 'manga' ? '没有提取到漫画图片，可能需要尚未支持的网页脚本或图片接口。' : '没有识别到可阅读的正文，无法通过正文测试。');
}
export function sourceFromInference(homepage: string, name: string, listing: Record<string, string>, search: string, details: Record<string, string>, catalog: Record<string, unknown>, content: ReturnType<typeof inferContent>): RuleSourceDocument {
  return { bookSourceName: name, bookSourceUrl: new URL(homepage).origin, bookSourceType: content.media === 'manga' ? 2 : 0, bookSourceGroup: '首页解析', bookSourceComment: '由 Noval 从网站首页解析，经搜索、详情、目录与阅读测试后导入。', enabled: true, header: JSON.stringify({ Referer: homepage }), enabledExplore: true, exploreUrl: new URL(homepage).origin + '/', ruleExplore: listing, searchUrl: search, ruleSearch: listing, ruleBookInfo: details, ruleToc: catalog, ruleContent: { content: content.rule }, novalParser: { version: 1 } };
}
