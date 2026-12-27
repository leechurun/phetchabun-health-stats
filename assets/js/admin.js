/**
 * Admin CMS & Google Sheets Connection Manager
 * Supports full CRUD across all 7 database sheets, live rate calculation preview,
 * T-1.5 <-> T-7.2 synchronization, Audit Log, and 1-click Apps Script setup wizard.
 */
import { DEFAULT_CONFIG, DISTRICTS_PHETCHABUN } from './config.js';
import {
  getApiUrl,
  setApiUrl,
  isLiveMode,
  getSession,
  loginAdmin,
  logoutAdmin,
  upsertRecord,
  deleteRecord,
  testAppsScriptConnection,
  changeAdminPassword,
  resetLocalDb,
} from './api.js';
import { fmtInt, fmtDec, num, round2 } from './calculations.js';

function esc(v) {
  return String(v ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

const ADMIN_SCHEMAS = {
  t1_5: {
    label: 'ตาราง 1.5 เกิด-ตาย ทารก-มารดา',
    columns: [
      { key: 'year_be', label: 'ปี พ.ศ.', type: 'number', required: true },
      { key: 'year_ce', label: 'ปี ค.ศ.', type: 'number', required: true },
      { key: 'live_births', label: 'เกิดมีชีพ (คน)', type: 'number', required: true },
      { key: 'deaths', label: 'ตาย (คน)', type: 'number', required: true },
      { key: 'infant_deaths', label: 'ทารกตาย (คน)', type: 'number', required: true },
      { key: 'maternal_deaths', label: 'มารดาตาย (คน)', type: 'number', required: true },
      { key: 'birth_rate_reported', label: 'อัตราเกิด (ต่อ 1,000)', type: 'number', step: '0.01' },
      { key: 'death_rate_reported', label: 'อัตราตาย (ต่อ 1,000)', type: 'number', step: '0.01' },
      { key: 'infant_mortality_rate_reported', label: 'อัตราทารกตาย (ต่อ 1,000 เกิดมีชีพ)', type: 'number', step: '0.01' },
      { key: 'maternal_mortality_rate_reported', label: 'อัตรามารดาตาย (ต่อ 100,000 เกิดมีชีพ)', type: 'number', step: '0.01' },
      { key: 'notes', label: 'หมายเหตุ', type: 'text', full: true },
    ],
    listCols: ['year_be', 'live_births', 'deaths', 'infant_deaths', 'maternal_deaths', 'birth_rate_reported', 'death_rate_reported'],
  },
  t7_2: {
    label: 'ตาราง 7.2 เกิด-ตาย แยกเพศ',
    columns: [
      { key: 'year_be', label: 'ปี พ.ศ.', type: 'number', required: true },
      { key: 'year_ce', label: 'ปี ค.ศ.', type: 'number', required: true },
      { key: 'births_male', label: 'เกิดมีชีพ ชาย (คน)', type: 'number', required: true },
      { key: 'births_female', label: 'เกิดมีชีพ หญิง (คน)', type: 'number', required: true },
      { key: 'births_total', label: 'เกิดมีชีพ รวม (คน)', type: 'number', required: true },
      { key: 'deaths_male', label: 'ตาย ชาย (คน)', type: 'number', required: true },
      { key: 'deaths_female', label: 'ตาย หญิง (คน)', type: 'number', required: true },
      { key: 'deaths_total', label: 'ตาย รวม (คน)', type: 'number', required: true },
      { key: 'birth_rate_total_reported', label: 'อัตราเกิดรวม', type: 'number', step: '0.01' },
      { key: 'birth_rate_male_reported', label: 'อัตราเกิดชาย', type: 'number', step: '0.01' },
      { key: 'birth_rate_female_reported', label: 'อัตราเกิดหญิง', type: 'number', step: '0.01' },
      { key: 'death_rate_total_reported', label: 'อัตราตายรวม', type: 'number', step: '0.01' },
      { key: 'death_rate_male_reported', label: 'อัตราตายชาย', type: 'number', step: '0.01' },
      { key: 'death_rate_female_reported', label: 'อัตราตายหญิง', type: 'number', step: '0.01' },
    ],
    listCols: ['year_be', 'births_total', 'births_male', 'births_female', 'deaths_total', 'deaths_male', 'deaths_female'],
  },
  t5_3: {
    label: 'ตาราง 5.3 สาเหตุการตายสำคัญ',
    columns: [
      { key: 'year_be', label: 'ปี พ.ศ.', type: 'number', required: true },
      { key: 'year_ce', label: 'ปี ค.ศ.', type: 'number', required: true },
      { key: 'order_no', label: 'ลำดับสาเหตุ', type: 'number', required: true },
      { key: 'cause_th', label: 'สาเหตุการตาย (ไทย)', type: 'text', required: true, full: true },
      { key: 'cause_en', label: 'Cause of Death (EN)', type: 'text', full: true },
      { key: 'deaths_male', label: 'ตาย ชาย (คน)', type: 'number', required: true },
      { key: 'deaths_female', label: 'ตาย หญิง (คน)', type: 'number', required: true },
      { key: 'deaths_total', label: 'ตาย รวม (คน)', type: 'number', required: true },
      { key: 'rate_total_reported', label: 'อัตราตายรวม (ต่อแสน)', type: 'number', step: '0.01' },
      { key: 'rate_male_reported', label: 'อัตราตายชาย (ต่อแสน)', type: 'number', step: '0.01' },
      { key: 'rate_female_reported', label: 'อัตราตายหญิง (ต่อแสน)', type: 'number', step: '0.01' },
    ],
    listCols: ['year_be', 'order_no', 'cause_th', 'deaths_total', 'deaths_male', 'deaths_female'],
  },
  t5_4: {
    label: 'ตาราง 5.4 เตียง บุคลากร และผู้ป่วย',
    columns: [
      { key: 'year_be', label: 'ปี พ.ศ.', type: 'number', required: true },
      { key: 'service_type_th', label: 'ประเภทบริการ (ไทย)', type: 'text', required: true },
      { key: 'service_type_en', label: 'Service Type (EN)', type: 'text' },
      { key: 'jurisdiction_th', label: 'สังกัด (ไทย)', type: 'text', required: true },
      { key: 'jurisdiction_en', label: 'Jurisdiction (EN)', type: 'text' },
      { key: 'is_subtotal', label: 'เป็นแถวสรุปย่อย (Subtotal)', type: 'checkbox' },
      { key: 'hospitals_with_bed', label: 'สถานพยาบาลที่มีเตียง', type: 'text' },
      { key: 'beds', label: 'จำนวนเตียง', type: 'text' },
      { key: 'doctors', label: 'แพทย์', type: 'number' },
      { key: 'dentists', label: 'ทันตแพทย์', type: 'number' },
      { key: 'pharmacists', label: 'เภสัชกร', type: 'number' },
      { key: 'nurses', label: 'พยาบาล', type: 'number' },
      { key: 'technical_nurses', label: 'พยาบาลเทคนิค', type: 'number' },
      { key: 'in_patients', label: 'ผู้ป่วยใน', type: 'number' },
      { key: 'out_patients', label: 'ผู้ป่วยนอก', type: 'number' },
      { key: 'patients_total', label: 'ผู้ป่วยรวม', type: 'number' },
      { key: 'notes', label: 'หมายเหตุ', type: 'text', full: true },
    ],
    listCols: ['year_be', 'service_type_th', 'jurisdiction_th', 'hospitals_with_bed', 'beds', 'patients_total'],
  },
  t5_5: {
    label: 'ตาราง 5.5 สถานพยาบาลรายอำเภอ',
    columns: [
      { key: 'year_be', label: 'ปีงบประมาณ (พ.ศ.)', type: 'number', required: true },
      { key: 'district_th', label: 'อำเภอ (ไทย)', type: 'district', required: true },
      { key: 'district_en', label: 'District (EN)', type: 'text' },
      { key: 'gov_hospital', label: 'โรงพยาบาลรัฐบาล', type: 'number', required: true },
      { key: 'private_hospital', label: 'โรงพยาบาลเอกชน', type: 'number', required: true },
      { key: 'subdistrict_hph', label: 'รพ.สต.', type: 'number', required: true },
      { key: 'public_health_center', label: 'ศูนย์บริการสาธารณสุข', type: 'number', required: true },
      { key: 'clinic', label: 'คลินิกทุกประเภท', type: 'number', required: true },
    ],
    listCols: ['year_be', 'district_th', 'gov_hospital', 'private_hospital', 'subdistrict_hph', 'public_health_center', 'clinic'],
  },
  t5_6: {
    label: 'ตาราง 5.6 บุคลากรทางการแพทย์รายอำเภอ',
    columns: [
      { key: 'year_be', label: 'ปี พ.ศ.', type: 'number', required: true },
      { key: 'district_th', label: 'อำเภอ (ไทย)', type: 'district', required: true },
      { key: 'district_en', label: 'District (EN)', type: 'text' },
      { key: 'doctors', label: 'แพทย์ (คน)', type: 'number', required: true },
      { key: 'dentists', label: 'ทันตแพทย์ (คน)', type: 'number', required: true },
      { key: 'pharmacists', label: 'เภสัชกร (คน)', type: 'number', required: true },
      { key: 'nurses', label: 'พยาบาล (คน)', type: 'number', required: true },
      { key: 'technical_nurses', label: 'พยาบาลเทคนิค (คน)', type: 'number', required: true },
    ],
    listCols: ['year_be', 'district_th', 'doctors', 'dentists', 'pharmacists', 'nurses', 'technical_nurses'],
  },
  population: {
    label: 'ฐานประชากรกลางปี (อ้างอิงคำนวณอัตรา)',
    columns: [
      { key: 'year_be', label: 'ปี พ.ศ.', type: 'number', required: true },
      { key: 'year_ce', label: 'ปี ค.ศ.', type: 'number', required: true },
      { key: 'male', label: 'ประชากรชาย (คน)', type: 'number', required: true },
      { key: 'female', label: 'ประชากรหญิง (คน)', type: 'number', required: true },
      { key: 'total', label: 'ประชากรรวม (คน)', type: 'number', required: true },
      { key: 'source', label: 'แหล่งอ้างอิง', type: 'text', full: true },
    ],
    listCols: ['year_be', 'year_ce', 'male', 'female', 'total', 'source'],
  },
};

export function createAdminController({ container, dialog, getState, reloadData, showToast }) {
  let activeSubView = 'data'; // 'data' | 'audit' | 'setup'
  let activeTable = 't1_5';
  let searchQuery = '';
  let cachedGasCode = '';

  function render() {
    if (!container) return;
    const session = getSession();
    if (!session) {
      renderLoginView();
      return;
    }
    renderWorkspace(session);
  }

  function renderLoginView() {
    const live = isLiveMode();
    container.innerHTML = `
      <div class="auth-card">
        <h2>เข้าสู่ระบบหลังบ้าน (Admin)</h2>
        <p class="panel-desc" style="margin-bottom:1.15rem;">
          จัดการข้อมูลสถิติทั้ง 6 ตาราง, ฐานประชากรกลางปี และเชื่อมต่อ Google Sheets API
        </p>
        <form id="admin-login-form" class="form-grid">
          <div class="field full">
            <label for="login-username">ชื่อผู้ใช้ (Username)</label>
            <input id="login-username" name="username" class="field-input" type="text" autocomplete="username" value="admin" required>
          </div>
          <div class="field full">
            <label for="login-password">รหัสผ่าน (Password)</label>
            <input id="login-password" name="password" class="field-input" type="password" autocomplete="current-password" placeholder="กรอกรหัสผ่านผู้ดูแลระบบ" required>
          </div>
          <div class="full" style="display:flex;justify-content:flex-end;gap:0.5rem;margin-top:0.25rem;">
            <button type="submit" class="btn btn-primary" style="width:100%;">เข้าสู่ระบบหลังบ้าน</button>
          </div>
        </form>
        <div class="auth-hint">
          <strong>โหมดปัจจุบัน:</strong> ${live ? 'เชื่อมต่อ Google Sheets API จริงแล้ว' : 'โหมดสาธิตในเบราว์เซอร์ (ยังไม่เชื่อม Apps Script URL)'}<br>
          <strong>บัญชีเริ่มต้น:</strong> <code>admin</code> / <code>phetchabun2569</code> (สามารถเปลี่ยนรหัสผ่านได้หลังเข้าสู่ระบบ)
        </div>
      </div>
    `;

    const form = container.querySelector('#admin-login-form');
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(form);
      const btn = form.querySelector('button[type="submit"]');
      btn.disabled = true;
      btn.textContent = 'กำลังตรวจสอบ...';
      try {
        await loginAdmin(String(fd.get('username')), String(fd.get('password')));
        showToast('เข้าสู่ระบบหลังบ้านเรียบร้อยแล้ว');
        render();
      } catch (err) {
        showToast(err.message, true);
        btn.disabled = false;
        btn.textContent = 'เข้าสู่ระบบหลังบ้าน';
      }
    });
  }

  function renderWorkspace(session) {
    const live = isLiveMode();
    container.innerHTML = `
      <div class="admin-header-bar">
        <div>
          <h2 style="font-size:1.12rem;">ระบบจัดการฐานข้อมูลหลังบ้าน (Admin Console)</h2>
          <p class="panel-desc">
            ผู้ใช้งาน: <strong>${esc(session.user?.display_name || session.user?.username)}</strong>
            · โหมดบันทึกข้อมูล: <strong>${live ? 'Google Sheets ออนไลน์ (Live API)' : 'บันทึกจำลองในเบราว์เซอร์ (Local Preview)'}</strong>
          </p>
        </div>
        <div class="toolbar-actions">
          <a href="${DEFAULT_CONFIG.SPREADSHEET_URL}" target="_blank" rel="noopener noreferrer" class="btn btn-sm">เปิด Google Sheets ↗</a>
          <button type="button" id="btn-admin-logout" class="btn btn-sm btn-danger">ออกจากระบบ</button>
        </div>
      </div>

      <div class="admin-subnav" role="group" aria-label="เมนูระบบหลังบ้าน">
        <button type="button" class="pill-btn ${activeSubView === 'data' ? 'active' : ''}" data-subview="data">จัดการข้อมูลสถิติ (CRUD)</button>
        <button type="button" class="pill-btn ${activeSubView === 'audit' ? 'active' : ''}" data-subview="audit">ประวัติการแก้ไข (Audit Log)</button>
        <button type="button" class="pill-btn ${activeSubView === 'setup' ? 'active' : ''}" data-subview="setup">เชื่อมต่อ Google Sheets & ตั้งค่า</button>
      </div>

      <div id="admin-subview-content"></div>
    `;

    container.querySelector('#btn-admin-logout').addEventListener('click', async () => {
      await logoutAdmin();
      showToast('ออกจากระบบเรียบร้อยแล้ว');
      render();
    });

    container.querySelectorAll('[data-subview]').forEach((btn) => {
      btn.addEventListener('click', () => {
        activeSubView = btn.dataset.subview;
        render();
      });
    });

    const body = container.querySelector('#admin-subview-content');
    if (activeSubView === 'data') renderDataCrud(body);
    else if (activeSubView === 'audit') renderAuditLog(body);
    else renderSetupView(body);
  }

  function renderDataCrud(target) {
    const { db, crossCheck } = getState();
    const schema = ADMIN_SCHEMAS[activeTable];
    const rows = (db[activeTable] || []).filter((r) => {
      if (!searchQuery.trim()) return true;
      const q = searchQuery.trim().toLowerCase();
      return Object.values(r).some((v) => String(v ?? '').toLowerCase().includes(q));
    });

    const syncBanner =
      !crossCheck.passed
        ? `
          <div class="notice-bar danger">
            <div class="notice-content">
              <strong>พบข้อมูลตาราง 1.5 และ 7.2 ไม่ตรงกัน</strong>
              <span>${esc(crossCheck.issues[0]?.message || '')}</span>
            </div>
            <button type="button" id="btn-sync-cross" class="btn btn-sm btn-primary">ซิงค์ยอดรวม T-1.5 → T-7.2</button>
          </div>
        `
        : '';

    target.innerHTML = `
      ${syncBanner}
      <div class="panel">
        <div class="panel-head">
          <div>
            <h3 class="panel-title">${esc(schema.label)}</h3>
            <p class="panel-desc">จำนวนข้อมูลทั้งหมด ${rows.length} รายการ (เพิ่ม แก้ไข หรือลบได้ทันที)</p>
          </div>
          <div class="toolbar-actions">
            <select id="admin-table-select" class="field-select" aria-label="เลือกตารางข้อมูล">
              ${Object.entries(ADMIN_SCHEMAS)
                .map(([k, s]) => `<option value="${k}" ${k === activeTable ? 'selected' : ''}>${esc(s.label)}</option>`)
                .join('')}
            </select>
            <input id="admin-search" type="search" class="field-input" placeholder="ค้นหาในตาราง..." value="${esc(searchQuery)}" aria-label="ค้นหาข้อมูล">
            <button type="button" id="btn-add-row" class="btn btn-primary">+ เพิ่มรายการใหม่</button>
          </div>
        </div>
        <div tabindex="0" role="region" aria-label="รายการข้อมูลหลังบ้าน" class="table-wrapper">
          <table class="stats-table">
            <thead>
              <tr>
                ${schema.listCols
                  .map((colKey) => {
                    const colDef = schema.columns.find((c) => c.key === colKey);
                    return `<th>${esc(colDef?.label || colKey)}</th>`;
                  })
                  .join('')}
                <th style="width:150px;">จัดการ</th>
              </tr>
            </thead>
            <tbody>
              ${
                rows.length === 0
                  ? `<tr><td colspan="${schema.listCols.length + 1}" style="text-align:center;padding:2rem;color:var(--ink-muted);">ไม่พบข้อมูลที่ตรงกับเงื่อนไข</td></tr>`
                  : rows
                      .map(
                        (r) => `
                          <tr>
                            ${schema.listCols
                              .map((colKey, idx) => {
                                const val = r[colKey];
                                const isNum = typeof val === 'number' || (val !== '' && !Number.isNaN(Number(val)) && colKey !== 'year_be' && colKey !== 'year_ce' && colKey !== 'order_no');
                                const cellText = colKey === 'year_be' || colKey === 'year_ce' || colKey === 'order_no'
                                  ? esc(val)
                                  : isNum
                                  ? Number.isInteger(Number(val)) ? fmtInt(val) : fmtDec(val)
                                  : esc(val);
                                if (idx === 0) return `<th scope="row">${cellText}</th>`;
                                return `<td class="${isNum ? 'num' : ''}">${cellText}</td>`;
                              })
                              .join('')}
                            <td style="text-align:center;white-space:nowrap;">
                              <button type="button" class="btn btn-sm" data-edit-id="${esc(r.id)}">แก้ไข</button>
                              <button type="button" class="btn btn-sm btn-danger" data-del-id="${esc(r.id)}">ลบ</button>
                            </td>
                          </tr>
                        `
                      )
                      .join('')
              }
            </tbody>
          </table>
        </div>
      </div>
    `;

    target.querySelector('#admin-table-select').addEventListener('change', (e) => {
      activeTable = e.target.value;
      searchQuery = '';
      render();
    });

    target.querySelector('#admin-search').addEventListener('input', (e) => {
      searchQuery = e.target.value;
      renderDataCrud(target);
      const input = target.querySelector('#admin-search');
      if (input) {
        input.focus();
        input.setSelectionRange(searchQuery.length, searchQuery.length);
      }
    });

    target.querySelector('#btn-add-row').addEventListener('click', () => {
      openRecordModal(activeTable, null);
    });

    target.querySelectorAll('[data-edit-id]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const rec = (db[activeTable] || []).find((x) => String(x.id) === btn.dataset.editId);
        if (rec) openRecordModal(activeTable, rec);
      });
    });

    target.querySelectorAll('[data-del-id]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = btn.dataset.delId;
        if (!window.confirm(`ยืนยันการลบข้อมูลรหัส "${id}" ?`)) return;
        try {
          await deleteRecord(activeTable, id);
          showToast('ลบข้อมูลเรียบร้อยแล้ว');
          await reloadData();
          render();
        } catch (err) {
          showToast(err.message, true);
        }
      });
    });

    const syncBtn = target.querySelector('#btn-sync-cross');
    if (syncBtn) {
      syncBtn.addEventListener('click', async () => {
        try {
          const { db: latestDb } = getState();
          const map72 = new Map((latestDb.t7_2 || []).map((r) => [num(r.year_be), r]));
          for (const r15 of latestDb.t1_5 || []) {
            const y = num(r15.year_be);
            const r72 = map72.get(y);
            if (r72 && (num(r72.births_total) !== num(r15.live_births) || num(r72.deaths_total) !== num(r15.deaths))) {
              await upsertRecord(
                't7_2',
                {
                  ...r72,
                  births_total: num(r15.live_births),
                  deaths_total: num(r15.deaths),
                },
                `ซิงค์ยอดรวมปี ${y} จากตาราง 1.5 ไปยังตาราง 7.2`
              );
            }
          }
          showToast('ซิงค์ความสอดคล้อง T-1.5 ↔ T-7.2 เรียบร้อยแล้ว');
          await reloadData();
          render();
        } catch (err) {
          showToast(err.message, true);
        }
      });
    }
  }

  function openRecordModal(tableKey, existing) {
    const schema = ADMIN_SCHEMAS[tableKey];
    const isEdit = Boolean(existing);
    const { popMap } = getState();

    const fieldHtml = schema.columns
      .map((col) => {
        const val = existing ? existing[col.key] ?? '' : col.key === 'year_be' ? 2569 : col.key === 'year_ce' ? 2026 : '';
        const wrapClass = col.full ? 'field full' : 'field';

        if (col.type === 'checkbox') {
          const checked = val === true || String(val).toUpperCase() === 'TRUE' ? 'checked' : '';
          return `
            <div class="${wrapClass}" style="justify-content:center;">
              <label style="display:flex;align-items:center;gap:0.5rem;cursor:pointer;">
                <input type="checkbox" name="${col.key}" ${checked}>
                ${esc(col.label)}
              </label>
            </div>
          `;
        }

        if (col.type === 'district') {
          return `
            <div class="${wrapClass}">
              <label for="f-${col.key}">${esc(col.label)}</label>
              <select id="f-${col.key}" name="${col.key}" class="field-select" ${col.required ? 'required' : ''}>
                <option value="">-- เลือกอำเภอ --</option>
                ${DISTRICTS_PHETCHABUN.map(
                  (d) => `<option value="${esc(d.th)}" data-en="${esc(d.en)}" ${d.th === val ? 'selected' : ''}>${esc(d.th)}</option>`
                ).join('')}
              </select>
            </div>
          `;
        }

        return `
          <div class="${wrapClass}">
            <label for="f-${col.key}">${esc(col.label)}</label>
            <input
              id="f-${col.key}"
              name="${col.key}"
              class="field-input"
              type="${col.type === 'number' ? 'number' : 'text'}"
              ${col.step ? `step="${col.step}"` : 'step="any"'}
              ${col.required ? 'required' : ''}
              value="${esc(val)}"
            >
          </div>
        `;
      })
      .join('');

    dialog.innerHTML = `
      <div class="dialog-head">
        <h1 id="modal-title">${isEdit ? 'แก้ไขข้อมูล' : 'เพิ่มข้อมูลใหม่'} — ${esc(schema.label)}</h1>
        <button type="button" class="btn btn-sm" id="modal-close-x" aria-label="ปิดหน้าต่าง">✕</button>
      </div>
      <form id="record-modal-form" class="dialog-body">
        <div class="form-grid">
          ${fieldHtml}
          <div id="live-calc-preview" class="calc-preview-box full" hidden></div>
        </div>
      </form>
      <div class="dialog-foot">
        <button type="button" class="btn" id="modal-cancel-btn">ยกเลิก</button>
        <button type="submit" form="record-modal-form" class="btn btn-primary" id="modal-save-btn">
          ${isEdit ? 'บันทึกการแก้ไข' : 'เพิ่มข้อมูล'}
        </button>
      </div>
    `;

    const form = dialog.querySelector('#record-modal-form');
    const previewBox = dialog.querySelector('#live-calc-preview');

    // Auto-fill English district name when Thai district changes
    const districtSelect = form.querySelector('[name="district_th"]');
    const districtEnInput = form.querySelector('[name="district_en"]');
    if (districtSelect && districtEnInput) {
      districtSelect.addEventListener('change', () => {
        const opt = districtSelect.selectedOptions[0];
        if (opt?.dataset.en) districtEnInput.value = opt.dataset.en;
      });
    }

    // Auto-sync year_ce when year_be changes
    const yearBeInput = form.querySelector('[name="year_be"]');
    const yearCeInput = form.querySelector('[name="year_ce"]');
    if (yearBeInput && yearCeInput) {
      yearBeInput.addEventListener('input', () => {
        const y = num(yearBeInput.value);
        if (y && y > 2400) yearCeInput.value = y - 543;
      });
    }

    // Live calculation helper for T-1.5 / T-7.2 / Population
    const updatePreview = () => {
      if (tableKey === 'population') {
        const m = num(form.querySelector('[name="male"]')?.value) || 0;
        const f = num(form.querySelector('[name="female"]')?.value) || 0;
        const totalEl = form.querySelector('[name="total"]');
        if (totalEl && (m > 0 || f > 0)) totalEl.value = m + f;
      }
      if (tableKey === 't1_5') {
        const y = num(form.querySelector('[name="year_be"]')?.value);
        const births = num(form.querySelector('[name="live_births"]')?.value);
        const deaths = num(form.querySelector('[name="deaths"]')?.value);
        const infant = num(form.querySelector('[name="infant_deaths"]')?.value);
        const maternal = num(form.querySelector('[name="maternal_deaths"]')?.value);
        const pop = popMap.get(y)?.total || 955473;
        if (births && deaths !== null) {
          const br = round2((births * 1000) / pop);
          const dr = round2((deaths * 1000) / pop);
          const imr = infant !== null ? round2((infant * 1000) / births) : null;
          const mmr = maternal !== null ? round2((maternal * 100000) / births) : null;
          previewBox.hidden = false;
          previewBox.innerHTML = `
            <strong>คำนวณอัตราอัตโนมัติ (ฐานประชากร ${fmtInt(pop)} คน):</strong>
            อัตราเกิด ${fmtDec(br)} · อัตราตาย ${fmtDec(dr)} · ทารกตาย ${fmtDec(imr)} (ต่อ 1,000) · มารดาตาย ${fmtDec(mmr)} (ต่อแสน)
          `;
        }
      }
      if (tableKey === 't5_3') {
        const m = num(form.querySelector('[name="deaths_male"]')?.value);
        const f = num(form.querySelector('[name="deaths_female"]')?.value);
        const totEl = form.querySelector('[name="deaths_total"]');
        if (totEl && m !== null && f !== null) totEl.value = m + f;
      }
      if (tableKey === 't7_2') {
        const bm = num(form.querySelector('[name="births_male"]')?.value);
        const bf = num(form.querySelector('[name="births_female"]')?.value);
        const dm = num(form.querySelector('[name="deaths_male"]')?.value);
        const df = num(form.querySelector('[name="deaths_female"]')?.value);
        if (bm !== null && bf !== null) form.querySelector('[name="births_total"]').value = bm + bf;
        if (dm !== null && df !== null) form.querySelector('[name="deaths_total"]').value = dm + df;
      }
    };

    form.addEventListener('input', updatePreview);
    updatePreview();

    dialog.querySelector('#modal-close-x').addEventListener('click', () => dialog.close('cancel'));
    dialog.querySelector('#modal-cancel-btn').addEventListener('click', () => dialog.close('cancel'));

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const saveBtn = dialog.querySelector('#modal-save-btn');
      saveBtn.disabled = true;
      saveBtn.textContent = 'กำลังบันทึก...';

      try {
        const payload = existing ? { ...existing } : { id: `${tableKey}-${Date.now()}` };
        for (const col of schema.columns) {
          const input = form.querySelector(`[name="${col.key}"]`);
          if (!input) continue;
          if (col.type === 'checkbox') {
            payload[col.key] = input.checked;
          } else if (col.type === 'number') {
            payload[col.key] = input.value === '' ? '' : Number(input.value);
          } else {
            payload[col.key] = input.value.trim();
          }
        }

        // Auto-populate rates on T-1.5 if left empty
        if (tableKey === 't1_5' && payload.live_births) {
          const pop = popMap.get(num(payload.year_be))?.total || 955473;
          if (payload.birth_rate_reported === '') payload.birth_rate_reported = round2((payload.live_births * 1000) / pop);
          if (payload.death_rate_reported === '') payload.death_rate_reported = round2((payload.deaths * 1000) / pop);
          if (payload.infant_mortality_rate_reported === '') payload.infant_mortality_rate_reported = round2((payload.infant_deaths * 1000) / payload.live_births);
          if (payload.maternal_mortality_rate_reported === '') payload.maternal_mortality_rate_reported = round2((payload.maternal_deaths * 100000) / payload.live_births);
        }

        await upsertRecord(
          tableKey,
          payload,
          `${isEdit ? 'แก้ไข' : 'เพิ่ม'}ข้อมูลใน ${schema.label} (${payload.id})`
        );
        dialog.close('saved');
        showToast(isEdit ? 'บันทึกการแก้ไขเรียบร้อยแล้ว' : 'เพิ่มข้อมูลใหม่เรียบร้อยแล้ว');
        await reloadData();
        render();
      } catch (err) {
        showToast(err.message, true);
        saveBtn.disabled = false;
        saveBtn.textContent = isEdit ? 'บันทึกการแก้ไข' : 'เพิ่มข้อมูล';
      }
    });

    dialog.showModal();
  }

  function renderAuditLog(target) {
    const { db } = getState();
    const logs = db.auditLog || [];
    target.innerHTML = `
      <div class="panel">
        <div class="panel-head">
          <div>
            <h3 class="panel-title">ประวัติการแก้ไขข้อมูล (Audit Log)</h3>
            <p class="panel-desc">บันทึกทุกการเพิ่ม แก้ไข ลบ และเข้าสู่ระบบ (${logs.length} รายการล่าสุด)</p>
          </div>
        </div>
        <div tabindex="0" role="region" aria-label="ประวัติการแก้ไขข้อมูล" class="table-wrapper">
          <table class="stats-table">
            <thead>
              <tr>
                <th>วัน-เวลา</th>
                <th>ผู้ใช้งาน</th>
                <th>การกระทำ</th>
                <th>ตาราง</th>
                <th>รหัสข้อมูล</th>
                <th>รายละเอียด</th>
              </tr>
            </thead>
            <tbody>
              ${
                logs.length === 0
                  ? '<tr><td colspan="6" style="text-align:center;padding:2rem;">ยังไม่มีประวัติการแก้ไข</td></tr>'
                  : logs
                      .map(
                        (l) => `
                          <tr>
                            <th scope="row" style="font-family:var(--font-mono);font-size:0.8rem;">${esc(String(l.timestamp || '').replace('T', ' ').slice(0, 19))}</th>
                            <td>${esc(l.username)}</td>
                            <td><strong>${esc(l.action)}</strong></td>
                            <td style="font-family:var(--font-mono);font-size:0.82rem;">${esc(l.table_name)}</td>
                            <td style="font-family:var(--font-mono);font-size:0.82rem;">${esc(l.record_id)}</td>
                            <td>${esc(l.summary)}</td>
                          </tr>
                        `
                      )
                      .join('')
              }
            </tbody>
          </table>
        </div>
      </div>
    `;
  }

  async function renderSetupView(target) {
    const currentUrl = getApiUrl();
    target.innerHTML = `
      <div class="charts-grid">
        <div class="panel col-7">
          <div class="panel-head">
            <div>
              <h3 class="panel-title">เชื่อมต่อ Google Sheets ผ่าน Apps Script Web App</h3>
              <p class="panel-desc">ผูกหน้าเว็บ GitHub Pages ให้ดึงและบันทึกข้อมูลลง Google Sheets แบบเรียลไทม์ 2 ทาง</p>
            </div>
          </div>
          <div class="panel-body" style="display:flex;flex-direction:column;gap:1rem;">
            <div class="field">
              <label for="gas-url-input">Google Apps Script Web App URL</label>
              <input id="gas-url-input" type="url" class="field-input" value="${esc(currentUrl)}" placeholder="https://script.google.com/macros/s/AKfycb.../exec">
              <small>หากต้องการให้ทุกเครื่องเชื่อมต่ออัตโนมัติโดยไม่ต้องตั้งค่าในเบราว์เซอร์ ให้นำ URL นี้ไปวางในไฟล์ <code>assets/js/config.js</code> บน GitHub ด้วยครับ</small>
            </div>
            <div class="toolbar-actions">
              <button type="button" id="btn-test-gas" class="btn">ทดสอบการเชื่อมต่อ (Ping)</button>
              <button type="button" id="btn-save-gas" class="btn btn-primary">บันทึกและซิงค์ข้อมูล</button>
              ${currentUrl ? '<button type="button" id="btn-clear-gas" class="btn btn-danger">กลับสู่โหมดสาธิต (Local)</button>' : ''}
            </div>
            <div id="gas-test-result" style="font-size:0.85rem;"></div>

            <hr style="border:0;border-top:1px solid var(--border-hairline);margin:0.25rem 0;">

            <div>
              <h4 style="font-size:0.95rem;margin-bottom:0.4rem;">ขั้นตอนเปิดใช้งาน API ใน Google Sheets (ใช้เวลา ~1 นาที)</h4>
              <ol class="steps-list">
                <li>เปิดฐานข้อมูล <a href="${DEFAULT_CONFIG.SPREADSHEET_URL}" target="_blank" rel="noopener noreferrer">ฐานข้อมูลสถิติสาธารณสุข จ.เพชรบูรณ์ 2569 (Google Sheets) ↗</a></li>
                <li>เลือกเมนู <strong>ส่วนขยาย (Extensions) → Apps Script</strong></li>
                <li>กดปุ่ม "คัดลอกโค้ด Code.gs" ด้านล่าง แล้วนำไปวางทับโค้ดเดิมใน <code>Code.gs</code> จากนั้นกดบันทึก</li>
                <li>กดปุ่ม <strong>ทำให้ใช้งานได้ (Deploy) → การทำให้ใช้งานได้รายการใหม่ (New deployment)</strong> → เลือกประเภท <strong>เว็บแอป (Web app)</strong></li>
                <li>ตั้งค่า Execute as: <strong>ฉัน (Me)</strong> และ Who has access: <strong>ทุกคน (Anyone)</strong> แล้วกด Deploy</li>
                <li>คัดลอก <strong>Web app URL</strong> ที่ได้มาวางในช่องด้านบนแล้วกด "บันทึกและซิงค์ข้อมูล"</li>
              </ol>
              <div style="margin-top:0.85rem;display:flex;gap:0.5rem;flex-wrap:wrap;">
                <button type="button" id="btn-copy-gas-code" class="btn btn-primary btn-sm">คัดลอกโค้ด Code.gs</button>
                <a href="./apps-script/Code.gs" target="_blank" class="btn btn-sm">เปิดดูไฟล์ Code.gs</a>
              </div>
            </div>
          </div>
        </div>

        <div class="panel col-5">
          <div class="panel-head">
            <div>
              <h3 class="panel-title">ความปลอดภัยและการจัดการข้อมูลจำลอง</h3>
              <p class="panel-desc">เปลี่ยนรหัสผ่านผู้ดูแลระบบ หรือรีเซ็ตข้อมูลโหมดสาธิต</p>
            </div>
          </div>
          <div class="panel-body" style="display:flex;flex-direction:column;gap:1.25rem;">
            <form id="change-pw-form" class="form-grid">
              <div class="field full">
                <label for="cur-pw">รหัสผ่านเดิม</label>
                <input id="cur-pw" name="currentPassword" type="password" class="field-input" required>
              </div>
              <div class="field full">
                <label for="new-pw">รหัสผ่านใหม่ (อย่างน้อย 6 ตัวอักษร)</label>
                <input id="new-pw" name="newPassword" type="password" class="field-input" minlength="6" required>
              </div>
              <div class="full">
                <button type="submit" class="btn btn-primary btn-sm">เปลี่ยนรหัสผ่าน</button>
              </div>
            </form>

            <hr style="border:0;border-top:1px solid var(--border-hairline);margin:0;">

            <div>
              <h4 style="font-size:0.9rem;margin-bottom:0.35rem;">ข้อมูลอ้างอิงระบบ</h4>
              <p style="font-size:0.82rem;color:var(--ink-secondary);margin-bottom:0.75rem;">
                Spreadsheet ID: <code>${DEFAULT_CONFIG.SPREADSHEET_ID}</code><br>
                โฟลเดอร์ Drive: <a href="${DEFAULT_CONFIG.DRIVE_FOLDER_URL}" target="_blank" rel="noopener noreferrer">service core ↗</a>
              </p>
              <button type="button" id="btn-reset-local" class="btn btn-sm">รีเซ็ตข้อมูลโหมดสาธิตกลับเป็นค่าจาก Excel ต้นฉบับ</button>
            </div>
          </div>
        </div>
      </div>
    `;

    const urlInput = target.querySelector('#gas-url-input');
    const resultBox = target.querySelector('#gas-test-result');

    target.querySelector('#btn-test-gas').addEventListener('click', async () => {
      resultBox.textContent = 'กำลังทดสอบเชื่อมต่อ...';
      try {
        const res = await testAppsScriptConnection(urlInput.value);
        resultBox.innerHTML = `<span style="color:var(--accent-ok);font-weight:600;">✓ เชื่อมต่อสำเร็จ: ${esc(res.spreadsheetName)} (${esc(res.timestamp)})</span>`;
      } catch (err) {
        resultBox.innerHTML = `<span style="color:var(--accent-danger);font-weight:600;">✕ ${esc(err.message)}</span>`;
      }
    });

    target.querySelector('#btn-save-gas').addEventListener('click', async () => {
      const val = urlInput.value.trim();
      setApiUrl(val);
      showToast(val ? 'บันทึก URL แล้ว กำลังดึงข้อมูลจาก Google Sheets...' : 'ล้าง URL แล้ว กลับสู่โหมด Local');
      await reloadData();
      render();
    });

    const clearBtn = target.querySelector('#btn-clear-gas');
    if (clearBtn) {
      clearBtn.addEventListener('click', async () => {
        setApiUrl('');
        showToast('เปลี่ยนเป็นโหมดสาธิตในเบราว์เซอร์แล้ว');
        await reloadData();
        render();
      });
    }

    target.querySelector('#btn-copy-gas-code').addEventListener('click', async () => {
      try {
        if (!cachedGasCode) {
          const res = await fetch('./apps-script/Code.gs');
          cachedGasCode = await res.text();
        }
        await navigator.clipboard.writeText(cachedGasCode);
        showToast('คัดลอกโค้ด apps-script/Code.gs ลงคลิปบอร์ดแล้ว');
      } catch {
        showToast('ไม่สามารถคัดลอกอัตโนมัติได้ กรุณากด "เปิดดูไฟล์ Code.gs"', true);
      }
    });

    target.querySelector('#change-pw-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      try {
        await changeAdminPassword(String(fd.get('currentPassword')), String(fd.get('newPassword')));
        e.target.reset();
        showToast('เปลี่ยนรหัสผ่านเรียบร้อยแล้ว');
      } catch (err) {
        showToast(err.message, true);
      }
    });

    target.querySelector('#btn-reset-local').addEventListener('click', async () => {
      if (!window.confirm('ยืนยันรีเซ็ตข้อมูลในโหมดสาธิตกลับเป็นค่าตั้งต้นจากไฟล์ Excel 2569?')) return;
      await resetLocalDb();
      await reloadData();
      showToast('รีเซ็ตข้อมูลโหมดสาธิตเรียบร้อยแล้ว');
      render();
    });
  }

  return { render };
}
