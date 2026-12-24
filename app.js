/**
 * Finance Rp — Style C (Neon Bento Glass) Standalone iOS PWA
 * Zero-build vanilla JS app connecting to Google Sheets via Apps Script JSON API.
 */
(() => {
  'use strict';

  const DEFAULT_API_URL =
    'https://script.google.com/macros/s/AKfycbzcT_WsYrh0a4xV8lX80C8MVrhlX-woy6SrBlveLpAVyo2xi_ZAP0BQ_hyXAeZGt_Rt4A/exec';

  const STORAGE = {
    config: 'finrp_config_v1',
    cache: 'finrp_cache_v1',
    prefs: 'finrp_prefs_v1',
  };

  const state = {
    config: loadJSON(STORAGE.config, null), // { apiUrl, token, pin, demo }
    prefs: loadJSON(STORAGE.prefs, { privacy: false, hideInternal: true, togetherRatio: 50 }),
    data: loadJSON(STORAGE.cache, null),
    tab: 'home', // home | together | cards | wallets
    viewMode: 'cycle', // cycle | calendar
    syncStatus: 'idle', // idle | syncing | live | error
    syncMessage: '',
    lastSyncedAt: 0,
    locked: false,
    pinInput: '',
    pinError: '',
    filters: { group: 'ALL', category: 'ALL', method: 'ALL', dateFrom: '', dateTo: '' },
    ccFilter: { check: 'ALL', paid: 'ALL' },
    selectedCard: '',
    togDrill: null,
    sheet: null, // null | add | filter | more | history | budget | receivables | goals | settings | wallet | transfer | split | confirmDelete | editTx | verifiedList
    searchQuery: '',
        recMonth: 'ALL',
        walletMutRange: 'ALL', // ALL | cycle | month | custom
    walletMutFrom: '',
    walletMutTo: '',
    editingWalletMeta: false,
    activeWallet: null,
    activeSplitTx: null,
    editingBudgetCat: null,
    editingTxId: null,
    pendingDeleteId: null,
    hiddenIds: new Set(),
    pendingDeletes: new Map(), // id -> timeoutId
    toast: null,
    draft: emptyDraft(),
  };

  let toastTimer = null;

  function loadJSON(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch (_) {
      return fallback;
    }
  }

  function saveJSON(key, val) {
    try {
      localStorage.setItem(key, JSON.stringify(val));
    } catch (_) { /* quota ignored */ }
  }

  function emptyDraft() {
    return {
      type: 'Expense',
      amountRaw: '',
      merchant: '',
      date: todayISO(),
      paymentMethod: '',
      category: '',
      spendingGroup: 'Personal',
      paidBy: 'You',
      splitFriend: '',
      splitDiv: 2,
      myPortionRaw: '',
      notes: '',
    };
  }

  function todayISO() {
    const d = new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }

  function esc(s) {
    return String(s ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function csvCell(v) {
    const str = String(v ?? '');
    if (/[",\n\r]/.test(str)) return `"${str.replace(/"/g, '""')}"`;
    return str;
  }

  function normKey(s) {
    return String(s || '').toLowerCase().replace(/\s+/g, '').trim();
  }

  function fmt(n) {
    const num = Math.round(Number(n) || 0);
    const sign = num < 0 ? '-' : '';
    return sign + 'Rp ' + Math.abs(num).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  }

  function fmtShort(n) {
    const num = Number(n) || 0;
    const abs = Math.abs(num);
    const sign = num < 0 ? '-' : '';
    if (abs >= 1e9) return sign + 'Rp ' + (abs / 1e9).toFixed(1).replace(/\.0$/, '') + 'B';
    if (abs >= 1e6) return sign + 'Rp ' + (abs / 1e6).toFixed(abs >= 1e7 ? 1 : 2).replace(/\.?0+$/, '') + 'M';
    if (abs >= 1e3) return sign + 'Rp ' + Math.round(abs / 1e3) + 'K';
    return fmt(num);
  }

  function fmtDigits(s) {
    const d = String(s || '').replace(/\D/g, '');
    return d ? d.replace(/\B(?=(\d{3})+(?!\d))/g, '.') : '';
  }

  function parseDigits(s) {
    return Number(String(s || '').replace(/\D/g, '')) || 0;
  }

  function catIcon(cat) {
    const k = normKey(cat);
    if (k.includes('food') || k.includes('drink') || k.includes('eat') || k.includes('grocer')) return '🍽️';
    if (k.includes('transport') || k.includes('charge') || k.includes('toll') || k.includes('grab') || k.includes('fuel')) return '🚗';
    if (k.includes('bill') || k.includes('sub') || k.includes('ipl') || k.includes('util')) return '📄';
    if (k.includes('insur')) return '🛡️';
    if (k.includes('family') || k.includes('treat')) return '🎁';
    if (k.includes('shop')) return '🛍️';
    if (k.includes('entertain') || k.includes('fun') || k.includes('movie')) return '🎬';
    if (k.includes('health') || k.includes('med')) return '💊';
    if (k.includes('fix') || k.includes('fee')) return '📌';
    if (k.includes('income') || k.includes('salary')) return '💰';
    if (k.includes('internal')) return '⇄';
    return '💳';
  }

  function groupBadge(group) {
    const g = String(group || 'Personal').trim();
    const k = g.toLowerCase();
    const cls = k === 'together' ? 'purple' : k === 'split bill' ? 'sky' : 'neutral';
    const label = k === 'split bill' ? 'Split' : g;
    return `<span class="badge ${cls}">${esc(label)}</span>`;
  }

  function ringSvg(pct, size, stroke, color) {
    const r = (size - stroke) / 2;
    const c = 2 * Math.PI * r;
    const dash = c * (Math.min(100, Math.max(0, pct)) / 100);
    return `<svg width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" style="transform:rotate(-90deg)">
      <circle cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke="rgba(255,255,255,0.12)" stroke-width="${stroke}"/>
      <circle cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke="${color}" stroke-width="${stroke}" stroke-linecap="round" stroke-dasharray="${dash} ${c}"/>
    </svg>`;
  }

  function isPartnerTx(tx) {
    const n = String(tx.notes || '').toLowerCase();
    const m = String(tx.paymentMethod || '').toLowerCase();
    return n.includes('partner') || m.includes('partner');
  }

 function isInternalTx(tx) {
  const type = String(tx?.type || '').trim().toLowerCase();
  const cat = String(tx?.category || '').trim().toLowerCase();
  const merch = String(tx?.merchant || '').trim().toLowerCase();
  const notes = String(tx?.notes || '').trim().toLowerCase();
  return (
    type === 'transfer' ||
    type === 'internal' ||
    cat === 'internal' ||
    cat === 'transfer' ||
    cat === 'payback' ||
    merch.startsWith('transfer') ||
    merch.includes('→') ||
    notes.includes('[transfer]') ||
    notes.includes('wallet transfer')
  );
}



function isTrueIncomeTx(tx) {
  const type = String(tx?.type || '').trim().toLowerCase();
  if (type !== 'income') return false;
  if (isInternalTx(tx)) return false;
  return true;
}


  function showToast(msg, opts = {}) {
    clearTimeout(toastTimer);
    state.toast = { msg, error: !!opts.error, undoId: opts.undoId || null };
    render();
    toastTimer = setTimeout(() => {
      state.toast = null;
      render();
    }, opts.duration || 3800);
  }

  // ---------- Demo dataset (optional preview before connecting Sheet) ----------
  function makeDemoData() {
    return {
      viewMode: state.viewMode,
      activeCycleKey: '2026-12',
      availableCycles: [
        { key: '2026-12', label: '24 Nov – 23 Dec' },
        { key: '2026-11', label: '24 Oct – 23 Nov' },
      ],
      settings: {
        cycleStartDay: 24,
        excludeInternal: true,
        categories: [
          { name: 'Food & Drink' },
          { name: 'Transport & Toll' },
          { name: 'Bills & Subs' },
          { name: 'Shopping' },
          { name: 'Health' },
          { name: 'Family' },
        ],
      },
      togetherBudget: 5000000,
      budgets: {
        'Food & Drink': 5000000,
        'Transport & Toll': 2500000,
        'Bills & Subs': 3000000,
        'Shopping': 3500000,
        'Health': 1500000,
        'Family': 2000000,
      },
      wallets: [
        { name: 'BCA Main', startingBalance: 30000000, currentBalance: 32450000, balanceAsOf: '2026-01-01', isCreditCard: false, creditLimit: 0, active: true },
        { name: 'Seabank', startingBalance: 25000000, currentBalance: 29800000, balanceAsOf: '2026-01-01', isCreditCard: false, creditLimit: 0, active: true },
        { name: 'GoPay', startingBalance: 1000000, currentBalance: 1950000, balanceAsOf: '2026-01-01', isCreditCard: false, creditLimit: 0, active: true },
        { name: 'CIMB', startingBalance: 0, currentBalance: 4920000, balanceAsOf: '2026-01-01', isCreditCard: true, creditLimit: 50000000, active: true },
      ],
      transactions: [
        { id: 'demo-1', date: todayISO(), type: 'Expense', merchant: 'Kopi Kenangan', totalAmount: 48000, category: 'Food & Drink', paymentMethod: 'CIMB', spendingGroup: 'Personal', verified: 'FALSE', paidStatus: 'Unpaid', notes: '' },
        { id: 'demo-2', date: '2026-12-20', type: 'Expense', merchant: 'Grand Lucky', totalAmount: 642000, category: 'Food & Drink', paymentMethod: 'BCA Main', spendingGroup: 'Together', verified: 'TRUE', paidStatus: 'Paid', notes: 'Monthly groceries' },
        { id: 'demo-3', date: '2026-12-18', type: 'Expense', merchant: 'Sushi Hiro', totalAmount: 890000, category: 'Food & Drink', paymentMethod: 'CIMB', spendingGroup: 'Split Bill', verified: 'TRUE', paidStatus: 'Paid', notes: 'w/ Andi' },
        { id: 'demo-4', date: '2026-12-15', type: 'Expense', merchant: 'PLN & WiFi', totalAmount: 980000, category: 'Bills & Subs', paymentMethod: 'BCA Main', spendingGroup: 'Together', verified: 'TRUE', paidStatus: 'Paid', notes: '[Partner] Monthly' },
        { id: 'demo-5', date: '2026-12-14', type: 'Expense', merchant: 'Shell Super', totalAmount: 410000, category: 'Transport & Toll', paymentMethod: 'CIMB', spendingGroup: 'Personal', verified: 'TRUE', paidStatus: 'Unpaid', notes: '' },
        { id: 'demo-6', date: '2026-12-01', type: 'Income', merchant: 'Monthly Salary', totalAmount: 28500000, category: 'Income', paymentMethod: 'BCA Main', spendingGroup: 'Personal', verified: 'TRUE', paidStatus: 'Paid', notes: '' },
      ],
      receivables: [
        { friend: 'Andi', merchant: 'Sushi Hiro', date: '2026-12-18', owed: 445000, balance: 445000 },
      ],
      goals: [
        { name: 'Emergency Fund', targetDate: '2027-06-30', saved: 42000000, target: 60000000 },
        { name: 'Japan Trip', targetDate: '2027-10-15', saved: 18500000, target: 35000000 },
      ],
    };
  }

  // ---------- API Client (CORS simple POST with text/plain) ----------
  async function apiCall(action, args = {}) {
    if (!state.config || state.config.demo) {
      throw new Error('Running in demo mode');
    }
    const res = await fetch(state.config.apiUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({
        token: state.config.token,
        action,
        args,
      }),
      redirect: 'follow',
    });
    if (!res.ok) {
      throw new Error(`Network error (${res.status})`);
    }
    const json = await res.json();
    if (!json || json.ok !== true) {
      throw new Error((json && json.error) || 'Request failed');
    }
    return json.data;
  }

  function applyDashboardData(data) {
  if (!data) return;
  const prevData = state.data || {};
  const merged = {
    ...prevData,
    ...data,
    wallets: (Array.isArray(data.wallets) && data.wallets.length) ? data.wallets : (prevData.wallets || []),
    transactions: (Array.isArray(data.transactions) && data.transactions.length) ? data.transactions : (prevData.transactions || []),
    activeCycleKey: data.activeCycleKey || prevData.activeCycleKey || '',
  };
  state.data = merged;
  state.viewMode = data.viewMode || state.viewMode;
  state.lastSyncedAt = Date.now();
  state.syncStatus = 'live';
  state.syncMessage = '';
  if (!state.config?.demo) {
    saveJSON(STORAGE.cache, merged);
  }
  const ccWallets = (merged.wallets || []).filter((w) => w.active !== false && w.isCreditCard);
  if (ccWallets.length && !ccWallets.some((w) => normKey(w.name) === normKey(state.selectedCard))) {
    state.selectedCard = ccWallets[0].name;
  }
  render();
}

  async function refreshData(cycleKey, overrideMode) {
    if (!state.config) return;
    const mode = overrideMode || state.viewMode;
    if (state.config.demo) {
      state.viewMode = mode;
      if (!state.data) state.data = makeDemoData();
      state.syncStatus = 'live';
      render();
      return;
    }
    state.syncStatus = 'syncing';
    render();
    try {
      const data = await apiCall('getDashboardData', {
        cycleKey: cycleKey !== undefined ? cycleKey : (state.data?.activeCycleKey || ''),
        viewMode: mode,
      });
      applyDashboardData(data);
    } catch (err) {
      state.syncStatus = 'error';
      state.syncMessage = err.message || String(err);
      showToast('Sync failed: ' + state.syncMessage, { error: true });
    }
  }

  // ---------- Computed helpers ----------
  function getActiveTransactions() {
    const raw = (state.data?.transactions || []).filter((t) => !t.deleted && !state.hiddenIds.has(t.id));
    return raw.map((t) => ({
      ...t,
      totalAmount: Number(t.totalAmount) || 0,
      verifiedBool: String(t.verified || '').toUpperCase() === 'TRUE' || t.verified === true,
      paidBool: String(t.paidStatus || '').toLowerCase() === 'paid',
    }));
  }

  function getFilteredTransactions() {
    const { group, category, method, dateFrom, dateTo } = state.filters;
    return getActiveTransactions().filter((tx) => {
      if (state.prefs.hideInternal && isInternalTx(tx)) return false;
      if (dateFrom && tx.date < dateFrom) return false;
      if (dateTo && tx.date > dateTo) return false;
      if (group !== 'ALL' && tx.spendingGroup !== group) return false;
      if (category !== 'ALL' && normKey(tx.category) !== normKey(category)) return false;
      if (method !== 'ALL' && tx.paymentMethod !== method) return false;
      return true;
    });
  }

  function getPeriodPacing() {
    const startDay = state.viewMode === 'calendar' ? 1 : (Number(state.data?.settings?.cycleStartDay) || 24);
    const activeKey = state.data?.activeCycleKey || '';
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    const m = /^(\d{4})-(\d{2})/.exec(activeKey);
    let start, end;
    if (m) {
      const y = Number(m[1]);
      const mo = Number(m[2]) - 1;
      if (state.viewMode === 'calendar') {
        start = new Date(y, mo, 1);
        end = new Date(y, mo + 1, 0);
      } else {
        start = new Date(y, mo - 1, startDay);
        end = new Date(y, mo, startDay - 1);
      }
    } else {
      const d = today.getDate();
      if (state.viewMode === 'calendar') {
        start = new Date(today.getFullYear(), today.getMonth(), 1);
        end = new Date(today.getFullYear(), today.getMonth() + 1, 0);
      } else if (d >= startDay) {
        start = new Date(today.getFullYear(), today.getMonth(), startDay);
        end = new Date(today.getFullYear(), today.getMonth() + 1, startDay - 1);
      } else {
        start = new Date(today.getFullYear(), today.getMonth() - 1, startDay);
        end = new Date(today.getFullYear(), today.getMonth(), startDay - 1);
      }
    }

    const totalDays = Math.max(1, Math.round((end - start) / 86400000) + 1);
    const rawDay = Math.round((today - start) / 86400000) + 1;
    const isPast = today > end;
    const isFuture = today < start;
    const day = isPast ? totalDays : isFuture ? 0 : Math.min(totalDays, Math.max(1, rawDay));
    const daysLeft = isPast ? 0 : isFuture ? totalDays : Math.max(1, totalDays - day + 1);
    return { day, totalDays, daysLeft, isPast, isFuture };
  }

  function buildSparkline(txs) {
    const labels = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];
    const buckets = [];
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    for (let i = 6; i >= 0; i--) {
      const d = new Date(today);
      d.setDate(today.getDate() - i);
      const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      const sum = txs
        .filter((t) => t.type === 'Expense' && t.date === iso)
        .reduce((a, b) => a + b.totalAmount, 0);
      buckets.push({ label: labels[d.getDay()], sum, isToday: i === 0 });
    }
    return buckets;
  }

  function getActiveCycleIndex() {
    const list = state.data?.availableCycles || [];
    const key = state.data?.activeCycleKey;
    return list.findIndex((c) => c.key === key);
  }

  function getActiveCycleLabel() {
    const list = state.data?.availableCycles || [];
    const idx = getActiveCycleIndex();
    return idx >= 0 ? list[idx].label : (state.data?.activeCycleKey || 'Current');
  }

  function getRecentMerchants() {
    const seen = new Set();
    const out = [];
    for (const tx of getActiveTransactions()) {
      if (tx.type !== 'Expense' || !tx.merchant) continue;
      const k = tx.merchant.trim().toLowerCase();
      if (!seen.has(k)) {
        seen.add(k);
        out.push({ merchant: tx.merchant, category: tx.category, method: tx.paymentMethod });
      }
      if (out.length >= 5) break;
    }
    return out;
  }

  function activeFilterCount() {
    const f = state.filters;
    return (
      (f.group !== 'ALL' ? 1 : 0) +
      (f.category !== 'ALL' ? 1 : 0) +
      (f.method !== 'ALL' ? 1 : 0) +
      (f.dateFrom ? 1 : 0) +
      (f.dateTo ? 1 : 0) +
      (!state.prefs.hideInternal ? 1 : 0)
    );
  }

  // ---------- Views ----------
  function renderSetupScreen() {
    const preUrl = state.config?.apiUrl || DEFAULT_API_URL;
    return `
      <div class="full-overlay">
        <div style="display:flex;flex-direction:column;align-items:center;text-align:center;gap:10px;">
          <div class="brand-logo">Rp</div>
          <h1 class="screen-title" style="font-size:26px;">Finance Rp</h1>
          <p class="muted" style="margin:0;font-size:14px;line-height:1.5;">
            Connect your secured Google Apps Script endpoint to load your live Google Sheet.
          </p>
        </div>

        <div class="glass" style="display:flex;flex-direction:column;gap:12px;">
          <div>
            <label class="field-label" for="setupUrl">Apps Script Web App URL (/exec)</label>
            <input id="setupUrl" class="input-box" type="url" value="${esc(preUrl)}" placeholder="https://script.google.com/macros/s/.../exec" />
          </div>
          <div>
            <label class="field-label" for="setupToken">Secret API Token (from Script Properties)</label>
            <input id="setupToken" class="input-box" type="password" value="${esc(state.config?.token || '')}" placeholder="Enter your API_TOKEN" />
          </div>
          <div>
            <label class="field-label" for="setupPin">Optional 4-digit App Lock PIN</label>
            <input id="setupPin" class="input-box tabular" inputmode="numeric" maxlength="4" value="${esc(state.config?.pin || '')}" placeholder="Leave blank for no PIN" />
          </div>
          <button data-act="connectSubmit" class="btn-primary tap">Test &amp; Connect</button>
          <button data-act="enterDemo" class="btn-secondary tap">Preview with Demo Data</button>
        </div>

        <p class="muted" style="margin:0;font-size:12px;text-align:center;line-height:1.5;">
          Stored only on this device. Install via Safari → <strong>Share → Add to Home Screen</strong> for full-screen iOS mode.
        </p>
      </div>
    `;
  }

  function renderPinLock() {
    return `
      <div class="full-overlay" style="text-align:center;">
        <div class="brand-logo" style="margin:0 auto;">Rp</div>
        <div>
          <h2 class="screen-title" style="font-size:22px;">Finance Rp Locked</h2>
          <p class="muted" style="margin:6px 0 0 0;font-size:13px;">Enter your 4-digit PIN</p>
        </div>
        <div class="pin-dots">
          ${[0, 1, 2, 3].map((i) => `<div class="pin-dot ${i < state.pinInput.length ? 'filled' : ''}"></div>`).join('')}
        </div>
        <div style="min-height:18px;font-size:13px;color:var(--red);font-weight:600;">${esc(state.pinError)}</div>
        <div class="keypad">
          ${['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', '⌫'].map((k) =>
            k === '' ? '<div></div>' : `<button data-act="pinKey" data-val="${k}" class="key-btn tap">${k}</button>`
          ).join('')}
        </div>
      </div>
    `;
  }

  function renderHeader() {
    const titles = { home: 'Finance Rp', together: 'Together', cards: 'Cards', wallets: 'Wallets' };
    const cycles = state.data?.availableCycles || [];
    const idx = getActiveCycleIndex();
    const canOlder = idx >= 0 && idx < cycles.length - 1;
    const canNewer = idx > 0;
    const fCount = activeFilterCount();

    const syncCls = state.syncStatus === 'syncing' ? 'syncing' : state.syncStatus === 'error' ? 'error' : '';
    const syncText = state.config?.demo
      ? '● Demo'
      : state.syncStatus === 'syncing'
        ? '↻ Syncing'
        : state.syncStatus === 'error'
          ? '● Retry'
          : '● Live';

    return `
      <header class="top-header">
        <div class="header-row">
          <h1 class="screen-title">${titles[state.tab]}</h1>
          <div class="header-actions">
            <button data-act="togglePrivacy" class="icon-btn tap" title="Privacy blur">${state.prefs.privacy ? '🙈' : '👁'}</button>
            <button data-act="openSheet" data-val="more" class="icon-btn tap" title="More tools">☰</button>
            <button data-act="refresh" class="sync-pill tap ${syncCls}" title="Tap to refresh">${syncText}</button>
          </div>
        </div>
        <div class="header-row">
          <div class="period-bar">
            <button data-act="cycleOlder" class="period-arrow tap" ${canOlder ? '' : 'disabled'} title="Previous period">‹</button>
            <span class="period-label">${esc(getActiveCycleLabel())}</span>
            <button data-act="cycleNewer" class="period-arrow tap" ${canNewer ? '' : 'disabled'} title="Next period">›</button>
          </div>
          <div class="header-right-controls">
            <button data-act="openSheet" data-val="filter" class="chip-btn tap ${fCount ? 'active' : ''}">
              Filter${fCount ? ` (${fCount})` : ''}
            </button>
            <div class="mode-toggle">
              <button data-act="mode" data-val="cycle" class="${state.viewMode === 'cycle' ? 'active' : ''}">Cyc</button>
              <button data-act="mode" data-val="calendar" class="${state.viewMode === 'calendar' ? 'active' : ''}">Mo</button>
            </div>
          </div>
        </div>
      </header>
    `;
  }

  function renderHome() {
    const filtered = getFilteredTransactions();
    const pacing = getPeriodPacing();
    let income = 0, expense = 0, split = 0, together = 0;

    const budgetRows = {};
    Object.entries(state.data?.budgets || {}).forEach(([name, amt]) => {
      const k = normKey(name);
      if (!budgetRows[k]) budgetRows[k] = { label: name, budget: 0, actual: 0 };
      budgetRows[k].budget += Number(amt) || 0;
    });

  filtered.forEach((tx) => {
    if (isTrueIncomeTx(tx) && !isInternalTx(tx)) { income += tx.totalAmount; return; }
    if (tx.type === 'Refund') { expense -= tx.totalAmount; return; }
    if (tx.type !== 'Expense') return;
      expense += tx.totalAmount;
      if (tx.spendingGroup === 'Split Bill') split += tx.totalAmount;
      if (tx.spendingGroup === 'Together') together += tx.totalAmount;
      const k = normKey(tx.category);
      if (!budgetRows[k]) budgetRows[k] = { label: tx.category || 'Other', budget: 0, actual: 0 };
      budgetRows[k].actual += tx.totalAmount;
    });

    const visibleCats = Object.entries(budgetRows)
      .filter(([k, r]) => !['internal', 'income', 'payback'].includes(k) && (r.actual > 0 || r.budget > 0))
      .map(([, r]) => ({ ...r, pct: r.budget > 0 ? Math.round((r.actual / r.budget) * 100) : 0 }));

    const totalBudget = visibleCats.reduce((a, b) => a + b.budget, 0);
    const totalPct = totalBudget > 0 ? Math.round((expense / totalBudget) * 100) : 0;
    const safePerDay = pacing.daysLeft > 0 ? Math.max(0, Math.round((totalBudget - expense) / pacing.daysLeft)) : 0;
    const overCats = visibleCats.filter((c) => c.budget > 0 && c.actual > c.budget);
    const ringColor = totalPct >= 100 ? '#f87171' : totalPct >= 85 ? '#fbbf24' : '#34d399';

    const openRecs = (state.data?.receivables || []).filter((r) => !r.paid && Number(r.balance) > 0);
    const openRecSum = openRecs.reduce((a, b) => a + (Number(b.balance) || 0), 0);
    const togBudget = Number(state.data?.togetherBudget) || 0;

    const spark = buildSparkline(filtered);
    const maxSpark = Math.max(...spark.map((b) => b.sum), 1);
    const sparkAvg = spark.reduce((a, b) => a + b.sum, 0) / 7;
  const recentQuery = String(state.recentQuery || state.searchQuery || '').trim().toLowerCase();
  const recentList = sortTxLatestFirst(filtered).filter((t) => {
    if (!recentQuery) return true;
    return `${t.merchant || ''} ${t.category || ''} ${t.notes || ''} ${t.paymentMethod || ''} ${t.friends || ''}`.toLowerCase().includes(recentQuery);
  });

    return `
      ${overCats.length ? `<div class="alert-box">⚠️ Over budget: ${overCats.map((c) => `${esc(c.label)} (${c.pct}%)`).join(' • ')}</div>` : ''}

      <div class="hero-bento bento-flex">
        <div class="ring-wrap">
          ${ringSvg(totalPct, 88, 8, ringColor)}
          <div class="ring-center">
            <span class="ring-pct tabular">${totalBudget > 0 ? `${totalPct}%` : '—'}</span>
            <span class="ring-sub">used</span>
          </div>
        </div>
        <div class="min-w-0" style="flex:1;display:flex;flex-direction:column;gap:4px;">
          <div class="row-between">
            <span style="font-size:12px;font-weight:600;color:var(--emerald);">
              ${pacing.isPast ? '✓ Cycle Complete' : pacing.isFuture ? 'Upcoming' : `✦ Day ${pacing.day}/${pacing.totalDays}`}
            </span>
            <span class="muted tabular" style="font-size:12px;">${pacing.isPast ? '' : `${pacing.daysLeft}d left`}</span>
          </div>
          <div class="hero-num tabular money">${fmt(expense)}</div>
          <div class="muted tabular" style="font-size:12px;">of <span class="money">${fmtShort(totalBudget)}</span> budget</div>
          ${totalBudget > 0 && !pacing.isPast ? `
            <div style="margin-top:3px;">
              <span class="badge emerald tabular">Safe: <span class="money">${fmtShort(safePerDay)}</span>/d</span>
            </div>` : ''}
        </div>
      </div>

      <div class="grid-2">
       <button data-act="openIncomeList" class="glass bento-tile tap">
          <div class="muted" style="font-size:12px;">↗ Income</div>
          <div class="kpi-num tabular money" style="color:var(--emerald);">${fmtShort(income)}</div>
        </button>
        <button data-act="openSheet" data-val="budget" class="glass bento-tile tap">
          <div class="muted" style="font-size:12px;">⇄ Net Flow</div>
          <div class="kpi-num tabular money" style="color:var(--indigo);">${fmtShort(income - expense)}</div>
        </button>
        <button data-act="openSheet" data-val="receivables" class="glass bento-tile tap">
          <div class="row-between">
            <span class="muted" style="font-size:12px;">🤝 Split</span>
            ${openRecs.length ? `<span class="badge amber">${openRecs.length}</span>` : ''}
          </div>
          <div class="kpi-num tabular money" style="color:var(--sky);">${fmtShort(split)}</div>
          <div class="tabular" style="font-size:12px;margin-top:2px;color:${openRecSum ? 'var(--amber)' : 'var(--emerald)'};">
            ${openRecSum ? `<span class="money">${fmtShort(openRecSum)}</span> owed` : 'All settled'}
          </div>
        </button>
        <button data-act="tab" data-val="together" class="glass bento-tile tap">
          <div class="row-between">
            <span class="muted" style="font-size:12px;">👫 Together</span>
            <span style="color:var(--purple);font-size:13px;">›</span>
          </div>
          <div class="kpi-num tabular money" style="color:var(--purple);">${fmtShort(together)}</div>
          <div class="muted tabular" style="font-size:12px;margin-top:2px;">
            ${togBudget > 0 ? `of ${fmtShort(togBudget)}` : 'No cap set'}
          </div>
        </button>
      </div>

      <div class="glass">
        <div class="row-between">
          <span class="card-label">7-Day Spend Pace</span>
          <span class="tabular" style="font-size:12px;font-weight:600;color:var(--emerald);">Avg <span class="money">${fmtShort(sparkAvg)}</span>/d</span>
        </div>
        <div class="sparkline">
          ${spark.map((b) => {
            const h = b.sum > 0 ? Math.max(12, Math.round((b.sum / maxSpark) * 100)) : 8;
            return `<div class="spark-col">
              <div class="spark-bar ${b.isToday ? 'today' : ''}" style="height:${h}%;" title="${fmt(b.sum)}"></div>
              <span class="spark-lbl ${b.isToday ? 'today' : ''}">${b.label}</span>
            </div>`;
          }).join('')}
        </div>
      </div>

      <div class="glass" style="display:flex;flex-direction:column;gap:10px;">
        <div class="row-between">
          <span class="card-label">Budget vs Actual</span>
          <button data-act="openSheet" data-val="budget" class="link-btn">See all ›</button>
        </div>
        ${visibleCats.length ? visibleCats.sort((a, b) => b.pct - a.pct).slice(0, 5).map((c) => {
          const fillCls = c.budget > 0 && c.actual > c.budget ? 'red' : c.pct >= 80 ? 'amber' : '';
          const w = c.budget > 0 ? Math.min(100, c.pct) : 100;
          return `<div style="display:flex;align-items:center;gap:8px;font-size:12px;">
            <span style="font-size:14px;">${catIcon(c.label)}</span>
            <span class="truncate" style="width:90px;font-weight:600;">${esc(c.label)}</span>
            <div class="bar-track" style="flex:1;"><div class="bar-fill ${fillCls}" style="width:${w}%;"></div></div>
            <span class="tabular" style="width:42px;text-align:right;font-weight:700;color:${fillCls === 'red' ? 'var(--red)' : 'var(--text)'};">${c.budget > 0 ? `${c.pct}%` : fmtShort(c.actual)}</span>
          </div>`;
        }).join('') : '<div class="empty-msg">No expenses match active filters.</div>'}
      </div>

      <div class="glass" style="display:flex;flex-direction:column;gap:10px;">
                  <div class="row-between">
            <span class="card-label">Recent (${recentList.length})</span>
            <button data-act="openSheet" data-val="history" class="link-btn">History ></button>
          </div>
          <div class="row-between" style="gap:8px;">
            <input
              type="search"
              data-role="recentSearch"
              value="${esc(state.recentQuery || state.searchQuery || '')}"
              placeholder="Search merchant, category, card..."
              class="glass-soft"
              style="flex:1;padding:7px 10px;border-radius:10px;font-size:12px;color:var(--text);border:1px solid var(--border,rgba(255,255,255,0.12));"
            />
            ${(state.recentQuery || state.searchQuery) ? '<button data-act="clearRecentSearch" class="link-btn">Clear</button>' : ''}
          </div>
          <div class="tx-list">
            ${recentList.length ? recentList.slice(0, 4).map((tx) => `
            <button data-act="editTx" data-id="${esc(tx.id)}" class="tx-row tap" style="width:100%;text-align:left;background:transparent;border:0;cursor:pointer;">
              <div class="tx-left">
                <div class="avatar">${catIcon(tx.category)}</div>
                <div class="min-w-0">
                  <div class="tx-title truncate">${esc(tx.merchant)}</div>
                  <div class="tx-meta truncate">${esc(String(tx.date || '').slice(5))} • ${esc(tx.paymentMethod)}</div>
                </div>
              </div>
              <div class="tx-right">
                <span class="tx-amount tabular money" style="color:${tx.type === 'Income' || tx.type === 'Refund' ? 'var(--emerald)' : 'var(--text)'};">
                  ${tx.type === 'Income' || tx.type === 'Refund' ? '+' : '-'}${fmtShort(tx.totalAmount)}
                </span>
                ${groupBadge(tx.spendingGroup)}
              </div>
            </button>
          `).join('') : '<div class="empty-msg">No transactions in this period.</div>'}
        </div>
      </div>
    `;
  }
const TOGETHER_CHECK_KEY = 'finance_rp_together_checked_v1';

function getTogetherCheckedMap() {
  try {
    return JSON.parse(localStorage.getItem(TOGETHER_CHECK_KEY) || '{}') || {};
  } catch (_) {
    return {};
  }
}

function saveTogetherCheckedMap(map) {
  try {
    localStorage.setItem(TOGETHER_CHECK_KEY, JSON.stringify(map));
  } catch (_) {}
}

function getSharedTxKey(tx, idx) {
  return String(tx.id || `${tx.date || ''}|${tx.merchant || ''}|${tx.totalAmount || 0}|${idx}`);
}

  function renderTogether() {
    const list = getActiveTransactions().filter(
    (tx) => tx.type === 'Expense' && String(tx.spendingGroup || '').toLowerCase() === 'together'
  );
  const total = list.reduce((a, b) => a + b.totalAmount, 0);
  const budget = Number(state.data?.togetherBudget) || 0;
  const pct = budget > 0 ? Math.round((total / budget) * 100) : 0;

  const sortedList = sortTxLatestFirst(list);
  const checkedMap = getTogetherCheckedMap();
  const checkedTotal = sortedList.reduce((sum, tx, idx) => {
    const key = getSharedTxKey(tx, idx);
    return checkedMap[key] ? sum + (Number(tx.totalAmount) || 0) : sum;
  }, 0);
  const checkedCount = sortedList.filter((tx, idx) => checkedMap[getSharedTxKey(tx, idx)]).length;
    return `
      <div class="hero-bento purple">
        <div class="row-between">
          <span class="card-label" style="color:#e9d5ff;">Shared Spend</span>
          <span class="badge purple">${budget > 0 ? `${pct}%` : `${list.length} items`}</span>
        </div>
        <div class="hero-num tabular money" style="margin-top:6px;">${fmt(total)}</div>
        <div class="bar-track" style="margin-top:10px;">
          <div class="bar-fill ${budget > 0 && total > budget ? 'red' : 'purple'}" style="width:${budget > 0 ? Math.min(100, pct) : 0}%;"></div>
        </div>
        <div class="muted tabular" style="font-size:12px;margin-top:6px;">
          ${budget > 0 ? `Budget <span class="money">${fmt(budget)}</span> • <span class="money">${fmt(budget - total)}</span> ${budget >= total ? 'left' : 'over'}` : 'Set a monthly Together budget below'}
        </div>
      </div>

             <div class="glass" style="padding:14px;display:flex;flex-direction:column;gap:4px;">
          <div class="row-between">
            <span class="card-label">Total Checked</span>
            <span class="muted tabular" style="font-size:12px;">${checkedCount} of ${sortedList.length} paid</span>
          </div>
          <div class="hero-num tabular money" id="togetherCheckedTotal">${fmt(checkedTotal)}</div>
        </div>
      <div class="glass" style="display:flex;flex-direction:column;gap:8px;">
        <span class="card-label">Monthly Together Budget</span>
        <div style="display:flex;gap:8px;">
          <input id="togBudgetInput" class="input-box tabular" inputmode="numeric" value="${budget ? fmtDigits(budget) : ''}" placeholder="e.g. 5.000.000" />
          <button data-act="saveTogBudget" class="btn-primary tap" style="width:auto;padding:0 18px;font-size:13px;">Save</button>
        </div>
      </div>

            <div class="glass" style="display:flex;flex-direction:column;gap:10px;">
          <div class="row-between">
            <span class="card-label">ALL SHARED (${sortedList.length})</span>
          </div>
          <div class="tx-list">
            ${sortedList.length ? sortedList.map((tx, idx) => {
              const key = getSharedTxKey(tx, idx);
              const isChecked = Boolean(checkedMap[key]);
              const strike = isChecked ? 'text-decoration:line-through;opacity:0.55;' : '';
              return `
                <div class="tx-row ${isChecked ? 'is-paid' : ''}" data-shared-key="${esc(key)}" data-amount="${Number(tx.totalAmount) || 0}" style="display:flex;align-items:center;gap:10px;padding:10px 12px;">
                  <button
                    type="button"
                    data-act="toggleSharedCheck"
                    data-key="${esc(key)}"
                    class="pill-toggle-btn tap"
                    style="min-width:34px;height:34px;border-radius:10px;background:${isChecked ? 'var(--emerald-bg)' : 'rgba(255,255,255,0.06)'};color:${isChecked ? 'var(--emerald)' : 'var(--muted)'};"
                    aria-pressed="${isChecked}"
                    title="${isChecked ? 'Mark unpaid' : 'Mark paid'}"
                  >${isChecked ? '✓' : '○'}</button>
                  <button data-act="editTx" data-id="${esc(tx.id)}" style="flex:1;min-width:0;display:flex;justify-content:space-between;align-items:center;text-align:left;background:transparent;border:0;cursor:pointer;padding:0;">
                    <div class="tx-left" style="min-width:0;">
                      <div class="avatar">${catIcon(tx.category)}</div>
                      <div class="min-w-0">
                        <div class="tx-title truncate" style="${strike}">${esc(tx.merchant)}</div>
                        <div class="tx-meta truncate" style="${strike}">${esc(String(tx.date || '').slice(5))} • Paid by <strong style="color:${isPartnerTx(tx) ? 'var(--purple)' : 'var(--emerald)'};">${isPartnerTx(tx) ? 'Partner' : 'You'}</strong></div>
                      </div>
                    </div>
                    <div class="tx-right">
                      <span class="tx-amount tabular money" style="${strike}">${fmtShort(tx.totalAmount)}</span>
                    </div>
                  </button>
                </div>
              `;
            }).join('') : '<div class="empty-msg">No Together transactions in this period.</div>'}
          </div>
        </div>
    `;
  }

  function renderCards() {
    const ccWallets = (state.data?.wallets || []).filter((w) => w.active !== false && w.isCreditCard);
    if (!ccWallets.length) {
      return `
        <div class="glass">
          <div class="empty-msg">No credit card wallets configured yet. Add one in <strong>Wallets</strong> and mark it as Credit Card.</div>
        </div>
      `;
    }
    const card = ccWallets.find((w) => w.name === state.selectedCard) || ccWallets[0];
    const cardIdx = ccWallets.indexOf(card);
    const cardKey = normKey(card.name);
const baseTxs = getFilteredTransactions().filter(
  (t) => t.type === 'Expense' && normKey(t.paymentMethod) === cardKey
);
    const bill = baseTxs.reduce((a, b) => a + b.totalAmount, 0);
    const paidSum = baseTxs.filter((t) => t.paidBool).reduce((a, b) => a + b.totalAmount, 0);
    const verCount = baseTxs.filter((t) => t.verifiedBool).length;
    const verSum = baseTxs.filter((t) => t.verifiedBool).reduce((a, b) => a + b.totalAmount, 0);
    const limit = Number(card.creditLimit) || 0;
    const limitPct = limit > 0 ? Math.round((bill / limit) * 100) : 0;
    const paidPct = bill > 0 ? Math.round((paidSum / bill) * 100) : 0;

    const shownTxs = baseTxs.filter((t) => {
      if (state.ccFilter.check === 'VERIFIED' && !t.verifiedBool) return false;
      if (state.ccFilter.check === 'UNVERIFIED' && t.verifiedBool) return false;
      if (state.ccFilter.paid === 'PAID' && !t.paidBool) return false;
      if (state.ccFilter.paid === 'UNPAID' && t.paidBool) return false;
      return true;
    });

    return `
      ${ccWallets.length > 1 ? `
        <div class="pill-strip">
          ${ccWallets.map((w) => `<button data-act="selectCard" data-val="${esc(w.name)}" class="pill-tab tap ${w.name === card.name ? 'active' : ''}">💳 ${esc(w.name)}</button>`).join('')}
        </div>` : ''}

      <div class="card-hero theme-${cardIdx % 3}">
        <div class="row-between" style="font-size:12px;font-weight:600;opacity:0.92;">
          <span>${esc(card.name)}</span>
          <span class="badge" style="background:rgba(255,255,255,0.16);color:#fff;">
            ${limit > 0 ? `Limit ${limitPct}% of ${fmtShort(limit)}` : 'No limit set'}
          </span>
        </div>
        <div style="font-size:12px;opacity:0.75;margin-top:14px;">Current Cycle Bill</div>
        <div class="hero-num tabular money">${fmt(bill)}</div>
        <div class="bar-track" style="margin-top:12px;background:rgba(255,255,255,0.2);">
          <div class="bar-fill" style="width:${paidPct}%;"></div>
        </div>
        <div class="row-between tabular" style="font-size:12px;margin-top:6px;opacity:0.92;">
          <span>Set aside <span class="money">${fmtShort(paidSum)}</span></span>
          <span>Due <span class="money">${fmtShort(bill - paidSum)}</span></span>
        </div>
      </div>

      <div class="glass row-between tap" data-act="openVerifiedTx" style="cursor:pointer">
        <div>
          <div class="muted" style="font-size:12px;">Verified Total</div>
          <div class="tabular money" style="font-size:16px;font-weight:800;color:var(--sky);margin-top:2px;">${fmt(verSum)}</div>
        </div>
        <span class="badge sky">${verCount} / ${baseTxs.length} ticked</span>
      </div>

      <div class="grid-2">
        <select id="ccCheckSel" class="select-box" style="font-size:13px;padding:8px 10px;">
          <option value="ALL" ${state.ccFilter.check === 'ALL' ? 'selected' : ''}>All Check Status</option>
          <option value="VERIFIED" ${state.ccFilter.check === 'VERIFIED' ? 'selected' : ''}>✓ Verified Only</option>
          <option value="UNVERIFIED" ${state.ccFilter.check === 'UNVERIFIED' ? 'selected' : ''}>Unverified Only</option>
        </select>
        <select id="ccPaidSel" class="select-box" style="font-size:13px;padding:8px 10px;">
          <option value="ALL" ${state.ccFilter.paid === 'ALL' ? 'selected' : ''}>All Deposit Status</option>
          <option value="PAID" ${state.ccFilter.paid === 'PAID' ? 'selected' : ''}>Paid Only</option>
          <option value="UNPAID" ${state.ccFilter.paid === 'UNPAID' ? 'selected' : ''}>Unpaid Only</option>
        </select>
      </div>

      <div class="glass" style="display:flex;flex-direction:column;gap:10px;">
        <span class="card-label">Tap pills to toggle (${shownTxs.length})</span>
        <div class="tx-list">
          ${shownTxs.length ? shownTxs.map((tx) => `
            <div class="tx-row divided" data-act="editTx" data-id="${esc(tx.id)}" style="cursor:pointer;">
              <div class="tx-left">
                <div class="avatar">${catIcon(tx.category)}</div>
                <div class="min-w-0">
                  <div class="tx-title truncate">${esc(tx.merchant)}</div>
                  <div class="tx-meta truncate">${esc(String(tx.date || '').slice(5))} • ${esc(tx.category)}</div>
                </div>
              </div>
              <div class="tx-right">
                <span class="tx-amount tabular money">${fmtShort(tx.totalAmount)}</span>
                <div style="display:flex;gap:5px;">
                  <button data-act="toggleField" data-id="${esc(tx.id)}" data-field="verified" class="pill-toggle-btn tap" style="background:${tx.verifiedBool ? 'var(--sky-bg)' : 'var(--amber-bg)'};color:${tx.verifiedBool ? 'var(--sky)' : 'var(--amber)'};">
                    ${tx.verifiedBool ? '✓ Ver' : 'Unver'}
                  </button>
                  <button data-act="toggleField" data-id="${esc(tx.id)}" data-field="paidStatus" class="pill-toggle-btn tap" style="background:${tx.paidBool ? 'var(--emerald-bg)' : 'var(--red-bg)'};color:${tx.paidBool ? 'var(--emerald)' : 'var(--red)'};">
                    ${tx.paidBool ? 'Paid' : 'Due'}
                  </button>
                </div>
              </div>
            </div>
          `).join('') : '<div class="empty-msg">No card transactions match filters.</div>'}
        </div>
      </div>
    `;
  }

  function renderWallets() {
    const active = (state.data?.wallets || []).filter((w) => w.active !== false);
    const assets = active.filter((w) => !w.isCreditCard).reduce((a, b) => a + (Number(b.currentBalance) || 0), 0);
    const liab = active.filter((w) => w.isCreditCard).reduce((a, b) => a + (Number(b.currentBalance) || 0), 0);
    const limitSum = active.filter((w) => w.isCreditCard).reduce((a, b) => a + (Number(b.creditLimit) || 0), 0);

    return `
      <div class="hero-bento">
        <div class="muted" style="font-size:12px;font-weight:600;">Net Worth (Live)</div>
        <div class="hero-num tabular money" style="margin-top:4px;">${fmt(assets - liab)}</div>
        <div class="grid-2" style="margin-top:12px;padding-top:10px;border-top:1px solid rgba(255,255,255,0.12);">
          <div>
            <div class="muted" style="font-size:12px;">Assets</div>
            <div class="tabular money" style="font-size:14px;font-weight:700;color:var(--emerald);">${fmt(assets)}</div>
          </div>
          <div>
            <div class="muted" style="font-size:12px;">Liabilities ${limitSum ? `(${fmtShort(limitSum)})` : ''}</div>
            <div class="tabular money" style="font-size:14px;font-weight:700;color:var(--amber);">${fmt(liab)}</div>
          </div>
        </div>
      </div>

      <div class="grid-2">
        <button data-act="openTransfer" class="btn-secondary tap">⇄ Transfer</button>
        <button data-act="openWallet" data-val="" class="btn-primary tap" style="padding:11px 14px;font-size:13px;">+ Wallet</button>
      </div>

      <div class="tx-list">
        ${active.length ? active.map((w) => {
          const bal = Number(w.currentBalance) || 0;
          const lim = Number(w.creditLimit) || 0;
          return `
            <button data-act="openWallet" data-val="${esc(w.name)}" class="glass bento-tile tap tx-row">
              <div class="tx-left">
                <div class="avatar">${w.isCreditCard ? '💳' : '🏦'}</div>
                <div class="min-w-0">
                  <div class="tx-title truncate">${esc(w.name)}</div>
                  <div class="tx-meta truncate">${w.isCreditCard ? (lim > 0 ? `Limit ${fmtShort(lim)} • Since ${esc(w.balanceAsOf)}` : `Since ${esc(w.balanceAsOf)}`) : `Start ${fmtShort(w.startingBalance)} • Since ${esc(w.balanceAsOf)}`}</div>
                </div>
              </div>
              <div class="tx-right">
                <span class="tx-amount tabular money" style="color:${w.isCreditCard ? 'var(--amber)' : 'var(--text)'};">${fmtShort(bal)}</span>
                <span class="badge ${w.isCreditCard ? 'amber' : 'emerald'}">${w.isCreditCard ? 'Card' : 'Asset'}</span>
              </div>
            </button>
          `;
        }).join('') : '<div class="glass empty-msg">No active wallets found.</div>'}
      </div>
    `;
  }

  function renderDock() {
    const items = [
      { id: 'home', ico: '📊', label: 'Home' },
      { id: 'together', ico: '👫', label: 'Together' },
      { id: 'add', isAdd: true },
      { id: 'cards', ico: '💳', label: 'Cards' },
      { id: 'wallets', ico: '👛', label: 'Wallets' },
    ];
    return `
      <div class="dock-wrap">
        <nav class="dock" aria-label="Primary navigation">
          ${items.map((it) => it.isAdd
            ? `<button data-act="openAdd" class="dock-add tap" aria-label="Add transaction">+</button>`
            : `<button data-act="tab" data-val="${it.id}" class="dock-item tap ${state.tab === it.id ? 'active' : ''}">
                <span class="ico">${it.ico}</span>
                <span>${it.label}</span>
              </button>`
          ).join('')}
        </nav>
      </div>
    `;
  }

  function renderSheet() {
    if (!state.sheet) return '';
    const closeBtn = `<button data-act="closeSheet" class="chip-btn tap">Close</button>`;

    if (state.sheet === 'verifiedList') {
      const ccWallets = (state.data?.wallets || []).filter((w) => w.active !== false && w.isCreditCard);
      const card = ccWallets.find((w) => w.name === state.selectedCard) || ccWallets[0];
      const verifiedTxs = getFilteredTransactions().filter(
        (t) =>
          t.type === 'Expense' &&
          (!card || String(t.paymentMethod || '').trim().toLowerCase() === String(card.name || '').trim().toLowerCase()) &&
          t.verifiedBool
      );
      const sum = verifiedTxs.reduce((a, b) => a + (Number(b.totalAmount) || 0), 0);

      return `
        <div class="sheet-backdrop" data-act="closeBackdrop">
          <div class="sheet-panel">
            <div class="sheet-handle"></div>
            <div class="row-between" style="margin-bottom:10px;">
              <div>
                <h3 class="sheet-title">Verified Transactions</h3>
                <div class="muted tabular money" style="font-size:13px;font-weight:700;">${fmt(sum)} · ${verifiedTxs.length} items</div>
              </div>
              ${closeBtn}
            </div>
            <div class="tx-list">
              ${
                verifiedTxs.length
                  ? verifiedTxs
                      .map(
                        (tx) => `
                      <button class="tx-row tap" data-act="editTx" data-id="${esc(tx.id)}" style="width:100%;text-align:left;background:transparent;border:0;cursor:pointer;">
                        <div class="tx-left">
                          <div class="avatar">${catIcon(tx.category)}</div>
                          <div class="min-w-0">
                            <div class="tx-title truncate">${esc(tx.merchant)}</div>
                            <div class="tx-meta truncate">${esc(String(tx.date || '').slice(5))} • ${esc(tx.category)}</div>
                          </div>
                        </div>
                        <span class="tx-amount tabular money">${fmtShort(tx.totalAmount)}</span>
                      </button>`
                      )
                      .join('')
                  : '<div class="empty-msg">No verified transactions in this cycle.</div>'
              }
            </div>
          </div>
        </div>
      `;
    }
        if (state.sheet === 'incomeList') {
    const incomeTxs = getFilteredTransactions().filter(isTrueIncomeTx);
   const sorted = [...incomeTxs].sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
    const sum = incomeTxs.reduce((acc, t) => acc + (Number(t.totalAmount) || 0), 0);
    return `
      <div class="sheet-backdrop" data-act="closeBackdrop">
        <div class="sheet-panel">
          <div class="sheet-handle"></div>
          <div class="row-between" style="margin-bottom:10px;">
            <div>
              <h3 class="sheet-title">Income Breakdown</h3>
              <div class="muted tabular money" style="font-size:13px;font-weight:700;">${fmtShort(sum)} · ${incomeTxs.length} items</div>
            </div>
            ${closeBtn}
          </div>
          <div class="tx-list">
            ${
              sorted.length
                ? sorted.map(tx => `
                  <button type="button" class="tx-row tap" data-act="editTx" data-id="${esc(tx.id)}" style="width:100%;text-align:left;background:transparent;border:0;cursor:pointer;">
                    <div class="tx-left">
                      <div class="avatar">${catIcon(tx.category)}</div>
                      <div class="min-w-0">
                        <div class="tx-title truncate">${esc(tx.merchant)}</div>
                        <div class="tx-meta truncate">${esc(String(tx.date || '').slice(5))} · ${esc(tx.category)} · ${esc(tx.paymentMethod || '')}</div>
                      </div>
                    </div>
                    <span class="tx-amount tabular money" style="color:var(--emerald);">+${fmtShort(tx.totalAmount)}</span>
                  </button>
                `).join('')
                : '<div class="empty-msg">No income entries in this period.</div>'
            }
          </div>
        </div>
      </div>
    `;
  }
    

    if (state.sheet === 'add') {
      const d = state.draft;
      const wallets = (state.data?.wallets || []).filter((w) => w.active !== false);
      const cats = (state.data?.settings?.categories || []).map((c) => c.name);
      if (!cats.length) cats.push(...Object.keys(state.data?.budgets || {}));
      if (!d.paymentMethod && wallets.length) d.paymentMethod = wallets[0].name;
      if (!d.category && cats.length) d.category = cats[0];

      const amt = parseDigits(d.amountRaw);
      const myPortion = d.myPortionRaw !== '' ? parseDigits(d.myPortionRaw) : Math.round(amt / (d.splitDiv || 2));
      const owed = Math.max(0, amt - myPortion);
      const recents = getRecentMerchants();

      return `
        <div class="sheet-backdrop" data-act="closeBackdrop">
          <div class="sheet-panel">
            <div class="sheet-handle"></div>
            <div class="row-between"><h3 class="sheet-title">Quick Add</h3>${closeBtn}</div>

            <div class="grid-3">
              ${['Expense', 'Income', 'Refund'].map((t) => `<button data-act="draftType" data-val="${t}" class="seg-btn tap ${d.type === t ? 'active-emerald' : ''}">${t}</button>`).join('')}
            </div>

            <div>
              <label class="field-label">Amount</label>
              <div class="amount-wrap">
                <span>Rp</span>
                <input id="draftAmount" inputmode="numeric" value="${fmtDigits(d.amountRaw)}" placeholder="0" autofocus />
              </div>
            </div>

            <div>
              <input id="draftMerchant" class="input-box" value="${esc(d.merchant)}" placeholder="Merchant / description..." />
              ${recents.length ? `
                <div class="pill-strip" style="margin-top:8px;">
                  ${recents.map((r) => `<button data-act="quickMerchant" data-m="${esc(r.merchant)}" data-c="${esc(r.category)}" data-w="${esc(r.method)}" class="pill-tab tap">${esc(r.merchant)}</button>`).join('')}
                </div>` : ''}
            </div>

            <div class="grid-2">
              <select id="draftWallet" class="select-box" style="font-size:14px;">
                ${wallets.map((w) => `<option value="${esc(w.name)}" ${d.paymentMethod === w.name ? 'selected' : ''}>${esc(w.name)}</option>`).join('')}
              </select>
              <select id="draftCat" class="select-box" style="font-size:14px;">
                ${cats.map((c) => `<option value="${esc(c)}" ${d.category === c ? 'selected' : ''}>${catIcon(c)} ${esc(c)}</option>`).join('')}
              </select>
            </div>

            <input id="draftDate" class="input-box" type="date" value="${esc(d.date)}" style="color-scheme:dark;" />

            <div class="grid-3">
              ${['Personal', 'Together', 'Split Bill'].map((g) => {
                const cls = d.spendingGroup === g ? (g === 'Together' ? 'active-purple' : g === 'Split Bill' ? 'active-sky' : 'active') : '';
                return `<button data-act="draftGroup" data-val="${g}" class="seg-btn tap ${cls}">${g === 'Split Bill' ? 'Split' : g}</button>`;
              }).join('')}
            </div>

            ${d.spendingGroup === 'Together' ? `
              <div class="glass-soft row-between" style="padding:10px 12px;border-color:rgba(192,132,252,0.35);">
                <span style="font-size:13px;font-weight:600;color:#e9d5ff;">Paid By</span>
                <div style="display:flex;gap:6px;">
                  ${['You', 'Partner'].map((p) => `<button data-act="draftPaidBy" data-val="${p}" class="chip-btn tap ${d.paidBy === p ? 'active' : ''}" style="${d.paidBy === p ? 'background:#a855f7;border-color:#a855f7;color:#fff;' : ''}">${p}</button>`).join('')}
                </div>
              </div>` : ''}

            ${d.spendingGroup === 'Split Bill' ? `
              <div class="glass-soft" style="padding:12px;display:flex;flex-direction:column;gap:8px;border-color:rgba(56,189,248,0.35);">
                <div class="row-between">
                  <span style="font-size:12px;font-weight:700;color:var(--sky);">Split Calculator</span>
                  <div style="display:flex;gap:5px;">
                    ${[2, 3, 4, 5].map((n) => `<button data-act="draftSplit" data-val="${n}" class="chip-btn tap ${d.splitDiv === n ? 'active' : ''}" style="padding:4px 8px;">÷${n}</button>`).join('')}
                  </div>
                </div>
                <input id="draftFriend" class="input-box" value="${esc(d.splitFriend)}" placeholder="Friend / who owes you" style="font-size:14px;padding:9px 10px;" />
                <div class="row-between" style="font-size:12px;">
                  <span class="muted">My portion: <strong class="tabular">${fmt(myPortion)}</strong></span>
                  <span style="color:var(--sky);font-weight:700;" class="tabular">Owes: ${fmt(owed)}</span>
                </div>
              </div>` : ''}

            <input id="draftNotes" class="input-box" value="${esc(d.notes)}" placeholder="Notes (optional)" style="font-size:14px;" />
            <button data-act="submitTx" class="btn-primary tap">Save Transaction</button>
          </div>
        </div>
      `;
    }

    if (state.sheet === 'filter') {
      const allCats = new Set(Object.keys(state.data?.budgets || {}));
      const allMethods = new Set((state.data?.wallets || []).map((w) => w.name));
      getActiveTransactions().forEach((t) => {
        if (t.category) allCats.add(t.category);
        if (t.paymentMethod) allMethods.add(t.paymentMethod);
      });
      return `
        <div class="sheet-backdrop" data-act="closeBackdrop">
          <div class="sheet-panel">
            <div class="sheet-handle"></div>
            <div class="row-between"><h3 class="sheet-title">Filters</h3>${closeBtn}</div>
            <div>
              <label class="field-label">Spending Group</label>
              <div class="grid-2">
                ${['ALL', 'Personal', 'Together', 'Split Bill'].map((g) => `<button data-act="setGroupFilter" data-val="${g}" class="seg-btn tap ${state.filters.group === g ? 'active-emerald' : ''}">${g === 'ALL' ? 'All Groups' : g}</button>`).join('')}
              </div>
            </div>
            <div class="grid-2">
              <div>
                <label class="field-label">Category</label>
                <select id="fltCat" class="select-box" style="font-size:14px;">
                  <option value="ALL">All Categories</option>
                  ${[...allCats].sort().map((c) => `<option value="${esc(c)}" ${state.filters.category === c ? 'selected' : ''}>${esc(c)}</option>`).join('')}
                </select>
              </div>
              <div>
                <label class="field-label">Wallet</label>
                <select id="fltMethod" class="select-box" style="font-size:14px;">
                  <option value="ALL">All Wallets</option>
                  ${[...allMethods].sort().map((m) => `<option value="${esc(m)}" ${state.filters.method === m ? 'selected' : ''}>${esc(m)}</option>`).join('')}
                </select>
              </div>
            </div>
            <div class="grid-2">
              <div>
                <label class="field-label">From</label>
                <input id="fltFrom" class="input-box" type="date" value="${esc(state.filters.dateFrom)}" style="color-scheme:dark;font-size:14px;" />
              </div>
              <div>
                <label class="field-label">To</label>
                <input id="fltTo" class="input-box" type="date" value="${esc(state.filters.dateTo)}" style="color-scheme:dark;font-size:14px;" />
              </div>
            </div>
            <button data-act="toggleInternal" class="glass-soft row-between tap" style="padding:12px;color:var(--text);cursor:pointer;">
              <span style="font-size:13px;font-weight:600;">Hide Internal Transfers</span>
              <span class="badge ${state.prefs.hideInternal ? 'emerald' : 'neutral'}">${state.prefs.hideInternal ? 'ON' : 'OFF'}</span>
            </button>
            <button data-act="resetFilters" class="btn-secondary tap">Reset All Filters</button>
          </div>
        </div>
      `;
    }

    if (state.sheet === 'more') {
      const openRecs = (state.data?.receivables || []).filter((r) => !r.paid && Number(r.balance) > 0).length;
      return `
        <div class="sheet-backdrop" data-act="closeBackdrop">
          <div class="sheet-panel">
            <div class="sheet-handle"></div>
            <div class="row-between"><h3 class="sheet-title">More Tools</h3>${closeBtn}</div>
            ${[
              ['history', '🧾 Full History & Search', 'Search, split bill, safe delete'],
              ['budget', '🎯 Cycle Budget Breakdown', 'Allocated, actual & remaining'],
              ['receivables', '🤝 Split Receivables', `${openRecs} open balance${openRecs === 1 ? '' : 's'}`],
              ['goals', '🏆 Savings Goals', `${(state.data?.goals || []).length} configured`],
              ['settings', '⚙️ Connection & Security', 'API endpoint, PIN lock, sync raw'],
            ].map(([id, title, sub]) => `
              <button data-act="openSheet" data-val="${id}" class="glass-soft bento-tile row-between tap" style="padding:13px 14px;">
                <div>
                  <div style="font-size:14px;font-weight:700;">${title}</div>
                  <div class="muted" style="font-size:12px;margin-top:2px;">${sub}</div>
                </div>
                <span class="muted" style="font-size:18px;">›</span>
              </button>
            `).join('')}
            <button data-act="exportCSV" class="btn-secondary tap">📥 Export Current Period CSV</button>
          </div>
        </div>
      `;
    }

    if (state.sheet === 'history') {
      const q = state.searchQuery.trim().toLowerCase();
      const items = getFilteredTransactions().filter(
        (t) => !q || `${t.merchant} ${t.category} ${t.notes} ${t.paymentMethod}`.toLowerCase().includes(q)
      );
      return `
        <div class="sheet-backdrop" data-act="closeBackdrop">
          <div class="sheet-panel">
            <div class="sheet-handle"></div>
            <div class="row-between"><h3 class="sheet-title">History (${items.length})</h3>${closeBtn}</div>
            <input id="searchInput" class="input-box" value="${esc(state.searchQuery)}" placeholder="🔍 Search merchant, category, notes..." style="font-size:14px;" />
            <div class="tx-list">
              ${items.length ? items.map((tx) => `
                <div class="glass-soft tx-row" style="padding:10px 12px;">
                  <div class="tx-left">
                    <div class="avatar">${catIcon(tx.category)}</div>
                    <div class="min-w-0">
                      <div class="tx-title truncate">${esc(tx.merchant)}</div>
                      <div class="tx-meta truncate">${esc(tx.date)} • ${esc(tx.category)} • ${esc(tx.paymentMethod)}</div>
                    </div>
                  </div>
                  <div style="display:flex;align-items:center;gap:6px;flex-shrink:0;">
                    <div class="tx-right">
                      <span class="tx-amount tabular money">${fmtShort(tx.totalAmount)}</span>
                      ${String(tx.spendingGroup).toLowerCase() === 'split bill'
                        ? `<button data-act="openSplit" data-id="${esc(tx.id)}" class="pill-toggle-btn tap" style="background:var(--sky-bg);color:var(--sky);">Split</button>`
                        : groupBadge(tx.spendingGroup)}
                    </div>
                    <button data-act="askDelete" data-id="${esc(tx.id)}" class="trash-btn tap" title="Delete">🗑</button>
                  </div>
                </div>
              `).join('') : '<div class="empty-msg">No matching transactions.</div>'}
            </div>
          </div>
        </div>
      `;
    }

    if (state.sheet === 'confirmDelete') {
      const tx = getActiveTransactions().find((t) => t.id === state.pendingDeleteId);
      return `
        <div class="sheet-backdrop" data-act="closeBackdrop">
          <div class="sheet-panel">
            <div class="sheet-handle"></div>
            <h3 class="sheet-title">Delete Transaction?</h3>
            <div class="glass-soft" style="padding:12px;">
              <div style="font-size:14px;font-weight:700;">${esc(tx?.merchant || 'Transaction')}</div>
              <div class="muted tabular" style="font-size:12px;margin-top:3px;">${esc(tx?.date || '')} • ${fmt(tx?.totalAmount || 0)}</div>
            </div>
            <p class="muted" style="margin:0;font-size:13px;">You'll still have 4 seconds to tap <strong>UNDO</strong> before it's removed from your Sheet.</p>
            <div class="grid-2">
              <button data-act="openSheet" data-val="history" class="btn-secondary tap">Cancel</button>
              <button data-act="confirmDelete" class="btn-danger tap">Delete</button>
            </div>
          </div>
        </div>
      `;
    }

    if (state.sheet === 'editTx') {
      const tx = (state.data?.transactions || []).find((t) => String(t.id) === String(state.editingTxId));
      if (!tx) return '';
      const cats = [...new Set([tx.category, ...(state.data?.settings?.categories || []).map((c) => c.name)].filter(Boolean))];
      const wallets = [...new Set([tx.paymentMethod, ...(state.data?.wallets || []).map((w) => w.name)].filter(Boolean))];
      const groups = ['Personal', 'Together', 'Split Bill'];
      return `
        <div class="sheet-backdrop" data-act="closeBackdrop">
          <div class="sheet-panel">
            <div class="sheet-handle"></div>
            <div class="row-between"><h3 class="sheet-title">Edit Transaction</h3>${closeBtn}</div>
            <div style="display:flex;flex-direction:column;gap:10px;margin-top:10px;">
              <label class="muted" style="font-size:12px;">Merchant / Name</label>
              <input id="editTxMerchant" class="input-box" value="${esc(tx.merchant)}" />

              <label class="muted" style="font-size:12px;">Amount (Rp)</label>
              <input id="editTxAmount" class="input-box tabular" inputmode="numeric" value="${tx.totalAmount ? fmtDigits(tx.totalAmount) : ''}" />

              <label class="muted" style="font-size:12px;">Category</label>
              <select id="editTxCategory" class="input-box">
                ${cats.map((c) => `<option value="${esc(c)}" ${c === tx.category ? 'selected' : ''}>${esc(c)}</option>`).join('')}
              </select>

              <label class="muted" style="font-size:12px;">Payment Method</label>
              <select id="editTxWallet" class="input-box">
                ${wallets.map((w) => `<option value="${esc(w)}" ${w === tx.paymentMethod ? 'selected' : ''}>${esc(w)}</option>`).join('')}
              </select>

              <label class="muted" style="font-size:12px;">Spending Group</label>
              <select id="editTxGroup" class="input-box">
                ${groups.map((g) => `<option value="${esc(g)}" ${g === tx.spendingGroup ? 'selected' : ''}>${esc(g)}</option>`).join('')}
              </select>

              <label class="muted" style="font-size:12px;">Date</label>
              <input id="editTxDate" type="date" class="input-box" value="${esc(tx.date)}" />

              <label class="muted" style="font-size:12px;">Notes</label>
              <input id="editTxNotes" class="input-box" value="${esc(tx.notes || '')}" placeholder="Optional notes" />

              <button data-act="saveTxEdit" data-id="${esc(tx.id)}" class="btn-primary tap" style="margin-top:6px;">Save Changes</button>
            </div>
          </div>
        </div>`;
    }

    if (state.sheet === 'budget') {
      const filtered = getFilteredTransactions();
      const rows = {};
      Object.entries(state.data?.budgets || {}).forEach(([k, v]) => {
        const nk = normKey(k);
        if (!rows[nk]) rows[nk] = { label: k, budget: 0, actual: 0 };
        rows[nk].budget += Number(v) || 0;
      });
      filtered.forEach((t) => {
        if (t.type !== 'Expense') return;
        const nk = normKey(t.category);
        if (!rows[nk]) rows[nk] = { label: t.category, budget: 0, actual: 0 };
        rows[nk].actual += t.totalAmount;
      });
      const list = Object.entries(rows).filter(([k, r]) => !['internal', 'income', 'payback'].includes(k) && (r.budget > 0 || r.actual > 0));
      const totB = list.reduce((a, [, r]) => a + r.budget, 0);
      const totA = list.reduce((a, [, r]) => a + r.actual, 0);

      return `
        <div class="sheet-backdrop" data-act="closeBackdrop">
          <div class="sheet-panel">
            <div class="sheet-handle"></div>
            <div class="row-between"><h3 class="sheet-title">Budget Breakdown</h3>${closeBtn}</div>
            <div class="hero-bento row-between">
              <div>
                <div class="muted" style="font-size:12px;">Used / Allocated</div>
                <div class="tabular money" style="font-size:16px;font-weight:800;">${fmtShort(totA)} / ${fmtShort(totB)}</div>
              </div>
              <div style="text-align:right;">
                <div class="muted" style="font-size:12px;">Remaining</div>
                <div class="tabular money" style="font-size:16px;font-weight:800;color:${totB - totA < 0 ? 'var(--red)' : 'var(--emerald)'};">${fmtShort(totB - totA)}</div>
              </div>
            </div>
            <div class="tx-list">
              ${list.map(([, r]) => {
                const p = r.budget > 0 ? Math.round((r.actual / r.budget) * 100) : 0;
                const fill = r.budget > 0 && r.actual > r.budget ? 'red' : p >= 80 ? 'amber' : '';
                const isEditing = state.editingBudgetCat === r.label;
                if (isEditing) {
                  return `<div class="glass-soft" style="padding:11px 12px;display:flex;flex-direction:column;gap:8px;border:1px solid rgba(52,211,153,0.4);">
                    <div class="row-between" style="font-size:13px;font-weight:700;">
                      <span>${catIcon(r.label)} ${esc(r.label)}</span>
                      <button data-act="cancelBudgetEdit" class="link-btn">Cancel</button>
                    </div>
                    <div style="display:flex;gap:8px;">
                      <input id="editBudgetInput" class="input-box tabular" inputmode="numeric" value="${r.budget ? fmtDigits(r.budget) : ''}" placeholder="e.g. 2.500.000" autofocus />
                      <button data-act="saveCategoryBudget" data-cat="${esc(r.label)}" class="btn-primary tap" style="width:auto;padding:0 16px;font-size:13px;">Save</button>
                    </div>
                  </div>`;
                }
                return `<button data-act="editBudget" data-cat="${esc(r.label)}" class="glass-soft bento-tile tap" style="width:100%;text-align:left;padding:11px 12px;display:flex;flex-direction:column;gap:6px;">
                  <div class="row-between" style="font-size:13px;font-weight:600;">
                    <span>${catIcon(r.label)} ${esc(r.label)}</span>
                    <span class="tabular money">${fmtShort(r.actual)} / ${fmtShort(r.budget)} <span class="muted" style="font-size:11px;">✎</span></span>
                  </div>
                  <div class="bar-track"><div class="bar-fill ${fill}" style="width:${r.budget > 0 ? Math.min(100, p) : 100}%;"></div></div>
                </button>`;
              }).join('')}
            </div>
          </div>
        </div>
      `;
    }

   if (state.sheet === 'receivables') {
  const list = state.data?.receivables || [];
  const recMonths = [...new Set(
    list
      .map((r) => String(r.date || '').slice(0, 7))
      .filter((m) => /^\d{4}-\d{2}$/.test(m))
  )].sort((a, b) => b.localeCompare(a));

  const selectedRecMonth =
    state.recMonth === 'ALL' || recMonths.includes(state.recMonth)
      ? state.recMonth
      : 'ALL';

  const shownRecs = selectedRecMonth === 'ALL'
    ? list
    : list.filter((r) => String(r.date || '').slice(0, 7) === selectedRecMonth);

  return `
    <div class="sheet-backdrop" data-act="closeBackdrop">
      <div class="sheet-panel">
        <div class="sheet-handle"></div>
        <div class="row-between" style="gap:8px;margin-bottom:10px;">
          <h3 class="sheet-title">Split Receivables</h3>
          <div style="display:flex;align-items:center;gap:8px;">
            <select id="recMonthSel" class="select-box" style="width:auto;padding:6px 10px;font-size:12px;font-weight:600;">
              <option value="ALL" ${selectedRecMonth === 'ALL' ? 'selected' : ''}>All Months</option>
              ${recMonths.map((m) => `<option value="${esc(m)}" ${selectedRecMonth === m ? 'selected' : ''}>${esc(m)}</option>`).join('')}
            </select>
            ${closeBtn}
          </div>
        </div>
        <div class="tx-list">
          ${shownRecs.length ? shownRecs.map((r) => {
            const paid = Boolean(r.paid || String(r.status || '').toLowerCase() === 'paid' || Number(r.balance) <= 0);
            const strikeStyle = paid ? 'text-decoration:line-through;opacity:0.55;' : '';
            return `<div class="glass-soft tx-row${paid ? ' is-paid' : ''}" style="padding:11px 12px;">
              <div class="min-w-0">
                <div class="tx-title truncate" style="${strikeStyle}">${esc(r.friend)} — ${esc(r.merchant)}</div>
                <div class="tx-meta" style="${strikeStyle}">${esc(r.date)} • Owed ${fmt(r.owed)}</div>
              </div>
              <div class="tx-right">
                <span class="tx-amount tabular money" style="${strikeStyle}">${paid ? 'Rp 0' : fmtShort(r.balance)}</span>
                <button data-act="toggleRec" data-friend="${esc(r.friend)}" data-merchant="${esc(r.merchant)}" data-date="${esc(r.date)}" class="pill-toggle-btn tap" style="background:${paid ? 'var(--emerald-bg)' : 'var(--red-bg)'};color:${paid ? 'var(--emerald)' : 'var(--red)'};">${paid ? 'Undo' : 'Mark Paid'}</button>
              </div>
            </div>`;
          }).join('') : '<div class="empty-msg">No receivables for this month.</div>'}
        </div>
      </div>
    </div>
  `;
}

    if (state.sheet === 'goals') {
      const goals = state.data?.goals || [];
      return `
        <div class="sheet-backdrop" data-act="closeBackdrop">
          <div class="sheet-panel">
            <div class="sheet-handle"></div>
            <div class="row-between"><h3 class="sheet-title">Savings Goals</h3>${closeBtn}</div>
            <div class="tx-list">
              ${goals.length ? goals.map((g) => {
                const saved = Number(g.saved) || 0;
                const target = Number(g.target) || 1;
                const p = Math.min(100, Math.round((saved / target) * 100));
                return `<div class="glass-soft" style="padding:12px;display:flex;flex-direction:column;gap:6px;">
                  <div class="row-between" style="font-size:14px;font-weight:700;"><span>${esc(g.name)}</span><span class="tabular" style="color:var(--emerald);">${p}%</span></div>
                  <div class="bar-track"><div class="bar-fill grad" style="width:${p}%;"></div></div>
                  <div class="row-between muted tabular" style="font-size:12px;"><span class="money">${fmtShort(saved)} / ${fmtShort(target)}</span><span>Target ${esc(g.targetDate || 'N/A')}</span></div>
                </div>`;
              }).join('') : '<div class="empty-msg">No savings goals configured.</div>'}
            </div>
          </div>
        </div>
      `;
    }

       if (state.sheet === 'wallet') {
      const w = state.activeWallet;
      const isEditMode = !w || state.editingWalletMeta;

      if (w && !isEditMode) {
        const wKey = normKey(w.name);
        const allWallets = (state.data?.wallets || []).filter((x) => x.active !== false);
        const allTx = getActiveTransactions()
          .filter((t) => normKey(t.paymentMethod) === wKey)
          .sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));

        const range = state.walletMutRange || 'ALL';
        const now = new Date();
        const ym = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
        const cycleStartDay = Number(state.data?.settings?.cycleStartDay) || 24;

        let cycleFrom = '';
        let cycleTo = '';
        if (range === 'cycle') {
          const d = new Date(now.getFullYear(), now.getMonth(), now.getDate());
          const start = d.getDate() >= cycleStartDay
            ? new Date(d.getFullYear(), d.getMonth(), cycleStartDay)
            : new Date(d.getFullYear(), d.getMonth() - 1, cycleStartDay);
          const end = new Date(start.getFullYear(), start.getMonth() + 1, cycleStartDay - 1);
          const toISO = (dt) => `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
          cycleFrom = toISO(start);
          cycleTo = toISO(end);
        }

        const muts = allTx.filter((t) => {
          const dt = String(t.date || '').slice(0, 10);
          if (range === 'month') return dt.startsWith(ym);
          if (range === 'cycle') return (!cycleFrom || dt >= cycleFrom) && (!cycleTo || dt <= cycleTo);
          if (range === 'custom') {
            if (state.walletMutFrom && dt < state.walletMutFrom) return false;
            if (state.walletMutTo && dt > state.walletMutTo) return false;
          }
          return true;
        });

        const inflow = muts
          .filter((t) => t.type === 'Income' || t.type === 'Refund')
          .reduce((a, b) => a + (Number(b.totalAmount) || 0), 0);
        const outflow = muts
          .filter((t) => t.type === 'Expense' || t.type === 'Transfer')
          .reduce((a, b) => a + (Number(b.totalAmount) || 0), 0);

        return `
          <div class="sheet-backdrop" data-act="closeBackdrop">
            <div class="sheet-panel">
              <div class="sheet-handle"></div>
              <div class="row-between" style="gap:8px;">
                <div class="min-w-0">
                  <h3 class="sheet-title truncate">${w.isCreditCard ? '💳' : '🏦'} ${esc(w.name)}</h3>
                  <div class="muted tabular" style="font-size:12px;">Live ${fmt(w.currentBalance)} • Start ${fmtShort(w.startingBalance)}</div>
                </div>
                <div style="display:flex;gap:6px;">
                  <button data-act="editWalletMeta" class="chip-btn tap">Edit</button>
                  ${closeBtn}
                </div>
              </div>

              <div class="grid-3" style="margin-top:8px;">
                <div class="glass-soft" style="padding:9px 10px;">
                  <div class="muted" style="font-size:11px;">Inflow</div>
                  <div class="tabular money" style="font-size:13px;font-weight:700;color:var(--emerald);">+${fmtShort(inflow)}</div>
                </div>
                <div class="glass-soft" style="padding:9px 10px;">
                  <div class="muted" style="font-size:11px;">Outflow</div>
                  <div class="tabular money" style="font-size:13px;font-weight:700;color:var(--red);">-${fmtShort(outflow)}</div>
                </div>
                <div class="glass-soft" style="padding:9px 10px;">
                  <div class="muted" style="font-size:11px;">Net</div>
                  <div class="tabular money" style="font-size:13px;font-weight:700;color:${inflow - outflow >= 0 ? 'var(--emerald)' : 'var(--amber)'};">${fmtShort(inflow - outflow)}</div>
                </div>
              </div>

              <div class="pill-strip" style="margin-top:8px;">
                ${[
                  ['ALL', 'All'],
                  ['cycle', 'Cycle'],
                  ['month', 'This Month'],
                  ['custom', 'Date Range'],
                ].map(([k, lbl]) => `<button data-act="walletMutRange" data-val="${k}" class="pill-tab tap ${range === k ? 'active' : ''}">${lbl}</button>`).join('')}
              </div>

              ${range === 'custom' ? `
                <div class="grid-2" style="margin-top:6px;">
                  <div>
                    <label class="field-label">From</label>
                    <input id="wMutFrom" class="input-box" type="date" value="${esc(state.walletMutFrom)}" style="color-scheme:dark;font-size:13px;" />
                  </div>
                  <div>
                    <label class="field-label">To</label>
                    <input id="wMutTo" class="input-box" type="date" value="${esc(state.walletMutTo)}" style="color-scheme:dark;font-size:13px;" />
                  </div>
                </div>` : ''}

              <div class="tx-list" style="margin-top:8px;max-height:48vh;overflow:auto;">
                ${muts.length ? muts.map((tx) => {
                  const isPos = tx.type === 'Income' || tx.type === 'Refund';
                  return `
                    <button data-act="editTx" data-id="${esc(tx.id)}" class="glass-soft tx-row tap" style="width:100%;text-align:left;padding:10px 12px;border:0;cursor:pointer;">
                      <div class="tx-left">
                        <div class="avatar">${catIcon(tx.category)}</div>
                        <div class="min-w-0">
                          <div class="tx-title truncate">${esc(tx.merchant)}</div>
                          <div class="tx-meta truncate">${esc(tx.date)} • ${esc(tx.category)}</div>
                        </div>
                      </div>
                      <div class="tx-right">
                        <span class="tx-amount tabular money" style="color:${isPos ? 'var(--emerald)' : 'var(--text)'};">${isPos ? '+' : '-'}${fmtShort(tx.totalAmount)}</span>
                        ${groupBadge(tx.spendingGroup)}
                      </div>
                    </button>
                  `;
                }).join('') : `<div class="empty-msg">No mutations for ${esc(w.name)} in this period${allWallets.length ? ' (loaded cycle)' : ''}.</div>`}
              </div>
            </div>
          </div>
        `;
      }

      return `
        <div class="sheet-backdrop" data-act="closeBackdrop">
          <div class="sheet-panel">
            <div class="sheet-handle"></div>
            <div class="row-between">
              <h3 class="sheet-title">${w ? 'Edit Wallet' : 'Add Wallet'}</h3>
              <div style="display:flex;gap:6px;">
                ${w ? `<button data-act="backWalletMut" class="chip-btn tap">Mutations</button>` : ''}
                ${closeBtn}
              </div>
            </div>
            <div><label class="field-label">Wallet Name</label><input id="wName" class="input-box" value="${esc(w?.name || '')}" placeholder="e.g. Seabank, BCA" /></div>
            <div><label class="field-label">Starting Balance (Rp)</label><input id="wStart" class="input-box tabular" inputmode="numeric" value="${w ? fmtDigits(w.startingBalance) : '0'}" /></div>
            <div><label class="field-label">Count Transactions From</label><input id="wAsOf" class="input-box" type="date" value="${esc(w?.balanceAsOf || '2026-01-01')}" style="color-scheme:dark;" /></div>
            <label class="glass-soft row-between" style="padding:11px 12px;cursor:pointer;font-size:13px;font-weight:600;">
              <span>Credit Card / Loan</span>
              <input id="wIsCC" type="checkbox" ${w?.isCreditCard ? 'checked' : ''} style="width:18px;height:18px;" />
            </label>
            <div><label class="field-label">Credit Limit (if CC)</label><input id="wLimit" class="input-box tabular" inputmode="numeric" value="${w?.creditLimit ? fmtDigits(w.creditLimit) : '0'}" /></div>
            <button data-act="saveWallet" class="btn-primary tap">Save Wallet</button>
          </div>
        </div>
      `;
    }

    if (state.sheet === 'transfer') {
      const active = (state.data?.wallets || []).filter((w) => w.active !== false);
      const opts = active.map((w) => `<option value="${esc(w.name)}">${esc(w.name)}</option>`).join('');
      return `
        <div class="sheet-backdrop" data-act="closeBackdrop">
          <div class="sheet-panel">
            <div class="sheet-handle"></div>
            <div class="row-between"><h3 class="sheet-title">Transfer Between Wallets</h3>${closeBtn}</div>
            <div class="grid-2">
              <div><label class="field-label">From</label><select id="trFrom" class="select-box" style="font-size:14px;">${opts}</select></div>
              <div><label class="field-label">To</label><select id="trTo" class="select-box" style="font-size:14px;">${opts}</select></div>
            </div>
            <div><label class="field-label">Amount (Rp)</label><input id="trAmt" class="input-box tabular" inputmode="numeric" placeholder="e.g. 1.000.000" /></div>
            <div><label class="field-label">Date</label><input id="trDate" class="input-box" type="date" value="${todayISO()}" style="color-scheme:dark;" /></div>
            <div><label class="field-label">Notes</label><input id="trNotes" class="input-box" placeholder="e.g. Pay CIMB bill" style="font-size:14px;" /></div>
            <button data-act="saveTransfer" class="btn-primary tap">Record Transfer</button>
          </div>
        </div>
      `;
    }

    if (state.sheet === 'split' && state.activeSplitTx) {
      const tx = state.activeSplitTx;
      const half = Math.round(tx.totalAmount / 2);
      return `
        <div class="sheet-backdrop" data-act="closeBackdrop">
          <div class="sheet-panel">
            <div class="sheet-handle"></div>
            <div class="row-between"><h3 class="sheet-title">Split Bill</h3>${closeBtn}</div>
            <div class="muted" style="font-size:13px;">${esc(tx.merchant)} (${esc(tx.date)}) — <strong class="tabular">${fmt(tx.totalAmount)}</strong></div>
            <div style="display:flex;gap:6px;">
              ${[2, 3, 4, 5].map((n) => `<button data-act="modalSplitEven" data-val="${n}" class="chip-btn tap" style="flex:1;">÷${n}</button>`).join('')}
            </div>
            <div><label class="field-label">Friend Name</label><input id="spFriend" class="input-box" placeholder="e.g. Andi / Partner" /></div>
            <div class="grid-2">
              <div><label class="field-label">My Portion (Rp)</label><input id="spMine" class="input-box tabular" inputmode="numeric" value="${fmtDigits(half)}" /></div>
              <div><label class="field-label">Friend Owes (Rp)</label><input id="spOwed" class="input-box tabular" inputmode="numeric" value="${fmtDigits(tx.totalAmount - half)}" /></div>
            </div>
            <button data-act="saveSplitModal" class="btn-primary tap">Save to Receivables</button>
          </div>
        </div>
      `;
    }

    if (state.sheet === 'settings') {
      return `
        <div class="sheet-backdrop" data-act="closeBackdrop">
          <div class="sheet-panel">
            <div class="sheet-handle"></div>
            <div class="row-between"><h3 class="sheet-title">Connection &amp; Security</h3>${closeBtn}</div>
            <div class="glass-soft" style="padding:12px;font-size:13px;line-height:1.6;">
              <div><strong>Mode:</strong> ${state.config?.demo ? 'Demo Preview' : 'Live Google Sheets API'}</div>
              <div><strong>Cycle Start Day:</strong> ${esc(state.data?.settings?.cycleStartDay || 24)}</div>
              <div><strong>PIN Lock:</strong> ${state.config?.pin ? 'Enabled' : 'Off'}</div>
            </div>
            ${!state.config?.demo ? `<button data-act="syncRaw" class="btn-secondary tap">🔄 Run Raw → Transactions Sync</button>` : ''}
            ${state.config?.pin ? `<button data-act="lockNow" class="btn-secondary tap">🔒 Lock App Now</button>` : ''}
            <button data-act="disconnect" class="btn-danger tap">Disconnect / Edit Connection</button>
          </div>
        </div>
      `;
    }

    return '';
  }
function sortTxLatestFirst(list) {
  return [...(list || [])].sort((a, b) => {
    const da = String(a.date || a.timestamp || '');
    const db = String(b.date || b.timestamp || '');
    if (db !== da) return db.localeCompare(da);
    return Number(b.rowIndex || b.id || 0) - Number(a.rowIndex || a.id || 0);
  });
}

  function render() {
    const app = document.getElementById('app');
    if (!state.config) {
      app.classList.remove('privacy-on');
      app.innerHTML = renderSetupScreen();
      return;
    }
    if (state.locked && state.config.pin) {
      app.classList.remove('privacy-on');
      app.innerHTML = renderPinLock();
      return;
    }

    app.classList.toggle('privacy-on', !!state.prefs.privacy);
    const body = !state.data
      ? `<div class="glass empty-msg">${state.syncStatus === 'error' ? `Could not load data: ${esc(state.syncMessage)}<br><br><button data-act="refresh" class="btn-secondary tap">Retry</button>` : 'Syncing your Google Sheet…'}</div>`
      : state.tab === 'home'
        ? renderHome()
        : state.tab === 'together'
          ? renderTogether()
          : state.tab === 'cards'
            ? renderCards()
            : renderWallets();

    app.innerHTML = `
      ${renderHeader()}
      <main class="content">${body}</main>
      ${renderDock()}
      ${renderSheet()}
      ${state.toast ? `
        <div class="toast ${state.toast.error ? 'error' : ''}">
          <span>${esc(state.toast.msg)}</span>
          ${state.toast.undoId ? `<button data-act="undoDelete" class="toast-undo tap">UNDO</button>` : ''}
        </div>` : ''}
    `;

    bindDynamicInputs();
  }

  function bindDynamicInputs() {
    const bind = (id, fn) => { const el = document.getElementById(id); if (el) fn(el); };
      bind('recMonthSel', (el) => {
    el.onchange = (e) => {
      state.recMonth = e.target.value || 'ALL';
      render();
    };
  });

  const recentSearchEl = document.querySelector('[data-role="recentSearch"]');
  if (recentSearchEl) {
    recentSearchEl.oninput = (e) => {
      const val = e.target.value;
      const pos = e.target.selectionStart;
      state.recentQuery = val;
      state.searchQuery = val;
      render();
      const nextEl = document.querySelector('[data-role="recentSearch"]');
      if (nextEl) {
        nextEl.focus();
        if (typeof pos === 'number') nextEl.setSelectionRange(pos, pos);
      }
    };
  }

    bind('togRatioSel', (el) => {
      el.onchange = (e) => {
        state.prefs.togetherRatio = Number(e.target.value) || 50;
        saveJSON(STORAGE.prefs, state.prefs);
        render();
      };
    });
    bind('togBudgetInput', (el) => {
      el.oninput = (e) => { e.target.value = fmtDigits(e.target.value); };
    });
    bind('editBudgetInput', (el) => {
      el.oninput = (e) => { e.target.value = fmtDigits(e.target.value); };
    });
    bind('editTxAmount', (el) => {
      el.oninput = (e) => { e.target.value = fmtDigits(e.target.value); };
    });

    bind('ccCheckSel', (el) => { el.onchange = (e) => { state.ccFilter.check = e.target.value; render(); }; });
    bind('ccPaidSel', (el) => { el.onchange = (e) => { state.ccFilter.paid = e.target.value; render(); }; });

    bind('draftAmount', (el) => {
      el.oninput = (e) => {
        state.draft.amountRaw = e.target.value.replace(/\D/g, '');
        e.target.value = fmtDigits(state.draft.amountRaw);
      };
    });
    bind('draftMerchant', (el) => { el.oninput = (e) => { state.draft.merchant = e.target.value; }; });
    bind('draftWallet', (el) => { el.onchange = (e) => { state.draft.paymentMethod = e.target.value; }; });
    bind('draftCat', (el) => { el.onchange = (e) => { state.draft.category = e.target.value; }; });
    bind('draftDate', (el) => { el.onchange = (e) => { state.draft.date = e.target.value; }; });
    bind('draftFriend', (el) => { el.oninput = (e) => { state.draft.splitFriend = e.target.value; }; });
    bind('draftNotes', (el) => { el.oninput = (e) => { state.draft.notes = e.target.value; }; });

    bind('fltCat', (el) => { el.onchange = (e) => { state.filters.category = e.target.value; render(); }; });
    bind('fltMethod', (el) => { el.onchange = (e) => { state.filters.method = e.target.value; render(); }; });
    bind('fltFrom', (el) => { el.onchange = (e) => { state.filters.dateFrom = e.target.value; render(); }; });
    bind('fltTo', (el) => { el.onchange = (e) => { state.filters.dateTo = e.target.value; render(); }; });
    bind('wMutFrom', (el) => { el.onchange = (e) => { state.walletMutFrom = e.target.value; render(); }; });
    bind('wMutTo', (el) => { el.onchange = (e) => { state.walletMutTo = e.target.value; render(); }; });

    bind('searchInput', (el) => {
      el.oninput = (e) => {
        const pos = e.target.selectionStart;
        state.searchQuery = e.target.value;
        render();
        const next = document.getElementById('searchInput');
        if (next) { next.focus(); next.setSelectionRange(pos, pos); }
      };
    });

    ['wStart', 'wLimit', 'trAmt', 'spMine', 'spOwed'].forEach((id) => {
      bind(id, (el) => {
        el.oninput = (e) => {
          e.target.value = fmtDigits(e.target.value);
          if (state.activeSplitTx && (id === 'spMine' || id === 'spOwed')) {
            const total = state.activeSplitTx.totalAmount;
            if (id === 'spMine') {
              const mine = parseDigits(e.target.value);
              const o = document.getElementById('spOwed');
              if (o) o.value = fmtDigits(Math.max(0, total - mine));
            } else {
              const owed = parseDigits(e.target.value);
              const m = document.getElementById('spMine');
              if (m) m.value = fmtDigits(Math.max(0, total - owed));
            }
          }
        };
      });
    });
  }

  // ---------- Event Delegation ----------
  document.getElementById('app').addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-act]');
    if (!btn) return;
    const act = btn.dataset.act;
    const val = btn.dataset.val;

    if (act === 'connectSubmit') {
      const apiUrl = (document.getElementById('setupUrl')?.value || '').trim();
      const token = (document.getElementById('setupToken')?.value || '').trim();
      const pin = (document.getElementById('setupPin')?.value || '').replace(/\D/g, '').slice(0, 4);
      if (!apiUrl.startsWith('https://script.google.com/')) {
        alert('Please enter a valid Google Apps Script /exec URL.');
        return;
      }
      if (!token) {
        alert('Please enter your API_TOKEN.');
        return;
      }
      state.config = { apiUrl, token, pin, demo: false };
      btn.textContent = 'Connecting…';
      btn.disabled = true;
      try {
        await apiCall('ping');
        saveJSON(STORAGE.config, state.config);
        state.locked = false;
        await refreshData('', 'cycle');
        showToast('Connected to Google Sheets!');
      } catch (err) {
        state.config = null;
        btn.textContent = 'Test & Connect';
        btn.disabled = false;
        alert('Connection failed: ' + (err.message || err));
      }
      return;
    }

    if (act === 'enterDemo') {
      state.config = { apiUrl: '', token: '', pin: '', demo: true };
      state.data = makeDemoData();
      state.syncStatus = 'live';
      saveJSON(STORAGE.config, state.config);
      showToast('Demo mode active — connect anytime in ☰');
      return;
    }

    if (act === 'pinKey') {
      state.pinError = '';
      if (val === '⌫') state.pinInput = state.pinInput.slice(0, -1);
      else if (state.pinInput.length < 4) state.pinInput += val;
      if (state.pinInput.length === 4) {
        if (state.pinInput === state.config?.pin) {
          state.locked = false;
          state.pinInput = '';
        } else {
          state.pinError = 'Wrong PIN';
          state.pinInput = '';
        }
      }
      render();
      return;
    }

    if (act === 'tab') { state.tab = val; state.sheet = null; window.scrollTo({ top: 0 }); render(); }
    else if (act === 'togglePrivacy') { state.prefs.privacy = !state.prefs.privacy; saveJSON(STORAGE.prefs, state.prefs); render(); }
    else if (act === 'refresh') { refreshData(); }
    else if (act === 'mode') {
      if (state.viewMode !== val) {
        state.viewMode = val;
        refreshData('', val);
      }
    }
    else if (act === 'cycleOlder' || act === 'cycleNewer') {
      const list = state.data?.availableCycles || [];
      const idx = getActiveCycleIndex();
      const next = act === 'cycleOlder' ? idx + 1 : idx - 1;
      if (next >= 0 && next < list.length) refreshData(list[next].key, state.viewMode);
    }
    else if (act === 'openSheet') {
      state.sheet = val;
      render();
       } else if (act === 'closeSheet') {
      state.sheet = null;
      state.editingTxId = null;
      state.editingWalletMeta = false;
      render();
    } else if (act === 'closeBackdrop') {
      if (e.target.closest('.sheet-panel')) return;
      state.sheet = null;
      state.editingTxId = null;
      state.editingWalletMeta = false;
      render();
    }
    else if (act === 'openVerifiedTx') { state.sheet = 'verifiedList'; render(); }
          else if (act === 'openIncomeList') { state.sheet = 'incomeList'; render(); }
    else if (act === 'openAdd') { state.draft = emptyDraft(); state.sheet = 'add'; render(); }
    else if (act === 'draftType') { state.draft.type = val; render(); }
    else if (act === 'draftGroup') { state.draft.spendingGroup = val; render(); }
    else if (act === 'draftPaidBy') { state.draft.paidBy = val; render(); }
    else if (act === 'draftSplit') { state.draft.splitDiv = Number(val); state.draft.myPortionRaw = ''; render(); }
    else if (act === 'quickMerchant') {
      state.draft.merchant = btn.dataset.m || '';
      if (btn.dataset.c) state.draft.category = btn.dataset.c;
      if (btn.dataset.w) state.draft.paymentMethod = btn.dataset.w;
      render();
    }
    else if (act === 'submitTx') {
      const amt = parseDigits(state.draft.amountRaw);
      if (amt <= 0) { showToast('Enter an amount first', { error: true }); return; }
      const merchant = state.draft.merchant.trim() || 'Quick Entry';
      let notes = state.draft.notes.trim();
      if (state.draft.spendingGroup === 'Together' && state.draft.paidBy === 'Partner' && !/partner/i.test(notes)) {
        notes = notes ? `[Partner] ${notes}` : '[Partner]';
      }
      const payload = {
        type: state.draft.type,
        merchant,
        amount: amt,
        date: state.draft.date || todayISO(),
        paymentMethod: state.draft.paymentMethod,
        category: state.draft.category,
        spendingGroup: state.draft.spendingGroup,
        notes,
        activeCycleKey: state.data?.activeCycleKey || '',
        viewMode: state.viewMode,
      };
      const isSplit = payload.spendingGroup === 'Split Bill';
      const myPortion = Math.round(amt / (state.draft.splitDiv || 2));
      const friendOwed = Math.max(0, amt - myPortion);
      const friendName = state.draft.splitFriend.trim() || 'Friend';

      state.sheet = null;
      if (state.config.demo) {
        const id = 'demo-' + Date.now();
        state.data.transactions.unshift({
          id, date: payload.date, type: payload.type, merchant, totalAmount: amt,
          category: payload.category, paymentMethod: payload.paymentMethod,
          spendingGroup: payload.spendingGroup, verified: 'FALSE', paidStatus: 'Unpaid', notes,
        });
        if (isSplit && friendOwed > 0) {
          state.data.receivables.unshift({ friend: friendName, merchant, date: payload.date, owed: friendOwed, balance: friendOwed });
        }
        showToast(`Saved ${merchant} (${fmtShort(amt)})`);
        return;
      }

      const prevIds = new Set((state.data?.transactions || []).map((t) => t.id));
      state.syncStatus = 'syncing';
      render();
      try {
        let updated = await apiCall('addTransaction', { payload });
        if (isSplit && friendOwed > 0) {
          const newTx = (updated?.transactions || []).find((t) => !prevIds.has(t.id) && t.merchant === merchant);
          updated = await apiCall('saveSplitBill', {
            payload: {
              txId: newTx ? newTx.id : '',
              date: payload.date,
              merchant,
              totalBill: amt,
              friend: friendName,
              myPortion,
              owed: friendOwed,
              activeCycleKey: payload.activeCycleKey,
              viewMode: payload.viewMode,
            },
          });
        }
        applyDashboardData(updated);
        showToast(`Saved ${merchant} (${fmtShort(amt)})`);
      } catch (err) {
        state.syncStatus = 'error';
        showToast('Save failed: ' + err.message, { error: true });
      }
    }
    else if (act === 'togDrill') { state.togDrill = (state.togDrill === val || !val) ? null : val; render(); }
    else if (act === 'saveTogBudget') {
      const amount = parseDigits(document.getElementById('togBudgetInput')?.value);
      if (state.config.demo) { state.data.togetherBudget = amount; showToast('Together budget updated'); return; }
      state.syncStatus = 'syncing';
      render();
      try {
           const prevCycleKey = state.data?.activeCycleKey || '';
      const prevViewMode = state.viewMode;
      const prevTransactions = state.data?.transactions;
      const prevWallets = state.data?.wallets;

      const updated = await apiCall('saveTogetherBudget', {
        amount,
        activeCycleKey: prevCycleKey,
        viewMode: prevViewMode,
      });

      applyDashboardData({
        ...(updated && typeof updated === 'object' ? updated : {}),
        togetherBudget: amount,
        wallets: (updated?.wallets && updated.wallets.length) ? updated.wallets : prevWallets,
        transactions: (updated?.transactions && updated.transactions.length === prevTransactions?.length)
          ? updated.transactions
          : prevTransactions,
        activeCycleKey: prevCycleKey,
        viewMode: prevViewMode,
      });
 render();
      showToast('Together budget saved');

      } catch (err) {
        state.syncStatus = 'error';
        showToast('Save failed: ' + err.message, { error: true });
      }
    }
    else if (act === 'editBudget') {
      state.editingBudgetCat = btn.dataset.cat || null;
      render();
    }
    else if (act === 'cancelBudgetEdit') {
      state.editingBudgetCat = null;
      render();
    }
    else if (act === 'saveCategoryBudget') {
      const category = btn.dataset.cat;
      const amount = parseDigits(document.getElementById('editBudgetInput')?.value);
      state.editingBudgetCat = null;
      if (state.config.demo) {
        state.data.budgets[category] = amount;
        showToast(`${category} updated (demo)`);
        return;
      }
      state.syncStatus = 'syncing';
      render();
      try {
        const updated = await apiCall('saveCategoryBudget', {
          category,
          amount,
          activeCycleKey: state.data?.activeCycleKey || '',
          viewMode: state.viewMode,
        });
        applyDashboardData(updated);
        showToast(`${category} budget saved`);
      } catch (err) {
        state.syncStatus = 'error';
        showToast('Save failed: ' + err.message, { error: true });
      }
    }
    else if (act === 'editTx') {
      state.editingTxId = btn.dataset.id || null;
      state.sheet = 'editTx';
      render();
    }
    else if (act === 'saveTxEdit') {
      const txId = btn.dataset.id;
          const parsedRowIndex = Number(txId);
    const payload = {
      txId,
      rowIndex: Number.isFinite(parsedRowIndex) ? parsedRowIndex : undefined,
      transaction: document.getElementById('editTxMerchant')?.value.trim() || 'Unnamed',
      amount: parseDigits(document.getElementById('editTxAmount')?.value),
      category: document.getElementById('editTxCategory')?.value || 'Other',
      paymentMethod: document.getElementById('editTxWallet')?.value || 'Unspecified',
      spendingGroup: document.getElementById('editTxGroup')?.value || 'Personal',
      date: document.getElementById('editTxDate')?.value || '',
      notes: document.getElementById('editTxNotes')?.value || '',
    };

      state.sheet = null;
      state.editingTxId = null;
      if (state.config.demo) {
        const t = state.data.transactions.find((x) => String(x.id) === String(txId));
        if (t) Object.assign(t, {
          merchant: payload.transaction, totalAmount: payload.amount, category: payload.category,
          paymentMethod: payload.paymentMethod, spendingGroup: payload.spendingGroup,
          date: payload.date, notes: payload.notes,
        });
        showToast('Transaction updated (demo)');
        return;
      }
      state.syncStatus = 'syncing';
      render();
      try {
        const updated = await apiCall('updateTransaction', {
          ...payload,
          activeCycleKey: state.data?.activeCycleKey || '',
          viewMode: state.viewMode,
        });
        applyDashboardData(updated);
        showToast('Transaction updated');
      } catch (err) {
        state.syncStatus = 'error';
        showToast('Update failed: ' + err.message, { error: true });
      }
    }
    else if (act === 'selectCard') { state.selectedCard = val; render(); }
        else if (act === 'toggleField') {
      const id = btn.dataset.id;
      const field = btn.dataset.field;
      if (state.config.demo) {
        const tx = state.data.transactions.find((t) => String(t.id) === String(id));
        if (tx) {
          if (field === 'verified') tx.verified = String(tx.verified).toUpperCase() === 'TRUE' ? 'FALSE' : 'TRUE';
          if (field === 'paidStatus') tx.paidStatus = String(tx.paidStatus).toLowerCase() === 'paid' ? 'Unpaid' : 'Paid';
        }
        showToast('Updated');
        return;
      }

      const prevCard = state.selectedCard;
      const prevCycleKey = state.data?.activeCycleKey || '';
      const prevViewMode = state.viewMode;
      const prevTxs = state.data?.transactions || [];
      const prevCardKey = normKey(prevCard);
      const prevCardCount = prevCardKey
        ? prevTxs.filter((t) => t.type === 'Expense' && normKey(t.paymentMethod) === prevCardKey).length
        : prevTxs.length;

          const localTx = prevTxs.find((t) => String(t.id) === String(id));
    const prevTxSnap = localTx ? {
      verified: localTx.verified,
      verifiedBool: localTx.verifiedBool,
      paidStatus: localTx.paidStatus,
      paidBool: localTx.paidBool,
    } : null;
    if (localTx) {
      if (field === 'verified') {
        const nextBool = !(localTx.verifiedBool || String(localTx.verified).toUpperCase() === 'TRUE');
        localTx.verifiedBool = nextBool;
        localTx.verified = nextBool ? 'TRUE' : 'FALSE';
      }
      if (field === 'paidStatus') {
        const nextPaid = !(localTx.paidBool || String(localTx.paidStatus).toLowerCase() === 'paid');
        localTx.paidBool = nextPaid;
        localTx.paidStatus = nextPaid ? 'Paid' : 'Unpaid';
      }
    }

      state.syncStatus = 'syncing';
      render();

      try {
             const txRowIndex = Number(localTx?.rowIndex || id);
      const apiField = field === 'paidStatus' ? 'paid' : field;
      const res = await apiCall('toggleTxField', {
        txId: id,
        rowIndex: txRowIndex,
        field: apiField,
        activeCycleKey: prevCycleKey,
        viewMode: prevViewMode,
      });

      const nextData = res?.data || res;
      const nextTxs = Array.isArray(nextData?.transactions) ? nextData.transactions : [];
      const hasWallets = Array.isArray(nextData?.wallets) && nextData.wallets.length > 0;
      const nextCycleKey = nextData?.activeCycleKey || '';
      const cycleMatches = !prevCycleKey || !nextCycleKey || nextCycleKey === prevCycleKey;
      const nextCardCount = prevCardKey
        ? nextTxs.filter((t) => t.type === 'Expense' && normKey(t.paymentMethod) === prevCardKey).length
        : nextTxs.length;

      const isAckOnly = Boolean(res && res.ok && !nextTxs.length && !hasWallets);
      if (isAckOnly) {
        const updatedTx = (state.data?.transactions || []).find((t) => String(t.id) === String(id));
        if (updatedTx && field === 'verified' && res.value !== undefined) {
          const nextBool = res.value === true || String(res.value).trim().toUpperCase() === 'TRUE';
          updatedTx.verifiedBool = nextBool;
          updatedTx.verified = nextBool ? 'TRUE' : 'FALSE';
        }
        if (updatedTx && (field === 'paid' || field === 'paidStatus') && res.value !== undefined) {
          const v = String(res.value).trim().toLowerCase();
          const nextPaid = v === 'transferred' || v === 'paid' || res.value === true;
          updatedTx.paidBool = nextPaid;
          updatedTx.paidStatus = nextPaid ? 'Paid' : 'Unpaid';
        }
        saveJSON(STORAGE.cache, state.data);
      } else if (!cycleMatches || (prevCardCount > 0 && nextCardCount === 0)) {
        await refreshData(prevCycleKey, prevViewMode);
        return;
      } else if (nextTxs.length > 0 && hasWallets) {
        applyDashboardData(nextData);
        if (prevCard) state.selectedCard = prevCard;
        const updatedTx = (state.data?.transactions || []).find((t) => String(t.id) === String(id));
        if (updatedTx && field === 'verified' && localTx) {
          const nextBool = Boolean(localTx.verifiedBool);
          updatedTx.verifiedBool = nextBool;
          updatedTx.verified = nextBool ? 'TRUE' : 'FALSE';
        }
        if (updatedTx && (field === 'paid' || field === 'paidStatus') && localTx) {
          const nextPaid = Boolean(localTx.paidBool);
          updatedTx.paidBool = nextPaid;
          updatedTx.paidStatus = nextPaid ? 'Paid' : 'Unpaid';
        }
        saveJSON(STORAGE.cache, state.data);
      }

        state.syncStatus = 'live';
        render();
          } catch (err) {
      if (localTx && prevTxSnap) {
        Object.assign(localTx, prevTxSnap);
        saveJSON(STORAGE.cache, state.data);
      }
      state.syncStatus = 'error';
      showToast('Update failed: ' + err.message, { error: true });
      render();
    }

    }
    else if (act === 'askDelete') { state.pendingDeleteId = btn.dataset.id; state.sheet = 'confirmDelete'; render(); }
    else if (act === 'confirmDelete') {
      const id = state.pendingDeleteId;
      const tx = getActiveTransactions().find((t) => t.id === id);
      state.pendingDeleteId = null;
      state.hiddenIds.add(id);
      state.sheet = 'history';
      if (state.pendingDeletes.has(id)) clearTimeout(state.pendingDeletes.get(id));
      const timer = setTimeout(async () => {
        state.pendingDeletes.delete(id);
        if (state.config.demo) {
          state.data.transactions = state.data.transactions.filter((t) => t.id !== id);
          state.hiddenIds.delete(id);
          render();
          return;
        }
        try {
          const updated = await apiCall('toggleTxField', { txId: id, field: 'delete', activeCycleKey: state.data?.activeCycleKey || '', viewMode: state.viewMode });
          state.hiddenIds.delete(id);
          applyDashboardData(updated);
        } catch (err) {
          state.hiddenIds.delete(id);
          showToast('Delete failed: ' + err.message, { error: true });
        }
      }, 4000);
      state.pendingDeletes.set(id, timer);
      showToast(`Deleted ${tx?.merchant || 'transaction'}`, { undoId: id, duration: 4000 });
    }
    else if (act === 'undoDelete') {
      const id = state.toast?.undoId;
      if (id && state.pendingDeletes.has(id)) {
        clearTimeout(state.pendingDeletes.get(id));
        state.pendingDeletes.delete(id);
        state.hiddenIds.delete(id);
        showToast('Deletion undone');
      }
    }
    else if (act === 'setGroupFilter') { state.filters.group = val; render(); }
       else if (act === 'openWallet') {
      state.activeWallet = val ? (state.data?.wallets || []).find((w) => w.name === val) || null : null;
      state.editingWalletMeta = !state.activeWallet;
      state.walletMutRange = 'ALL';
      state.walletMutFrom = '';
      state.walletMutTo = '';
      state.sheet = 'wallet';
      render();
    }
    else if (act === 'editWalletMeta') { state.editingWalletMeta = true; render(); }
    else if (act === 'backWalletMut') { state.editingWalletMeta = false; render(); }
    else if (act === 'walletMutRange') { state.walletMutRange = val || 'ALL'; render(); }

    else if (act === 'saveWallet') {
      const payload = {
        name: (document.getElementById('wName')?.value || '').trim(),
        startingBalance: parseDigits(document.getElementById('wStart')?.value),
        balanceAsOf: document.getElementById('wAsOf')?.value || '2026-01-01',
        isCreditCard: !!document.getElementById('wIsCC')?.checked,
        creditLimit: parseDigits(document.getElementById('wLimit')?.value),
        active: true,
        activeCycleKey: state.data?.activeCycleKey || '',
        viewMode: state.viewMode,
      };
      if (!payload.name) { showToast('Enter a wallet name', { error: true }); return; }
      state.sheet = null;
      if (state.config.demo) {
        const idx = state.data.wallets.findIndex((w) => w.name === payload.name);
        if (idx >= 0) Object.assign(state.data.wallets[idx], payload);
        else state.data.wallets.push({ ...payload, currentBalance: payload.startingBalance });
        showToast('Wallet saved (demo)');
        return;
      }
      state.syncStatus = 'syncing';
      render();
      try {
        const updated = await apiCall('saveWallet', { payload });
        applyDashboardData(updated);
        showToast(`Saved ${payload.name}`);
      } catch (err) {
        state.syncStatus = 'error';
        showToast('Save wallet failed: ' + err.message, { error: true });
      }
    }
    else if (act === 'openTransfer') { state.sheet = 'transfer'; render(); }
    else if (act === 'saveTransfer') {
      const payload = {
        fromWallet: document.getElementById('trFrom')?.value,
        toWallet: document.getElementById('trTo')?.value,
        amount: parseDigits(document.getElementById('trAmt')?.value),
        date: document.getElementById('trDate')?.value || todayISO(),
        notes: document.getElementById('trNotes')?.value || '',
        activeCycleKey: state.data?.activeCycleKey || '',
        viewMode: state.viewMode,
      };
      if (!payload.amount || payload.fromWallet === payload.toWallet) {
        showToast('Select two different wallets & amount', { error: true });
        return;
      }
      state.sheet = null;
      if (state.config.demo) { showToast(`Transferred ${fmtShort(payload.amount)} (demo)`); return; }
      state.syncStatus = 'syncing';
      render();
      try {
        const updated = await apiCall('recordWalletTransfer', { payload });
        applyDashboardData(updated);
        showToast('Transfer recorded');
      } catch (err) {
        state.syncStatus = 'error';
        showToast('Transfer failed: ' + err.message, { error: true });
      }
    }
    else if (act === 'openSplit') {
      state.activeSplitTx = getActiveTransactions().find((t) => t.id === btn.dataset.id) || null;
      state.sheet = state.activeSplitTx ? 'split' : null;
      render();
    }
    else if (act === 'modalSplitEven' && state.activeSplitTx) {
      const n = Number(val) || 2;
      const mine = Math.round(state.activeSplitTx.totalAmount / n);
      document.getElementById('spMine').value = fmtDigits(mine);
      document.getElementById('spOwed').value = fmtDigits(Math.max(0, state.activeSplitTx.totalAmount - mine));
    }
    else if (act === 'saveSplitModal' && state.activeSplitTx) {
      const tx = state.activeSplitTx;
      const payload = {
        txId: tx.id,
        date: tx.date,
        merchant: tx.merchant,
        totalBill: tx.totalAmount,
        friend: (document.getElementById('spFriend')?.value || '').trim() || 'Friend',
        myPortion: parseDigits(document.getElementById('spMine')?.value),
        owed: parseDigits(document.getElementById('spOwed')?.value),
        activeCycleKey: state.data?.activeCycleKey || '',
        viewMode: state.viewMode,
      };
      state.sheet = null;
      if (state.config.demo) {
        state.data.receivables.unshift({ friend: payload.friend, merchant: payload.merchant, date: payload.date, owed: payload.owed, balance: payload.owed });
        showToast('Saved split bill (demo)');
        return;
      }
      state.syncStatus = 'syncing';
      render();
      try {
        const updated = await apiCall('saveSplitBill', { payload });
        applyDashboardData(updated);
        showToast('Saved to Receivables');
      } catch (err) {
        state.syncStatus = 'error';
        showToast('Split save failed: ' + err.message, { error: true });
      }
    }
    else if (act === 'toggleRec') {
    const { friend, merchant, date } = btn.dataset;
    const list = state.data?.receivables || [];
    const r = list.find((x) => x.friend === friend && x.merchant === merchant && x.date === date);
    if (!r) return;

    // 1. Save previous values for rollback if the backend call fails
    const prevPaid = r.paid;
    const prevStatus = r.status;
    const prevBalance = r.balance;
    const isNowPaid = !(Boolean(r.paid || String(r.status || '').toLowerCase() === 'paid' || Number(r.balance) <= 0));

    // 2. Flip UI immediately (optimistic update)
    r.paid = isNowPaid;
    r.status = isNowPaid ? 'Paid' : 'Open';
    r.balance = isNowPaid ? 0 : (Number(r.owed) || prevBalance);
    render();

    if (state.config.demo) {
      showToast(isNowPaid ? 'Marked as paid' : 'Marked as unpaid');
      return;
    }

    // 3. Sync with Google Sheets in the background without triggering a full loading state
    apiCall('toggleReceivablePaid', {
      friend,
      merchant,
      date,
      activeCycleKey: state.data?.activeCycleKey || '',
      viewMode: state.viewMode
    })
      .then((updated) => {
        applyDashboardData(updated);
        showToast(isNowPaid ? 'Marked as paid' : 'Marked as unpaid');
      })
      .catch((err) => {
        // 4. Roll back only if the network/GAS request fails
        r.paid = prevPaid;
        r.status = prevStatus;
        r.balance = prevBalance;
        render();
        showToast('Update failed: ' + err.message, { error: true });
      });
  }
        else if (act === 'clearRecentSearch') {
    state.recentQuery = '';
    state.searchQuery = '';
    render();
    return;}
   else if (act === 'toggleSharedCheck') {
    const key = btn.dataset.key;
    if (!key) return;

    const map = getTogetherCheckedMap();
    const nextChecked = !map[key];
    if (nextChecked) map[key] = true;
    else delete map[key];
    saveTogetherCheckedMap(map);

    const row = btn.closest('.tx-row');
    if (row) {
      row.classList.toggle('is-paid', nextChecked);
      const strike = nextChecked ? 'text-decoration:line-through;opacity:0.55;' : '';
      row.querySelectorAll('.tx-title, .tx-meta, .tx-amount').forEach((el) => {
        el.style.cssText = strike;
      });
      btn.textContent = nextChecked ? '✓' : '○';
      btn.setAttribute('aria-pressed', String(nextChecked));
      btn.style.background = nextChecked ? 'var(--emerald-bg)' : 'rgba(255,255,255,0.06)';
      btn.style.color = nextChecked ? 'var(--emerald)' : 'var(--muted)';
    }

    const list = sortTxLatestFirst(getActiveTransactions().filter(
      (tx) => tx.type === 'Expense' && String(tx.spendingGroup || '').toLowerCase() === 'together'
    ));
    const total = list.reduce((sum, tx, idx) => {
      const k = getSharedTxKey(tx, idx);
      return map[k] ? sum + (Number(tx.totalAmount) || 0) : sum;
    }, 0);
    const totalEl = document.getElementById('togetherCheckedTotal');
    if (totalEl) totalEl.textContent = fmt(total);
    return;}
     else if (act === 'syncRaw') {
      state.sheet = null;
      state.syncStatus = 'syncing';
      render();
      try {
        const updated = await apiCall('syncRawToTransactions', { activeCycleKey: state.data?.activeCycleKey || '', viewMode: state.viewMode });
        applyDashboardData(updated);
        showToast('Raw sheet synced');
      } catch (err) {
        state.syncStatus = 'error';
        showToast('Raw sync failed: ' + err.message, { error: true });
      }
    }
    else if (act === 'lockNow') { state.sheet = null; state.locked = true; state.pinInput = ''; render(); }
    else if (act === 'disconnect') {
      if (confirm('Disconnect this device from the Sheet and clear cached data?')) {
        localStorage.removeItem(STORAGE.config);
        localStorage.removeItem(STORAGE.cache);
        state.config = null;
        state.data = null;
        state.sheet = null;
        state.locked = false;
        render();
      }
    }
  });

  // Auto-refresh when returning to the app after > 60s
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && state.config && !state.config.demo && Date.now() - state.lastSyncedAt > 60000) {
      refreshData();
    }
  });

  // Register Service Worker for offline shell & instant launch
  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    });
  }

  // Boot
  if (state.config && state.config.pin) state.locked = true;
  render();
  if (state.config) refreshData();
})();
