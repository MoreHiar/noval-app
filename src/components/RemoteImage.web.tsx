import type { CSSProperties } from 'react';
import { StyleSheet } from 'react-native';
import type { RemoteImageProps } from './RemoteImage.types';

export function RemoteImage({ uri, style, contentFit = 'cover', recyclingKey, accessibilityLabel, onLoad, onError }: RemoteImageProps) {
  let imageUri = uri;
  try {
    const parsed = new URL(uri);
    if (parsed.hostname === 's3-sign.gimg.top' && parsed.searchParams.has('__noval_referrer') || /p[1-9]-zhuxiaobang-sign\.shimolife\.com$/.test(parsed.hostname)) imageUri = `/api/offline-asset?url=${encodeURIComponent(uri)}`;
  } catch { /* The image element reports invalid image URLs. */ }
  if (/^https?:\/\//i.test(uri)) {
    return <img src={imageUri} alt={accessibilityLabel} referrerPolicy="no-referrer" loading="lazy"
      style={{ ...(StyleSheet.flatten(style) as CSSProperties), objectFit: contentFit }}
      onLoad={event => onLoad?.(event.currentTarget.naturalWidth, event.currentTarget.naturalHeight)} onError={onError} />;
  }
  return <img key={recyclingKey} src={imageUri} alt={accessibilityLabel} style={{ ...(StyleSheet.flatten(style) as CSSProperties), objectFit: contentFit }}
    onLoad={event => onLoad?.(event.currentTarget.naturalWidth, event.currentTarget.naturalHeight)} onError={onError} />;
}
