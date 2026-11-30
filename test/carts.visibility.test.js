'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createCartStore } = require('../carts/store.js');

function freshStore() {
  return createCartStore();
}

function assertHttpError(fn, status, message) {
  assert.throws(fn, (err) => {
    assert.equal(err.status, status);
    assert.equal(err.message, message);
    return true;
  });
}

const shopperAlice = { user: 'alice', role: 'shopper' };
const shopperBob = { user: 'bob', role: 'shopper' };
const manager = { user: 'mgr', role: 'manager' };

test('listCarts for a shopper returns only own carts, ordered by id ascending', () => {
  const store = freshStore();
  const a1 = store.createCart('alice', { name: 'Alice One' });
  store.createCart('bob', { name: 'Bob One' });
  const a2 = store.createCart('alice', { name: 'Alice Two' });

  const result = store.listCarts(shopperAlice);
  assert.deepEqual(result.map((c) => c.id), [a1.id, a2.id]);
  assert.ok(result.every((c) => c.owner === 'alice'));
});

test('listCarts for a manager returns carts of every user, ordered by id', () => {
  const store = freshStore();
  const a1 = store.createCart('alice', { name: 'Alice One' });
  const b1 = store.createCart('bob', { name: 'Bob One' });

  const result = store.listCarts(manager);
  assert.deepEqual(result.map((c) => c.id), [a1.id, b1.id]);
});

test('listCarts defaults to active carts only', () => {
  const store = freshStore();
  const active = store.createCart('alice', { name: 'Active Cart' });
  const archived = store.createCart('alice', { name: 'Archived Cart' });
  store._setStatus(archived.id, 'archived');

  const result = store.listCarts(shopperAlice);
  assert.deepEqual(result.map((c) => c.id), [active.id]);
});

test("listCarts status 'archived' returns only archived carts", () => {
  const store = freshStore();
  const active = store.createCart('alice', { name: 'Active Cart' });
  const archived = store.createCart('alice', { name: 'Archived Cart' });
  store._setStatus(archived.id, 'archived');

  const result = store.listCarts(shopperAlice, 'archived');
  assert.deepEqual(result.map((c) => c.id), [archived.id]);
  assert.ok(result.every((c) => c.id !== active.id));
});

test("listCarts status 'all' returns both active and archived carts", () => {
  const store = freshStore();
  const active = store.createCart('alice', { name: 'Active Cart' });
  const archived = store.createCart('alice', { name: 'Archived Cart' });
  store._setStatus(archived.id, 'archived');

  const result = store.listCarts(shopperAlice, 'all');
  assert.deepEqual(result.map((c) => c.id).sort(), [active.id, archived.id].sort());
});

test("listCarts with status 'bogus' throws 422 Invalid status filter.", () => {
  const store = freshStore();
  assertHttpError(() => store.listCarts(shopperAlice, 'bogus'), 422, 'Invalid status filter.');
});

test("listCarts with status '' throws 422 Invalid status filter.", () => {
  const store = freshStore();
  assertHttpError(() => store.listCarts(shopperAlice, ''), 422, 'Invalid status filter.');
});

test("listCarts with status null throws 422 Invalid status filter.", () => {
  const store = freshStore();
  assertHttpError(() => store.listCarts(shopperAlice, null), 422, 'Invalid status filter.');
});

test('listCarts orders numerically past a digit-length boundary', () => {
  const store = freshStore();
  // Force the sequence past 9999 so ids are C-10000, C-10001 (string sort would misorder these).
  for (let i = 0; i < 9999; i += 1) {
    store.createCart('alice', { name: 'Filler ' + i });
    store._setStatus('C-' + String(i + 1).padStart(4, '0'), 'archived');
  }
  const first = store.createCart('alice', { name: 'Ten Thousand' });
  const second = store.createCart('alice', { name: 'Ten Thousand One' });
  assert.equal(first.id, 'C-10000');
  assert.equal(second.id, 'C-10001');

  const result = store.listCarts(shopperAlice, 'active');
  assert.deepEqual(result.map((c) => c.id), [first.id, second.id]);
});

test('getReadableCart succeeds for the owner', () => {
  const store = freshStore();
  const cart = store.createCart('alice', { name: 'Alice Cart' });
  const readable = store.getReadableCart(shopperAlice, cart.id);
  assert.equal(readable.id, cart.id);
});

test('getReadableCart succeeds for a manager', () => {
  const store = freshStore();
  const cart = store.createCart('alice', { name: 'Alice Cart' });
  const readable = store.getReadableCart(manager, cart.id);
  assert.equal(readable.id, cart.id);
});

test('getReadableCart fails 404 for another shopper while unshared, succeeds once shared, fails again after unsharing', () => {
  const store = freshStore();
  const cart = store.createCart('alice', { name: 'Alice Cart' });

  assertHttpError(() => store.getReadableCart(shopperBob, cart.id), 404, 'Cart not found.');

  store._setShared(cart.id, true);
  const readable = store.getReadableCart(shopperBob, cart.id);
  assert.equal(readable.id, cart.id);

  store._setShared(cart.id, false);
  assertHttpError(() => store.getReadableCart(shopperBob, cart.id), 404, 'Cart not found.');
});

test('getReadableCart for an unknown id throws the same 404 Cart not found.', () => {
  const store = freshStore();
  assertHttpError(() => store.getReadableCart(shopperAlice, 'C-9999'), 404, 'Cart not found.');
});

test('getSummary called by a shopper throws 403 Only a manager can do that.', () => {
  const store = freshStore();
  assertHttpError(() => store.getSummary(shopperAlice), 403, 'Only a manager can do that.');
});

test("getSummary called by a manager returns per-status counts and sum of active carts' totalCents", () => {
  const store = freshStore();

  // Active cart over the discount threshold: 100.05 subtotal -> discount 10.01 half-up -> total 90.04.
  const discounted = store.createCart('alice', {
    name: 'Discounted Cart',
    lines: [{ sku: 'ABC', price: '100.05', quantity: 1 }]
  });
  assert.equal(discounted.totalCents, 9004);

  const plainActive = store.createCart('bob', {
    name: 'Plain Cart',
    lines: [{ sku: 'XYZ', price: '20.00', quantity: 1 }]
  });

  const archived = store.createCart('alice', { name: 'Archived Cart' });
  store._setStatus(archived.id, 'archived');

  const shared = store.createCart('bob', { name: 'Shared Cart' });
  store._setShared(shared.id, true);

  const summary = store.getSummary(manager);
  assert.equal(summary.totalCarts, 4);
  assert.equal(summary.activeCarts, 3);
  assert.equal(summary.archivedCarts, 1);
  assert.equal(summary.sharedCarts, 1);
  assert.equal(summary.totalValueCents, discounted.totalCents + plainActive.totalCents + shared.totalCents);
});

test('listCarts with no caller preserves legacy unscoped behavior for existing callers', () => {
  const store = freshStore();
  const a = store.createCart('alice', { name: 'Alice Cart' });
  const b = store.createCart('bob', { name: 'Bob Cart' });
  assert.deepEqual(store.listCarts().map((c) => c.id), [a.id, b.id]);
});
