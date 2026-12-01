'use strict';

const Calc = require('../public/calc.js');
const { ACTIONS, createHistoryLog } = require('./history.js');

const NAME_MIN_LENGTH = 3;
const NAME_MAX_LENGTH = 40;
const ACTIVE_CART_LIMIT = 10;
const MAX_LINES = 25;
const MAX_LINE_QUANTITY = 999;
const MAX_PRICE_CENTS = 9999999; // 99999.99

const SKU_PATTERN = /^[A-Za-z0-9-]{1,20}$/;
const PRICE_PATTERN = /^\d{1,5}(\.\d{1,2})?$/;

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function defaultClock() {
  return Date.now();
}

function validateName(rawName) {
  if (typeof rawName !== 'string') {
    throw new HttpError(422, 'Name must be 3 to 40 characters.');
  }
  const trimmed = rawName.trim();
  if (trimmed.length < NAME_MIN_LENGTH || trimmed.length > NAME_MAX_LENGTH) {
    throw new HttpError(422, 'Name must be 3 to 40 characters.');
  }
  return trimmed;
}

function validateSku(rawSku) {
  if (typeof rawSku !== 'string' || !SKU_PATTERN.test(rawSku)) {
    throw new HttpError(422, 'Invalid SKU.');
  }
  return rawSku.toUpperCase();
}

// Cents by string parsing, mirroring calc.js's approach: never multiply floats by 100.
function priceStringToCents(str) {
  const parts = str.split('.');
  const intPart = parts[0];
  let fracPart = parts.length > 1 ? parts[1] : '';
  while (fracPart.length < 2) {
    fracPart += '0';
  }
  return parseInt(intPart, 10) * 100 + parseInt(fracPart, 10);
}

function validatePrice(rawPrice) {
  if (typeof rawPrice !== 'string' || !PRICE_PATTERN.test(rawPrice)) {
    throw new HttpError(422, 'Invalid price.');
  }
  const cents = priceStringToCents(rawPrice);
  if (cents <= 0 || cents > MAX_PRICE_CENTS) {
    throw new HttpError(422, 'Invalid price.');
  }
  return cents;
}

function validateQuantity(rawQuantity) {
  if (!Number.isInteger(rawQuantity) || rawQuantity < 1 || rawQuantity > MAX_LINE_QUANTITY) {
    throw new HttpError(422, 'Quantity must be a whole number from 1 to 999.');
  }
  return rawQuantity;
}

function validateAndMergeLines(rawLines) {
  if (rawLines === undefined) {
    return [];
  }
  if (!Array.isArray(rawLines)) {
    throw new HttpError(422, 'Invalid lines.');
  }

  const merged = new Map();
  const order = [];
  for (const rawLine of rawLines) {
    const line = rawLine || {};
    const sku = validateSku(line.sku);
    const unitPriceCents = validatePrice(line.price);
    const quantity = validateQuantity(line.quantity);

    if (merged.has(sku)) {
      const existing = merged.get(sku);
      const summedQuantity = existing.quantity + quantity;
      if (summedQuantity > MAX_LINE_QUANTITY) {
        throw new HttpError(422, 'Quantity must be a whole number from 1 to 999.');
      }
      existing.quantity = summedQuantity;
    } else {
      merged.set(sku, { sku, unitPriceCents, quantity });
      order.push(sku);
    }
  }

  if (order.length > MAX_LINES) {
    throw new HttpError(422, 'A cart holds at most 25 lines.');
  }

  return order.map((sku) => merged.get(sku));
}

// Mirrors calc.js's discount formula: 10% off at >= 10000 cents, half-up rounding.
function computeTotals(lines) {
  const enrichedLines = lines.map((line) => ({
    sku: line.sku,
    unitPriceCents: line.unitPriceCents,
    quantity: line.quantity,
    lineTotalCents: line.unitPriceCents * line.quantity
  }));

  const subtotalCents = enrichedLines.reduce((sum, line) => sum + line.lineTotalCents, 0);
  const totals = Calc.calculate(subtotalCents, 1);

  return {
    lines: enrichedLines,
    lineCount: enrichedLines.length,
    subtotalCents,
    discountCents: totals.discountCents,
    totalCents: totals.totalCents
  };
}

function createCartStore(options) {
  const opts = options || {};
  const now = opts.now || defaultClock;
  let carts = new Map();
  let nextSeq = 0;
  const historyLog = createHistoryLog();

  function generateId() {
    nextSeq += 1;
    return 'C-' + String(nextSeq).padStart(4, '0');
  }

  function toCopy(record) {
    return JSON.parse(JSON.stringify(record));
  }

  function hasActiveNameClash(owner, trimmedName, excludeId) {
    const lowerName = trimmedName.toLowerCase();
    for (const cart of carts.values()) {
      if (cart.id === excludeId) {
        continue;
      }
      if (cart.owner === owner && cart.status !== 'archived' && cart.name.toLowerCase() === lowerName) {
        return true;
      }
    }
    return false;
  }

  function countActiveCarts(owner, excludeId) {
    let count = 0;
    for (const cart of carts.values()) {
      if (cart.id === excludeId) {
        continue;
      }
      if (cart.owner === owner && cart.status === 'active') {
        count += 1;
      }
    }
    return count;
  }

  function appendHistory(id, actor, action, detail) {
    return historyLog.append(id, { at: new Date(now()).toISOString(), actor, action, detail });
  }

  function canReadHistory(caller, record) {
    return record.owner === caller.user || caller.role === 'manager';
  }

  function getHistory(callerOrId, maybeId) {
    // Legacy single-argument form (id only) bypasses the readability check,
    // for internal/test callers that already hold a trusted id.
    if (maybeId === undefined && typeof callerOrId === 'string') {
      return historyLog.read(callerOrId);
    }
    const caller = callerOrId;
    const id = maybeId;
    const record = carts.get(id);
    if (!record || !canReadHistory(caller, record)) {
      throw new HttpError(404, 'Cart not found.');
    }
    return historyLog.read(id);
  }

  function createCart(owner, input) {
    const data = input || {};
    const trimmedName = validateName(data.name);
    const mergedLines = validateAndMergeLines(data.lines);

    if (hasActiveNameClash(owner, trimmedName, null)) {
      throw new HttpError(409, 'You already have a cart with that name.');
    }
    if (countActiveCarts(owner) >= ACTIVE_CART_LIMIT) {
      throw new HttpError(409, 'Active cart limit reached (' + ACTIVE_CART_LIMIT + ').');
    }

    const totals = computeTotals(mergedLines);
    const nowIso = new Date(now()).toISOString();
    const id = generateId();

    const record = {
      id,
      name: trimmedName,
      owner,
      status: 'active',
      shared: false,
      lines: totals.lines,
      lineCount: totals.lineCount,
      subtotalCents: totals.subtotalCents,
      discountCents: totals.discountCents,
      totalCents: totals.totalCents,
      createdAt: nowIso,
      updatedAt: nowIso,
      archivedAt: null
    };

    carts.set(id, record);
    appendHistory(id, owner, ACTIONS.CREATED);
    return toCopy(record);
  }

  function getCart(id) {
    const record = carts.get(id);
    return record ? toCopy(record) : undefined;
  }

  function byIdAscending(a, b) {
    return parseInt(a.id.slice(2), 10) - parseInt(b.id.slice(2), 10);
  }

  function listCarts(caller, status) {
    if (caller === undefined) {
      return Array.from(carts.values()).sort(byIdAscending).map(toCopy);
    }

    const effectiveStatus = status === undefined ? 'active' : status;
    if (['active', 'archived', 'all'].indexOf(effectiveStatus) === -1) {
      throw new HttpError(422, 'Invalid status filter.');
    }

    let visible = Array.from(carts.values());
    if (caller.role !== 'manager') {
      visible = visible.filter((cart) => cart.owner === caller.user);
    }
    if (effectiveStatus !== 'all') {
      visible = visible.filter((cart) => cart.status === effectiveStatus);
    }

    return visible.sort(byIdAscending).map(toCopy);
  }

  function isReadable(caller, record) {
    return record.owner === caller.user || caller.role === 'manager' || record.shared === true;
  }

  function getReadableCart(caller, id) {
    const record = carts.get(id);
    if (!record || !isReadable(caller, record)) {
      throw new HttpError(404, 'Cart not found.');
    }
    return toCopy(record);
  }

  function getSummary(caller) {
    if (caller.role !== 'manager') {
      throw new HttpError(403, 'Only a manager can do that.');
    }

    let totalCarts = 0;
    let activeCarts = 0;
    let archivedCarts = 0;
    let sharedCarts = 0;
    let totalValueCents = 0;

    for (const record of carts.values()) {
      totalCarts += 1;
      if (record.status === 'active') {
        activeCarts += 1;
        totalValueCents += record.totalCents;
      } else if (record.status === 'archived') {
        archivedCarts += 1;
      }
      if (record.shared === true) {
        sharedCarts += 1;
      }
    }

    return { totalCarts, activeCarts, archivedCarts, sharedCarts, totalValueCents };
  }

  function loadOwned(actor, id) {
    const record = carts.get(id);
    if (!record || !isReadable(actor, record)) {
      throw new HttpError(404, 'Cart not found.');
    }
    if (record.owner !== actor.user) {
      throw new HttpError(403, 'Only the owner can change a cart.');
    }
    return record;
  }

  function renameCart(actor, id, name) {
    const record = loadOwned(actor, id);
    if (record.status === 'archived') {
      throw new HttpError(409, 'Cart is archived.');
    }
    const trimmedName = validateName(name);
    if (hasActiveNameClash(record.owner, trimmedName, id)) {
      throw new HttpError(409, 'You already have a cart with that name.');
    }

    const previousName = record.name;
    record.name = trimmedName;
    record.updatedAt = new Date(now()).toISOString();
    carts.set(id, record);
    appendHistory(id, actor.user, ACTIONS.RENAMED, previousName + ' -> ' + trimmedName);
    return toCopy(record);
  }

  function replaceLines(actor, id, lines) {
    const record = loadOwned(actor, id);
    if (record.status === 'archived') {
      throw new HttpError(409, 'Cart is archived.');
    }
    const mergedLines = validateAndMergeLines(lines);
    const totals = computeTotals(mergedLines);

    record.lines = totals.lines;
    record.lineCount = totals.lineCount;
    record.subtotalCents = totals.subtotalCents;
    record.discountCents = totals.discountCents;
    record.totalCents = totals.totalCents;
    record.updatedAt = new Date(now()).toISOString();
    carts.set(id, record);
    appendHistory(id, actor.user, ACTIONS.LINES_REPLACED);
    return toCopy(record);
  }

  function archiveCart(actor, id) {
    const record = loadOwned(actor, id);
    if (record.status === 'archived') {
      throw new HttpError(409, 'Cart is already archived.');
    }

    const nowIso = new Date(now()).toISOString();
    record.status = 'archived';
    record.archivedAt = nowIso;
    record.shared = false;
    record.updatedAt = nowIso;
    carts.set(id, record);
    appendHistory(id, actor.user, ACTIONS.ARCHIVED);
    return toCopy(record);
  }

  function restoreCart(actor, id) {
    const record = loadOwned(actor, id);
    if (record.status !== 'archived') {
      throw new HttpError(409, 'Cart is not archived.');
    }
    if (hasActiveNameClash(record.owner, record.name, id)) {
      throw new HttpError(409, 'You already have a cart with that name.');
    }
    if (countActiveCarts(record.owner, id) >= ACTIVE_CART_LIMIT) {
      throw new HttpError(409, 'Active cart limit reached (' + ACTIVE_CART_LIMIT + ').');
    }

    record.status = 'active';
    record.archivedAt = null;
    record.updatedAt = new Date(now()).toISOString();
    carts.set(id, record);
    appendHistory(id, actor.user, ACTIONS.RESTORED);
    return toCopy(record);
  }

  function deleteCart(actor, id) {
    const record = loadOwned(actor, id);
    if (record.status !== 'archived') {
      throw new HttpError(409, 'Archive the cart before deleting it.');
    }

    carts.delete(id);
    historyLog.remove(id);
  }

  function duplicateCart(actor, id) {
    const record = loadOwned(actor, id);
    const copyName = record.name + ' (copy)';

    if (hasActiveNameClash(actor.user, copyName, null)) {
      throw new HttpError(409, 'You already have a cart with that name.');
    }
    if (countActiveCarts(actor.user, null) >= ACTIVE_CART_LIMIT) {
      throw new HttpError(409, 'Active cart limit reached (' + ACTIVE_CART_LIMIT + ').');
    }

    const totals = computeTotals(record.lines.map((line) => Object.assign({}, line)));
    const nowIso = new Date(now()).toISOString();
    const newId = generateId();

    const copyRecord = {
      id: newId,
      name: copyName,
      owner: actor.user,
      status: 'active',
      shared: false,
      lines: totals.lines,
      lineCount: totals.lineCount,
      subtotalCents: totals.subtotalCents,
      discountCents: totals.discountCents,
      totalCents: totals.totalCents,
      createdAt: nowIso,
      updatedAt: nowIso,
      archivedAt: null
    };

    carts.set(newId, copyRecord);
    appendHistory(newId, actor.user, ACTIONS.CREATED);
    appendHistory(id, actor.user, ACTIONS.DUPLICATED, newId);
    return toCopy(copyRecord);
  }

  function shareCart(actor, id) {
    const record = loadOwned(actor, id);
    if (record.status === 'archived') {
      throw new HttpError(409, 'Cart is archived.');
    }

    if (record.shared !== true) {
      record.shared = true;
      record.updatedAt = new Date(now()).toISOString();
      carts.set(id, record);
      appendHistory(id, actor.user, ACTIONS.SHARED);
    }
    return toCopy(record);
  }

  function unshareCart(actor, id) {
    const record = loadOwned(actor, id);

    if (record.shared !== false) {
      record.shared = false;
      record.updatedAt = new Date(now()).toISOString();
      carts.set(id, record);
      appendHistory(id, actor.user, ACTIONS.UNSHARED);
    }
    return toCopy(record);
  }

  // Test-only hook for fixture setup that bypasses owner/status checks,
  // mirroring quotes/store.js's _setStatus.
  function _setStatus(id, status) {
    const record = carts.get(id);
    if (!record) {
      throw new HttpError(404, 'Cart not found.');
    }
    record.status = status;
    record.archivedAt = status === 'archived' ? new Date(now()).toISOString() : null;
    record.updatedAt = new Date(now()).toISOString();
    carts.set(id, record);
    return toCopy(record);
  }

  // Test-only hook for fixture setup that bypasses owner/status checks.
  function _setShared(id, shared) {
    const record = carts.get(id);
    if (!record) {
      throw new HttpError(404, 'Cart not found.');
    }
    record.shared = shared;
    record.updatedAt = new Date(now()).toISOString();
    carts.set(id, record);
    return toCopy(record);
  }

  return {
    createCart,
    getCart,
    listCarts,
    deleteCart,
    getReadableCart,
    getSummary,
    getHistory,
    renameCart,
    replaceLines,
    archiveCart,
    restoreCart,
    duplicateCart,
    shareCart,
    unshareCart,
    _setStatus,
    _setShared
  };
}

const defaultStore = createCartStore();

module.exports = {
  createCartStore,
  HttpError,
  NAME_MIN_LENGTH,
  NAME_MAX_LENGTH,
  ACTIVE_CART_LIMIT,
  MAX_LINES,
  MAX_LINE_QUANTITY,
  createCart: defaultStore.createCart,
  getCart: defaultStore.getCart,
  listCarts: defaultStore.listCarts,
  deleteCart: defaultStore.deleteCart,
  getReadableCart: defaultStore.getReadableCart,
  getSummary: defaultStore.getSummary,
  getHistory: defaultStore.getHistory,
  renameCart: defaultStore.renameCart,
  replaceLines: defaultStore.replaceLines,
  archiveCart: defaultStore.archiveCart,
  restoreCart: defaultStore.restoreCart,
  duplicateCart: defaultStore.duplicateCart,
  shareCart: defaultStore.shareCart,
  unshareCart: defaultStore.unshareCart,
  _setStatus: defaultStore._setStatus,
  _setShared: defaultStore._setShared
};
