'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const Calc = require('../public/calc.js');
const store = require('../quotes/store.js');

test.beforeEach(() => {
  store._reset();
});

test('createQuote stores integer-cent subtotal, discount and total', () => {
  const quote = store.createQuote({ price: '120.00', quantity: '1' }, 'test-user');
  assert.equal(quote.subtotal, 12000);
  assert.equal(quote.discount, 1200);
  assert.equal(quote.total, 10800);
  assert.ok(Number.isInteger(quote.subtotal));
  assert.ok(Number.isInteger(quote.discount));
  assert.ok(Number.isInteger(quote.total));
});

test('createQuote ignores a caller-supplied total and computes it server-side', () => {
  const quote = store.createQuote({ price: '120.00', quantity: '1', total: 1 }, 'alice');
  assert.equal(quote.total, 10800);
});

test('a new quote has status draft', () => {
  const quote = store.createQuote({ price: '120.00', quantity: '1' }, 'alice');
  assert.equal(quote.status, 'draft');
});

test('the first three created quotes get sequential ids and ids are never reused after withdrawal', () => {
  const q1 = store.createQuote({ price: '10.00', quantity: '1' }, 'bob');
  const q2 = store.createQuote({ price: '10.00', quantity: '1' }, 'bob');
  const q3 = store.createQuote({ price: '10.00', quantity: '1' }, 'bob');
  assert.equal(q1.id, 'Q-0001');
  assert.equal(q2.id, 'Q-0002');
  assert.equal(q3.id, 'Q-0003');

  store._setStatus(q1.id, 'withdrawn');
  const q4 = store.createQuote({ price: '10.00', quantity: '1' }, 'bob');
  assert.equal(q4.id, 'Q-0004');

  const allIds = [q1.id, q2.id, q3.id, q4.id];
  assert.equal(new Set(allIds).size, 4);
});

test('invalid price produces a 422 error whose message is the first calc.js validation message', () => {
  const expected = Calc.validateInputs('abc', '5').errors.price;
  assert.throws(
    () => store.createQuote({ price: 'abc', quantity: '5' }, 'alice'),
    (err) => err.status === 422 && err.message === expected
  );
});

test('invalid quantity produces a 422 error whose message is the first calc.js validation message', () => {
  const expected = Calc.validateInputs('10.00', '').errors.quantity;
  assert.throws(
    () => store.createQuote({ price: '10.00', quantity: '' }, 'alice'),
    (err) => err.status === 422 && err.message === expected
  );
});

test('when both price and quantity are invalid, the price message wins (first calc.js message)', () => {
  const validation = Calc.validateInputs('abc', '');
  assert.ok(validation.errors.price);
  assert.throws(
    () => store.createQuote({ price: 'abc', quantity: '' }, 'alice'),
    (err) => err.status === 422 && err.message === validation.errors.price
  );
});

test('a 21st open quote for the same owner fails with 409 and the open-quote-limit message', () => {
  for (let i = 0; i < 20; i += 1) {
    store.createQuote({ price: '10.00', quantity: '1' }, 'owner-a');
  }
  assert.equal(store.countOpenQuotes('owner-a'), 20);

  assert.throws(
    () => store.createQuote({ price: '10.00', quantity: '1' }, 'owner-a'),
    (err) => err.status === 409 && err.message === 'Open quote limit reached (20).'
  );

  // a different owner is unaffected by owner-a's limit
  const quote = store.createQuote({ price: '10.00', quantity: '1' }, 'owner-b');
  assert.equal(quote.status, 'draft');
});

test('approved, rejected and withdrawn quotes do not count toward the open-quote limit', () => {
  const ids = [];
  for (let i = 0; i < 20; i += 1) {
    ids.push(store.createQuote({ price: '10.00', quantity: '1' }, 'owner-c').id);
  }
  store._setStatus(ids[0], 'approved');
  store._setStatus(ids[1], 'rejected');
  store._setStatus(ids[2], 'withdrawn');

  assert.equal(store.countOpenQuotes('owner-c'), 17);

  const quote = store.createQuote({ price: '10.00', quantity: '1' }, 'owner-c');
  assert.equal(quote.status, 'draft');
});

test('updateQuote on a non-draft quote fails with 409 Quote is locked', () => {
  const quote = store.createQuote({ price: '10.00', quantity: '1' }, 'alice');
  store._setStatus(quote.id, 'submitted');

  assert.throws(
    () => store.updateQuote(quote.id, { price: '20.00' }, 'alice'),
    (err) => err.status === 409 && err.message === 'Quote is locked.'
  );
});

test("updateQuote on someone else's draft fails with 403", () => {
  const quote = store.createQuote({ price: '10.00', quantity: '1' }, 'alice');

  assert.throws(
    () => store.updateQuote(quote.id, { price: '20.00' }, 'mallory'),
    (err) => err.status === 403
  );
});

test('updateQuote on an unknown id fails with 404', () => {
  assert.throws(
    () => store.updateQuote('Q-9999', { price: '20.00' }, 'alice'),
    (err) => err.status === 404
  );
});

test('updateQuote by the owner recomputes totals and ignores a caller-supplied total', () => {
  const quote = store.createQuote({ price: '10.00', quantity: '1' }, 'alice');
  const updated = store.updateQuote(quote.id, { price: '200.00', quantity: '2', total: 1 }, 'alice');

  assert.equal(updated.subtotal, 40000);
  assert.equal(updated.discount, 4000);
  assert.equal(updated.total, 36000);
  assert.equal(updated.createdAt, quote.createdAt);
});

test('updateQuote re-validates inputs and fails with 422 on invalid input', () => {
  const quote = store.createQuote({ price: '10.00', quantity: '1' }, 'alice');
  assert.throws(
    () => store.updateQuote(quote.id, { price: 'not-a-number' }, 'alice'),
    (err) => err.status === 422
  );
});

test('returned quote objects are copies: mutating them does not affect the store', () => {
  const quote = store.createQuote({ price: '10.00', quantity: '1' }, 'alice');
  quote.total = 999999;
  quote.status = 'approved';

  const reread = store.getQuote(quote.id);
  assert.equal(reread.total, 1000);
  assert.equal(reread.status, 'draft');
});

test('listQuotes filters by owner and status', () => {
  store.createQuote({ price: '10.00', quantity: '1' }, 'alice');
  const bobQuote = store.createQuote({ price: '10.00', quantity: '1' }, 'bob');
  store._setStatus(bobQuote.id, 'submitted');

  assert.equal(store.listQuotes({ owner: 'alice' }).length, 1);
  assert.equal(store.listQuotes({ owner: 'bob', status: 'submitted' }).length, 1);
  assert.equal(store.listQuotes({ owner: 'bob', status: 'draft' }).length, 0);
});

test('createStore produces isolated instances', () => {
  const storeA = store.createStore();
  const storeB = store.createStore();
  storeA.createQuote({ price: '10.00', quantity: '1' }, 'alice');
  assert.equal(storeA.listQuotes({}).length, 1);
  assert.equal(storeB.listQuotes({}).length, 0);
});

test('updateQuote bumps updatedAt while leaving createdAt unchanged', () => {
  const times = ['2024-01-01T00:00:00.000Z', '2024-01-02T00:00:00.000Z'];
  let i = 0;
  const storeA = store.createStore({ clock: () => new Date(times[i++]) });
  const quote = storeA.createQuote({ price: '10.00', quantity: '1' }, 'alice');
  const updated = storeA.updateQuote(quote.id, { price: '20.00' }, 'alice');

  assert.equal(updated.createdAt, times[0]);
  assert.equal(updated.updatedAt, times[1]);
});

test('createStore accepts an injectable clock for deterministic timestamps', () => {
  const fixed = new Date('2024-01-01T00:00:00.000Z');
  const storeA = store.createStore({ clock: () => fixed });
  const quote = storeA.createQuote({ price: '10.00', quantity: '1' }, 'alice');
  assert.equal(quote.createdAt, fixed.toISOString());
  assert.equal(quote.updatedAt, fixed.toISOString());
});

test('quotes/store.js reuses calc.js and does not hardcode its own discount constants', () => {
  const source = fs.readFileSync(path.join(__dirname, '..', 'quotes', 'store.js'), 'utf8');
  assert.match(source, /require\(['"]\.\.\/public\/calc\.js['"]\)/);
  assert.doesNotMatch(source, /0\.1\b/);
  assert.doesNotMatch(source, /\b10000\b/);
  assert.doesNotMatch(source, /\b1000\b/);
  assert.doesNotMatch(source, /\*\s*10\s*%/);
});
