'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');
const Calc = require('../public/calc.js');
const { init: initCalc } = require('../public/app.js');
const { createQuotesUI, getAvailableActions } = require('../public/quotes.js');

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

function setPicker(document, value) {
  const select = document.getElementById('quote-user');
  select.value = value;
  select.dispatchEvent(new document.defaultView.Event('change', { bubbles: true, cancelable: true }));
}

function click(el) {
  el.dispatchEvent(new el.ownerDocument.defaultView.Event('click', { bubbles: true, cancelable: true }));
}

function listResponder(quotes) {
  return () => ({ status: 200, body: { quotes } });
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

function rowFor(document, id) {
  return Array.from(document.querySelectorAll('.quote-row')).find((row) => row.textContent.includes(id));
}

function actionButtons(row) {
  return Array.from(row.querySelectorAll('.quote-actions button'));
}

// --- pure getAvailableActions tests -----------------------------------

test('getAvailableActions: owner of an expired submitted quote still sees withdraw (test contract case)', () => {
  const actions = getAvailableActions(
    { id: 'q-1', owner: 'alice', status: 'submitted', expired: true, total: 600.0 },
    { user: 'alice', role: 'shopper' }
  );
  assert.ok(actions.includes('withdraw'));
  assert.ok(!actions.includes('approve'));
  assert.ok(!actions.includes('reject'));
});

test('getAvailableActions: manager viewing another user\'s unexpired submitted quote sees approve and reject', () => {
  const quote = { id: 'q-2', owner: 'shopper-1', status: 'submitted', expired: false };
  const actions = getAvailableActions(quote, { user: 'manager-1', role: 'manager' });
  assert.deepEqual(actions.sort(), ['approve', 'reject']);
});

test('getAvailableActions: a shopper never sees approve or reject, even on another user\'s quote', () => {
  const quote = { id: 'q-3', owner: 'shopper-2', status: 'submitted', expired: false };
  const actions = getAvailableActions(quote, { user: 'shopper-1', role: 'shopper' });
  assert.ok(!actions.includes('approve'));
  assert.ok(!actions.includes('reject'));
});

test('getAvailableActions: manager viewing their own submitted quote sees no approve or reject', () => {
  const quote = { id: 'q-4', owner: 'manager-1', status: 'submitted', expired: false };
  const actions = getAvailableActions(quote, { user: 'manager-1', role: 'manager' });
  assert.ok(!actions.includes('approve'));
  assert.ok(!actions.includes('reject'));
});

test('getAvailableActions: owner of a draft sees submit, non-owner does not', () => {
  const quote = { id: 'q-5', owner: 'shopper-1', status: 'draft', expired: false };
  assert.deepEqual(getAvailableActions(quote, { user: 'shopper-1', role: 'shopper' }), ['submit']);
  assert.deepEqual(getAvailableActions(quote, { user: 'manager-1', role: 'manager' }), []);
});

// --- DOM-level tests -----------------------------------------------------

test('(a) manager viewing another user\'s submitted, unexpired quote sees Approve and Reject; a shopper does not', async () => {
  const quote = quoteBody({ id: 'Q-0010', owner: 'shopper-1', status: 'submitted', expired: false });
  const { document } = makeDom(listResponder([quote]));
  await flush();

  setPicker(document, 'manager');
  const row = rowFor(document, 'Q-0010');
  const labels = actionButtons(row).map((b) => b.textContent);
  assert.ok(labels.includes('Approve'));
  assert.ok(labels.includes('Reject'));

  setPicker(document, 'shopper');
  const rowAsShopper = rowFor(document, 'Q-0010');
  const shopperLabels = actionButtons(rowAsShopper).map((b) => b.textContent);
  assert.ok(!shopperLabels.includes('Approve'));
  assert.ok(!shopperLabels.includes('Reject'));
});

test('(b) manager viewing their own submitted quote sees no Approve or Reject buttons', async () => {
  const quote = quoteBody({ id: 'Q-0011', owner: 'manager-1', status: 'submitted', expired: false });
  const { document } = makeDom(listResponder([quote]));
  await flush();

  setPicker(document, 'manager');
  const row = rowFor(document, 'Q-0011');
  const labels = actionButtons(row).map((b) => b.textContent);
  assert.ok(!labels.includes('Approve'));
  assert.ok(!labels.includes('Reject'));
});

test('(c) an expired submitted quote shows "Expired", has no Approve/Reject, and still shows Withdraw for the owner', async () => {
  const quote = quoteBody({ id: 'Q-0012', owner: 'shopper-1', status: 'expired', expired: true });
  const { document } = makeDom(listResponder([quote]));
  await flush();

  setPicker(document, 'manager');
  let row = rowFor(document, 'Q-0012');
  assert.match(row.textContent, /Expired/);
  let labels = actionButtons(row).map((b) => b.textContent);
  assert.ok(!labels.includes('Approve'));
  assert.ok(!labels.includes('Reject'));

  setPicker(document, 'shopper');
  row = rowFor(document, 'Q-0012');
  assert.match(row.textContent, /Expired/);
  labels = actionButtons(row).map((b) => b.textContent);
  assert.ok(labels.includes('Withdraw'));
  assert.ok(!labels.includes('Approve'));
  assert.ok(!labels.includes('Reject'));
});

test('(d) clicking Submit on a draft under 500.00 posts to /api/quotes/:id/submit and the row becomes Approved', async () => {
  const draft = quoteBody({ id: 'Q-0013', owner: 'shopper-1', status: 'draft', total: 45000 });
  const approved = quoteBody({ id: 'Q-0013', owner: 'shopper-1', status: 'approved', total: 45000 });

  const { document, calls } = makeDom((url) => {
    if (url === '/api/quotes') {
      return { status: 200, body: { quotes: [draft] } };
    }
    return { status: 200, body: approved };
  });
  await flush();

  const row = rowFor(document, 'Q-0013');
  const submitBtn = actionButtons(row).find((b) => b.textContent === 'Submit');
  assert.ok(submitBtn, 'expected a Submit button on the draft row');
  click(submitBtn);
  await flush();

  const submitCall = calls.find((c) => c.url === '/api/quotes/Q-0013/submit');
  assert.ok(submitCall, 'expected a POST to /api/quotes/Q-0013/submit');
  assert.equal(submitCall.options.method, 'POST');
  assert.equal(submitCall.options.headers['X-User'], 'shopper-1');
  assert.equal(submitCall.options.headers['X-Role'], 'shopper');

  const updatedRow = rowFor(document, 'Q-0013');
  assert.match(updatedRow.textContent, /Approved/);
});

test('(e) rejecting with a 5-character reason shows the exact validation message and sends no request; row stays Submitted', async () => {
  const quote = quoteBody({ id: 'Q-0014', owner: 'shopper-1', status: 'submitted', expired: false });
  const { document, calls } = makeDom(listResponder([quote]));
  await flush();

  setPicker(document, 'manager');
  const row = rowFor(document, 'Q-0014');
  const rejectBtn = actionButtons(row).find((b) => b.textContent === 'Reject');
  click(rejectBtn);
  await flush();

  const textarea = document.getElementById('reject-reason-Q-0014');
  assert.ok(textarea, 'expected the reject reason field to be open');
  textarea.value = 'short';

  const confirmBtn = document.getElementById('reject-reason-Q-0014').closest('li').querySelector('.quote-reject-actions .btn-primary');
  const callsBefore = calls.length;
  click(confirmBtn);
  await flush();

  const errorEl = document.getElementById('reject-reason-error-Q-0014');
  const refreshedTextarea = document.getElementById('reject-reason-Q-0014');
  assert.equal(errorEl.textContent, 'Reason must be 10 to 200 characters.');
  assert.equal(refreshedTextarea.getAttribute('aria-invalid'), 'true');
  assert.equal(refreshedTextarea.getAttribute('aria-describedby'), 'reject-reason-error-Q-0014');
  assert.equal(calls.length, callsBefore, 'an invalid reason must not call the API');

  const updatedRow = rowFor(document, 'Q-0014');
  assert.match(updatedRow.textContent, /Submitted/);
});

test('(f) rejecting with a valid reason posts {reason} and the row reads Rejected', async () => {
  const quote = quoteBody({ id: 'Q-0015', owner: 'shopper-1', status: 'submitted', expired: false });
  const rejected = quoteBody({ id: 'Q-0015', owner: 'shopper-1', status: 'rejected' });

  const { document, calls } = makeDom((url) => {
    if (url === '/api/quotes') {
      return { status: 200, body: { quotes: [quote] } };
    }
    return { status: 200, body: rejected };
  });
  await flush();

  setPicker(document, 'manager');
  const row = rowFor(document, 'Q-0015');
  const rejectBtn = actionButtons(row).find((b) => b.textContent === 'Reject');
  click(rejectBtn);
  await flush();

  const textarea = document.getElementById('reject-reason-Q-0015');
  textarea.value = 'This exceeds the budget';
  const confirmBtn = textarea.closest('li').querySelector('.quote-reject-actions .btn-primary');
  click(confirmBtn);
  await flush();

  const rejectCall = calls.find((c) => c.url === '/api/quotes/Q-0015/reject');
  assert.ok(rejectCall);
  assert.deepEqual(JSON.parse(rejectCall.options.body), { reason: 'This exceeds the budget' });
  assert.equal(rejectCall.options.headers['Content-Type'], 'application/json');

  const updatedRow = rowFor(document, 'Q-0015');
  assert.match(updatedRow.textContent, /Rejected/);
});

test('(g) switching the picker to manager re-renders actions, and approving a shopper\'s submitted quote updates it to Approved', async () => {
  const quote = quoteBody({ id: 'Q-0016', owner: 'shopper-1', status: 'submitted', expired: false });
  const approved = quoteBody({ id: 'Q-0016', owner: 'shopper-1', status: 'approved' });

  const { document, calls } = makeDom((url) => {
    if (url === '/api/quotes') {
      return { status: 200, body: { quotes: [quote] } };
    }
    return { status: 200, body: approved };
  });
  await flush();

  let row = rowFor(document, 'Q-0016');
  assert.ok(!actionButtons(row).some((b) => b.textContent === 'Approve'), 'shopper view must not show Approve');

  setPicker(document, 'manager');
  row = rowFor(document, 'Q-0016');
  const approveBtn = actionButtons(row).find((b) => b.textContent === 'Approve');
  assert.ok(approveBtn, 'manager view must show Approve after the picker switch');

  click(approveBtn);
  await flush();

  const approveCall = calls.find((c) => c.url === '/api/quotes/Q-0016/approve');
  assert.ok(approveCall);
  assert.equal(approveCall.options.headers['X-Role'], 'manager');

  const updatedRow = rowFor(document, 'Q-0016');
  assert.match(updatedRow.textContent, /Approved/);
});

test('(h) action controls are native, keyboard-reachable buttons sharing the Calculate/Clear button classes', async () => {
  const quote = quoteBody({ id: 'Q-0017', owner: 'shopper-1', status: 'submitted', expired: false });
  const { document } = makeDom(listResponder([quote]));
  await flush();

  setPicker(document, 'manager');
  const row = rowFor(document, 'Q-0017');
  const buttons = actionButtons(row);
  assert.ok(buttons.length > 0);

  const calcBtn = document.getElementById('calc-form').querySelector('.btn-primary');
  const clearBtn = document.getElementById('clear');

  buttons.forEach((btn) => {
    assert.equal(btn.tagName, 'BUTTON');
    assert.equal(btn.getAttribute('type'), 'button');
    assert.equal(btn.hasAttribute('tabindex'), false, 'native buttons need no tabindex hack');
    assert.ok(btn.className.indexOf('btn') !== -1);
    const sharesPrimary = btn.className.indexOf('btn-primary') !== -1 && calcBtn.className.indexOf('btn-primary') !== -1;
    const sharesSecondary = btn.className.indexOf('btn-secondary') !== -1 && clearBtn.className.indexOf('btn-secondary') !== -1;
    assert.ok(sharesPrimary || sharesSecondary, 'expected the quote action button to reuse an existing .btn-primary/.btn-secondary style');
  });

  let clicked = false;
  buttons[0].addEventListener('click', () => {
    clicked = true;
  });
  buttons[0].focus();
  assert.equal(document.activeElement, buttons[0]);
  click(buttons[0]);
  assert.equal(clicked, true);
});
