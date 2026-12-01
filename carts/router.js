'use strict';

const express = require('express');
const { ROLE_HEADER, USER_HEADER, VALID_ROLES } = require('../quotes/routes.js');
const { HttpError } = require('./store.js');

function mapError(err) {
  if (err instanceof HttpError || (err && typeof err.status === 'number')) {
    return { status: err.status, body: { error: err.message } };
  }
  return { status: 500, body: { error: 'Internal error.' } };
}

function sendError(res, err) {
  const { status, body } = mapError(err);
  res.status(status).json(body);
}

function createCartsRouter(options) {
  const opts = options || {};
  const store = opts.store;
  const router = express.Router();

  router.use((req, res, next) => {
    const roleHeader = req.get(ROLE_HEADER);
    const role = typeof roleHeader === 'string' ? roleHeader.toLowerCase() : '';
    const userHeader = req.get(USER_HEADER);
    const user = typeof userHeader === 'string' ? userHeader.trim() : '';
    if (VALID_ROLES.indexOf(role) === -1 || user === '') {
      return res.status(403).json({ error: 'Forbidden.' });
    }
    req.caller = { user, role };
    return next();
  });

  router.use(express.json({ limit: '10kb' }));

  router.get('/summary', (req, res) => {
    try {
      const summary = store.getSummary(req.caller);
      res.status(200).json(summary);
    } catch (err) {
      sendError(res, err);
    }
  });

  router.get('/', (req, res) => {
    try {
      const status = req.query.status === undefined ? undefined : String(req.query.status);
      const carts = store.listCarts(req.caller, status);
      res.status(200).json({ carts });
    } catch (err) {
      sendError(res, err);
    }
  });

  router.post('/', (req, res) => {
    try {
      const body = req.body || {};
      const cart = store.createCart(req.caller.user, { name: body.name, lines: body.lines });
      res.status(201).json(cart);
    } catch (err) {
      sendError(res, err);
    }
  });

  router.get('/:id', (req, res) => {
    try {
      const cart = store.getReadableCart(req.caller, req.params.id);
      res.status(200).json(cart);
    } catch (err) {
      sendError(res, err);
    }
  });

  router.patch('/:id', (req, res) => {
    try {
      const body = req.body || {};
      const cart = store.renameCart(req.caller, req.params.id, body.name);
      res.status(200).json(cart);
    } catch (err) {
      sendError(res, err);
    }
  });

  router.put('/:id/lines', (req, res) => {
    try {
      const body = req.body || {};
      const cart = store.replaceLines(req.caller, req.params.id, body.lines);
      res.status(200).json(cart);
    } catch (err) {
      sendError(res, err);
    }
  });

  router.post('/:id/archive', (req, res) => {
    try {
      const cart = store.archiveCart(req.caller, req.params.id);
      res.status(200).json(cart);
    } catch (err) {
      sendError(res, err);
    }
  });

  router.post('/:id/restore', (req, res) => {
    try {
      const cart = store.restoreCart(req.caller, req.params.id);
      res.status(200).json(cart);
    } catch (err) {
      sendError(res, err);
    }
  });

  router.post('/:id/duplicate', (req, res) => {
    try {
      const cart = store.duplicateCart(req.caller, req.params.id);
      res.status(201).json(cart);
    } catch (err) {
      sendError(res, err);
    }
  });

  router.post('/:id/share', (req, res) => {
    try {
      const cart = store.shareCart(req.caller, req.params.id);
      res.status(200).json(cart);
    } catch (err) {
      sendError(res, err);
    }
  });

  router.post('/:id/unshare', (req, res) => {
    try {
      const cart = store.unshareCart(req.caller, req.params.id);
      res.status(200).json(cart);
    } catch (err) {
      sendError(res, err);
    }
  });

  router.delete('/:id', (req, res) => {
    try {
      store.deleteCart(req.caller, req.params.id);
      res.status(204).end();
    } catch (err) {
      sendError(res, err);
    }
  });

  router.get('/:id/history', (req, res) => {
    try {
      const history = store.getHistory(req.caller, req.params.id);
      res.status(200).json({ history });
    } catch (err) {
      sendError(res, err);
    }
  });

  router.use((req, res) => {
    res.status(404).json({ error: 'Not found.' });
  });

  router.use((err, req, res, next) => { // eslint-disable-line no-unused-vars
    if (err && err.type === 'entity.parse.failed') {
      return res.status(422).json({ error: 'Malformed JSON body.' });
    }
    return res.status(500).json({ error: 'Internal error.' });
  });

  return router;
}

module.exports = { createCartsRouter };
