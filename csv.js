/* Delimited-text parsing and Amazon order-report normalisation. Pure functions. */
(function (root) {
  'use strict';

  function detectDelimiter(text) {
    var line = text.split(/\r?\n/).find(function (l) { return l.trim().length > 0; }) || '';
    var counts = { '\t': 0, ',': 0, ';': 0 };
    var inQ = false;
    for (var i = 0; i < line.length; i++) {
      var ch = line.charAt(i);
      if (ch === '"') inQ = !inQ;
      else if (!inQ && counts.hasOwnProperty(ch)) counts[ch]++;
    }
    var best = '\t';
    Object.keys(counts).forEach(function (d) { if (counts[d] > counts[best]) best = d; });
    return best;
  }

  function parseDelimited(text) {
    text = String(text || '').replace(/^\uFEFF/, '');
    var d = detectDelimiter(text);
    var rows = [], row = [], field = '', inQ = false;
    for (var i = 0; i < text.length; i++) {
      var ch = text.charAt(i);
      if (inQ) {
        if (ch === '"') {
          if (text.charAt(i + 1) === '"') { field += '"'; i++; }
          else inQ = false;
        } else field += ch;
      } else if (ch === '"') inQ = true;
      else if (ch === d) { row.push(field); field = ''; }
      else if (ch === '\n') { row.push(field); rows.push(row); row = []; field = ''; }
      else if (ch === '\r') { /* skip */ }
      else field += ch;
    }
    if (field.length || row.length) { row.push(field); rows.push(row); }
    rows = rows.filter(function (r) { return r.some(function (c) { return String(c).trim() !== ''; }); });
    if (!rows.length) return { headers: [], rows: [], delimiter: d };
    var headers = rows.shift().map(function (h) { return String(h).trim().toLowerCase(); });
    return { headers: headers, rows: rows, delimiter: d };
  }

  var ALIASES = {
    orderId: ['order-id', 'amazon-order-id', 'order id', 'amazon order id', 'orderid'],
    date: ['purchase-date', 'order-date', 'purchase date', 'order date', 'date'],
    sku: ['sku', 'seller-sku', 'msku'],
    name: ['product-name', 'item-name', 'title', 'product name'],
    qty: ['quantity-purchased', 'quantity', 'qty'],
    currency: ['currency', 'order-currency'],
    unitPrice: ['unit-price', 'item-unit-price'],
    itemPrice: ['item-price', 'item-price-amount', 'price'],
    itemTax: ['item-tax', 'item-tax-amount'],
    shipPrice: ['shipping-price', 'shipping-price-amount'],
    shipTax: ['shipping-tax', 'shipping-tax-amount'],
    itemPromo: ['item-promotion-discount', 'item-promo-discount'],
    shipPromo: ['ship-promotion-discount', 'ship-promo-discount'],
    buyer: ['recipient-name', 'buyer-name', 'ship-name', 'customer-name'],
    addr1: ['ship-address-1', 'shipping-address-1'],
    addr2: ['ship-address-2', 'shipping-address-2'],
    city: ['ship-city', 'shipping-city'],
    state: ['ship-state', 'shipping-state'],
    postal: ['ship-postal-code', 'shipping-postal-code'],
    country: ['ship-country', 'shipping-country'],
    channel: ['sales-channel', 'marketplace', 'channel'],
    buyerTaxId: ['buyer-tax-registration-id', 'buyer-tax-id', 'buyer-vat-number', 'vat-number', 'buyer-vat-id']
  };

  function index(headers) {
    var map = {};
    Object.keys(ALIASES).forEach(function (key) {
      for (var i = 0; i < ALIASES[key].length; i++) {
        var at = headers.indexOf(ALIASES[key][i]);
        if (at >= 0) { map[key] = at; return; }
      }
    });
    return map;
  }

  /* Reads a number from a report cell. Amazon's own reports use a plain period
   * decimal, but a file that has been through a spreadsheet in a comma-decimal
   * locale arrives as 1.234,56 or 1,23, and reading that as 1.23456 would put a
   * wrong amount on an invoice. When both separators appear, the rightmost one
   * is the decimal point; a comma on its own is a decimal comma unless it sits
   * in front of exactly three digits, which reads as a thousands separator. */
  function num(v) {
    if (v == null) return 0;
    var s = String(v).trim().replace(/[^0-9.,\-]/g, '');
    if (!s) return 0;
    var lastDot = s.lastIndexOf('.'), lastComma = s.lastIndexOf(',');
    if (lastDot >= 0 && lastComma >= 0) {
      if (lastComma > lastDot) s = s.replace(/\./g, '').replace(/,/g, '.');
      else s = s.replace(/,/g, '');
    } else if (lastComma >= 0) {
      var parts = s.split(',');
      if (parts.length === 2 && parts[1].length > 0 && parts[1].length <= 2) s = parts[0] + '.' + parts[1];
      else s = s.replace(/,/g, '');
    }
    var f = parseFloat(s);
    return isFinite(f) ? f : 0;
  }

  function cleanDate(v) {
    var s = String(v || '').trim();
    if (!s) return '';
    var m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (m) return m[1] + '-' + m[2] + '-' + m[3];
    var d = new Date(s);
    if (!isNaN(d.getTime())) {
      return d.getUTCFullYear() + '-' + ('0' + (d.getUTCMonth() + 1)).slice(-2) + '-' + ('0' + d.getUTCDate()).slice(-2);
    }
    return s;
  }

  function normalizeOrders(parsed, opts) {
    opts = opts || {};
    var priceMode = opts.priceMode || 'line'; // 'line' = item-price is the line total, 'unit' = per unit
    var map = index(parsed.headers);
    if (map.orderId == null || map.itemPrice == null) {
      throw new Error('This file does not look like an Amazon order report: it needs an order-id column and an item-price column. Found columns: ' +
        parsed.headers.slice(0, 12).join(', ') + '. In Seller Central it is Orders > Order Reports > All Orders Report. A settlement or fee report goes in step 2.');
    }
    var statusIdx = parsed.headers.indexOf('order-status') >= 0 ? parsed.headers.indexOf('order-status') : parsed.headers.indexOf('item-status');
    var orders = {}, cancelled = {}, list = [], cancelledList = [], skipped = 0;
    parsed.rows.forEach(function (r) {
      var id = String(r[map.orderId] || '').trim();
      if (!id) return;
      /* A cancelled row is kept, not thrown away: the seller needs a credit note for it. */
      var isCancelled = statusIdx >= 0 && /cancel/i.test(String(r[statusIdx] || ''));
      if (isCancelled) skipped++;
      var target = isCancelled ? cancelled : orders;
      var qty = Math.max(1, Math.round(num(r[map.qty])) || 1);
      var rawPrice = num(r[map.itemPrice]);
      var unit = map.unitPrice != null ? num(r[map.unitPrice]) : (priceMode === 'unit' ? rawPrice : rawPrice / qty);
      var line = unit * qty;
      var o = target[id];
      if (!o) {
        o = target[id] = {
          id: id,
          cancelled: isCancelled,
          date: cleanDate(r[map.date]),
          currency: String((map.currency != null ? r[map.currency] : '') || '').trim(),
          buyer: String((map.buyer != null ? r[map.buyer] : '') || '').trim(),
          buyerTaxId: String((map.buyerTaxId != null ? r[map.buyerTaxId] : '') || '').trim(),
          address: [map.addr1, map.addr2].map(function (i) { return i != null ? String(r[i] || '').trim() : ''; }).filter(Boolean),
          city: String((map.city != null ? r[map.city] : '') || '').trim(),
          state: String((map.state != null ? r[map.state] : '') || '').trim(),
          postal: String((map.postal != null ? r[map.postal] : '') || '').trim(),
          country: String((map.country != null ? r[map.country] : '') || '').trim(),
          channel: String((map.channel != null ? r[map.channel] : '') || '').trim(),
          items: [],
          shipping: 0, shipTax: 0, discounts: 0, tax: 0
        };
        (isCancelled ? cancelledList : list).push(o);
      }
      o.items.push({
        sku: String((map.sku != null ? r[map.sku] : '') || '').trim(),
        name: String((map.name != null ? r[map.name] : '') || '').trim() || '(item)',
        qty: qty, unit: unit, line: line
      });
      o.tax += num(map.itemTax != null ? r[map.itemTax] : 0);
      o.shipping += num(map.shipPrice != null ? r[map.shipPrice] : 0);
      o.shipTax += num(map.shipTax != null ? r[map.shipTax] : 0);
      o.discounts += num(map.itemPromo != null ? r[map.itemPromo] : 0) + num(map.shipPromo != null ? r[map.shipPromo] : 0);
      if (!o.currency && map.currency != null) o.currency = String(r[map.currency] || '').trim();
    });
    function finish(arr) {
      arr.forEach(function (o) {
        o.subtotal = o.items.reduce(function (s, it) { return s + it.line; }, 0);
        o.taxTotal = o.tax + o.shipTax;
        o.total = o.subtotal + o.shipping + o.taxTotal - o.discounts;
      });
      arr.sort(function (a, b) { return (a.date + a.id) < (b.date + b.id) ? -1 : 1; });
    }
    finish(list);
    finish(cancelledList);
    if (!list.length && !cancelledList.length) {
      throw new Error('That file has the right columns but no order rows in it. Check the date range the report was run for, or drop the file again.');
    }
    list.cancelled = cancelledList;
    list.skippedCancelled = skipped;
    return list;
  }

  var api = { parseDelimited: parseDelimited, normalizeOrders: normalizeOrders, detectDelimiter: detectDelimiter };
  Object.keys(api).forEach(function (k) { root[k] = api[k]; });
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
