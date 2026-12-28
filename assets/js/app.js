/**
 * Main Application Controller — Phetchabun Provincial Health Information Center (PHIC)
 * - View 1 (Homepage): Strategic Planning Group Health Situation & Demographics Dashboard (excl. budget & projects)
 * - View 2: Area & Facility Explorer (11 Districts -> 117 Sub-districts -> Health Facilities)
 * - View 3: Strategic Planning Group Health Indicators & MoPH Open Data (#1 + #4)
 * - View 4: Key Statistics ("สถิติข้อมูลที่สำคัญ" — Deduplicated 5 tables)
 * - View 5: Custom Reports (#5)
 * - View 6: Admin Console (RBAC: Admin / Data Manager)
 * All timestamps formatted in Thailand TimeZone (Asia/Bangkok · UTC+7).
 */
import { DEFAULT_CONFIG, TABLE_META } from './config.js';
import { fetchAllData } from './api.js';
import {
  getPopulationMap,
  computeT15,
  computeT72,
  checkCrossTableConsistency,
} from './calculations.js';
import { renderStatisticalTable, exportTableCsv, exportAllJson } from './tables.js';
import { createStrategicDashboard } from './strategic-dashboard.js';
import { createAreaExplorer } from './area-explorer.js';
import { createHdcController } from './hdc-dopa.js';
import { createCustomReportsController } from './custom-reports.js';
import { createAdminController } from './admin.js';
import { createRegistrationDashboard } from './registration-dashboard.js';
import { formatThaiDateTime } from './time.js';

function getInitialViewFromUrl() {
  const params = new URLSearchParams(window.location.search);
  const hash = String(window.location.hash || '').replace(/^#/, '').trim();
  const candidate = (params.get('view') || hash || 'overview').toLowerCase();
  const allowed = ['overview', 'registration', 'area', 'hdc', 'tables', 'custom', 'admin'];
  return allowed.includes(candidate) ? candidate : 'overview';
}

const state = {
  view: getInitialViewFromUrl(), // 'overview' | 'registration' | 'area' | 'hdc' | 'tables' | 'custom' | 'admin'
  activeTable: 'strat_vital',
  langMode: localStorage.getItem(DEFAULT_CONFIG.STORAGE_KEYS.LANG) || 'bilingual',
  calcMode: localStorage.getItem(DEFAULT_CONFIG.STORAGE_KEYS.CALC_MODE) || 'auto',
  tableSearch: '',
  mode: 'local',
  syncedAt: '',
  db: null,
  popMap: new Map(),
  crossCheck: { passed: true, checkedYears: [], issues: [] },
};

const els = {
  statusChip: document.getElementById('connection-status'),
  statusText: document.getElementById('connection-status-text'),
  navButtons: document.querySelectorAll('[data-nav-view]'),
  views: {
    overview: document.getElementById('view-overview'),
    registration: document.getElementById('view-registration'),
    area: document.getElementById('view-area'),
    hdc: document.getElementById('view-hdc'),
    tables: document.getElementById('view-tables'),
    custom: document.getElementById('view-custom'),
    admin: document.getElementById('view-admin'),
  },
  overviewRoot: document.getElementById('overview-root'),
  registrationRoot: document.getElementById('registration-root'),
  tableTabList: document.getElementById('table-tablist'),
  tableContainer: document.getElementById('statistical-table-container'),
  tableSearchInput: document.getElementById('table-search-input'),
  langModeSelect: document.getElementById('lang-mode-select'),
  calcModeSelect: document.getElementById('calc-mode-select'),
  btnExportCsv: document.getElementById('btn-export-csv'),
  btnRefresh: document.getElementById('btn-refresh-data'),
  areaRoot: document.getElementById('area-root'),
  hdcRoot: document.getElementById('hdc-root'),
  customRoot: document.getElementById('custom-root'),
  adminContainer: document.getElementById('admin-root'),
  modalDialog: document.getElementById('app-modal'),
  toastRegion: document.getElementById('toast-region'),
  lastUpdatedLabel: document.getElementById('footer-last-updated'),
};

function showToast(message, isError = false) {
  const el = document.createElement('div');
  el.className = `toast${isError ? ' error' : ''}`;
  el.setAttribute('role', 'status');
  el.textContent = message;
  els.toastRegion.appendChild(el);
  setTimeout(() => el.remove(), 3800);
}

function setupDialogBehavior(dialog) {
  if (!dialog) return;
  dialog.addEventListener('close', () => {
    dialog.returnValue = '';
  });
  if (!('closedBy' in HTMLDialogElement.prototype)) {
    const outside = (e) => {
      const r = dialog.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    };
    let pressedOutside = false;
    dialog.addEventListener('pointerdown', (e) => { pressedOutside = outside(e); });
    dialog.addEventListener('pointerup', (e) => {
      if (pressedOutside && outside(e)) dialog.close();
    });
  }
}

const strategicDashboard = createStrategicDashboard({
  container: els.overviewRoot,
  getState: () => state,
  onJumpToView: (v) => setView(v),
  onJumpToArea: (filter) => {
    areaExplorer.setFilter(filter || {});
    setView('area');
  },
  onExportJson: () => {
    if (!state.db) return;
    exportAllJson(state.db);
    showToast('ดาวน์โหลดฐานข้อมูล JSON ทั้งหมดเรียบร้อย');
  },
  showToast,
});

const areaExplorer = createAreaExplorer({
  container: els.areaRoot,
  getState: () => state,
  showToast,
});

const hdcController = createHdcController({
  container: els.hdcRoot,
  getState: () => state,
  showToast,
});

const adminController = createAdminController({
  container: els.adminContainer,
  dialog: els.modalDialog,
  getState: () => state,
  reloadData: () => loadAndRender(true),
  showToast,
});

const customReportsController = createCustomReportsController({
  container: els.customRoot,
  getState: () => state,
  onJumpToAdmin: () => {
    setView('admin');
    adminController.setSubView('custom');
  },
  showToast,
});

const registrationController = createRegistrationDashboard({
  container: els.registrationRoot,
  getState: () => state,
  showToast,
  standalone: false,
});

function setView(viewName) {
  state.view = viewName;
  Object.entries(els.views).forEach(([k, section]) => {
    if (section) section.hidden = k !== viewName;
  });
  els.navButtons.forEach((btn) => {
    if (btn.dataset.navView === viewName) btn.setAttribute('aria-current', 'page');
    else btn.removeAttribute('aria-current');
  });

  if (!state.db) return;
  if (viewName === 'overview') strategicDashboard.render();
  else if (viewName === 'registration') registrationController.render();
  else if (viewName === 'area') areaExplorer.render();
  else if (viewName === 'hdc') hdcController.render();
  else if (viewName === 'tables') renderTableView();
  else if (viewName === 'custom') customReportsController.render();
  else if (viewName === 'admin') adminController.render();
}

function renderConnectionBadge() {
  if (state.mode === 'live') {
    els.statusChip.className = 'status-chip live';
    els.statusText.textContent = 'Google Sheets Live';
  } else if (state.mode === 'fallback') {
    els.statusChip.className = 'status-chip local';
    els.statusText.textContent = 'Offline Snapshot';
  } else {
    els.statusChip.className = 'status-chip local';
    els.statusText.textContent = 'PHIC 6 แหล่ง (Local)';
  }
}

function renderTableTabs() {
  const keys = Object.keys(TABLE_META);
  if (!TABLE_META[state.activeTable]) state.activeTable = keys[0];
  els.tableTabList.innerHTML = keys
    .map(
      (k) => `
        <button
          type="button"
          role="tab"
          class="tab-btn"
          id="tab-${k}"
          data-table-key="${k}"
          aria-selected="${k === state.activeTable ? 'true' : 'false'}"
        >${TABLE_META[k].shortTh}</button>
      `
    )
    .join('');

  els.tableTabList.querySelectorAll('[data-table-key]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.activeTable = btn.dataset.tableKey;
      state.tableSearch = '';
      els.tableSearchInput.value = '';
      renderTableTabs();
      renderTableView();
      btn.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    });
  });
}

function renderTableView() {
  if (!state.db) return;
  renderStatisticalTable(els.tableContainer, state.activeTable, state.db, state.popMap, {
    langMode: state.langMode,
    calcMode: state.calcMode,
    search: state.tableSearch,
  });
}

async function loadAndRender(silent = false) {
  try {
    const res = await fetchAllData();
    state.mode = res.mode;
    state.syncedAt = res.syncedAt;
    state.db = res.data;
    state.popMap = getPopulationMap(res.data.population);
    const t15 = computeT15(res.data.t1_5, state.popMap, state.calcMode);
    const t72 = computeT72(res.data.t7_2, state.popMap, state.calcMode);
    state.crossCheck = checkCrossTableConsistency(t15, t72);

    renderConnectionBadge();
    if (els.lastUpdatedLabel) {
      const ts = res.data.config?.lastUpdated || res.syncedAt;
      els.lastUpdatedLabel.textContent = `อัปเดตล่าสุด: ${formatThaiDateTime(ts)}`;
    }

    if (res.mode === 'fallback' && !silent) {
      showToast(`ไม่สามารถเชื่อมต่อ Apps Script ได้ (${res.error}) แสดงข้อมูลสำรองแทน`, true);
    }

    setView(state.view);
  } catch (err) {
    showToast(err.message, true);
  }
}

function bindEvents() {
  setupDialogBehavior(els.modalDialog);

  els.navButtons.forEach((btn) => {
    btn.addEventListener('click', () => setView(btn.dataset.navView));
  });

  els.langModeSelect.value = state.langMode;
  els.langModeSelect.addEventListener('change', (e) => {
    state.langMode = e.target.value;
    localStorage.setItem(DEFAULT_CONFIG.STORAGE_KEYS.LANG, state.langMode);
    renderTableView();
  });

  els.calcModeSelect.value = state.calcMode;
  els.calcModeSelect.addEventListener('change', (e) => {
    state.calcMode = e.target.value;
    localStorage.setItem(DEFAULT_CONFIG.STORAGE_KEYS.CALC_MODE, state.calcMode);
    if (state.db) {
      const t15 = computeT15(state.db.t1_5, state.popMap, state.calcMode);
      const t72 = computeT72(state.db.t7_2, state.popMap, state.calcMode);
      state.crossCheck = checkCrossTableConsistency(t15, t72);
    }
    if (state.view === 'overview') strategicDashboard.render();
    if (state.view === 'tables') renderTableView();
  });

  els.tableSearchInput.addEventListener('input', (e) => {
    state.tableSearch = e.target.value;
    renderTableView();
  });

  els.btnExportCsv.addEventListener('click', () => {
    if (!state.db) return;
    exportTableCsv(state.activeTable, state.db);
    showToast(`ดาวน์โหลดไฟล์ CSV (${TABLE_META[state.activeTable].code}) เรียบร้อย`);
  });

  els.btnRefresh.addEventListener('click', async () => {
    await loadAndRender(false);
    showToast('อัปเดตข้อมูลล่าสุดเรียบร้อยแล้ว');
  });

  els.tableTabList.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
    const tabs = [...els.tableTabList.querySelectorAll('[role="tab"]')];
    const idx = tabs.indexOf(document.activeElement);
    if (idx === -1) return;
    e.preventDefault();
    const nextIdx = e.key === 'ArrowRight' ? (idx + 1) % tabs.length : (idx - 1 + tabs.length) % tabs.length;
    tabs[nextIdx].focus();
    tabs[nextIdx].click();
  });
}

renderTableTabs();
bindEvents();
loadAndRender(true);
