'use strict';

const express = require('express');
const path = require('path');
const quotesRouter = require('./quotes/routes.js');

const app = express();

app.disable('x-powered-by');

app.use((req, res, next) => {
  res.setHeader('Content-Security-Policy', "default-src 'self'");
  next();
});

app.use('/api/quotes', quotesRouter);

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

module.exports = { app, start };
