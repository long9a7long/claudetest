'use strict';

// Regression: ISSUE-001: a shared cart did not appear in a non-owner's 'all' list
// (listCarts filtered to owned carts only, ignoring the shared flag that
// getReadableCart already honors for direct-by-id access).

const test = require('node:test');
const assert = require('node:assert/strict');
const { createCartStore } = require('../carts/store.js');

const shopperAlice = { user: 'alice', role: 'shopper' };
const shopperBob = { user: 'bob', role: 'shopper' };

test("listCarts status 'all' includes a cart shared by another shopper", () => {
  const store = createCartStore();
  const shared = store.createCart('bob', { name: 'Bob Shared' });
  store.createCart('bob', { name: 'Bob Private' });
  store.shareCart(shopperBob, shared.id);

  const result = store.listCarts(shopperAlice, 'all');
  assert.deepEqual(result.map((c) => c.id), [shared.id]);
});

test("listCarts does not include a cart after it is unshared", () => {
  const store = createCartStore();
  const shared = store.createCart('bob', { name: 'Bob Shared' });
  store.shareCart(shopperBob, shared.id);
  store.unshareCart(shopperBob, shared.id);

  const result = store.listCarts(shopperAlice, 'all');
  assert.deepEqual(result.map((c) => c.id), []);
});
