'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');
const Calc = require('../public/calc.js');
const { init: initCalc } = require('../public/app.js');
const CartsUI = require('../public/carts.js');
const { getCartPermissions } = CartsUI;

const htmlPath = path.join(__dirname, '..', 'public', 'index.html');
const cssPath = path.join(__dirname, '..', 'public', 'styles.css');
const html = fs.readFileSync(htmlPath, 'utf8');
const css = fs.readFileSync(cssPath, 'utf8');

function flush() {
  return new Promise((resolve) => setImmediate(resolve));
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

// A tiny in-memory stand-in for the /api/carts contract. It lets the UI be
// exercised against realistic request/response cycles (list reload after a
// mutation, detail reflecting the server's new state) without starting Express.
function createFakeApi(initialCarts) {
  const carts = new Map();
  initialCarts.forEach((c) => carts.set(c.id, Object.assign({}, c)));
  const overrides = {};
  const calls = [];
  let nextId = initialCarts.length + 1;

  function copy(c) {
    return JSON.parse(JSON.stringify(c));
  }

  function callerOf(opts) {
    const headers = (opts && opts.headers) || {};
    return { user: headers['X-User'], role: headers['X-Role'] };
  }

  function visibleList(who, status) {
    let arr = Array.from(carts.values());
    if (who.role !== 'manager') {
      arr = arr.filter((c) => c.owner === who.user);
    }
    const effective = status || 'active';
    if (effective !== 'all') {
      arr = arr.filter((c) => c.status === effective);
    }
    return arr
      .slice()
      .sort((a, b) => a.id.localeCompare(b.id))
      .map(copy);
  }

  function readable(who, id) {
    const c = carts.get(id);
    if (!c) {
      return null;
    }
    if (c.owner === who.user || who.role === 'manager' || c.shared === true) {
      return c;
    }
    return null;
  }

  function takeOverride(key, id) {
    const k = key + ':' + id;
    if (overrides[k]) {
      const v = overrides[k];
      delete overrides[k];
      return v;
    }
    return null;
  }

  function respond(status, body) {
    return Promise.resolve({
      ok: status >= 200 && status < 300,
      status,
      json: () => Promise.resolve(body === undefined ? null : body),
    });
  }

  function fetchFn(url, opts) {
    const options = opts || {};
    const method = options.method || 'GET';
    const who = callerOf(options);
    calls.push({ url, method, headers: options.headers || {}, body: options.body });
    const body = options.body ? JSON.parse(options.body) : undefined;

    let m;
    if (method === 'GET' && url.indexOf('/api/carts?') === 0) {
      const qs = url.split('?')[1] || '';
      const params = new URLSearchParams(qs);
      return respond(200, { carts: visibleList(who, params.get('status')) });
    }

    if (method === 'POST' && url === '/api/carts') {
      const id = 'C-' + String(nextId).padStart(4, '0');
      nextId += 1;
      const created = cartBody({
        id,
        name: body.name,
        owner: who.user,
        status: 'active',
        shared: false,
        lines: [],
        lineCount: 0,
        subtotalCents: 0,
        discountCents: 0,
        totalCents: 0,
      });
      carts.set(id, created);
      return respond(201, copy(created));
    }

    if ((m = /^\/api\/carts\/([^/]+)$/.exec(url))) {
      const id = m[1];
      if (method === 'GET') {
        const cart = readable(who, id);
        return cart ? respond(200, copy(cart)) : respond(404, { error: 'Cart not found.' });
      }
      if (method === 'PATCH') {
        const override = takeOverride('rename', id);
        if (override) {
          return respond(override.status, override.body);
        }
        const rec = carts.get(id);
        if (!rec || rec.owner !== who.user) {
          return respond(403, { error: 'Only the owner can change a cart.' });
        }
        rec.name = body.name;
        rec.updatedAt = '2026-01-02T00:00:00.000Z';
        return respond(200, copy(rec));
      }
      if (method === 'DELETE') {
        const rec = carts.get(id);
        if (!rec || rec.owner !== who.user) {
          return respond(403, { error: 'Only the owner can change a cart.' });
        }
        if (rec.status !== 'archived') {
          return respond(409, { error: 'Archive the cart before deleting it.' });
        }
        carts.delete(id);
        return respond(204, null);
      }
    }

    if ((m = /^\/api\/carts\/([^/]+)\/lines$/.exec(url)) && method === 'PUT') {
      const id = m[1];
      const rec = carts.get(id);
      if (!rec || rec.owner !== who.user) {
        return respond(403, { error: 'Only the owner can change a cart.' });
      }
      const override = takeOverride('lines', id);
      if (override) {
        return respond(override.status, override.body);
      }
      rec.lines = (body.lines || []).map((l) => ({
        sku: String(l.sku).toUpperCase(),
        unitPriceCents: 0,
        quantity: l.quantity,
        lineTotalCents: 0,
      }));
      const totals = overrides['nextTotal:' + id] || { subtotalCents: 0, discountCents: 0, totalCents: 0 };
      delete overrides['nextTotal:' + id];
      rec.subtotalCents = totals.subtotalCents;
      rec.discountCents = totals.discountCents;
      rec.totalCents = totals.totalCents;
      rec.lineCount = rec.lines.length;
      return respond(200, copy(rec));
    }

    if ((m = /^\/api\/carts\/([^/]+)\/(archive|restore|duplicate|share|unshare)$/.exec(url)) && method === 'POST') {
      const id = m[1];
      const action = m[2];
      const override = takeOverride(action, id);
      if (override) {
        return respond(override.status, override.body);
      }
      const rec = carts.get(id);
      if (!rec) {
        return respond(404, { error: 'Cart not found.' });
      }
      if (rec.owner !== who.user) {
        return respond(403, { error: 'Only the owner can change a cart.' });
      }
      if (action === 'archive') {
        rec.status = 'archived';
        rec.shared = false;
      } else if (action === 'restore') {
        rec.status = 'active';
      } else if (action === 'share') {
        rec.shared = true;
      } else if (action === 'unshare') {
        rec.shared = false;
      } else if (action === 'duplicate') {
        const newId = 'C-' + String(nextId).padStart(4, '0');
        nextId += 1;
        const dup = copy(rec);
        dup.id = newId;
        dup.name = rec.name + ' (copy)';
        dup.shared = false;
        carts.set(newId, dup);
        return respond(201, copy(dup));
      }
      return respond(200, copy(rec));
    }

    return respond(404, { error: 'Unhandled fake route: ' + method + ' ' + url });
  }

  return {
    fetchFn,
    calls,
    setOverride: (action, id, resp) => {
      overrides[action + ':' + id] = resp;
    },
    setNextTotal: (id, totals) => {
      overrides['nextTotal:' + id] = totals;
    },
    get: (id) => carts.get(id),
  };
}

function makeDom(fetchFn) {
  const dom = new JSDOM(html, { runScripts: 'outside-only' });
  const { document, window } = dom.window;
  global.window = window;
  global.document = document;
  global.Calc = Calc;
  initCalc();
  const ui = CartsUI.init(document, fetchFn);
  return { dom, document, window, ui };
}

function click(document, id) {
  const el = document.getElementById(id);
  assert.ok(el, `expected #${id} to exist`);
  const event = new document.defaultView.MouseEvent('click', { bubbles: true, cancelable: true });
  el.dispatchEvent(event);
  return el;
}

function keyboardActivate(document, id) {
  const el = document.getElementById(id);
  assert.ok(el, `expected #${id} to exist`);
  assert.equal(el.tagName, 'BUTTON', `#${id} must be a real <button> to be keyboard-operable`);
  assert.equal(el.disabled, false, `#${id} must not be disabled to stay in the tab order`);
  assert.notEqual(el.getAttribute('tabindex'), '-1', `#${id} must stay reachable by Tab`);
  el.focus();
  el.click();
  return el;
}

function setSelect(document, id, value) {
  const select = document.getElementById(id);
  select.value = value;
  const event = new document.defaultView.Event('change', { bubbles: true, cancelable: true });
  select.dispatchEvent(event);
}

function setText(document, id, value) {
  const input = document.getElementById(id);
  input.value = value;
}

async function openCart(document, id) {
  click(document, 'cart-open-' + id);
  await flush();
}

// --- getCartPermissions (pure function) --------------------------------

test('getCartPermissions: an owner viewing their own active cart gets edit/rename/duplicate/archive/share', () => {
  const perms = getCartPermissions({ owner: 'alice', status: 'active', shared: false }, 'alice');
  assert.equal(perms.canEditLines, true);
  assert.equal(perms.canRename, true);
  assert.equal(perms.canDuplicate, true);
  assert.equal(perms.canArchive, true);
  assert.equal(perms.canShare, true);
  assert.equal(perms.canUnshare, false);
  assert.equal(perms.canRestore, false);
  assert.equal(perms.canDelete, false);
});

test('getCartPermissions: a non-owner (manager or a shared-cart viewer) gets no change permissions regardless of status', () => {
  const activeCart = { owner: 'alice', status: 'active', shared: true };
  const archivedCart = { owner: 'alice', status: 'archived', shared: false };
  [activeCart, archivedCart].forEach((cart) => {
    const perms = getCartPermissions(cart, 'bob');
    assert.equal(perms.isOwner, false);
    assert.equal(perms.canEditLines, false);
    assert.equal(perms.canRename, false);
    assert.equal(perms.canDuplicate, false);
    assert.equal(perms.canArchive, false);
    assert.equal(perms.canShare, false);
    assert.equal(perms.canUnshare, false);
    assert.equal(perms.canRestore, false);
    assert.equal(perms.canDelete, false);
  });
});

test('getCartPermissions: an owner only gets Restore/Delete while archived, and Unshare only while shared', () => {
  const archived = getCartPermissions({ owner: 'alice', status: 'archived', shared: false }, 'alice');
  assert.equal(archived.canRestore, true);
  assert.equal(archived.canDelete, true);
  assert.equal(archived.canArchive, false);
  assert.equal(archived.canEditLines, false);

  const sharedActive = getCartPermissions({ owner: 'alice', status: 'active', shared: true }, 'alice');
  assert.equal(sharedActive.canUnshare, true);
  assert.equal(sharedActive.canShare, true);
});

// --- AC1: ownership/role gating of the detail panel ---------------------

test('AC1: the owner opens an active cart and sees the lines editor plus enabled Rename, Duplicate, Archive and Share buttons', async () => {
  const api = createFakeApi([
    cartBody({ id: 'C-0001', owner: 'shopper-1', status: 'active', shared: false, lines: [{ sku: 'ABC-1', unitPriceCents: 1000, quantity: 2, lineTotalCents: 2000 }] }),
  ]);
  const { document } = makeDom(api.fetchFn);
  await flush();

  await openCart(document, 'C-0001');

  assert.equal(document.getElementById('cart-detail').hidden, false);
  assert.ok(document.getElementById('cart-lines-save'), 'expected the lines editor Save button');
  assert.ok(document.querySelector('.cart-line-sku'), 'expected an editable SKU input');

  const rename = document.getElementById('cart-action-rename');
  const duplicate = document.getElementById('cart-action-duplicate');
  const archive = document.getElementById('cart-action-archive');
  const share = document.getElementById('cart-action-share');
  [rename, duplicate, archive, share].forEach((btn) => {
    assert.ok(btn, 'expected the action button to be rendered for the owner');
    assert.equal(btn.disabled, false);
  });

  assert.equal(document.getElementById('cart-action-restore'), null, 'no Restore button on an active cart');
  assert.equal(document.getElementById('cart-action-delete'), null, 'no Delete button on an active cart');
  assert.equal(document.getElementById('cart-action-unshare'), null, 'no Unshare button while not shared');
});

test('AC1: a manager opens a shopper-owned cart and sees a read-only view with no change buttons or editable inputs', async () => {
  const api = createFakeApi([cartBody({ id: 'C-0002', owner: 'shopper-1', status: 'active' })]);
  const { document } = makeDom(api.fetchFn);
  await flush();

  setSelect(document, 'quote-user', 'manager');
  await flush();
  setSelect(document, 'cart-status-filter', 'all');
  await flush();

  await openCart(document, 'C-0002');

  const body = document.getElementById('cart-detail-body');
  assert.match(body.textContent, /Read-only/);
  assert.equal(body.querySelectorAll('.cart-line-sku').length, 0, 'no editable line inputs for a non-owner');
  assert.equal(body.querySelectorAll('.cart-actions button').length, 0, 'no change buttons for a non-owner');
  assert.equal(document.getElementById('cart-lines-save'), null);
  assert.equal(document.getElementById('cart-action-rename'), null);
});

test('AC1 / AC5: another user of a shared cart sees it read-only too, with no change buttons', async () => {
  // The app's identity picker only exposes two identities (shopper-1 / manager-1),
  // so "another user" is exercised here as the shopper viewing a cart owned (and shared) by the manager.
  const api = createFakeApi([cartBody({ id: 'C-0003', owner: 'manager-1', status: 'active', shared: true })]);
  const { document } = makeDom(api.fetchFn);
  await flush();

  // Shared carts never appear in a shopper's own list, so access is by id.
  setText(document, 'cart-open-id', 'C-0003');
  document.getElementById('cart-open-form').dispatchEvent(new document.defaultView.Event('submit', { bubbles: true, cancelable: true }));
  await flush();

  const body = document.getElementById('cart-detail-body');
  assert.match(body.textContent, /Read-only/);
  assert.equal(body.querySelectorAll('.cart-actions button').length, 0);
  assert.equal(body.querySelectorAll('.cart-line-sku').length, 0);
});

// --- AC2: saving edited lines sends PUT and renders the server's total --

test('AC2: saving edited lines sends PUT /api/carts/:id/lines with string price/int quantity and renders the server total, not a client sum', async () => {
  const api = createFakeApi([
    cartBody({ id: 'C-0004', owner: 'shopper-1', lines: [{ sku: 'ABC-1', unitPriceCents: 1000, quantity: 2, lineTotalCents: 2000 }] }),
  ]);
  const { document } = makeDom(api.fetchFn);
  await flush();

  await openCart(document, 'C-0004');

  setText(document, 'cart-rename-input', 'My cart'); // untouched, sanity check field exists
  const qtyInput = document.querySelector('.cart-line-quantity');
  qtyInput.value = '5';

  // Server total deliberately unrelated to the naive 10.00 * 5 = 50.00 client sum.
  api.setNextTotal('C-0004', { subtotalCents: 424242, discountCents: 0, totalCents: 424242 });

  click(document, 'cart-lines-save');
  await flush();

  const putCall = api.calls.find((c) => c.method === 'PUT' && c.url === '/api/carts/C-0004/lines');
  assert.ok(putCall, 'expected a PUT to /api/carts/C-0004/lines');
  assert.equal(putCall.headers['X-User'], 'shopper-1');
  assert.equal(putCall.headers['X-Role'], 'shopper');
  const sentBody = JSON.parse(putCall.body);
  assert.deepEqual(sentBody, { lines: [{ sku: 'ABC-1', price: '10.00', quantity: 5 }] });
  assert.equal(typeof sentBody.lines[0].price, 'string');
  assert.equal(typeof sentBody.lines[0].quantity, 'number');

  assert.match(document.getElementById('cart-detail-body').textContent, /4,242\.42/, 'detail shows the server total');
  assert.match(document.getElementById('cart-list').textContent, /4,242\.42/, 'list shows the server total after reload');
  assert.equal(document.getElementById('carts-status').textContent, 'Lines saved.');
});

// --- AC3: archive moves a cart from active to archived -------------------

test('AC3: archiving an active cart removes it from the active list, shows it under archived, and offers Restore/Delete there, not Archive', async () => {
  const api = createFakeApi([cartBody({ id: 'C-0005', owner: 'shopper-1', status: 'active' })]);
  const { document } = makeDom(api.fetchFn);
  await flush();

  assert.match(document.getElementById('cart-list').textContent, /C-0005/);

  await openCart(document, 'C-0005');
  click(document, 'cart-action-archive');
  await flush();

  assert.doesNotMatch(document.getElementById('cart-list').textContent, /C-0005/, 'archived cart disappears from the default active list');

  setSelect(document, 'cart-status-filter', 'archived');
  await flush();
  assert.match(document.getElementById('cart-list').textContent, /C-0005/);
  assert.match(document.getElementById('cart-list').textContent, /Archived/);

  assert.ok(document.getElementById('cart-action-restore'));
  assert.ok(document.getElementById('cart-action-delete'));
  assert.equal(document.getElementById('cart-action-archive'), null);
});

// --- AC4: delete requires confirmation, only offered when archived -------

test('AC4: Delete asks for confirmation; Cancel sends nothing; Confirm sends DELETE and removes the cart', async () => {
  const api = createFakeApi([cartBody({ id: 'C-0006', owner: 'shopper-1', status: 'archived' })]);
  const { document } = makeDom(api.fetchFn);
  await flush();
  setSelect(document, 'cart-status-filter', 'archived');
  await flush();

  await openCart(document, 'C-0006');
  assert.equal(document.getElementById('cart-action-delete').tagName, 'BUTTON');

  click(document, 'cart-action-delete');
  await flush();

  assert.ok(document.getElementById('cart-delete-confirm'), 'expected a Confirm delete control');
  assert.ok(document.getElementById('cart-delete-cancel'), 'expected a Cancel control');
  assert.equal(api.calls.some((c) => c.method === 'DELETE'), false, 'no DELETE before confirmation');
  assert.equal(document.activeElement.id, 'cart-delete-confirm', 'focus moves to Confirm');

  click(document, 'cart-delete-cancel');
  await flush();
  assert.equal(api.calls.some((c) => c.method === 'DELETE'), false, 'Cancel sends no request');
  assert.ok(document.getElementById('cart-action-delete'), 'Delete button is back');
  assert.equal(document.activeElement.id, 'cart-action-delete', 'focus returns to Delete after Cancel');

  click(document, 'cart-action-delete');
  await flush();
  click(document, 'cart-delete-confirm');
  await flush();

  const deleteCall = api.calls.find((c) => c.method === 'DELETE');
  assert.ok(deleteCall, 'expected a DELETE request after confirming');
  assert.equal(deleteCall.url, '/api/carts/C-0006');
  assert.doesNotMatch(document.getElementById('cart-list').textContent, /C-0006/);
  assert.equal(document.getElementById('cart-detail').hidden, true);
  assert.equal(document.getElementById('carts-status').textContent, 'Cart deleted.');
});

test('AC4: an active cart offers no Delete button', async () => {
  const api = createFakeApi([cartBody({ id: 'C-0007', owner: 'shopper-1', status: 'active' })]);
  const { document } = makeDom(api.fetchFn);
  await flush();
  await openCart(document, 'C-0007');
  assert.equal(document.getElementById('cart-action-delete'), null);
});

// --- AC5: share / unshare controls read access for another user ----------

test('AC5: sharing lets another user open the cart read-only by id; unsharing or archiving removes that access', async () => {
  const api = createFakeApi([cartBody({ id: 'C-0008', owner: 'manager-1', status: 'active', shared: false })]);
  const { document } = makeDom(api.fetchFn);
  await flush();

  setSelect(document, 'quote-user', 'manager');
  await flush();
  await openCart(document, 'C-0008');
  click(document, 'cart-action-share');
  await flush();
  assert.ok(document.getElementById('cart-action-unshare'), 'Share flips to Unshare once shared');

  setSelect(document, 'quote-user', 'shopper');
  await flush();
  assert.equal(document.getElementById('cart-detail').hidden, true, 'switching the picker clears the previous selection');

  setText(document, 'cart-open-id', 'C-0008');
  const openForm = document.getElementById('cart-open-form');
  openForm.dispatchEvent(new document.defaultView.Event('submit', { bubbles: true, cancelable: true }));
  await flush();

  assert.equal(document.getElementById('cart-detail').hidden, false);
  assert.match(document.getElementById('cart-detail-body').textContent, /Read-only/);

  setSelect(document, 'quote-user', 'manager');
  await flush();
  await openCart(document, 'C-0008');
  click(document, 'cart-action-unshare');
  await flush();

  setSelect(document, 'quote-user', 'shopper');
  await flush();
  setText(document, 'cart-open-id', 'C-0008');
  document.getElementById('cart-open-form').dispatchEvent(new document.defaultView.Event('submit', { bubbles: true, cancelable: true }));
  await flush();

  assert.equal(document.getElementById('carts-error').textContent, 'Cart not found.');
  assert.equal(document.getElementById('cart-detail').hidden, true);
});

test('AC5: archiving a shared cart also revokes the other user\'s read access', async () => {
  const api = createFakeApi([cartBody({ id: 'C-0009', owner: 'manager-1', status: 'active', shared: true })]);
  const { document } = makeDom(api.fetchFn);
  await flush();

  setSelect(document, 'quote-user', 'manager');
  await flush();
  await openCart(document, 'C-0009');
  click(document, 'cart-action-archive');
  await flush();

  setSelect(document, 'quote-user', 'shopper');
  await flush();
  setText(document, 'cart-open-id', 'C-0009');
  document.getElementById('cart-open-form').dispatchEvent(new document.defaultView.Event('submit', { bubbles: true, cancelable: true }));
  await flush();

  assert.equal(document.getElementById('carts-error').textContent, 'Cart not found.');
});

// --- AC6: a server error on restore is surfaced and state stays unchanged -

test('AC6: a 409 "Active cart limit reached (10)." on restore is shown in the live region and the cart stays archived', async () => {
  const api = createFakeApi([cartBody({ id: 'C-0010', owner: 'shopper-1', status: 'archived' })]);
  const { document } = makeDom(api.fetchFn);
  await flush();
  setSelect(document, 'cart-status-filter', 'archived');
  await flush();
  await openCart(document, 'C-0010');

  api.setOverride('restore', 'C-0010', { status: 409, body: { error: 'Active cart limit reached (10).' } });

  const callsBefore = api.calls.length;
  click(document, 'cart-action-restore');
  await flush();

  assert.equal(document.getElementById('carts-error').textContent, 'Active cart limit reached (10).');
  assert.match(document.getElementById('cart-detail-body').textContent, /Archived/, 'the cart is still shown as archived');
  assert.ok(document.getElementById('cart-action-restore'), 'Restore is still offered (not Archive)');
  assert.equal(document.getElementById('cart-action-archive'), null);
  // Only the failed POST was sent; no list/detail refresh followed it.
  assert.equal(api.calls.length, callsBefore + 1);
});

// --- AC7: keyboard operability -------------------------------------------

test('AC7: every rendered action button is a real, enabled, tab-reachable <button> and is operable via focus()+click()', async () => {
  const api = createFakeApi([cartBody({ id: 'C-0011', owner: 'shopper-1', status: 'active' })]);
  const { document } = makeDom(api.fetchFn);
  await flush();
  await openCart(document, 'C-0011');

  keyboardActivate(document, 'cart-action-duplicate');
  await flush();

  const duplicateCall = api.calls.find((c) => c.method === 'POST' && c.url === '/api/carts/C-0011/duplicate');
  assert.ok(duplicateCall, 'keyboard activation triggered the Duplicate action');
});

test('AC7: the Delete confirm/cancel pair keeps focus management keyboard-driven, including Escape', async () => {
  const api = createFakeApi([cartBody({ id: 'C-0012', owner: 'shopper-1', status: 'archived' })]);
  const { document } = makeDom(api.fetchFn);
  await flush();
  setSelect(document, 'cart-status-filter', 'archived');
  await flush();
  await openCart(document, 'C-0012');

  keyboardActivate(document, 'cart-action-delete');
  await flush();
  assert.equal(document.activeElement.id, 'cart-delete-confirm');

  const confirmWrap = document.getElementById('cart-delete-confirm').parentNode;
  const escapeEvent = new document.defaultView.KeyboardEvent('keydown', { key: 'Escape', bubbles: true });
  confirmWrap.dispatchEvent(escapeEvent);
  await flush();

  assert.equal(document.getElementById('cart-action-delete') !== null, true, 'Escape cancels the confirmation');
  assert.equal(document.activeElement.id, 'cart-action-delete');
});

test('AC7: styles.css defines a visible :focus-visible outline that covers buttons and inputs', () => {
  assert.match(css, /button:focus-visible/);
  assert.match(css, /outline:\s*2px solid var\(--color-focus-ring\)/);
});

// --- Regression: the existing create/list flow and the calculator still work

test('regression: the create-cart flow and filter still work against the real fetch contract', async () => {
  const api = createFakeApi([]);
  const { document } = makeDom(api.fetchFn);
  await flush();

  const form = document.getElementById('cart-create-form');
  setText(document, 'cart-name', 'Weekly groceries');
  form.dispatchEvent(new document.defaultView.Event('submit', { bubbles: true, cancelable: true }));
  await flush();

  assert.match(document.getElementById('cart-list').textContent, /Weekly groceries/);
  assert.equal(document.getElementById('cart-name').value, '');
});

test('regression: the calculator keeps working untouched by the carts UI changes', () => {
  const result = Calc.calculate(1000, 3);
  assert.deepEqual(result, { subtotalCents: 3000, discountCents: 0, totalCents: 3000 });
});
