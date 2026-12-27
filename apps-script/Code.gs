/**
 * ============================================================================
 * Phetchabun Provincial Public Health Office — Statistical Reporting API
 * ระบบรายงานข้อมูลสถิติสาธารณสุข สำนักงานสาธารณสุขจังหวัดเพชรบูรณ์
 * Backend API (Google Apps Script bound to Google Sheets Database)
 * ============================================================================
 *
 * วิธีติดตั้ง (ใช้เวลา ~1 นาที):
 * 1. เปิดไฟล์ Google Sheets ฐานข้อมูล (ID: 1MLGWc_eOe6D4ZyxoXHBdM71wIC7XcQjonGbqg7SmXM0)
 * 2. เมนู ส่วนขยาย (Extensions) -> Apps Script
 * 3. วางโค้ดทั้งหมดในไฟล์นี้ลงใน Code.gs แล้วกดบันทึก (Ctrl+S)
 * 4. กดปุ่ม "ทำให้ใช้งานได้" (Deploy) -> "การทำให้ใช้งานได้รายการใหม่" (New deployment)
 * 5. เลือกประเภท: "เว็บแอป" (Web app)
 *    - ดำเนินการในฐานะ (Execute as): ฉัน (Me)
 *    - ผู้ที่มีสิทธิ์เข้าถึง (Who has access): ทุกคน (Anyone)
 * 6. กด Deploy -> คัดลอก Web App URL ไปวางในหน้าตั้งค่า (ระบบหลังบ้าน) หรือ assets/js/config.js
 */

const SPREADSHEET_ID = '1MLGWc_eOe6D4ZyxoXHBdM71wIC7XcQjonGbqg7SmXM0';
const PASSWORD_SALT = 'pbh-stats-v1:';
const SESSION_TTL_SECONDS = 21600; // 6 hours

const TABLE_MAP = {
  population: 'Population',
  t1_5: 'T1_5_VitalStats',
  t5_3: 'T5_3_CausesOfDeath',
  t5_4: 'T5_4_HospitalsByType',
  t5_5: 'T5_5_FacilitiesByDistrict',
  t5_6: 'T5_6_PersonnelByDistrict',
  t7_2: 'T7_2_BirthsDeathsBySex',
};

function getSpreadsheet_() {
  try {
    const active = SpreadsheetApp.getActiveSpreadsheet();
    if (active) return active;
  } catch (e) {
    // Fallback to openById for standalone script
  }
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

function verifyToken_(token) {
  if (!token) return null;
  const cache = CacheService.getScriptCache();
  const raw = cache.get('session:' + token);
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch (e) {
    return null;
  }
}

/**
 * HTTP GET handler
 * - ?action=ping
 * - ?action=getAll
 */
function doGet(e) {
  try {
    const action = (e && e.parameter && e.parameter.action) ? String(e.parameter.action) : 'getAll';
    const ss = getSpreadsheet_();

    if (action === 'ping') {
      return jsonResponse_({
        ok: true,
        service: 'Phetchabun Health Statistics API',
        spreadsheetName: ss.getName(),
        spreadsheetId: ss.getId(),
        timestamp: new Date().toISOString(),
      });
    }

    if (action === 'getAll') {
      const auditRows = sheetToObjects_(ss.getSheetByName('AuditLog'));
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
 * HTTP POST handler (expects text/plain JSON body to avoid CORS preflight)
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

    // 1. Login (public)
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

    // 2. Logout
    if (action === 'logout') {
      if (body.token) {
        CacheService.getScriptCache().remove('session:' + String(body.token));
      }
      return jsonResponse_({ ok: true });
    }

    // 3. Authenticated actions
    const session = verifyToken_(body.token);
    if (!session) {
      return jsonResponse_({ ok: false, code: 'UNAUTHORIZED', error: 'เซสชันหมดอายุ กรุณาเข้าสู่ระบบใหม่' });
    }

    lock.waitLock(15000);

    if (action === 'upsertRow') {
      const tableKey = String(body.table || '');
      const sheetName = TABLE_MAP[tableKey];
      if (!sheetName) {
        return jsonResponse_({ ok: false, error: 'Invalid table: ' + tableKey });
      }
      const record = body.record || {};
      if (!record.id) {
        record.id = tableKey + '-' + Date.now();
      }

      const sheet = ss.getSheetByName(sheetName);
      const values = sheet.getDataRange().getValues();
      const headers = values[0].map(function (h) { return String(h).trim(); });
      const idIdx = headers.indexOf('id');
      if (idIdx === -1) {
        return jsonResponse_({ ok: false, error: 'Sheet missing id column: ' + sheetName });
      }

      const rowArray = headers.map(function (h) {
        const val = record[h];
        if (val === undefined || val === null) return '';
        if (typeof val === 'boolean') return val ? 'TRUE' : 'FALSE';
        return val;
      });

      let targetRow = -1;
      for (let i = 1; i < values.length; i++) {
        if (String(values[i][idIdx]) === String(record.id)) {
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
      appendAudit_(
        ss,
        session.username,
        opType,
        sheetName,
        String(record.id),
        body.summary || (opType === 'CREATE' ? 'เพิ่มข้อมูลใหม่' : 'แก้ไขข้อมูล') + ' (' + record.id + ')'
      );

      return jsonResponse_({ ok: true, operation: opType, record: record });
    }

    if (action === 'deleteRow') {
      const tableKey = String(body.table || '');
      const sheetName = TABLE_MAP[tableKey];
      const recordId = String(body.id || '');
      if (!sheetName || !recordId) {
        return jsonResponse_({ ok: false, error: 'Missing table or record id' });
      }

      const sheet = ss.getSheetByName(sheetName);
      const values = sheet.getDataRange().getValues();
      const headers = values[0].map(function (h) { return String(h).trim(); });
      const idIdx = headers.indexOf('id');
      let foundRow = -1;
      for (let i = 1; i < values.length; i++) {
        if (String(values[i][idIdx]) === recordId) {
          foundRow = i + 1;
          break;
        }
      }
      if (foundRow === -1) {
        return jsonResponse_({ ok: false, error: 'ไม่พบข้อมูลที่ต้องการลบ: ' + recordId });
      }
      sheet.deleteRow(foundRow);
      const today = Utilities.formatDate(new Date(), 'Asia/Bangkok', 'yyyy-MM-dd');
      setConfigValue_(ss, 'lastUpdated', today);
      appendAudit_(ss, session.username, 'DELETE', sheetName, recordId, 'ลบข้อมูลรหัส ' + recordId);
      return jsonResponse_({ ok: true, deletedId: recordId });
    }

    if (action === 'updateConfig') {
      const updates = body.updates || {};
      Object.keys(updates).forEach(function (k) {
        setConfigValue_(ss, k, updates[k]);
      });
      appendAudit_(ss, session.username, 'UPDATE', 'Config', 'settings', 'อัปเดตการตั้งค่าระบบ');
      return jsonResponse_({ ok: true });
    }

    if (action === 'changePassword') {
      const currentPassword = String(body.currentPassword || '');
      const newPassword = String(body.newPassword || '');
      if (newPassword.length < 6) {
        return jsonResponse_({ ok: false, error: 'รหัสผ่านใหม่ต้องมีอย่างน้อย 6 ตัวอักษร' });
      }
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
