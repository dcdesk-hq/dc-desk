/* Invoice layout. Takes normalised orders, returns PDF bytes. Pure: no DOM, no network. */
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

  /* Set for the document being drawn when it may carry Arabic fields (an English invoice
   * for a seller whose trade name or address is in Arabic). Null means every string is
   * drawn exactly as it always was. */
  var AR = null;

  function textWidth(str, size, bold) {
    if (AR && AR.has(str)) return AR.width(str, size);
    return root.pdfWidthOf(str, size, bold);
  }

  /* Draws Arabic fields with the embedded font instead of letting them fall through to
   * Helvetica, which cannot encode a single Arabic letter and prints question marks. */
  function patchPage(p) {
    var t = p.text, tr = p.textRight, tc = p.textCenter;
    p.text = function (x, y, size, weight, color, str) {
      if (!AR.has(str)) return t.call(p, x, y, size, weight, color, str);
      AR.drawLeft(p, str, x, y, size, color);
      return p;
    };
    p.textRight = function (xRight, y, size, weight, color, str) {
      if (!AR.has(str)) return tr.call(p, xRight, y, size, weight, color, str);
      AR.drawRight(p, str, xRight, y, size, color);
      return p;
    };
    p.textCenter = function (xCenter, y, size, weight, color, str) {
      if (!AR.has(str)) return tc.call(p, xCenter, y, size, weight, color, str);
      AR.drawLeft(p, str, xCenter - AR.width(str, size) / 2, y, size, color);
      return p;
    };
  }

  function newDoc() {
    var d = new PDFDoc();
    var addPage = d.addPage;
    d.addPage = function (w, h) {
      var p = addPage.call(d, w, h);
      if (AR) patchPage(p);
      return p;
    };
    return d;
  }
  var BOTTOM = PAGE_H - 112;

  function round2(v) {
    var n = Number(v);
    if (!isFinite(n)) n = 0;
    return Math.round(n * 100) / 100;
  }

  function money(v, cur) {
    var sign = v < 0 ? '-' : '';
    var a = Math.abs(v);
    var s = a.toFixed(2).split('.');
    s[0] = s[0].replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    var code = (cur || '').toUpperCase();
    return (code ? code + ' ' : '') + sign + s[0] + '.' + s[1];
  }

  function fit(str, maxW, size, bold) {
    var s = String(str == null ? '' : str);
    if (textWidth(s, size, bold) <= maxW) return s;
    while (s.length > 1 && textWidth(s + '...', size, bold) > maxW) s = s.slice(0, -1);
    return s.replace(/[\s,.;:-]+$/, '') + '...';
  }

  /* Breaks text into at most maxLines lines that fit maxW. The last line is trimmed with ... */
  function wrapLines(str, maxW, size, bold, maxLines) {
    var words = String(str == null ? '' : str).split(/\s+/).filter(Boolean);
    var lines = [], line = '';
    for (var i = 0; i < words.length; i++) {
      var test = line ? line + ' ' + words[i] : words[i];
      if (textWidth(test, size, bold) > maxW && line) { lines.push(line); line = words[i]; }
      else line = test;
    }
    if (line) lines.push(line);
    if (!lines.length) lines.push('');
    if (lines.length > maxLines) {
      lines = lines.slice(0, maxLines);
      lines[maxLines - 1] = fit(lines[maxLines - 1], maxW, size, bold);
    }
    return lines;
  }

  function shortDate(d) {
    if (!d) return '';
    var p = d.split('-');
    return p.length === 3 ? p[0] + '-' + p[1] + '-' + p[2] : d;
  }

  /* ------------------------------------------------------------------ */
  /* Money model                                                         */
  /* ------------------------------------------------------------------ */

  /* Works out net, VAT and gross for one order. Pure and exported, so the arithmetic can be
   * tested on its own. Three modes:
   *   file    the tax amounts the export reports (what the tool has always done)
   *   rate    work VAT out at the seller's own rate, prices inclusive or exclusive
   *   none    no VAT line; the totals stay what the buyer paid
   * In every mode grossTotal is a total the seller can check line by line: each line is
   * rounded to two decimals and the totals are the sums of those lines, never a separate
   * calculation that can disagree with them. */
  function vatModel(order, settings) {
    settings = settings || {};
    var mode = settings.vatMode || 'file';
    var rate = Number(settings.vatRate);
    if (!isFinite(rate) || rate < 0) rate = 0;
    var basis = settings.vatBasis === 'exclusive' ? 'exclusive' : 'inclusive';
    var useRate = mode === 'rate' && rate > 0;
    var r = rate / 100;

    var items = order.items || [];
    var perLineTax = mode === 'file' && items.length ? round2((order.tax || 0) / items.length) : 0;

    var lines = items.map(function (it) {
      var gross = round2(it.line);
      var net = gross, vat = perLineTax;
      if (useRate) {
        if (basis === 'inclusive') { net = round2(gross / (1 + r)); vat = round2(gross - net); }
        else { vat = round2(gross * r); }
      } else if (mode === 'none') {
        vat = 0;
      }
      return {
        name: it.name, sku: it.sku, qty: it.qty,
        net: net, vat: vat, gross: round2(net + vat)
      };
    });

    var subtotal = round2(items.reduce(function (s, it) { return s + round2(it.line); }, 0));
    var shipping = round2(order.shipping);
    var discounts = round2(order.discounts);
    var reportedTax = round2(order.taxTotal);

    var netSubtotal = round2(lines.reduce(function (s, l) { return s + l.net; }, 0));
    var vatItems = round2(lines.reduce(function (s, l) { return s + l.vat; }, 0));

    var netShipping = shipping, vatShipping = 0;
    var netDiscounts = discounts, vatDiscounts = 0;
    if (useRate) {
      if (shipping) {
        if (basis === 'inclusive') { netShipping = round2(shipping / (1 + r)); vatShipping = round2(shipping - netShipping); }
        else vatShipping = round2(shipping * r);
      }
      if (discounts) {
        if (basis === 'inclusive') { netDiscounts = round2(discounts / (1 + r)); vatDiscounts = round2(discounts - netDiscounts); }
        else vatDiscounts = round2(discounts * r);
      }
    }

    var netTotal, vatTotal, grossTotal, vatLabel = '';
    if (useRate) {
      netTotal = round2(netSubtotal + netShipping - netDiscounts);
      vatTotal = round2(vatItems + vatShipping - vatDiscounts);
      grossTotal = round2(netTotal + vatTotal);
      vatLabel = 'VAT ' + (Math.round(rate * 100) / 100) + '%';
    } else if (mode === 'none') {
      netTotal = round2(subtotal + shipping - discounts + reportedTax);
      vatTotal = 0;
      grossTotal = netTotal;
    } else {
      netTotal = round2(subtotal + shipping - discounts);
      vatTotal = reportedTax;
      grossTotal = round2(netTotal + vatTotal);
      vatLabel = 'Tax (as reported)';
    }

    return {
      mode: mode, rate: rate, basis: basis, useRate: useRate,
      lines: lines,
      netSubtotal: netSubtotal,
      netShipping: netShipping, vatShipping: vatShipping,
      netDiscounts: netDiscounts, vatDiscounts: vatDiscounts,
      netTotal: netTotal, vatTotal: vatTotal, grossTotal: grossTotal,
      vatLabel: vatLabel,
      showVatColumn: useRate || mode === 'file'
    };
  }

  /* ------------------------------------------------------------------ */
  /* Page parts                                                          */
  /* ------------------------------------------------------------------ */

  function header(p, o, settings, opts) {
    var accent = opts.kind === 'credit' ? CREDIT : ACCENT;
    p.rect(0, 0, PAGE_W, 6, accent);

    var y = 72;
    p.text(M, y, 15, 'B', INK, settings.sellerName || 'Your business name');
    y += 16;
    (settings.sellerLines || []).forEach(function (l) {
      if (!String(l).trim()) return;
      p.text(M, y, 8.5, 'R', MUTED, l);
      y += 12;
    });
    if (settings.vatId) {
      p.text(M, y + 2, 8.5, 'B', MUTED, 'Tax / VAT ID: ' + settings.vatId);
    }

    p.textRight(RIGHT, 82, 22, 'B', accent, opts.kind === 'credit' ? 'CREDIT NOTE' : 'INVOICE');
    p.textRight(RIGHT, 100, 9.5, 'R', INK, 'No. ' + opts.number);
    if (o.date) p.textRight(RIGHT, 114, 9.5, 'R', MUTED, 'Date ' + shortDate(o.date));
    if (opts.corrects) p.textRight(RIGHT, 128, 8.5, 'R', MUTED, 'Cancels invoice No. ' + opts.corrects);
    if (opts.pageLabel) p.textRight(RIGHT, 142, 8, 'R', MUTED, opts.pageLabel);

    p.line(M, 156, RIGHT, 156, 0.8, RULE);

    var colL = M, colR = 330;
    p.text(colL, 178, 7.5, 'B', MUTED, 'BILL TO');
    var by = 194;
    if (o.buyer) { p.text(colL, by, 10, 'B', INK, fit(o.buyer, 260, 10, 'B')); by += 13; }
    (o.address || []).forEach(function (l) { p.text(colL, by, 9, 'R', INK, fit(l, 260, 9)); by += 12; });
    var town = [o.city, o.state, o.postal].filter(Boolean).join(', ');
    if (town) { p.text(colL, by, 9, 'R', INK, fit(town, 260, 9)); by += 12; }
    if (o.country) { p.text(colL, by, 9, 'R', INK, fit(o.country, 260, 9)); by += 12; }
    if (o.buyerTaxId) { p.text(colL, by, 8.5, 'R', MUTED, fit('VAT ID: ' + o.buyerTaxId, 260, 8.5)); by += 12; }
    if (!o.buyer && !(o.address || []).length && !town) { p.text(colL, by, 9, 'R', MUTED, 'Buyer details not in the export'); by += 12; }

    p.text(colR, 178, 7.5, 'B', MUTED, 'ORDER');
    var ry = 194;
    p.text(colR, ry, 9, 'R', INK, fit('Order ' + o.id, 215, 9)); ry += 12;
    if (o.channel) { p.text(colR, ry, 9, 'R', MUTED, fit('Channel ' + o.channel, 215, 9)); ry += 12; }
    p.text(colR, ry, 9, 'R', MUTED, (o.items || []).length + ((o.items || []).length === 1 ? ' line item' : ' line items')); ry += 12;
    if (opts.kind === 'credit') {
      p.text(colR, ry, 8.5, 'R', MUTED, fit(opts.reason || 'Order cancelled', 215, 8.5)); ry += 12;
    }

    return Math.max(by, ry) + 18;
  }

  function columnX() {
    return { qty: 330, unit: 402, vat: 470, amount: RIGHT - 4 };
  }

  function tableHeader(p, y, model, kind) {
    var x = columnX();
    p.rect(M, y, RIGHT - M, 20, BAND);
    p.text(M + 8, y + 13.5, 7.5, 'B', MUTED, 'DESCRIPTION');
    p.textRight(x.qty, y + 13.5, 7.5, 'B', MUTED, 'QTY');
    p.textRight(x.unit, y + 13.5, 7.5, 'B', MUTED, 'UNIT');
    if (model.showVatColumn) p.textRight(x.vat, y + 13.5, 7.5, 'B', MUTED, model.useRate ? 'VAT' : 'TAX');
    p.textRight(x.amount, y + 13.5, 7.5, 'B', MUTED, kind === 'credit' ? 'CREDIT' : 'AMOUNT');
    return y + 20;
  }

  function rowLines(row) {
    return wrapLines(row.name, 240, 9, false, 2);
  }

  function rowHeight(row) {
    var h = 13 + (rowLines(row).length - 1) * 11 + 11;
    if (row.sku) h += 12;
    return Math.max(24, h);
  }

  function drawRow(p, row, y, model, kind) {
    var x = columnX();
    var sign = kind === 'credit' ? -1 : 1;
    var names = rowLines(row);
    names.forEach(function (ln, i) { p.text(M + 8, y + 13 + i * 11, 9, 'R', INK, ln); });
    var after = y + 13 + (names.length - 1) * 11;
    if (row.sku) p.text(M + 8, after + 11, 7.5, 'R', MUTED, fit(row.sku, 240, 7.5));
    p.textRight(x.qty, y + 13, 9, 'R', INK, String(sign * row.qty));
    p.textRight(x.unit, y + 13, 9, 'R', INK, money(sign * round2(row.qty ? row.net / row.qty : row.net), ''));
    if (model.showVatColumn) p.textRight(x.vat, y + 13, 9, 'R', MUTED, money(sign * row.vat, ''));
    p.textRight(x.amount, y + 13, 9, 'R', INK, money(sign * row.gross, ''));
  }

  /* The lines printed under the totals, and how tall the totals block will be.
   * Both are worked out from the same list so a page break can never leave the
   * totals stranded on a page of their own. */
  function totalsNotes(model, kind) {
    var notes = [];
    if (model.useRate) {
      notes.push(model.vatLabel + ' worked out on the line amounts, prices in the export ' +
        (model.basis === 'inclusive' ? 'include VAT.' : 'exclude VAT, so the total is higher than the buyer paid.'));
    }
    if (kind === 'credit') {
      notes.push('This credit note cancels the invoice for the same order. It is issued because the export marks the order as cancelled.');
    }
    return notes;
  }

  function lineCount(text, maxW, size) {
    var words = String(text || '').split(/\s+/).filter(Boolean), line = '', n = 1;
    for (var i = 0; i < words.length; i++) {
      var test = line ? line + ' ' + words[i] : words[i];
      if (textWidth(test, size) > maxW && line) { n++; line = words[i]; }
      else line = test;
    }
    return n;
  }

  function totalsNeeded(model, kind, left) {
    var h = 10;
    var rows = 1;
    if (model.netShipping) rows++;
    if (model.netDiscounts) rows++;
    if (model.vatTotal || model.useRate) rows++;
    h += rows * 14;
    h += 6 + 18;
    var noteW = RIGHT - (left || M) - 150;
    totalsNotes(model, kind).forEach(function (n) {
      h += 12 * lineCount(n, noteW, 7.5);
    });
    return h + 4;
  }

  function totalsBlock(p, o, model, y, kind, left) {
    var sign = kind === 'credit' ? -1 : 1;
    var labelX = 430, valueX = RIGHT - 4;
    var cur = o.currency;
    y += 10;

    function row(label, value, bold, color) {
      p.textRight(labelX, y, bold ? 10 : 9, bold ? 'B' : 'R', bold ? INK : MUTED, label);
      p.textRight(valueX, y, bold ? 10 : 9, bold ? 'B' : 'R', color || INK, money(sign * value, cur));
      y += bold ? 18 : 14;
    }

    if (model.vatTotal || model.useRate) row('Subtotal (net)', model.netSubtotal, false);
    else row('Subtotal', model.netSubtotal, false);
    if (model.netShipping) row('Shipping', model.netShipping, false);
    if (model.netDiscounts) row('Discounts', -model.netDiscounts, false);
    if (model.vatTotal || model.useRate) row(model.vatLabel || 'VAT', model.vatTotal, false);
    p.line(labelX - 60, y - 4, RIGHT, y - 4, 0.6, RULE);
    y += 6;
    row(kind === 'credit' ? 'Credit total' : 'Total', model.grossTotal, true, kind === 'credit' ? CREDIT : INK);

    var noteX = left || M;
    totalsNotes(model, kind).forEach(function (n) {
      wrap(p, n, noteX, y + 2, RIGHT - noteX - 150, 7.5, MUTED, 10);
      y += 12;
    });
    return y;
  }

  /* The ZATCA QR sits to the left of the totals, so it never pushes the table around. */
  var QR_SIZE = 74, QR_BLOCK = QR_SIZE + 14;

  function drawQr(p, y, text) {
    root.zatcaDraw(p, M, y + 10, QR_SIZE, text, INK);
    p.text(M, y + 10 + QR_SIZE + 10, 6.5, 'R', MUTED, 'ZATCA QR (five tags)');
  }

  function footer(p, settings, note) {
    p.line(M, PAGE_H - 74, RIGHT, PAGE_H - 74, 0.5, RULE);
    wrap(p, note, M, PAGE_H - 58, RIGHT - M - 90, 7.5, MUTED, 10);
  }

  function drawDocument(doc, o, settings, opts) {
    var model = opts.model || vatModel(o, settings);
    var p = doc.addPage(PAGE_W, PAGE_H);
    var y = header(p, o, settings, opts);
    y = tableHeader(p, y, model, opts.kind);

    var continued = false;
    var qrText = settings.zatcaQr ? (root.zatcaPayload(o, model, settings) || '') : '';
    var noteLeft = qrText ? M + QR_SIZE + 20 : M;
    var need = Math.max(totalsNeeded(model, opts.kind, noteLeft), qrText ? QR_BLOCK : 0);
    (model.lines).forEach(function (row, idx) {
      var h = rowHeight(row);
      var last = idx === model.lines.length - 1;
      if (y + h + (last ? need : 0) > BOTTOM) {
        p = doc.addPage(PAGE_W, PAGE_H);
        y = 64;
        p.text(M, y, 9, 'B', INK, fit((opts.kind === 'credit' ? 'Credit note' : 'Invoice') + ' No. ' + opts.number + ' (continued)', 300, 9, 'B'));
        y += 14;
        y = tableHeader(p, y, model, opts.kind);
        continued = true;
      }
      drawRow(p, row, y, model, opts.kind);
      y += h;
      p.line(M, y - 7, RIGHT, y - 7, 0.4, RULE);
    });

    if (y + need > BOTTOM) {
      p = doc.addPage(PAGE_W, PAGE_H);
      y = 70;
      p.text(M, y, 9, 'B', INK, fit((opts.kind === 'credit' ? 'Credit note' : 'Invoice') + ' No. ' + opts.number + ' (continued)', 300, 9, 'B'));
      y += 16;
      continued = true;
    }

    totalsBlock(p, o, model, y, opts.kind, noteLeft);
    if (qrText) drawQr(p, y, qrText);
    return continued;
  }

  function summaryPage(doc, orders, credits, settings, models) {
    var sp = doc.addPage(PAGE_W, PAGE_H);
    sp.rect(0, 0, PAGE_W, 6, ACCENT);
    sp.text(M, 80, 15, 'B', INK, settings.sellerName || 'Your business name');
    sp.text(M, 104, 20, 'B', ACCENT, 'Invoice pack');
    var all = orders.concat(credits);
    var dates = all.map(function (o) { return o.date; }).filter(Boolean).sort();
    var period = dates.length ? shortDate(dates[0]) + ' to ' + shortDate(dates[dates.length - 1]) : '';
    sp.text(M, 124, 9, 'R', MUTED, orders.length + (orders.length === 1 ? ' invoice' : ' invoices') +
      (credits.length ? '  |  ' + credits.length + (credits.length === 1 ? ' credit note' : ' credit notes') : '') +
      (period ? '  |  ' + period : '') + '  |  generated ' + new Date().toISOString().slice(0, 10));

    var x = columnX();
    var y = 158;
    function head() {
      sp.rect(M, y, RIGHT - M, 20, BAND);
      sp.text(M + 8, y + 13.5, 7.5, 'B', MUTED, 'DOCUMENT');
      sp.text(240, y + 13.5, 7.5, 'B', MUTED, 'DATE');
      sp.textRight(x.qty, y + 13.5, 7.5, 'B', MUTED, 'ITEMS');
      sp.textRight(x.vat, y + 13.5, 7.5, 'B', MUTED, 'VAT');
      sp.textRight(x.amount, y + 13.5, 7.5, 'B', MUTED, 'TOTAL');
      y += 20;
    }
    head();

    var byCur = {};
    function line(label, date, items, vat, total, cur, color) {
      if (y > BOTTOM - 20) { sp = doc.addPage(PAGE_W, PAGE_H); y = 70; head(); }
      sp.text(M + 8, y + 13, 9, 'R', color || INK, fit(label, 180, 9));
      sp.text(240, y + 13, 9, 'R', MUTED, date || '');
      sp.textRight(x.qty, y + 13, 9, 'R', INK, String(items));
      sp.textRight(x.vat, y + 13, 9, 'R', MUTED, vat == null ? '' : money(vat, ''));
      sp.textRight(x.amount, y + 13, 9, 'R', color || INK, money(total, cur));
      y += 20;
      sp.line(M, y - 6, RIGHT, y - 6, 0.4, RULE);
      byCur[cur] = byCur[cur] || { net: 0, vat: 0, total: 0 };
      byCur[cur].total += total;
    }

    orders.forEach(function (o) {
      var m = models[o.id] || vatModel(o, settings);
      line('Invoice ' + o.id, shortDate(o.date), m.lines.length, m.vatTotal, m.grossTotal, o.currency);
      byCur[o.currency].net += m.netTotal;
      byCur[o.currency].vat += m.vatTotal;
    });

    if (credits.length) {
      y += 16;
      sp.text(M, y, 8, 'B', CREDIT, 'CREDIT NOTES FOR CANCELLED ORDERS');
      y += 12;
      credits.forEach(function (o) {
        var m = models['CN-' + o.id] || vatModel(o, settings);
        line('Credit note CN-' + o.id, shortDate(o.date), m.lines.length, -m.vatTotal, -m.grossTotal, o.currency, CREDIT);
        byCur[o.currency].net -= m.netTotal;
        byCur[o.currency].vat -= m.vatTotal;
      });
    }

    y += 6;
    sp.line(370, y - 4, RIGHT, y - 4, 0.6, RULE);
    y += 10;
    Object.keys(byCur).forEach(function (c, idx) {
      var t = byCur[c];
      if (y > BOTTOM) { sp = doc.addPage(PAGE_W, PAGE_H); y = 70; }
      sp.textRight(430, y, 9, 'R', MUTED, 'Net' + (c ? ' ' + c : ''));
      sp.textRight(RIGHT - 4, y, 9, 'R', INK, money(t.net, c));
      y += 14;
      sp.textRight(430, y, 9, 'R', MUTED, 'VAT' + (c ? ' ' + c : ''));
      sp.textRight(RIGHT - 4, y, 9, 'R', INK, money(t.vat, c));
      y += 14;
      sp.textRight(430, y, 10, 'B', INK, idx === 0 ? 'Total' : 'Total ' + c);
      sp.textRight(RIGHT - 4, y, 10, 'B', INK, money(t.total, c));
      y += 18;
    });
  }

  function buildInvoicePdf(orders, settings) {
    settings = settings || {};
    var credits = (settings.creditOrders || []).slice();
    var withSummary = settings.includeSummary !== false && (orders.length + credits.length) > 1;
    var models = {};

    function render(doc, numbering) {
      AR = root.arabicSupport ? root.arabicSupport(doc) : null;
      if (withSummary) summaryPage(doc, orders, credits, settings, models);
      var n = 0;
      orders.forEach(function (o) {
        var m = vatModel(o, settings);
        models[o.id] = m;
        n++;
        drawDocument(doc, o, settings, {
          kind: 'invoice',
          number: o.id,
          title: 'INVOICE',
          pageLabel: 'Invoice ' + n + ' of ' + orders.length +
            (credits.length ? '  |  ' + credits.length + (credits.length === 1 ? ' credit note' : ' credit notes') : ''),
          model: m
        });
      });
      credits.forEach(function (o) {
        var m = vatModel(o, settings);
        models['CN-' + o.id] = m;
        drawDocument(doc, o, settings, {
          kind: 'credit',
          number: 'CN-' + o.id,
          corrects: o.id,
          reason: 'Order cancelled (order-status in the export)',
          model: m
        });
      });
      return doc.pages.length;
    }

    var probe = newDoc();
    render(probe, 0);

    var doc = newDoc();
    var total = render(doc, 1);

    /* Footers are drawn last, once the page count is known. */
    var note = settings.footerNote || 'Generated from the seller\'s own Amazon order export. This document was produced on the seller\'s device; no order data was uploaded anywhere.';
    doc.pages.forEach(function (p, i) {
      footer(p, settings, note);
      p.textRight(RIGHT, PAGE_H - 28, 7.5, 'R', MUTED, 'Page ' + (i + 1) + ' of ' + total);
    });

    return doc.build();
  }

  function wrap(p, text, x, y, maxW, size, color, lh) {
    var words = String(text || '').split(/\s+/), line = '';
    for (var i = 0; i < words.length; i++) {
      var test = line ? line + ' ' + words[i] : words[i];
      if (textWidth(test, size) > maxW && line) {
        p.text(x, y, size, 'R', color, line);
        y += lh; line = words[i];
      } else line = test;
    }
    if (line) p.text(x, y, size, 'R', color, line);
  }

  root.buildInvoicePdf = buildInvoicePdf;
  root.vatModel = vatModel;
  if (typeof module !== 'undefined' && module.exports) module.exports = { buildInvoicePdf: buildInvoicePdf, vatModel: vatModel };
})(typeof window !== 'undefined' ? window : globalThis);
