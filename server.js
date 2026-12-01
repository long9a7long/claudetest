'use strict';

const express = require('express');
const path = require('path');
const quotesRouter = require('./quotes/routes.js');
const { createCartStore } = require('./carts/store.js');
const { createCartsRouter } = require('./carts/router.js');

function createApp(options) {
  const opts = options || {};
  const now = typeof opts.now === 'function' ? opts.now : Date.now;

  const app = express();

  app.disable('x-powered-by');

  app.use((req, res, next) => {
    res.setHeader('Content-Security-Policy', "default-src 'self'");
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('X-Frame-Options', 'DENY');
    next();
  });

  app.use('/api/quotes', quotesRouter);

  const cartStore = createCartStore({ now });
  app.use('/api/carts', createCartsRouter({ store: cartStore }));

  app.use(express.static(path.join(__dirname, 'public'), {
    dotfiles: 'ignore',
    index: 'index.html',
  }));

  app.get('/api/health', (req, res) => {
    res.set('Cache-Control', 'no-store');
    // res.end bypasses express's res.send()/etag generation so a conditional
    // request never short-circuits a health check into a stale 304.
    res.status(200).type('application/json').end(JSON.stringify({ status: 'ok' }));
  });

  app.use((req, res) => {
    res.status(404).type('text/plain').send('Not Found');
  });

  return app;
}

const app = createApp();

function start(port) {
  const listenPort = port === undefined
    ? (Number(process.env.PORT) || 4173)
    : port;
  const server = app.listen(listenPort, () => {
    console.log(`Server listening on port ${server.address().port}`);
  });
  return server;
}

if (require.main === module) {
  start();
}

module.exports = { app, start, createApp };
