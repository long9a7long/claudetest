'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createCartStore, HttpError } = require('../carts/store.js');

const FIXED_START = Date.parse('2026-02-01T09:00:00.000Z');

function freshStore() {
  let t = FIXED_START;
  const store = createCartStore({ now: () => t });
  return {
    store,
    advance(ms) {
      t += ms === undefined ? 1000 : ms;
    }
  };
}

function assertHttpError(fn, status, message) {
  assert.throws(fn, (err) => {
    assert.ok(err instanceof HttpError);
    assert.equal(err.status, status);
    assert.equal(err.message, message);
    return true;
  });
}

const alice = { user: 'alice', role: 'shopper' };
const bob = { user: 'bob', role: 'shopper' };
const manager = { user: 'mgr', role: 'manager' };

// ---------- renameCart ----------

test('renameCart by the owner changes the name', () => {
  const { store } = freshStore();
  const cart = store.createCart('alice', { name: 'Original' });
  const renamed = store.renameCart(alice, cart.id, 'Renamed');
  assert.equal(renamed.name, 'Renamed');
  assert.equal(store.getCart(cart.id).name, 'Renamed');
});

test('renaming a cart to its own current name in a different case succeeds', () => {
  const { store } = freshStore();
  const cart = store.createCart('alice', { name: 'Weekly' });
  const renamed = store.renameCart(alice, cart.id, 'WEEKLY');
  assert.equal(renamed.name, 'WEEKLY');
});

test('renameCart clashing with another of the owner non-archived carts gives 409', () => {
  const { store } = freshStore();
  store.createCart('alice', { name: 'Groceries' });
  const other = store.createCart('alice', { name: 'Hardware' });
  assertHttpError(
    () => store.renameCart(alice, other.id, 'groceries'),
    409,
    'You already have a cart with that name.'
  );
});

test('renameCart does not clash with another owner using the same name', () => {
  const { store } = freshStore();
  store.createCart('bob', { name: 'Groceries' });
  const aliceCart = store.createCart('alice', { name: 'Hardware' });
  const renamed = store.renameCart(alice, aliceCart.id, 'Groceries');
  assert.equal(renamed.name, 'Groceries');
});

test('renameCart does not clash against the owner own archived cart of the same name', () => {
  const { store } = freshStore();
  const archived = store.createCart('alice', { name: 'Old Name' });
  store._setStatus(archived.id, 'archived');
  const other = store.createCart('alice', { name: 'Other' });

  const renamed = store.renameCart(alice, other.id, 'Old Name');
  assert.equal(renamed.name, 'Old Name');
});

test('renameCart on an archived cart throws 409 Cart is archived.', () => {
  const { store } = freshStore();
  const cart = store.createCart('alice', { name: 'Archive Me' });
  store._setStatus(cart.id, 'archived');
  assertHttpError(() => store.renameCart(alice, cart.id, 'New Name'), 409, 'Cart is archived.');
});

test('renameCart enforces the existing name length rule', () => {
  const { store } = freshStore();
  const cart = store.createCart('alice', { name: 'Valid Name' });
  assertHttpError(() => store.renameCart(alice, cart.id, 'ab'), 422, 'Name must be 3 to 40 characters.');
});

// ---------- replaceLines ----------

test('replaceLines swaps all lines and recomputes totals, returning the whole cart', () => {
  const { store } = freshStore();
  const cart = store.createCart('alice', {
    name: 'Cart',
    lines: [{ sku: 'OLD', price: '1.00', quantity: 1 }]
  });

  const updated = store.replaceLines(alice, cart.id, [{ sku: 'NEW', price: '50.00', quantity: 2 }]);
  assert.equal(updated.id, cart.id);
  assert.equal(updated.lines.length, 1);
  assert.equal(updated.lines[0].sku, 'NEW');
  assert.equal(updated.subtotalCents, 10000);
  assert.equal(updated.discountCents, 1000);
  assert.equal(updated.totalCents, 9000);
  assert.equal(updated.lineCount, 1);
});

test('replaceLines discount boundaries: 99.99 no discount, 100.00 gets 10.00 off, 100.05 gets 10.01 off', () => {
  const { store } = freshStore();
  const cart = store.createCart('alice', { name: 'Boundary' });

  const under = store.replaceLines(alice, cart.id, [{ sku: 'A', price: '99.99', quantity: 1 }]);
  assert.equal(under.subtotalCents, 9999);
  assert.equal(under.discountCents, 0);

  const at = store.replaceLines(alice, cart.id, [{ sku: 'A', price: '100.00', quantity: 1 }]);
  assert.equal(at.subtotalCents, 10000);
  assert.equal(at.discountCents, 1000);

  const halfUp = store.replaceLines(alice, cart.id, [{ sku: 'A', price: '100.05', quantity: 1 }]);
  assert.equal(halfUp.subtotalCents, 10005);
  assert.equal(halfUp.discountCents, 1001);
});

test('replaceLines merges SKUs case-insensitively', () => {
  const { store } = freshStore();
  const cart = store.createCart('alice', { name: 'Merge' });
  const updated = store.replaceLines(alice, cart.id, [
    { sku: 'ab-1', price: '1.00', quantity: 2 },
    { sku: 'AB-1', price: '1.00', quantity: 3 }
  ]);
  assert.equal(updated.lines.length, 1);
  assert.equal(updated.lines[0].quantity, 5);
});

test('replaceLines validation errors leave the cart unchanged', () => {
  const { store } = freshStore();
  const cart = store.createCart('alice', {
    name: 'Untouched',
    lines: [{ sku: 'KEEP', price: '5.00', quantity: 1 }]
  });

  assertHttpError(
    () => store.replaceLines(alice, cart.id, [{ sku: 'BAD SKU', price: '5.00', quantity: 1 }]),
    422,
    'Invalid SKU.'
  );
  assertHttpError(
    () => store.replaceLines(alice, cart.id, [{ sku: 'OK', price: '0', quantity: 1 }]),
    422,
    'Invalid price.'
  );
  assertHttpError(
    () => store.replaceLines(alice, cart.id, [{ sku: 'OK', price: '5.00', quantity: 1000 }]),
    422,
    'Quantity must be a whole number from 1 to 999.'
  );

  const tooMany = [];
  for (let i = 0; i < 26; i += 1) {
    tooMany.push({ sku: 'SKU-' + i, price: '1.00', quantity: 1 });
  }
  assertHttpError(() => store.replaceLines(alice, cart.id, tooMany), 422, 'A cart holds at most 25 lines.');

  const unchanged = store.getCart(cart.id);
  assert.equal(unchanged.lines.length, 1);
  assert.equal(unchanged.lines[0].sku, 'KEEP');
  assert.equal(unchanged.updatedAt, cart.updatedAt);
});

test('replaceLines on an archived cart throws 409 Cart is archived.', () => {
  const { store } = freshStore();
  const cart = store.createCart('alice', { name: 'Archived Lines' });
  store._setStatus(cart.id, 'archived');
  assertHttpError(
    () => store.replaceLines(alice, cart.id, [{ sku: 'A', price: '1.00', quantity: 1 }]),
    409,
    'Cart is archived.'
  );
});

// ---------- ownership (403 vs 404) across all eight operations ----------

test('a manager cannot mutate a cart; gets 403 Only the owner can change a cart. on every operation', () => {
  const { store } = freshStore();
  const cart = store.createCart('alice', { name: 'Managed' });

  assertHttpError(() => store.renameCart(manager, cart.id, 'New'), 403, 'Only the owner can change a cart.');
  assertHttpError(
    () => store.replaceLines(manager, cart.id, []),
    403,
    'Only the owner can change a cart.'
  );
  assertHttpError(() => store.archiveCart(manager, cart.id), 403, 'Only the owner can change a cart.');
  assertHttpError(() => store.restoreCart(manager, cart.id), 403, 'Only the owner can change a cart.');
  assertHttpError(() => store.deleteCart(manager, cart.id), 403, 'Only the owner can change a cart.');
  assertHttpError(() => store.duplicateCart(manager, cart.id), 403, 'Only the owner can change a cart.');
  assertHttpError(() => store.shareCart(manager, cart.id), 403, 'Only the owner can change a cart.');
  assertHttpError(() => store.unshareCart(manager, cart.id), 403, 'Only the owner can change a cart.');
});

test('a user of a shared cart cannot mutate it; gets 403 on every operation', () => {
  const { store } = freshStore();
  const cart = store.createCart('alice', { name: 'Shared' });
  store._setShared(cart.id, true);

  assertHttpError(() => store.renameCart(bob, cart.id, 'New'), 403, 'Only the owner can change a cart.');
  assertHttpError(() => store.replaceLines(bob, cart.id, []), 403, 'Only the owner can change a cart.');
  assertHttpError(() => store.archiveCart(bob, cart.id), 403, 'Only the owner can change a cart.');
  assertHttpError(() => store.restoreCart(bob, cart.id), 403, 'Only the owner can change a cart.');
  assertHttpError(() => store.deleteCart(bob, cart.id), 403, 'Only the owner can change a cart.');
  assertHttpError(() => store.duplicateCart(bob, cart.id), 403, 'Only the owner can change a cart.');
  assertHttpError(() => store.shareCart(bob, cart.id), 403, 'Only the owner can change a cart.');
  assertHttpError(() => store.unshareCart(bob, cart.id), 403, 'Only the owner can change a cart.');
});

test('a non-owner on an unshared cart gets 404, never 403', () => {
  const { store } = freshStore();
  const cart = store.createCart('alice', { name: 'Private' });

  assertHttpError(() => store.renameCart(bob, cart.id, 'New'), 404, 'Cart not found.');
  assertHttpError(() => store.replaceLines(bob, cart.id, []), 404, 'Cart not found.');
  assertHttpError(() => store.archiveCart(bob, cart.id), 404, 'Cart not found.');
  assertHttpError(() => store.deleteCart(bob, cart.id), 404, 'Cart not found.');
  assertHttpError(() => store.duplicateCart(bob, cart.id), 404, 'Cart not found.');
  assertHttpError(() => store.shareCart(bob, cart.id), 404, 'Cart not found.');
  assertHttpError(() => store.unshareCart(bob, cart.id), 404, 'Cart not found.');
});

// ---------- archiveCart ----------

test('archiveCart sets status archived and a non-null archivedAt', () => {
  const { store } = freshStore();
  const cart = store.createCart('alice', { name: 'To Archive' });
  const archived = store.archiveCart(alice, cart.id);
  assert.equal(archived.status, 'archived');
  assert.ok(archived.archivedAt !== null);
});

test('archiving an already-archived cart throws 409 Cart is already archived.', () => {
  const { store } = freshStore();
  const cart = store.createCart('alice', { name: 'Twice' });
  store.archiveCart(alice, cart.id);
  assertHttpError(() => store.archiveCart(alice, cart.id), 409, 'Cart is already archived.');
});

test('archiving a shared cart also unshares it', () => {
  const { store } = freshStore();
  const cart = store.createCart('alice', { name: 'Shared then archived' });
  store.shareCart(alice, cart.id);
  const archived = store.archiveCart(alice, cart.id);
  assert.equal(archived.shared, false);
});

// ---------- restoreCart ----------

test('restoreCart makes an archived cart active with archivedAt null', () => {
  const { store } = freshStore();
  const cart = store.createCart('alice', { name: 'To Restore' });
  store.archiveCart(alice, cart.id);
  const restored = store.restoreCart(alice, cart.id);
  assert.equal(restored.status, 'active');
  assert.equal(restored.archivedAt, null);
});

test('restoring an active cart throws 409 Cart is not archived.', () => {
  const { store } = freshStore();
  const cart = store.createCart('alice', { name: 'Already Active' });
  assertHttpError(() => store.restoreCart(alice, cart.id), 409, 'Cart is not archived.');
});

test('restoring with a name clash against another active cart throws 409', () => {
  const { store } = freshStore();
  const cart = store.createCart('alice', { name: 'Clash Name' });
  store.archiveCart(alice, cart.id);
  store.createCart('alice', { name: 'Clash Name' });

  assertHttpError(
    () => store.restoreCart(alice, cart.id),
    409,
    'You already have a cart with that name.'
  );
});

test('restoring with 10 active carts already throws 409 Active cart limit reached (10).', () => {
  const { store } = freshStore();
  const toRestore = store.createCart('alice', { name: 'Will Restore' });
  store.archiveCart(alice, toRestore.id);

  for (let i = 1; i <= 10; i += 1) {
    store.createCart('alice', { name: 'Cart ' + i });
  }

  assertHttpError(
    () => store.restoreCart(alice, toRestore.id),
    409,
    'Active cart limit reached (10).'
  );
});

// ---------- deleteCart ----------

test('deleteCart removes an archived cart so a later read gives 404', () => {
  const { store } = freshStore();
  const cart = store.createCart('alice', { name: 'Doomed' });
  store.archiveCart(alice, cart.id);
  store.deleteCart(alice, cart.id);

  assert.equal(store.getCart(cart.id), undefined);
  assertHttpError(() => store.getReadableCart(alice, cart.id), 404, 'Cart not found.');
});

test('deleting an active cart throws 409 Archive the cart before deleting it.', () => {
  const { store } = freshStore();
  const cart = store.createCart('alice', { name: 'Active Still' });
  assertHttpError(
    () => store.deleteCart(alice, cart.id),
    409,
    'Archive the cart before deleting it.'
  );
});

test('a deleted cart id is never reused by later creates', () => {
  const { store } = freshStore();
  const cart = store.createCart('alice', { name: 'First' });
  store.archiveCart(alice, cart.id);
  store.deleteCart(alice, cart.id);

  const next = store.createCart('alice', { name: 'Second' });
  assert.notEqual(next.id, cart.id);
});

// ---------- duplicateCart ----------

test('duplicateCart creates a new active cart owned by the caller with the same lines and totals', () => {
  const { store } = freshStore();
  const original = store.createCart('alice', {
    name: 'Original',
    lines: [{ sku: 'A', price: '50.00', quantity: 3 }]
  });

  const copy = store.duplicateCart(alice, original.id);
  assert.notEqual(copy.id, original.id);
  assert.equal(copy.owner, 'alice');
  assert.equal(copy.status, 'active');
  assert.equal(copy.shared, false);
  assert.equal(copy.name, 'Original (copy)');
  assert.deepEqual(copy.lines, original.lines);
  assert.equal(copy.subtotalCents, original.subtotalCents);
  assert.equal(copy.totalCents, original.totalCents);
});

test('duplicateCart uses the next sequential id allocator', () => {
  const { store } = freshStore();
  const first = store.createCart('alice', { name: 'First' });
  store.createCart('alice', { name: 'Second' });
  const copy = store.duplicateCart(alice, first.id);
  assert.equal(copy.id, 'C-0003');
});

test('duplicateCart starts with a single created history entry', () => {
  const { store } = freshStore();
  const original = store.createCart('alice', { name: 'Original' });
  const copy = store.duplicateCart(alice, original.id);
  const h = store.getHistory(copy.id);
  assert.equal(h.length, 1);
  assert.equal(h[0].action, 'created');
  assert.equal(h[0].actor, 'alice');
});

test('duplicateCart respects the name clash and active-limit rules', () => {
  const { store } = freshStore();
  const original = store.createCart('alice', { name: 'Original' });
  store.createCart('alice', { name: 'Original (copy)' });
  assertHttpError(
    () => store.duplicateCart(alice, original.id),
    409,
    'You already have a cart with that name.'
  );

  const limitStore = freshStore().store;
  const base = limitStore.createCart('bob', { name: 'Base' });
  for (let i = 1; i <= 9; i += 1) {
    limitStore.createCart('bob', { name: 'Filler ' + i });
  }
  assertHttpError(
    () => limitStore.duplicateCart(bob, base.id),
    409,
    'Active cart limit reached (10).'
  );
});

test('duplicateCart is allowed from archived status', () => {
  const { store } = freshStore();
  const original = store.createCart('alice', { name: 'Archived Original' });
  store.archiveCart(alice, original.id);
  const copy = store.duplicateCart(alice, original.id);
  assert.equal(copy.status, 'active');
});

// ---------- shareCart / unshareCart ----------

test('shareCart makes the cart readable by other users, unshareCart reverts', () => {
  const { store } = freshStore();
  const cart = store.createCart('alice', { name: 'Share Me' });

  assertHttpError(() => store.getReadableCart(bob, cart.id), 404, 'Cart not found.');

  const shared = store.shareCart(alice, cart.id);
  assert.equal(shared.shared, true);
  const seenByBob = store.getReadableCart(bob, cart.id);
  assert.equal(seenByBob.id, cart.id);

  const unshared = store.unshareCart(alice, cart.id);
  assert.equal(unshared.shared, false);
  assertHttpError(() => store.getReadableCart(bob, cart.id), 404, 'Cart not found.');
});

test('shareCart on an archived cart throws 409 Cart is archived.', () => {
  const { store } = freshStore();
  const cart = store.createCart('alice', { name: 'Archived Share' });
  store._setStatus(cart.id, 'archived');
  assertHttpError(() => store.shareCart(alice, cart.id), 409, 'Cart is archived.');
});

test('unshareCart is allowed on an archived cart', () => {
  const { store } = freshStore();
  const cart = store.createCart('alice', { name: 'Archived Unshare' });
  store._setShared(cart.id, true);
  store._setStatus(cart.id, 'archived');
  const result = store.unshareCart(alice, cart.id);
  assert.equal(result.shared, false);
});

test('share and unshare are idempotent and only record history when the value changes', () => {
  const { store } = freshStore();
  const cart = store.createCart('alice', { name: 'Idempotent' });

  store.shareCart(alice, cart.id);
  store.shareCart(alice, cart.id);
  const afterTwoShares = store.getHistory(cart.id).filter((e) => e.action === 'shared');
  assert.equal(afterTwoShares.length, 1);

  store.unshareCart(alice, cart.id);
  store.unshareCart(alice, cart.id);
  const afterTwoUnshares = store.getHistory(cart.id).filter((e) => e.action === 'unshared');
  assert.equal(afterTwoUnshares.length, 1);
});

// ---------- timestamps ----------

test('createdAt never changes and updatedAt differs after each mutation', () => {
  const { store, advance } = freshStore();
  const cart = store.createCart('alice', { name: 'Clocked' });
  const createdAt = cart.createdAt;
  let lastUpdatedAt = cart.updatedAt;

  const mutations = [
    () => {
      advance();
      return store.renameCart(alice, cart.id, 'Clocked Renamed');
    },
    () => {
      advance();
      return store.replaceLines(alice, cart.id, [{ sku: 'A', price: '1.00', quantity: 1 }]);
    },
    () => {
      advance();
      return store.shareCart(alice, cart.id);
    },
    () => {
      advance();
      return store.unshareCart(alice, cart.id);
    },
    () => {
      advance();
      return store.archiveCart(alice, cart.id);
    },
    () => {
      advance();
      return store.restoreCart(alice, cart.id);
    }
  ];

  for (const mutate of mutations) {
    const result = mutate();
    assert.equal(result.createdAt, createdAt);
    assert.notEqual(result.updatedAt, lastUpdatedAt);
    lastUpdatedAt = result.updatedAt;
  }
});

test('a rejected rename or replaceLines does not change updatedAt', () => {
  const { store, advance } = freshStore();
  const cart = store.createCart('alice', { name: 'Stable' });
  const updatedAtBefore = store.getCart(cart.id).updatedAt;

  advance();
  assert.throws(() => store.renameCart(alice, cart.id, 'ab'));
  assert.throws(() => store.replaceLines(alice, cart.id, [{ sku: 'BAD SKU', price: '1.00', quantity: 1 }]));

  assert.equal(store.getCart(cart.id).updatedAt, updatedAtBefore);
});
