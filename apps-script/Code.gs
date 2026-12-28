/**
 * ============================================================================
 * ศูนย์ข้อมูลข่าวสารสถิติสาธารณสุขจังหวัดเพชรบูรณ์ (PHIC — Province Code: 67)
 * Phetchabun Provincial Public Health Information Center — Backend API
 * Google Apps Script bound to Google Sheets Database (17 Tabs)
 * ============================================================================
 *
 * รองรับแหล่งข้อมูลครบทั้ง 6 แหล่ง:
 * 1. MoPH Open Data API (POST https://opendata.moph.go.th/api/report_data)
 * 2. รายงานสถิติและทรัพยากรสาธารณสุข กองยุทธศาสตร์และแผนงาน สป.สธ. (T-1.5..T-7.2)
 * 3. กบรส. ข้อมูลเตียงและหน่วยบริการสุขภาพ (HealthFacilities)
 * 4. ระบบข้อมูลกลุ่มงานพัฒนายุทธศาสตร์สาธารณสุข จ.เพชรบูรณ์ — สถานการณ์สุขภาพ/ระบาดวิทยา/ตัวชี้วัด (ไม่รวมงบประมาณและโครงการ)
 * 5. ข้อมูลนำเข้าเอง เพิ่ม/ลบ/แก้ไขรายงาน + นำเข้า CSV (CustomReports & Bulk Import)
 * 6. สำนักทะเบียนราษฎร์ กระทรวงมหาดไทย (DOPA_Population + GeoMaster 11 อำเภอ 117 ตำบล)
 *
 * สิทธิ์ผู้ใช้งาน (Role-Based Access Control):
 * - superadmin / admin (ผู้ดูแลระบบ): จัดการข้อมูลทั้งหมด + จัดการผู้ใช้งานและสิทธิ์ + ตั้งค่าระบบ
 * - data_manager (ผู้จัดการข้อมูล): จัดการข้อมูลสถิติทุกตาราง + รายงานนำเข้าเอง + นำเข้า CSV + ซิงค์ OpenData + เปลี่ยนรหัสผ่านตนเอง
 */

const SPREADSHEET_ID = '1MLGWc_eOe6D4ZyxoXHBdM71wIC7XcQjonGbqg7SmXM0';
const PROVINCE_CODE = '67';
const TIMEZONE = 'Asia/Bangkok';
const PASSWORD_SALT = 'pbh-stats-v1:';
const SESSION_TTL_SECONDS = 21600; // 6 hours
const MOPH_OPENDATA_ENDPOINT = 'https://opendata.moph.go.th/api/report_data';
const PBHSI_API_URL = 'https://script.google.com/macros/s/AKfycbyOBVyHlz5cEl0oo7PdJw1q0frhR5tXdbjrdqN5i_LKVPu8iCK3u4LSxaUyFm6YQhBp/exec?api=getData';
const HCODE_DASHBOARD_URL = 'https://hcode.moph.go.th/dashboard/';
const DOCTOR_ASSIST_DASHBOARD_URL = 'https://doctor-assist.moph.go.th/dashboard/health-check';

const PHETCHABUN_DISTRICTS_ = {
  '6701': 'อำเภอเมืองเพชรบูรณ์',
  '6702': 'อำเภอชนแดน',
  '6703': 'อำเภอหล่มสัก',
  '6704': 'อำเภอหล่มเก่า',
  '6705': 'อำเภอวิเชียรบุรี',
  '6706': 'อำเภอศรีเทพ',
  '6707': 'อำเภอหนองไผ่',
  '6708': 'อำเภอบึงสามพัน',
  '6709': 'อำเภอน้ำหนาว',
  '6710': 'อำเภอวังโป่ง',
  '6711': 'อำเภอเขาค้อ',
};

function nowThaiIso_() {
  return Utilities.formatDate(new Date(), TIMEZONE, "yyyy-MM-dd'T'HH:mm:ss'+07:00'");
}

function nowThaiDisplay_() {
  return Utilities.formatDate(new Date(), TIMEZONE, 'yyyy-MM-dd HH:mm');
}

function todayThai_() {
  return Utilities.formatDate(new Date(), TIMEZONE, 'yyyy-MM-dd');
}

const TABLE_MAP = {
  population: 'Population',
  t1_5: 'T1_5_VitalStats',
  t5_3: 'T5_3_CausesOfDeath',
  t5_4: 'T5_4_HospitalsByType',
  t5_5: 'T5_5_FacilitiesByDistrict',
  t5_6: 'T5_6_PersonnelByDistrict',
  t7_2: 'T7_2_BirthsDeathsBySex',
  dataSources: 'DataSources',
  geoMaster: 'GeoMaster',
  healthFacilities: 'HealthFacilities',
  hdcKpis: 'HDC_KPIs',
  dopaPopulation: 'DOPA_Population',
  customReports: 'CustomReports',
};

const VALID_ROLES = {
  superadmin: true,
  admin: true,
  data_manager: true,
};

function isAdminRole_(role) {
  const r = String(role || '').trim().toLowerCase();
  return r === 'superadmin' || r === 'admin';
}

function canEditData_(role) {
  const r = String(role || '').trim().toLowerCase();
  return r === 'superadmin' || r === 'admin' || r === 'data_manager';
}

function getSpreadsheet_() {
  try {
    const active = SpreadsheetApp.getActiveSpreadsheet();
    if (active) return active;
  } catch (e) {}
  return SpreadsheetApp.openById(SPREADSHEET_ID);
}

function jsonResponse_(payload) {
  return ContentService
    .createTextOutput(JSON.stringify(payload))
    .setMimeType(ContentService.MimeType.JSON);
}

function sha256Hex_(text) {
  const bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, text, Utilities.Charset.UTF_8);
  return bytes.map(function (b) {
    const v = b < 0 ? b + 256 : b;
    return (v < 16 ? '0' : '') + v.toString(16);
  }).join('');
}

function sheetToObjects_(sheet) {
  if (!sheet) return [];
  const values = sheet.getDataRange().getValues();
  if (values.length < 2) return [];
  const headers = values[0].map(function (h) { return String(h).trim(); });
  const rows = [];
  for (let i = 1; i < values.length; i++) {
    const row = values[i];
    const isEmpty = row.every(function (cell) { return cell === '' || cell === null || cell === undefined; });
    if (isEmpty) continue;
    const obj = {};
    for (let c = 0; c < headers.length; c++) {
      let val = row[c];
      if (val === 'TRUE') val = true;
      else if (val === 'FALSE') val = false;
      obj[headers[c]] = val;
    }
    rows.push(obj);
  }
  return rows;
}

function ensureAdminUsersColumns_(sheet) {
  const headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0].map(function (h) {
    return String(h).trim();
  });
  const required = ['username', 'display_name', 'role', 'password_sha256', 'active', 'created_at', 'department', 'updated_at'];
  let changed = false;
  required.forEach(function (col) {
    if (headers.indexOf(col) === -1) {
      headers.push(col);
      sheet.getRange(1, headers.length).setValue(col);
      changed = true;
    }
  });
  if (changed) SpreadsheetApp.flush();
  return headers;
}

function getConfigMap_(ss) {
  const rows = sheetToObjects_(ss.getSheetByName('Config'));
  const cfg = {};
  rows.forEach(function (r) {
    if (r.key) cfg[String(r.key)] = r.value;
  });
  return cfg;
}

function setConfigValue_(ss, key, value) {
  const sheet = ss.getSheetByName('Config');
  if (!sheet) return;
  const data = sheet.getDataRange().getValues();
  for (let i = 1; i < data.length; i++) {
    if (String(data[i][0]) === String(key)) {
      sheet.getRange(i + 1, 2).setValue(value);
      return;
    }
  }
  sheet.appendRow([key, value, '']);
}

function appendAudit_(ss, username, action, tableName, recordId, summary) {
  const sheet = ss.getSheetByName('AuditLog');
  if (!sheet) return;
  sheet.appendRow([
    nowThaiIso_(),
    username || 'admin',
    action,
    tableName,
    recordId || '',
    summary || '',
  ]);
}

function appendSyncLog_(ss, sourceId, sourceName, endpoint, yearBe, status, rowsFetched, message) {
  const sheet = ss.getSheetByName('SyncLog');
  if (!sheet) return;
  sheet.appendRow([
    nowThaiIso_(),
    sourceId || '',
    sourceName || '',
    endpoint || '',
    yearBe || '',
    status || 'INFO',
    rowsFetched || 0,
    message || '',
  ]);
}

function updateDataSourceTimestamp_(ss, sourceId, status) {
  const sheet = ss.getSheetByName('DataSources');
  if (!sheet) return;
  const values = sheet.getDataRange().getValues();
  const headers = values[0].map(function (h) { return String(h).trim(); });
  const idIdx = headers.indexOf('id');
  const statusIdx = headers.indexOf('status');
  const syncIdx = headers.indexOf('last_synced_at');
  const today = Utilities.formatDate(new Date(), 'Asia/Bangkok', 'yyyy-MM-dd HH:mm');
  for (let i = 1; i < values.length; i++) {
    if (String(values[i][idIdx]) === String(sourceId)) {
      if (statusIdx >= 0 && status) sheet.getRange(i + 1, statusIdx + 1).setValue(status);
      if (syncIdx >= 0) sheet.getRange(i + 1, syncIdx + 1).setValue(today);
      break;
    }
  }
}

function verifyToken_(token) {
  if (!token) return null;
  const raw = CacheService.getScriptCache().get('session:' + token);
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch (e) {
    return null;
  }
}

function getLatestProvincePop_(ss) {
  const rows = sheetToObjects_(ss.getSheetByName('Population'));
  if (!rows.length) return 955473;
  rows.sort(function (a, b) { return Number(b.year_be || 0) - Number(a.year_be || 0); });
  return Number(rows[0].total) || 955473;
}

/**
 * Fetch paginated JSON rows from MoPH Open Data API (POST /api/report_data)
 * Safe against empty/error responses (never overwrites existing data on failure).
 */
function fetchMophOpenDataTable_(tableName, fiscalYear, provinceCode) {
  const allRows = [];
  let offset = 0;
  const limit = 1000;
  let guard = 0;

  while (guard < 25) {
    guard++;
    const payload = {
      tableName: String(tableName),
      year: String(fiscalYear),
      province: String(provinceCode || PROVINCE_CODE),
      type: 'json',
      limit: limit,
      offset: offset,
    };

    const res = UrlFetchApp.fetch(MOPH_OPENDATA_ENDPOINT, {
      method: 'post',
      contentType: 'application/json',
      payload: JSON.stringify(payload),
      muteHttpExceptions: true,
    });

    const code = res.getResponseCode();
    if (code < 200 || code >= 300) {
      throw new Error('MoPH Open Data HTTP ' + code + ' for table ' + tableName);
    }

    const parsed = JSON.parse(res.getContentText());
    const batch = Array.isArray(parsed)
      ? parsed
      : (Array.isArray(parsed.data) ? parsed.data : (Array.isArray(parsed.rows) ? parsed.rows : []));

    if (!batch.length) break;
    for (let i = 0; i < batch.length; i++) {
      allRows.push(batch[i]);
    }
    if (batch.length < limit) break;
    offset += limit;
    Utilities.sleep(350);
  }

  return allRows;
}

/**
 * Sync one Strategic Health Indicator from MoPH Open Data into HDC_KPIs sheet.
 * Supports real Phetchabun Strategic Group tables:
 * - s_dm_control, s_ht_control (ratio %)
 * - s_dm_incidence, s_ht_incidence (rate per 100,000)
 * - s_pm25_disease (sum r* columns / province pop * 100,000)
 * - s_aged10 (elderly ADL assessment %)
 * - s_person_pyramid (population total)
 */
function syncOneHdcKpi_(ss, kpiRow, fiscalYear) {
  const tableName = String(kpiRow.hdc_table_name || '').trim();
  if (!tableName || tableName.indexOf('manual') === 0) {
    return { skipped: true, reason: 'Manual / Imported Indicator' };
  }

  const rows = fetchMophOpenDataTable_(tableName, fiscalYear || kpiRow.fiscal_year || 2569, PROVINCE_CODE);
  if (!rows.length) {
    return { fetched: 0, message: 'API คืนค่าว่าง 0 แถว (คงข้อมูลเดิมไว้)' };
  }

  let targetSum = 0;
  let resultSum = 0;
  let computedVal = '';
  let statusText = 'ซิงค์แล้ว';
  const targetPct = kpiRow.target_pct !== '' && kpiRow.target_pct !== null && kpiRow.target_pct !== undefined
    ? Number(kpiRow.target_pct)
    : null;

  if (tableName === 's_person_pyramid') {
    rows.forEach(function (r) {
      const m = Number(r.male || 0) || 0;
      const f = Number(r.female || 0) || 0;
      const t = Number(r.total || (m + f) || 0) || 0;
      resultSum += t;
    });
    targetSum = resultSum;
    computedVal = resultSum;
    statusText = 'ซิงค์แล้ว';
  } else if (tableName === 's_pm25_disease') {
    rows.forEach(function (r) {
      Object.keys(r).forEach(function (k) {
        if (/^r\d/i.test(k)) {
          resultSum += Number(r[k] || 0) || 0;
        }
      });
    });
    targetSum = getLatestProvincePop_(ss);
    computedVal = targetSum > 0 ? Math.round((resultSum * 10000000) / targetSum) / 100 : '';
    statusText = 'ซิงค์แล้ว';
  } else if (tableName === 's_dm_incidence' || tableName === 's_ht_incidence') {
    rows.forEach(function (r) {
      targetSum += Number(r.target || r.b_year_target || r.pop || 0) || 0;
      resultSum += Number(r.result || r.num || r.value || 0) || 0;
    });
    if (!targetSum) targetSum = getLatestProvincePop_(ss);
    computedVal = targetSum > 0 ? Math.round((resultSum * 10000000) / targetSum) / 100 : '';
    statusText = 'ซิงค์แล้ว';
  } else if (tableName === 's_aged10') {
    rows.forEach(function (r) {
      targetSum += Number(r.target || r.pop || 0) || 0;
      const assessed = Number(r.result || 0) || (
        (Number(r.result11 || 0) || 0) +
        (Number(r.result12 || 0) || 0) +
        (Number(r.result13 || 0) || 0) +
        (Number(r.result1 || 0) || 0) +
        (Number(r.result2 || 0) || 0) +
        (Number(r.result3 || 0) || 0)
      );
      resultSum += assessed;
    });
    computedVal = targetSum > 0 ? Math.round((resultSum * 10000) / targetSum) / 100 : '';
    if (computedVal !== '' && targetPct !== null && targetPct > 0) {
      statusText = computedVal >= targetPct ? 'ผ่านเกณฑ์' : 'ต่ำกว่าเกณฑ์';
    }
  } else {
    rows.forEach(function (r) {
      targetSum += Number(r.target || r.b_year_target || r.denom || r.pop || 0) || 0;
      resultSum += Number(r.result || r.num || r.value || r.result1 || 0) || 0;
    });
    computedVal = targetSum > 0 ? Math.round((resultSum * 10000) / targetSum) / 100 : '';
    if (computedVal !== '' && targetPct !== null && targetPct > 0) {
      statusText = computedVal >= targetPct ? 'ผ่านเกณฑ์' : 'ต่ำกว่าเกณฑ์';
    }
  }

  const sheet = ss.getSheetByName('HDC_KPIs');
  const values = sheet.getDataRange().getValues();
  const headers = values[0].map(function (h) { return String(h).trim(); });
  const idIdx = headers.indexOf('id');
  const nowStr = Utilities.formatDate(new Date(), 'Asia/Bangkok', 'yyyy-MM-dd HH:mm');

  for (let i = 1; i < values.length; i++) {
    if (String(values[i][idIdx]) === String(kpiRow.id)) {
      const updates = {
        target_pop: targetSum || kpiRow.target_pop,
        result_pop: resultSum || kpiRow.result_pop,
        result_pct: computedVal,
        status: statusText,
        last_synced: nowStr,
      };
      Object.keys(updates).forEach(function (k) {
        const cIdx = headers.indexOf(k);
        if (cIdx >= 0) sheet.getRange(i + 1, cIdx + 1).setValue(updates[k]);
      });
      break;
    }
  }
  SpreadsheetApp.flush();

  return { fetched: rows.length, targetSum: targetSum, resultSum: resultSum, value: computedVal, status: statusText };
}

/**
 * Scheduled Daily Sync (install via setupDailyAutoSyncTrigger)
 */
function runScheduledOpenDataSync() {
  const ss = getSpreadsheet_();
  const kpis = sheetToObjects_(ss.getSheetByName('HDC_KPIs'));
  let totalRows = 0;
  let okCount = 0;

  kpis.forEach(function (kpi) {
    try {
      const res = syncOneHdcKpi_(ss, kpi, kpi.fiscal_year || 2569);
      if (!res.skipped) {
        totalRows += res.fetched || 0;
        if ((res.fetched || 0) > 0) okCount++;
      }
    } catch (err) {
      appendSyncLog_(ss, 'src-01', 'MoPH Open Data', kpi.hdc_table_name, kpi.fiscal_year, 'ERROR', 0, String(err.message || err));
    }
  });

  updateDataSourceTimestamp_(ss, 'src-01', okCount > 0 ? 'synced' : 'ready');
  updateDataSourceTimestamp_(ss, 'src-04', okCount > 0 ? 'synced' : 'ready');
  appendSyncLog_(ss, 'src-01', 'MoPH Open Data / กลุ่มงานยุทธศาสตร์ (Auto 06:00)', MOPH_OPENDATA_ENDPOINT, 2569, okCount > 0 ? 'SUCCESS' : 'WARNING', totalRows, 'ซิงค์สำเร็จ ' + okCount + ' ตัวชี้วัด');
  SpreadsheetApp.flush();
}

function setupDailyAutoSyncTrigger() {
  const triggers = ScriptApp.getProjectTriggers();
  triggers.forEach(function (t) {
    if (t.getHandlerFunction() === 'runScheduledOpenDataSync') ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('runScheduledOpenDataSync')
    .timeBased()
    .atHour(6)
    .everyDays(1)
    .inTimezone('Asia/Bangkok')
    .create();
}

/**
 * Fetch ONLY health & demographics tables from Strategic Planning Group (PB-HSI ?api=getData).
 * Strictly excludes budget (BUDGET/BUDGET_2570/DEPT_CEILINGS), projects/plans (PLAN/PLAN_2570), and USER_AUTH.
 */
function fetchPbhsiHealthOnly_() {
  const res = UrlFetchApp.fetch(PBHSI_API_URL, {
    method: 'get',
    muteHttpExceptions: true,
    followRedirects: true,
    headers: { 'Accept': 'application/json' },
  });
  const code = res.getResponseCode();
  if (code < 200 || code >= 300) {
    throw new Error('ไม่สามารถเชื่อมต่อระบบกลุ่มงานพัฒนายุทธศาสตร์ฯ (HTTP ' + code + ')');
  }
  const text = (res.getContentText() || '').trim();
  if (!text || text[0] !== '{') {
    throw new Error('ระบบกลุ่มงานพัฒนายุทธศาสตร์ฯ ไม่ได้ส่งข้อมูล JSON กลับมา');
  }
  const raw = JSON.parse(text);
  return {
    demographics: Array.isArray(raw.HEALTH_DEMOGRAPHICS) ? raw.HEALTH_DEMOGRAPHICS : (Array.isArray(raw.DEMOGRAPHICS) ? raw.DEMOGRAPHICS : []),
    epidemiology: Array.isArray(raw.HEALTH_EPIDEMIOLOGY) ? raw.HEALTH_EPIDEMIOLOGY : (Array.isArray(raw.EPIDEMIOLOGY) ? raw.EPIDEMIOLOGY : []),
    causes: Array.isArray(raw.HEALTH_CAUSES) ? raw.HEALTH_CAUSES : [],
  };
}

const PYRAMID_BAND_KEYS_ = [
  '00_04', '05_09', '10_14', '15_19', '20_24',
  '25_29', '30_34', '35_39', '40_44', '45_49',
  '50_54', '55_59', '60_64', '65_69', '70_74',
  '75_79', '80_up',
];

function sumSexFromDemoRow_(row, prefix) {
  let s = 0;
  for (let i = 0; i < PYRAMID_BAND_KEYS_.length; i++) {
    s += Number(row[prefix + PYRAMID_BAND_KEYS_[i]] || 0) || 0;
  }
  return s;
}

/**
 * Sync Phetchabun DOPA 11-district population (and provincial total) from PB-HSI HEALTH_DEMOGRAPHICS
 * into DOPA_Population sheet. Safe: never overwrites existing data on error.
 */
function syncDopaPopulation_(ss, yearBe, monthNum, includeSubdistricts, dryRun) {
  const yr = Number(yearBe) || 2569;
  const mo = Math.min(12, Math.max(1, Number(monthNum) || 12));
  const payload = fetchPbhsiHealthOnly_();
  const demoRows = payload.demographics || [];

  const dopaRows = demoRows.filter(function (r) {
    const src = String(r.data_source || '').trim().toUpperCase();
    const dCode = String(r.district_id || '').trim();
    return String(r.fiscal_year || '').trim() === String(yr) &&
      src === 'DOPA' &&
      Boolean(PHETCHABUN_DISTRICTS_[dCode]);
  });

  if (!dopaRows.length) {
    const availYears = [];
    demoRows.forEach(function (r) {
      if (String(r.data_source || '').trim().toUpperCase() === 'DOPA') {
        const y = String(r.fiscal_year || '').trim();
        if (y && availYears.indexOf(y) === -1) availYears.push(y);
      }
    });
    throw new Error('ไม่พบข้อมูล DOPA ปี ' + yr + ' ในระบบกลุ่มงานยุทธศาสตร์ฯ (ปีที่มีข้อมูล: ' + (availYears.join(', ') || 'ไม่มี') + ')');
  }

  let provMale = 0;
  let provFemale = 0;
  let provTotal = 0;
  const distRecords = [];
  const asOfDate = todayThai_();

  dopaRows.sort(function (a, b) {
    return String(a.district_id).localeCompare(String(b.district_id));
  });

  dopaRows.forEach(function (r) {
    const dCode = String(r.district_id).trim();
    const male = sumSexFromDemoRow_(r, 'm_');
    const female = sumSexFromDemoRow_(r, 'f_');
    const total = Number(r.total_pop || 0) || (male + female);
    provMale += male;
    provFemale += female;
    provTotal += total;
    distRecords.push({
      id: 'dopa-' + dCode + '-' + yr,
      year_be: yr,
      month: mo,
      geo_level: 'district',
      district_code: dCode,
      district_th: PHETCHABUN_DISTRICTS_[dCode],
      subdistrict_code: '',
      subdistrict_th: '',
      male: male || '',
      female: female || '',
      total: total,
      households: '',
      data_status: 'verified',
      as_of_date: asOfDate,
    });
  });

  const summary = {
    source: 'PB-HSI (กลุ่มงานพัฒนายุทธศาสตร์ฯ)',
    yymm: String(yr) + '/' + (mo < 10 ? '0' + mo : String(mo)),
    year_be: yr,
    month: mo,
    rawRowsCount: dopaRows.length,
    districtsMatched: distRecords.length,
    provinceMale: provMale,
    provinceFemale: provFemale,
    provinceTotal: provTotal,
    subdistrictsUpdated: 0,
    dryRun: Boolean(dryRun),
  };

  if (dryRun) return summary;

  const recordsToUpsert = [
    {
      id: 'dopa-6700-' + yr,
      year_be: yr,
      month: mo,
      geo_level: 'province',
      district_code: '6700',
      district_th: 'จังหวัดเพชรบูรณ์ (รวมทั้งจังหวัด)',
      subdistrict_code: '',
      subdistrict_th: '',
      male: provMale || '',
      female: provFemale || '',
      total: provTotal,
      households: '',
      data_status: 'verified',
      as_of_date: asOfDate,
    },
  ].concat(distRecords);

  const sheet = ss.getSheetByName('DOPA_Population');
  const values = sheet.getDataRange().getValues();
  const headers = values[0].map(function (h) { return String(h).trim(); });
  const idIdx = headers.indexOf('id');
  const existingIdx = {};
  for (let i = 1; i < values.length; i++) {
    existingIdx[String(values[i][idIdx])] = i + 1;
  }

  const toAppend = [];
  let updatedCount = 0;
  recordsToUpsert.forEach(function (rec) {
    const rowArr = headers.map(function (h) {
      const v = rec[h];
      return v === undefined || v === null ? '' : v;
    });
    const exRow = existingIdx[String(rec.id)];
    if (exRow) {
      sheet.getRange(exRow, 1, 1, headers.length).setValues([rowArr]);
      updatedCount++;
    } else {
      toAppend.push(rowArr);
    }
  });
  if (toAppend.length) {
    sheet.getRange(sheet.getLastRow() + 1, 1, toAppend.length, headers.length).setValues(toAppend);
  }

  setConfigValue_(ss, 'lastUpdated', nowThaiDisplay_() + ' น. (ICT)');
  updateDataSourceTimestamp_(ss, 'src-04', 'synced');
  updateDataSourceTimestamp_(ss, 'src-06', 'synced');
  appendSyncLog_(
    ss,
    'src-06',
    'DOPA ผ่านระบบกลุ่มงานพัฒนายุทธศาสตร์ฯ (PB-HSI)',
    'PB-HSI ?api=getData (HEALTH_DEMOGRAPHICS)',
    yr,
    'SUCCESS',
    recordsToUpsert.length,
    'ซิงค์ DOPA ปี ' + yr + ' ครบจังหวัด + ' + distRecords.length + ' อำเภอ (รวม ' + provTotal + ' คน)'
  );
  SpreadsheetApp.flush();

  summary.inserted = toAppend.length;
  summary.updated = updatedCount;
  summary.totalSaved = recordsToUpsert.length;
  return summary;
}

function mapFacilityTypeFromHcode_(rawType, nameTh) {
  const t = String(rawType || '').trim();
  const n = String(nameTh || '').trim();
  if (t.indexOf('สาธารณสุขจังหวัด') !== -1 || n.indexOf('สำนักงานสาธารณสุขจังหวัด') !== -1) {
    return { facility_type: 'สำนักงานสาธารณสุขจังหวัด', service_level: 'สสจ.', jurisdiction: 'กระทรวงสาธารณสุข' };
  }
  if (t.indexOf('สาธารณสุขอำเภอ') !== -1 || n.indexOf('สำนักงานสาธารณสุขอำเภอ') !== -1) {
    return { facility_type: 'สำนักงานสาธารณสุขอำเภอ', service_level: 'สสอ.', jurisdiction: 'กระทรวงสาธารณสุข' };
  }
  if (t === 'รพท.' || n.indexOf('โรงพยาบาลเพชรบูรณ์') !== -1 || n.indexOf('โรงพยาบาลหล่มสัก') !== -1 || n.indexOf('โรงพยาบาลวิเชียรบุรี') !== -1) {
    return { facility_type: 'โรงพยาบาลทั่วไป', service_level: n.indexOf('เพชรบูรณ์') !== -1 ? 'S' : 'M1', jurisdiction: 'กระทรวงสาธารณสุข' };
  }
  if (t === 'รพช.' || (n.indexOf('โรงพยาบาล') === 0 && n.indexOf('ส่งเสริมสุขภาพตำบล') === -1 && n.indexOf('ค่าย') === -1)) {
    return { facility_type: 'โรงพยาบาลชุมชน', service_level: 'F2', jurisdiction: 'กระทรวงสาธารณสุข' };
  }
  if (t === 'สอน.' || n.indexOf('สถานีอนามัยเฉลิมพระเกียรติ') !== -1) {
    return { facility_type: 'สอน.', service_level: 'สอน.', jurisdiction: 'อบจ.เพชรบูรณ์ / สธ.' };
  }
  if (t === 'สสช.' || n.indexOf('สถานบริการสาธารณสุขชุมชน') !== -1) {
    return { facility_type: 'สสช.', service_level: 'สสช.', jurisdiction: 'กระทรวงสาธารณสุข / อปท.' };
  }
  if (t === 'รพ.สต.' || n.indexOf('ส่งเสริมสุขภาพตำบล') !== -1 || n.indexOf('รพ.สต.') !== -1) {
    return { facility_type: 'รพ.สต.', service_level: 'ปฐมภูมิ', jurisdiction: 'อบจ.เพชรบูรณ์ / สธ.' };
  }
  if (n.indexOf('ศูนย์สุขภาพชุมชน') !== -1 || n.indexOf('ศูนย์บริการสาธารณสุข') !== -1) {
    return { facility_type: 'ศูนย์บริการสาธารณสุข', service_level: 'ปฐมภูมิ', jurisdiction: 'กระทรวงสาธารณสุข / อปท.' };
  }
  return { facility_type: t || 'หน่วยบริการสุขภาพ', service_level: 'ปฐมภูมิ', jurisdiction: 'กระทรวงสาธารณสุข' };
}

function padHcode5_(hcode) {
  const raw = String(hcode || '').trim();
  if (/^\d{1,5}$/.test(raw)) return ('00000' + raw).slice(-5);
  return raw;
}

function deriveHcode9_(hcode5, facilityType, jurisdiction, explicitHcode9) {
  const explicit = String(explicitHcode9 || '').trim().toUpperCase();
  if (/^[A-Z]{2}\d{7}$/.test(explicit)) return explicit;
  const raw5 = padHcode5_(hcode5);
  if (/^[A-Z]{2}\d{7}$/.test(raw5.toUpperCase())) return raw5.toUpperCase();
  if (!/^\d{5}$/.test(raw5)) return explicit || '';

  const ft = String(facilityType || '');
  const jr = String(jurisdiction || '');
  let prefix = 'G';
  if (ft.indexOf('สาธารณสุขจังหวัด') !== -1 || ft.indexOf('สสจ') !== -1) prefix = 'A';
  else if (ft.indexOf('สาธารณสุขอำเภอ') !== -1 || ft.indexOf('สสอ') !== -1) prefix = 'B';
  else if (ft.indexOf('คลินิก') !== -1) prefix = 'C';
  else if (ft.indexOf('เอกชน') !== -1 || jr.indexOf('เอกชน') !== -1) prefix = 'H';
  else if (ft.indexOf('กระทรวงอื่น') !== -1 || jr.indexOf('กลาโหม') !== -1 || jr.indexOf('มหาดไทย') !== -1) prefix = 'F';
  else if (ft.indexOf('โรงพยาบาลทั่วไป') !== -1 || ft.indexOf('โรงพยาบาลชุมชน') !== -1 || ft.indexOf('โรงพยาบาลศูนย์') !== -1 || ft.indexOf('รพท') !== -1 || ft.indexOf('รพช') !== -1 || ft.indexOf('รพศ') !== -1) prefix = 'E';
  else if (ft.indexOf('รพ.สต') !== -1 || ft.indexOf('สอน.') !== -1 || ft.indexOf('สถานีอนามัยเฉลิมพระเกียรติ') !== -1 || ft.indexOf('ศูนย์บริการสาธารณสุข') !== -1 || ft.indexOf('สสช') !== -1 || ft.indexOf('ปฐมภูมิ') !== -1) prefix = 'G';
  else if (ft.indexOf('ศูนย์วิชาการ') !== -1) prefix = 'I';
  return prefix + 'A00' + raw5;
}

function ensureHealthFacilitiesColumns_(sheet) {
  const headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0].map(function (h) { return String(h).trim(); });
  if (headers.indexOf('hcode9') === -1) {
    const hcodePos = headers.indexOf('hcode');
    if (hcodePos >= 0) {
      sheet.insertColumnAfter(hcodePos + 1);
      sheet.getRange(1, hcodePos + 2).setValue('hcode9');
      headers.splice(hcodePos + 1, 0, 'hcode9');
    } else {
      sheet.getRange(1, headers.length + 1).setValue('hcode9');
      headers.push('hcode9');
    }
  }
  return headers;
}

function normalizeHcodeJsonRow_(r) {
  const hcode5 = String(r.hcode || r.hospcode || r.code5 || r.hcode5 || r.unit_id || r.code || '').trim();
  const hcode9Raw = String(r.hcode9 || r.code9 || r.new_code || r.hcode_9 || '').trim().toUpperCase();
  const code = hcode5 || hcode9Raw;
  const name = String(r.name_th || r.name || r.hname || r.hospname || r.unit_name || r.org_name || '').trim();
  if (!code || !name) return null;

  // Check province filter (only Phetchabun = 67)
  const prov = String(r.province_code || r.provcode || r.chwpart || r.changwat || r.province || '').trim();
  const distRaw = String(r.district_code || r.distcode || r.amphur_code || r.ampcode || '').trim();
  const subRaw = String(r.subdistrict_code || r.subdistrict_id || r.tambon_code || '').trim();
  if (prov && prov !== '67' && prov.indexOf('เพชรบูรณ์') === -1) return null;
  if (!prov && distRaw && distRaw.indexOf('67') !== 0) return null;

  let dCode = '';
  if (/^67\d{2}$/.test(distRaw)) dCode = distRaw;
  else if (/^67\d{4}$/.test(subRaw)) dCode = subRaw.slice(0, 4);
  else if (/^\d{2}$/.test(distRaw) && PHETCHABUN_DISTRICTS_['67' + distRaw]) dCode = '67' + distRaw;

  const distTh = PHETCHABUN_DISTRICTS_[dCode] || String(r.district_th || r.amphur || r.district || '').trim();
  const subTh = String(r.subdistrict_th || r.tambon || r.subdistrict || '').replace(/^ตำบล/, '').trim();
  const mapped = mapFacilityTypeFromHcode_(r.facility_type || r.unit_type || r.type || r.hostype, name);
  const fType = String(r.facility_type || mapped.facility_type);
  const juris = String(r.jurisdiction || r.affiliation || r.ministry || mapped.jurisdiction);
  const hcode9 = deriveHcode9_(hcode5, fType, juris, hcode9Raw);
  const beds = r.beds_framework !== undefined && r.beds_framework !== '' ? Number(r.beds_framework) : (r.beds !== undefined && r.beds !== '' ? Number(r.beds) : '');

  return {
    hcode: code,
    hcode9: hcode9,
    name_th: name,
    facility_type: fType,
    service_level: String(r.service_level || r.level || mapped.service_level),
    jurisdiction: juris,
    district_code: dCode,
    district_th: distTh,
    subdistrict_th: subTh,
    beds_framework: isNaN(beds) ? '' : beds,
    beds_actual: r.beds_actual !== undefined && r.beds_actual !== '' ? Number(r.beds_actual) : '',
    status: String(r.status || 'เปิดบริการ'),
    source_id: 'src-03',
    updated_year: Number(r.updated_year || 2569),
    notes: String(r.notes || 'นำเข้าจากระบบ HCODE สธ.'),
  };
}

/**
 * Sync HealthFacilities from either:
 * - mode='pbhsi': 174 official Phetchabun HCODE units (DIM_HEALTH_UNIT + DIM_SUBDISTRICT)
 * - mode='url': Direct JSON API endpoint from hcode.moph.go.th (with optional API token)
 * Preserves existing bed counts, service levels, and explicit 9-digit HCODEs for matched facilities!
 */
function syncHcodeFacilities_(ss, mode, apiUrl, apiToken, dryRun) {
  let incoming = [];
  let sourceLabel = '';

  if (mode === 'url') {
    const cleanUrl = String(apiUrl || '').trim();
    if (!cleanUrl || cleanUrl.indexOf('http') !== 0) {
      throw new Error('กรุณาระบุ URL ปลายทาง HCODE API ที่ถูกต้อง (ขึ้นต้นด้วย https://)');
    }
    const headers = { 'Accept': 'application/json', 'User-Agent': 'PHIC-Phetchabun/2.0' };
    if (apiToken) {
      const tk = String(apiToken).trim();
      headers['Authorization'] = tk.indexOf('Bearer ') === 0 ? tk : ('Bearer ' + tk);
      headers['x-api-key'] = tk;
    }
    const res = UrlFetchApp.fetch(cleanUrl, { method: 'get', headers: headers, muteHttpExceptions: true, followRedirects: true });
    const code = res.getResponseCode();
    const txt = (res.getContentText() || '').trim();
    if (code < 200 || code >= 300) {
      throw new Error('ปลายทาง HCODE ตอบกลับ HTTP ' + code + ' (หากเป็นเว็บ hcode.moph.go.th อาจติด Cloudflare สำหรับ IP ต่างประเทศ แนะนำใช้โหมดคัดลอกตาราง/วาง JSON จากหน้าเว็บแทน)');
    }
    if (!txt || (txt[0] !== '[' && txt[0] !== '{')) {
      throw new Error('ปลายทางไม่ได้ส่งข้อมูล JSON กลับมา (อาจติดหน้าป้องกัน Cloudflare)');
    }
    const parsed = JSON.parse(txt);
    const arr = Array.isArray(parsed) ? parsed : (parsed.data || parsed.rows || parsed.items || parsed.result || []);
    arr.forEach(function (r) {
      const norm = normalizeHcodeJsonRow_(r);
      if (norm) incoming.push(norm);
    });
    sourceLabel = 'HCODE API URL (' + cleanUrl.slice(0, 60) + ')';
  } else {
    // Default reliable mode: PB-HSI DIM_HEALTH_UNIT (174 official Phetchabun HCODE units)
    const res = UrlFetchApp.fetch(PBHSI_API_URL, { method: 'get', muteHttpExceptions: true, followRedirects: true });
    if (res.getResponseCode() < 200 || res.getResponseCode() >= 300) {
      throw new Error('ไม่สามารถเชื่อมต่อฐานทะเบียนหน่วยบริการ PB-HSI (HTTP ' + res.getResponseCode() + ')');
    }
    const raw = JSON.parse(res.getContentText());
    const units = Array.isArray(raw.DIM_HEALTH_UNIT) ? raw.DIM_HEALTH_UNIT : [];
    const subMap = {};
    (Array.isArray(raw.DIM_SUBDISTRICT) ? raw.DIM_SUBDISTRICT : []).forEach(function (s) {
      subMap[String(s.subdistrict_id || '').trim()] = s;
    });
    units.forEach(function (u) {
      const sub = subMap[String(u.subdistrict_id || '').trim()] || {};
      const dCode = String(sub.district_id || String(u.subdistrict_id || '').slice(0, 4)).trim();
      const mapped = mapFacilityTypeFromHcode_(u.unit_type, u.unit_name);
      const hc5 = String(u.unit_id || '').trim();
      incoming.push({
        hcode: hc5,
        hcode9: deriveHcode9_(hc5, mapped.facility_type, mapped.jurisdiction, u.hcode9 || u.code9),
        name_th: String(u.unit_name || '').trim(),
        facility_type: mapped.facility_type,
        service_level: mapped.service_level,
        jurisdiction: mapped.jurisdiction,
        district_code: dCode,
        district_th: PHETCHABUN_DISTRICTS_[dCode] || '',
        subdistrict_th: String(sub.subdistrict_name_th || '').replace(/^ตำบล/, '').trim(),
        beds_framework: '',
        beds_actual: '',
        status: 'เปิดบริการ',
        source_id: 'src-03',
        updated_year: 2569,
        notes: 'ซิงค์ทะเบียน HCODE จ.เพชรบูรณ์ (' + String(u.unit_type || '') + ' · รหัสตำบล ' + String(u.subdistrict_id || '') + ')',
      });
    });
    sourceLabel = 'HCODE ทะเบียนหน่วยบริการ จ.เพชรบูรณ์ (174 แห่ง)';
  }

  if (!incoming.length) {
    throw new Error('ไม่พบรายการหน่วยบริการในจังหวัดเพชรบูรณ์ (รหัส 67) จากแหล่งข้อมูลที่ระบุ');
  }

  if (dryRun) {
    return { mode: mode || 'pbhsi', source: sourceLabel, matchedCount: incoming.length, sample: incoming.slice(0, 3), dryRun: true };
  }

  const sheet = ss.getSheetByName('HealthFacilities');
  const headers = ensureHealthFacilitiesColumns_(sheet);
  const values = sheet.getDataRange().getValues();
  const hcodeIdx = headers.indexOf('hcode');
  const nameIdx = headers.indexOf('name_th');

  function facNameKey_(s) {
    return String(s || '')
      .replace(/โรงพยาบาลสมเด็จพระยุพราช/g, 'รพ')
      .replace(/โรงพยาบาลส่งเสริมสุขภาพตำบล/g, 'รพสต')
      .replace(/โรงพยาบาล/g, 'รพ')
      .replace(/รพ\.สต\./g, 'รพสต')
      .replace(/รพ\./g, 'รพ')
      .replace(/ศูนย์สุขภาพชุมชนเมือง|ศูนย์สุขภาพชุมชน/g, 'ศสม')
      .replace(/[\s().,\-]/g, '')
      .toLowerCase();
  }

  const existingRows = [];
  const existingByHcode = {};
  const existingByNameKey = {};
  for (let i = 1; i < values.length; i++) {
    const obj = {};
    for (let c = 0; c < headers.length; c++) obj[headers[c]] = values[i][c];
    const hc = String(values[i][hcodeIdx] || '').trim();
    const nm = String(values[i][nameIdx] || '').trim();
    const nk = facNameKey_(nm);
    const entry = { rowNum: i + 1, hcode: hc, nameKey: nk, obj: obj };
    existingRows.push(entry);
    if (hc && !existingByHcode[hc]) existingByHcode[hc] = entry;
    if (nk && !existingByNameKey[nk]) existingByNameKey[nk] = entry;
  }

  // Deterministic 3-pass non-overlapping match so shifted seed HCODEs never collide
  const usedRowNums = {};
  const matchedEntries = new Array(incoming.length);

  // Pass 1: exact HCODE + canonical name match
  incoming.forEach(function (rec, idx) {
    const entry = existingByHcode[rec.hcode];
    if (entry && !usedRowNums[entry.rowNum] && entry.nameKey === facNameKey_(rec.name_th)) {
      usedRowNums[entry.rowNum] = true;
      matchedEntries[idx] = entry;
    }
  });
  // Pass 2: canonical name match (migrates legacy seed HCODEs while keeping beds & service_level)
  incoming.forEach(function (rec, idx) {
    if (matchedEntries[idx]) return;
    const entry = existingByNameKey[facNameKey_(rec.name_th)];
    if (entry && !usedRowNums[entry.rowNum]) {
      usedRowNums[entry.rowNum] = true;
      matchedEntries[idx] = entry;
    }
  });
  // Pass 3: HCODE-only match for renamed units
  incoming.forEach(function (rec, idx) {
    if (matchedEntries[idx]) return;
    const entry = existingByHcode[rec.hcode];
    if (entry && !usedRowNums[entry.rowNum]) {
      usedRowNums[entry.rowNum] = true;
      matchedEntries[idx] = entry;
    }
  });

  const toAppend = [];
  let updatedCount = 0;
  incoming.forEach(function (rec, idx) {
    const match = matchedEntries[idx];
    if (match) {
      const keepRoyalName = String(match.obj.name_th || '').indexOf('สมเด็จพระยุพราช') !== -1 && rec.name_th.indexOf('สมเด็จพระยุพราช') === -1;
      const merged = Object.assign({}, match.obj, rec, {
        id: match.obj.id || ('fac-' + rec.hcode),
        hcode9: (mode === 'url' && rec.hcode9) ? rec.hcode9 : (match.obj.hcode9 || rec.hcode9),
        name_th: keepRoyalName ? match.obj.name_th : rec.name_th,
        beds_framework: rec.beds_framework !== '' ? rec.beds_framework : match.obj.beds_framework,
        beds_actual: rec.beds_actual !== '' ? rec.beds_actual : match.obj.beds_actual,
        service_level: match.obj.service_level && match.obj.service_level !== 'ปฐมภูมิ' ? match.obj.service_level : rec.service_level,
      });
      const rowArr = headers.map(function (h) { return merged[h] === undefined || merged[h] === null ? '' : merged[h]; });
      sheet.getRange(match.rowNum, 1, 1, headers.length).setValues([rowArr]);
      updatedCount++;
    } else {
      rec.id = 'fac-' + rec.hcode;
      const rowArr = headers.map(function (h) { return rec[h] === undefined || rec[h] === null ? '' : rec[h]; });
      toAppend.push(rowArr);
    }
  });

  if (toAppend.length) {
    sheet.getRange(sheet.getLastRow() + 1, 1, toAppend.length, headers.length).setValues(toAppend);
  }

  setConfigValue_(ss, 'lastUpdated', nowThaiDisplay_() + ' น. (ICT)');
  updateDataSourceTimestamp_(ss, 'src-03', 'synced');
  appendSyncLog_(ss, 'src-03', sourceLabel, mode === 'url' ? String(apiUrl) : HCODE_DASHBOARD_URL, 2569, 'SUCCESS', incoming.length, 'เพิ่มใหม่ ' + toAppend.length + ' / อัปเดต ' + updatedCount + ' หน่วยบริการ');
  SpreadsheetApp.flush();

  return { mode: mode || 'pbhsi', source: sourceLabel, matchedCount: incoming.length, inserted: toAppend.length, updated: updatedCount };
}

/* ==================== DOCTOR-ASSIST REGISTRATION PROXY & SNAPSHOT ==================== */

function isAllowedRegistrationHost_(urlStr) {
  const s = String(urlStr || '').trim();
  return /^https:\/\/([a-z0-9-]+\.)*moph\.go\.th(\/|$|\?)/i.test(s) ||
    /^https:\/\/script\.google\.com\/macros\/s\//i.test(s);
}

function ensureRegistrationSheet_(ss) {
  let sheet = ss.getSheetByName('HealthCheck_Registration');
  if (!sheet) {
    sheet = ss.insertSheet('HealthCheck_Registration');
    sheet.getRange(1, 1, 1, 6).setValues([[
      'id', 'updated_at', 'source_url', 'province_code', 'total_registered', 'snapshot_json'
    ]]);
    sheet.setFrozenRows(1);
    SpreadsheetApp.flush();
  }
  return sheet;
}

function readLatestRegistrationSnapshot_(ss) {
  const sheet = ss.getSheetByName('HealthCheck_Registration');
  if (!sheet || sheet.getLastRow() < 2) return null;
  const rows = sheetToObjects_(sheet);
  if (!rows.length) return null;
  const latest = rows[rows.length - 1];
  let parsed = null;
  try {
    parsed = latest.snapshot_json ? JSON.parse(String(latest.snapshot_json)) : null;
  } catch (e) {}
  return {
    updatedAt: latest.updated_at || '',
    sourceUrl: latest.source_url || DOCTOR_ASSIST_DASHBOARD_URL,
    provinceCode: String(latest.province_code || PROVINCE_CODE),
    totalRegistered: Number(latest.total_registered || 0),
    snapshot: parsed,
  };
}

function extractEmbeddedJsonFromHtml_(html, baseUrl) {
  const text = String(html || '');
  const extracted = [];
  const discoveredEndpoints = [];

  // 1) Next.js __NEXT_DATA__
  const nextMatch = text.match(/<script[^>]+id=["']__NEXT_DATA__["'][^>]*>([\s\S]*?)<\/script>/i);
  if (nextMatch && nextMatch[1]) {
    try { extracted.push({ kind: '__NEXT_DATA__', data: JSON.parse(nextMatch[1]) }); } catch (e) {}
  }

  // 2) Generic <script type="application/json">
  const appJsonRe = /<script[^>]+type=["']application\/json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let m;
  while ((m = appJsonRe.exec(text)) !== null) {
    if (m[1] && m[1].length < 500000) {
      try { extracted.push({ kind: 'application/json', data: JSON.parse(m[1]) }); } catch (e) {}
    }
  }

  // 3) Discover candidate API URLs referenced in HTML/inline scripts
  const urlRe = /(https:\/\/[a-z0-9.-]*moph\.go\.th\/[^\s"'<>\\)]*(?:api|dashboard|health-check|register|registration|summary|stats)[^\s"'<>\\)]*)/gi;
  while ((m = urlRe.exec(text)) !== null) {
    if (discoveredEndpoints.indexOf(m[1]) === -1 && discoveredEndpoints.length < 20) {
      discoveredEndpoints.push(m[1]);
    }
  }
  const relApiRe = /["'](\/api\/[a-zA-Z0-9_\-\/?=&.%]+)["']/g;
  while ((m = relApiRe.exec(text)) !== null) {
    const full = 'https://doctor-assist.moph.go.th' + m[1];
    if (discoveredEndpoints.indexOf(full) === -1 && discoveredEndpoints.length < 20) {
      discoveredEndpoints.push(full);
    }
  }

  return { extracted: extracted, discoveredEndpoints: discoveredEndpoints };
}

function fetchDoctorAssistRegistration_(ss, opts) {
  const cfg = getConfigMap_(ss);
  const targetUrl = String((opts && opts.url) || cfg.registrationApiUrl || DOCTOR_ASSIST_DASHBOARD_URL).trim();
  const method = String((opts && opts.method) || 'GET').toUpperCase() === 'POST' ? 'post' : 'get';
  const nocache = Boolean(opts && opts.nocache);
  const savedSnapshot = readLatestRegistrationSnapshot_(ss);

  if (!isAllowedRegistrationHost_(targetUrl)) {
    return {
      ok: false,
      error: 'อนุญาตเฉพาะโดเมน *.moph.go.th หรือ script.google.com เท่านั้น',
      savedSnapshot: savedSnapshot,
    };
  }

  const cacheKey = 'reg_live:' + sha256Hex_(method + ':' + targetUrl).slice(0, 24);
  if (!nocache) {
    try {
      const cached = CacheService.getScriptCache().get(cacheKey);
      if (cached) {
        const parsedCache = JSON.parse(cached);
        parsedCache.fromCache = true;
        parsedCache.savedSnapshot = savedSnapshot;
        return parsedCache;
      }
    } catch (e) {}
  }

  try {
    const fetchOpts = {
      method: method,
      muteHttpExceptions: true,
      followRedirects: true,
      headers: {
        'Accept': 'application/json, text/html;q=0.9, */*;q=0.8',
        'User-Agent': 'PHIC-Phetchabun-Dashboard/1.0 (+https://leechurun.github.io/phetchabun-health-stats/)',
      },
    };
    if (method === 'post' && opts && opts.payload) {
      fetchOpts.contentType = 'application/json';
      fetchOpts.payload = typeof opts.payload === 'string' ? opts.payload : JSON.stringify(opts.payload);
    }

    const resp = UrlFetchApp.fetch(targetUrl, fetchOpts);
    const statusCode = resp.getResponseCode();
    const headers = resp.getAllHeaders() || {};
    const contentType = String(headers['Content-Type'] || headers['content-type'] || '');
    const rawText = resp.getContentText('UTF-8') || '';

    let payloadType = 'text';
    let payload = null;
    let discoveredEndpoints = [];

    const trimmed = rawText.trim();
    if (contentType.indexOf('json') !== -1 || trimmed.startsWith('{') || trimmed.startsWith('[')) {
      try {
        payload = JSON.parse(trimmed);
        payloadType = 'json';
      } catch (e) {}
    }

    if (payloadType !== 'json' && (contentType.indexOf('html') !== -1 || trimmed.startsWith('<'))) {
      payloadType = 'html';
      const parsedHtml = extractEmbeddedJsonFromHtml_(rawText, targetUrl);
      discoveredEndpoints = parsedHtml.discoveredEndpoints;
      if (parsedHtml.extracted.length) {
        payload = parsedHtml.extracted;
        payloadType = 'html_embedded_json';
      }
    }

    const result = {
      ok: true,
      sourceUrl: targetUrl,
      statusCode: statusCode,
      contentType: contentType,
      payloadType: payloadType,
      payload: payload,
      discoveredEndpoints: discoveredEndpoints,
      fetchedAt: nowThaiIso_(),
      fromCache: false,
      savedSnapshot: savedSnapshot,
    };

    try {
      const serialized = JSON.stringify(result);
      if (serialized.length < 90000) {
        CacheService.getScriptCache().put(cacheKey, serialized, 60);
      }
    } catch (e) {}

    return result;
  } catch (err) {
    return {
      ok: true,
      fetchError: String(err && err.message ? err.message : err),
      sourceUrl: targetUrl,
      payloadType: 'error',
      payload: null,
      discoveredEndpoints: [],
      fetchedAt: nowThaiIso_(),
      savedSnapshot: savedSnapshot,
    };
  }
}

/**
 * Optional scheduled auto-sync trigger (every 15 minutes) for Registration Dashboard
 */
function setupRegistrationAutoSyncTrigger() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'runScheduledRegistrationSync') {
      ScriptApp.deleteTrigger(t);
    }
  });
  ScriptApp.newTrigger('runScheduledRegistrationSync')
    .timeBased()
    .everyMinutes(15)
    .create();
}

function runScheduledRegistrationSync() {
  const ss = getSpreadsheet_();
  const res = fetchDoctorAssistRegistration_(ss, { nocache: true });
  if (res && res.ok && res.payload) {
    const sheet = ensureRegistrationSheet_(ss);
    const serialized = JSON.stringify(res.payload);
    if (serialized.length < 48000) {
      sheet.appendRow([
        'reg-' + Date.now(),
        nowThaiIso_(),
        res.sourceUrl,
        PROVINCE_CODE,
        '',
        serialized,
      ]);
      setConfigValue_(ss, 'registrationLastSync', nowThaiDisplay_() + ' น. (ICT)');
      SpreadsheetApp.flush();
    }
  }
}

/**
 * HTTP GET handler: ?action=ping | ?action=getAll | ?action=getRegistrationLive
 */
function doGet(e) {
  try {
    const action = (e && e.parameter && e.parameter.action) ? String(e.parameter.action) : 'getAll';
    const ss = getSpreadsheet_();

    if (action === 'ping') {
      return jsonResponse_({
        ok: true,
        service: 'Phetchabun Provincial Health Information Center API (6-Source Hub · RBAC v2)',
        provinceCode: PROVINCE_CODE,
        spreadsheetName: ss.getName(),
        spreadsheetId: ss.getId(),
        timestamp: nowThaiIso_(),
      });
    }

    if (action === 'getRegistrationLive') {
      const targetUrl = (e && e.parameter && e.parameter.url) ? String(e.parameter.url) : '';
      const method = (e && e.parameter && e.parameter.method) ? String(e.parameter.method) : 'GET';
      const nocache = Boolean(e && e.parameter && String(e.parameter.nocache) === '1');
      return jsonResponse_(fetchDoctorAssistRegistration_(ss, {
        url: targetUrl,
        method: method,
        nocache: nocache,
      }));
    }

    if (action === 'getAll') {
      const auditRows = sheetToObjects_(ss.getSheetByName('AuditLog'));
      const syncRows = sheetToObjects_(ss.getSheetByName('SyncLog'));
      return jsonResponse_({
        ok: true,
        timestamp: nowThaiIso_(),
        data: {
          config: getConfigMap_(ss),
          population: sheetToObjects_(ss.getSheetByName('Population')),
          t1_5: sheetToObjects_(ss.getSheetByName('T1_5_VitalStats')),
          t5_3: sheetToObjects_(ss.getSheetByName('T5_3_CausesOfDeath')),
          t5_4: sheetToObjects_(ss.getSheetByName('T5_4_HospitalsByType')),
          t5_5: sheetToObjects_(ss.getSheetByName('T5_5_FacilitiesByDistrict')),
          t5_6: sheetToObjects_(ss.getSheetByName('T5_6_PersonnelByDistrict')),
          t7_2: sheetToObjects_(ss.getSheetByName('T7_2_BirthsDeathsBySex')),
          dataSources: sheetToObjects_(ss.getSheetByName('DataSources')),
          geoMaster: sheetToObjects_(ss.getSheetByName('GeoMaster')),
          healthFacilities: sheetToObjects_(ss.getSheetByName('HealthFacilities')),
          hdcKpis: sheetToObjects_(ss.getSheetByName('HDC_KPIs')),
          dopaPopulation: sheetToObjects_(ss.getSheetByName('DOPA_Population')),
          customReports: sheetToObjects_(ss.getSheetByName('CustomReports')),
          syncLog: syncRows.slice(-80).reverse(),
          auditLog: auditRows.slice(-100).reverse(),
        },
      });
    }

    return jsonResponse_({ ok: false, error: 'Unknown GET action: ' + action });
  } catch (err) {
    return jsonResponse_({ ok: false, error: String(err && err.message ? err.message : err) });
  }
}

/**
 * HTTP POST handler (text/plain JSON to avoid CORS preflight)
 */
function doPost(e) {
  const lock = LockService.getScriptLock();
  try {
    if (!e || !e.postData || !e.postData.contents) {
      return jsonResponse_({ ok: false, error: 'Empty POST body' });
    }
    const body = JSON.parse(e.postData.contents);
    const action = String(body.action || '');
    const ss = getSpreadsheet_();

    if (action === 'login') {
      const username = String(body.username || '').trim().toLowerCase();
      const password = String(body.password || '');
      const users = sheetToObjects_(ss.getSheetByName('AdminUsers'));
      const expectedHash = sha256Hex_(PASSWORD_SALT + password);
      const user = users.find(function (u) {
        return String(u.username || '').trim().toLowerCase() === username &&
          (u.active === true || String(u.active).toUpperCase() === 'TRUE') &&
          String(u.password_sha256 || '').trim() === expectedHash;
      });
      if (!user) {
        return jsonResponse_({ ok: false, error: 'ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง หรือบัญชีถูกระงับการใช้งาน' });
      }
      const cleanUsername = String(user.username).trim();
      const token = Utilities.getUuid() + '-' + sha256Hex_(cleanUsername + ':' + Date.now()).slice(0, 16);
      const session = {
        username: cleanUsername,
        display_name: user.display_name || cleanUsername,
        role: String(user.role || 'data_manager').trim().toLowerCase(),
        department: user.department || '',
      };
      CacheService.getScriptCache().put('session:' + token, JSON.stringify(session), SESSION_TTL_SECONDS);
      appendAudit_(ss, cleanUsername, 'LOGIN', 'AdminUsers', cleanUsername, 'เข้าสู่ระบบหลังบ้าน (' + session.role + ')');
      return jsonResponse_({ ok: true, token: token, user: session });
    }

    if (action === 'logout') {
      if (body.token) CacheService.getScriptCache().remove('session:' + String(body.token));
      return jsonResponse_({ ok: true });
    }

    const session = verifyToken_(body.token);
    if (!session) {
      return jsonResponse_({ ok: false, code: 'UNAUTHORIZED', error: 'เซสชันหมดอายุหรือไม่ตรงกับระบบฐานข้อมูล กรุณาเข้าสู่ระบบใหม่' });
    }

    lock.waitLock(20000);

    /* ==================== USER & ROLE MANAGEMENT (ADMIN ONLY) ==================== */
    if (action === 'listUsers') {
      if (!isAdminRole_(session.role)) {
        return jsonResponse_({ ok: false, code: 'FORBIDDEN', error: 'เฉพาะผู้ดูแลระบบ (Admin) เท่านั้นที่สามารถดูรายชื่อผู้ใช้งานได้' });
      }
      const sheet = ss.getSheetByName('AdminUsers');
      ensureAdminUsersColumns_(sheet);
      const users = sheetToObjects_(sheet).map(function (u) {
        return {
          username: String(u.username || '').trim(),
          display_name: String(u.display_name || '').trim(),
          role: String(u.role || 'data_manager').trim().toLowerCase(),
          department: String(u.department || '').trim(),
          active: u.active === true || String(u.active).toUpperCase() === 'TRUE',
          created_at: u.created_at || '',
          updated_at: u.updated_at || '',
        };
      });
      return jsonResponse_({ ok: true, users: users });
    }

    if (action === 'upsertUser') {
      if (!isAdminRole_(session.role)) {
        return jsonResponse_({ ok: false, code: 'FORBIDDEN', error: 'เฉพาะผู้ดูแลระบบ (Admin) เท่านั้นที่สามารถเพิ่มหรือแก้ไขสิทธิ์ผู้ใช้งานได้' });
      }
      const u = body.user || {};
      const username = String(u.username || '').trim().toLowerCase();
      const displayName = String(u.display_name || '').trim();
      const role = String(u.role || 'data_manager').trim().toLowerCase();
      const department = String(u.department || '').trim();
      const active = u.active !== false && String(u.active).toUpperCase() !== 'FALSE';
      const password = String(u.password || '');

      if (!/^[a-z0-9._-]{3,32}$/.test(username)) {
        return jsonResponse_({ ok: false, error: 'ชื่อผู้ใช้ต้องเป็นตัวอักษรภาษาอังกฤษ/ตัวเลข 3–32 ตัว (รองรับ . _ -)' });
      }
      if (!displayName) {
        return jsonResponse_({ ok: false, error: 'กรุณาระบุชื่อ-นามสกุล หรือชื่อที่แสดง' });
      }
      if (!VALID_ROLES[role]) {
        return jsonResponse_({ ok: false, error: 'สิทธิ์ผู้ใช้งานไม่ถูกต้อง (รองรับ admin / data_manager)' });
      }

      const sheet = ss.getSheetByName('AdminUsers');
      const headers = ensureAdminUsersColumns_(sheet);
      const values = sheet.getDataRange().getValues();
      const userIdx = headers.indexOf('username');
      const nameIdx = headers.indexOf('display_name');
      const roleIdx = headers.indexOf('role');
      const passIdx = headers.indexOf('password_sha256');
      const activeIdx = headers.indexOf('active');
      const createdIdx = headers.indexOf('created_at');
      const deptIdx = headers.indexOf('department');
      const updatedIdx = headers.indexOf('updated_at');

      let existingRow = -1;
      let activeAdminsCount = 0;
      let targetWasActiveAdmin = false;

      for (let i = 1; i < values.length; i++) {
        const rUser = String(values[i][userIdx] || '').trim().toLowerCase();
        const rRole = String(values[i][roleIdx] || '').trim().toLowerCase();
        const rActive = values[i][activeIdx] === true || String(values[i][activeIdx]).toUpperCase() === 'TRUE';
        if (rActive && isAdminRole_(rRole)) activeAdminsCount++;
        if (rUser === username) {
          existingRow = i + 1;
          if (rActive && isAdminRole_(rRole)) targetWasActiveAdmin = true;
        }
      }

      const nowIso = nowThaiIso_();

      if (existingRow > 0) {
        // Prevent locking out the last active admin
        const targetWillBeActiveAdmin = active && isAdminRole_(role);
        if (targetWasActiveAdmin && !targetWillBeActiveAdmin && activeAdminsCount <= 1) {
          return jsonResponse_({ ok: false, error: 'ไม่สามารถลดสิทธิ์หรือปิดการใช้งานผู้ดูแลระบบคนสุดท้ายของระบบได้' });
        }

        const currentRow = values[existingRow - 1].slice();
        while (currentRow.length < headers.length) currentRow.push('');
        currentRow[nameIdx] = displayName;
        currentRow[roleIdx] = role;
        currentRow[activeIdx] = active ? 'TRUE' : 'FALSE';
        if (deptIdx >= 0) currentRow[deptIdx] = department;
        if (updatedIdx >= 0) currentRow[updatedIdx] = nowIso;
        if (password) {
          if (password.length < 6) {
            return jsonResponse_({ ok: false, error: 'รหัสผ่านใหม่ต้องมีอย่างน้อย 6 ตัวอักษร' });
          }
          currentRow[passIdx] = sha256Hex_(PASSWORD_SALT + password);
        }
        sheet.getRange(existingRow, 1, 1, headers.length).setValues([currentRow]);
        SpreadsheetApp.flush();
        appendAudit_(ss, session.username, 'UPDATE_USER', 'AdminUsers', username, 'แก้ไขสิทธิ์ผู้ใช้งาน ' + username + ' → ' + role + (active ? ' (เปิดใช้)' : ' (ระงับ)'));
        return jsonResponse_({ ok: true, operation: 'UPDATE', username: username });
      } else {
        if (password.length < 6) {
          return jsonResponse_({ ok: false, error: 'กรุณากำหนดรหัสผ่านเริ่มต้นอย่างน้อย 6 ตัวอักษร' });
        }
        const newRow = headers.map(function () { return ''; });
        newRow[userIdx] = username;
        newRow[nameIdx] = displayName;
        newRow[roleIdx] = role;
        newRow[passIdx] = sha256Hex_(PASSWORD_SALT + password);
        newRow[activeIdx] = active ? 'TRUE' : 'FALSE';
        if (createdIdx >= 0) newRow[createdIdx] = nowIso;
        if (deptIdx >= 0) newRow[deptIdx] = department;
        if (updatedIdx >= 0) newRow[updatedIdx] = nowIso;
        sheet.appendRow(newRow);
        SpreadsheetApp.flush();
        appendAudit_(ss, session.username, 'CREATE_USER', 'AdminUsers', username, 'เพิ่มผู้ใช้งานใหม่ ' + username + ' (สิทธิ์: ' + role + ')');
        return jsonResponse_({ ok: true, operation: 'CREATE', username: username });
      }
    }

    if (action === 'resetUserPassword') {
      if (!isAdminRole_(session.role)) {
        return jsonResponse_({ ok: false, code: 'FORBIDDEN', error: 'เฉพาะผู้ดูแลระบบ (Admin) เท่านั้นที่สามารถรีเซ็ตรหัสผ่านผู้ใช้ได้' });
      }
      const targetUsername = String(body.username || '').trim().toLowerCase();
      const newPassword = String(body.newPassword || '');
      if (!targetUsername || newPassword.length < 6) {
        return jsonResponse_({ ok: false, error: 'กรุณาระบุชื่อผู้ใช้และรหัสผ่านใหม่อย่างน้อย 6 ตัวอักษร' });
      }
      const sheet = ss.getSheetByName('AdminUsers');
      const headers = ensureAdminUsersColumns_(sheet);
      const values = sheet.getDataRange().getValues();
      const userIdx = headers.indexOf('username');
      const passIdx = headers.indexOf('password_sha256');
      const updatedIdx = headers.indexOf('updated_at');
      const newHash = sha256Hex_(PASSWORD_SALT + newPassword);

      for (let i = 1; i < values.length; i++) {
        if (String(values[i][userIdx] || '').trim().toLowerCase() === targetUsername) {
          sheet.getRange(i + 1, passIdx + 1).setValue(newHash);
          if (updatedIdx >= 0) sheet.getRange(i + 1, updatedIdx + 1).setValue(nowThaiIso_());
          SpreadsheetApp.flush();
          appendAudit_(ss, session.username, 'SECURITY', 'AdminUsers', targetUsername, 'ผู้ดูแลระบบรีเซ็ตรหัสผ่านให้บัญชี ' + targetUsername);
          return jsonResponse_({ ok: true, username: targetUsername, savedTo: 'google_sheets' });
        }
      }
      return jsonResponse_({ ok: false, error: 'ไม่พบบัญชีผู้ใช้: ' + targetUsername });
    }

    if (action === 'deleteUser') {
      if (!isAdminRole_(session.role)) {
        return jsonResponse_({ ok: false, code: 'FORBIDDEN', error: 'เฉพาะผู้ดูแลระบบ (Admin) เท่านั้นที่สามารถลบบัญชีผู้ใช้ได้' });
      }
      const targetUsername = String(body.username || '').trim().toLowerCase();
      if (!targetUsername) return jsonResponse_({ ok: false, error: 'กรุณาระบุชื่อผู้ใช้ที่ต้องการลบ' });
      if (targetUsername === String(session.username).trim().toLowerCase()) {
        return jsonResponse_({ ok: false, error: 'ไม่สามารถลบบัญชีที่กำลังเข้าสู่ระบบอยู่ได้' });
      }
      const sheet = ss.getSheetByName('AdminUsers');
      const values = sheet.getDataRange().getValues();
      const headers = values[0].map(function (h) { return String(h).trim(); });
      const userIdx = headers.indexOf('username');
      const roleIdx = headers.indexOf('role');
      const activeIdx = headers.indexOf('active');

      let foundRow = -1;
      let activeAdminsCount = 0;
      let targetIsActiveAdmin = false;
      for (let i = 1; i < values.length; i++) {
        const rUser = String(values[i][userIdx] || '').trim().toLowerCase();
        const rRole = String(values[i][roleIdx] || '').trim().toLowerCase();
        const rActive = values[i][activeIdx] === true || String(values[i][activeIdx]).toUpperCase() === 'TRUE';
        if (rActive && isAdminRole_(rRole)) activeAdminsCount++;
        if (rUser === targetUsername) {
          foundRow = i + 1;
          if (rActive && isAdminRole_(rRole)) targetIsActiveAdmin = true;
        }
      }
      if (foundRow === -1) return jsonResponse_({ ok: false, error: 'ไม่พบบัญชีผู้ใช้: ' + targetUsername });
      if (targetIsActiveAdmin && activeAdminsCount <= 1) {
        return jsonResponse_({ ok: false, error: 'ไม่สามารถลบผู้ดูแลระบบคนสุดท้ายของระบบได้' });
      }
      sheet.deleteRow(foundRow);
      SpreadsheetApp.flush();
      appendAudit_(ss, session.username, 'DELETE_USER', 'AdminUsers', targetUsername, 'ลบบัญชีผู้ใช้งาน ' + targetUsername);
      return jsonResponse_({ ok: true, deletedUsername: targetUsername });
    }

    /* ==================== DATA CRUD & SYNC (ADMIN + DATA MANAGER) ==================== */
    if (action === 'upsertRow') {
      if (!canEditData_(session.role)) {
        return jsonResponse_({ ok: false, code: 'FORBIDDEN', error: 'คุณไม่มีสิทธิ์แก้ไขข้อมูล' });
      }
      const tableKey = String(body.table || '');
      const sheetName = TABLE_MAP[tableKey];
      if (!sheetName) return jsonResponse_({ ok: false, error: 'Invalid table: ' + tableKey });

      const record = body.record || {};
      const keyField = tableKey === 'geoMaster' ? 'geo_code' : 'id';
      if (!record[keyField]) record[keyField] = tableKey + '-' + Date.now();

      const sheet = ss.getSheetByName(sheetName);
      if (tableKey === 'healthFacilities') {
        ensureHealthFacilitiesColumns_(sheet);
        record.hcode9 = deriveHcode9_(record.hcode, record.facility_type, record.jurisdiction, record.hcode9);
      }
      const values = sheet.getDataRange().getValues();
      const headers = values[0].map(function (h) { return String(h).trim(); });
      const idIdx = headers.indexOf(keyField);
      if (idIdx === -1) return jsonResponse_({ ok: false, error: 'Missing key column: ' + keyField });

      const rowArray = headers.map(function (h) {
        const val = record[h];
        if (val === undefined || val === null) return '';
        if (typeof val === 'boolean') return val ? 'TRUE' : 'FALSE';
        return val;
      });

      let targetRow = -1;
      for (let i = 1; i < values.length; i++) {
        if (String(values[i][idIdx]) === String(record[keyField])) {
          targetRow = i + 1;
          break;
        }
      }

      const opType = targetRow > 0 ? 'UPDATE' : 'CREATE';
      if (targetRow > 0) {
        sheet.getRange(targetRow, 1, 1, headers.length).setValues([rowArray]);
      } else {
        sheet.appendRow(rowArray);
      }

      const today = Utilities.formatDate(new Date(), 'Asia/Bangkok', 'yyyy-MM-dd');
      setConfigValue_(ss, 'lastUpdated', today);
      appendAudit_(ss, session.username, opType, sheetName, String(record[keyField]), body.summary || (opType + ' ' + record[keyField]));
      SpreadsheetApp.flush();
      return jsonResponse_({ ok: true, operation: opType, record: record });
    }

    if (action === 'deleteRow') {
      if (!canEditData_(session.role)) {
        return jsonResponse_({ ok: false, code: 'FORBIDDEN', error: 'คุณไม่มีสิทธิ์ลบข้อมูล' });
      }
      const tableKey = String(body.table || '');
      const sheetName = TABLE_MAP[tableKey];
      const recordId = String(body.id || '');
      const keyField = tableKey === 'geoMaster' ? 'geo_code' : 'id';
      if (!sheetName || !recordId) return jsonResponse_({ ok: false, error: 'Missing table or id' });

      const sheet = ss.getSheetByName(sheetName);
      const values = sheet.getDataRange().getValues();
      const headers = values[0].map(function (h) { return String(h).trim(); });
      const idIdx = headers.indexOf(keyField);

      let foundRow = -1;
      for (let i = 1; i < values.length; i++) {
        if (String(values[i][idIdx]) === recordId) {
          foundRow = i + 1;
          break;
        }
      }
      if (foundRow === -1) return jsonResponse_({ ok: false, error: 'ไม่พบข้อมูลรหัส: ' + recordId });

      sheet.deleteRow(foundRow);
      setConfigValue_(ss, 'lastUpdated', Utilities.formatDate(new Date(), 'Asia/Bangkok', 'yyyy-MM-dd'));
      appendAudit_(ss, session.username, 'DELETE', sheetName, recordId, 'ลบข้อมูลรหัส ' + recordId);
      SpreadsheetApp.flush();
      return jsonResponse_({ ok: true, deletedId: recordId });
    }

    if (action === 'bulkImportRows') {
      if (!canEditData_(session.role)) {
        return jsonResponse_({ ok: false, code: 'FORBIDDEN', error: 'คุณไม่มีสิทธิ์นำเข้าข้อมูล' });
      }
      const tableKey = String(body.table || '');
      const sheetName = TABLE_MAP[tableKey];
      const records = Array.isArray(body.records) ? body.records : [];
      if (!sheetName || !records.length) {
        return jsonResponse_({ ok: false, error: 'ไม่พบตารางเป้าหมายหรือข้อมูลนำเข้าว่างเปล่า' });
      }
      const sheet = ss.getSheetByName(sheetName);
      if (tableKey === 'healthFacilities') ensureHealthFacilitiesColumns_(sheet);
      const values = sheet.getDataRange().getValues();
      const headers = values[0].map(function (h) { return String(h).trim(); });
      const keyField = tableKey === 'geoMaster' ? 'geo_code' : 'id';
      const idIdx = headers.indexOf(keyField);
      const existingIndex = {};
      for (let i = 1; i < values.length; i++) {
        existingIndex[String(values[i][idIdx])] = i + 1;
      }

      const toAppend = [];
      let updatedCount = 0;
      records.forEach(function (rec, idx) {
        if (!rec[keyField]) rec[keyField] = tableKey + '-imp-' + Date.now() + '-' + idx;
        if (tableKey === 'healthFacilities') {
          rec.hcode9 = deriveHcode9_(rec.hcode, rec.facility_type, rec.jurisdiction, rec.hcode9);
        }
        const rowArr = headers.map(function (h) {
          const v = rec[h];
          if (v === undefined || v === null) return '';
          if (typeof v === 'boolean') return v ? 'TRUE' : 'FALSE';
          return v;
        });
        const existingRow = existingIndex[String(rec[keyField])];
        if (existingRow) {
          sheet.getRange(existingRow, 1, 1, headers.length).setValues([rowArr]);
          updatedCount++;
        } else {
          toAppend.push(rowArr);
        }
      });

      if (toAppend.length) {
        sheet.getRange(sheet.getLastRow() + 1, 1, toAppend.length, headers.length).setValues(toAppend);
      }

      setConfigValue_(ss, 'lastUpdated', Utilities.formatDate(new Date(), 'Asia/Bangkok', 'yyyy-MM-dd'));
      if (body.sourceId) updateDataSourceTimestamp_(ss, body.sourceId, 'synced');
      appendSyncLog_(ss, body.sourceId || 'src-05', body.sourceName || sheetName, 'CSV_BULK_IMPORT', body.yearBe || 2568, 'SUCCESS', records.length, 'เพิ่มใหม่ ' + toAppend.length + ' / อัปเดต ' + updatedCount + ' แถว');
      appendAudit_(ss, session.username, 'BULK_IMPORT', sheetName, 'batch-' + records.length, 'นำเข้าข้อมูลแบบกลุ่ม ' + records.length + ' แถว');
      SpreadsheetApp.flush();
      return jsonResponse_({ ok: true, inserted: toAppend.length, updated: updatedCount });
    }

    if (action === 'syncMophOpenData') {
      if (!canEditData_(session.role)) {
        return jsonResponse_({ ok: false, code: 'FORBIDDEN', error: 'คุณไม่มีสิทธิ์สั่งซิงค์ข้อมูล' });
      }
      const fiscalYear = Number(body.year || 2569);
      const kpiId = body.kpiId ? String(body.kpiId) : '';
      const kpis = sheetToObjects_(ss.getSheetByName('HDC_KPIs'));
      const targets = kpiId ? kpis.filter(function (k) { return String(k.id) === kpiId; }) : kpis;
      const results = [];
      let totalFetched = 0;

      targets.forEach(function (kpi) {
        try {
          const r = syncOneHdcKpi_(ss, kpi, fiscalYear);
          totalFetched += r.fetched || 0;
          results.push({ id: kpi.id, table: kpi.hdc_table_name, ok: true, detail: r });
        } catch (err) {
          results.push({ id: kpi.id, table: kpi.hdc_table_name, ok: false, error: String(err.message || err) });
        }
      });

      const okCount = results.filter(function (x) { return x.ok && !x.detail.skipped && (x.detail.fetched || 0) > 0; }).length;
      updateDataSourceTimestamp_(ss, 'src-01', okCount > 0 ? 'synced' : 'ready');
      updateDataSourceTimestamp_(ss, 'src-04', okCount > 0 ? 'synced' : 'ready');
      appendSyncLog_(ss, 'src-01', 'MoPH Open Data / กลุ่มงานยุทธศาสตร์', MOPH_OPENDATA_ENDPOINT, fiscalYear, okCount > 0 ? 'SUCCESS' : 'WARNING', totalFetched, 'ซิงค์ได้ข้อมูล ' + okCount + '/' + targets.length + ' รายการ (' + totalFetched + ' แถว)');
      appendAudit_(ss, session.username, 'API_SYNC', 'HDC_KPIs', 'moph-' + fiscalYear, 'ซิงค์ตัวชี้วัดกลุ่มงานยุทธศาสตร์จาก MoPH Open Data API (' + totalFetched + ' แถว)');
      SpreadsheetApp.flush();
      return jsonResponse_({ ok: true, totalFetched: totalFetched, okCount: okCount, results: results });
    }

    if (action === 'syncDopaPopulation') {
      if (!canEditData_(session.role)) {
        return jsonResponse_({ ok: false, code: 'FORBIDDEN', error: 'คุณไม่มีสิทธิ์สั่งซิงค์ข้อมูล DOPA' });
      }
      const yearBe = Number(body.yearBe || 2569);
      const monthNum = Number(body.month || 12);
      const includeSubdistricts = Boolean(body.includeSubdistricts);
      const dryRun = Boolean(body.dryRun);
      try {
        const summary = syncDopaPopulation_(ss, yearBe, monthNum, includeSubdistricts, dryRun);
        if (!dryRun) {
          appendAudit_(
            ss,
            session.username,
            'API_SYNC',
            'DOPA_Population',
            'dopa-' + summary.yymm,
            'ซิงค์ประชากร DOPA จาก PB-HSI ปี ' + summary.year_be + ' (' + summary.districtsMatched + ' อำเภอ, รวม ' + summary.provinceTotal + ' คน)'
          );
          SpreadsheetApp.flush();
        }
        return jsonResponse_({ ok: true, summary: summary });
      } catch (dopaErr) {
        const msg = String(dopaErr && dopaErr.message ? dopaErr.message : dopaErr);
        if (!dryRun) {
          appendSyncLog_(ss, 'src-06', 'DOPA ผ่าน PB-HSI', 'PB-HSI ?api=getData', yearBe, 'ERROR', 0, msg);
          SpreadsheetApp.flush();
        }
        return jsonResponse_({ ok: false, error: msg });
      }
    }

    if (action === 'syncHcodeFacilities') {
      if (!canEditData_(session.role)) {
        return jsonResponse_({ ok: false, code: 'FORBIDDEN', error: 'คุณไม่มีสิทธิ์ซิงค์ทะเบียนหน่วยบริการ' });
      }
      const mode = String(body.mode || 'pbhsi');
      const apiUrl = String(body.apiUrl || '');
      const apiToken = String(body.apiToken || '');
      const dryRun = Boolean(body.dryRun);
      try {
        const summary = syncHcodeFacilities_(ss, mode, apiUrl, apiToken, dryRun);
        if (!dryRun) {
          appendAudit_(ss, session.username, 'API_SYNC', 'HealthFacilities', 'hcode-' + mode, 'ซิงค์หน่วยบริการ HCODE (' + summary.matchedCount + ' แห่ง: เพิ่มใหม่ ' + summary.inserted + ' / อัปเดต ' + summary.updated + ')');
          SpreadsheetApp.flush();
        }
        return jsonResponse_({ ok: true, summary: summary });
      } catch (hcodeErr) {
        const msg = String(hcodeErr && hcodeErr.message ? hcodeErr.message : hcodeErr);
        if (!dryRun) {
          appendSyncLog_(ss, 'src-03', 'HCODE สธ.', apiUrl || HCODE_DASHBOARD_URL, 2569, 'ERROR', 0, msg);
          SpreadsheetApp.flush();
        }
        return jsonResponse_({ ok: false, error: msg });
      }
    }

    if (action === 'saveRegistrationSnapshot') {
      if (!canEditData_(session.role)) {
        return jsonResponse_({ ok: false, code: 'FORBIDDEN', error: 'คุณไม่มีสิทธิ์บันทึก Snapshot ข้อมูลผู้ลงทะเบียน' });
      }
      const snap = body.snapshot || {};
      const sheet = ensureRegistrationSheet_(ss);
      const serialized = JSON.stringify(snap);
      if (serialized.length > 48000) {
        return jsonResponse_({ ok: false, error: 'ขนาดข้อมูล Snapshot เกิน 48 KB ต่อเซลล์ของ Google Sheets' });
      }
      const sourceUrl = String(snap.sourceUrl || DOCTOR_ASSIST_DASHBOARD_URL).trim();
      const totalReg = Number(snap.totalRegistered || 0);
      const recId = 'reg-' + Date.now();
      sheet.appendRow([
        recId,
        nowThaiIso_(),
        sourceUrl,
        PROVINCE_CODE,
        totalReg,
        serialized,
      ]);
      if (snap.apiEndpoint && isAllowedRegistrationHost_(snap.apiEndpoint)) {
        setConfigValue_(ss, 'registrationApiUrl', String(snap.apiEndpoint).trim());
      }
      setConfigValue_(ss, 'registrationLastSync', nowThaiDisplay_() + ' น. (ICT)');
      appendAudit_(ss, session.username, 'SYNC_REGISTRATION', 'HealthCheck_Registration', recId, 'บันทึก Snapshot ผู้ลงทะเบียนตรวจสุขภาพ จ.เพชรบูรณ์ (' + totalReg + ' ราย)');
      SpreadsheetApp.flush();
      return jsonResponse_({ ok: true, id: recId, updatedAt: nowThaiIso_() });
    }

    if (action === 'changePassword') {
      const currentPassword = String(body.currentPassword || '');
      const newPassword = String(body.newPassword || '');
      if (newPassword.length < 6) {
        return jsonResponse_({ ok: false, error: 'รหัสผ่านใหม่ต้องมีอย่างน้อย 6 ตัวอักษร' });
      }
      const sheet = ss.getSheetByName('AdminUsers');
      const headers = ensureAdminUsersColumns_(sheet);
      const values = sheet.getDataRange().getValues();
      const userIdx = headers.indexOf('username');
      const passIdx = headers.indexOf('password_sha256');
      const updatedIdx = headers.indexOf('updated_at');
      const currentHash = sha256Hex_(PASSWORD_SALT + currentPassword);
      const newHash = sha256Hex_(PASSWORD_SALT + newPassword);
      const targetUser = String(session.username || '').trim().toLowerCase();

      for (let i = 1; i < values.length; i++) {
        if (String(values[i][userIdx] || '').trim().toLowerCase() === targetUser) {
          if (String(values[i][passIdx] || '').trim() !== currentHash) {
            return jsonResponse_({ ok: false, error: 'รหัสผ่านเดิมไม่ถูกต้อง' });
          }
          const cell = sheet.getRange(i + 1, passIdx + 1);
          cell.setValue(newHash);
          if (updatedIdx >= 0) {
            sheet.getRange(i + 1, updatedIdx + 1).setValue(nowThaiIso_());
          }
          SpreadsheetApp.flush();

          // Verify write persisted in Google Sheets
          const verified = String(cell.getValue() || '').trim();
          if (verified !== newHash) {
            return jsonResponse_({ ok: false, error: 'ไม่สามารถยืนยันการบันทึกรหัสผ่านใหม่ลง Google Sheets ได้ กรุณาลองอีกครั้ง' });
          }

          appendAudit_(ss, session.username, 'SECURITY', 'AdminUsers', session.username, 'เปลี่ยนรหัสผ่านสำเร็จ (บันทึกลง Google Sheets)');
          SpreadsheetApp.flush();
          return jsonResponse_({
            ok: true,
            username: session.username,
            savedTo: 'google_sheets',
            updatedAt: nowThaiIso_(),
          });
        }
      }
      return jsonResponse_({ ok: false, error: 'ไม่พบบัญชีผู้ใช้ในแท็บ AdminUsers' });
    }

    return jsonResponse_({ ok: false, error: 'Unknown POST action: ' + action });
  } catch (err) {
    return jsonResponse_({ ok: false, error: String(err && err.message ? err.message : err) });
  } finally {
    try { lock.releaseLock(); } catch (e) {}
  }
}
