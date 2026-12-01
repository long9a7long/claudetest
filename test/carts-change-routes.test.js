'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');

const { createApp } = require('../server.js');

function headers(user, role) {
  const h = {};
  if (user !== undefined) h['X-User'] = user;
  if (role !== undefined) h['X-Role'] = role;
  return h;
}

const SHOPPER = headers('alice', 'shopper');
const OTHER_SHOPPER = headers('bob', 'shopper');
const MANAGER = headers('mgr', 'manager');

function buildClock(startIso) {
  let t = Date.parse(startIso);
  return {
    now: () => t,
    advance(ms) {
      t += ms === undefined ? 1000 : ms;
    }
  };
}

function buildApp(clock) {
  return createApp({ now: clock.now });
}

async function createCart(app, who, name, lines) {
  const res = await request(app).post('/api/carts').set(who).send({ name, lines });
  assert.equal(res.status, 201);
  return res.body;
}

function assertSingleErrorKey(body) {
  assert.deepEqual(Object.keys(body), ['error']);
}

// ---------- rename ----------

test('PATCH /api/carts/:id renames as the owner, returns 200 with newer updatedAt and unchanged createdAt', async () => {
  const clock = buildClock('2026-03-01T09:00:00.000Z');
  const app = buildApp(clock);
  const cart = await createCart(app, SHOPPER, 'Weekly');

  clock.advance();
  const res = await request(app).patch(`/api/carts/${cart.id}`).set(SHOPPER).send({ name: 'Monthly' });

  assert.equal(res.status, 200);
  assert.equal(res.body.name, 'Monthly');
  assert.equal(res.body.createdAt, cart.createdAt);
  assert.ok(Date.parse(res.body.updatedAt) > Date.parse(cart.updatedAt));
});

test('PATCH /api/carts/:id allows renaming to the cart\'s own name or a case variant', async () => {
  const clock = buildClock('2026-03-01T09:00:00.000Z');
  const app = buildApp(clock);
  const cart = await createCart(app, SHOPPER, 'Weekly');

  const same = await request(app).patch(`/api/carts/${cart.id}`).set(SHOPPER).send({ name: 'Weekly' });
  assert.equal(same.status, 200);

  const caseVariant = await request(app).patch(`/api/carts/${cart.id}`).set(SHOPPER).send({ name: 'WEEKLY' });
  assert.equal(caseVariant.status, 200);
  assert.equal(caseVariant.body.name, 'WEEKLY');
});

// ---------- replace lines ----------

test('PUT /api/carts/:id/lines returns the whole cart with recomputed totals', async () => {
  const clock = buildClock('2026-03-01T09:00:00.000Z');
  const app = buildApp(clock);
  const cart = await createCart(app, SHOPPER, 'Totals');

  const noDiscount = await request(app)
    .put(`/api/carts/${cart.id}/lines`)
    .set(SHOPPER)
    .send({ lines: [{ sku: 'A', price: '99.99', quantity: 1 }] });
  assert.equal(noDiscount.status, 200);
  assert.equal(noDiscount.body.subtotalCents, 9999);
  assert.equal(noDiscount.body.discountCents, 0);
  assert.equal(noDiscount.body.totalCents, 9999);

  const atThreshold = await request(app)
    .put(`/api/carts/${cart.id}/lines`)
    .set(SHOPPER)
    .send({ lines: [{ sku: 'A', price: '100.00', quantity: 1 }] });
  assert.equal(atThreshold.status, 200);
  assert.equal(atThreshold.body.subtotalCents, 10000);
  assert.equal(atThreshold.body.discountCents, 1000);
  assert.equal(atThreshold.body.totalCents, 9000);

  const halfUp = await request(app)
    .put(`/api/carts/${cart.id}/lines`)
    .set(SHOPPER)
    .send({ lines: [{ sku: 'A', price: '100.05', quantity: 1 }] });
  assert.equal(halfUp.status, 200);
  assert.equal(halfUp.body.discountCents, 1001);
});

test('PUT /api/carts/:id/lines merges same-SKU lines and rejects more than 25 lines', async () => {
  const clock = buildClock('2026-03-01T09:00:00.000Z');
  const app = buildApp(clock);
  const cart = await createCart(app, SHOPPER, 'Merge');

  const merged = await request(app)
    .put(`/api/carts/${cart.id}/lines`)
    .set(SHOPPER)
    .send({ lines: [
      { sku: 'abc', price: '10.00', quantity: 2 },
      { sku: 'ABC', price: '10.00', quantity: 3 }
    ] });
  assert.equal(merged.status, 200);
  assert.equal(merged.body.lines.length, 1);
  assert.equal(merged.body.lines[0].sku, 'ABC');
  assert.equal(merged.body.lines[0].quantity, 5);

  const tooMany = Array.from({ length: 26 }, (_, i) => ({ sku: `S${i}`, price: '1.00', quantity: 1 }));
  const rejected = await request(app)
    .put(`/api/carts/${cart.id}/lines`)
    .set(SHOPPER)
    .send({ lines: tooMany });
  assert.equal(rejected.status, 422);
  assert.deepEqual(rejected.body, { error: 'A cart holds at most 25 lines.' });
});

test('client-supplied money fields on PUT lines are ignored', async () => {
  const clock = buildClock('2026-03-01T09:00:00.000Z');
  const app = buildApp(clock);
  const cart = await createCart(app, SHOPPER, 'NoCheat');

  const res = await request(app)
    .put(`/api/carts/${cart.id}/lines`)
    .set(SHOPPER)
    .send({
      lines: [{ sku: 'A', price: '10.00', quantity: 1, lineTotalCents: 1 }],
      subtotalCents: 1,
      discountCents: 999,
      totalCents: 1
    });
  assert.equal(res.status, 200);
  assert.equal(res.body.subtotalCents, 1000);
  assert.equal(res.body.discountCents, 0);
  assert.equal(res.body.totalCents, 1000);
});

// ---------- non-owner 403s ----------

test('a manager and a user of a shared cart each get 403 on every change route', async () => {
  const clock = buildClock('2026-03-01T09:00:00.000Z');
  const app = buildApp(clock);
  const cart = await createCart(app, SHOPPER, 'Guarded');
  await request(app).post(`/api/carts/${cart.id}/share`).set(SHOPPER);

  const routes = [
    { method: 'patch', url: `/api/carts/${cart.id}`, body: { name: 'New Name' } },
    { method: 'put', url: `/api/carts/${cart.id}/lines`, body: { lines: [] } },
    { method: 'post', url: `/api/carts/${cart.id}/archive` },
    { method: 'post', url: `/api/carts/${cart.id}/restore` },
    { method: 'delete', url: `/api/carts/${cart.id}` },
    { method: 'post', url: `/api/carts/${cart.id}/duplicate` },
    { method: 'post', url: `/api/carts/${cart.id}/share` },
    { method: 'post', url: `/api/carts/${cart.id}/unshare` }
  ];

  for (const caller of [MANAGER, OTHER_SHOPPER]) {
    for (const route of routes) {
      const req = request(app)[route.method](route.url).set(caller);
      const res = route.body ? await req.send(route.body) : await req;
      assert.equal(res.status, 403, `${route.method.toUpperCase()} ${route.url} as ${caller['X-User']}`);
      assert.deepEqual(res.body, { error: 'Only the owner can change a cart.' });
    }
  }
});

test('a shopper with no read access gets 404, not 403, revealing nothing about the cart', async () => {
  const clock = buildClock('2026-03-01T09:00:00.000Z');
  const app = buildApp(clock);
  const cart = await createCart(app, SHOPPER, 'Hidden');

  const res = await request(app).patch(`/api/carts/${cart.id}`).set(OTHER_SHOPPER).send({ name: 'x' });
  assert.equal(res.status, 404);
  assert.deepEqual(res.body, { error: 'Cart not found.' });
});

// ---------- archived cart conflicts ----------

test('PATCH and PUT lines on an archived cart return 409 Cart is archived.', async () => {
  const clock = buildClock('2026-03-01T09:00:00.000Z');
  const app = buildApp(clock);
  const cart = await createCart(app, SHOPPER, 'ToArchive');
  await request(app).post(`/api/carts/${cart.id}/archive`).set(SHOPPER);

  const patchRes = await request(app).patch(`/api/carts/${cart.id}`).set(SHOPPER).send({ name: 'Renamed' });
  assert.equal(patchRes.status, 409);
  assert.deepEqual(patchRes.body, { error: 'Cart is archived.' });

  const putRes = await request(app).put(`/api/carts/${cart.id}/lines`).set(SHOPPER).send({ lines: [] });
  assert.equal(putRes.status, 409);
  assert.deepEqual(putRes.body, { error: 'Cart is archived.' });
});

test('POST share on an archived cart returns 409 Cart is archived.', async () => {
  const clock = buildClock('2026-03-01T09:00:00.000Z');
  const app = buildApp(clock);
  const cart = await createCart(app, SHOPPER, 'ArchivedShare');
  await request(app).post(`/api/carts/${cart.id}/archive`).set(SHOPPER);

  const res = await request(app).post(`/api/carts/${cart.id}/share`).set(SHOPPER);
  assert.equal(res.status, 409);
  assert.deepEqual(res.body, { error: 'Cart is archived.' });
});

// ---------- archive / restore ----------

test('POST archive sets status archived with a non-null archivedAt; a second archive returns 409', async () => {
  const clock = buildClock('2026-03-01T09:00:00.000Z');
  const app = buildApp(clock);
  const cart = await createCart(app, SHOPPER, 'Archive Me');

  const res = await request(app).post(`/api/carts/${cart.id}/archive`).set(SHOPPER);
  assert.equal(res.status, 200);
  assert.equal(res.body.status, 'archived');
  assert.ok(res.body.archivedAt);

  const again = await request(app).post(`/api/carts/${cart.id}/archive`).set(SHOPPER);
  assert.equal(again.status, 409);
  assert.deepEqual(again.body, { error: 'Cart is already archived.' });
});

test('POST restore on an active cart returns 409 Cart is not archived.', async () => {
  const clock = buildClock('2026-03-01T09:00:00.000Z');
  const app = buildApp(clock);
  const cart = await createCart(app, SHOPPER, 'Active One');

  const res = await request(app).post(`/api/carts/${cart.id}/restore`).set(SHOPPER);
  assert.equal(res.status, 409);
  assert.deepEqual(res.body, { error: 'Cart is not archived.' });
});

test('restore clears archivedAt, and clashes with name or the active limit return 409', async () => {
  const clock = buildClock('2026-03-01T09:00:00.000Z');
  const app = buildApp(clock);
  const archived = await createCart(app, SHOPPER, 'ClashTarget');
  await request(app).post(`/api/carts/${archived.id}/archive`).set(SHOPPER);

  await createCart(app, SHOPPER, 'ClashTarget');
  const clashRes = await request(app).post(`/api/carts/${archived.id}/restore`).set(SHOPPER);
  assert.equal(clashRes.status, 409);
  assert.deepEqual(clashRes.body, { error: 'You already have a cart with that name.' });

  // exercise the active-limit 409 on restore, independent from the name clash
  const limitArchived = await createCart(app, SHOPPER, 'LimitTarget');
  await request(app).post(`/api/carts/${limitArchived.id}/archive`).set(SHOPPER);
  for (let i = 0; i < 9; i += 1) {
    await createCart(app, SHOPPER, `Filler ${i}`);
  }
  const limitRes = await request(app).post(`/api/carts/${limitArchived.id}/restore`).set(SHOPPER);
  assert.equal(limitRes.status, 409);
  assert.deepEqual(limitRes.body, { error: 'Active cart limit reached (10).' });

  // a clean restore succeeds and clears archivedAt (a fresh owner, unaffected by alice's limit)
  const cleanOwner = headers('carol', 'shopper');
  const clean = await createCart(app, cleanOwner, 'CleanRestore');
  await request(app).post(`/api/carts/${clean.id}/archive`).set(cleanOwner);
  const restored = await request(app).post(`/api/carts/${clean.id}/restore`).set(cleanOwner);
  assert.equal(restored.status, 200);
  assert.equal(restored.body.status, 'active');
  assert.equal(restored.body.archivedAt, null);
});

// ---------- delete ----------

test('DELETE on an archived cart returns 204 with an empty body, and a following GET 404s', async () => {
  const clock = buildClock('2026-03-01T09:00:00.000Z');
  const app = buildApp(clock);
  const cart = await createCart(app, SHOPPER, 'Doomed');
  await request(app).post(`/api/carts/${cart.id}/archive`).set(SHOPPER);

  const del = await request(app).delete(`/api/carts/${cart.id}`).set(SHOPPER);
  assert.equal(del.status, 204);
  assert.equal(del.text, '');

  const getRes = await request(app).get(`/api/carts/${cart.id}`).set(SHOPPER);
  assert.equal(getRes.status, 404);
});

test('DELETE on an active cart returns 409 Archive the cart before deleting it.', async () => {
  const clock = buildClock('2026-03-01T09:00:00.000Z');
  const app = buildApp(clock);
  const cart = await createCart(app, SHOPPER, 'StillActive');

  const res = await request(app).delete(`/api/carts/${cart.id}`).set(SHOPPER);
  assert.equal(res.status, 409);
  assert.deepEqual(res.body, { error: 'Archive the cart before deleting it.' });
});

test('after a delete, the next created cart gets a new id that is never reused', async () => {
  const clock = buildClock('2026-03-01T09:00:00.000Z');
  const app = buildApp(clock);
  const cart = await createCart(app, SHOPPER, 'Temp');
  await request(app).post(`/api/carts/${cart.id}/archive`).set(SHOPPER);
  await request(app).delete(`/api/carts/${cart.id}`).set(SHOPPER);

  const next = await createCart(app, SHOPPER, 'Next');
  assert.notEqual(next.id, cart.id);
});

// ---------- sharing ----------

test('after share a different shopper can GET the cart; unshare and archive both revert that to 404', async () => {
  const clock = buildClock('2026-03-01T09:00:00.000Z');
  const app = buildApp(clock);
  const cart = await createCart(app, SHOPPER, 'ShareMe');

  const shareRes = await request(app).post(`/api/carts/${cart.id}/share`).set(SHOPPER);
  assert.equal(shareRes.status, 200);
  assert.equal(shareRes.body.shared, true);

  const seenByOther = await request(app).get(`/api/carts/${cart.id}`).set(OTHER_SHOPPER);
  assert.equal(seenByOther.status, 200);

  const unshareRes = await request(app).post(`/api/carts/${cart.id}/unshare`).set(SHOPPER);
  assert.equal(unshareRes.status, 200);
  assert.equal(unshareRes.body.shared, false);

  const hiddenAfterUnshare = await request(app).get(`/api/carts/${cart.id}`).set(OTHER_SHOPPER);
  assert.equal(hiddenAfterUnshare.status, 404);

  await request(app).post(`/api/carts/${cart.id}/share`).set(SHOPPER);
  await request(app).post(`/api/carts/${cart.id}/archive`).set(SHOPPER);
  const hiddenAfterArchive = await request(app).get(`/api/carts/${cart.id}`).set(OTHER_SHOPPER);
  assert.equal(hiddenAfterArchive.status, 404);
});

// ---------- duplicate ----------

test('POST duplicate returns 201 with a new id and the same lines as the source', async () => {
  const clock = buildClock('2026-03-01T09:00:00.000Z');
  const app = buildApp(clock);
  const cart = await createCart(app, SHOPPER, 'Source', [{ sku: 'A', price: '5.00', quantity: 2 }]);

  const res = await request(app).post(`/api/carts/${cart.id}/duplicate`).set(SHOPPER);
  assert.equal(res.status, 201);
  assert.notEqual(res.body.id, cart.id);
  assert.equal(res.body.name, 'Source (copy)');
  assert.equal(res.body.shared, false);
  assert.equal(res.body.status, 'active');
  assert.deepEqual(res.body.lines, cart.lines);

  const historyRes = await request(app).get(`/api/carts/${res.body.id}/history`).set(SHOPPER);
  assert.equal(historyRes.status, 200);
  assert.equal(historyRes.body.history.length, 1);
  assert.equal(historyRes.body.history[0].action, 'created');
});

test('duplicate with a taken copy name, or at the active limit, returns the create-style 409s', async () => {
  const clock = buildClock('2026-03-01T09:00:00.000Z');
  const app = buildApp(clock);
  const cart = await createCart(app, SHOPPER, 'Clone');
  await createCart(app, SHOPPER, 'Clone (copy)');

  const clashRes = await request(app).post(`/api/carts/${cart.id}/duplicate`).set(SHOPPER);
  assert.equal(clashRes.status, 409);
  assert.deepEqual(clashRes.body, { error: 'You already have a cart with that name.' });

  const limitCart = await createCart(app, SHOPPER, 'LimitSource');
  for (let i = 0; i < 7; i += 1) {
    await createCart(app, SHOPPER, `Padding ${i}`);
  }
  const limitRes = await request(app).post(`/api/carts/${limitCart.id}/duplicate`).set(SHOPPER);
  assert.equal(limitRes.status, 409);
  assert.deepEqual(limitRes.body, { error: 'Active cart limit reached (10).' });
});

// ---------- history ----------

test('GET history returns entries oldest first including a created entry, for the owner and a manager', async () => {
  const clock = buildClock('2026-03-01T09:00:00.000Z');
  const app = buildApp(clock);
  const cart = await createCart(app, SHOPPER, 'Historic');
  clock.advance();
  await request(app).patch(`/api/carts/${cart.id}`).set(SHOPPER).send({ name: 'Historic Two' });

  const ownerRes = await request(app).get(`/api/carts/${cart.id}/history`).set(SHOPPER);
  assert.equal(ownerRes.status, 200);
  assert.equal(ownerRes.body.history.length, 2);
  assert.equal(ownerRes.body.history[0].action, 'created');
  assert.equal(ownerRes.body.history[1].action, 'renamed');

  const managerRes = await request(app).get(`/api/carts/${cart.id}/history`).set(MANAGER);
  assert.equal(managerRes.status, 200);
  assert.equal(managerRes.body.history.length, 2);
});

test('GET history returns 404 for a non-owner shopper, with or without sharing, and for an unknown id', async () => {
  const clock = buildClock('2026-03-01T09:00:00.000Z');
  const app = buildApp(clock);
  const cart = await createCart(app, SHOPPER, 'Private');

  const unshared = await request(app).get(`/api/carts/${cart.id}/history`).set(OTHER_SHOPPER);
  assert.equal(unshared.status, 404);
  assert.deepEqual(unshared.body, { error: 'Cart not found.' });

  await request(app).post(`/api/carts/${cart.id}/share`).set(SHOPPER);
  const sharedButNotOwner = await request(app).get(`/api/carts/${cart.id}/history`).set(OTHER_SHOPPER);
  assert.equal(sharedButNotOwner.status, 404);
  assert.deepEqual(sharedButNotOwner.body, { error: 'Cart not found.' });

  const unknown = await request(app).get('/api/carts/C-9999/history').set(SHOPPER);
  assert.equal(unknown.status, 404);
  assert.deepEqual(unknown.body, { error: 'Cart not found.' });
});

test('every change is visible afterwards in history, in the order the requests were made', async () => {
  const clock = buildClock('2026-03-01T09:00:00.000Z');
  const app = buildApp(clock);
  const cart = await createCart(app, SHOPPER, 'Sequenced');

  clock.advance();
  await request(app).patch(`/api/carts/${cart.id}`).set(SHOPPER).send({ name: 'Sequenced Renamed' });
  clock.advance();
  await request(app).put(`/api/carts/${cart.id}/lines`).set(SHOPPER).send({ lines: [{ sku: 'A', price: '1.00', quantity: 1 }] });
  clock.advance();
  await request(app).post(`/api/carts/${cart.id}/share`).set(SHOPPER);
  clock.advance();
  await request(app).post(`/api/carts/${cart.id}/unshare`).set(SHOPPER);
  clock.advance();
  await request(app).post(`/api/carts/${cart.id}/archive`).set(SHOPPER);
  clock.advance();
  await request(app).post(`/api/carts/${cart.id}/restore`).set(SHOPPER);

  const res = await request(app).get(`/api/carts/${cart.id}/history`).set(SHOPPER);
  assert.equal(res.status, 200);
  const actions = res.body.history.map((e) => e.action);
  assert.deepEqual(actions, ['created', 'renamed', 'lines_replaced', 'shared', 'unshared', 'archived', 'restored']);

  const times = res.body.history.map((e) => Date.parse(e.at));
  for (let i = 1; i < times.length; i += 1) {
    assert.ok(times[i] >= times[i - 1]);
  }
});

// ---------- error shape ----------

test('every error response body has exactly one key, error', async () => {
  const clock = buildClock('2026-03-01T09:00:00.000Z');
  const app = buildApp(clock);
  const cart = await createCart(app, SHOPPER, 'ErrorShape');

  const forbidden = await request(app).patch(`/api/carts/${cart.id}`).set(OTHER_SHOPPER).send({ name: 'x' });
  assertSingleErrorKey(forbidden.body);

  const notFound = await request(app).get('/api/carts/C-9999').set(SHOPPER);
  assertSingleErrorKey(notFound.body);

  await request(app).post(`/api/carts/${cart.id}/archive`).set(SHOPPER);
  const conflict = await request(app).post(`/api/carts/${cart.id}/archive`).set(SHOPPER);
  assertSingleErrorKey(conflict.body);

  const other = await createCart(app, SHOPPER, 'ErrorShapeTwo');
  const invalid = await request(app).patch(`/api/carts/${other.id}`).set(SHOPPER).send({ name: 'x' });
  assertSingleErrorKey(invalid.body);
});
