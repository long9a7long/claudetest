'use strict';

const Calc = require('../public/calc.js');

const OPEN_QUOTE_LIMIT = 20;
const OPEN_STATUSES = Object.freeze(['draft', 'submitted']);

function makeError(status, message) {
  const err = new Error(message);
  err.status = status;
  return err;
}

function firstValidationMessage(errors) {
  if (errors.price) {
    return errors.price;
  }
  return errors.quantity;
}

function defaultClock() {
  return new Date();
}

function createStore(options) {
  const opts = options || {};
  const clock = opts.clock || defaultClock;
  let quotes = new Map();
  let nextSeq = 0;

  function generateId() {
    nextSeq += 1;
    return 'Q-' + String(nextSeq).padStart(4, '0');
  }

  function toCopy(record) {
    return JSON.parse(JSON.stringify(record));
  }

  function countOpenQuotes(owner) {
    let count = 0;
    for (const quote of quotes.values()) {
      if (quote.owner === owner && OPEN_STATUSES.indexOf(quote.status) !== -1) {
        count += 1;
      }
    }
    return count;
  }

  function validateAndCompute(priceInput, quantityInput) {
    const validation = Calc.validateInputs(priceInput, quantityInput);
    if (!validation.valid) {
      throw makeError(422, firstValidationMessage(validation.errors));
    }
    const totals = Calc.calculate(validation.priceCents, validation.quantity);
    return {
      priceCents: validation.priceCents,
      quantity: validation.quantity,
      subtotal: totals.subtotalCents,
      discount: totals.discountCents,
      total: totals.totalCents
    };
  }

  function createQuote(input, user) {
    const data = input || {};
    const computed = validateAndCompute(data.price, data.quantity);

    if (countOpenQuotes(user) >= OPEN_QUOTE_LIMIT) {
      throw makeError(409, 'Open quote limit reached (' + OPEN_QUOTE_LIMIT + ').');
    }

    const now = clock();
    const id = generateId();
    const record = {
      id,
      owner: user,
      priceInput: String(data.price),
      quantityInput: String(data.quantity),
      priceCents: computed.priceCents,
      quantity: computed.quantity,
      subtotal: computed.subtotal,
      discount: computed.discount,
      total: computed.total,
      description: data.description !== undefined ? data.description : '',
      customer: data.customer !== undefined ? data.customer : '',
      status: 'draft',
      createdAt: now.toISOString(),
      updatedAt: now.toISOString()
    };

    quotes.set(id, record);
    return toCopy(record);
  }

  function getQuote(id) {
    const record = quotes.get(id);
    return record ? toCopy(record) : undefined;
  }

  function listQuotes(filter) {
    const f = filter || {};
    const result = [];
    for (const quote of quotes.values()) {
      if (f.owner !== undefined && quote.owner !== f.owner) {
        continue;
      }
      if (f.status !== undefined && quote.status !== f.status) {
        continue;
      }
      result.push(toCopy(quote));
    }
    return result;
  }

  function updateQuote(id, patch, user) {
    const record = quotes.get(id);
    if (!record) {
      throw makeError(404, 'Quote not found.');
    }
    if (record.owner !== user) {
      throw makeError(403, 'Not allowed to edit this quote.');
    }
    if (record.status !== 'draft') {
      throw makeError(409, 'Quote is locked.');
    }

    const data = patch || {};
    const priceInput = data.price !== undefined ? data.price : record.priceInput;
    const quantityInput = data.quantity !== undefined ? data.quantity : record.quantityInput;
    const computed = validateAndCompute(priceInput, quantityInput);

    record.priceInput = String(priceInput);
    record.quantityInput = String(quantityInput);
    record.priceCents = computed.priceCents;
    record.quantity = computed.quantity;
    record.subtotal = computed.subtotal;
    record.discount = computed.discount;
    record.total = computed.total;
    if (data.description !== undefined) {
      record.description = data.description;
    }
    if (data.customer !== undefined) {
      record.customer = data.customer;
    }
    record.updatedAt = clock().toISOString();

    quotes.set(id, record);
    return toCopy(record);
  }

  function _setStatus(id, status) {
    const record = quotes.get(id);
    if (!record) {
      throw makeError(404, 'Quote not found.');
    }
    record.status = status;
    record.updatedAt = clock().toISOString();
    quotes.set(id, record);
    return toCopy(record);
  }

  function _reset() {
    quotes = new Map();
    nextSeq = 0;
  }

  return {
    createQuote,
    getQuote,
    listQuotes,
    updateQuote,
    countOpenQuotes,
    _setStatus,
    _reset
  };
}

const defaultStore = createStore();

module.exports = {
  createStore,
  OPEN_QUOTE_LIMIT,
  createQuote: defaultStore.createQuote,
  getQuote: defaultStore.getQuote,
  listQuotes: defaultStore.listQuotes,
  updateQuote: defaultStore.updateQuote,
  countOpenQuotes: defaultStore.countOpenQuotes,
  _setStatus: defaultStore._setStatus,
  _reset: defaultStore._reset
};
