/* UI glue: read a file, normalise it, draw a PDF. No network, no storage. */
(function () {
  'use strict';

  var SAMPLE = [
    'order-id\torder-item-id\tpurchase-date\tbuyer-name\tbuyer-tax-registration-id\tsku\tproduct-name\tquantity-purchased\tcurrency\titem-price\titem-tax\tshipping-price\tshipping-tax\titem-promotion-discount\tship-promotion-discount\tship-city\tship-state\tship-postal-code\tship-country\tsales-channel\torder-status',
    '114-8821374-2219043\t77123456789012\t2026-11-24T08:12:00+00:00\tNadia Fathy\t\tDESK-ORG-01\tBamboo Desk Organiser with Drawer\t1\tUSD\t42.90\t0.00\t0.00\t0.00\t0.00\t0.00\tAustin\tTX\t78701\tUS\tAmazon.com\tShipped',
    '114-8821374-2219043\t77123456789013\t2026-11-24T08:12:00+00:00\tNadia Fathy\t\tDESK-ORG-02\tCable Tray, Matte Black\t2\tUSD\t12.50\t0.00\t0.00\t0.00\t0.00\t0.00\tAustin\tTX\t78701\tUS\tAmazon.com\tShipped',
    '113-5562098-7731201\t77987654321011\t2026-11-25T14:03:00+00:00\tOmar El-Sayed\tEG-552-118-903\tLMP-EDGE-04\tLED Desk Lamp, Warm White\t1\tUSD\t64.00\t5.12\t9.90\t0.79\t6.40\t0.00\tCairo\tCairo\t11511\tEG\tAmazon.eg\tShipped',
    '112-7719034-5566210\t77345678901234\t2026-11-26T19:41:00+00:00\tLina Haddad\tAE-100-778-221\tTXT-001\tLinen Table Runner, Sand, 240 cm, hand-woven in a small workshop, machine washable\t3\tUSD\t18.00\t0.00\t4.50\t0.00\t0.00\t0.00\tDubai\tDubai\t00000\tAE\tAmazon.ae\tShipped',
    '115-9900112-3344556\t77551122334455\t2026-11-27T10:15:00+00:00\tYoussef Amin\t\tMUG-EDGE-01\tEnamel Mug, Charcoal\t1\tUSD\t27.50\t0.00\t0.00\t0.00\t0.00\t0.00\tGiza\tGiza\t12511\tEG\tAmazon.eg\tCancelled'
  ].join('\n');

  /* Made-up settlement report, same shape as the file Amazon produces. */
  var state = {
    orders: [],
    cancelled: [],
    parsed: null,
    source: '',
    fee: null,
    feeSource: '',
    recon: null,
    priceNote: '',
    priceConfidence: ''
  };

  function $(id) { return document.getElementById(id); }

  function setStatus(msg, kind) {
    var el = $('status');
    el.textContent = msg;
    el.className = 'status' + (kind ? ' ' + kind : '');
  }

  function priceMode() {
    var r = document.querySelector('input[name=priceMode]:checked');
    return r ? r.value : 'line';
  }

  function setPriceMode(mode) {
    var r = document.querySelector('input[name=priceMode][value="' + mode + '"]');
    if (r) r.checked = true;
  }

  function vatMode() {
    var el = $('vatMode');
    return el ? el.value : 'file';
  }

  function vatBasis() {
    var r = document.querySelector('input[name=vatBasis]:checked');
    return r ? r.value : 'inclusive';
  }

  function invoiceLang() {
    var el = $('invoiceLang');
    return el ? el.value : 'en';
  }

  function showLangNote() {
    var el = $('langNote');
    if (!el) return;
    if (invoiceLang() === 'ar') {
      el.textContent = 'Arabic invoice, right to left, with the Arabic font built into this page.';
      el.className = 'hint';
    } else {
      el.textContent = 'English invoice.';
      el.className = 'hint';
    }
  }

  function settings() {
    var creditOn = $('creditNotes') && $('creditNotes').checked;
    return {
      sellerName: $('sellerName').value.trim(),
      sellerLines: $('sellerAddress').value.split('\n').map(function (s) { return s.trim(); }).filter(Boolean),
      vatId: $('vatId').value.trim(),
      footerNote: $('footerNote').value.trim() || undefined,
      includeSummary: $('summary').checked,
      vatMode: vatMode(),
      vatRate: parseFloat($('vatRate') ? $('vatRate').value : '') || 0,
      vatBasis: vatBasis(),
      invoiceLang: invoiceLang(),
      zatcaQr: !!($('zatcaQr') && $('zatcaQr').checked),
      creditOrders: creditOn ? state.cancelled : []
    };
  }

  /* Says, in one line, what the invoices will do about VAT. */
  function showVatNote() {
    var el = $('vatNote');
    if (!el) return;
    var wrap = $('vatRateWrap');
    var mode = vatMode();
    if (wrap) wrap.hidden = mode !== 'rate';
    var rate = parseFloat($('vatRate') ? $('vatRate').value : '') || 0;
    if (mode === 'rate' && rate > 0) {
      el.textContent = vatBasis() === 'inclusive'
        ? 'Each line is split into net and VAT at ' + rate + '%; the total stays what the buyer paid.'
        : 'VAT at ' + rate + '% is added on top, so the invoice total is higher than the buyer paid.';
      el.className = 'hint' + (vatBasis() === 'exclusive' ? ' guess' : '');
    } else if (mode === 'rate') {
      el.textContent = 'Type a VAT rate above 0 to work VAT out.';
      el.className = 'hint err';
    } else if (mode === 'none') {
      el.textContent = 'No VAT line. Totals stay what the buyer paid.';
      el.className = 'hint';
    } else {
      el.textContent = 'Tax is printed as the export reports it.';
      el.className = 'hint';
    }
  }

  function money(v, cur) {
    var a = Math.abs(v), s = a.toFixed(2).split('.');
    s[0] = s[0].replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    return (v < 0 ? '-' : '') + (cur ? cur + ' ' : '') + s[0] + '.' + s[1];
  }

  function render() {
    var orders = state.orders;
    var cancelled = state.cancelled || [];
    var lines = orders.reduce(function (n, o) { return n + o.items.length; }, 0);
    var creditOn = $('creditNotes') && $('creditNotes').checked && cancelled.length > 0;
    var docs = orders.length + (creditOn ? cancelled.length : 0);
    $('nOrders').textContent = orders.length;
    $('nLines').textContent = lines;
    $('nPages').textContent = docs;
    $('go').disabled = orders.length === 0 && !(creditOn && cancelled.length);

    if ($('creditWrap')) {
      $('creditWrap').hidden = cancelled.length === 0;
      if ($('nCancelled')) $('nCancelled').textContent = cancelled.length;
    }

    if (!orders.length) {
      $('totals').textContent = 'Nothing loaded.';
      return;
    }
    var s = settings();
    var byCur = {}, netByCur = {}, vatByCur = {}, anyVat = false;
    orders.forEach(function (o) {
      var c = o.currency || '';
      var m = typeof vatModel === 'function' ? vatModel(o, s) : { netTotal: o.total, vatTotal: 0, grossTotal: o.total };
      byCur[c] = (byCur[c] || 0) + m.grossTotal;
      netByCur[c] = (netByCur[c] || 0) + m.netTotal;
      vatByCur[c] = (vatByCur[c] || 0) + m.vatTotal;
      if (m.vatTotal) anyVat = true;
    });
    var keys = Object.keys(byCur);
    var parts = keys.map(function (c) { return money(byCur[c], c); });
    var dates = orders.map(function (o) { return o.date; }).filter(Boolean).sort();
    var span = dates.length ? dates[0] + ' to ' + dates[dates.length - 1] : 'no dates in the file';
    $('totals').innerHTML = '';
    var b = document.createElement('b');
    b.textContent = parts.join('  +  ');
    $('totals').appendChild(document.createTextNode(anyVat ? 'Total billed (incl. VAT): ' : 'Total billed: '));
    $('totals').appendChild(b);
    var extra = '';
    if (anyVat) {
      extra = '   |   net ' + keys.map(function (c) { return money(netByCur[c], c); }).join(' + ') +
        ' + VAT ' + keys.map(function (c) { return money(vatByCur[c], c); }).join(' + ');
    }
    $('totals').appendChild(document.createTextNode(extra + '   |   ' + span + (keys.length > 1 ? '   |   mixed currencies, kept separate' : '') +
      (cancelled.length ? '   |   ' + (cancelled.length === 1 ? '1 cancelled order for a credit note' : cancelled.length + ' cancelled orders for credit notes') : '')));
  }

  /* Re-reads the order rows with the current switch. Never touches the files. */
  function recompute() {
    if (!state.parsed) return;
    state.orders = normalizeOrders(state.parsed, { priceMode: priceMode() });
    state.cancelled = state.orders.cancelled || [];
    render();
  }

  function showPriceNote(d) {
    var el = $('priceModeNote');
    if (!d) { el.hidden = true; return; }
    var lead = d.confidence === 'guess' ? 'Guessed: item-price looks like a ' + (d.mode === 'unit' ? 'per-unit price' : 'line total') + '. '
      : d.confidence === 'confirmed' ? 'Set from your files: item-price is a ' + (d.mode === 'unit' ? 'per-unit price' : 'line total') + '. '
      : 'Item-price: ';
    el.textContent = lead + d.evidence;
    el.className = 'hint' + (d.confidence === 'confirmed' ? ' confirmed' : d.confidence === 'guess' ? ' guess' : '');
    el.hidden = false;
    state.priceNote = lead + d.evidence;
    state.priceConfidence = d.confidence;
  }

  /* Runs the detector and, when it is sure enough, moves the switch and the totals. */
  function runDetection() {
    if (typeof detectPriceMode !== 'function' || !state.parsed) return;
    var d = detectPriceMode(state.parsed, state.fee && !state.fee.unsupported ? state.fee : null, priceMode());
    if ((d.confidence === 'confirmed' || d.confidence === 'guess') && d.mode !== priceMode()) {
      setPriceMode(d.mode);
      recompute();
    }
    showPriceNote(d);
  }

  function loadText(text, label) {
    try {
      var parsed = parseDelimited(text);
      if (!parsed.headers.length) throw new Error('That file looks empty.');
      state.parsed = parsed;
      state.orders = normalizeOrders(parsed, { priceMode: priceMode() });
      state.cancelled = state.orders.cancelled || [];
      state.source = label;
      render();
      setStatus('Loaded ' + state.orders.length + ' orders (' + state.orders.reduce(function (n, o) { return n + o.items.length; }, 0) + ' line items) from ' + label + '.' +
        (state.cancelled.length ? ' ' + (state.cancelled.length === 1 ? '1 cancelled order read too' : state.cancelled.length + ' cancelled orders read too') + ' - tick the box to add a credit note for each.' : ''), 'ok');
      runDetection();
    } catch (e) {
      state.orders = [];
      state.parsed = null;
      render();
      setStatus(e.message || 'Could not read that file.', 'err');

    }
  }

  function readFile(file, then) {
    if (!file) return;
    var reader = new FileReader();
    reader.onload = function () { then(String(reader.result || ''), file.name); };
    reader.onerror = function () { setStatus('Could not read that file.', 'err'); };
    reader.readAsText(file);
  }

  /* ---------------- invoices ---------------- */

  function generate() {
    if (!state.orders.length) return;
    var s = settings();
    var bytes = (s.invoiceLang === 'ar' && typeof buildArabicPdf === 'function')
      ? buildArabicPdf(state.orders, s)
      : buildInvoicePdf(state.orders, s);
    var blob = new Blob([bytes], { type: 'application/pdf' });
    var name = 'invoices-' + new Date().toISOString().slice(0, 10) + '.pdf';
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = name;
    a.rel = 'noopener';
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { URL.revokeObjectURL(url); a.remove(); }, 5000);
    var done = $('done');
    done.innerHTML = '';
    var link = document.createElement('a');
    link.href = url;
    link.download = name;
    link.textContent = name;
    done.appendChild(document.createTextNode('Saved. If the download did not start, open '));
    done.appendChild(link);
    done.appendChild(document.createTextNode('.'));
  }

  function wireDrop(dropId, inputId, pickId, handler) {
    var drop = $(dropId), fileInput = $(inputId);
    $(pickId).addEventListener('click', function () { fileInput.click(); });
    fileInput.addEventListener('change', function () { handler(fileInput.files && fileInput.files[0]); });
    ['dragenter', 'dragover'].forEach(function (ev) {
      drop.addEventListener(ev, function (e) { e.preventDefault(); drop.classList.add('hot'); });
    });
    ['dragleave', 'drop'].forEach(function (ev) {
      drop.addEventListener(ev, function (e) { e.preventDefault(); drop.classList.remove('hot'); });
    });
    drop.addEventListener('drop', function (e) {
      var f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
      handler(f);
    });
  }

  function wire() {
    wireDrop('drop', 'file', 'pick', function (f) { readFile(f, loadText); });

    $('usePaste').addEventListener('click', function () {
      var t = $('paste').value.trim();
      if (!t) { setStatus('Nothing pasted yet.', 'err'); return; }
      loadText(t, 'the pasted rows');
    });
    $('sample').addEventListener('click', function () { loadText(SAMPLE, 'the sample file'); });
    $('go').addEventListener('click', generate);

    $('summary').addEventListener('change', render);
    if ($('vatMode')) {
      $('vatMode').addEventListener('change', function () { showVatNote(); render(); });
      $('vatRate').addEventListener('input', function () { showVatNote(); render(); });
      document.querySelectorAll('input[name=vatBasis]').forEach(function (r) {
        r.addEventListener('change', function () { showVatNote(); render(); });
      });
      showVatNote();
    }
    if ($('creditNotes')) $('creditNotes').addEventListener('change', render);
    if ($('zatcaQr')) {
      var showQrNote = function () {
        var el = $('qrNote');
        if (!el) return;
        if (!$('zatcaQr').checked) {
          el.textContent = 'Off. The code needs the seller name and Tax / VAT ID above.';
          el.className = 'hint';
        } else if (!$('vatId').value.trim() || !$('sellerName').value.trim()) {
          el.textContent = 'On, but nothing will be printed until the business name and Tax / VAT ID are filled in.';
          el.className = "hint";
        } else {
          el.textContent = 'On. Each invoice carries a five-tag QR: seller name, VAT ID, order date, total with VAT, VAT amount.';
          el.className = 'hint';
        }
      };
      $('zatcaQr').addEventListener('change', showQrNote);
      $('vatId').addEventListener('input', showQrNote);
      $('sellerName').addEventListener('input', showQrNote);
      showQrNote();
    }
    if ($('invoiceLang')) {
      $('invoiceLang').addEventListener('change', function () { showLangNote(); });
      showLangNote();
    }
    document.querySelectorAll('input[name=priceMode]').forEach(function (r) {
      r.addEventListener('change', function () {
        if (state.parsed) { recompute(); }
        var el = $('priceModeNote');
        el.className = 'hint';
        el.hidden = false;
        el.textContent = 'You set this by hand: item-price is read as a ' + (priceMode() === 'unit' ? 'per-unit price' : 'line total') + '.';
        state.priceNote = el.textContent;
      });
    });

    /* Plain web page: the sample button loads the made-up rows so a visitor can see the
     * whole flow without having a file to hand. Nothing is stored. */
    var tryBtn = $('trySample');
    if (tryBtn) {
      tryBtn.addEventListener('click', function () {
        loadText(SAMPLE, 'the sample file');
        var top = document.querySelector('main');
        if (top && top.scrollIntoView) top.scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
    }

    if (/[?&]demo=ar/.test(location.search)) {
      if ($('invoiceLang')) $('invoiceLang').value = 'ar';
      if ($('vatMode')) $('vatMode').value = 'rate';
      if ($('vatRate')) $('vatRate').value = '14';
      if ($('creditNotes')) $('creditNotes').checked = true;
      $('sellerName').value = 'شركة نورث لاين للتوريدات';
      $('sellerAddress').value = 'المنطقة الصناعية، الشروق\nالقاهرة، مصر';
      $('vatId').value = 'EG-100-442-889';
      showVatNote();
      showLangNote();
      loadText(SAMPLE, 'the sample file');
    } else if (/[?&]demo=vat/.test(location.search)) {
      if ($('vatMode')) $('vatMode').value = 'rate';
      if ($('vatRate')) $('vatRate').value = '14';
      if ($('creditNotes')) $('creditNotes').checked = true;
      $('sellerName').value = 'Northline Supply Co.';
      $('sellerAddress').value = '14 El Shorouk Industrial Zone\nCairo, Egypt';
      $('vatId').value = 'EG-100-442-889';
      showVatNote();
      loadText(SAMPLE, 'the sample file');
    } else if (/[?&]demo=1/.test(location.search)) {
      loadText(SAMPLE, 'the sample file');
    }
  }

  document.addEventListener('DOMContentLoaded', wire);
})();
