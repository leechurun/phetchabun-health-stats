/**
 * Strategic Planning Group — Homepage Dashboard Controller
 * "Health Situation & Demographics (ข้อมูลพื้นฐานสาธารณสุขและภาระโรคระดับจังหวัด)"
 * Strictly excludes budget (งบประมาณ) and projects (โครงการ).
 * Uses Asia/Bangkok (Thailand) timezone for all timestamps & exports.
 */
import { DEFAULT_CONFIG } from './config.js';
import { computeT53, computeT55, fmtInt, fmtDec, num } from './calculations.js';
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
  { key: 'aging_pct', label: 'สัดส่วนผู้สูงอายุ 60+ ปี (%)', unit: '%', benchmark: 20, dir: 'neutral', color: '#5A4A9C' },
];

export function createStrategicDashboard({ container, getState, onJumpToView, onExportJson, showToast }) {
  const local = {
    districtCode: 'ALL', // 'ALL' | '6701'..'6711'
    popSource: 'HDC',    // 'HDC' (TypeArea 1,3 complete 11 districts) | 'DOPA'
    causesYear: 2568,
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
    const bandMap = new Map();
    let pop_hdc = 0, male_hdc = 0, female_hdc = 0;
    let age_0_4 = 0, age_5_24 = 0, age_25_59 = 0, age_60_plus = 0;
    let adl_target = 0, adl_social = 0, adl_home = 0, adl_bed = 0, adl_assessed = 0;
    let dm_ct = 0, dm_cr = 0, ht_ct = 0, ht_cr = 0, pm25_cases = 0;

    districts.forEach((d) => {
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
      dm_ct += Number(d.dm_control_target || 0);
      dm_cr += Number(d.dm_control_result || 0);
      ht_ct += Number(d.ht_control_target || 0);
      ht_cr += Number(d.ht_control_result || 0);
      pm25_cases += Number(d.pm25_cases || 0);

      (d.pyramid || []).forEach((b) => {
        if (!bandMap.has(b.band)) bandMap.set(b.band, { band: b.band, male: 0, female: 0, total: 0 });
        const acc = bandMap.get(b.band);
        acc.male += Number(b.male || 0);
        acc.female += Number(b.female || 0);
        acc.total += Number(b.total || 0);
      });
    });

    return {
      district_code: 'ALL',
      district_th: 'ภาพรวมทั้งจังหวัดเพชรบูรณ์ (11 อำเภอ)',
      pop_hdc,
      male_hdc,
      female_hdc,
      age_0_4,
      age_5_24,
      age_25_59,
      age_60_plus,
      aging_pct: pop_hdc ? Math.round((age_60_plus * 10000) / pop_hdc) / 100 : 0,
      pyramid: [...bandMap.values()],
      adl_target,
      adl_social,
      adl_home,
      adl_bed,
      adl_assessed,
      dm_control_pct: dm_ct ? Math.round((dm_cr * 10000) / dm_ct) / 100 : null,
      ht_control_pct: ht_ct ? Math.round((ht_cr * 10000) / ht_ct) / 100 : null,
      pm25_cases,
      pm25_rate: pop_hdc ? Math.round((pm25_cases * 10000000) / pop_hdc) / 100 : null,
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

  function renderCharts(activeArea, districts, db, popMap, calcMode) {
    if (typeof window.Chart === 'undefined') return;
    window.Chart.defaults.font.family = "'IBM Plex Sans Thai', 'Sarabun', sans-serif";
    window.Chart.defaults.color = '#465853';

    // 1. Population Pyramid (17 age bands — Butterfly Horizontal Bar)
    const pyrCanvas = container.querySelector('#chart-strat-pyramid');
    if (pyrCanvas && activeArea.pyramid?.length) {
      destroyChart('pyramid');
      const ordered = [...activeArea.pyramid].reverse(); // 80+ at top, 0-4 at bottom
      const maxVal = Math.max(...ordered.map((b) => Math.max(b.male, b.female)), 100);
      const niceMax = Math.ceil(maxVal / 1000) * 1000 || Math.ceil(maxVal * 1.15);

      charts.pyramid = new window.Chart(pyrCanvas, {
        type: 'bar',
        data: {
          labels: ordered.map((b) => b.band),
          datasets: [
            {
              label: 'ชาย (คน)',
              data: ordered.map((b) => -Math.abs(b.male)),
              backgroundColor: '#0E6BA8',
              borderRadius: 3,
              barPercentage: 0.85,
            },
            {
              label: 'หญิง (คน)',
              data: ordered.map((b) => Math.abs(b.female)),
              backgroundColor: '#D65D7A',
              borderRadius: 3,
              barPercentage: 0.85,
            },
          ],
        },
        options: {
          indexAxis: 'y',
          responsive: true,
          maintainAspectRatio: false,
          plugins: {
            legend: { position: 'top', align: 'center' },
            tooltip: {
              callbacks: {
                label: (ctx) => `${ctx.dataset.label}: ${Math.abs(Number(ctx.raw)).toLocaleString('th-TH')} คน`,
              },
            },
          },
          scales: {
            x: {
              stacked: false,
              min: -niceMax,
              max: niceMax,
              grid: { color: 'rgba(20, 36, 32, 0.06)' },
              ticks: {
                callback: (v) => Math.abs(Number(v)).toLocaleString('th-TH'),
              },
            },
            y: {
              stacked: true,
              grid: { display: false },
            },
          },
        },
      });
    }

    // 2. Top 10 Causes of Death (Single Source of Truth)
    const causesCanvas = container.querySelector('#chart-strat-causes');
    if (causesCanvas) {
      destroyChart('causes');
      const computed = computeT53(db.t5_3 || [], popMap, calcMode);
      const rows = computed
        .filter((r) => r.year_be === local.causesYear && r.cause_th !== 'อื่น ๆ')
        .sort((a, b) => b.deaths_total - a.deaths_total)
        .slice(0, 10);

      const shorten = (txt) => (txt.length > 26 ? `${txt.slice(0, 24)}…` : txt);
      charts.causes = new window.Chart(causesCanvas, {
        type: 'bar',
        data: {
          labels: rows.map((r, i) => `${i + 1}. ${shorten(r.cause_th)}`),
          datasets: [
            { label: 'ชาย (คน)', data: rows.map((r) => r.deaths_male), backgroundColor: '#0E6BA8', borderRadius: 3 },
            { label: 'หญิง (คน)', data: rows.map((r) => r.deaths_female), backgroundColor: '#D65D7A', borderRadius: 3 },
          ],
        },
        options: {
          indexAxis: 'y',
          responsive: true,
          maintainAspectRatio: false,
          plugins: {
            legend: { position: 'top', align: 'end' },
            tooltip: {
              callbacks: {
                title: (items) => rows[items[0].dataIndex]?.cause_th || '',
                label: (ctx) => `${ctx.dataset.label}: ${Number(ctx.raw).toLocaleString('th-TH')} คน`,
              },
            },
          },
          scales: {
            x: { stacked: true, grid: { color: 'rgba(20, 36, 32, 0.07)' } },
            y: { stacked: true, grid: { display: false } },
          },
        },
      });
    }

    // 3. 11-District Hotspot Ranking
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
            tooltip: {
              callbacks: {
                label: (ctx) => `${fmtDec(ctx.raw)}${metric.unit}`,
              },
            },
          },
          scales: {
            x: {
              beginAtZero: true,
              grid: { color: 'rgba(20, 36, 32, 0.07)' },
              ticks: { callback: (v) => `${Number(v).toLocaleString('th-TH')}` },
            },
            y: { grid: { display: false } },
          },
        },
      });
    }
  }

  function render() {
    if (!container) return;
    const { db, popMap, calcMode } = getState();
    if (!db) return;

    const sit = db.strategicSituation || { fiscal_year: 2569, adl_year: 2568, districts: [] };
    // Dynamically overlay newest live DOPA_Population rows onto districts so DOPA API Sync reflects immediately
    const liveDopaRows = [...(db.dopaPopulation || [])].sort(
      (a, b) => (Number(b.year_be || 0) * 100 + Number(b.month || 0)) - (Number(a.year_be || 0) * 100 + Number(a.month || 0))
    );
    const liveDopaDistMap = new Map();
    liveDopaRows.forEach((r) => {
      if (r.geo_level === 'district' && r.district_code && num(r.total) !== null && !liveDopaDistMap.has(String(r.district_code))) {
        liveDopaDistMap.set(String(r.district_code), num(r.total));
      }
    });
    const districts = (sit.districts || []).map((d) => ({
      ...d,
      pop_dopa: liveDopaDistMap.has(String(d.district_code)) ? liveDopaDistMap.get(String(d.district_code)) : d.pop_dopa,
    }));
    const provAgg = aggregateProvince(districts);
    const activeArea =
      local.districtCode === 'ALL'
        ? provAgg
        : districts.find((d) => d.district_code === local.districtCode) || provAgg;

    const dopaProv = liveDopaRows.find((d) => d.geo_level === 'province' && num(d.total) !== null);
    const midYearPop = popMap.get(2568)?.total || 955473;
    const dopaProvTotal = num(dopaProv?.total) || 996972;

    // Choose displayed population total according to Dual-Source toggle
    const isDopa = local.popSource === 'DOPA';
    const dopaAreaTotal =
      local.districtCode === 'ALL'
        ? dopaProvTotal
        : num(activeArea.pop_dopa);

    // If DOPA selected and district DOPA is available, scale 5-age-group proportions cleanly; otherwise show exact HDC TypeArea 1,3 counts
    const basePop = isDopa && dopaAreaTotal ? dopaAreaTotal : activeArea.pop_hdc;
    const scale = isDopa && dopaAreaTotal && activeArea.pop_hdc ? dopaAreaTotal / activeArea.pop_hdc : 1;
    const age04 = Math.round(activeArea.age_0_4 * scale);
    const age524 = Math.round(activeArea.age_5_24 * scale);
    const age2559 = Math.round(activeArea.age_25_59 * scale);
    const age60 = Math.round(activeArea.age_60_plus * scale);
    const pct = (v) => (basePop ? ((v * 100) / basePop).toFixed(1) : '0.0');
    const shareOfProv =
      local.districtCode === 'ALL'
        ? '100.0'
        : isDopa && dopaAreaTotal
        ? ((dopaAreaTotal * 100) / dopaProvTotal).toFixed(1)
        : provAgg.pop_hdc
        ? ((activeArea.pop_hdc * 100) / provAgg.pop_hdc).toFixed(1)
        : '0.0';

    const agingPct = basePop ? (age60 * 100) / basePop : 0;
    const agingBadge = agingStageBadge(agingPct);
    const malePct = activeArea.pop_hdc ? ((activeArea.male_hdc * 100) / activeArea.pop_hdc).toFixed(1) : '0.0';
    const femalePct = activeArea.pop_hdc ? ((activeArea.female_hdc * 100) / activeArea.pop_hdc).toFixed(1) : '0.0';
    const hdcVsDopaPct = dopaProvTotal ? ((provAgg.pop_hdc * 100) / dopaProvTotal).toFixed(1) : '—';

    const adlCov = activeArea.adl_target ? ((activeArea.adl_assessed * 100) / activeArea.adl_target).toFixed(1) : '0.0';
    const t55Map = new Map(computeT55(db.t5_5 || []).rows.map((r) => [r.district_th, r]));
    const activeMetric = HOTSPOT_METRICS.find((m) => m.key === local.hotspotMetric) || HOTSPOT_METRICS[0];
    const strategicUrl = (db.dataSources || []).find((s) => s.id === 'src-04')?.portal_url || DEFAULT_CONFIG.STRATEGIC_PORTAL_URL;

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
              พื้นที่ที่แสดง: <strong>${esc(activeArea.district_th)}</strong> · ปีงบประมาณ: <strong>${sit.fiscal_year || 2569}</strong> ·
              ฐานประชากร: <strong>${isDopa ? 'ทะเบียนราษฎร์ (DOPA)' : 'อาศัยจริง (HDC TypeArea 1,3)'}</strong> ·
              เวลาประเทศไทย (Asia/Bangkok · UTC+7)
            </p>
          </div>
          <div class="toolbar-actions">
            <a href="${esc(strategicUrl)}" target="_blank" rel="noopener noreferrer" class="btn btn-sm">เปิดระบบกลุ่มงานยุทธศาสตร์ ↗</a>
          </div>
        </div>

        <div class="strat-chips-row">
          <span class="strat-chip">ช่วงเวลาข้อมูล: MoPH Open Data (${esc(formatThaiDateTime(sit.synced_at_th))})</span>
          <span class="strat-chip">ทะเบียนราษฎร์ DOPA: <strong>${fmtInt(dopaProvTotal)} คน</strong> (กลางปี สป.สธ. ${fmtInt(midYearPop)})</span>
          <span class="strat-chip">HDC อาศัยจริง (2569): <strong>${fmtInt(provAgg.pop_hdc)} คน</strong> (${hdcVsDopaPct}% ของ DOPA)</span>
          <span class="strat-chip ok">ภาระโรค &amp; NCDs: ซิงค์ครบ 11 อำเภอแล้ว</span>
        </div>

        <div class="toolbar-actions" style="margin-top:0.85rem;">
          <button type="button" id="btn-export-11dist" class="btn btn-sm btn-primary">Export 11 อำเภอ (CSV)</button>
          <button type="button" id="btn-export-top10" class="btn btn-sm btn-primary">Export Top 10 สาเหตุการตาย (CSV)</button>
          <button type="button" id="btn-export-json" class="btn btn-sm">ส่งออก JSON</button>
          <button type="button" id="btn-print-report" class="btn btn-sm">พิมพ์รายงาน A4</button>
          <button type="button" id="btn-jump-keystats" class="btn btn-sm">ดูสถิติข้อมูลที่สำคัญ →</button>
        </div>
      </section>

      <!-- 2. โครงสร้างประชากร 5 กลุ่มวัย (5 KPI CARDS MATCHING PB-HSI) -->
      <section class="demo-section">
        <div class="demo-section-head">
          <div style="display:flex;align-items:center;gap:0.75rem;flex-wrap:wrap;">
            <h2 style="font-size:1.05rem;margin:0;">โครงสร้างประชากร 5 กลุ่มวัย (ปี ${sit.fiscal_year || 2569})</h2>
            <div class="source-toggle" role="group" aria-label="เลือกฐานประชากร">
              <button type="button" class="toggle-opt ${!isDopa ? 'active' : ''}" data-pop-src="HDC">อาศัยจริง (HDC TypeArea 1,3)</button>
              <button type="button" class="toggle-opt ${isDopa ? 'active' : ''}" data-pop-src="DOPA">ทะเบียนราษฎร์ (DOPA)</button>
            </div>
          </div>
          <span style="font-size:0.84rem;color:var(--brand-primary);font-weight:600;">
            ${local.districtCode === 'ALL' ? `ประชากรรวม 11 อำเภอ (${local.popSource})` : `คิดเป็น ${shareOfProv}% ของทั้งจังหวัด (${local.popSource})`}
          </span>
        </div>

        ${
          isDopa && local.districtCode !== 'ALL' && !dopaAreaTotal
            ? `<div class="notice-bar warn" style="margin-bottom:0.85rem;">
                <div class="notice-content">
                  <strong>ยังไม่ได้นำเข้ายอด DOPA รายอำเภอของ ${esc(activeArea.district_th)}</strong>
                  <span>ระบบแสดงข้อมูลประชากรอาศัยจริง (HDC TypeArea 1,3) แทนชั่วคราว — สามารถนำเข้า CSV ทะเบียนราษฎร์เพิ่มได้ในระบบหลังบ้าน</span>
                </div>
              </div>`
            : ''
        }

        <div class="demo-5-grid">
          <article class="demo-card hero">
            <div class="demo-card-top">
              <span class="demo-badge hero">${isDopa && dopaAreaTotal ? 'DOPA ทะเบียนราษฎร์' : 'HDC TypeArea 1,3'}</span>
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

      <!-- 3. STICKY FILTER BAR -->
      <section class="strat-filter-bar" aria-label="ตัวกรองข้อมูลสถานการณ์และกราฟ">
        <div style="display:flex;align-items:center;gap:0.65rem;flex-wrap:wrap;">
          <strong style="font-size:0.86rem;color:var(--ink-secondary);">ตัวกรองข้อมูลสถานการณ์ &amp; กราฟ:</strong>
          <span class="pill-status ok">ปีข้อมูล OpenData: ${sit.fiscal_year || 2569}</span>
          <span class="pill-status info">ADL: ปี ${sit.adl_year || 2568}</span>
        </div>
        <div style="display:flex;align-items:center;gap:0.55rem;flex-wrap:wrap;">
          <label for="strat-district-select" style="font-size:0.84rem;font-weight:600;color:var(--ink-secondary);">พื้นที่:</label>
          <select id="strat-district-select" class="field-select">
            <option value="ALL" ${local.districtCode === 'ALL' ? 'selected' : ''}>ภาพรวมทั้งจังหวัดเพชรบูรณ์ (11 อำเภอ)</option>
            ${districts
              .map(
                (d) =>
                  `<option value="${esc(d.district_code)}" ${local.districtCode === d.district_code ? 'selected' : ''}>${esc(d.district_th)} (${fmtInt(d.pop_hdc)} คน)</option>`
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

      <!-- 4. POPULATION PYRAMID + ELDERLY ADL (2-COLUMN) -->
      <div class="charts-grid" style="margin-bottom:1.25rem;">
        <article class="panel col-6">
          <div class="panel-head">
            <div>
              <h3 class="panel-title">ปิรามิดประชากร (${local.popSource}) · 17 ช่วงอายุ</h3>
              <p class="panel-desc">
                <span style="color:#0E6BA8;font-weight:600;">ชาย: ${fmtInt(activeArea.male_hdc)} คน (${malePct}%)</span>
                &nbsp;·&nbsp;
                <span style="color:#C45B7A;font-weight:600;">หญิง: ${fmtInt(activeArea.female_hdc)} คน (${femalePct}%)</span>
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
              <p class="panel-desc">อ้างอิง MoPH Open Data <code>s_aged10</code> (ปี ${sit.adl_year || 2568}) · ${esc(activeArea.district_th)}</p>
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
              <strong>สรุปสถานการณ์ผู้สูงอายุและโรคเรื้อรัง (${esc(activeArea.district_th)}):</strong><br>
              • เป้าหมายผู้สูงอายุ (<code>s_aged10</code>): <strong>${fmtInt(activeArea.adl_target)} คน</strong> · ประเมิน ADL แล้ว <strong>${fmtInt(activeArea.adl_assessed)} ราย</strong><br>
              • เบาหวานควบคุมน้ำตาลได้ดี (<code>s_dm_control</code>): <strong>${activeArea.dm_control_pct !== null ? fmtDec(activeArea.dm_control_pct) + '%' : '—'}</strong> (เกณฑ์ ≥ 40%)<br>
              • ความดันโลหิตสูงควบคุมได้ดี (<code>s_ht_control</code>): <strong>${activeArea.ht_control_pct !== null ? fmtDec(activeArea.ht_control_pct) + '%' : '—'}</strong> (เกณฑ์ ≥ 50%)<br>
              • ผู้ป่วยโรคจากฝุ่น PM2.5 (<code>s_pm25_disease</code>): <strong>${fmtInt(activeArea.pm25_cases)} ราย</strong> (${activeArea.pm25_rate !== null ? fmtDec(activeArea.pm25_rate) : '—'} ต่อแสน ปชก.)
            </div>
          </div>
        </article>
      </div>

      <!-- 5. TOP 10 CAUSES OF DEATH + 11-DISTRICT HOTSPOT RANKING -->
      <div class="charts-grid" style="margin-bottom:1.25rem;">
        <article class="panel col-6">
          <div class="panel-head">
            <div>
              <h3 class="panel-title">สาเหตุการตายสำคัญ (Top 10 Causes of Death)</h3>
              <p class="panel-desc">ฐานข้อมูลกลางกลุ่มงานยุทธศาสตร์ — จำแนกชาย/หญิง (ไม่รวม "อื่น ๆ")</p>
            </div>
            <select id="strat-causes-year" class="field-select" aria-label="เลือกปีสาเหตุการตาย">
              <option value="2568" ${local.causesYear === 2568 ? 'selected' : ''}>พ.ศ. 2568 (2025)</option>
              <option value="2567" ${local.causesYear === 2567 ? 'selected' : ''}>พ.ศ. 2567 (2024)</option>
            </select>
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
              <h3 class="panel-title">เปรียบเทียบสถานการณ์โรคและภัยสุขภาพ 11 อำเภอ (Hotspot Ranking)</h3>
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
        </article>
      </div>

      <!-- 6. DISTRICT SITUATION MATRIX (11 DISTRICTS CLICKABLE) -->
      <div class="panel" style="margin-bottom:1.5rem;">
        <div class="panel-head">
          <div>
            <h3 class="panel-title">ตารางเปรียบเทียบสถานการณ์สุขภาพ 11 อำเภอ (District Situation Matrix · ปี ${sit.fiscal_year || 2569})</h3>
            <p class="panel-desc">คลิกแถวอำเภอใดก็ได้เพื่อกรองข้อมูลทั้งหน้า Dashboard เป็นของอำเภอนั้นทันที</p>
          </div>
        </div>
        <div tabindex="0" role="region" aria-label="ตารางเปรียบเทียบสถานการณ์สุขภาพ 11 อำเภอ" class="table-wrapper">
          <table class="stats-table">
            <thead>
              <tr>
                <th>อำเภอ</th>
                <th>ประชากร HDC (คน)</th>
                <th>สูงอายุ 60+ (%)</th>
                <th>ประชากร มท. DOPA</th>
                <th>ADL ประเมินแล้ว</th>
                <th>เบาหวานคุมได้ (%)</th>
                <th>ความดันคุมได้ (%)</th>
                <th>ป่วย PM2.5 (/แสน)</th>
                <th>สถานพยาบาล (แห่ง)</th>
              </tr>
            </thead>
            <tbody>
              <tr class="row-total clickable-row ${local.districtCode === 'ALL' ? 'row-selected' : ''}" data-pick-dist="ALL">
                <th scope="row">ภาพรวมทั้งจังหวัดเพชรบูรณ์ (11 อำเภอ)</th>
                <td class="num">${fmtInt(provAgg.pop_hdc)}</td>
                <td class="num">${fmtDec(provAgg.aging_pct)}%</td>
                <td class="num">${fmtInt(dopaProvTotal)}</td>
                <td class="num">${fmtInt(provAgg.adl_assessed)}</td>
                <td class="num">${fmtDec(provAgg.dm_control_pct)}%</td>
                <td class="num">${fmtDec(provAgg.ht_control_pct)}%</td>
                <td class="num">${fmtDec(provAgg.pm25_rate)}</td>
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
                      <td class="num">${fmtInt(d.pop_hdc)}</td>
                      <td class="num">${fmtDec(d.aging_pct)}%</td>
                      <td class="num">${d.pop_dopa ? fmtInt(d.pop_dopa) : '<span style="color:var(--ink-muted);">—</span>'}</td>
                      <td class="num">${fmtInt(d.adl_assessed)}</td>
                      <td class="num" style="${dmLow ? 'color:var(--accent-death);font-weight:700;' : 'color:var(--accent-birth);font-weight:600;'}">${fmtDec(d.dm_control_pct)}%</td>
                      <td class="num" style="${htLow ? 'color:var(--accent-death);font-weight:700;' : 'color:var(--accent-birth);font-weight:600;'}">${fmtDec(d.ht_control_pct)}%</td>
                      <td class="num">${fmtDec(d.pm25_rate)}</td>
                      <td class="num">${fac ? fmtInt(fac.total_facilities) : '—'}</td>
                    </tr>
                  `;
                })
                .join('')}
            </tbody>
          </table>
        </div>
      </div>

      <!-- 7. 6-SOURCE CONNECTIVITY REGISTRY -->
      <section aria-labelledby="sources-heading" style="margin-bottom:0.5rem;">
        <div style="display:flex;justify-content:space-between;align-items:baseline;margin-bottom:0.75rem;flex-wrap:wrap;gap:0.5rem;">
          <h2 id="sources-heading" style="font-size:1.1rem;">ทะเบียนการเชื่อมโยง 6 แหล่งข้อมูลหลัก</h2>
          <span style="font-size:0.82rem;color:var(--ink-muted);">คลิกเปิดเว็บต้นทาง หรือจัดการซิงค์/นำเข้า CSV ได้ที่ระบบหลังบ้าน</span>
        </div>
        <div id="overview-sources-grid" class="sources-grid"></div>
      </section>
    `;

    renderDataSourcesStrip(container.querySelector('#overview-sources-grid'), db.dataSources || []);
    renderCharts(activeArea, districts, db, popMap, calcMode);

    // Event bindings
    container.querySelectorAll('[data-pop-src]').forEach((btn) => {
      btn.addEventListener('click', () => {
        local.popSource = btn.dataset.popSrc;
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

    container.querySelector('#strat-causes-year')?.addEventListener('change', (e) => {
      local.causesYear = Number(e.target.value);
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
      const headers = ['district_code', 'district_th', 'pop_hdc', 'age_0_4', 'age_5_24', 'age_25_59', 'age_60_plus', 'aging_pct', 'adl_assessed', 'adl_social', 'adl_home', 'adl_bed', 'dm_control_pct', 'ht_control_pct', 'pm25_cases', 'pm25_rate'];
      downloadCsv(
        `phetchabun_11districts_situation_${getThaiDateStr()}.csv`,
        headers,
        districts.map((d) => headers.map((h) => d[h] ?? ''))
      );
      showToast('ส่งออกไฟล์ CSV สถานการณ์สุขภาพ 11 อำเภอเรียบร้อยแล้ว');
    });

    container.querySelector('#btn-export-top10')?.addEventListener('click', () => {
      const computed = computeT53(db.t5_3 || [], popMap, calcMode)
        .filter((r) => r.year_be === local.causesYear && r.cause_th !== 'อื่น ๆ')
        .sort((a, b) => b.deaths_total - a.deaths_total)
        .slice(0, 10);
      const headers = ['rank', 'year_be', 'cause_th', 'cause_en', 'deaths_total', 'deaths_male', 'deaths_female', 'rate_total'];
      downloadCsv(
        `phetchabun_top10_causes_${local.causesYear}_${getThaiDateStr()}.csv`,
        headers,
        computed.map((r, i) => [i + 1, r.year_be, r.cause_th, r.cause_en, r.deaths_total, r.deaths_male, r.deaths_female, r.rate_total])
      );
      showToast(`ส่งออกไฟล์ CSV Top 10 สาเหตุการตาย (ปี ${local.causesYear}) เรียบร้อยแล้ว`);
    });

    container.querySelector('#btn-export-json')?.addEventListener('click', () => onExportJson?.());
    container.querySelector('#btn-print-report')?.addEventListener('click', () => window.print());
    container.querySelector('#btn-jump-keystats')?.addEventListener('click', () => onJumpToView?.('tables'));
  }

  return { render };
}
