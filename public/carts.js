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

  function getCartPermissions(cart, user) {
    var isOwner = Boolean(cart) && cart.owner === user;
    var isActive = Boolean(cart) && cart.status === 'active';
    var isArchived = Boolean(cart) && cart.status === 'archived';
    var isShared = Boolean(cart) && cart.shared === true;

    return {
      isOwner: isOwner,
      canEditLines: isOwner && isActive,
      canRename: isOwner && isActive,
      canDuplicate: isOwner && isActive,
      canArchive: isOwner && isActive,
      canShare: isOwner && isActive,
      canUnshare: isOwner && isActive && isShared,
      canRestore: isOwner && isArchived,
      canDelete: isOwner && isArchived
    };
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
    var openForm = doc.getElementById('cart-open-form');
    var openIdInput = doc.getElementById('cart-open-id');
    var detailSection = doc.getElementById('cart-detail');
    var detailHeading = doc.getElementById('cart-detail-heading');
    var detailBody = doc.getElementById('cart-detail-body');

    var Calc = (typeof window !== 'undefined' && window.Calc) || (typeof global !== 'undefined' && global.Calc);
    var HistorySummary = (typeof module !== 'undefined' && module.exports) ?
      require('./cart-history-summary.js') :
      (typeof window !== 'undefined' && window.CartHistorySummary);

    var summaryMount = doc.getElementById('cart-summary-mount');

    var selectedId = null;
    var selectedCart = null;
    var deleteConfirmId = null;
    var pendingFocus = null;
    var historyOpen = false;

    function formatMoney(cents) {
      return Calc ? Calc.formatCents(cents, { grouped: true }) : String(cents);
    }

    function formatPriceForInput(cents) {
      if (cents === undefined || cents === null) {
        return '';
      }
      return Calc ? Calc.formatCents(cents, { grouped: false }) : String(cents);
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

    function requestJson(path, opts) {
      return apiFetch(path, opts).then(function (res) {
        if (res.status === 204) {
          return null;
        }
        return res.json().then(function (body) {
          if (!res.ok) {
            throw new Error((body && body.error) || 'Request failed.');
          }
          return body;
        });
      });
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

    function buildMoneyList(cart) {
      var dl = doc.createElement('dl');
      dl.className = 'results-list quote-money';
      dl.appendChild(buildMoneyRow('Subtotal', cart.subtotalCents));
      dl.appendChild(buildMoneyRow('Discount', cart.discountCents));
      dl.appendChild(buildMoneyRow('Total', cart.totalCents, 'results-row-total'));
      return dl;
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

      var rowActions = doc.createElement('div');
      rowActions.className = 'quote-actions';
      var openBtn = doc.createElement('button');
      openBtn.type = 'button';
      openBtn.className = 'btn btn-secondary';
      openBtn.id = 'cart-open-' + cart.id;
      openBtn.textContent = 'Open';
      openBtn.setAttribute('aria-label', 'Open cart ' + cart.id);
      openBtn.addEventListener('click', function () {
        selectCart(cart.id);
      });
      rowActions.appendChild(openBtn);
      li.appendChild(rowActions);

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

    function refreshSummary() {
      if (!HistorySummary || !summaryMount) {
        return Promise.resolve();
      }
      var actor = currentActor();
      return HistorySummary.refreshSummary({
        role: actor.role,
        fetchFn: fetchFn,
        headers: authHeaders(),
        mount: summaryMount
      });
    }

    function loadHistoryForSelected() {
      if (!HistorySummary || !selectedCart) {
        return Promise.resolve();
      }
      var container = doc.getElementById('cart-history-list');
      var historyErrorEl = doc.getElementById('cart-history-error');
      if (!container) {
        return Promise.resolve();
      }
      return HistorySummary.loadHistory(selectedCart.id, {
        fetchFn: fetchFn,
        headers: authHeaders(),
        historyContainer: container,
        errorContainer: historyErrorEl
      });
    }

    function toggleHistory() {
      historyOpen = !historyOpen;
      pendingFocus = 'history-toggle';
      renderDetail();
    }

    function loadCarts() {
      refreshSummary();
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

    // --- Detail panel -------------------------------------------------

    function runAction(button, requestFn, onSuccess, onError) {
      if (!button || button.disabled) {
        return Promise.resolve();
      }
      var requestedId = selectedId;
      var requestedUser = currentActor().user;
      button.disabled = true;
      setError('');

      return requestFn()
        .then(function (result) {
          if (selectedId !== requestedId || currentActor().user !== requestedUser) {
            return;
          }
          return onSuccess(result);
        })
        .catch(function (err) {
          if (selectedId !== requestedId || currentActor().user !== requestedUser) {
            return;
          }
          setError(err.message);
          if (onError) {
            onError(err);
          }
        })
        .then(function () {
          button.disabled = false;
        });
    }

    function applyPendingFocus() {
      var focus = pendingFocus;
      pendingFocus = null;
      if (!focus) {
        return;
      }
      var target = null;
      if (focus === 'lines-save') {
        target = doc.getElementById('cart-lines-save');
      } else if (focus === 'heading') {
        target = detailHeading;
      } else if (focus === 'delete-confirm') {
        target = doc.getElementById('cart-delete-confirm');
      } else if (focus === 'delete-button') {
        target = doc.getElementById('cart-action-delete');
      } else if (focus === 'list-heading') {
        target = doc.getElementById('saved-carts-heading');
      } else if (focus === 'history-toggle') {
        target = doc.getElementById('cart-history-toggle');
      }
      if (target) {
        target.focus();
      }
    }

    function buildLinesTable(cart, editable) {
      var wrap = doc.createElement('div');
      wrap.className = 'cart-lines-wrap';

      var table = doc.createElement('table');
      table.className = 'cart-lines-table';

      var caption = doc.createElement('caption');
      caption.textContent = 'Lines for cart ' + cart.id;
      table.appendChild(caption);

      var thead = doc.createElement('thead');
      var headRow = doc.createElement('tr');
      var headers = ['SKU', 'Price', 'Quantity', 'Line total'].concat(editable ? ['Remove'] : []);
      headers.forEach(function (label) {
        var th = doc.createElement('th');
        th.setAttribute('scope', 'col');
        th.textContent = label;
        headRow.appendChild(th);
      });
      thead.appendChild(headRow);
      table.appendChild(thead);

      var tbody = doc.createElement('tbody');
      table.appendChild(tbody);

      (cart.lines || []).forEach(function (line, index) {
        tbody.appendChild(editable ? buildEditableLineRow(line, index) : buildReadOnlyLineRow(line));
      });

      var tfoot = doc.createElement('tfoot');
      var totalRow = doc.createElement('tr');
      var totalLabelTd = doc.createElement('td');
      totalLabelTd.colSpan = editable ? 4 : 3;
      totalLabelTd.textContent = 'Total';
      var totalValueTd = doc.createElement('td');
      totalValueTd.textContent = formatMoney(cart.totalCents);
      totalRow.appendChild(totalLabelTd);
      totalRow.appendChild(totalValueTd);
      if (editable) {
        totalRow.appendChild(doc.createElement('td'));
      }
      tfoot.appendChild(totalRow);
      table.appendChild(tfoot);

      wrap.appendChild(table);
      return { wrap: wrap, tbody: tbody };
    }

    function buildReadOnlyLineRow(line) {
      var tr = doc.createElement('tr');
      [line.sku, formatMoney(line.unitPriceCents), String(line.quantity), formatMoney(line.lineTotalCents)].forEach(function (text) {
        var td = doc.createElement('td');
        td.textContent = text;
        tr.appendChild(td);
      });
      return tr;
    }

    function renumberLineRows(tbody) {
      Array.prototype.forEach.call(tbody.children, function (tr, idx) {
        var lineNum = idx + 1;
        var sku = tr.querySelector('.cart-line-sku');
        var price = tr.querySelector('.cart-line-price');
        var qty = tr.querySelector('.cart-line-quantity');
        var removeBtn = tr.querySelector('.cart-line-remove');
        if (sku) {
          sku.setAttribute('aria-label', 'SKU for line ' + lineNum);
        }
        if (price) {
          price.setAttribute('aria-label', 'Unit price for line ' + lineNum);
        }
        if (qty) {
          qty.setAttribute('aria-label', 'Quantity for line ' + lineNum);
        }
        if (removeBtn) {
          removeBtn.setAttribute('aria-label', 'Remove line ' + lineNum);
        }
      });
    }

    function buildEditableLineRow(line, index) {
      var lineNum = index + 1;
      var tr = doc.createElement('tr');

      var skuTd = doc.createElement('td');
      var skuInput = doc.createElement('input');
      skuInput.type = 'text';
      skuInput.className = 'cart-line-sku';
      skuInput.value = line.sku || '';
      skuInput.setAttribute('aria-label', 'SKU for line ' + lineNum);
      skuTd.appendChild(skuInput);
      tr.appendChild(skuTd);

      var priceTd = doc.createElement('td');
      var priceInput = doc.createElement('input');
      priceInput.type = 'text';
      priceInput.setAttribute('inputmode', 'decimal');
      priceInput.className = 'cart-line-price';
      priceInput.value = formatPriceForInput(line.unitPriceCents);
      priceInput.setAttribute('aria-label', 'Unit price for line ' + lineNum);
      priceTd.appendChild(priceInput);
      tr.appendChild(priceTd);

      var qtyTd = doc.createElement('td');
      var qtyInput = doc.createElement('input');
      qtyInput.type = 'text';
      qtyInput.setAttribute('inputmode', 'numeric');
      qtyInput.className = 'cart-line-quantity';
      qtyInput.value = line.quantity !== undefined && line.quantity !== null ? String(line.quantity) : '';
      qtyInput.setAttribute('aria-label', 'Quantity for line ' + lineNum);
      qtyTd.appendChild(qtyInput);
      tr.appendChild(qtyTd);

      var lineTotalTd = doc.createElement('td');
      lineTotalTd.textContent = line.lineTotalCents !== undefined ? formatMoney(line.lineTotalCents) : '—';
      tr.appendChild(lineTotalTd);

      var removeTd = doc.createElement('td');
      var removeBtn = doc.createElement('button');
      removeBtn.type = 'button';
      removeBtn.className = 'btn btn-secondary cart-line-remove';
      removeBtn.textContent = 'Remove';
      removeBtn.setAttribute('aria-label', 'Remove line ' + lineNum);
      removeBtn.addEventListener('click', function () {
        var tbody = tr.parentNode;
        tbody.removeChild(tr);
        renumberLineRows(tbody);
      });
      removeTd.appendChild(removeBtn);
      tr.appendChild(removeTd);

      return tr;
    }

    function addLineRow(tbody) {
      var tr = buildEditableLineRow({ sku: '', unitPriceCents: undefined, quantity: undefined, lineTotalCents: undefined }, tbody.children.length);
      tbody.appendChild(tr);
      renumberLineRows(tbody);
      var skuInput = tr.querySelector('.cart-line-sku');
      if (skuInput) {
        skuInput.focus();
      }
    }

    function saveLines(cartId, tbody, button) {
      var lines = Array.prototype.map.call(tbody.children, function (tr) {
        var sku = tr.querySelector('.cart-line-sku').value.trim();
        var price = tr.querySelector('.cart-line-price').value.trim();
        var quantity = Number(tr.querySelector('.cart-line-quantity').value.trim());
        return { sku: sku, price: price, quantity: quantity };
      });

      return runAction(button, function () {
        return requestJson('/api/carts/' + encodeURIComponent(cartId) + '/lines', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ lines: lines })
        });
      }, function (updatedCart) {
        selectedCart = updatedCart;
        setStatus('Lines saved.');
        pendingFocus = 'lines-save';
        renderDetail();
        return loadCarts();
      });
    }

    function buildLinesEditor(cart) {
      var container = doc.createElement('div');
      container.className = 'cart-lines-editor';

      var built = buildLinesTable(cart, true);
      container.appendChild(built.wrap);

      var addBtn = doc.createElement('button');
      addBtn.type = 'button';
      addBtn.className = 'btn btn-secondary';
      addBtn.id = 'cart-add-line';
      addBtn.textContent = 'Add line';
      addBtn.addEventListener('click', function () {
        addLineRow(built.tbody);
      });
      container.appendChild(addBtn);

      var saveWrap = doc.createElement('div');
      saveWrap.className = 'actions';
      var saveBtn = doc.createElement('button');
      saveBtn.type = 'button';
      saveBtn.className = 'btn btn-primary';
      saveBtn.id = 'cart-lines-save';
      saveBtn.textContent = 'Save lines';
      saveBtn.addEventListener('click', function () {
        saveLines(cart.id, built.tbody, saveBtn);
      });
      saveWrap.appendChild(saveBtn);
      container.appendChild(saveWrap);

      return container;
    }

    function buildRenameField(cart) {
      var container = doc.createElement('div');

      var fieldWrap = doc.createElement('div');
      fieldWrap.className = 'field';

      var label = doc.createElement('label');
      label.setAttribute('for', 'cart-rename-input');
      label.textContent = 'Rename cart';
      fieldWrap.appendChild(label);

      var input = doc.createElement('input');
      input.type = 'text';
      input.id = 'cart-rename-input';
      input.value = cart.name;
      fieldWrap.appendChild(input);

      var fieldError = doc.createElement('p');
      fieldError.id = 'cart-rename-error';
      fieldError.className = 'field-error';
      fieldWrap.appendChild(fieldError);

      container.appendChild(fieldWrap);

      var actions = doc.createElement('div');
      actions.className = 'actions';
      var renameBtn = doc.createElement('button');
      renameBtn.type = 'button';
      renameBtn.className = 'btn btn-secondary';
      renameBtn.id = 'cart-action-rename';
      renameBtn.textContent = 'Rename';
      renameBtn.setAttribute('aria-label', 'Rename cart ' + cart.id);
      renameBtn.addEventListener('click', function () {
        var rawName = input.value;
        fieldError.textContent = '';
        input.removeAttribute('aria-invalid');
        input.removeAttribute('aria-describedby');

        runAction(renameBtn, function () {
          return requestJson('/api/carts/' + encodeURIComponent(cart.id), {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ name: rawName })
          });
        }, function (updated) {
          selectedCart = updated;
          setStatus('Cart ' + updated.id + ' renamed.');
          pendingFocus = 'heading';
          renderDetail();
          return loadCarts();
        }, function (err) {
          fieldError.textContent = err.message;
          input.setAttribute('aria-invalid', 'true');
          input.setAttribute('aria-describedby', fieldError.id);
        });
      });
      actions.appendChild(renameBtn);
      container.appendChild(actions);

      return container;
    }

    function selectCartAfterAction(id) {
      pendingFocus = 'heading';
      return selectCart(id);
    }

    function buildSimpleActionButton(cart, action, label, btnClass, handler) {
      var button = doc.createElement('button');
      button.type = 'button';
      button.className = 'btn ' + btnClass;
      button.id = 'cart-action-' + action;
      button.textContent = label;
      button.setAttribute('aria-label', label + ' cart ' + cart.id);
      button.addEventListener('click', function () {
        handler(button);
      });
      return button;
    }

    function shareHandler(action) {
      return function (button) {
        var cartId = selectedCart.id;
        return runAction(button, function () {
          return requestJson('/api/carts/' + encodeURIComponent(cartId) + '/' + action, { method: 'POST' });
        }, function (updated) {
          selectedCart = updated;
          setStatus('Cart ' + updated.id + (action === 'share' ? ' shared.' : ' unshared.'));
          pendingFocus = 'heading';
          renderDetail();
          return loadCarts();
        });
      };
    }

    function buildDeleteControl(cart) {
      var wrap = doc.createElement('div');
      wrap.className = 'cart-confirm-delete';

      if (deleteConfirmId === cart.id) {
        var confirmBtn = doc.createElement('button');
        confirmBtn.type = 'button';
        confirmBtn.className = 'btn btn-destructive';
        confirmBtn.id = 'cart-delete-confirm';
        confirmBtn.textContent = 'Confirm delete';
        confirmBtn.setAttribute('aria-label', 'Confirm delete of cart ' + cart.id);
        confirmBtn.addEventListener('click', function () {
          runAction(confirmBtn, function () {
            return requestJson('/api/carts/' + encodeURIComponent(cart.id), { method: 'DELETE' });
          }, function () {
            deleteConfirmId = null;
            selectedCart = null;
            selectedId = null;
            historyOpen = false;
            setStatus('Cart deleted.');
            pendingFocus = 'list-heading';
            renderDetail();
            return loadCarts();
          });
        });

        var cancelBtn = doc.createElement('button');
        cancelBtn.type = 'button';
        cancelBtn.className = 'btn btn-secondary';
        cancelBtn.id = 'cart-delete-cancel';
        cancelBtn.textContent = 'Cancel';
        cancelBtn.setAttribute('aria-label', 'Cancel delete of cart ' + cart.id);
        cancelBtn.addEventListener('click', function () {
          deleteConfirmId = null;
          pendingFocus = 'delete-button';
          renderDetail();
        });

        wrap.addEventListener('keydown', function (event) {
          if (event.key === 'Escape') {
            deleteConfirmId = null;
            pendingFocus = 'delete-button';
            renderDetail();
          }
        });

        wrap.appendChild(confirmBtn);
        wrap.appendChild(cancelBtn);
      } else {
        var deleteBtn = doc.createElement('button');
        deleteBtn.type = 'button';
        deleteBtn.className = 'btn btn-destructive';
        deleteBtn.id = 'cart-action-delete';
        deleteBtn.textContent = 'Delete';
        deleteBtn.setAttribute('aria-label', 'Delete cart ' + cart.id);
        deleteBtn.addEventListener('click', function () {
          deleteConfirmId = cart.id;
          pendingFocus = 'delete-confirm';
          renderDetail();
        });
        wrap.appendChild(deleteBtn);
      }

      return wrap;
    }

    function buildActionsRow(cart, perms) {
      var wrap = doc.createElement('div');
      wrap.className = 'cart-actions';

      if (perms.canDuplicate) {
        wrap.appendChild(buildSimpleActionButton(cart, 'duplicate', 'Duplicate', 'btn-secondary', function (button) {
          runAction(button, function () {
            return requestJson('/api/carts/' + encodeURIComponent(cart.id) + '/duplicate', { method: 'POST' });
          }, function (newCart) {
            setStatus('Cart ' + newCart.id + ' created as a copy.');
            return loadCarts().then(function () {
              return selectCartAfterAction(newCart.id);
            });
          });
        }));
      }

      if (perms.canArchive) {
        wrap.appendChild(buildSimpleActionButton(cart, 'archive', 'Archive', 'btn-secondary', function (button) {
          runAction(button, function () {
            return requestJson('/api/carts/' + encodeURIComponent(cart.id) + '/archive', { method: 'POST' });
          }, function (updated) {
            selectedCart = updated;
            setStatus('Cart ' + updated.id + ' archived.');
            pendingFocus = 'heading';
            renderDetail();
            return loadCarts();
          });
        }));
      }

      if (perms.canRestore) {
        wrap.appendChild(buildSimpleActionButton(cart, 'restore', 'Restore', 'btn-secondary', function (button) {
          runAction(button, function () {
            return requestJson('/api/carts/' + encodeURIComponent(cart.id) + '/restore', { method: 'POST' });
          }, function (updated) {
            selectedCart = updated;
            setStatus('Cart ' + updated.id + ' restored.');
            pendingFocus = 'heading';
            renderDetail();
            return loadCarts();
          });
        }));
      }

      if (perms.canShare && !cart.shared) {
        wrap.appendChild(buildSimpleActionButton(cart, 'share', 'Share', 'btn-secondary', shareHandler('share')));
      }

      if (perms.canUnshare && cart.shared) {
        wrap.appendChild(buildSimpleActionButton(cart, 'unshare', 'Unshare', 'btn-secondary', shareHandler('unshare')));
      }

      if (perms.canDelete) {
        wrap.appendChild(buildDeleteControl(cart));
      }

      return wrap;
    }

    function buildHistorySection(cart, canView) {
      if (!canView || !HistorySummary) {
        return doc.createDocumentFragment();
      }

      var wrap = doc.createElement('div');
      wrap.className = 'cart-history-wrap';

      var toggleBtn = doc.createElement('button');
      toggleBtn.type = 'button';
      toggleBtn.className = 'btn btn-secondary';
      toggleBtn.id = 'cart-history-toggle';
      toggleBtn.textContent = historyOpen ? 'Hide history' : 'History';
      toggleBtn.setAttribute('aria-expanded', historyOpen ? 'true' : 'false');
      toggleBtn.setAttribute('aria-controls', 'cart-history-panel');
      toggleBtn.setAttribute('aria-label', (historyOpen ? 'Hide history for cart ' : 'Show history for cart ') + cart.id);
      toggleBtn.addEventListener('click', toggleHistory);
      wrap.appendChild(toggleBtn);

      if (historyOpen) {
        var panel = doc.createElement('section');
        panel.id = 'cart-history-panel';
        panel.className = 'cart-history-panel';
        panel.setAttribute('aria-labelledby', 'cart-history-heading');

        var heading = doc.createElement('h4');
        heading.id = 'cart-history-heading';
        heading.textContent = 'History';
        panel.appendChild(heading);

        var historyError = doc.createElement('p');
        historyError.id = 'cart-history-error';
        historyError.className = 'quotes-feedback quotes-feedback-error';
        historyError.setAttribute('role', 'alert');
        panel.appendChild(historyError);

        var listContainer = doc.createElement('div');
        listContainer.id = 'cart-history-list';
        panel.appendChild(listContainer);

        wrap.appendChild(panel);
      }

      return wrap;
    }

    function renderDetail() {
      if (!detailSection || !detailBody) {
        return;
      }

      while (detailBody.firstChild) {
        detailBody.removeChild(detailBody.firstChild);
      }

      if (!selectedCart) {
        detailSection.hidden = true;
        applyPendingFocus();
        return;
      }

      detailSection.hidden = false;
      detailHeading.textContent = 'Cart ' + selectedCart.id + ' — ' + selectedCart.name;

      var identity = doc.createElement('div');
      identity.className = 'quote-identity';
      var idEl = doc.createElement('span');
      idEl.className = 'quote-id';
      idEl.textContent = selectedCart.id + ' — ' + selectedCart.name;
      identity.appendChild(idEl);
      var badge = doc.createElement('span');
      badge.className = 'status-badge status-badge-' + selectedCart.status;
      badge.textContent = statusLabel(selectedCart.status);
      identity.appendChild(badge);
      detailBody.appendChild(identity);

      var meta = doc.createElement('p');
      meta.className = 'quote-meta';
      meta.textContent = 'Owner: ' + selectedCart.owner + ' · Shared: ' + (selectedCart.shared ? 'Yes' : 'No');
      detailBody.appendChild(meta);

      detailBody.appendChild(buildMoneyList(selectedCart));

      var actor = currentActor();
      var perms = getCartPermissions(selectedCart, actor.user);
      var canViewHistory = perms.isOwner || actor.role === 'manager';

      if (perms.isOwner) {
        detailBody.appendChild(buildLinesEditor(selectedCart));
        detailBody.appendChild(buildRenameField(selectedCart));
        detailBody.appendChild(buildActionsRow(selectedCart, perms));
      } else {
        var built = buildLinesTable(selectedCart, false);
        detailBody.appendChild(built.wrap);
        var readOnlyNote = doc.createElement('p');
        readOnlyNote.className = 'hint';
        readOnlyNote.textContent = 'Read-only: you are not the owner of this cart.';
        detailBody.appendChild(readOnlyNote);
      }

      detailBody.appendChild(buildHistorySection(selectedCart, canViewHistory));

      applyPendingFocus();

      if (historyOpen && canViewHistory) {
        loadHistoryForSelected();
      }
    }

    function selectCart(id) {
      deleteConfirmId = null;
      historyOpen = false;
      selectedId = id;
      setError('');

      return requestJson('/api/carts/' + encodeURIComponent(id))
        .then(function (cart) {
          if (selectedId !== id) {
            return;
          }
          selectedCart = cart;
          renderDetail();
        })
        .catch(function (err) {
          if (selectedId !== id) {
            return;
          }
          selectedCart = null;
          renderDetail();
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

    function handleOpenSubmit(event) {
      event.preventDefault();
      var value = openIdInput ? openIdInput.value.trim() : '';
      if (!value) {
        return;
      }
      setError('');
      return selectCart(value);
    }

    form.addEventListener('submit', handleCreateSubmit);
    if (filterSelect) {
      filterSelect.addEventListener('change', loadCarts);
    }
    if (openForm) {
      openForm.addEventListener('submit', handleOpenSubmit);
    }
    if (userSelect) {
      userSelect.addEventListener('change', function () {
        selectedId = null;
        selectedCart = null;
        deleteConfirmId = null;
        historyOpen = false;
        renderDetail();
        loadCarts();
      });
    }

    renderEmpty('Loading saved carts…');
    loadCarts();
    renderDetail();

    return {
      loadCarts: loadCarts,
      authHeaders: authHeaders,
      selectCart: selectCart
    };
  }

  return { init: init, getCartPermissions: getCartPermissions };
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
