(function (root, factory) {
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = factory();
  } else {
    root.QuotesUI = factory();
  }
}(typeof self !== 'undefined' ? self : typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var ROLE_HEADER = 'X-Role';
  var USER_HEADER = 'X-User';

  var USER_ROLE_MAP = {
    shopper: { user: 'shopper-1', role: 'shopper' },
    manager: { user: 'manager-1', role: 'manager' }
  };

  var STATUS_LABELS = {
    draft: 'Draft',
    submitted: 'Submitted',
    approved: 'Approved',
    rejected: 'Rejected',
    withdrawn: 'Withdrawn',
    expired: 'Expired'
  };

  function statusLabel(status) {
    return STATUS_LABELS[status] || (status ? status.charAt(0).toUpperCase() + status.slice(1) : 'Unknown');
  }

  function createQuotesUI(options) {
    var opts = options || {};
    var doc = opts.document;
    var fetchFn = opts.fetch;
    var formatMoney = opts.formatMoney;

    var select = doc.getElementById('quote-user');
    var saveButton = doc.getElementById('save-quote');
    var list = doc.getElementById('quote-list');
    var statusEl = doc.getElementById('quotes-status');
    var errorEl = doc.getElementById('quotes-error');

    var snapshot = null;
    var quotes = [];
    var requestInFlight = false;

    function authHeaders() {
      var choice = USER_ROLE_MAP[select.value] || USER_ROLE_MAP.shopper;
      var headers = {};
      headers[USER_HEADER] = choice.user;
      headers[ROLE_HEADER] = choice.role;
      return headers;
    }

    function setStatus(message) {
      statusEl.textContent = message || '';
    }

    function setError(message) {
      errorEl.textContent = message || '';
    }

    function clearList() {
      while (list.firstChild) {
        list.removeChild(list.firstChild);
      }
    }

    function renderEmpty(message) {
      clearList();
      var li = doc.createElement('li');
      li.className = 'quote-empty';
      li.textContent = message;
      list.appendChild(li);
    }

    function buildMoneyRow(label, cents, extraClass) {
      var row = doc.createElement('div');
      row.className = 'results-row' + (extraClass ? ' ' + extraClass : '');
      var dt = doc.createElement('dt');
      dt.textContent = label;
      var dd = doc.createElement('dd');
      dd.className = 'result-amount' + (extraClass === 'results-row-total' ? ' result-amount-total' : '');
      dd.textContent = formatMoney(cents);
      row.appendChild(dt);
      row.appendChild(dd);
      return row;
    }

    function buildRow(quote) {
      var li = doc.createElement('li');
      li.className = 'quote-row';

      var identity = doc.createElement('div');
      identity.className = 'quote-identity';

      var idEl = doc.createElement('span');
      idEl.className = 'quote-id';
      idEl.textContent = quote.id;
      identity.appendChild(idEl);

      var badge = doc.createElement('span');
      badge.className = 'status-badge status-badge-' + quote.status;
      var mark = doc.createElement('span');
      mark.setAttribute('aria-hidden', 'true');
      mark.textContent = '● ';
      badge.appendChild(mark);
      badge.appendChild(doc.createTextNode(statusLabel(quote.status)));
      identity.appendChild(badge);

      li.appendChild(identity);

      var money = doc.createElement('dl');
      money.className = 'results-list quote-money';
      money.appendChild(buildMoneyRow('Subtotal', quote.subtotal));
      money.appendChild(buildMoneyRow('Discount', quote.discount));
      money.appendChild(buildMoneyRow('Total', quote.total, 'results-row-total'));
      li.appendChild(money);

      if (quote.createdAt) {
        var meta = doc.createElement('p');
        meta.className = 'quote-meta';
        var time = doc.createElement('time');
        time.setAttribute('datetime', quote.createdAt);
        time.textContent = new Date(quote.createdAt).toLocaleString();
        meta.appendChild(time);
        li.appendChild(meta);
      }

      return li;
    }

    function render() {
      if (quotes.length === 0) {
        renderEmpty('No quotes yet.');
        return;
      }
      clearList();
      quotes.forEach(function (quote) {
        list.appendChild(buildRow(quote));
      });
    }

    function updateSaveButtonState() {
      if (!snapshot || requestInFlight) {
        saveButton.disabled = true;
      } else {
        saveButton.disabled = false;
      }
    }

    function loadQuotes() {
      return fetchFn('/api/quotes', { headers: authHeaders() })
        .then(function (res) {
          return res.json().then(function (body) {
            if (!res.ok) {
              throw new Error((body && body.error) || 'Failed to load quotes.');
            }
            return body;
          });
        })
        .then(function (body) {
          quotes = (body && body.quotes) || [];
          render();
        })
        .catch(function (err) {
          setError(err.message);
        });
    }

    function saveQuote() {
      if (!snapshot || requestInFlight) {
        return Promise.resolve();
      }

      requestInFlight = true;
      updateSaveButtonState();
      setError('');

      var headers = authHeaders();
      headers['Content-Type'] = 'application/json';

      return fetchFn('/api/quotes', {
        method: 'POST',
        headers: headers,
        body: JSON.stringify({ price: snapshot.price, quantity: snapshot.quantity })
      })
        .then(function (res) {
          return res.json().then(function (body) {
            if (!res.ok) {
              throw new Error((body && body.error) || 'Failed to save quote.');
            }
            return body;
          });
        })
        .then(function (quote) {
          quotes.push(quote);
          render();
          setStatus('Quote ' + quote.id + ' saved.');
        })
        .catch(function (err) {
          setError(err.message);
        })
        .then(function () {
          requestInFlight = false;
          updateSaveButtonState();
        });
    }

    function handleCalcSuccess(event) {
      var detail = (event && event.detail) || {};
      snapshot = { price: detail.price, quantity: detail.quantity };
      updateSaveButtonState();
    }

    function handleCalcError() {
      snapshot = null;
      updateSaveButtonState();
    }

    function handleSaveClick() {
      saveQuote();
    }

    doc.addEventListener('calc:success', handleCalcSuccess);
    doc.addEventListener('calc:error', handleCalcError);
    saveButton.addEventListener('click', handleSaveClick);

    updateSaveButtonState();
    renderEmpty('Loading quotes…');
    loadQuotes();

    return {
      loadQuotes: loadQuotes,
      saveQuote: saveQuote,
      authHeaders: authHeaders,
      getSnapshot: function () {
        return snapshot;
      }
    };
  }

  return { createQuotesUI: createQuotesUI };
}));

if (typeof document !== 'undefined') {
  document.addEventListener('DOMContentLoaded', function () {
    var QuotesUI = (typeof module !== 'undefined' && module.exports) || (typeof window !== 'undefined' && window.QuotesUI);
    var Calc = (typeof window !== 'undefined' && window.Calc) || (typeof global !== 'undefined' && global.Calc);
    if (!QuotesUI || !Calc || !document.getElementById('quote-list')) {
      return;
    }
    QuotesUI.createQuotesUI({
      document: document,
      fetch: window.fetch.bind(window),
      formatMoney: function (cents) {
        return Calc.formatCents(cents, { grouped: true });
      }
    });
  });
}
