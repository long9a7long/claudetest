'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');

const { createApp } = require('../server.js');

const FIXED_NOW = Date.parse('2026-02-01T09:00:00.000Z');

function buildApp() {
  return createApp({ now: () => FIXED_NOW });
}

function headers(user, role) {
  const h = {};
  if (user !== undefined) h['X-User'] = user;
  if (role !== undefined) h['X-Role'] = role;
  return h;
}

const SHOPPER = headers('alice', 'shopper');
const SHOPPER2 = headers('bob', 'shopper');
const MANAGER = headers('mgr', 'manager');

// ---------- identity ----------

test('every /api/carts route returns 403 Forbidden without a known identity', async () => {
  const app = buildApp();
  const cases = [
    { method: 'get', url: '/api/carts', headers: {} },
    { method: 'get', url: '/api/carts', headers: headers('alice') },
    { method: 'get', url: '/api/carts', headers: headers('alice', 'admin') },
    { method: 'get', url: '/api/carts', headers: headers(undefined, 'shopper') },
    { method: 'post', url: '/api/carts', headers: {} },
    { method: 'post', url: '/api/carts', headers: headers('alice', 'admin') },
    { method: 'get', url: '/api/carts/summary', headers: {} },
    { method: 'get', url: '/api/carts/summary', headers: headers('alice', 'admin') },
    { method: 'get', url: '/api/carts/C-0001', headers: {} },
    { method: 'get', url: '/api/carts/C-0001', headers: headers('alice', 'admin') },
    { method: 'get', url: '/api/carts/x', headers: {} },
  ];

  for (const c of cases) {
    const res = await request(app)[c.method](c.url).set(c.headers);
    assert.equal(res.status, 403, `${c.method.toUpperCase()} ${c.url} with ${JSON.stringify(c.headers)}`);
    assert.deepEqual(res.body, { error: 'Forbidden.' });
  }
});

// ---------- create ----------

test('POST /api/carts as a shopper returns 201 with sequential ids and zero totals', async () => {
  const app = buildApp();
  const res1 = await request(app).post('/api/carts').set(SHOPPER).send({ name: 'Weekly' });
  assert.equal(res1.status, 201);
  assert.equal(res1.body.id, 'C-0001');
  assert.equal(res1.body.status, 'active');
  assert.deepEqual(res1.body.lines, []);
  assert.equal(res1.body.lineCount, 0);
  assert.equal(res1.body.subtotalCents, 0);
  assert.equal(res1.body.discountCents, 0);
  assert.equal(res1.body.totalCents, 0);
  assert.equal(res1.body.owner, 'alice');

  const res2 = await request(app).post('/api/carts').set(SHOPPER).send({ name: 'Monthly' });
  assert.equal(res2.status, 201);
  assert.equal(res2.body.id, 'C-0002');
});

test('POST /api/carts rejects a too-short name with 422', async () => {
  const app = buildApp();
  const res = await request(app).post('/api/carts').set(SHOPPER).send({ name: 'ab' });
  assert.equal(res.status, 422);
  assert.deepEqual(res.body, { error: 'Name must be 3 to 40 characters.' });
});

test('POST /api/carts rejects a duplicate name (case-insensitive) for the same owner with 409', async () => {
  const app = buildApp();
  await request(app).post('/api/carts').set(SHOPPER).send({ name: 'Weekly' });
  const dup = await request(app).post('/api/carts').set(SHOPPER).send({ name: 'WEEKLY' });
  assert.equal(dup.status, 409);
  assert.deepEqual(dup.body, { error: 'You already have a cart with that name.' });

  const otherUser = await request(app).post('/api/carts').set(SHOPPER2).send({ name: 'Weekly' });
  assert.equal(otherUser.status, 201);
});

test('the 11th active cart POST for one shopper returns 409 Active cart limit reached', async () => {
  const app = buildApp();
  for (let i = 1; i <= 10; i += 1) {
    const res = await request(app).post('/api/carts').set(SHOPPER).send({ name: 'Cart ' + i });
    assert.equal(res.status, 201);
  }
  const eleventh = await request(app).post('/api/carts').set(SHOPPER).send({ name: 'Cart 11' });
  assert.equal(eleventh.status, 409);
  assert.deepEqual(eleventh.body, { error: 'Active cart limit reached (10).' });

  const otherUser = await request(app).post('/api/carts').set(SHOPPER2).send({ name: 'Still Fine' });
  assert.equal(otherUser.status, 201);
});

test('client-supplied money fields, id, owner and status on POST are ignored', async () => {
  const app = buildApp();
  const res = await request(app).post('/api/carts').set(SHOPPER).send({
    name: 'Priced',
    lines: [{ sku: 'ABC', price: '10.00', quantity: 2 }],
    id: 'C-9999',
    owner: 'someone-else',
    status: 'archived',
    subtotalCents: 999999,
    discountCents: 999999,
    totalCents: 999999,
  });
  assert.equal(res.status, 201);
  assert.equal(res.body.id, 'C-0001');
  assert.equal(res.body.owner, 'alice');
  assert.equal(res.body.status, 'active');
  assert.equal(res.body.subtotalCents, 2000);
  assert.equal(res.body.totalCents, 2000);
});

// ---------- list ----------

test('GET /api/carts is ordered by id ascending, scoped to the shopper and open to the manager', async () => {
  const app = buildApp();
  const a1 = await request(app).post('/api/carts').set(SHOPPER).send({ name: 'Alice One' });
  const b1 = await request(app).post('/api/carts').set(SHOPPER2).send({ name: 'Bob One' });
  const a2 = await request(app).post('/api/carts').set(SHOPPER).send({ name: 'Alice Two' });

  const shopperView = await request(app).get('/api/carts').set(SHOPPER);
  assert.equal(shopperView.status, 200);
  assert.deepEqual(shopperView.body.carts.map((c) => c.id), [a1.body.id, a2.body.id]);

  const managerView = await request(app).get('/api/carts').set(MANAGER);
  assert.equal(managerView.status, 200);
  assert.deepEqual(managerView.body.carts.map((c) => c.id), [a1.body.id, b1.body.id, a2.body.id]);
});

test('GET /api/carts?status=bogus returns 422 Invalid status filter.', async () => {
  const app = buildApp();
  const res = await request(app).get('/api/carts').query({ status: 'bogus' }).set(SHOPPER);
  assert.equal(res.status, 422);
  assert.deepEqual(res.body, { error: 'Invalid status filter.' });
});

test('GET /api/carts defaults to active and honors status=all/archived', async () => {
  const app = buildApp();
  const created = await request(app).post('/api/carts').set(SHOPPER).send({ name: 'To Archive' });

  const defaultList = await request(app).get('/api/carts').set(SHOPPER);
  assert.deepEqual(defaultList.body.carts.map((c) => c.id), [created.body.id]);

  const allList = await request(app).get('/api/carts').query({ status: 'all' }).set(SHOPPER);
  assert.deepEqual(allList.body.carts.map((c) => c.id), [created.body.id]);

  const archivedList = await request(app).get('/api/carts').query({ status: 'archived' }).set(SHOPPER);
  assert.deepEqual(archivedList.body.carts, []);
});

// ---------- summary ----------

test('GET /api/carts/summary returns 200 for a manager and 403 for a shopper', async () => {
  const app = buildApp();
  await request(app).post('/api/carts').set(SHOPPER).send({
    name: 'Priced',
    lines: [{ sku: 'ABC', price: '50.00', quantity: 1 }],
  });
  await request(app).post('/api/carts').set(SHOPPER2).send({ name: 'Plain' });

  const managerRes = await request(app).get('/api/carts/summary').set(MANAGER);
  assert.equal(managerRes.status, 200);
  assert.equal(managerRes.body.totalCarts, 2);
  assert.equal(managerRes.body.activeCarts, 2);
  assert.equal(managerRes.body.archivedCarts, 0);
  assert.equal(managerRes.body.sharedCarts, 0);
  assert.equal(managerRes.body.totalValueCents, 5000);

  const shopperRes = await request(app).get('/api/carts/summary').set(SHOPPER);
  assert.equal(shopperRes.status, 403);
  assert.deepEqual(shopperRes.body, { error: 'Only a manager can do that.' });
});

test('GET /api/carts/summary is not captured by the :id route', async () => {
  const app = buildApp();
  const res = await request(app).get('/api/carts/summary').set(MANAGER);
  assert.equal(res.status, 200);
  assert.ok(!('error' in res.body));
});

// ---------- read ----------

test('GET /api/carts/:id is visible to the owner and to a manager', async () => {
  const app = buildApp();
  const created = await request(app).post('/api/carts').set(SHOPPER).send({ name: 'Readable' });

  const ownerRes = await request(app).get(`/api/carts/${created.body.id}`).set(SHOPPER);
  assert.equal(ownerRes.status, 200);
  assert.equal(ownerRes.body.id, created.body.id);

  const managerRes = await request(app).get(`/api/carts/${created.body.id}`).set(MANAGER);
  assert.equal(managerRes.status, 200);
  assert.equal(managerRes.body.id, created.body.id);
});

test('GET /api/carts/C-9999 returns 404 Cart not found.', async () => {
  const app = buildApp();
  const res = await request(app).get('/api/carts/C-9999').set(SHOPPER);
  assert.equal(res.status, 404);
  assert.deepEqual(res.body, { error: 'Cart not found.' });
});

test('GET /api/carts/:id for another shopper unshared cart returns 404 Cart not found.', async () => {
  const app = buildApp();
  const created = await request(app).post('/api/carts').set(SHOPPER).send({ name: 'Private' });
  const res = await request(app).get(`/api/carts/${created.body.id}`).set(SHOPPER2);
  assert.equal(res.status, 404);
  assert.deepEqual(res.body, { error: 'Cart not found.' });
});

// ---------- totals sanity ----------

test('discount boundaries on create: 99.99 none, 100.00 full, 100.05 half-up', async () => {
  const app = buildApp();
  const under = await request(app).post('/api/carts').set(SHOPPER).send({
    name: 'Under', lines: [{ sku: 'A', price: '99.99', quantity: 1 }],
  });
  assert.equal(under.body.subtotalCents, 9999);
  assert.equal(under.body.discountCents, 0);
  assert.equal(under.body.totalCents, 9999);

  const at = await request(app).post('/api/carts').set(SHOPPER).send({
    name: 'AtThreshold', lines: [{ sku: 'A', price: '100.00', quantity: 1 }],
  });
  assert.equal(at.body.subtotalCents, 10000);
  assert.equal(at.body.discountCents, 1000);
  assert.equal(at.body.totalCents, 9000);

  const halfUp = await request(app).post('/api/carts').set(SHOPPER).send({
    name: 'HalfUp', lines: [{ sku: 'A', price: '100.05', quantity: 1 }],
  });
  assert.equal(halfUp.body.subtotalCents, 10005);
  assert.equal(halfUp.body.discountCents, 1001);
  assert.equal(halfUp.body.totalCents, 9004);
});

// ---------- error shape ----------

test('every error body across routes has exactly one key, error', async () => {
  const app = buildApp();
  const responses = await Promise.all([
    request(app).get('/api/carts'),
    request(app).post('/api/carts').set(SHOPPER).send({ name: 'ab' }),
    request(app).get('/api/carts/summary').set(SHOPPER),
    request(app).get('/api/carts/C-9999').set(SHOPPER),
    request(app).get('/api/carts').query({ status: 'bogus' }).set(SHOPPER),
  ]);
  for (const res of responses) {
    assert.ok(res.status >= 400);
    assert.deepEqual(Object.keys(res.body), ['error']);
  }
});

test('malformed JSON body returns a single-field JSON error, not an HTML page', async () => {
  const app = buildApp();
  const res = await request(app)
    .post('/api/carts')
    .set(SHOPPER)
    .set('Content-Type', 'application/json')
    .send('{not valid json');
  assert.equal(res.status, 422);
  assert.deepEqual(Object.keys(res.body), ['error']);
  assert.match(res.headers['content-type'], /application\/json/);
});

// ---------- regression ----------

test('existing quotes API keeps working through createApp', async () => {
  const app = buildApp();
  const res = await request(app).get('/api/quotes').set('X-Role', 'shopper');
  assert.equal(res.status, 200);
  assert.ok(Array.isArray(res.body.quotes));
});

test('static serving and 404 fallback keep working through createApp', async () => {
  const app = buildApp();
  const home = await request(app).get('/');
  assert.equal(home.status, 200);

  const missing = await request(app).get('/no-such-file.html');
  assert.equal(missing.status, 404);
});
