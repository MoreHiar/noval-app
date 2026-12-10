import { Image } from 'expo-image';
import type { RemoteImageProps } from './RemoteImage.types';

export function RemoteImage({ uri, style, contentFit = 'cover', recyclingKey, accessibilityLabel, onLoad, onError }: RemoteImageProps) {
  let imageUri = uri;
  let headers: Record<string, string> | undefined;
  try {
    const parsed = new URL(uri);
    const referer = parsed.searchParams.get('__noval_referrer');
    if (parsed.hostname === 's3-sign.gimg.top' && referer) {
      parsed.searchParams.delete('__noval_referrer');
      imageUri = parsed.href;
      headers = { Referer: referer };
    }
  } catch { /* The image component reports invalid image URLs. */ }
  return <Image source={{ uri: imageUri, ...(headers ? { headers } : {}) }} style={style} contentFit={contentFit} recyclingKey={recyclingKey} accessibilityLabel={accessibilityLabel}
    onLoad={event => onLoad?.(event.source.width, event.source.height)} onError={onError} />;
}
