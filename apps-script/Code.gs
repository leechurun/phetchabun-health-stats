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
 * 4. HDC จังหวัดเพชรบูรณ์ (HDC_KPIs)
 * 5. ข้อมูลนำเข้าเอง เพิ่ม/ลบ/แก้ไขรายงาน + นำเข้า CSV (CustomReports & Bulk Import)
 * 6. สำนักทะเบียนราษฎร์ กระทรวงมหาดไทย (DOPA_Population + GeoMaster 11 อำเภอ 117 ตำบล)
 */

const SPREADSHEET_ID = '1MLGWc_eOe6D4ZyxoXHBdM71wIC7XcQjonGbqg7SmXM0';
const PROVINCE_CODE = '67';
const PASSWORD_SALT = 'pbh-stats-v1:';
const SESSION_TTL_SECONDS = 21600; // 6 hours
const MOPH_OPENDATA_ENDPOINT = 'https://opendata.moph.go.th/api/report_data';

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
    new Date().toISOString(),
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
    new Date().toISOString(),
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
  }

  return allRows;
}

/**
 * Sync one HDC KPI from MoPH Open Data into HDC_KPIs sheet
 */
function syncOneHdcKpi_(ss, kpiRow, fiscalYear) {
  const tableName = String(kpiRow.hdc_table_name || '').trim();
  if (!tableName || tableName.indexOf('manual') === 0) {
    return { skipped: true, reason: 'Manual KPI' };
  }

  const rows = fetchMophOpenDataTable_(tableName, fiscalYear || kpiRow.fiscal_year || 2569, PROVINCE_CODE);
  if (!rows.length) {
    return { fetched: 0, message: 'API คืนค่าว่าง 0 แถว (คงข้อมูลเดิมไว้)' };
  }

  // Aggregate numeric target & result columns heuristically from standard HDC report_data fields
  let targetSum = 0;
  let resultSum = 0;
  rows.forEach(function (r) {
    targetSum += Number(r.target || r.b_year_target || r.denom || r.pop || 0) || 0;
    resultSum += Number(r.result || r.num || r.value || r.result1 || 0) || 0;
  });

  const pct = targetSum > 0 ? Math.round((resultSum * 10000) / targetSum) / 100 : '';
  const targetPct = Number(kpiRow.target_pct || 0);
  const passed = pct !== '' && targetPct > 0 ? (pct >= targetPct ? 'ผ่านเกณฑ์' : 'ต่ำกว่าเกณฑ์') : 'ซิงค์แล้ว';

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
        result_pct: pct,
        status: passed,
        last_synced: nowStr,
      };
      Object.keys(updates).forEach(function (k) {
        const cIdx = headers.indexOf(k);
        if (cIdx >= 0) sheet.getRange(i + 1, cIdx + 1).setValue(updates[k]);
      });
      break;
    }
  }

  return { fetched: rows.length, targetSum: targetSum, resultSum: resultSum, pct: pct, status: passed };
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
        okCount++;
      }
    } catch (err) {
      appendSyncLog_(ss, 'src-01', 'MoPH Open Data', kpi.hdc_table_name, kpi.fiscal_year, 'ERROR', 0, String(err.message || err));
    }
  });

  updateDataSourceTimestamp_(ss, 'src-01', 'synced');
  updateDataSourceTimestamp_(ss, 'src-04', 'synced');
  appendSyncLog_(ss, 'src-01', 'MoPH Open Data (Auto 06:00)', MOPH_OPENDATA_ENDPOINT, 2569, 'SUCCESS', totalRows, 'ซิงค์สำเร็จ ' + okCount + ' ตัวชี้วัด');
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
 * HTTP GET handler: ?action=ping | ?action=getAll
 */
function doGet(e) {
  try {
    const action = (e && e.parameter && e.parameter.action) ? String(e.parameter.action) : 'getAll';
    const ss = getSpreadsheet_();

    if (action === 'ping') {
      return jsonResponse_({
        ok: true,
        service: 'Phetchabun Provincial Health Information Center API (6-Source Hub)',
        provinceCode: PROVINCE_CODE,
        spreadsheetName: ss.getName(),
        spreadsheetId: ss.getId(),
        timestamp: new Date().toISOString(),
      });
    }

    if (action === 'getAll') {
      const auditRows = sheetToObjects_(ss.getSheetByName('AuditLog'));
      const syncRows = sheetToObjects_(ss.getSheetByName('SyncLog'));
      return jsonResponse_({
        ok: true,
        timestamp: new Date().toISOString(),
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
      const username = String(body.username || '').trim();
      const password = String(body.password || '');
      const users = sheetToObjects_(ss.getSheetByName('AdminUsers'));
      const expectedHash = sha256Hex_(PASSWORD_SALT + password);
      const user = users.find(function (u) {
        return String(u.username) === username &&
          (u.active === true || String(u.active).toUpperCase() === 'TRUE') &&
          String(u.password_sha256) === expectedHash;
      });
      if (!user) {
        return jsonResponse_({ ok: false, error: 'ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง' });
      }
      const token = Utilities.getUuid() + '-' + sha256Hex_(username + ':' + Date.now()).slice(0, 16);
      const session = {
        username: user.username,
        display_name: user.display_name || user.username,
        role: user.role || 'admin',
      };
      CacheService.getScriptCache().put('session:' + token, JSON.stringify(session), SESSION_TTL_SECONDS);
      appendAudit_(ss, user.username, 'LOGIN', 'AdminUsers', user.username, 'เข้าสู่ระบบหลังบ้าน');
      return jsonResponse_({ ok: true, token: token, user: session });
    }

    if (action === 'logout') {
      if (body.token) CacheService.getScriptCache().remove('session:' + String(body.token));
      return jsonResponse_({ ok: true });
    }

    const session = verifyToken_(body.token);
    if (!session) {
      return jsonResponse_({ ok: false, code: 'UNAUTHORIZED', error: 'เซสชันหมดอายุ กรุณาเข้าสู่ระบบใหม่' });
    }

    lock.waitLock(20000);

    if (action === 'upsertRow') {
      const tableKey = String(body.table || '');
      const sheetName = TABLE_MAP[tableKey];
      if (!sheetName) return jsonResponse_({ ok: false, error: 'Invalid table: ' + tableKey });

      const record = body.record || {};
      const keyField = tableKey === 'geoMaster' ? 'geo_code' : 'id';
      if (!record[keyField]) record[keyField] = tableKey + '-' + Date.now();

      const sheet = ss.getSheetByName(sheetName);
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
      return jsonResponse_({ ok: true, operation: opType, record: record });
    }

    if (action === 'deleteRow') {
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
      return jsonResponse_({ ok: true, deletedId: recordId });
    }

    if (action === 'bulkImportRows') {
      const tableKey = String(body.table || '');
      const sheetName = TABLE_MAP[tableKey];
      const records = Array.isArray(body.records) ? body.records : [];
      if (!sheetName || !records.length) {
        return jsonResponse_({ ok: false, error: 'ไม่พบตารางเป้าหมายหรือข้อมูลนำเข้าว่างเปล่า' });
      }
      const sheet = ss.getSheetByName(sheetName);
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
      return jsonResponse_({ ok: true, inserted: toAppend.length, updated: updatedCount });
    }

    if (action === 'syncMophOpenData') {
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

      const okCount = results.filter(function (x) { return x.ok && !x.detail.skipped; }).length;
      updateDataSourceTimestamp_(ss, 'src-01', okCount > 0 ? 'synced' : 'ready');
      updateDataSourceTimestamp_(ss, 'src-04', okCount > 0 ? 'synced' : 'ready');
      appendSyncLog_(ss, 'src-01', 'MoPH Open Data / HDC', MOPH_OPENDATA_ENDPOINT, fiscalYear, okCount > 0 ? 'SUCCESS' : 'WARNING', totalFetched, 'ซิงค์ ' + okCount + '/' + targets.length + ' ตัวชี้วัด');
      appendAudit_(ss, session.username, 'API_SYNC', 'HDC_KPIs', 'moph-' + fiscalYear, 'ซิงค์ตัวชี้วัดจาก MoPH Open Data API (' + totalFetched + ' แถว)');
      return jsonResponse_({ ok: true, totalFetched: totalFetched, results: results });
    }

    if (action === 'changePassword') {
      const currentPassword = String(body.currentPassword || '');
      const newPassword = String(body.newPassword || '');
      if (newPassword.length < 6) return jsonResponse_({ ok: false, error: 'รหัสผ่านใหม่ต้องมีอย่างน้อย 6 ตัวอักษร' });
      const sheet = ss.getSheetByName('AdminUsers');
      const values = sheet.getDataRange().getValues();
      const headers = values[0].map(function (h) { return String(h).trim(); });
      const userIdx = headers.indexOf('username');
      const passIdx = headers.indexOf('password_sha256');
      const currentHash = sha256Hex_(PASSWORD_SALT + currentPassword);
      const newHash = sha256Hex_(PASSWORD_SALT + newPassword);

      for (let i = 1; i < values.length; i++) {
        if (String(values[i][userIdx]) === session.username) {
          if (String(values[i][passIdx]) !== currentHash) {
            return jsonResponse_({ ok: false, error: 'รหัสผ่านเดิมไม่ถูกต้อง' });
          }
          sheet.getRange(i + 1, passIdx + 1).setValue(newHash);
          appendAudit_(ss, session.username, 'SECURITY', 'AdminUsers', session.username, 'เปลี่ยนรหัสผ่านผู้ดูแลระบบ');
          return jsonResponse_({ ok: true });
        }
      }
      return jsonResponse_({ ok: false, error: 'ไม่พบบัญชีผู้ใช้' });
    }

    return jsonResponse_({ ok: false, error: 'Unknown POST action: ' + action });
  } catch (err) {
    return jsonResponse_({ ok: false, error: String(err && err.message ? err.message : err) });
  } finally {
    try { lock.releaseLock(); } catch (e) {}
  }
}
