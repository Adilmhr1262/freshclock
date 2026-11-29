// FreshClock — UI (browser only). All data stays in localStorage.
(function () {
  'use strict';

  var Dates = window.FreshClockDates;
  var Logic = window.FreshClockLogic;
  var Store = window.FreshClockStore;
  var Backup = window.FreshClockBackup;

  var store = Store.createStore(window.localStorage);
  var state = store.state;

  var PAGES = ['dashboard', 'food', 'usefirst', 'settings'];
  var currentPage = 'dashboard';
  var editingId = null;
  var lastFocus = null;
  var confirmAction = null;

  function $(id) { return document.getElementById(id); }

  function newId() {
    if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
    return 'id-' + Date.now() + '-' + Math.floor(Math.random() * 1000000);
  }

  function save() {
    store.save();
  }

  function threshold() {
    return state.settings.threshold || Logic.DEFAULT_THRESHOLD;
  }

  function today() {
    return Dates.todayString();
  }

  // ---------- theme ----------
  var mediaDark = window.matchMedia('(prefers-color-scheme: dark)');
  function applyTheme() {
    var t = state.settings.theme || 'system';
    var dark = t === 'dark' || (t === 'system' && mediaDark.matches);
    document.documentElement.setAttribute('data-theme', dark ? 'dark' : 'light');
    var radios = document.querySelectorAll('input[name="theme"]');
    radios.forEach(function (r) { r.checked = (r.value === t); });
  }
  mediaDark.addEventListener('change', applyTheme);

  // ---------- toast ----------
  var toastTimer = null;
  function toast(msg) {
    var el = $('toast');
    el.textContent = msg;
    el.hidden = false;
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.hidden = true; }, 3000);
  }

  // ---------- downloads ----------
  function download(filename, content, type) {
    var blob = new Blob([content], { type: type || 'application/octet-stream' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
  }

  // ---------- navigation ----------
  function pageFromHash() {
    var h = (window.location.hash || '').replace(/^#\/?/, '');
    return PAGES.indexOf(h) !== -1 ? h : 'dashboard';
  }

  function navigate(page) {
    if (window.location.hash !== '#/' + page) {
      window.location.hash = '#/' + page;
    }
    renderPage();
  }

  function renderPage() {
    var next = pageFromHash();
    var prevActive = document.activeElement;
    var prevPageHidden = prevActive && prevActive.closest && prevActive.closest('.page') &&
      prevActive.closest('.page').hidden;
    currentPage = next;
    PAGES.forEach(function (p) {
      $('page-' + p).hidden = (p !== next);
    });
    document.querySelectorAll('[data-nav]').forEach(function (btn) {
      var active = btn.getAttribute('data-nav') === next;
      btn.classList.toggle('is-active', active);
      if (active) btn.setAttribute('aria-current', 'page');
      else btn.removeAttribute('aria-current');
    });
    renderAll();
    if (prevPageHidden) {
      var h = $(next + '-heading');
      if (h) h.focus();
    }
  }

  window.addEventListener('hashchange', renderPage);

  // ---------- rendering ----------
  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined && text !== null) n.textContent = text;
    return n;
  }

  function statusChip(item) {
    var s = Logic.statusFor(item, today(), threshold());
    if (!s) {
      s = item.status === 'consumed' ? 'consumed' : 'discarded';
    }
    var label = Logic.STATUS_LABELS[s] || item.status;
    return el('span', 'chip chip-' + s, label);
  }

  function foodCard(item, actions) {
    var li = el('li', 'food-card');
    li.setAttribute('data-item-id', item.id);

    var head = el('div', 'food-card-head');
    var nameWrap = el('div');
    nameWrap.appendChild(el('div', 'food-name', item.name));
    nameWrap.appendChild(el('div', 'food-meta', item.category + ' · ' + item.location));
    head.appendChild(nameWrap);
    head.appendChild(statusChip(item));
    li.appendChild(head);

    var dl = document.createElement('dl');
    dl.className = 'food-dates';
    var dt = el('dt', null, 'Expires: ');
    var expiryText = Dates.formatDate(item.expiryDate);
    if (item.status === 'active') expiryText += ' (' + Logic.daysLabel(item, today()) + ')';
    var dd = el('dd', null, expiryText);
    dl.appendChild(dt);
    dl.appendChild(dd);
    if (item.purchaseDate) {
      dl.appendChild(el('dt', null, 'Bought: '));
      dl.appendChild(el('dd', null, Dates.formatDate(item.purchaseDate)));
    }
    if (item.openedDate) {
      dl.appendChild(el('dt', null, 'Opened: '));
      dl.appendChild(el('dd', null, Dates.formatDate(item.openedDate)));
    }
    li.appendChild(dl);

    if (item.notes) {
      li.appendChild(el('p', 'food-notes', item.notes));
    }

    var row = el('div', 'food-actions');
    actions.forEach(function (a) {
      var b = el('button', 'btn btn-small' + (a.danger ? ' btn-danger' : ''), a.label);
      b.type = 'button';
      b.setAttribute('data-action', a.action);
      b.setAttribute('data-id', item.id);
      b.addEventListener('click', function () { a.fn(item); });
      row.appendChild(b);
    });
    li.appendChild(row);
    return li;
  }

  function renderDashboard() {
    var t = today();
    $('dashboard-date').textContent = 'Today is ' + Dates.formatDate(t) + '. Warning threshold: ' + threshold() + (threshold() === 1 ? ' day.' : ' days.');
    var stats = Logic.dashboardStats(state.items, t, threshold());
    $('stat-total').textContent = stats.total;
    $('stat-within').textContent = stats.withinDate;
    $('stat-soon').textContent = stats.expiringSoon;
    $('stat-past').textContent = stats.pastExpiry;

    var attention = Logic.attentionItems(state.items, t, threshold(), 5);
    var attList = $('attention-list');
    attList.innerHTML = '';
    attention.forEach(function (item) {
      var li = el('li', 'list-item');
      var main = el('div', 'list-item-main');
      main.appendChild(el('div', 'list-item-name', item.name));
      main.appendChild(el('div', 'list-item-meta', item.category + ' · ' + item.location + ' · ' + Dates.formatDate(item.expiryDate)));
      li.appendChild(main);
      li.appendChild(statusChip(item));
      attList.appendChild(li);
    });
    $('attention-empty').hidden = attention.length > 0;

    var upcoming = state.items
      .filter(function (i) { return i.status === 'active'; })
      .sort(function (a, b) { return a.expiryDate < b.expiryDate ? -1 : a.expiryDate > b.expiryDate ? 1 : a.name.localeCompare(b.name); })
      .slice(0, 8);
    var tl = $('timeline-list');
    tl.innerHTML = '';
    upcoming.forEach(function (item) {
      var li = document.createElement('li');
      li.appendChild(el('span', 'timeline-date', Dates.formatDate(item.expiryDate)));
      var main = el('div', 'list-item-main');
      main.appendChild(el('div', 'list-item-name', item.name));
      main.appendChild(el('div', 'list-item-meta', Logic.daysLabel(item, t)));
      li.appendChild(main);
      tl.appendChild(li);
    });
    $('timeline-empty').hidden = upcoming.length > 0;

    var recent = state.items.slice().sort(function (a, b) {
      return b.createdAt < a.createdAt ? -1 : b.createdAt > a.createdAt ? 1 : 0;
    }).slice(0, 5);
    var rl = $('recent-list');
    rl.innerHTML = '';
    recent.forEach(function (item) {
      var li = el('li', 'list-item');
      var main = el('div', 'list-item-main');
      main.appendChild(el('div', 'list-item-name', item.name));
      main.appendChild(el('div', 'list-item-meta', item.category + ' · added ' + Dates.formatDate((item.createdAt || '').slice(0, 10))));
      li.appendChild(main);
      li.appendChild(statusChip(item));
      rl.appendChild(li);
    });
    $('recent-empty').hidden = recent.length > 0;

    $('dashboard-empty').hidden = state.items.length > 0;
  }

  function renderFood() {
    var opts = {
      search: $('search-input').value,
      category: $('filter-category').value,
      location: $('filter-location').value,
      status: $('filter-status').value,
      sort: $('sort-select').value
    };
    var list = Logic.filterItems(state.items, opts, today(), threshold());
    var grid = $('food-grid');
    grid.innerHTML = '';
    list.forEach(function (item) {
      grid.appendChild(foodCard(item, [
        { label: 'Edit', action: 'edit', fn: openEditDialog },
        { label: 'Duplicate', action: 'duplicate', fn: duplicateItem },
        { label: 'Consumed', action: 'consumed', fn: markConsumed },
        { label: 'Discard', action: 'discard', danger: true, fn: askDiscard },
        { label: 'Delete', action: 'delete', danger: true, fn: askDelete }
      ]));
    });
    $('food-empty').hidden = list.length > 0;
    $('food-count').textContent = list.length === 0
      ? 'No food items.'
      : list.length + (list.length === 1 ? ' item' : ' items') + (list.length !== state.items.length ? ' (filtered from ' + state.items.length + ')' : '');
  }

  function renderUseFirst() {
    var t = today();
    var list = state.items
      .filter(function (i) { return i.status === 'active'; })
      .sort(function (a, b) { return a.expiryDate < b.expiryDate ? -1 : a.expiryDate > b.expiryDate ? 1 : a.name.localeCompare(b.name); });
    var ul = $('usefirst-list');
    ul.innerHTML = '';
    list.forEach(function (item) {
      ul.appendChild(foodCard(item, [
        { label: 'Mark consumed', action: 'consumed', fn: markConsumed },
        { label: 'Discard', action: 'discard', danger: true, fn: askDiscard }
      ]));
    });
    $('usefirst-empty').hidden = list.length > 0;

    var waste = Logic.monthlyWaste(state.items, 6);
    var tbody = $('waste-body');
    tbody.innerHTML = '';
    waste.forEach(function (row) {
      var tr = document.createElement('tr');
      tr.appendChild(el('td', null, Dates.formatMonthKey(row.month)));
      tr.appendChild(el('td', null, String(row.discarded)));
      tr.appendChild(el('td', null, String(row.consumed)));
      tbody.appendChild(tr);
    });
    $('waste-table').hidden = waste.length === 0;
    $('waste-empty').hidden = waste.length > 0;

    var history = state.items
      .filter(function (i) { return i.status === 'consumed' || i.status === 'discarded'; })
      .sort(function (a, b) {
        var ra = a.resolvedAt || a.createdAt, rb = b.resolvedAt || b.createdAt;
        return rb < ra ? -1 : rb > ra ? 1 : 0;
      });
    var hl = $('history-list');
    hl.innerHTML = '';
    history.forEach(function (item) {
      var li = el('li', 'list-item');
      var main = el('div', 'list-item-main');
      main.appendChild(el('div', 'list-item-name', item.name));
      main.appendChild(el('div', 'list-item-meta',
        item.category + ' · expired ' + Dates.formatDate(item.expiryDate) + ' · ' +
        item.status + ' ' + Dates.formatDate((item.resolvedAt || '').slice(0, 10))));
      li.appendChild(main);
      var wrap = el('div');
      wrap.appendChild(statusChip(item));
      var rm = el('button', 'btn btn-small', 'Remove');
      rm.type = 'button';
      rm.addEventListener('click', function () { askDelete(item); });
      wrap.appendChild(rm);
      li.appendChild(wrap);
      hl.appendChild(li);
    });
    $('history-empty').hidden = history.length > 0;
  }

  function renderSettings() {
    $('threshold-select').value = String(threshold());
    $('corrupt-box').hidden = !store.corrupted;
    applyTheme();
  }

  function renderAll() {
    renderDashboard();
    renderFood();
    renderUseFirst();
    renderSettings();
  }

  // ---------- item actions ----------
  function findItem(id) {
    return state.items.find(function (i) { return i.id === id; }) || null;
  }

  function markConsumed(item) {
    item.status = 'consumed';
    item.resolvedAt = new Date().toISOString();
    save();
    renderAll();
    toast('Marked as consumed: ' + item.name);
  }

  function askDiscard(item) {
    openConfirm(
      'Discard this food?',
      '“' + item.name + '” will move to your history as discarded. This cannot be undone from the history list.',
      function () {
        item.status = 'discarded';
        item.resolvedAt = new Date().toISOString();
        save();
        renderAll();
        toast('Discarded: ' + item.name);
      }
    );
  }

  function askDelete(item) {
    openConfirm(
      'Delete this food?',
      '“' + item.name + '” will be removed completely, including from history. This cannot be undone.',
      function () {
        state.items = state.items.filter(function (i) { return i.id !== item.id; });
        save();
        renderAll();
        toast('Deleted: ' + item.name);
      }
    );
  }

  function duplicateItem(item) {
    var copy = JSON.parse(JSON.stringify(item));
    copy.id = newId();
    copy.createdAt = new Date().toISOString();
    copy.resolvedAt = null;
    copy.status = 'active';
    if (copy.name.length + 7 <= 100) copy.name = copy.name + ' (copy)';
    state.items.push(copy);
    save();
    renderAll();
    toast('Duplicated: ' + copy.name);
  }

  // ---------- dialogs ----------
  function trapTab(e, overlay) {
    if (e.key !== 'Tab') return;
    var focusables = overlay.querySelectorAll('button, input, select, textarea, [tabindex]:not([tabindex="-1"])');
    var list = Array.prototype.filter.call(focusables, function (n) { return !n.disabled && n.offsetParent !== null; });
    if (!list.length) return;
    var first = list[0], last = list[list.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  }

  function openOverlay(overlay) {
    lastFocus = document.activeElement;
    overlay.hidden = false;
    overlay.addEventListener('keydown', function handler(e) {
      trapTab(e, overlay);
      if (e.key === 'Escape') { e.preventDefault(); closeOverlay(overlay); }
    });
  }

  function closeOverlay(overlay) {
    overlay.hidden = true;
    if (lastFocus && lastFocus.focus) lastFocus.focus();
  }

  function openConfirm(title, text, action) {
    $('confirm-title').textContent = title;
    $('confirm-text').textContent = text;
    confirmAction = action;
    openOverlay($('confirm-dialog'));
    $('confirm-yes-btn').focus();
  }

  function openFoodDialog(item) {
    editingId = item ? item.id : null;
    $('food-dialog-title').textContent = item ? 'Edit food' : 'Add food';
    $('f-name').value = item ? item.name : '';
    $('f-category').value = item ? item.category : '';
    $('f-location').value = item ? item.location : '';
    $('f-purchase').value = item && item.purchaseDate ? item.purchaseDate : '';
    $('f-opened').value = item && item.openedDate ? item.openedDate : '';
    $('f-expiry').value = item ? item.expiryDate : '';
    $('f-notes').value = item && item.notes ? item.notes : '';
    $('form-error').hidden = true;
    openOverlay($('food-dialog'));
    $('f-name').focus();
  }

  function openEditDialog(item) { openFoodDialog(item); }

  function saveFoodForm(e) {
    e.preventDefault();
    var input = {
      name: $('f-name').value.trim(),
      category: $('f-category').value,
      location: $('f-location').value,
      purchaseDate: $('f-purchase').value || null,
      openedDate: $('f-opened').value || null,
      expiryDate: $('f-expiry').value,
      notes: $('f-notes').value
    };
    var errors = Logic.validateItem(input, today());
    if (errors.length) {
      var err = $('form-error');
      err.textContent = errors.join(' ');
      err.hidden = false;
      return;
    }
    if (editingId) {
      var existing = findItem(editingId);
      if (existing) {
        existing.name = input.name;
        existing.category = input.category;
        existing.location = input.location;
        existing.purchaseDate = input.purchaseDate;
        existing.openedDate = input.openedDate;
        existing.expiryDate = input.expiryDate;
        existing.notes = input.notes;
      }
      toast('Updated: ' + input.name);
    } else {
      state.items.push({
        id: newId(),
        name: input.name,
        category: input.category,
        location: input.location,
        purchaseDate: input.purchaseDate,
        openedDate: input.openedDate,
        expiryDate: input.expiryDate,
        notes: input.notes,
        status: 'active',
        createdAt: new Date().toISOString(),
        resolvedAt: null
      });
      toast('Added: ' + input.name);
    }
    save();
    closeOverlay($('food-dialog'));
    renderAll();
  }

  // ---------- wiring ----------
  document.querySelectorAll('[data-nav]').forEach(function (btn) {
    btn.addEventListener('click', function () { navigate(btn.getAttribute('data-nav')); });
  });

  $('quick-add-btn').addEventListener('click', function () { openFoodDialog(null); });
  $('empty-add-btn').addEventListener('click', function () { openFoodDialog(null); });
  $('add-food-btn').addEventListener('click', function () { openFoodDialog(null); });
  $('food-form').addEventListener('submit', saveFoodForm);
  $('food-cancel-btn').addEventListener('click', function () { closeOverlay($('food-dialog')); });

  $('confirm-yes-btn').addEventListener('click', function () {
    var action = confirmAction;
    confirmAction = null;
    closeOverlay($('confirm-dialog'));
    if (action) action();
  });
  $('confirm-no-btn').addEventListener('click', function () { closeOverlay($('confirm-dialog')); });

  ['search-input', 'filter-category', 'filter-location', 'filter-status', 'sort-select'].forEach(function (id) {
    $(id).addEventListener('input', renderFood);
    $(id).addEventListener('change', renderFood);
  });

  document.querySelectorAll('input[name="theme"]').forEach(function (r) {
    r.addEventListener('change', function () {
      state.settings.theme = r.value;
      save();
      applyTheme();
    });
  });

  $('threshold-select').addEventListener('change', function () {
    state.settings.threshold = Number($('threshold-select').value);
    save();
    renderAll();
    toast('Warning threshold set to ' + state.settings.threshold + ' days.');
  });

  $('export-json-btn').addEventListener('click', function () {
    var data = Backup.buildBackup(state);
    download('freshclock-backup-' + today() + '.json', JSON.stringify(data, null, 2), 'application/json');
    toast('JSON backup downloaded.');
  });

  $('export-csv-btn').addEventListener('click', function () {
    download('freshclock-food-' + today() + '.csv', Backup.itemsCsv(state.items), 'text/csv');
    toast('Food list CSV downloaded.');
  });

  $('export-history-csv-btn').addEventListener('click', function () {
    download('freshclock-history-' + today() + '.csv', Backup.historyCsv(state.items), 'text/csv');
    toast('History CSV downloaded.');
  });

  $('import-file').addEventListener('change', function () {
    var file = $('import-file').files && $('import-file').files[0];
    var errEl = $('import-error');
    errEl.hidden = true;
    if (!file) return;
    var reader = new FileReader();
    reader.onload = function () {
      var result;
      try {
        result = Backup.validateBackup(JSON.parse(String(reader.result)), today());
      } catch (e) {
        result = { errors: ['File is not valid JSON.'] };
      }
      if (result.errors) {
        errEl.textContent = 'Import failed: ' + result.errors.join(' ');
        errEl.hidden = false;
        $('import-file').value = '';
        return;
      }
      state.items = result.state.items;
      state.settings = result.state.settings;
      save();
      renderAll();
      toast('Backup imported: ' + state.items.length + ' items.');
      $('import-file').value = '';
    };
    reader.onerror = function () {
      errEl.textContent = 'Import failed: the file could not be read.';
      errEl.hidden = false;
    };
    reader.readAsText(file);
  });

  $('download-corrupt-btn').addEventListener('click', function () {
    var raw = store.getCorrupt();
    if (raw) download('freshclock-corrupt-data.txt', raw, 'text/plain');
  });

  $('delete-all-input').addEventListener('input', function () {
    $('delete-all-btn').disabled = $('delete-all-input').value !== 'DELETE';
  });

  $('delete-all-btn').addEventListener('click', function () {
    if ($('delete-all-input').value !== 'DELETE') return;
    openConfirm(
      'Delete all data?',
      'Every food item, all history, and your settings will be removed from this device. This cannot be undone.',
      function () {
        var fresh = Store.defaultState();
        state.items = fresh.items;
        state.settings = fresh.settings;
        store.clearCorrupt();
        $('delete-all-input').value = '';
        $('delete-all-btn').disabled = true;
        save();
        renderAll();
        toast('All data deleted.');
      }
    );
  });

  // ---------- init ----------
  if (store.corrupted) {
    toast('Saved data was damaged, so FreshClock started empty. A copy is kept in Settings.');
  }
  applyTheme();
  renderPage();

  if ('serviceWorker' in navigator) {
    window.addEventListener('load', function () {
      navigator.serviceWorker.register('sw.js').catch(function () { /* offline support is optional */ });
    });
  }
})();
