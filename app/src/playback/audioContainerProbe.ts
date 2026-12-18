/**
 * Container-level audio stream verification (FLAC, MP4/M4A CMAF, RIFF/WAV, MPEG).
 * Never trusts text labels like "LOSSLESS" — inspects actual binary container headers and boxes.
 */

export type ProbedContainerKind = 'flac' | 'mp4' | 'wav' | 'mp3' | 'ogg' | 'unknown';

export interface AudioContainerProbeResult {
  valid: boolean;
  lossless: boolean;
  container: ProbedContainerKind;
  codec: string | null;
  sampleRateHz: number | null;
  bitDepth: number | null;
  channels: number | null;
  isFloat: boolean;
  reason: string;
}

interface BmffBox {
  type: string;
  start: number;
  content: number;
  end: number;
}

const UNKNOWN_RESULT: AudioContainerProbeResult = {
  valid: false,
  lossless: false,
  container: 'unknown',
  codec: null,
  sampleRateHz: null,
  bitDepth: null,
  channels: null,
  isFloat: false,
  reason: 'unverified container format',
};

function ascii(bytes: Uint8Array, start: number, len: number): string {
  let out = '';
  const end = Math.min(bytes.byteLength, start + len);
  for (let i = start; i < end; i++) {
    out += String.fromCharCode(bytes[i]!);
  }
  return out;
}

function readU16BE(b: Uint8Array, at: number): number {
  return ((b[at]! & 0xff) << 8) | (b[at + 1]! & 0xff);
}

function readU16LE(b: Uint8Array, at: number): number {
  return (b[at]! & 0xff) | ((b[at + 1]! & 0xff) << 8);
}

function readU32BE(b: Uint8Array, at: number): number {
  return (
    ((b[at]! & 0xff) * 0x01000000) +
    (((b[at + 1]! & 0xff) << 16) | ((b[at + 2]! & 0xff) << 8) | (b[at + 3]! & 0xff))
  ) >>> 0;
}

function readU32LE(b: Uint8Array, at: number): number {
  return (
    (b[at]! & 0xff) |
    ((b[at + 1]! & 0xff) << 8) |
    ((b[at + 2]! & 0xff) << 16) |
    ((b[at + 3]! & 0xff) << 24)
  ) >>> 0;
}

/**
 * Extracts sample rate, channels, and exact bit depth from a 34-byte FLAC STREAMINFO body.
 * Precedence critical: `(((b12 & 0x01) << 4) | (b13 >> 4)) + 1` so 5-bit `31` decodes as `32`.
 */
export function parseFlacStreamInfo(info: Uint8Array): { sampleRateHz: number; channels: number; bitDepth: number } | null {
  if (info.byteLength < 34) return null;
  const b10 = info[10]! & 0xff;
  const b11 = info[11]! & 0xff;
  const b12 = info[12]! & 0xff;
  const b13 = info[13]! & 0xff;
  const sampleRateHz = (b10 << 12) | (b11 << 4) | (b12 >> 4);
  const channels = ((b12 >> 1) & 0x07) + 1;
  const bitDepth = ((((b12 & 0x01) << 4) | (b13 >> 4)) >>> 0) + 1;
  if (sampleRateHz <= 0 || channels <= 0 || bitDepth < 4 || bitDepth > 32) return null;
  return { sampleRateHz, channels, bitDepth };
}

function parseFlacMetadataBlocks(bytes: Uint8Array, startAt: number): { sampleRateHz: number; channels: number; bitDepth: number } | null {
  let pos = startAt;
  while (pos + 4 <= bytes.byteLength) {
    const header = bytes[pos]! & 0xff;
    const isLast = (header & 0x80) !== 0;
    const blockType = header & 0x7f;
    const len = ((bytes[pos + 1]! & 0xff) << 16) | ((bytes[pos + 2]! & 0xff) << 8) | (bytes[pos + 3]! & 0xff);
    pos += 4;
    if (pos + len > bytes.byteLength) break;
    if (blockType === 0) {
      const parsed = parseFlacStreamInfo(bytes.subarray(pos, pos + len));
      if (parsed) return parsed;
    }
    pos += len;
    if (isLast) break;
  }
  return null;
}

function probeRawFlac(bytes: Uint8Array, offset: number): AudioContainerProbeResult {
  const info = parseFlacMetadataBlocks(bytes, offset + 4);
  if (!info) {
    return {
      valid: true,
      lossless: false,
      container: 'flac',
      codec: 'flac',
      sampleRateHz: null,
      bitDepth: null,
      channels: null,
      isFloat: false,
      reason: 'unknown source bit depth',
    };
  }
  return {
    valid: true,
    lossless: true,
    container: 'flac',
    codec: 'flac',
    sampleRateHz: info.sampleRateHz,
    bitDepth: info.bitDepth,
    channels: info.channels,
    isFloat: false,
    reason: '',
  };
}

function listBmffBoxes(bytes: Uint8Array, start: number, end: number): BmffBox[] {
  const out: BmffBox[] = [];
  let pos = start;
  const limit = Math.min(bytes.byteLength, end);
  while (pos + 8 <= limit) {
    const size32 = readU32BE(bytes, pos);
    const type = ascii(bytes, pos + 4, 4);
    let headerSize = 8;
    let boxSize = size32;
    if (size32 === 1) {
      if (pos + 16 > limit) break;
      const hi = readU32BE(bytes, pos + 8);
      const lo = readU32BE(bytes, pos + 12);
      boxSize = hi * 0x1_0000_0000 + lo;
      headerSize = 16;
    } else if (size32 === 0) {
      boxSize = limit - pos;
    }
    if (!Number.isFinite(boxSize) || boxSize < headerSize) break;
    const boxEnd = Math.min(limit, pos + boxSize);
    out.push({ type, start: pos, content: pos + headerSize, end: boxEnd });
    if (boxEnd <= pos) break;
    pos = boxEnd;
  }
  return out;
}

function findBmffPath(bytes: Uint8Array, path: string[]): BmffBox | null {
  let start = 0;
  let end = bytes.byteLength;
  let current: BmffBox | null = null;
  for (const name of path) {
    current = listBmffBoxes(bytes, start, end).find((b) => b.type === name) ?? null;
    if (!current) return null;
    start = current.content;
    end = current.end;
  }
  return current;
}

const KNOWN_BMFF_TOP_BOXES = new Set(['ftyp', 'styp', 'free', 'skip', 'wide', 'moov', 'moof', 'mdat', 'sidx']);

function probeMp4(bytes: Uint8Array): AudioContainerProbeResult {
  const stsd = findBmffPath(bytes, ['moov', 'trak', 'mdia', 'minf', 'stbl', 'stsd']);
  if (!stsd || stsd.content + 8 > stsd.end) {
    return { ...UNKNOWN_RESULT, valid: false, container: 'mp4', reason: 'MP4 missing sample description' };
  }

  const entries = listBmffBoxes(bytes, stsd.content + 8, stsd.end);
  const entry = entries[0];
  if (!entry || entry.content + 28 > entry.end) {
    return { ...UNKNOWN_RESULT, valid: false, container: 'mp4', reason: 'MP4 missing audio sample entry' };
  }

  const entryChannels = readU16BE(bytes, entry.content + 16);
  const entrySampleSize = readU16BE(bytes, entry.content + 18);
  const entrySampleRate = readU16BE(bytes, entry.content + 24);
  const subBoxes = listBmffBoxes(bytes, entry.content + 28, entry.end);

  if (entry.type === 'fLaC') {
    const dfla = subBoxes.find((b) => b.type === 'dfLa');
    const info = dfla && dfla.content + 4 < dfla.end ? parseFlacMetadataBlocks(bytes, dfla.content + 4) : null;
    if (!info) {
      return {
        valid: true,
        lossless: false,
        container: 'mp4',
        codec: 'flac',
        sampleRateHz: entrySampleRate || null,
        bitDepth: null,
        channels: entryChannels || null,
        isFloat: false,
        reason: 'unknown source bit depth',
      };
    }
    return {
      valid: true,
      lossless: true,
      container: 'mp4',
      codec: 'flac',
      sampleRateHz: info.sampleRateHz,
      bitDepth: info.bitDepth,
      channels: info.channels,
      isFloat: false,
      reason: '',
    };
  }

  if (entry.type === 'alac') {
    const alacBox = subBoxes.find((b) => b.type === 'alac');
    // ALAC sub-box has 4-byte FullBox version/flags + 24-byte ALACSpecificConfig
    if (alacBox && alacBox.content + 28 <= alacBox.end) {
      const cfg = alacBox.content + 4;
      const bitDepth = bytes[cfg + 5]! & 0xff;
      const channels = bytes[cfg + 9]! & 0xff;
      const sampleRateHz = readU32BE(bytes, cfg + 20);
      if (bitDepth > 0 && bitDepth <= 32 && channels > 0 && sampleRateHz > 0) {
        return {
          valid: true,
          lossless: true,
          container: 'mp4',
          codec: 'alac',
          sampleRateHz,
          bitDepth,
          channels,
          isFloat: false,
          reason: '',
        };
      }
    }
    return {
      valid: true,
      lossless: false,
      container: 'mp4',
      codec: 'alac',
      sampleRateHz: entrySampleRate || null,
      bitDepth: null,
      channels: entryChannels || null,
      isFloat: false,
      reason: 'unknown source bit depth',
    };
  }

  if (entry.type === 'lpcm' || entry.type === 'sowt' || entry.type === 'twos') {
    return {
      valid: true,
      lossless: true,
      container: 'mp4',
      codec: 'pcm',
      sampleRateHz: entrySampleRate || null,
      bitDepth: entrySampleSize || null,
      channels: entryChannels || null,
      isFloat: false,
      reason: entrySampleSize ? '' : 'unknown source bit depth',
    };
  }

  const lossyCodecMap: Record<string, string> = {
    mp4a: 'aac',
    'ec-3': 'eac3',
    'ac-3': 'ac3',
    Opus: 'opus',
  };
  const lossyCodec = lossyCodecMap[entry.type] ?? entry.type.toLowerCase();
  return {
    valid: true,
    lossless: false,
    container: 'mp4',
    codec: lossyCodec,
    sampleRateHz: entrySampleRate || null,
    bitDepth: null,
    channels: entryChannels || null,
    isFloat: false,
    reason: 'lossy source',
  };
}

function probeWav(bytes: Uint8Array): AudioContainerProbeResult {
  if (bytes.byteLength < 12 || ascii(bytes, 0, 4) !== 'RIFF' || ascii(bytes, 8, 4) !== 'WAVE') {
    return UNKNOWN_RESULT;
  }
  let pos = 12;
  while (pos + 8 <= bytes.byteLength) {
    const chunkId = ascii(bytes, pos, 4);
    const chunkSize = readU32LE(bytes, pos + 4);
    const dataStart = pos + 8;
    const nextPos = dataStart + chunkSize + (chunkSize & 1);
    if (chunkId === 'fmt ' && chunkSize >= 16 && dataStart + 16 <= bytes.byteLength) {
      let formatTag = readU16LE(bytes, dataStart);
      const channels = readU16LE(bytes, dataStart + 2);
      const sampleRateHz = readU32LE(bytes, dataStart + 4);
      const bitsPerSample = readU16LE(bytes, dataStart + 14);
      let validBits = bitsPerSample;
      let isFloat = formatTag === 3;
      if (formatTag === 0xfffe && chunkSize >= 40 && dataStart + 40 <= bytes.byteLength) {
        const wValid = readU16LE(bytes, dataStart + 18);
        if (wValid > 0 && wValid <= bitsPerSample) validBits = wValid;
        const subFmt = readU32LE(bytes, dataStart + 24);
        isFloat = subFmt === 3;
        formatTag = subFmt === 1 || subFmt === 3 ? subFmt : 0;
      }
      const isPcmOrFloat = formatTag === 1 || formatTag === 3;
      return {
        valid: true,
        lossless: isPcmOrFloat && validBits > 0,
        container: 'wav',
        codec: isPcmOrFloat ? 'pcm' : null,
        sampleRateHz: sampleRateHz || null,
        bitDepth: validBits || null,
        channels: channels || null,
        isFloat,
        reason: isPcmOrFloat ? '' : 'lossy WAV compression',
      };
    }
    if (nextPos <= pos) break;
    pos = nextPos;
  }
  return { ...UNKNOWN_RESULT, valid: false, container: 'wav', reason: 'WAV missing fmt chunk' };
}

function skipId3v2Offset(bytes: Uint8Array): number {
  if (bytes.byteLength < 10 || ascii(bytes, 0, 3) !== 'ID3') return 0;
  const tagSize =
    ((bytes[6]! & 0x7f) << 21) |
    ((bytes[7]! & 0x7f) << 14) |
    ((bytes[8]! & 0x7f) << 7) |
    (bytes[9]! & 0x7f);
  const total = 10 + tagSize;
  return total < bytes.byteLength ? total : 0;
}

/**
 * Probes encoded audio bytes strictly from container headers and sample entry boxes.
 */
export function probeAudioContainerBytes(bytes: Uint8Array): AudioContainerProbeResult {
  if (!bytes || bytes.byteLength < 4) return UNKNOWN_RESULT;

  const id3Skip = skipId3v2Offset(bytes);
  if (id3Skip + 4 <= bytes.byteLength && ascii(bytes, id3Skip, 4) === 'fLaC') {
    return probeRawFlac(bytes, id3Skip);
  }
  if (ascii(bytes, 0, 4) === 'fLaC') {
    return probeRawFlac(bytes, 0);
  }
  if (bytes.byteLength >= 12 && ascii(bytes, 0, 4) === 'RIFF' && ascii(bytes, 8, 4) === 'WAVE') {
    return probeWav(bytes);
  }
  if (bytes.byteLength >= 8 && KNOWN_BMFF_TOP_BOXES.has(ascii(bytes, 4, 4))) {
    return probeMp4(bytes);
  }
  if (ascii(bytes, 0, 4) === 'OggS') {
    return {
      valid: true,
      lossless: false,
      container: 'ogg',
      codec: 'vorbis',
      sampleRateHz: null,
      bitDepth: null,
      channels: null,
      isFloat: false,
      reason: 'lossy source',
    };
  }
  if (id3Skip > 0 || (bytes[0] === 0xff && (bytes[1]! & 0xe0) === 0xe0)) {
    return {
      valid: true,
      lossless: false,
      container: 'mp3',
      codec: 'mp3',
      sampleRateHz: null,
      bitDepth: null,
      channels: null,
      isFloat: false,
      reason: 'lossy source',
    };
  }
  return UNKNOWN_RESULT;
}
