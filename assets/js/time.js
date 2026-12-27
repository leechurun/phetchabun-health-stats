/**
 * Thailand TimeZone Utilities (Asia/Bangkok · UTC+7 / ICT)
 * Ensures all timestamps across the portal render and save in Thailand time.
 */

export const THAI_TIMEZONE = 'Asia/Bangkok';

/**
 * Returns current date as YYYY-MM-DD in Asia/Bangkok
 */
export function getThaiDateStr(date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: THAI_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const map = Object.fromEntries(parts.map((p) => [p.type, p.value]));
  return `${map.year}-${map.month}-${map.day}`;
}

/**
 * Returns current ISO-8601 timestamp with +07:00 offset in Asia/Bangkok
 */
export function getThaiIsoTimestamp(date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: THAI_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).formatToParts(date);
  const map = Object.fromEntries(parts.map((p) => [p.type, p.value]));
  const hour = map.hour === '24' ? '00' : map.hour;
  return `${map.year}-${map.month}-${map.day}T${hour}:${map.minute}:${map.second}+07:00`;
}

/**
 * Format any ISO string / Date into compact Thailand time (e.g. "27 ธ.ค. 2569 23:22 น.")
 */
export function formatThaiDateTime(value) {
  if (!value) return '—';
  const str = String(value).trim();
  if (!str) return '—';
  // If already a Thai formatted string with น.
  if (str.includes('น.')) return str;
  // Normalize "YYYY-MM-DD HH:mm" (already stored as Thailand local time in Sheets)
  let d;
  if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}(:\d{2})?$/.test(str)) {
    d = new Date(str.replace(' ', 'T') + '+07:00');
  } else if (/^\d{4}-\d{2}-\d{2}$/.test(str)) {
    d = new Date(str + 'T00:00:00+07:00');
    if (!Number.isNaN(d.getTime())) {
      return new Intl.DateTimeFormat('th-TH', {
        timeZone: THAI_TIMEZONE,
        day: 'numeric',
        month: 'short',
        year: 'numeric',
      }).format(d);
    }
    return str;
  } else {
    d = new Date(str);
  }
  if (Number.isNaN(d.getTime())) return str;

  const datePart = new Intl.DateTimeFormat('th-TH', {
    timeZone: THAI_TIMEZONE,
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(d);

  const timePart = new Intl.DateTimeFormat('th-TH', {
    timeZone: THAI_TIMEZONE,
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(d);

  return `${datePart} ${timePart} น.`;
}

/**
 * Format live Thailand clock label (e.g. "27 ธ.ค. 2569 · 23:25 น. (เวลาไทย)")
 */
export function getNowThaiLabel() {
  return `${formatThaiDateTime(new Date())} (เวลาประเทศไทย)`;
}
