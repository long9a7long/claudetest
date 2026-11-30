'use strict';

const defaultStore = require('./store.js');

const AUTO_APPROVE_THRESHOLD_CENTS = 50000;
const EXPIRY_MS = 7 * 24 * 60 * 60 * 1000;
const SYSTEM_ACTOR = 'system';

const TRANSITIONS = Object.freeze({
  draft: Object.freeze(['submitted']),
  submitted: Object.freeze(['approved', 'rejected', 'withdrawn']),
  approved: Object.freeze([]),
  rejected: Object.freeze([]),
  withdrawn: Object.freeze([]),
  expired: Object.freeze([])
});

function httpError(status, message) {
  const err = new Error(message);
  err.status = status;
  return err;
}

function defaultClock() {
  return Date.now();
}

function createWorkflow(options) {
  const opts = options || {};
  const store = opts.store || defaultStore;
  const clock = opts.clock || defaultClock;

  const auditLog = new Map();
  const submittedAt = new Map();

  function appendAudit(entry) {
    const frozen = Object.freeze(Object.assign({}, entry));
    const list = auditLog.get(entry.quoteId) || [];
    list.push(frozen);
    auditLog.set(entry.quoteId, list);
    return frozen;
  }

  function getAuditLog(quoteId) {
    const list = auditLog.get(quoteId) || [];
    return list.slice();
  }

  function assertTransition(from, to) {
    const allowed = TRANSITIONS[from] || [];
    if (allowed.indexOf(to) === -1) {
      throw httpError(409, 'Invalid transition from ' + from + ' to ' + to + '.');
    }
  }

  function isExpired(quote) {
    if (quote.status !== 'submitted') {
      return false;
    }
    const at = submittedAt.get(quote.id);
    if (at === undefined) {
      return false;
    }
    return clock() - at >= EXPIRY_MS;
  }

  function effectiveStatus(quote) {
    return isExpired(quote) ? 'expired' : quote.status;
  }

  function loadQuote(id) {
    const quote = store.getQuote(id);
    if (!quote) {
      throw httpError(404, 'Quote not found.');
    }
    return quote;
  }

  function getQuote(id) {
    const quote = loadQuote(id);
    quote.status = effectiveStatus(quote);
    return quote;
  }

  function recordTransition(quote, from, to, actor, extra) {
    store._setStatus(quote.id, to);
    const entry = Object.assign(
      {
        quoteId: quote.id,
        from,
        to,
        actor,
        at: new Date(clock()).toISOString()
      },
      extra || {}
    );
    return appendAudit(entry);
  }

  function submit(id, actor) {
    const quote = loadQuote(id);
    if (quote.owner !== actor) {
      throw httpError(403, 'Only the owner can do that.');
    }
    assertTransition(quote.status, 'submitted');

    recordTransition(quote, 'draft', 'submitted', actor);
    submittedAt.set(quote.id, clock());

    if (quote.total < AUTO_APPROVE_THRESHOLD_CENTS) {
      recordTransition(quote, 'submitted', 'approved', SYSTEM_ACTOR);
      return getQuote(id);
    }

    return getQuote(id);
  }

  function requireManagerDecision(quote, role, actor) {
    if (role !== 'manager') {
      throw httpError(403, 'Only a manager can do that.');
    }
    if (actor === quote.owner) {
      throw httpError(403, 'You cannot decide your own quote.');
    }
  }

  function approve(id, actor, role) {
    const quote = loadQuote(id);
    requireManagerDecision(quote, role, actor);
    assertTransition(quote.status, 'approved');
    if (isExpired(quote)) {
      throw httpError(409, 'Quote has expired.');
    }

    recordTransition(quote, quote.status, 'approved', actor);
    return getQuote(id);
  }

  function reject(id, actor, role, reason) {
    const quote = loadQuote(id);
    requireManagerDecision(quote, role, actor);
    assertTransition(quote.status, 'rejected');
    if (isExpired(quote)) {
      throw httpError(409, 'Quote has expired.');
    }

    const trimmed = typeof reason === 'string' ? reason.trim() : '';
    if (typeof reason !== 'string' || trimmed.length < 10 || trimmed.length > 200) {
      throw httpError(422, 'Reason must be 10 to 200 characters.');
    }

    recordTransition(quote, quote.status, 'rejected', actor, { reason: trimmed });
    return getQuote(id);
  }

  function withdraw(id, actor) {
    const quote = loadQuote(id);
    if (quote.owner !== actor) {
      throw httpError(403, 'Only the owner can do that.');
    }
    assertTransition(quote.status, 'withdrawn');

    recordTransition(quote, quote.status, 'withdrawn', actor);
    return getQuote(id);
  }

  return {
    submit,
    approve,
    reject,
    withdraw,
    getAuditLog,
    getQuote
  };
}

const defaultWorkflow = createWorkflow();

module.exports = {
  createWorkflow,
  AUTO_APPROVE_THRESHOLD_CENTS,
  EXPIRY_MS,
  submit: defaultWorkflow.submit,
  approve: defaultWorkflow.approve,
  reject: defaultWorkflow.reject,
  withdraw: defaultWorkflow.withdraw,
  getAuditLog: defaultWorkflow.getAuditLog,
  getQuote: defaultWorkflow.getQuote
};
