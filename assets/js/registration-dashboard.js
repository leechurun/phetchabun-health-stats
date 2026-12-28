/**
 * Phetchabun Health Checkup Registration Dashboard (ผู้ลงทะเบียน · Registration)
 * Dynamic Auto-Sync Controller linked to https://doctor-assist.moph.go.th/dashboard/health-check
 * - Supports Standalone HTML (registration-dashboard.html) AND Integrated PHIC Portal Tab (index.html)
 * - Auto-Refresh Scheduler with live countdown + Page Visibility pause/resume
 * - 3-Tier Dynamic Data Pipeline:
 *   1) Google Apps Script CORS Proxy (?action=getRegistrationLive)
 *   2) Direct Browser Fetch (GET/POST + optional Bearer Token in sessionStorage)
 *   3) Live Embedded Source View + Adaptive .HAR / .JSON / .CSV Smart Parser
 * - Merges with Phetchabun real master data (11 districts 6701–6711, DOPA 2569 pop, 189 HCODE facilities)
 */
import {
  DEFAULT_CONFIG,
  DISTRICTS_PHETCHABUN,
  REGISTRATION_AGE_GROUPS,
  formatHcode5,
  deriveHcode9,
} from './config.js';
import {
  fetchRegistrationViaProxy,
  saveRegistrationSnapshotToSheet,
  isLiveMode,
  getSession,
  canEditDataRole,
} from './api.js';
import { fmtInt, fmtDec, num } from './calculations.js';
import { formatThaiDateTime, getThaiDateStr, getThaiIsoTimestamp } from './time.js';

const SOURCE_URL = DEFAULT_CONFIG.DOCTOR_ASSIST_DASHBOARD_URL;
const SESSION_TOKEN_KEY = 'pbh_reg_hc2570_bearer_token';
const THAI_COLLATOR = new Intl.Collator('th', { numeric: true, sensitivity: 'base' });

// Fallback DOPA 2569 district population if initial-data.json is unavailable (e.g. file:// mode)
const FALLBACK_DOPA_DISTRICTS = {
  '6701': 208106,
  '6702': 77112,
  '6703': 162140,
  '6704': 64379,
  '6705': 127080,
  '6706': 70665,
  '6707': 108475,
  '6708': 69469,
  '6709': 16176,
  '6710': 35743,
  '6711': 10629,
};

const DEFAULT_REG_CFG = {
  endpointUrl: SOURCE_URL,
  method: 'GET',
  requestBody: '',
  fetchMode: 'auto', // 'auto' | 'proxy' | 'direct'
  autoIntervalSec: 300, // 60 | 300 | 900 | 1800 | 0
  targetPctOfPop: 10, // Default provincial target = 10% of DOPA population
  customTargetTotal: 0,
};

function esc(v) {
  return String(v ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

function readRegConfig() {
  try {
    const raw = localStorage.getItem(DEFAULT_CONFIG.STORAGE_KEYS.REGISTRATION_CFG);
    if (raw) {
      return { ...DEFAULT_REG_CFG, ...JSON.parse(raw) };
    }
  } catch {}
  return { ...DEFAULT_REG_CFG };
}

function writeRegConfig(cfg) {
  try {
    localStorage.setItem(DEFAULT_CONFIG.STORAGE_KEYS.REGISTRATION_CFG, JSON.stringify(cfg));
  } catch {}
}

function readCachedDataset() {
  try {
    const raw = localStorage.getItem(DEFAULT_CONFIG.STORAGE_KEYS.REGISTRATION_DATA);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function writeCachedDataset(dataset) {
  try {
    localStorage.setItem(DEFAULT_CONFIG.STORAGE_KEYS.REGISTRATION_DATA, JSON.stringify(dataset));
  } catch {}
}

function getBearerToken() {
  try {
    return (sessionStorage.getItem(SESSION_TOKEN_KEY) || '').trim();
  } catch {
    return '';
  }
}

function setBearerToken(token) {
  try {
    const cleaned = String(token || '').trim();
    if (cleaned) sessionStorage.setItem(SESSION_TOKEN_KEY, cleaned);
    else sessionStorage.removeItem(SESSION_TOKEN_KEY);
  } catch {}
}

function normalizeDistrictCode(val, fallbackName = '') {
  const s = String(val ?? '').trim();
  if (/^67(0[1-9]|1[01])$/.test(s)) return s;
  if (/^(0[1-9]|1[01])$/.test(s)) return `67${s}`;
  if (/^[1-9]$/.test(s)) return `670${s}`;
  const hay = `${s} ${fallbackName}`.toLowerCase();
  for (const d of DISTRICTS_PHETCHABUN) {
    const shortTh = d.th.replace(/^อำเภอ/, '').toLowerCase();
    const shortEn = d.en.replace(/\s+district$/i, '').toLowerCase();
    if (hay.includes(d.code) || hay.includes(shortTh) || hay.includes(shortEn)) {
      return d.code;
    }
  }
  return '';
}

function isPhetchabunRecord(rec) {
  if (!rec || typeof rec !== 'object') return false;
  const provKeys = [
    rec.province_code,
    rec.prov_code,
    rec.chwpart,
    rec.changwatcode,
    rec.changwat_code,
    rec.province_id,
    rec.provcode,
  ];
  for (const pk of provKeys) {
    if (pk !== undefined && pk !== null && String(pk).trim() !== '') {
      const s = String(pk).trim();
      if (s === '67' || s === '067') return true;
      if (/^\d{2,3}$/.test(s) && s !== '67' && s !== '067') return false;
    }
  }
  const provNames = [rec.province_name, rec.province_th, rec.province, rec.changwat, rec.changwat_name];
  for (const pn of provNames) {
    if (pn && String(pn).trim()) {
      const low = String(pn).toLowerCase();
      if (low.includes('เพชรบูรณ์') || low.includes('phetchabun')) return true;
      if (low.length > 2 && !low.includes('เขต') && !low.includes('all')) return false;
    }
  }
  const distCode = normalizeDistrictCode(
    rec.district_code ?? rec.amphur_code ?? rec.amppart ?? rec.amp_code,
    rec.district_name ?? rec.district_th ?? rec.amphur_name ?? rec.district ?? ''
  );
  if (distCode) return true;
  return true; // If record has no province column at all, keep it as already scoped
}

function pickNumber(obj, keys) {
  for (const k of keys) {
    if (obj && obj[k] !== undefined && obj[k] !== null && obj[k] !== '') {
      const cleaned = String(obj[k]).replace(/,/g, '').trim();
      const v = Number(cleaned);
      if (Number.isFinite(v)) return v;
    }
  }
  return null;
}

function pickString(obj, keys) {
  for (const k of keys) {
    if (obj && obj[k] !== undefined && obj[k] !== null && String(obj[k]).trim() !== '') {
      return String(obj[k]).trim();
    }
  }
  return '';
}

function parseCsvText(csvText) {
  const lines = String(csvText || '')
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .filter((l) => l.trim().length > 0);
  if (lines.length < 2) return [];

  const splitRow = (line) => {
    const out = [];
    let cur = '';
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') {
        if (inQuotes && line[i + 1] === '"') {
          cur += '"';
          i++;
        } else {
          inQuotes = !inQuotes;
        }
      } else if (ch === ',' && !inQuotes) {
        out.push(cur.trim());
        cur = '';
      } else {
        cur += ch;
      }
    }
    out.push(cur.trim());
    return out;
  };

  const headers = splitRow(lines[0]).map((h) => h.trim());
  const rows = [];
  for (let i = 1; i < lines.length; i++) {
    const cells = splitRow(lines[i]);
    if (cells.every((c) => !c)) continue;
    const obj = {};
    headers.forEach((h, idx) => {
      obj[h] = cells[idx] ?? '';
    });
    rows.push(obj);
  }
  return rows;
}

/**
 * Recursively scan an arbitrary JSON payload (from MOPH API, Next.js __NEXT_DATA__, or HAR)
 * and extract normalized Registration data for Phetchabun (province 67).
 */
export function normalizeRegistrationPayload(rawPayload, { sourceUrl = SOURCE_URL, facilitiesMaster = [] } = {}) {
  const result = {
    sourceUrl,
    syncedAt: getThaiIsoTimestamp(),
    hasRealData: false,
    summary: {
      totalRegistered: 0,
      confirmedCount: 0,
      checkedInCount: 0,
      maleCount: 0,
      femaleCount: 0,
      targetTotal: 0,
      todayDelta: 0,
    },
    byDistrict: {}, // { '6701': { registered, confirmed, target } }
    byFacility: {}, // { hcode5: { hcode, name, districtCode, registered, confirmed, target, updatedAt } }
    byAgeGroup: {}, // { '0-5': count, ... }
    dailyTrend: [], // [{ date, count, cumulative }]
    discoveredEndpoints: [],
    rawRecordCount: 0,
    notes: '',
  };

  if (!rawPayload) return result;

  // Handle HAR archive directly
  if (rawPayload && rawPayload.log && Array.isArray(rawPayload.log.entries)) {
    const candidates = [];
    for (const entry of rawPayload.log.entries) {
      const reqUrl = entry?.request?.url || '';
      const mime = entry?.response?.content?.mimeType || '';
      const text = entry?.response?.content?.text || '';
      if (!text) continue;
      if (
        /doctor-assist\.moph\.go\.th|moph\.go\.th/i.test(reqUrl) &&
        (/json/i.test(mime) || text.trim().startsWith('{') || text.trim().startsWith('['))
      ) {
        try {
          const parsed = JSON.parse(text);
          result.discoveredEndpoints.push(reqUrl);
          candidates.push({ url: reqUrl, data: parsed });
        } catch {}
      }
    }
    if (candidates.length) {
      // Merge all discovered JSON payloads from HAR
      for (const c of candidates) {
        const sub = normalizeRegistrationPayload(c.data, { sourceUrl: c.url, facilitiesMaster });
        if (sub.hasRealData) {
          result.hasRealData = true;
          result.sourceUrl = c.url;
          result.rawRecordCount += sub.rawRecordCount;
          if (sub.summary.totalRegistered > result.summary.totalRegistered) {
            result.summary = { ...result.summary, ...sub.summary };
          }
          Object.assign(result.byDistrict, sub.byDistrict);
          Object.assign(result.byFacility, sub.byFacility);
          Object.assign(result.byAgeGroup, sub.byAgeGroup);
          if (sub.dailyTrend.length > result.dailyTrend.length) {
            result.dailyTrend = sub.dailyTrend;
          }
        }
      }
      result.notes = `นำเข้าจากไฟล์ HAR สำเร็จ (พบ API ${candidates.length} รายการ)`;
      return result;
    }
  }

  // Build quick facility name -> hcode/district lookup from master
  const facilityByHcode = new Map();
  const facilityByName = new Map();
  facilitiesMaster.forEach((f) => {
    const hc = formatHcode5(f.hcode);
    if (hc) facilityByHcode.set(hc, f);
    if (f.name_th) facilityByName.set(String(f.name_th).trim().toLowerCase(), f);
  });

  const regKeys = [
    'total_register', 'total_registered', 'registered', 'register_count', 'reg_count',
    'registration_count', 'registrations', 'total_person', 'total_people', 'total_count',
    'person_count', 'patient_count', 'count', 'total', 'value', 'qty', 'ผู้ลงทะเบียน', 'จำนวนผู้ลงทะเบียน', 'จำนวน',
  ];
  const confKeys = [
    'confirmed', 'confirm_count', 'confirmed_count', 'appointed', 'appointment_count',
    'booking_count', 'booked', 'checked_in', 'screened', 'visited', 'completed', 'ยืนยันนัดหมาย', 'เข้ารับบริการ',
  ];
  const targetKeys = ['target', 'target_count', 'quota', 'goal', 'เป้าหมาย', 'โควตา'];
  const maleKeys = ['male', 'male_count', 'men', 'ชาย'];
  const femaleKeys = ['female', 'female_count', 'women', 'หญิง'];
  const deltaKeys = ['today', 'today_count', 'daily_new', 'new_today', 'delta', 'เพิ่มวันนี้'];

  const mapAgeBucket = (rawAge) => {
    const s = String(rawAge || '').toLowerCase().replace(/\s+/g, '');
    if (/0[-–]5|ปฐมวัย|เด็กเล็ก|ต่ำกว่า6/.test(s)) return '0-5';
    if (/6[-–]12|วัยเรียน|0[-–]12/.test(s)) return '6-12';
    if (/13[-–]19|วัยรุ่น/.test(s)) return '13-19';
    if (/20[-–]34|20[-–]29|ทำงานตอนต้น/.test(s)) return '20-34';
    if (/35[-–]44|30[-–]44|ทำงานตอนกลาง/.test(s)) return '35-44';
    if (/45[-–]59|45[-–]60|ทำงานตอนปลาย/.test(s)) return '45-59';
    if (/60|สูงอายุ|elderly|senior/.test(s)) return '60+';
    return '';
  };

  const inspectArray = (arr) => {
    if (!Array.isArray(arr) || !arr.length) return;
    const sample = arr.find((x) => x && typeof x === 'object');
    if (!sample) return;

    const keysLower = Object.keys(sample).map((k) => k.toLowerCase());
    const hasDateCol = keysLower.some((k) => /date|day|reg_date|created_at|วันที่/.test(k));
    const hasAgeCol = keysLower.some((k) => /age_group|agegroup|age_range|ช่วงวัย|กลุ่มอายุ|กลุ่มวัย/.test(k));
    const hasHospCol = keysLower.some((k) => /hcode|hospcode|hospital|facility|hos_code|หน่วยบริการ|รพ/.test(k));
    const hasDistCol = keysLower.some((k) => /district|amphur|amppart|amp_code|อำเภอ/.test(k));

    // 1) Daily trend array
    if (hasDateCol && !hasHospCol && !hasDistCol && !hasAgeCol) {
      const daily = [];
      arr.forEach((item) => {
        if (!isPhetchabunRecord(item)) return;
        const dt = pickString(item, ['date', 'reg_date', 'day', 'label', 'created_date', 'วันที่']);
        const cnt = pickNumber(item, regKeys);
        const cum = pickNumber(item, ['cumulative', 'accumulated', 'running_total', 'สะสม']);
        if (dt && cnt !== null) {
          daily.push({ date: dt.slice(0, 10), count: cnt, cumulative: cum });
        }
      });
      if (daily.length) {
        daily.sort((a, b) => a.date.localeCompare(b.date));
        let running = 0;
        daily.forEach((d) => {
          running += d.count;
          if (d.cumulative === null) d.cumulative = running;
        });
        if (daily.length >= result.dailyTrend.length) {
          result.dailyTrend = daily;
          result.hasRealData = true;
          result.rawRecordCount += daily.length;
        }
      }
      return;
    }

    // 2) Age group breakdown array
    if (hasAgeCol && !hasHospCol && !hasDistCol) {
      let matched = 0;
      arr.forEach((item) => {
        if (!isPhetchabunRecord(item)) return;
        const label = pickString(item, ['age_group', 'ageGroup', 'age_range', 'group_name', 'label', 'name', 'ช่วงวัย', 'กลุ่มอายุ', 'กลุ่มวัย']);
        const bucket = mapAgeBucket(label);
        const cnt = pickNumber(item, regKeys);
        if (bucket && cnt !== null) {
          result.byAgeGroup[bucket] = (result.byAgeGroup[bucket] || 0) + cnt;
          matched++;
        }
      });
      if (matched) {
        result.hasRealData = true;
        result.rawRecordCount += matched;
      }
      return;
    }

    // 3) Facility-level records
    if (hasHospCol) {
      let matched = 0;
      arr.forEach((item) => {
        if (!isPhetchabunRecord(item)) return;
        const rawCode = pickString(item, ['hcode', 'hospcode', 'hospital_code', 'hos_code', 'facility_code', 'hcode5', 'รหัสหน่วยบริการ']);
        const rawName = pickString(item, ['hospital_name', 'hospname', 'hname', 'facility_name', 'name_th', 'name', 'หน่วยบริการ', 'โรงพยาบาล']);
        const hc5 = formatHcode5(rawCode);
        const master = (hc5 && facilityByHcode.get(hc5)) || (rawName && facilityByName.get(rawName.toLowerCase()));
        // If province wasn't specified on nationwide facility list, ensure HCODE or district belongs to Phetchabun
        const dCode = normalizeDistrictCode(
          pickString(item, ['district_code', 'amphur_code', 'amppart', 'amp_code', 'รหัสอำเภอ']) || master?.district_code || '',
          pickString(item, ['district_name', 'district_th', 'amphur_name', 'district', 'อำเภอ']) || master?.district_th || ''
        );
        if (!master && !dCode && !/เพชรบูรณ์/i.test(`${rawName} ${JSON.stringify(item)}`)) return;

        const cnt = pickNumber(item, regKeys);
        if (cnt === null) return;
        const conf = pickNumber(item, confKeys) ?? 0;
        const target = pickNumber(item, targetKeys) ?? 0;
        const key = hc5 || master?.hcode || `custom-${rawName}`;
        const prev = result.byFacility[key] || {
          hcode: hc5 || master?.hcode || '',
          name: rawName || master?.name_th || key,
          districtCode: dCode || master?.district_code || '',
          registered: 0,
          confirmed: 0,
          target: 0,
          updatedAt: pickString(item, ['updated_at', 'last_updated', 'as_of', 'อัปเดตล่าสุด']) || '',
        };
        prev.registered += cnt;
        prev.confirmed += conf;
        prev.target += target;
        result.byFacility[key] = prev;
        matched++;
      });
      if (matched) {
        result.hasRealData = true;
        result.rawRecordCount += matched;
      }
      return;
    }

    // 4) District-level records
    if (hasDistCol) {
      let matched = 0;
      arr.forEach((item) => {
        if (!isPhetchabunRecord(item)) return;
        const dCode = normalizeDistrictCode(
          pickString(item, ['district_code', 'amphur_code', 'amppart', 'amp_code', 'code', 'รหัสอำเภอ']),
          pickString(item, ['district_name', 'district_th', 'amphur_name', 'district', 'name', 'อำเภอ'])
        );
        if (!dCode) return;
        const cnt = pickNumber(item, regKeys);
        if (cnt === null) return;
        const conf = pickNumber(item, confKeys) ?? 0;
        const target = pickNumber(item, targetKeys) ?? 0;
        const prev = result.byDistrict[dCode] || { registered: 0, confirmed: 0, target: 0 };
        prev.registered += cnt;
        prev.confirmed += conf;
        prev.target += target;
        result.byDistrict[dCode] = prev;
        matched++;
      });
      if (matched) {
        result.hasRealData = true;
        result.rawRecordCount += matched;
      }
      return;
    }

    // 5) Province-level array (pick province 67 Phetchabun)
    const pbRow = arr.find((item) => {
      if (!item || typeof item !== 'object') return false;
      const code = pickString(item, ['province_code', 'prov_code', 'chwpart', 'changwatcode', 'changwat_code', 'code']);
      const name = pickString(item, ['province_name', 'province_th', 'province', 'changwat', 'name', 'จังหวัด']);
      return code === '67' || code === '067' || /เพชรบูรณ์|phetchabun/i.test(name);
    });
    if (pbRow) {
      const cnt = pickNumber(pbRow, regKeys);
      if (cnt !== null) {
        result.summary.totalRegistered = Math.max(result.summary.totalRegistered, cnt);
        result.summary.confirmedCount = pickNumber(pbRow, confKeys) ?? result.summary.confirmedCount;
        result.summary.targetTotal = pickNumber(pbRow, targetKeys) ?? result.summary.targetTotal;
        result.summary.maleCount = pickNumber(pbRow, maleKeys) ?? result.summary.maleCount;
        result.summary.femaleCount = pickNumber(pbRow, femaleKeys) ?? result.summary.femaleCount;
        result.summary.todayDelta = pickNumber(pbRow, deltaKeys) ?? result.summary.todayDelta;
        result.hasRealData = true;
        result.rawRecordCount += 1;
      }
    }
  };

  // Recursive walker (depth-capped to stay fast and safe)
  const walk = (node, depth = 0) => {
    if (!node || depth > 7) return;
    if (Array.isArray(node)) {
      inspectArray(node);
      for (const el of node) {
        if (el && typeof el === 'object' && (el.data || el.props || el.pageProps)) {
          walk(el, depth + 1);
        }
      }
      return;
    }
    if (typeof node === 'object') {
      // Check if this object itself is a pre-normalized snapshot
      if (node.summary && typeof node.summary === 'object' && typeof node.summary.totalRegistered === 'number' && node.byDistrict) {
        result.summary = { ...result.summary, ...node.summary };
        result.byDistrict = { ...result.byDistrict, ...node.byDistrict };
        result.byFacility = { ...result.byFacility, ...(node.byFacility || {}) };
        result.byAgeGroup = { ...result.byAgeGroup, ...(node.byAgeGroup || {}) };
        if (Array.isArray(node.dailyTrend)) result.dailyTrend = node.dailyTrend;
        if (node.summary.totalRegistered > 0 || Object.keys(node.byDistrict).length > 0) {
          result.hasRealData = true;
        }
        return;
      }

      // Check top-level summary metrics if scoped to Phetchabun
      const cnt = pickNumber(node, ['total_register', 'total_registered', 'registration_count', 'reg_count', 'registered']);
      if (cnt !== null && isPhetchabunRecord(node)) {
        result.summary.totalRegistered = Math.max(result.summary.totalRegistered, cnt);
        result.summary.confirmedCount = pickNumber(node, confKeys) ?? result.summary.confirmedCount;
        result.summary.targetTotal = pickNumber(node, targetKeys) ?? result.summary.targetTotal;
        result.summary.maleCount = pickNumber(node, maleKeys) ?? result.summary.maleCount;
        result.summary.femaleCount = pickNumber(node, femaleKeys) ?? result.summary.femaleCount;
        result.summary.todayDelta = pickNumber(node, deltaKeys) ?? result.summary.todayDelta;
        result.hasRealData = true;
      }

      for (const key of Object.keys(node)) {
        const val = node[key];
        if (val && typeof val === 'object') {
          walk(val, depth + 1);
        }
      }
    }
  };

  walk(rawPayload, 0);

  // Derive district totals from facility totals if district map is empty
  if (Object.keys(result.byDistrict).length === 0 && Object.keys(result.byFacility).length > 0) {
    Object.values(result.byFacility).forEach((f) => {
      if (!f.districtCode) return;
      const d = result.byDistrict[f.districtCode] || { registered: 0, confirmed: 0, target: 0 };
      d.registered += Number(f.registered || 0);
      d.confirmed += Number(f.confirmed || 0);
      d.target += Number(f.target || 0);
      result.byDistrict[f.districtCode] = d;
    });
  }

  // Derive province summary total from districts or facilities if not directly given
  const sumDistricts = Object.values(result.byDistrict).reduce((s, d) => s + Number(d.registered || 0), 0);
  const sumFacilities = Object.values(result.byFacility).reduce((s, f) => s + Number(f.registered || 0), 0);
  const sumConfDist = Object.values(result.byDistrict).reduce((s, d) => s + Number(d.confirmed || 0), 0);
  const sumConfFac = Object.values(result.byFacility).reduce((s, f) => s + Number(f.confirmed || 0), 0);
  if (result.summary.totalRegistered === 0) {
    result.summary.totalRegistered = Math.max(sumDistricts, sumFacilities);
  }
  if (result.summary.confirmedCount === 0) {
    result.summary.confirmedCount = Math.max(sumConfDist, sumConfFac);
  }

  return result;
}

/**
 * Generates an explicitly marked Preview dataset strictly when the user clicks "ดูตัวอย่างโครงสร้าง (Preview)"
 * so they can inspect all charts, cross-filters, and sorting before wiring the MOPH API URL.
 */
function buildPreviewDataset(dopaMap, facilitiesMaster) {
  const weights = {
    '6701': 0.068,
    '6702': 0.054,
    '6703': 0.072,
    '6704': 0.049,
    '6705': 0.061,
    '6706': 0.052,
    '6707': 0.058,
    '6708': 0.064,
    '6709': 0.045,
    '6710': 0.051,
    '6711': 0.063,
  };
  const byDistrict = {};
  const byFacility = {};
  let totalReg = 0;
  let totalConf = 0;

  DISTRICTS_PHETCHABUN.forEach((d) => {
    const pop = dopaMap.get(d.code) || FALLBACK_DOPA_DISTRICTS[d.code] || 50000;
    const reg = Math.round(pop * (weights[d.code] || 0.055));
    const conf = Math.round(reg * 0.78);
    const target = Math.round(pop * 0.1);
    byDistrict[d.code] = { registered: reg, confirmed: conf, target };
    totalReg += reg;
    totalConf += conf;

    // Distribute across real Phetchabun facilities in this district
    const distFacs = facilitiesMaster.filter(
      (f) => String(f.district_code) === d.code && !/สำนักงานสาธารณสุข/.test(String(f.facility_type || ''))
    );
    if (distFacs.length) {
      const facWeights = distFacs.map((f) => {
        const lvl = String(f.service_level || f.facility_type || '');
        if (/รพศ|รพท|M1|S/.test(lvl)) return 14;
        if (/รพช|M2|F1|F2|F3|โรงพยาบาลชุมชน/.test(lvl)) return 8;
        return 1.2;
      });
      const sumW = facWeights.reduce((a, b) => a + b, 0);
      let rem = reg;
      distFacs.forEach((f, idx) => {
        const share = idx === distFacs.length - 1 ? rem : Math.max(0, Math.round((reg * facWeights[idx]) / sumW));
        rem = Math.max(0, rem - share);
        const hc = formatHcode5(f.hcode);
        byFacility[hc || f.id] = {
          hcode: hc,
          name: f.name_th,
          districtCode: d.code,
          registered: share,
          confirmed: Math.round(share * 0.78),
          target: Math.max(50, Math.round((target * facWeights[idx]) / sumW)),
          updatedAt: getThaiIsoTimestamp(),
        };
      });
    }
  });

  const ageRatios = {
    '0-5': 0.04,
    '6-12': 0.06,
    '13-19': 0.07,
    '20-34': 0.15,
    '35-44': 0.17,
    '45-59': 0.25,
    '60+': 0.26,
  };
  const byAgeGroup = {};
  Object.entries(ageRatios).forEach(([k, r]) => {
    byAgeGroup[k] = Math.round(totalReg * r);
  });

  // 14-day trend (Dec 15 – Dec 28, 2026)
  const dailyTrend = [];
  let cum = Math.round(totalReg * 0.42);
  const remain = totalReg - cum;
  for (let day = 15; day <= 28; day++) {
    const dt = `2026-12-${String(day).padStart(2, '0')}`;
    const wave = 0.75 + 0.5 * Math.sin((day - 14) * 0.65) + (day >= 25 ? 0.35 : 0);
    const daily = day === 28 ? Math.max(0, totalReg - cum) : Math.round((remain / 14) * wave);
    cum = Math.min(totalReg, cum + daily);
    dailyTrend.push({ date: dt, count: daily, cumulative: cum });
  }

  return {
    sourceUrl: SOURCE_URL,
    syncedAt: getThaiIsoTimestamp(),
    hasRealData: false,
    isPreview: true,
    summary: {
      totalRegistered: totalReg,
      confirmedCount: totalConf,
      checkedInCount: Math.round(totalConf * 0.12),
      maleCount: Math.round(totalReg * 0.44),
      femaleCount: totalReg - Math.round(totalReg * 0.44),
      targetTotal: Math.round(949974 * 0.1),
      todayDelta: dailyTrend[dailyTrend.length - 1]?.count || 0,
    },
    byDistrict,
    byFacility,
    byAgeGroup,
    dailyTrend,
    discoveredEndpoints: [],
    rawRecordCount: Object.keys(byFacility).length,
    notes: 'โหมดจำลองโครงสร้าง (Preview Mode) — ตัวเลขสมมติเพื่อทดสอบกราฟและการกรอง ไม่ใช่ข้อมูลจริงจากระบบ สธ.',
  };
}

function classifyFacilityLevel(f) {
  const ft = String(f.facility_type || '');
  const lvl = String(f.service_level || '');
  if (/รพศ|รพท|โรงพยาบาลทั่วไป|โรงพยาบาลศูนย์|^S$|^M1$/i.test(`${ft} ${lvl}`)) return 'รพท./รพศ.';
  if (/รพช|โรงพยาบาลชุมชน|^M2$|^F[123]$/i.test(`${ft} ${lvl}`)) return 'รพช.';
  if (/รพ\.สต|สอน\.|ปฐมภูมิ|ศูนย์บริการสาธารณสุข|สถานีอนามัย/i.test(`${ft} ${lvl}`)) return 'รพ.สต./ปฐมภูมิ';
  return 'อื่น ๆ';
}

function downloadCsv(filename, headers, rows) {
  const escapeCell = (v) => {
    const s = String(v ?? '');
    if (/[",\r\n]/.test(s)) return `"${s.replaceAll('"', '""')}"`;
    return s;
  };
  const csv = [headers.map(escapeCell).join(','), ...rows.map((r) => r.map(escapeCell).join(','))].join('\r\n');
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

/**
 * Progressive-enhancement sortable table wiring following Modern Web Guidance:
 * - Command invoker listener (`command="--sort"`) + feature-detected click fallback
 * - Reorders existing <tr> elements with moveBefore() (fallback appendChild)
 * - Uses Intl.Collator for Thai strings and numeric data-value for numbers
 * - Updates aria-sort strictly on the active <th> and announces via role="status"
 */
function wireSortableTable(tableEl, statusEl) {
  if (!tableEl || tableEl.dataset.sortWired === '1') return;
  tableEl.dataset.sortWired = '1';

  const tbody = tableEl.tBodies[0];
  if (!tbody) return;

  const reorderRows = (orderedRows) => {
    const apply = () => {
      for (const row of orderedRows) {
        if (typeof tbody.moveBefore === 'function') tbody.moveBefore(row, null);
        else tbody.appendChild(row);
      }
    };
    if (typeof tableEl.startViewTransition === 'function' && orderedRows.length <= 60) {
      try {
        tableEl.startViewTransition(apply);
        return;
      } catch {}
    }
    apply();
  };

  const sortBy = (button) => {
    const th = button.closest('th');
    if (!th) return;
    const direction = th.getAttribute('aria-sort') === 'ascending' ? 'descending' : 'ascending';
    for (const header of tableEl.tHead.rows[0].cells) {
      header.removeAttribute('aria-sort');
    }
    th.setAttribute('aria-sort', direction);

    const colIdx = th.cellIndex;
    const type = th.dataset.type || 'text';
    const factor = direction === 'ascending' ? 1 : -1;

    const rows = [...tbody.rows];
    const keyed = rows.map((row) => {
      const cell = row.cells[colIdx];
      const raw = cell?.dataset?.value ?? cell?.textContent?.trim() ?? '';
      return { row, val: type === 'number' ? Number(raw) || 0 : String(raw) };
    });

    keyed.sort((a, b) =>
      factor * (type === 'number' ? a.val - b.val : THAI_COLLATOR.compare(a.val, b.val))
    );

    reorderRows(keyed.map((k) => k.row));
    if (statusEl) {
      const dirTh = direction === 'ascending' ? 'น้อยไปมาก' : 'มากไปน้อย';
      statusEl.textContent = `เรียงลำดับตาม ${button.textContent.trim()} (${dirTh}) จำนวน ${rows.length} แถว`;
    }
  };

  tableEl.addEventListener('command', (event) => {
    if (event.command === '--sort' && event.source) {
      sortBy(event.source);
    }
  });

  if (!('commandForElement' in HTMLButtonElement.prototype)) {
    for (const button of tableEl.tHead.querySelectorAll('button[command="--sort"]')) {
      button.addEventListener('click', () => sortBy(button));
    }
  }
}

export function createRegistrationDashboard({
  container,
  getState,
  showToast = () => {},
  standalone = false,
} = {}) {
  const local = {
    cfg: readRegConfig(),
    dataset: readCachedDataset(),
    previewMode: false,
    activeTab: 'overview', // 'overview' | 'districts' | 'facilities' | 'source'
    districtFilter: 'ALL',
    levelFilter: 'ALL',
    ageFilter: 'ALL',
    searchQuery: '',
    syncing: false,
    syncState: 'idle', // 'idle' | 'live' | 'cached' | 'needs_endpoint' | 'error'
    syncMessage: '',
    lastAttemptAt: '',
    discoveredEndpoints: [],
    secondsLeft: 0,
    timerId: null,
    mounted: false,
    initialSyncDone: false,
  };

  const charts = {};
  let dialogEl = null;

  function destroyCharts() {
    Object.keys(charts).forEach((k) => {
      try { charts[k].destroy(); } catch {}
      delete charts[k];
    });
  }

  function getMasterData() {
    const db = getState ? getState()?.db : null;
    const facilities = Array.isArray(db?.healthFacilities) ? db.healthFacilities : [];
    const dopaRows = Array.isArray(db?.dopaPopulation) ? db.dopaPopulation : [];
    const dopaMap = new Map();

    // Pick latest year per district from DOPA_Population
    const byDistLatest = new Map();
    dopaRows.forEach((r) => {
      if (String(r.geo_level) === 'district' && /^67\d{2}$/.test(String(r.district_code || ''))) {
        const prev = byDistLatest.get(r.district_code);
        if (!prev || Number(r.year_be || 0) >= Number(prev.year_be || 0)) {
          byDistLatest.set(r.district_code, r);
        }
      }
    });
    DISTRICTS_PHETCHABUN.forEach((d) => {
      const row = byDistLatest.get(d.code);
      dopaMap.set(d.code, Number(row?.total || FALLBACK_DOPA_DISTRICTS[d.code] || 0));
    });

    const totalDopaPop = [...dopaMap.values()].reduce((a, b) => a + b, 0);
    return { facilities, dopaMap, totalDopaPop };
  }

  function getActiveDataset() {
    const { facilities, dopaMap } = getMasterData();
    if (local.previewMode) {
      return buildPreviewDataset(dopaMap, facilities);
    }
    if (local.dataset) return local.dataset;
    return {
      sourceUrl: local.cfg.endpointUrl || SOURCE_URL,
      syncedAt: '',
      hasRealData: false,
      isPreview: false,
      summary: { totalRegistered: 0, confirmedCount: 0, checkedInCount: 0, maleCount: 0, femaleCount: 0, targetTotal: 0, todayDelta: 0 },
      byDistrict: {},
      byFacility: {},
      byAgeGroup: {},
      dailyTrend: [],
      discoveredEndpoints: [],
      rawRecordCount: 0,
      notes: '',
    };
  }

  function buildComputedModel() {
    const { facilities, dopaMap, totalDopaPop } = getMasterData();
    const ds = getActiveDataset();
    const targetPct = Math.max(1, Number(local.cfg.targetPctOfPop || 10));

    // 1. Merge facilities master + live facility registration
    const facMap = new Map();
    facilities.forEach((f) => {
      if (/สำนักงานสาธารณสุขจังหวัด|สำนักงานสาธารณสุขอำเภอ/.test(String(f.facility_type || ''))) return;
      const hc5 = formatHcode5(f.hcode);
      const key = hc5 || f.id;
      const liveRec = ds.byFacility?.[hc5] || ds.byFacility?.[f.id] || null;
      const levelGroup = classifyFacilityLevel(f);
      facMap.set(key, {
        key,
        hcode: hc5,
        hcode9: deriveHcode9(hc5, f.facility_type, f.jurisdiction, f.hcode9),
        name_th: f.name_th || liveRec?.name || hc5,
        facility_type: f.facility_type || levelGroup,
        service_level: f.service_level || levelGroup,
        levelGroup,
        jurisdiction: f.jurisdiction || '',
        district_code: String(f.district_code || liveRec?.districtCode || ''),
        district_th: f.district_th || DISTRICTS_PHETCHABUN.find((d) => d.code === String(f.district_code))?.th || '',
        subdistrict_th: f.subdistrict_th || '',
        registered: Number(liveRec?.registered || 0),
        confirmed: Number(liveRec?.confirmed || 0),
        target: Number(liveRec?.target || 0),
        updatedAt: liveRec?.updatedAt || ds.syncedAt || '',
      });
    });

    // Add any facility returned by live API that wasn't in master list
    Object.entries(ds.byFacility || {}).forEach(([k, liveRec]) => {
      const hc5 = formatHcode5(liveRec.hcode || k);
      if (facMap.has(hc5) || facMap.has(k)) return;
      const dObj = DISTRICTS_PHETCHABUN.find((d) => d.code === liveRec.districtCode);
      facMap.set(hc5 || k, {
        key: hc5 || k,
        hcode: hc5,
        hcode9: deriveHcode9(hc5, '', '', ''),
        name_th: liveRec.name || k,
        facility_type: 'หน่วยบริการจากระบบต้นทาง',
        service_level: 'อื่น ๆ',
        levelGroup: 'อื่น ๆ',
        jurisdiction: 'กระทรวงสาธารณสุข',
        district_code: liveRec.districtCode || '',
        district_th: dObj?.th || 'ไม่ระบุอำเภอ',
        subdistrict_th: '',
        registered: Number(liveRec.registered || 0),
        confirmed: Number(liveRec.confirmed || 0),
        target: Number(liveRec.target || 0),
        updatedAt: liveRec.updatedAt || ds.syncedAt || '',
      });
    });

    const allFacilities = [...facMap.values()];

    // 2. Build 11-district summary rows
    const districtRows = DISTRICTS_PHETCHABUN.map((d) => {
      const pop = dopaMap.get(d.code) || 0;
      const distLive = ds.byDistrict?.[d.code] || null;
      const distFacs = allFacilities.filter((f) => f.district_code === d.code);
      const facRegSum = distFacs.reduce((s, f) => s + f.registered, 0);
      const facConfSum = distFacs.reduce((s, f) => s + f.confirmed, 0);
      const activeFacCount = distFacs.filter((f) => f.registered > 0).length;

      const registered = distLive ? Number(distLive.registered || 0) : facRegSum;
      const confirmed = distLive ? Number(distLive.confirmed || 0) : facConfSum;
      const target = Number(distLive?.target || 0) || Math.round((pop * targetPct) / 100);
      const coverageTargetPct = target > 0 ? (registered * 100) / target : 0;
      const ratePer1k = pop > 0 ? (registered * 1000) / pop : 0;

      return {
        code: d.code,
        th: d.th,
        shortTh: d.th.replace(/^อำเภอ/, ''),
        en: d.en,
        population: pop,
        facilityTotal: distFacs.length,
        activeFacilityCount: activeFacCount,
        registered,
        confirmed,
        target,
        coverageTargetPct,
        ratePer1k,
      };
    });

    // Rank districts by registered desc
    const sortedDist = [...districtRows].sort((a, b) => b.registered - a.registered);
    const rankMap = new Map(sortedDist.map((d, i) => [d.code, i + 1]));
    districtRows.forEach((d) => { d.rank = rankMap.get(d.code); });

    // Apply filters
    const filteredDistricts = local.districtFilter === 'ALL'
      ? districtRows
      : districtRows.filter((d) => d.code === local.districtFilter);

    const q = local.searchQuery.trim().toLowerCase();
    const filteredFacilities = allFacilities.filter((f) => {
      if (local.districtFilter !== 'ALL' && f.district_code !== local.districtFilter) return false;
      if (local.levelFilter !== 'ALL' && f.levelGroup !== local.levelFilter) return false;
      if (q) {
        const hay = `${f.hcode} ${f.hcode9} ${f.name_th} ${f.district_th} ${f.subdistrict_th} ${f.facility_type}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    // KPI totals respecting district filter
    const scopePop = filteredDistricts.reduce((s, d) => s + d.population, 0);
    const scopeDistReg = filteredDistricts.reduce((s, d) => s + d.registered, 0);
    const scopeDistConf = filteredDistricts.reduce((s, d) => s + d.confirmed, 0);
    const scopeDistTarget = filteredDistricts.reduce((s, d) => s + d.target, 0);

    const totalRegistered = local.districtFilter === 'ALL'
      ? Math.max(Number(ds.summary?.totalRegistered || 0), scopeDistReg)
      : scopeDistReg;
    const totalConfirmed = local.districtFilter === 'ALL'
      ? Math.max(Number(ds.summary?.confirmedCount || 0), scopeDistConf)
      : scopeDistConf;
    const totalTarget = (local.districtFilter === 'ALL' && Number(local.cfg.customTargetTotal || 0) > 0)
      ? Number(local.cfg.customTargetTotal)
      : (local.districtFilter === 'ALL' && Number(ds.summary?.targetTotal || 0) > 0 ? Number(ds.summary.targetTotal) : scopeDistTarget);

    const targetCoveragePct = totalTarget > 0 ? (totalRegistered * 100) / totalTarget : 0;
    const popCoveragePct = scopePop > 0 ? (totalRegistered * 100) / scopePop : 0;
    const confirmedPct = totalRegistered > 0 ? (totalConfirmed * 100) / totalRegistered : 0;
    const activeFacilities = filteredFacilities.filter((f) => f.registered > 0).length;
    const topDistrict = sortedDist[0] && sortedDist[0].registered > 0 ? sortedDist[0] : null;

    // Age group array
    const ageScale = (local.districtFilter !== 'ALL' && Number(ds.summary?.totalRegistered || 0) > 0)
      ? totalRegistered / Number(ds.summary.totalRegistered)
      : 1;
    const ageGroups = REGISTRATION_AGE_GROUPS.map((g) => {
      const raw = Number(ds.byAgeGroup?.[g.key] || 0);
      const count = Math.round(raw * ageScale);
      return { ...g, count };
    });

    // Facility level breakdown
    const levelOrder = ['รพท./รพศ.', 'รพช.', 'รพ.สต./ปฐมภูมิ', 'อื่น ๆ'];
    const byLevel = levelOrder.map((lvl) => {
      const subset = filteredFacilities.filter((f) => f.levelGroup === lvl);
      return {
        level: lvl,
        facilityCount: subset.length,
        activeCount: subset.filter((f) => f.registered > 0).length,
        registered: subset.reduce((s, f) => s + f.registered, 0),
      };
    });

    return {
      ds,
      totalDopaPop,
      scopePop,
      totalRegistered,
      totalConfirmed,
      confirmedPct,
      totalTarget,
      targetCoveragePct,
      popCoveragePct,
      todayDelta: Number(ds.summary?.todayDelta || 0),
      activeFacilities,
      totalFacilities: filteredFacilities.length,
      topDistrict,
      districtRows,
      filteredDistricts,
      filteredFacilities,
      ageGroups,
      byLevel,
      dailyTrend: Array.isArray(ds.dailyTrend) ? ds.dailyTrend : [],
    };
  }

  /* ==================== DYNAMIC AUTO SYNC ENGINE ==================== */

  function resetCountdown() {
    const interval = Number(local.cfg.autoIntervalSec || 0);
    local.secondsLeft = interval;
    updateCountdownDisplay();
  }

  function updateCountdownDisplay() {
    const el = container.querySelector('#reg-countdown');
    if (!el) return;
    const interval = Number(local.cfg.autoIntervalSec || 0);
    if (!interval) {
      el.textContent = 'อัตโนมัติ: ปิด';
      return;
    }
    const mm = String(Math.floor(local.secondsLeft / 60)).padStart(2, '0');
    const ss = String(local.secondsLeft % 60).padStart(2, '0');
    el.textContent = local.syncing ? 'กำลังซิงค์...' : `ซิงค์อัตโนมัติใน ${mm}:${ss}`;
  }

  function startScheduler() {
    stopScheduler();
    resetCountdown();
    local.timerId = setInterval(() => {
      const interval = Number(local.cfg.autoIntervalSec || 0);
      if (!interval || local.syncing) return;
      if (document.visibilityState === 'hidden') return;
      local.secondsLeft = Math.max(0, local.secondsLeft - 1);
      updateCountdownDisplay();
      if (local.secondsLeft <= 0) {
        syncNow({ silent: true, forceRefresh: true });
      }
    }, 1000);
  }

  function stopScheduler() {
    if (local.timerId) {
      clearInterval(local.timerId);
      local.timerId = null;
    }
  }

  async function tryDirectFetch(endpointUrl) {
    const method = (local.cfg.method || 'GET').toUpperCase();
    const headers = { Accept: 'application/json, text/plain, */*' };
    const token = getBearerToken();
    if (token) headers.Authorization = token.startsWith('Bearer ') ? token : `Bearer ${token}`;

    const opts = { method, headers, cache: 'no-store' };
    if (method === 'POST' && local.cfg.requestBody) {
      headers['Content-Type'] = 'application/json';
      opts.body = local.cfg.requestBody;
    }
    const res = await fetch(endpointUrl, opts);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const ct = res.headers.get('content-type') || '';
    const text = await res.text();
    if (ct.includes('json') || text.trim().startsWith('{') || text.trim().startsWith('[')) {
      return { payloadType: 'json', payload: JSON.parse(text), sourceUrl: endpointUrl };
    }
    if (ct.includes('csv')) {
      return { payloadType: 'csv', payload: parseCsvText(text), sourceUrl: endpointUrl };
    }
    return { payloadType: 'html', payload: null, sourceUrl: endpointUrl };
  }

  async function syncNow({ silent = false, forceRefresh = false } = {}) {
    if (local.syncing) return;
    local.syncing = true;
    local.lastAttemptAt = getThaiIsoTimestamp();
    updateCountdownDisplay();
    const syncBtn = container.querySelector('#reg-btn-sync');
    if (syncBtn) {
      syncBtn.disabled = true;
      syncBtn.textContent = 'กำลังดึงข้อมูล...';
    }

    const { facilities } = getMasterData();
    const targetUrl = (local.cfg.endpointUrl || SOURCE_URL).trim();
    const mode = local.cfg.fetchMode || 'auto';
    let resolved = null;
    let lastError = '';
    let discovered = [];
    let sheetFallback = null;

    try {
      // Tier 1: Apps Script CORS Proxy
      if ((mode === 'auto' || mode === 'proxy') && isLiveMode()) {
        try {
          const proxyRes = await fetchRegistrationViaProxy({
            endpointUrl: targetUrl,
            method: local.cfg.method || 'GET',
            provinceCode: DEFAULT_CONFIG.PROVINCE_CODE,
            forceRefresh,
          });
          if (Array.isArray(proxyRes.discoveredEndpoints)) {
            discovered = proxyRes.discoveredEndpoints;
          }
          if (proxyRes.savedSnapshot?.snapshot) {
            sheetFallback = proxyRes.savedSnapshot;
          }
          if (proxyRes.payload) {
            const norm = normalizeRegistrationPayload(proxyRes.payload, {
              sourceUrl: proxyRes.sourceUrl || targetUrl,
              facilitiesMaster: facilities,
            });
            if (norm.hasRealData) {
              resolved = norm;
              local.syncState = 'live';
              local.syncMessage = `เชื่อมต่อสดผ่าน Apps Script Proxy (${proxyRes.fromCache ? 'แคช 60 วิ' : 'ข้อมูลล่าสุด'})`;
            }
          } else if (proxyRes.fetchError) {
            lastError = proxyRes.fetchError;
          } else if (proxyRes.payloadType === 'html') {
            lastError = 'หน้าต้นทางเป็น Web App (SPA) — ต้องระบุ URL ของ API JSON ปลายทาง หรือนำเข้าไฟล์ .HAR 1 ครั้งเพื่อให้ระบบจำปลายทางอัตโนมัติ';
          }
        } catch (err) {
          const rawErr = String(err?.message || err);
          if (/Unknown GET action:\s*getRegistrationLive/i.test(rawErr)) {
            lastError =
              'Apps Script ที่ Deploy ไว้ยังเป็นเวอร์ชันก่อนหน้า — นำโค้ดล่าสุดจาก apps-script/Code.gs ไปกด Deploy (New version) เพื่อเปิดระบบ Proxy ดึงข้อมูลอัตโนมัติจาก doctor-assist.moph.go.th หรือนำเข้าไฟล์ .HAR/.JSON ได้ทันที';
          } else {
            lastError = rawErr;
          }
        }
      }

      // Tier 2: Direct Browser Fetch
      if (!resolved && (mode === 'auto' || mode === 'direct')) {
        try {
          const directRes = await tryDirectFetch(targetUrl);
          if (directRes.payload) {
            const norm = normalizeRegistrationPayload(directRes.payload, {
              sourceUrl: directRes.sourceUrl,
              facilitiesMaster: facilities,
            });
            if (norm.hasRealData) {
              resolved = norm;
              local.syncState = 'live';
              local.syncMessage = 'เชื่อมต่อสดผ่าน Direct API (Browser Fetch)';
            }
          }
        } catch (err) {
          if (!lastError) {
            lastError = `Direct Fetch ติดข้อจำกัด CORS หรือปลายทางยังไม่ใช่ JSON API (${err.message})`;
          }
        }
      }

      // Tier 3: Use Google Sheets saved snapshot if available
      if (!resolved && sheetFallback?.snapshot) {
        const norm = normalizeRegistrationPayload(sheetFallback.snapshot, {
          sourceUrl: sheetFallback.sourceUrl || targetUrl,
          facilitiesMaster: facilities,
        });
        if (norm.hasRealData) {
          norm.syncedAt = sheetFallback.updatedAt || norm.syncedAt;
          resolved = norm;
          local.syncState = 'cached';
          local.syncMessage = 'แสดงข้อมูลล่าสุดที่ซิงค์เก็บไว้ใน Google Sheets (HealthCheck_Registration)';
        }
      }

      if (discovered.length) {
        local.discoveredEndpoints = discovered;
      }

      if (resolved) {
        local.dataset = resolved;
        local.previewMode = false;
        writeCachedDataset(resolved);
        if (!silent) showToast(`ซิงค์ข้อมูลผู้ลงทะเบียน จ.เพชรบูรณ์ สำเร็จ (${fmtInt(resolved.summary.totalRegistered)} ราย)`);
      } else if (local.dataset && local.dataset.hasRealData) {
        local.syncState = 'cached';
        local.syncMessage = lastError || 'แสดงข้อมูลล่าสุดจากแคชในเครื่อง';
        if (!silent) showToast('ไม่สามารถดึงข้อมูลรอบใหม่ได้ — แสดงชุดข้อมูลล่าสุดจากแคชแทน', true);
      } else {
        local.syncState = 'needs_endpoint';
        local.syncMessage =
          lastError ||
          'หน้าต้นทาง doctor-assist.moph.go.th เป็นเว็บแอปแบบไดนามิก — กด "ตั้งค่า API / นำเข้า .HAR" เพื่อผูก JSON API อัตโนมัติ หรือเปิดดูสดในแท็บ "หน้าเว็บต้นทาง Live"';
        if (!silent) showToast('ยังไม่ได้รับ JSON จากปลายทาง — สามารถเปิดแท็บหน้าต้นทาง Live หรือนำเข้าไฟล์ .HAR/.JSON ได้', true);
      }
    } finally {
      local.syncing = false;
      resetCountdown();
      render();
    }
  }

  /* ==================== DIALOG MODAL (NATIVE <dialog>) ==================== */

  function ensureConfigDialog() {
    if (dialogEl && document.body.contains(dialogEl)) return dialogEl;
    dialogEl = document.getElementById('reg-sync-dialog');
    if (!dialogEl) {
      dialogEl = document.createElement('dialog');
      dialogEl.id = 'reg-sync-dialog';
      dialogEl.className = 'modal-dialog reg-modal';
      dialogEl.setAttribute('closedby', 'any');
      dialogEl.setAttribute('aria-labelledby', 'reg-dialog-title');
      document.body.appendChild(dialogEl);

      // Modern Web Guidance dialog close & light-dismiss fallback
      dialogEl.addEventListener('close', () => {
        dialogEl.returnValue = '';
      });
      if (!('closedBy' in HTMLDialogElement.prototype)) {
        const outside = (e) => {
          const r = dialogEl.getBoundingClientRect();
          return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
        };
        let pressedOutside = false;
        dialogEl.addEventListener('pointerdown', (e) => { pressedOutside = outside(e); });
        dialogEl.addEventListener('pointerup', (e) => {
          if (pressedOutside && outside(e)) dialogEl.close();
        });
      }
    }
    return dialogEl;
  }

  function openConfigDialog() {
    const dlg = ensureConfigDialog();
    const cfg = local.cfg;
    const canSaveSheet = isLiveMode() && canEditDataRole(getSession()?.user?.role);

    const discoveredHtml = local.discoveredEndpoints.length
      ? `
        <div class="reg-discovered-box">
          <div class="reg-field-label">ปลายทาง API ที่ตรวจพบอัตโนมัติจากหน้าต้นทาง:</div>
          <div class="reg-endpoint-chips">
            ${local.discoveredEndpoints
              .map((u) => `<button type="button" class="btn btn-xs reg-pick-endpoint" data-url="${esc(u)}">${esc(u)}</button>`)
              .join('')}
          </div>
        </div>
      `
      : '';

    dlg.innerHTML = `
      <div class="modal-header">
        <h1 id="reg-dialog-title" class="modal-title" style="font-size:1.1rem;">ตั้งค่าการเชื่อมโยง Dynamic Auto &amp; นำเข้าข้อมูล</h1>
        <form method="dialog">
          <button type="submit" value="cancel" class="modal-close" aria-label="ปิดหน้าต่าง">✕</button>
        </form>
      </div>
      <div class="modal-body reg-modal-body">
        <div class="reg-modal-section">
          <h2 class="reg-modal-h2">1. เชื่อมต่อ API อัตโนมัติ (Dynamic Auto-Sync)</h2>
          <p class="reg-help-text">
            ระบุลิงก์ JSON API ที่ดึงจากแท็บ Network (Fetch/XHR) ของหน้า <code>doctor-assist.moph.go.th/dashboard/health-check</code>
            เพื่อให้ระบบดึงข้อมูลอัตโนมัติตามรอบเวลา (รองรับการข้าม CORS ผ่าน Google Apps Script Proxy)
          </p>
          ${discoveredHtml}
          <div class="reg-form-grid">
            <label class="reg-field reg-field-full">
              <span class="reg-field-label">URL ปลายทางข้อมูล (Source / API Endpoint)</span>
              <input id="reg-inp-url" type="url" class="field-input" value="${esc(cfg.endpointUrl)}" placeholder="${esc(SOURCE_URL)}" autofocus>
            </label>
            <label class="reg-field">
              <span class="reg-field-label">รูปแบบการเชื่อมต่อ</span>
              <select id="reg-inp-mode" class="field-select">
                <option value="auto" ${cfg.fetchMode === 'auto' ? 'selected' : ''}>อัตโนมัติ (Apps Script Proxy → Direct)</option>
                <option value="proxy" ${cfg.fetchMode === 'proxy' ? 'selected' : ''}>ผ่าน Google Apps Script Proxy เท่านั้น</option>
                <option value="direct" ${cfg.fetchMode === 'direct' ? 'selected' : ''}>Direct Browser Fetch เท่านั้น</option>
              </select>
            </label>
            <label class="reg-field">
              <span class="reg-field-label">HTTP Method</span>
              <select id="reg-inp-method" class="field-select">
                <option value="GET" ${cfg.method === 'GET' ? 'selected' : ''}>GET</option>
                <option value="POST" ${cfg.method === 'POST' ? 'selected' : ''}>POST</option>
              </select>
            </label>
            <label class="reg-field">
              <span class="reg-field-label">รอบรีเฟรชอัตโนมัติ</span>
              <select id="reg-inp-interval" class="field-select">
                <option value="60" ${Number(cfg.autoIntervalSec) === 60 ? 'selected' : ''}>ทุก 1 นาที</option>
                <option value="300" ${Number(cfg.autoIntervalSec) === 300 ? 'selected' : ''}>ทุก 5 นาที (แนะนำ)</option>
                <option value="900" ${Number(cfg.autoIntervalSec) === 900 ? 'selected' : ''}>ทุก 15 นาที</option>
                <option value="1800" ${Number(cfg.autoIntervalSec) === 1800 ? 'selected' : ''}>ทุก 30 นาที</option>
                <option value="0" ${Number(cfg.autoIntervalSec) === 0 ? 'selected' : ''}>ปิดการรีเฟรชอัตโนมัติ</option>
              </select>
            </label>
            <label class="reg-field">
              <span class="reg-field-label">เกณฑ์เป้าหมายจังหวัด (% ของประชากร DOPA)</span>
              <input id="reg-inp-target-pct" type="number" min="1" max="100" step="0.5" class="field-input" value="${esc(cfg.targetPctOfPop)}">
            </label>
            <label class="reg-field reg-field-full">
              <span class="reg-field-label">Bearer Token (ถ้า API ต้องการ — เก็บเฉพาะในเซสชันนี้ ไม่บันทึกลงไฟล์)</span>
              <input id="reg-inp-token" type="password" class="field-input" value="${esc(getBearerToken())}" placeholder="เว้นว่างไว้หากเป็น API สาธารณะ" autocomplete="off">
            </label>
            <label class="reg-field reg-field-full">
              <span class="reg-field-label">JSON Request Body (เฉพาะกรณี Method เป็น POST)</span>
              <textarea id="reg-inp-body" rows="2" class="field-input" placeholder='{"province_code": "67"}'>${esc(cfg.requestBody)}</textarea>
            </label>
          </div>
          <div class="reg-modal-actions">
            <button type="button" id="reg-btn-save-sync" class="btn btn-primary">บันทึกและซิงค์ทันที</button>
            <button type="button" id="reg-btn-reset-url" class="btn">คืนค่า URL เริ่มต้น</button>
          </div>
        </div>

        <hr class="reg-divider">

        <div class="reg-modal-section">
          <h2 class="reg-modal-h2">2. นำเข้าด่วนจากไฟล์ .HAR / .JSON / .CSV (ตรวจจับ API ให้อัตโนมัติ)</h2>
          <p class="reg-help-text">
            หากเปิดหน้า <code>doctor-assist.moph.go.th/dashboard/health-check</code> บนเครื่องแล้วกด <strong>F12 → Network → Save all as HAR</strong>
            แล้วนำมาวางที่นี่ ระบบจะดึงข้อมูลจังหวัดเพชรบูรณ์ <strong>พร้อมจดจำ API URL จริง</strong> สำหรับซิงค์อัตโนมัติรอบถัดไปทันที
          </p>
          <div class="reg-import-row">
            <input id="reg-file-input" type="file" accept=".har,.json,.csv,.txt" class="field-input">
          </div>
          <label class="reg-field reg-field-full" style="margin-top:0.65rem;">
            <span class="reg-field-label">หรือวางข้อความ JSON / CSV โดยตรง</span>
            <textarea id="reg-paste-input" rows="4" class="field-input" placeholder='วาง JSON Response จาก API หรือข้อมูล CSV (รองรับคอลัมน์อำเภอ / HCODE / ผู้ลงทะเบียน / ช่วงวัย)'></textarea>
          </label>
          <div class="reg-modal-actions">
            <button type="button" id="reg-btn-parse-paste" class="btn btn-primary">ประมวลผลข้อมูลที่วาง</button>
            ${canSaveSheet ? '<button type="button" id="reg-btn-save-sheet" class="btn">บันทึก Snapshot ขึ้น Google Sheets</button>' : ''}
            <button type="button" id="reg-btn-clear-cache" class="btn">ล้างแคชข้อมูล</button>
          </div>
        </div>
      </div>
    `;

    // Wire discovered endpoint chips
    dlg.querySelectorAll('.reg-pick-endpoint').forEach((btn) => {
      btn.addEventListener('click', () => {
        const inp = dlg.querySelector('#reg-inp-url');
        if (inp) inp.value = btn.dataset.url || '';
      });
    });

    dlg.querySelector('#reg-btn-reset-url')?.addEventListener('click', () => {
      const inp = dlg.querySelector('#reg-inp-url');
      if (inp) inp.value = SOURCE_URL;
    });

    dlg.querySelector('#reg-btn-save-sync')?.addEventListener('click', () => {
      local.cfg = {
        ...local.cfg,
        endpointUrl: (dlg.querySelector('#reg-inp-url')?.value || SOURCE_URL).trim(),
        fetchMode: dlg.querySelector('#reg-inp-mode')?.value || 'auto',
        method: dlg.querySelector('#reg-inp-method')?.value || 'GET',
        autoIntervalSec: Number(dlg.querySelector('#reg-inp-interval')?.value ?? 300),
        targetPctOfPop: Math.max(1, Number(dlg.querySelector('#reg-inp-target-pct')?.value || 10)),
        requestBody: (dlg.querySelector('#reg-inp-body')?.value || '').trim(),
      };
      setBearerToken(dlg.querySelector('#reg-inp-token')?.value || '');
      writeRegConfig(local.cfg);
      dlg.close('saved');
      startScheduler();
      syncNow({ silent: false, forceRefresh: true });
    });

    const handleParsedImport = (parsedObj, originLabel) => {
      const { facilities } = getMasterData();
      const norm = normalizeRegistrationPayload(parsedObj, {
        sourceUrl: originLabel,
        facilitiesMaster: facilities,
      });
      if (!norm.hasRealData) {
        showToast('ไม่พบโครงสร้างข้อมูลผู้ลงทะเบียนจังหวัดเพชรบูรณ์ในไฟล์/ข้อความที่นำเข้า', true);
        return;
      }
      if (norm.discoveredEndpoints.length) {
        local.discoveredEndpoints = norm.discoveredEndpoints;
        local.cfg.endpointUrl = norm.sourceUrl;
        writeRegConfig(local.cfg);
      }
      local.dataset = norm;
      local.previewMode = false;
      local.syncState = 'live';
      local.syncMessage = norm.notes || `นำเข้าข้อมูลสำเร็จจาก ${originLabel}`;
      writeCachedDataset(norm);
      dlg.close('imported');
      showToast(`นำเข้าข้อมูลผู้ลงทะเบียน จ.เพชรบูรณ์ สำเร็จ (${fmtInt(norm.summary.totalRegistered)} ราย)`);
      render();
    };

    dlg.querySelector('#reg-file-input')?.addEventListener('change', async (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      try {
        const text = await file.text();
        if (/\.csv$/i.test(file.name)) {
          handleParsedImport(parseCsvText(text), file.name);
        } else {
          handleParsedImport(JSON.parse(text), file.name);
        }
      } catch (err) {
        showToast(`ไม่สามารถอ่านไฟล์ได้: ${err.message}`, true);
      }
    });

    dlg.querySelector('#reg-btn-parse-paste')?.addEventListener('click', () => {
      const text = (dlg.querySelector('#reg-paste-input')?.value || '').trim();
      if (!text) {
        showToast('กรุณาวางข้อมูล JSON หรือ CSV ก่อนประมวลผล', true);
        return;
      }
      try {
        const parsed = text.startsWith('{') || text.startsWith('[') ? JSON.parse(text) : parseCsvText(text);
        handleParsedImport(parsed, 'Paste JSON/CSV');
      } catch (err) {
        showToast(`รูปแบบข้อมูลไม่ถูกต้อง: ${err.message}`, true);
      }
    });

    dlg.querySelector('#reg-btn-save-sheet')?.addEventListener('click', async () => {
      if (!local.dataset || !local.dataset.hasRealData) {
        showToast('ยังไม่มีข้อมูลจริงสำหรับบันทึกขึ้น Google Sheets', true);
        return;
      }
      try {
        await saveRegistrationSnapshotToSheet({
          ...local.dataset,
          apiEndpoint: local.cfg.endpointUrl,
          totalRegistered: local.dataset.summary?.totalRegistered || 0,
        });
        showToast('บันทึก Snapshot ข้อมูลผู้ลงทะเบียนลง Google Sheets เรียบร้อย');
      } catch (err) {
        showToast(err.message, true);
      }
    });

    dlg.querySelector('#reg-btn-clear-cache')?.addEventListener('click', () => {
      localStorage.removeItem(DEFAULT_CONFIG.STORAGE_KEYS.REGISTRATION_DATA);
      local.dataset = null;
      local.syncState = 'idle';
      local.syncMessage = '';
      dlg.close('cleared');
      showToast('ล้างแคชข้อมูลผู้ลงทะเบียนแล้ว');
      render();
    });

    dlg.showModal();
  }

  /* ==================== CHART RENDERING ==================== */

  function renderCharts(model) {
    destroyCharts();
    if (typeof window.Chart !== 'function') return;

    const fontFamily = "'IBM Plex Sans Thai', 'Sarabun', sans-serif";
    const sortedDist = [...model.districtRows].sort((a, b) => b.registered - a.registered);

    // Chart 1: 11 Districts Horizontal Bar
    const cDist = container.querySelector('#reg-chart-districts');
    if (cDist) {
      charts.districts = new window.Chart(cDist, {
        type: 'bar',
        data: {
          labels: sortedDist.map((d) => d.shortTh),
          datasets: [
            {
              label: 'ผู้ลงทะเบียน (คน)',
              data: sortedDist.map((d) => d.registered),
              backgroundColor: sortedDist.map((d) =>
                local.districtFilter !== 'ALL' && d.code !== local.districtFilter
                  ? 'rgba(11, 93, 75, 0.22)'
                  : '#0B5D4B'
              ),
              borderRadius: 6,
              maxBarThickness: 24,
            },
            {
              label: 'ยืนยันนัดหมาย (คน)',
              data: sortedDist.map((d) => d.confirmed),
              backgroundColor: 'rgba(14, 116, 144, 0.55)',
              borderRadius: 6,
              maxBarThickness: 24,
            },
          ],
        },
        options: {
          indexAxis: 'y',
          responsive: true,
          maintainAspectRatio: false,
          onClick: (_evt, elements) => {
            if (!elements.length) return;
            const clicked = sortedDist[elements[0].index];
            if (!clicked) return;
            local.districtFilter = local.districtFilter === clicked.code ? 'ALL' : clicked.code;
            render();
          },
          plugins: {
            legend: { position: 'top', labels: { font: { family: fontFamily, size: 12 } } },
            tooltip: {
              callbacks: {
                afterBody: (items) => {
                  const d = sortedDist[items[0]?.dataIndex];
                  if (!d) return '';
                  return `ความครอบคลุมเป้าหมาย: ${fmtDec(d.coverageTargetPct, 1)}% · อัตรา ${fmtDec(d.ratePer1k, 1)} / 1,000 ประชากร`;
                },
              },
            },
          },
          scales: {
            x: { beginAtZero: true, grid: { color: 'rgba(20,36,32,0.06)' }, ticks: { font: { family: fontFamily } } },
            y: { grid: { display: false }, ticks: { font: { family: fontFamily, size: 12 } } },
          },
        },
      });
    }

    // Chart 2: 7 Age Groups Doughnut
    const cAge = container.querySelector('#reg-chart-age');
    if (cAge) {
      const hasAge = model.ageGroups.some((g) => g.count > 0);
      charts.age = new window.Chart(cAge, {
        type: 'doughnut',
        data: {
          labels: model.ageGroups.map((g) => g.shortTh),
          datasets: [
            {
              data: hasAge ? model.ageGroups.map((g) => g.count) : model.ageGroups.map(() => 1),
              backgroundColor: hasAge
                ? model.ageGroups.map((g) => g.color)
                : model.ageGroups.map(() => 'rgba(180, 195, 190, 0.35)'),
              borderWidth: 2,
              borderColor: '#ffffff',
            },
          ],
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          cutout: '62%',
          plugins: {
            legend: { position: 'right', labels: { font: { family: fontFamily, size: 12 }, boxWidth: 12 } },
            tooltip: {
              enabled: hasAge,
              callbacks: {
                label: (ctx) => {
                  const total = model.ageGroups.reduce((s, g) => s + g.count, 0) || 1;
                  const pct = ((ctx.parsed * 100) / total).toFixed(1);
                  return ` ${ctx.label}: ${fmtInt(ctx.parsed)} คน (${pct}%)`;
                },
              },
            },
          },
        },
      });
    }

    // Chart 3: Daily & Cumulative Trend
    const cTrend = container.querySelector('#reg-chart-trend');
    if (cTrend) {
      const trend = model.dailyTrend;
      charts.trend = new window.Chart(cTrend, {
        type: 'bar',
        data: {
          labels: trend.length ? trend.map((t) => t.date.slice(5)) : ['รอข้อมูลรายวัน'],
          datasets: [
            {
              type: 'line',
              label: 'ยอดสะสม (คน)',
              data: trend.length ? trend.map((t) => t.cumulative) : [0],
              borderColor: '#0B5D4B',
              backgroundColor: 'rgba(11, 93, 75, 0.12)',
              fill: true,
              tension: 0.3,
              yAxisID: 'y1',
            },
            {
              type: 'bar',
              label: 'ลงทะเบียนรายวัน (คน)',
              data: trend.length ? trend.map((t) => t.count) : [0],
              backgroundColor: 'rgba(37, 99, 235, 0.65)',
              borderRadius: 4,
              yAxisID: 'y',
            },
          ],
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          plugins: {
            legend: { position: 'top', labels: { font: { family: fontFamily, size: 12 } } },
          },
          scales: {
            y: { beginAtZero: true, position: 'left', title: { display: true, text: 'รายวัน', font: { family: fontFamily } } },
            y1: { beginAtZero: true, position: 'right', grid: { drawOnChartArea: false }, title: { display: true, text: 'สะสม', font: { family: fontFamily } } },
          },
        },
      });
    }

    // Chart 4: Facility Level Breakdown
    const cLevel = container.querySelector('#reg-chart-levels');
    if (cLevel) {
      charts.levels = new window.Chart(cLevel, {
        type: 'bar',
        data: {
          labels: model.byLevel.map((l) => l.level),
          datasets: [
            {
              label: 'ผู้ลงทะเบียนตามระดับหน่วยบริการ (คน)',
              data: model.byLevel.map((l) => l.registered),
              backgroundColor: ['#0B5D4B', '#0E7490', '#2563EB', '#64748B'],
              borderRadius: 6,
              maxBarThickness: 44,
            },
          ],
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          plugins: {
            legend: { display: false },
          },
          scales: {
            y: { beginAtZero: true, grid: { color: 'rgba(20,36,32,0.06)' } },
            x: { grid: { display: false }, ticks: { font: { family: fontFamily, size: 12 } } },
          },
        },
      });
    }
  }

  /* ==================== TAB MANAGEMENT (MODERN WEB GUIDANCE) ==================== */

  function activateTab(tabKey, focusTab = false) {
    local.activeTab = tabKey;
    const tabs = [...container.querySelectorAll('[data-reg-tab]')];
    const panels = [...container.querySelectorAll('[data-reg-panel]')];

    tabs.forEach((btn) => {
      const isSelected = btn.dataset.regTab === tabKey;
      btn.setAttribute('aria-selected', isSelected ? 'true' : 'false');
      btn.tabIndex = isSelected ? 0 : -1;
      btn.toggleAttribute('focusgroupstart', isSelected);
      if (isSelected) {
        if (focusTab) btn.focus();
        btn.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      }
    });

    panels.forEach((panel) => {
      const isSelected = panel.dataset.regPanel === tabKey;
      if (isSelected) {
        panel.removeAttribute('hidden');
        panel.tabIndex = 0;
      } else {
        panel.setAttribute('hidden', 'until-found');
        panel.removeAttribute('tabindex');
      }
    });

    if (tabKey === 'overview') {
      renderCharts(buildComputedModel());
    }
  }

  /* ==================== MAIN RENDER ==================== */

  function render() {
    if (!container) return;
    const model = buildComputedModel();
    const { ds } = model;

    let statusPillClass = 'local';
    let statusPillText = 'รอเชื่อมต่อ API ต้นทาง';
    if (local.previewMode) {
      statusPillClass = 'warn';
      statusPillText = 'โหมดจำลองโครงสร้าง (Preview)';
    } else if (local.syncState === 'live' && ds.hasRealData) {
      statusPillClass = 'live';
      statusPillText = 'Live Dynamic Auto';
    } else if (ds.hasRealData) {
      statusPillClass = 'live';
      statusPillText = 'ซิงค์แล้ว (Cached Snapshot)';
    }

    const lastSyncLabel = ds.syncedAt
      ? formatThaiDateTime(ds.syncedAt)
      : (local.lastAttemptAt ? `ตรวจสอบล่าสุด ${formatThaiDateTime(local.lastAttemptAt)}` : 'ยังไม่ซิงค์');

    const bannerHtml = local.previewMode
      ? `
        <div class="reg-notice warn" role="status">
          <div>
            <strong>โหมดจำลองโครงสร้าง (Preview Mode):</strong> ตัวเลขที่แสดงเป็นข้อมูลจำลองเพื่อให้ทดสอบกราฟ การกรองรายอำเภอ และการเรียงลำดับตาราง — <strong>ไม่ใช่ข้อมูลจริงจาก สธ.</strong>
          </div>
          <div class="reg-notice-actions">
            <button type="button" id="reg-btn-exit-preview" class="btn btn-sm">กลับสู่โหมดข้อมูลจริง</button>
            <button type="button" id="reg-btn-open-cfg-banner" class="btn btn-sm btn-primary">ตั้งค่า API / นำเข้าข้อมูลจริง</button>
          </div>
        </div>
      `
      : (!ds.hasRealData
        ? `
          <div class="reg-notice info" role="status">
            <div>
              <strong>พร้อมเชื่อมโยงข้อมูลอัตโนมัติจาก doctor-assist.moph.go.th:</strong>
              ${esc(local.syncMessage || 'คลิก "ซิงค์ข้อมูลทันที" หรือ "ตั้งค่า API / นำเข้า .HAR" เพื่อผูก JSON API ของส่วนผู้ลงทะเบียน · Registration (รหัสจังหวัด 67 เพชรบูรณ์) หรือสลับไปที่แท็บ "หน้าเว็บต้นทาง Live" เพื่อดูหน้าเว็บจริงได้ทันที')}
            </div>
            <div class="reg-notice-actions">
              <button type="button" id="reg-btn-open-cfg-banner" class="btn btn-sm btn-primary">ตั้งค่า API / นำเข้า .HAR</button>
              <button type="button" id="reg-btn-jump-source" class="btn btn-sm">เปิดหน้าต้นทาง Live</button>
              <button type="button" id="reg-btn-toggle-preview" class="btn btn-sm">ดูตัวอย่างกราฟ (Preview)</button>
            </div>
          </div>
        `
        : '');

    const districtRowsHtml = model.filteredDistricts
      .map((d) => {
        const badgeClass =
          d.coverageTargetPct >= 80 ? 'ok' : d.coverageTargetPct >= 40 ? 'mid' : 'low';
        const statusText =
          !ds.hasRealData && !local.previewMode
            ? 'รอข้อมูลซิงค์'
            : d.coverageTargetPct >= 80
              ? 'ตามเป้าหมาย'
              : d.coverageTargetPct >= 40
                ? 'กำลังเร่งรัด'
                : 'ต้องติดตามเพิ่ม';
        return `
          <tr data-district-row="${esc(d.code)}">
            <td class="num" data-value="${d.rank}">${d.rank}</td>
            <td class="num" data-value="${esc(d.code)}"><code>${esc(d.code)}</code></td>
            <th scope="row" data-value="${esc(d.th)}">
              <button type="button" class="reg-link-btn" data-pick-district="${esc(d.code)}">${esc(d.th)}</button>
            </th>
            <td class="num" data-value="${d.population}">${fmtInt(d.population)}</td>
            <td class="num" data-value="${d.facilityTotal}">${fmtInt(d.activeFacilityCount)} / ${fmtInt(d.facilityTotal)}</td>
            <td class="num reg-strong-num" data-value="${d.registered}">${fmtInt(d.registered)}</td>
            <td class="num" data-value="${d.target}">${fmtInt(d.target)}</td>
            <td class="num" data-value="${d.coverageTargetPct.toFixed(2)}">
              <div class="reg-bar-cell">
                <span>${fmtDec(d.coverageTargetPct, 1)}%</span>
                <div class="reg-mini-track" aria-hidden="true">
                  <div class="reg-mini-fill ${badgeClass}" style="width:${Math.min(100, d.coverageTargetPct).toFixed(1)}%"></div>
                </div>
              </div>
            </td>
            <td class="num" data-value="${d.ratePer1k.toFixed(2)}">${fmtDec(d.ratePer1k, 1)}</td>
            <td class="num" data-value="${d.confirmed}">${fmtInt(d.confirmed)}</td>
            <td data-value="${esc(statusText)}"><span class="reg-pill ${badgeClass}">${esc(statusText)}</span></td>
          </tr>
        `;
      })
      .join('');

    const facilityRowsHtml = model.filteredFacilities
      .slice(0, 300)
      .map((f) => {
        const cov = f.target > 0 ? (f.registered * 100) / f.target : 0;
        return `
          <tr>
            <td class="num" data-value="${esc(f.hcode || '99999')}">
              <code>${esc(f.hcode || '—')}</code>
              ${f.hcode9 ? `<div class="reg-subcode">${esc(f.hcode9)}</div>` : ''}
            </td>
            <th scope="row" data-value="${esc(f.name_th)}">${esc(f.name_th)}</th>
            <td data-value="${esc(f.levelGroup)}"><span class="reg-level-tag">${esc(f.levelGroup)}</span></td>
            <td data-value="${esc(f.district_th)}">${esc(f.district_th || '—')}</td>
            <td data-value="${esc(f.subdistrict_th)}">${esc(f.subdistrict_th || '—')}</td>
            <td class="num reg-strong-num" data-value="${f.registered}">${fmtInt(f.registered)}</td>
            <td class="num" data-value="${f.confirmed}">${fmtInt(f.confirmed)}</td>
            <td class="num" data-value="${f.target}">${f.target > 0 ? fmtInt(f.target) : '—'}</td>
            <td class="num" data-value="${cov.toFixed(2)}">${f.target > 0 ? `${fmtDec(cov, 1)}%` : '—'}</td>
          </tr>
        `;
      })
      .join('');

    container.innerHTML = `
      <div class="reg-dashboard">
        <!-- Hero & Dynamic Auto Bar -->
        <div class="reg-hero panel">
          <div class="reg-hero-main">
            <div class="reg-eyebrow">
              <span class="reg-status-pill ${statusPillClass}">
                <span class="status-dot" aria-hidden="true"></span>
                <span>${esc(statusPillText)}</span>
              </span>
              <span class="reg-meta-item">จังหวัดเพชรบูรณ์ (รหัส 67 · เขตสุขภาพที่ 2)</span>
              <span class="reg-meta-item" id="reg-countdown"></span>
            </div>
            <h1 class="reg-title">ระบบติดตาม Dashboard ผู้ลงทะเบียน · Registration จังหวัดเพชรบูรณ์</h1>
            <p class="reg-lead">
              ติดตามยอดผู้ลงทะเบียนโครงการตรวจสุขภาพทุกกลุ่มวัย ของขวัญปีใหม่ 2570 ("เช็กก่อน ชิลกว่า สุขภาพดีทุกวัย")
              เชื่อมโยงข้อมูลอัตโนมัติจาก <a href="${esc(SOURCE_URL)}" target="_blank" rel="noopener noreferrer">doctor-assist.moph.go.th/dashboard/health-check</a>
              ร่วมกับฐานประชากร DOPA 2569 (${fmtInt(model.totalDopaPop)} คน) และทะเบียนหน่วยบริการ กบรส. จ.เพชรบูรณ์
            </p>
          </div>
          <div class="reg-hero-actions">
            <div class="reg-sync-meta">อัปเดตล่าสุด: <strong>${esc(lastSyncLabel)}</strong></div>
            <div class="reg-action-row">
              <select id="reg-interval-select" class="field-select field-select-sm" aria-label="รอบการรีเฟรชอัตโนมัติ">
                <option value="60" ${Number(local.cfg.autoIntervalSec) === 60 ? 'selected' : ''}>Auto: ทุก 1 นาที</option>
                <option value="300" ${Number(local.cfg.autoIntervalSec) === 300 ? 'selected' : ''}>Auto: ทุก 5 นาที</option>
                <option value="900" ${Number(local.cfg.autoIntervalSec) === 900 ? 'selected' : ''}>Auto: ทุก 15 นาที</option>
                <option value="1800" ${Number(local.cfg.autoIntervalSec) === 1800 ? 'selected' : ''}>Auto: ทุก 30 นาที</option>
                <option value="0" ${Number(local.cfg.autoIntervalSec) === 0 ? 'selected' : ''}>Auto: ปิด</option>
              </select>
              <button type="button" id="reg-btn-sync" class="btn btn-primary btn-sm">ซิงค์ข้อมูลทันที</button>
              <button type="button" id="reg-btn-config" class="btn btn-sm">ตั้งค่า API / นำเข้า</button>
              <a href="${esc(SOURCE_URL)}" target="_blank" rel="noopener noreferrer" class="btn btn-sm">หน้าต้นทาง ↗</a>
              ${!standalone ? '<a href="./registration-dashboard.html" target="_blank" rel="noopener" class="btn btn-sm" title="เปิดหน้า Standalone แยกต่างหาก">เปิดหน้าเต็ม ↗</a>' : ''}
            </div>
          </div>
        </div>

        ${bannerHtml}

        <!-- Cross-Filter Toolbar -->
        <div class="reg-filters panel" role="search" aria-label="ตัวกรองข้อมูลผู้ลงทะเบียนจังหวัดเพชรบูรณ์">
          <div class="reg-filter-group">
            <label class="reg-filter-item">
              <span class="reg-filter-label">อำเภอ (11 อำเภอ)</span>
              <select id="reg-filter-district" class="field-select">
                <option value="ALL">ทุกอำเภอทั้งจังหวัด (11 อำเภอ)</option>
                ${DISTRICTS_PHETCHABUN.map(
                  (d) => `<option value="${esc(d.code)}" ${local.districtFilter === d.code ? 'selected' : ''}>${esc(d.code)} · ${esc(d.th)}</option>`
                ).join('')}
              </select>
            </label>
            <label class="reg-filter-item">
              <span class="reg-filter-label">ระดับหน่วยบริการ</span>
              <select id="reg-filter-level" class="field-select">
                <option value="ALL" ${local.levelFilter === 'ALL' ? 'selected' : ''}>ทุกประเภทหน่วยบริการ</option>
                <option value="รพท./รพศ." ${local.levelFilter === 'รพท./รพศ.' ? 'selected' : ''}>รพท. / รพศ.</option>
                <option value="รพช." ${local.levelFilter === 'รพช.' ? 'selected' : ''}>โรงพยาบาลชุมชน (รพช.)</option>
                <option value="รพ.สต./ปฐมภูมิ" ${local.levelFilter === 'รพ.สต./ปฐมภูมิ' ? 'selected' : ''}>รพ.สต. / หน่วยปฐมภูมิ</option>
                <option value="อื่น ๆ" ${local.levelFilter === 'อื่น ๆ' ? 'selected' : ''}>หน่วยบริการอื่น ๆ</option>
              </select>
            </label>
            <label class="reg-filter-item reg-filter-search">
              <span class="reg-filter-label">ค้นหาหน่วยบริการ / HCODE</span>
              <input id="reg-filter-search" type="search" class="field-input" value="${esc(local.searchQuery)}" placeholder="พิมพ์ชื่อ รพ., รพ.สต., รหัส 5/9 หลัก, ตำบล...">
            </label>
          </div>
          <div class="reg-filter-actions">
            ${local.districtFilter !== 'ALL' || local.levelFilter !== 'ALL' || local.searchQuery
              ? '<button type="button" id="reg-btn-clear-filter" class="btn btn-sm">ล้างตัวกรอง</button>'
              : ''}
            <button type="button" id="reg-btn-preview-switch" class="btn btn-sm">
              ${local.previewMode ? 'ปิดโหมดจำลอง' : 'ทดสอบกราฟ (Preview)'}
            </button>
          </div>
        </div>

        <!-- 5 KPI Summary Cards -->
        <div class="reg-kpi-grid" aria-label="สรุปตัวชี้วัดหลักผู้ลงทะเบียนจังหวัดเพชรบูรณ์">
          <article class="reg-kpi-card accent-brand">
            <div class="reg-kpi-label">ผู้ลงทะเบียนสะสม (Registration)</div>
            <div class="reg-kpi-value num">${fmtInt(model.totalRegistered)} <span class="reg-kpi-unit">คน</span></div>
            <div class="reg-kpi-foot">
              ${model.todayDelta > 0 ? `<span class="reg-delta">+${fmtInt(model.todayDelta)} วันนี้</span> · ` : ''}
              คิดเป็น <strong>${fmtDec(model.popCoveragePct, 2)}%</strong> ของประชากร (${fmtInt(model.scopePop)} คน)
            </div>
          </article>

          <article class="reg-kpi-card accent-ok">
            <div class="reg-kpi-label">ความครอบคลุมต่อเป้าหมาย (${esc(local.cfg.targetPctOfPop)}%)</div>
            <div class="reg-kpi-value num">${fmtDec(model.targetCoveragePct, 1)}<span class="reg-kpi-unit">%</span></div>
            <div class="reg-kpi-progress" aria-hidden="true">
              <div class="reg-kpi-progress-fill" style="width:${Math.min(100, model.targetCoveragePct).toFixed(1)}%"></div>
            </div>
            <div class="reg-kpi-foot">เป้าหมายพื้นที่: <strong>${fmtInt(model.totalTarget)}</strong> คน</div>
          </article>

          <article class="reg-kpi-card accent-blue">
            <div class="reg-kpi-label">ยืนยันนัดหมาย / เข้ารับบริการ</div>
            <div class="reg-kpi-value num">${fmtInt(model.totalConfirmed)} <span class="reg-kpi-unit">คน</span></div>
            <div class="reg-kpi-foot">คิดเป็น <strong>${fmtDec(model.confirmedPct, 1)}%</strong> ของผู้ลงทะเบียนทั้งหมด</div>
          </article>

          <article class="reg-kpi-card accent-teal">
            <div class="reg-kpi-label">หน่วยบริการที่มีผู้ลงทะเบียน</div>
            <div class="reg-kpi-value num">${fmtInt(model.activeFacilities)} <span class="reg-kpi-unit">/ ${fmtInt(model.totalFacilities)} แห่ง</span></div>
            <div class="reg-kpi-foot">เชื่อมโยงฐาน กบรส. จ.เพชรบูรณ์ (รหัส 5/9 หลัก)</div>
          </article>

          <article class="reg-kpi-card accent-amber">
            <div class="reg-kpi-label">อำเภอที่ลงทะเบียนสูงสุด</div>
            <div class="reg-kpi-value reg-kpi-text">${esc(model.topDistrict ? model.topDistrict.shortTh : 'รอข้อมูลซิงค์')}</div>
            <div class="reg-kpi-foot">
              ${model.topDistrict
                ? `<strong>${fmtInt(model.topDistrict.registered)}</strong> คน (${fmtDec(model.topDistrict.ratePer1k, 1)} / 1,000 ประชากร)`
                : 'คลิก "ซิงค์ข้อมูลทันที" หรือเปิดแท็บหน้าต้นทาง'}
            </div>
          </article>
        </div>

        <!-- Accessible Single-Row Scrollable Tablist -->
        <div class="reg-tabs">
          <div class="reg-tablist" role="tablist" focusgroup="tablist nomemory" aria-label="มุมมองติดตามผู้ลงทะเบียนจังหวัดเพชรบูรณ์">
            <button type="button" role="tab" id="reg-tab-overview" class="reg-tab-btn" data-reg-tab="overview" aria-selected="${local.activeTab === 'overview' ? 'true' : 'false'}" ${local.activeTab === 'overview' ? 'focusgroupstart' : ''}>
              ภาพรวม &amp; กราฟวิเคราะห์
            </button>
            <button type="button" role="tab" id="reg-tab-districts" class="reg-tab-btn" data-reg-tab="districts" aria-selected="${local.activeTab === 'districts' ? 'true' : 'false'}" ${local.activeTab === 'districts' ? 'focusgroupstart' : ''}>
              สรุปรายอำเภอ (11 อำเภอ)
            </button>
            <button type="button" role="tab" id="reg-tab-facilities" class="reg-tab-btn" data-reg-tab="facilities" aria-selected="${local.activeTab === 'facilities' ? 'true' : 'false'}" ${local.activeTab === 'facilities' ? 'focusgroupstart' : ''}>
              รายหน่วยบริการ (${fmtInt(model.filteredFacilities.length)} แห่ง)
            </button>
            <button type="button" role="tab" id="reg-tab-source" class="reg-tab-btn" data-reg-tab="source" aria-selected="${local.activeTab === 'source' ? 'true' : 'false'}" ${local.activeTab === 'source' ? 'focusgroupstart' : ''}>
              หน้าเว็บต้นทาง Live (MOPH)
            </button>
          </div>

          <!-- PANEL 1: OVERVIEW & CHARTS -->
          <div role="tabpanel" aria-labelledby="reg-tab-overview" data-reg-panel="overview" ${local.activeTab === 'overview' ? 'tabindex="0"' : 'hidden="until-found"'}>
            <div class="reg-panel-inner">
              <div class="reg-charts-grid">
                <section class="panel reg-chart-card">
                  <div class="reg-card-head">
                    <div>
                      <h2 class="reg-card-title">ผู้ลงทะเบียนรายอำเภอ จังหวัดเพชรบูรณ์ (11 อำเภอ)</h2>
                      <p class="reg-card-sub">คลิกที่แท่งกราฟเพื่อกรองข้อมูลเฉพาะอำเภอนั้น (คลิกซ้ำเพื่อดูทั้งจังหวัด)</p>
                    </div>
                  </div>
                  <div class="reg-chart-box reg-chart-tall"><canvas id="reg-chart-districts" aria-label="กราฟผู้ลงทะเบียนรายอำเภอ"></canvas></div>
                </section>

                <section class="panel reg-chart-card">
                  <div class="reg-card-head">
                    <div>
                      <h2 class="reg-card-title">จำแนกตาม 7 ช่วงวัย (โครงการตรวจสุขภาพ 2570)</h2>
                      <p class="reg-card-sub">สัดส่วนผู้ลงทะเบียนตั้งแต่เด็กปฐมวัย (0–5 ปี) ถึงผู้สูงอายุ (60+ ปี)</p>
                    </div>
                  </div>
                  <div class="reg-chart-box reg-chart-tall"><canvas id="reg-chart-age" aria-label="กราฟสัดส่วนผู้ลงทะเบียน 7 ช่วงวัย"></canvas></div>
                </section>

                <section class="panel reg-chart-card">
                  <div class="reg-card-head">
                    <div>
                      <h2 class="reg-card-title">แนวโน้มการลงทะเบียนรายวันและยอดสะสม</h2>
                      <p class="reg-card-sub">ติดตามอัตราเร่งการลงทะเบียนรายวันเทียบกับยอดสะสมระดับจังหวัด</p>
                    </div>
                  </div>
                  <div class="reg-chart-box"><canvas id="reg-chart-trend" aria-label="กราฟแนวโน้มรายวันและสะสม"></canvas></div>
                </section>

                <section class="panel reg-chart-card">
                  <div class="reg-card-head">
                    <div>
                      <h2 class="reg-card-title">ผู้ลงทะเบียนจำแนกตามระดับหน่วยบริการ</h2>
                      <p class="reg-card-sub">เปรียบเทียบ รพท./รพศ. · รพช. · รพ.สต./หน่วยปฐมภูมิ ในจังหวัดเพชรบูรณ์</p>
                    </div>
                  </div>
                  <div class="reg-chart-box"><canvas id="reg-chart-levels" aria-label="กราฟจำแนกตามระดับหน่วยบริการ"></canvas></div>
                </section>
              </div>
            </div>
          </div>

          <!-- PANEL 2: DISTRICTS TABLE -->
          <div role="tabpanel" aria-labelledby="reg-tab-districts" data-reg-panel="districts" ${local.activeTab === 'districts' ? 'tabindex="0"' : 'hidden="until-found"'}>
            <div class="reg-panel-inner">
              <div class="panel reg-table-panel">
                <div class="reg-table-toolbar">
                  <div>
                    <h2 id="reg-dist-caption" class="reg-card-title">ตารางติดตามผู้ลงทะเบียนรายอำเภอ จังหวัดเพชรบูรณ์ (11 อำเภอ)</h2>
                    <p class="reg-card-sub">คลิกหัวคอลัมน์เพื่อเรียงลำดับ · คลิกชื่ออำเภอเพื่อเจาะลึกรายหน่วยบริการ</p>
                  </div>
                  <button type="button" id="reg-btn-export-dist" class="btn btn-sm">ส่งออก CSV (รายอำเภอ)</button>
                </div>
                <div id="reg-dist-sort-status" class="sr-only" role="status"></div>
                <div tabindex="0" role="region" aria-labelledby="reg-dist-caption" class="reg-table-wrap">
                  <table id="reg-table-districts" class="reg-data-table">
                    <caption class="sr-only">ตารางสรุปผู้ลงทะเบียนรายอำเภอ จังหวัดเพชรบูรณ์</caption>
                    <thead>
                      <tr>
                        <th scope="col" data-type="number"><button type="button" commandfor="reg-table-districts" command="--sort" aria-description="Sortable">อันดับ</button></th>
                        <th scope="col" data-type="text"><button type="button" commandfor="reg-table-districts" command="--sort" aria-description="Sortable">รหัส</button></th>
                        <th scope="col" data-type="text"><button type="button" commandfor="reg-table-districts" command="--sort" aria-description="Sortable">อำเภอ</button></th>
                        <th scope="col" data-type="number"><button type="button" commandfor="reg-table-districts" command="--sort" aria-description="Sortable">ประชากร DOPA</button></th>
                        <th scope="col" data-type="number"><button type="button" commandfor="reg-table-districts" command="--sort" aria-description="Sortable">หน่วยบริการ</button></th>
                        <th scope="col" data-type="number" aria-sort="descending"><button type="button" commandfor="reg-table-districts" command="--sort" aria-description="Sortable">ผู้ลงทะเบียน (คน)</button></th>
                        <th scope="col" data-type="number"><button type="button" commandfor="reg-table-districts" command="--sort" aria-description="Sortable">เป้าหมาย (คน)</button></th>
                        <th scope="col" data-type="number"><button type="button" commandfor="reg-table-districts" command="--sort" aria-description="Sortable">% เป้าหมาย</button></th>
                        <th scope="col" data-type="number"><button type="button" commandfor="reg-table-districts" command="--sort" aria-description="Sortable">ต่อ 1,000 คน</button></th>
                        <th scope="col" data-type="number"><button type="button" commandfor="reg-table-districts" command="--sort" aria-description="Sortable">ยืนยันนัด</button></th>
                        <th scope="col" data-type="text"><button type="button" commandfor="reg-table-districts" command="--sort" aria-description="Sortable">สถานะ</button></th>
                      </tr>
                    </thead>
                    <tbody>
                      ${districtRowsHtml}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          </div>

          <!-- PANEL 3: FACILITIES TABLE -->
          <div role="tabpanel" aria-labelledby="reg-tab-facilities" data-reg-panel="facilities" ${local.activeTab === 'facilities' ? 'tabindex="0"' : 'hidden="until-found"'}>
            <div class="reg-panel-inner">
              <div class="panel reg-table-panel">
                <div class="reg-table-toolbar">
                  <div>
                    <h2 id="reg-fac-caption" class="reg-card-title">ตารางติดตามผู้ลงทะเบียนรายหน่วยบริการ จังหวัดเพชรบูรณ์</h2>
                    <p class="reg-card-sub">แสดง ${fmtInt(model.filteredFacilities.length)} หน่วยบริการ (เชื่อมรหัส HCODE 5 หลัก และรหัส 9 หลักใหม่ สธ. 2568)</p>
                  </div>
                  <button type="button" id="reg-btn-export-fac" class="btn btn-sm">ส่งออก CSV (รายหน่วยบริการ)</button>
                </div>
                <div id="reg-fac-sort-status" class="sr-only" role="status"></div>
                <div tabindex="0" role="region" aria-labelledby="reg-fac-caption" class="reg-table-wrap">
                  <table id="reg-table-facilities" class="reg-data-table">
                    <caption class="sr-only">ตารางติดตามผู้ลงทะเบียนรายหน่วยบริการ จังหวัดเพชรบูรณ์</caption>
                    <thead>
                      <tr>
                        <th scope="col" data-type="text"><button type="button" commandfor="reg-table-facilities" command="--sort" aria-description="Sortable">รหัส HCODE</button></th>
                        <th scope="col" data-type="text"><button type="button" commandfor="reg-table-facilities" command="--sort" aria-description="Sortable">ชื่อหน่วยบริการ</button></th>
                        <th scope="col" data-type="text"><button type="button" commandfor="reg-table-facilities" command="--sort" aria-description="Sortable">ระดับ</button></th>
                        <th scope="col" data-type="text"><button type="button" commandfor="reg-table-facilities" command="--sort" aria-description="Sortable">อำเภอ</button></th>
                        <th scope="col" data-type="text"><button type="button" commandfor="reg-table-facilities" command="--sort" aria-description="Sortable">ตำบล</button></th>
                        <th scope="col" data-type="number"><button type="button" commandfor="reg-table-facilities" command="--sort" aria-description="Sortable">ผู้ลงทะเบียน</button></th>
                        <th scope="col" data-type="number"><button type="button" commandfor="reg-table-facilities" command="--sort" aria-description="Sortable">ยืนยันนัด</button></th>
                        <th scope="col" data-type="number"><button type="button" commandfor="reg-table-facilities" command="--sort" aria-description="Sortable">เป้าหมาย</button></th>
                        <th scope="col" data-type="number"><button type="button" commandfor="reg-table-facilities" command="--sort" aria-description="Sortable">% ครอบคลุม</button></th>
                      </tr>
                    </thead>
                    <tbody>
                      ${facilityRowsHtml || '<tr><td colspan="9" style="text-align:center;padding:1.5rem;">ไม่พบหน่วยบริการตามเงื่อนไขที่ค้นหา</td></tr>'}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          </div>

          <!-- PANEL 4: LIVE EMBEDDED SOURCE -->
          <div role="tabpanel" aria-labelledby="reg-tab-source" data-reg-panel="source" ${local.activeTab === 'source' ? 'tabindex="0"' : 'hidden="until-found"'}>
            <div class="reg-panel-inner">
              <div class="panel reg-source-panel">
                <div class="reg-table-toolbar">
                  <div>
                    <h2 class="reg-card-title">หน้าเว็บต้นทาง Live — doctor-assist.moph.go.th/dashboard/health-check</h2>
                    <p class="reg-card-sub">
                      แสดงหน้า Dashboard ต้นฉบับจากกระทรวงสาธารณสุขแบบเรียลไทม์ (หากเบราว์เซอร์หรือเซิร์ฟเวอร์ต้นทางบล็อกการฝัง iframe ให้คลิก "เปิดเต็มหน้าจอ")
                    </p>
                  </div>
                  <div class="reg-action-row">
                    <button type="button" id="reg-btn-reload-iframe" class="btn btn-sm">โหลดเฟรมใหม่</button>
                    <a href="${esc(SOURCE_URL)}" target="_blank" rel="noopener noreferrer" class="btn btn-sm btn-primary">เปิดเต็มหน้าจอ ↗</a>
                  </div>
                </div>
                <div class="reg-iframe-wrap">
                  <iframe
                    id="reg-live-iframe"
                    src="${esc(SOURCE_URL)}"
                    title="Doctor Assist MOPH Health Check Dashboard"
                    loading="lazy"
                    referrerpolicy="no-referrer-when-downgrade"
                  ></iframe>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    `;

    bindRenderedEvents(model);
    updateCountdownDisplay();
    if (local.activeTab === 'overview') {
      renderCharts(model);
    }
  }

  function bindRenderedEvents(model) {
    // Interval switcher
    container.querySelector('#reg-interval-select')?.addEventListener('change', (e) => {
      local.cfg.autoIntervalSec = Number(e.target.value || 0);
      writeRegConfig(local.cfg);
      startScheduler();
      showToast(
        local.cfg.autoIntervalSec
          ? `ตั้งค่ารีเฟรชอัตโนมัติทุก ${local.cfg.autoIntervalSec / 60} นาทีแล้ว`
          : 'ปิดการรีเฟรชอัตโนมัติแล้ว'
      );
    });

    container.querySelector('#reg-btn-sync')?.addEventListener('click', () => {
      syncNow({ silent: false, forceRefresh: true });
    });

    container.querySelector('#reg-btn-config')?.addEventListener('click', openConfigDialog);
    container.querySelector('#reg-btn-open-cfg-banner')?.addEventListener('click', openConfigDialog);

    container.querySelector('#reg-btn-jump-source')?.addEventListener('click', () => {
      activateTab('source', true);
    });

    const togglePreview = () => {
      local.previewMode = !local.previewMode;
      render();
    };
    container.querySelector('#reg-btn-toggle-preview')?.addEventListener('click', togglePreview);
    container.querySelector('#reg-btn-preview-switch')?.addEventListener('click', togglePreview);
    container.querySelector('#reg-btn-exit-preview')?.addEventListener('click', () => {
      local.previewMode = false;
      render();
    });

    // Filters
    container.querySelector('#reg-filter-district')?.addEventListener('change', (e) => {
      local.districtFilter = e.target.value || 'ALL';
      render();
    });
    container.querySelector('#reg-filter-level')?.addEventListener('change', (e) => {
      local.levelFilter = e.target.value || 'ALL';
      render();
    });
    container.querySelector('#reg-filter-search')?.addEventListener('input', (e) => {
      local.searchQuery = e.target.value || '';
      const pos = e.target.selectionStart;
      render();
      const restored = container.querySelector('#reg-filter-search');
      if (restored) {
        restored.focus();
        try { restored.setSelectionRange(pos, pos); } catch {}
      }
    });
    container.querySelector('#reg-btn-clear-filter')?.addEventListener('click', () => {
      local.districtFilter = 'ALL';
      local.levelFilter = 'ALL';
      local.searchQuery = '';
      render();
    });

    // Tabs (click + keyboard ArrowLeft/ArrowRight/Home/End + beforematch)
    const tabBtns = [...container.querySelectorAll('[data-reg-tab]')];
    tabBtns.forEach((btn, idx) => {
      btn.addEventListener('click', () => activateTab(btn.dataset.regTab));
      btn.addEventListener('keydown', (e) => {
        let nextIdx = -1;
        if (e.key === 'ArrowRight') nextIdx = (idx + 1) % tabBtns.length;
        else if (e.key === 'ArrowLeft') nextIdx = (idx - 1 + tabBtns.length) % tabBtns.length;
        else if (e.key === 'Home') nextIdx = 0;
        else if (e.key === 'End') nextIdx = tabBtns.length - 1;
        if (nextIdx >= 0) {
          e.preventDefault();
          activateTab(tabBtns[nextIdx].dataset.regTab, true);
        }
      });
    });

    container.querySelectorAll('[data-reg-panel]').forEach((panel) => {
      panel.addEventListener('beforematch', () => {
        activateTab(panel.dataset.regPanel);
      });
    });

    // District drilldown link inside district table
    container.querySelectorAll('[data-pick-district]').forEach((btn) => {
      btn.addEventListener('click', () => {
        local.districtFilter = btn.dataset.pickDistrict || 'ALL';
        local.activeTab = 'facilities';
        render();
      });
    });

    // Sortable tables
    wireSortableTable(
      container.querySelector('#reg-table-districts'),
      container.querySelector('#reg-dist-sort-status')
    );
    wireSortableTable(
      container.querySelector('#reg-table-facilities'),
      container.querySelector('#reg-fac-sort-status')
    );

    // CSV exports
    container.querySelector('#reg-btn-export-dist')?.addEventListener('click', () => {
      const headers = ['อันดับ', 'รหัสอำเภอ', 'อำเภอ', 'ประชากร DOPA', 'หน่วยบริการมีผู้ลงทะเบียน', 'หน่วยบริการทั้งหมด', 'ผู้ลงทะเบียน(คน)', 'เป้าหมาย(คน)', 'ร้อยละเป้าหมาย', 'อัตราต่อ1000ประชากร', 'ยืนยันนัดหมาย(คน)'];
      const rows = model.filteredDistricts.map((d) => [
        d.rank, d.code, d.th, d.population, d.activeFacilityCount, d.facilityTotal,
        d.registered, d.target, d.coverageTargetPct.toFixed(2), d.ratePer1k.toFixed(2), d.confirmed,
      ]);
      downloadCsv(`phetchabun-registration-districts-${getThaiDateStr()}.csv`, headers, rows);
      showToast('ส่งออกไฟล์ CSV รายอำเภอเรียบร้อย');
    });

    container.querySelector('#reg-btn-export-fac')?.addEventListener('click', () => {
      const headers = ['HCODE_5', 'HCODE_9', 'ชื่อหน่วยบริการ', 'ระดับ', 'อำเภอ', 'ตำบล', 'ผู้ลงทะเบียน(คน)', 'ยืนยันนัดหมาย(คน)', 'เป้าหมาย(คน)'];
      const rows = model.filteredFacilities.map((f) => [
        f.hcode, f.hcode9, f.name_th, f.levelGroup, f.district_th, f.subdistrict_th,
        f.registered, f.confirmed, f.target,
      ]);
      downloadCsv(`phetchabun-registration-facilities-${getThaiDateStr()}.csv`, headers, rows);
      showToast('ส่งออกไฟล์ CSV รายหน่วยบริการเรียบร้อย');
    });

    // Reload iframe
    container.querySelector('#reg-btn-reload-iframe')?.addEventListener('click', () => {
      const iframe = container.querySelector('#reg-live-iframe');
      if (iframe) iframe.src = SOURCE_URL;
    });
  }

  // Auto-refresh when returning to visible tab if stale
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && local.mounted && local.cfg.autoIntervalSec > 0 && local.secondsLeft <= 5) {
      syncNow({ silent: true, forceRefresh: false });
    }
  });

  return {
    render() {
      local.mounted = true;
      render();
      if (!local.timerId) startScheduler();
      if (!local.initialSyncDone) {
        local.initialSyncDone = true;
        // Kick off automatic sync on first open
        syncNow({ silent: true, forceRefresh: false });
      }
    },
    syncNow,
    openConfigDialog,
    destroy() {
      local.mounted = false;
      stopScheduler();
      destroyCharts();
    },
  };
}
