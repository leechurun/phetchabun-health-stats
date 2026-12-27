/**
 * Dual-Mode Data & Backend API Layer (PHIC 6-Source Hub)
 * - Live Mode: connects directly to Google Sheets + MoPH Open Data via Apps Script
 * - Local Preview Mode: uses data/initial-data.json + localStorage until Apps Script URL is set
 */
import { DEFAULT_CONFIG } from './config.js';

const PASSWORD_SALT = 'pbh-stats-v1:';
const DEFAULT_LOCAL_ADMIN_HASH = '46bbddf33c2870d364901e7421d2893cff3f15fc6c72d15c39ab243e1a16473d'; // phetchabun2569

export async function sha256Hex(text) {
  const encoded = new TextEncoder().encode(text);
  const hashBuffer = await crypto.subtle.digest('SHA-256', encoded);
  return Array.from(new Uint8Array(hashBuffer))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function getApiUrl() {
  const saved = localStorage.getItem(DEFAULT_CONFIG.STORAGE_KEYS.API_URL);
  return (saved !== null ? saved : DEFAULT_CONFIG.APPS_SCRIPT_URL).trim();
}

export function setApiUrl(url) {
  const cleaned = String(url || '').trim();
  if (cleaned) localStorage.setItem(DEFAULT_CONFIG.STORAGE_KEYS.API_URL, cleaned);
  else localStorage.removeItem(DEFAULT_CONFIG.STORAGE_KEYS.API_URL);
}

export function isLiveMode() {
  return Boolean(getApiUrl());
}

export function getSession() {
  try {
    const raw = sessionStorage.getItem(DEFAULT_CONFIG.STORAGE_KEYS.SESSION);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function saveSession(session) {
  if (session) sessionStorage.setItem(DEFAULT_CONFIG.STORAGE_KEYS.SESSION, JSON.stringify(session));
  else sessionStorage.removeItem(DEFAULT_CONFIG.STORAGE_KEYS.SESSION);
}

async function fetchInitialSnapshot() {
  const res = await fetch('./data/initial-data.json', { cache: 'no-store' });
  if (!res.ok) throw new Error('ไม่สามารถโหลดไฟล์ข้อมูลตั้งต้น (data/initial-data.json) ได้');
  return res.json();
}

function readLocalDb() {
  try {
    const raw = localStorage.getItem(DEFAULT_CONFIG.STORAGE_KEYS.LOCAL_DB);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function writeLocalDb(db) {
  localStorage.setItem(DEFAULT_CONFIG.STORAGE_KEYS.LOCAL_DB, JSON.stringify(db));
}

export async function resetLocalDb() {
  localStorage.removeItem(DEFAULT_CONFIG.STORAGE_KEYS.LOCAL_DB);
  const fresh = await fetchInitialSnapshot();
  writeLocalDb(fresh);
  return fresh;
}

async function postAppsScript(payload) {
  const url = getApiUrl();
  if (!url) throw new Error('ยังไม่ได้ตั้งค่า Apps Script Web App URL');
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify(payload),
    redirect: 'follow',
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}: ไม่สามารถเชื่อมต่อ Apps Script ได้`);
  const json = await res.json();
  if (!json.ok) {
    const err = new Error(json.error || 'การดำเนินการล้มเหลว');
    err.code = json.code;
    throw err;
  }
  return json;
}

export async function testAppsScriptConnection(url) {
  const target = String(url || '').trim();
  if (!target) throw new Error('กรุณากรอก Google Apps Script Web App URL');
  const sep = target.includes('?') ? '&' : '?';
  const res = await fetch(`${target}${sep}action=ping`, { redirect: 'follow' });
  if (!res.ok) throw new Error(`HTTP ${res.status}: เชื่อมต่อไม่สำเร็จ`);
  const json = await res.json();
  if (!json.ok) throw new Error(json.error || 'Apps Script ตอบกลับไม่ถูกต้อง');
  return json;
}

export async function fetchAllData() {
  const url = getApiUrl();
  if (url) {
    try {
      const sep = url.includes('?') ? '&' : '?';
      const res = await fetch(`${url}${sep}action=getAll`, { redirect: 'follow', cache: 'no-store' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = await res.json();
      if (!json.ok || !json.data) throw new Error(json.error || 'Invalid API payload');
      return { mode: 'live', syncedAt: json.timestamp || new Date().toISOString(), data: json.data };
    } catch (err) {
      const fallback = readLocalDb() || (await fetchInitialSnapshot());
      return { mode: 'fallback', error: err.message, syncedAt: new Date().toISOString(), data: fallback };
    }
  }

  let local = readLocalDb();
  if (!local || !local.dataSources || !local.geoMaster) {
    local = await fetchInitialSnapshot();
    writeLocalDb(local);
  }
  return { mode: 'local', syncedAt: local.config?.lastUpdated || new Date().toISOString(), data: local };
}

export async function loginAdmin(username, password) {
  if (isLiveMode()) {
    const res = await postAppsScript({ action: 'login', username, password });
    const session = { token: res.token, user: res.user, mode: 'live' };
    saveSession(session);
    return session;
  }
  const localHash = localStorage.getItem('pbh_stats_local_pw_hash') || DEFAULT_LOCAL_ADMIN_HASH;
  const candidateHash = await sha256Hex(PASSWORD_SALT + password);
  if (username.trim() !== 'admin' || candidateHash !== localHash) {
    throw new Error('ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง (ค่าเริ่มต้น: admin / phetchabun2569)');
  }
  const session = {
    token: 'local-' + Date.now(),
    user: { username: 'admin', display_name: 'ผู้ดูแลศูนย์ข้อมูล สสจ.เพชรบูรณ์ (Local)', role: 'superadmin' },
    mode: 'local',
  };
  saveSession(session);
  return session;
}

export async function logoutAdmin() {
  const session = getSession();
  if (isLiveMode() && session?.token && session.mode === 'live') {
    try {
      await postAppsScript({ action: 'logout', token: session.token });
    } catch {}
  }
  saveSession(null);
}

export async function upsertRecord(tableKey, record, summary) {
  const session = getSession();
  if (!session) throw new Error('กรุณาเข้าสู่ระบบผู้ดูแลก่อนบันทึกข้อมูล');

  if (isLiveMode()) {
    return postAppsScript({ action: 'upsertRow', token: session.token, table: tableKey, record, summary });
  }

  const db = readLocalDb() || (await fetchInitialSnapshot());
  const list = db[tableKey] || [];
  const keyField = tableKey === 'geoMaster' ? 'geo_code' : 'id';
  const nextRecord = { ...record };
  if (!nextRecord[keyField]) nextRecord[keyField] = `${tableKey}-${Date.now()}`;

  const idx = list.findIndex((item) => String(item[keyField]) === String(nextRecord[keyField]));
  const op = idx >= 0 ? 'UPDATE' : 'CREATE';
  if (idx >= 0) list[idx] = nextRecord;
  else list.push(nextRecord);

  db[tableKey] = list;
  db.config = db.config || {};
  db.config.lastUpdated = new Date().toISOString().slice(0, 10);
  db.auditLog = db.auditLog || [];
  db.auditLog.unshift({
    timestamp: new Date().toISOString(),
    username: session.user?.username || 'admin',
    action: op,
    table_name: tableKey,
    record_id: nextRecord[keyField],
    summary: summary || `${op === 'CREATE' ? 'เพิ่มข้อมูล' : 'แก้ไขข้อมูล'} (${nextRecord[keyField]})`,
  });
  writeLocalDb(db);
  return { ok: true, operation: op, record: nextRecord };
}

export async function deleteRecord(tableKey, recordId) {
  const session = getSession();
  if (!session) throw new Error('กรุณาเข้าสู่ระบบผู้ดูแลก่อนลบข้อมูล');

  if (isLiveMode()) {
    return postAppsScript({ action: 'deleteRow', token: session.token, table: tableKey, id: recordId });
  }

  const db = readLocalDb() || (await fetchInitialSnapshot());
  const keyField = tableKey === 'geoMaster' ? 'geo_code' : 'id';
  db[tableKey] = (db[tableKey] || []).filter((item) => String(item[keyField]) !== String(recordId));
  db.config = db.config || {};
  db.config.lastUpdated = new Date().toISOString().slice(0, 10);
  db.auditLog = db.auditLog || [];
  db.auditLog.unshift({
    timestamp: new Date().toISOString(),
    username: session.user?.username || 'admin',
    action: 'DELETE',
    table_name: tableKey,
    record_id: recordId,
    summary: `ลบข้อมูลรหัส ${recordId}`,
  });
  writeLocalDb(db);
  return { ok: true, deletedId: recordId };
}

export async function bulkImportRecords(tableKey, records, meta = {}) {
  const session = getSession();
  if (!session) throw new Error('กรุณาเข้าสู่ระบบผู้ดูแลก่อนนำเข้าข้อมูล');
  if (!Array.isArray(records) || !records.length) throw new Error('ไม่พบแถวข้อมูลสำหรับนำเข้า');

  if (isLiveMode()) {
    return postAppsScript({
      action: 'bulkImportRows',
      token: session.token,
      table: tableKey,
      records,
      sourceId: meta.sourceId || 'src-05',
      sourceName: meta.sourceName || tableKey,
      yearBe: meta.yearBe || 2568,
    });
  }

  const db = readLocalDb() || (await fetchInitialSnapshot());
  const list = db[tableKey] || [];
  const keyField = tableKey === 'geoMaster' ? 'geo_code' : 'id';
  let inserted = 0;
  let updated = 0;

  records.forEach((rec, i) => {
    const item = { ...rec };
    if (!item[keyField]) item[keyField] = `${tableKey}-imp-${Date.now()}-${i}`;
    const idx = list.findIndex((x) => String(x[keyField]) === String(item[keyField]));
    if (idx >= 0) {
      list[idx] = { ...list[idx], ...item };
      updated++;
    } else {
      list.push(item);
      inserted++;
    }
  });

  db[tableKey] = list;
  db.syncLog = db.syncLog || [];
  db.syncLog.unshift({
    timestamp: new Date().toISOString(),
    source_id: meta.sourceId || 'src-05',
    source_name: meta.sourceName || tableKey,
    endpoint: 'CSV_BULK_IMPORT',
    year_be: meta.yearBe || 2568,
    status: 'SUCCESS',
    rows_fetched: records.length,
    message: `เพิ่มใหม่ ${inserted} / อัปเดต ${updated} แถว`,
  });
  db.auditLog = db.auditLog || [];
  db.auditLog.unshift({
    timestamp: new Date().toISOString(),
    username: session.user?.username || 'admin',
    action: 'BULK_IMPORT',
    table_name: tableKey,
    record_id: `batch-${records.length}`,
    summary: `นำเข้า CSV แบบกลุ่ม ${records.length} แถว (${tableKey})`,
  });
  writeLocalDb(db);
  return { ok: true, inserted, updated };
}

export async function triggerMophOpenDataSync(year = 2569, kpiId = '') {
  const session = getSession();
  if (!session) throw new Error('กรุณาเข้าสู่ระบบผู้ดูแลก่อนสั่งซิงค์');
  if (!isLiveMode()) {
    throw new Error('การดึงข้อมูลสดจาก opendata.moph.go.th ต้องเชื่อมต่อ Google Apps Script Web App URL ก่อน (เพื่อข้ามข้อจำกัด CORS ของเบราว์เซอร์)');
  }
  return postAppsScript({
    action: 'syncMophOpenData',
    token: session.token,
    year,
    kpiId,
  });
}

export async function changeAdminPassword(currentPassword, newPassword) {
  const session = getSession();
  if (!session) throw new Error('กรุณาเข้าสู่ระบบก่อน');
  if (isLiveMode()) {
    return postAppsScript({ action: 'changePassword', token: session.token, currentPassword, newPassword });
  }
  const localHash = localStorage.getItem('pbh_stats_local_pw_hash') || DEFAULT_LOCAL_ADMIN_HASH;
  const curHash = await sha256Hex(PASSWORD_SALT + currentPassword);
  if (curHash !== localHash) throw new Error('รหัสผ่านเดิมไม่ถูกต้อง');
  if (newPassword.length < 6) throw new Error('รหัสผ่านใหม่ต้องมีอย่างน้อย 6 ตัวอักษร');
  const nextHash = await sha256Hex(PASSWORD_SALT + newPassword);
  localStorage.setItem('pbh_stats_local_pw_hash', nextHash);
  return { ok: true };
}
