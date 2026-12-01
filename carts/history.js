'use strict';

const ACTIONS = Object.freeze({
  CREATED: 'created',
  RENAMED: 'renamed',
  LINES_REPLACED: 'lines_replaced',
  ARCHIVED: 'archived',
  RESTORED: 'restored',
  SHARED: 'shared',
  UNSHARED: 'unshared',
  DUPLICATED: 'duplicated'
});

function createHistoryLog() {
  const logs = new Map();

  function append(cartId, entry) {
    const stored = Object.freeze({
      at: entry.at,
      actor: entry.actor,
      action: entry.action,
      detail: entry.detail
    });
    const list = logs.get(cartId) || [];
    list.push(stored);
    logs.set(cartId, list);
    return stored;
  }

  function read(cartId) {
    const list = logs.get(cartId) || [];
    return list.map((entry) => {
      const copy = { at: entry.at, actor: entry.actor, action: entry.action };
      if (entry.detail !== undefined) {
        copy.detail = entry.detail;
      }
      return copy;
    });
  }

  function remove(cartId) {
    logs.delete(cartId);
  }

  return { append, read, remove };
}

module.exports = { ACTIONS, createHistoryLog };
