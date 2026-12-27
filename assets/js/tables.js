/**
 * Official Bilingual Statistical Table Renderer (T-1.5 to T-7.2) + CSV/JSON Exporter
 */
import { TABLE_META, DEFAULT_CONFIG } from './config.js';
import {
  computeT15,
  computeT53,
  computeT55,
  computeT56,
  computeT72,
  fmtInt,
  fmtDec,
  num,
} from './calculations.js';

function esc(val) {
  return String(val ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

function label(th, en, langMode) {
  if (langMode === 'en') return esc(en);
  if (langMode === 'th') return esc(th);
  return `${esc(th)}<span class="sub-en">${esc(en)}</span>`;
}

function renderFootnotes(meta, langMode) {
  const notes = langMode === 'en' ? meta.footnotesEn : meta.footnotesTh;
  const source =
    langMode === 'en'
      ? `Source: ${DEFAULT_CONFIG.AGENCY_EN}`
      : langMode === 'th'
      ? `ที่มา: ${DEFAULT_CONFIG.AGENCY_TH}`
      : `ที่มา: ${DEFAULT_CONFIG.AGENCY_TH} | Source: ${DEFAULT_CONFIG.AGENCY_EN}`;

  return `
    <div class="table-footnotes">
      ${notes.map((n) => `<div>${esc(n)}</div>`).join('')}
      <div class="table-source">${esc(source)}</div>
    </div>
  `;
}

function renderReportHeader(meta, langMode, extraBadge = '') {
  return `
    <div class="report-header-block">
      <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:0.75rem;flex-wrap:wrap;">
        <div>
          ${langMode !== 'en' ? `<div class="report-title-th">${esc(meta.titleTh)}</div>` : ''}
          ${langMode !== 'th' ? `<div class="report-title-en">${esc(meta.titleEn)}</div>` : ''}
        </div>
        ${extraBadge}
      </div>
    </div>
  `;
}

/**
 * Render selected statistical table into target container
 */
export function renderStatisticalTable(container, tableKey, db, popMap, options = {}) {
  const { langMode = 'bilingual', calcMode = 'auto', search = '', yearFilter = 'all' } = options;
  const q = search.trim().toLowerCase();
  const meta = TABLE_META[tableKey];
  if (!meta || !container) return;

  let html = '';

  if (tableKey === 't1_5') {
    const rows = computeT15(db.t1_5, popMap, calcMode).filter(
      (r) => !q || String(r.year_be).includes(q) || String(r.year_ce).includes(q)
    );
    const captionId = 'cap-t15';
    html = `
      ${renderReportHeader(meta, langMode)}
      <div tabindex="0" role="region" aria-labelledby="${captionId}" class="table-wrapper">
        <table class="stats-table">
          <caption id="${captionId}">${esc(meta.code)} — ${esc(langMode === 'en' ? meta.titleEn : meta.titleTh)}</caption>
          <thead>
            <tr>
              <th rowspan="2">${label('ปี (พ.ศ.)', 'Year (B.E.)', langMode)}</th>
              <th colspan="4">${label('จำนวน (คน)', 'Number (Persons)', langMode)}</th>
              <th colspan="4">${label('อัตรา', 'Rate', langMode)}</th>
              <th rowspan="2">${label('ปี ค.ศ.', 'Year (C.E.)', langMode)}</th>
            </tr>
            <tr>
              <th>${label('เกิดมีชีพ', 'Live births', langMode)}</th>
              <th>${label('ตาย', 'Deaths', langMode)}</th>
              <th>${label('ทารกตาย', 'Infant mortality', langMode)}</th>
              <th>${label('มารดาตาย', 'Maternal mortality', langMode)}</th>
              <th>${label('เกิด 1/', 'Crude birth', langMode)}</th>
              <th>${label('ตาย 1/', 'Crude death', langMode)}</th>
              <th>${label('ทารกตาย 2/', 'Infant mortality', langMode)}</th>
              <th>${label('มารดาตาย 3/', 'Maternal mortality', langMode)}</th>
            </tr>
          </thead>
          <tbody>
            ${rows
              .map((r) => {
                const flag = r.hasDiscrepancy
                  ? `<span class="cell-flag" title="ไฟล์ต้นฉบับใช้ *100 ได้ ${fmtDec(r.infant_mortality_rate_reported)} แต่มาตรฐานต่อเกิดมีชีพ 1,000 คน = ${fmtDec(r.calc_infant_rate)}">${calcMode === 'auto' ? 'แก้สูตรแล้ว' : 'สูตรต้นฉบับ'}</span>`
                  : '';
                return `
                  <tr>
                    <th scope="row">${esc(r.year_be)}</th>
                    <td class="num">${fmtInt(r.live_births)}</td>
                    <td class="num">${fmtInt(r.deaths)}</td>
                    <td class="num">${fmtInt(r.infant_deaths)}</td>
                    <td class="num">${fmtInt(r.maternal_deaths)}</td>
                    <td class="num">${fmtDec(r.birth_rate)}</td>
                    <td class="num">${fmtDec(r.death_rate)}</td>
                    <td class="num">${fmtDec(r.infant_mortality_rate)}${flag}</td>
                    <td class="num">${fmtDec(r.maternal_mortality_rate)}</td>
                    <td class="num">${esc(r.year_ce)}</td>
                  </tr>
                `;
              })
              .join('')}
          </tbody>
        </table>
      </div>
      ${renderFootnotes(meta, langMode)}
    `;
  } else if (tableKey === 't5_3') {
    const computed = computeT53(db.t5_3, popMap, calcMode);
    const years = [...new Set(computed.map((r) => r.year_be))].sort((a, b) => a - b);
    const yPrev = years.length >= 2 ? years[years.length - 2] : years[0];
    const yCurr = years[years.length - 1] || 2568;

    const byOrder = new Map();
    for (const r of computed) {
      const key = `${r.order_no}:${r.cause_th}`;
      if (!byOrder.has(key)) {
        byOrder.set(key, { order_no: r.order_no, cause_th: r.cause_th, cause_en: r.cause_en, byYear: {} });
      }
      byOrder.get(key).byYear[r.year_be] = r;
    }

    const grouped = [...byOrder.values()]
      .sort((a, b) => a.order_no - b.order_no)
      .filter((item) => !q || item.cause_th.toLowerCase().includes(q) || item.cause_en.toLowerCase().includes(q));

    const sumYear = (y) => {
      const yrRows = computed.filter((r) => r.year_be === y);
      const t = yrRows.reduce((s, r) => s + r.deaths_total, 0);
      const m = yrRows.reduce((s, r) => s + r.deaths_male, 0);
      const f = yrRows.reduce((s, r) => s + r.deaths_female, 0);
      const pop = popMap.get(y)?.total;
      return {
        t,
        m,
        f,
        rt: pop && calcMode === 'auto' ? (t * 100000) / pop : yrRows.reduce((s, r) => s + (r.rate_total || 0), 0),
        rm: pop && calcMode === 'auto' ? (m * 100000) / pop : yrRows.reduce((s, r) => s + (r.rate_male || 0), 0),
        rf: pop && calcMode === 'auto' ? (f * 100000) / pop : yrRows.reduce((s, r) => s + (r.rate_female || 0), 0),
      };
    };

    const totPrev = sumYear(yPrev);
    const totCurr = sumYear(yCurr);
    const captionId = 'cap-t53';

    html = `
      ${renderReportHeader(meta, langMode)}
      <div tabindex="0" role="region" aria-labelledby="${captionId}" class="table-wrapper">
        <table class="stats-table">
          <caption id="${captionId}">${esc(meta.code)} — เปรียบเทียบ พ.ศ. ${yPrev} และ พ.ศ. ${yCurr}</caption>
          <thead>
            <tr>
              <th rowspan="3">${label('สาเหตุการตาย', 'Causes of Death', langMode)}</th>
              <th colspan="6">${label('การตาย (คน)', 'Deaths (Persons)', langMode)}</th>
              <th colspan="6">${label('อัตราตายต่อประชากร 100,000 คน', 'Death rate per 100,000 population', langMode)}</th>
            </tr>
            <tr>
              <th colspan="3">${yPrev} (${yPrev - 543})</th>
              <th colspan="3">${yCurr} (${yCurr - 543})</th>
              <th colspan="3">${yPrev} (${yPrev - 543})</th>
              <th colspan="3">${yCurr} (${yCurr - 543})</th>
            </tr>
            <tr>
              <th>${label('รวม', 'Total', langMode)}</th>
              <th>${label('ชาย', 'Male', langMode)}</th>
              <th>${label('หญิง', 'Female', langMode)}</th>
              <th>${label('รวม', 'Total', langMode)}</th>
              <th>${label('ชาย', 'Male', langMode)}</th>
              <th>${label('หญิง', 'Female', langMode)}</th>
              <th>${label('รวม', 'Total', langMode)}</th>
              <th>${label('ชาย', 'Male', langMode)}</th>
              <th>${label('หญิง', 'Female', langMode)}</th>
              <th>${label('รวม', 'Total', langMode)}</th>
              <th>${label('ชาย', 'Male', langMode)}</th>
              <th>${label('หญิง', 'Female', langMode)}</th>
            </tr>
          </thead>
          <tbody>
            <tr class="row-total">
              <th scope="row">${label('รวมยอด', 'Total', langMode)}</th>
              <td class="num">${fmtInt(totPrev.t)}</td>
              <td class="num">${fmtInt(totPrev.m)}</td>
              <td class="num">${fmtInt(totPrev.f)}</td>
              <td class="num">${fmtInt(totCurr.t)}</td>
              <td class="num">${fmtInt(totCurr.m)}</td>
              <td class="num">${fmtInt(totCurr.f)}</td>
              <td class="num">${fmtDec(totPrev.rt)}</td>
              <td class="num">${fmtDec(totPrev.rm)}</td>
              <td class="num">${fmtDec(totPrev.rf)}</td>
              <td class="num">${fmtDec(totCurr.rt)}</td>
              <td class="num">${fmtDec(totCurr.rm)}</td>
              <td class="num">${fmtDec(totCurr.rf)}</td>
            </tr>
            ${grouped
              .map((g) => {
                const a = g.byYear[yPrev] || {};
                const b = g.byYear[yCurr] || {};
                return `
                  <tr>
                    <th scope="row">${label(g.cause_th, g.cause_en, langMode)}</th>
                    <td class="num">${fmtInt(a.deaths_total)}</td>
                    <td class="num">${fmtInt(a.deaths_male)}</td>
                    <td class="num">${fmtInt(a.deaths_female)}</td>
                    <td class="num">${fmtInt(b.deaths_total)}</td>
                    <td class="num">${fmtInt(b.deaths_male)}</td>
                    <td class="num">${fmtInt(b.deaths_female)}</td>
                    <td class="num">${fmtDec(a.rate_total)}</td>
                    <td class="num">${fmtDec(a.rate_male)}</td>
                    <td class="num">${fmtDec(a.rate_female)}</td>
                    <td class="num">${fmtDec(b.rate_total)}</td>
                    <td class="num">${fmtDec(b.rate_male)}</td>
                    <td class="num">${fmtDec(b.rate_female)}</td>
                  </tr>
                `;
              })
              .join('')}
          </tbody>
        </table>
      </div>
      ${renderFootnotes(meta, langMode)}
    `;
  } else if (tableKey === 't5_4') {
    const rows = (db.t5_4 || []).filter(
      (r) =>
        (yearFilter === 'all' || String(r.year_be) === String(yearFilter)) &&
        (!q ||
          String(r.jurisdiction_th).toLowerCase().includes(q) ||
          String(r.jurisdiction_en).toLowerCase().includes(q) ||
          String(r.service_type_th).toLowerCase().includes(q))
    );
    const captionId = 'cap-t54';
    let lastService = '';

    html = `
      ${renderReportHeader(meta, langMode)}
      <div tabindex="0" role="region" aria-labelledby="${captionId}" class="table-wrapper">
        <table class="stats-table">
          <caption id="${captionId}">${esc(meta.code)} — ${esc(langMode === 'en' ? meta.titleEn : meta.titleTh)}</caption>
          <thead>
            <tr>
              <th rowspan="2">${label('ประเภท / สังกัด', 'Type / Jurisdiction', langMode)}</th>
              <th rowspan="2">${label('สถานพยาบาลที่มีเตียง', 'Hospitals w/ bed', langMode)}</th>
              <th rowspan="2">${label('เตียง', 'Beds', langMode)}</th>
              <th rowspan="2">${label('แพทย์', 'Doctor', langMode)}</th>
              <th rowspan="2">${label('ทันตแพทย์', 'Dentist', langMode)}</th>
              <th rowspan="2">${label('เภสัชกร', 'Pharmacist', langMode)}</th>
              <th rowspan="2">${label('พยาบาล', 'Nurse', langMode)}</th>
              <th rowspan="2">${label('พยาบาลเทคนิค', 'Technical nurse', langMode)}</th>
              <th colspan="3">${label('ผู้ป่วย (ราย/ครั้ง)', 'Patients', langMode)}</th>
            </tr>
            <tr>
              <th>${label('รวม', 'Total', langMode)}</th>
              <th>${label('ผู้ป่วยใน', 'In-patient', langMode)}</th>
              <th>${label('ผู้ป่วยนอก', 'Out-patient', langMode)}</th>
            </tr>
          </thead>
          <tbody>
            ${rows
              .map((r) => {
                let groupRow = '';
                if (r.service_type_th !== lastService) {
                  lastService = r.service_type_th;
                  groupRow = `
                    <tr class="row-group">
                      <th scope="row" colspan="11">${label(r.service_type_th, r.service_type_en, langMode)}</th>
                    </tr>
                  `;
                }
                const isSub = r.is_subtotal === true || String(r.is_subtotal).toUpperCase() === 'TRUE';
                const rowClass = isSub ? 'row-total' : 'row-indent';
                const totalPatients =
                  r.patients_total !== '' && r.patients_total !== null && r.patients_total !== undefined
                    ? r.patients_total
                    : num(r.in_patients) !== null && num(r.out_patients) !== null
                    ? num(r.in_patients) + num(r.out_patients)
                    : '';
                return `
                  ${groupRow}
                  <tr class="${rowClass}">
                    <th scope="row">${label(r.jurisdiction_th, r.jurisdiction_en, langMode)}</th>
                    <td class="num">${fmtInt(r.hospitals_with_bed)}</td>
                    <td class="num">${fmtInt(r.beds)}</td>
                    <td class="num">${fmtInt(r.doctors)}</td>
                    <td class="num">${fmtInt(r.dentists)}</td>
                    <td class="num">${fmtInt(r.pharmacists)}</td>
                    <td class="num">${fmtInt(r.nurses)}</td>
                    <td class="num">${fmtInt(r.technical_nurses)}</td>
                    <td class="num">${fmtInt(totalPatients)}</td>
                    <td class="num">${fmtInt(r.in_patients)}</td>
                    <td class="num">${fmtInt(r.out_patients)}</td>
                  </tr>
                `;
              })
              .join('')}
          </tbody>
        </table>
      </div>
      ${renderFootnotes(meta, langMode)}
    `;
  } else if (tableKey === 't5_5') {
    const filtered = (db.t5_5 || []).filter(
      (r) =>
        (yearFilter === 'all' || String(r.year_be) === String(yearFilter)) &&
        (!q || String(r.district_th).toLowerCase().includes(q) || String(r.district_en).toLowerCase().includes(q))
    );
    const { rows, totals } = computeT55(filtered);
    const captionId = 'cap-t55';

    html = `
      ${renderReportHeader(meta, langMode)}
      <div tabindex="0" role="region" aria-labelledby="${captionId}" class="table-wrapper">
        <table class="stats-table">
          <caption id="${captionId}">${esc(meta.code)} — จำแนกตามอำเภอ (11 อำเภอ)</caption>
          <thead>
            <tr>
              <th>${label('อำเภอ', 'District', langMode)}</th>
              <th>${label('โรงพยาบาลรัฐบาล 1/', 'Government hospital', langMode)}</th>
              <th>${label('โรงพยาบาลเอกชน', 'Private hospital', langMode)}</th>
              <th>${label('โรงพยาบาลส่งเสริมสุขภาพตำบล 2/', 'Sub-district HPH', langMode)}</th>
              <th>${label('ศูนย์บริการสาธารณสุข', 'Public health center', langMode)}</th>
              <th>${label('คลินิกทุกประเภท', 'Clinic', langMode)}</th>
              <th>${label('รวมทั้งหมด', 'All facilities', langMode)}</th>
            </tr>
          </thead>
          <tbody>
            <tr class="row-total">
              <th scope="row">${label('รวมยอดทั้งจังหวัด', 'Provincial Total', langMode)}</th>
              <td class="num">${fmtInt(totals.gov_hospital)}</td>
              <td class="num">${fmtInt(totals.private_hospital)}</td>
              <td class="num">${fmtInt(totals.subdistrict_hph)}</td>
              <td class="num">${fmtInt(totals.public_health_center)}</td>
              <td class="num">${fmtInt(totals.clinic)}</td>
              <td class="num">${fmtInt(totals.total_facilities)}</td>
            </tr>
            ${rows
              .map(
                (r) => `
                  <tr>
                    <th scope="row">${label(r.district_th, r.district_en, langMode)}</th>
                    <td class="num">${fmtInt(r.gov_hospital)}</td>
                    <td class="num">${fmtInt(r.private_hospital)}</td>
                    <td class="num">${fmtInt(r.subdistrict_hph)}</td>
                    <td class="num">${fmtInt(r.public_health_center)}</td>
                    <td class="num">${fmtInt(r.clinic)}</td>
                    <td class="num"><strong>${fmtInt(r.total_facilities)}</strong></td>
                  </tr>
                `
              )
              .join('')}
          </tbody>
        </table>
      </div>
      ${renderFootnotes(meta, langMode)}
    `;
  } else if (tableKey === 't5_6') {
    const filtered = (db.t5_6 || []).filter(
      (r) =>
        (yearFilter === 'all' || String(r.year_be) === String(yearFilter)) &&
        (!q || String(r.district_th).toLowerCase().includes(q) || String(r.district_en).toLowerCase().includes(q))
    );
    const { rows, totals } = computeT56(filtered, popMap, calcMode);
    const captionId = 'cap-t56';
    const docFlag = totals.hasDoctorRatioDiscrepancy
      ? `<span class="cell-flag" title="ไฟล์ต้นฉบับใช้ 655473/329 = 1,992.32 แต่ประชากรกลางปีจริงคือ 955,473/329 = 2,904.17">${calcMode === 'auto' ? 'แก้สูตรแล้ว' : 'สูตรต้นฉบับ'}</span>`
      : '';

    html = `
      ${renderReportHeader(meta, langMode)}
      <div tabindex="0" role="region" aria-labelledby="${captionId}" class="table-wrapper">
        <table class="stats-table">
          <caption id="${captionId}">${esc(meta.code)} — บุคลากรทางการแพทย์และอัตราส่วนประชากรต่อบุคลากร (ประชากรอ้างอิง ${fmtInt(totals.popTotal)} คน)</caption>
          <thead>
            <tr>
              <th rowspan="2">${label('อำเภอ', 'District', langMode)}</th>
              <th colspan="5">${label('บุคลากรทางการแพทย์ (คน)', 'Health personnel (Persons)', langMode)}</th>
              <th colspan="5">${label('อัตราส่วนประชากรต่อบุคลากร (1 : คน)', 'Ratio of population to health personnel', langMode)}</th>
            </tr>
            <tr>
              <th>${label('แพทย์', 'Doctor', langMode)}</th>
              <th>${label('ทันตแพทย์', 'Dentist', langMode)}</th>
              <th>${label('เภสัชกร', 'Pharmacist', langMode)}</th>
              <th>${label('พยาบาล', 'Nurse', langMode)}</th>
              <th>${label('พยาบาลเทคนิค', 'Tech. nurse', langMode)}</th>
              <th>${label('แพทย์', 'Doctor', langMode)}</th>
              <th>${label('ทันตแพทย์', 'Dentist', langMode)}</th>
              <th>${label('เภสัชกร', 'Pharmacist', langMode)}</th>
              <th>${label('พยาบาล', 'Nurse', langMode)}</th>
              <th>${label('พยาบาลเทคนิค', 'Tech. nurse', langMode)}</th>
            </tr>
          </thead>
          <tbody>
            <tr class="row-total">
              <th scope="row">${label('รวมยอดทั้งจังหวัด', 'Provincial Total', langMode)}</th>
              <td class="num">${fmtInt(totals.doctors)}</td>
              <td class="num">${fmtInt(totals.dentists)}</td>
              <td class="num">${fmtInt(totals.pharmacists)}</td>
              <td class="num">${fmtInt(totals.nurses)}</td>
              <td class="num">${fmtInt(totals.technical_nurses)}</td>
              <td class="num">${fmtDec(totals.ratio_doctor)}${docFlag}</td>
              <td class="num">${fmtDec(totals.ratio_dentist)}</td>
              <td class="num">${fmtDec(totals.ratio_pharmacist)}</td>
              <td class="num">${fmtDec(totals.ratio_nurse)}</td>
              <td class="num">${fmtInt(totals.ratio_technical_nurse)}</td>
            </tr>
            ${rows
              .map(
                (r) => `
                  <tr>
                    <th scope="row">${label(r.district_th, r.district_en, langMode)}</th>
                    <td class="num">${fmtInt(r.doctors)}</td>
                    <td class="num">${fmtInt(r.dentists)}</td>
                    <td class="num">${fmtInt(r.pharmacists)}</td>
                    <td class="num">${fmtInt(r.nurses)}</td>
                    <td class="num">${fmtInt(r.technical_nurses)}</td>
                    <td class="num">${fmtDec(r.ratio_doctor)}</td>
                    <td class="num">${fmtDec(r.ratio_dentist)}</td>
                    <td class="num">${fmtDec(r.ratio_pharmacist)}</td>
                    <td class="num">${fmtDec(r.ratio_nurse)}</td>
                    <td class="num">${r.ratio_technical_nurse ? fmtInt(r.ratio_technical_nurse) : '—'}</td>
                  </tr>
                `
              )
              .join('')}
          </tbody>
        </table>
      </div>
      ${renderFootnotes(meta, langMode)}
    `;
  } else if (tableKey === 't7_2') {
    const rows = computeT72(db.t7_2, popMap, calcMode).filter(
      (r) => !q || String(r.year_be).includes(q) || String(r.year_ce).includes(q)
    );
    const captionId = 'cap-t72';

    html = `
      ${renderReportHeader(meta, langMode)}
      <div tabindex="0" role="region" aria-labelledby="${captionId}" class="table-wrapper">
        <table class="stats-table">
          <caption id="${captionId}">${esc(meta.code)} — ${esc(langMode === 'en' ? meta.titleEn : meta.titleTh)}</caption>
          <thead>
            <tr>
              <th rowspan="3">${label('ปี พ.ศ.', 'Year (B.E.)', langMode)}</th>
              <th colspan="6">${label('การเกิดมีชีพ', 'Live births', langMode)}</th>
              <th colspan="6">${label('การตาย', 'Deaths', langMode)}</th>
              <th rowspan="3">${label('ปี ค.ศ.', 'Year', langMode)}</th>
            </tr>
            <tr>
              <th colspan="3">${label('จำนวน (คน)', 'Number', langMode)}</th>
              <th colspan="3">${label('อัตราต่อ 1,000 คน', 'Rate / 1,000', langMode)}</th>
              <th colspan="3">${label('จำนวน (คน)', 'Number', langMode)}</th>
              <th colspan="3">${label('อัตราต่อ 1,000 คน', 'Rate / 1,000', langMode)}</th>
            </tr>
            <tr>
              <th>${label('รวม', 'Total', langMode)}</th>
              <th>${label('ชาย', 'Male', langMode)}</th>
              <th>${label('หญิง', 'Female', langMode)}</th>
              <th>${label('รวม', 'Total', langMode)}</th>
              <th>${label('ชาย', 'Male', langMode)}</th>
              <th>${label('หญิง', 'Female', langMode)}</th>
              <th>${label('รวม', 'Total', langMode)}</th>
              <th>${label('ชาย', 'Male', langMode)}</th>
              <th>${label('หญิง', 'Female', langMode)}</th>
              <th>${label('รวม', 'Total', langMode)}</th>
              <th>${label('ชาย', 'Male', langMode)}</th>
              <th>${label('หญิง', 'Female', langMode)}</th>
            </tr>
          </thead>
          <tbody>
            ${rows
              .map(
                (r) => `
                  <tr>
                    <th scope="row">${esc(r.year_be)}</th>
                    <td class="num">${fmtInt(r.births_total)}</td>
                    <td class="num">${fmtInt(r.births_male)}</td>
                    <td class="num">${fmtInt(r.births_female)}</td>
                    <td class="num">${fmtDec(r.birth_rate_total)}</td>
                    <td class="num">${fmtDec(r.birth_rate_male)}</td>
                    <td class="num">${fmtDec(r.birth_rate_female)}</td>
                    <td class="num">${fmtInt(r.deaths_total)}</td>
                    <td class="num">${fmtInt(r.deaths_male)}</td>
                    <td class="num">${fmtInt(r.deaths_female)}</td>
                    <td class="num">${fmtDec(r.death_rate_total)}</td>
                    <td class="num">${fmtDec(r.death_rate_male)}</td>
                    <td class="num">${fmtDec(r.death_rate_female)}</td>
                    <td class="num">${esc(r.year_ce)}</td>
                  </tr>
                `
              )
              .join('')}
          </tbody>
        </table>
      </div>
      ${renderFootnotes(meta, langMode)}
    `;
  }

  container.innerHTML = html;
}

/**
 * Export table records to UTF-8 BOM CSV (Excel-friendly Thai text)
 */
export function exportTableCsv(tableKey, db) {
  const rows = db[tableKey] || [];
  if (!rows.length) return;
  const headers = Object.keys(rows[0]);
  const csvEscape = (v) => {
    const s = String(v ?? '');
    return /[",\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
  };
  const lines = [
    headers.join(','),
    ...rows.map((r) => headers.map((h) => csvEscape(r[h])).join(',')),
  ];
  const blob = new Blob(['\uFEFF' + lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `phetchabun_${tableKey}_${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export function exportAllJson(db) {
  const blob = new Blob([JSON.stringify(db, null, 2)], { type: 'application/json;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `phetchabun_health_stats_${new Date().toISOString().slice(0, 10)}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
