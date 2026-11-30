'use strict';

const express = require('express');
const storeModule = require('./store.js');
const workflowModule = require('./workflow.js');

const ROLE_HEADER = 'X-Role';
const USER_HEADER = 'X-User';
const VALID_ROLES = Object.freeze(['shopper', 'manager']);
const DEFAULT_USERS = Object.freeze({ shopper: 'shopper', manager: 'manager' });

let activeStore = storeModule.createStore();
let activeWorkflow = workflowModule.createWorkflow({ store: activeStore });

function reset() {
  activeStore = storeModule.createStore();
  activeWorkflow = workflowModule.createWorkflow({ store: activeStore });
}

function mapError(err) {
  if (err && typeof err.status === 'number') {
    return { status: err.status, body: { error: err.message } };
  }
  return { status: 500, body: { error: 'Internal server error.' } };
}

function sendError(res, err) {
  const { status, body } = mapError(err);
  res.status(status).json(body);
}

function decisionHandler(action) {
  return (req, res) => {
    try {
      const quote = action(req);
      res.status(200).json(quote);
    } catch (err) {
      sendError(res, err);
    }
  };
}

const router = express.Router();

router.use(express.json({ limit: '10kb' }));

router.use((req, res, next) => {
  const roleHeader = req.get(ROLE_HEADER);
  const role = typeof roleHeader === 'string' ? roleHeader.toLowerCase() : '';
  if (VALID_ROLES.indexOf(role) === -1) {
    return res.status(403).json({ error: 'Forbidden.' });
  }
  const userHeader = req.get(USER_HEADER);
  const user = typeof userHeader === 'string' && userHeader.trim() !== ''
    ? userHeader
    : DEFAULT_USERS[role];
  req.actor = { user, role };
  return next();
});

router.get('/', (req, res) => {
  const quotes = activeStore.listQuotes({}).map((q) => activeWorkflow.getQuote(q.id));
  res.status(200).json({ quotes });
});

router.post('/', (req, res) => {
  try {
    const body = req.body || {};
    const quote = activeStore.createQuote({
      price: body.price,
      quantity: body.quantity,
      description: body.description,
      customer: body.customer,
    }, req.actor.user);
    res.status(201).json(quote);
  } catch (err) {
    sendError(res, err);
  }
});

router.get('/:id/audit', (req, res) => {
  try {
    activeWorkflow.getQuote(req.params.id);
    const entries = activeWorkflow.getAuditLog(req.params.id);
    res.status(200).json({ entries });
  } catch (err) {
    sendError(res, err);
  }
});

router.get('/:id', (req, res) => {
  try {
    const quote = activeWorkflow.getQuote(req.params.id);
    res.status(200).json(quote);
  } catch (err) {
    sendError(res, err);
  }
});

router.post('/:id/submit', decisionHandler((req) =>
  activeWorkflow.submit(req.params.id, req.actor.user)));

router.post('/:id/approve', decisionHandler((req) =>
  activeWorkflow.approve(req.params.id, req.actor.user, req.actor.role)));

router.post('/:id/reject', decisionHandler((req) => {
  const body = req.body || {};
  return activeWorkflow.reject(req.params.id, req.actor.user, req.actor.role, body.reason);
}));

router.post('/:id/withdraw', decisionHandler((req) =>
  activeWorkflow.withdraw(req.params.id, req.actor.user)));

router.use((req, res) => {
  res.status(404).json({ error: 'Not found.' });
});

router.use((err, req, res, next) => {
  if (err && err.type === 'entity.parse.failed') {
    return res.status(422).json({ error: 'Malformed JSON body.' });
  }
  return res.status(500).json({ error: 'Internal server error.' });
});

module.exports = router;
module.exports.ROLE_HEADER = ROLE_HEADER;
module.exports.USER_HEADER = USER_HEADER;
module.exports.VALID_ROLES = VALID_ROLES;
module.exports._reset = reset;
