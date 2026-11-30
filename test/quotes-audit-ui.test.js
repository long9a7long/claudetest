'use strict';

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
  const calls = [];
  function fetchFn(url, opts) {
    calls.push({ url, options: opts || {} });
    const next = responder(url, opts || {}, calls.length - 1);
    return Promise.resolve({
      ok: next.status >= 200 && next.status < 300,
      status: next.status,
      json: () => Promise.resolve(next.body),
    });
  }
  return { fetchFn, calls };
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
  const { fetchFn, calls } = makeFetch(responder);
  const ui = createQuotesUI({ document, fetch: fetchFn, formatMoney });
  return { dom, document, window, ui, calls };
}

function rowFor(document, id) {
  return Array.from(document.querySelectorAll('.quote-row')).find((row) => row.textContent.includes(id));
}

function click(el) {
  el.dispatchEvent(new el.ownerDocument.defaultView.Event('click', { bubbles: true, cancelable: true }));
}

const quoteBody = (overrides) =>
  Object.assign(
    {
      id: 'Q-0001',
      owner: 'shopper-1',
      status: 'draft',
      expired: false,
      subtotal: 100000,
      discount: 10000,
      total: 90000,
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

test('clicking Details fetches audit with role headers and renders entries without leaving the page', async () => {
  const quote = quoteBody({ id: 'Q-2001', status: 'approved' });
  const entries = [
    { quoteId: 'Q-2001', from: 'draft', to: 'submitted', actor: 'shopper-1', at: '2026-01-01T00:00:00.000Z' },
    { quoteId: 'Q-2001', from: 'submitted', to: 'approved', actor: 'system', at: '2026-01-01T00:00:01.000Z' },
  ];
  const { document, calls, window } = makeDom(makeResponder(quote, entries));
  await flush();

  const detailsBtn = document.getElementById('quote-details-Q-2001');
  assert.ok(detailsBtn, 'expected a Details button');
  assert.equal(detailsBtn.getAttribute('aria-expanded'), 'false');

  click(detailsBtn);
  await flush();

  const auditCall = calls.find((c) => c.url === '/api/quotes/Q-2001/audit');
  assert.ok(auditCall, 'expected a GET to /api/quotes/Q-2001/audit');
  assert.equal(auditCall.options.headers['X-User'], 'shopper-1');
  assert.equal(auditCall.options.headers['X-Role'], 'shopper');

  const panel = document.getElementById('audit-panel-Q-2001');
  assert.ok(panel, 'expected the audit panel to be rendered inline');
  const updatedRow = rowFor(document, 'Q-2001');
  assert.ok(updatedRow.contains(panel), 'panel must be inside the quote row, not a separate page');
  assert.equal(window.location.href, 'about:blank', 'no navigation should occur when opening the panel');
  const reopenedDetailsBtn = document.getElementById('quote-details-Q-2001');
  assert.equal(reopenedDetailsBtn.getAttribute('aria-expanded'), 'true');
  assert.equal(reopenedDetailsBtn.getAttribute('aria-controls'), 'audit-panel-Q-2001');
});

test("an auto-approved quote shows 'draft -> submitted' then 'submitted -> approved' with actor system on entry 2", async () => {
  const quote = quoteBody({ id: 'Q-2002', status: 'approved' });
  const entries = [
    { quoteId: 'Q-2002', from: 'draft', to: 'submitted', actor: 'shopper-1', at: '2026-01-01T00:00:00.000Z' },
    { quoteId: 'Q-2002', from: 'submitted', to: 'approved', actor: 'system', at: '2026-01-01T00:00:01.000Z' },
  ];
  const { document } = makeDom(makeResponder(quote, entries));
  await flush();

  click(document.getElementById('quote-details-Q-2002'));
  await flush();

  const items = document.querySelectorAll('#audit-panel-Q-2002 .audit-entry');
  assert.equal(items.length, 2);
  assert.equal(items[0].querySelector('.audit-transition').textContent, 'draft -> submitted');
  assert.equal(items[1].querySelector('.audit-transition').textContent, 'submitted -> approved');
  assert.equal(items[1].querySelector('.audit-actor').textContent, 'system');
});

test('a rejected quote audit entry shows the stored reason text, and entries without a reason render none', async () => {
  const quote = quoteBody({ id: 'Q-2003', status: 'rejected' });
  const entries = [
    { quoteId: 'Q-2003', from: 'draft', to: 'submitted', actor: 'shopper-1', at: '2026-01-01T00:00:00.000Z' },
    {
      quoteId: 'Q-2003',
      from: 'submitted',
      to: 'rejected',
      actor: 'manager-1',
      at: '2026-01-01T00:00:01.000Z',
      reason: 'Budget exceeded for this quarter',
    },
  ];
  const { document } = makeDom(makeResponder(quote, entries));
  await flush();

  click(document.getElementById('quote-details-Q-2003'));
  await flush();

  const items = document.querySelectorAll('#audit-panel-Q-2003 .audit-entry');
  assert.equal(items.length, 2);
  assert.equal(items[0].querySelector('.audit-reason'), null, 'entry without a reason renders no reason element');
  const reasonEl = items[1].querySelector('.audit-reason');
  assert.ok(reasonEl);
  assert.equal(reasonEl.textContent, 'Reason: Budget exceeded for this quarter');
});

test('audit entries render in the exact oldest-first order returned by the API, with no client-side re-sorting', async () => {
  const quote = quoteBody({ id: 'Q-2004', status: 'rejected' });
  const entries = [
    { quoteId: 'Q-2004', from: 'draft', to: 'submitted', actor: 'shopper-1', at: '2026-01-01T00:00:00.000Z' },
    { quoteId: 'Q-2004', from: 'submitted', to: 'withdrawn', actor: 'shopper-1', at: '2026-01-05T00:00:00.000Z' },
    { quoteId: 'Q-2004', from: 'withdrawn', to: 'submitted', actor: 'shopper-1', at: '2026-01-02T00:00:00.000Z' },
  ];
  const { document } = makeDom(makeResponder(quote, entries));
  await flush();

  click(document.getElementById('quote-details-Q-2004'));
  await flush();

  const items = Array.from(document.querySelectorAll('#audit-panel-Q-2004 .audit-transition')).map(
    (el) => el.textContent
  );
  assert.deepEqual(items, ['draft -> submitted', 'submitted -> withdrawn', 'withdrawn -> submitted']);
});

test('reason text containing markup is rendered as plain text, never parsed as HTML', async () => {
  const quote = quoteBody({ id: 'Q-2005', status: 'rejected' });
  const entries = [
    {
      quoteId: 'Q-2005',
      from: 'submitted',
      to: 'rejected',
      actor: 'manager-1',
      at: '2026-01-01T00:00:00.000Z',
      reason: '<b>x</b>',
    },
  ];
  const { document } = makeDom(makeResponder(quote, entries));
  await flush();

  click(document.getElementById('quote-details-Q-2005'));
  await flush();

  const reasonEl = document.querySelector('#audit-panel-Q-2005 .audit-reason');
  assert.equal(reasonEl.textContent, 'Reason: <b>x</b>');
  assert.equal(reasonEl.querySelector('b'), null, 'markup must not be parsed into an element');
});

test('the details control is a native keyboard-reachable button that toggles aria-expanded and can be closed with Escape or a second activation', async () => {
  const quote = quoteBody({ id: 'Q-2006', status: 'draft' });
  const entries = [{ quoteId: 'Q-2006', from: 'draft', to: 'submitted', actor: 'shopper-1', at: '2026-01-01T00:00:00.000Z' }];
  const { document, window } = makeDom(makeResponder(quote, entries));
  await flush();

  const detailsBtn = document.getElementById('quote-details-Q-2006');
  assert.equal(detailsBtn.tagName, 'BUTTON');
  assert.equal(detailsBtn.getAttribute('type'), 'button');
  assert.equal(detailsBtn.hasAttribute('tabindex'), false);

  click(detailsBtn);
  await flush();
  assert.equal(document.getElementById('quote-details-Q-2006').getAttribute('aria-expanded'), 'true');
  assert.ok(document.getElementById('audit-panel-Q-2006'));

  const panel = document.getElementById('audit-panel-Q-2006');
  panel.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  await flush();

  assert.equal(document.getElementById('audit-panel-Q-2006'), null, 'Escape should close the panel');
  const reopenedBtn = document.getElementById('quote-details-Q-2006');
  assert.equal(reopenedBtn.getAttribute('aria-expanded'), 'false');
  assert.equal(document.activeElement, reopenedBtn, 'focus returns to the Details button after Escape');

  click(reopenedBtn);
  await flush();
  assert.ok(document.getElementById('audit-panel-Q-2006'));

  click(document.getElementById('quote-details-Q-2006'));
  await flush();
  assert.equal(document.getElementById('audit-panel-Q-2006'), null, 'a second activation closes the panel');
  assert.equal(document.getElementById('quote-details-Q-2006').getAttribute('aria-expanded'), 'false');
});

test('a failed audit fetch shows an inline alert and leaves the Details button usable for retry', async () => {
  const quote = quoteBody({ id: 'Q-2007', status: 'draft' });
  let callCount = 0;
  const { document, calls } = makeDom((url) => {
    if (url === '/api/quotes') {
      return { status: 200, body: { quotes: [quote] } };
    }
    callCount += 1;
    if (callCount === 1) {
      return { status: 500, body: { error: 'Internal server error.' } };
    }
    return { status: 200, body: { entries: [] } };
  });
  await flush();

  const detailsBtn = document.getElementById('quote-details-Q-2007');
  click(detailsBtn);
  await flush();

  const panel = document.getElementById('audit-panel-Q-2007');
  const alertEl = panel.querySelector('[role="alert"]');
  assert.ok(alertEl, 'expected an inline alert on fetch failure');
  assert.equal(alertEl.textContent, 'Internal server error.');

  assert.equal(document.getElementById('quote-details-Q-2007').disabled, false, 'button stays usable for retry');

  click(document.getElementById('quote-details-Q-2007'));
  await flush();
  click(document.getElementById('quote-details-Q-2007'));
  await flush();

  const auditCalls = calls.filter((c) => c.url === '/api/quotes/Q-2007/audit');
  assert.ok(auditCalls.length >= 2, 'retry should issue another fetch');
});
