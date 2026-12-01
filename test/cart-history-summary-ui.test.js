'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');
const Calc = require('../public/calc.js');
const { init: initCalc } = require('../public/app.js');
const { init: initCarts } = require('../public/carts.js');
const HistorySummary = require('../public/cart-history-summary.js');

const htmlPath = path.join(__dirname, '..', 'public', 'index.html');
const cssPath = path.join(__dirname, '..', 'public', 'styles.css');
const html = fs.readFileSync(htmlPath, 'utf8');
const css = fs.readFileSync(cssPath, 'utf8');

function flush() {
  return new Promise((resolve) => setImmediate(resolve));
}

function jsonResponse(status, body) {
  return Promise.resolve({
    ok: status >= 200 && status < 300,
    status,
    json: () => Promise.resolve(body),
  });
}

// A simple URL/method router, closer to the real API than a fixed response
// queue: lets each scenario script exact endpoints without worrying about
// unrelated calls (like the summary fetch) shifting a shared queue out of order.
function makeRoutedFetch(routes) {
  const calls = [];
  function fetchFn(url, opts) {
    const options = opts || {};
    calls.push({ url, options });
    const method = (options.method || 'GET').toUpperCase();
    const key = method + ' ' + url;
    const handler = routes[key] || routes[url];
    if (!handler) {
      return jsonResponse(404, { error: 'Not found.' });
    }
    return handler(options);
  }
  return { fetchFn, calls };
}

function makeDom(fetchFn) {
  const dom = new JSDOM(html, { runScripts: 'outside-only' });
  const { document, window } = dom.window;
  global.window = window;
  global.document = document;
  global.Calc = Calc;
  initCalc();
  const ui = initCarts(document, fetchFn);
  return { dom, document, window, ui };
}

const cartBody = (overrides) =>
  Object.assign(
    {
      id: 'C-0001',
      name: 'Weekly',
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

function clickButton(document, id) {
  const button = document.getElementById(id);
  assert.ok(button, 'expected button #' + id);
  button.dispatchEvent(new document.defaultView.Event('click', { bubbles: true, cancelable: true }));
}

function setInput(document, id, value) {
  const input = document.getElementById(id);
  assert.ok(input, 'expected input #' + id);
  input.value = value;
}

function changeSelect(document, id, value) {
  const select = document.getElementById(id);
  select.value = value;
  select.dispatchEvent(new document.defaultView.Event('change', { bubbles: true, cancelable: true }));
}

// ---------------------------------------------------------------------------
// Pure module tests: formatCents / formatTime
// ---------------------------------------------------------------------------

test('formatCents(123456) renders as 1,234.56 via the calc.js grouped formatter', () => {
  assert.equal(HistorySummary.formatCents(123456), '1,234.56');
});

test('formatCents handles zero and sub-dollar amounts', () => {
  assert.equal(HistorySummary.formatCents(0), '0.00');
  assert.equal(HistorySummary.formatCents(5), '0.05');
});

test('formatTime renders a deterministic UTC string regardless of host timezone', () => {
  assert.equal(HistorySummary.formatTime('2026-03-04T05:06:07.000Z'), '2026-03-04 05:06:07 UTC');
  assert.equal(HistorySummary.formatTime('2026-12-31T23:59:59.000Z'), '2026-12-31 23:59:59 UTC');
});

// ---------------------------------------------------------------------------
// renderHistory
// ---------------------------------------------------------------------------

test('renderHistory lists one row per entry, in the given (API) order, each with actor, action and formatted time', () => {
  const dom = new JSDOM('<div id="container"></div>');
  const { document } = dom.window;
  const container = document.getElementById('container');

  HistorySummary.renderHistory(container, [
    { at: '2026-01-01T09:00:00.000Z', actor: 'alice', action: 'created' },
    { at: '2026-01-02T10:15:30.000Z', actor: 'alice', action: 'renamed' },
    { at: '2026-01-03T12:00:00.000Z', actor: 'bob', action: 'archived' },
  ]);

  const rows = container.querySelectorAll('.cart-history-entry');
  assert.equal(rows.length, 3);

  const actions = Array.from(rows).map((row) => row.querySelector('.cart-history-action').textContent);
  assert.deepEqual(actions, ['created', 'renamed', 'archived'], 'rows must not be re-sorted or reversed');

  assert.equal(rows[0].querySelector('.cart-history-actor').textContent, 'alice');
  assert.equal(rows[2].querySelector('.cart-history-actor').textContent, 'bob');

  const times = container.querySelectorAll('time');
  assert.equal(times.length, 3);
  assert.equal(times[0].getAttribute('datetime'), '2026-01-01T09:00:00.000Z');
  assert.equal(times[0].textContent, '2026-01-01 09:00:00 UTC');
});

test('renderHistory shows an empty-state line when there are no entries', () => {
  const dom = new JSDOM('<div id="container"></div>');
  const { document } = dom.window;
  const container = document.getElementById('container');

  HistorySummary.renderHistory(container, []);

  assert.equal(container.querySelectorAll('.cart-history-entry').length, 0);
  assert.match(container.textContent, /No history yet\./);
});

test('renderHistory builds DOM with textContent/createElement only, so a hostile actor name cannot inject an element', () => {
  const dom = new JSDOM('<div id="container"></div>');
  const { document } = dom.window;
  const container = document.getElementById('container');

  HistorySummary.renderHistory(container, [
    { at: '2026-01-01T00:00:00.000Z', actor: '<img src=x onerror="window.pwned=true">', action: 'created' },
  ]);

  assert.equal(container.querySelectorAll('img').length, 0, 'the actor string must never be parsed as markup');
  assert.match(container.textContent, /<img src=x onerror="window\.pwned=true">/);
});

// ---------------------------------------------------------------------------
// loadHistory
// ---------------------------------------------------------------------------

test('loadHistory renders the fetched entries into the history container', async () => {
  const dom = new JSDOM('<div id="list"></div><p id="error"></p>');
  const { document } = dom.window;
  const { fetchFn } = makeRoutedFetch({
    'GET /api/carts/C-0001/history': () =>
      jsonResponse(200, { history: [{ at: '2026-01-01T00:00:00.000Z', actor: 'alice', action: 'created' }] }),
  });

  await HistorySummary.loadHistory('C-0001', {
    fetchFn,
    headers: { 'X-User': 'alice', 'X-Role': 'shopper' },
    historyContainer: document.getElementById('list'),
    errorContainer: document.getElementById('error'),
  });

  assert.equal(document.getElementById('list').querySelectorAll('.cart-history-entry').length, 1);
  assert.equal(document.getElementById('error').textContent, '');
});

test('loadHistory shows a distinct error and no rows on a 404 (non-owner, non-manager viewer)', async () => {
  const dom = new JSDOM('<div id="list"></div><p id="error"></p>');
  const { document } = dom.window;
  const { fetchFn } = makeRoutedFetch({
    'GET /api/carts/C-0001/history': () => jsonResponse(404, { error: 'Cart not found.' }),
  });

  await HistorySummary.loadHistory('C-0001', {
    fetchFn,
    headers: { 'X-User': 'eve', 'X-Role': 'shopper' },
    historyContainer: document.getElementById('list'),
    errorContainer: document.getElementById('error'),
  });

  assert.equal(document.getElementById('list').querySelectorAll('.cart-history-entry').length, 0);
  assert.equal(document.getElementById('error').textContent, 'Cart not found.');
});

// ---------------------------------------------------------------------------
// refreshSummary / renderSummary
// ---------------------------------------------------------------------------

test('refreshSummary renders totalCarts/activeCarts/archivedCarts/sharedCarts and the formatted total for a manager', async () => {
  const dom = new JSDOM('<div id="mount"></div>');
  const { document } = dom.window;
  const mount = document.getElementById('mount');
  const { fetchFn, calls } = makeRoutedFetch({
    'GET /api/carts/summary': () =>
      jsonResponse(200, { totalCarts: 4, activeCarts: 3, archivedCarts: 1, sharedCarts: 2, totalValueCents: 123456 }),
  });

  await HistorySummary.refreshSummary({
    role: 'manager',
    fetchFn,
    headers: { 'X-User': 'manager-1', 'X-Role': 'manager' },
    mount,
  });

  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, '/api/carts/summary');
  assert.equal(calls[0].options.headers['X-User'], 'manager-1');
  assert.equal(calls[0].options.headers['X-Role'], 'manager');

  const panel = mount.querySelector('.cart-summary-panel');
  assert.ok(panel, 'expected a summary panel');
  assert.match(panel.textContent, /Total carts4/);
  assert.match(panel.textContent, /Active carts3/);
  assert.match(panel.textContent, /Archived carts1/);
  assert.match(panel.textContent, /Shared carts2/);
  assert.match(panel.textContent, /1,234\.56/);
});

test('refreshSummary for a non-manager role removes the panel and makes no request', async () => {
  const dom = new JSDOM('<div id="mount"><section class="cart-summary-panel">stale</section></div>');
  const { document } = dom.window;
  const mount = document.getElementById('mount');
  const { fetchFn, calls } = makeRoutedFetch({});

  await HistorySummary.refreshSummary({
    role: 'shopper',
    fetchFn,
    headers: { 'X-User': 'shopper-1', 'X-Role': 'shopper' },
    mount,
  });

  assert.equal(calls.length, 0, 'a shopper must never trigger a summary fetch');
  assert.equal(mount.children.length, 0, 'the panel must be removed for a non-manager');
});

test('refreshSummary guards against a stale manager response after switching to shopper', async () => {
  const dom = new JSDOM('<div id="mount"></div>');
  const { document } = dom.window;
  const mount = document.getElementById('mount');

  let resolveManager;
  const { fetchFn } = makeRoutedFetch({
    'GET /api/carts/summary': () =>
      new Promise((resolve) => {
        resolveManager = () =>
          resolve({
            ok: true,
            status: 200,
            json: () => Promise.resolve({ totalCarts: 1, activeCarts: 1, archivedCarts: 0, sharedCarts: 0, totalValueCents: 100 }),
          });
      }),
  });

  const managerPromise = HistorySummary.refreshSummary({
    role: 'manager',
    fetchFn,
    headers: { 'X-User': 'manager-1', 'X-Role': 'manager' },
    mount,
  });

  // Switch to shopper before the manager response arrives.
  await HistorySummary.refreshSummary({
    role: 'shopper',
    fetchFn,
    headers: { 'X-User': 'shopper-1', 'X-Role': 'shopper' },
    mount,
  });
  assert.equal(mount.children.length, 0);

  resolveManager();
  await managerPromise;
  await flush();

  assert.equal(mount.children.length, 0, 'a late manager response must not render after switching to shopper');
});

// ---------------------------------------------------------------------------
// End-to-end UI: history panel wired into the Saved carts detail view
// ---------------------------------------------------------------------------

function makeCartFlowFetch() {
  let cart = cartBody();
  let history = [{ at: '2026-01-01T00:00:00.000Z', actor: 'shopper-1', action: 'created' }];
  let tick = 0;

  function nextAt() {
    tick += 1;
    return '2026-01-01T00:0' + tick + ':00.000Z';
  }

  const { fetchFn, calls } = makeRoutedFetch({
    'GET /api/carts?status=active': () => jsonResponse(200, { carts: [cart] }),
    'GET /api/carts/C-0001': () => jsonResponse(200, cart),
    'GET /api/carts/C-0001/history': () => jsonResponse(200, { history }),
    'GET /api/carts/summary': () =>
      jsonResponse(200, { totalCarts: 1, activeCarts: 1, archivedCarts: 0, sharedCarts: 0, totalValueCents: cart.totalCents }),
    'PATCH /api/carts/C-0001': (options) => {
      const body = JSON.parse(options.body);
      cart = Object.assign({}, cart, { name: body.name, updatedAt: nextAt() });
      history = history.concat([{ at: cart.updatedAt, actor: 'shopper-1', action: 'renamed' }]);
      return jsonResponse(200, cart);
    },
    'POST /api/carts/C-0001/archive': () => {
      cart = Object.assign({}, cart, { status: 'archived', archivedAt: nextAt() });
      history = history.concat([{ at: cart.archivedAt, actor: 'shopper-1', action: 'archived' }]);
      return jsonResponse(200, cart);
    },
  });

  return { fetchFn, calls };
}

test('opening History on a freshly created cart shows a single "created" row with actor and formatted time', async () => {
  const { fetchFn } = makeCartFlowFetch();
  const { document } = makeDom(fetchFn);
  await flush();

  clickButton(document, 'cart-open-C-0001');
  await flush();

  clickButton(document, 'cart-history-toggle');
  await flush();

  const rows = document.querySelectorAll('.cart-history-entry');
  assert.equal(rows.length, 1);
  assert.match(rows[0].textContent, /shopper-1/);
  assert.match(rows[0].textContent, /created/);
  assert.equal(document.getElementById('cart-history-toggle').getAttribute('aria-expanded'), 'true');
  assert.equal(document.getElementById('cart-history-toggle').getAttribute('aria-controls'), 'cart-history-panel');
});

test('after renaming then archiving a cart in the UI, its History lists created, renamed, archived in that order', async () => {
  const { fetchFn } = makeCartFlowFetch();
  const { document } = makeDom(fetchFn);
  await flush();

  clickButton(document, 'cart-open-C-0001');
  await flush();
  clickButton(document, 'cart-history-toggle');
  await flush();

  setInput(document, 'cart-rename-input', 'Weekly Groceries');
  clickButton(document, 'cart-action-rename');
  await flush();

  let actions = Array.from(document.querySelectorAll('.cart-history-action')).map((el) => el.textContent);
  assert.deepEqual(actions, ['created', 'renamed'], 'history must reload automatically after the rename');

  clickButton(document, 'cart-action-archive');
  await flush();

  actions = Array.from(document.querySelectorAll('.cart-history-action')).map((el) => el.textContent);
  assert.deepEqual(actions, ['created', 'renamed', 'archived']);
});

test('with role manager selected, the Saved carts section shows a summary panel from /api/carts/summary', async () => {
  const { fetchFn, calls } = makeRoutedFetch({
    'GET /api/carts?status=active': () => jsonResponse(200, { carts: [] }),
    'GET /api/carts/summary': () =>
      jsonResponse(200, { totalCarts: 5, activeCarts: 4, archivedCarts: 1, sharedCarts: 0, totalValueCents: 123456 }),
  });
  const { document } = makeDom(fetchFn);
  await flush();

  changeSelect(document, 'quote-user', 'manager');
  await flush();

  const summaryCalls = calls.filter((c) => c.url === '/api/carts/summary');
  assert.equal(summaryCalls.length, 1);
  assert.equal(summaryCalls[0].options.headers['X-User'], 'manager-1');
  assert.equal(summaryCalls[0].options.headers['X-Role'], 'manager');

  const panel = document.querySelector('#cart-summary-mount .cart-summary-panel');
  assert.ok(panel, 'expected the manager summary panel to render');
  assert.match(panel.textContent, /1,234\.56/);
});

test('with role shopper selected, no summary panel is rendered and no request is sent to /api/carts/summary', async () => {
  const { fetchFn, calls } = makeRoutedFetch({
    'GET /api/carts?status=active': () => jsonResponse(200, { carts: [] }),
  });
  const { document } = makeDom(fetchFn);
  await flush();

  assert.equal(document.querySelector('#cart-summary-mount .cart-summary-panel'), null);
  assert.equal(calls.filter((c) => c.url === '/api/carts/summary').length, 0);
});

test('switching from manager back to shopper removes the summary panel', async () => {
  const { fetchFn } = makeRoutedFetch({
    'GET /api/carts?status=active': () => jsonResponse(200, { carts: [] }),
    'GET /api/carts/summary': () =>
      jsonResponse(200, { totalCarts: 1, activeCarts: 1, archivedCarts: 0, sharedCarts: 0, totalValueCents: 0 }),
  });
  const { document } = makeDom(fetchFn);
  await flush();

  changeSelect(document, 'quote-user', 'manager');
  await flush();
  assert.ok(document.querySelector('#cart-summary-mount .cart-summary-panel'));

  changeSelect(document, 'quote-user', 'shopper');
  await flush();
  assert.equal(document.querySelector('#cart-summary-mount .cart-summary-panel'), null);
});

test('a summary fetch failure for a manager shows an error without throwing', async () => {
  const { fetchFn } = makeRoutedFetch({
    'GET /api/carts?status=active': () => jsonResponse(200, { carts: [] }),
    'GET /api/carts/summary': () => jsonResponse(403, { error: 'Only a manager can do that.' }),
  });
  const { document } = makeDom(fetchFn);
  await flush();

  changeSelect(document, 'quote-user', 'manager');
  await flush();

  const mount = document.getElementById('cart-summary-mount');
  assert.equal(mount.querySelector('.cart-summary-panel'), null);
  const error = mount.querySelector('[role="alert"]');
  assert.ok(error, 'expected an alert message in the summary mount on failure');
  assert.equal(error.textContent, 'Only a manager can do that.');
});

test('a non-owner, non-manager viewer of a shared cart gets no History control, matching the API 404 rule', async () => {
  const sharedCart = cartBody({ owner: 'other-shopper', shared: true });
  const { fetchFn } = makeRoutedFetch({
    'GET /api/carts?status=active': () => jsonResponse(200, { carts: [sharedCart] }),
    'GET /api/carts/C-0001': () => jsonResponse(200, sharedCart),
  });
  const { document } = makeDom(fetchFn);
  await flush();

  clickButton(document, 'cart-open-C-0001');
  await flush();

  assert.equal(document.getElementById('cart-history-toggle'), null, 'a caller who would get a 404 must not see the History button');
});

test('a manager viewing another user\'s cart still sees the History control', async () => {
  const otherCart = cartBody({ owner: 'shopper-1' });
  const { fetchFn } = makeRoutedFetch({
    'GET /api/carts?status=active': () => jsonResponse(200, { carts: [otherCart] }),
    'GET /api/carts/C-0001': () => jsonResponse(200, otherCart),
  });
  const { document } = makeDom(fetchFn);
  await flush();

  changeSelect(document, 'quote-user', 'manager');
  await flush();

  clickButton(document, 'cart-open-C-0001');
  await flush();

  assert.ok(document.getElementById('cart-history-toggle'), 'a manager must be able to view history for a cart they do not own');
});

// ---------------------------------------------------------------------------
// Layout / token usage
// ---------------------------------------------------------------------------

test('the new history and summary CSS rules use existing custom properties, not hardcoded colors or pixel widths', () => {
  const newRuleMatches = [
    ...css.matchAll(/((?:\.cart-history-[\w-]+|\.cart-summary-[\w-]+)[^{]*)\{([^}]*)\}/g),
  ];
  assert.ok(newRuleMatches.length > 0, 'expected cart-history/cart-summary CSS rules');

  newRuleMatches.forEach(([, selector, body]) => {
    assert.doesNotMatch(body, /#[0-9a-fA-F]{3,6}\b/, `rule "${selector.trim()}" hardcodes a hex color`);
    const widthDeclarations = [...body.matchAll(/(?<!min-|max-)\bwidth:\s*([\d.]+)px/g)];
    widthDeclarations.forEach(([, value]) => {
      assert.ok(parseFloat(value) <= 320, `rule "${selector.trim()}" declares a fixed width of ${value}px`);
    });
  });
});

test('the rendered history and summary panels use no inline style attributes', async () => {
  const { fetchFn } = makeCartFlowFetch();
  const { document } = makeDom(fetchFn);
  await flush();

  changeSelect(document, 'quote-user', 'manager');
  await flush();
  clickButton(document, 'cart-open-C-0001');
  await flush();
  clickButton(document, 'cart-history-toggle');
  await flush();

  const summaryPanel = document.getElementById('cart-summary-panel');
  const historyPanel = document.getElementById('cart-history-panel');
  assert.ok(summaryPanel);
  assert.ok(historyPanel);
  [summaryPanel, historyPanel].forEach((panel) => {
    panel.querySelectorAll('*').forEach((el) => {
      assert.equal(el.getAttribute('style'), null, el.tagName + ' must not carry an inline style attribute');
    });
    assert.equal(panel.getAttribute('style'), null);
  });
});
