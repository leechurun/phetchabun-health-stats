/**
 * Strategic Planning Group — Homepage Dashboard Controller (PB-HSI Live Sync)
 * "Health Situation & Demographics (ข้อมูลพื้นฐานสาธารณสุขและภาระโรคระดับจังหวัด)"
 * Supports multi-year (2567–2569), Dual-Source DOPA (949,974) & HDC (640,680) 17-band Pyramids,
 * Elderly ADL (s_aged10), Top 10 Death & Morbidity (OPD/IPD), and 11-District Hotspot Matrix.
 * Strictly excludes budget (งบประมาณ) and projects (โครงการ).
 */
import { DEFAULT_CONFIG, formatHcode5, deriveHcode9 } from './config.js';
import { computeT55, fmtInt, fmtDec, num } from './calculations.js';
import { renderDataSourcesStrip } from './hdc-dopa.js';
import { formatThaiDateTime, getThaiDateStr } from './time.js';

function esc(v) {
  return String(v ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

const HOTSPOT_METRICS = [
  { key: 'dm_control_pct', label: 'เบาหวานคุมได้ HbA1c <7% (%)', unit: '%', benchmark: 40, dir: 'higher', color: '#0B5D4B' },
  { key: 'ht_control_pct', label: 'ความดันคุมได้ <140/90 (%)', unit: '%', benchmark: 50, dir: 'higher', color: '#0E6BA8' },
  { key: 'dm_inc_rate', label: 'ป่วยรายใหม่เบาหวาน (/แสน)', unit: ' / แสน', benchmark: null, dir: 'lower', color: '#C86D1F' },
  { key: 'ht_inc_rate', label: 'ป่วยรายใหม่ความดัน (/แสน)', unit: ' / แสน', benchmark: null, dir: 'lower', color: '#B84A32' },
  { key: 'pm25_rate', label: 'โรคจากฝุ่น PM2.5 (/แสน)', unit: ' / แสน', benchmark: null, dir: 'lower', color: '#7A4988' },
  { key: 'mva_fatality_rate', label: 'ตายอุบัติเหตุ MVA (/แสน)', unit: ' / แสน', benchmark: 18, dir: 'lower', color: '#B8335E' },
  { key: 'aging_pct', label: 'สัดส่วนผู้สูงอายุ 60+ ปี (%)', unit: '%', benchmark: 20, dir: 'neutral', color: '#5A4A9C' },
];

export function createStrategicDashboard({ container, getState, onJumpToView, onJumpToArea, onExportJson, showToast }) {
  const local = {
    fiscalYear: 2569,    // 2567 | 2568 | 2569
    districtCode: 'ALL', // 'ALL' | '6701'..'6711'
    popSource: 'DOPA',   // 'DOPA' (949,974 complete 11 districts) | 'HDC' (640,680)
    morbTab: 'OPD',      // 'OPD' | 'IPD'
    hotspotMetric: 'dm_control_pct',
  };

  const charts = {};

  function destroyChart(id) {
    if (charts[id]) {
      charts[id].destroy();
      delete charts[id];
    }
  }

  function aggregateProvince(districts) {
    const dopaBandMap = new Map();
    const hdcBandMap = new Map();
    let pop_dopa = 0, male_dopa = 0, female_dopa = 0;
    let dopa_0_4 = 0, dopa_5_24 = 0, dopa_25_59 = 0, dopa_60_plus = 0;
    let pop_hdc = 0, male_hdc = 0, female_hdc = 0;
    let age_0_4 = 0, age_5_24 = 0, age_25_59 = 0, age_60_plus = 0;
    let adl_target = 0, adl_social = 0, adl_home = 0, adl_bed = 0, adl_assessed = 0;

    const avgField = (key) => {
      const vals = districts.map((d) => num(d[key])).filter((v) => v !== null);
      if (!vals.length) return null;
      return Math.round((vals.reduce((a, b) => a + b, 0) / vals.length) * 100) / 100;
    };

    districts.forEach((d) => {
      pop_dopa += Number(d.pop_dopa || 0);
      male_dopa += Number(d.male_dopa || 0);
      female_dopa += Number(d.female_dopa || 0);
      dopa_0_4 += Number(d.dopa_0_4 || 0);
      dopa_5_24 += Number(d.dopa_5_24 || 0);
      dopa_25_59 += Number(d.dopa_25_59 || 0);
      dopa_60_plus += Number(d.dopa_60_plus || 0);

      pop_hdc += Number(d.pop_hdc || 0);
      male_hdc += Number(d.male_hdc || 0);
      female_hdc += Number(d.female_hdc || 0);
      age_0_4 += Number(d.age_0_4 || 0);
      age_5_24 += Number(d.age_5_24 || 0);
      age_25_59 += Number(d.age_25_59 || 0);
      age_60_plus += Number(d.age_60_plus || 0);

      adl_target += Number(d.adl_target || 0);
      adl_social += Number(d.adl_social || 0);
      adl_home += Number(d.adl_home || 0);
      adl_bed += Number(d.adl_bed || 0);
      adl_assessed += Number(d.adl_assessed || 0);

      (d.pyramid_dopa || []).forEach((b) => {
        if (!dopaBandMap.has(b.band)) dopaBandMap.set(b.band, { band: b.band, male: 0, female: 0, total: 0 });
        const acc = dopaBandMap.get(b.band);
        acc.male += Number(b.male || 0);
        acc.female += Number(b.female || 0);
        acc.total += Number(b.total || 0);
      });
      (d.pyramid || []).forEach((b) => {
        if (!hdcBandMap.has(b.band)) hdcBandMap.set(b.band, { band: b.band, male: 0, female: 0, total: 0 });
        const acc = hdcBandMap.get(b.band);
        acc.male += Number(b.male || 0);
        acc.female += Number(b.female || 0);
        acc.total += Number(b.total || 0);
      });
    });

    return {
      district_code: 'ALL',
      district_th: 'ภาพรวมทั้งจังหวัดเพชรบูรณ์ (11 อำเภอ)',
      pop_dopa, male_dopa, female_dopa, dopa_0_4, dopa_5_24, dopa_25_59, dopa_60_plus,
      pyramid_dopa: [...dopaBandMap.values()],
      pop_hdc, male_hdc, female_hdc, age_0_4, age_5_24, age_25_59, age_60_plus,
      pyramid: [...hdcBandMap.values()],
      aging_pct: pop_dopa ? Math.round((dopa_60_plus * 10000) / pop_dopa) / 100 : 0,
      adl_target, adl_social, adl_home, adl_bed, adl_assessed,
      dm_control_pct: avgField('dm_control_pct'),
      ht_control_pct: avgField('ht_control_pct'),
      dm_inc_rate: avgField('dm_inc_rate'),
      ht_inc_rate: avgField('ht_inc_rate'),
      pm25_rate: avgField('pm25_rate'),
      mva_fatality_rate: avgField('mva_fatality_rate'),
      suicide_rate: avgField('suicide_rate'),
      dengue_incidence_rate: avgField('dengue_incidence_rate'),
      data_as_of: districts.find((d) => d.data_as_of)?.data_as_of || '',
    };
  }

  function agingStageBadge(pct) {
    if (pct >= 28) return { text: 'สังคมสูงวัยระดับสุดยอด (≥28%)', cls: 'danger' };
    if (pct >= 20) return { text: 'สังคมสูงวัยอย่างสมบูรณ์ (≥20%)', cls: 'warn' };
    if (pct >= 10) return { text: 'สังคมสูงวัยระดับต้น (≥10%)', cls: 'info' };
    return { text: 'ยังไม่เข้าสู่สังคมสูงวัย', cls: 'ok' };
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

  function renderCharts(pyramidData, districts, deathTop10, morbTop10) {
    if (typeof window.Chart === 'undefined') return;
    window.Chart.defaults.font.family = "'IBM Plex Sans Thai', 'Sarabun', sans-serif";
    window.Chart.defaults.color = '#465853';

    // 1. Population Pyramid (17 age bands — Butterfly Horizontal Bar)
    const pyrCanvas = container.querySelector('#chart-strat-pyramid');
    if (pyrCanvas && pyramidData?.length) {
      destroyChart('pyramid');
      const ordered = [...pyramidData].reverse();
      const maxVal = Math.max(...ordered.map((b) => Math.max(b.male, b.female)), 100);
      const niceMax = Math.ceil((maxVal * 1.1) / 500) * 500 || Math.ceil(maxVal * 1.15);

      charts.pyramid = new window.Chart(pyrCanvas, {
        type: 'bar',
        data: {
          labels: ordered.map((b) => b.band),
          datasets: [
            { label: 'ชาย (คน)', data: ordered.map((b) => -Math.abs(b.male)), backgroundColor: '#0E6BA8', borderRadius: 3, barPercentage: 0.85 },
            { label: 'หญิง (คน)', data: ordered.map((b) => Math.abs(b.female)), backgroundColor: '#D65D7A', borderRadius: 3, barPercentage: 0.85 },
          ],
        },
        options: {
          indexAxis: 'y',
          responsive: true,
          maintainAspectRatio: false,
          plugins: {
            legend: { position: 'top', align: 'center' },
            tooltip: {
              callbacks: { label: (ctx) => `${ctx.dataset.label}: ${Math.abs(Number(ctx.raw)).toLocaleString('th-TH')} คน` },
            },
          },
          scales: {
            x: {
              stacked: false,
              min: -niceMax,
              max: niceMax,
              grid: { color: 'rgba(20, 36, 32, 0.06)' },
              ticks: { callback: (v) => Math.abs(Number(v)).toLocaleString('th-TH') },
            },
            y: { stacked: true, grid: { display: false } },
          },
        },
      });
    }

    // 2. Top 10 Causes of Death (from PB-HSI HEALTH_CAUSES)
    const causesCanvas = container.querySelector('#chart-strat-causes');
    if (causesCanvas && deathTop10?.length) {
      destroyChart('causes');
      const shorten = (txt) => (txt.length > 26 ? `${txt.slice(0, 24)}…` : txt);
      charts.causes = new window.Chart(causesCanvas, {
        type: 'bar',
        data: {
          labels: deathTop10.map((r) => `${r.rank_no}. ${shorten(r.disease_name)}`),
          datasets: [
            { label: 'จำนวนผู้เสียชีวิต (ราย)', data: deathTop10.map((r) => r.case_count), backgroundColor: '#B84A32', borderRadius: 4 },
          ],
        },
        options: {
          indexAxis: 'y',
          responsive: true,
          maintainAspectRatio: false,
          plugins: {
            legend: { display: false },
            tooltip: {
              callbacks: {
                title: (items) => deathTop10[items[0].dataIndex]?.disease_name || '',
                label: (ctx) => {
                  const row = deathTop10[ctx.dataIndex];
                  return `${fmtInt(row.case_count)} ราย (อัตรา ${fmtDec(row.rate_per_100k)} / แสน)`;
                },
              },
            },
          },
          scales: {
            x: { beginAtZero: true, grid: { color: 'rgba(20, 36, 32, 0.07)' } },
            y: { grid: { display: false } },
          },
        },
      });
    }

    // 3. Top 10 Morbidity (OPD / IPD from PB-HSI HEALTH_CAUSES)
    const morbCanvas = container.querySelector('#chart-strat-morb');
    if (morbCanvas && morbTop10?.length) {
      destroyChart('morb');
      const shorten = (txt) => (txt.length > 26 ? `${txt.slice(0, 24)}…` : txt);
      charts.morb = new window.Chart(morbCanvas, {
        type: 'bar',
        data: {
          labels: morbTop10.map((r) => `${r.rank_no}. ${shorten(r.disease_name)}`),
          datasets: [
            {
              label: `จำนวนผู้ป่วย ${local.morbTab} (ราย/ครั้ง)`,
              data: morbTop10.map((r) => r.case_count),
              backgroundColor: local.morbTab === 'OPD' ? '#0B5D4B' : '#0E6BA8',
              borderRadius: 4,
            },
          ],
        },
        options: {
          indexAxis: 'y',
          responsive: true,
          maintainAspectRatio: false,
          plugins: {
            legend: { display: false },
            tooltip: {
              callbacks: {
                title: (items) => morbTop10[items[0].dataIndex]?.disease_name || '',
                label: (ctx) => {
                  const row = morbTop10[ctx.dataIndex];
                  return `${fmtInt(row.case_count)} ราย/ครั้ง (อัตรา ${fmtDec(row.rate_per_100k)} / แสน)`;
                },
              },
            },
          },
          scales: {
            x: { beginAtZero: true, grid: { color: 'rgba(20, 36, 32, 0.07)' } },
            y: { grid: { display: false } },
          },
        },
      });
    }

    // 4. 11-District Hotspot Ranking
    const hotCanvas = container.querySelector('#chart-strat-hotspot');
    if (hotCanvas && districts.length) {
      destroyChart('hotspot');
      const metric = HOTSPOT_METRICS.find((m) => m.key === local.hotspotMetric) || HOTSPOT_METRICS[0];
      const sorted = [...districts].sort((a, b) => (Number(b[metric.key]) || 0) - (Number(a[metric.key]) || 0));

      charts.hotspot = new window.Chart(hotCanvas, {
        type: 'bar',
        data: {
          labels: sorted.map((d) => d.district_th.replace('อำเภอ', '')),
          datasets: [
            {
              label: metric.label,
              data: sorted.map((d) => Number(d[metric.key]) || 0),
              backgroundColor: sorted.map((d) =>
                local.districtCode !== 'ALL' && d.district_code === local.districtCode
                  ? '#D9822B'
                  : metric.benchmark !== null && metric.dir === 'higher' && Number(d[metric.key]) < metric.benchmark
                  ? 'rgba(184, 74, 50, 0.82)'
                  : metric.benchmark !== null && metric.dir === 'lower' && Number(d[metric.key]) > metric.benchmark
                  ? 'rgba(184, 74, 50, 0.82)'
                  : metric.color
              ),
              borderRadius: 4,
            },
          ],
        },
        options: {
          indexAxis: 'y',
          responsive: true,
          maintainAspectRatio: false,
          plugins: {
            legend: { display: false },
            tooltip: { callbacks: { label: (ctx) => `${fmtDec(ctx.raw)}${metric.unit}` } },
          },
          scales: {
            x: { beginAtZero: true, grid: { color: 'rgba(20, 36, 32, 0.07)' } },
            y: { grid: { display: false } },
          },
        },
      });
    }
  }

  function render() {
    if (!container) return;
    const { db } = getState();
    if (!db) return;

    const sit = db.strategicSituation || { fiscal_year: 2569, adl_year: 2568, districts: [], byYear: {} };
    const yrKey = String(local.fiscalYear);
    const yrPack = sit.byYear?.[yrKey] || { districts: sit.districts || [], causes: { DEATH: [], OPD: [], IPD: [] } };

    // Overlay any newly synced live DOPA_Population rows matching selected fiscalYear
    const liveDopaDistMap = new Map();
    (db.dopaPopulation || []).forEach((r) => {
      if (r.geo_level === 'district' && String(r.year_be) === yrKey && r.district_code && num(r.total) !== null) {
        liveDopaDistMap.set(String(r.district_code), num(r.total));
      }
    });

    const districts = (yrPack.districts || []).map((d) => ({
      ...d,
      pop_dopa: liveDopaDistMap.has(String(d.district_code)) ? liveDopaDistMap.get(String(d.district_code)) : d.pop_dopa,
    }));

    const provAgg = aggregateProvince(districts);
    const activeArea =
      local.districtCode === 'ALL'
        ? provAgg
        : districts.find((d) => d.district_code === local.districtCode) || provAgg;

    const isDopa = local.popSource === 'DOPA';
    const basePop = isDopa ? activeArea.pop_dopa : activeArea.pop_hdc;
    const provTotalForSrc = isDopa ? provAgg.pop_dopa : provAgg.pop_hdc;
    const age04 = isDopa ? activeArea.dopa_0_4 : activeArea.age_0_4;
    const age524 = isDopa ? activeArea.dopa_5_24 : activeArea.age_5_24;
    const age2559 = isDopa ? activeArea.dopa_25_59 : activeArea.age_25_59;
    const age60 = isDopa ? activeArea.dopa_60_plus : activeArea.age_60_plus;
    const maleCount = isDopa ? activeArea.male_dopa : activeArea.male_hdc;
    const femaleCount = isDopa ? activeArea.female_dopa : activeArea.female_hdc;
    const activePyramid = isDopa && activeArea.pyramid_dopa?.length ? activeArea.pyramid_dopa : activeArea.pyramid;

    const pct = (v) => (basePop ? ((v * 100) / basePop).toFixed(1) : '0.0');
    const shareOfProv = local.districtCode === 'ALL' ? '100.0' : provTotalForSrc ? ((basePop * 100) / provTotalForSrc).toFixed(1) : '0.0';
    const agingPct = basePop ? (age60 * 100) / basePop : 0;
    const agingBadge = agingStageBadge(agingPct);
    const malePct = maleCount + femaleCount ? ((maleCount * 100) / (maleCount + femaleCount)).toFixed(1) : '0.0';
    const femalePct = maleCount + femaleCount ? ((femaleCount * 100) / (maleCount + femaleCount)).toFixed(1) : '0.0';
    const hdcVsDopaPct = provAgg.pop_dopa ? ((provAgg.pop_hdc * 100) / provAgg.pop_dopa).toFixed(1) : '—';

    const adlCov = activeArea.adl_target ? ((activeArea.adl_assessed * 100) / activeArea.adl_target).toFixed(1) : '0.0';
    const t55Map = new Map(computeT55(db.t5_5 || []).rows.map((r) => [r.district_th, r]));
    const activeMetric = HOTSPOT_METRICS.find((m) => m.key === local.hotspotMetric) || HOTSPOT_METRICS[0];
    const strategicUrl = (db.dataSources || []).find((s) => s.id === 'src-04')?.portal_url || DEFAULT_CONFIG.STRATEGIC_PORTAL_URL;

    const deathTop10 = yrPack.causes?.DEATH || [];
    const morbTop10 = yrPack.causes?.[local.morbTab] || [];

    // Health Facilities & Public Health Offices summary (HCODE 5 & 9-digit / กบรส.) scoped to province or selected district
    const allFacilities = db.healthFacilities || [];
    const scopedFacilities =
      local.districtCode === 'ALL'
        ? allFacilities
        : allFacilities.filter((f) => String(f.district_code) === String(local.districtCode));
    const countType = (t) => scopedFacilities.filter((f) => f.facility_type === t).length;
    const facSsj = countType('สำนักงานสาธารณสุขจังหวัด');
    const facSso = countType('สำนักงานสาธารณสุขอำเภอ');
    const facAdminOffices = facSsj + facSso;
    const facGeneral = countType('โรงพยาบาลทั่วไป');
    const facCommunity = countType('โรงพยาบาลชุมชน');
    const facMophHosp = facGeneral + facCommunity;
    const facRpst = countType('รพ.สต.');
    const facSon = countType('สอน.');
    const facSsch = countType('สสช.') + countType('ศูนย์บริการสาธารณสุข');
    const facSschSon = facSsch + facSon;
    const facMil = countType('โรงพยาบาลกระทรวงอื่น');
    const facPrivate = countType('โรงพยาบาลเอกชน');
    const facOther = Math.max(0, scopedFacilities.length - facAdminOffices - facMophHosp - facRpst - facSschSon);
    const facBedsTotal = scopedFacilities.reduce((s, f) => s + (num(f.beds_framework) || 0), 0);
    const facRpstSubdistCovered = new Set(
      scopedFacilities
        .filter((f) => f.facility_type === 'รพ.สต.' || f.facility_type === 'สอน.')
        .map((f) => `${f.district_code}-${f.subdistrict_th}`)
        .filter((k) => !k.endsWith('-'))
    ).size;
    const hcodeUrl = (db.dataSources || []).find((s) => s.id === 'src-03')?.portal_url || DEFAULT_CONFIG.HCODE_DASHBOARD_URL;

    container.innerHTML = `
      <!-- 1. STRATEGIC HEALTH SITUATION HEADER STRIP (PB-HSI) -->
      <section class="strat-hero-card">
        <div class="strat-hero-top">
          <div>
            <div style="display:flex;align-items:center;gap:0.6rem;flex-wrap:wrap;">
              <h1 id="overview-heading" style="font-size:1.35rem;margin:0;">Health Situation &amp; Demographics (ข้อมูลพื้นฐานสาธารณสุขและภาระโรคระดับจังหวัด)</h1>
              <span class="pill-status ok">Dual-Source DOPA &amp; HDC</span>
              <span class="pill-status info">เฉพาะด้านสุขภาพ (ไม่รวมงบ/โครงการ)</span>
            </div>
            <p class="strat-hero-sub">
              พื้นที่ที่แสดง: <strong>${esc(activeArea.district_th)}</strong> · ปีข้อมูล: <strong>${local.fiscalYear}</strong> ·
              ฐานประชากร: <strong>${isDopa ? 'ทะเบียนราษฎร์ (DOPA)' : 'อาศัยจริง (HDC TypeArea 1,3)'}</strong> ·
              เวลาประเทศไทย (Asia/Bangkok · UTC+7)
            </p>
          </div>
          <div class="toolbar-actions">
            <a href="${esc(strategicUrl)}" target="_blank" rel="noopener noreferrer" class="btn btn-sm">เปิดระบบกลุ่มงานยุทธศาสตร์ ↗</a>
          </div>
        </div>

        <div class="strat-chips-row">
          <span class="strat-chip">ช่วงเวลาข้อมูล: ${esc(provAgg.data_as_of || formatThaiDateTime(sit.synced_at_th))}</span>
          <span class="strat-chip">DOPA (ปี ${local.fiscalYear}): <strong>${fmtInt(provAgg.pop_dopa)} คน</strong></span>
          <span class="strat-chip">HDC อาศัยจริง: <strong>${fmtInt(provAgg.pop_hdc)} คน</strong> (${hdcVsDopaPct}% ของ DOPA)</span>
          <span class="strat-chip">หน่วยบริการ HCODE (รวม สสจ./สสอ.): <strong>${fmtInt(allFacilities.length)} แห่ง</strong></span>
          <span class="strat-chip ok">ภาระโรค Top 10 &amp; 11 อำเภอ: ซิงค์จาก PB-HSI แล้ว</span>
        </div>

        <div class="toolbar-actions" style="margin-top:0.85rem;">
          <button type="button" id="btn-export-11dist" class="btn btn-sm btn-primary">Export 11 อำเภอ (CSV)</button>
          <button type="button" id="btn-export-top10" class="btn btn-sm btn-primary">Export Top 10 (CSV)</button>
          <button type="button" id="btn-export-json" class="btn btn-sm">ส่งออก JSON</button>
          <button type="button" id="btn-print-report" class="btn btn-sm">พิมพ์รายงาน A4</button>
          <button type="button" id="btn-jump-keystats" class="btn btn-sm">ดูสถิติข้อมูลที่สำคัญ →</button>
        </div>
      </section>

      <!-- 2. โครงสร้างประชากร 5 กลุ่มวัย -->
      <section class="demo-section">
        <div class="demo-section-head">
          <div style="display:flex;align-items:center;gap:0.75rem;flex-wrap:wrap;">
            <h2 style="font-size:1.05rem;margin:0;">โครงสร้างประชากร 5 กลุ่มวัย (ปี ${local.fiscalYear})</h2>
            <div class="source-toggle" role="group" aria-label="เลือกฐานประชากร">
              <button type="button" class="toggle-opt ${isDopa ? 'active' : ''}" data-pop-src="DOPA">ทะเบียนราษฎร์ (DOPA)</button>
              <button type="button" class="toggle-opt ${!isDopa ? 'active' : ''}" data-pop-src="HDC">อาศัยจริง (HDC TypeArea 1,3)</button>
            </div>
          </div>
          <span style="font-size:0.84rem;color:var(--brand-primary);font-weight:600;">
            ${local.districtCode === 'ALL' ? `ประชากรรวม 11 อำเภอ (${local.popSource})` : `คิดเป็น ${shareOfProv}% ของจังหวัด (${local.popSource})`}
          </span>
        </div>

        <div class="demo-5-grid">
          <article class="demo-card hero">
            <div class="demo-card-top">
              <span class="demo-badge hero">${isDopa ? 'DOPA กลางปี' : 'HDC TypeArea 1,3'}</span>
            </div>
            <div class="demo-card-label">ประชากรทั้งหมด</div>
            <div class="demo-card-val">${fmtInt(basePop)} <span>คน</span></div>
            <div class="demo-pill hero">${shareOfProv}% ทั้งจังหวัด</div>
          </article>

          <article class="demo-card">
            <div class="demo-card-top"><span class="demo-badge pink">0–4 ปี</span></div>
            <div class="demo-card-label">ปฐมวัย (0–4 ปี)</div>
            <div class="demo-card-val">${fmtInt(age04)} <span>คน</span></div>
            <div class="demo-pill pink">${pct(age04)}%</div>
          </article>

          <article class="demo-card">
            <div class="demo-card-top"><span class="demo-badge amber">5–24 ปี</span></div>
            <div class="demo-card-label">วัยเรียน &amp; วัยรุ่น</div>
            <div class="demo-card-val">${fmtInt(age524)} <span>คน</span></div>
            <div class="demo-pill amber">${pct(age524)}%</div>
          </article>

          <article class="demo-card">
            <div class="demo-card-top"><span class="demo-badge teal">25–59 ปี</span></div>
            <div class="demo-card-label">วัยแรงงาน / ทำงาน</div>
            <div class="demo-card-val">${fmtInt(age2559)} <span>คน</span></div>
            <div class="demo-pill teal">${pct(age2559)}%</div>
          </article>

          <article class="demo-card">
            <div class="demo-card-top"><span class="demo-badge purple">60+ ปี</span></div>
            <div class="demo-card-label">ผู้สูงอายุ (Aging)</div>
            <div class="demo-card-val" style="color:#5B2C83;">${fmtInt(age60)} <span>คน</span></div>
            <div class="demo-pill purple">${pct(age60)}%</div>
          </article>
        </div>
      </section>

      <!-- 2.5 การ์ดเครือข่ายหน่วยบริการสุขภาพ & สสจ./สสอ. (HCODE สธ. 5 & 9 หลัก) -->
      <section class="demo-section" aria-label="สรุปเครือข่ายหน่วยบริการสุขภาพและสำนักงานสาธารณสุข">
        <div class="demo-section-head">
          <div style="display:flex;align-items:center;gap:0.65rem;flex-wrap:wrap;">
            <h2 style="font-size:1.05rem;margin:0;">เครือข่ายหน่วยบริการสุขภาพ (${local.districtCode === 'ALL' ? 'ทั้งจังหวัด 11 อำเภอ' : esc(activeArea.district_th)})</h2>
            <span class="pill-status info">รหัส 5 หลัก &amp; 9 หลักใหม่ (HCODE สธ.)</span>
          </div>
          <div class="toolbar-actions">
            <select id="home-fac-drilldown" class="field-select home-fac-select" aria-label="เลือกสถานบริการเพื่อเจาะลึกข้อมูล">
              <option value="">🔍 เจาะลึกสถานบริการ (${fmtInt(scopedFacilities.length)} แห่ง)...</option>
              ${scopedFacilities
                .map((f) => {
                  const hc5 = formatHcode5(f.hcode);
                  const hc9 = deriveHcode9(hc5, f.facility_type, f.jurisdiction, f.hcode9);
                  return `<option value="${esc(hc5)}">${esc(hc9 || hc5)} — ${esc(f.name_th)}</option>`;
                })
                .join('')}
            </select>
            <a href="${esc(hcodeUrl)}" target="_blank" rel="noopener noreferrer" class="btn btn-sm">HCODE สธ. ↗</a>
            <button type="button" class="btn btn-sm" data-fac-jump="all">ดูทะเบียนทั้งหมด →</button>
          </div>
        </div>

        <div class="fac-6-grid">
          <button type="button" class="demo-card fac-card-btn hero-fac" data-fac-jump="all" title="คลิกเพื่อดูทะเบียนหน่วยบริการทั้งหมด">
            <div class="demo-card-top">
              <span class="demo-badge hero">HCODE 5 &amp; 9 หลัก</span>
              <span style="font-size:0.72rem;opacity:0.85;">ทั้งหมด →</span>
            </div>
            <div class="demo-card-label">หน่วยบริการ &amp; สสจ./สสอ.</div>
            <div class="demo-card-val">${fmtInt(scopedFacilities.length)} <span>แห่ง</span></div>
            <div class="demo-pill hero">เตียงกรอบ ${fmtInt(facBedsTotal)} เตียง</div>
          </button>

          <button type="button" class="demo-card fac-card-btn" data-fac-jump="${facSso > 0 ? 'สำนักงานสาธารณสุขอำเภอ' : 'สำนักงานสาธารณสุขจังหวัด'}" title="คลิกเพื่อดู สสจ. และ สสอ.">
            <div class="demo-card-top"><span class="demo-badge slate">AA / BA · บริหาร</span></div>
            <div class="demo-card-label">สสจ. / สสอ.</div>
            <div class="demo-card-val" style="color:#264253;">${fmtInt(facAdminOffices)} <span>แห่ง</span></div>
            <div class="demo-pill slate">สสจ. ${fmtInt(facSsj)} · สสอ. ${fmtInt(facSso)}</div>
          </button>

          <button type="button" class="demo-card fac-card-btn" data-fac-jump="${facGeneral > 0 && facCommunity === 0 ? 'โรงพยาบาลทั่วไป' : facCommunity > 0 && facGeneral === 0 ? 'โรงพยาบาลชุมชน' : 'โรงพยาบาลทั่วไป'}" title="คลิกเพื่อดูโรงพยาบาลสังกัดกระทรวงสาธารณสุข">
            <div class="demo-card-top"><span class="demo-badge blue">EA · รพท./รพช.</span></div>
            <div class="demo-card-label">โรงพยาบาลรัฐ (สธ.)</div>
            <div class="demo-card-val" style="color:#0B5587;">${fmtInt(facMophHosp)} <span>แห่ง</span></div>
            <div class="demo-pill blue">รพท. ${fmtInt(facGeneral)} · รพช. ${fmtInt(facCommunity)}</div>
          </button>

          <button type="button" class="demo-card fac-card-btn" data-fac-jump="รพ.สต." title="คลิกเพื่อดูรายชื่อ รพ.สต.">
            <div class="demo-card-top"><span class="demo-badge teal">GA · ปฐมภูมิ</span></div>
            <div class="demo-card-label">รพ.สต.</div>
            <div class="demo-card-val" style="color:#0B5D4B;">${fmtInt(facRpst)} <span>แห่ง</span></div>
            <div class="demo-pill teal">${facRpst > 0 ? `ครอบคลุม ${fmtInt(facRpstSubdistCovered)} ตำบล` : 'รอซิงค์ HCODE'}</div>
          </button>

          <button type="button" class="demo-card fac-card-btn" data-fac-jump="${facSsch > 0 ? 'สสช.' : 'สอน.'}" title="คลิกเพื่อดู สสช. และ สอน.">
            <div class="demo-card-top"><span class="demo-badge amber">GA · สสช./สอน.</span></div>
            <div class="demo-card-label">สสช. &amp; สอน.</div>
            <div class="demo-card-val" style="color:#9A5B06;">${fmtInt(facSschSon)} <span>แห่ง</span></div>
            <div class="demo-pill amber">สสช. ${fmtInt(facSsch)} · สอน. ${fmtInt(facSon)}</div>
          </button>

          <button type="button" class="demo-card fac-card-btn" data-fac-jump="${facPrivate > 0 ? 'โรงพยาบาลเอกชน' : 'โรงพยาบาลกระทรวงอื่น'}" title="คลิกเพื่อดูโรงพยาบาลกระทรวงอื่นและเอกชน">
            <div class="demo-card-top"><span class="demo-badge purple">FA / HA · นอก สธ.</span></div>
            <div class="demo-card-label">รพ.ทหาร &amp; เอกชน</div>
            <div class="demo-card-val" style="color:#5B2C83;">${fmtInt(facOther)} <span>แห่ง</span></div>
            <div class="demo-pill purple">ทบ. ${fmtInt(facMil)} · เอกชน ${fmtInt(facPrivate)}</div>
          </button>
        </div>
      </section>

      <!-- 3. STICKY FILTER BAR (ปี 2567 / 2568 / 2569 + 11 อำเภอ) -->
      <section class="strat-filter-bar" aria-label="ตัวกรองข้อมูลสถานการณ์และกราฟ">
        <div style="display:flex;align-items:center;gap:0.65rem;flex-wrap:wrap;">
          <strong style="font-size:0.86rem;color:var(--ink-secondary);">ตัวกรองข้อมูลสถานการณ์ &amp; กราฟ:</strong>
          <div class="source-toggle" role="group" aria-label="เลือกปีข้อมูล">
            ${[2567, 2568, 2569]
              .map((y) => `<button type="button" class="toggle-opt ${local.fiscalYear === y ? 'active' : ''}" data-yr-pick="${y}">${y}</button>`)
              .join('')}
          </div>
        </div>
        <div style="display:flex;align-items:center;gap:0.55rem;flex-wrap:wrap;">
          <label for="strat-district-select" style="font-size:0.84rem;font-weight:600;color:var(--ink-secondary);">พื้นที่:</label>
          <select id="strat-district-select" class="field-select">
            <option value="ALL" ${local.districtCode === 'ALL' ? 'selected' : ''}>ภาพรวมทั้งจังหวัดเพชรบูรณ์ (11 อำเภอ)</option>
            ${districts
              .map(
                (d) =>
                  `<option value="${esc(d.district_code)}" ${local.districtCode === d.district_code ? 'selected' : ''}>${esc(d.district_th)} (${fmtInt(isDopa ? d.pop_dopa : d.pop_hdc)} คน)</option>`
              )
              .join('')}
          </select>
          ${
            local.districtCode !== 'ALL'
              ? '<button type="button" id="btn-reset-district" class="btn btn-sm btn-danger">✕ ดูทั้งจังหวัด</button>'
              : ''
          }
        </div>
      </section>

      <!-- 4. POPULATION PYRAMID + ELDERLY ADL -->
      <div class="charts-grid" style="margin-bottom:1.25rem;">
        <article class="panel col-6">
          <div class="panel-head">
            <div>
              <h3 class="panel-title">ปิรามิดประชากร (${local.popSource}) · 17 ช่วงอายุ (ปี ${local.fiscalYear})</h3>
              <p class="panel-desc">
                <span style="color:#0E6BA8;font-weight:600;">ชาย: ${fmtInt(maleCount)} คน (${malePct}%)</span>
                &nbsp;·&nbsp;
                <span style="color:#C45B7A;font-weight:600;">หญิง: ${fmtInt(femaleCount)} คน (${femalePct}%)</span>
              </p>
            </div>
            <span class="pill-status ${agingBadge.cls}">${agingBadge.text}</span>
          </div>
          <div class="panel-body">
            <div class="chart-box tall">
              <canvas id="chart-strat-pyramid" aria-label="กราฟปิรามิดประชากร 17 ช่วงอายุ"></canvas>
            </div>
          </div>
        </article>

        <article class="panel col-6">
          <div class="panel-head">
            <div>
              <h3 class="panel-title">จำแนกผู้สูงอายุตามความสามารถ (ADL / LTC)</h3>
              <p class="panel-desc">อ้างอิง MoPH Open Data <code>s_aged10</code> · ${esc(activeArea.district_th)}</p>
            </div>
            <span class="pill-status info">ประเมินแล้ว ${fmtInt(activeArea.adl_assessed)} ราย (${adlCov}%)</span>
          </div>
          <div class="panel-body" style="display:flex;flex-direction:column;gap:1rem;">
            <div class="adl-3-grid">
              <div class="adl-box social">
                <div class="adl-title">กลุ่มติดสังคม (result11)</div>
                <div class="adl-val">${fmtInt(activeArea.adl_social)} <span>ราย</span></div>
                <div class="adl-sub">${activeArea.adl_assessed ? ((activeArea.adl_social * 100) / activeArea.adl_assessed).toFixed(1) : '0.0'}% ของผู้ประเมิน</div>
              </div>
              <div class="adl-box home">
                <div class="adl-title">กลุ่มติดบ้าน (result12)</div>
                <div class="adl-val">${fmtInt(activeArea.adl_home)} <span>ราย</span></div>
                <div class="adl-sub">${activeArea.adl_assessed ? ((activeArea.adl_home * 100) / activeArea.adl_assessed).toFixed(1) : '0.0'}% ของผู้ประเมิน</div>
              </div>
              <div class="adl-box bed">
                <div class="adl-title">กลุ่มติดเตียง (result13)</div>
                <div class="adl-val">${fmtInt(activeArea.adl_bed)} <span>ราย</span></div>
                <div class="adl-sub">${activeArea.adl_assessed ? ((activeArea.adl_bed * 100) / activeArea.adl_assessed).toFixed(1) : '0.0'}% ของผู้ประเมิน</div>
              </div>
            </div>

            <div class="calc-preview-box">
              <strong>สรุปสถานการณ์สุขภาพ (${esc(activeArea.district_th)} · ปี ${local.fiscalYear}):</strong><br>
              • เบาหวานควบคุมน้ำตาลได้ดี: <strong>${activeArea.dm_control_pct !== null ? fmtDec(activeArea.dm_control_pct) + '%' : '—'}</strong> (เกณฑ์ ≥ 40%) · ความดันคุมได้ดี: <strong>${activeArea.ht_control_pct !== null ? fmtDec(activeArea.ht_control_pct) + '%' : '—'}</strong> (เกณฑ์ ≥ 50%)<br>
              • โรคจากฝุ่น PM2.5: <strong>${activeArea.pm25_rate !== null ? fmtDec(activeArea.pm25_rate) : '—'}</strong> ต่อแสน · อุบัติเหตุ MVA: <strong>${activeArea.mva_fatality_rate !== null ? fmtDec(activeArea.mva_fatality_rate) : '—'}</strong> ต่อแสน<br>
              • ฆ่าตัวตายสำเร็จ: <strong>${activeArea.suicide_rate !== null ? fmtDec(activeArea.suicide_rate) : '—'}</strong> ต่อแสน · ไข้เลือดออก: <strong>${activeArea.dengue_incidence_rate !== null ? fmtDec(activeArea.dengue_incidence_rate) : '—'}</strong> ต่อแสน
            </div>
          </div>
        </article>
      </div>

      <!-- 5. TOP 10 CAUSES OF DEATH + TOP 10 MORBIDITY (OPD / IPD) -->
      <div class="charts-grid" style="margin-bottom:1.25rem;">
        <article class="panel col-6">
          <div class="panel-head">
            <div>
              <h3 class="panel-title">สาเหตุการตายสำคัญ (Top 10 Causes of Death · ปี ${local.fiscalYear})</h3>
              <p class="panel-desc">ซิงค์จากระบบกลุ่มงานพัฒนายุทธศาสตร์ฯ (<code>HEALTH_CAUSES</code>)</p>
            </div>
          </div>
          <div class="panel-body">
            <div class="chart-box tall">
              <canvas id="chart-strat-causes" aria-label="กราฟสาเหตุการตายสำคัญ 10 อันดับ"></canvas>
            </div>
          </div>
        </article>

        <article class="panel col-6">
          <div class="panel-head">
            <div>
              <h3 class="panel-title">สาเหตุการป่วยสำคัญ (Top 10 ${local.morbTab} · ปี ${local.fiscalYear})</h3>
              <p class="panel-desc">ผู้ป่วยนอก (OPD) และผู้ป่วยใน (IPD) จากระบบกลุ่มงานพัฒนายุทธศาสตร์ฯ</p>
            </div>
            <div class="source-toggle" role="group" aria-label="เลือกประเภทผู้ป่วย">
              <button type="button" class="toggle-opt ${local.morbTab === 'OPD' ? 'active' : ''}" data-morb-tab="OPD">OPD (ผู้ป่วยนอก)</button>
              <button type="button" class="toggle-opt ${local.morbTab === 'IPD' ? 'active' : ''}" data-morb-tab="IPD">IPD (ผู้ป่วยใน)</button>
            </div>
          </div>
          <div class="panel-body">
            <div class="chart-box tall">
              <canvas id="chart-strat-morb" aria-label="กราฟสาเหตุการป่วยสำคัญ 10 อันดับ"></canvas>
            </div>
          </div>
        </article>
      </div>

      <!-- 6. 11-DISTRICT HOTSPOT RANKING -->
      <div class="panel" style="margin-bottom:1.25rem;">
        <div class="panel-head">
          <div>
            <h3 class="panel-title">เปรียบเทียบสถานการณ์โรคและภัยสุขภาพ 11 อำเภอ (Hotspot Ranking · ปี ${local.fiscalYear})</h3>
            <p class="panel-desc">
              ตัวชี้วัดที่เลือก: <strong>${esc(activeMetric.label)}</strong>
              ${activeMetric.benchmark !== null ? ` · เกณฑ์อ้างอิง ${activeMetric.benchmark}${activeMetric.unit}` : ''}
            </p>
          </div>
        </div>
        <div class="panel-body">
          <div class="hotspot-pills" role="group" aria-label="เลือกตัวชี้วัดเปรียบเทียบ 11 อำเภอ">
            ${HOTSPOT_METRICS.map(
              (m) =>
                `<button type="button" class="pill-btn ${m.key === local.hotspotMetric ? 'active' : ''}" data-hotspot-key="${m.key}">${esc(m.label)}</button>`
            ).join('')}
          </div>
          <div class="chart-box tall" style="margin-top:0.75rem;">
            <canvas id="chart-strat-hotspot" aria-label="กราฟเปรียบเทียบสถานการณ์สุขภาพ 11 อำเภอ"></canvas>
          </div>
        </div>
      </div>

      <!-- 7. DISTRICT SITUATION MATRIX (11 DISTRICTS CLICKABLE) -->
      <div class="panel" style="margin-bottom:1.5rem;">
        <div class="panel-head">
          <div>
            <h3 class="panel-title">ตารางเปรียบเทียบสถานการณ์สุขภาพ 11 อำเภอ (District Situation Matrix · ปี ${local.fiscalYear})</h3>
            <p class="panel-desc">คลิกแถวอำเภอใดก็ได้เพื่อกรองข้อมูลทั้งหน้า Dashboard เป็นของอำเภอนั้นทันที</p>
          </div>
        </div>
        <div tabindex="0" role="region" aria-label="ตารางเปรียบเทียบสถานการณ์สุขภาพ 11 อำเภอ" class="table-wrapper">
          <table class="stats-table">
            <thead>
              <tr>
                <th>อำเภอ</th>
                <th>ประชากร DOPA (คน)</th>
                <th>ประชากร HDC (คน)</th>
                <th>สูงอายุ 60+ (%)</th>
                <th>เบาหวานคุมได้ (%)</th>
                <th>ความดันคุมได้ (%)</th>
                <th>ป่วย PM2.5 (/แสน)</th>
                <th>MVA (/แสน)</th>
                <th>สถานพยาบาล</th>
              </tr>
            </thead>
            <tbody>
              <tr class="row-total clickable-row ${local.districtCode === 'ALL' ? 'row-selected' : ''}" data-pick-dist="ALL">
                <th scope="row">ภาพรวมทั้งจังหวัดเพชรบูรณ์ (11 อำเภอ)</th>
                <td class="num">${fmtInt(provAgg.pop_dopa)}</td>
                <td class="num">${fmtInt(provAgg.pop_hdc)}</td>
                <td class="num">${fmtDec(provAgg.aging_pct)}%</td>
                <td class="num">${fmtDec(provAgg.dm_control_pct)}%</td>
                <td class="num">${fmtDec(provAgg.ht_control_pct)}%</td>
                <td class="num">${fmtDec(provAgg.pm25_rate)}</td>
                <td class="num">${fmtDec(provAgg.mva_fatality_rate)}</td>
                <td class="num">${fmtInt(computeT55(db.t5_5 || []).totals.total_facilities)}</td>
              </tr>
              ${districts
                .map((d) => {
                  const fac = t55Map.get(d.district_th);
                  const selected = local.districtCode === d.district_code;
                  const dmLow = d.dm_control_pct !== null && d.dm_control_pct < 40;
                  const htLow = d.ht_control_pct !== null && d.ht_control_pct < 50;
                  return `
                    <tr class="clickable-row ${selected ? 'row-selected' : ''}" data-pick-dist="${esc(d.district_code)}">
                      <th scope="row">${esc(d.district_th)}</th>
                      <td class="num"><strong>${fmtInt(d.pop_dopa)}</strong></td>
                      <td class="num">${fmtInt(d.pop_hdc)}</td>
                      <td class="num">${fmtDec(d.aging_pct)}%</td>
                      <td class="num" style="${dmLow ? 'color:var(--accent-death);font-weight:700;' : 'color:var(--accent-birth);font-weight:600;'}">${fmtDec(d.dm_control_pct)}%</td>
                      <td class="num" style="${htLow ? 'color:var(--accent-death);font-weight:700;' : 'color:var(--accent-birth);font-weight:600;'}">${fmtDec(d.ht_control_pct)}%</td>
                      <td class="num">${fmtDec(d.pm25_rate)}</td>
                      <td class="num">${fmtDec(d.mva_fatality_rate)}</td>
                      <td class="num">${fac ? fmtInt(fac.total_facilities) : '—'}</td>
                    </tr>
                  `;
                })
                .join('')}
            </tbody>
          </table>
        </div>
      </div>

      <!-- 8. 6-SOURCE CONNECTIVITY REGISTRY -->
      <section aria-labelledby="sources-heading" style="margin-bottom:0.5rem;">
        <div style="display:flex;justify-content:space-between;align-items:baseline;margin-bottom:0.75rem;flex-wrap:wrap;gap:0.5rem;">
          <h2 id="sources-heading" style="font-size:1.1rem;">ทะเบียนการเชื่อมโยง 6 แหล่งข้อมูลหลัก</h2>
          <span style="font-size:0.82rem;color:var(--ink-muted);">คลิกเปิดเว็บต้นทาง หรือจัดการซิงค์/นำเข้า CSV ได้ที่ระบบหลังบ้าน</span>
        </div>
        <div id="overview-sources-grid" class="sources-grid"></div>
      </section>
    `;

    renderDataSourcesStrip(container.querySelector('#overview-sources-grid'), db.dataSources || []);
    renderCharts(activePyramid, districts, deathTop10, morbTop10);

    // Event bindings
    container.querySelectorAll('[data-pop-src]').forEach((btn) => {
      btn.addEventListener('click', () => {
        local.popSource = btn.dataset.popSrc;
        render();
      });
    });

    container.querySelectorAll('[data-yr-pick]').forEach((btn) => {
      btn.addEventListener('click', () => {
        local.fiscalYear = Number(btn.dataset.yrPick);
        render();
      });
    });

    container.querySelectorAll('[data-morb-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        local.morbTab = btn.dataset.morbTab;
        render();
      });
    });

    container.querySelector('#strat-district-select')?.addEventListener('change', (e) => {
      local.districtCode = e.target.value;
      render();
    });

    container.querySelector('#btn-reset-district')?.addEventListener('click', () => {
      local.districtCode = 'ALL';
      render();
    });

    container.querySelectorAll('[data-hotspot-key]').forEach((btn) => {
      btn.addEventListener('click', () => {
        local.hotspotMetric = btn.dataset.hotspotKey;
        render();
      });
    });

    container.querySelectorAll('[data-pick-dist]').forEach((tr) => {
      tr.addEventListener('click', () => {
        local.districtCode = tr.dataset.pickDist;
        render();
        container.querySelector('.demo-section')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
    });

    container.querySelector('#btn-export-11dist')?.addEventListener('click', () => {
      const headers = ['district_code', 'district_th', 'pop_dopa', 'dopa_0_4', 'dopa_5_24', 'dopa_25_59', 'dopa_60_plus', 'pop_hdc', 'aging_pct', 'dm_control_pct', 'ht_control_pct', 'pm25_rate', 'mva_fatality_rate', 'suicide_rate', 'dengue_incidence_rate'];
      downloadCsv(
        `phetchabun_11districts_${local.fiscalYear}_${getThaiDateStr()}.csv`,
        headers,
        districts.map((d) => headers.map((h) => d[h] ?? ''))
      );
      showToast(`ส่งออกไฟล์ CSV สถานการณ์สุขภาพ 11 อำเภอ (ปี ${local.fiscalYear}) เรียบร้อยแล้ว`);
    });

    container.querySelector('#btn-export-top10')?.addEventListener('click', () => {
      const rows = [
        ...deathTop10.map((r) => ['DEATH', local.fiscalYear, r.rank_no, r.icd_group, r.disease_name, r.case_count, r.rate_per_100k]),
        ...morbTop10.map((r) => [local.morbTab, local.fiscalYear, r.rank_no, r.icd_group, r.disease_name, r.case_count, r.rate_per_100k]),
      ];
      downloadCsv(
        `phetchabun_top10_causes_${local.fiscalYear}_${getThaiDateStr()}.csv`,
        ['type', 'fiscal_year', 'rank_no', 'icd_group', 'disease_name', 'case_count', 'rate_per_100k'],
        rows
      );
      showToast(`ส่งออกไฟล์ CSV Top 10 ป่วย/ตาย (ปี ${local.fiscalYear}) เรียบร้อยแล้ว`);
    });

    container.querySelector('#btn-export-json')?.addEventListener('click', () => onExportJson?.());
    container.querySelector('#btn-print-report')?.addEventListener('click', () => window.print());
    container.querySelector('#btn-jump-keystats')?.addEventListener('click', () => onJumpToView?.('tables'));
    container.querySelector('#home-fac-drilldown')?.addEventListener('change', (e) => {
      const selectedHcode = e.target.value;
      if (!selectedHcode) return;
      if (onJumpToArea) {
        onJumpToArea({
          districtCode: local.districtCode === 'ALL' ? 'all' : local.districtCode,
          facilityType: 'all',
          selectedHcode,
          activeTab: 'facilities',
        });
      } else {
        onJumpToView?.('area');
      }
    });

    container.querySelectorAll('[data-fac-jump]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const facilityType = btn.dataset.facJump || 'all';
        if (onJumpToArea) {
          onJumpToArea({
            districtCode: local.districtCode === 'ALL' ? 'all' : local.districtCode,
            facilityType,
            activeTab: 'facilities',
          });
        } else {
          onJumpToView?.('area');
        }
      });
    });
  }

  return { render };
}
