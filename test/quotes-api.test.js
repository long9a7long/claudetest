'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { start } = require('../server.js');
const quotesRouter = require('../quotes/routes.js');

let server;
let base;

test.beforeEach(async () => {
  quotesRouter._reset();
  server = start(0);
  await new Promise((resolve) => server.once('listening', resolve));
  base = `http://localhost:${server.address().port}`;
});

test.afterEach(async () => {
  await new Promise((resolve) => server.close(resolve));
});

function headers(role, user) {
  const h = {};
  if (role !== undefined) h[quotesRouter.ROLE_HEADER] = role;
  if (user !== undefined) h[quotesRouter.USER_HEADER] = user;
  return h;
}

async function createQuote(role, user, body) {
  return fetch(`${base}/api/quotes`, {
    method: 'POST',
    headers: { ...headers(role, user), 'Content-Type': 'application/json' },
    body: JSON.stringify(body || { price: '100.00', quantity: '10' }),
  });
}

test('no X-Role header returns 403 with exact body', async () => {
  const res = await fetch(`${base}/api/quotes`);
  assert.equal(res.status, 403);
  const body = await res.json();
  assert.deepEqual(body, { error: 'Forbidden.' });
});

test("X-Role 'admin' returns 403 with exact body", async () => {
  const res = await fetch(`${base}/api/quotes`, { headers: headers('admin') });
  assert.equal(res.status, 403);
  const body = await res.json();
  assert.deepEqual(body, { error: 'Forbidden.' });
});

test('GET /api/quotes/Q-9999 returns 404 Quote not found', async () => {
  const res = await fetch(`${base}/api/quotes/Q-9999`, { headers: headers('shopper') });
  assert.equal(res.status, 404);
  const body = await res.json();
  assert.deepEqual(body, { error: 'Quote not found.' });
});

test('POST as shopper with price and quantity returns 201 with server-computed totals', async () => {
  const res = await createQuote('shopper', 'alex', { price: '100.00', quantity: '10' });
  assert.equal(res.status, 201);
  const body = await res.json();
  assert.equal(body.id, 'Q-0001');
  assert.equal(body.status, 'draft');
  assert.equal(body.subtotal, 100000);
  assert.equal(body.discount, 10000);
  assert.equal(body.total, 90000);
});

test('a client-supplied total is ignored by the API', async () => {
  const res = await createQuote('shopper', 'alex', { price: '100.00', quantity: '10', total: 1 });
  assert.equal(res.status, 201);
  const body = await res.json();
  assert.equal(body.total, 90000);
});

test('POST with an invalid price returns 422 with only the error key', async () => {
  const res = await createQuote('shopper', 'alex', { price: 'not-a-number', quantity: '10' });
  assert.equal(res.status, 422);
  const body = await res.json();
  assert.deepEqual(Object.keys(body), ['error']);
});

test('shopper POSTing approve returns 403 Only a manager can do that', async () => {
  const createRes = await createQuote('shopper', 'alex');
  const quote = await createRes.json();

  const res = await fetch(`${base}/api/quotes/${quote.id}/approve`, {
    method: 'POST',
    headers: headers('shopper', 'alex'),
  });
  assert.equal(res.status, 403);
  const body = await res.json();
  assert.deepEqual(body, { error: 'Only a manager can do that.' });
});

test('a manager approving their own quote returns 403 You cannot decide your own quote', async () => {
  const createRes = await createQuote('shopper', 'alex');
  const quote = await createRes.json();

  await fetch(`${base}/api/quotes/${quote.id}/submit`, {
    method: 'POST',
    headers: headers('shopper', 'alex'),
  });

  const res = await fetch(`${base}/api/quotes/${quote.id}/approve`, {
    method: 'POST',
    headers: headers('manager', 'alex'),
  });
  assert.equal(res.status, 403);
  const body = await res.json();
  assert.deepEqual(body, { error: 'You cannot decide your own quote.' });
});

test('a different manager approving the quote succeeds', async () => {
  const createRes = await createQuote('shopper', 'alex');
  const quote = await createRes.json();

  await fetch(`${base}/api/quotes/${quote.id}/submit`, {
    method: 'POST',
    headers: headers('shopper', 'alex'),
  });

  const res = await fetch(`${base}/api/quotes/${quote.id}/approve`, {
    method: 'POST',
    headers: headers('manager', 'morgan'),
  });
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.status, 'approved');
});

test('submitting an already-approved quote returns 409 with the exact transition message', async () => {
  const createRes = await createQuote('shopper', 'alex');
  const quote = await createRes.json();

  await fetch(`${base}/api/quotes/${quote.id}/submit`, {
    method: 'POST',
    headers: headers('shopper', 'alex'),
  });
  await fetch(`${base}/api/quotes/${quote.id}/approve`, {
    method: 'POST',
    headers: headers('manager', 'morgan'),
  });

  const res = await fetch(`${base}/api/quotes/${quote.id}/submit`, {
    method: 'POST',
    headers: headers('shopper', 'alex'),
  });
  assert.equal(res.status, 409);
  const body = await res.json();
  assert.deepEqual(body, { error: 'Invalid transition from approved to submitted.' });
});

test('rejecting with a short reason returns 422, and a following GET still shows submitted with no extra audit entry', async () => {
  const createRes = await createQuote('shopper', 'alex');
  const quote = await createRes.json();

  await fetch(`${base}/api/quotes/${quote.id}/submit`, {
    method: 'POST',
    headers: headers('shopper', 'alex'),
  });

  const auditBefore = await fetch(`${base}/api/quotes/${quote.id}/audit`, { headers: headers('manager', 'morgan') });
  const entriesBefore = (await auditBefore.json()).entries;

  const res = await fetch(`${base}/api/quotes/${quote.id}/reject`, {
    method: 'POST',
    headers: { ...headers('manager', 'morgan'), 'Content-Type': 'application/json' },
    body: JSON.stringify({ reason: 'too short' }),
  });
  assert.equal(res.status, 422);
  const body = await res.json();
  assert.deepEqual(body, { error: 'Reason must be 10 to 200 characters.' });

  const getRes = await fetch(`${base}/api/quotes/${quote.id}`, { headers: headers('shopper', 'alex') });
  const getBody = await getRes.json();
  assert.equal(getBody.status, 'submitted');

  const auditAfter = await fetch(`${base}/api/quotes/${quote.id}/audit`, { headers: headers('manager', 'morgan') });
  const entriesAfter = (await auditAfter.json()).entries;
  assert.equal(entriesAfter.length, entriesBefore.length);
});

test('GET /:id/audit returns entries oldest first, starting with the creation-adjacent submit', async () => {
  const createRes = await createQuote('shopper', 'alex');
  const quote = await createRes.json();

  await fetch(`${base}/api/quotes/${quote.id}/submit`, {
    method: 'POST',
    headers: headers('shopper', 'alex'),
  });
  await fetch(`${base}/api/quotes/${quote.id}/approve`, {
    method: 'POST',
    headers: headers('manager', 'morgan'),
  });

  const res = await fetch(`${base}/api/quotes/${quote.id}/audit`, { headers: headers('manager', 'morgan') });
  assert.equal(res.status, 200);
  const { entries } = await res.json();
  assert.equal(entries.length, 2);
  assert.equal(entries[0].to, 'submitted');
  assert.equal(entries[1].to, 'approved');
  for (let i = 1; i < entries.length; i += 1) {
    assert.ok(new Date(entries[i].at).getTime() >= new Date(entries[i - 1].at).getTime());
  }
});

test('PUT, PATCH, DELETE on /:id/audit all return 404', async () => {
  const createRes = await createQuote('shopper', 'alex');
  const quote = await createRes.json();

  for (const method of ['PUT', 'PATCH', 'DELETE']) {
    const res = await fetch(`${base}/api/quotes/${quote.id}/audit`, { method, headers: headers('manager', 'morgan') });
    assert.equal(res.status, 404, `expected 404 for ${method} on audit`);
    const body = await res.json();
    assert.deepEqual(body, { error: 'Not found.' });
  }
});

test('PUT, PATCH, DELETE on /:id/audit/1 all return 404', async () => {
  const createRes = await createQuote('shopper', 'alex');
  const quote = await createRes.json();

  for (const method of ['PUT', 'PATCH', 'DELETE']) {
    const res = await fetch(`${base}/api/quotes/${quote.id}/audit/1`, { method, headers: headers('manager', 'morgan') });
    assert.equal(res.status, 404, `expected 404 for ${method} on audit/1`);
  }
});

test('malformed JSON body returns 422 with only the error key', async () => {
  const res = await fetch(`${base}/api/quotes`, {
    method: 'POST',
    headers: { ...headers('shopper', 'alex'), 'Content-Type': 'application/json' },
    body: '{not valid json',
  });
  assert.equal(res.status, 422);
  const body = await res.json();
  assert.deepEqual(Object.keys(body), ['error']);
});

test('static files and security headers still work with the quotes router mounted', async () => {
  const rootRes = await fetch(`${base}/`);
  assert.equal(rootRes.status, 200);
  assert.match(rootRes.headers.get('content-type') || '', /text\/html/);

  const calcRes = await fetch(`${base}/calc.js`);
  assert.equal(calcRes.status, 200);

  const quotesRes = await fetch(`${base}/api/quotes`, { headers: headers('shopper') });
  assert.equal(quotesRes.status, 200);

  for (const res of [rootRes, calcRes, quotesRes]) {
    assert.equal(res.headers.get('content-security-policy'), "default-src 'self'");
    assert.equal(res.headers.get('x-powered-by'), null);
    assert.equal(res.headers.get('set-cookie'), null);
  }
});

test('an unauthorized role is checked before state is touched (no quote created)', async () => {
  const res = await createQuote('admin', 'alex');
  assert.equal(res.status, 403);

  const listRes = await fetch(`${base}/api/quotes`, { headers: headers('shopper') });
  const { quotes } = await listRes.json();
  assert.equal(quotes.length, 0);
});
