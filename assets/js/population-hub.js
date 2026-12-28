/**
 * Phetchabun Population Hub (5+ Years DOPA, Target Populations, LE & Future-Year Management)
 * ศูนย์ข้อมูลประชากรจังหวัดเพชรบูรณ์ — อ้างอิงรูปแบบ dashboard.spo.moph.go.th/popsuphanburi/
 * แหล่งข้อมูลหลัก: กรมการปกครอง (stat.bora.dopa.go.th/new_stat/webPage/statByYear.php) +
 * สสช./PB-HSI DOPA + MoPH Open Data (s_pop_sex_age)
 */
import { DEFAULT_CONFIG, DISTRICT_GEO_STATS, DISTRICTS_PHETCHABUN } from './config.js';
import { fmtInt, fmtDec, num } from './calculations.js';
import { upsertRecord, bulkImportRecords, getSession, isLiveMode } from './api.js';
import { getThaiIsoTimestamp } from './time.js';
import {
  getRegionWeightProfile,
  computeBodAdjustedCauses,
  buildRegion2Comparison,
} from './bod-engine.js';

export const AGE_BANDS_22 = [
  { idx: 0, key: 'lt1', label: '<1 ปี', short: '<1', minAge: 0, maxAge: 0, width: 1, aFrac: 0.1 },
  { idx: 1, key: '01_04', label: '01-04 ปี', short: '1-4', minAge: 1, maxAge: 4, width: 4, aFrac: 0.4 },
  { idx: 2, key: '05_09', label: '05-09 ปี', short: '5-9', minAge: 5, maxAge: 9, width: 5, aFrac: 0.5 },
  { idx: 3, key: '10_14', label: '10-14 ปี', short: '10-14', minAge: 10, maxAge: 14, width: 5, aFrac: 0.5 },
  { idx: 4, key: '15_19', label: '15-19 ปี', short: '15-19', minAge: 15, maxAge: 19, width: 5, aFrac: 0.5 },
  { idx: 5, key: '20_24', label: '20-24 ปี', short: '20-24', minAge: 20, maxAge: 24, width: 5, aFrac: 0.5 },
  { idx: 6, key: '25_29', label: '25-29 ปี', short: '25-29', minAge: 25, maxAge: 29, width: 5, aFrac: 0.5 },
  { idx: 7, key: '30_34', label: '30-34 ปี', short: '30-34', minAge: 30, maxAge: 34, width: 5, aFrac: 0.5 },
  { idx: 8, key: '35_39', label: '35-39 ปี', short: '35-39', minAge: 35, maxAge: 39, width: 5, aFrac: 0.5 },
  { idx: 9, key: '40_44', label: '40-44 ปี', short: '40-44', minAge: 40, maxAge: 44, width: 5, aFrac: 0.5 },
  { idx: 10, key: '45_49', label: '45-49 ปี', short: '45-49', minAge: 45, maxAge: 49, width: 5, aFrac: 0.5 },
  { idx: 11, key: '50_54', label: '50-54 ปี', short: '50-54', minAge: 50, maxAge: 54, width: 5, aFrac: 0.5 },
  { idx: 12, key: '55_59', label: '55-59 ปี', short: '55-59', minAge: 55, maxAge: 59, width: 5, aFrac: 0.5 },
  { idx: 13, key: '60_64', label: '60-64 ปี', short: '60-64', minAge: 60, maxAge: 64, width: 5, aFrac: 0.5 },
  { idx: 14, key: '65_69', label: '65-69 ปี', short: '65-69', minAge: 65, maxAge: 69, width: 5, aFrac: 0.5 },
  { idx: 15, key: '70_74', label: '70-74 ปี', short: '70-74', minAge: 70, maxAge: 74, width: 5, aFrac: 0.5 },
  { idx: 16, key: '75_79', label: '75-79 ปี', short: '75-79', minAge: 75, maxAge: 79, width: 5, aFrac: 0.5 },
  { idx: 17, key: '80_84', label: '80-84 ปี', short: '80-84', minAge: 80, maxAge: 84, width: 5, aFrac: 0.5 },
  { idx: 18, key: '85_89', label: '85-89 ปี', short: '85-89', minAge: 85, maxAge: 89, width: 5, aFrac: 0.5 },
  { idx: 19, key: '90_94', label: '90-94 ปี', short: '90-94', minAge: 90, maxAge: 94, width: 5, aFrac: 0.5 },
  { idx: 20, key: '95_99', label: '95-99 ปี', short: '95-99', minAge: 95, maxAge: 99, width: 5, aFrac: 0.5 },
  { idx: 21, key: '100p', label: '100 ปีขึ้นไป', short: '100+', minAge: 100, maxAge: 120, width: null, aFrac: null },
];

export const TARGET_GROUPS = [
  { id: 'all', label: 'ประชากรทั้งหมด', short: 'ทั้งหมด', minAge: 0, maxAge: 120, sexMode: 'both', desc: 'ภาพรวมพื้นที่และฐานคำนวณอัตราส่วน', accent: '#0B5D4B' },
  { id: 'child_0_5', label: 'กลุ่มเด็กแรกเกิด - 5 ปี', short: '0-5 ปี', minAge: 0, maxAge: 5, sexMode: 'both', desc: 'วัคซีน EPI, พัฒนาการ DSPM', accent: '#0E7C66' },
  { id: 'youth_6_24', label: 'กลุ่มเด็กโตและวัยรุ่น 6-24 ปี', short: '6-24 ปี', minAge: 6, maxAge: 24, sexMode: 'both', desc: 'อนามัยโรงเรียน, สุขภาพวัยรุ่น', accent: '#246EB9' },
  { id: 'working_15_59', label: 'กลุ่มวัยทำงาน 15-59 ปี', short: '15-59 ปี', minAge: 15, maxAge: 59, sexMode: 'both', desc: 'คัดกรอง NCD เบาหวาน/ความดัน', accent: '#1F7A8C' },
  { id: 'elderly_60p', label: 'กลุ่มผู้สูงอายุ 60 ปีขึ้นไป', short: '60+ ปี', minAge: 60, maxAge: 120, sexMode: 'both', desc: 'เกณฑ์ผู้สูงอายุไทย, ADL/LTC', accent: '#B36B00' },
  { id: 'elderly_65p', label: 'กลุ่มผู้สูงอายุ 65 ปีขึ้นไป', short: '65+ ปี', minAge: 65, maxAge: 120, sexMode: 'both', desc: 'เกณฑ์สากล WHO', accent: '#9A4E1C' },
  { id: 'age_15p', label: 'กลุ่มอายุ 15 ปีขึ้นไป (15+ ปี)', short: '15+ ปี', minAge: 15, maxAge: 120, sexMode: 'both', desc: 'คัดกรองสุขภาพจิตและพฤติกรรมเสี่ยง', accent: '#485696' },
  { id: 'repro_f_15_49', label: 'หญิงวัยเจริญพันธุ์ 15-49 ปี', short: 'หญิง 15-49', minAge: 15, maxAge: 49, sexMode: 'female', desc: 'อนามัยแม่และเด็ก, ANC, วางแผนครอบครัว', accent: '#A33B76' },
  { id: 'age_34p', label: 'กลุ่มอายุ 34 ปีขึ้นไป (34+ ปี)', short: '34+ ปี', minAge: 34, maxAge: 120, sexMode: 'both', desc: 'คัดกรองความเสี่ยงโรคเรื้อรัง 34+', accent: '#6C4A8D' },
];

// Standard Thailand MOPH abridged age-specific mortality relative shape (per 1,000 person-years benchmark)
const STD_MX_MALE = [
  6.8, 0.52, 0.25, 0.30, 0.95, 1.45, 1.70, 2.05, 2.65, 3.65,
  5.10, 7.20, 10.6, 15.8, 24.5, 38.0, 60.0, 96.0, 152.0, 228.0, 325.0, 440.0,
];
const STD_MX_FEMALE = [
  5.5, 0.42, 0.20, 0.20, 0.40, 0.55, 0.65, 0.85, 1.25, 1.85,
  2.75, 4.10, 6.20, 9.60, 15.6, 25.5, 44.0, 75.0, 128.0, 200.0, 295.0, 410.0,
];

// Schematic North-to-South Phetchabun 11-district choropleth SVG layout (viewBox 0 0 360 440)
const DISTRICT_MAP_SHAPES = [
  { code: '6704', short: 'หล่มเก่า', cx: 145, cy: 58, d: 'M98,26 L165,16 L204,48 L192,94 L126,98 L94,68 Z' },
  { code: '6709', short: 'น้ำหนาว', cx: 288, cy: 76, d: 'M234,34 L318,40 L338,88 L302,118 L244,104 L230,68 Z' },
  { code: '6711', short: 'เขาค้อ', cx: 92, cy: 118, d: 'M46,84 L112,72 L134,102 L124,158 L64,162 L38,128 Z' },
  { code: '6703', short: 'หล่มสัก', cx: 196, cy: 116, d: 'M130,96 L232,88 L254,132 L222,162 L138,158 L126,128 Z' },
  { code: '6701', short: 'เมืองฯ', cx: 170, cy: 204, d: 'M98,162 L228,160 L242,232 L188,254 L112,240 L88,200 Z' },
  { code: '6710', short: 'วังโป่ง', cx: 72, cy: 238, d: 'M36,204 L98,198 L112,242 L94,282 L44,274 L28,236 Z' },
  { code: '6702', short: 'ชนแดน', cx: 100, cy: 304, d: 'M46,276 L136,262 L148,324 L112,350 L58,332 L38,304 Z' },
  { code: '6707', short: 'หนองไผ่', cx: 192, cy: 286, d: 'M138,248 L242,234 L252,312 L198,326 L146,314 Z' },
  { code: '6708', short: 'บึงสามพัน', cx: 184, cy: 344, d: 'M144,316 L240,312 L242,360 L190,374 L136,360 Z' },
  { code: '6705', short: 'วิเชียรบุรี', cx: 162, cy: 392, d: 'M102,358 L248,358 L258,402 L198,426 L108,412 L90,382 Z' },
  { code: '6706', short: 'ศรีเทพ', cx: 232, cy: 404, d: 'M210,368 L294,358 L302,414 L254,430 L214,412 Z' },
];

const DISTRICT_BY_CODE = new Map(DISTRICT_GEO_STATS.map((d) => [d.code, d]));
const THAI_COLLATOR = new Intl.Collator('th', { numeric: true, sensitivity: 'base' });

function esc(v) {
  return String(v ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

function empty22() {
  return Array(22).fill(0);
}

function sumArr(arr) {
  return (arr || []).reduce((a, b) => a + (Number(b) || 0), 0);
}

function parseBandsJson(raw) {
  if (raw && typeof raw === 'object' && Array.isArray(raw.m) && Array.isArray(raw.f)) {
    return {
      m: AGE_BANDS_22.map((_, i) => Math.max(0, Math.round(Number(raw.m[i] || 0)))),
      f: AGE_BANDS_22.map((_, i) => Math.max(0, Math.round(Number(raw.f[i] || 0)))),
    };
  }
  if (typeof raw === 'string' && raw.trim()) {
    try {
      const p = JSON.parse(raw);
      if (Array.isArray(p?.m) && Array.isArray(p?.f)) {
        return {
          m: AGE_BANDS_22.map((_, i) => Math.max(0, Math.round(Number(p.m[i] || 0)))),
          f: AGE_BANDS_22.map((_, i) => Math.max(0, Math.round(Number(p.f[i] || 0)))),
        };
      }
    } catch {}
  }
  return { m: empty22(), f: empty22() };
}

function parseSingleAgesJson(raw) {
  if (!raw) return null;
  let obj = raw;
  if (typeof raw === 'string') {
    if (!raw.trim()) return null;
    try { obj = JSON.parse(raw); } catch { return null; }
  }
  if (Array.isArray(obj?.m) && Array.isArray(obj?.f) && obj.m.length >= 101 && obj.f.length >= 101) {
    return {
      m: obj.m.slice(0, 101).map((x) => Math.max(0, Math.round(Number(x || 0)))),
      f: obj.f.slice(0, 101).map((x) => Math.max(0, Math.round(Number(x || 0)))),
    };
  }
  return null;
}

function largestRemainderSplit(total, weights) {
  const intTotal = Math.max(0, Math.round(Number(total) || 0));
  const clean = weights.map((w) => Math.max(0, Number(w) || 0));
  const wSum = clean.reduce((a, b) => a + b, 0);
  if (intTotal === 0) return clean.map(() => 0);
  if (wSum <= 0) {
    const out = clean.map(() => 0);
    out[0] = intTotal;
    return out;
  }
  const exact = clean.map((w) => (intTotal * w) / wSum);
  const floored = exact.map((v) => Math.floor(v));
  const rem = intTotal - floored.reduce((a, b) => a + b, 0);
  const order = exact
    .map((v, idx) => ({ idx, frac: v - floored[idx], w: clean[idx] }))
    .sort((a, b) => b.frac - a.frac || b.w - a.w || a.idx - b.idx);
  for (let i = 0; i < rem; i++) {
    floored[order[i % order.length].idx] += 1;
  }
  return floored;
}

function bandPrefixCount(val, width, uptoYears) {
  if (uptoYears <= 0) return 0;
  if (uptoYears >= width) return val;
  return Math.round((val * uptoYears) / width);
}

/**
 * Compute custom age range count from either exact single-year ages (0..100+)
 * or 22 abridged age bands using additive prefix rounding so adjacent groups never drift.
 */
export function computeCustomAgeRange(bands22, singleAges, minAge = 0, maxAge = 120, sexMode = 'both') {
  const lo = Math.max(0, Math.min(120, Math.floor(Number(minAge) || 0)));
  const hi = Math.max(lo, Math.min(120, Math.floor(Number(maxAge) || 120)));

  let maleRaw = 0;
  let femaleRaw = 0;

  if (singleAges && Array.isArray(singleAges.m) && Array.isArray(singleAges.f)) {
    const sHi = Math.min(100, hi);
    for (let a = lo; a <= sHi; a++) {
      maleRaw += Number(singleAges.m[a] || 0);
      femaleRaw += Number(singleAges.f[a] || 0);
    }
  } else {
    const mArr = bands22?.m || empty22();
    const fArr = bands22?.f || empty22();
    for (const band of AGE_BANDS_22) {
      if (hi < band.minAge || lo > band.maxAge) continue;
      if (band.width === null || (lo <= band.minAge && hi >= band.maxAge)) {
        maleRaw += Number(mArr[band.idx] || 0);
        femaleRaw += Number(fArr[band.idx] || 0);
      } else {
        const startOff = Math.max(0, lo - band.minAge);
        const endOff = Math.min(band.width, hi - band.minAge + 1);
        maleRaw += bandPrefixCount(Number(mArr[band.idx] || 0), band.width, endOff)
          - bandPrefixCount(Number(mArr[band.idx] || 0), band.width, startOff);
        femaleRaw += bandPrefixCount(Number(fArr[band.idx] || 0), band.width, endOff)
          - bandPrefixCount(Number(fArr[band.idx] || 0), band.width, startOff);
      }
    }
  }

  const male = sexMode === 'female' ? 0 : Math.max(0, Math.round(maleRaw));
  const female = sexMode === 'male' ? 0 : Math.max(0, Math.round(femaleRaw));
  return { male, female, total: male + female, minAge: lo, maxAge: hi, sexMode };
}

export function computeTargetGroupsFrom22(bands22, singleAges = null) {
  const all = computeCustomAgeRange(bands22, singleAges, 0, 120, 'both');
  const denom = all.total || 1;
  const out = {};
  for (const g of TARGET_GROUPS) {
    const res = g.id === 'all'
      ? all
      : computeCustomAgeRange(bands22, singleAges, g.minAge, g.maxAge, g.sexMode);
    out[g.id] = {
      male: res.male,
      female: res.female,
      total: res.total,
      pctOfAll: all.total > 0 ? (res.total * 100) / denom : 0,
    };
  }
  return out;
}

/**
 * Estimate 22-band age-specific deaths scaled exactly to provincial real deaths (T-7.2 / T-1.5)
 */
export function buildEstimatedDeaths22(pop22, totalDeathsTarget, infantDeathsTarget = null, sex = 'total') {
  const pops = AGE_BANDS_22.map((_, i) => Math.max(0, Number(pop22?.[i] || 0)));
  const mxShape = sex === 'male'
    ? STD_MX_MALE
    : sex === 'female'
      ? STD_MX_FEMALE
      : STD_MX_MALE.map((m, i) => (m + STD_MX_FEMALE[i]) / 2);

  const weights = pops.map((p, i) => p * mxShape[i]);
  const intTotal = Math.max(0, Math.round(Number(totalDeathsTarget) || 0));
  if (intTotal === 0) return empty22();

  if (infantDeathsTarget !== null && infantDeathsTarget !== undefined && Number(infantDeathsTarget) >= 0) {
    const d0 = Math.min(intTotal, Math.round(Number(infantDeathsTarget)));
    const rest = largestRemainderSplit(intTotal - d0, weights.slice(1));
    return [d0, ...rest];
  }
  return largestRemainderSplit(intTotal, weights);
}

/**
 * Compute Chiang (1984) 22-band Abridged Life Table (e0, e60, CDR, full columns)
 * Includes open-ended 100+ guard so deaths[21]===0 or pop[21]===0 never yields NaN/Infinity.
 */
export function computeChiangLifeTable(pop22, deaths22) {
  const pops = AGE_BANDS_22.map((_, i) => Math.max(0, Number(pop22?.[i] || 0)));
  const deaths = AGE_BANDS_22.map((_, i) => Math.max(0, Number(deaths22?.[i] || 0)));
  const rows = [];

  let lx = 100000;
  for (let i = 0; i < AGE_BANDS_22.length; i++) {
    const b = AGE_BANDS_22[i];
    const P = pops[i];
    const D = deaths[i];
    const nMx = P > 0 ? D / P : 0;

    let nax = 2.5;
    let nqx = 1;
    let ndx = lx;
    let nLx = 0;

    if (b.width !== null) {
      nax = b.width * b.aFrac;
      const denom = 1 + b.width * (1 - b.aFrac) * nMx;
      nqx = denom > 0 ? (b.width * nMx) / denom : 0;
      nqx = Math.min(1, Math.max(0, nqx));
      ndx = lx * nqx;
      const lNext = Math.max(0, lx - ndx);
      nLx = b.width * lNext + nax * ndx;
      rows.push({
        idx: i,
        label: b.label,
        x: b.minAge,
        n: b.width,
        pop: P,
        deaths: D,
        nMx,
        nax,
        nqx,
        lx,
        ndx,
        nLx,
        Tx: 0,
        ex: 0,
      });
      lx = lNext;
    } else {
      // Open-ended 100+ interval guard
      const prevMx = rows[i - 1]?.nMx || 0.35;
      if (P > 0 && D > 0 && nMx > 0) {
        nLx = Math.min(lx * 5.0, lx / nMx);
      } else {
        const fallbackM = Math.max(prevMx, 0.35);
        nLx = Math.min(lx * 5.0, lx / fallbackM);
      }
      nax = lx > 0 ? nLx / lx : 2.5;
      nqx = 1;
      ndx = lx;
      rows.push({
        idx: i,
        label: b.label,
        x: b.minAge,
        n: null,
        pop: P,
        deaths: D,
        nMx,
        nax,
        nqx,
        lx,
        ndx,
        nLx,
        Tx: 0,
        ex: 0,
      });
    }
  }

  let Tx = 0;
  for (let i = rows.length - 1; i >= 0; i--) {
    Tx += rows[i].nLx;
    rows[i].Tx = Tx;
    rows[i].ex = rows[i].lx > 0 ? Tx / rows[i].lx : 0;
  }

  const totalPop = sumArr(pops);
  const totalDeaths = sumArr(deaths);
  const e0 = Number.isFinite(rows[0]?.ex) ? rows[0].ex : 0;
  const e60 = Number.isFinite(rows[13]?.ex) ? rows[13].ex : 0;
  const crudeDeathRate = totalPop > 0 ? (totalDeaths * 1000) / totalPop : 0;
  return { rows, e0, e60, totalPop, totalDeaths, crudeDeathRate };
}

function cleanNumCell(raw) {
  const s = String(raw ?? '').replace(/,/g, '').replace(/\s+/g, '').replace(/คน|หลังคาเรือน/g, '');
  if (!s || s === '-' || s === '—') return 0;
  const n = Number(s);
  return Number.isFinite(n) && n >= 0 ? Math.round(n) : 0;
}

function findDistrictByText(rawText) {
  const clean = String(rawText || '').replace(/^จังหวัด|^อำเภอ|^อ\./, '').trim();
  if (!clean) return null;
  if (/^67\d{2}$/.test(clean)) return DISTRICT_BY_CODE.get(clean) || null;
  return DISTRICT_GEO_STATS.find((d) => {
    const base = d.th.replace(/^อำเภอ/, '');
    return clean === base || clean.includes(base) || base.includes(clean) || clean === d.shortTh.replace('ฯ', '');
  }) || null;
}

/**
 * Smart Paste Parser for https://stat.bora.dopa.go.th/new_stat/webPage/statByYear.php
 * Supports:
 * - Format A: Single-year age table (น้อยกว่า 1 ปี / 0..100+ ปี + 4 un-aged rows)
 * - Format B: 22 abridged age-band table (<1, 01-04, ..., 95-99, 100+)
 * - Format C: District summary table (11 districts with ชาย/หญิง/รวม/บ้าน)
 */
export function parseDopaSmartPaste(rawText, { yearBe = 2570, districtCode = '6700', districtTh = '', existingRows = [] } = {}) {
  const txt = String(rawText || '').trim();
  if (!txt) throw new Error('กรุณาวางตารางที่คัดลอกจาก stat.bora.dopa.go.th/new_stat/webPage/statByYear.php หรือข้อมูล CSV/TSV');

  const yr = Math.round(Number(yearBe) || 2570);
  const nowIso = getThaiIsoTimestamp();

  // Check JSON array input first
  if (txt.startsWith('[') || txt.startsWith('{')) {
    const parsed = JSON.parse(txt);
    const arr = Array.isArray(parsed) ? parsed : [parsed];
    const records = arr.map((r, i) => {
      const dObj = findDistrictByText(r.district_code || r.district_th || r.district || '');
      const dc = dObj?.code || String(r.district_code || districtCode || '6700');
      const dth = dObj?.th || r.district_th || (dc === '6700' ? 'จังหวัดเพชรบูรณ์ (รวมทั้งจังหวัด)' : districtTh);
      const bands = parseBandsJson(r.age_bands_json || r.age_bands);
      const m = Number(r.male_total || sumArr(bands.m));
      const f = Number(r.female_total || sumArr(bands.f));
      return {
        id: r.id || `popage-${yr}-${dc}-${i}`,
        year_be: Number(r.year_be || yr),
        as_of_label: r.as_of_label || `ธ.ค. ${yr} (DOPA นำเข้า)`,
        source_type: r.source_type || 'DOPA',
        geo_level: r.geo_level || (dc === '6700' ? 'province' : 'district'),
        district_code: dc,
        district_th: dth,
        subdistrict_code: r.subdistrict_code || '',
        subdistrict_th: r.subdistrict_th || '',
        hcode: r.hcode || '',
        households: cleanNumCell(r.households || dObj?.households_base || 0),
        villages: cleanNumCell(r.villages || dObj?.villages || 0),
        area_km2: Number(r.area_km2 || dObj?.area_km2 || 0),
        male_total: m,
        female_total: f,
        total_pop: Number(r.total_pop || m + f),
        unaged_lunar_m: cleanNumCell(r.unaged_lunar_m),
        unaged_lunar_f: cleanNumCell(r.unaged_lunar_f),
        unaged_central_m: cleanNumCell(r.unaged_central_m),
        unaged_central_f: cleanNumCell(r.unaged_central_f),
        unaged_nonthai_m: cleanNumCell(r.unaged_nonthai_m),
        unaged_nonthai_f: cleanNumCell(r.unaged_nonthai_f),
        unaged_moving_m: cleanNumCell(r.unaged_moving_m),
        unaged_moving_f: cleanNumCell(r.unaged_moving_f),
        age_bands_json: JSON.stringify(bands),
        single_ages_json: typeof r.single_ages_json === 'string' ? r.single_ages_json : '',
        notes: r.notes || `นำเข้า JSON จาก DOPA ปี ${yr}`,
        updated_at: nowIso,
      };
    });
    return { format: 'json', label: 'JSON Structured Records', records };
  }

  const lines = txt.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const splitLine = (line) => {
    if (line.includes('\t')) return line.split('\t').map((c) => c.trim());
    // Basic CSV split respecting quoted numbers like "1,234"
    const out = [];
    let cur = '';
    let inQ = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') inQ = !inQ;
      else if (ch === ',' && !inQ) { out.push(cur.trim()); cur = ''; }
      else cur += ch;
    }
    out.push(cur.trim());
    return out;
  };

  const rows = lines.map(splitLine);

  // Detect Format C: District summary rows
  const distMatches = [];
  for (const cols of rows) {
    if (cols.length < 3) continue;
    const dObj = findDistrictByText(cols[0]);
    if (dObj && !/^รวม/.test(cols[0])) {
      distMatches.push({ dObj, cols });
    }
  }
  if (distMatches.length >= 2) {
    const records = distMatches.map(({ dObj, cols }) => {
      const nums = cols.slice(1).map((c) => {
        const cleaned = String(c).replace(/,/g, '').trim();
        return /^[\d.]+$/.test(cleaned) ? Math.round(Number(cleaned)) : null;
      }).filter((n) => n !== null);
      const male = nums[0] || 0;
      const female = nums[1] || 0;
      const total = nums[2] >= male + female * 0.5 ? nums[2] : male + female;
      const hh = nums[3] || dObj.households_base;

      // Borrow latest existing 22-band distribution for this district so target/LE stays usable
      const prevRows = existingRows
        .filter((x) => String(x.district_code) === dObj.code && x.age_bands_json)
        .sort((a, b) => Number(b.year_be) - Number(a.year_be));
      let m22 = empty22();
      let f22 = empty22();
      let borrowedNote = '';
      if (prevRows.length > 0) {
        const pb = parseBandsJson(prevRows[0].age_bands_json);
        m22 = largestRemainderSplit(male, pb.m);
        f22 = largestRemainderSplit(female, pb.f);
        borrowedNote = ` (โครงสร้าง 22 กลุ่มอายุอิงฐานปี ${prevRows[0].year_be})`;
      } else {
        m22[7] = male;
        f22[7] = female;
      }

      return {
        id: `popage-${yr}-${dObj.code}`,
        year_be: yr,
        as_of_label: `ธ.ค. ${yr} (DOPA นำเข้า)`,
        source_type: 'DOPA',
        geo_level: 'district',
        district_code: dObj.code,
        district_th: dObj.th,
        subdistrict_code: '',
        subdistrict_th: '',
        hcode: '',
        households: hh,
        villages: dObj.villages,
        area_km2: dObj.area_km2,
        male_total: male,
        female_total: female,
        total_pop: total,
        unaged_lunar_m: 0,
        unaged_lunar_f: 0,
        unaged_central_m: 0,
        unaged_central_f: 0,
        unaged_nonthai_m: 0,
        unaged_nonthai_f: 0,
        unaged_moving_m: 0,
        unaged_moving_f: 0,
        age_bands_json: JSON.stringify({ m: m22, f: f22 }),
        single_ages_json: '',
        notes: `นำเข้าตารางสรุปรายอำเภอ DOPA ปี ${yr}${borrowedNote}`,
        updated_at: nowIso,
      };
    });
    return { format: 'district_summary', label: `ตารางสรุปรายอำเภอ (${records.length} อำเภอ)`, records };
  }

  // Detect Format B: 22 abridged age-band table (<1, 01-04, ..., 95-99, 100+)
  const bandMatches = [];
  const bandMap = [
    /^<\s*1|^น้อยกว่า\s*1/, /^0?1\s*[-–]\s*4/, /^0?5\s*[-–]\s*9/, /^10\s*[-–]\s*14/,
    /^15\s*[-–]\s*19/, /^20\s*[-–]\s*24/, /^25\s*[-–]\s*29/, /^30\s*[-–]\s*34/,
    /^35\s*[-–]\s*39/, /^40\s*[-–]\s*44/, /^45\s*[-–]\s*49/, /^50\s*[-–]\s*54/,
    /^55\s*[-–]\s*59/, /^60\s*[-–]\s*64/, /^65\s*[-–]\s*69/, /^70\s*[-–]\s*74/,
    /^75\s*[-–]\s*79/, /^80\s*[-–]\s*84/, /^85\s*[-–]\s*89/, /^90\s*[-–]\s*94/,
    /^95\s*[-–]\s*99/, /^100|^มากกว่า\s*99|^มากกว่า\s*100/,
  ];
  for (const cols of rows) {
    if (cols.length < 3) continue;
    const lbl = cols[0].replace(/ปี/g, '').trim();
    const bIdx = bandMap.findIndex((re) => re.test(lbl));
    if (bIdx >= 0) bandMatches.push({ bIdx, cols });
  }
  const uniqueBandIdxs = new Set(bandMatches.map((x) => x.bIdx));

  // Detect Format A: Single-year age rows (0..100+) + 4 un-aged rows
  const singleM = Array(101).fill(0);
  const singleF = Array(101).fill(0);
  let singleCount = 0;
  const unaged = {
    lunar_m: 0, lunar_f: 0, central_m: 0, central_f: 0,
    nonthai_m: 0, nonthai_f: 0, moving_m: 0, moving_f: 0,
  };

  for (const cols of rows) {
    if (cols.length < 3) continue;
    const label = cols[0];
    const mVal = cleanNumCell(cols[1]);
    const fVal = cleanNumCell(cols[2]);

    if (/จันทรคติ|ไม่ระบุ.*เกิด|ไม่ทราบ/.test(label)) { unaged.lunar_m += mVal; unaged.lunar_f += fVal; continue; }
    if (/ทะเบียนบ้านกลาง|บ้านกลาง/.test(label)) { unaged.central_m += mVal; unaged.central_f += fVal; continue; }
    if (/มิใช่สัญชาติไทย|ไม่ใช่สัญชาติไทย|ต่างด้าว/.test(label)) { unaged.nonthai_m += mVal; unaged.nonthai_f += fVal; continue; }
    if (/อยู่ระหว่าง.*ย้าย|ระหว่างย้าย/.test(label)) { unaged.moving_m += mVal; unaged.moving_f += fVal; continue; }
    if (/^รวม|^ทั้งหมด/.test(label)) continue;

    if (/น้อยกว่า\s*1\s*ปี|^<\s*1/.test(label)) {
      singleM[0] += mVal; singleF[0] += fVal; singleCount++; continue;
    }
    const pureAge = label.replace(/ปี|อายุ|มากกว่า|ขึ้นไป|\+/g, '').trim();
    if (/^\d{1,3}$/.test(pureAge)) {
      const age = Math.min(100, Number(pureAge));
      singleM[age] += mVal;
      singleF[age] += fVal;
      singleCount++;
    }
  }

  const dObj = DISTRICT_BY_CODE.get(districtCode) || null;
  const resolvedCode = dObj ? dObj.code : '6700';
  const resolvedTh = dObj ? dObj.th : (districtTh || 'จังหวัดเพชรบูรณ์ (รวมทั้งจังหวัด)');
  const area = dObj ? dObj.area_km2 : 12668.42;
  const villages = dObj ? dObj.villages : 1430;
  const hh = dObj ? dObj.households_base : 272478;

  if (singleCount >= 20) {
    const m22 = empty22();
    const f22 = empty22();
    for (let age = 0; age <= 100; age++) {
      let idx = 21;
      if (age === 0) idx = 0;
      else if (age <= 4) idx = 1;
      else if (age < 100) idx = Math.floor(age / 5) + 1;
      m22[idx] += singleM[age];
      f22[idx] += singleF[age];
    }
    const unM = unaged.lunar_m + unaged.central_m + unaged.nonthai_m + unaged.moving_m;
    const unF = unaged.lunar_f + unaged.central_f + unaged.nonthai_f + unaged.moving_f;
    const maleTotal = sumArr(m22) + unM;
    const femaleTotal = sumArr(f22) + unF;
    return {
      format: 'single_age',
      label: `ตารางรายอายุ 0–100+ ปี (${singleCount} แถวอายุ + 4 หมวดไม่ระบุอายุ)`,
      records: [{
        id: `popage-${yr}-${resolvedCode}`,
        year_be: yr,
        as_of_label: `ธ.ค. ${yr} (DOPA statByYear)`,
        source_type: 'DOPA',
        geo_level: resolvedCode === '6700' ? 'province' : 'district',
        district_code: resolvedCode,
        district_th: resolvedTh,
        subdistrict_code: '',
        subdistrict_th: '',
        hcode: '',
        households: hh,
        villages,
        area_km2: area,
        male_total: maleTotal,
        female_total: femaleTotal,
        total_pop: maleTotal + femaleTotal,
        unaged_lunar_m: unaged.lunar_m,
        unaged_lunar_f: unaged.lunar_f,
        unaged_central_m: unaged.central_m,
        unaged_central_f: unaged.central_f,
        unaged_nonthai_m: unaged.nonthai_m,
        unaged_nonthai_f: unaged.nonthai_f,
        unaged_moving_m: unaged.moving_m,
        unaged_moving_f: unaged.moving_f,
        age_bands_json: JSON.stringify({ m: m22, f: f22 }),
        single_ages_json: JSON.stringify({ m: singleM, f: singleF }),
        notes: `นำเข้ารายอายุจริงจาก stat.bora.dopa.go.th/new_stat/webPage/statByYear.php ปี ${yr}`,
        updated_at: nowIso,
      }],
    };
  }

  if (uniqueBandIdxs.size >= 10) {
    const m22 = empty22();
    const f22 = empty22();
    for (const { bIdx, cols } of bandMatches) {
      m22[bIdx] += cleanNumCell(cols[1]);
      f22[bIdx] += cleanNumCell(cols[2]);
    }
    const unM = unaged.lunar_m + unaged.central_m + unaged.nonthai_m + unaged.moving_m;
    const unF = unaged.lunar_f + unaged.central_f + unaged.nonthai_f + unaged.moving_f;
    const maleTotal = sumArr(m22) + unM;
    const femaleTotal = sumArr(f22) + unF;
    return {
      format: 'bands_22',
      label: `ตาราง 22 กลุ่มอายุ LE (${uniqueBandIdxs.size} กลุ่ม)`,
      records: [{
        id: `popage-${yr}-${resolvedCode}`,
        year_be: yr,
        as_of_label: `ธ.ค. ${yr} (DOPA 22 กลุ่มอายุ)`,
        source_type: 'DOPA',
        geo_level: resolvedCode === '6700' ? 'province' : 'district',
        district_code: resolvedCode,
        district_th: resolvedTh,
        subdistrict_code: '',
        subdistrict_th: '',
        hcode: '',
        households: hh,
        villages,
        area_km2: area,
        male_total: maleTotal,
        female_total: femaleTotal,
        total_pop: maleTotal + femaleTotal,
        unaged_lunar_m: unaged.lunar_m,
        unaged_lunar_f: unaged.lunar_f,
        unaged_central_m: unaged.central_m,
        unaged_central_f: unaged.central_f,
        unaged_nonthai_m: unaged.nonthai_m,
        unaged_nonthai_f: unaged.nonthai_f,
        unaged_moving_m: unaged.moving_m,
        unaged_moving_f: unaged.moving_f,
        age_bands_json: JSON.stringify({ m: m22, f: f22 }),
        single_ages_json: '',
        notes: `นำเข้าตาราง 22 กลุ่มอายุจาก DOPA ปี ${yr}`,
        updated_at: nowIso,
      }],
    };
  }

  throw new Error('ไม่สามารถตรวจจับรูปแบบตารางได้ กรุณาวางตารางรายอายุ (0–100+ ปี), ตาราง 22 กลุ่มอายุ (<1 .. 100+), หรือตารางสรุปรายอำเภอ (อย่างน้อย 2 อำเภอ)');
}

function downloadCsv(filename, headers, rows) {
  const escapeCell = (val) => {
    const s = String(val ?? '');
    if (s.includes(',') || s.includes('"') || s.includes('\n')) {
      return `"${s.replaceAll('"', '""')}"`;
    }
    return s;
  };
  const csv = [headers.map(escapeCell).join(','), ...rows.map((r) => r.map(escapeCell).join(','))].join('\n');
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

function downloadChartPng(chart, filename) {
  if (!chart || typeof chart.toBase64Image !== 'function') return false;
  const url = chart.toBase64Image('image/png', 1);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  return true;
}

function interpolateHex(t, lowHex, highHex) {
  const clamp = Math.max(0, Math.min(1, t));
  const parse = (hex) => [
    parseInt(hex.slice(1, 3), 16),
    parseInt(hex.slice(3, 5), 16),
    parseInt(hex.slice(5, 7), 16),
  ];
  const a = parse(lowHex);
  const b = parse(highHex);
  const r = Math.round(a[0] + (b[0] - a[0]) * clamp);
  const g = Math.round(a[1] + (b[1] - a[1]) * clamp);
  const bl = Math.round(a[2] + (b[2] - a[2]) * clamp);
  return `rgb(${r}, ${g}, ${bl})`;
}

/**
 * Accessible DOM-reordering sortable table binder (Modern Web Guidance `sortable-table`)
 * - Removes `aria-sort` from inactive columns (never sets aria-sort="none")
 * - Sorts using data-value for numbers & Intl.Collator('th') for text
 * - Announces changes via a single visually-hidden role="status" live region
 */
function bindSortableTable(tableEl, statusEl) {
  if (!tableEl) return;
  const tbody = tableEl.querySelector('tbody');
  const headers = [...tableEl.querySelectorAll('thead th')];
  headers.forEach((th, colIdx) => {
    const btn = th.querySelector('button.sort-btn');
    if (!btn) return;
    btn.addEventListener('click', () => {
      const current = th.getAttribute('aria-sort');
      const next = current === 'ascending' ? 'descending' : 'ascending';
      headers.forEach((other) => other.removeAttribute('aria-sort'));
      th.setAttribute('aria-sort', next);

      const type = th.dataset.type || 'text';
      const rows = [...tbody.querySelectorAll('tr')].filter((tr) => !tr.dataset.emptyRow);
      rows.sort((ra, rb) => {
        const ca = ra.children[colIdx];
        const cb = rb.children[colIdx];
        const va = ca?.dataset.value ?? ca?.textContent?.trim() ?? '';
        const vb = cb?.dataset.value ?? cb?.textContent?.trim() ?? '';
        let cmp = 0;
        if (type === 'number') {
          const na = Number(va);
          const nb = Number(vb);
          const fa = Number.isFinite(na) ? na : -Infinity;
          const fb = Number.isFinite(nb) ? nb : -Infinity;
          cmp = fa - fb;
        } else {
          cmp = THAI_COLLATOR.compare(String(va), String(vb));
        }
        return next === 'ascending' ? cmp : -cmp;
      });
      rows.forEach((tr) => tbody.appendChild(tr));

      if (statusEl) {
        const dirTh = next === 'ascending' ? 'น้อยไปมาก' : 'มากไปน้อย';
        statusEl.textContent = `เรียงลำดับตาม ${btn.textContent.trim()} จาก${dirTh}`;
      }
    });
  });
}

export function createPopulationHub({ container, dialog, getState, onJumpToAdmin, reloadData, showToast }) {
  let subTab = 'overview'; // 'overview' | 'targets' | 'le'
  let basis = 'dopa'; // 'dopa' | 'hdc'
  let selectedYear = null;
  let selectedDistrict = '';
  let selectedSubdistrict = '';
  let selectedFacility = '';

  let overviewChartMode = 'district_sex'; // 'district_sex' | 'trend' | 'households'
  let mapLayer = 'total'; // 'total' | 'male' | 'female' | 'density' | 'change5y' | 'elderly60'
  let tableSearch = '';

  let activeTargetGroup = 'elderly_60p';
  let customMinAge = 15;
  let customMaxAge = 49;
  let customSexMode = 'female';

  let provReportSex = 'total'; // 'total' | 'male' | 'female'
  let provReportMode = 'bod'; // 'bod' | 'raw'
  let provReportScope = 'chapters'; // 'chapters' | 'all'
  let provReportSearch = '';

  let popDetail = null;
  let popDetailPromise = null;
  let charts = {};

  function destroyCharts() {
    Object.values(charts).forEach((c) => {
      try { c?.destroy(); } catch {}
    });
    charts = {};
  }

  async function ensureDetailLoaded() {
    if (popDetail) return popDetail;
    if (!popDetailPromise) {
      popDetailPromise = fetch('./data/pop-age-detail.json', { cache: 'no-store' })
        .then((r) => (r.ok ? r.json() : null))
        .then((json) => {
          popDetail = json;
          return json;
        })
        .catch(() => null);
    }
    return popDetailPromise;
  }

  function getDb() {
    return getState()?.db || {};
  }

  function getAllPopAgeRows() {
    return Array.isArray(getDb().dopaPopAge) ? getDb().dopaPopAge : [];
  }

  function getAvailableYears() {
    const yrs = new Set();
    for (const r of getAllPopAgeRows()) {
      const y = Number(r.year_be);
      if (Number.isFinite(y) && y > 2500) yrs.add(y);
    }
    if (popDetail?.subdistricts) {
      Object.keys(popDetail.subdistricts).forEach((y) => {
        const yn = Number(y);
        if (Number.isFinite(yn) && yn > 2500) yrs.add(yn);
      });
    }
    return [...yrs].sort((a, b) => b - a);
  }

  function getDistrictRowsForYear(yr, useBasis = basis) {
    const result = new Map();
    if (useBasis === 'hdc' && popDetail?.subdistricts?.[String(yr)]) {
      const subObj = popDetail.subdistricts[String(yr)];
      const agg = new Map();
      for (const meta of DISTRICT_GEO_STATS) {
        agg.set(meta.code, { m: empty22(), f: empty22() });
      }
      Object.values(subObj).forEach((entry) => {
        const t = agg.get(entry.d);
        if (!t) return;
        for (let i = 0; i < 22; i++) {
          t.m[i] += Number(entry.m[i] || 0);
          t.f[i] += Number(entry.f[i] || 0);
        }
      });
      for (const meta of DISTRICT_GEO_STATS) {
        const b = agg.get(meta.code);
        const mTot = sumArr(b.m);
        const fTot = sumArr(b.f);
        result.set(meta.code, {
          district_code: meta.code,
          district_th: meta.th,
          shortTh: meta.shortTh,
          subdistricts: meta.subdistricts,
          villages: meta.villages,
          area_km2: meta.area_km2,
          households: meta.households_base,
          male_total: mTot,
          female_total: fTot,
          total_pop: mTot + fTot,
          bands: b,
          singleAges: null,
          unaged: { lunar_m: 0, lunar_f: 0, central_m: 0, central_f: 0, nonthai_m: 0, nonthai_f: 0, moving_m: 0, moving_f: 0 },
          as_of_label: `พ.ศ. ${yr} (HDC / s_pop_sex_age)`,
          notes: 'ประชากรเขตรับผิดชอบหน่วยบริการจาก MoPH Open Data (s_pop_sex_age)',
          source_type: 'MOPH_OPENDATA',
        });
      }
      return result;
    }

    // Default DOPA basis from dopaPopAge sheet rows (prefer geo_level='district' / source_type='DOPA')
    const rows = getAllPopAgeRows().filter((r) => Number(r.year_be) === Number(yr));
    const dopaRows = rows.filter((r) => String(r.source_type || 'DOPA').toUpperCase() === 'DOPA');
    const sourceRows = dopaRows.length ? dopaRows : rows;

    const provinceRow = sourceRows.find((r) => String(r.district_code) === '6700' || r.geo_level === 'province');

    for (const meta of DISTRICT_GEO_STATS) {
      const r = sourceRows.find((x) => String(x.district_code) === meta.code && (x.geo_level === 'district' || !x.subdistrict_code));
      if (r) {
        const bands = parseBandsJson(r.age_bands_json);
        const singleAges = parseSingleAgesJson(r.single_ages_json);
        const mTot = num(r.male_total) ?? sumArr(bands.m);
        const fTot = num(r.female_total) ?? sumArr(bands.f);
        const total = num(r.total_pop) ?? (mTot + fTot);
        result.set(meta.code, {
          district_code: meta.code,
          district_th: r.district_th || meta.th,
          shortTh: meta.shortTh,
          subdistricts: meta.subdistricts,
          villages: num(r.villages) ?? meta.villages,
          area_km2: num(r.area_km2) ?? meta.area_km2,
          households: num(r.households) ?? meta.households_base,
          male_total: mTot,
          female_total: fTot,
          total_pop: total,
          bands,
          singleAges,
          unaged: {
            lunar_m: num(r.unaged_lunar_m) ?? 0,
            lunar_f: num(r.unaged_lunar_f) ?? 0,
            central_m: num(r.unaged_central_m) ?? 0,
            central_f: num(r.unaged_central_f) ?? 0,
            nonthai_m: num(r.unaged_nonthai_m) ?? 0,
            nonthai_f: num(r.unaged_nonthai_f) ?? 0,
            moving_m: num(r.unaged_moving_m) ?? 0,
            moving_f: num(r.unaged_moving_f) ?? 0,
          },
          as_of_label: r.as_of_label || `พ.ศ. ${yr} (DOPA)`,
          notes: r.notes || '',
          source_type: r.source_type || 'DOPA',
        });
      }
    }

    // If a future year was imported ONLY as a province-wide single-age row (6700), attach it cleanly
    if (result.size === 0 && provinceRow) {
      const bands = parseBandsJson(provinceRow.age_bands_json);
      const singleAges = parseSingleAgesJson(provinceRow.single_ages_json);
      const mTot = num(provinceRow.male_total) ?? sumArr(bands.m);
      const fTot = num(provinceRow.female_total) ?? sumArr(bands.f);
      result.set('6700', {
        district_code: '6700',
        district_th: provinceRow.district_th || 'จังหวัดเพชรบูรณ์ (รวมทั้งจังหวัด)',
        shortTh: 'ทั้งจังหวัด',
        subdistricts: 117,
        villages: num(provinceRow.villages) ?? 1430,
        area_km2: num(provinceRow.area_km2) ?? 12668.42,
        households: num(provinceRow.households) ?? 272478,
        male_total: mTot,
        female_total: fTot,
        total_pop: num(provinceRow.total_pop) ?? (mTot + fTot),
        bands,
        singleAges,
        unaged: {
          lunar_m: num(provinceRow.unaged_lunar_m) ?? 0,
          lunar_f: num(provinceRow.unaged_lunar_f) ?? 0,
          central_m: num(provinceRow.unaged_central_m) ?? 0,
          central_f: num(provinceRow.unaged_central_f) ?? 0,
          nonthai_m: num(provinceRow.unaged_nonthai_m) ?? 0,
          nonthai_f: num(provinceRow.unaged_nonthai_f) ?? 0,
          moving_m: num(provinceRow.unaged_moving_m) ?? 0,
          moving_f: num(provinceRow.unaged_moving_f) ?? 0,
        },
        as_of_label: provinceRow.as_of_label || `พ.ศ. ${yr} (DOPA)`,
        notes: provinceRow.notes || '',
        source_type: provinceRow.source_type || 'DOPA',
      });
    }
    return result;
  }

  function getSubdistrictOptions(distCode) {
    const geo = (getDb().geoMaster || []).filter((g) => g.level === 'subdistrict');
    return geo
      .filter((g) => !distCode || String(g.district_code) === distCode)
      .sort((a, b) => String(a.geo_code).localeCompare(String(b.geo_code)));
  }

  function getFacilityOptions(distCode, subCode) {
    const facs = (getDb().healthFacilities || []).filter((f) => {
      if (distCode && String(f.district_code) !== distCode) return false;
      const hc5 = String(f.hcode || '').padStart(5, '0');
      if (popDetail?.facilities?.[String(selectedYear)]?.[hc5]) {
        const entry = popDetail.facilities[String(selectedYear)][hc5];
        if (subCode && entry.s !== subCode) return false;
        return true;
      }
      if (subCode) {
        const geo = getSubdistrictOptions(distCode).find((g) => String(g.geo_code) === subCode);
        if (geo && String(f.subdistrict_th || '').replace(/^ตำบล/, '').trim() !== String(geo.subdistrict_th || '').replace(/^ตำบล/, '').trim()) {
          return false;
        }
      }
      return Boolean(popDetail?.facilities?.[String(selectedYear)]?.[hc5]);
    });
    return facs.sort((a, b) => String(a.hcode).localeCompare(String(b.hcode)));
  }

  function getScopedData(yr) {
    const distMap = getDistrictRowsForYear(yr, basis);
    const yearStr = String(yr);
    const hasSubDetail = Boolean(popDetail?.subdistricts?.[yearStr]);
    const hasFacDetail = Boolean(popDetail?.facilities?.[yearStr]);

    // When a specific facility or subdistrict is selected, always use real s_pop_sex_age 22-band data
    if (selectedFacility && hasFacDetail && popDetail.facilities[yearStr][selectedFacility]) {
      const fe = popDetail.facilities[yearStr][selectedFacility];
      const facObj = (getDb().healthFacilities || []).find((f) => String(f.hcode).padStart(5, '0') === selectedFacility);
      const bands = { m: [...fe.m], f: [...fe.f] };
      const mTot = sumArr(bands.m);
      const fTot = sumArr(bands.f);
      return {
        level: 'facility',
        effectiveBasis: 'hdc',
        title: `${facObj?.name_th || selectedFacility} (HCODE ${selectedFacility})`,
        asOfLabel: `พ.ศ. ${yr} (เขตรับผิดชอบหน่วยบริการ · s_pop_sex_age)`,
        male: mTot,
        female: fTot,
        total: mTot + fTot,
        households: null,
        villages: null,
        subdistrictsCount: 1,
        districtsCount: 1,
        areaKm2: null,
        bands,
        singleAges: null,
        unaged: { lunar_m: 0, lunar_f: 0, central_m: 0, central_f: 0, nonthai_m: 0, nonthai_f: 0, moving_m: 0, moving_f: 0 },
        notes: 'ข้อมูลประชากรเขตรับผิดชอบระดับหน่วยบริการจาก MoPH Open Data (s_pop_sex_age)',
        distMap,
      };
    }

    if (selectedSubdistrict && hasSubDetail && popDetail.subdistricts[yearStr][selectedSubdistrict]) {
      const se = popDetail.subdistricts[yearStr][selectedSubdistrict];
      const geo = (getDb().geoMaster || []).find((g) => String(g.geo_code) === selectedSubdistrict);
      const bands = { m: [...se.m], f: [...se.f] };
      const mTot = sumArr(bands.m);
      const fTot = sumArr(bands.f);
      return {
        level: 'subdistrict',
        effectiveBasis: 'hdc',
        title: `ตำบล${geo?.subdistrict_th || selectedSubdistrict} (${geo?.district_th || ''})`,
        asOfLabel: `พ.ศ. ${yr} (เขตรับผิดชอบตำบล · s_pop_sex_age)`,
        male: mTot,
        female: fTot,
        total: mTot + fTot,
        households: null,
        villages: null,
        subdistrictsCount: 1,
        districtsCount: 1,
        areaKm2: null,
        bands,
        singleAges: null,
        unaged: { lunar_m: 0, lunar_f: 0, central_m: 0, central_f: 0, nonthai_m: 0, nonthai_f: 0, moving_m: 0, moving_f: 0 },
        notes: 'ข้อมูลประชากรระดับตำบลจาก MoPH Open Data (s_pop_sex_age)',
        distMap,
      };
    }

    if (selectedDistrict && distMap.has(selectedDistrict)) {
      const d = distMap.get(selectedDistrict);
      return {
        level: 'district',
        effectiveBasis: basis,
        title: d.district_th,
        asOfLabel: d.as_of_label,
        male: d.male_total,
        female: d.female_total,
        total: d.total_pop,
        households: d.households,
        villages: d.villages,
        subdistrictsCount: d.subdistricts,
        districtsCount: 1,
        areaKm2: d.area_km2,
        bands: d.bands,
        singleAges: d.singleAges,
        unaged: d.unaged,
        notes: d.notes,
        distMap,
      };
    }

    // Province aggregate
    const entries = [...distMap.values()];
    const aggBands = { m: empty22(), f: empty22() };
    const unaged = { lunar_m: 0, lunar_f: 0, central_m: 0, central_f: 0, nonthai_m: 0, nonthai_f: 0, moving_m: 0, moving_f: 0 };
    let male = 0; let female = 0; let total = 0; let households = 0; let villages = 0; let subdistrictsCount = 0; let areaKm2 = 0;
    let combinedSingle = entries.length > 0 && entries.every((e) => e.singleAges) ? { m: Array(101).fill(0), f: Array(101).fill(0) } : null;

    for (const e of entries) {
      male += e.male_total;
      female += e.female_total;
      total += e.total_pop;
      households += e.households || 0;
      villages += e.villages || 0;
      subdistrictsCount += e.subdistricts || 0;
      areaKm2 += e.area_km2 || 0;
      for (let i = 0; i < 22; i++) {
        aggBands.m[i] += e.bands.m[i];
        aggBands.f[i] += e.bands.f[i];
      }
      if (combinedSingle && e.singleAges) {
        for (let a = 0; a <= 100; a++) {
          combinedSingle.m[a] += e.singleAges.m[a];
          combinedSingle.f[a] += e.singleAges.f[a];
        }
      }
      Object.keys(unaged).forEach((k) => { unaged[k] += e.unaged[k] || 0; });
    }

    return {
      level: 'province',
      effectiveBasis: basis,
      title: 'จังหวัดเพชรบูรณ์ (รวมทั้งจังหวัด)',
      asOfLabel: entries[0]?.as_of_label || `พ.ศ. ${yr}`,
      male,
      female,
      total,
      households,
      villages,
      subdistrictsCount,
      districtsCount: entries.length === 1 && entries[0].district_code === '6700' ? 11 : entries.length,
      areaKm2,
      bands: aggBands,
      singleAges: combinedSingle,
      unaged,
      notes: entries[0]?.notes || '',
      distMap,
    };
  }


  function buildDetailRows(scoped, years) {
    const yrStr = String(selectedYear);
    const oldestYr = years[years.length - 1];
    const oldDistMap = getDistrictRowsForYear(oldestYr, basis);

    if (selectedDistrict && !selectedFacility && popDetail?.subdistricts?.[yrStr]) {
      const subs = getSubdistrictOptions(selectedDistrict);
      const subData = popDetail.subdistricts[yrStr];
      if (!selectedSubdistrict) {
        return {
          modeLabel: 'ตำบล (ข้อมูล s_pop_sex_age)',
          rows: subs.map((g) => {
            const entry = subData[String(g.geo_code)];
            const m = entry ? sumArr(entry.m) : 0;
            const f = entry ? sumArr(entry.f) : 0;
            const tot = m + f;
            const b = entry ? { m: entry.m, f: entry.f } : { m: empty22(), f: empty22() };
            const targets = computeTargetGroupsFrom22(b);
            return {
              id: String(g.geo_code),
              label: `ต.${g.subdistrict_th}`,
              sublabel: g.geo_code,
              male: m,
              female: f,
              total: tot,
              sharePct: scoped.total > 0 ? (tot * 100) / scoped.total : 0,
              households: null,
              villages: null,
              density: null,
              change5yPct: null,
              elderly60Pct: targets.elderly_60p.pctOfAll,
              targets,
              clickableType: 'subdistrict',
            };
          }).filter((x) => x.total > 0),
        };
      }
      // Facilities in selected subdistrict
      const facObjMap = popDetail?.facilities?.[yrStr] || {};
      const facRows = (getDb().healthFacilities || [])
        .filter((f) => {
          const hc5 = String(f.hcode || '').padStart(5, '0');
          return facObjMap[hc5]?.s === selectedSubdistrict;
        })
        .map((f) => {
          const hc5 = String(f.hcode).padStart(5, '0');
          const fe = facObjMap[hc5];
          const m = sumArr(fe.m);
          const fm = sumArr(fe.f);
          const tot = m + fm;
          const b = { m: fe.m, f: fe.f };
          const targets = computeTargetGroupsFrom22(b);
          return {
            id: hc5,
            label: f.name_th,
            sublabel: `${hc5}${f.hcode9 ? ` · ${f.hcode9}` : ''}`,
            male: m,
            female: fm,
            total: tot,
            sharePct: scoped.total > 0 ? (tot * 100) / scoped.total : 0,
            households: null,
            villages: null,
            density: null,
            change5yPct: null,
            elderly60Pct: targets.elderly_60p.pctOfAll,
            targets,
            clickableType: 'facility',
          };
        });
      return { modeLabel: 'หน่วยบริการสุขภาพ (HCODE)', rows: facRows };
    }

    // Default: 11 districts
    const list = [...scoped.distMap.values()].map((d) => {
      const oldD = oldDistMap.get(d.district_code);
      const change5yPct = oldD && oldD.total_pop > 0 && Number(selectedYear) !== Number(oldestYr)
        ? ((d.total_pop - oldD.total_pop) * 100) / oldD.total_pop
        : null;
      const density = d.area_km2 > 0 ? d.total_pop / d.area_km2 : null;
      const targets = computeTargetGroupsFrom22(d.bands, d.singleAges);
      return {
        id: d.district_code,
        label: d.district_th,
        sublabel: `${d.subdistricts} ต. · ${d.villages} ม.`,
        male: d.male_total,
        female: d.female_total,
        total: d.total_pop,
        sharePct: scoped.total > 0 ? (d.total_pop * 100) / scoped.total : 0,
        households: d.households,
        villages: d.villages,
        areaKm2: d.area_km2,
        density,
        change5yPct,
        elderly60Pct: targets.elderly_60p.pctOfAll,
        targets,
        clickableType: d.district_code === '6700' ? '' : 'district',
      };
    });
    return { modeLabel: 'อำเภอ (11 อำเภอ)', rows: list };
  }

  /* ==================== MODALS ==================== */

  function openAddYearModal() {
    if (!dialog) return;
    const years = getAvailableYears();
    const suggestedYear = Math.max(2570, (years[0] || 2569) + 1);
    const session = getSession();
    const canWrite = Boolean(session);

    dialog.innerHTML = `
      <div class="modal-header">
        <div>
          <h3 id="modal-title" style="font-size:1.1rem;">เพิ่มข้อมูลประชากรปีใหม่ / นำเข้าจาก DOPA</h3>
          <p style="font-size:0.82rem;color:var(--ink-secondary);margin-top:0.2rem;">
            รองรับการเพิ่มปีอนาคต (${suggestedYear}, ${suggestedYear + 1}, ...) และวางตารางจาก <code>stat.bora.dopa.go.th/new_stat/webPage/statByYear.php</code>
          </p>
        </div>
        <button type="button" class="btn btn-sm" id="pop-modal-close">ปิด</button>
      </div>
      <div class="modal-body" style="display:flex;flex-direction:column;gap:1rem;">
        ${!canWrite ? `
          <div class="pop-inline-note warn">
            <strong>หมายเหตุสิทธิ์การใช้งาน:</strong> ขณะนี้คุณยังไม่ได้เข้าสู่ระบบผู้จัดการข้อมูล/ผู้ดูแลระบบ — สามารถตรวจสอบข้อมูลตัวอย่างที่วางได้ หรือ
            <button type="button" class="btn btn-sm btn-primary" id="pop-go-admin-login" style="margin-left:0.35rem;">เข้าสู่ระบบหลังบ้านเพื่อบันทึกจริง</button>
            <div style="font-size:0.78rem;margin-top:0.25rem;">${isLiveMode() ? 'โหมดเชื่อมต่อ Google Sheets Live (บันทึกถาวรลงแท็บ DOPA_PopAge)' : 'โหมดสาธิตในเบราว์เซอร์ (บันทึกทดสอบในเครื่องนี้)'}</div>
          </div>
        ` : ''}

        <div class="pop-modal-mode-tabs" role="tablist" aria-label="เลือกรูปแบบการเพิ่มข้อมูล">
          <button type="button" role="tab" class="pop-sub-pill" data-mm="paste" aria-selected="true">1) วางตารางจาก DOPA (Smart Paste)</button>
          <button type="button" role="tab" class="pop-sub-pill" data-mm="manual" aria-selected="false">2) กรอกปีใหม่รายอำเภอ (22 กลุ่มอายุ)</button>
        </div>

        <div id="pop-mm-paste" style="display:flex;flex-direction:column;gap:0.75rem;">
          <div class="form-grid">
            <div class="field">
              <label for="pm-paste-year">ปี พ.ศ. ที่ต้องการเพิ่ม/อัปเดต</label>
              <input id="pm-paste-year" type="number" min="2555" max="2600" class="field-input" value="${suggestedYear}">
            </div>
            <div class="field">
              <label for="pm-paste-dist">พื้นที่ (สำหรับตารางรายอายุ 0–100+ ปี)</label>
              <select id="pm-paste-dist" class="field-select">
                <option value="6700">จังหวัดเพชรบูรณ์ (รวมทั้งจังหวัด)</option>
                ${DISTRICTS_PHETCHABUN.map((d) => `<option value="${d.code}">${esc(d.th)}</option>`).join('')}
              </select>
            </div>
          </div>
          <div class="field">
            <label for="pm-paste-text">วางตารางจาก <code>statByYear.php</code> (คั่นด้วย Tab / CSV / JSON)</label>
            <textarea id="pm-paste-text" class="field-input" rows="8" style="font-family:var(--font-mono);font-size:0.8rem;" placeholder="ตัวอย่างแบบรายอายุ (0–100+):&#10;น้อยกว่า 1 ปี	2010	1880&#10;1	2120	1990&#10;...&#10;ทะเบียนบ้านกลาง	450	390&#10;&#10;หรือตัวอย่างตารางสรุปรายอำเภอ:&#10;อำเภอเมืองเพชรบูรณ์	97000	100500	197500	56000&#10;อำเภอหล่มสัก	74000	77000	151000	42800"></textarea>
          </div>
          <div id="pm-paste-preview" style="font-size:0.83rem;"></div>
          <div class="toolbar-actions" style="justify-content:flex-end;">
            <button type="button" class="btn btn-sm" id="pm-btn-preview">ตรวจสอบข้อมูลที่วาง</button>
            <button type="button" class="btn btn-sm btn-primary" id="pm-btn-save-paste" ${!canWrite ? 'disabled title="กรุณาเข้าสู่ระบบหลังบ้านก่อน"' : ''}>บันทึกข้อมูลลงฐานข้อมูล</button>
          </div>
        </div>

        <form id="pop-mm-manual" hidden style="display:flex;flex-direction:column;gap:0.75rem;">
          <div class="form-grid">
            <div class="field">
              <label for="pm-man-year">ปี พ.ศ.</label>
              <input id="pm-man-year" type="number" min="2555" max="2600" class="field-input" value="${suggestedYear}" required>
            </div>
            <div class="field">
              <label for="pm-man-dist">อำเภอ / ระดับจังหวัด</label>
              <select id="pm-man-dist" class="field-select">
                <option value="6700">จังหวัดเพชรบูรณ์ (รวมทั้งจังหวัด)</option>
                ${DISTRICTS_PHETCHABUN.map((d) => `<option value="${d.code}">${esc(d.th)}</option>`).join('')}
              </select>
            </div>
            <div class="field">
              <label for="pm-man-male">ประชากรชาย (คน)</label>
              <input id="pm-man-male" type="number" min="0" class="field-input" required placeholder="เช่น 97200">
            </div>
            <div class="field">
              <label for="pm-man-female">ประชากรหญิง (คน)</label>
              <input id="pm-man-female" type="number" min="0" class="field-input" required placeholder="เช่น 100400">
            </div>
            <div class="field">
              <label for="pm-man-hh">จำนวนหลังคาเรือน</label>
              <input id="pm-man-hh" type="number" min="0" class="field-input" placeholder="เช่น 56540">
            </div>
            <div class="field">
              <label for="pm-man-label">รอบข้อมูล (Label)</label>
              <input id="pm-man-label" type="text" class="field-input" value="ธ.ค. ${suggestedYear} (DOPA)">
            </div>
          </div>
          <p style="font-size:0.79rem;color:var(--ink-secondary);margin:0;">
            * ระบบจะกระจายสัดส่วน 22 กลุ่มอายุเริ่มต้นโดยอ้างอิงโครงสร้างปีล่าสุดของพื้นที่นั้น และคุณสามารถปรับแก้เลขรายกลุ่มอายุหรือวางตารางรายอายุ 0–100+ ภายหลังได้ทันทีในหน้าหลังบ้าน
          </p>
          <div class="toolbar-actions" style="justify-content:flex-end;">
            <button type="submit" class="btn btn-sm btn-primary" ${!canWrite ? 'disabled title="กรุณาเข้าสู่ระบบหลังบ้านก่อน"' : ''}>บันทึกปีใหม่</button>
          </div>
        </form>
      </div>
    `;

    dialog.querySelector('#pop-modal-close')?.addEventListener('click', () => dialog.close());
    dialog.querySelector('#pop-go-admin-login')?.addEventListener('click', () => {
      dialog.close();
      onJumpToAdmin?.('sources');
    });

    const tabBtns = [...dialog.querySelectorAll('[data-mm]')];
    const pastePane = dialog.querySelector('#pop-mm-paste');
    const manualPane = dialog.querySelector('#pop-mm-manual');
    tabBtns.forEach((b) => {
      b.addEventListener('click', () => {
        const mode = b.dataset.mm;
        tabBtns.forEach((x) => x.setAttribute('aria-selected', x === b ? 'true' : 'false'));
        pastePane.hidden = mode !== 'paste';
        manualPane.hidden = mode !== 'manual';
      });
    });

    const previewBox = dialog.querySelector('#pm-paste-preview');
    dialog.querySelector('#pm-btn-preview')?.addEventListener('click', () => {
      try {
        const yr = Number(dialog.querySelector('#pm-paste-year').value) || suggestedYear;
        const dc = dialog.querySelector('#pm-paste-dist').value;
        const dObj = DISTRICT_BY_CODE.get(dc);
        const parsed = parseDopaSmartPaste(dialog.querySelector('#pm-paste-text').value, {
          yearBe: yr,
          districtCode: dc,
          districtTh: dObj?.th || 'จังหวัดเพชรบูรณ์ (รวมทั้งจังหวัด)',
          existingRows: getAllPopAgeRows(),
        });
        const sumTot = parsed.records.reduce((a, r) => a + r.total_pop, 0);
        const sumM = parsed.records.reduce((a, r) => a + r.male_total, 0);
        const sumF = parsed.records.reduce((a, r) => a + r.female_total, 0);
        previewBox.innerHTML = `<div class="pop-inline-note ok">✓ ตรวจพบ <strong>${esc(parsed.label)}</strong> · ${parsed.records.length} แถว · ชาย ${fmtInt(sumM)} / หญิง ${fmtInt(sumF)} / รวม ${fmtInt(sumTot)} คน</div>`;
      } catch (err) {
        previewBox.innerHTML = `<div class="pop-inline-note danger">✕ ${esc(err.message)}</div>`;
      }
    });

    dialog.querySelector('#pm-btn-save-paste')?.addEventListener('click', async () => {
      const btn = dialog.querySelector('#pm-btn-save-paste');
      btn.disabled = true;
      try {
        const yr = Number(dialog.querySelector('#pm-paste-year').value) || suggestedYear;
        const dc = dialog.querySelector('#pm-paste-dist').value;
        const dObj = DISTRICT_BY_CODE.get(dc);
        const parsed = parseDopaSmartPaste(dialog.querySelector('#pm-paste-text').value, {
          yearBe: yr,
          districtCode: dc,
          districtTh: dObj?.th || 'จังหวัดเพชรบูรณ์ (รวมทั้งจังหวัด)',
          existingRows: getAllPopAgeRows(),
        });
        await bulkImportRecords('dopaPopAge', parsed.records, {
          sourceId: 'src-06',
          sourceName: `DOPA Smart Paste (${yr})`,
          yearBe: yr,
        });
        selectedYear = yr;
        dialog.close();
        showToast(`นำเข้าข้อมูลประชากรปี ${yr} สำเร็จ (${parsed.records.length} รายการ)`);
        await reloadData?.();
        render();
      } catch (err) {
        previewBox.innerHTML = `<div class="pop-inline-note danger">✕ ${esc(err.message)}</div>`;
        showToast(err.message, true);
        btn.disabled = false;
      }
    });

    manualPane?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const yr = Number(dialog.querySelector('#pm-man-year').value);
      const dc = dialog.querySelector('#pm-man-dist').value;
      const mTot = Math.max(0, Math.round(Number(dialog.querySelector('#pm-man-male').value) || 0));
      const fTot = Math.max(0, Math.round(Number(dialog.querySelector('#pm-man-female').value) || 0));
      const hhInput = Number(dialog.querySelector('#pm-man-hh').value);
      const label = dialog.querySelector('#pm-man-label').value.trim() || `ธ.ค. ${yr} (DOPA)`;
      const dObj = DISTRICT_BY_CODE.get(dc);
      const existing = getAllPopAgeRows()
        .filter((x) => (dc === '6700' ? true : String(x.district_code) === dc) && x.age_bands_json)
        .sort((a, b) => Number(b.year_be) - Number(a.year_be));

      const baseM = empty22();
      const baseF = empty22();
      if (existing.length) {
        const refYear = Number(existing[0].year_be);
        existing.filter((x) => Number(x.year_be) === refYear).forEach((x) => {
          const b = parseBandsJson(x.age_bands_json);
          for (let i = 0; i < 22; i++) { baseM[i] += b.m[i]; baseF[i] += b.f[i]; }
        });
      }
      const m22 = sumArr(baseM) > 0 ? largestRemainderSplit(mTot, baseM) : (() => { const a = empty22(); a[7] = mTot; return a; })();
      const f22 = sumArr(baseF) > 0 ? largestRemainderSplit(fTot, baseF) : (() => { const a = empty22(); a[7] = fTot; return a; })();

      const record = {
        id: `popage-${yr}-${dc}`,
        year_be: yr,
        as_of_label: label,
        source_type: 'DOPA',
        geo_level: dc === '6700' ? 'province' : 'district',
        district_code: dc,
        district_th: dObj ? dObj.th : 'จังหวัดเพชรบูรณ์ (รวมทั้งจังหวัด)',
        subdistrict_code: '',
        subdistrict_th: '',
        hcode: '',
        households: hhInput > 0 ? Math.round(hhInput) : (dObj ? dObj.households_base : 272478),
        villages: dObj ? dObj.villages : 1430,
        area_km2: dObj ? dObj.area_km2 : 12668.42,
        male_total: mTot,
        female_total: fTot,
        total_pop: mTot + fTot,
        unaged_lunar_m: 0, unaged_lunar_f: 0, unaged_central_m: 0, unaged_central_f: 0,
        unaged_nonthai_m: 0, unaged_nonthai_f: 0, unaged_moving_m: 0, unaged_moving_f: 0,
        age_bands_json: JSON.stringify({ m: m22, f: f22 }),
        single_ages_json: '',
        notes: `บันทึกเพิ่มปีอนาคตผ่านฟอร์ม (โครงสร้าง 22 กลุ่มอายุอ้างอิงสัดส่วนปีล่าสุด)`,
        updated_at: getThaiIsoTimestamp(),
      };
      try {
        await upsertRecord('dopaPopAge', record, `เพิ่มข้อมูลประชากรปี ${yr} (${record.district_th})`);
        selectedYear = yr;
        dialog.close();
        showToast(`บันทึกข้อมูลประชากรปี ${yr} เรียบร้อย`);
        await reloadData?.();
        render();
      } catch (err) {
        showToast(err.message, true);
      }
    });

    dialog.showModal();
  }

  function openUnitReportModal(scoped) {
    if (!dialog) return;
    const yrStr = String(selectedYear);
    const facMap = popDetail?.facilities?.[yrStr] || {};
    const facs = (getDb().healthFacilities || [])
      .filter((f) => (!selectedDistrict || String(f.district_code) === selectedDistrict))
      .map((f) => {
        const hc5 = String(f.hcode || '').padStart(5, '0');
        const entry = facMap[hc5];
        if (!entry) return null;
        if (selectedSubdistrict && entry.s !== selectedSubdistrict) return null;
        const bands = { m: entry.m, f: entry.f };
        const t = computeTargetGroupsFrom22(bands);
        return {
          hcode: hc5,
          hcode9: f.hcode9 || '',
          name: f.name_th,
          district: f.district_th,
          subdistrict: f.subdistrict_th,
          ...t,
        };
      })
      .filter(Boolean);

    dialog.innerHTML = `
      <div class="modal-header">
        <div>
          <h3 id="modal-title" style="font-size:1.08rem;">รายงานประชากรเป้าหมายจำแนกหน่วยบริการ (พ.ศ. ${selectedYear})</h3>
          <p style="font-size:0.81rem;color:var(--ink-secondary);margin-top:0.2rem;">
            ${esc(scoped.title)} · พบ ${fmtInt(facs.length)} หน่วยบริการ (ข้อมูลเขตรับผิดชอบ s_pop_sex_age ครบ 9 กลุ่มเป้าหมาย)
          </p>
        </div>
        <div class="toolbar-actions">
          <button type="button" class="btn btn-sm btn-primary" id="ur-export-csv">ส่งออก CSV (${facs.length} หน่วย)</button>
          <button type="button" class="btn btn-sm" id="ur-close">ปิด</button>
        </div>
      </div>
      <div class="modal-body">
        <div tabindex="0" role="region" aria-label="ตารางประชากรเป้าหมายจำแนกหน่วยบริการ" class="table-wrapper" style="max-height:58vh;">
          <table class="stats-table pop-compact-table">
            <thead>
              <tr>
                <th>HCODE</th>
                <th>หน่วยบริการ</th>
                <th>อำเภอ</th>
                <th class="num">รวมทั้งหมด</th>
                <th class="num">0-5 ปี</th>
                <th class="num">6-24 ปี</th>
                <th class="num">15-59 ปี</th>
                <th class="num">34+ ปี</th>
                <th class="num">60+ ปี</th>
                <th class="num">65+ ปี</th>
                <th class="num">15+ ปี</th>
                <th class="num">หญิง 15-49</th>
              </tr>
            </thead>
            <tbody>
              ${facs.length === 0 ? '<tr><td colspan="12" style="text-align:center;padding:1.5rem;">ไม่พบหน่วยบริการที่มีข้อมูลเขตรับผิดชอบในขอบเขตที่เลือก</td></tr>' : facs.slice(0, 200).map((r) => `
                <tr>
                  <td style="font-family:var(--font-mono);font-size:0.78rem;">${esc(r.hcode)}</td>
                  <th scope="row">${esc(r.name)}</th>
                  <td>${esc(r.district.replace(/^อำเภอ/, ''))}</td>
                  <td class="num"><strong>${fmtInt(r.all.total)}</strong></td>
                  <td class="num">${fmtInt(r.child_0_5.total)}</td>
                  <td class="num">${fmtInt(r.youth_6_24.total)}</td>
                  <td class="num">${fmtInt(r.working_15_59.total)}</td>
                  <td class="num">${fmtInt(r.age_34p.total)}</td>
                  <td class="num">${fmtInt(r.elderly_60p.total)}</td>
                  <td class="num">${fmtInt(r.elderly_65p.total)}</td>
                  <td class="num">${fmtInt(r.age_15p.total)}</td>
                  <td class="num">${fmtInt(r.repro_f_15_49.total)}</td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      </div>
    `;
    dialog.querySelector('#ur-close')?.addEventListener('click', () => dialog.close());
    dialog.querySelector('#ur-export-csv')?.addEventListener('click', () => {
      downloadCsv(
        `phetchabun_target_pop_facilities_${selectedYear}.csv`,
        ['hcode', 'hcode9', 'name_th', 'district_th', 'subdistrict_th', 'total_all', 'male_all', 'female_all', 'g_0_5', 'g_6_24', 'g_15_59', 'g_34p', 'g_60p', 'g_65p', 'g_15p', 'female_15_49'],
        facs.map((r) => [
          r.hcode, r.hcode9, r.name, r.district, r.subdistrict,
          r.all.total, r.all.male, r.all.female,
          r.child_0_5.total, r.youth_6_24.total, r.working_15_59.total,
          r.age_34p.total, r.elderly_60p.total, r.elderly_65p.total, r.age_15p.total, r.repro_f_15_49.total,
        ])
      );
      showToast(`ส่งออกรายงานหน่วยบริการ ${facs.length} แห่งเรียบร้อย`);
    });
    dialog.showModal();
  }


  /* ==================== SUB-TAB RENDERERS ==================== */

  function renderOverviewSubTab(panel, scoped, years) {
    const oldestYr = years[years.length - 1];
    const prevYr = years[years.indexOf(selectedYear) + 1] ?? null;
    const oldDistMap = getDistrictRowsForYear(oldestYr, basis);
    const prevDistMap = prevYr ? getDistrictRowsForYear(prevYr, basis) : null;

    const scopedOldTotal = selectedDistrict
      ? (oldDistMap.get(selectedDistrict)?.total_pop ?? null)
      : [...oldDistMap.values()].reduce((a, x) => a + x.total_pop, 0);
    const scopedPrevTotal = prevDistMap
      ? (selectedDistrict ? (prevDistMap.get(selectedDistrict)?.total_pop ?? null) : [...prevDistMap.values()].reduce((a, x) => a + x.total_pop, 0))
      : null;

    const diff5 = scopedOldTotal && scoped.level !== 'subdistrict' && scoped.level !== 'facility' && Number(selectedYear) !== Number(oldestYr)
      ? scoped.total - scopedOldTotal
      : null;
    const pct5 = diff5 !== null && scopedOldTotal > 0 ? (diff5 * 100) / scopedOldTotal : null;
    const diffYoY = scopedPrevTotal && scoped.level !== 'subdistrict' && scoped.level !== 'facility'
      ? scoped.total - scopedPrevTotal
      : null;
    const pctYoY = diffYoY !== null && scopedPrevTotal > 0 ? (diffYoY * 100) / scopedPrevTotal : null;

    const malePct = scoped.total > 0 ? (scoped.male * 100) / scoped.total : 0;
    const femalePct = scoped.total > 0 ? (scoped.female * 100) / scoped.total : 0;
    const sexRatio = scoped.female > 0 ? (scoped.male * 100) / scoped.female : 0;
    const density = scoped.areaKm2 && scoped.areaKm2 > 0 ? scoped.total / scoped.areaKm2 : null;
    const perHH = scoped.households && scoped.households > 0 ? scoped.total / scoped.households : null;
    const hhPerVillage = scoped.households && scoped.villages ? scoped.households / scoped.villages : null;

    const detail = buildDetailRows(scoped, years);

    // Prepare SVG map coloring values across 11 districts
    const distMetric = new Map();
    for (const r of detail.rows) {
      if (!DISTRICT_BY_CODE.has(r.id)) continue;
      let val = r.total;
      if (mapLayer === 'male') val = r.male;
      else if (mapLayer === 'female') val = r.female;
      else if (mapLayer === 'density') val = r.density ?? 0;
      else if (mapLayer === 'change5y') val = r.change5yPct ?? 0;
      else if (mapLayer === 'elderly60') val = r.elderly60Pct ?? 0;
      distMetric.set(r.id, val);
    }
    const vals = [...distMetric.values()];
    const minV = vals.length ? Math.min(...vals) : 0;
    const maxV = vals.length ? Math.max(...vals) : 1;
    const layerMeta = {
      total: { label: 'ประชากรทั้งหมด (คน)', low: '#DCEEE8', high: '#0B5D4B', fmt: (v) => fmtInt(v) },
      male: { label: 'ประชากรชาย (คน)', low: '#DBEBF7', high: '#1B5E8E', fmt: (v) => fmtInt(v) },
      female: { label: 'ประชากรหญิง (คน)', low: '#F4DFEB', high: '#8F2D66', fmt: (v) => fmtInt(v) },
      density: { label: 'ความหนาแน่น (คน/ตร.กม.)', low: '#E8F2E4', high: '#2D6A4F', fmt: (v) => fmtDec(v, 1) },
      change5y: { label: `% เปลี่ยนแปลงเทียบปี ${oldestYr}`, low: '#FCE5DD', high: '#0B6E4F', fmt: (v) => `${v >= 0 ? '+' : ''}${fmtDec(v, 2)}%` },
      elderly60: { label: 'สัดส่วนผู้สูงอายุ 60+ (%)', low: '#FBF0D9', high: '#A6530A', fmt: (v) => `${fmtDec(v, 1)}%` },
    };
    const activeLayer = layerMeta[mapLayer];

    panel.innerHTML = `
      <div class="pop-hero-grid">
        <article class="pop-hero-card">
          <div class="pop-hero-head">
            <span class="pop-eyebrow">ประชากรทั้งหมด · ${esc(scoped.title)}</span>
            <div style="display:flex;gap:0.4rem;flex-wrap:wrap;">
              ${diffYoY !== null ? `<span class="pop-delta ${diffYoY >= 0 ? 'up' : 'down'}">YoY ${diffYoY >= 0 ? '+' : ''}${fmtDec(pctYoY, 2)}%</span>` : ''}
              ${diff5 !== null ? `<span class="pop-delta ${diff5 >= 0 ? 'up' : 'down'}">เทียบ ${oldestYr}: ${diff5 >= 0 ? '+' : ''}${fmtDec(pct5, 2)}%</span>` : ''}
            </div>
          </div>
          <div class="pop-big-num">${fmtInt(scoped.total)} <small>คน</small></div>
          <div class="pop-sex-bar" role="img" aria-label="สัดส่วนชาย ${fmtDec(malePct, 1)}% หญิง ${fmtDec(femalePct, 1)}%">
            <span class="m" style="width:${malePct.toFixed(1)}%"></span>
            <span class="f" style="width:${femalePct.toFixed(1)}%"></span>
          </div>
          <div class="pop-sub-metrics">
            <div class="pop-mini-stat male">
              <span>ชาย</span>
              <strong>${fmtInt(scoped.male)}</strong>
              <small>${fmtDec(malePct, 1)}%</small>
            </div>
            <div class="pop-mini-stat female">
              <span>หญิง</span>
              <strong>${fmtInt(scoped.female)}</strong>
              <small>${fmtDec(femalePct, 1)}%</small>
            </div>
            <div class="pop-mini-stat">
              <span>อัตราส่วนเพศ</span>
              <strong>${fmtDec(sexRatio, 1)}</strong>
              <small>ชาย : หญิง 100</small>
            </div>
          </div>
        </article>

        <article class="pop-hero-card secondary">
          <div class="pop-hero-head">
            <span class="pop-eyebrow">เขตการปกครอง หลังคาเรือน และความหนาแน่น</span>
            <span class="pop-source-tag">${scoped.effectiveBasis === 'hdc' ? 'HDC / s_pop_sex_age' : 'ทะเบียนราษฎร์ มท.'}</span>
          </div>
          <div class="pop-big-num">${scoped.households ? `${fmtInt(scoped.households)} <small>หลังคาเรือน</small>` : `${fmtInt(scoped.subdistrictsCount)} <small>ตำบล</small>`}</div>
          <div class="pop-admin-chips">
            <span><strong>${fmtInt(scoped.districtsCount)}</strong> อำเภอ</span>
            <span><strong>${fmtInt(scoped.subdistrictsCount)}</strong> ตำบล</span>
            ${scoped.villages ? `<span><strong>${fmtInt(scoped.villages)}</strong> หมู่บ้าน</span>` : ''}
            ${scoped.areaKm2 ? `<span><strong>${fmtDec(scoped.areaKm2, 2)}</strong> ตร.กม.</span>` : ''}
          </div>
          <div class="pop-sub-metrics">
            <div class="pop-mini-stat">
              <span>เฉลี่ย/หลังคาเรือน</span>
              <strong>${perHH !== null ? fmtDec(perHH, 2) : '—'}</strong>
              <small>คน/หลังคาเรือน</small>
            </div>
            <div class="pop-mini-stat">
              <span>เฉลี่ย/หมู่บ้าน</span>
              <strong>${hhPerVillage !== null ? fmtDec(hhPerVillage, 1) : '—'}</strong>
              <small>หลังคาเรือน/หมู่บ้าน</small>
            </div>
            <div class="pop-mini-stat">
              <span>ความหนาแน่น</span>
              <strong>${density !== null ? fmtDec(density, 1) : '—'}</strong>
              <small>คน/ตร.กม.</small>
            </div>
          </div>
        </article>
      </div>

      <div class="charts-grid pop-analytics-grid">
        <article class="panel col-7">
          <div class="panel-head">
            <div>
              <h3 class="panel-title">เปรียบเทียบรายอำเภอและแนวโน้ม ${years.length} ปี (พ.ศ. ${oldestYr}–${years[0]})</h3>
              <p class="panel-desc">สลับดูจำนวนประชากรชาย-หญิง, แนวโน้มย้อนหลัง/ปีอนาคต หรือหลังคาเรือน</p>
            </div>
            <div class="toolbar-actions">
              <div class="pop-seg-group" role="group" aria-label="เลือกโหมดกราฟ">
                <button type="button" class="pop-seg-btn" data-chart-mode="district_sex" aria-pressed="${overviewChartMode === 'district_sex'}">รายอำเภอ</button>
                <button type="button" class="pop-seg-btn" data-chart-mode="trend" aria-pressed="${overviewChartMode === 'trend'}">แนวโน้ม ${years.length} ปี</button>
                <button type="button" class="pop-seg-btn" data-chart-mode="households" aria-pressed="${overviewChartMode === 'households'}">หลังคาเรือน</button>
              </div>
              <button type="button" class="btn btn-sm" id="pop-ov-png">PNG</button>
              <button type="button" class="btn btn-sm" id="pop-ov-csv">CSV</button>
            </div>
          </div>
          <div class="panel-body">
            <div class="pop-chart-box">
              <canvas id="pop-overview-chart"></canvas>
            </div>
          </div>
        </article>

        <article class="panel col-5">
          <div class="panel-head">
            <div>
              <h3 class="panel-title">แผนที่อำเภอจังหวัดเพชรบูรณ์ (คลิกกรอง)</h3>
              <p class="panel-desc">${esc(activeLayer.label)} · ปี ${selectedYear}</p>
            </div>
            <select id="pop-map-layer" class="field-select pop-mini-select" aria-label="เลือกตัวชี้วัดแผนที่">
              <option value="total" ${mapLayer === 'total' ? 'selected' : ''}>ประชากรทั้งหมด</option>
              <option value="male" ${mapLayer === 'male' ? 'selected' : ''}>ประชากรชาย</option>
              <option value="female" ${mapLayer === 'female' ? 'selected' : ''}>ประชากรหญิง</option>
              <option value="density" ${mapLayer === 'density' ? 'selected' : ''}>ความหนาแน่น (คน/ตร.กม.)</option>
              <option value="change5y" ${mapLayer === 'change5y' ? 'selected' : ''}>% เปลี่ยนแปลงเทียบ ${oldestYr}</option>
              <option value="elderly60" ${mapLayer === 'elderly60' ? 'selected' : ''}>สัดส่วนผู้สูงอายุ 60+ (%)</option>
            </select>
          </div>
          <div class="panel-body pop-map-body">
            <div class="pop-map-wrap">
              <svg viewBox="0 0 360 445" class="pop-svg-map" role="img" aria-label="แผนที่เชิงโต้ตอบ 11 อำเภอจังหวัดเพชรบูรณ์">
                ${DISTRICT_MAP_SHAPES.map((s) => {
                  const val = distMetric.get(s.code) ?? 0;
                  const t = maxV > minV ? (val - minV) / (maxV - minV) : 0.5;
                  const fill = distMetric.has(s.code) ? interpolateHex(t, activeLayer.low, activeLayer.high) : '#E5EAE8';
                  const isSel = selectedDistrict === s.code;
                  const textLight = t > 0.58;
                  const meta = DISTRICT_BY_CODE.get(s.code);
                  return `
                    <g class="pop-map-node ${isSel ? 'is-selected' : ''}" data-map-dist="${s.code}" role="button" tabindex="0" aria-label="${esc(meta?.th || s.short)}: ${esc(activeLayer.fmt(val))}">
                      <path d="${s.d}" fill="${fill}" />
                      <text x="${s.cx}" y="${s.cy - 4}" text-anchor="middle" fill="${textLight ? '#FFFFFF' : '#142420'}" class="pop-map-label">${esc(s.short)}</text>
                      <text x="${s.cx}" y="${s.cy + 10}" text-anchor="middle" fill="${textLight ? 'rgba(255,255,255,0.92)' : '#2F4640'}" class="pop-map-val">${esc(activeLayer.fmt(val))}</text>
                    </g>
                  `;
                }).join('')}
              </svg>
              <div id="pop-map-tooltip" class="pop-map-tooltip" hidden></div>
            </div>
            <div class="pop-map-legend">
              <span>${esc(activeLayer.fmt(minV))}</span>
              <div class="pop-legend-grad" style="background:linear-gradient(90deg, ${activeLayer.low}, ${activeLayer.high});"></div>
              <span>${esc(activeLayer.fmt(maxV))}</span>
            </div>
          </div>
        </article>
      </div>

      <article class="panel">
        <div class="panel-head">
          <div>
            <h3 class="panel-title">ตารางรายละเอียดประชากรราย${esc(detail.modeLabel)} (พ.ศ. ${selectedYear})</h3>
            <p class="panel-desc">${esc(scoped.asOfLabel)} · คลิกหัวคอลัมน์เพื่อเรียงลำดับ หรือคลิกแถวพื้นที่เพื่อกรองเจาะลึก</p>
          </div>
          <div class="toolbar-actions">
            <input id="pop-ov-search" type="search" class="field-input" style="max-width:220px;" placeholder="ค้นหาอำเภอ/ตำบล..." value="${esc(tableSearch)}" aria-label="ค้นหาในตารางประชากร">
            <button type="button" class="btn btn-sm" id="pop-table-csv">ส่งออก CSV</button>
          </div>
        </div>
        <div id="pop-ov-sort-status" role="status" class="sr-only"></div>
        <div tabindex="0" role="region" aria-labelledby="pop-ov-table-cap" class="table-wrapper">
          <table class="stats-table" id="pop-ov-table">
            <caption id="pop-ov-table-cap" class="sr-only">ตารางรายละเอียดประชากรจังหวัดเพชรบูรณ์ ปี พ.ศ. ${selectedYear}</caption>
            <thead>
              <tr>
                <th scope="col" data-type="text"><button type="button" class="sort-btn">พื้นที่ / หน่วยบริการ</button></th>
                <th scope="col" data-type="number" class="num"><button type="button" class="sort-btn">ประชากรรวม</button></th>
                <th scope="col" data-type="number" class="num"><button type="button" class="sort-btn">ชาย</button></th>
                <th scope="col" data-type="number" class="num"><button type="button" class="sort-btn">หญิง</button></th>
                <th scope="col" data-type="number" class="num"><button type="button" class="sort-btn">สัดส่วน (%)</button></th>
                <th scope="col" data-type="number" class="num"><button type="button" class="sort-btn">หลังคาเรือน</button></th>
                <th scope="col" data-type="number" class="num"><button type="button" class="sort-btn">ความหนาแน่น</button></th>
                <th scope="col" data-type="number" class="num"><button type="button" class="sort-btn">ผู้สูงอายุ 60+ (%)</button></th>
                <th scope="col" data-type="number" class="num"><button type="button" class="sort-btn">เปลี่ยนเทียบ ${oldestYr}</button></th>
              </tr>
            </thead>
            <tbody>
              ${detail.rows.map((r) => `
                <tr class="${r.clickableType ? 'pop-row-click' : ''}" data-row-text="${esc((r.label + ' ' + r.sublabel).toLowerCase())}" data-click-type="${esc(r.clickableType)}" data-click-id="${esc(r.id)}">
                  <th scope="row" data-value="${esc(r.label)}">
                    <strong>${esc(r.label)}</strong>
                    <div class="pop-row-sub">${esc(r.sublabel)}</div>
                  </th>
                  <td class="num" data-value="${r.total}"><strong>${fmtInt(r.total)}</strong></td>
                  <td class="num" data-value="${r.male}">${fmtInt(r.male)}</td>
                  <td class="num" data-value="${r.female}">${fmtInt(r.female)}</td>
                  <td class="num" data-value="${r.sharePct.toFixed(4)}">${fmtDec(r.sharePct, 2)}%</td>
                  <td class="num" data-value="${r.households ?? ''}">${r.households !== null ? fmtInt(r.households) : '—'}</td>
                  <td class="num" data-value="${r.density ?? ''}">${r.density !== null ? fmtDec(r.density, 1) : '—'}</td>
                  <td class="num" data-value="${r.elderly60Pct.toFixed(4)}">${fmtDec(r.elderly60Pct, 1)}%</td>
                  <td class="num" data-value="${r.change5yPct ?? ''}">
                    ${r.change5yPct !== null ? `<span class="pop-delta ${r.change5yPct >= 0 ? 'up' : 'down'}">${r.change5yPct >= 0 ? '+' : ''}${fmtDec(r.change5yPct, 2)}%</span>` : '—'}
                  </td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      </article>
    `;

    // Bind Overview Chart
    const canvas = panel.querySelector('#pop-overview-chart');
    if (window.Chart && canvas) {
      const ctx = canvas.getContext('2d');
      if (overviewChartMode === 'trend') {
        const ascYears = [...years].sort((a, b) => a - b);
        const series = ascYears.map((yr) => {
          const s = getScopedData(yr);
          return { yr, total: s.total, male: s.male, female: s.female };
        });
        charts.overview = new window.Chart(ctx, {
          type: 'line',
          data: {
            labels: series.map((s) => `พ.ศ. ${s.yr}`),
            datasets: [
              { label: 'รวมทั้งหมด', data: series.map((s) => s.total), borderColor: '#0B5D4B', backgroundColor: 'rgba(11,93,75,0.12)', tension: 0.28, fill: true, borderWidth: 3 },
              { label: 'ชาย', data: series.map((s) => s.male), borderColor: '#1D6FA5', backgroundColor: 'transparent', borderDash: [5, 4], tension: 0.28, borderWidth: 2 },
              { label: 'หญิง', data: series.map((s) => s.female), borderColor: '#A33B76', backgroundColor: 'transparent', borderDash: [5, 4], tension: 0.28, borderWidth: 2 },
            ],
          },
          options: {
            responsive: true,
            maintainAspectRatio: false,
            interaction: { mode: 'index', intersect: false },
            plugins: { legend: { position: 'top' } },
            scales: { y: { ticks: { callback: (v) => fmtInt(v) } } },
          },
        });
      } else if (overviewChartMode === 'households') {
        const rows = [...scoped.distMap.values()].sort((a, b) => (b.households || 0) - (a.households || 0));
        charts.overview = new window.Chart(ctx, {
          type: 'bar',
          data: {
            labels: rows.map((r) => r.shortTh || r.district_th.replace(/^อำเภอ/, '')),
            datasets: [
              { label: 'หลังคาเรือน', data: rows.map((r) => r.households || 0), backgroundColor: '#0E7C66', borderRadius: 5 },
            ],
          },
          options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: { legend: { position: 'top' } },
            scales: { y: { beginAtZero: true, ticks: { callback: (v) => fmtInt(v) } } },
          },
        });
      } else {
        const rows = [...scoped.distMap.values()].sort((a, b) => b.total_pop - a.total_pop);
        charts.overview = new window.Chart(ctx, {
          type: 'bar',
          data: {
            labels: rows.map((r) => r.shortTh || r.district_th.replace(/^อำเภอ/, '')),
            datasets: [
              { label: 'ชาย', data: rows.map((r) => r.male_total), backgroundColor: '#1D6FA5', stack: 'sex', borderRadius: 3 },
              { label: 'หญิง', data: rows.map((r) => r.female_total), backgroundColor: '#A33B76', stack: 'sex', borderRadius: 3 },
            ],
          },
          options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: {
              legend: { position: 'top' },
              tooltip: { mode: 'index', intersect: false },
            },
            scales: {
              x: { stacked: true },
              y: { stacked: true, ticks: { callback: (v) => fmtInt(v) } },
            },
          },
        });
      }
    }

    panel.querySelectorAll('[data-chart-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        overviewChartMode = btn.dataset.chartMode;
        render();
      });
    });
    panel.querySelector('#pop-ov-png')?.addEventListener('click', () => {
      if (downloadChartPng(charts.overview, `phetchabun_pop_${overviewChartMode}_${selectedYear}.png`)) {
        showToast('ดาวน์โหลดภาพกราฟ PNG เรียบร้อย');
      }
    });
    const exportOverviewCsv = () => {
      downloadCsv(
        `phetchabun_population_${selectedYear}_${basis}.csv`,
        ['code', 'area_name', 'total', 'male', 'female', 'share_pct', 'households', 'villages', 'density_km2', 'elderly_60p_pct', `change_vs_${oldestYr}_pct`],
        detail.rows.map((r) => [
          r.id, r.label, r.total, r.male, r.female, r.sharePct.toFixed(2),
          r.households ?? '', r.villages ?? '', r.density !== null ? r.density.toFixed(2) : '',
          r.elderly60Pct.toFixed(2), r.change5yPct !== null ? r.change5yPct.toFixed(2) : '',
        ])
      );
      showToast(`ส่งออกข้อมูลประชากรปี ${selectedYear} (CSV) เรียบร้อย`);
    };
    panel.querySelector('#pop-ov-csv')?.addEventListener('click', exportOverviewCsv);
    panel.querySelector('#pop-table-csv')?.addEventListener('click', exportOverviewCsv);

    panel.querySelector('#pop-map-layer')?.addEventListener('change', (e) => {
      mapLayer = e.target.value;
      render();
    });

    const tooltip = panel.querySelector('#pop-map-tooltip');
    panel.querySelectorAll('[data-map-dist]').forEach((node) => {
      const code = node.dataset.mapDist;
      const meta = DISTRICT_BY_CODE.get(code);
      const val = distMetric.get(code) ?? 0;
      const toggle = () => {
        selectedDistrict = selectedDistrict === code ? '' : code;
        selectedSubdistrict = '';
        selectedFacility = '';
        render();
      };
      node.addEventListener('click', toggle);
      node.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggle(); }
      });
      node.addEventListener('mouseenter', () => {
        if (!tooltip) return;
        tooltip.hidden = false;
        tooltip.innerHTML = `<strong>${esc(meta?.th || code)}</strong><br>${esc(activeLayer.label)}: <strong>${esc(activeLayer.fmt(val))}</strong><br><small>คลิกเพื่อ${selectedDistrict === code ? 'ยกเลิกตัวกรอง' : 'กรองอำเภอนี้'}</small>`;
      });
      node.addEventListener('mouseleave', () => { if (tooltip) tooltip.hidden = true; });
    });

    const searchInput = panel.querySelector('#pop-ov-search');
    const tbody = panel.querySelector('#pop-ov-table tbody');
    const applySearch = () => {
      const q = tableSearch.trim().toLowerCase();
      tbody?.querySelectorAll('tr').forEach((tr) => {
        const hay = tr.dataset.rowText || '';
        tr.hidden = Boolean(q && !hay.includes(q));
      });
    };
    searchInput?.addEventListener('input', (e) => {
      tableSearch = e.target.value;
      applySearch();
    });
    applySearch();

    tbody?.querySelectorAll('tr.pop-row-click').forEach((tr) => {
      tr.addEventListener('click', () => {
        const type = tr.dataset.clickType;
        const id = tr.dataset.clickId;
        if (type === 'district') { selectedDistrict = id; selectedSubdistrict = ''; selectedFacility = ''; render(); }
        else if (type === 'subdistrict') { selectedSubdistrict = id; selectedFacility = ''; render(); }
        else if (type === 'facility') { selectedFacility = id; render(); }
      });
    });

    bindSortableTable(panel.querySelector('#pop-ov-table'), panel.querySelector('#pop-ov-sort-status'));
  }

  function renderTargetsSubTab(panel, scoped, years) {
    const groups = computeTargetGroupsFrom22(scoped.bands, scoped.singleAges);
    const customRes = computeCustomAgeRange(scoped.bands, scoped.singleAges, customMinAge, customMaxAge, customSexMode);
    const activeGroupMeta = TARGET_GROUPS.find((g) => g.id === activeTargetGroup) || TARGET_GROUPS[0];
    const activeGroupData = groups[activeGroupMeta.id] || groups.all;
    const headlineCards = TARGET_GROUPS.slice(0, 8);
    const detail = buildDetailRows(scoped, years);

    panel.innerHTML = `
      <section class="panel pop-custom-age-panel" aria-label="ตัวกรองช่วงอายุเป้าหมาย">
        <div class="panel-body" style="display:flex;flex-direction:column;gap:0.8rem;">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:0.75rem;flex-wrap:wrap;">
            <div>
              <h3 style="font-size:0.98rem;">ตัวกรองช่วงอายุเป้าหมาย (เลือกด่วน 9 กลุ่ม หรือระบุช่วงอายุเอง)</h3>
              <p style="font-size:0.8rem;color:var(--ink-secondary);margin-top:0.15rem;">
                ${scoped.singleAges ? 'คำนวณตรงจากข้อมูลรายอายุ 0–100+ ปี (DOPA)' : 'คำนวณจาก 22 กลุ่มอายุมาตรฐานด้วยวิธีแบ่งสัดส่วนแบบบวกลบตรงกัน 100%'}
              </p>
            </div>
            <button type="button" class="btn btn-sm btn-primary" id="pop-open-unit-report">รายงานจำแนกหน่วยบริการ (${selectedDistrict ? 'อำเภอนี้' : 'ทั้งจังหวัด'})</button>
          </div>
          <div class="pop-preset-row">
            ${TARGET_GROUPS.map((g) => `
              <button type="button" class="pop-preset-pill ${activeTargetGroup === g.id ? 'is-active' : ''}" data-preset-group="${g.id}">${esc(g.short)}</button>
            `).join('')}
          </div>
          <div class="pop-custom-age-form">
            <div class="field">
              <label for="pop-age-min">ตั้งแต่อายุ (ปี)</label>
              <input id="pop-age-min" type="number" min="0" max="100" class="field-input" value="${customMinAge}">
            </div>
            <div class="field">
              <label for="pop-age-max">ถึงอายุ (ปี)</label>
              <input id="pop-age-max" type="number" min="0" max="120" class="field-input" value="${customMaxAge}">
            </div>
            <div class="field">
              <label for="pop-age-sex">เพศ</label>
              <select id="pop-age-sex" class="field-select">
                <option value="both" ${customSexMode === 'both' ? 'selected' : ''}>ทั้งหมด (ชาย + หญิง)</option>
                <option value="male" ${customSexMode === 'male' ? 'selected' : ''}>ชายเท่านั้น</option>
                <option value="female" ${customSexMode === 'female' ? 'selected' : ''}>หญิงเท่านั้น</option>
              </select>
            </div>
            <div class="pop-custom-result">
              <span>ผลลัพธ์ช่วงอายุ ${customRes.minAge}–${customRes.maxAge >= 100 ? '100+' : customRes.maxAge} ปี (${customSexMode === 'male' ? 'ชาย' : customSexMode === 'female' ? 'หญิง' : 'รวม'})</span>
              <strong>${fmtInt(customRes.total)} คน</strong>
              <small>ชาย ${fmtInt(customRes.male)} · หญิง ${fmtInt(customRes.female)} · ${fmtDec(scoped.total > 0 ? (customRes.total * 100) / scoped.total : 0, 2)}% ของทั้งหมด</small>
            </div>
          </div>
        </div>
      </section>

      <div class="pop-target-grid">
        ${headlineCards.map((g) => {
          const d = groups[g.id];
          const isSel = activeTargetGroup === g.id;
          return `
            <button type="button" class="pop-target-card ${isSel ? 'is-selected' : ''}" data-select-target="${g.id}" style="--t-accent:${g.accent};">
              <div class="pop-t-head">
                <span class="pop-t-title">${esc(g.label)}</span>
                <span class="pop-t-pct">${fmtDec(d.pctOfAll, 1)}%</span>
              </div>
              <div class="pop-t-num">${fmtInt(d.total)}</div>
              <div class="pop-t-sub">
                <span>ชาย ${fmtInt(d.male)}</span>
                <span>หญิง ${fmtInt(d.female)}</span>
              </div>
              <div class="pop-t-desc">${esc(g.desc)}</div>
            </button>
          `;
        }).join('')}
      </div>

      <div class="pop-extra-group-strip">
        <div>
          <strong>กลุ่มที่ 9 · กลุ่มอายุ 34 ปีขึ้นไป (34+ ปี):</strong>
          <span>คัดกรองความเสี่ยงโรคเรื้อรัง 34+</span>
        </div>
        <div class="pop-extra-vals">
          <strong>${fmtInt(groups.age_34p.total)} คน</strong>
          <span>ชาย ${fmtInt(groups.age_34p.male)} · หญิง ${fmtInt(groups.age_34p.female)} · ${fmtDec(groups.age_34p.pctOfAll, 1)}%</span>
          <button type="button" class="btn btn-sm" data-select-target="age_34p">แสดงกราฟกลุ่ม 34+</button>
        </div>
      </div>

      <div class="charts-grid pop-analytics-grid">
        <article class="panel col-4">
          <div class="panel-head">
            <div>
              <h3 class="panel-title">สัดส่วนเพศ · ${esc(activeGroupMeta.short)}</h3>
              <p class="panel-desc">รวม ${fmtInt(activeGroupData.total)} คน</p>
            </div>
            <button type="button" class="btn btn-sm" id="pop-tgt-donut-png">PNG</button>
          </div>
          <div class="panel-body">
            <div class="pop-chart-box" style="height:340px;">
              <canvas id="pop-target-donut"></canvas>
            </div>
          </div>
        </article>

        <article class="panel col-8">
          <div class="panel-head">
            <div>
              <h3 class="panel-title">จำนวนประชากรเป้าหมายรายอำเภอ (ชาย / หญิง)</h3>
              <p class="panel-desc">${esc(activeGroupMeta.label)}</p>
            </div>
            <div class="toolbar-actions">
              <select id="pop-target-chart-select" class="field-select pop-mini-select" aria-label="เลือกกลุ่มเป้าหมายแสดงกราฟ">
                ${TARGET_GROUPS.map((g) => `<option value="${g.id}" ${activeTargetGroup === g.id ? 'selected' : ''}>${esc(g.label)}</option>`).join('')}
              </select>
              <button type="button" class="btn btn-sm" id="pop-tgt-bar-png">PNG</button>
              <button type="button" class="btn btn-sm" id="pop-tgt-csv">CSV</button>
            </div>
          </div>
          <div class="panel-body">
            <div class="pop-chart-box" style="height:340px;">
              <canvas id="pop-target-bar"></canvas>
            </div>
          </div>
        </article>
      </div>

      <article class="panel">
        <div class="panel-head">
          <div>
            <h3 class="panel-title">ตารางประชากรเป้าหมาย 9 กลุ่ม จำแนกตาม${esc(detail.modeLabel)} (พ.ศ. ${selectedYear})</h3>
            <p class="panel-desc">คลิกหัวคอลัมน์เพื่อเรียงลำดับ · ใช้ข้อมูลฐาน ${scoped.effectiveBasis === 'hdc' ? 'เขตรับผิดชอบ (s_pop_sex_age)' : 'ทะเบียนราษฎร์ มท. (DOPA)'}</p>
          </div>
          <button type="button" class="btn btn-sm" id="pop-tgt-table-csv">ส่งออก CSV ตารางนี้</button>
        </div>
        <div id="pop-tgt-sort-status" role="status" class="sr-only"></div>
        <div tabindex="0" role="region" aria-labelledby="pop-tgt-table-cap" class="table-wrapper">
          <table class="stats-table pop-compact-table" id="pop-tgt-table">
            <caption id="pop-tgt-table-cap" class="sr-only">ตารางประชากรเป้าหมาย 9 กลุ่ม จังหวัดเพชรบูรณ์ พ.ศ. ${selectedYear}</caption>
            <thead>
              <tr>
                <th scope="col" data-type="text"><button type="button" class="sort-btn">พื้นที่ / หน่วยบริการ</button></th>
                <th scope="col" data-type="number" class="num"><button type="button" class="sort-btn">รวมทั้งหมด</button></th>
                <th scope="col" data-type="number" class="num"><button type="button" class="sort-btn">0-5 ปี</button></th>
                <th scope="col" data-type="number" class="num"><button type="button" class="sort-btn">6-24 ปี</button></th>
                <th scope="col" data-type="number" class="num"><button type="button" class="sort-btn">15-59 ปี</button></th>
                <th scope="col" data-type="number" class="num"><button type="button" class="sort-btn">60+ ปี</button></th>
                <th scope="col" data-type="number" class="num"><button type="button" class="sort-btn">65+ ปี</button></th>
                <th scope="col" data-type="number" class="num"><button type="button" class="sort-btn">15+ ปี</button></th>
                <th scope="col" data-type="number" class="num"><button type="button" class="sort-btn">หญิง 15-49</button></th>
                <th scope="col" data-type="number" class="num"><button type="button" class="sort-btn">34+ ปี</button></th>
              </tr>
            </thead>
            <tbody>
              ${detail.rows.map((r) => `
                <tr>
                  <th scope="row" data-value="${esc(r.label)}"><strong>${esc(r.label)}</strong></th>
                  <td class="num" data-value="${r.targets.all.total}"><strong>${fmtInt(r.targets.all.total)}</strong></td>
                  <td class="num" data-value="${r.targets.child_0_5.total}">${fmtInt(r.targets.child_0_5.total)}</td>
                  <td class="num" data-value="${r.targets.youth_6_24.total}">${fmtInt(r.targets.youth_6_24.total)}</td>
                  <td class="num" data-value="${r.targets.working_15_59.total}">${fmtInt(r.targets.working_15_59.total)}</td>
                  <td class="num" data-value="${r.targets.elderly_60p.total}">${fmtInt(r.targets.elderly_60p.total)}</td>
                  <td class="num" data-value="${r.targets.elderly_65p.total}">${fmtInt(r.targets.elderly_65p.total)}</td>
                  <td class="num" data-value="${r.targets.age_15p.total}">${fmtInt(r.targets.age_15p.total)}</td>
                  <td class="num" data-value="${r.targets.repro_f_15_49.total}">${fmtInt(r.targets.repro_f_15_49.total)}</td>
                  <td class="num" data-value="${r.targets.age_34p.total}">${fmtInt(r.targets.age_34p.total)}</td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      </article>
    `;

    // Charts
    if (window.Chart) {
      const donutCanvas = panel.querySelector('#pop-target-donut');
      if (donutCanvas) {
        charts.targetDonut = new window.Chart(donutCanvas.getContext('2d'), {
          type: 'doughnut',
          data: {
            labels: ['ชาย', 'หญิง'],
            datasets: [{
              data: [activeGroupData.male, activeGroupData.female],
              backgroundColor: ['#1D6FA5', '#A33B76'],
              borderWidth: 2,
              borderColor: '#FFFFFF',
            }],
          },
          options: {
            responsive: true,
            maintainAspectRatio: false,
            cutout: '62%',
            plugins: { legend: { position: 'bottom' } },
          },
        });
      }

      const barCanvas = panel.querySelector('#pop-target-bar');
      if (barCanvas) {
        const sortedDists = [...scoped.distMap.values()]
          .map((d) => ({ label: d.shortTh || d.district_th.replace(/^อำเภอ/, ''), g: computeTargetGroupsFrom22(d.bands, d.singleAges)[activeGroupMeta.id] }))
          .sort((a, b) => b.g.total - a.g.total);
        charts.targetBar = new window.Chart(barCanvas.getContext('2d'), {
          type: 'bar',
          data: {
            labels: sortedDists.map((x) => x.label),
            datasets: [
              { label: 'ชาย', data: sortedDists.map((x) => x.g.male), backgroundColor: '#1D6FA5', stack: 's', borderRadius: 3 },
              { label: 'หญิง', data: sortedDists.map((x) => x.g.female), backgroundColor: '#A33B76', stack: 's', borderRadius: 3 },
            ],
          },
          options: {
            indexAxis: 'y',
            responsive: true,
            maintainAspectRatio: false,
            plugins: { legend: { position: 'top' }, tooltip: { mode: 'index', intersect: false } },
            scales: {
              x: { stacked: true, ticks: { callback: (v) => fmtInt(v) } },
              y: { stacked: true },
            },
          },
        });
      }
    }

    const selectTarget = (id) => {
      const meta = TARGET_GROUPS.find((g) => g.id === id);
      if (!meta) return;
      activeTargetGroup = meta.id;
      customMinAge = meta.minAge;
      customMaxAge = Math.min(100, meta.maxAge);
      customSexMode = meta.sexMode;
      render();
    };
    panel.querySelectorAll('[data-preset-group], [data-select-target]').forEach((el) => {
      el.addEventListener('click', () => selectTarget(el.dataset.presetGroup || el.dataset.selectTarget));
    });
    panel.querySelector('#pop-target-chart-select')?.addEventListener('change', (e) => selectTarget(e.target.value));
    panel.querySelector('#pop-age-min')?.addEventListener('change', (e) => { customMinAge = Math.max(0, Math.min(100, Number(e.target.value) || 0)); render(); });
    panel.querySelector('#pop-age-max')?.addEventListener('change', (e) => { customMaxAge = Math.max(customMinAge, Math.min(120, Number(e.target.value) || 100)); render(); });
    panel.querySelector('#pop-age-sex')?.addEventListener('change', (e) => { customSexMode = e.target.value; render(); });

    panel.querySelector('#pop-open-unit-report')?.addEventListener('click', () => openUnitReportModal(scoped));
    panel.querySelector('#pop-tgt-donut-png')?.addEventListener('click', () => {
      if (downloadChartPng(charts.targetDonut, `phetchabun_target_sex_${activeTargetGroup}_${selectedYear}.png`)) showToast('ดาวน์โหลดภาพ Donut PNG เรียบร้อย');
    });
    panel.querySelector('#pop-tgt-bar-png')?.addEventListener('click', () => {
      if (downloadChartPng(charts.targetBar, `phetchabun_target_dist_${activeTargetGroup}_${selectedYear}.png`)) showToast('ดาวน์โหลดภาพกราฟเป้าหมาย PNG เรียบร้อย');
    });
    const exportTargetsCsv = () => {
      downloadCsv(
        `phetchabun_target_groups_${selectedYear}_${basis}.csv`,
        ['code', 'area', 'all_total', 'all_male', 'all_female', 'g_0_5', 'g_6_24', 'g_15_59', 'g_60p', 'g_65p', 'g_15p', 'female_15_49', 'g_34p'],
        detail.rows.map((r) => [
          r.id, r.label, r.targets.all.total, r.targets.all.male, r.targets.all.female,
          r.targets.child_0_5.total, r.targets.youth_6_24.total, r.targets.working_15_59.total,
          r.targets.elderly_60p.total, r.targets.elderly_65p.total, r.targets.age_15p.total,
          r.targets.repro_f_15_49.total, r.targets.age_34p.total,
        ])
      );
      showToast(`ส่งออกตารางประชากรเป้าหมายปี ${selectedYear} (CSV) เรียบร้อย`);
    };
    panel.querySelector('#pop-tgt-csv')?.addEventListener('click', exportTargetsCsv);
    panel.querySelector('#pop-tgt-table-csv')?.addEventListener('click', exportTargetsCsv);

    bindSortableTable(panel.querySelector('#pop-tgt-table'), panel.querySelector('#pop-tgt-sort-status'));
  }

  function renderLeSubTab(panel, scoped) {
    const db = getDb();
    const mArr = scoped.bands.m;
    const fArr = scoped.bands.f;
    const tArr = AGE_BANDS_22.map((_, i) => mArr[i] + fArr[i]);
    const sumM22 = sumArr(mArr);
    const sumF22 = sumArr(fArr);
    const sumT22 = sumM22 + sumF22;

    const u = scoped.unaged;
    const lunarT = u.lunar_m + u.lunar_f;
    const centralT = u.central_m + u.central_f;
    const nonthaiT = u.nonthai_m + u.nonthai_f;
    const movingT = u.moving_m + u.moving_f;
    const unagedTotal = lunarT + centralT + nonthaiT + movingT;

    // Provincial Report Data (กยผ. สป.สธ. CauseOfDeath_Groups + IHPP/BOD Thailand Regional Weights + Region 2 Benchmarks)
    const allCod = Array.isArray(db.causeOfDeathGroups) ? db.causeOfDeathGroups : [];
    const bodWeights = Array.isArray(db.bodRegionWeights) ? db.bodRegionWeights : [];
    const r2Benchmarks = Array.isArray(db.region2Benchmarks) ? db.region2Benchmarks : [];

    // Pick best matching year for Phetchabun cause-of-death data
    const codYears = [...new Set(allCod.filter((r) => String(r.province_code) === '67').map((r) => Number(r.year_be)).filter(Boolean))].sort((a, b) => b - a);
    const codYear = codYears.includes(Number(selectedYear)) ? Number(selectedYear) : (codYears[0] || 2568);
    const pbhCodRows = allCod.filter((r) => String(r.province_code) === '67' && Number(r.year_be) === codYear);

    // Mid-year population for Phetchabun (official กยผ. สธ. from population table or Region2_Benchmarks)
    const popTableRow = (db.population || []).find((r) => Number(r.year_be) === codYear)
      || (db.population || []).slice().sort((a, b) => Number(b.year_be) - Number(a.year_be))[0];
    const r2Pbh = r2Benchmarks.find((r) => String(r.province_code) === '67' && Number(r.year_be) === codYear)
      || r2Benchmarks.find((r) => String(r.province_code) === '67');
    const midPopM = num(r2Pbh?.midyear_pop_male) || num(popTableRow?.male) || sumM22;
    const midPopF = num(r2Pbh?.midyear_pop_female) || num(popTableRow?.female) || sumF22;
    const midPopT = num(r2Pbh?.midyear_pop_total) || num(popTableRow?.total) || (midPopM + midPopF);
    const activeMidPop = provReportSex === 'male' ? midPopM : provReportSex === 'female' ? midPopF : midPopT;

    // Provincial 22-band population for read-only BOD-weighted LE KPI
    const provDistMapForCod = getDistrictRowsForYear(codYear, 'dopa');
    const provM22 = empty22();
    const provF22 = empty22();
    for (const d of provDistMapForCod.values()) {
      for (let i = 0; i < 22; i++) {
        provM22[i] += d.bands.m[i] || 0;
        provF22[i] += d.bands.f[i] || 0;
      }
    }
    const provT22 = AGE_BANDS_22.map((_, i) => provM22[i] + provF22[i]);
    const hasProv22 = sumArr(provT22) > 0;
    const pop22ForLe = provReportSex === 'male'
      ? (hasProv22 ? provM22 : mArr)
      : provReportSex === 'female'
        ? (hasProv22 ? provF22 : fArr)
        : (hasProv22 ? provT22 : tArr);

    const wpNorth = getRegionWeightProfile(bodWeights, 'north');
    const bodReport = computeBodAdjustedCauses(pbhCodRows, activeMidPop, wpNorth, provReportSex, pop22ForLe);
    const bodMale = computeBodAdjustedCauses(pbhCodRows, midPopM, wpNorth, 'male', hasProv22 ? provM22 : mArr);
    const bodFemale = computeBodAdjustedCauses(pbhCodRows, midPopF, wpNorth, 'female', hasProv22 ? provF22 : fArr);
    const r2Comp = buildRegion2Comparison(r2Benchmarks, allCod, bodWeights, codYear, provReportSex);
    const pbhCompRow = r2Comp.rows.find((r) => r.isPhetchabun);

    const isBodMode = provReportMode === 'bod';
    const sexLabel = provReportSex === 'male' ? 'ชาย' : provReportSex === 'female' ? 'หญิง' : 'รวมทั้งสองเพศ';

    // Top 10 causes for chart (exclude 094 in BOD mode since it has been redistributed)
    const top10Causes = bodReport.chapters
      .filter((c) => (isBodMode ? c.code !== '094' : true) && (c.rawDeaths > 0 || c.adjDeaths > 0))
      .sort((a, b) => (isBodMode ? b.adjRate100k - a.adjRate100k : b.rawRate100k - a.rawRate100k))
      .slice(0, 10);

    // Filtered rows for cause-of-death table
    const q = provReportSearch.trim().toLowerCase();
    const baseCauseRows = provReportScope === 'chapters' ? bodReport.chapters : bodReport.allGroups;
    const filteredCauseRows = baseCauseRows
      .filter((c) => !q || c.code.includes(q) || String(c.group_name_th || '').toLowerCase().includes(q) || String(c.icd10 || '').toLowerCase().includes(q))
      .sort((a, b) => (isBodMode ? b.adjDeaths - a.adjDeaths : b.rawDeaths - a.rawDeaths));

    const activeLe = isBodMode ? bodReport.summary.leAdj : bodReport.summary.leRaw;
    const activeLeM = isBodMode ? bodMale.summary.leAdj : bodMale.summary.leRaw;
    const activeLeF = isBodMode ? bodFemale.summary.leAdj : bodFemale.summary.leRaw;

    panel.innerHTML = `
      <div class="charts-grid pop-analytics-grid">
        <article class="panel col-6">
          <div class="panel-head">
            <div>
              <h3 class="panel-title">ตารางประชากร 22 กลุ่มอายุมาตรฐานสำหรับคำนวณ LE</h3>
              <p class="panel-desc">${esc(scoped.title)} · พ.ศ. ${selectedYear} (พร้อมวางลง Excel Template WHO/MOPH)</p>
            </div>
            <button type="button" class="btn btn-sm btn-primary" id="pop-le-export-csv">ส่งออก CSV (22 กลุ่มอายุ)</button>
          </div>
          <div id="pop-le-sort-status" role="status" class="sr-only"></div>
          <div tabindex="0" role="region" aria-labelledby="pop-le-table-cap" class="table-wrapper" style="max-height:540px;">
            <table class="stats-table pop-compact-table" id="pop-le-table">
              <caption id="pop-le-table-cap" class="sr-only">ตาราง 22 กลุ่มอายุมาตรฐานสำหรับคำนวณ LE ปี พ.ศ. ${selectedYear}</caption>
              <thead>
                <tr>
                  <th scope="col" data-type="number"><button type="button" class="sort-btn" aria-description="Sortable">กลุ่มอายุ</button></th>
                  <th scope="col" data-type="number" class="num"><button type="button" class="sort-btn" aria-description="Sortable">ชาย</button></th>
                  <th scope="col" data-type="number" class="num"><button type="button" class="sort-btn" aria-description="Sortable">หญิง</button></th>
                  <th scope="col" data-type="number" class="num"><button type="button" class="sort-btn" aria-description="Sortable">รวม</button></th>
                  <th scope="col" data-type="number" class="num"><button type="button" class="sort-btn" aria-description="Sortable">สัดส่วน (%)</button></th>
                </tr>
              </thead>
              <tbody>
                ${AGE_BANDS_22.map((b) => {
                  const pct = sumT22 > 0 ? (tArr[b.idx] * 100) / sumT22 : 0;
                  return `
                    <tr>
                      <th scope="row" data-value="${b.idx}">${esc(b.label)}</th>
                      <td class="num" data-value="${mArr[b.idx]}">${fmtInt(mArr[b.idx])}</td>
                      <td class="num" data-value="${fArr[b.idx]}">${fmtInt(fArr[b.idx])}</td>
                      <td class="num" data-value="${tArr[b.idx]}"><strong>${fmtInt(tArr[b.idx])}</strong></td>
                      <td class="num" data-value="${pct.toFixed(4)}">${fmtDec(pct, 2)}%</td>
                    </tr>
                  `;
                }).join('')}
              </tbody>
              <tfoot>
                <tr class="total-row">
                  <th scope="row">รวมทั้งหมด (22 กลุ่มอายุ)</th>
                  <td class="num">${fmtInt(sumM22)}</td>
                  <td class="num">${fmtInt(sumF22)}</td>
                  <td class="num">${fmtInt(sumT22)}</td>
                  <td class="num">100.00%</td>
                </tr>
              </tfoot>
            </table>
          </div>
        </article>

        <article class="panel col-6">
          <div class="panel-head">
            <div>
              <h3 class="panel-title">พีระมิดประชากร 22 กลุ่มอายุ (ร้อยละ)</h3>
              <p class="panel-desc">ชาย (ซ้าย) vs หญิง (ขวา) · พ.ศ. ${selectedYear}</p>
            </div>
            <button type="button" class="btn btn-sm" id="pop-pyr-png">ดาวน์โหลดภาพ (PNG)</button>
          </div>
          <div class="panel-body">
            <div class="pop-chart-box" style="height:495px;">
              <canvas id="pop-pyramid-chart"></canvas>
            </div>
          </div>
        </article>
      </div>

      <article class="pop-reconcile-card">
        <div class="pop-rec-head">
          <h3>หมายเหตุ: ไขข้อข้องใจความแตกต่างของยอดประชากร (DOPA Reconciliation)</h3>
          <span class="pop-source-tag">stat.bora.dopa.go.th/new_stat/webPage/statByYear.php</span>
        </div>
        <p style="font-size:0.84rem;margin-top:0.35rem;">
          ยอดรวมประชากร 22 กลุ่มอายุที่ใช้คำนวณ LE อาจต่างจากยอดทะเบียนราษฎร์รวมทั้งหมด เนื่องจากระบบทะเบียนราษฎร์มีกลุ่มบุคคลที่ไม่สามารถระบุอายุเป็นตัวเลขได้ครบ 4 หมวด ได้แก่:
        </p>
        <div class="pop-rec-grid">
          <div class="pop-rec-item"><span>1. เกิดปีจันทรคติ (ไม่ทราบปีเกิด)</span><strong>${fmtInt(lunarT)} คน</strong><small>ชาย ${fmtInt(u.lunar_m)} · หญิง ${fmtInt(u.lunar_f)}</small></div>
          <div class="pop-rec-item"><span>2. ทะเบียนบ้านกลาง</span><strong>${fmtInt(centralT)} คน</strong><small>ชาย ${fmtInt(u.central_m)} · หญิง ${fmtInt(u.central_f)}</small></div>
          <div class="pop-rec-item"><span>3. มิใช่สัญชาติไทย</span><strong>${fmtInt(nonthaiT)} คน</strong><small>ชาย ${fmtInt(u.nonthai_m)} · หญิง ${fmtInt(u.nonthai_f)}</small></div>
          <div class="pop-rec-item"><span>4. อยู่ระหว่างการย้าย</span><strong>${fmtInt(movingT)} คน</strong><small>ชาย ${fmtInt(u.moving_m)} · หญิง ${fmtInt(u.moving_f)}</small></div>
        </div>
        <div class="pop-rec-formula">
          <strong>สมการกระทบยอด:</strong>
          รวมทะเบียนราษฎร์ (${fmtInt(scoped.total)}) = รวม 22 กลุ่มอายุ (${fmtInt(sumT22)}) + 4 หมวดไม่ระบุอายุ (${fmtInt(unagedTotal)})
          ${unagedTotal === 0 ? ' · <span style="color:var(--ink-secondary);">เมื่อนำเข้าตารางรายอายุจาก statByYear.php ระบบจะแยก 4 หมวดนี้ให้อัตโนมัติ</span>' : ''}
        </div>
      </article>

      <article class="panel pop-prov-report-card">
        <div class="panel-head">
          <div>
            <h3 class="panel-title">รายงานระดับจังหวัด: เปรียบเทียบประชากรกลางปีและสาเหตุการตาย (เขตสุขภาพที่ 2)</h3>
            <p class="panel-desc">
              ฐานข้อมูลสาเหตุการตาย กองยุทธศาสตร์และแผนงาน (กยผ.) สป.สธ. พ.ศ. ${codYear} คู่กับสูตรและค่าน้ำหนัก (Weight) ระดับภาคจาก IHPP / BOD Thailand
              ${Number(selectedYear) !== codYear ? ` · <em>แสดงข้อมูลสาเหตุการตายปีล่าสุด พ.ศ. ${codYear}</em>` : ''}
            </p>
          </div>
          <div class="toolbar-actions">
            <div class="pop-seg-group" role="group" aria-label="เลือกเกณฑ์การแสดงผล">
              <button type="button" class="pop-seg-btn" data-pr-mode="bod" aria-pressed="${isBodMode}">ปรับน้ำหนัก IHPP/BOD</button>
              <button type="button" class="pop-seg-btn" data-pr-mode="raw" aria-pressed="${!isBodMode}">ข้อมูลดิบ กยผ.</button>
            </div>
            <div class="pop-seg-group" role="group" aria-label="เลือกเพศสำหรับรายงานระดับจังหวัด">
              <button type="button" class="pop-seg-btn" data-pr-sex="total" aria-pressed="${provReportSex === 'total'}">รวม</button>
              <button type="button" class="pop-seg-btn" data-pr-sex="male" aria-pressed="${provReportSex === 'male'}">ชาย</button>
              <button type="button" class="pop-seg-btn" data-pr-sex="female" aria-pressed="${provReportSex === 'female'}">หญิง</button>
            </div>
            <button type="button" class="btn btn-sm" id="pr-export-csv">ส่งออกรายงาน CSV</button>
            <button type="button" class="btn btn-sm btn-primary" id="pr-print-report">พิมพ์รายงาน</button>
          </div>
        </div>

        <div class="panel-body" style="display:flex;flex-direction:column;gap:1.1rem;">
          <div class="pop-pr-kpi-grid">
            <div class="pop-pr-kpi primary">
              <span>ประชากรกลางปี จ.เพชรบูรณ์ (${sexLabel})</span>
              <strong>${fmtInt(activeMidPop)} <small>คน</small></strong>
              <small>อันดับ ${pbhCompRow?.popRank || 1}/5 เขตสุขภาพที่ 2 (รวมเขต ${fmtInt(r2Comp.totalRegionPop)} คน)</small>
            </div>
            <div class="pop-pr-kpi">
              <span>${isBodMode ? 'ผู้เสียชีวิตปรับน้ำหนัก IHPP/BOD' : 'ผู้เสียชีวิตตามมรณบัตร (กยผ.)'}</span>
              <strong>${fmtInt(Math.round(isBodMode ? bodReport.summary.adjDeaths : bodReport.summary.rawDeaths))} <small>ราย</small></strong>
              <small>อัตราตายหยาบ (CDR) ${fmtDec(isBodMode ? bodReport.summary.adjDeathRate : bodReport.summary.crudeDeathRate, 2)} ต่อ 1,000 (ดิบ ${fmtInt(bodReport.summary.rawDeaths)} ราย · ${fmtDec(bodReport.summary.crudeDeathRate, 2)})</small>
            </div>
            <div class="pop-pr-kpi ${bodReport.summary.illDefinedPct > 20 ? 'warn' : ''}">
              <span>สาเหตุไม่ระบุชัดเจน (R00-R99 · กลุ่ม 094)</span>
              <strong>${fmtInt(bodReport.summary.illDefinedDeaths)} <small>ราย (${fmtDec(bodReport.summary.illDefinedPct, 2)}%)</small></strong>
              <small>${isBodMode ? 'กระจายเข้ากลุ่มโรคตามสัดส่วนธรรมชาติ (ไม่รวม 095) แล้ว' : 'โหมดข้อมูลดิบ กยผ. (ยังไม่กระจาย R00-R99)'}</small>
            </div>
            <div class="pop-pr-kpi accent">
              <span>อายุคาดเฉลี่ย (${isBodMode ? 'ปรับน้ำหนัก IHPP' : 'ฐานดิบ กยผ.'} · e₀)</span>
              <strong>${activeLe ? fmtDec(activeLe.e0, 2) : '—'} <small>ปี</small></strong>
              <small>ชาย ${activeLeM ? fmtDec(activeLeM.e0, 2) : '—'} · หญิง ${activeLeF ? fmtDec(activeLeF.e0, 2) : '—'} · e₆₀ = ${activeLe ? fmtDec(activeLe.e60, 2) : '—'} ปี</small>
            </div>
          </div>

          <div class="pop-bod-formula-box">
            <div class="pop-bod-formula-head">
              <strong>เกณฑ์และค่าน้ำหนักระดับภาคที่ใช้งาน: ${esc(wpNorth.region_name_th)}</strong>
              <button type="button" class="btn btn-sm" id="pr-goto-admin">จัดการไฟล์ กยผ. / แก้ไขค่าน้ำหนัก (หลังบ้าน)</button>
            </div>
            <div class="pop-bod-formula-grid">
              <div><span>ความครบถ้วนการจดทะเบียนการตาย (Completeness):</span> <strong>ชาย ${fmtDec(wpNorth.completeness_male * 100, 1)}% · หญิง ${fmtDec(wpNorth.completeness_female * 100, 1)}% · ทารก &lt;1 ปี ${fmtDec(wpNorth.completeness_infant * 100, 1)}%</strong></div>
              <div><span>ตัวคูณปรับระดับภาค (1 / Completeness):</span> <strong>×${bodReport.summary.completenessMultiplier.toFixed(4)}</strong></div>
              <div><span>สูตรคำนวณ BOD:</span> <code>${esc(wpNorth.formula_note)}</code></div>
              <div><span>แหล่งอ้างอิง:</span> ${esc(wpNorth.source)}</div>
            </div>
          </div>

          <div class="charts-grid pop-analytics-grid">
            <article class="panel col-6" style="box-shadow:none;border:1px solid var(--border-subtle);">
              <div class="panel-head">
                <div>
                  <h4 class="panel-title" style="font-size:0.98rem;">เปรียบเทียบประชากรกลางปีและอัตราตาย เขตสุขภาพที่ 2 (5 จังหวัด)</h4>
                  <p class="panel-desc">พิษณุโลก · ตาก · สุโขทัย · เพชรบูรณ์ · อุตรดิตถ์ (พ.ศ. ${codYear})</p>
                </div>
              </div>
              <div class="panel-body" style="display:flex;flex-direction:column;gap:0.85rem;">
                <div class="pop-chart-box" style="height:250px;">
                  <canvas id="pr-r2-chart"></canvas>
                </div>
                <div tabindex="0" role="region" aria-label="ตารางเปรียบเทียบ 5 จังหวัด เขตสุขภาพที่ 2" class="table-wrapper">
                  <table class="stats-table pop-compact-table" id="pr-r2-table">
                    <thead>
                      <tr>
                        <th scope="col">อันดับ</th>
                        <th scope="col">จังหวัด</th>
                        <th scope="col" class="num">ประชากรกลางปี</th>
                        <th scope="col" class="num">${isBodMode ? 'ตาย (IHPP)' : 'ตาย (กยผ.)'}</th>
                        <th scope="col" class="num">CDR (/1,000)</th>
                        <th scope="col">สถานะข้อมูลตาย</th>
                      </tr>
                    </thead>
                    <tbody>
                      ${r2Comp.rows.map((r) => `
                        <tr class="${r.isPhetchabun ? 'pop-highlight-row' : ''}">
                          <td>#${r.popRank}</td>
                          <th scope="row">${r.isPhetchabun ? '★ ' : ''}${esc(r.province_th)} (${esc(r.province_code)})</th>
                          <td class="num">${fmtInt(r.pop_active)}</td>
                          <td class="num">${r.hasDeaths ? fmtInt(Math.round(isBodMode ? r.deathsAdj : r.deathsRaw)) : '<span style="color:var(--ink-secondary);">—</span>'}</td>
                          <td class="num">${r.hasDeaths ? fmtDec(isBodMode ? r.cdrAdj : r.cdrRaw, 2) : '<span style="color:var(--ink-secondary);">—</span>'}</td>
                          <td>
                            ${r.hasDeaths
                              ? `<span class="badge-chip ok">พร้อมเปรียบเทียบ</span>`
                              : `<span class="badge-chip muted">รอนำเข้าไฟล์ กยผ.</span>`}
                          </td>
                        </tr>
                      `).join('')}
                    </tbody>
                  </table>
                </div>
              </div>
            </article>

            <article class="panel col-6" style="box-shadow:none;border:1px solid var(--border-subtle);">
              <div class="panel-head">
                <div>
                  <h4 class="panel-title" style="font-size:0.98rem;">10 อันดับกลุ่มสาเหตุการตายหลัก จ.เพชรบูรณ์ (ต่อแสนประชากร)</h4>
                  <p class="panel-desc">เปรียบเทียบอัตราตายดิบ กยผ. vs อัตราปรับน้ำหนัก IHPP/BOD (${sexLabel} · พ.ศ. ${codYear})</p>
                </div>
              </div>
              <div class="panel-body">
                <div class="pop-chart-box" style="height:445px;">
                  <canvas id="pr-top10-chart"></canvas>
                </div>
              </div>
            </article>
          </div>

          <section aria-label="ตารางสาเหตุการตายจำแนกตามกลุ่มโรค กยผ. สป.สธ.">
            <div class="panel-head" style="padding:0 0 0.65rem 0;border-bottom:1px solid var(--border-subtle);margin-bottom:0.75rem;">
              <div>
                <h4 class="panel-title" style="font-size:0.98rem;">ตารางสาเหตุการตาย จำแนกตามกลุ่มโรค กยผ. สป.สธ. (พ.ศ. ${codYear})</h4>
                <p class="panel-desc">แสดงทั้งยอดตายดิบตามมรณบัตร และยอดปรับน้ำหนักระดับภาคตามเกณฑ์ IHPP / BOD Thailand (${filteredCauseRows.length} รายการ)</p>
              </div>
              <search class="toolbar-actions">
                <div class="pop-seg-group" role="group" aria-label="ขอบเขตกลุ่มโรค">
                  <button type="button" class="pop-seg-btn" data-pr-scope="chapters" aria-pressed="${provReportScope === 'chapters'}">20 หมวดหลัก</button>
                  <button type="button" class="pop-seg-btn" data-pr-scope="all" aria-pressed="${provReportScope === 'all'}">ทั้งหมด 104 กลุ่ม</button>
                </div>
                <label for="pr-cod-search" class="sr-only">ค้นหารหัสหรือชื่อกลุ่มโรค</label>
                <input id="pr-cod-search" type="search" class="field-input" style="max-width:240px;" placeholder="ค้นหารหัส 001..901 หรือชื่อโรค..." value="${esc(provReportSearch)}">
              </search>
            </div>
            <div id="pr-cod-sort-status" role="status" class="sr-only"></div>
            <div tabindex="0" role="region" aria-labelledby="pr-cod-cap" class="table-wrapper" style="max-height:520px;">
              <table class="stats-table pop-compact-table" id="pr-cod-table">
                <caption id="pr-cod-cap" class="sr-only">ตารางสาเหตุการตายจังหวัดเพชรบูรณ์ พ.ศ. ${codYear} เทียบข้อมูลดิบ กยผ. และค่าปรับน้ำหนัก IHPP/BOD</caption>
                <thead>
                  <tr>
                    <th scope="col" data-type="text"><button type="button" class="sort-btn" aria-description="Sortable">รหัส</button></th>
                    <th scope="col" data-type="text"><button type="button" class="sort-btn" aria-description="Sortable">กลุ่มสาเหตุการตาย (กยผ. สป.สธ.)</button></th>
                    <th scope="col" data-type="number" class="num"><button type="button" class="sort-btn" aria-description="Sortable">ตายดิบ (ราย)</button></th>
                    <th scope="col" data-type="number" class="num"><button type="button" class="sort-btn" aria-description="Sortable">อัตรา/แสน (ดิบ)</button></th>
                    <th scope="col" data-type="number" class="num"><button type="button" class="sort-btn" aria-description="Sortable">ตายปรับ IHPP (ราย)</button></th>
                    <th scope="col" data-type="number" class="num"><button type="button" class="sort-btn" aria-description="Sortable">อัตรา/แสน (IHPP)</button></th>
                    <th scope="col" data-type="number" class="num"><button type="button" class="sort-btn" aria-description="Sortable">สัดส่วน (%)</button></th>
                  </tr>
                </thead>
                <tbody>
                  ${filteredCauseRows.map((c) => `
                    <tr class="${c.isChapter ? 'pop-chapter-row' : ''} ${c.code === '094' ? 'pop-illdef-row' : ''}">
                      <td data-value="${esc(c.code)}"><code>${esc(c.code)}</code></td>
                      <th scope="row" data-value="${esc(c.group_name_th)}">
                        ${c.isChapter ? `<strong>${esc(c.group_name_th)}</strong>` : `<span style="padding-left:0.9rem;">↳ ${esc(c.group_name_th)}</span>`}
                        ${c.icd10 ? `<span class="pop-icd-tag">${esc(c.icd10)}</span>` : ''}
                      </th>
                      <td class="num" data-value="${c.rawDeaths}">${fmtInt(c.rawDeaths)}</td>
                      <td class="num" data-value="${c.rawRate100k.toFixed(4)}">${fmtDec(c.rawRate100k, 2)}</td>
                      <td class="num" data-value="${c.adjDeaths.toFixed(2)}"><strong>${fmtDec(c.adjDeaths, 1)}</strong></td>
                      <td class="num" data-value="${c.adjRate100k.toFixed(4)}"><strong>${fmtDec(c.adjRate100k, 2)}</strong></td>
                      <td class="num" data-value="${(isBodMode ? c.shareAdjPct : c.shareRawPct).toFixed(4)}">${fmtDec(isBodMode ? c.shareAdjPct : c.shareRawPct, 2)}%</td>
                    </tr>
                  `).join('')}
                </tbody>
                <tfoot>
                  <tr class="total-row">
                    <td>รวม</td>
                    <th scope="row">รวม 20 หมวดหลัก (ทุกสาเหตุ)</th>
                    <td class="num">${fmtInt(bodReport.summary.rawDeaths)}</td>
                    <td class="num">${fmtDec(bodReport.summary.crudeDeathRate * 100, 2)}</td>
                    <td class="num">${fmtDec(bodReport.summary.adjDeaths, 1)}</td>
                    <td class="num">${fmtDec(bodReport.summary.adjDeathRate * 100, 2)}</td>
                    <td class="num">100.00%</td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </section>
        </div>
      </article>
    `;

    // 1. Population Pyramid Chart (reversed so 100+ at top, <1 at bottom)
    if (window.Chart) {
      const pyrCanvas = panel.querySelector('#pop-pyramid-chart');
      if (pyrCanvas) {
        const revBands = [...AGE_BANDS_22].reverse();
        const mPctRev = revBands.map((b) => -(sumT22 > 0 ? (mArr[b.idx] * 100) / sumT22 : 0));
        const fPctRev = revBands.map((b) => (sumT22 > 0 ? (fArr[b.idx] * 100) / sumT22 : 0));
        const maxAbs = Math.max(1, ...mPctRev.map(Math.abs), ...fPctRev) * 1.12;
        charts.pyramid = new window.Chart(pyrCanvas.getContext('2d'), {
          type: 'bar',
          data: {
            labels: revBands.map((b) => b.short),
            datasets: [
              { label: 'ชาย (%)', data: mPctRev, backgroundColor: '#1D6FA5', stack: 'p', borderRadius: 2 },
              { label: 'หญิง (%)', data: fPctRev, backgroundColor: '#A33B76', stack: 'p', borderRadius: 2 },
            ],
          },
          options: {
            indexAxis: 'y',
            responsive: true,
            maintainAspectRatio: false,
            interaction: { mode: 'index', intersect: false },
            plugins: {
              legend: { position: 'top' },
              tooltip: {
                callbacks: {
                  label: (ctx) => {
                    const b = revBands[ctx.dataIndex];
                    const isMale = ctx.datasetIndex === 0;
                    const count = isMale ? mArr[b.idx] : fArr[b.idx];
                    return `${isMale ? 'ชาย' : 'หญิง'}: ${fmtInt(count)} คน (${Math.abs(ctx.parsed.x).toFixed(2)}%)`;
                  },
                },
              },
            },
            scales: {
              x: {
                stacked: true,
                min: -maxAbs,
                max: maxAbs,
                ticks: { callback: (v) => `${Math.abs(Number(v)).toFixed(1)}%` },
              },
              y: { stacked: true },
            },
          },
        });
      }

      // 2. Health Region 2 Mid-Year Population Comparison Chart
      const r2Canvas = panel.querySelector('#pr-r2-chart');
      if (r2Canvas) {
        charts.r2Comp = new window.Chart(r2Canvas.getContext('2d'), {
          type: 'bar',
          data: {
            labels: r2Comp.rows.map((r) => r.province_th),
            datasets: [
              {
                label: `ประชากรกลางปี (${sexLabel})`,
                data: r2Comp.rows.map((r) => r.pop_active),
                backgroundColor: r2Comp.rows.map((r) => (r.isPhetchabun ? '#0B5D4B' : '#94A3B8')),
                borderRadius: 5,
              },
            ],
          },
          options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: {
              legend: { display: false },
              tooltip: {
                callbacks: {
                  label: (ctx) => {
                    const r = r2Comp.rows[ctx.dataIndex];
                    const cdrText = r.hasDeaths ? ` · CDR ${fmtDec(isBodMode ? r.cdrAdj : r.cdrRaw, 2)}/1,000` : ' · รอนำเข้าข้อมูลตาย กยผ.';
                    return `ประชากรกลางปี: ${fmtInt(r.pop_active)} คน${cdrText}`;
                  },
                },
              },
            },
            scales: {
              y: {
                beginAtZero: true,
                ticks: { callback: (v) => `${(Number(v) / 1000).toLocaleString('th-TH')}k` },
              },
            },
          },
        });
      }

      // 3. Top 10 Causes of Death (Raw กยผ. vs IHPP/BOD Adjusted per 100,000)
      const top10Canvas = panel.querySelector('#pr-top10-chart');
      if (top10Canvas && top10Causes.length > 0) {
        charts.top10 = new window.Chart(top10Canvas.getContext('2d'), {
          type: 'bar',
          data: {
            labels: top10Causes.map((c) => `${c.code} ${c.shortName}`),
            datasets: [
              {
                label: 'อัตราตายดิบ กยผ. (/แสน)',
                data: top10Causes.map((c) => Number(c.rawRate100k.toFixed(2))),
                backgroundColor: '#94A3B8',
                borderRadius: 4,
              },
              {
                label: 'อัตราปรับน้ำหนัก IHPP/BOD (/แสน)',
                data: top10Causes.map((c) => Number(c.adjRate100k.toFixed(2))),
                backgroundColor: '#0B5D4B',
                borderRadius: 4,
              },
            ],
          },
          options: {
            indexAxis: 'y',
            responsive: true,
            maintainAspectRatio: false,
            interaction: { mode: 'index', intersect: false },
            plugins: {
              legend: { position: 'top' },
              tooltip: {
                callbacks: {
                  label: (ctx) => `${ctx.dataset.label}: ${fmtDec(ctx.parsed.x, 2)} ต่อแสนประชากร`,
                },
              },
            },
            scales: {
              x: { beginAtZero: true, title: { display: true, text: 'อัตราตายต่อแสนประชากร' } },
              y: { ticks: { font: { size: 11 } } },
            },
          },
        });
      }
    }

    // Bindings
    panel.querySelector('#pop-le-export-csv')?.addEventListener('click', () => {
      downloadCsv(
        `phetchabun_le_22bands_${selectedYear}_${basis}.csv`,
        ['age_band', 'male', 'female', 'total', 'pct'],
        [
          ...AGE_BANDS_22.map((b) => [b.label, mArr[b.idx], fArr[b.idx], tArr[b.idx], sumT22 > 0 ? ((tArr[b.idx] * 100) / sumT22).toFixed(2) : '0.00']),
          ['รวมทั้งหมด', sumM22, sumF22, sumT22, '100.00'],
        ]
      );
      showToast('ส่งออกตาราง 22 กลุ่มอายุ (LE CSV) เรียบร้อย');
    });
    panel.querySelector('#pop-pyr-png')?.addEventListener('click', () => {
      if (downloadChartPng(charts.pyramid, `phetchabun_pyramid_${selectedYear}_${basis}.png`)) {
        showToast('ดาวน์โหลดภาพพีระมิดประชากร PNG เรียบร้อย');
      }
    });
    panel.querySelectorAll('[data-pr-mode]').forEach((btn) => {
      btn.addEventListener('click', () => { provReportMode = btn.dataset.prMode; render(); });
    });
    panel.querySelectorAll('[data-pr-sex]').forEach((btn) => {
      btn.addEventListener('click', () => { provReportSex = btn.dataset.prSex; render(); });
    });
    panel.querySelectorAll('[data-pr-scope]').forEach((btn) => {
      btn.addEventListener('click', () => { provReportScope = btn.dataset.prScope; render(); });
    });
    panel.querySelector('#pr-cod-search')?.addEventListener('input', (e) => {
      provReportSearch = e.target.value;
      const pos = e.target.selectionStart;
      render().then(() => {
        const inp = container?.querySelector('#pr-cod-search');
        if (inp) { inp.focus(); inp.setSelectionRange(pos, pos); }
      });
    });
    panel.querySelector('#pr-export-csv')?.addEventListener('click', () => {
      downloadCsv(
        `phetchabun_provincial_cod_bod_${codYear}_${provReportSex}.csv`,
        ['group_code', 'group_name_th', 'icd10_range', 'is_chapter', 'deaths_raw', 'rate_per_100k_raw', 'deaths_ihpp_bod', 'rate_per_100k_ihpp_bod', 'share_ihpp_pct'],
        filteredCauseRows.map((c) => [
          c.code, c.group_name_th, c.icd10, c.isChapter ? 'CHAPTER' : 'SUB',
          c.rawDeaths, c.rawRate100k.toFixed(2), c.adjDeaths.toFixed(2), c.adjRate100k.toFixed(2), c.shareAdjPct.toFixed(2),
        ])
      );
      showToast(`ส่งออกรายงานสาเหตุการตายระดับจังหวัด พ.ศ. ${codYear} (CSV) เรียบร้อย`);
    });
    panel.querySelector('#pr-print-report')?.addEventListener('click', () => window.print());
    panel.querySelector('#pr-goto-admin')?.addEventListener('click', () => {
      document.querySelector('#nav-admin')?.click();
    });

    bindSortableTable(panel.querySelector('#pop-le-table'), panel.querySelector('#pop-le-sort-status'));
    bindSortableTable(panel.querySelector('#pr-cod-table'), panel.querySelector('#pr-cod-sort-status'));
  }

  /* ==================== MAIN SHELL RENDER ==================== */

  async function render() {
    if (!container) return;
    destroyCharts();

    if (!popDetail) {
      container.innerHTML = `<div class="panel" style="padding:2rem;text-align:center;">กำลังโหลดข้อมูลประชากร 6 ปี (11 อำเภอ · 117 ตำบล · 172 หน่วยบริการ)...</div>`;
      await ensureDetailLoaded();
    }

    const years = getAvailableYears();
    if (!selectedYear || !years.includes(Number(selectedYear))) {
      selectedYear = years[0] || 2569;
    }

    const scoped = getScopedData(selectedYear);
    const subOpts = getSubdistrictOptions(selectedDistrict);
    const facOpts = selectedDistrict ? getFacilityOptions(selectedDistrict, selectedSubdistrict) : [];
    const hasSubData = Boolean(popDetail?.subdistricts?.[String(selectedYear)]);

    container.innerHTML = `
      <div class="pop-header-bar">
        <div>
          <h2 class="pop-page-title">ระบบข้อมูลประชากรจังหวัดเพชรบูรณ์ (5 ปีย้อนหลัง &amp; ปีอนาคต)</h2>
          <p class="pop-page-sub">
            แหล่งอ้างอิงหลัก:
            <a href="${DEFAULT_CONFIG.DOPA_STAT_BY_YEAR_URL}" target="_blank" rel="noopener noreferrer">สำนักทะเบียนราษฎร์ กรมการปกครอง (statByYear.php) ↗</a>
            · สสช. · MoPH Open Data (<code>s_pop_sex_age</code>) · รองรับ ${years.length} ปี (พ.ศ. ${years[years.length - 1]}–${years[0]})
          </p>
        </div>
        <div class="pop-header-actions">
          <div class="pop-basis-switch" role="group" aria-label="เลือกฐานข้อมูลประชากร">
            <button type="button" class="pop-seg-btn" data-basis="dopa" aria-pressed="${basis === 'dopa'}">ทะเบียนราษฎร์ (DOPA)</button>
            <button type="button" class="pop-seg-btn" data-basis="hdc" aria-pressed="${basis === 'hdc'}">เขตรับผิดชอบ (HDC)</button>
          </div>
          <button type="button" class="btn btn-sm btn-primary" id="pop-btn-add-year">+ เพิ่มข้อมูลปีใหม่ / นำเข้า DOPA</button>
        </div>
      </div>

      <div role="tablist" aria-label="หมวดข้อมูลประชากรจังหวัดเพชรบูรณ์" class="pop-tablist">
        <button type="button" role="tab" class="pop-tab-btn" id="poptab-overview" aria-controls="poppanel-overview" aria-selected="${subTab === 'overview'}" data-subtab="overview">หน้าแรก · ภาพรวมประชากร (${years.length} ปี)</button>
        <button type="button" role="tab" class="pop-tab-btn" id="poptab-targets" aria-controls="poppanel-targets" aria-selected="${subTab === 'targets'}" data-subtab="targets">ประชากรเป้าหมาย (9 กลุ่ม)</button>
        <button type="button" role="tab" class="pop-tab-btn" id="poptab-le" aria-controls="poppanel-le" aria-selected="${subTab === 'le'}" data-subtab="le">ข้อมูลคำนวณ LE (22 กลุ่มอายุ)</button>
      </div>

      <search class="pop-filter-bar" aria-label="กรองข้อมูลประชากรตามปีและพื้นที่">
        <div class="pop-filter-grid">
          <div class="field">
            <label for="pop-filter-year">ปี พ.ศ.</label>
            <select id="pop-filter-year" class="field-select">
              ${years.map((y) => `<option value="${y}" ${Number(selectedYear) === y ? 'selected' : ''}>พ.ศ. ${y}${y >= 2570 ? ' (ปีอนาคต/นำเข้า)' : ''}</option>`).join('')}
            </select>
          </div>
          <div class="field">
            <label for="pop-filter-district">อำเภอ</label>
            <select id="pop-filter-district" class="field-select">
              <option value="">ทั้งหมด (11 อำเภอ)</option>
              ${DISTRICTS_PHETCHABUN.map((d) => `<option value="${d.code}" ${selectedDistrict === d.code ? 'selected' : ''}>${esc(d.th)}</option>`).join('')}
            </select>
          </div>
          <div class="field">
            <label for="pop-filter-subdistrict">ตำบล ${!hasSubData ? '(ไม่มีข้อมูลปีนี้)' : ''}</label>
            <select id="pop-filter-subdistrict" class="field-select" ${!selectedDistrict || !hasSubData ? 'disabled' : ''}>
              <option value="">ทั้งหมด (${selectedDistrict ? subOpts.length : 117} ตำบล)</option>
              ${selectedDistrict ? subOpts.map((s) => `<option value="${esc(s.geo_code)}" ${selectedSubdistrict === String(s.geo_code) ? 'selected' : ''}>ต.${esc(s.subdistrict_th)}</option>`).join('') : ''}
            </select>
          </div>
          <div class="field">
            <label for="pop-filter-facility">หน่วยบริการ (HCODE)</label>
            <select id="pop-filter-facility" class="field-select" ${!selectedDistrict || !facOpts.length ? 'disabled' : ''}>
              <option value="">ทั้งหมด (${facOpts.length || 0} แห่ง)</option>
              ${facOpts.map((f) => {
                const hc5 = String(f.hcode).padStart(5, '0');
                return `<option value="${hc5}" ${selectedFacility === hc5 ? 'selected' : ''}>${hc5} · ${esc(f.name_th)}</option>`;
              }).join('')}
            </select>
          </div>
          <div class="field pop-filter-reset-cell">
            <button type="button" class="btn btn-sm" id="pop-reset-filters">ล้างตัวกรอง</button>
          </div>
        </div>
        <div class="pop-scope-strip">
          <span><strong>ขอบเขต:</strong> ${esc(scoped.title)}</span>
          <span class="pop-scope-sep">·</span>
          <span>${esc(scoped.asOfLabel)}</span>
          ${scoped.effectiveBasis === 'hdc' && basis === 'dopa' ? '<span class="pop-inline-badge">ระดับตำบล/หน่วยบริการแสดงฐานเขตรับผิดชอบ s_pop_sex_age</span>' : ''}
        </div>
      </search>

      <div id="poppanel-overview" role="tabpanel" aria-labelledby="poptab-overview" ${subTab !== 'overview' ? 'hidden' : ''}></div>
      <div id="poppanel-targets" role="tabpanel" aria-labelledby="poptab-targets" ${subTab !== 'targets' ? 'hidden' : ''}></div>
      <div id="poppanel-le" role="tabpanel" aria-labelledby="poptab-le" ${subTab !== 'le' ? 'hidden' : ''}></div>
    `;

    // Wire header & tab controls
    container.querySelectorAll('[data-basis]').forEach((b) => {
      b.addEventListener('click', () => { basis = b.dataset.basis; render(); });
    });
    container.querySelector('#pop-btn-add-year')?.addEventListener('click', openAddYearModal);

    const tabList = container.querySelector('.pop-tablist');
    const tabs = [...tabList.querySelectorAll('[role="tab"]')];
    tabs.forEach((btn) => {
      btn.addEventListener('click', () => {
        subTab = btn.dataset.subtab;
        render();
        container.querySelector(`#poptab-${subTab}`)?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      });
    });
    tabList.addEventListener('keydown', (e) => {
      if (!['ArrowRight', 'ArrowLeft', 'Home', 'End'].includes(e.key)) return;
      const idx = tabs.indexOf(document.activeElement);
      if (idx === -1) return;
      e.preventDefault();
      let nextIdx = idx;
      if (e.key === 'ArrowRight') nextIdx = (idx + 1) % tabs.length;
      else if (e.key === 'ArrowLeft') nextIdx = (idx - 1 + tabs.length) % tabs.length;
      else if (e.key === 'Home') nextIdx = 0;
      else if (e.key === 'End') nextIdx = tabs.length - 1;
      subTab = tabs[nextIdx].dataset.subtab;
      render();
      container.querySelector(`#poptab-${subTab}`)?.focus();
    });

    // Wire cascading filters
    container.querySelector('#pop-filter-year')?.addEventListener('change', (e) => {
      selectedYear = Number(e.target.value);
      selectedFacility = '';
      render();
    });
    container.querySelector('#pop-filter-district')?.addEventListener('change', (e) => {
      selectedDistrict = e.target.value;
      selectedSubdistrict = '';
      selectedFacility = '';
      render();
    });
    container.querySelector('#pop-filter-subdistrict')?.addEventListener('change', (e) => {
      selectedSubdistrict = e.target.value;
      selectedFacility = '';
      render();
    });
    container.querySelector('#pop-filter-facility')?.addEventListener('change', (e) => {
      selectedFacility = e.target.value;
      render();
    });
    container.querySelector('#pop-reset-filters')?.addEventListener('click', () => {
      selectedYear = years[0] || 2569;
      selectedDistrict = '';
      selectedSubdistrict = '';
      selectedFacility = '';
      tableSearch = '';
      render();
    });

    if (subTab === 'overview') renderOverviewSubTab(container.querySelector('#poppanel-overview'), scoped, years);
    else if (subTab === 'targets') renderTargetsSubTab(container.querySelector('#poppanel-targets'), scoped, years);
    else if (subTab === 'le') renderLeSubTab(container.querySelector('#poppanel-le'), scoped);
  }

  return {
    render,
    setSubTab(nextTab) {
      if (['overview', 'targets', 'le'].includes(nextTab)) {
        subTab = nextTab;
        render();
      }
    },
    destroy: destroyCharts,
  };
}
