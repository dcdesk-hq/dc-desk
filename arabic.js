/* Arabic invoice layout. Shaping, right-to-left runs and an embedded Arabic font, with no
 * dependency on the machine's own fonts: the page looks the same on every computer.
 * Pure maths plus the PDF writer. No DOM, no network, no storage. */
(function (root) {
  'use strict';

  var PDFDoc = root.PDFDoc || (typeof require !== 'undefined' ? require('./pdf.js').PDFDoc : null);

  var INK = [0.10, 0.12, 0.16];
  var MUTED = [0.42, 0.45, 0.50];
  var ACCENT = [0.12, 0.26, 0.45];
  var CREDIT = [0.52, 0.16, 0.12];
  var RULE = [0.82, 0.84, 0.87];
  var BAND = [0.945, 0.955, 0.970];

  var PAGE_W = 595.28, PAGE_H = 841.89, M = 46, RIGHT = PAGE_W - M;
  var BOTTOM = PAGE_H - 112;

  /* Column right edges, first column on the right because the page reads right to left. */
  var COL = { desc: RIGHT, qty: 295, unit: 230, vat: 165, amount: 100 };
  var TOT = { label: 300, value: 130 };

  var T = {
    invoice: 'فاتورة',
    taxInvoice: 'فاتورة ضريبية',
    creditNote: 'إشعار دائن',
    no: 'رقم',
    date: 'التاريخ',
    billTo: 'إلى',
    order: 'الطلب',
    orderNo: 'رقم الطلب',
    channel: 'القناة',
    items: 'عدد البنود',
    description: 'الوصف',
    qty: 'الكمية',
    unit: 'سعر الوحدة',
    vat: 'الضريبة',
    amount: 'الإجمالي',
    subtotal: 'المجموع الفرعي',
    shipping: 'الشحن',
    discounts: 'الخصومات',
    total: 'الإجمالي',
    creditTotal: 'إجمالي الإشعار',
    vatId: 'الرقم الضريبي',
    cancels: 'يلغي الفاتورة رقم',
    reason: 'السبب: الطلب ملغي (حالة الطلب في التقرير)',
    page: 'صفحة',
    of: 'من',
    packTitle: 'حزمة الفواتير',
    invoices: 'فواتير',
    creditNotes: 'إشعارات دائنة',
    doc: 'المستند',
    net: 'الصافي',
    buyerMissing: 'بيانات المشتري غير موجودة في التقرير',
    vatNoteInc: 'حُسبت الضريبة على قيمة البنود بنسبة {r}%، والأسعار في التقرير تشمل الضريبة.',
    vatNoteExc: 'أُضيفت الضريبة بنسبة {r}% على أسعار التقرير، فالإجمالي أعلى مما دفعه المشتري.',
    vatNoteFile: 'الضريبة مطبوعة كما وردت في تقرير الطلبات.',
    creditNoteNote: 'هذا الإشعار يلغي الفاتورة الصادرة لنفس الطلب، لأن التقرير يبيّن أن الطلب ملغي.',
    footer: 'أُنشئت هذه الفاتورة من ملف طلبات البائع على جهازه. لم تُرفع أي بيانات إلى أي جهة.',
    generated: 'أُنشئت في',
    qrCaption: 'رمز الفاتورة المبسطة',
    continued: 'تابع'
  };

  /* ------------------------------------------------------------------ */
  /* Arabic shaping                                                      */
  /* ------------------------------------------------------------------ */

  /* Presentation forms per base letter: [isolated, final, initial, medial], 0 when the letter
   * has no such form. Generated from the Unicode character names, not typed by hand. */
  var AR_FORMS = {
    0x0621: [65152, 0, 0, 0],
    0x0622: [65153, 65154, 0, 0],
    0x0623: [65155, 65156, 0, 0],
    0x0624: [65157, 65158, 0, 0],
    0x0625: [65159, 65160, 0, 0],
    0x0626: [65161, 65162, 65163, 65164],
    0x0627: [65165, 65166, 0, 0],
    0x0628: [65167, 65168, 65169, 65170],
    0x0629: [65171, 65172, 0, 0],
    0x062A: [65173, 65174, 65175, 65176],
    0x062B: [65177, 65178, 65179, 65180],
    0x062C: [65181, 65182, 65183, 65184],
    0x062D: [65185, 65186, 65187, 65188],
    0x062E: [65189, 65190, 65191, 65192],
    0x062F: [65193, 65194, 0, 0],
    0x0630: [65195, 65196, 0, 0],
    0x0631: [65197, 65198, 0, 0],
    0x0632: [65199, 65200, 0, 0],
    0x0633: [65201, 65202, 65203, 65204],
    0x0634: [65205, 65206, 65207, 65208],
    0x0635: [65209, 65210, 65211, 65212],
    0x0636: [65213, 65214, 65215, 65216],
    0x0637: [65217, 65218, 65219, 65220],
    0x0638: [65221, 65222, 65223, 65224],
    0x0639: [65225, 65226, 65227, 65228],
    0x063A: [65229, 65230, 65231, 65232],
    0x0641: [65233, 65234, 65235, 65236],
    0x0642: [65237, 65238, 65239, 65240],
    0x0643: [65241, 65242, 65243, 65244],
    0x0644: [65245, 65246, 65247, 65248],
    0x0645: [65249, 65250, 65251, 65252],
    0x0646: [65253, 65254, 65255, 65256],
    0x0647: [65257, 65258, 65259, 65260],
    0x0648: [65261, 65262, 0, 0],
    0x0649: [65263, 65264, 0, 0],
    0x064A: [65265, 65266, 65267, 65268]
  };

  /* Letters that join on both sides, and letters that join only on their right. */
  var DUAL = {};
  'بتثجحخسشصضطظعغفقكلمنهيئ'.split('').forEach(function (c) { DUAL[c.charCodeAt(0)] = true; });
  var RIGHT_JOINING = {};
  'آأإاأؤدذرزوةى'.split('').forEach(function (c) { RIGHT_JOINING[c.charCodeAt(0)] = true; });

  /* Lam followed by an alef: the two letters become one glyph. */
  var LAM_ALEF = {
    0x0627: [65275, 65276],
    0x0622: [65269, 65270],
    0x0623: [65271, 65272],
    0x0625: [65273, 65274]
  };

  /* Reverse maps for the text layer: a shaped glyph goes back to the letter it was made
   * from, so a copied or searched invoice reads as words rather than presentation forms.
   *
   * One wrinkle worth knowing. A lam-alef ligature is a single glyph standing for two
   * letters, so its ToUnicode entry is a two-character string. An extractor that reorders
   * a right-to-left run reverses the characters of such a mapping along with the glyphs,
   * so the pair is stored as (alef, lam) rather than the logical (lam, alef): what a
   * reader sees after the reorder is the logical order. With the pair the other way round,
   * pdftotext returns "اإلجمالي" for "الإجمالي". */
  var REV_FORM = {}, REV_LIGA = {};
  Object.keys(AR_FORMS).forEach(function (k) {
    var base = Number(k);
    AR_FORMS[k].forEach(function (f) { if (f) REV_FORM[f] = base; });
  });
  Object.keys(LAM_ALEF).forEach(function (k) {
    var next = Number(k);
    LAM_ALEF[k].forEach(function (lig) { if (lig) REV_LIGA[lig] = String.fromCharCode(next, 0x0644); });
  });

  function unicodeFor(cp) {
    if (REV_LIGA[cp]) return REV_LIGA[cp];
    if (REV_FORM[cp]) return String.fromCharCode(REV_FORM[cp]);
    return String.fromCharCode(cp);
  }

  function isTransparent(c) {
    return (c >= 0x064B && c <= 0x0652) || c === 0x0670 || c === 0x0653 || c === 0x0654 || c === 0x0655 || c === 0x0640;
  }

  /* Logical string -> logical array of codepoints, with each letter in the form its neighbours
   * call for. Diacritics and the tatweel are dropped: an invoice does not carry them, and
   * positioning them without the font's own tables would be worse than leaving them out. */
  function shapeArabic(text) {
    var chars = [], i, c;
    for (i = 0; i < text.length; i++) {
      c = text.charCodeAt(i);
      if (!isTransparent(c)) chars.push(c);
    }
    var out = [];
    for (i = 0; i < chars.length; i++) {
      c = chars[i];
      var forms = AR_FORMS[c];
      if (!forms) { out.push(c); continue; }
      if (c === 0x0644 && i + 1 < chars.length && LAM_ALEF[chars[i + 1]]) {
        var prevJoinsLam = i > 0 && !!DUAL[chars[i - 1]];
        out.push(LAM_ALEF[chars[i + 1]][prevJoinsLam ? 1 : 0]);
        i++;
        continue;
      }
      var prev = chars[i - 1], next = chars[i + 1];
      var joinsPrev = prev !== undefined && !!DUAL[prev];
      var joinsNext = next !== undefined && (!!DUAL[next] || !!RIGHT_JOINING[next]);
      if (joinsPrev && joinsNext && forms[3]) out.push(forms[3]);
      else if (joinsPrev && forms[1]) out.push(forms[1]);
      else if (joinsNext && forms[2]) out.push(forms[2]);
      else out.push(forms[0]);
    }
    return out;
  }

  /* ------------------------------------------------------------------ */
  /* Direction runs                                                      */
  /* ------------------------------------------------------------------ */

  function isArabic(c) {
    return (c >= 0x0600 && c <= 0x06FF) || (c >= 0xFB50 && c <= 0xFDFF) || (c >= 0xFE70 && c <= 0xFEFF);
  }
  function isLatinOrDigit(c) {
    return (c >= 0x30 && c <= 0x39) || (c >= 0x41 && c <= 0x5A) || (c >= 0x61 && c <= 0x7A);
  }
  function isNeutral(c) {
    return c === 0x20 || c === 0x2E || c === 0x2C || c === 0x2D || c === 0x2F || c === 0x3A || c === 0x25 ||
      c === 0x28 || c === 0x29 || c === 0x2B || c === 0x23 || c === 0x3B || c === 0x2013 || c === 0x2014;
  }
  function isArabicPunct(c) { return c === 0x060C || c === 0x061B || c === 0x061F; }

  /* Splits a logical run into right-to-left and left-to-right pieces. A neutral character
   * takes the direction of what surrounds it, so "14%" and "EG-100" stay one piece.
   * A string with no Arabic letter in it is one left-to-right piece: a Latin address that
   * happens to carry an Arabic comma must not be chopped up and reordered. */
  function directionRuns(cps) {
    var hasArabic = cps.some(function (c) { return isArabic(c); });
    if (!hasArabic) return cps.length ? [{ dir: 'L', cps: cps.slice() }] : [];
    var kinds = cps.map(function (c) {
      if (isArabicPunct(c) || isArabic(c)) return 'R';
      if (isLatinOrDigit(c)) return 'L';
      return 'N';
    });
    var i, last = 'R';
    for (i = 0; i < kinds.length; i++) {
      if (kinds[i] === 'N') kinds[i] = last; else last = kinds[i];
    }
    var carry = 'R';
    for (i = kinds.length - 1; i >= 0; i--) {
      if (kinds[i] === 'N') kinds[i] = carry; else carry = kinds[i];
    }
    var runs = [], cur = null;
    for (i = 0; i < cps.length; i++) {
      if (!cur || cur.dir !== kinds[i]) {
        cur = { dir: kinds[i], cps: [], gapAfter: 0 };
        runs.push(cur);
      }
      cur.cps.push(cps[i]);
    }
    /* A space at the end of a run belongs between that run and the next one, not inside it:
     * inside a left-to-right run it would land on the wrong side once the line is mirrored. */
    var leadingGap = 0;
    runs.forEach(function (run) {
      while (run.cps.length && run.cps[run.cps.length - 1] === 0x20) {
        run.cps.pop();
        run.gapAfter++;
      }
    });
    while (runs.length && !runs[0].cps.length) {
      leadingGap += runs[0].gapAfter;
      runs.shift();
    }
    if (runs.length) runs.leadingGap = leadingGap;
    return runs;
  }

  function runsOf(text) {
    return directionRuns(shapeArabic(String(text == null ? '' : text)));
  }

  /* ------------------------------------------------------------------ */
  /* Font                                                                */
  /* ------------------------------------------------------------------ */

  function base64ToBytes(b64) {
    if (typeof atob === 'function') {
      var bin = atob(b64);
      var out = new Uint8Array(bin.length);
      for (var i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
      return out;
    }
    return new Uint8Array(Buffer.from(b64, 'base64'));
  }

  function parseFont(bytes) {
    var dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    var numTables = dv.getUint16(4);
    var tables = {};
    for (var i = 0; i < numTables; i++) {
      var rec = 12 + i * 16;
      var tag = String.fromCharCode(bytes[rec], bytes[rec + 1], bytes[rec + 2], bytes[rec + 3]);
      tables[tag] = { off: dv.getUint32(rec + 8), len: dv.getUint32(rec + 12) };
    }
    var head = tables.head.off, hhea = tables.hhea.off, maxp = tables.maxp.off;
    var upem = dv.getUint16(head + 18);
    var bbox = [dv.getInt16(head + 36), dv.getInt16(head + 38), dv.getInt16(head + 40), dv.getInt16(head + 42)];
    var ascent = dv.getInt16(hhea + 4), descent = dv.getInt16(hhea + 6);
    var numHMetrics = dv.getUint16(hhea + 34);
    var numGlyphs = dv.getUint16(maxp + 4);
    var hmtx = tables.hmtx.off;

    function advance(gid) {
      var at = hmtx + Math.min(gid, numHMetrics - 1) * 4;
      return dv.getUint16(at);
    }

    var cmap = {};
    var cbase = tables.cmap.off;
    var nSub = dv.getUint16(cbase + 2);
    var best = null;
    for (var s = 0; s < nSub; s++) {
      var srec = cbase + 4 + s * 8;
      var pid = dv.getUint16(srec), eid = dv.getUint16(srec + 2), soff = dv.getUint32(srec + 4);
      var fmt = dv.getUint16(cbase + soff);
      if (fmt === 4) best = { fmt: 4, off: cbase + soff };
      if (fmt === 12) { best = { fmt: 12, off: cbase + soff }; break; }
    }
    if (best && best.fmt === 4) {
      var o = best.off;
      var segX2 = dv.getUint16(o + 6), seg = segX2 / 2;
      var endAt = o + 14, startAt = endAt + segX2 + 2, deltaAt = startAt + segX2, rangeAt = deltaAt + segX2;
      for (var g = 0; g < seg; g++) {
        var end = dv.getUint16(endAt + g * 2);
        var start = dv.getUint16(startAt + g * 2);
        var delta = dv.getInt16(deltaAt + g * 2);
        var ro = dv.getUint16(rangeAt + g * 2);
        if (start === 0xFFFF) continue;
        for (var cp = start; cp <= end; cp++) {
          var gid;
          if (ro === 0) gid = (cp + delta) & 0xFFFF;
          else {
            var gi = rangeAt + g * 2 + ro + (cp - start) * 2;
            gid = dv.getUint16(gi);
            if (gid) gid = (gid + delta) & 0xFFFF;
          }
          if (gid) cmap[cp] = gid;
        }
      }
    } else if (best && best.fmt === 12) {
      var o12 = best.off;
      var nGroups = dv.getUint32(o12 + 12);
      for (var k = 0; k < nGroups; k++) {
        var go = o12 + 16 + k * 12;
        var sc = dv.getUint32(go), ec = dv.getUint32(go + 4), sg = dv.getUint32(go + 8);
        for (var c2 = sc; c2 <= ec; c2++) cmap[c2] = sg + (c2 - sc);
      }
    }

    return {
      upem: upem, bbox: bbox, ascent: ascent, descent: descent,
      numGlyphs: numGlyphs, cmap: cmap, advance: advance
    };
  }

  /* ------------------------------------------------------------------ */
  /* Drawing                                                             */
  /* ------------------------------------------------------------------ */

  function helveticaWidth(str, size, bold) { return root.pdfWidthOf(str, size, bold); }

  function makeText(doc, font, widths, toUnicode) {
    function gidsOf(run) {
      var out = [];
      for (var i = 0; i < run.cps.length; i++) {
        var gid = font.cmap[run.cps[i]];
        if (gid === undefined) gid = font.cmap[0x20] || 3;
        widths[gid] = font.advance(gid);
        if (toUnicode && toUnicode[gid] === undefined) toUnicode[gid] = unicodeFor(run.cps[i]);
        out.push(gid);
      }
      return out;
    }

    function runWidth(run, size) {
      var w = 0;
      for (var i = 0; i < run.cps.length; i++) {
        var gid = font.cmap[run.cps[i]];
        if (gid === undefined) gid = font.cmap[0x20] || 3;
        w += font.advance(gid);
      }
      return w * size / font.upem;
    }

    function lineWidth(runs, size) {
      var w = 0;
      if (runs.leadingGap) w += runs.leadingGap * spaceWidth(size, runs[0]);
      for (var i = 0; i < runs.length; i++) {
        if (runs[i].dir === 'L') {
          w += helveticaWidth(String.fromCharCode.apply(null, runs[i].cps), size);
        } else {
          w += runWidth(runs[i], size);
        }
        if (runs[i].gapAfter) w += runs[i].gapAfter * spaceWidth(size, runs[i + 1] || runs[i]);
      }
      return w;
    }

    function spaceWidth(size, run) {
      if (run && run.dir === 'R') {
        var gid = font.cmap[0x20];
        if (gid !== undefined) return font.advance(gid) * size / font.upem;
      }
      return helveticaWidth(' ', size);
    }

    /* Draws one line with its right edge at xRight, pieces placed right to left in logical order. */
    function drawRuns(page, runs, xRight, y, size, color) {
      var x = xRight;
      if (runs.leadingGap) x -= runs.leadingGap * spaceWidth(size, runs[0]);
      for (var i = 0; i < runs.length; i++) {
        var run = runs[i];
        if (!run.cps.length) continue;
        if (run.dir === 'L') {
          var str = String.fromCharCode.apply(null, run.cps);
          var w = helveticaWidth(str, size);
          page.text(x - w, y, size, 'R', color, str);
          x -= w;
        } else {
          var rw = runWidth(run, size);
          var gids = gidsOf(run).reverse();
          page.textGlyphs(x - rw, y, size, font, color, gids);
          x -= rw;
        }
        if (run.gapAfter) x -= run.gapAfter * spaceWidth(size, runs[i + 1] || run);
      }
      return xRight - x;
    }

    function drawText(page, text, xRight, y, size, color) {
      return drawRuns(page, runsOf(text), xRight, y, size, color);
    }

    function drawTextLeft(page, text, xLeft, y, size, color) {
      var runs = runsOf(text);
      var w = lineWidth(runs, size);
      drawRuns(page, runs, xLeft + w, y, size, color);
      return w;
    }

    function wrap(text, maxW, size, maxLines) {
      var words = String(text == null ? '' : text).split(/\s+/).filter(Boolean);
      var lines = [], cur = [];
      for (var i = 0; i < words.length; i++) {
        var test = cur.concat([words[i]]);
        if (lineWidth(runsOf(test.join(' ')), size) > maxW && cur.length) {
          lines.push(cur.join(' '));
          cur = [words[i]];
        } else {
          cur = test;
        }
      }
      if (cur.length) lines.push(cur.join(' '));
      if (!lines.length) lines.push('');
      if (lines.length > maxLines) {
        lines = lines.slice(0, maxLines);
        var last = lines[maxLines - 1];
        while (last.length > 1 && lineWidth(runsOf(last + '...'), size) > maxW) last = last.slice(0, -1);
        lines[maxLines - 1] = last + '...';
      }
      return lines;
    }

    return {
      width: lineWidth,
      draw: drawText,
      drawLeft: drawTextLeft,
      wrap: wrap,
      runWidth: runWidth
    };
  }

  /* ------------------------------------------------------------------ */
  /* Page parts                                                          */
  /* ------------------------------------------------------------------ */

  function money(v, cur) {
    var sign = v < 0 ? '-' : '';
    var a = Math.abs(v);
    var s = a.toFixed(2).split('.');
    s[0] = s[0].replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    var code = (cur || '').toUpperCase();
    return (code ? code + ' ' : '') + sign + s[0] + '.' + s[1];
  }

  function shortDate(d) { return d || ''; }

  function header(txt, p, o, settings, opts) {
    var accent = opts.kind === 'credit' ? CREDIT : ACCENT;
    p.rect(0, 0, PAGE_W, 6, accent);

    var y = 72;
    txt.draw(p, settings.sellerName || 'اسم المنشأة', RIGHT, y, 15, INK);
    y += 16;
    (settings.sellerLines || []).forEach(function (l) {
      if (!String(l).trim()) return;
      txt.draw(p, l, RIGHT, y, 8.5, MUTED);
      y += 12;
    });
    if (settings.vatId) {
      txt.draw(p, T.vatId + ': ' + settings.vatId, RIGHT, y + 2, 8.5, MUTED);
    }

    txt.draw(p, opts.kind === 'credit' ? T.creditNote : opts.title, TOT.label, 82, 20, accent);
    txt.draw(p, T.no + ': ' + opts.number, TOT.label, 102, 9.5, INK);
    if (o.date) txt.draw(p, T.date + ': ' + shortDate(o.date), TOT.label, 116, 9.5, MUTED);
    if (opts.corrects) txt.draw(p, T.cancels + ' ' + opts.corrects, TOT.label, 130, 8.5, MUTED);
    if (opts.pageLabel) txt.draw(p, opts.pageLabel, TOT.label, 144, 8, MUTED);

    p.line(M, 156, RIGHT, 156, 0.8, RULE);

    var by = 178;
    txt.draw(p, T.billTo, RIGHT, by, 7.5, MUTED);
    by += 16;
    if (o.buyer) { txt.draw(p, o.buyer, RIGHT, by, 10, INK); by += 14; }
    (o.address || []).forEach(function (l) { txt.draw(p, l, RIGHT, by, 9, INK); by += 12; });
    var town = [o.city, o.state, o.postal].filter(Boolean).join(', ');
    if (town) { txt.draw(p, town, RIGHT, by, 9, INK); by += 12; }
    if (o.country) { txt.draw(p, o.country, RIGHT, by, 9, INK); by += 12; }
    if (o.buyerTaxId) { txt.draw(p, T.vatId + ': ' + o.buyerTaxId, RIGHT, by, 8.5, MUTED); by += 12; }
    if (!o.buyer && !(o.address || []).length && !town) { txt.draw(p, T.buyerMissing, RIGHT, by, 9, MUTED); by += 12; }

    var oy = 178;
    txt.draw(p, T.order, TOT.label, oy, 7.5, MUTED);
    oy += 16;
    txt.draw(p, T.orderNo + ': ' + o.id, TOT.label, oy, 9, INK); oy += 12;
    if (o.channel) { txt.draw(p, T.channel + ': ' + o.channel, TOT.label, oy, 9, MUTED); oy += 12; }
    txt.draw(p, T.items + ': ' + (o.items || []).length, TOT.label, oy, 9, MUTED); oy += 12;
    if (opts.kind === 'credit') { txt.draw(p, T.reason, TOT.label, oy, 8.5, MUTED); oy += 12; }

    return Math.max(by, oy) + 18;
  }

  function tableHeader(txt, p, y, model, kind) {
    p.rect(M, y, RIGHT - M, 20, BAND);
    txt.draw(p, T.description, COL.desc - 8, y + 13.5, 7.5, MUTED);
    txt.draw(p, T.qty, COL.qty, y + 13.5, 7.5, MUTED);
    txt.draw(p, T.unit, COL.unit, y + 13.5, 7.5, MUTED);
    if (model.showVatColumn) txt.draw(p, T.vat, COL.vat, y + 13.5, 7.5, MUTED);
    txt.draw(p, T.amount, COL.amount, y + 13.5, 7.5, MUTED);
    return y + 20;
  }

  function rowHeight(txt, row, size) {
    var lines = txt.wrap(row.name, COL.desc - COL.qty - 22, 9, 2);
    var h = 13 + (lines.length - 1) * 11 + 11;
    if (row.sku) h += 12;
    return Math.max(24, h);
  }

  function drawRow(txt, p, row, y, model, kind) {
    var sign = kind === 'credit' ? -1 : 1;
    var lines = txt.wrap(row.name, COL.desc - COL.qty - 22, 9, 2);
    lines.forEach(function (ln, i) { txt.draw(p, ln, COL.desc - 8, y + 13 + i * 11, 9, INK); });
    var after = y + 13 + (lines.length - 1) * 11;
    if (row.sku) txt.draw(p, row.sku, COL.desc - 8, after + 11, 7.5, MUTED);
    txt.draw(p, String(sign * row.qty), COL.qty, y + 13, 9, INK);
    var unit = row.qty ? row.net / row.qty : row.net;
    txt.draw(p, money(sign * unit, ''), COL.unit, y + 13, 9, INK);
    if (model.showVatColumn) txt.draw(p, money(sign * row.vat, ''), COL.vat, y + 13, 9, MUTED);
    txt.draw(p, money(sign * row.gross, ''), COL.amount, y + 13, 9, INK);
  }

  function totalsNotes(model, kind) {
    var notes = [];
    if (model.useRate) {
      notes.push((model.basis === 'inclusive' ? T.vatNoteInc : T.vatNoteExc).replace('{r}', String(model.rate)));
    } else if (model.vatTotal) {
      notes.push(T.vatNoteFile);
    }
    if (kind === 'credit') notes.push(T.creditNoteNote);
    return notes;
  }

  function totalsNeeded(txt, model, kind, left) {
    var h = 10;
    var rows = 1;
    if (model.netShipping) rows++;
    if (model.netDiscounts) rows++;
    if (model.vatTotal || model.useRate) rows++;
    h += rows * 14;
    h += 6 + 18;
    totalsNotes(model, kind).forEach(function (n) {
      h += 12 * txt.wrap(n, RIGHT - (left || M) - 60, 7.5, 3).length;
    });
    return h + 4;
  }

  function totalsBlock(txt, p, o, model, y, kind, left) {
    var sign = kind === 'credit' ? -1 : 1;
    var cur = o.currency;
    y += 10;

    function row(label, value, bold, color) {
      txt.draw(p, label, TOT.label, y, bold ? 10 : 9, bold ? INK : MUTED);
      txt.draw(p, money(sign * value, cur), TOT.value, y, bold ? 10 : 9, color || INK);
      y += bold ? 18 : 14;
    }

    row(model.vatTotal || model.useRate ? T.subtotal + ' (' + T.net + ')' : T.subtotal, model.netSubtotal, false);
    if (model.netShipping) row(T.shipping, model.netShipping, false);
    if (model.netDiscounts) row(T.discounts, -model.netDiscounts, false);
    if (model.vatTotal || model.useRate) row(model.vatLabelAr || T.vat, model.vatTotal, false);
    p.line(TOT.value, y - 4, TOT.label, y - 4, 0.6, RULE);
    y += 6;
    row(kind === 'credit' ? T.creditTotal : T.total, model.grossTotal, true, kind === 'credit' ? CREDIT : INK);

    totalsNotes(model, kind).forEach(function (n) {
      txt.wrap(n, RIGHT - (left || M) - 60, 7.5, 3).forEach(function (ln) {
        txt.draw(p, ln, RIGHT, y + 2, 7.5, MUTED);
        y += 12;
      });
    });
    return y;
  }

  var QR_SIZE = 74, QR_BLOCK = QR_SIZE + 14;

  function drawDocument(txt, doc, o, settings, opts) {
    var model = opts.model;
    var p = doc.addPage(PAGE_W, PAGE_H);
    var y = header(txt, p, o, settings, opts);
    y = tableHeader(txt, p, y, model, opts.kind);

    var qrText = settings.zatcaQr ? (root.zatcaPayload(o, model, settings) || '') : '';
    var noteLeft = qrText ? M + QR_SIZE + 20 : M;
    var need = totalsNeeded(txt, model, opts.kind, noteLeft) + (qrText ? QR_BLOCK : 0);
    model.lines.forEach(function (row, idx) {
      var h = rowHeight(txt, row, 9);
      var last = idx === model.lines.length - 1;
      if (y + h + (last ? need : 0) > BOTTOM) {
        p = doc.addPage(PAGE_W, PAGE_H);
        y = 64;
        txt.draw(p, T.continued + ': ' + (opts.kind === 'credit' ? T.creditNote : T.invoice) + ' ' + T.no + ' ' + opts.number, RIGHT, y, 9, INK);
        y += 14;
        y = tableHeader(txt, p, y, model, opts.kind);
      }
      drawRow(txt, p, row, y, model, opts.kind);
      y += h;
      p.line(M, y - 7, RIGHT, y - 7, 0.4, RULE);
    });

    if (y + need > BOTTOM) {
      p = doc.addPage(PAGE_W, PAGE_H);
      y = 70;
    }
    var end = totalsBlock(txt, p, o, model, y, opts.kind, noteLeft);
    if (qrText) {
      root.zatcaDraw(p, M, end + 8, QR_SIZE, qrText, INK);
      txt.drawLeft(p, T.qrCaption, M, end + 8 + QR_SIZE + 10, 6.5, MUTED);
    }
    return p;
  }

  function summaryPage(txt, doc, orders, credits, settings, models) {
    var p = doc.addPage(PAGE_W, PAGE_H);
    p.rect(0, 0, PAGE_W, 6, ACCENT);
    txt.draw(p, settings.sellerName || '', RIGHT, 80, 15, INK);
    txt.draw(p, T.packTitle, RIGHT, 106, 20, ACCENT);
    var all = orders.concat(credits);
    var dates = all.map(function (o) { return o.date; }).filter(Boolean).sort();
    var period = dates.length ? dates[0] + ' - ' + dates[dates.length - 1] : '';
    var sub = orders.length + ' ' + T.invoices +
      (credits.length ? '  |  ' + credits.length + ' ' + (credits.length === 1 ? T.creditNote : T.creditNotes) : '') +
      (period ? '  |  ' + period : '') + '  |  ' + T.generated + ' ' + new Date().toISOString().slice(0, 10);
    txt.draw(p, sub, RIGHT, 126, 9, MUTED);

    var y = 160;
    function head() {
      p.rect(M, y, RIGHT - M, 20, BAND);
      txt.draw(p, T.doc, COL.desc - 8, y + 13.5, 7.5, MUTED);
      txt.draw(p, T.date, COL.qty, y + 13.5, 7.5, MUTED);
      txt.draw(p, T.items, COL.unit, y + 13.5, 7.5, MUTED);
      txt.draw(p, T.vat, COL.vat, y + 13.5, 7.5, MUTED);
      txt.draw(p, T.amount, COL.amount, y + 13.5, 7.5, MUTED);
      y += 20;
    }
    head();

    var byCur = {};
    function line(label, date, items, vat, total, cur, color) {
      if (y > BOTTOM - 20) { p = doc.addPage(PAGE_W, PAGE_H); y = 70; head(); }
      txt.draw(p, label, COL.desc - 8, y + 13, 9, color || INK);
      txt.draw(p, date || '', COL.qty, y + 13, 9, MUTED);
      txt.draw(p, String(items), COL.unit, y + 13, 9, INK);
      txt.draw(p, money(vat, ''), COL.vat, y + 13, 9, MUTED);
      txt.draw(p, money(total, cur), COL.amount, y + 13, 9, color || INK);
      y += 20;
      p.line(M, y - 6, RIGHT, y - 6, 0.4, RULE);
      byCur[cur] = byCur[cur] || { net: 0, vat: 0, total: 0 };
      byCur[cur].total += total;
    }

    orders.forEach(function (o) {
      var m = models[o.id];
      line(T.invoice + ' ' + o.id, shortDate(o.date), m.lines.length, m.vatTotal, m.grossTotal, o.currency);
      byCur[o.currency].net += m.netTotal;
      byCur[o.currency].vat += m.vatTotal;
    });
    if (credits.length) {
      y += 16;
      txt.draw(p, T.creditNotes.toUpperCase(), RIGHT, y, 8, CREDIT);
      y += 12;
      credits.forEach(function (o) {
        var m = models['CN-' + o.id];
        line(T.creditNote + ' CN-' + o.id, shortDate(o.date), m.lines.length, -m.vatTotal, -m.grossTotal, o.currency, CREDIT);
        byCur[o.currency].net -= m.netTotal;
        byCur[o.currency].vat -= m.vatTotal;
      });
    }

    y += 6;
    p.line(TOT.value, y - 4, TOT.label, y - 4, 0.6, RULE);
    y += 10;
    Object.keys(byCur).forEach(function (c) {
      var t = byCur[c];
      if (y > BOTTOM) { p = doc.addPage(PAGE_W, PAGE_H); y = 70; }
      txt.draw(p, T.net + (c ? ' ' + c : ''), TOT.label, y, 9, MUTED);
      txt.draw(p, money(t.net, c), TOT.value, y, 9, INK);
      y += 14;
      txt.draw(p, T.vat + (c ? ' ' + c : ''), TOT.label, y, 9, MUTED);
      txt.draw(p, money(t.vat, c), TOT.value, y, 9, INK);
      y += 14;
      txt.draw(p, T.total, TOT.label, y, 10, INK);
      txt.draw(p, money(t.total, c), TOT.value, y, 10, INK);
      y += 18;
    });
  }

  /* ------------------------------------------------------------------ */
  /* Build                                                               */
  /* ------------------------------------------------------------------ */

  function buildArabicPdf(orders, settings) {
    settings = settings || {};
    var credits = (settings.creditOrders || []).slice();
    var withSummary = settings.includeSummary !== false && (orders.length + credits.length) > 1;

    var fontBytes = settings.fontBytes || base64ToBytes(root.NOTO_ARABIC_B64 || '');
    var font = parseFont(fontBytes);
    var widths = {};
    var toUnicode = {};
    var doc = new PDFDoc();
    var embedded = doc.embedTrueType(fontBytes, {
      name: 'NotoSansArabic', unitsPerEm: font.upem, bbox: font.bbox,
      ascent: Math.round(font.ascent * 1000 / font.upem), descent: Math.round(font.descent * 1000 / font.upem),
      capHeight: Math.round(font.ascent * 1000 / font.upem), flags: 4
    }, widths, toUnicode);
    font.res = embedded.res;   /* the resource name the page ops point at */
    var txt = makeText(doc, font, widths, toUnicode);

    var models = {};
    function modelFor(o, key) {
      var m = root.vatModel(o, settings);
      m.vatLabelAr = m.useRate ? T.vat + ' ' + m.rate + '%' : (m.vatTotal ? T.vat : '');
      models[key] = m;
      return m;
    }

    if (withSummary) {
      orders.forEach(function (o) { modelFor(o, o.id); });
      credits.forEach(function (o) { modelFor(o, 'CN-' + o.id); });
      summaryPage(txt, doc, orders, credits, settings, models);
    }

    orders.forEach(function (o) {
      var m = modelFor(o, o.id);
      drawDocument(txt, doc, o, settings, {
        kind: 'invoice',
        title: (m.vatTotal || m.useRate) ? T.taxInvoice : T.invoice,
        number: o.id,
        pageLabel: '',
        model: m
      });
    });
    credits.forEach(function (o) {
      var m = modelFor(o, 'CN-' + o.id);
      drawDocument(txt, doc, o, settings, {
        kind: 'credit',
        number: 'CN-' + o.id,
        corrects: o.id,
        model: m
      });
    });

    var total = doc.pages.length;
    var note = settings.footerNote || T.footer;
    doc.pages.forEach(function (p, i) {
      p.line(M, PAGE_H - 74, RIGHT, PAGE_H - 74, 0.5, RULE);
      txt.wrap(note, RIGHT - M - 60, 7.5, 2).forEach(function (ln, k) {
        txt.draw(p, ln, RIGHT, PAGE_H - 58 + k * 10, 7.5, MUTED);
      });
      txt.draw(p, T.page + ' ' + (i + 1) + ' ' + T.of + ' ' + total, TOT.value + 40, PAGE_H - 28, 7.5, MUTED);
    });

    return doc.build();
  }

  root.buildArabicPdf = buildArabicPdf;
  root.arabicShape = shapeArabic;
  root.arabicRuns = runsOf;

  /* A fallback for documents that are laid out in another language but have to carry
   * Arabic fields: an English invoice for a seller whose trade name and address are in
   * Arabic. It shapes the Arabic, measures it and draws it with the embedded font, and
   * leaves every string without Arabic to the caller. The font is parsed and embedded
   * only the first time a string actually needs it, so a document with no Arabic in it
   * does not grow by a byte. */
  root.arabicSupport = function (doc) {
    var ready = false, txt = null;
    function ensure() {
      if (ready) return;
      ready = true;
      var bytes = base64ToBytes(root.NOTO_ARABIC_B64 || '');
      if (!bytes || !bytes.length) return;
      var font = parseFont(bytes);
      var widths = {}, toUnicode = {};
      var embedded = doc.embedTrueType(bytes, {
        name: 'NotoSansArabic', unitsPerEm: font.upem, bbox: font.bbox,
        ascent: Math.round(font.ascent * 1000 / font.upem), descent: Math.round(font.descent * 1000 / font.upem),
        capHeight: Math.round(font.ascent * 1000 / font.upem), flags: 4
      }, widths, toUnicode);
      font.res = embedded.res;
      txt = makeText(doc, font, widths, toUnicode);
    }
    return {
      has: function (s) {
        return /[\u0600-\u06FF\uFB50-\uFDFF\uFE70-\uFEFF]/.test(String(s == null ? '' : s));
      },
      width: function (s, size) {
        ensure();
        return txt ? txt.width(runsOf(String(s)), size) : root.pdfWidthOf(String(s), size);
      },
      drawLeft: function (p, s, x, y, size, color) {
        ensure();
        if (txt) txt.drawLeft(p, String(s), x, y, size, color);
      },
      drawRight: function (p, s, xRight, y, size, color) {
        ensure();
        if (txt) txt.draw(p, String(s), xRight, y, size, color);
      }
    };
  };
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { buildArabicPdf: buildArabicPdf, shapeArabic: shapeArabic, runsOf: runsOf, parseFont: parseFont };
  }
})(typeof window !== 'undefined' ? window : globalThis);
