/**
 * System Configuration — Phetchabun Provincial Health Information Center (PHIC)
 * ศูนย์ข้อมูลข่าวสารสถิติสาธารณสุขจังหวัดเพชรบูรณ์ (รหัสจังหวัด 67 · เขตสุขภาพที่ 2)
 */
export const DEFAULT_CONFIG = {
  // ใส่ Google Apps Script Web App URL ที่นี่เพื่อให้ทุกเครื่องเชื่อมต่อ Google Sheets อัตโนมัติ
  APPS_SCRIPT_URL: '',

  PROVINCE_CODE: '67',
  HEALTH_REGION: '2',
  SPREADSHEET_ID: '1MLGWc_eOe6D4ZyxoXHBdM71wIC7XcQjonGbqg7SmXM0',
  SPREADSHEET_URL: 'https://docs.google.com/spreadsheets/d/1MLGWc_eOe6D4ZyxoXHBdM71wIC7XcQjonGbqg7SmXM0/edit',
  DRIVE_FOLDER_URL: 'https://drive.google.com/drive/folders/1Oqdedl_IQ4I7GI-xfevSxjicxyt4Bgij',
  GITHUB_REPO_URL: 'https://github.com/leechurun/phetchabun-health-stats',
  STRATEGIC_PORTAL_URL: 'https://script.google.com/macros/s/AKfycbyOBVyHlz5cEl0oo7PdJw1q0frhR5tXdbjrdqN5i_LKVPu8iCK3u4LSxaUyFm6YQhBp/exec',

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
    LOCAL_DB: 'pbh_stats_local_db_v3',
    LOCAL_USERS: 'pbh_stats_local_users_v1',
    SESSION: 'pbh_stats_admin_session',
    LANG: 'pbh_stats_lang_mode',
    CALC_MODE: 'pbh_stats_calc_mode',
  },
};

export const TABLE_META = {
  t1_5: {
    code: 'T-1.5',
    sheetName: 'T1_5_VitalStats',
    shortTh: 'ตาราง 1.5 เกิด-ตาย ทารก-มารดา',
    titleTh: 'ตาราง 1.5 จำนวนและอัตราเกิดมีชีพ ตาย ทารกตาย และมารดาตาย พ.ศ. 2564 - 2568',
    titleEn: 'Table 1.5 Number and Rate of Live Births, Deaths, Infant Mortality and Maternal Mortality: 2021 - 2025',
    footnotesTh: [
      'หมายเหตุ: จำนวนเกิดมีชีพ, จำนวนตาย, อัตราเกิด และอัตราตาย ต้องเท่ากับตาราง 7.2',
      '1/ อัตราเกิดและตายต่อประชากร 1,000 คน',
      '2/ อัตราทารกตายต่อการเกิดมีชีพ 1,000 คน',
      '3/ อัตรามารดาตายต่อการเกิดมีชีพ 100,000 คน',
    ],
    footnotesEn: [
      '1/ Crude birth and death rate per 1,000 population.',
      '2/ Infant mortality rate per 1,000 live births.',
      '3/ Maternal mortality rate per 100,000 live births.',
    ],
  },
  t5_3: {
    code: 'T-5.3',
    sheetName: 'T5_3_CausesOfDeath',
    shortTh: 'ตาราง 5.3 สาเหตุการตายสำคัญ',
    titleTh: 'ตาราง 5.3 การตาย จำแนกตามสาเหตุที่สำคัญ และเพศ พ.ศ. 2567 - 2568',
    titleEn: 'Table 5.3 Deaths by Leading Causes of Death and Sex: 2024 - 2025',
    footnotesTh: [
      'อัตราตายต่อประชากร 100,000 คน อ้างอิงประชากรกลางปี กผย สธ. (https://spd.moph.go.th/mid-year-population/)',
    ],
    footnotesEn: [
      'Death rate per 100,000 population based on MOPH mid-year population.',
    ],
  },
  t5_4: {
    code: 'T-5.4',
    sheetName: 'T5_4_HospitalsByType',
    shortTh: 'ตาราง 5.4 เตียง บุคลากร และผู้ป่วย',
    titleTh: 'ตาราง 5.4 สถานพยาบาลที่มีเตียงผู้ป่วยรับไว้ค้างคืน จำนวนเตียง แพทย์ ทันตแพทย์ เภสัชกร พยาบาล พยาบาลเทคนิค และผู้ป่วย จำแนกตามประเภทสถานพยาบาล และสังกัด พ.ศ. 2568',
    titleEn: 'Table 5.4 Hospital and Medical Establishments with Bed, Beds, Health Personnel and Patients by Type and Jurisdiction: 2025',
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
    shortTh: 'ตาราง 5.5 สถานพยาบาลรายอำเภอ',
    titleTh: 'ตาราง 5.5 สถานพยาบาล จำแนกตามประเภท และอำเภอ ปีงบประมาณ 2568',
    titleEn: 'Table 5.5 Hospital and Medical Establishments by Type and District: Fiscal Year 2025',
    footnotesTh: [
      '1/ รวมโรงพยาบาลของรัฐ รัฐวิสาหกิจและองค์การอิสระ และเทศบาล (ไม่รวมโรงพยาบาลประเภทบริการเฉพาะทาง)',
      '2/ โรงพยาบาลส่งเสริมสุขภาพตำบล หมายถึง หน่วยบริการสาธารณสุขที่อยู่ใกล้ชิดชุมชน ได้แก่ ศูนย์สุขภาพชุมชน หรือสถานีอนามัยที่ดำเนินงานด้านสุขภาพเชิงรุก',
    ],
    footnotesEn: [
      '1/ Includes government, state enterprise, and municipality hospitals (excludes specialized hospitals).',
      '2/ Sub-district health promoting hospitals (community public health service centers).',
    ],
  },
  t5_6: {
    code: 'T-5.6',
    sheetName: 'T5_6_PersonnelByDistrict',
    shortTh: 'ตาราง 5.6 บุคลากรทางการแพทย์รายอำเภอ',
    titleTh: 'ตาราง 5.6 บุคลากรทางการแพทย์ จำแนกตามอำเภอ พ.ศ. 2568',
    titleEn: 'Table 5.6 Health Personnel by District: 2025',
    footnotesTh: [
      'อัตราส่วนประชากรต่อบุคลากรทางการแพทย์ คำนวณจากประชากรกลางปีจังหวัดเพชรบูรณ์ (ปี 2568: 955,473 คน)',
    ],
    footnotesEn: [
      'Ratio of population to health personnel calculated using Phetchabun mid-year population (2025: 955,473).',
    ],
  },
  t7_2: {
    code: 'T-7.2',
    sheetName: 'T7_2_BirthsDeathsBySex',
    shortTh: 'ตาราง 7.2 เกิด-ตาย แยกเพศ',
    titleTh: 'ตาราง 7.2 การเกิดมีชีพ การตาย จำแนกตามเพศ พ.ศ. 2564 - 2568',
    titleEn: 'Table 7.2 Live Births and Deaths by Sex: 2021 - 2025',
    footnotesTh: [
      'หมายเหตุ: ยอดรวมเกิดมีชีพ, ยอดรวมตาย, อัตราเกิด และอัตราตาย ต้องเท่ากับตาราง 1.5',
      'อัตราเกิดมีชีพและอัตราตาย คำนวณต่อประชากร 1,000 คน (แยกตามเพศเมื่อมีข้อมูลประชากรแยกเพศ)',
    ],
    footnotesEn: [
      'Note: Total live births, total deaths, birth rate and death rate must match Table 1.5.',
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
