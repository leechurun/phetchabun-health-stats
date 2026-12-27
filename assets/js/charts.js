/**
 * Interactive Chart.js Visualizations for Phetchabun Health Statistics
 */
import { computeT15, computeT53, computeT55, computeT56, num } from './calculations.js';

const chartInstances = {};

function destroyChart(id) {
  if (chartInstances[id]) {
    chartInstances[id].destroy();
    delete chartInstances[id];
  }
}

const COLORS = {
  birth: '#0B5D4B',
  birthFill: 'rgba(11, 93, 75, 0.12)',
  death: '#B84A32',
  deathFill: 'rgba(184, 74, 50, 0.10)',
  male: '#0E6BA8',
  female: '#C45B7A',
  doctor: '#0B5D4B',
  nurse: '#2C8C74',
  dentist: '#D9822B',
  pharmacist: '#4B6584',
  hph: '#0B5D4B',
  clinic: '#4E8D7C',
  hospital: '#D9822B',
};

const BASE_FONT = {
  family: "'IBM Plex Sans Thai', 'Sarabun', sans-serif",
  size: 12,
};

export function renderOverviewCharts(db, popMap, calcMode, causesYear = 2568) {
  if (typeof window.Chart === 'undefined') return;
  window.Chart.defaults.font.family = BASE_FONT.family;
  window.Chart.defaults.color = '#465853';

  renderVitalTrendsChart(db.t1_5, popMap, calcMode);
  renderCausesOfDeathChart(db.t5_3, popMap, calcMode, causesYear);
  renderDistrictPersonnelChart(db.t5_6, popMap, calcMode);
  renderDistrictFacilitiesChart(db.t5_5);
}

function renderVitalTrendsChart(t15Rows, popMap, calcMode) {
  const canvas = document.getElementById('chart-vital-trends');
  if (!canvas) return;
  destroyChart('vital');

  const rows = computeT15(t15Rows, popMap, calcMode);
  const labels = rows.map((r) => `พ.ศ. ${r.year_be}`);

  chartInstances.vital = new window.Chart(canvas, {
    type: 'line',
    data: {
      labels,
      datasets: [
        {
          label: 'เกิดมีชีพ (คน)',
          data: rows.map((r) => r.live_births),
          borderColor: COLORS.birth,
          backgroundColor: COLORS.birthFill,
          borderWidth: 2.5,
          tension: 0.25,
          fill: true,
          pointRadius: 4,
          pointHoverRadius: 6,
        },
        {
          label: 'การตาย (คน)',
          data: rows.map((r) => r.deaths),
          borderColor: COLORS.death,
          backgroundColor: COLORS.deathFill,
          borderWidth: 2.5,
          tension: 0.25,
          fill: true,
          pointRadius: 4,
          pointHoverRadius: 6,
        },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      interaction: { mode: 'index', intersect: false },
      plugins: {
        legend: { position: 'top', align: 'end' },
        tooltip: {
          callbacks: {
            label: (ctx) => `${ctx.dataset.label}: ${Number(ctx.raw).toLocaleString('th-TH')} คน`,
          },
        },
      },
      scales: {
        y: {
          beginAtZero: false,
          grid: { color: 'rgba(20, 36, 32, 0.07)' },
          ticks: {
            callback: (v) => Number(v).toLocaleString('th-TH'),
          },
        },
        x: { grid: { display: false } },
      },
    },
  });
}

function renderCausesOfDeathChart(t53Rows, popMap, calcMode, yearFilter) {
  const canvas = document.getElementById('chart-causes-death');
  if (!canvas) return;
  destroyChart('causes');

  const computed = computeT53(t53Rows, popMap, calcMode);
  const targetYear = num(yearFilter) || 2568;
  const rows = computed
    .filter((r) => r.year_be === targetYear && r.cause_th !== 'อื่น ๆ')
    .sort((a, b) => b.deaths_total - a.deaths_total)
    .slice(0, 8);

  const shorten = (txt) => (txt.length > 28 ? `${txt.slice(0, 26)}…` : txt);

  chartInstances.causes = new window.Chart(canvas, {
    type: 'bar',
    data: {
      labels: rows.map((r) => shorten(r.cause_th)),
      datasets: [
        {
          label: 'ชาย (คน)',
          data: rows.map((r) => r.deaths_male),
          backgroundColor: COLORS.male,
          borderRadius: 4,
        },
        {
          label: 'หญิง (คน)',
          data: rows.map((r) => r.deaths_female),
          backgroundColor: COLORS.female,
          borderRadius: 4,
        },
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
        x: {
          stacked: true,
          grid: { color: 'rgba(20, 36, 32, 0.07)' },
          ticks: { callback: (v) => Number(v).toLocaleString('th-TH') },
        },
        y: {
          stacked: true,
          grid: { display: false },
        },
      },
    },
  });
}

function renderDistrictPersonnelChart(t56Rows, popMap, calcMode) {
  const canvas = document.getElementById('chart-district-personnel');
  if (!canvas) return;
  destroyChart('personnel');

  const { rows } = computeT56(t56Rows, popMap, calcMode);
  const sorted = [...rows].sort((a, b) => b.total_personnel - a.total_personnel);

  chartInstances.personnel = new window.Chart(canvas, {
    type: 'bar',
    data: {
      labels: sorted.map((r) => r.district_th.replace('อำเภอ', '')),
      datasets: [
        { label: 'พยาบาล', data: sorted.map((r) => r.nurses), backgroundColor: COLORS.nurse, borderRadius: 3 },
        { label: 'แพทย์', data: sorted.map((r) => r.doctors), backgroundColor: COLORS.doctor, borderRadius: 3 },
        { label: 'เภสัชกร', data: sorted.map((r) => r.pharmacists), backgroundColor: COLORS.pharmacist, borderRadius: 3 },
        { label: 'ทันตแพทย์', data: sorted.map((r) => r.dentists), backgroundColor: COLORS.dentist, borderRadius: 3 },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: { position: 'top', align: 'end' },
        tooltip: {
          callbacks: {
            label: (ctx) => `${ctx.dataset.label}: ${Number(ctx.raw).toLocaleString('th-TH')} คน`,
          },
        },
      },
      scales: {
        x: { stacked: true, grid: { display: false } },
        y: {
          stacked: true,
          grid: { color: 'rgba(20, 36, 32, 0.07)' },
          ticks: { callback: (v) => Number(v).toLocaleString('th-TH') },
        },
      },
    },
  });
}

function renderDistrictFacilitiesChart(t55Rows) {
  const canvas = document.getElementById('chart-district-facilities');
  if (!canvas) return;
  destroyChart('facilities');

  const { rows } = computeT55(t55Rows);
  const sorted = [...rows].sort((a, b) => b.total_facilities - a.total_facilities);

  chartInstances.facilities = new window.Chart(canvas, {
    type: 'bar',
    data: {
      labels: sorted.map((r) => r.district_th.replace('อำเภอ', '')),
      datasets: [
        { label: 'รพ.สต.', data: sorted.map((r) => r.subdistrict_hph), backgroundColor: COLORS.hph, borderRadius: 3 },
        { label: 'คลินิกทุกประเภท', data: sorted.map((r) => r.clinic), backgroundColor: COLORS.clinic, borderRadius: 3 },
        {
          label: 'รพ.รัฐ/เอกชน/ศูนย์ฯ',
          data: sorted.map((r) => r.gov_hospital + r.private_hospital + r.public_health_center),
          backgroundColor: COLORS.hospital,
          borderRadius: 3,
        },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: { position: 'top', align: 'end' },
        tooltip: {
          callbacks: {
            label: (ctx) => `${ctx.dataset.label}: ${Number(ctx.raw).toLocaleString('th-TH')} แห่ง`,
          },
        },
      },
      scales: {
        x: { stacked: true, grid: { display: false } },
        y: {
          stacked: true,
          grid: { color: 'rgba(20, 36, 32, 0.07)' },
        },
      },
    },
  });
}
