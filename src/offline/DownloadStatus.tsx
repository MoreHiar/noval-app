import { useEffect, useState } from 'react';
import { Text, StyleSheet } from 'react-native';
import { useThemedStyles, type AppTheme } from '../components/theme';
import type { DownloadJob } from './downloads';
export function DownloadStatus({ job, complete }: { job?: DownloadJob; complete: boolean }) {
  const styles = useThemedStyles(createStyles);
  if (job?.state === 'waiting') return <WaitingStatus key={job.retryAt} job={job} />;
  const label = job?.state === 'queued' ? '排队中，等待同一书源的下载完成'
      : job?.state === 'downloading' ? '正在下载，已自动控制请求速度'
        : job?.state === 'paused' ? '已暂停 · 已缓存章节可继续阅读'
          : complete ? '下载完成，可离线阅读' : '尚未完成，可继续下载';
  return <Text style={styles.label}>{label}</Text>;
}
function WaitingStatus({ job }: { job: DownloadJob }) {
  const styles = useThemedStyles(createStyles);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const remaining = Math.max(0, Math.ceil(((job.retryAt ?? 0) - now) / 1000));
  return <Text style={[styles.label, styles.waiting]}>书源限流，{remaining > 0 ? `${remaining} 秒后` : '即将'}自动继续 · 重试 {job.retryAttempt ?? 1}/3</Text>;
}
const createStyles = (theme: AppTheme) => StyleSheet.create({ label: { color: theme.muted, fontSize: 11, lineHeight: 18 }, waiting: { color: theme.accent } });
