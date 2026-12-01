(function (root, factory) {
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = factory();
  } else {
    root.CartsUI = factory();
  }
}(typeof self !== 'undefined' ? self : typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var ROLE_HEADER = 'X-Role';
  var USER_HEADER = 'X-User';

  // Reuses the same user/role set and identity mechanism as the quotes screen's picker.
  var USER_ROLE_MAP = {
    shopper: { user: 'shopper-1', role: 'shopper' },
    manager: { user: 'manager-1', role: 'manager' }
  };

  var STATUS_LABELS = {
    active: 'Active',
    archived: 'Archived'
  };

  function statusLabel(status) {
    return STATUS_LABELS[status] || status;
  }

  function init(documentOrRoot, fetchImpl) {
    var doc = documentOrRoot || (typeof document !== 'undefined' ? document : null);
    var fetchFn = fetchImpl || (typeof window !== 'undefined' && window.fetch && window.fetch.bind(window));

    var list = doc && doc.getElementById('cart-list');
    var form = doc && doc.getElementById('cart-create-form');
    if (!doc || !list || !form || !fetchFn) {
      return null;
    }

    var userSelect = doc.getElementById('quote-user');
    var filterSelect = doc.getElementById('cart-status-filter');
    var nameInput = doc.getElementById('cart-name');
    var nameError = doc.getElementById('cart-name-error');
    var statusEl = doc.getElementById('carts-status');
    var errorEl = doc.getElementById('carts-error');

    var Calc = (typeof window !== 'undefined' && window.Calc) || (typeof global !== 'undefined' && global.Calc);

    function formatMoney(cents) {
      return Calc ? Calc.formatCents(cents, { grouped: true }) : String(cents);
    }

    function currentActor() {
      var value = userSelect ? userSelect.value : 'shopper';
      return USER_ROLE_MAP[value] || USER_ROLE_MAP.shopper;
    }

    function authHeaders() {
      var choice = currentActor();
      var headers = {};
      headers[USER_HEADER] = choice.user;
      headers[ROLE_HEADER] = choice.role;
      return headers;
    }

    function apiFetch(path, opts) {
      var options = opts || {};
      var headers = authHeaders();
      var extraHeaders = options.headers || {};
      Object.keys(extraHeaders).forEach(function (key) {
        headers[key] = extraHeaders[key];
      });
      options.headers = headers;
      return fetchFn(path, options);
    }

    function setStatus(message) {
      if (statusEl) {
        statusEl.textContent = message || '';
      }
    }

    function setError(message) {
      if (errorEl) {
        errorEl.textContent = message || '';
      }
    }

    function clearNameError() {
      if (!nameError) {
        return;
      }
      nameError.textContent = '';
      if (nameInput) {
        nameInput.removeAttribute('aria-invalid');
        nameInput.removeAttribute('aria-describedby');
      }
    }

    function setNameError(message) {
      if (!nameError) {
        return;
      }
      nameError.textContent = message;
      if (nameInput) {
        nameInput.setAttribute('aria-invalid', 'true');
        nameInput.setAttribute('aria-describedby', nameError.id);
      }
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

    function buildRow(cart) {
      var li = doc.createElement('li');
      li.className = 'quote-row';

      var identity = doc.createElement('div');
      identity.className = 'quote-identity';

      var idEl = doc.createElement('span');
      idEl.className = 'quote-id';
      idEl.textContent = cart.id + ' — ' + cart.name;
      identity.appendChild(idEl);

      var badge = doc.createElement('span');
      badge.className = 'status-badge status-badge-' + cart.status;
      badge.textContent = statusLabel(cart.status);
      identity.appendChild(badge);

      li.appendChild(identity);

      var meta = doc.createElement('p');
      meta.className = 'quote-meta';
      meta.textContent = 'Owner: ' + cart.owner + ' · Lines: ' + cart.lineCount;
      li.appendChild(meta);

      var money = doc.createElement('dl');
      money.className = 'results-list quote-money';
      var row = doc.createElement('div');
      row.className = 'results-row results-row-total';
      var dt = doc.createElement('dt');
      dt.textContent = 'Total';
      var dd = doc.createElement('dd');
      dd.className = 'result-amount result-amount-total';
      dd.textContent = formatMoney(cart.totalCents);
      row.appendChild(dt);
      row.appendChild(dd);
      money.appendChild(row);
      li.appendChild(money);

      return li;
    }

    function render(carts) {
      if (!carts || carts.length === 0) {
        renderEmpty('No saved carts yet.');
        return;
      }
      clearList();
      carts.forEach(function (cart) {
        list.appendChild(buildRow(cart));
      });
    }

    function loadCarts() {
      var status = filterSelect ? filterSelect.value : 'active';
      return apiFetch('/api/carts?status=' + encodeURIComponent(status), {})
        .then(function (res) {
          return res.json().then(function (body) {
            if (!res.ok) {
              throw new Error((body && body.error) || 'Failed to load saved carts.');
            }
            return body;
          });
        })
        .then(function (body) {
          render((body && body.carts) || []);
        })
        .catch(function (err) {
          setError(err.message);
        });
    }

    function handleCreateSubmit(event) {
      event.preventDefault();
      clearNameError();
      setError('');
      setStatus('');

      var name = nameInput ? nameInput.value : '';

      return apiFetch('/api/carts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: name })
      })
        .then(function (res) {
          return res.json().then(function (body) {
            if (!res.ok) {
              throw new Error((body && body.error) || 'Failed to create cart.');
            }
            return body;
          });
        })
        .then(function (cart) {
          if (nameInput) {
            nameInput.value = '';
          }
          clearNameError();
          setStatus('Cart ' + cart.id + ' created.');
          return loadCarts();
        })
        .catch(function (err) {
          setError(err.message);
          setNameError(err.message);
        });
    }

    form.addEventListener('submit', handleCreateSubmit);
    if (filterSelect) {
      filterSelect.addEventListener('change', loadCarts);
    }
    if (userSelect) {
      userSelect.addEventListener('change', loadCarts);
    }

    renderEmpty('Loading saved carts…');
    loadCarts();

    return {
      loadCarts: loadCarts,
      authHeaders: authHeaders
    };
  }

  return { init: init };
}));

if (typeof document !== 'undefined') {
  document.addEventListener('DOMContentLoaded', function () {
    var CartsUI = (typeof module !== 'undefined' && module.exports) || (typeof window !== 'undefined' && window.CartsUI);
    if (!CartsUI || !document.getElementById('cart-list')) {
      return;
    }
    CartsUI.init(document, window.fetch.bind(window));
  });
}
