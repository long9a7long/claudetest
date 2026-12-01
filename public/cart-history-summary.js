(function (root, factory) {
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = factory(require('./calc.js'));
  } else {
    root.CartHistorySummary = factory(root.Calc);
  }
}(typeof self !== 'undefined' ? self : typeof globalThis !== 'undefined' ? globalThis : this, function (Calc) {
  'use strict';

  function clearChildren(el) {
    while (el.firstChild) {
      el.removeChild(el.firstChild);
    }
  }

  function pad(n) {
    return String(n).padStart(2, '0');
  }

  function formatCents(cents) {
    return Calc.formatCents(cents, { grouped: true });
  }

  // Deterministic, timezone/locale-independent so tests are stable across machines.
  function formatTime(iso) {
    var d = new Date(iso);
    return d.getUTCFullYear() + '-' + pad(d.getUTCMonth() + 1) + '-' + pad(d.getUTCDate()) +
      ' ' + pad(d.getUTCHours()) + ':' + pad(d.getUTCMinutes()) + ':' + pad(d.getUTCSeconds()) + ' UTC';
  }

  function buildHistoryRow(doc, entry) {
    var li = doc.createElement('li');
    li.className = 'cart-history-entry';

    var meta = doc.createElement('p');
    meta.className = 'cart-history-meta';

    var actor = doc.createElement('span');
    actor.className = 'cart-history-actor';
    actor.textContent = entry.actor;
    meta.appendChild(actor);

    meta.appendChild(doc.createTextNode(' — '));

    var action = doc.createElement('span');
    action.className = 'cart-history-action';
    action.textContent = entry.action;
    meta.appendChild(action);

    li.appendChild(meta);

    var time = doc.createElement('time');
    time.setAttribute('datetime', entry.at);
    time.textContent = formatTime(entry.at);
    li.appendChild(time);

    return li;
  }

  function renderHistory(container, entries) {
    var doc = container.ownerDocument;
    clearChildren(container);

    if (!entries || entries.length === 0) {
      var empty = doc.createElement('p');
      empty.className = 'quotes-feedback';
      empty.textContent = 'No history yet.';
      container.appendChild(empty);
      return;
    }

    var ol = doc.createElement('ol');
    ol.className = 'cart-history-list';
    entries.forEach(function (entry) {
      ol.appendChild(buildHistoryRow(doc, entry));
    });
    container.appendChild(ol);
  }

  function loadHistory(cartId, ctx) {
    var doc = ctx.historyContainer.ownerDocument;
    if (ctx.errorContainer) {
      ctx.errorContainer.textContent = '';
    }

    return ctx.fetchFn('/api/carts/' + encodeURIComponent(cartId) + '/history', { headers: ctx.headers })
      .then(function (res) {
        return res.json().then(function (body) {
          if (!res.ok) {
            throw new Error((body && body.error) || 'Failed to load history.');
          }
          return body;
        });
      })
      .then(function (body) {
        renderHistory(ctx.historyContainer, (body && body.history) || []);
      })
      .catch(function (err) {
        clearChildren(ctx.historyContainer);
        if (ctx.errorContainer) {
          ctx.errorContainer.textContent = err.message;
        } else {
          var errorEl = doc.createElement('p');
          errorEl.className = 'quotes-feedback quotes-feedback-error';
          errorEl.setAttribute('role', 'alert');
          errorEl.textContent = err.message;
          ctx.historyContainer.appendChild(errorEl);
        }
      });
  }

  function buildSummaryRow(doc, label, valueText) {
    var dt = doc.createElement('dt');
    dt.textContent = label;
    var dd = doc.createElement('dd');
    dd.textContent = valueText;
    return [dt, dd];
  }

  function renderSummary(container, data) {
    var doc = container.ownerDocument;
    clearChildren(container);

    var panel = doc.createElement('section');
    panel.id = 'cart-summary-panel';
    panel.className = 'cart-summary-panel';
    panel.setAttribute('aria-labelledby', 'cart-summary-heading');

    var heading = doc.createElement('h3');
    heading.id = 'cart-summary-heading';
    heading.textContent = 'Manager summary';
    panel.appendChild(heading);

    var dl = doc.createElement('dl');
    dl.className = 'cart-summary-list';

    var rows = [
      ['Total carts', String(data.totalCarts)],
      ['Active carts', String(data.activeCarts)],
      ['Archived carts', String(data.archivedCarts)],
      ['Shared carts', String(data.sharedCarts)],
      ['Total value', formatCents(data.totalValueCents)]
    ];
    rows.forEach(function (row) {
      buildSummaryRow(doc, row[0], row[1]).forEach(function (el) {
        dl.appendChild(el);
      });
    });

    panel.appendChild(dl);
    container.appendChild(panel);
  }

  function refreshSummary(ctx) {
    var mount = ctx.mount;
    if (!mount) {
      return Promise.resolve();
    }
    var seq = (mount._cartSummarySeq = (mount._cartSummarySeq || 0) + 1);

    if (ctx.role !== 'manager') {
      clearChildren(mount);
      return Promise.resolve();
    }

    return ctx.fetchFn('/api/carts/summary', { headers: ctx.headers })
      .then(function (res) {
        return res.json().then(function (body) {
          if (!res.ok) {
            throw new Error((body && body.error) || 'Failed to load summary.');
          }
          return body;
        });
      })
      .then(function (body) {
        if (mount._cartSummarySeq !== seq) {
          return;
        }
        renderSummary(mount, body);
      })
      .catch(function (err) {
        if (mount._cartSummarySeq !== seq) {
          return;
        }
        clearChildren(mount);
        var doc = mount.ownerDocument;
        var errorEl = doc.createElement('p');
        errorEl.className = 'quotes-feedback quotes-feedback-error';
        errorEl.setAttribute('role', 'alert');
        errorEl.textContent = err.message;
        mount.appendChild(errorEl);
      });
  }

  return {
    formatCents: formatCents,
    formatTime: formatTime,
    renderHistory: renderHistory,
    loadHistory: loadHistory,
    renderSummary: renderSummary,
    refreshSummary: refreshSummary
  };
}));
