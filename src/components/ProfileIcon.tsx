import Svg, { Path } from 'react-native-svg';
export type ProfileIconName = 'download' | 'source' | 'cache' | 'appearance' | 'drama' | 'book' | 'arrow' | 'close' | 'refresh';
const paths: Record<ProfileIconName, string> = {
  download: 'M12 3v12m-5-5 5 5 5-5M4 15v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4',
  source: 'M4 5h16v14H4zM8 5v14m3-10h6m-6 4h6',
  cache: 'm13 2-9 12h7l-1 8 10-13h-8l1-7Z',
  appearance: 'M20 14a8 8 0 0 1-10-10 8 8 0 1 0 10 10Z',
  drama: 'M4 4h16v16H4zM10 8l6 4-6 4V8Z',
  book: 'M3 4h5a5 5 0 0 1 4 2 5 5 0 0 1 4-2h5v15h-5a5 5 0 0 0-4 2 5 5 0 0 0-4-2H3V4Zm9 2v15',
  arrow: 'm9 5 7 7-7 7',
  close: 'm6 6 12 12M6 18 18 6',
  refresh: 'M20 10a8 8 0 1 0-1 7M20 4v6h-6',
};
export function ProfileIcon({ name, color, size = 22 }: { name: ProfileIconName; color: string; size?: number }) {
  return <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden><Path d={paths[name]} stroke={color} strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" /></Svg>;
}
