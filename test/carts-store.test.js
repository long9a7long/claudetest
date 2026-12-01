'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { createCartStore, HttpError } = require('../carts/store.js');

const FIXED_NOW = Date.parse('2026-01-15T10:00:00.000Z');

function freshStore() {
  return createCartStore({ now: () => FIXED_NOW });
}

function assertHttpError(fn, status, message) {
  assert.throws(fn, (err) => {
    assert.ok(err instanceof HttpError);
    assert.equal(err.status, status);
    assert.equal(err.message, message);
    return true;
  });
}

test('createCart trims the name, defaults status/archivedAt and stamps ISO timestamps', () => {
  const store = freshStore();
  const cart = store.createCart('alice', { name: '  Weekly  ' });

  assert.equal(cart.name, 'Weekly');
  assert.equal(cart.status, 'active');
  assert.equal(cart.id, 'C-0001');
  assert.equal(cart.archivedAt, null);
  assert.equal(cart.shared, false);
  assert.equal(new Date(cart.createdAt).toISOString(), new Date(FIXED_NOW).toISOString());
  assert.equal(cart.createdAt, cart.updatedAt);
});

test('ids are sequential and never reused after a delete', () => {
  const store = freshStore();
  const c1 = store.createCart('alice', { name: 'First cart' });
  const c2 = store.createCart('alice', { name: 'Second cart' });
  assert.equal(c1.id, 'C-0001');
  assert.equal(c2.id, 'C-0002');

  store._setStatus(c2.id, 'archived');
  store.deleteCart({ user: 'alice', role: 'shopper' }, c2.id);
  const c3 = store.createCart('alice', { name: 'Third cart' });
  assert.equal(c3.id, 'C-0003');
  assert.equal(store.getCart('C-0002'), undefined);
});

test('a failed create does not consume an id', () => {
  const store = freshStore();
  assert.throws(() => store.createCart('alice', { name: 'x' }));
  const cart = store.createCart('alice', { name: 'Valid name' });
  assert.equal(cart.id, 'C-0001');
});

test('name length validation: 2 and 41 chars (after trim) fail, 3 and 40 succeed', () => {
  const store = freshStore();
  assertHttpError(() => store.createCart('alice', { name: 'ab' }), 422, 'Name must be 3 to 40 characters.');
  assertHttpError(() => store.createCart('alice', { name: '  ab  ' }), 422, 'Name must be 3 to 40 characters.');
  assertHttpError(
    () => store.createCart('alice', { name: 'a'.repeat(41) }),
    422,
    'Name must be 3 to 40 characters.'
  );

  const min = store.createCart('alice', { name: 'abc' });
  assert.equal(min.name, 'abc');
  const max = store.createCart('bob', { name: 'a'.repeat(40) });
  assert.equal(max.name.length, 40);
});

test('a non-string name is rejected with the same 422 message', () => {
  const store = freshStore();
  assertHttpError(() => store.createCart('alice', { name: 123 }), 422, 'Name must be 3 to 40 characters.');
  assertHttpError(() => store.createCart('alice', {}), 422, 'Name must be 3 to 40 characters.');
});

test('name clash is case-insensitive per owner, but not across owners or against archived carts', () => {
  const store = freshStore();
  store.createCart('alice', { name: 'Weekly' });
  assertHttpError(
    () => store.createCart('alice', { name: 'weekly' }),
    409,
    'You already have a cart with that name.'
  );

  const bobCart = store.createCart('bob', { name: 'weekly' });
  assert.equal(bobCart.name, 'weekly');

  const aliceCart2 = store.createCart('alice', { name: 'Monthly' });
  store._setStatus(aliceCart2.id, 'archived');
  const aliceCart3 = store.createCart('alice', { name: 'monthly' });
  assert.equal(aliceCart3.name, 'monthly');
});

test('an owner may have at most 10 active carts; archived carts are excluded from the count', () => {
  const store = freshStore();
  for (let i = 1; i <= 10; i += 1) {
    store.createCart('alice', { name: 'Cart number ' + i });
  }
  assertHttpError(
    () => store.createCart('alice', { name: 'Eleventh cart' }),
    409,
    'Active cart limit reached (10).'
  );

  const other = store.createCart('bob', { name: 'Bobs cart' });
  assert.equal(other.status, 'active');

  const first = store.listCarts()[0];
  store._setStatus(first.id, 'archived');
  const eleventh = store.createCart('alice', { name: 'Eleventh cart' });
  assert.equal(eleventh.status, 'active');
});

test('invalid SKUs are rejected with 422 Invalid SKU.', () => {
  const store = freshStore();
  const badSkus = ['', 'a'.repeat(21), 'a_b', 'a b', null, 42];
  for (const sku of badSkus) {
    assertHttpError(
      () => store.createCart('alice', { name: 'SKU test', lines: [{ sku, price: '1.00', quantity: 1 }] }),
      422,
      'Invalid SKU.'
    );
  }
});

test('invalid prices are rejected with 422 Invalid price., valid boundary prices are accepted', () => {
  const store = freshStore();
  const badPrices = ['0', '0.00', '100000', '99999.995', '1.234', 'abc', '', '-1', 0, 1.5];
  for (const price of badPrices) {
    assertHttpError(
      () => store.createCart('alice', { name: 'Price test', lines: [{ sku: 'sku1', price, quantity: 1 }] }),
      422,
      'Invalid price.'
    );
  }

  const high = store.createCart('alice', { name: 'High price', lines: [{ sku: 'sku1', price: '99999.99', quantity: 1 }] });
  assert.equal(high.lines[0].unitPriceCents, 9999999);

  const low = store.createCart('bob', { name: 'Low price', lines: [{ sku: 'sku1', price: '0.01', quantity: 1 }] });
  assert.equal(low.lines[0].unitPriceCents, 1);
});

test('invalid quantities are rejected with the exact quantity message', () => {
  const store = freshStore();
  const badQuantities = [0, 1000, 1.5, '2', null];
  for (const quantity of badQuantities) {
    assertHttpError(
      () => store.createCart('alice', { name: 'Qty test', lines: [{ sku: 'sku1', price: '1.00', quantity }] }),
      422,
      'Quantity must be a whole number from 1 to 999.'
    );
  }
});

test('all line validations report status 422', () => {
  const store = freshStore();
  try {
    store.createCart('alice', { name: 'Status test', lines: [{ sku: '', price: '1.00', quantity: 1 }] });
    assert.fail('expected throw');
  } catch (err) {
    assert.equal(err.status, 422);
  }
});

test('a cart holds at most 25 distinct lines', () => {
  const store = freshStore();
  const lines25 = [];
  for (let i = 1; i <= 25; i += 1) {
    lines25.push({ sku: 'SKU-' + i, price: '1.00', quantity: 1 });
  }
  const cart = store.createCart('alice', { name: '25 lines', lines: lines25 });
  assert.equal(cart.lineCount, 25);

  const lines26 = lines25.concat([{ sku: 'SKU-26', price: '1.00', quantity: 1 }]);
  assertHttpError(
    () => store.createCart('alice', { name: '26 lines', lines: lines26 }),
    422,
    'A cart holds at most 25 lines.'
  );
});

test('26 entries that merge down to 25 distinct SKUs are accepted', () => {
  const store = freshStore();
  const lines = [];
  for (let i = 1; i <= 25; i += 1) {
    lines.push({ sku: 'SKU-' + i, price: '1.00', quantity: 1 });
  }
  lines.push({ sku: 'SKU-1', price: '1.00', quantity: 1 });

  const cart = store.createCart('alice', { name: 'Merged to 25', lines });
  assert.equal(cart.lineCount, 25);
  const first = cart.lines.find((l) => l.sku === 'SKU-1');
  assert.equal(first.quantity, 2);
});

test('lines with the same SKU case-insensitively merge, summing quantity', () => {
  const store = freshStore();
  const cart = store.createCart('alice', {
    name: 'Merge test',
    lines: [
      { sku: 'ab-1', price: '1.00', quantity: 2 },
      { sku: 'AB-1', price: '1.00', quantity: 3 }
    ]
  });
  assert.equal(cart.lines.length, 1);
  assert.equal(cart.lines[0].sku, 'AB-1');
  assert.equal(cart.lines[0].quantity, 5);
});

test('a merged quantity sum above 999 throws the quantity error, 999 is fine', () => {
  const store = freshStore();
  assertHttpError(
    () =>
      store.createCart('alice', {
        name: 'Over limit',
        lines: [
          { sku: 'sku1', price: '1.00', quantity: 600 },
          { sku: 'SKU1', price: '1.00', quantity: 400 }
        ]
      }),
    422,
    'Quantity must be a whole number from 1 to 999.'
  );

  const ok = store.createCart('alice', {
    name: 'At limit',
    lines: [
      { sku: 'sku1', price: '1.00', quantity: 500 },
      { sku: 'SKU1', price: '1.00', quantity: 499 }
    ]
  });
  assert.equal(ok.lines[0].quantity, 999);
});

test('totals are computed server-side in integer cents', () => {
  const store = freshStore();
  const cart = store.createCart('alice', {
    name: 'Totals test',
    lines: [
      { sku: 'a', price: '40.00', quantity: 2 },
      { sku: 'b', price: '30.00', quantity: 1 }
    ]
  });

  const [lineA, lineB] = cart.lines;
  assert.equal(lineA.lineTotalCents, 8000);
  assert.equal(lineB.lineTotalCents, 3000);
  assert.equal(cart.subtotalCents, 11000);
  assert.equal(cart.discountCents, 1100);
  assert.equal(cart.totalCents, 9900);
  assert.equal(cart.lineCount, 2);
});

test('discount rounding is half-up at the thresholds', () => {
  const store = freshStore();
  const under = store.createCart('alice', { name: 'Under', lines: [{ sku: 'a', price: '99.99', quantity: 1 }] });
  assert.equal(under.subtotalCents, 9999);
  assert.equal(under.discountCents, 0);

  const at = store.createCart('alice', { name: 'At threshold', lines: [{ sku: 'a', price: '100.00', quantity: 1 }] });
  assert.equal(at.subtotalCents, 10000);
  assert.equal(at.discountCents, 1000);

  const halfUp = store.createCart('alice', { name: 'Half up', lines: [{ sku: 'a', price: '100.05', quantity: 1 }] });
  assert.equal(halfUp.subtotalCents, 10005);
  assert.equal(halfUp.discountCents, 1001);
});

test('an empty cart has all-zero totals and lineCount 0', () => {
  const store = freshStore();
  const cart = store.createCart('alice', { name: 'Empty cart' });
  assert.equal(cart.lineCount, 0);
  assert.equal(cart.subtotalCents, 0);
  assert.equal(cart.discountCents, 0);
  assert.equal(cart.totalCents, 0);
  assert.deepEqual(cart.lines, []);
});

test('client-supplied money fields on the cart and its lines are ignored', () => {
  const store = freshStore();
  const cart = store.createCart('alice', {
    name: 'Ignore totals',
    totalCents: 1,
    lines: [{ sku: 'a', price: '10.00', quantity: 1, lineTotalCents: 999999, unitPriceCents: 1 }]
  });
  assert.equal(cart.lines[0].unitPriceCents, 1000);
  assert.equal(cart.lines[0].lineTotalCents, 1000);
  assert.equal(cart.totalCents, 1000);
});

test('a non-array lines value is rejected with 422', () => {
  const store = freshStore();
  assertHttpError(() => store.createCart('alice', { name: 'Bad lines', lines: 'oops' }), 422, 'Invalid lines.');
});

test('a mutated returned cart does not change what getCart returns', () => {
  const store = freshStore();
  const cart = store.createCart('alice', { name: 'Isolation', lines: [{ sku: 'a', price: '1.00', quantity: 1 }] });
  cart.name = 'Mutated';
  cart.lines[0].quantity = 999;

  const fetched = store.getCart(cart.id);
  assert.equal(fetched.name, 'Isolation');
  assert.equal(fetched.lines[0].quantity, 1);
});

test('two stores from createCartStore are independent', () => {
  const storeA = freshStore();
  const storeB = freshStore();
  storeA.createCart('alice', { name: 'Store A cart' });
  const bCart = storeB.createCart('alice', { name: 'Store B cart' });
  assert.equal(bCart.id, 'C-0001');
  assert.equal(storeB.listCarts().length, 1);
  assert.equal(storeA.listCarts().length, 1);
});

test('listCarts returns carts ordered by id ascending', () => {
  const store = freshStore();
  const c1 = store.createCart('alice', { name: 'First' });
  const c2 = store.createCart('alice', { name: 'Second' });
  const c3 = store.createCart('alice', { name: 'Third' });
  assert.deepEqual(store.listCarts().map((c) => c.id), [c1.id, c2.id, c3.id]);
});

test('getCart returns undefined for an unknown id', () => {
  const store = freshStore();
  assert.equal(store.getCart('C-9999'), undefined);
});

test('deleteCart removes an archived cart owned by the caller; an unknown id gives 404', () => {
  const store = freshStore();
  const owner = { user: 'alice', role: 'shopper' };
  const cart = store.createCart('alice', { name: 'To delete' });

  assertHttpError(() => store.deleteCart(owner, 'C-9999'), 404, 'Cart not found.');

  store._setStatus(cart.id, 'archived');
  store.deleteCart(owner, cart.id);
  assert.equal(store.getCart(cart.id), undefined);
});
