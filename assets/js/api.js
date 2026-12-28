/**
 * Dual-Mode Data, RBAC Auth & Backend API Layer (PHIC 6-Source Hub)
 * - Live Mode: connects directly to Google Sheets + MoPH Open Data via Apps Script
 * - Local Preview Mode: uses data/initial-data.json + localStorage until Apps Script URL is set
 */
import { DEFAULT_CONFIG } from './config.js';
import { getThaiDateStr, getThaiIsoTimestamp } from './time.js';

const PASSWORD_SALT = 'pbh-stats-v1:';
const DEFAULT_LOCAL_ADMIN_HASH = '46bbddf33c2870d364901e7421d2893cff3f15fc6c72d15c39ab243e1a16473d'; // phetchabun2569

export function isAdminRole(role) {
  const r = String(role || '').trim().toLowerCase();
  return r === 'superadmin' || r === 'admin';
}

export function canEditDataRole(role) {
  const r = String(role || '').trim().toLowerCase();
  return r === 'superadmin' || r === 'admin' || r === 'data_manager';
}

export function getRoleLabel(role) {
  const r = String(role || 'data_manager').trim().toLowerCase();
  return DEFAULT_CONFIG.ROLE_LABELS[r] || r;
}

export async function sha256Hex(text) {
  const encoded = new TextEncoder().encode(text);
  const hashBuffer = await crypto.subtle.digest('SHA-256', encoded);
  return Array.from(new Uint8Array(hashBuffer))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function decodeBuiltinEndpoint() {
  const b64 = String(DEFAULT_CONFIG.APPS_SCRIPT_ENDPOINT_ENC || '').trim();
  if (!b64) return String(DEFAULT_CONFIG.APPS_SCRIPT_URL || '').trim();
  try {
    const key = `phic${DEFAULT_CONFIG.PROVINCE_CODE}-phetchabun-r${DEFAULT_CONFIG.HEALTH_REGION}#2569`;
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) {
      bytes[i] = bin.charCodeAt(i) ^ key.charCodeAt(i % key.length) ^ ((i * 31 + 17) & 0xff);
    }
    return new TextDecoder().decode(bytes).trim();
  } catch {
    return String(DEFAULT_CONFIG.APPS_SCRIPT_URL || '').trim();
  }
}

export function hasBuiltinApiEndpoint() {
  return Boolean(DEFAULT_CONFIG.APPS_SCRIPT_ENDPOINT_ENC || DEFAULT_CONFIG.APPS_SCRIPT_URL);
}

export function getCustomApiUrl() {
  return (localStorage.getItem(DEFAULT_CONFIG.STORAGE_KEYS.API_URL) || '').trim();
}

export function getApiUrl() {
  return getCustomApiUrl() || decodeBuiltinEndpoint();
}

export function setApiUrl(url) {
  const prev = getApiUrl();
  const cleaned = String(url || '').trim();
  if (cleaned) localStorage.setItem(DEFAULT_CONFIG.STORAGE_KEYS.API_URL, cleaned);
  else localStorage.removeItem(DEFAULT_CONFIG.STORAGE_KEYS.API_URL);

  const next = getApiUrl();
  // If active endpoint changed, clear old session so stale tokens are never reused.
  const changed = prev !== next;
  if (changed) {
    saveSession(null);
  }
  return { changed, mode: next ? 'live' : 'local' };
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

function readLocalUsers() {
  try {
    const raw = localStorage.getItem(DEFAULT_CONFIG.STORAGE_KEYS.LOCAL_USERS);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    }
  } catch {}
  const legacyHash = localStorage.getItem('pbh_stats_local_pw_hash') || DEFAULT_LOCAL_ADMIN_HASH;
  const initial = [
    {
      username: 'admin',
      display_name: 'ผู้ดูแลระบบ สสจ.เพชรบูรณ์',
      role: 'superadmin',
      department: 'กลุ่มงานพัฒนายุทธศาสตร์สาธารณสุข สสจ.เพชรบูรณ์',
      password_sha256: legacyHash,
      active: true,
      created_at: '2026-12-27T13:30:00Z',
      updated_at: '2026-12-27T13:30:00Z',
    },
  ];
  writeLocalUsers(initial);
  return initial;
}

function writeLocalUsers(users) {
  localStorage.setItem(DEFAULT_CONFIG.STORAGE_KEYS.LOCAL_USERS, JSON.stringify(users));
}

function stripPassword(u) {
  return {
    username: u.username,
    display_name: u.display_name,
    role: u.role,
    department: u.department || '',
    active: u.active !== false,
    created_at: u.created_at || '',
    updated_at: u.updated_at || '',
  };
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

function appendLocalAudit(db, username, action, tableName, recordId, summary) {
  db.auditLog = db.auditLog || [];
  db.auditLog.unshift({
    timestamp: getThaiIsoTimestamp(),
    username: username || 'admin',
    action,
    table_name: tableName,
    record_id: recordId || '',
    summary: summary || '',
  });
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
    if (json.code === 'UNAUTHORIZED') {
      saveSession(null);
    }
    const err = new Error(json.error || 'การดำเนินการล้มเหลว');
    err.code = json.code;
    throw err;
  }
  return json;
}

function requireActiveSession() {
  const session = getSession();
  if (!session) throw new Error('กรุณาเข้าสู่ระบบก่อนดำเนินการ');
  if (isLiveMode() && session.mode !== 'live') {
    saveSession(null);
    const err = new Error('ระบบเพิ่งเชื่อมต่อ Google Sheets Live กรุณาเข้าสู่ระบบใหม่อีกครั้งเพื่อรับสิทธิ์จาก Google Sheets');
    err.code = 'UNAUTHORIZED';
    throw err;
  }
  return session;
}

export async function testAppsScriptConnection(url) {
  const target = String(url || '').trim() || getApiUrl();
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
      if (!json.data.strategicSituation) {
        try {
          const snap = await fetchInitialSnapshot();
          if (snap?.strategicSituation) json.data.strategicSituation = snap.strategicSituation;
        } catch {}
      }
      return { mode: 'live', syncedAt: json.timestamp || getThaiIsoTimestamp(), data: json.data };
    } catch (err) {
      const fallback = readLocalDb() || (await fetchInitialSnapshot());
      return { mode: 'fallback', error: err.message, syncedAt: getThaiIsoTimestamp(), data: fallback };
    }
  }

  let local = readLocalDb();
  if (!local || !local.dataSources || !local.geoMaster || !local.strategicSituation) {
    local = await fetchInitialSnapshot();
    writeLocalDb(local);
  }
  return { mode: 'local', syncedAt: local.config?.lastUpdated || getThaiIsoTimestamp(), data: local };
}

export async function loginAdmin(username, password) {
  const cleanUser = String(username || '').trim().toLowerCase();
  if (isLiveMode()) {
    const res = await postAppsScript({ action: 'login', username: cleanUser, password });
    const session = { token: res.token, user: res.user, mode: 'live' };
    saveSession(session);
    return session;
  }
  const users = readLocalUsers();
  const candidateHash = await sha256Hex(PASSWORD_SALT + password);
  const found = users.find(
    (u) =>
      String(u.username || '').trim().toLowerCase() === cleanUser &&
      u.active !== false &&
      String(u.password_sha256 || '').trim() === candidateHash
  );
  if (!found) {
    throw new Error('ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง หรือบัญชีถูกระงับการใช้งาน');
  }
  const session = {
    token: 'local-' + Date.now(),
    user: {
      username: found.username,
      display_name: found.display_name || found.username,
      role: found.role || 'data_manager',
      department: found.department || '',
    },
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

/* ==================== USER & ROLE MANAGEMENT ==================== */

export async function listAdminUsers() {
  const session = requireActiveSession();
  if (!isAdminRole(session.user?.role)) {
    throw new Error('เฉพาะผู้ดูแลระบบ (Admin) เท่านั้นที่สามารถดูรายชื่อผู้ใช้งานได้');
  }
  if (isLiveMode()) {
    const res = await postAppsScript({ action: 'listUsers', token: session.token });
    return res.users || [];
  }
  return readLocalUsers().map(stripPassword);
}

export async function upsertAdminUser(userPayload) {
  const session = requireActiveSession();
  if (!isAdminRole(session.user?.role)) {
    throw new Error('เฉพาะผู้ดูแลระบบ (Admin) เท่านั้นที่สามารถจัดการสิทธิ์ผู้ใช้งานได้');
  }
  if (isLiveMode()) {
    return postAppsScript({ action: 'upsertUser', token: session.token, user: userPayload });
  }

  const username = String(userPayload.username || '').trim().toLowerCase();
  const displayName = String(userPayload.display_name || '').trim();
  const role = String(userPayload.role || 'data_manager').trim().toLowerCase();
  const department = String(userPayload.department || '').trim();
  const active = userPayload.active !== false;
  const password = String(userPayload.password || '');

  if (!/^[a-z0-9._-]{3,32}$/.test(username)) {
    throw new Error('ชื่อผู้ใช้ต้องเป็นภาษาอังกฤษหรือตัวเลข 3–32 ตัวอักษร (รองรับ . _ -)');
  }
  if (!displayName) throw new Error('กรุณาระบุชื่อ-นามสกุล');
  if (!['superadmin', 'admin', 'data_manager'].includes(role)) {
    throw new Error('สิทธิ์ผู้ใช้งานไม่ถูกต้อง');
  }

  const users = readLocalUsers();
  const idx = users.findIndex((u) => String(u.username).trim().toLowerCase() === username);
  const activeAdmins = users.filter((u) => u.active !== false && isAdminRole(u.role)).length;
  const nowIso = getThaiIsoTimestamp();

  if (idx >= 0) {
    const prev = users[idx];
    const wasActiveAdmin = prev.active !== false && isAdminRole(prev.role);
    const willBeActiveAdmin = active && isAdminRole(role);
    if (wasActiveAdmin && !willBeActiveAdmin && activeAdmins <= 1) {
      throw new Error('ไม่สามารถลดสิทธิ์หรือปิดการใช้งานผู้ดูแลระบบคนสุดท้ายของระบบได้');
    }
    const next = {
      ...prev,
      display_name: displayName,
      role,
      department,
      active,
      updated_at: nowIso,
    };
    if (password) {
      if (password.length < 6) throw new Error('รหัสผ่านใหม่ต้องมีอย่างน้อย 6 ตัวอักษร');
      next.password_sha256 = await sha256Hex(PASSWORD_SALT + password);
    }
    users[idx] = next;
    writeLocalUsers(users);
    const db = readLocalDb();
    if (db) {
      appendLocalAudit(db, session.user?.username, 'UPDATE_USER', 'AdminUsers', username, `แก้ไขสิทธิ์ผู้ใช้ ${username} → ${role}`);
      writeLocalDb(db);
    }
    return { ok: true, operation: 'UPDATE', username };
  } else {
    if (password.length < 6) throw new Error('กรุณากำหนดรหัสผ่านเริ่มต้นอย่างน้อย 6 ตัวอักษร');
    const hash = await sha256Hex(PASSWORD_SALT + password);
    users.push({
      username,
      display_name: displayName,
      role,
      department,
      password_sha256: hash,
      active,
      created_at: nowIso,
      updated_at: nowIso,
    });
    writeLocalUsers(users);
    const db = readLocalDb();
    if (db) {
      appendLocalAudit(db, session.user?.username, 'CREATE_USER', 'AdminUsers', username, `เพิ่มผู้ใช้งานใหม่ ${username} (สิทธิ์: ${role})`);
      writeLocalDb(db);
    }
    return { ok: true, operation: 'CREATE', username };
  }
}

export async function resetAdminUserPassword(username, newPassword) {
  const session = requireActiveSession();
  if (!isAdminRole(session.user?.role)) {
    throw new Error('เฉพาะผู้ดูแลระบบ (Admin) เท่านั้นที่สามารถรีเซ็ตรหัสผ่านได้');
  }
  const target = String(username || '').trim().toLowerCase();
  if (String(newPassword || '').length < 6) {
    throw new Error('รหัสผ่านใหม่ต้องมีอย่างน้อย 6 ตัวอักษร');
  }
  if (isLiveMode()) {
    return postAppsScript({ action: 'resetUserPassword', token: session.token, username: target, newPassword });
  }
  const users = readLocalUsers();
  const idx = users.findIndex((u) => String(u.username).trim().toLowerCase() === target);
  if (idx === -1) throw new Error(`ไม่พบบัญชีผู้ใช้ ${target}`);
  users[idx].password_sha256 = await sha256Hex(PASSWORD_SALT + newPassword);
  users[idx].updated_at = getThaiIsoTimestamp();
  writeLocalUsers(users);
  if (target === 'admin') localStorage.setItem('pbh_stats_local_pw_hash', users[idx].password_sha256);
  const db = readLocalDb();
  if (db) {
    appendLocalAudit(db, session.user?.username, 'SECURITY', 'AdminUsers', target, `รีเซ็ตรหัสผ่านให้บัญชี ${target}`);
    writeLocalDb(db);
  }
  return { ok: true, username: target, savedTo: 'local_browser' };
}

export async function deleteAdminUser(username) {
  const session = requireActiveSession();
  if (!isAdminRole(session.user?.role)) {
    throw new Error('เฉพาะผู้ดูแลระบบ (Admin) เท่านั้นที่สามารถลบบัญชีผู้ใช้ได้');
  }
  const target = String(username || '').trim().toLowerCase();
  if (target === String(session.user?.username || '').trim().toLowerCase()) {
    throw new Error('ไม่สามารถลบบัญชีที่กำลังเข้าสู่ระบบอยู่ได้');
  }
  if (isLiveMode()) {
    return postAppsScript({ action: 'deleteUser', token: session.token, username: target });
  }
  const users = readLocalUsers();
  const targetUser = users.find((u) => String(u.username).trim().toLowerCase() === target);
  if (!targetUser) throw new Error(`ไม่พบบัญชีผู้ใช้ ${target}`);
  const activeAdmins = users.filter((u) => u.active !== false && isAdminRole(u.role)).length;
  if (targetUser.active !== false && isAdminRole(targetUser.role) && activeAdmins <= 1) {
    throw new Error('ไม่สามารถลบผู้ดูแลระบบคนสุดท้ายของระบบได้');
  }
  writeLocalUsers(users.filter((u) => String(u.username).trim().toLowerCase() !== target));
  const db = readLocalDb();
  if (db) {
    appendLocalAudit(db, session.user?.username, 'DELETE_USER', 'AdminUsers', target, `ลบบัญชีผู้ใช้งาน ${target}`);
    writeLocalDb(db);
  }
  return { ok: true, deletedUsername: target };
}

/* ==================== DATA CRUD & SYNC ==================== */

export async function upsertRecord(tableKey, record, summary) {
  const session = requireActiveSession();
  if (!canEditDataRole(session.user?.role)) throw new Error('คุณไม่มีสิทธิ์บันทึกข้อมูล');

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
  db.config.lastUpdated = getThaiDateStr();
  appendLocalAudit(
    db,
    session.user?.username,
    op,
    tableKey,
    nextRecord[keyField],
    summary || `${op === 'CREATE' ? 'เพิ่มข้อมูล' : 'แก้ไขข้อมูล'} (${nextRecord[keyField]})`
  );
  writeLocalDb(db);
  return { ok: true, operation: op, record: nextRecord };
}

export async function deleteRecord(tableKey, recordId) {
  const session = requireActiveSession();
  if (!canEditDataRole(session.user?.role)) throw new Error('คุณไม่มีสิทธิ์ลบข้อมูล');

  if (isLiveMode()) {
    return postAppsScript({ action: 'deleteRow', token: session.token, table: tableKey, id: recordId });
  }

  const db = readLocalDb() || (await fetchInitialSnapshot());
  const keyField = tableKey === 'geoMaster' ? 'geo_code' : 'id';
  db[tableKey] = (db[tableKey] || []).filter((item) => String(item[keyField]) !== String(recordId));
  db.config = db.config || {};
  db.config.lastUpdated = getThaiDateStr();
  appendLocalAudit(db, session.user?.username, 'DELETE', tableKey, recordId, `ลบข้อมูลรหัส ${recordId}`);
  writeLocalDb(db);
  return { ok: true, deletedId: recordId };
}

export async function bulkImportRecords(tableKey, records, meta = {}) {
  const session = requireActiveSession();
  if (!canEditDataRole(session.user?.role)) throw new Error('คุณไม่มีสิทธิ์นำเข้าข้อมูล');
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
    timestamp: getThaiIsoTimestamp(),
    source_id: meta.sourceId || 'src-05',
    source_name: meta.sourceName || tableKey,
    endpoint: 'CSV_BULK_IMPORT',
    year_be: meta.yearBe || 2568,
    status: 'SUCCESS',
    rows_fetched: records.length,
    message: `เพิ่มใหม่ ${inserted} / อัปเดต ${updated} แถว`,
  });
  appendLocalAudit(db, session.user?.username, 'BULK_IMPORT', tableKey, `batch-${records.length}`, `นำเข้า CSV แบบกลุ่ม ${records.length} แถว (${tableKey})`);
  writeLocalDb(db);
  return { ok: true, inserted, updated };
}

export async function triggerMophOpenDataSync(year = 2569, kpiId = '') {
  const session = requireActiveSession();
  if (!canEditDataRole(session.user?.role)) throw new Error('คุณไม่มีสิทธิ์สั่งซิงค์ข้อมูล');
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

export async function triggerDopaSync({ yearBe = 2569, month = 12, includeSubdistricts = false, dryRun = false } = {}) {
  const session = requireActiveSession();
  if (!canEditDataRole(session.user?.role)) throw new Error('คุณไม่มีสิทธิ์สั่งซิงค์ข้อมูล DOPA');
  if (!isLiveMode()) {
    throw new Error('การดึงข้อมูลสดจาก DOPA (PB-HSI) ต้องเชื่อมต่อ Google Apps Script Web App URL ก่อน');
  }
  return postAppsScript({
    action: 'syncDopaPopulation',
    token: session.token,
    yearBe,
    month,
    includeSubdistricts,
    dryRun,
  });
}

export async function triggerHcodeSync({ mode = 'pbhsi', apiUrl = '', apiToken = '', dryRun = false } = {}) {
  const session = requireActiveSession();
  if (!canEditDataRole(session.user?.role)) throw new Error('คุณไม่มีสิทธิ์ซิงค์ทะเบียนหน่วยบริการ HCODE');
  if (!isLiveMode()) {
    throw new Error('การซิงค์ทะเบียนหน่วยบริการผ่าน API ต้องเชื่อมต่อ Google Apps Script Web App URL ก่อน');
  }
  return postAppsScript({
    action: 'syncHcodeFacilities',
    token: session.token,
    mode,
    apiUrl,
    apiToken,
    dryRun,
  });
}

export async function changeAdminPassword(currentPassword, newPassword) {
  const session = requireActiveSession();
  if (String(newPassword || '').length < 6) {
    throw new Error('รหัสผ่านใหม่ต้องมีอย่างน้อย 6 ตัวอักษร');
  }

  if (isLiveMode()) {
    const res = await postAppsScript({
      action: 'changePassword',
      token: session.token,
      currentPassword,
      newPassword,
    });
    return { ok: true, savedTo: res.savedTo || 'google_sheets', username: res.username || session.user?.username };
  }

  const users = readLocalUsers();
  const targetUser = String(session.user?.username || '').trim().toLowerCase();
  const idx = users.findIndex((u) => String(u.username || '').trim().toLowerCase() === targetUser);
  if (idx === -1) throw new Error('ไม่พบบัญชีผู้ใช้งานในระบบ');

  const curHash = await sha256Hex(PASSWORD_SALT + currentPassword);
  if (curHash !== String(users[idx].password_sha256 || '').trim()) {
    throw new Error('รหัสผ่านเดิมไม่ถูกต้อง');
  }
  const nextHash = await sha256Hex(PASSWORD_SALT + newPassword);
  users[idx].password_sha256 = nextHash;
  users[idx].updated_at = getThaiIsoTimestamp();
  writeLocalUsers(users);
  if (targetUser === 'admin') {
    localStorage.setItem('pbh_stats_local_pw_hash', nextHash);
  }
  const db = readLocalDb();
  if (db) {
    appendLocalAudit(db, session.user?.username, 'SECURITY', 'AdminUsers', targetUser, 'เปลี่ยนรหัสผ่านสำเร็จ (โหมดสาธิตในเบราว์เซอร์)');
    writeLocalDb(db);
  }
  return { ok: true, savedTo: 'local_browser', username: targetUser };
}

/**
 * Fetch Registration · Health Checkup Dashboard data via Google Apps Script server-side proxy
 * to bypass browser CORS restrictions when polling doctor-assist.moph.go.th.
 */
export async function fetchRegistrationViaProxy({
  endpointUrl = DEFAULT_CONFIG.DOCTOR_ASSIST_DASHBOARD_URL,
  method = 'GET',
  provinceCode = DEFAULT_CONFIG.PROVINCE_CODE,
  forceRefresh = false,
} = {}) {
  const apiUrl = getApiUrl();
  if (!apiUrl) {
    throw new Error('ยังไม่ได้ตั้งค่า Google Apps Script Web App URL');
  }
  const params = new URLSearchParams({
    action: 'getRegistrationLive',
    url: String(endpointUrl || DEFAULT_CONFIG.DOCTOR_ASSIST_DASHBOARD_URL).trim(),
    method: String(method || 'GET').toUpperCase(),
    province: String(provinceCode || DEFAULT_CONFIG.PROVINCE_CODE),
  });
  if (forceRefresh) params.set('nocache', '1');

  const sep = apiUrl.includes('?') ? '&' : '?';
  const res = await fetch(`${apiUrl}${sep}${params.toString()}`, {
    redirect: 'follow',
    cache: 'no-store',
  });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status}: ไม่สามารถเชื่อมต่อ Apps Script Proxy ได้`);
  }
  const json = await res.json();
  if (!json.ok) {
    throw new Error(json.error || 'Apps Script Proxy ไม่สามารถดึงข้อมูลจากต้นทางได้');
  }
  return json;
}

/**
 * Persist a normalized Registration snapshot to Google Sheets (HealthCheck_Registration tab)
 * when an admin or data_manager is signed in.
 */
export async function saveRegistrationSnapshotToSheet(snapshot) {
  const session = requireActiveSession();
  if (!canEditDataRole(session.user?.role)) {
    throw new Error('คุณไม่มีสิทธิ์บันทึก Snapshot ลง Google Sheets');
  }
  if (!isLiveMode()) {
    throw new Error('ต้องเชื่อมต่อ Google Apps Script Web App URL ก่อน');
  }
  return postAppsScript({
    action: 'saveRegistrationSnapshot',
    token: session.token,
    snapshot,
  });
}

