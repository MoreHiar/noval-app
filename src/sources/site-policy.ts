import type { RuleSourceDocument } from '../domain/books';

export function publicSiteUrl(input: string): URL {
  let url: URL;
  try { url = new URL(input); } catch { throw new Error('请输入浏览器中的完整网站首页地址，例如 https://www.manhuahao.com/。'); }
  const host = url.hostname.toLowerCase();
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.port || !host.includes('.') || host.includes(':') || /^\d+(?:\.\d+)*$/.test(host) || /(?:^|\.)(?:localhost|local|internal|lan|home)$/.test(host)) throw new Error('请使用公开网站的 HTTP(S) 首页地址，不支持本机、内网、端口或账号密码。');
  return url;
}
export function normalizeSiteHomepage(input: string): string {
  const value = input.trim();
  const url = publicSiteUrl(/^https?:\/\//i.test(value) ? value : `https://${value}`);
  if (!/^\/(?:index\.(?:html?|php|aspx?)|default\.aspx?)?$/i.test(url.pathname) || url.search || url.hash) throw new Error('请填写网站首页地址，不要填写搜索页、作品详情或章节地址。');
  return url.href;
}
export function assertSiteTarget(homepage: string, input: string): URL {
  const home = publicSiteUrl(homepage);
  const target = publicSiteUrl(new URL(input, home).href);
  const base = home.hostname.replace(/^www\./i, '');
  if (![base, `www.${base}`].includes(target.hostname) || (home.protocol === 'https:' && target.protocol !== 'https:')) throw new Error('页面跳转或链接离开了输入的网站，请使用实际网站首页重新解析。');
  return target;
}
export function sourceSiteOrigin(document: RuleSourceDocument): string | undefined {
  return document.novalParser?.version === 1 ? new URL(normalizeSiteHomepage(document.bookSourceUrl)).origin : undefined;
}
