/* A small QR encoder: byte mode, versions 1 to 10, four error-correction levels.
 * Written here rather than fetched, so the extension still asks the network for nothing.
 * The block layout comes from the standard tables; everything else is computed. */
(function (root) {
  'use strict';

  /* version + level -> [[blockCount, totalCodewords, dataCodewords], ...] */
  var RS = {
    '1L': [[1, 26, 19]], '1M': [[1, 26, 16]], '1Q': [[1, 26, 13]], '1H': [[1, 26, 9]],
    '2L': [[1, 44, 34]], '2M': [[1, 44, 28]], '2Q': [[1, 44, 22]], '2H': [[1, 44, 16]],
    '3L': [[1, 70, 55]], '3M': [[1, 70, 44]], '3Q': [[2, 35, 17]], '3H': [[2, 35, 13]],
    '4L': [[1, 100, 80]], '4M': [[2, 50, 32]], '4Q': [[2, 50, 24]], '4H': [[4, 25, 9]],
    '5L': [[1, 134, 108]], '5M': [[2, 67, 43]], '5Q': [[2, 33, 15], [2, 34, 16]], '5H': [[2, 33, 11], [2, 34, 12]],
    '6L': [[2, 86, 68]], '6M': [[4, 43, 27]], '6Q': [[4, 43, 19]], '6H': [[4, 43, 15]],
    '7L': [[2, 98, 78]], '7M': [[4, 49, 31]], '7Q': [[2, 32, 14], [4, 33, 15]], '7H': [[4, 39, 13], [1, 40, 14]],
    '8L': [[2, 121, 97]], '8M': [[2, 60, 38], [2, 61, 39]], '8Q': [[4, 40, 18], [2, 41, 19]], '8H': [[4, 39, 14], [2, 40, 15]],
    '9L': [[2, 146, 116]], '9M': [[3, 58, 36], [2, 59, 37]], '9Q': [[4, 36, 16], [4, 37, 17]], '9H': [[4, 36, 12], [4, 37, 13]],
    '10L': [[2, 86, 68], [2, 87, 69]], '10M': [[4, 69, 43], [1, 70, 44]], '10Q': [[6, 43, 19], [2, 44, 20]], '10H': [[6, 43, 15], [2, 44, 16]]
  };

  var ALIGN = {
    1: [], 2: [6, 18], 3: [6, 22], 4: [6, 26], 5: [6, 30], 6: [6, 34],
    7: [6, 22, 38], 8: [6, 24, 42], 9: [6, 26, 46], 10: [6, 28, 50]
  };

  var EC_BITS = { L: 1, M: 0, Q: 3, H: 2 };

  function utf8Bytes(str) {
    var out = [];
    for (var i = 0; i < str.length; i++) {
      var c = str.charCodeAt(i);
      if (c < 0x80) out.push(c);
      else if (c < 0x800) { out.push(0xC0 | (c >> 6), 0x80 | (c & 0x3F)); }
      else if (c >= 0xD800 && c <= 0xDBFF && i + 1 < str.length) {
        var c2 = str.charCodeAt(++i);
        var cp = 0x10000 + ((c - 0xD800) << 10) + (c2 - 0xDC00);
        out.push(0xF0 | (cp >> 18), 0x80 | ((cp >> 12) & 0x3F), 0x80 | ((cp >> 6) & 0x3F), 0x80 | (cp & 0x3F));
      } else { out.push(0xE0 | (c >> 12), 0x80 | ((c >> 6) & 0x3F), 0x80 | (c & 0x3F)); }
    }
    return out;
  }

  function gfMul(x, y) {
    var z = 0;
    for (var i = 7; i >= 0; i--) {
      z = (z << 1) ^ ((z >>> 7) * 0x11D);
      z ^= ((y >>> i) & 1) * x;
    }
    return z & 0xFF;
  }

  function rsGenerator(degree) {
    var poly = [1];
    for (var d = 0; d < degree; d++) {
      var next = poly.concat([0]);
      for (var i = 0; i < poly.length; i++) next[i + 1] ^= gfMul(poly[i], gexp(d));
      poly = next;
    }
    return poly;
  }

  var EXP = [], LOG = [];
  (function () {
    var x = 1;
    for (var i = 0; i < 255; i++) {
      EXP[i] = x;
      LOG[x] = i;
      x = gfMul(x, 2);
    }
  })();
  function gexp(n) { return EXP[((n % 255) + 255) % 255]; }
  function glog(n) { return LOG[n]; }

  function rsEncode(data, ecLen) {
    var gen = rsGenerator(ecLen);
    var res = [];
    for (var i = 0; i < ecLen; i++) res.push(0);
    for (var d = 0; d < data.length; d++) {
      var factor = data[d] ^ res[0];
      res.shift();
      res.push(0);
      if (factor) {
        var lf = glog(factor);
        for (var k = 0; k < ecLen; k++) res[k] ^= gexp(lf + glog(gen[k + 1]));
      }
    }
    return res;
  }

  function capacity(version, level) {
    var blocks = RS[version + level];
    var data = 0, total = 0;
    blocks.forEach(function (b) { data += b[0] * b[2]; total += b[0] * b[1]; });
    return { data: data, total: total, blocks: blocks };
  }

  function pickVersion(byteLen, level, minVersion) {
    for (var v = minVersion || 1; v <= 10; v++) {
      var cap = capacity(v, level);
      var head = v < 10 ? 2 : 3;   /* 4 bits mode + 8 or 16 bits count, in bytes */
      if (byteLen + head <= cap.data) return v;
    }
    return 0;
  }

  function dataBits(bytes, version, level) {
    var cap = capacity(version, level);
    var bits = [];
    function push(val, len) { for (var i = len - 1; i >= 0; i--) bits.push((val >>> i) & 1); }
    push(4, 4);                                  /* byte mode */
    push(bytes.length, version < 10 ? 8 : 16);
    for (var i = 0; i < bytes.length; i++) push(bytes[i], 8);
    var maxBits = cap.data * 8;
    var term = Math.min(4, maxBits - bits.length);
    push(0, term);
    while (bits.length % 8 !== 0) bits.push(0);
    var codewords = [];
    for (var b = 0; b < bits.length; b += 8) {
      var v = 0;
      for (var k = 0; k < 8; k++) v = (v << 1) | bits[b + k];
      codewords.push(v);
    }
    var pad = [0xEC, 0x11], pi = 0;
    while (codewords.length < cap.data) codewords.push(pad[pi++ % 2]);
    return codewords;
  }

  function interleave(dataCw, version, level) {
    var blocks = capacity(version, level).blocks;
    var dataBlocks = [], ecBlocks = [], at = 0;
    blocks.forEach(function (b) {
      var count = b[0], total = b[1], dataLen = b[2];
      var ecLen = total - dataLen;
      for (var i = 0; i < count; i++) {
        var chunk = dataCw.slice(at, at + dataLen);
        at += dataLen;
        dataBlocks.push(chunk);
        ecBlocks.push(rsEncode(chunk, ecLen));
      }
    });
    var out = [], maxData = 0;
    dataBlocks.forEach(function (b) { maxData = Math.max(maxData, b.length); });
    for (var i = 0; i < maxData; i++) {
      dataBlocks.forEach(function (b) { if (i < b.length) out.push(b[i]); });
    }
    var maxEc = 0;
    ecBlocks.forEach(function (b) { maxEc = Math.max(maxEc, b.length); });
    for (var j = 0; j < maxEc; j++) {
      ecBlocks.forEach(function (b) { if (j < b.length) out.push(b[j]); });
    }
    return out;
  }

  function buildMatrix(version, level, codewords, maskForce) {
    var size = 17 + version * 4;
    var m = [], reserved = [];
    for (var r = 0; r < size; r++) {
      m.push(new Array(size).fill(0));
      reserved.push(new Array(size).fill(false));
    }
    function set(r, c, v) { m[r][c] = v ? 1 : 0; reserved[r][c] = true; }

    /* finder patterns */
    function finder(row, col) {
      for (var r = -1; r <= 7; r++) {
        for (var c = -1; c <= 7; c++) {
          var rr = row + r, cc = col + c;
          if (rr < 0 || rr >= size || cc < 0 || cc >= size) continue;
          var on = (r >= 0 && r <= 6 && (c === 0 || c === 6)) ||
            (c >= 0 && c <= 6 && (r === 0 || r === 6)) ||
            (r >= 2 && r <= 4 && c >= 2 && c <= 4);
          set(rr, cc, on);
        }
      }
    }
    finder(0, 0); finder(0, size - 7); finder(size - 7, 0);

    /* timing patterns */
    for (var i = 8; i < size - 8; i++) {
      set(6, i, i % 2 === 0);
      set(i, 6, i % 2 === 0);
    }

    /* alignment patterns */
    var pos = ALIGN[version];
    pos.forEach(function (r) {
      pos.forEach(function (c) {
        if ((r === 6 && c === 6) || (r === 6 && c === size - 7) || (r === size - 7 && c === 6)) return;
        for (var dr = -2; dr <= 2; dr++) {
          for (var dc = -2; dc <= 2; dc++) {
            var on = Math.max(Math.abs(dr), Math.abs(dc)) !== 1;
            set(r + dr, c + dc, on);
          }
        }
      });
    });

    /* reserve format areas and the dark module */
    for (var k = 0; k < 9; k++) {
      if (k !== 6) { reserved[8][k] = true; reserved[k][8] = true; }
    }
    reserved[8][7] = true; reserved[8][8] = true; reserved[7][8] = true;
    for (var k2 = 0; k2 < 8; k2++) {
      reserved[8][size - 1 - k2] = true;
      reserved[size - 1 - k2][8] = true;
    }
    set(size - 8, 8, 1);

    /* version information */
    if (version >= 7) {
      var vinfo = versionInfo(version);
      for (var v = 0; v < 18; v++) {
        var bit = (vinfo >>> v) & 1;
        set(Math.floor(v / 3), size - 11 + (v % 3), bit);
        set(size - 11 + (v % 3), Math.floor(v / 3), bit);
      }
    }

    /* data placement */
    var bits = [];
    codewords.forEach(function (cw) { for (var b = 7; b >= 0; b--) bits.push((cw >>> b) & 1); });
    var bitAt = 0, dir = -1, row = size - 1;
    for (var col = size - 1; col > 0; col -= 2) {
      if (col === 6) col--;
      for (;;) {
        for (var c2 = 0; c2 < 2; c2++) {
          if (!reserved[row][col - c2]) {
            m[row][col - c2] = bitAt < bits.length ? bits[bitAt++] : 0;
          }
        }
        row += dir;
        if (row < 0 || row >= size) { row -= dir; dir = -dir; break; }
      }
    }

    /* masks */
    function maskAt(mask, r, c) {
      switch (mask) {
        case 0: return (r + c) % 2 === 0;
        case 1: return r % 2 === 0;
        case 2: return c % 3 === 0;
        case 3: return (r + c) % 3 === 0;
        case 4: return (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0;
        case 5: return ((r * c) % 2) + ((r * c) % 3) === 0;
        case 6: return (((r * c) % 2) + ((r * c) % 3)) % 2 === 0;
        case 7: return (((r + c) % 2) + ((r * c) % 3)) % 2 === 0;
      }
    }

    function applyMask(mask) {
      var out = m.map(function (row) { return row.slice(); });
      for (var r = 0; r < size; r++) {
        for (var c = 0; c < size; c++) {
          if (!reserved[r][c] && maskAt(mask, r, c)) out[r][c] ^= 1;
        }
      }
      return out;
    }

    function formatInfo(mask) {
      var data = (EC_BITS[level] << 3) | mask;
      var rem = data;
      for (var i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
      return ((data << 10) | rem) ^ 0x5412;
    }

    function withFormat(matrix, mask) {
      var fmt = formatInfo(mask);
      /* First copy: bit i down column 8 (rows 0-5, 7, 8), then bit 8 at row 8 column 7,
       * then bits 9-14 leftwards along row 8. Second copy: bits 0-7 up column 8 from the
       * bottom, bits 8-14 along row 8 from the right edge. */
      for (var i = 0; i < 15; i++) {
        var bit = (fmt >>> i) & 1;
        if (i < 6) matrix[i][8] = bit;
        else if (i === 6) matrix[7][8] = bit;
        else if (i === 7) matrix[8][8] = bit;
        else if (i === 8) matrix[8][7] = bit;
        else matrix[8][14 - i] = bit;
        if (i < 8) matrix[8][size - 1 - i] = bit;
        else matrix[size - 15 + i][8] = bit;
      }
      matrix[size - 8][8] = 1;
      return matrix;
    }

    function penalty(matrix) {
      var p = 0, r, c, run, dark = 0;
      for (r = 0; r < size; r++) {
        run = 1;
        for (c = 1; c < size; c++) {
          if (matrix[r][c] === matrix[r][c - 1]) { run++; if (run === 5) p += 3; else if (run > 5) p++; }
          else run = 1;
        }
      }
      for (c = 0; c < size; c++) {
        run = 1;
        for (r = 1; r < size; r++) {
          if (matrix[r][c] === matrix[r - 1][c]) { run++; if (run === 5) p += 3; else if (run > 5) p++; }
          else run = 1;
        }
      }
      for (r = 0; r < size - 1; r++) {
        for (c = 0; c < size - 1; c++) {
          var v = matrix[r][c];
          if (v === matrix[r][c + 1] && v === matrix[r + 1][c] && v === matrix[r + 1][c + 1]) p += 3;
        }
      }
      var pat = [1, 0, 1, 1, 1, 0, 1, 0, 0, 0, 0];
      var patRev = [0, 0, 0, 0, 1, 0, 1, 1, 1, 0, 1];
      function matches(arr, at, seq) {
        for (var i = 0; i < seq.length; i++) if (arr[at + i] !== seq[i]) return false;
        return true;
      }
      for (r = 0; r < size; r++) {
        for (c = 0; c <= size - 11; c++) {
          var rowArr = matrix[r];
          if (matches(rowArr, c, pat) || matches(rowArr, c, patRev)) p += 40;
        }
      }
      for (c = 0; c < size; c++) {
        var colArr = [];
        for (r = 0; r < size; r++) colArr.push(matrix[r][c]);
        for (r = 0; r <= size - 11; r++) {
          if (matches(colArr, r, pat) || matches(colArr, r, patRev)) p += 40;
        }
      }
      for (r = 0; r < size; r++) for (c = 0; c < size; c++) if (matrix[r][c]) dark++;
      var ratio = dark * 100 / (size * size);
      p += Math.floor(Math.abs(ratio - 50) / 5) * 10;
      return p;
    }

    var best = null, bestMask = 0;
    if (maskForce !== undefined && maskForce !== null) {
      best = withFormat(applyMask(maskForce), maskForce);
      bestMask = maskForce;
    } else {
      for (var mk = 0; mk < 8; mk++) {
        var cand = withFormat(applyMask(mk), mk);
        var score = penalty(cand);
        if (!best || score < best.score) { best = cand; best.score = score; bestMask = mk; }
      }
    }
    return { size: size, modules: best, mask: bestMask, version: version, level: level };
  }

  function versionInfo(version) {
    var rem = version;
    for (var i = 0; i < 12; i++) rem = (rem << 1) ^ ((rem >>> 11) * 0x1F25);
    return (version << 12) | rem;
  }

  /* text -> {size, modules, version, level, mask} */
  function qrMatrix(text, opts) {
    opts = opts || {};
    var level = opts.level || 'M';
    var bytes = typeof text === 'string' ? utf8Bytes(text) : text;
    var version = opts.version || pickVersion(bytes.length, level, opts.minVersion);
    if (!version) throw new Error('too long for this encoder: ' + bytes.length + ' bytes');
    var data = dataBits(bytes, version, level);
    var codewords = interleave(data, version, level);
    return buildMatrix(version, level, codewords, opts.mask);
  }

  root.qrMatrix = qrMatrix;
  root.qrUtf8 = utf8Bytes;
  if (typeof module !== 'undefined' && module.exports) module.exports = { qrMatrix: qrMatrix, utf8Bytes: utf8Bytes };
})(typeof window !== 'undefined' ? window : globalThis);
