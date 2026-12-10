export type TurnAnimation = 'slide' | 'fade' | 'none';
export type ReaderPreferences = { fontSize: number; lineSpacing: number; paragraphSpacing: number; font: string; prefetchChapters: number; animation: TurnAnimation };

export const READER_FONT_OPTIONS = [
  { value: 'system', label: '系统字体' },
  { value: 'PingFang', label: '平方公子体' },
  { value: 'ZhouZi', label: '周字体' },
  { value: 'JinNian', label: '今年也要加油鸭' },
  { value: 'SpaceMono', label: 'Space Mono' },
] as const;
export const DEFAULT_READER_PREFERENCES: ReaderPreferences = { fontSize: 18, lineSpacing: 1.9, paragraphSpacing: 18, font: 'system', prefetchChapters: 3, animation: 'slide' };
export const TURN_ANIMATION_OPTIONS: { value: TurnAnimation; label: string }[] = [{ value: 'slide', label: '滑动' }, { value: 'fade', label: '淡入淡出' }, { value: 'none', label: '无动画' }];

export function parseReaderPreferences(value: unknown): ReaderPreferences {
  const data = value && typeof value === 'object' ? value as Partial<ReaderPreferences> : {};
  return {
    fontSize: typeof data.fontSize === 'number' && Number.isFinite(data.fontSize) ? Math.min(30, Math.max(14, Math.round(data.fontSize))) : DEFAULT_READER_PREFERENCES.fontSize,
    lineSpacing: finite(data.lineSpacing, 1, 3, DEFAULT_READER_PREFERENCES.lineSpacing, 100),
    paragraphSpacing: finite(data.paragraphSpacing, 0, 80, DEFAULT_READER_PREFERENCES.paragraphSpacing),
    prefetchChapters: finite(data.prefetchChapters, 0, 20, DEFAULT_READER_PREFERENCES.prefetchChapters),
    font: READER_FONT_OPTIONS.some(option => option.value === data.font) ? data.font! : 'system',
    animation: TURN_ANIMATION_OPTIONS.some(option => option.value === data.animation) ? data.animation! : DEFAULT_READER_PREFERENCES.animation,
  };
}

function finite(value: unknown, min: number, max: number, fallback: number, precision = 1) {
  return typeof value === 'number' && Number.isFinite(value) ? Math.round(Math.min(max, Math.max(min, value)) * precision) / precision : fallback;
}
