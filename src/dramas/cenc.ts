// ISO BMFF sample tables. Keep file offsets unchanged when removing CENC metadata.
export type MediaSample = { offset: number; size: number; iv: string; parts: number[] };
export type MediaPlan = { samples: MediaSample[]; patches: { offset: number; value: string }[] };
type Box = { start: number; data: number; end: number; type: string };

export function planCenc(moov: Uint8Array, fileSize: number): MediaPlan {
  const view = new DataView(moov.buffer, moov.byteOffset, moov.byteLength);
  const u32 = (p: number) => view.getUint32(p);
  const ascii = (p: number, n: number) => String.fromCharCode(...moov.subarray(p, p + n));
  const boxes = (start: number, end: number): Box[] => {
    const out: Box[] = [];
    for (let p = start; p < end;) {
      if (p + 8 > end) throw new Error('视频索引不完整');
      let size = u32(p), header = 8;
      if (size === 1) { size = u32(p + 8) * 2 ** 32 + u32(p + 12); header = 16; }
      if (size === 0) size = end - p;
      if (size < header || p + size > end) throw new Error('视频索引长度无效');
      out.push({ start: p, data: p + header, end: p + size, type: ascii(p + 4, 4) });
      p += size;
    }
    return out;
  };
  const child = (b: Box, type: string) => boxes(b.data, b.end).find(row => row.type === type);
  const required = (b: Box, type: string) => {
    const found = child(b, type);
    if (!found) throw new Error(`视频缺少 ${type} 索引`);
    return found;
  };
  const root = boxes(0, moov.length).find(b => b.type === 'moov');
  if (!root) throw new Error('视频缺少 moov 索引');
  const result: MediaPlan = { samples: [], patches: [] };
  for (const track of boxes(root.data, root.end).filter(b => b.type === 'trak')) {
    const stbl = required(required(required(track, 'mdia'), 'minf'), 'stbl');
    const stsd = required(stbl, 'stsd');
    const entries = boxes(stsd.data + 8, stsd.end);
    let ivSize = 0;
    for (const entry of entries) {
      if (!['encv', 'enca'].includes(entry.type)) continue;
      const extra = entry.type === 'encv' ? 78 : 28;
      const sinf = boxes(entry.data + extra, entry.end).find(b => b.type === 'sinf');
      if (!sinf) throw new Error('视频加密描述不完整');
      const frma = required(sinf, 'frma');
      const tenc = required(required(sinf, 'schi'), 'tenc');
      ivSize = moov[tenc.data + 7];
      if (![8, 16].includes(ivSize)) throw new Error('暂不支持此视频加密格式');
      result.patches.push({ offset: entry.start + 4, value: ascii(frma.data, 4) }, { offset: sinf.start + 4, value: 'free' });
    }
    if (!ivSize) continue;
    const stsz = required(stbl, 'stsz');
    const fixed = u32(stsz.data + 4), count = u32(stsz.data + 8);
    if (count > 300000) throw new Error('视频样本数过大');
    const sizes = Array.from({ length: count }, (_, i) => fixed || u32(stsz.data + 12 + i * 4));
    const chunks = child(stbl, 'stco') ?? required(stbl, 'co64');
    const chunkCount = u32(chunks.data + 4);
    const stsc = required(stbl, 'stsc');
    const mappings = Array.from({ length: u32(stsc.data + 4) }, (_, i) => ({ first: u32(stsc.data + 8 + i * 12), count: u32(stsc.data + 12 + i * 12) }));
    const offsets: number[] = [];
    let mapping = 0;
    for (let c = 0; c < chunkCount; c++) {
      while (mapping + 1 < mappings.length && mappings[mapping + 1].first <= c + 1) mapping++;
      if (!mappings[mapping] || mappings[mapping].count > count) throw new Error('视频分块无效');
      const p = chunks.data + 8 + c * (chunks.type === 'co64' ? 8 : 4);
      let offset = chunks.type === 'co64' ? u32(p) * 2 ** 32 + u32(p + 4) : u32(p);
      for (let s = 0; s < mappings[mapping].count; s++) {
        if (offsets.length >= count) throw new Error('视频样本索引不匹配');
        offsets.push(offset); offset += sizes[offsets.length - 1];
      }
    }
    if (offsets.length !== count) throw new Error('视频样本索引不匹配');
    const senc = required(stbl, 'senc');
    const flags = u32(senc.data) & 0xffffff;
    if (flags & 1 || u32(senc.data + 4) !== count) throw new Error('视频加密样本索引不匹配');
    let cursor = senc.data + 8;
    for (let i = 0; i < count; i++) {
      if (cursor + ivSize > senc.end) throw new Error('视频加密索引不完整');
      const iv = Array.from(moov.subarray(cursor, cursor + ivSize), b => b.toString(16).padStart(2, '0')).join('').padEnd(32, '0');
      cursor += ivSize;
      const parts: number[] = [];
      if (flags & 2) {
        const n = view.getUint16(cursor); cursor += 2;
        for (let j = 0; j < n; j++) {
          parts.push(view.getUint16(cursor), u32(cursor + 2)); cursor += 6;
        }
      }
      if (cursor > senc.end || sizes[i] > 16 * 1024 * 1024 || !Number.isSafeInteger(offsets[i]) || offsets[i] < 0 || offsets[i] + sizes[i] > fileSize ||
          (parts.length && parts.reduce((a, b) => a + b, 0) !== sizes[i])) throw new Error('视频样本范围无效');
      result.samples.push({ offset: offsets[i], size: sizes[i], iv, parts });
    }
    for (const b of boxes(stbl.data, stbl.end).filter(b => ['senc', 'saiz', 'saio'].includes(b.type))) {
      result.patches.push({ offset: b.start + 4, value: 'free' });
    }
  }
  if (!result.samples.length) throw new Error('未找到可处理的视频样本');
  result.samples.sort((a, b) => a.offset - b.offset);
  if (result.samples.some((sample, i) => i > 0 && sample.offset < result.samples[i - 1].offset + result.samples[i - 1].size)) throw new Error('视频样本范围重叠');
  return result;
}
