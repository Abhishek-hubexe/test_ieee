/**
 * ============================================================================
 * ZERO-DEPENDENCY ISO/IEC 18004 QR CODE GENERATOR (Byte Mode, Level M)
 * Supports Versions 1–6 (up to 106 UTF-8 bytes) with full Reed-Solomon EC,
 * alignment patterns, 8-mask penalty evaluation, and Canvas rendering.
 * ============================================================================
 */
(function () {
  "use strict";

  // GF(256) tables with primitive polynomial 0x11D (285)
  const GF_EXP = new Uint8Array(512);
  const GF_LOG = new Uint8Array(256);
  (function initGalois() {
    let x = 1;
    for (let i = 0; i < 255; i += 1) {
      GF_EXP[i] = x;
      GF_LOG[x] = i;
      x <<= 1;
      if (x & 0x100) x ^= 0x11d;
    }
    for (let i = 255; i < 512; i += 1) {
      GF_EXP[i] = GF_EXP[i - 255];
    }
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
        for (let j = 0; j < gen.length; j += 1) {
          buf[i + j] ^= gfMul(gen[j], coef);
        }
      }
    }
    return buf.slice(dataBytes.length);
  }

  // ISO/IEC 18004 Table for Error Correction Level M (00) Versions 1..6
  const VERSION_SPECS = [
    null,
    { size: 21, dataTotal: 16, blocks: 1, blockData: 16, blockEc: 10, align: [] },
    { size: 25, dataTotal: 28, blocks: 1, blockData: 28, blockEc: 16, align: [6, 18] },
    { size: 29, dataTotal: 44, blocks: 1, blockData: 44, blockEc: 26, align: [6, 22] },
    { size: 33, dataTotal: 64, blocks: 2, blockData: 32, blockEc: 18, align: [6, 26] },
    { size: 37, dataTotal: 86, blocks: 2, blockData: 43, blockEc: 24, align: [6, 30] },
    { size: 41, dataTotal: 108, blocks: 4, blockData: 27, blockEc: 16, align: [6, 34] },
  ];

  // Compute exact ISO/IEC 18004 15-bit format word for EC Level M (00) and Mask 0..7
  function computeFormatBitsM(maskId) {
    const data = maskId & 7; // EC level M = 0b00, so (00 << 3) | maskId
    let d = data << 10;
    const poly = 0x537; // x^10 + x^8 + x^5 + x^4 + x^2 + x + 1
    for (let i = 14; i >= 10; i -= 1) {
      if ((d >> i) & 1) d ^= poly << (i - 10);
    }
    return ((data << 10) | d) ^ 0x5412;
  }

  function toUtf8Bytes(str) {
    if (typeof TextEncoder !== "undefined") {
      return Array.from(new TextEncoder().encode(str));
    }
    const out = [];
    for (let i = 0; i < str.length; i += 1) {
      out.push(str.charCodeAt(i) & 0xff);
    }
    return out;
  }

  function encodeDataBits(bytes, spec) {
    const bits = [];
    const pushBits = (val, len) => {
      for (let i = len - 1; i >= 0; i -= 1) bits.push((val >> i) & 1);
    };

    // Byte mode indicator (0100) + 8-bit character count (Versions 1..9)
    pushBits(0b0100, 4);
    pushBits(bytes.length, 8);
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

  function interleaveBlocks(codewords, spec) {
    const dataBlocks = [];
    const ecBlocks = [];
    let offset = 0;
    for (let b = 0; b < spec.blocks; b += 1) {
      const blk = codewords.slice(offset, offset + spec.blockData);
      offset += spec.blockData;
      dataBlocks.push(blk);
      ecBlocks.push(rsComputeEC(blk, spec.blockEc));
    }

    const result = [];
    for (let i = 0; i < spec.blockData; i += 1) {
      for (let b = 0; b < spec.blocks; b += 1) result.push(dataBlocks[b][i]);
    }
    for (let i = 0; i < spec.blockEc; i += 1) {
      for (let b = 0; b < spec.blocks; b += 1) result.push(ecBlocks[b][i]);
    }
    return result;
  }

  function createMatrix(size) {
    return Array.from({ length: size }, () => new Int8Array(size).fill(-1));
  }

  function placeFinder(mat, isFunc, row, col) {
    for (let r = -1; r <= 7; r += 1) {
      for (let c = -1; c <= 7; c += 1) {
        const rr = row + r;
        const cc = col + c;
        if (rr < 0 || rr >= mat.length || cc < 0 || cc >= mat.length) continue;
        const inOuter = r >= 0 && r <= 6 && c >= 0 && c <= 6;
        const onBorder = r === 0 || r === 6 || c === 0 || c === 6;
        const inCenter = r >= 2 && r <= 4 && c >= 2 && c <= 4;
        mat[rr][cc] = inOuter && (onBorder || inCenter) ? 1 : 0;
        isFunc[rr][cc] = 1;
      }
    }
  }

  function placeAlignment(mat, isFunc, cy, cx) {
    for (let r = -2; r <= 2; r += 1) {
      for (let c = -2; c <= 2; c += 1) {
        const val = Math.abs(r) === 2 || Math.abs(c) === 2 || (r === 0 && c === 0) ? 1 : 0;
        mat[cy + r][cx + c] = val;
        isFunc[cy + r][cx + c] = 1;
      }
    }
  }

  function buildQrMatrix(text) {
    const bytes = toUtf8Bytes(text);
    let version = -1;
    for (let v = 1; v < VERSION_SPECS.length; v += 1) {
      // 4 mode bits + 8 count bits + 4 terminator bits = 2 overhead bytes
      if (bytes.length + 2 <= VERSION_SPECS[v].dataTotal) {
        version = v;
        break;
      }
    }
    if (version === -1) {
      throw new Error("QR payload exceeds Version 6 capacity");
    }

    const spec = VERSION_SPECS[version];
    const size = spec.size;
    const dataCw = encodeDataBits(bytes, spec);
    const finalCw = interleaveBlocks(dataCw, spec);

    const base = createMatrix(size);
    const isFunc = createMatrix(size).map((r) => r.fill(0));

    placeFinder(base, isFunc, 0, 0);
    placeFinder(base, isFunc, 0, size - 7);
    placeFinder(base, isFunc, size - 7, 0);

    // Alignment patterns
    const pos = spec.align;
    for (let i = 0; i < pos.length; i += 1) {
      for (let j = 0; j < pos.length; j += 1) {
        if (isFunc[pos[i]][pos[j]] === 0) {
          placeAlignment(base, isFunc, pos[i], pos[j]);
        }
      }
    }

    // Timing patterns
    for (let i = 8; i < size - 8; i += 1) {
      const bit = i % 2 === 0 ? 1 : 0;
      if (isFunc[6][i] === 0) { base[6][i] = bit; isFunc[6][i] = 1; }
      if (isFunc[i][6] === 0) { base[i][6] = bit; isFunc[i][6] = 1; }
    }

    // Dark module & reserve format info areas
    base[size - 8][8] = 1;
    isFunc[size - 8][8] = 1;
    for (let i = 0; i <= 8; i += 1) {
      if (isFunc[8][i] === 0) isFunc[8][i] = 1;
      if (isFunc[i][8] === 0) isFunc[i][8] = 1;
    }
    for (let i = size - 8; i < size; i += 1) {
      if (isFunc[8][i] === 0) isFunc[8][i] = 1;
      if (isFunc[i][8] === 0) isFunc[i][8] = 1;
    }

    // Place data bits in zig-zag columns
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

    function applyMaskAndFormat(maskId) {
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
        // Vertical copy
        if (i < 6) m[i][8] = bit;
        else if (i < 8) m[i + 1][8] = bit;
        else m[size - 15 + i][8] = bit;
        // Horizontal copy
        if (i < 8) m[8][size - 1 - i] = bit;
        else if (i < 9) m[8][15 - i] = bit;
        else m[8][14 - i] = bit;
      }
      return m;
    }

    function scorePenalty(m) {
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
      for (let r = 0; r < size - 1; r += 1) {
        for (let c = 0; c < size - 1; c += 1) {
          const sum = m[r][c] + m[r][c + 1] + m[r + 1][c] + m[r + 1][c + 1];
          if (sum === 0 || sum === 4) penalty += 3;
        }
      }
      return penalty;
    }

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

  function drawToCanvas(canvas, text, pxSize) {
    if (!canvas) return;
    const mat = buildQrMatrix(text);
    const quiet = 4;
    const totalModules = mat.length + quiet * 2;
    const scale = Math.max(2, Math.floor((pxSize || 220) / totalModules));
    const dim = totalModules * scale;
    canvas.width = dim;
    canvas.height = dim;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    ctx.fillStyle = "#FFFFFF";
    ctx.fillRect(0, 0, dim, dim);

    ctx.fillStyle = "#080808";
    for (let r = 0; r < mat.length; r += 1) {
      for (let c = 0; c < mat.length; c += 1) {
        if (mat[r][c] === 1) {
          ctx.fillRect((c + quiet) * scale, (r + quiet) * scale, scale, scale);
        }
      }
    }
  }

  window.QRCodeGen = {
    buildMatrix: buildQrMatrix,
    drawToCanvas: drawToCanvas,
  };
})();
