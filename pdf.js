/* Minimal PDF writer. No dependencies, no network. Works in the browser and in node. */
(function (root) {
  'use strict';

  var W_REG = [278,278,355,556,556,889,667,191,333,333,389,584,278,333,278,278,
    556,556,556,556,556,556,556,556,556,556,278,278,584,584,584,556,1015,
    667,667,722,722,667,611,778,722,278,500,667,556,833,722,778,667,778,722,667,611,722,667,944,667,667,611,278,278,278,469,556,333,
    556,556,500,556,556,278,556,556,222,222,500,222,833,556,556,556,556,333,500,278,556,500,722,500,500,500,334,260,334,584];

  var W_BOLD = [278,333,474,556,556,889,722,238,333,333,389,584,278,333,278,278,
    556,556,556,556,556,556,556,556,556,556,333,333,584,584,584,611,975,
    722,722,722,722,667,611,778,722,278,556,722,611,833,722,778,667,778,722,667,611,722,667,944,667,667,611,333,278,333,584,556,333,
    556,611,556,611,556,333,611,611,278,278,556,278,889,611,611,611,611,389,556,333,611,556,778,556,556,500,389,280,389,584];

  function enc(s) {
    s = String(s == null ? '' : s);
    var out = '';
    for (var i = 0; i < s.length; i++) {
      var c = s.charCodeAt(i);
      if (c === 40 || c === 41 || c === 92) out += '\\' + s.charAt(i);
      else if (c === 13) out += ' ';
      else if (c < 32) out += ' ';
      else if (c <= 255) out += s.charAt(i);
      else if (c === 8212 || c === 8211) out += '-';
      else if (c === 8217 || c === 8216) out += "'";
      else if (c === 8220 || c === 8221) out += '"';
      else out += '?';
    }
    return out;
  }

  function n(v) { return String(Math.round(v * 1000) / 1000); }
  function c3(c) { return n(c[0]) + ' ' + n(c[1]) + ' ' + n(c[2]); }

  function widthOf(str, size, bold) {
    var t = bold ? W_BOLD : W_REG, w = 0, s = String(str == null ? '' : str);
    for (var i = 0; i < s.length; i++) {
      var code = s.charCodeAt(i);
      var idx = code - 32;
      w += (idx >= 0 && idx < t.length) ? t[idx] : 556;
    }
    return (w / 1000) * size;
  }

  function hex4(gid) {
    var h = (gid || 0).toString(16).toUpperCase();
    while (h.length < 4) h = '0' + h;
    return h;
  }

  function strBytes(s) {
    var b = new Uint8Array(s.length);
    for (var i = 0; i < s.length; i++) b[i] = s.charCodeAt(i) & 0xff;
    return b;
  }

  /* A ToUnicode CMap: for each glyph id in the subset, the characters it stands for,
   * written as UTF-16BE hex. This is what lets a reader copy, search and index the text
   * instead of seeing the raw glyph codes. */
  function toUnicodeCMap(map) {
    var gids = Object.keys(map).map(Number).filter(function (g) { return isFinite(g); })
      .sort(function (a, b) { return a - b; });
    var out = '/CIDInit /ProcSet findresource begin\n12 dict begin\nbegincmap\n' +
      '/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def\n' +
      '/CMapName /Adobe-Identity-UCS def\n/CMapType 2 def\n' +
      '1 begincodespacerange\n<0000> <FFFF>\nendcodespacerange\n';
    for (var i = 0; i < gids.length; i += 100) {
      var chunk = gids.slice(i, i + 100);
      out += chunk.length + ' beginbfchar\n';
      for (var j = 0; j < chunk.length; j++) {
        var text = String(map[chunk[j]] == null ? '' : map[chunk[j]]);
        var hex = '';
        for (var k = 0; k < text.length; k++) hex += hex4(text.charCodeAt(k));
        out += '<' + hex4(chunk[j]) + '> <' + (hex || '0000') + '>\n';
      }
      out += 'endbfchar\n';
    }
    out += 'endcmap\nCMapName currentdict /CMap defineresource pop\nend\nend\n';
    return out;
  }

  function Page(w, h) { this.w = w; this.h = h; this.ops = []; this.image = null; }

  Page.prototype.rect = function (x, y, w, h, fill) {
    if (fill) this.ops.push(c3(fill) + ' rg');
    this.ops.push(n(x) + ' ' + n(this.h - y - h) + ' ' + n(w) + ' ' + n(h) + ' re f');
    return this;
  };

  Page.prototype.line = function (x1, y1, x2, y2, lw, color) {
    if (color) this.ops.push(c3(color) + ' RG');
    this.ops.push(n(lw || 0.7) + ' w');
    this.ops.push(n(x1) + ' ' + n(this.h - y1) + ' m ' + n(x2) + ' ' + n(this.h - y2) + ' l S');
    return this;
  };

  Page.prototype.text = function (x, y, size, font, color, str) {
    if (color) this.ops.push(c3(color) + ' rg');
    var f = font === 'B' ? '/F2' : '/F1';
    this.ops.push('BT ' + f + ' ' + n(size) + ' Tf 1 0 0 1 ' + n(x) + ' ' + n(this.h - y) + ' Tm (' + enc(str) + ') Tj ET');
    return this;
  };

  Page.prototype.textRight = function (xRight, y, size, font, color, str) {
    return this.text(xRight - widthOf(str, size, font === 'B'), y, size, font, color, str);
  };

  Page.prototype.textCenter = function (xCenter, y, size, font, color, str) {
    return this.text(xCenter - widthOf(str, size, font === 'B') / 2, y, size, font, color, str);
  };

  /* Text drawn from glyph ids, for an embedded font. `font` is the object returned by embedTrueType. */
  Page.prototype.textGlyphs = function (x, y, size, font, color, gids) {
    if (!gids || !gids.length) return;
    if (color) this.ops.push(c3(color) + ' rg');
    var hex = '';
    for (var i = 0; i < gids.length; i++) hex += hex4(gids[i]);
    this.ops.push('BT /' + font.res + ' ' + n(size) + ' Tf 1 0 0 1 ' + n(x) + ' ' + n(this.h - y) + ' Tm <' + hex + '> Tj ET');
    return this;
  };

  function PDFDoc() { this.pages = []; this._fonts = []; }

  PDFDoc.prototype.addPage = function (w, h) {
    var p = new Page(w || 595.28, h || 841.89);
    this.pages.push(p);
    return p;
  };

  /* A full page that is one raster image. Kept for callers that need a picture of a page. */
  PDFDoc.prototype.addImagePage = function (img, w, h) {
    var p = new Page(w || 595.28, h || 841.89);
    p.image = img;
    this.pages.push(p);
    return p;
  };

  /* Embeds a TrueType font for glyph-id text. meta: {name, unitsPerEm, bbox:[x0,y0,x1,y1],
   * ascent, descent, capHeight, flags}. widths: {gid: advanceInFontUnits}. */
  PDFDoc.prototype.embedTrueType = function (bytes, meta, widths, toUnicode) {
    var font = {
      res: 'F' + (3 + this._fonts.length),
      bytes: bytes,
      meta: meta,
      widths: widths || {},
      /* gid -> the text that glyph stands for. Without this a reader can draw the
       * page but cannot copy, search or index a single character of it. */
      toUnicode: toUnicode || {}
    };
    this._fonts.push(font);
    return font;
  };

  PDFDoc.prototype.width = widthOf;

  PDFDoc.prototype.build = function () {
    var chunks = [], size = 0;
    var fonts = this._fonts || [];

    function putStr(s) {
      var b = new Uint8Array(s.length);
      for (var i = 0; i < s.length; i++) b[i] = s.charCodeAt(i) & 0xff;
      chunks.push(b); size += b.length;
      return size;
    }
    function putBytes(u8) { chunks.push(u8); size += u8.length; return size; }

    var objs = [];
    function reserve() { objs.push({ body: null, offset: 0 }); return objs.length; }
    function fill(id, body) { objs[id - 1].body = body; }

    var catalogId = reserve();
    var pagesId = reserve();
    var f1 = reserve();
    fill(f1, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
    var f2 = reserve();
    fill(f2, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');

    var fontRes = '/Font << /F1 ' + f1 + ' 0 R /F2 ' + f2 + ' 0 R';
    fonts.forEach(function (font) {
      var m = font.meta;
      var fileId = reserve();
      fill(fileId, {
        head: '<< /Length ' + font.bytes.length + ' /Length1 ' + font.bytes.length + ' >>\nstream\n',
        data: font.bytes,
        tail: '\nendstream'
      });
      var descId = reserve();
      fill(descId, '<< /Type /FontDescriptor /FontName /' + m.name + ' /Flags ' + (m.flags || 4) +
        ' /FontBBox [' + m.bbox.join(' ') + '] /ItalicAngle 0 /Ascent ' + m.ascent + ' /Descent ' + m.descent +
        ' /CapHeight ' + (m.capHeight || m.ascent) + ' /StemV 80 /FontFile2 ' + fileId + ' 0 R >>');
      var wParts = [];
      Object.keys(font.widths).sort(function (a, b) { return a - b; }).forEach(function (gid) {
        wParts.push(gid + ' [' + Math.round(font.widths[gid] * 1000 / m.unitsPerEm) + ']');
      });
      var cidId = reserve();
      fill(cidId, '<< /Type /Font /Subtype /CIDFontType2 /BaseFont /' + m.name +
        ' /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >>' +
        ' /FontDescriptor ' + descId + ' 0 R /CIDToGIDMap /Identity /DW 1000' +
        (wParts.length ? ' /W [' + wParts.join(' ') + ']' : '') + ' >>');
      var cmapId = 0;
      var mapKeys = Object.keys(font.toUnicode);
      if (mapKeys.length) {
        var cmapBytes = strBytes(toUnicodeCMap(font.toUnicode));
        cmapId = reserve();
        fill(cmapId, {
          head: '<< /Length ' + cmapBytes.length + ' >>\nstream\n',
          data: cmapBytes,
          tail: '\nendstream'
        });
      }
      var type0Id = reserve();
      fill(type0Id, '<< /Type /Font /Subtype /Type0 /BaseFont /' + m.name + ' /Encoding /Identity-H' +
        ' /DescendantFonts [' + cidId + ' 0 R]' + (cmapId ? ' /ToUnicode ' + cmapId + ' 0 R' : '') + ' >>');
      fontRes += ' /' + font.res + ' ' + type0Id + ' 0 R';
    });
    fontRes += ' >>';

    var kids = [];
    for (var i = 0; i < this.pages.length; i++) {
      var p = this.pages[i];
      var xobjId = 0;
      if (p.image) {
        var img = p.image;
        xobjId = reserve();
        fill(xobjId, {
          head: '<< /Type /XObject /Subtype /Image /Width ' + img.w + ' /Height ' + img.h +
            ' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /' + (img.filter || 'FlateDecode') +
            ' /Length ' + img.data.length + ' >>\nstream\n',
          data: img.data,
          tail: '\nendstream'
        });
      }
      var stream = p.image
        ? 'q ' + n(p.w) + ' 0 0 ' + n(p.h) + ' 0 0 cm /Im0 Do Q'
        : p.ops.join('\n');
      var contentId = reserve();
      fill(contentId, { head: '<< /Length ' + stream.length + ' >>\nstream\n', data: stream, tail: '\nendstream' });
      var pageId = reserve();
      fill(pageId, '<< /Type /Page /Parent ' + pagesId + ' 0 R /MediaBox [0 0 ' + n(p.w) + ' ' + n(p.h) + '] ' +
        '/Resources << ' + fontRes + (xobjId ? ' /XObject << /Im0 ' + xobjId + ' 0 R >>' : '') + ' >>' +
        ' /Contents ' + contentId + ' 0 R >>');
      kids.push(pageId + ' 0 R');
    }

    fill(catalogId, '<< /Type /Catalog /Pages ' + pagesId + ' 0 R >>');
    fill(pagesId, '<< /Type /Pages /Count ' + this.pages.length + ' /Kids [' + kids.join(' ') + '] >>');

    putStr('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');
    var offsets = [0];
    for (var j = 0; j < objs.length; j++) {
      offsets.push(size);
      var o = objs[j];
      putStr((j + 1) + ' 0 obj\n');
      var b = o.body;
      if (b && typeof b === 'object') {
        putStr(b.head);
        if (typeof b.data === 'string') putStr(b.data); else putBytes(b.data);
        putStr(b.tail);
      } else if (typeof b === 'string') {
        putStr(b);
      }
      putStr('\nendobj\n');
    }

    var xrefPos = size;
    var xref = 'xref\n0 ' + (objs.length + 1) + '\n0000000000 65535 f \n';
    for (var k = 1; k <= objs.length; k++) {
      xref += ('0000000000' + offsets[k]).slice(-10) + ' 00000 n \n';
    }
    xref += 'trailer\n<< /Size ' + (objs.length + 1) + ' /Root ' + catalogId + ' 0 R >>\nstartxref\n' + xrefPos + '\n%%EOF\n';
    putStr(xref);

    var out = new Uint8Array(size), at = 0;
    for (var c = 0; c < chunks.length; c++) { out.set(chunks[c], at); at += chunks[c].length; }
    return out;
  };

  root.PDFDoc = PDFDoc;
  root.pdfWidthOf = widthOf;
  if (typeof module !== 'undefined' && module.exports) module.exports = { PDFDoc: PDFDoc, widthOf: widthOf };
})(typeof window !== 'undefined' ? window : globalThis);
