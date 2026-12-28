/**
 * Area & Health Facility Explorer (Province 67 -> 11 Districts -> 117 Sub-districts -> Health Units -> Facility Drill-Down)
 * Integrates:
 * - Source #3: กบรส. & HCODE สธ. (5-digit HCODE + New 9-digit HCODE9 & Bed Capacity Registry)
 * - Source #4: กลุ่มงานพัฒนายุทธศาสตร์สาธารณสุข (District Health Situation & Demographics)
 * - Source #6: สำนักทะเบียนราษฎร์ มท. (DOPA District & Sub-district Population)
 * - Source #2: สป.สธ. (T-5.5 Facilities & T-5.6 Personnel by District)
 */
import { fmtInt, fmtDec, num } from './calculations.js';
import { DEFAULT_CONFIG, formatHcode5, deriveHcode9, describeHcode9 } from './config.js';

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
    selectedHcode: '', // '' | hcode string for Facility Drill-Down
    search: '',
    activeTab: 'facilities', // 'facilities' | 'subdistricts'
  };

  function enrichFacility(f) {
    const hc5 = formatHcode5(f.hcode);
    return {
      ...f,
      hcode: hc5,
      hcode9: deriveHcode9(hc5, f.facility_type, f.jurisdiction, f.hcode9),
    };
  }

  function render() {
    if (!container) return;
    const { db } = getState();
    if (!db) return;

    const geo = db.geoMaster || [];
    const districts = geo.filter((g) => g.level === 'district');
    const allSubdistricts = geo.filter((g) => g.level === 'subdistrict');
    const dopa = db.dopaPopulation || [];
    const facilities = (db.healthFacilities || []).map(enrichFacility);
    const t55 = db.t55 || db.t5_5 || [];
    const t56 = db.t56 || db.t5_6 || [];
    const stratDistricts = db.strategicSituation?.byYear?.['2569']?.districts || db.strategicSituation?.districts || [];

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

    // Filter facilities (supports searching both 5-digit HCODE and new 9-digit HCODE9)
    const filteredFacilities = facilities.filter((f) => {
      if (local.districtCode !== 'all' && String(f.district_code) !== String(local.districtCode)) return false;
      if (local.subdistrictTh !== 'all' && String(f.subdistrict_th) !== String(local.subdistrictTh)) return false;
      if (local.facilityType !== 'all' && String(f.facility_type) !== String(local.facilityType)) return false;
      if (q) {
        const hay = `${f.hcode} ${f.hcode9} ${f.name_th} ${f.district_th} ${f.subdistrict_th} ${f.jurisdiction} ${f.service_level}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    // Resolve currently selected facility for Drill-Down Inspector
    const selectedFacility = local.selectedHcode
      ? facilities.find((f) => String(f.hcode) === String(local.selectedHcode) || String(f.hcode9) === String(local.selectedHcode)) || null
      : null;

    // DOPA population maps
    const dopaBySub = new Map(
      dopa.filter((d) => d.geo_level === 'subdistrict').map((d) => [String(d.subdistrict_code), d])
    );
    const dopaBySubName = new Map(
      dopa.filter((d) => d.geo_level === 'subdistrict').map((d) => [`${d.district_code}-${d.subdistrict_th}`, d])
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
          ? 'ทะเบียนราษฎร์ (DOPA)'
          : 'รอนำเข้า CSV จาก มท.')
      : 'ทะเบียนราษฎร์ จ.เพชรบูรณ์ (DOPA)';

    const canonicalTypes = [
      'สำนักงานสาธารณสุขจังหวัด',
      'สำนักงานสาธารณสุขอำเภอ',
      'โรงพยาบาลทั่วไป',
      'โรงพยาบาลชุมชน',
      'รพ.สต.',
      'สอน.',
      'สสช.',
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
          <h2 style="font-size:1.45rem;">เจาะลึกพื้นที่และทะเบียนหน่วยบริการสุขภาพ (จังหวัด → อำเภอ → ตำบล → สถานบริการ)</h2>
          <p class="lead">บูรณาการข้อมูลฐานพื้นที่ 11 อำเภอ 117 ตำบล จากสำนักทะเบียนราษฎร์ มท. (#6) ร่วมกับทะเบียนรหัสสถานบริการ 5 หลัก &amp; 9 หลักใหม่ (HCODE สธ. / กบรส. #3) และทรัพยากรสาธารณสุข สป.สธ. (#2)</p>
        </div>
        <div class="toolbar-actions">
          <a href="${esc(DEFAULT_CONFIG.HCODE_DASHBOARD_URL)}" target="_blank" rel="noopener noreferrer" class="btn btn-sm">เปิด hcode.moph.go.th/dashboard ↗</a>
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
              <label for="area-facility-select">4. เลือกสถานบริการ (Drill-down ดูข้อมูลละเอียด)</label>
              <select id="area-facility-select" class="field-select">
                <option value="">— เลือกสถานบริการเพื่อเจาะลึก (${filteredFacilities.length} แห่ง) —</option>
                ${filteredFacilities
                  .map(
                    (f) =>
                      `<option value="${esc(f.hcode)}" ${String(f.hcode) === String(local.selectedHcode) ? 'selected' : ''}>${esc(f.hcode9 || f.hcode)} (${esc(f.hcode)}) — ${esc(f.name_th)}</option>`
                  )
                  .join('')}
              </select>
            </div>

            <div class="field">
              <label for="area-search">5. ค้นหารหัส 5 หลัก / 9 หลักใหม่ / ชื่อหน่วยบริการ</label>
              <input id="area-search" type="search" class="field-input" value="${esc(local.search)}" placeholder="เช่น 10727, EA0010727, GA0007711, หล่มสัก...">
            </div>
          </div>
        </div>
      </div>

      ${
        selectedFacility
          ? renderFacilityDrilldown({
              facility: selectedFacility,
              allFacilities: facilities,
              filteredFacilities,
              dopaByDistrict,
              dopaBySubName,
              stratDistricts,
              t55,
              t56,
            })
          : ''
      }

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
          ทะเบียนหน่วยบริการ HCODE 5 &amp; 9 หลัก (${filteredFacilities.length} แห่ง)
        </button>
        <button type="button" role="tab" class="tab-btn" data-area-tab="subdistricts" aria-selected="${local.activeTab === 'subdistricts' ? 'true' : 'false'}">
          รายชื่อตำบลและประชากรทะเบียนราษฎร์ มท. (${filteredSubdistricts.length} ตำบล)
        </button>
      </div>

      <div class="panel">
        ${
          local.activeTab === 'facilities'
            ? renderFacilitiesTable(filteredFacilities, local.selectedHcode)
            : renderSubdistrictsTable(filteredSubdistricts, dopaBySub, facilities)
        }
      </div>
    `;

    // Bind filter controls
    container.querySelector('#area-district-select').addEventListener('change', (e) => {
      local.districtCode = e.target.value;
      local.subdistrictTh = 'all';
      local.selectedHcode = '';
      render();
    });

    container.querySelector('#area-subdistrict-select').addEventListener('change', (e) => {
      local.subdistrictTh = e.target.value;
      local.selectedHcode = '';
      render();
    });

    container.querySelector('#area-type-select').addEventListener('change', (e) => {
      local.facilityType = e.target.value;
      local.selectedHcode = '';
      render();
    });

    container.querySelector('#area-facility-select').addEventListener('change', (e) => {
      local.selectedHcode = e.target.value;
      local.activeTab = 'facilities';
      render();
      if (local.selectedHcode) {
        container.querySelector('#facility-drilldown-panel')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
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

    // Click row or drill-down button to inspect a health facility
    container.querySelectorAll('[data-drill-hcode]').forEach((el) => {
      el.addEventListener('click', () => {
        const hc = el.dataset.drillHcode || '';
        if (!hc) return;
        local.selectedHcode = hc;
        local.activeTab = 'facilities';
        render();
        container.querySelector('#facility-drilldown-panel')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
    });

    // Drill-down panel internal controls
    container.querySelector('#btn-close-drilldown')?.addEventListener('click', () => {
      local.selectedHcode = '';
      render();
    });

    container.querySelector('#btn-bc-province')?.addEventListener('click', () => {
      local.districtCode = 'all';
      local.subdistrictTh = 'all';
      local.facilityType = 'all';
      local.selectedHcode = '';
      render();
    });

    container.querySelector('#btn-bc-district')?.addEventListener('click', (e) => {
      local.districtCode = e.currentTarget.dataset.dcode || 'all';
      local.subdistrictTh = 'all';
      local.facilityType = 'all';
      local.selectedHcode = '';
      render();
    });

    container.querySelector('#btn-bc-subdistrict')?.addEventListener('click', (e) => {
      local.districtCode = e.currentTarget.dataset.dcode || 'all';
      local.subdistrictTh = e.currentTarget.dataset.subth || 'all';
      local.facilityType = 'all';
      local.selectedHcode = '';
      render();
    });

    container.querySelector('#btn-copy-hcode9')?.addEventListener('click', async (e) => {
      const code = e.currentTarget.dataset.code || '';
      if (!code) return;
      try {
        await navigator.clipboard.writeText(code);
        showToast(`คัดลอกรหัสสถานบริการ 9 หลัก (${code}) แล้ว`);
      } catch {
        showToast(`รหัส 9 หลักใหม่: ${code}`);
      }
    });

    container.querySelector('#btn-export-single-fac')?.addEventListener('click', () => {
      if (!selectedFacility) return;
      const meta9 = describeHcode9(selectedFacility.hcode9, selectedFacility.hcode);
      downloadCsv(
        `facility_${selectedFacility.hcode}_${selectedFacility.hcode9 || 'hcode'}.csv`,
        ['รหัส 5 หลัก (HCODE)', 'รหัส 9 หลักใหม่ (HCODE9)', 'รหัส 9 หลักเดิม', 'กลุ่มรหัส สธ. 2568', 'ชื่อหน่วยบริการ', 'ประเภท', 'ระดับบริการ', 'สังกัด', 'รหัสอำเภอ', 'อำเภอ', 'ตำบล', 'เตียงตามกรอบ', 'เตียงเปิดจริง', 'สถานะ', 'ปีข้อมูล', 'หมายเหตุ'],
        [[
          selectedFacility.hcode,
          selectedFacility.hcode9,
          meta9.old9,
          meta9.groupLabel,
          selectedFacility.name_th,
          selectedFacility.facility_type,
          selectedFacility.service_level,
          selectedFacility.jurisdiction,
          selectedFacility.district_code,
          selectedFacility.district_th,
          selectedFacility.subdistrict_th,
          selectedFacility.beds_framework,
          selectedFacility.beds_actual,
          selectedFacility.status,
          selectedFacility.updated_year,
          selectedFacility.notes,
        ]]
      );
      showToast(`ส่งออกข้อมูล ${selectedFacility.name_th} เรียบร้อยแล้ว`);
    });

    container.querySelector('#btn-area-export').addEventListener('click', () => {
      if (local.activeTab === 'facilities') {
        downloadCsv(
          `phetchabun_facilities_hcode9_${local.districtCode}.csv`,
          ['HCODE_5', 'HCODE_9_NEW', 'ชื่อหน่วยบริการ', 'ประเภท', 'ระดับบริการ', 'สังกัด', 'รหัสอำเภอ', 'อำเภอ', 'ตำบล', 'เตียงกรอบ', 'เตียงเปิดจริง', 'สถานะ', 'หมายเหตุ'],
          filteredFacilities.map((f) => [
            f.hcode, f.hcode9, f.name_th, f.facility_type, f.service_level, f.jurisdiction,
            f.district_code, f.district_th, f.subdistrict_th, f.beds_framework, f.beds_actual, f.status, f.notes,
          ])
        );
      } else {
        downloadCsv(
          `phetchabun_subdistricts_dopa_${local.districtCode}.csv`,
          ['รหัสตำบล', 'อำเภอ', 'ตำบล', 'Subdistrict', 'ประชากรทะเบียนราษฎร์ (DOPA)', 'สถานะข้อมูล'],
          filteredSubdistricts.map((s) => {
            const d = dopaBySub.get(String(s.geo_code));
            return [s.geo_code, s.district_th, s.subdistrict_th, s.subdistrict_en, d?.total ?? '', d?.data_status ?? 'pending_sync'];
          })
        );
      }
      showToast('ส่งออกไฟล์ CSV เรียบร้อยแล้ว');
    });
  }

  function renderFacilityDrilldown({
    facility,
    allFacilities,
    filteredFacilities,
    dopaByDistrict,
    dopaBySubName,
    stratDistricts,
    t55,
    t56,
  }) {
    const meta9 = describeHcode9(facility.hcode9, facility.hcode);
    const navPool = filteredFacilities.some((x) => x.hcode === facility.hcode) ? filteredFacilities : allFacilities;
    const curIdx = navPool.findIndex((x) => x.hcode === facility.hcode);
    const prevFac = curIdx > 0 ? navPool[curIdx - 1] : null;
    const nextFac = curIdx >= 0 && curIdx < navPool.length - 1 ? navPool[curIdx + 1] : null;

    const distDopa = dopaByDistrict.get(String(facility.district_code));
    const subDopa = dopaBySubName.get(`${facility.district_code}-${facility.subdistrict_th}`);
    const stratDist = stratDistricts.find((d) => String(d.district_code) === String(facility.district_code));
    const distT55 = t55.find((r) => r.district_th === facility.district_th);
    const distT56 = t56.find((r) => r.district_th === facility.district_th);

    const bedsFw = num(facility.beds_framework);
    const bedsAct = num(facility.beds_actual);
    const bedRatio = bedsFw && bedsAct ? `${((bedsAct * 100) / bedsFw).toFixed(1)}% ของกรอบ` : '';

    // District network: Admin Offices (สสจ./สสอ.) + Host Hospital(s) + sibling facilities in the same subdistrict & district
    const sameDistrictUnits = allFacilities.filter((u) => String(u.district_code) === String(facility.district_code));
    const districtAdminOffices = sameDistrictUnits.filter(
      (u) => u.facility_type === 'สำนักงานสาธารณสุขจังหวัด' || u.facility_type === 'สำนักงานสาธารณสุขอำเภอ'
    );
    const hostHospitals = sameDistrictUnits.filter(
      (u) => u.facility_type === 'โรงพยาบาลทั่วไป' || u.facility_type === 'โรงพยาบาลชุมชน'
    );
    const sameSubdistrictUnits = sameDistrictUnits.filter(
      (u) =>
        u.subdistrict_th &&
        u.subdistrict_th === facility.subdistrict_th &&
        u.hcode !== facility.hcode &&
        !districtAdminOffices.some((a) => a.hcode === u.hcode) &&
        !hostHospitals.some((h) => h.hcode === u.hcode)
    );
    const otherDistrictUnits = sameDistrictUnits.filter(
      (u) =>
        u.hcode !== facility.hcode &&
        !districtAdminOffices.some((a) => a.hcode === u.hcode) &&
        !hostHospitals.some((h) => h.hcode === u.hcode) &&
        !sameSubdistrictUnits.some((s) => s.hcode === u.hcode)
    );

    return `
      <section id="facility-drilldown-panel" class="fac-drilldown-card" aria-label="รายละเอียดเจาะลึกสถานบริการที่เลือก">
        <div class="fac-drilldown-head">
          <nav class="fac-breadcrumbs" aria-label="เส้นทางเจาะลึกพื้นที่">
            <button type="button" id="btn-bc-province">จังหวัดเพชรบูรณ์ (67)</button>
            <span>›</span>
            <button type="button" id="btn-bc-district" data-dcode="${esc(facility.district_code)}">${esc(facility.district_th || 'ไม่ระบุอำเภอ')}</button>
            ${
              facility.subdistrict_th
                ? `<span>›</span><button type="button" id="btn-bc-subdistrict" data-dcode="${esc(facility.district_code)}" data-subth="${esc(facility.subdistrict_th)}">ต.${esc(facility.subdistrict_th)}</button>`
                : ''
            }
            <span>›</span>
            <strong style="color:#ffffff;">${esc(facility.name_th)}</strong>
          </nav>

          <div class="fac-drilldown-title-row">
            <div>
              <h3 style="margin:0;font-size:1.25rem;color:#ffffff;">${esc(facility.name_th)}</h3>
              <div class="fac-drilldown-codes">
                <span class="fac-code-tag accent" title="รหัสหน่วยงานบริการสุขภาพ 9 หลักรูปแบบใหม่ (สธ. 2568)">รหัส 9 หลักใหม่: ${esc(facility.hcode9 || '—')}</span>
                <span class="fac-code-tag" title="รหัสสถานบริการ 5 หลักเดิม">รหัส 5 หลัก: ${esc(facility.hcode || '—')}</span>
                ${meta9.old9 ? `<span class="fac-code-tag" style="opacity:0.86;">9 หลักเดิม: ${esc(meta9.old9)}</span>` : ''}
                <span class="fac-code-tag" style="font-family:var(--font-sans);font-weight:600;">${esc(facility.facility_type)} · ระดับ ${esc(facility.service_level || '—')}</span>
              </div>
            </div>

            <div class="toolbar-actions">
              ${prevFac ? `<button type="button" class="btn btn-sm" data-drill-hcode="${esc(prevFac.hcode)}" title="${esc(prevFac.name_th)}">◀ ก่อนหน้า</button>` : ''}
              ${nextFac ? `<button type="button" class="btn btn-sm" data-drill-hcode="${esc(nextFac.hcode)}" title="${esc(nextFac.name_th)}">ถัดไป ▶</button>` : ''}
              <button type="button" id="btn-copy-hcode9" class="btn btn-sm" data-code="${esc(facility.hcode9 || facility.hcode)}">คัดลอกรหัส 9 หลัก</button>
              <a href="${esc(DEFAULT_CONFIG.HCODE_CODE_SEARCH_URL)}" target="_blank" rel="noopener noreferrer" class="btn btn-sm">ตรวจสอบ HCODE สธ. ↗</a>
              <button type="button" id="btn-export-single-fac" class="btn btn-sm">ส่งออก CSV</button>
              <button type="button" id="btn-close-drilldown" class="btn btn-sm btn-danger">✕ ปิด</button>
            </div>
          </div>
        </div>

        <div class="fac-drilldown-body">
          <div class="fac-detail-grid">
            <!-- Box 1: HCODE Identity -->
            <div class="fac-info-box">
              <h4>1. ทะเบียนรหัสสถานบริการ (HCODE สธ. 2568)</h4>
              <dl class="fac-kv-list">
                <dt>รหัส 9 หลักใหม่</dt>
                <dd style="font-family:var(--font-mono);color:var(--brand);">${esc(facility.hcode9 || '—')}</dd>
                <dt>กลุ่มอักขระนำหน้า</dt>
                <dd>${meta9.valid ? `<strong>${esc(meta9.prefix)}</strong> — ${esc(meta9.groupLabel)}` : '—'}</dd>
                <dt>รหัส 5 หลักเดิม</dt>
                <dd style="font-family:var(--font-mono);">${esc(facility.hcode || '—')}</dd>
                <dt>ประเภท / ระดับ</dt>
                <dd>${esc(facility.facility_type)} (${esc(facility.service_level || '—')})</dd>
                <dt>สังกัดหน่วยงาน</dt>
                <dd>${esc(facility.jurisdiction || '—')}</dd>
                <dt>สถานะบริการ</dt>
                <dd><span class="pill-status ok">${esc(facility.status || 'เปิดบริการ')}</span></dd>
                <dt>ปีอัปเดตข้อมูล</dt>
                <dd>พ.ศ. ${esc(facility.updated_year || '2569')}</dd>
              </dl>
              ${facility.notes ? `<p style="margin:0.55rem 0 0;font-size:0.78rem;color:var(--ink-muted);"><strong>หมายเหตุ:</strong> ${esc(facility.notes)}</p>` : ''}
            </div>

            <!-- Box 2: Location, Beds & Catchment Population -->
            <div class="fac-info-box">
              <h4>2. ที่ตั้ง ศักยภาพเตียง &amp; ประชากรในพื้นที่</h4>
              <dl class="fac-kv-list">
                <dt>ที่ตั้งตำบล / อำเภอ</dt>
                <dd>ต.${esc(facility.subdistrict_th || '—')} · ${esc(facility.district_th || '—')}</dd>
                <dt>รหัสอำเภอ / เขตสุขภาพ</dt>
                <dd style="font-family:var(--font-mono);">${esc(facility.district_code || '—')} · จ.67 · เขต 2</dd>
                <dt>เตียงตามกรอบ (กบรส.)</dt>
                <dd>${bedsFw !== null ? `${fmtInt(bedsFw)} เตียง` : '— (หน่วยปฐมภูมิ / ไม่ระบุ)'}</dd>
                <dt>เตียงเปิดรับจริง</dt>
                <dd>${bedsAct !== null ? `${fmtInt(bedsAct)} เตียง${bedRatio ? ` (${bedRatio})` : ''}` : '—'}</dd>
                <dt>ประชากรตำบล (มท. #6)</dt>
                <dd>${subDopa?.total ? `${fmtInt(subDopa.total)} คน` : 'รอนำเข้ารายตำบล'}</dd>
                <dt>ประชากรอำเภอ DOPA</dt>
                <dd>${stratDist?.pop_dopa ? `${fmtInt(stratDist.pop_dopa)} คน` : distDopa?.total ? `${fmtInt(distDopa.total)} คน` : '—'}</dd>
                <dt>ประชากรอาศัยจริง HDC</dt>
                <dd>${stratDist?.pop_hdc ? `${fmtInt(stratDist.pop_hdc)} คน` : '—'}</dd>
              </dl>
            </div>

            <!-- Box 3: District Health & Resource Context -->
            <div class="fac-info-box">
              <h4>3. สถานการณ์สุขภาพ &amp; ทรัพยากร ${esc(facility.district_th || 'อำเภอ')}</h4>
              <dl class="fac-kv-list">
                <dt>สัดส่วนผู้สูงอายุ 60+</dt>
                <dd>${stratDist?.aging_pct !== undefined ? `${fmtDec(stratDist.aging_pct)}%` : '—'}</dd>
                <dt>เบาหวานคุมได้ HbA1c &lt;7%</dt>
                <dd style="${stratDist && stratDist.dm_control_pct < 40 ? 'color:var(--accent-death);' : 'color:var(--brand);'}">${stratDist?.dm_control_pct !== undefined ? `${fmtDec(stratDist.dm_control_pct)}%` : '—'}</dd>
                <dt>ความดันคุมได้ &lt;140/90</dt>
                <dd style="${stratDist && stratDist.ht_control_pct < 50 ? 'color:var(--accent-death);' : 'color:var(--brand);'}">${stratDist?.ht_control_pct !== undefined ? `${fmtDec(stratDist.ht_control_pct)}%` : '—'}</dd>
                <dt>ป่วย PM2.5 / ตาย MVA</dt>
                <dd>${stratDist ? `${fmtDec(stratDist.pm25_rate)} / ${fmtDec(stratDist.mva_fatality_rate)} ต่อแสน` : '—'}</dd>
                <dt>ผู้สูงอายุ ADL (ติดบ้าน/เตียง)</dt>
                <dd>${stratDist ? `${fmtInt(stratDist.adl_home)} / ${fmtInt(stratDist.adl_bed)} ราย` : '—'}</dd>
                <dt>บุคลากรในอำเภอ (T-5.6)</dt>
                <dd>${distT56 ? `แพทย์ ${fmtInt(distT56.doctors)} · พยาบาล ${fmtInt(distT56.nurses)} คน` : '—'}</dd>
                <dt>เครือข่ายในอำเภอ</dt>
                <dd>${sameDistrictUnits.length} หน่วยบริการ${distT55 ? ` (คลินิก ${fmtInt(distT55.clinic)})` : ''}</dd>
              </dl>
            </div>
          </div>

          <!-- Network Switcher (สสจ./สสอ. + Host Hospital + Sibling Units in Same District) -->
          <div class="fac-network-strip">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:0.5rem;flex-wrap:wrap;">
              <strong style="font-size:0.86rem;color:var(--ink-primary);">เครือข่ายหน่วยบริการใน${esc(facility.district_th || 'อำเภอเดียวกัน')} (${sameDistrictUnits.length} แห่ง) — คลิกสลับดูข้อมูลได้ทันที</strong>
              <span style="font-size:0.76rem;color:var(--ink-muted);">🏛️ สสจ./สสอ. · 🏥 รพ.แม่ข่าย (CUP) · 📍 ตำบลเดียวกัน</span>
            </div>
            <div class="fac-network-chips">
              ${districtAdminOffices
                .map(
                  (a) =>
                    `<button type="button" class="fac-net-chip ${a.hcode === facility.hcode ? 'current' : 'admin-office'}" data-drill-hcode="${esc(a.hcode)}">🏛️ ${esc(a.name_th.replace('สำนักงานสาธารณสุขจังหวัด', 'สสจ.').replace('สำนักงานสาธารณสุขอำเภอ', 'สสอ.'))} (${esc(a.hcode9)})</button>`
                )
                .join('')}
              ${hostHospitals
                .map(
                  (h) =>
                    `<button type="button" class="fac-net-chip ${h.hcode === facility.hcode ? 'current' : 'host'}" data-drill-hcode="${esc(h.hcode)}">🏥 ${esc(h.name_th)} (${esc(h.hcode9)})</button>`
                )
                .join('')}
              ${sameSubdistrictUnits
                .map(
                  (s) =>
                    `<button type="button" class="fac-net-chip" data-drill-hcode="${esc(s.hcode)}" title="อยู่ใน ต.${esc(s.subdistrict_th)} เดียวกัน">📍 ${esc(s.name_th)} (${esc(s.hcode)})</button>`
                )
                .join('')}
              ${otherDistrictUnits
                .slice(0, 14)
                .map(
                  (u) =>
                    `<button type="button" class="fac-net-chip" data-drill-hcode="${esc(u.hcode)}">${esc(u.name_th.replace('โรงพยาบาลส่งเสริมสุขภาพตำบล', 'รพ.สต.'))} (${esc(u.hcode)})</button>`
                )
                .join('')}
              ${
                otherDistrictUnits.length > 14
                  ? `<span style="font-size:0.78rem;color:var(--ink-muted);align-self:center;padding-left:0.25rem;">และอีก ${otherDistrictUnits.length - 14} แห่งในตารางด้านล่าง</span>`
                  : ''
              }
            </div>
          </div>
        </div>
      </section>
    `;
  }

  function renderFacilitiesTable(rows, selectedHcode) {
    return `
      <div tabindex="0" role="region" aria-label="ทะเบียนหน่วยบริการสุขภาพและจำนวนเตียง" class="table-wrapper">
        <table class="stats-table">
          <caption>ทะเบียนหน่วยบริการสุขภาพ รหัส 5 หลัก &amp; 9 หลักใหม่ (HCODE สธ. 2568 / กบรส.) จังหวัดเพชรบูรณ์ — คลิกแถวใดก็ได้เพื่อ Drill-down ดูรายละเอียดสถานบริการ</caption>
          <thead>
            <tr>
              <th>รหัส 5 หลัก</th>
              <th>รหัส 9 หลักใหม่ (HCODE9)</th>
              <th>ชื่อหน่วยบริการสุขภาพ</th>
              <th>ประเภท</th>
              <th>ระดับบริการ</th>
              <th>สังกัด</th>
              <th>อำเภอ</th>
              <th>ตำบล</th>
              <th>เตียงกรอบ</th>
              <th>เตียงจริง</th>
              <th>สถานะ</th>
              <th>เจาะลึก</th>
            </tr>
          </thead>
          <tbody>
            ${
              rows.length === 0
                ? '<tr><td colspan="12" style="text-align:center;padding:2rem;color:var(--ink-muted);">ไม่พบหน่วยบริการตามเงื่อนไขที่เลือก (สามารถเพิ่มหรือนำเข้าจาก HCODE ได้ที่ระบบหลังบ้าน)</td></tr>'
                : rows
                    .map((f) => {
                      const isSelected = selectedHcode && String(f.hcode) === String(selectedHcode);
                      return `
                        <tr class="clickable-row ${isSelected ? 'row-selected' : ''}" data-drill-hcode="${esc(f.hcode)}">
                          <th scope="row" style="font-family:var(--font-mono);min-width:86px;">${esc(f.hcode || '—')}</th>
                          <td><span class="hcode9-pill">${esc(f.hcode9 || '—')}</span></td>
                          <td><strong>${esc(f.name_th)}</strong>${f.notes ? `<span class="sub-en">${esc(f.notes)}</span>` : ''}</td>
                          <td>${esc(f.facility_type)}</td>
                          <td style="text-align:center;"><span class="badge-level">${esc(f.service_level || '—')}</span></td>
                          <td>${esc(f.jurisdiction)}</td>
                          <td>${esc(f.district_th)}</td>
                          <td>ต.${esc(f.subdistrict_th || '—')}</td>
                          <td class="num">${f.beds_framework !== '' && f.beds_framework !== null ? fmtInt(f.beds_framework) : '—'}</td>
                          <td class="num">${f.beds_actual !== '' && f.beds_actual !== null ? fmtInt(f.beds_actual) : '—'}</td>
                          <td style="text-align:center;"><span class="pill-status ok">${esc(f.status || 'เปิดบริการ')}</span></td>
                          <td style="text-align:center;"><button type="button" class="btn btn-sm" data-drill-hcode="${esc(f.hcode)}">ดูข้อมูล ▸</button></td>
                        </tr>
                      `;
                    })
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
              <th>ประชากรทะเบียนราษฎร์ (DOPA)</th>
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
                    ? '<span class="pill-status ok">นำเข้าแล้ว</span>'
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

  function setFilter({ districtCode = 'all', facilityType = 'all', selectedHcode = '', activeTab = 'facilities' } = {}) {
    local.districtCode = districtCode && districtCode !== 'ALL' ? String(districtCode) : 'all';
    local.subdistrictTh = 'all';
    local.facilityType = facilityType || 'all';
    local.selectedHcode = selectedHcode ? String(selectedHcode) : '';
    local.search = '';
    local.activeTab = activeTab;
  }

  return { render, setFilter };
}
