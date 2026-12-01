import CryptoJS from 'crypto-js';

// Subsamples share one counter; clear bytes never advance it, even across partial AES blocks.
export function decryptSample(bytes: Uint8Array, iv: string, parts: number[], key: CryptoJS.lib.WordArray) {
  const ranges: { offset: number; size: number }[] = [];
  let offset = 0;
  if (parts.length) for (let j = 0; j < parts.length; j += 2) {
    offset += parts[j]; ranges.push({ offset, size: parts[j + 1] }); offset += parts[j + 1];
  } else ranges.push({ offset: 0, size: bytes.length });
  const encrypted = new Uint8Array(ranges.reduce((total, range) => total + range.size, 0));
  let cursor = 0;
  for (const range of ranges) { encrypted.set(bytes.subarray(range.offset, range.offset + range.size), cursor); cursor += range.size; }
  const clear = CryptoJS.AES.decrypt({ ciphertext: CryptoJS.lib.WordArray.create(encrypted) } as CryptoJS.lib.CipherParams, key,
    { iv: CryptoJS.enc.Hex.parse(iv), mode: CryptoJS.mode.CTR, padding: CryptoJS.pad.NoPadding });
  cursor = 0;
  for (const range of ranges) for (let n = 0; n < range.size; n++, cursor++) bytes[range.offset + n] = (clear.words[cursor >>> 2] >>> (24 - (cursor % 4) * 8)) & 255;
}
