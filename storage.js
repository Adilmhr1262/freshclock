// FreshClock — localStorage persistence (no DOM).
// Corrupt stored JSON is preserved under "<key>.corrupt" instead of being
// thrown away, and a throwing storage backend falls back to memory.
'use strict';

var STORE_KEY = 'freshclock-v1';
var CORRUPT_KEY = 'freshclock-v1.corrupt';

function defaultState() {
  return {
    version: 1,
    items: [],
    settings: { theme: 'system', threshold: 3 }
  };
}

// storage: an object with getItem/setItem/removeItem (defaults to localStorage).
// Returns { state, corrupted, memoryFallback }.
function createStore(storage) {
  var backend = storage || (typeof localStorage !== 'undefined' ? localStorage : null);
  var memory = {};
  var memoryFallback = false;

  function backendGet(k) {
    try {
      if (backend) return backend.getItem(k);
      return memory[k] === undefined ? null : memory[k];
    } catch (e) {
      memoryFallback = true;
      return memory[k] === undefined ? null : memory[k];
    }
  }
  function backendSet(k, v) {
    try {
      if (backend) backend.setItem(k, v);
      else memory[k] = v;
    } catch (e) {
      memoryFallback = true;
      memory[k] = v;
    }
  }
  function backendRemove(k) {
    try {
      if (backend) backend.removeItem(k);
      else delete memory[k];
    } catch (e) {
      memoryFallback = true;
      delete memory[k];
    }
  }

  var state = defaultState();
  var corrupted = null;
  var raw = backendGet(STORE_KEY);
  if (raw !== null && raw !== undefined && raw !== '') {
    try {
      var parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.items)) {
        throw new Error('stored data has the wrong shape');
      }
      state = {
        version: 1,
        items: parsed.items,
        settings: {
          theme: ['light', 'dark', 'system'].indexOf(parsed.settings && parsed.settings.theme) !== -1 ? parsed.settings.theme : 'system',
          threshold: [1, 2, 3, 5, 7].indexOf(parsed.settings && parsed.settings.threshold) !== -1 ? parsed.settings.threshold : 3
        }
      };
    } catch (e) {
      corrupted = raw;
      try { backendSet(CORRUPT_KEY, raw); } catch (ignored) { /* keep going */ }
      state = defaultState();
    }
  }

  return {
    key: STORE_KEY,
    corruptKey: CORRUPT_KEY,
    state: state,
    corrupted: corrupted,
    isMemoryFallback: function () { return memoryFallback; },
    save: function () {
      backendSet(STORE_KEY, JSON.stringify(state));
    },
    getCorrupt: function () {
      return backendGet(CORRUPT_KEY);
    },
    clearCorrupt: function () {
      backendRemove(CORRUPT_KEY);
    }
  };
}

var EXPORTS = { createStore: createStore, STORE_KEY: STORE_KEY, CORRUPT_KEY: CORRUPT_KEY, defaultState: defaultState };

// Browser global: window.FreshClockStore
if (typeof window !== 'undefined') {
  window.FreshClockStore = EXPORTS;
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = EXPORTS;
}
