/**
 * System Configuration — Phetchabun Provincial Health Information Center (PHIC)
 * ศูนย์ข้อมูลข่าวสารสถิติสาธารณสุขจังหวัดเพชรบูรณ์ (รหัสจังหวัด 67 · เขตสุขภาพที่ 2 · เวลาประเทศไทย Asia/Bangkok)
 */
export const DEFAULT_CONFIG = {
  // ปลายทาง Apps Script ส่วนกลาง (เข้ารหัสไว้เพื่อไม่ให้เห็น URL จริงในไฟล์ GitHub)
  APPS_SCRIPT_URL: '',
  APPS_SCRIPT_ENDPOINT_ENC: 'CSxSfcihybUSLkFsnbGP8ABiKgA7gO2DrUcyXnXQ64yuC2V7RYKzy/4RPwQ66sCO5UwhNUJu6ufZxSs1ZULJuNvBVTt1F5rCtusOAUBnt9iZiM45N1xIkOnL6BVfXCjy55W+UDJde4POnP0/DA5ymazC',

  PROVINCE_CODE: '67',
  HEALTH_REGION: '2',
  TIMEZONE: 'Asia/Bangkok',
  SPREADSHEET_ID: '1MLGWc_eOe6D4ZyxoXHBdM71wIC7XcQjonGbqg7SmXM0',
  SPREADSHEET_URL: 'https://docs.google.com/spreadsheets/d/1MLGWc_eOe6D4ZyxoXHBdM71wIC7XcQjonGbqg7SmXM0/edit',
  DRIVE_FOLDER_URL: 'https://drive.google.com/drive/folders/1Oqdedl_IQ4I7GI-xfevSxjicxyt4Bgij',
  GITHUB_REPO_URL: 'https://github.com/leechurun/phetchabun-health-stats',
  STRATEGIC_PORTAL_URL: 'https://script.google.com/macros/s/AKfycbyOBVyHlz5cEl0oo7PdJw1q0frhR5tXdbjrdqN5i_LKVPu8iCK3u4LSxaUyFm6YQhBp/exec',
  HCODE_DASHBOARD_URL: 'https://hcode.moph.go.th/dashboard/',
  HCODE_CODE_SEARCH_URL: 'https://hcode.moph.go.th/code/',
  DOPA_STAT_BY_YEAR_URL: 'https://stat.bora.dopa.go.th/new_stat/webPage/statByYear.php',
  POPS_REF_URL: 'https://dashboard.spo.moph.go.th/popsuphanburi/',

  AGENCY_TH: 'สำนักงานสาธารณสุขจังหวัดเพชรบูรณ์',
  AGENCY_EN: 'Phetchabun Provincial Public Health Office',
  REPORT_TITLE_TH: 'ศูนย์ข้อมูลข่าวสารสถิติสาธารณสุขจังหวัดเพชรบูรณ์',
  REPORT_TITLE_EN: 'Phetchabun Provincial Public Health Information Center (PHIC)',

  ROLE_LABELS: {
    superadmin: 'ผู้ดูแลระบบหลัก (Super Admin)',
    admin: 'ผู้ดูแลระบบ (Admin)',
    data_manager: 'ผู้จัดการข้อมูล (Data Manager)',
  },

  STORAGE_KEYS: {
    API_URL: 'pbh_stats_apps_script_url',
    LOCAL_DB: 'pbh_stats_local_db_v8',
    LOCAL_USERS: 'pbh_stats_local_users_v1',
    SESSION: 'pbh_stats_admin_session',
    LANG: 'pbh_stats_lang_mode',
    CALC_MODE: 'pbh_stats_calc_mode',
  },
};

/**
 * Deduplicated Key Statistics Tables ("สถิติข้อมูลที่สำคัญ"):
 * - Overlapping Vital Stats (T-1.5 + T-7.2) & Causes of Death (T-5.3) are consolidated into
 *   Strategic Planning Group authoritative tables (zero duplicate tabs).
 * - Non-overlapping health resource tables (T-5.4, T-5.5, T-5.6) are preserved cleanly.
 */
export const TABLE_META = {
  strat_vital: {
    code: 'STRAT-VITAL',
    sheetName: 'T1_5_VitalStats',
    sourceBadge: 'กลุ่มงานพัฒนายุทธศาสตร์สาธารณสุข (แทน T-1.5 & T-7.2 ที่ซ้ำ)',
    shortTh: 'พลวัตประชากรและสถิติชีพ (กลุ่มงานยุทธศาสตร์)',
    titleTh: 'สถิติพลวัตประชากร การเกิดมีชีพ การตาย (แยกเพศ) อัตราเพิ่มตามธรรมชาติ ทารกตาย และมารดาตาย พ.ศ. 2564 - 2568',
    titleEn: 'Vital Statistics & Population Dynamics by Sex, Natural Growth, Infant and Maternal Mortality: 2021 - 2025',
    footnotesTh: [
      'บูรณาการและคัดกรองข้อมูลซ้ำจากตาราง T-1.5 และ T-7.2 ให้ใช้ฐานกลางจากกลุ่มงานพัฒนายุทธศาสตร์สาธารณสุขเป็นแหล่งอ้างอิงเดียว',
      '1/ อัตราเกิด อัตราตาย และอัตราเพิ่มตามธรรมชาติ ต่อประชากร 1,000 คน (อัตราเพิ่มตามธรรมชาติ = อัตราเกิด − อัตราตาย)',
      '2/ อัตราทารกตายต่อการเกิดมีชีพ 1,000 คน · 3/ อัตรามารดาตายต่อการเกิดมีชีพ 100,000 คน',
    ],
    footnotesEn: [
      'Consolidated Strategic Planning Group vital statistics (deduplicated from T-1.5 & T-7.2).',
      '1/ Crude birth, death, and natural growth rate per 1,000 population.',
      '2/ Infant mortality per 1,000 live births; 3/ Maternal mortality per 100,000 live births.',
    ],
  },
  strat_causes: {
    code: 'STRAT-TOP10',
    sheetName: 'T5_3_CausesOfDeath',
    sourceBadge: 'กลุ่มงานพัฒนายุทธศาสตร์สาธารณสุข (แทน T-5.3 ที่ซ้ำ)',
    shortTh: 'สาเหตุการตายสำคัญ Top 10 (กลุ่มงานยุทธศาสตร์)',
    titleTh: 'สาเหตุการตายสำคัญ (Top 10 Causes of Death) จำแนกตามเพศและอัตราตายต่อแสนประชากร พ.ศ. 2567 - 2568',
    titleEn: 'Leading Causes of Death by Sex and Rate per 100,000 Population (Strategic Health Database): 2024 - 2025',
    footnotesTh: [
      'ใช้ฐานข้อมูลสาเหตุการตายสำคัญจากกลุ่มงานพัฒนายุทธศาสตร์สาธารณสุขเป็นแหล่งอ้างอิงเดียว (เชื่อมโยงตรงกับกราฟ Top 10 บนหน้าแรก)',
      'อัตราตายต่อประชากร 100,000 คน อ้างอิงฐานประชากรกลางปีจังหวัดเพชรบูรณ์',
    ],
    footnotesEn: [
      'Authoritative Strategic Planning Group leading causes of death (synchronized with Homepage Top 10).',
    ],
  },
  t5_4: {
    code: 'T-5.4',
    sheetName: 'T5_4_HospitalsByType',
    sourceBadge: 'ข้อมูลทรัพยากรสาธารณสุข (ไม่ซ้ำ)',
    shortTh: 'เตียง บุคลากร และผู้ป่วยตามสังกัด',
    titleTh: 'สถานพยาบาลที่มีเตียงผู้ป่วยรับไว้ค้างคืน จำนวนเตียง บุคลากร และผู้ป่วย จำแนกตามประเภทและสังกัด พ.ศ. 2568',
    titleEn: 'Hospitals with Bed, Beds, Health Personnel and Patients by Type and Jurisdiction: 2025',
    footnotesTh: [
      '* ไม่มีข้อมูลจาก รพ.สต. สังกัด อบจ. และหน่วยงานนอกสังกัดกระทรวงสาธารณสุข',
    ],
    footnotesEn: [
      '* Excludes sub-district health promoting hospitals under PAO and agencies outside MOPH.',
    ],
  },
  t5_5: {
    code: 'T-5.5',
    sheetName: 'T5_5_FacilitiesByDistrict',
    sourceBadge: 'ข้อมูลทรัพยากรสาธารณสุข (ไม่ซ้ำ)',
    shortTh: 'สถานพยาบาลรายอำเภอ (11 อำเภอ)',
    titleTh: 'จำนวนสถานพยาบาล จำแนกตามประเภทและอำเภอ จังหวัดเพชรบูรณ์ ปีงบประมาณ 2568',
    titleEn: 'Hospital and Medical Establishments by Type and District: Fiscal Year 2025',
    footnotesTh: [
      '1/ รวมโรงพยาบาลของรัฐ รัฐวิสาหกิจและองค์การอิสระ และเทศบาล (ไม่รวมโรงพยาบาลประเภทบริการเฉพาะทาง)',
      '2/ โรงพยาบาลส่งเสริมสุขภาพตำบล หมายถึง หน่วยบริการสาธารณสุขปฐมภูมิระดับตำบล',
    ],
    footnotesEn: [
      '1/ Includes government, state enterprise, and municipality hospitals.',
      '2/ Sub-district health promoting hospitals (primary care centers).',
    ],
  },
  t5_6: {
    code: 'T-5.6',
    sheetName: 'T5_6_PersonnelByDistrict',
    sourceBadge: 'ข้อมูลทรัพยากรสาธารณสุข (ไม่ซ้ำ)',
    shortTh: 'บุคลากรทางการแพทย์รายอำเภอ',
    titleTh: 'บุคลากรทางการแพทย์และอัตราส่วนประชากรต่อบุคลากร จำแนกตามอำเภอ พ.ศ. 2568',
    titleEn: 'Health Personnel and Population-to-Personnel Ratios by District: 2025',
    footnotesTh: [
      'อัตราส่วนประชากรต่อบุคลากรทางการแพทย์ คำนวณจากประชากรกลางปีจังหวัดเพชรบูรณ์ (ปี 2568: 955,473 คน)',
    ],
    footnotesEn: [
      'Ratio of population to health personnel calculated using Phetchabun mid-year population (2025: 955,473).',
    ],
  },
};

export const DISTRICTS_PHETCHABUN = [
  { code: '6701', th: 'อำเภอเมืองเพชรบูรณ์', en: 'Mueang Phetchabun District' },
  { code: '6702', th: 'อำเภอชนแดน', en: 'Chon Daen District' },
  { code: '6703', th: 'อำเภอหล่มสัก', en: 'Lom Sak District' },
  { code: '6704', th: 'อำเภอหล่มเก่า', en: 'Lom Kao District' },
  { code: '6705', th: 'อำเภอวิเชียรบุรี', en: 'Wichian Buri District' },
  { code: '6706', th: 'อำเภอศรีเทพ', en: 'Si Thep District' },
  { code: '6707', th: 'อำเภอหนองไผ่', en: 'Nong Phai District' },
  { code: '6708', th: 'อำเภอบึงสามพัน', en: 'Bueng Sam Phan District' },
  { code: '6709', th: 'อำเภอน้ำหนาว', en: 'Nam Nao District' },
  { code: '6710', th: 'อำเภอวังโป่ง', en: 'Wang Pong District' },
  { code: '6711', th: 'อำเภอเขาค้อ', en: 'Khao Kho District' },
];

export const DISTRICT_GEO_STATS = [
  { code: '6701', th: 'อำเภอเมืองเพชรบูรณ์', shortTh: 'เมืองฯ', subdistricts: 17, villages: 216, area_km2: 2281.00, households_base: 56540, dopa_ref_2567: 200160 },
  { code: '6702', th: 'อำเภอชนแดน', shortTh: 'ชนแดน', subdistricts: 9, villages: 139, area_km2: 1137.00, households_base: 21134, dopa_ref_2567: 74818 },
  { code: '6703', th: 'อำเภอหล่มสัก', shortTh: 'หล่มสัก', subdistricts: 23, villages: 251, area_km2: 1535.35, households_base: 43133, dopa_ref_2567: 152702 },
  { code: '6704', th: 'อำเภอหล่มเก่า', shortTh: 'หล่มเก่า', subdistricts: 9, villages: 98, area_km2: 927.07, households_base: 18121, dopa_ref_2567: 64154 },
  { code: '6705', th: 'อำเภอวิเชียรบุรี', shortTh: 'วิเชียรบุรี', subdistricts: 14, villages: 189, area_km2: 1632.00, households_base: 35888, dopa_ref_2567: 127052 },
  { code: '6706', th: 'อำเภอศรีเทพ', shortTh: 'ศรีเทพ', subdistricts: 7, villages: 106, area_km2: 810.00, households_base: 19396, dopa_ref_2567: 68665 },
  { code: '6707', th: 'อำเภอหนองไผ่', shortTh: 'หนองไผ่', subdistricts: 13, villages: 142, area_km2: 1360.20, households_base: 30462, dopa_ref_2567: 107843 },
  { code: '6708', th: 'อำเภอบึงสามพัน', shortTh: 'บึงสามพัน', subdistricts: 9, villages: 123, area_km2: 489.80, households_base: 19807, dopa_ref_2567: 70122 },
  { code: '6709', th: 'อำเภอน้ำหนาว', shortTh: 'น้ำหนาว', subdistricts: 4, villages: 30, area_km2: 620.00, households_base: 5256, dopa_ref_2567: 18608 },
  { code: '6710', th: 'อำเภอวังโป่ง', shortTh: 'วังโป่ง', subdistricts: 5, villages: 64, area_km2: 543.00, households_base: 9827, dopa_ref_2567: 34789 },
  { code: '6711', th: 'อำเภอเขาค้อ', shortTh: 'เขาค้อ', subdistricts: 7, villages: 72, area_km2: 1333.00, households_base: 11809, dopa_ref_2567: 41805 },
];

/**
 * Official MOPH New 9-Digit Health Facility Code (รหัสหน่วยงานบริการสุขภาพ 9 หลักรูปแบบใหม่ ปีงบประมาณ พ.ศ. 2568)
 * Ref: กองยุทธศาสตร์และแผนงาน สป.สธ. (สธ 0209.12/35777, มีผลบังคับใช้ 1 เม.ย. 2568)
 * Format for facilities with legacy 5-digit HCODE: [Group A-Z][Cycle A-Z]00[5-digit HCODE]
 */
export const HCODE9_GROUPS = {
  A: 'สำนักงานสาธารณสุขจังหวัด (สสจ.)',
  B: 'สำนักงานสาธารณสุขอำเภอ (สสอ.)',
  C: 'คลินิกเอกชน',
  D: 'ร้านขายยา',
  E: 'โรงพยาบาลของรัฐ สังกัดกระทรวงสาธารณสุข (รพศ./รพท./รพช.)',
  F: 'โรงพยาบาลของรัฐอื่น นอกสังกัดกระทรวงสาธารณสุข',
  G: 'หน่วยบริการปฐมภูมิ (รพ.สต./สสช./ศสช./ศบส./PCU)',
  H: 'โรงพยาบาลเอกชน',
  I: 'ศูนย์วิชาการ',
  Z: 'หน่วยงานบริการสุขภาพอื่น ๆ',
};

export function formatHcode5(hcode) {
  const raw = String(hcode ?? '').trim();
  if (/^\d{1,5}$/.test(raw)) return raw.padStart(5, '0');
  return raw;
}

export function deriveHcode9(hcode5, facilityType = '', jurisdiction = '', explicitHcode9 = '') {
  const explicit = String(explicitHcode9 || '').trim().toUpperCase();
  if (/^[A-Z]{2}\d{7}$/.test(explicit)) return explicit;
  const raw5 = formatHcode5(hcode5);
  if (/^[A-Z]{2}\d{7}$/.test(raw5.toUpperCase())) return raw5.toUpperCase();
  if (!/^\d{5}$/.test(raw5)) return explicit || '';

  const ft = String(facilityType || '');
  const jr = String(jurisdiction || '');
  let prefix = 'G';
  if (ft.includes('สาธารณสุขจังหวัด') || ft.includes('สสจ')) prefix = 'A';
  else if (ft.includes('สาธารณสุขอำเภอ') || ft.includes('สสอ')) prefix = 'B';
  else if (ft.includes('คลินิก')) prefix = 'C';
  else if (ft.includes('เอกชน') || jr.includes('เอกชน')) prefix = 'H';
  else if (ft.includes('กระทรวงอื่น') || jr.includes('กลาโหม') || jr.includes('มหาดไทย')) prefix = 'F';
  else if (ft.includes('โรงพยาบาลทั่วไป') || ft.includes('โรงพยาบาลชุมชน') || ft.includes('โรงพยาบาลศูนย์') || ft.includes('รพท') || ft.includes('รพช') || ft.includes('รพศ')) prefix = 'E';
  else if (ft.includes('รพ.สต') || ft.includes('สอน.') || ft.includes('สถานีอนามัยเฉลิมพระเกียรติ') || ft.includes('ศูนย์บริการสาธารณสุข') || ft.includes('สสช') || ft.includes('ปฐมภูมิ')) prefix = 'G';
  else if (ft.includes('ศูนย์วิชาการ')) prefix = 'I';
  return `${prefix}A00${raw5}`;
}

export function describeHcode9(hcode9, hcode5 = '') {
  const code = String(hcode9 || '').trim().toUpperCase();
  const c5 = formatHcode5(hcode5);
  const old9 = /^\d{5}$/.test(c5) ? `00${c5}00` : '';
  if (!/^[A-Z]{2}\d{7}$/.test(code)) {
    return { valid: false, code, prefix: '', cycle: '', groupLabel: 'รหัส 9 หลักใหม่ (รอกำหนด)', old9 };
  }
  const prefix = code[0];
  const cycle = code[1];
  return {
    valid: true,
    code,
    prefix,
    cycle,
    groupLabel: HCODE9_GROUPS[prefix] || HCODE9_GROUPS.Z,
    old9,
  };
}

