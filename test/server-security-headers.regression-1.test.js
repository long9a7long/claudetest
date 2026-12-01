'use strict';

// Regression: ISSUE-001: responses were missing the X-Content-Type-Options,
// Referrer-Policy and X-Frame-Options headers required on every response
// (API and static alike), leaving only CSP and the disabled X-Powered-By set.

const test = require('node:test');
const assert = require('node:assert/strict');

let server;
let port;

test.before(async () => {
  delete require.cache[require.resolve('../server.js')];
  const { start } = require('../server.js');
  server = start(0);
  await new Promise((resolve) => server.once('listening', resolve));
  port = server.address().port;
});

test.after(async () => {
  await new Promise((resolve) => server.close(resolve));
});

test('security headers are present on static and API responses', async () => {
  const paths = ['/', '/api/carts'];
  for (const p of paths) {
    const res = await fetch(`http://localhost:${port}${p}`, {
      headers: { 'X-User': 'alice', 'X-Role': 'shopper' },
    });
    assert.equal(res.headers.get('x-content-type-options'), 'nosniff', `nosniff mismatch for ${p}`);
    assert.equal(res.headers.get('referrer-policy'), 'no-referrer', `referrer-policy mismatch for ${p}`);
    assert.equal(res.headers.get('x-frame-options'), 'DENY', `x-frame-options mismatch for ${p}`);
  }
});
