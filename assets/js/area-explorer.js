/**
 * Area & Health Facility Explorer (Province 67 -> 11 Districts -> 117 Sub-districts -> Health Units)
 * Integrates:
 * - Source #3: กบรส. (Hospital & Bed Capacity Registry)
 * - Source #6: สำนักทะเบียนราษฎร์ มท. (DOPA District & Sub-district Population)
 * - Source #2: สป.สธ. (T-5.5 Facilities & T-5.6 Personnel by District)
 */
import { fmtInt, num } from './calculations.js';
import { DEFAULT_CONFIG } from './config.js';

function esc(v) {
  return String(v ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

function downloadCsv(filename, headers, rows) {
  const escCsv = (v) => {
    const s = String(v ?? '');
    return /[",\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
  };
  const csv = [headers.join(','), ...rows.map((r) => r.map(escCsv).join(','))].join('\n');
  const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export function createAreaExplorer({ container, getState, showToast }) {
  const local = {
    districtCode: 'all',
    subdistrictTh: 'all',
    facilityType: 'all',
    search: '',
    activeTab: 'facilities', // 'facilities' | 'subdistricts'
  };

  function render() {
    if (!container) return;
    const { db } = getState();
    if (!db) return;

    const geo = db.geoMaster || [];
    const districts = geo.filter((g) => g.level === 'district');
    const allSubdistricts = geo.filter((g) => g.level === 'subdistrict');
    const dopa = db.dopaPopulation || [];
    const facilities = db.healthFacilities || [];
    const t55 = db.t55 || db.t5_5 || [];
    const t56 = db.t56 || db.t5_6 || [];

    const subdistrictsInDistrict =
      local.districtCode === 'all'
        ? allSubdistricts
        : allSubdistricts.filter((s) => String(s.district_code) === String(local.districtCode));

    if (
      local.subdistrictTh !== 'all' &&
      !subdistrictsInDistrict.some((s) => s.subdistrict_th === local.subdistrictTh)
    ) {
      local.subdistrictTh = 'all';
    }

    const q = local.search.trim().toLowerCase();

    // Filter facilities
    const filteredFacilities = facilities.filter((f) => {
      if (local.districtCode !== 'all' && String(f.district_code) !== String(local.districtCode)) return false;
      if (local.subdistrictTh !== 'all' && String(f.subdistrict_th) !== String(local.subdistrictTh)) return false;
      if (local.facilityType !== 'all' && String(f.facility_type) !== String(local.facilityType)) return false;
      if (q) {
        const hay = `${f.hcode} ${f.name_th} ${f.district_th} ${f.subdistrict_th} ${f.jurisdiction} ${f.service_level}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    // DOPA population map by subdistrict_code and district_code
    const dopaBySub = new Map(
      dopa.filter((d) => d.geo_level === 'subdistrict').map((d) => [String(d.subdistrict_code), d])
    );
    const dopaProvince = dopa.find((d) => d.geo_level === 'province');
    const dopaByDistrict = new Map(
      dopa.filter((d) => d.geo_level === 'district').map((d) => [String(d.district_code), d])
    );

    const filteredSubdistricts = subdistrictsInDistrict.filter((s) => {
      if (local.subdistrictTh !== 'all' && s.subdistrict_th !== local.subdistrictTh) return false;
      if (q) {
        const hay = `${s.geo_code} ${s.district_th} ${s.subdistrict_th} ${s.subdistrict_en}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    // Summary stats for selected area (District or Province)
    const selectedDistrict = districts.find((d) => String(d.district_code) === String(local.districtCode));
    const areaTitle = selectedDistrict ? `${selectedDistrict.district_th} (รหัส ${selectedDistrict.district_code})` : 'ทั้งจังหวัดเพชรบูรณ์ (รหัส 67 · 11 อำเภอ)';

    const matchedT55 = selectedDistrict
      ? t55.filter((r) => r.district_th === selectedDistrict.district_th)
      : t55;
    const matchedT56 = selectedDistrict
      ? t56.filter((r) => r.district_th === selectedDistrict.district_th)
      : t56;

    const totalHph = matchedT55.reduce((s, r) => s + (num(r.subdistrict_hph) || 0), 0);
    const totalGovHosp = matchedT55.reduce((s, r) => s + (num(r.gov_hospital) || 0), 0);
    const totalPrivHosp = matchedT55.reduce((s, r) => s + (num(r.private_hospital) || 0), 0);
    const totalClinics = matchedT55.reduce((s, r) => s + (num(r.clinic) || 0), 0);
    const totalDoctors = matchedT56.reduce((s, r) => s + (num(r.doctors) || 0), 0);
    const totalNurses = matchedT56.reduce((s, r) => s + (num(r.nurses) || 0), 0);

    const bedsFramework = filteredFacilities.reduce((s, f) => s + (num(f.beds_framework) || 0), 0);
    const dopaPopDisplay = selectedDistrict
      ? dopaByDistrict.get(String(selectedDistrict.district_code))?.total
      : dopaProvince?.total;
    const dopaPopNote = selectedDistrict
      ? (dopaByDistrict.get(String(selectedDistrict.district_code))?.data_status === 'verified_partial'
          ? 'รวมเฉพาะตำบลที่นำเข้าแล้ว (ธ.ค. 68)'
          : dopaPopDisplay
          ? 'ทะเบียนราษฎร์ ธ.ค. 2568'
          : 'รอนำเข้า CSV จาก มท.')
      : 'ทะเบียนราษฎร์ ม.ค. 2568 (ช 490,543 / ญ 506,429)';

    const canonicalTypes = [
      'โรงพยาบาลทั่วไป',
      'โรงพยาบาลชุมชน',
      'รพ.สต.',
      'ศูนย์บริการสาธารณสุข',
      'โรงพยาบาลกระทรวงอื่น',
      'โรงพยาบาลเอกชน',
    ];
    const facilityTypes = [
      ...new Set([
        ...canonicalTypes,
        ...facilities.map((f) => f.facility_type).filter(Boolean),
        ...(local.facilityType && local.facilityType !== 'all' ? [local.facilityType] : []),
      ]),
    ];

    container.innerHTML = `
      <div class="page-intro">
        <div>
          <h2 style="font-size:1.45rem;">เจาะลึกพื้นที่และทะเบียนหน่วยบริการสุขภาพ (จังหวัด → อำเภอ → ตำบล → หน่วยบริการ)</h2>
          <p class="lead">บูรณาการข้อมูลฐานพื้นที่ 11 อำเภอ 117 ตำบล จากสำนักทะเบียนราษฎร์ มท. (#6) ร่วมกับทะเบียนหน่วยบริการ HCODE สธ. / กบรส. (#3) และทรัพยากรสาธารณสุข สป.สธ. (#2)</p>
        </div>
        <div class="toolbar-actions">
          <a href="${esc(DEFAULT_CONFIG.HCODE_DASHBOARD_URL)}" target="_blank" rel="noopener" class="btn btn-sm">เปิด hcode.moph.go.th/dashboard ↗</a>
          <button type="button" id="btn-area-export" class="btn btn-sm">ส่งออก CSV รายการที่กรอง</button>
        </div>
      </div>

      <div class="panel" style="margin-bottom:1.25rem;">
        <div class="panel-body">
          <div class="filter-bar">
            <div class="field">
              <label for="area-district-select">1. เลือกอำเภอ (11 อำเภอ)</label>
              <select id="area-district-select" class="field-select">
                <option value="all">ทุกอำเภอในจังหวัดเพชรบูรณ์ (11 อำเภอ)</option>
                ${districts
                  .map(
                    (d) =>
                      `<option value="${esc(d.district_code)}" ${String(d.district_code) === String(local.districtCode) ? 'selected' : ''}>${esc(d.district_code)} — ${esc(d.district_th)} (${d.subdistrict_count} ตำบล)</option>`
                  )
                  .join('')}
              </select>
            </div>

            <div class="field">
              <label for="area-subdistrict-select">2. เลือกตำบล (${subdistrictsInDistrict.length} ตำบล)</label>
              <select id="area-subdistrict-select" class="field-select">
                <option value="all">ทุกตำบลในพื้นที่ที่เลือก (${subdistrictsInDistrict.length} ตำบล)</option>
                ${subdistrictsInDistrict
                  .map(
                    (s) =>
                      `<option value="${esc(s.subdistrict_th)}" ${s.subdistrict_th === local.subdistrictTh ? 'selected' : ''}>${esc(s.geo_code)} — ต.${esc(s.subdistrict_th)}</option>`
                  )
                  .join('')}
              </select>
            </div>

            <div class="field">
              <label for="area-type-select">3. ประเภทหน่วยบริการ</label>
              <select id="area-type-select" class="field-select">
                <option value="all">ทุกประเภทหน่วยบริการ</option>
                ${facilityTypes
                  .map((t) => `<option value="${esc(t)}" ${t === local.facilityType ? 'selected' : ''}>${esc(t)}</option>`)
                  .join('')}
              </select>
            </div>

            <div class="field">
              <label for="area-search">4. ค้นหา HCODE / ชื่อหน่วยบริการ / ตำบล</label>
              <input id="area-search" type="search" class="field-input" value="${esc(local.search)}" placeholder="เช่น 10727, หล่มสัก, สะเดียง...">
            </div>
          </div>
        </div>
      </div>

      <div class="kpi-grid" aria-label="สรุปข้อมูลพื้นที่ที่เลือก">
        <article class="kpi-card">
          <div class="kpi-label"><span>พื้นที่ที่กำลังดู</span><span class="kpi-tag">GeoMaster</span></div>
          <div class="kpi-value" style="font-size:1.25rem;font-family:var(--font-sans);">${esc(areaTitle)}</div>
          <div class="kpi-sub">ครอบคลุม ${subdistrictsInDistrict.length} ตำบล</div>
        </article>
        <article class="kpi-card">
          <div class="kpi-label"><span>ประชากรทะเบียนราษฎร์</span><span class="kpi-tag">มท. #6</span></div>
          <div class="kpi-value">${dopaPopDisplay ? fmtInt(dopaPopDisplay) : '—'}</div>
          <div class="kpi-sub">${esc(dopaPopNote)}</div>
        </article>
        <article class="kpi-card">
          <div class="kpi-label"><span>หน่วยบริการในพื้นที่ (T-5.5)</span><span class="kpi-tag">สป.สธ. #2</span></div>
          <div class="kpi-value">${fmtInt(totalGovHosp + totalPrivHosp + totalHph + totalClinics)}</div>
          <div class="kpi-sub">รพ.รัฐ ${totalGovHosp} · เอกชน ${totalPrivHosp} · รพ.สต. ${totalHph} · คลินิก ${totalClinics}</div>
        </article>
        <article class="kpi-card">
          <div class="kpi-label"><span>กรอบเตียงผู้ป่วยใน (กบรส.)</span><span class="kpi-tag">กบรส. #3</span></div>
          <div class="kpi-value">${fmtInt(bedsFramework)}</div>
          <div class="kpi-sub">อ้างอิงทะเบียน รพ. (${filteredFacilities.length} หน่วยที่กรอง) · T-5.4 รวม 1,572 เตียง</div>
        </article>
        <article class="kpi-card">
          <div class="kpi-label"><span>แพทย์และพยาบาล (T-5.6)</span><span class="kpi-tag">กำลังคน</span></div>
          <div class="kpi-value">${fmtInt(totalDoctors + totalNurses)}</div>
          <div class="kpi-sub">แพทย์ ${fmtInt(totalDoctors)} คน · พยาบาล ${fmtInt(totalNurses)} คน</div>
        </article>
      </div>

      <div class="table-tabs-bar" role="tablist" aria-label="มุมมองข้อมูลพื้นที่">
        <button type="button" role="tab" class="tab-btn" data-area-tab="facilities" aria-selected="${local.activeTab === 'facilities' ? 'true' : 'false'}">
          ทะเบียนหน่วยบริการและเตียงผู้ป่วย กบรส. (${filteredFacilities.length} แห่ง)
        </button>
        <button type="button" role="tab" class="tab-btn" data-area-tab="subdistricts" aria-selected="${local.activeTab === 'subdistricts' ? 'true' : 'false'}">
          รายชื่อตำบลและประชากรทะเบียนราษฎร์ มท. (${filteredSubdistricts.length} ตำบล)
        </button>
      </div>

      <div class="panel">
        ${
          local.activeTab === 'facilities'
            ? renderFacilitiesTable(filteredFacilities)
            : renderSubdistrictsTable(filteredSubdistricts, dopaBySub, facilities)
        }
      </div>
    `;

    container.querySelector('#area-district-select').addEventListener('change', (e) => {
      local.districtCode = e.target.value;
      local.subdistrictTh = 'all';
      render();
    });

    container.querySelector('#area-subdistrict-select').addEventListener('change', (e) => {
      local.subdistrictTh = e.target.value;
      render();
    });

    container.querySelector('#area-type-select').addEventListener('change', (e) => {
      local.facilityType = e.target.value;
      render();
    });

    container.querySelector('#area-search').addEventListener('input', (e) => {
      local.search = e.target.value;
      render();
      const input = container.querySelector('#area-search');
      if (input) {
        input.focus();
        input.setSelectionRange(local.search.length, local.search.length);
      }
    });

    container.querySelectorAll('[data-area-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        local.activeTab = btn.dataset.areaTab;
        render();
      });
    });

    container.querySelector('#btn-area-export').addEventListener('click', () => {
      if (local.activeTab === 'facilities') {
        downloadCsv(
          `phetchabun_facilities_${local.districtCode}.csv`,
          ['HCODE', 'ชื่อหน่วยบริการ', 'ประเภท', 'ระดับบริการ', 'สังกัด', 'อำเภอ', 'ตำบล', 'เตียงกรอบ', 'เตียงเปิดจริง', 'สถานะ', 'หมายเหตุ'],
          filteredFacilities.map((f) => [
            f.hcode, f.name_th, f.facility_type, f.service_level, f.jurisdiction,
            f.district_th, f.subdistrict_th, f.beds_framework, f.beds_actual, f.status, f.notes,
          ])
        );
      } else {
        downloadCsv(
          `phetchabun_subdistricts_dopa_${local.districtCode}.csv`,
          ['รหัสตำบล', 'อำเภอ', 'ตำบล', 'Subdistrict', 'ประชากรทะเบียนราษฎร์ (ธ.ค. 2568)', 'สถานะข้อมูล'],
          filteredSubdistricts.map((s) => {
            const d = dopaBySub.get(String(s.geo_code));
            return [s.geo_code, s.district_th, s.subdistrict_th, s.subdistrict_en, d?.total ?? '', d?.data_status ?? 'pending_sync'];
          })
        );
      }
      showToast('ส่งออกไฟล์ CSV เรียบร้อยแล้ว');
    });
  }

  function renderFacilitiesTable(rows) {
    return `
      <div tabindex="0" role="region" aria-label="ทะเบียนหน่วยบริการสุขภาพและจำนวนเตียง" class="table-wrapper">
        <table class="stats-table">
          <caption>ทะเบียนหน่วยบริการสุขภาพและศักยภาพเตียง จังหวัดเพชรบูรณ์ (แหล่งข้อมูล #3 กบรส. — รองรับนำเข้า รพ.สต. ครบ 155 แห่งผ่าน CSV ในระบบหลังบ้าน)</caption>
          <thead>
            <tr>
              <th>รหัส 5 หลัก (HCODE)</th>
              <th>ชื่อหน่วยบริการสุขภาพ</th>
              <th>ประเภท</th>
              <th>ระดับบริการ</th>
              <th>สังกัด</th>
              <th>อำเภอ</th>
              <th>ตำบล</th>
              <th>เตียงตามกรอบ</th>
              <th>เตียงเปิดจริง</th>
              <th>สถานะ</th>
            </tr>
          </thead>
          <tbody>
            ${
              rows.length === 0
                ? '<tr><td colspan="10" style="text-align:center;padding:2rem;color:var(--ink-muted);">ไม่พบหน่วยบริการตามเงื่อนไขที่เลือก (สามารถเพิ่มหรือนำเข้า CSV เพิ่มเติมได้ที่ระบบหลังบ้าน)</td></tr>'
                : rows
                    .map(
                      (f) => `
                        <tr>
                          <th scope="row" style="font-family:var(--font-mono);min-width:100px;">${esc(f.hcode || '—')}</th>
                          <td><strong>${esc(f.name_th)}</strong>${f.notes ? `<span class="sub-en">${esc(f.notes)}</span>` : ''}</td>
                          <td>${esc(f.facility_type)}</td>
                          <td style="text-align:center;"><span class="badge-level">${esc(f.service_level || '—')}</span></td>
                          <td>${esc(f.jurisdiction)}</td>
                          <td>${esc(f.district_th)}</td>
                          <td>ต.${esc(f.subdistrict_th || '—')}</td>
                          <td class="num">${f.beds_framework !== '' && f.beds_framework !== null ? fmtInt(f.beds_framework) : '—'}</td>
                          <td class="num">${f.beds_actual !== '' && f.beds_actual !== null ? fmtInt(f.beds_actual) : '—'}</td>
                          <td style="text-align:center;"><span class="pill-status ok">${esc(f.status || 'เปิดบริการ')}</span></td>
                        </tr>
                      `
                    )
                    .join('')
            }
          </tbody>
        </table>
      </div>
    `;
  }

  function renderSubdistrictsTable(subdistricts, dopaBySub, facilities) {
    return `
      <div tabindex="0" role="region" aria-label="รายชื่อตำบลและประชากรทะเบียนราษฎร์" class="table-wrapper">
        <table class="stats-table">
          <caption>ฐานรหัสพื้นที่จังหวัดเพชรบูรณ์ (11 อำเภอ 117 ตำบล) และสถิติประชากรจากสำนักทะเบียนราษฎร์ กระทรวงมหาดไทย (แหล่งข้อมูล #6)</caption>
          <thead>
            <tr>
              <th>รหัสตำบล (มท.)</th>
              <th>ตำบล (ไทย / EN)</th>
              <th>อำเภอ</th>
              <th>ประชากรทะเบียนราษฎร์ (ธ.ค. 2568)</th>
              <th>หน่วยบริการในทะเบียน</th>
              <th>สถานะข้อมูล มท.</th>
            </tr>
          </thead>
          <tbody>
            ${subdistricts
              .map((s) => {
                const d = dopaBySub.get(String(s.geo_code));
                const unitCount = facilities.filter(
                  (f) => String(f.district_code) === String(s.district_code) && f.subdistrict_th === s.subdistrict_th
                ).length;
                const badge =
                  d && d.total
                    ? '<span class="pill-status ok">นำเข้าแล้ว (ธ.ค. 68)</span>'
                    : '<span class="pill-status warn">รอนำเข้า CSV มท.</span>';
                return `
                  <tr>
                    <th scope="row" style="font-family:var(--font-mono);min-width:110px;">${esc(s.geo_code)}</th>
                    <td><strong>ต.${esc(s.subdistrict_th)}</strong><span class="sub-en">${esc(s.subdistrict_en)}</span></td>
                    <td>${esc(s.district_th)}</td>
                    <td class="num">${d && d.total ? fmtInt(d.total) : '—'}</td>
                    <td class="num">${unitCount > 0 ? `${unitCount} แห่ง` : '—'}</td>
                    <td style="text-align:center;">${badge}</td>
                  </tr>
                `;
              })
              .join('')}
          </tbody>
        </table>
      </div>
    `;
  }

  function setFilter({ districtCode = 'all', facilityType = 'all', activeTab = 'facilities' } = {}) {
    local.districtCode = districtCode && districtCode !== 'ALL' ? String(districtCode) : 'all';
    local.subdistrictTh = 'all';
    local.facilityType = facilityType || 'all';
    local.search = '';
    local.activeTab = activeTab;
  }

  return { render, setFilter };
}
