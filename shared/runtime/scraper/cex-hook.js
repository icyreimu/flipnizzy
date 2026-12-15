// Runs at document start on uk.webuy.com (both apps). Captures the product JSON the CeX site loads,
// because it is cleaner than scraping the page.
(function () {
  if (window.__fzHooked) return;
  window.__fzHooked = true;
  window.__fzBoxes = [];

  var PRICE_KEYS = ['cashPriceCalculated', 'cashPrice', 'exchangePriceCalculated', 'exchangePrice'];

  function first(a, b) { return a !== undefined && a !== null ? a : b; }
  function num(v) {
    var n = typeof v === 'number' ? v : parseFloat(String(v == null ? '' : v).replace(/[£,\s]/g, ''));
    return isFinite(n) ? n : 0;
  }
  function pickImage(v) {
    if (!v) return '';
    if (typeof v === 'string') return v;
    if (Array.isArray(v)) return pickImage(v[0]);
    return v.large || v.medium || v.small || v.masterUrl || v.url || '';
  }
  function absolutize(u) {
    if (!u || u.indexOf('data:') === 0) return '';
    if (u.indexOf('//') === 0) return 'https:' + u;
    if (u.indexOf('/') === 0) return 'https://uk.webuy.com' + u;
    return u;
  }
  function collect(node, out, depth) {
    if (!node || typeof node !== 'object' || depth > 7 || out.length > 80) return;
    if (Array.isArray(node)) {
      for (var i = 0; i < node.length; i++) collect(node[i], out, depth + 1);
      return;
    }
    var hasPrice = PRICE_KEYS.some(function (k) { return k in node; });
    if (typeof node.boxName === 'string' && hasPrice) {
      out.push({
        id: String(node.boxId || node.id || ''),
        name: node.boxName.replace(/\s+/g, ' ').trim(),
        category: String(node.categoryFriendlyName || node.categoryName || ''),
        cash: num(first(node.cashPriceCalculated, node.cashPrice)),
        voucher: num(first(node.exchangePriceCalculated, node.exchangePrice)),
        sell: num(node.sellPrice),
        image: absolutize(pickImage(node.imageUrls || node.imageUrl || node.image))
      });
      return;
    }
    for (var key in node) {
      if (Object.prototype.hasOwnProperty.call(node, key)) collect(node[key], out, depth + 1);
    }
  }
  function add(data) {
    var before = window.__fzBoxes.length;
    collect(data, window.__fzBoxes, 0);
    if (window.__fzBoxes.length > before) window.__fzBoxesAt = Date.now(); // the reader waits for this to settle
  }
  function take(text) {
    try { add(JSON.parse(text)); } catch (e) { /* not JSON we care about */ }
  }

  var origFetch = window.fetch;
  if (typeof origFetch === 'function') {
    window.fetch = function () {
      return origFetch.apply(this, arguments).then(function (res) {
        try {
          var type = (res.headers && res.headers.get('content-type')) || '';
          if (type.indexOf('json') >= 0) res.clone().text().then(take, function () {});
        } catch (e) { /* ignore */ }
        return res;
      });
    };
  }

  var origSend = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.send = function () {
    var xhr = this;
    try {
      xhr.addEventListener('load', function () {
        try {
          var type = xhr.getResponseHeader('content-type') || '';
          if (type.indexOf('json') < 0) return;
          if (xhr.responseType === '' || xhr.responseType === 'text') take(xhr.responseText);
          else if (xhr.responseType === 'json' && xhr.response) add(xhr.response);
        } catch (e) { /* ignore */ }
      });
    } catch (e) { /* ignore */ }
    return origSend.apply(this, arguments);
  };
})();
