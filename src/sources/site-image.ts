import { publicSiteUrl } from './site-policy';
import { Image } from 'react-native';
import { abortable } from './request-policy';
export async function testSiteImage(uri: string, signal: AbortSignal): Promise<void> {
  signal.throwIfAborted();
  publicSiteUrl(uri);
  const controller = new AbortController();
  const cancel = () => controller.abort();
  signal.addEventListener('abort', cancel, { once: true });
  if (signal.aborted) cancel();
  const timer = setTimeout(cancel, 20000);
  try {
    const size = await abortable(Image.getSize(uri), controller.signal);
    if (!size.width || !size.height) throw new Error('漫画图片没有有效尺寸。');
  } catch (error) {
    if (signal.aborted) throw error;
    throw new Error('漫画图片加载失败或超时，请确认图片书源可以正常访问。');
  } finally { clearTimeout(timer); signal.removeEventListener('abort', cancel); }
}
