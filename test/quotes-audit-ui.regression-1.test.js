'use strict';

// Regression: ISSUE-001: opening the audit panel (click or Enter/Space on the
// Details button) rebuilds the row and drops keyboard focus to <body>, so a
// subsequent Escape key press never reaches the panel's keydown handler and
// the details view cannot be closed with the keyboard.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');
const Calc = require('../public/calc.js');
const { init: initCalc } = require('../public/app.js');
const { createQuotesUI } = require('../public/quotes.js');

const htmlPath = path.join(__dirname, '..', 'public', 'index.html');
const html = fs.readFileSync(htmlPath, 'utf8');

function formatMoney(cents) {
  return Calc.formatCents(cents, { grouped: true });
}

function makeFetch(responder) {
  function fetchFn(url, opts) {
    const next = responder(url, opts || {});
    return Promise.resolve({
      ok: next.status >= 200 && next.status < 300,
      status: next.status,
      json: () => Promise.resolve(next.body),
    });
  }
  return fetchFn;
}

function flush() {
  return new Promise((resolve) => setImmediate(resolve));
}

function makeDom(responder) {
  const dom = new JSDOM(html, { runScripts: 'outside-only' });
  const { document, window } = dom.window;
  global.window = window;
  global.document = document;
  global.Calc = Calc;
  initCalc();
  const fetchFn = makeFetch(responder);
  createQuotesUI({ document, fetch: fetchFn, formatMoney });
  return { document, window };
}

const quoteBody = (overrides) =>
  Object.assign(
    {
      id: 'Q-3001',
      owner: 'shopper-1',
      status: 'draft',
      expired: false,
      subtotal: 100,
      discount: 0,
      total: 100,
      createdAt: '2026-01-01T00:00:00.000Z',
    },
    overrides
  );

function makeResponder(quote, auditEntries) {
  return (url) => {
    if (url === '/api/quotes') {
      return { status: 200, body: { quotes: [quote] } };
    }
    if (url === '/api/quotes/' + quote.id + '/audit') {
      return { status: 200, body: { entries: auditEntries } };
    }
    return { status: 404, body: { error: 'Not found.' } };
  };
}

test('keyboard focus stays on the Details button after opening the panel, so Escape closes it', async () => {
  const quote = quoteBody();
  const entries = [{ quoteId: 'Q-3001', from: 'draft', to: 'submitted', actor: 'shopper-1', at: '2026-01-01T00:00:00.000Z' }];
  const { document, window } = makeDom(makeResponder(quote, entries));
  await flush();

  const detailsBtn = document.getElementById('quote-details-Q-3001');
  detailsBtn.focus();
  detailsBtn.dispatchEvent(new window.Event('click', { bubbles: true, cancelable: true }));
  await flush();
  await flush();
  await flush();

  const focused = document.activeElement;
  assert.equal(focused.tagName, 'BUTTON', 'focus must not fall back to <body> after the panel opens');
  assert.equal(focused.id, 'quote-details-Q-3001', 'focus should stay on the Details/Hide details button');

  focused.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  await flush();

  assert.equal(document.getElementById('audit-panel-Q-3001'), null, 'Escape on the focused Details button must close the panel');
  const reopenedBtn = document.getElementById('quote-details-Q-3001');
  assert.equal(reopenedBtn.getAttribute('aria-expanded'), 'false');
  assert.equal(document.activeElement, reopenedBtn, 'focus stays on the button after closing');
});
