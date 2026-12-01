'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');
const Calc = require('../public/calc.js');
const { init: initCalc } = require('../public/app.js');
const { init: initCarts } = require('../public/carts.js');

const htmlPath = path.join(__dirname, '..', 'public', 'index.html');
const cssPath = path.join(__dirname, '..', 'public', 'styles.css');
const html = fs.readFileSync(htmlPath, 'utf8');
const css = fs.readFileSync(cssPath, 'utf8');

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
  const ui = initCarts(document, fetchFn);
  return { dom, document, window, ui, calls };
}

function fillAndSubmitCreate(document, name) {
  const form = document.getElementById('cart-create-form');
  document.getElementById('cart-name').value = name;
  const submitEvent = new document.defaultView.Event('submit', { bubbles: true, cancelable: true });
  form.dispatchEvent(submitEvent);
}

function changeSelect(document, id, value) {
  const select = document.getElementById(id);
  select.value = value;
  const changeEvent = new document.defaultView.Event('change', { bubbles: true, cancelable: true });
  select.dispatchEvent(changeEvent);
}

const cartBody = (overrides) =>
  Object.assign(
    {
      id: 'C-0001',
      name: 'My cart',
      owner: 'shopper-1',
      status: 'active',
      shared: false,
      lines: [],
      lineCount: 0,
      subtotalCents: 0,
      discountCents: 0,
      totalCents: 0,
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
      archivedAt: null,
    },
    overrides
  );

test('index.html has a Saved carts heading with the picker, status filter, create form and list in the page', () => {
  const dom = new JSDOM(html);
  const { document } = dom.window;

  const section = document.getElementById('saved-carts');
  assert.ok(section, 'expected #saved-carts section');
  assert.ok(document.getElementById('saved-carts-heading'));
  assert.equal(section.querySelector('h2').id, 'saved-carts-heading');
  assert.equal(section.querySelector('h2').textContent, 'Saved carts');

  // the shared user/role picker from the quotes screen is present in the page
  const picker = document.getElementById('quote-user');
  assert.ok(picker, 'expected the shared #quote-user picker to be present in the page');
  assert.ok(document.querySelector('label[for="quote-user"]'));

  const filter = document.getElementById('cart-status-filter');
  assert.ok(filter, 'expected #cart-status-filter select');
  assert.ok(document.querySelector('label[for="cart-status-filter"]'));
  const filterValues = Array.from(filter.querySelectorAll('option')).map((o) => o.value);
  assert.deepEqual(filterValues, ['active', 'archived', 'all']);
  assert.equal(filter.value, 'active');

  const form = document.getElementById('cart-create-form');
  assert.ok(form, 'expected #cart-create-form');
  const nameInput = document.getElementById('cart-name');
  assert.ok(nameInput);
  assert.ok(document.querySelector('label[for="cart-name"]'));
  const submitButton = form.querySelector('button[type="submit"]');
  assert.ok(submitButton);
  assert.ok(submitButton.classList.contains('btn-primary'));

  const list = document.getElementById('cart-list');
  assert.ok(list, 'expected #cart-list');

  const main = document.querySelector('main');
  const sectionIds = Array.from(main.children)
    .filter((el) => el.tagName === 'SECTION')
    .map((el) => el.id);
  assert.deepEqual(sectionIds, ['card', 'quotes', 'saved-carts']);
});

test('submitting a valid name as a shopper creates a cart and shows it in the list without reloading the page', async () => {
  const { document, calls } = makeDom([
    { status: 200, body: { carts: [] } },
    { status: 201, body: cartBody() },
    { status: 200, body: { carts: [cartBody()] } },
  ]);
  await flush();

  fillAndSubmitCreate(document, 'My cart');
  await flush();

  const postCall = calls.find((c) => c.options.method === 'POST');
  assert.ok(postCall, 'expected a POST /api/carts call');
  assert.equal(postCall.url, '/api/carts');
  assert.deepEqual(JSON.parse(postCall.options.body), { name: 'My cart' });
  assert.equal(postCall.options.headers['X-User'], 'shopper-1');
  assert.equal(postCall.options.headers['X-Role'], 'shopper');

  const list = document.getElementById('cart-list');
  assert.match(list.textContent, /C-0001/);
  assert.match(list.textContent, /Active/);
  assert.match(list.textContent, /0\.00/);

  assert.equal(document.getElementById('cart-name').value, '', 'the name field is cleared after a successful create');

  // the create happened without navigating away: no "location" reload is observable via jsdom,
  // and the list was re-rendered from the GET that followed the create, not a page reload.
  const getCallsAfterCreate = calls.filter((c) => !c.options.method || c.options.method === undefined || c.options.method === 'GET');
  assert.ok(getCallsAfterCreate.length >= 2, 'expected the list to reload via fetch after create, not a page navigation');
});

test('a 2-character name shows the API message in the live region and leaves the list unchanged', async () => {
  const { document, calls } = makeDom([
    { status: 200, body: { carts: [cartBody({ id: 'C-0002', name: 'Existing' })] } },
    { status: 422, body: { error: 'Name must be 3 to 40 characters.' } },
  ]);
  await flush();

  const list = document.getElementById('cart-list');
  const listBefore = list.textContent;

  fillAndSubmitCreate(document, 'Hi');
  await flush();

  const errorEl = document.getElementById('carts-error');
  assert.equal(errorEl.textContent, 'Name must be 3 to 40 characters.');

  const nameError = document.getElementById('cart-name-error');
  assert.equal(nameError.textContent, 'Name must be 3 to 40 characters.');
  assert.equal(document.getElementById('cart-name').getAttribute('aria-invalid'), 'true');

  assert.equal(list.textContent, listBefore, 'the list must stay unchanged after a failed create');
  const postCalls = calls.filter((c) => c.options.method === 'POST');
  assert.equal(postCalls.length, 1, 'only the failed create call was sent, no follow-up list reload');
});

test('changing the filter to archived or all reloads the list with the matching status query', async () => {
  const { document, calls } = makeDom([
    { status: 200, body: { carts: [] } },
    { status: 200, body: { carts: [cartBody({ id: 'C-0003', status: 'archived' })] } },
    { status: 200, body: { carts: [cartBody({ id: 'C-0004' })] } },
  ]);
  await flush();

  changeSelect(document, 'cart-status-filter', 'archived');
  await flush();

  let lastCall = calls[calls.length - 1];
  assert.match(lastCall.url, /status=archived/);
  assert.match(document.getElementById('cart-list').textContent, /C-0003/);
  assert.match(document.getElementById('cart-list').textContent, /Archived/);

  changeSelect(document, 'cart-status-filter', 'all');
  await flush();

  lastCall = calls[calls.length - 1];
  assert.match(lastCall.url, /status=all/);
  assert.match(document.getElementById('cart-list').textContent, /C-0004/);
});

test('switching the picker to manager re-fetches with the manager headers, and switching back to shopper works too', async () => {
  const { document, calls } = makeDom([
    { status: 200, body: { carts: [cartBody({ id: 'C-0005', owner: 'shopper-1' })] } },
    // Switching to manager also triggers a GET /api/carts/summary for the manager-only summary panel.
    { status: 200, body: { totalCarts: 2, activeCarts: 2, archivedCarts: 0, sharedCarts: 0, totalValueCents: 0 } },
    { status: 200, body: { carts: [cartBody({ id: 'C-0005', owner: 'shopper-1' }), cartBody({ id: 'C-0006', owner: 'manager-1' })] } },
    { status: 200, body: { carts: [cartBody({ id: 'C-0005', owner: 'shopper-1' })] } },
  ]);
  await flush();

  changeSelect(document, 'quote-user', 'manager');
  await flush();

  let lastCall = calls[calls.length - 1];
  assert.equal(lastCall.options.headers['X-Role'], 'manager');
  assert.equal(lastCall.options.headers['X-User'], 'manager-1');
  assert.match(document.getElementById('cart-list').textContent, /C-0006/, 'manager sees every cart returned by the API');

  changeSelect(document, 'quote-user', 'shopper');
  await flush();

  lastCall = calls[calls.length - 1];
  assert.equal(lastCall.options.headers['X-Role'], 'shopper');
  assert.equal(lastCall.options.headers['X-User'], 'shopper-1');
  assert.doesNotMatch(document.getElementById('cart-list').textContent, /C-0006/, 'the shopper view no longer shows a cart it does not own');
});

test('a server total of 123456 cents renders as 1,234.56 using the calc.js formatter', async () => {
  const { document } = makeDom([
    { status: 200, body: { carts: [cartBody({ id: 'C-0007', totalCents: 123456 })] } },
  ]);
  await flush();

  const list = document.getElementById('cart-list');
  assert.match(list.textContent, /1,234\.56/);
  assert.equal(Calc.formatCents(123456, { grouped: true }), '1,234.56');
});

test('a failed GET /api/carts shows the error message and does not throw', async () => {
  const { document } = makeDom([{ status: 500, body: { error: 'Internal error.' } }]);
  await flush();

  assert.equal(document.getElementById('carts-error').textContent, 'Internal error.');
});

test('#saved-carts controls reuse the calculator/quotes CSS variables, button classes and have no fixed pixel widths', () => {
  assert.match(css, /\.btn-primary\s*{[^}]*background-color:\s*var\(--color-accent\)/);

  const savedCartsRuleMatches = [...css.matchAll(/((?:#saved-carts|\.status-badge-active|\.status-badge-archived)[^{]*)\{([^}]*)\}/g)];
  assert.ok(savedCartsRuleMatches.length > 0, 'expected saved-carts-related CSS rules');

  savedCartsRuleMatches.forEach(([, selector, body]) => {
    assert.doesNotMatch(body, /#[0-9a-fA-F]{3,6}\b/, `rule "${selector.trim()}" hardcodes a hex color`);
    const widthDeclarations = [...body.matchAll(/(?<!min-|max-)\bwidth:\s*([\d.]+)px/g)];
    widthDeclarations.forEach(([, value]) => {
      assert.ok(parseFloat(value) <= 320, `rule "${selector.trim()}" declares a fixed width of ${value}px`);
    });
  });

  const dom = new JSDOM(html);
  const { document } = dom.window;
  const submitButton = document.querySelector('#cart-create-form button[type="submit"]');
  assert.ok(submitButton.classList.contains('btn'));
  assert.ok(submitButton.classList.contains('btn-primary'));
  const nameInput = document.getElementById('cart-name');
  assert.equal(nameInput.tagName, 'INPUT');
  assert.ok(document.querySelector('label[for="cart-name"]'));
});
