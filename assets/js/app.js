/**
 * Main Application Controller — Phetchabun Provincial Health Information Center (PHIC)
 * Unifies all 6 data sources: MoPH Open Data, SPD MOPH, กบรส., HDC Phetchabun, Custom Reports, DOPA
 */
import { DEFAULT_CONFIG, TABLE_META } from './config.js';
import { fetchAllData } from './api.js';
import {
  getPopulationMap,
  getLatestPopulation,
  computeT15,
  computeT55,
  computeT56,
  computeT72,
  checkCrossTableConsistency,
  fmtInt,
  fmtDec,
} from './calculations.js';
import { renderOverviewCharts } from './charts.js';
import { renderStatisticalTable, exportTableCsv, exportAllJson } from './tables.js';
import { createAreaExplorer } from './area-explorer.js';
import { createHdcController, renderDataSourcesStrip } from './hdc-dopa.js';
import { createCustomReportsController } from './custom-reports.js';
import { createAdminController } from './admin.js';

const state = {
  view: 'overview', // 'overview' | 'area' | 'hdc' | 'tables' | 'custom' | 'admin'
  activeTable: 't1_5',
  langMode: localStorage.getItem(DEFAULT_CONFIG.STORAGE_KEYS.LANG) || 'bilingual',
  calcMode: localStorage.getItem(DEFAULT_CONFIG.STORAGE_KEYS.CALC_MODE) || 'auto',
  tableSearch: '',
  causesYear: 2568,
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
    area: document.getElementById('view-area'),
    hdc: document.getElementById('view-hdc'),
    tables: document.getElementById('view-tables'),
    custom: document.getElementById('view-custom'),
    admin: document.getElementById('view-admin'),
  },
  kpiGrid: document.getElementById('kpi-grid'),
  auditBanner: document.getElementById('cross-check-banner'),
  overviewSourcesGrid: document.getElementById('overview-sources-grid'),
  causesYearSelect: document.getElementById('causes-year-select'),
  tableTabList: document.getElementById('table-tablist'),
  tableContainer: document.getElementById('statistical-table-container'),
  tableSearchInput: document.getElementById('table-search-input'),
  langModeSelect: document.getElementById('lang-mode-select'),
  calcModeSelect: document.getElementById('calc-mode-select'),
  btnExportCsv: document.getElementById('btn-export-csv'),
  btnExportJson: document.getElementById('btn-export-json'),
  btnPrint: document.getElementById('btn-print-report'),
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
  if (viewName === 'overview') renderOverview();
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

function renderOverview() {
  const { db, popMap, calcMode, crossCheck } = state;
  const pop = getLatestPopulation(db.population);
  const dopaProv = (db.dopaPopulation || []).find((d) => d.geo_level === 'province');
  const t15 = computeT15(db.t1_5, popMap, calcMode);
  const latestVital = t15[t15.length - 1] || {};
  const prevVital = t15[t15.length - 2] || {};
  const t55 = computeT55(db.t5_5);
  const t56 = computeT56(db.t5_6, popMap, calcMode);
  const subdistrictsCount = (db.geoMaster || []).filter((g) => g.level === 'subdistrict').length;
  const pubCustomCount = (db.customReports || []).filter(
    (r) => r.published === true || String(r.published).toUpperCase() === 'TRUE'
  ).length;

  const birthDiff =
    latestVital.live_births && prevVital.live_births
      ? (((latestVital.live_births - prevVital.live_births) / prevVital.live_births) * 100).toFixed(1)
      : null;

  els.kpiGrid.innerHTML = `
    <article class="kpi-card">
      <div class="kpi-label"><span>ประชากรกลางปี / มท.</span><span class="kpi-tag">สป.สธ. / มท.</span></div>
      <div class="kpi-value">${fmtInt(pop.total)}</div>
      <div class="kpi-sub">ทะเบียนราษฎร์ มท. ${dopaProv ? fmtInt(dopaProv.total) : '—'} · 11 อำเภอ ${subdistrictsCount} ตำบล</div>
    </article>
    <article class="kpi-card">
      <div class="kpi-label"><span>เกิดมีชีพ / การตาย (${latestVital.year_be || 2568})</span><span class="kpi-tag">T-1.5</span></div>
      <div class="kpi-value" style="color:var(--accent-birth);">${fmtInt(latestVital.live_births)} <span style="font-size:1rem;color:var(--accent-death);">/ ${fmtInt(latestVital.deaths)}</span></div>
      <div class="kpi-sub">
        <span>เกิด ${fmtDec(latestVital.birth_rate)} · ตาย ${fmtDec(latestVital.death_rate)} / พัน</span>
        ${birthDiff !== null ? `<span class="${Number(birthDiff) >= 0 ? 'delta-up' : 'delta-down'}">${birthDiff}% YoY</span>` : ''}
      </div>
    </article>
    <article class="kpi-card">
      <div class="kpi-label"><span>สถานพยาบาล & เตียง</span><span class="kpi-tag">กบรส. #3</span></div>
      <div class="kpi-value">${fmtInt(t55.totals.total_facilities)}</div>
      <div class="kpi-sub">รพ.รัฐ 12 (1,572 เตียง) · รพ.สต. ${fmtInt(t55.totals.subdistrict_hph)} · คลินิก ${fmtInt(t55.totals.clinic)}</div>
    </article>
    <article class="kpi-card">
      <div class="kpi-label"><span>บุคลากรทางการแพทย์</span><span class="kpi-tag">T-5.6</span></div>
      <div class="kpi-value">${fmtInt(t56.totals.total_personnel)}</div>
      <div class="kpi-sub">แพทย์ ${fmtInt(t56.totals.doctors)} (1:${fmtInt(t56.totals.ratio_doctor)}) · พยาบาล ${fmtInt(t56.totals.nurses)}</div>
    </article>
    <article class="kpi-card">
      <div class="kpi-label"><span>ข้อมูลกลุ่มงานยุทธศาสตร์ & รายงานนำเข้าเอง</span><span class="kpi-tag">ยุทธศาสตร์ / #5</span></div>
      <div class="kpi-value">${(db.hdcKpis || []).length} <span style="font-size:1rem;color:var(--brand-mid);">/ ${pubCustomCount}</span></div>
      <div class="kpi-sub">ตัวชี้วัดยุทธศาสตร์สุขภาพ ${(db.hdcKpis || []).length} ตัว · รายงานนำเข้าเอง ${pubCustomCount} ชุด</div>
    </article>
  `;

  if (crossCheck.passed) {
    els.auditBanner.className = 'notice-bar ok';
    els.auditBanner.innerHTML = `
      <div class="notice-content">
        <strong>ศูนย์ข้อมูลฯ เชื่อมโยงครบ 6 แหล่งข้อมูล · ผ่านการตรวจสอบข้ามตาราง (T-1.5 ↔ T-7.2 ครบ ${crossCheck.checkedYears.length} ปี)</strong>
        <span>คลิกเจาะลึกพื้นที่ระดับ <strong>11 อำเภอ → 117 ตำบล → หน่วยบริการสุขภาพ</strong> หรือสร้างรายงานนำเข้าเองได้ทันที</span>
      </div>
      <div class="toolbar-actions">
        <button type="button" class="btn btn-sm" id="btn-jump-area">เจาะลึกอำเภอ/ตำบล →</button>
        <button type="button" class="btn btn-sm btn-primary" id="btn-jump-custom">รายงานนำเข้าเอง (#5)</button>
      </div>
    `;
  } else {
    els.auditBanner.className = 'notice-bar warn';
    els.auditBanner.innerHTML = `
      <div class="notice-content">
        <strong>พบรายการแจ้งเตือนความสอดคล้องข้ามตาราง (${crossCheck.issues.length} รายการ)</strong>
        <span>${crossCheck.issues.map((i) => i.message).join(' | ')}</span>
      </div>
      <button type="button" class="btn btn-sm btn-primary" id="btn-jump-admin">แก้ไขในระบบหลังบ้าน</button>
    `;
  }

  els.auditBanner.querySelector('#btn-jump-area')?.addEventListener('click', () => setView('area'));
  els.auditBanner.querySelector('#btn-jump-custom')?.addEventListener('click', () => setView('custom'));
  els.auditBanner.querySelector('#btn-jump-admin')?.addEventListener('click', () => setView('admin'));

  renderDataSourcesStrip(els.overviewSourcesGrid, db.dataSources || []);
  renderOverviewCharts(db, popMap, calcMode, state.causesYear);
}

function renderTableTabs() {
  const keys = Object.keys(TABLE_META);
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
      els.lastUpdatedLabel.textContent = `อัปเดตล่าสุด: ${res.data.config?.lastUpdated || String(res.syncedAt).slice(0, 10)}`;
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

  els.causesYearSelect.addEventListener('change', (e) => {
    state.causesYear = Number(e.target.value);
    if (state.db) renderOverviewCharts(state.db, state.popMap, state.calcMode, state.causesYear);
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
    if (state.view === 'overview') renderOverview();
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

  els.btnExportJson.addEventListener('click', () => {
    if (!state.db) return;
    exportAllJson(state.db);
    showToast('ดาวน์โหลดฐานข้อมูล JSON ทั้งหมดเรียบร้อย');
  });

  els.btnPrint.addEventListener('click', () => window.print());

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
