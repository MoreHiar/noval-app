import AES from 'crypto-js/aes';
import Base64 from 'crypto-js/enc-base64';
import Utf8 from 'crypto-js/enc-utf8';
import { lib } from 'crypto-js';
import JSON5 from 'json5';
import { parseDocument } from 'htmlparser2';
import { selectAll } from 'css-select';
import { textContent } from 'domutils';

// Parse the site's public reader payload without evaluating downloaded JavaScript.
export function manhuahaoImages(html: string, input: string): string[] | undefined {
  const url = new URL(input);
  if (!['www.manhuahao.com', 'm.manhuahao.com'].includes(url.hostname)) return;
  const script = selectAll('script', parseDocument(html)).map(textContent).find(value => /\bparams\s*=/.test(value));
  const literal = script?.match(/\bparams\s*=\s*('(?:\\.|[^'\\])*'|"(?:\\.|[^"\\])*")/s)?.[1];
  if (!literal) return;
  let data: Record<string, unknown>;
  try {
    const bytes = Base64.parse(JSON5.parse(literal));
    if (bytes.sigBytes <= 16) throw new Error('Invalid payload');
    const iv = lib.WordArray.create(bytes.words.slice(0, 4), 16);
    const ciphertext = lib.WordArray.create(bytes.words.slice(4), bytes.sigBytes - 16);
    data = JSON.parse(AES.decrypt({ ciphertext } as CryptoJS.lib.CipherParams, Utf8.parse('5V&RoR%Jf@pJPydF'), { iv }).toString(Utf8));
  } catch { throw new Error('漫画号图片数据格式已变化，请更新书源。'); }
  if (data.host !== url.hostname || typeof data.chapter_url !== 'string' || (url.pathname !== '/' && new URL(data.chapter_url, url).pathname !== url.pathname)) throw new Error('漫画号返回的图片与当前章节不匹配。');
  if (data.comic_status === 'down') throw new Error('此漫画已被网站下架。');
  const images = Array.isArray(data.chapter_local_images) && data.chapter_local_images.some(value => typeof value === 'string' && value.trim()) ? data.chapter_local_images : data.chapter_images;
  if (!Array.isArray(images) || images.length > 5000) throw new Error('漫画号图片列表无效或过长。');
  const imageBase = typeof data.images_domain === 'string' && data.images_domain ? data.images_domain
    : Array.isArray(data.images_hosts) && typeof data.images_hosts[0] === 'string' ? data.images_hosts[0]
      : typeof data.cdnurl === 'string' && data.cdnurl ? data.cdnurl : url.origin;
  return images.flatMap(value => {
    if (typeof value !== 'string' || !value.trim()) return [];
    try {
      const target = new URL(value, imageBase.replace(/\/+$/, '') + '/');
      if (target.hostname === 's3-sign.gimg.top') target.searchParams.set('__noval_referrer', new URL(data.chapter_url as string, url).href);
      return /^https?:$/.test(target.protocol) && !target.username && !target.password ? [target.href] : [];
    } catch { return []; }
  });
}
