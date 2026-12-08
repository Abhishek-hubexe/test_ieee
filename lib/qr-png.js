import zlib from "node:zlib";

// ============================================================================
// SERVER-SIDE ISO/IEC 18004 QR MATRIX + PNG GENERATOR (ZERO EXTERNAL DEPS)
// ============================================================================

const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
(() => {
  let x = 1;
  for (let i = 0; i < 255; i += 1) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i += 1) GF_EXP[i] = GF_EXP[i - 255];
})();

function gfMul(a, b) {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

function rsGeneratorPoly(degree) {
  let poly = [1];
  for (let i = 0; i < degree; i += 1) {
    const next = new Array(poly.length + 1).fill(0);
    const factor = GF_EXP[i];
    for (let j = 0; j < poly.length; j += 1) {
      next[j] ^= poly[j];
      next[j + 1] ^= gfMul(poly[j], factor);
    }
    poly = next;
  }
  return poly;
}

function rsComputeEC(dataBytes, ecLen) {
  const gen = rsGeneratorPoly(ecLen);
  const buf = new Array(dataBytes.length + ecLen).fill(0);
  for (let i = 0; i < dataBytes.length; i += 1) buf[i] = dataBytes[i];
  for (let i = 0; i < dataBytes.length; i += 1) {
    const coef = buf[i];
    if (coef !== 0) {
      for (let j = 0; j < gen.length; j += 1) buf[i + j] ^= gfMul(gen[j], coef);
    }
  }
  return buf.slice(dataBytes.length);
}

const VERSION_SPECS = [
  null,
  { ver: 1, size: 21, dataTotal: 16, g1Blocks: 1, g1Data: 16, g2Blocks: 0, g2Data: 0, blockEc: 10, align: [] },
  { ver: 2, size: 25, dataTotal: 28, g1Blocks: 1, g1Data: 28, g2Blocks: 0, g2Data: 0, blockEc: 16, align: [6, 18] },
  { ver: 3, size: 29, dataTotal: 44, g1Blocks: 1, g1Data: 44, g2Blocks: 0, g2Data: 0, blockEc: 26, align: [6, 22] },
  { ver: 4, size: 33, dataTotal: 64, g1Blocks: 2, g1Data: 32, g2Blocks: 0, g2Data: 0, blockEc: 18, align: [6, 26] },
  { ver: 5, size: 37, dataTotal: 86, g1Blocks: 2, g1Data: 43, g2Blocks: 0, g2Data: 0, blockEc: 24, align: [6, 30] },
  { ver: 6, size: 41, dataTotal: 108, g1Blocks: 4, g1Data: 27, g2Blocks: 0, g2Data: 0, blockEc: 16, align: [6, 34] },
  { ver: 7, size: 45, dataTotal: 124, g1Blocks: 4, g1Data: 31, g2Blocks: 0, g2Data: 0, blockEc: 18, align: [6, 22, 38] },
  { ver: 8, size: 49, dataTotal: 154, g1Blocks: 2, g1Data: 38, g2Blocks: 2, g2Data: 39, blockEc: 22, align: [6, 24, 42] },
  { ver: 9, size: 53, dataTotal: 182, g1Blocks: 3, g1Data: 36, g2Blocks: 2, g2Data: 37, blockEc: 22, align: [6, 26, 46] },
  { ver: 10, size: 57, dataTotal: 216, g1Blocks: 4, g1Data: 43, g2Blocks: 1, g2Data: 44, blockEc: 26, align: [6, 28, 50] },
];

function computeVersionBits(ver) {
  let d = ver << 12;
  const poly = 0x1f25;
  for (let i = 17; i >= 12; i -= 1) {
    if ((d >> i) & 1) d ^= poly << (i - 12);
  }
  return (ver << 12) | d;
}

function computeFormatBitsM(maskId) {
  const data = maskId & 7;
  let d = data << 10;
  const poly = 0x537;
  for (let i = 14; i >= 10; i -= 1) {
    if ((d >> i) & 1) d ^= poly << (i - 10);
  }
  return ((data << 10) | d) ^ 0x5412;
}

function encodeDataBits(bytes, spec) {
  const bits = [];
  const pushBits = (val, len) => {
    for (let i = len - 1; i >= 0; i -= 1) bits.push((val >> i) & 1);
  };
  const lenBits = spec.ver >= 10 ? 16 : 8;
  pushBits(0b0100, 4);
  pushBits(bytes.length, lenBits);
  bytes.forEach((b) => pushBits(b, 8));

  const maxBits = spec.dataTotal * 8;
  const term = Math.min(4, maxBits - bits.length);
  for (let i = 0; i < term; i += 1) bits.push(0);
  while (bits.length % 8 !== 0) bits.push(0);

  const pads = [0xec, 0x11];
  let padIdx = 0;
  while (bits.length < maxBits) {
    pushBits(pads[padIdx % 2], 8);
    padIdx += 1;
  }

  const codewords = [];
  for (let i = 0; i < bits.length; i += 8) {
    let byte = 0;
    for (let b = 0; b < 8; b += 1) byte = (byte << 1) | bits[i + b];
    codewords.push(byte);
  }
  return codewords;
}

export function buildQrMatrix(text) {
  const bytes = Array.from(Buffer.from(String(text || ""), "utf8"));
  let spec = null;
  for (let v = 1; v < VERSION_SPECS.length; v += 1) {
    const oh = VERSION_SPECS[v].ver >= 10 ? 3 : 2;
    if (bytes.length + oh <= VERSION_SPECS[v].dataTotal) {
      spec = VERSION_SPECS[v];
      break;
    }
  }
  if (!spec) spec = VERSION_SPECS[10];

  const oh = spec.ver >= 10 ? 3 : 2;
  const trimmed = bytes.slice(0, spec.dataTotal - oh);
  const dataCw = encodeDataBits(trimmed, spec);

  const dataBlocks = [];
  const ecBlocks = [];
  let offset = 0;
  for (let b = 0; b < spec.g1Blocks; b += 1) {
    const block = dataCw.slice(offset, offset + spec.g1Data);
    offset += spec.g1Data;
    dataBlocks.push(block);
    ecBlocks.push(rsComputeEC(block, spec.blockEc));
  }
  for (let b = 0; b < spec.g2Blocks; b += 1) {
    const block = dataCw.slice(offset, offset + spec.g2Data);
    offset += spec.g2Data;
    dataBlocks.push(block);
    ecBlocks.push(rsComputeEC(block, spec.blockEc));
  }

  const finalCw = [];
  for (let i = 0; i < spec.g1Data; i += 1) {
    for (let b = 0; b < dataBlocks.length; b += 1) finalCw.push(dataBlocks[b][i]);
  }
  if (spec.g2Blocks > 0) {
    for (let b = spec.g1Blocks; b < dataBlocks.length; b += 1) finalCw.push(dataBlocks[b][spec.g1Data]);
  }
  for (let i = 0; i < spec.blockEc; i += 1) {
    for (let b = 0; b < ecBlocks.length; b += 1) finalCw.push(ecBlocks[b][i]);
  }

  const size = spec.size;
  const base = Array.from({ length: size }, () => new Int8Array(size));
  const isFunc = Array.from({ length: size }, () => new Uint8Array(size));

  const setModule = (r, c, val, func) => {
    if (r < 0 || r >= size || c < 0 || c >= size) return;
    base[r][c] = val ? 1 : 0;
    if (func) isFunc[r][c] = 1;
  };

  const placeFinder = (top, left) => {
    for (let r = -1; r <= 7; r += 1) {
      for (let c = -1; c <= 7; c += 1) {
        const rr = top + r;
        const cc = left + c;
        if (rr < 0 || rr >= size || cc < 0 || cc >= size) continue;
        const inBorder = r === 0 || r === 6 || c === 0 || c === 6;
        const inCenter = r >= 2 && r <= 4 && c >= 2 && c <= 4;
        const inside = r >= 0 && r <= 6 && c >= 0 && c <= 6;
        setModule(rr, cc, inside && (inBorder || inCenter), true);
      }
    }
  };

  placeFinder(0, 0);
  placeFinder(0, size - 7);
  placeFinder(size - 7, 0);

  if (spec.align.length) {
    for (const ar of spec.align) {
      for (const ac of spec.align) {
        if ((ar < 10 && ac < 10) || (ar < 10 && ac > size - 10) || (ar > size - 10 && ac < 10)) continue;
        for (let r = -2; r <= 2; r += 1) {
          for (let c = -2; c <= 2; c += 1) {
            const on = Math.abs(r) === 2 || Math.abs(c) === 2 || (r === 0 && c === 0);
            setModule(ar + r, ac + c, on, true);
          }
        }
      }
    }
  }

  for (let i = 8; i < size - 8; i += 1) {
    setModule(6, i, i % 2 === 0, true);
    setModule(i, 6, i % 2 === 0, true);
  }
  setModule(size - 8, 8, 1, true);

  for (let i = 0; i < 9; i += 1) {
    if (i !== 6) {
      isFunc[8][i] = 1;
      isFunc[i][8] = 1;
    }
  }
  for (let i = 0; i < 8; i += 1) {
    isFunc[8][size - 1 - i] = 1;
    if (i < 7) isFunc[size - 1 - i][8] = 1;
  }

  if (spec.ver >= 7) {
    const vbits = computeVersionBits(spec.ver);
    for (let i = 0; i < 18; i += 1) {
      const bit = (vbits >> i) & 1;
      const a = Math.floor(i / 3);
      const b = size - 11 + (i % 3);
      setModule(a, b, bit, true);
      setModule(b, a, bit, true);
    }
  }

  let bitIdx = 0;
  const totalBits = finalCw.length * 8;
  let upward = true;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let step = 0; step < size; step += 1) {
      const r = upward ? size - 1 - step : step;
      for (let k = 0; k < 2; k += 1) {
        const c = right - k;
        if (isFunc[r][c] === 0) {
          let bit = 0;
          if (bitIdx < totalBits) {
            bit = (finalCw[bitIdx >> 3] >> (7 - (bitIdx & 7))) & 1;
            bitIdx += 1;
          }
          base[r][c] = bit;
        }
      }
    }
    upward = !upward;
  }

  const applyMaskAndFormat = (maskId) => {
    const m = base.map((row) => Int8Array.from(row));
    for (let r = 0; r < size; r += 1) {
      for (let c = 0; c < size; c += 1) {
        if (isFunc[r][c] === 0) {
          let invert = false;
          if (maskId === 0) invert = (r + c) % 2 === 0;
          else if (maskId === 1) invert = r % 2 === 0;
          else if (maskId === 2) invert = c % 3 === 0;
          else if (maskId === 3) invert = (r + c) % 3 === 0;
          else if (maskId === 4) invert = (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0;
          else if (maskId === 5) invert = ((r * c) % 2) + ((r * c) % 3) === 0;
          else if (maskId === 6) invert = (((r * c) % 2) + ((r * c) % 3)) % 2 === 0;
          else invert = (((r + c) % 2) + ((r * c) % 3)) % 2 === 0;
          if (invert) m[r][c] ^= 1;
        }
      }
    }
    const fmt = computeFormatBitsM(maskId);
    for (let i = 0; i < 15; i += 1) {
      const bit = (fmt >> i) & 1;
      if (i < 6) m[i][8] = bit;
      else if (i < 8) m[i + 1][8] = bit;
      else m[size - 15 + i][8] = bit;
      if (i < 8) m[8][size - 1 - i] = bit;
      else if (i < 9) m[8][15 - i] = bit;
      else m[8][14 - i] = bit;
    }
    return m;
  };

  const scorePenalty = (m) => {
    let penalty = 0;
    for (let r = 0; r < size; r += 1) {
      let run = 1;
      for (let c = 1; c < size; c += 1) {
        if (m[r][c] === m[r][c - 1]) {
          run += 1;
          if (run === 5) penalty += 3;
          else if (run > 5) penalty += 1;
        } else run = 1;
      }
    }
    for (let c = 0; c < size; c += 1) {
      let run = 1;
      for (let r = 1; r < size; r += 1) {
        if (m[r][c] === m[r - 1][c]) {
          run += 1;
          if (run === 5) penalty += 3;
          else if (run > 5) penalty += 1;
        } else run = 1;
      }
    }
    return penalty;
  };

  let bestMat = null;
  let bestScore = Infinity;
  for (let mask = 0; mask < 8; mask += 1) {
    const cand = applyMaskAndFormat(mask);
    const s = scorePenalty(cand);
    if (s < bestScore) {
      bestScore = s;
      bestMat = cand;
    }
  }
  return bestMat;
}

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const tag = Buffer.from(type, "ascii");
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([tag, data])), 0);
  return Buffer.concat([len, tag, data, crc]);
}

export function qrTokenPngBuffer(text, targetPx = 280) {
  const mat = buildQrMatrix(text);
  const quiet = 4;
  const modules = mat.length + quiet * 2;
  const scale = Math.max(4, Math.floor(targetPx / modules));
  const dim = modules * scale;
  const stride = dim + 1; // 8-bit grayscale + filter byte 0 per row
  const raw = Buffer.alloc(dim * stride, 255);

  for (let y = 0; y < dim; y += 1) {
    const rowOff = y * stride;
    raw[rowOff] = 0; // filter none
    const mr = Math.floor(y / scale) - quiet;
    if (mr < 0 || mr >= mat.length) continue;
    for (let x = 0; x < dim; x += 1) {
      const mc = Math.floor(x / scale) - quiet;
      if (mc >= 0 && mc < mat.length && mat[mr][mc] === 1) {
        raw[rowOff + 1 + x] = 8; // #080808 dark module
      }
    }
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(dim, 0);
  ihdr.writeUInt32BE(dim, 4);
  ihdr[8] = 8; // bit depth 8
  ihdr[9] = 0; // grayscale
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const idat = zlib.deflateSync(raw);

  return Buffer.concat([
    sig,
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", idat),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}
