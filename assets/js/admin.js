/**
 * Admin Console & 6-Source Provincial Health Information Hub
 * - Subview 1: 6-Source Connector Hub (MoPH Open Data live sync, Bulk CSV import, Sync Log)
 * - Subview 2: Custom Reports Builder (Source #5: Create / Edit / Delete reports + CSV upload + row editor)
 * - Subview 3: Standard Tables CRUD (All 10 tables: T-1.5..T-7.2, Population, Facilities, HDC KPIs, DOPA)
 * - Subview 4: Audit Log
 * - Subview 5: Google Sheets & Apps Script Setup + Security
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
  bulkImportRecords,
  triggerMophOpenDataSync,
  testAppsScriptConnection,
  changeAdminPassword,
  resetLocalDb,
} from './api.js';
import { fmtInt, fmtDec, num, round2 } from './calculations.js';
import { renderDataSourcesStrip } from './hdc-dopa.js';
import { parseCsvText, safeJsonParse } from './custom-reports.js';

function esc(v) {
  return String(v ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

const ADMIN_SCHEMAS = {
  healthFacilities: {
    label: '[กบรส. #3] ทะเบียนหน่วยบริการและเตียงผู้ป่วย',
    columns: [
      { key: 'hcode', label: 'รหัส 5 หลัก (HCODE)', type: 'text', required: true },
      { key: 'name_th', label: 'ชื่อหน่วยบริการสุขภาพ', type: 'text', required: true },
      { key: 'facility_type', label: 'ประเภท (รพ.ทั่วไป/รพ.ชุมชน/รพ.สต./เอกชน)', type: 'text', required: true },
      { key: 'service_level', label: 'ระดับบริการ (S/M1/M2/F1-F3/ปฐมภูมิ)', type: 'text' },
      { key: 'jurisdiction', label: 'สังกัด (สธ./กลาโหม/อบจ./เทศบาล/เอกชน)', type: 'text', required: true },
      { key: 'district_th', label: 'อำเภอ', type: 'district', required: true },
      { key: 'district_code', label: 'รหัสอำเภอ (6701–6711)', type: 'text', required: true },
      { key: 'subdistrict_th', label: 'ตำบล', type: 'text', required: true },
      { key: 'beds_framework', label: 'เตียงตามกรอบ (กบรส.)', type: 'number' },
      { key: 'beds_actual', label: 'เตียงเปิดจริง', type: 'number' },
      { key: 'status', label: 'สถานะ (เปิดบริการ/ปิดชั่วคราว)', type: 'text' },
      { key: 'updated_year', label: 'ปี พ.ศ.', type: 'number' },
      { key: 'notes', label: 'หมายเหตุ', type: 'text', full: true },
    ],
    listCols: ['hcode', 'name_th', 'facility_type', 'service_level', 'district_th', 'subdistrict_th', 'beds_framework', 'beds_actual'],
  },
  hdcKpis: {
    label: '[HDC #4 / OpenData #1] ตัวชี้วัดสุขภาพสำคัญ',
    columns: [
      { key: 'kpi_code', label: 'รหัสตัวชี้วัด (KPI Code)', type: 'text', required: true },
      { key: 'fiscal_year', label: 'ปีงบประมาณ (พ.ศ.)', type: 'number', required: true },
      { key: 'group_name', label: 'หมวดยุทธศาสตร์', type: 'text', required: true },
      { key: 'hdc_table_name', label: 'ชื่อตาราง MoPH Open Data (เช่น s_anc12)', type: 'text' },
      { key: 'kpi_name_th', label: 'ชื่อตัวชี้วัด', type: 'text', required: true, full: true },
      { key: 'geo_level', label: 'ระดับพื้นที่ (province/district/facility)', type: 'text' },
      { key: 'district_th', label: 'จังหวัด / อำเภอ', type: 'text' },
      { key: 'hcode', label: 'รหัสหน่วยบริการ (HCODE ถ้ามี)', type: 'text' },
      { key: 'target_pct', label: 'เกณฑ์เป้าหมาย (%)', type: 'number', step: '0.01' },
      { key: 'target_pop', label: 'กลุ่มเป้าหมาย (คน)', type: 'number' },
      { key: 'result_pop', label: 'ผลงาน (คน)', type: 'number' },
      { key: 'result_pct', label: 'ร้อยละผลงาน (%)', type: 'number', step: '0.01' },
      { key: 'status', label: 'สถานะ (ผ่านเกณฑ์/ต่ำกว่าเกณฑ์/รอซิงค์ API)', type: 'text' },
    ],
    listCols: ['kpi_code', 'fiscal_year', 'group_name', 'kpi_name_th', 'hdc_table_name', 'target_pct', 'result_pct', 'status'],
  },
  dopaPopulation: {
    label: '[มท. #6] ประชากรทะเบียนราษฎร์รายอำเภอ/ตำบล',
    columns: [
      { key: 'year_be', label: 'ปี พ.ศ.', type: 'number', required: true },
      { key: 'month', label: 'เดือน (1-12)', type: 'number', required: true },
      { key: 'geo_level', label: 'ระดับ (province/district/subdistrict)', type: 'text', required: true },
      { key: 'district_code', label: 'รหัสอำเภอ (6701–6711)', type: 'text', required: true },
      { key: 'district_th', label: 'อำเภอ', type: 'text', required: true },
      { key: 'subdistrict_code', label: 'รหัสตำบล (6 หลัก)', type: 'text' },
      { key: 'subdistrict_th', label: 'ตำบล', type: 'text' },
      { key: 'male', label: 'ชาย (คน)', type: 'number' },
      { key: 'female', label: 'หญิง (คน)', type: 'number' },
      { key: 'total', label: 'รวม (คน)', type: 'number', required: true },
      { key: 'households', label: 'จำนวนบ้าน/ครัวเรือน', type: 'number' },
      { key: 'as_of_date', label: 'ข้อมูล ณ วันที่ (YYYY-MM-DD)', type: 'text' },
      { key: 'data_status', label: 'สถานะ (verified/pending_sync)', type: 'text' },
    ],
    listCols: ['year_be', 'geo_level', 'district_th', 'subdistrict_th', 'total', 'as_of_date', 'data_status'],
  },
  t1_5: {
    label: '[สป.สธ. #2] ตาราง 1.5 เกิด-ตาย ทารก-มารดา',
    columns: [
      { key: 'year_be', label: 'ปี พ.ศ.', type: 'number', required: true },
      { key: 'year_ce', label: 'ปี ค.ศ.', type: 'number', required: true },
      { key: 'live_births', label: 'เกิดมีชีพ (คน)', type: 'number', required: true },
      { key: 'deaths', label: 'ตาย (คน)', type: 'number', required: true },
      { key: 'infant_deaths', label: 'ทารกตาย (คน)', type: 'number', required: true },
      { key: 'maternal_deaths', label: 'มารดาตาย (คน)', type: 'number', required: true },
      { key: 'birth_rate_reported', label: 'อัตราเกิด (ต่อ 1,000)', type: 'number', step: '0.01' },
      { key: 'death_rate_reported', label: 'อัตราตาย (ต่อ 1,000)', type: 'number', step: '0.01' },
      { key: 'infant_mortality_rate_reported', label: 'อัตราทารกตาย (ต่อ 1,000)', type: 'number', step: '0.01' },
      { key: 'maternal_mortality_rate_reported', label: 'อัตรามารดาตาย (ต่อแสน)', type: 'number', step: '0.01' },
      { key: 'notes', label: 'หมายเหตุ', type: 'text', full: true },
    ],
    listCols: ['year_be', 'live_births', 'deaths', 'infant_deaths', 'maternal_deaths', 'birth_rate_reported', 'death_rate_reported'],
  },
  t7_2: {
    label: '[สป.สธ. #2] ตาราง 7.2 เกิด-ตาย แยกเพศ',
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
      { key: 'death_rate_total_reported', label: 'อัตราตายรวม', type: 'number', step: '0.01' },
    ],
    listCols: ['year_be', 'births_total', 'births_male', 'births_female', 'deaths_total', 'deaths_male', 'deaths_female'],
  },
  t5_3: {
    label: '[สป.สธ. #2] ตาราง 5.3 สาเหตุการตายสำคัญ',
    columns: [
      { key: 'year_be', label: 'ปี พ.ศ.', type: 'number', required: true },
      { key: 'year_ce', label: 'ปี ค.ศ.', type: 'number', required: true },
      { key: 'order_no', label: 'ลำดับสาเหตุ', type: 'number', required: true },
      { key: 'cause_th', label: 'สาเหตุการตาย (ไทย)', type: 'text', required: true, full: true },
      { key: 'cause_en', label: 'Cause of Death (EN)', type: 'text', full: true },
      { key: 'deaths_male', label: 'ตาย ชาย (คน)', type: 'number', required: true },
      { key: 'deaths_female', label: 'ตาย หญิง (คน)', type: 'number', required: true },
      { key: 'deaths_total', label: 'ตาย รวม (คน)', type: 'number', required: true },
    ],
    listCols: ['year_be', 'order_no', 'cause_th', 'deaths_total', 'deaths_male', 'deaths_female'],
  },
  t5_4: {
    label: '[สป.สธ. #2] ตาราง 5.4 เตียง บุคลากร และผู้ป่วย',
    columns: [
      { key: 'year_be', label: 'ปี พ.ศ.', type: 'number', required: true },
      { key: 'service_type_th', label: 'ประเภทบริการ (ไทย)', type: 'text', required: true },
      { key: 'jurisdiction_th', label: 'สังกัด (ไทย)', type: 'text', required: true },
      { key: 'is_subtotal', label: 'เป็นแถวสรุปย่อย', type: 'checkbox' },
      { key: 'hospitals_with_bed', label: 'สถานพยาบาลที่มีเตียง', type: 'text' },
      { key: 'beds', label: 'จำนวนเตียง', type: 'text' },
      { key: 'doctors', label: 'แพทย์', type: 'number' },
      { key: 'nurses', label: 'พยาบาล', type: 'number' },
      { key: 'in_patients', label: 'ผู้ป่วยใน', type: 'number' },
      { key: 'out_patients', label: 'ผู้ป่วยนอก', type: 'number' },
      { key: 'patients_total', label: 'ผู้ป่วยรวม', type: 'number' },
    ],
    listCols: ['year_be', 'service_type_th', 'jurisdiction_th', 'hospitals_with_bed', 'beds', 'patients_total'],
  },
  t5_5: {
    label: '[สป.สธ. #2] ตาราง 5.5 สถานพยาบาลรายอำเภอ',
    columns: [
      { key: 'year_be', label: 'ปีงบประมาณ (พ.ศ.)', type: 'number', required: true },
      { key: 'district_th', label: 'อำเภอ (ไทย)', type: 'district', required: true },
      { key: 'district_en', label: 'District (EN)', type: 'text' },
      { key: 'gov_hospital', label: 'รพ.รัฐบาล', type: 'number', required: true },
      { key: 'private_hospital', label: 'รพ.เอกชน', type: 'number', required: true },
      { key: 'subdistrict_hph', label: 'รพ.สต.', type: 'number', required: true },
      { key: 'public_health_center', label: 'ศูนย์บริการสาธารณสุข', type: 'number', required: true },
      { key: 'clinic', label: 'คลินิกทุกประเภท', type: 'number', required: true },
    ],
    listCols: ['year_be', 'district_th', 'gov_hospital', 'private_hospital', 'subdistrict_hph', 'public_health_center', 'clinic'],
  },
  t5_6: {
    label: '[สป.สธ. #2] ตาราง 5.6 บุคลากรทางการแพทย์รายอำเภอ',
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
    label: '[สป.สธ. #2] ฐานประชากรกลางปี กผย สธ.',
    columns: [
      { key: 'year_be', label: 'ปี พ.ศ.', type: 'number', required: true },
      { key: 'year_ce', label: 'ปี ค.ศ.', type: 'number', required: true },
      { key: 'male', label: 'ชาย (คน)', type: 'number', required: true },
      { key: 'female', label: 'หญิง (คน)', type: 'number', required: true },
      { key: 'total', label: 'รวม (คน)', type: 'number', required: true },
      { key: 'source', label: 'แหล่งอ้างอิง', type: 'text', full: true },
    ],
    listCols: ['year_be', 'year_ce', 'male', 'female', 'total', 'source'],
  },
};

const CSV_TEMPLATES = {
  healthFacilities: {
    name: 'template_facilities_phad.csv',
    headers: ['id', 'hcode', 'name_th', 'facility_type', 'service_level', 'jurisdiction', 'district_code', 'district_th', 'subdistrict_th', 'beds_framework', 'beds_actual', 'status', 'updated_year', 'notes'],
    sample: ['fac-6701-h1', '07751', 'รพ.สต.บ้านโตก', 'รพ.สต.', 'ปฐมภูมิ', 'อบจ.เพชรบูรณ์', '6701', 'อำเภอเมืองเพชรบูรณ์', 'บ้านโตก', '0', '0', 'เปิดบริการ', '2568', 'นำเข้าจาก กบรส.'],
  },
  dopaPopulation: {
    name: 'template_dopa_population.csv',
    headers: ['id', 'year_be', 'month', 'geo_level', 'district_code', 'district_th', 'subdistrict_code', 'subdistrict_th', 'male', 'female', 'total', 'households', 'data_status', 'as_of_date'],
    sample: ['dopa-670801-2568', '2568', '12', 'subdistrict', '6708', 'อำเภอบึงสามพัน', '670801', 'ซับสมอทอด', '8120', '8430', '16550', '6200', 'verified', '2025-12-31'],
  },
  hdcKpis: {
    name: 'template_hdc_kpis.csv',
    headers: ['id', 'kpi_code', 'fiscal_year', 'group_name', 'kpi_name_th', 'hdc_table_name', 'geo_level', 'district_code', 'district_th', 'hcode', 'target_pct', 'target_pop', 'result_pop', 'result_pct', 'status'],
    sample: ['kpi-2569-6701-01', 'KPI-MCH-01', '2569', 'แม่และเด็ก (MCH)', 'ร้อยละฝากครรภ์ <= 12 สัปดาห์ (อ.เมือง)', 's_anc12', 'district', '6701', 'อำเภอเมืองเพชรบูรณ์', '', '75', '1200', '960', '80.00', 'ผ่านเกณฑ์'],
  },
};

function downloadTemplateCsv(key) {
  const tpl = CSV_TEMPLATES[key];
  if (!tpl) return;
  const csv = [tpl.headers.join(','), tpl.sample.join(',')].join('\n');
  const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = tpl.name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export function createAdminController({ container, dialog, getState, reloadData, showToast }) {
  let activeSubView = 'sources'; // 'sources' | 'custom' | 'data' | 'audit' | 'setup'
  let activeTable = 'healthFacilities';
  let searchQuery = '';
  let cachedGasCode = '';

  function setSubView(sub) {
    activeSubView = sub;
    render();
  }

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
        <h2>เข้าสู่ระบบศูนย์จัดการข้อมูลหลังบ้าน (Admin)</h2>
        <p class="panel-desc" style="margin-bottom:1.15rem;">
          จัดการการเชื่อมต่อ 6 แหล่งข้อมูล, สร้าง/แก้ไข/ลบรายงานนำเข้าเอง และนำเข้าไฟล์ CSV ลง Google Sheets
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
          <div class="full" style="margin-top:0.25rem;">
            <button type="submit" class="btn btn-primary" style="width:100%;">เข้าสู่ระบบหลังบ้าน</button>
          </div>
        </form>
        <div class="auth-hint">
          <strong>โหมดปัจจุบัน:</strong> ${live ? 'เชื่อมต่อ Google Sheets API จริงแล้ว' : 'โหมดสาธิตในเบราว์เซอร์ (ยังไม่เชื่อม Apps Script URL)'}<br>
          <strong>บัญชีเริ่มต้น:</strong> <code>admin</code> / <code>phetchabun2569</code>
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
          <h2 style="font-size:1.12rem;">ศูนย์บริหารจัดการข้อมูลสถิติระดับจังหวัด (PHIC Admin Console)</h2>
          <p class="panel-desc">
            ผู้ใช้งาน: <strong>${esc(session.user?.display_name || session.user?.username)}</strong>
            · โหมดบันทึกข้อมูล: <strong>${live ? 'Google Sheets ออนไลน์ (Live API)' : 'บันทึกจำลองในเบราว์เซอร์ (Local Preview)'}</strong>
          </p>
        </div>
        <div class="toolbar-actions">
          <a href="${DEFAULT_CONFIG.SPREADSHEET_URL}" target="_blank" rel="noopener noreferrer" class="btn btn-sm">เปิด Google Sheets (17 แท็บ) ↗</a>
          <button type="button" id="btn-admin-logout" class="btn btn-sm btn-danger">ออกจากระบบ</button>
        </div>
      </div>

      <div class="admin-subnav" role="group" aria-label="เมนูระบบหลังบ้าน">
        <button type="button" class="pill-btn ${activeSubView === 'sources' ? 'active' : ''}" data-subview="sources">ศูนย์เชื่อม 6 แหล่งข้อมูล & นำเข้า CSV</button>
        <button type="button" class="pill-btn ${activeSubView === 'custom' ? 'active' : ''}" data-subview="custom">รายงานนำเข้าเอง (#5 สร้าง/แก้ไข/ลบ)</button>
        <button type="button" class="pill-btn ${activeSubView === 'data' ? 'active' : ''}" data-subview="data">จัดการข้อมูลทุกตาราง (CRUD)</button>
        <button type="button" class="pill-btn ${activeSubView === 'audit' ? 'active' : ''}" data-subview="audit">ประวัติการแก้ไข (Audit Log)</button>
        <button type="button" class="pill-btn ${activeSubView === 'setup' ? 'active' : ''}" data-subview="setup">ตั้งค่า Apps Script & รหัสผ่าน</button>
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
    if (activeSubView === 'sources') renderSourcesHub(body);
    else if (activeSubView === 'custom') renderCustomReportsBuilder(body);
    else if (activeSubView === 'data') renderDataCrud(body);
    else if (activeSubView === 'audit') renderAuditLog(body);
    else renderSetupView(body);
  }

  /* ==================== SUBVIEW 1: 6-SOURCE HUB & BULK CSV IMPORT ==================== */
  function renderSourcesHub(target) {
    const { db } = getState();
    const syncLogs = db.syncLog || [];

    target.innerHTML = `
      <div class="sources-grid" id="admin-sources-grid" style="margin-bottom:1.25rem;"></div>

      <div class="charts-grid" style="margin-bottom:1.25rem;">
        <article class="panel col-6">
          <div class="panel-head">
            <div>
              <h3 class="panel-title">ซิงค์ข้อมูลสดจาก MoPH Open Data / HDC (แหล่ง #1 และ #4)</h3>
              <p class="panel-desc">ดึงข้อมูลผ่าน Apps Script → <code>POST https://opendata.moph.go.th/api/report_data</code> รหัสจังหวัด <code>67</code></p>
            </div>
          </div>
          <div class="panel-body" style="display:flex;flex-direction:column;gap:0.85rem;">
            <div class="form-grid">
              <div class="field">
                <label for="sync-moph-year">ปีงบประมาณ (พ.ศ.)</label>
                <input id="sync-moph-year" type="number" class="field-input" value="2569">
              </div>
              <div class="field" style="justify-content:flex-end;">
                <button type="button" id="btn-sync-moph" class="btn btn-primary">สั่งซิงค์ตัวชี้วัด HDC จาก Open Data</button>
              </div>
            </div>
            <div class="calc-preview-box">
              <strong>การทำงานอัตโนมัติ:</strong> เมื่อนำ <code>Code.gs</code> ไปวางใน Google Sheets แล้ว สามารถรันฟังก์ชัน <code>setupDailyAutoSyncTrigger()</code> เพื่อดึงข้อมูลทุกวันเวลา 06:00 น. (ดึงพลาด = ไม่ล้างข้อมูลเดิม)
            </div>
          </div>
        </article>

        <article class="panel col-6">
          <div class="panel-head">
            <div>
              <h3 class="panel-title">นำเข้าไฟล์ CSV แบบกลุ่ม (กบรส. #3 / มท. #6 / HDC #4)</h3>
              <p class="panel-desc">อัปโหลดไฟล์ CSV จากระบบต้นทางเพื่ออัปเดต รพ.สต. 155 แห่ง, ประชากร 117 ตำบล หรือตัวชี้วัดรายอำเภอ</p>
            </div>
          </div>
          <div class="panel-body" style="display:flex;flex-direction:column;gap:0.85rem;">
            <div class="form-grid">
              <div class="field">
                <label for="bulk-target-table">ตารางปลายทาง</label>
                <select id="bulk-target-table" class="field-select">
                  <option value="healthFacilities">กบรส. #3 — หน่วยบริการและเตียง (HealthFacilities)</option>
                  <option value="dopaPopulation">มท. #6 — ประชากรรายอำเภอ/ตำบล (DOPA_Population)</option>
                  <option value="hdcKpis">HDC #4 — ตัวชี้วัดสุขภาพรายพื้นที่ (HDC_KPIs)</option>
                </select>
              </div>
              <div class="field">
                <label for="bulk-csv-file">เลือกไฟล์ CSV (UTF-8)</label>
                <input id="bulk-csv-file" type="file" accept=".csv,text/csv" class="field-input">
              </div>
            </div>
            <div class="toolbar-actions">
              <button type="button" id="btn-download-tpl" class="btn btn-sm">ดาวน์โหลดไฟล์ตัวอย่าง CSV</button>
              <button type="button" id="btn-run-bulk-import" class="btn btn-sm btn-primary">นำเข้าข้อมูลลงฐานข้อมูล</button>
            </div>
          </div>
        </article>
      </div>

      <div class="panel">
        <div class="panel-head">
          <div>
            <h3 class="panel-title">ประวัติการซิงค์และนำเข้าข้อมูล (Sync Log)</h3>
            <p class="panel-desc">ติดตามผลการดึงข้อมูลจากทั้ง 6 แหล่ง (${syncLogs.length} รายการล่าสุด)</p>
          </div>
        </div>
        <div tabindex="0" role="region" aria-label="ประวัติการซิงค์ข้อมูล" class="table-wrapper">
          <table class="stats-table">
            <thead>
              <tr>
                <th>วัน-เวลา</th>
                <th>แหล่งข้อมูล</th>
                <th>Endpoint / ไฟล์</th>
                <th>ปี</th>
                <th>จำนวนแถว</th>
                <th>สถานะ</th>
                <th>รายละเอียด</th>
              </tr>
            </thead>
            <tbody>
              ${
                syncLogs.length === 0
                  ? '<tr><td colspan="7" style="text-align:center;padding:1.5rem;">ยังไม่มีประวัติการซิงค์</td></tr>'
                  : syncLogs
                      .map(
                        (l) => `
                          <tr>
                            <th scope="row" style="font-family:var(--font-mono);font-size:0.8rem;">${esc(String(l.timestamp || '').replace('T', ' ').slice(0, 19))}</th>
                            <td>${esc(l.source_name)}</td>
                            <td style="font-family:var(--font-mono);font-size:0.78rem;">${esc(l.endpoint)}</td>
                            <td class="num">${esc(l.year_be)}</td>
                            <td class="num">${fmtInt(l.rows_fetched)}</td>
                            <td style="text-align:center;"><span class="pill-status ${l.status === 'SUCCESS' ? 'ok' : l.status === 'ERROR' ? 'danger' : 'warn'}">${esc(l.status)}</span></td>
                            <td>${esc(l.message)}</td>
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

    renderDataSourcesStrip(target.querySelector('#admin-sources-grid'), db.dataSources || []);

    target.querySelector('#btn-sync-moph').addEventListener('click', async () => {
      const yr = Number(target.querySelector('#sync-moph-year').value) || 2569;
      const btn = target.querySelector('#btn-sync-moph');
      btn.disabled = true;
      btn.textContent = 'กำลังดึงข้อมูลจาก MoPH Open Data...';
      try {
        const res = await triggerMophOpenDataSync(yr);
        showToast(`ซิงค์สำเร็จ ดึงข้อมูลรวม ${res.totalFetched || 0} แถว`);
        await reloadData();
        render();
      } catch (err) {
        showToast(err.message, true);
        btn.disabled = false;
        btn.textContent = 'สั่งซิงค์ตัวชี้วัด HDC จาก Open Data';
      }
    });

    target.querySelector('#btn-download-tpl').addEventListener('click', () => {
      const key = target.querySelector('#bulk-target-table').value;
      downloadTemplateCsv(key);
    });

    target.querySelector('#btn-run-bulk-import').addEventListener('click', async () => {
      const key = target.querySelector('#bulk-target-table').value;
      const fileInput = target.querySelector('#bulk-csv-file');
      const file = fileInput.files?.[0];
      if (!file) {
        showToast('กรุณาเลือกไฟล์ CSV ก่อนกดนำเข้า', true);
        return;
      }
      try {
        const text = await file.text();
        const { headers, rows } = parseCsvText(text);
        if (!rows.length) throw new Error('ไม่พบแถวข้อมูลในไฟล์ CSV');
        const records = rows.map((r) => {
          const obj = {};
          headers.forEach((h, i) => {
            obj[h.trim()] = r[i] ?? '';
          });
          return obj;
        });
        const sourceMap = {
          healthFacilities: { sourceId: 'src-03', sourceName: 'กบรส. (CSV Import)' },
          dopaPopulation: { sourceId: 'src-06', sourceName: 'สำนักทะเบียนราษฎร์ มท. (CSV Import)' },
          hdcKpis: { sourceId: 'src-04', sourceName: 'HDC เพชรบูรณ์ (CSV Import)' },
        };
        const res = await bulkImportRecords(key, records, sourceMap[key]);
        showToast(`นำเข้าสำเร็จ: เพิ่มใหม่ ${res.inserted} แถว / อัปเดต ${res.updated} แถว`);
        await reloadData();
        render();
      } catch (err) {
        showToast(err.message, true);
      }
    });
  }

  /* ==================== SUBVIEW 2: SOURCE #5 CUSTOM REPORT BUILDER ==================== */
  function renderCustomReportsBuilder(target) {
    const { db } = getState();
    const reports = db.customReports || [];

    target.innerHTML = `
      <div class="panel">
        <div class="panel-head">
          <div>
            <h3 class="panel-title">คลังรายงานนำเข้าเอง — แหล่งข้อมูลที่ 5 (เพิ่ม / ลบ / แก้ไขรายงานได้อิสระ)</h3>
            <p class="panel-desc">สร้างรายงานสถิติใหม่ได้ไม่จำกัด นำเข้าจากไฟล์ CSV หรือแก้ไขตารางรายแถว แล้วเผยแพร่ขึ้นหน้าบ้านทันที (${reports.length} รายงาน)</p>
          </div>
          <div class="toolbar-actions">
            <button type="button" id="btn-new-custom-report" class="btn btn-primary">+ สร้างรายงานใหม่</button>
          </div>
        </div>
        <div tabindex="0" role="region" aria-label="รายการรายงานนำเข้าเอง" class="table-wrapper">
          <table class="stats-table">
            <thead>
              <tr>
                <th>รหัสรายงาน</th>
                <th>ชื่อรายงาน</th>
                <th>หมวดหมู่</th>
                <th>ระดับพื้นที่</th>
                <th>ปี พ.ศ.</th>
                <th>จำนวนแถว</th>
                <th>การเผยแพร่</th>
                <th style="width:170px;">จัดการ</th>
              </tr>
            </thead>
            <tbody>
              ${
                reports.length === 0
                  ? '<tr><td colspan="8" style="text-align:center;padding:2rem;">ยังไม่มีรายงานนำเข้าเอง กด "+ สร้างรายงานใหม่" เพื่อเริ่มต้น</td></tr>'
                  : reports
                      .map((r) => {
                        const rowsArr = safeJsonParse(r.rows_json, []);
                        const pub = r.published === true || String(r.published).toUpperCase() === 'TRUE';
                        return `
                          <tr>
                            <th scope="row" style="font-family:var(--font-mono);min-width:110px;">${esc(r.report_code)}</th>
                            <td><strong>${esc(r.title_th)}</strong><span class="sub-en">${esc(r.source_agency)}</span></td>
                            <td>${esc(r.category)}</td>
                            <td>${esc(r.geo_level)}</td>
                            <td class="num">${esc(r.fiscal_year)}</td>
                            <td class="num">${rowsArr.length} แถว</td>
                            <td style="text-align:center;"><span class="pill-status ${pub ? 'ok' : 'warn'}">${pub ? 'เผยแพร่หน้าบ้าน' : 'ฉบับร่าง'}</span></td>
                            <td style="text-align:center;white-space:nowrap;">
                              <button type="button" class="btn btn-sm" data-edit-crep="${esc(r.id)}">แก้ไข</button>
                              <button type="button" class="btn btn-sm btn-danger" data-del-crep="${esc(r.id)}">ลบ</button>
                            </td>
                          </tr>
                        `;
                      })
                      .join('')
              }
            </tbody>
          </table>
        </div>
      </div>
    `;

    target.querySelector('#btn-new-custom-report').addEventListener('click', () => openCustomReportModal(null));

    target.querySelectorAll('[data-edit-crep]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const rep = reports.find((x) => String(x.id) === btn.dataset.editCrep);
        if (rep) openCustomReportModal(rep);
      });
    });

    target.querySelectorAll('[data-del-crep]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = btn.dataset.delCrep;
        if (!window.confirm('ยืนยันลบรายงานนี้ออกจากระบบถาวร?')) return;
        try {
          await deleteRecord('customReports', id);
          showToast('ลบรายงานเรียบร้อยแล้ว');
          await reloadData();
          render();
        } catch (err) {
          showToast(err.message, true);
        }
      });
    });
  }

  function openCustomReportModal(existing) {
    const isEdit = Boolean(existing);
    const cols = existing ? safeJsonParse(existing.columns_json, ['รายการ', 'จำนวน']) : ['อำเภอ / หน่วยบริการ', 'เป้าหมาย', 'ผลงาน', 'ร้อยละ'];
    const rows = existing ? safeJsonParse(existing.rows_json, []) : [['อำเภอเมืองเพชรบูรณ์', '100', '85', '85.00']];
    const pub = existing ? (existing.published === true || String(existing.published).toUpperCase() === 'TRUE') : true;

    const toCsvBlock = (c, r) => [c.join(','), ...r.map((row) => row.join(','))].join('\n');

    dialog.innerHTML = `
      <div class="dialog-head">
        <h1 id="modal-title">${isEdit ? 'แก้ไขรายงานนำเข้าเอง' : 'สร้างรายงานนำเข้าเองใหม่ (แหล่งข้อมูลที่ 5)'}</h1>
        <button type="button" class="btn btn-sm" id="modal-close-x" aria-label="ปิดหน้าต่าง">✕</button>
      </div>
      <form id="custom-report-form" class="dialog-body">
        <div class="form-grid">
          <div class="field">
            <label for="cr-code">รหัสรายงาน</label>
            <input id="cr-code" name="report_code" class="field-input" value="${esc(existing?.report_code || 'RPT-PBN-' + String(Date.now()).slice(-3))}" required>
          </div>
          <div class="field">
            <label for="cr-year">ปีงบประมาณ (พ.ศ.)</label>
            <input id="cr-year" name="fiscal_year" type="number" class="field-input" value="${esc(existing?.fiscal_year || 2569)}" required>
          </div>
          <div class="field full">
            <label for="cr-title">ชื่อรายงาน</label>
            <input id="cr-title" name="title_th" class="field-input" value="${esc(existing?.title_th || '')}" placeholder="เช่น รายงานผลการคัดกรองโรค NCDs รายตำบล อ.หล่มสัก" required>
          </div>
          <div class="field">
            <label for="cr-cat">หมวดหมู่รายงาน</label>
            <input id="cr-cat" name="category" class="field-input" value="${esc(existing?.category || 'รายงานเฉพาะกิจ / สำรวจพื้นที่')}" required>
          </div>
          <div class="field">
            <label for="cr-geo">ระดับข้อมูลพื้นที่</label>
            <select id="cr-geo" name="geo_level" class="field-select">
              <option value="province" ${existing?.geo_level === 'province' ? 'selected' : ''}>ระดับจังหวัด</option>
              <option value="district" ${existing?.geo_level === 'district' ? 'selected' : ''}>ระดับอำเภอ (11 อำเภอ)</option>
              <option value="subdistrict" ${existing?.geo_level === 'subdistrict' ? 'selected' : ''}>ระดับตำบล (117 ตำบล)</option>
              <option value="facility" ${existing?.geo_level === 'facility' ? 'selected' : ''}>ระดับหน่วยบริการ (รพ./รพ.สต.)</option>
            </select>
          </div>
          <div class="field full">
            <label for="cr-agency">หน่วยงานเจ้าของข้อมูล</label>
            <input id="cr-agency" name="source_agency" class="field-input" value="${esc(existing?.source_agency || 'สำนักงานสาธารณสุขจังหวัดเพชรบูรณ์')}" required>
          </div>
          <div class="field full">
            <label for="cr-file">อัปโหลดไฟล์ CSV เพื่อนำเข้าตารางอัตโนมัติ (ทางเลือก)</label>
            <input id="cr-file" type="file" accept=".csv,.tsv,text/csv" class="field-input">
            <small>หรือวาง/แก้ไขข้อมูลแบบ CSV (บรรทัดแรก = ชื่อคอลัมน์, บรรทัดถัดไป = ข้อมูลแต่ละแถว) ในช่องด้านล่างได้ทันที</small>
          </div>
          <div class="field full">
            <label for="cr-csv">ตารางข้อมูลรายงาน (รูปแบบ CSV หรือคัดลอกจาก Excel มาวางได้)</label>
            <textarea id="cr-csv" name="csv_data" class="field-input" rows="7" style="font-family:var(--font-mono);font-size:0.82rem;line-height:1.5;" required>${esc(toCsvBlock(cols, rows))}</textarea>
          </div>
          <div class="field full">
            <label for="cr-notes">คำอธิบาย / หมายเหตุรายงาน</label>
            <input id="cr-notes" name="summary_notes" class="field-input" value="${esc(existing?.summary_notes || '')}" placeholder="ระบุแหล่งที่มาเพิ่มเติมหรือวิธีเก็บข้อมูล">
          </div>
          <div class="field full">
            <label style="display:flex;align-items:center;gap:0.5rem;cursor:pointer;">
              <input type="checkbox" name="published" ${pub ? 'checked' : ''}>
              เผยแพร่รายงานนี้บนหน้าบ้าน (Public Portal) ทันที
            </label>
          </div>
        </div>
      </form>
      <div class="dialog-foot">
        <button type="button" class="btn" id="modal-cancel-btn">ยกเลิก</button>
        <button type="submit" form="custom-report-form" class="btn btn-primary" id="modal-save-btn">${isEdit ? 'บันทึกการแก้ไขรายงาน' : 'บันทึกรายงานใหม่'}</button>
      </div>
    `;

    const form = dialog.querySelector('#custom-report-form');
    const fileEl = dialog.querySelector('#cr-file');
    const csvEl = dialog.querySelector('#cr-csv');

    fileEl.addEventListener('change', async () => {
      const file = fileEl.files?.[0];
      if (!file) return;
      const text = await file.text();
      csvEl.value = text.replace(/^\uFEFF/, '').trim();
      showToast(`อ่านไฟล์ ${file.name} เข้าสู่ตารางแล้ว`);
    });

    dialog.querySelector('#modal-close-x').addEventListener('click', () => dialog.close('cancel'));
    dialog.querySelector('#modal-cancel-btn').addEventListener('click', () => dialog.close('cancel'));

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const saveBtn = dialog.querySelector('#modal-save-btn');
      saveBtn.disabled = true;
      saveBtn.textContent = 'กำลังบันทึก...';

      try {
        const fd = new FormData(form);
        const parsed = parseCsvText(String(fd.get('csv_data') || ''));
        if (!parsed.headers.length) throw new Error('กรุณาระบุหัวคอลัมน์อย่างน้อย 1 คอลัมน์');
        const session = getSession();
        const record = {
          id: existing?.id || `crep-${Date.now()}`,
          report_code: String(fd.get('report_code') || '').trim(),
          title_th: String(fd.get('title_th') || '').trim(),
          category: String(fd.get('category') || '').trim(),
          source_agency: String(fd.get('source_agency') || '').trim(),
          fiscal_year: Number(fd.get('fiscal_year')) || 2569,
          geo_level: String(fd.get('geo_level') || 'province'),
          columns_json: JSON.stringify(parsed.headers),
          rows_json: JSON.stringify(parsed.rows),
          summary_notes: String(fd.get('summary_notes') || '').trim(),
          created_by: existing?.created_by || session?.user?.username || 'admin',
          updated_at: new Date().toISOString().slice(0, 10),
          published: form.querySelector('[name="published"]').checked,
        };

        await upsertRecord(
          'customReports',
          record,
          `${isEdit ? 'แก้ไข' : 'สร้าง'}รายงานนำเข้าเอง: ${record.title_th} (${parsed.rows.length} แถว)`
        );
        dialog.close('saved');
        showToast(isEdit ? 'บันทึกรายงานเรียบร้อยแล้ว' : 'สร้างรายงานนำเข้าเองเรียบร้อยแล้ว');
        await reloadData();
        render();
      } catch (err) {
        showToast(err.message, true);
        saveBtn.disabled = false;
        saveBtn.textContent = isEdit ? 'บันทึกการแก้ไขรายงาน' : 'บันทึกรายงานใหม่';
      }
    });

    dialog.showModal();
  }

  /* ==================== SUBVIEW 3: ALL TABLES CRUD ==================== */
  function renderDataCrud(target) {
    const { db, crossCheck } = getState();
    const schema = ADMIN_SCHEMAS[activeTable];
    const rows = (db[activeTable] || []).filter((r) => {
      if (!searchQuery.trim()) return true;
      const q = searchQuery.trim().toLowerCase();
      return Object.values(r).some((v) => String(v ?? '').toLowerCase().includes(q));
    });

    const syncBanner = !crossCheck.passed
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
                                const skipFormat = ['year_be', 'year_ce', 'fiscal_year', 'order_no', 'hcode', 'district_code', 'kpi_code'].includes(colKey);
                                const isNum = !skipFormat && (typeof val === 'number' || (val !== '' && val !== null && !Number.isNaN(Number(val))));
                                const cellText = isNum
                                  ? (Number.isInteger(Number(val)) ? fmtInt(val) : fmtDec(val))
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

    target.querySelector('#btn-add-row').addEventListener('click', () => openRecordModal(activeTable, null));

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

    target.querySelector('#btn-sync-cross')?.addEventListener('click', async () => {
      try {
        const { db: latestDb } = getState();
        const map72 = new Map((latestDb.t7_2 || []).map((r) => [num(r.year_be), r]));
        for (const r15 of latestDb.t1_5 || []) {
          const y = num(r15.year_be);
          const r72 = map72.get(y);
          if (r72 && (num(r72.births_total) !== num(r15.live_births) || num(r72.deaths_total) !== num(r15.deaths))) {
            await upsertRecord(
              't7_2',
              { ...r72, births_total: num(r15.live_births), deaths_total: num(r15.deaths) },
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

  function openRecordModal(tableKey, existing) {
    const schema = ADMIN_SCHEMAS[tableKey];
    const isEdit = Boolean(existing);
    const { popMap } = getState();

    const fieldHtml = schema.columns
      .map((col) => {
        const val = existing
          ? existing[col.key] ?? ''
          : col.key === 'year_be' || col.key === 'fiscal_year' || col.key === 'updated_year'
          ? 2569
          : col.key === 'year_ce'
          ? 2026
          : col.key === 'status' && tableKey === 'healthFacilities'
          ? 'เปิดบริการ'
          : '';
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
                  (d) =>
                    `<option value="${esc(d.th)}" data-code="${esc(d.code)}" data-en="${esc(d.en)}" ${d.th === val ? 'selected' : ''}>${esc(d.code)} — ${esc(d.th)}</option>`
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

    const districtSelect = form.querySelector('[name="district_th"]');
    if (districtSelect) {
      districtSelect.addEventListener('change', () => {
        const opt = districtSelect.selectedOptions[0];
        const enEl = form.querySelector('[name="district_en"]');
        const codeEl = form.querySelector('[name="district_code"]');
        if (opt?.dataset.en && enEl) enEl.value = opt.dataset.en;
        if (opt?.dataset.code && codeEl) codeEl.value = opt.dataset.code;
      });
    }

    const yearBeInput = form.querySelector('[name="year_be"]');
    const yearCeInput = form.querySelector('[name="year_ce"]');
    if (yearBeInput && yearCeInput) {
      yearBeInput.addEventListener('input', () => {
        const y = num(yearBeInput.value);
        if (y && y > 2400) yearCeInput.value = y - 543;
      });
    }

    const updatePreview = () => {
      if (tableKey === 'hdcKpis') {
        const tp = num(form.querySelector('[name="target_pop"]')?.value);
        const rp = num(form.querySelector('[name="result_pop"]')?.value);
        const tPct = num(form.querySelector('[name="target_pct"]')?.value);
        if (tp && rp !== null) {
          const pct = round2((rp * 100) / tp);
          form.querySelector('[name="result_pct"]').value = pct;
          if (tPct !== null) {
            form.querySelector('[name="status"]').value = pct >= tPct ? 'ผ่านเกณฑ์' : 'ต่ำกว่าเกณฑ์';
          }
          previewBox.hidden = false;
          previewBox.innerHTML = `<strong>คำนวณร้อยละอัตโนมัติ:</strong> ${fmtInt(rp)} / ${fmtInt(tp)} = <strong>${fmtDec(pct)}%</strong>`;
        }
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
          previewBox.innerHTML = `<strong>คำนวณอัตราอัตโนมัติ (${fmtInt(pop)} คน):</strong> เกิด ${fmtDec(br)} · ตาย ${fmtDec(dr)} · ทารกตาย ${fmtDec(imr)} · มารดาตาย ${fmtDec(mmr)}`;
        }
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
          if (col.type === 'checkbox') payload[col.key] = input.checked;
          else if (col.type === 'number') payload[col.key] = input.value === '' ? '' : Number(input.value);
          else payload[col.key] = input.value.trim();
        }
        await upsertRecord(tableKey, payload, `${isEdit ? 'แก้ไข' : 'เพิ่ม'}ข้อมูลใน ${schema.label} (${payload.id})`);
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

  /* ==================== SUBVIEW 4: AUDIT LOG ==================== */
  function renderAuditLog(target) {
    const { db } = getState();
    const logs = db.auditLog || [];
    target.innerHTML = `
      <div class="panel">
        <div class="panel-head">
          <div>
            <h3 class="panel-title">ประวัติการแก้ไขข้อมูล (Audit Log)</h3>
            <p class="panel-desc">บันทึกทุกการเพิ่ม แก้ไข ลบ ซิงค์ API และนำเข้า CSV (${logs.length} รายการล่าสุด)</p>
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

  /* ==================== SUBVIEW 5: APPS SCRIPT SETUP & SECURITY ==================== */
  function renderSetupView(target) {
    const currentUrl = getApiUrl();
    target.innerHTML = `
      <div class="charts-grid">
        <div class="panel col-7">
          <div class="panel-head">
            <div>
              <h3 class="panel-title">เชื่อมต่อ Google Sheets (17 แท็บ) & MoPH Open Data ผ่าน Apps Script</h3>
              <p class="panel-desc">ผูกหน้าเว็บ GitHub Pages ให้ซิงค์ฐานข้อมูล Google Sheets และดึง API จาก opendata.moph.go.th แบบเรียลไทม์</p>
            </div>
          </div>
          <div class="panel-body" style="display:flex;flex-direction:column;gap:1rem;">
            <div class="field">
              <label for="gas-url-input">Google Apps Script Web App URL</label>
              <input id="gas-url-input" type="url" class="field-input" value="${esc(currentUrl)}" placeholder="https://script.google.com/macros/s/AKfycb.../exec">
              <small>หากต้องการให้ทุกเครื่องเชื่อมต่ออัตโนมัติ ให้นำ URL นี้ไปวางใน <code>assets/js/config.js</code> บน GitHub ด้วยครับ</small>
            </div>
            <div class="toolbar-actions">
              <button type="button" id="btn-test-gas" class="btn">ทดสอบการเชื่อมต่อ (Ping)</button>
              <button type="button" id="btn-save-gas" class="btn btn-primary">บันทึกและซิงค์ข้อมูล</button>
              ${currentUrl ? '<button type="button" id="btn-clear-gas" class="btn btn-danger">กลับสู่โหมดสาธิต (Local)</button>' : ''}
            </div>
            <div id="gas-test-result" style="font-size:0.85rem;"></div>

            <hr style="border:0;border-top:1px solid var(--border-hairline);margin:0.25rem 0;">

            <div>
              <h4 style="font-size:0.95rem;margin-bottom:0.4rem;">ขั้นตอนเปิดใช้งาน API ใน Google Sheets (~1 นาที)</h4>
              <ol class="steps-list">
                <li>เปิดฐานข้อมูล <a href="${DEFAULT_CONFIG.SPREADSHEET_URL}" target="_blank" rel="noopener noreferrer">ฐานข้อมูลศูนย์ข้อมูลสถิติสาธารณสุข จ.เพชรบูรณ์ ↗</a></li>
                <li>เลือกเมนู <strong>ส่วนขยาย (Extensions) → Apps Script</strong></li>
                <li>กดปุ่ม "คัดลอกโค้ด Code.gs" ด้านล่าง แล้วนำไปวางทับโค้ดเดิมใน <code>Code.gs</code> แล้วกดบันทึก</li>
                <li>กด <strong>Deploy → New deployment → Web app</strong> (Execute as: <strong>Me</strong>, Who has access: <strong>Anyone</strong>)</li>
                <li>(ทางเลือก) ใน Apps Script กดรันฟังก์ชัน <code>setupDailyAutoSyncTrigger</code> เพื่อซิงค์ MoPH Open Data อัตโนมัติทุกวัน 06:00 น.</li>
                <li>คัดลอก Web App URL มาวางด้านบนแล้วกดบันทึก</li>
              </ol>
              <div style="margin-top:0.85rem;display:flex;gap:0.5rem;flex-wrap:wrap;">
                <button type="button" id="btn-copy-gas-code" class="btn btn-primary btn-sm">คัดลอกโค้ด Code.gs (เวอร์ชัน 6 แหล่งข้อมูล)</button>
                <a href="./apps-script/Code.gs" target="_blank" class="btn btn-sm">เปิดดูไฟล์ Code.gs</a>
              </div>
            </div>
          </div>
        </div>

        <div class="panel col-5">
          <div class="panel-head">
            <div>
              <h3 class="panel-title">ความปลอดภัยและการจัดการข้อมูล</h3>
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
              <p style="font-size:0.82rem;color:var(--ink-secondary);margin-bottom:0.75rem;">
                Spreadsheet ID: <code>${DEFAULT_CONFIG.SPREADSHEET_ID}</code><br>
                รหัสจังหวัด: <code>67</code> (เขตสุขภาพที่ 2)<br>
                โฟลเดอร์ Drive: <a href="${DEFAULT_CONFIG.DRIVE_FOLDER_URL}" target="_blank" rel="noopener noreferrer">service core ↗</a>
              </p>
              <button type="button" id="btn-reset-local" class="btn btn-sm">รีเซ็ตข้อมูลโหมดสาธิตกลับเป็นค่าตั้งต้น</button>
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
        resultBox.innerHTML = `<span style="color:var(--accent-ok);font-weight:600;">✓ เชื่อมต่อสำเร็จ: ${esc(res.spreadsheetName)}</span>`;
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

    target.querySelector('#btn-clear-gas')?.addEventListener('click', async () => {
      setApiUrl('');
      showToast('เปลี่ยนเป็นโหมดสาธิตในเบราว์เซอร์แล้ว');
      await reloadData();
      render();
    });

    target.querySelector('#btn-copy-gas-code').addEventListener('click', async () => {
      try {
        if (!cachedGasCode) {
          const res = await fetch('./apps-script/Code.gs');
          cachedGasCode = await res.text();
        }
        await navigator.clipboard.writeText(cachedGasCode);
        showToast('คัดลอกโค้ด Code.gs ลงคลิปบอร์ดแล้ว');
      } catch {
        showToast('ไม่สามารถคัดลอกอัตโนมัติได้ กรุณากดเปิดดูไฟล์ Code.gs', true);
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
      if (!window.confirm('ยืนยันรีเซ็ตข้อมูลในโหมดสาธิตกลับเป็นค่าตั้งต้น?')) return;
      await resetLocalDb();
      await reloadData();
      showToast('รีเซ็ตข้อมูลโหมดสาธิตเรียบร้อยแล้ว');
      render();
    });
  }

  return { render, setSubView };
}
