'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const storeModule = require('../quotes/store.js');
const workflowModule = require('../quotes/workflow.js');

const DAY_MS = 24 * 60 * 60 * 1000;

function makeHarness(startTime) {
  let now = startTime || Date.parse('2024-01-01T00:00:00.000Z');
  const clock = () => now;
  const store = storeModule.createStore({ clock: () => new Date(now) });
  const workflow = workflowModule.createWorkflow({ store, clock });
  return {
    store,
    workflow,
    advance(ms) {
      now += ms;
    }
  };
}

function createDraft(h, owner, price, quantity) {
  return h.store.createQuote({ price, quantity }, owner);
}

test('submitting a draft with total 49999 cents results in approved status and two audit entries', () => {
  const h = makeHarness();
  // subtotal 55554 cents: discount = floor((55554*10+50)/100) = floor(5555.9) = 5555, total = 55554-5555 = 49999.
  const quote = createDraft(h, 'alice', '555.54', '1');
  assert.equal(quote.subtotal, 55554);
  assert.equal(quote.total, 49999);

  const result = h.workflow.submit(quote.id, 'alice');
  assert.equal(result.status, 'approved');

  const audit = h.workflow.getAuditLog(quote.id);
  assert.equal(audit.length, 2);
  assert.equal(audit[0].from, 'draft');
  assert.equal(audit[0].to, 'submitted');
  assert.equal(audit[0].actor, 'alice');
  assert.equal(audit[1].from, 'submitted');
  assert.equal(audit[1].to, 'approved');
  assert.equal(audit[1].actor, 'system');
});

test('submitting a draft with total exactly 50000 cents results in submitted status with one audit entry', () => {
  const h = makeHarness();
  // subtotal S with discount making total exactly 50000.
  // subtotal 55556: discount floor((555560+50)/100)=floor(5556.1)=5556, total=55556-5556=50000.
  const quote = createDraft(h, 'alice', '555.56', '1');
  assert.equal(quote.subtotal, 55556);
  assert.equal(quote.total, 50000);

  const result = h.workflow.submit(quote.id, 'alice');
  assert.equal(result.status, 'submitted');

  const audit = h.workflow.getAuditLog(quote.id);
  assert.equal(audit.length, 1);
  assert.equal(audit[0].from, 'draft');
  assert.equal(audit[0].to, 'submitted');
});

test('subtotal 52000 with 10% discount gives total 46800 and auto-approves on the total, not the subtotal', () => {
  const h = makeHarness();
  const quote = createDraft(h, 'alice', '520.00', '1');
  assert.equal(quote.subtotal, 52000);
  assert.equal(quote.total, 46800);
  assert.ok(quote.subtotal >= 50000 - 1 && quote.subtotal >= 50000);

  const result = h.workflow.submit(quote.id, 'alice');
  assert.equal(result.status, 'approved');
  assert.equal(h.workflow.getAuditLog(quote.id).length, 2);
});

test('a quote whose subtotal and discounted total both stay at or above 50000 remains submitted', () => {
  const h = makeHarness();
  const quote = createDraft(h, 'alice', '600.00', '1');
  assert.equal(quote.subtotal, 60000);
  assert.equal(quote.total, 54000);
  assert.ok(quote.total >= 50000);

  const result = h.workflow.submit(quote.id, 'alice');
  assert.equal(result.status, 'submitted');
  assert.equal(h.workflow.getAuditLog(quote.id).length, 1);
});

test('invalid transitions each throw 409 with the exact message', () => {
  const cases = [
    {
      from: 'approved',
      setup: (h) => {
        const q = createDraft(h, 'alice', '10.00', '1');
        h.workflow.submit(q.id, 'alice');
        return q;
      },
      act: (h, q) => h.workflow.submit(q.id, 'alice')
    },
    {
      from: 'rejected',
      to: 'approved',
      setup: (h) => {
        const q = createDraft(h, 'alice', '600.00', '1');
        h.workflow.submit(q.id, 'alice');
        h.workflow.reject(q.id, 'manager-bob', 'manager', 'not a good fit for us');
        return q;
      },
      act: (h, q) => h.workflow.approve(q.id, 'manager-bob', 'manager')
    },
    {
      from: 'withdrawn',
      to: 'submitted',
      setup: (h) => {
        const q = createDraft(h, 'alice', '600.00', '1');
        h.workflow.submit(q.id, 'alice');
        h.workflow.withdraw(q.id, 'alice');
        return q;
      },
      act: (h, q) => h.workflow.submit(q.id, 'alice')
    },
    {
      from: 'draft',
      to: 'approved',
      setup: (h) => createDraft(h, 'alice', '10.00', '1'),
      act: (h, q) => h.workflow.approve(q.id, 'manager-bob', 'manager')
    }
  ];

  for (const testCase of cases) {
    const h = makeHarness();
    const quote = testCase.setup(h);
    const to = testCase.to || 'submitted';
    assert.throws(
      () => testCase.act(h, quote),
      (err) => err.status === 409 && err.message === `Invalid transition from ${testCase.from} to ${to}.`,
      `expected 409 for ${testCase.from}->${to}`
    );
  }
});

test('a non-owner submitting a draft gets 403', () => {
  const h = makeHarness();
  const quote = createDraft(h, 'alice', '10.00', '1');
  assert.throws(
    () => h.workflow.submit(quote.id, 'mallory'),
    (err) => err.status === 403
  );
});

test('a non-owner withdrawing a submitted quote gets 403', () => {
  const h = makeHarness();
  const quote = createDraft(h, 'alice', '600.00', '1');
  h.workflow.submit(quote.id, 'alice');
  assert.throws(
    () => h.workflow.withdraw(quote.id, 'mallory'),
    (err) => err.status === 403
  );
});

test('a shopper approving a submitted quote gets 403 Only a manager can do that', () => {
  const h = makeHarness();
  const quote = createDraft(h, 'alice', '600.00', '1');
  h.workflow.submit(quote.id, 'alice');
  assert.throws(
    () => h.workflow.approve(quote.id, 'bob', 'shopper'),
    (err) => err.status === 403 && err.message === 'Only a manager can do that.'
  );
});

test('a manager approving their own quote gets 403 You cannot decide your own quote', () => {
  const h = makeHarness();
  const quote = createDraft(h, 'alice', '600.00', '1');
  h.workflow.submit(quote.id, 'alice');
  assert.throws(
    () => h.workflow.approve(quote.id, 'alice', 'manager'),
    (err) => err.status === 403 && err.message === 'You cannot decide your own quote.'
  );
});

test('rejecting with an invalid reason returns 422 and leaves the quote submitted with no new audit entry', () => {
  const invalidReasons = [
    'short',       // < 10 chars after trim (5 chars)
    'a'.repeat(201),
    '           ',
    undefined
  ];

  for (const reason of invalidReasons) {
    const h = makeHarness();
    const quote = createDraft(h, 'alice', '600.00', '1');
    h.workflow.submit(quote.id, 'alice');
    const auditBefore = h.workflow.getAuditLog(quote.id).length;

    assert.throws(
      () => h.workflow.reject(quote.id, 'manager-bob', 'manager', reason),
      (err) => err.status === 422 && err.message === 'Reason must be 10 to 200 characters.',
      `expected 422 for reason ${JSON.stringify(reason)}`
    );

    assert.equal(h.workflow.getQuote(quote.id).status, 'submitted');
    assert.equal(h.workflow.getAuditLog(quote.id).length, auditBefore);
  }
});

test('rejection reason boundaries of 10 and 200 characters succeed', () => {
  const h1 = makeHarness();
  const q1 = createDraft(h1, 'alice', '600.00', '1');
  h1.workflow.submit(q1.id, 'alice');
  const result1 = h1.workflow.reject(q1.id, 'manager-bob', 'manager', '1234567890');
  assert.equal(result1.status, 'rejected');

  const h2 = makeHarness();
  const q2 = createDraft(h2, 'alice', '600.00', '1');
  h2.workflow.submit(q2.id, 'alice');
  const result2 = h2.workflow.reject(q2.id, 'manager-bob', 'manager', 'a'.repeat(200));
  assert.equal(result2.status, 'rejected');
});

test('a valid rejection stores the trimmed reason only on the rejection entry', () => {
  const h = makeHarness();
  const quote = createDraft(h, 'alice', '600.00', '1');
  h.workflow.submit(quote.id, 'alice');
  h.workflow.reject(quote.id, 'manager-bob', 'manager', '   not a good fit right now   ');

  const audit = h.workflow.getAuditLog(quote.id);
  assert.equal(audit.length, 2);
  assert.deepEqual(Object.keys(audit[0]).sort(), ['actor', 'at', 'from', 'quoteId', 'to']);
  assert.deepEqual(Object.keys(audit[1]).sort(), ['actor', 'at', 'from', 'quoteId', 'reason', 'to']);
  assert.equal(audit[1].reason, 'not a good fit right now');
});

test('expiry: 7 days past submission blocks approve and reject with 409 but still allows owner withdrawal', () => {
  const h = makeHarness();
  const quote = createDraft(h, 'alice', '600.00', '1');
  h.workflow.submit(quote.id, 'alice');

  h.advance(7 * DAY_MS);

  assert.throws(
    () => h.workflow.approve(quote.id, 'manager-bob', 'manager'),
    (err) => err.status === 409 && err.message === 'Quote has expired.'
  );
  assert.throws(
    () => h.workflow.reject(quote.id, 'manager-bob', 'manager', 'valid reason text here'),
    (err) => err.status === 409 && err.message === 'Quote has expired.'
  );

  assert.equal(h.workflow.getQuote(quote.id).status, 'expired');

  const withdrawResult = h.workflow.withdraw(quote.id, 'alice');
  assert.equal(withdrawResult.status, 'withdrawn');

  const audit = h.workflow.getAuditLog(quote.id);
  const last = audit[audit.length - 1];
  assert.equal(last.from, 'submitted');
  assert.equal(last.to, 'withdrawn');
});

test('just under 7 days past submission still allows approval', () => {
  const h = makeHarness();
  const quote = createDraft(h, 'alice', '600.00', '1');
  h.workflow.submit(quote.id, 'alice');

  h.advance(7 * DAY_MS - 1000);

  const result = h.workflow.approve(quote.id, 'manager-bob', 'manager');
  assert.equal(result.status, 'approved');
});

test('audit entries have exactly the expected keys and ISO timestamps, ordered oldest first', () => {
  const h = makeHarness();
  const quote = createDraft(h, 'alice', '600.00', '1');
  h.workflow.submit(quote.id, 'alice');
  h.advance(1000);
  h.workflow.approve(quote.id, 'manager-bob', 'manager');

  const audit = h.workflow.getAuditLog(quote.id);
  assert.equal(audit.length, 2);
  assert.ok(Date.parse(audit[0].at) <= Date.parse(audit[1].at));
  assert.equal(new Date(audit[0].at).toISOString(), audit[0].at);
  assert.equal(audit[0].quoteId, quote.id);
  assert.equal(audit[1].quoteId, quote.id);
});

test('mutating the returned audit array or an entry does not affect the stored log', () => {
  const h = makeHarness();
  const quote = createDraft(h, 'alice', '600.00', '1');
  h.workflow.submit(quote.id, 'alice');

  const audit = h.workflow.getAuditLog(quote.id);
  audit.push({ fake: true });
  assert.throws(() => {
    audit[0].actor = 'tampered';
  }, TypeError);

  const freshAudit = h.workflow.getAuditLog(quote.id);
  assert.equal(freshAudit.length, 1);
  assert.equal(freshAudit[0].actor, 'alice');
});

test('acting on an unknown quote id fails with 404 for every action', () => {
  const h = makeHarness();
  assert.throws(() => h.workflow.submit('Q-9999', 'alice'), (err) => err.status === 404);
  assert.throws(() => h.workflow.approve('Q-9999', 'bob', 'manager'), (err) => err.status === 404);
  assert.throws(() => h.workflow.reject('Q-9999', 'bob', 'manager', 'a valid reason here'), (err) => err.status === 404);
  assert.throws(() => h.workflow.withdraw('Q-9999', 'alice'), (err) => err.status === 404);
});

test('the default-wired workflow instance operates against the default store', () => {
  storeModule._reset();
  const quote = storeModule.createQuote({ price: '600.00', quantity: '1' }, 'default-owner');
  const result = workflowModule.submit(quote.id, 'default-owner');
  assert.equal(result.status, 'submitted');
  assert.equal(workflowModule.getAuditLog(quote.id).length, 1);
  storeModule._reset();
});

test('the workflow module exposes no function to update, delete, clear, or reset audit entries', () => {
  const forbiddenNames = /update|delete|clear|remove|reset/i;
  for (const key of Object.keys(workflowModule)) {
    assert.ok(!forbiddenNames.test(key), `unexpected mutator export: ${key}`);
  }
  const h = makeHarness();
  for (const key of Object.keys(h.workflow)) {
    assert.ok(!forbiddenNames.test(key), `unexpected mutator on workflow instance: ${key}`);
  }
});
