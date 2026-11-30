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

  var ACTION_LABELS = {
    submit: 'Submit',
    withdraw: 'Withdraw',
    approve: 'Approve',
    reject: 'Reject'
  };

  var REASON_MIN = 10;
  var REASON_MAX = 200;
  var REASON_ERROR = 'Reason must be 10 to 200 characters.';

  function statusLabel(status) {
    return STATUS_LABELS[status] || (status ? status.charAt(0).toUpperCase() + status.slice(1) : 'Unknown');
  }

  function isQuoteExpired(quote) {
    return quote.status === 'expired' || quote.expired === true;
  }

  function displayStatus(quote) {
    return isQuoteExpired(quote) ? 'expired' : quote.status;
  }

  function getAvailableActions(quote, currentUser) {
    var actions = [];
    if (!quote || !currentUser) {
      return actions;
    }

    var isOwner = quote.owner === currentUser.user;
    var expired = isQuoteExpired(quote);
    var isSubmittedLike = quote.status === 'submitted' || quote.status === 'expired';

    if (quote.status === 'draft' && isOwner) {
      actions.push('submit');
    }

    if (isSubmittedLike && isOwner) {
      actions.push('withdraw');
    }

    if (quote.status === 'submitted' && !expired && currentUser.role === 'manager' && !isOwner) {
      actions.push('approve');
      actions.push('reject');
    }

    return actions;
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
    var inFlightActions = {};
    var rejectForms = {};
    var focusQuoteIdAfterRender = null;
    var focusRejectButtonAfterRender = null;
    var focusAuditButtonAfterRender = null;
    var auditPanels = {};

    function currentActor() {
      return USER_ROLE_MAP[select.value] || USER_ROLE_MAP.shopper;
    }

    function authHeaders() {
      var choice = currentActor();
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

    function replaceQuote(updated) {
      var index = quotes.findIndex(function (q) {
        return q.id === updated.id;
      });
      if (index === -1) {
        quotes.push(updated);
      } else {
        quotes[index] = updated;
      }
    }

    function runAction(quote, action, body) {
      if (inFlightActions[quote.id]) {
        return Promise.resolve();
      }
      inFlightActions[quote.id] = true;
      setError('');
      render();

      var headers = authHeaders();
      var fetchOpts = { method: 'POST', headers: headers };
      if (body !== undefined) {
        headers['Content-Type'] = 'application/json';
        fetchOpts.body = JSON.stringify(body);
      }

      return fetchFn('/api/quotes/' + quote.id + '/' + action, fetchOpts)
        .then(function (res) {
          return res.json().then(function (responseBody) {
            if (!res.ok) {
              var err = new Error((responseBody && responseBody.error) || 'Request failed.');
              err.status = res.status;
              throw err;
            }
            return responseBody;
          });
        })
        .then(function (updated) {
          replaceQuote(updated);
          delete rejectForms[quote.id];
          setStatus('Quote ' + quote.id + ' ' + statusLabel(displayStatus(updated)).toLowerCase() + '.');
          focusQuoteIdAfterRender = quote.id;
          if (auditPanels[quote.id]) {
            loadAuditEntries(quote);
          }
          return { ok: true, quote: updated };
        })
        .catch(function (err) {
          if (action === 'reject' && rejectForms[quote.id] && (err.status === 400 || err.status === 422)) {
            var form = rejectForms[quote.id];
            if (form) {
              form.error = err.message;
            }
          } else {
            setError(err.message);
          }
          return { ok: false, error: err };
        })
        .then(function (result) {
          delete inFlightActions[quote.id];
          render();
          return result;
        });
    }

    function openRejectForm(quote) {
      rejectForms[quote.id] = { error: '' };
      render();
    }

    function closeRejectForm(quote) {
      delete rejectForms[quote.id];
      focusRejectButtonAfterRender = quote.id;
      render();
    }

    function confirmReject(quote, rawValue) {
      var trimmed = typeof rawValue === 'string' ? rawValue.trim() : '';
      if (trimmed.length < REASON_MIN || trimmed.length > REASON_MAX) {
        rejectForms[quote.id] = { error: REASON_ERROR, value: rawValue };
        render();
        return;
      }
      rejectForms[quote.id] = { error: '', value: rawValue };
      runAction(quote, 'reject', { reason: trimmed });
    }

    function buildRejectForm(quote) {
      var state = rejectForms[quote.id];
      var wrap = doc.createElement('div');
      wrap.className = 'field quote-reject-form';

      var fieldId = 'reject-reason-' + quote.id;
      var errorId = 'reject-reason-error-' + quote.id;

      var label = doc.createElement('label');
      label.setAttribute('for', fieldId);
      label.textContent = 'Reason for rejecting ' + quote.id;
      wrap.appendChild(label);

      var textarea = doc.createElement('textarea');
      textarea.id = fieldId;
      textarea.rows = 3;
      if (state && state.value !== undefined) {
        textarea.value = state.value;
      }
      if (state && state.error) {
        textarea.setAttribute('aria-invalid', 'true');
        textarea.setAttribute('aria-describedby', errorId);
      }
      wrap.appendChild(textarea);

      var errorEl = doc.createElement('p');
      errorEl.id = errorId;
      errorEl.className = 'field-error';
      if (state && state.error) {
        errorEl.setAttribute('role', 'alert');
        errorEl.textContent = state.error;
      }
      wrap.appendChild(errorEl);

      var actions = doc.createElement('div');
      actions.className = 'actions quote-reject-actions';

      var confirmBtn = doc.createElement('button');
      confirmBtn.type = 'button';
      confirmBtn.className = 'btn btn-primary';
      confirmBtn.textContent = 'Confirm reject';
      confirmBtn.setAttribute('aria-label', 'Confirm reject for quote ' + quote.id);
      confirmBtn.disabled = Boolean(inFlightActions[quote.id]);
      confirmBtn.addEventListener('click', function () {
        confirmReject(quote, textarea.value);
      });
      actions.appendChild(confirmBtn);

      var cancelBtn = doc.createElement('button');
      cancelBtn.type = 'button';
      cancelBtn.className = 'btn btn-secondary';
      cancelBtn.textContent = 'Cancel';
      cancelBtn.setAttribute('aria-label', 'Cancel reject for quote ' + quote.id);
      cancelBtn.addEventListener('click', function () {
        closeRejectForm(quote);
      });
      actions.appendChild(cancelBtn);

      wrap.appendChild(actions);

      return { element: wrap, focusField: textarea };
    }

    function closeAuditPanel(quote, focusButton) {
      delete auditPanels[quote.id];
      if (focusButton) {
        focusRejectButtonAfterRender = null;
        focusAuditButtonAfterRender = quote.id;
      }
      render();
    }

    function loadAuditEntries(quote) {
      var headers = authHeaders();
      return fetchFn('/api/quotes/' + quote.id + '/audit', { headers: headers })
        .then(function (res) {
          return res.json().then(function (body) {
            if (!res.ok) {
              throw new Error((body && body.error) || 'Failed to load audit entries.');
            }
            return body;
          });
        })
        .then(function (body) {
          var state = auditPanels[quote.id];
          if (!state) {
            return;
          }
          state.loading = false;
          state.error = '';
          state.entries = (body && body.entries) || [];
          preserveDetailsFocus(quote);
          render();
        })
        .catch(function (err) {
          var state = auditPanels[quote.id];
          if (!state) {
            return;
          }
          state.loading = false;
          state.error = err.message;
          preserveDetailsFocus(quote);
          render();
        });
    }

    function preserveDetailsFocus(quote) {
      var active = doc.activeElement;
      if (active && active.id === 'quote-details-' + quote.id) {
        focusAuditButtonAfterRender = quote.id;
      }
    }

    function openAuditPanel(quote) {
      auditPanels[quote.id] = { loading: true, error: '', entries: [] };
      focusAuditButtonAfterRender = quote.id;
      render();
      loadAuditEntries(quote);
    }

    function toggleAuditPanel(quote) {
      var state = auditPanels[quote.id];
      if (state && state.error) {
        state.loading = true;
        state.error = '';
        focusAuditButtonAfterRender = quote.id;
        render();
        loadAuditEntries(quote);
      } else if (state) {
        closeAuditPanel(quote, true);
      } else {
        openAuditPanel(quote);
      }
    }

    function formatTransition(entry) {
      return (entry.from || '?') + ' -> ' + (entry.to || '?');
    }

    function buildAuditEntry(entry) {
      var li = doc.createElement('li');
      li.className = 'audit-entry';

      var transition = doc.createElement('p');
      transition.className = 'audit-transition';
      transition.textContent = formatTransition(entry);
      li.appendChild(transition);

      var meta = doc.createElement('p');
      meta.className = 'audit-meta';
      var actorSpan = doc.createElement('span');
      actorSpan.className = 'audit-actor';
      actorSpan.textContent = entry.actor;
      meta.appendChild(actorSpan);
      if (entry.at) {
        var time = doc.createElement('time');
        time.setAttribute('datetime', entry.at);
        time.textContent = new Date(entry.at).toLocaleString();
        meta.appendChild(doc.createTextNode(' — '));
        meta.appendChild(time);
      }
      li.appendChild(meta);

      if (entry.reason) {
        var reason = doc.createElement('p');
        reason.className = 'audit-reason';
        reason.textContent = 'Reason: ' + entry.reason;
        li.appendChild(reason);
      }

      return li;
    }

    function buildAuditPanel(quote) {
      var state = auditPanels[quote.id];
      var panelId = 'audit-panel-' + quote.id;
      var panel = doc.createElement('div');
      panel.id = panelId;
      panel.className = 'audit-panel';
      panel.addEventListener('keydown', function (event) {
        if (event.key === 'Escape') {
          closeAuditPanel(quote, true);
        }
      });

      if (state.loading) {
        var loading = doc.createElement('p');
        loading.className = 'quotes-feedback';
        loading.setAttribute('role', 'status');
        loading.textContent = 'Loading audit history…';
        panel.appendChild(loading);
        return panel;
      }

      if (state.error) {
        var errorMsg = doc.createElement('p');
        errorMsg.className = 'quotes-feedback quotes-feedback-error';
        errorMsg.setAttribute('role', 'alert');
        errorMsg.textContent = state.error;
        panel.appendChild(errorMsg);
        return panel;
      }

      if (!state.entries || state.entries.length === 0) {
        var empty = doc.createElement('p');
        empty.className = 'quotes-feedback';
        empty.textContent = 'No audit entries yet.';
        panel.appendChild(empty);
        return panel;
      }

      var ol = doc.createElement('ol');
      ol.className = 'audit-list';
      state.entries.forEach(function (entry) {
        ol.appendChild(buildAuditEntry(entry));
      });
      panel.appendChild(ol);

      return panel;
    }

    function buildDetailsButton(quote) {
      var isOpen = Boolean(auditPanels[quote.id]);
      var button = doc.createElement('button');
      button.type = 'button';
      button.className = 'btn btn-secondary';
      button.id = 'quote-details-' + quote.id;
      button.textContent = isOpen ? 'Hide details' : 'Details';
      button.setAttribute('aria-label', (isOpen ? 'Hide details for quote ' : 'Show details for quote ') + quote.id);
      button.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
      button.setAttribute('aria-controls', 'audit-panel-' + quote.id);
      button.addEventListener('click', function () {
        toggleAuditPanel(quote);
      });
      button.addEventListener('keydown', function (event) {
        if (event.key === 'Escape' && auditPanels[quote.id]) {
          closeAuditPanel(quote, true);
        }
      });
      return button;
    }

    function buildActionButton(quote, action) {
      var button = doc.createElement('button');
      button.type = 'button';
      button.className = 'btn ' + (action === 'submit' || action === 'approve' ? 'btn-primary' : 'btn-secondary');
      button.textContent = ACTION_LABELS[action];
      button.setAttribute('aria-label', ACTION_LABELS[action] + ' quote ' + quote.id);
      button.id = 'quote-action-' + action + '-' + quote.id;
      button.disabled = Boolean(inFlightActions[quote.id]);
      button.addEventListener('click', function () {
        if (action === 'reject') {
          openRejectForm(quote);
          return;
        }
        runAction(quote, action);
      });
      return button;
    }

    function buildRow(quote) {
      var li = doc.createElement('li');
      li.className = 'quote-row';

      var identity = doc.createElement('div');
      identity.className = 'quote-identity';
      identity.id = 'quote-identity-' + quote.id;
      identity.setAttribute('tabindex', '-1');

      var idEl = doc.createElement('span');
      idEl.className = 'quote-id';
      idEl.textContent = quote.id;
      identity.appendChild(idEl);

      var status = displayStatus(quote);
      var badge = doc.createElement('span');
      badge.className = 'status-badge status-badge-' + status;
      var mark = doc.createElement('span');
      mark.setAttribute('aria-hidden', 'true');
      mark.textContent = '● ';
      badge.appendChild(mark);
      badge.appendChild(doc.createTextNode(statusLabel(status)));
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

      var actions = getAvailableActions(quote, currentActor());
      var rejectState = rejectForms[quote.id];

      var actionsWrap = doc.createElement('div');
      actionsWrap.className = 'quote-actions';
      actions.forEach(function (action) {
        actionsWrap.appendChild(buildActionButton(quote, action));
      });
      actionsWrap.appendChild(buildDetailsButton(quote));
      li.appendChild(actionsWrap);

      var pendingFocusField = null;
      if (rejectState && actions.indexOf('reject') !== -1) {
        var form = buildRejectForm(quote);
        li.appendChild(form.element);
        pendingFocusField = form.focusField;
      }

      if (auditPanels[quote.id]) {
        li.appendChild(buildAuditPanel(quote));
      }

      return { element: li, focusField: pendingFocusField };
    }

    function render() {
      if (quotes.length === 0) {
        renderEmpty('No quotes yet.');
        return;
      }
      clearList();
      var fieldToFocus = null;
      quotes.forEach(function (quote) {
        var built = buildRow(quote);
        list.appendChild(built.element);
        if (built.focusField) {
          fieldToFocus = built.focusField;
        }
      });

      if (fieldToFocus) {
        fieldToFocus.focus();
      } else if (focusRejectButtonAfterRender) {
        var rejectBtn = doc.getElementById('quote-action-reject-' + focusRejectButtonAfterRender);
        if (rejectBtn) {
          rejectBtn.focus();
        }
        focusRejectButtonAfterRender = null;
      } else if (focusAuditButtonAfterRender) {
        var detailsBtn = doc.getElementById('quote-details-' + focusAuditButtonAfterRender);
        if (detailsBtn) {
          detailsBtn.focus();
        }
        focusAuditButtonAfterRender = null;
      } else if (focusQuoteIdAfterRender) {
        var identityEl = doc.getElementById('quote-identity-' + focusQuoteIdAfterRender);
        if (identityEl) {
          identityEl.focus();
        }
        focusQuoteIdAfterRender = null;
      }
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

    function handleUserChange() {
      render();
    }

    doc.addEventListener('calc:success', handleCalcSuccess);
    doc.addEventListener('calc:error', handleCalcError);
    saveButton.addEventListener('click', handleSaveClick);
    select.addEventListener('change', handleUserChange);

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

  return {
    createQuotesUI: createQuotesUI,
    getAvailableActions: getAvailableActions
  };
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
