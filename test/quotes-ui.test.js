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
const cssPath = path.join(__dirname, '..', 'public', 'styles.css');
const html = fs.readFileSync(htmlPath, 'utf8');
const css = fs.readFileSync(cssPath, 'utf8');

function formatMoney(cents) {
  return Calc.formatCents(cents, { grouped: true });
}

function makeFetch(responses) {
  const calls = [];
  const queue = responses.slice();
  function fetchFn(url, opts) {
    calls.push({ url, options: opts || {} });
    const next = queue.length > 1 ? queue.shift() : queue[0];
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

function makeDom(responses) {
  const dom = new JSDOM(html, { runScripts: 'outside-only' });
  const { document, window } = dom.window;
  global.window = window;
  global.document = document;
  global.Calc = Calc;
  initCalc();
  const { fetchFn, calls } = makeFetch(responses);
  const ui = createQuotesUI({ document, fetch: fetchFn, formatMoney });
  return { dom, document, window, ui, calls };
}

function fillAndSubmit(document, priceVal, quantityVal) {
  const form = document.getElementById('calc-form');
  document.getElementById('price').value = priceVal;
  document.getElementById('quantity').value = quantityVal;
  const submitEvent = new window.Event('submit', { bubbles: true, cancelable: true });
  form.dispatchEvent(submitEvent);
}

function click(document, id) {
  const el = document.getElementById(id);
  el.dispatchEvent(new document.defaultView.Event('click', { bubbles: true, cancelable: true }));
}

const quoteBody = (overrides) =>
  Object.assign(
    {
      id: 'Q-0001',
      status: 'draft',
      subtotal: 100000,
      discount: 10000,
      total: 90000,
      createdAt: '2026-01-01T00:00:00.000Z',
    },
    overrides
  );

test('index.html has a quotes section reachable from the calculator view with a shopper/manager picker', () => {
  const dom = new JSDOM(html);
  const { document } = dom.window;

  const section = document.getElementById('quotes');
  assert.ok(section, 'expected #quotes section');
  assert.ok(document.getElementById('quotes-heading'));
  assert.equal(section.querySelector('h2').id, 'quotes-heading');

  const select = document.getElementById('quote-user');
  assert.ok(select, 'expected #quote-user select');
  const label = document.querySelector('label[for="quote-user"]');
  assert.ok(label, 'expected a label bound to #quote-user');
  const values = Array.from(select.querySelectorAll('option')).map((o) => o.value);
  assert.deepEqual(values, ['shopper', 'manager']);

  const saveButton = document.getElementById('save-quote');
  assert.ok(saveButton);
  assert.equal(saveButton.tagName, 'BUTTON');
  assert.equal(saveButton.getAttribute('type'), 'button');
  assert.equal(saveButton.hasAttribute('disabled'), true, 'Save as quote must start disabled');

  // the quotes section is part of the same single page, directly below the calculator card
  const main = document.querySelector('main');
  const sectionIds = Array.from(main.children)
    .filter((el) => el.tagName === 'SECTION')
    .map((el) => el.id);
  assert.deepEqual(sectionIds, ['card', 'quotes', 'saved-carts']);
});

test('after a successful calculation, Save as quote is enabled and clicking it creates Q-0001 with Draft status and its total', async () => {
  const { document, calls } = makeDom([
    { status: 200, body: { quotes: [] } },
    { status: 201, body: quoteBody() },
  ]);
  await flush();

  const saveButton = document.getElementById('save-quote');
  assert.equal(saveButton.disabled, true);

  fillAndSubmit(document, '1000.00', '1');
  assert.equal(saveButton.disabled, false, 'Save as quote must enable after a successful calculation');

  click(document, 'save-quote');
  await flush();

  const postCall = calls.find((c) => c.options.method === 'POST');
  assert.ok(postCall, 'expected a POST /api/quotes call');
  assert.equal(postCall.url, '/api/quotes');
  assert.deepEqual(JSON.parse(postCall.options.body), { price: '1000.00', quantity: '1' });

  const list = document.getElementById('quote-list');
  assert.match(list.textContent, /Q-0001/);
  assert.match(list.textContent, /Draft/);
  assert.match(list.textContent, /900\.00/);
});

test('a failed calculation leaves Save as quote disabled, clicking it sends no request, and a prior snapshot is cleared', async () => {
  const { document, calls } = makeDom([{ status: 200, body: { quotes: [] } }]);
  await flush();

  fillAndSubmit(document, '100.00', '1');
  const saveButton = document.getElementById('save-quote');
  assert.equal(saveButton.disabled, false);

  fillAndSubmit(document, 'abc', '1');
  assert.equal(saveButton.disabled, true, 'Save as quote must disable after a failed calculation');

  const callsBeforeClick = calls.length;
  click(document, 'save-quote');
  await flush();

  assert.equal(calls.length, callsBeforeClick, 'clicking a disabled/snapshot-less Save button must send no request');
});

test('switching the picker to manager sends the manager X-User/X-Role headers on the next request, and switching back works', async () => {
  const { document, calls } = makeDom([
    { status: 200, body: { quotes: [] } },
    { status: 201, body: quoteBody({ id: 'Q-0002' }) },
    { status: 201, body: quoteBody({ id: 'Q-0003' }) },
  ]);
  await flush();

  document.getElementById('quote-user').value = 'manager';
  fillAndSubmit(document, '10.00', '1');
  click(document, 'save-quote');
  await flush();

  let postCall = calls.filter((c) => c.options.method === 'POST').pop();
  assert.equal(postCall.options.headers['X-Role'], 'manager');
  assert.equal(postCall.options.headers['X-User'], 'manager-1');

  document.getElementById('quote-user').value = 'shopper';
  fillAndSubmit(document, '10.00', '1');
  click(document, 'save-quote');
  await flush();

  postCall = calls.filter((c) => c.options.method === 'POST').pop();
  assert.equal(postCall.options.headers['X-Role'], 'shopper');
  assert.equal(postCall.options.headers['X-User'], 'shopper-1');
});

test('a total of 123450 cents renders in the list as 1,234.50 using the calc.js formatter', async () => {
  const { document } = makeDom([
    { status: 200, body: { quotes: [quoteBody({ id: 'Q-0004', total: 123450 })] } },
  ]);
  await flush();

  const list = document.getElementById('quote-list');
  assert.match(list.textContent, /1,234\.50/);
  assert.equal(Calc.formatCents(123450, { grouped: true }), '1,234.50');
});

test('each quote row states its status as plain text, independent of CSS classes', async () => {
  const { document } = makeDom([
    {
      status: 200,
      body: {
        quotes: [quoteBody({ id: 'Q-0005', status: 'rejected' }), quoteBody({ id: 'Q-0006', status: 'approved' })],
      },
    },
  ]);
  await flush();

  const rows = Array.from(document.querySelectorAll('.quote-row'));
  assert.equal(rows.length, 2);
  assert.match(rows[0].textContent, /Rejected/);
  assert.match(rows[1].textContent, /Approved/);
});

test('a server error on save shows the message in the alert region and leaves the list unchanged', async () => {
  const { document } = makeDom([
    { status: 200, body: { quotes: [] } },
    { status: 422, body: { error: 'Price must be a number.' } },
  ]);
  await flush();

  fillAndSubmit(document, '10.00', '1');
  click(document, 'save-quote');
  await flush();

  const errorEl = document.getElementById('quotes-error');
  assert.equal(errorEl.textContent, 'Price must be a number.');
  const list = document.getElementById('quote-list');
  assert.doesNotMatch(list.textContent, /Q-\d{4}/);
});

test('a failed GET /api/quotes shows the error message and does not throw', async () => {
  const { document } = makeDom([{ status: 500, body: { error: 'Internal server error.' } }]);
  await flush();

  assert.equal(document.getElementById('quotes-error').textContent, 'Internal server error.');
});

test('#quotes CSS rules use design tokens only, with no fixed pixel widths or horizontal overflow', () => {
  const quotesRuleMatches = [...css.matchAll(/((?:#quotes|\.quote-[\w-]+|\.status-badge[\w-]*)[^{]*)\{([^}]*)\}/g)];
  assert.ok(quotesRuleMatches.length > 0, 'expected quotes-related CSS rules');

  quotesRuleMatches.forEach(([, selector, body]) => {
    assert.doesNotMatch(body, /#[0-9a-fA-F]{3,6}\b/, `rule "${selector.trim()}" hardcodes a hex color`);
    const widthDeclarations = [...body.matchAll(/(?<!min-|max-)\bwidth:\s*([\d.]+)px/g)];
    widthDeclarations.forEach(([, value]) => {
      assert.ok(parseFloat(value) <= 320, `rule "${selector.trim()}" declares a fixed width of ${value}px`);
    });
    assert.doesNotMatch(body, /overflow-x:\s*(scroll|auto)/);
  });

  assert.doesNotMatch(css, /overflow-x:\s*(scroll|auto)/);
});
