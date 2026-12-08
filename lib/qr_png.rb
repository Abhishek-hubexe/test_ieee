# frozen_string_literal: true

require "zlib"
require "base64"

# =============================================================================
# ZERO-DEPENDENCY ISO/IEC 18004 QR CODE + PNG ENCODER (Versions 1..10, Level M)
# =============================================================================
module QrPng
  GF_EXP = Array.new(512, 0)
  GF_LOG = Array.new(256, 0)

  x = 1
  255.times do |i|
    GF_EXP[i] = x
    GF_LOG[x] = i
    x <<= 1
    x ^= 0x11D if (x & 0x100) != 0
  end
  (255...512).each { |i| GF_EXP[i] = GF_EXP[i - 255] }

  VERSION_SPECS = [
    nil,
    { ver: 1, size: 21, data_total: 16, g1_blocks: 1, g1_data: 16, g2_blocks: 0, g2_data: 0, block_ec: 10, align: [] },
    { ver: 2, size: 25, data_total: 28, g1_blocks: 1, g1_data: 28, g2_blocks: 0, g2_data: 0, block_ec: 16, align: [6, 18] },
    { ver: 3, size: 29, data_total: 44, g1_blocks: 1, g1_data: 44, g2_blocks: 0, g2_data: 0, block_ec: 26, align: [6, 22] },
    { ver: 4, size: 33, data_total: 64, g1_blocks: 2, g1_data: 32, g2_blocks: 0, g2_data: 0, block_ec: 18, align: [6, 26] },
    { ver: 5, size: 37, data_total: 86, g1_blocks: 2, g1_data: 43, g2_blocks: 0, g2_data: 0, block_ec: 24, align: [6, 30] },
    { ver: 6, size: 41, data_total: 108, g1_blocks: 4, g1_data: 27, g2_blocks: 0, g2_data: 0, block_ec: 16, align: [6, 34] },
    { ver: 7, size: 45, data_total: 124, g1_blocks: 4, g1_data: 31, g2_blocks: 0, g2_data: 0, block_ec: 18, align: [6, 22, 38] },
    { ver: 8, size: 49, data_total: 154, g1_blocks: 2, g1_data: 38, g2_blocks: 2, g2_data: 39, block_ec: 22, align: [6, 24, 42] },
    { ver: 9, size: 53, data_total: 182, g1_blocks: 3, g1_data: 36, g2_blocks: 2, g2_data: 37, block_ec: 22, align: [6, 26, 46] },
    { ver: 10, size: 57, data_total: 216, g1_blocks: 4, g1_data: 43, g2_blocks: 1, g2_data: 44, block_ec: 26, align: [6, 28, 50] }
  ].freeze

  module_function

  def compute_version_bits(ver)
    d = ver << 12
    poly = 0x1F25
    17.downto(12) do |i|
      d ^= (poly << (i - 12)) if ((d >> i) & 1) == 1
    end
    (ver << 12) | d
  end

  def gf_mul(a, b)
    return 0 if a.zero? || b.zero?

    GF_EXP[GF_LOG[a] + GF_LOG[b]]
  end

  def rs_generator_poly(degree)
    poly = [1]
    degree.times do |i|
      next_p = Array.new(poly.length + 1, 0)
      factor = GF_EXP[i]
      poly.each_with_index do |coef, j|
        next_p[j] ^= coef
        next_p[j + 1] ^= gf_mul(coef, factor)
      end
      poly = next_p
    end
    poly
  end

  def rs_compute_ec(data_bytes, ec_len)
    gen = rs_generator_poly(ec_len)
    buf = data_bytes + Array.new(ec_len, 0)
    data_bytes.length.times do |i|
      coef = buf[i]
      next if coef.zero?

      gen.each_with_index { |g, j| buf[i + j] ^= gf_mul(g, coef) }
    end
    buf.drop(data_bytes.length)
  end

  def compute_format_bits_m(mask_id)
    data = mask_id & 7
    d = data << 10
    poly = 0x537
    14.downto(10) do |i|
      d ^= (poly << (i - 10)) if ((d >> i) & 1) == 1
    end
    ((data << 10) | d) ^ 0x5412
  end

  def encode_data_bits(bytes, spec)
    bits = []
    push_bits = lambda do |val, len|
      (len - 1).downto(0) { |i| bits << ((val >> i) & 1) }
    end
    len_bits = spec[:ver] >= 10 ? 16 : 8
    push_bits.call(0b0100, 4)
    push_bits.call(bytes.length, len_bits)
    bytes.each { |b| push_bits.call(b, 8) }

    max_bits = spec[:data_total] * 8
    [4, max_bits - bits.length].min.times { bits << 0 }
    bits << 0 until (bits.length % 8).zero?

    pads = [0xEC, 0x11]
    pad_idx = 0
    while bits.length < max_bits
      push_bits.call(pads[pad_idx % 2], 8)
      pad_idx += 1
    end

    bits.each_slice(8).map do |chunk|
      chunk.reduce(0) { |acc, b| (acc << 1) | b }
    end
  end

  def build_matrix(text)
    bytes = text.to_s.b.bytes
    spec = VERSION_SPECS[1..10].find do |s|
      oh = s[:ver] >= 10 ? 3 : 2
      bytes.length + oh <= s[:data_total]
    end || VERSION_SPECS[10]
    oh = spec[:ver] >= 10 ? 3 : 2
    trimmed = bytes.first(spec[:data_total] - oh)
    data_cw = encode_data_bits(trimmed, spec)

    data_blocks = []
    ec_blocks = []
    offset = 0
    spec[:g1_blocks].times do
      blk = data_cw.slice(offset, spec[:g1_data])
      offset += spec[:g1_data]
      data_blocks << blk
      ec_blocks << rs_compute_ec(blk, spec[:block_ec])
    end
    spec[:g2_blocks].times do
      blk = data_cw.slice(offset, spec[:g2_data])
      offset += spec[:g2_data]
      data_blocks << blk
      ec_blocks << rs_compute_ec(blk, spec[:block_ec])
    end

    final_cw = []
    spec[:g1_data].times { |i| data_blocks.each { |blk| final_cw << blk[i] } }
    if spec[:g2_blocks] > 0
      (spec[:g1_blocks]...data_blocks.length).each { |b| final_cw << data_blocks[b][spec[:g1_data]] }
    end
    spec[:block_ec].times { |i| ec_blocks.each { |ec| final_cw << ec[i] } }

    size = spec[:size]
    base = Array.new(size) { Array.new(size, 0) }
    is_func = Array.new(size) { Array.new(size, false) }

    set_mod = lambda do |r, c, val, func|
      return if r < 0 || r >= size || c < 0 || c >= size

      base[r][c] = val ? 1 : 0
      is_func[r][c] = true if func
    end

    place_finder = lambda do |top, left|
      (-1..7).each do |r|
        (-1..7).each do |c|
          rr = top + r
          cc = left + c
          next if rr < 0 || rr >= size || cc < 0 || cc >= size

          inside = r.between?(0, 6) && c.between?(0, 6)
          on = inside && (r.zero? || r == 6 || c.zero? || c == 6 || (r.between?(2, 4) && c.between?(2, 4)))
          set_mod.call(rr, cc, on, true)
        end
      end
    end

    place_finder.call(0, 0)
    place_finder.call(0, size - 7)
    place_finder.call(size - 7, 0)

    spec[:align].each do |ar|
      spec[:align].each do |ac|
        next if (ar < 10 && ac < 10) || (ar < 10 && ac > size - 10) || (ar > size - 10 && ac < 10)

        (-2..2).each do |r|
          (-2..2).each do |c|
            on = r.abs == 2 || c.abs == 2 || (r.zero? && c.zero?)
            set_mod.call(ar + r, ac + c, on, true)
          end
        end
      end
    end

    (8...(size - 8)).each do |i|
      set_mod.call(6, i, i.even?, true)
      set_mod.call(i, 6, i.even?, true)
    end
    set_mod.call(size - 8, 8, true, true)

    9.times do |i|
      next if i == 6

      is_func[8][i] = true
      is_func[i][8] = true
    end
    8.times do |i|
      is_func[8][size - 1 - i] = true
      is_func[size - 1 - i][8] = true if i < 7
    end

    if spec[:ver] >= 7
      vbits = compute_version_bits(spec[:ver])
      18.times do |i|
        bit = ((vbits >> i) & 1) == 1
        a = i / 3
        b = size - 11 + (i % 3)
        set_mod.call(a, b, bit, true)
        set_mod.call(b, a, bit, true)
      end
    end

    bit_idx = 0
    total_bits = final_cw.length * 8
    upward = true
    right = size - 1
    while right >= 1
      right = 5 if right == 6
      size.times do |step|
        r = upward ? size - 1 - step : step
        2.times do |k|
          c = right - k
          next if is_func[r][c]

          bit = 0
          if bit_idx < total_bits
            bit = (final_cw[bit_idx >> 3] >> (7 - (bit_idx & 7))) & 1
            bit_idx += 1
          end
          base[r][c] = bit
        end
      end
      upward = !upward
      right -= 2
    end

    best_mat = nil
    best_score = Float::INFINITY

    8.times do |mask|
      m = base.map(&:dup)
      size.times do |r|
        size.times do |c|
          next if is_func[r][c]

          inv = case mask
                when 0 then ((r + c) % 2).zero?
                when 1 then (r % 2).zero?
                when 2 then (c % 3).zero?
                when 3 then ((r + c) % 3).zero?
                when 4 then (((r / 2) + (c / 3)) % 2).zero?
                when 5 then (((r * c) % 2) + ((r * c) % 3)).zero?
                when 6 then ((((r * c) % 2) + ((r * c) % 3)) % 2).zero?
                else ((((r + c) % 2) + ((r * c) % 3)) % 2).zero?
                end
          m[r][c] ^= 1 if inv
        end
      end

      fmt = compute_format_bits_m(mask)
      15.times do |i|
        bit = (fmt >> i) & 1
        if i < 6
          m[i][8] = bit
        elsif i < 8
          m[i + 1][8] = bit
        else
          m[size - 15 + i][8] = bit
        end

        if i < 8
          m[8][size - 1 - i] = bit
        elsif i < 9
          m[8][15 - i] = bit
        else
          m[8][14 - i] = bit
        end
      end

      score = 0
      size.times do |r|
        run = 1
        (1...size).each do |c|
          if m[r][c] == m[r][c - 1]
            run += 1
            score += (run == 5 ? 3 : 1) if run >= 5
          else
            run = 1
          end
        end
      end
      size.times do |c|
        run = 1
        (1...size).each do |r|
          if m[r][c] == m[r - 1][c]
            run += 1
            score += (run == 5 ? 3 : 1) if run >= 5
          else
            run = 1
          end
        end
      end

      if score < best_score
        best_score = score
        best_mat = m
      end
    end

    best_mat
  end

  def png_chunk(type, data)
    tag = type.b
    crc = Zlib.crc32(tag + data)
    [data.bytesize].pack("N") + tag + data + [crc].pack("N")
  end

  def encode_png(text, target_px: 280)
    mat = build_matrix(text)
    quiet = 4
    modules = mat.length + quiet * 2
    scale = [4, target_px / modules].max
    dim = modules * scale

    white_row = ([255] * dim).pack("C*")
    scanlines = +"".b

    dim.times do |y|
      mr = (y / scale) - quiet
      if mr < 0 || mr >= mat.length
        scanlines << "\x00".b << white_row
      else
        row_bytes = Array.new(dim, 255)
        dim.times do |x|
          mc = (x / scale) - quiet
          row_bytes[x] = 8 if mc >= 0 && mc < mat.length && mat[mr][mc] == 1
        end
        scanlines << "\x00".b << row_bytes.pack("C*")
      end
    end

    ihdr = [dim, dim, 8, 0, 0, 0, 0].pack("N2C5")
    sig = "\x89PNG\r\n\x1A\n".b
    idat = Zlib::Deflate.deflate(scanlines)

    sig + png_chunk("IHDR", ihdr) + png_chunk("IDAT", idat) + png_chunk("IEND", "".b)
  end
end
