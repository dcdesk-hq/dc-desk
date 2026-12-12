/* The five-tag QR that Saudi Arabia's ZATCA asks for on simplified tax invoices.
 *
 * The tag layout comes from ZATCA's own QR code specification (QRCodeCreation.pdf):
 * each tag is one byte of tag number, one byte of length, then that many bytes of
 * UTF-8 value, and the whole thing is base64 encoded. Phase 1 defines five tags:
 *   1 seller name, 2 seller VAT number, 3 timestamp, 4 total with VAT, 5 VAT total.
 *
 * This builds the payload and draws the code. It does not claim the invoice is
 * ZATCA-compliant: that needs the seller's own e-invoicing solution.
 */
(function (root) {
  'use strict';

  function utf8Bytes(str) {
    var out = [];
    var s = String(str == null ? '' : str);
    for (var i = 0; i < s.length; i++) {
      var c = s.charCodeAt(i);
      if (c < 0x80) out.push(c);
      else if (c < 0x800) { out.push(0xC0 | (c >> 6), 0x80 | (c & 0x3F)); }
      else if (c >= 0xD800 && c <= 0xDBFF && i + 1 < s.length) {
        var c2 = s.charCodeAt(++i);
        var cp = 0x10000 + ((c - 0xD800) << 10) + (c2 - 0xDC00);
        out.push(0xF0 | (cp >> 18), 0x80 | ((cp >> 12) & 0x3F), 0x80 | ((cp >> 6) & 0x3F), 0x80 | (cp & 0x3F));
      } else { out.push(0xE0 | (c >> 12), 0x80 | ((c >> 6) & 0x3F), 0x80 | (c & 0x3F)); }
    }
    return out;
  }

  var B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

  function base64(bytes) {
    var out = '';
    for (var i = 0; i < bytes.length; i += 3) {
      var b0 = bytes[i], b1 = bytes[i + 1], b2 = bytes[i + 2];
      out += B64.charAt(b0 >> 2);
      out += B64.charAt(((b0 & 3) << 4) | ((b1 || 0) >> 4));
      out += i + 1 < bytes.length ? B64.charAt(((b1 & 15) << 2) | ((b2 || 0) >> 6)) : '=';
      out += i + 2 < bytes.length ? B64.charAt(b2 & 63) : '=';
    }
    return out;
  }

  function tag(num, value) {
    var bytes = utf8Bytes(value);
    if (bytes.length > 255) bytes = bytes.slice(0, 255);
    return [num, bytes.length].concat(bytes);
  }

  function amount(v) {
    var n = Number(v);
    if (!isFinite(n)) n = 0;
    return (Math.round(n * 100) / 100).toFixed(2);
  }

  /* The order date is all the export gives us, so the time part is midnight UTC. */
  function timestamp(o) {
    var d = String((o && o.date) || '').slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return '';
    return d + 'T00:00:00Z';
  }

  function tlv(o, model, settings) {
    settings = settings || {};
    var bytes = [];
    bytes = bytes.concat(tag(1, settings.sellerName || ''));
    bytes = bytes.concat(tag(2, settings.vatId || ''));
    bytes = bytes.concat(tag(3, timestamp(o)));
    bytes = bytes.concat(tag(4, amount(model.grossTotal)));
    bytes = bytes.concat(tag(5, amount(model.vatTotal)));
    return bytes;
  }

  /* Empty string when there is nothing to encode, so callers can skip the code. */
  function payload(o, model, settings) {
    settings = settings || {};
    if (!String(settings.vatId || '').trim()) return '';
    if (!String(settings.sellerName || '').trim()) return '';
    if (!model || !isFinite(Number(model.grossTotal))) return '';
    return base64(tlv(o, model, settings));
  }

  /* Draws the code with the four-module quiet zone the standard asks for.
   * Dark runs are merged per row so the PDF stays small. */
  function draw(p, x, y, size, text, dark) {
    var matrix = root.qrMatrix(text, { level: 'M' });
    var n = matrix.size, quiet = 4, span = n + quiet * 2;
    var mod = size / span;
    p.rect(x, y, size, size, [1, 1, 1]);
    for (var r = 0; r < n; r++) {
      var c = 0;
      while (c < n) {
        if (!matrix.modules[r][c]) { c++; continue; }
        var start = c;
        while (c < n && matrix.modules[r][c]) c++;
        p.rect(x + (quiet + start) * mod, y + (quiet + r) * mod,
          (c - start) * mod + 0.03, mod + 0.03, dark || [0, 0, 0]);
      }
    }
    return { size: size, modules: n };
  }

  root.zatcaTlv = tlv;
  root.zatcaPayload = payload;
  root.zatcaDraw = draw;
  root.zatcaBase64 = base64;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { tlv: tlv, payload: payload, draw: draw, base64: base64, utf8Bytes: utf8Bytes };
  }
})(typeof window !== 'undefined' ? window : globalThis);
