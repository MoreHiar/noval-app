import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { AppState } from 'react-native';
import type { ChapterMeta, SourceAdapter } from '../domain/books';
import { prefetchNext } from './prefetch';
export function usePrefetch(source: SourceAdapter | undefined, bookId: string, chapters: ChapterMeta[], chapterId: string, count: number) {
  const [active, setActive] = useState(AppState.currentState === 'active');
  useEffect(() => {
    const subscription = AppState.addEventListener('change', state => setActive(state === 'active'));
    return () => subscription.remove();
  }, []);
  useFocusEffect(useCallback(() => {
    if (!active || !source || !chapters.length) return;
    return prefetchNext(source, bookId, chapters, chapterId, count);
  }, [active, source, bookId, chapters, chapterId, count]));
}
