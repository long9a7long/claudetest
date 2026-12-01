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

test('creating a cart yields one history entry with action created and the creating user as actor', () => {
  const { store } = freshStore();
  const cart = store.createCart('alice', { name: 'Weekly' });
  const history = store.getHistory(alice, cart.id);
  assert.equal(history.length, 1);
  assert.equal(history[0].action, 'created');
  assert.equal(history[0].actor, 'alice');
  assert.match(history[0].at, /^\d{4}-\d{2}-\d{2}T/);
});

test('renaming a cart appends a renamed entry whose detail contains both names', () => {
  const { store, advance } = freshStore();
  const cart = store.createCart('alice', { name: 'Weekly' });
  advance();
  store.renameCart(alice, cart.id, 'Monthly');
  const history = store.getHistory(alice, cart.id);
  assert.equal(history.length, 2);
  const renameEntry = history[1];
  assert.equal(renameEntry.action, 'renamed');
  assert.ok(renameEntry.detail.includes('Weekly'));
  assert.ok(renameEntry.detail.includes('Monthly'));
});

test('archive, restore, replace lines, share and unshare each append exactly one entry', () => {
  const { store, advance } = freshStore();
  const cart = store.createCart('alice', { name: 'Flow' });

  advance();
  store.replaceLines(alice, cart.id, [{ sku: 'ABC', price: '10.00', quantity: 2 }]);
  advance();
  store.shareCart(alice, cart.id);
  advance();
  store.unshareCart(alice, cart.id);
  advance();
  store.archiveCart(alice, cart.id);
  advance();
  store.restoreCart(alice, cart.id);

  const history = store.getHistory(alice, cart.id);
  const actions = history.map((e) => e.action);
  assert.deepEqual(actions, [
    'created',
    'lines_replaced',
    'shared',
    'unshared',
    'archived',
    'restored'
  ]);
});

test('duplicate logs a created entry on the new cart and a duplicated entry on the source', () => {
  const { store } = freshStore();
  const original = store.createCart('alice', { name: 'Original' });
  const copy = store.duplicateCart(alice, original.id);

  const sourceHistory = store.getHistory(alice, original.id);
  assert.equal(sourceHistory.length, 2);
  assert.equal(sourceHistory[1].action, 'duplicated');
  assert.equal(sourceHistory[1].detail, copy.id);

  const copyHistory = store.getHistory(alice, copy.id);
  assert.equal(copyHistory.length, 1);
  assert.equal(copyHistory[0].action, 'created');
  assert.equal(copyHistory[0].actor, 'alice');
});

test('archiving a shared cart adds only a single archived entry', () => {
  const { store } = freshStore();
  const cart = store.createCart('alice', { name: 'SharedCart' });
  store.shareCart(alice, cart.id);
  store.archiveCart(alice, cart.id);

  const history = store.getHistory(alice, cart.id);
  const actions = history.map((e) => e.action);
  assert.deepEqual(actions, ['created', 'shared', 'archived']);
});

test('a rejected rename or line replace on an archived cart leaves history unchanged', () => {
  const { store } = freshStore();
  const cart = store.createCart('alice', { name: 'Archived Target' });
  store.archiveCart(alice, cart.id);
  const beforeLength = store.getHistory(alice, cart.id).length;

  assertHttpError(() => store.renameCart(alice, cart.id, 'New Name'), 409, 'Cart is archived.');
  assertHttpError(
    () => store.replaceLines(alice, cart.id, []),
    409,
    'Cart is archived.'
  );

  assert.equal(store.getHistory(alice, cart.id).length, beforeLength);
});

test('rejected archive-twice, restore-active, invalid name, non-owner and name-clash changes do not log', () => {
  const { store } = freshStore();
  const cart = store.createCart('alice', { name: 'Guarded' });
  const other = store.createCart('alice', { name: 'Other' });
  const baseline = store.getHistory(alice, cart.id).length;

  store.archiveCart(alice, cart.id);
  const afterArchive = store.getHistory(alice, cart.id).length;
  assertHttpError(() => store.archiveCart(alice, cart.id), 409, 'Cart is already archived.');
  assert.equal(store.getHistory(alice, cart.id).length, afterArchive);

  assertHttpError(() => store.restoreCart(alice, other.id), 409, 'Cart is not archived.');
  assert.equal(store.getHistory(alice, other.id).length, baseline);

  assertHttpError(() => store.renameCart(alice, other.id, 'x'), 422, 'Name must be 3 to 40 characters.');
  assert.equal(store.getHistory(alice, other.id).length, baseline);

  assertHttpError(
    () => store.renameCart(manager, other.id, 'Will Not Apply'),
    403,
    'Only the owner can change a cart.'
  );
  assert.equal(store.getHistory(alice, other.id).length, baseline);

  assertHttpError(
    () => store.renameCart(alice, cart.id, 'Other'),
    409,
    'Cart is archived.'
  );
  assert.equal(store.getHistory(alice, cart.id).length, afterArchive);
});

test('getHistory returns entries oldest first with actor, action and ISO at on every entry', () => {
  const { store, advance } = freshStore();
  const cart = store.createCart('alice', { name: 'Ordered' });
  advance();
  store.renameCart(alice, cart.id, 'Ordered Again');
  advance();
  store.archiveCart(alice, cart.id);

  const history = store.getHistory(alice, cart.id);
  assert.equal(history.length, 3);
  for (const entry of history) {
    assert.equal(typeof entry.actor, 'string');
    assert.equal(typeof entry.action, 'string');
    assert.match(entry.at, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
  }
  const times = history.map((e) => Date.parse(e.at));
  for (let i = 1; i < times.length; i += 1) {
    assert.ok(times[i] >= times[i - 1]);
  }
});

test('getHistory access: owner and manager can read; a shared-cart user still gets 404', () => {
  const { store } = freshStore();
  const cart = store.createCart('alice', { name: 'Access' });

  assert.equal(store.getHistory(alice, cart.id).length, 1);
  assert.equal(store.getHistory(manager, cart.id).length, 1);
  assertHttpError(() => store.getHistory(bob, cart.id), 404, 'Cart not found.');

  // History is narrower than read access: sharing a cart lets bob GET it,
  // but not see its history, unlike the owner/manager-only history rule.
  store.shareCart(alice, cart.id);
  assertHttpError(() => store.getHistory(bob, cart.id), 404, 'Cart not found.');

  store.unshareCart(alice, cart.id);
  assertHttpError(() => store.getHistory(bob, cart.id), 404, 'Cart not found.');

  assertHttpError(() => store.getHistory(alice, 'C-9999'), 404, 'Cart not found.');
});

test('returned history cannot be used to mutate the stored log', () => {
  const { store } = freshStore();
  const cart = store.createCart('alice', { name: 'Immutable' });
  store.renameCart(alice, cart.id, 'Immutable Renamed');

  const first = store.getHistory(alice, cart.id);
  first.push({ at: 'fake', actor: 'eve', action: 'hacked' });
  first[0].action = 'tampered';

  const second = store.getHistory(alice, cart.id);
  assert.equal(second.length, 2);
  assert.equal(second[0].action, 'created');
  assert.equal(second[1].action, 'renamed');
});

test('a deleted cart loses its history and its id is never reused', () => {
  const { store } = freshStore();
  const cart = store.createCart('alice', { name: 'Doomed' });
  store.archiveCart(alice, cart.id);
  store.deleteCart(alice, cart.id);

  assertHttpError(() => store.getHistory(alice, cart.id), 404, 'Cart not found.');

  const next = store.createCart('alice', { name: 'Fresh' });
  assert.notEqual(next.id, cart.id);
});
