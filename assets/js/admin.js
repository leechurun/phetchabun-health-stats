/**
 * Admin Console & 6-Source Provincial Health Information Hub (RBAC v2)
 * Roles:
 * - superadmin / admin (ผู้ดูแลระบบ): Full access + User & Role Management + Apps Script Setup
 * - data_manager (ผู้จัดการข้อมูล): Data CRUD, Custom Reports, 6-Source Sync/CSV, Audit Log, Own Password
 */
import { DEFAULT_CONFIG, DISTRICTS_PHETCHABUN, deriveHcode9 } from './config.js';
import {
  getCustomApiUrl,
  hasBuiltinApiEndpoint,
  setApiUrl,
  isLiveMode,
  getSession,
  isAdminRole,
  getRoleLabel,
  loginAdmin,
  logoutAdmin,
  listAdminUsers,
  upsertAdminUser,
  resetAdminUserPassword,
  deleteAdminUser,
  upsertRecord,
  deleteRecord,
  bulkImportRecords,
  triggerMophOpenDataSync,
  triggerDopaSync,
  triggerHcodeSync,
  triggerPopSexAgeSync,
  testAppsScriptConnection,
  changeAdminPassword,
  resetLocalDb,
} from './api.js';
import { fmtInt, fmtDec, num, round2 } from './calculations.js';
import { renderDataSourcesStrip } from './hdc-dopa.js';
import { parseCsvText, safeJsonParse } from './custom-reports.js';
import { parseDopaSmartPaste } from './population-hub.js';
import {
  HEALTH_REGION_2_PROVINCES,
  parseMophDiseaseGroupXlsx,
  parseMophDiseaseGroupText,
} from './bod-engine.js';
import { formatThaiDateTime, getThaiDateStr } from './time.js';

function esc(v) {
  return String(v ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

const ADMIN_SCHEMAS = {
  healthFacilities: {
    label: '[กบรส. #3 / HCODE สธ.] ทะเบียนหน่วยบริการและเตียงผู้ป่วย',
    columns: [
      { key: 'hcode', label: 'รหัส 5 หลัก (HCODE)', type: 'text', required: true },
      { key: 'hcode9', label: 'รหัส 9 หลักใหม่ (HCODE9 เช่น EA0010727)', type: 'text' },
      { key: 'name_th', label: 'ชื่อหน่วยบริการสุขภาพ', type: 'text', required: true },
      { key: 'facility_type', label: 'ประเภท (รพ.ทั่วไป/รพ.ชุมชน/รพ.สต./เอกชน)', type: 'text', required: true },
      { key: 'service_level', label: 'ระดับบริการ (S/M1/M2/F1-F3/ปฐมภูมิ)', type: 'text' },
      { key: 'jurisdiction', label: 'สังกัด (สธ./กลาโหม/อบจ./เทศบาล/เอกชน)', type: 'text', required: true },
      { key: 'district_th', label: 'อำเภอ', type: 'district', required: true },
      { key: 'district_code', label: 'รหัสอำเภอ (6701–6711)', type: 'text', required: true },
      { key: 'subdistrict_th', label: 'ตำบล', type: 'text', required: true },
      { key: 'beds_framework', label: 'เตียงตามกรอบ (กบรส.)', type: 'number' },
      { key: 'beds_actual', label: 'เตียงเปิดจริง', type: 'number' },
      { key: 'status', label: 'สถานะ (เปิดบริการ/ปิดชั่วคราว)', type: 'text' },
      { key: 'updated_year', label: 'ปี พ.ศ.', type: 'number' },
      { key: 'notes', label: 'หมายเหตุ', type: 'text', full: true },
    ],
    listCols: ['hcode', 'hcode9', 'name_th', 'facility_type', 'service_level', 'district_th', 'subdistrict_th', 'beds_framework', 'beds_actual'],
  },
  hdcKpis: {
    label: '[กลุ่มงานยุทธศาสตร์ #4 / OpenData #1] ข้อมูลสถานการณ์สุขภาพและตัวชี้วัด (ไม่รวมงบ/โครงการ)',
    columns: [
      { key: 'kpi_code', label: 'รหัสตัวชี้วัด (KPI Code)', type: 'text', required: true },
      { key: 'fiscal_year', label: 'ปีงบประมาณ (พ.ศ.)', type: 'number', required: true },
      { key: 'group_name', label: 'เสาหลัก / หมวดสถานการณ์สุขภาพ', type: 'text', required: true },
      { key: 'hdc_table_name', label: 'ตาราง MoPH Open Data (เช่น s_dm_control, s_aged10)', type: 'text' },
      { key: 'kpi_name_th', label: 'ชื่อตัวชี้วัดสถานการณ์สุขภาพ', type: 'text', required: true, full: true },
      { key: 'geo_level', label: 'ระดับพื้นที่ (province/district/facility)', type: 'text' },
      { key: 'district_th', label: 'จังหวัด / อำเภอ', type: 'text' },
      { key: 'hcode', label: 'รหัสหน่วยบริการ (HCODE ถ้ามี)', type: 'text' },
      { key: 'target_pct', label: 'เกณฑ์เป้าหมาย', type: 'number', step: '0.01' },
      { key: 'target_pop', label: 'ฐานเป้าหมาย (คน)', type: 'number' },
      { key: 'result_pop', label: 'จำนวนผลงาน (คน/ราย)', type: 'number' },
      { key: 'result_pct', label: 'ผลล่าสุด (ร้อยละ / อัตรา)', type: 'number', step: '0.01' },
      { key: 'status', label: 'สถานะ (ผ่านเกณฑ์/ซิงค์แล้ว/เฝ้าระวัง/รอซิงค์ API)', type: 'text' },
    ],
    listCols: ['kpi_code', 'fiscal_year', 'group_name', 'kpi_name_th', 'hdc_table_name', 'target_pct', 'result_pct', 'status'],
  },
  dopaPopulation: {
    label: '[มท. #6] ประชากรทะเบียนราษฎร์รายอำเภอ/ตำบล',
    columns: [
      { key: 'year_be', label: 'ปี พ.ศ.', type: 'number', required: true },
      { key: 'month', label: 'เดือน (1-12)', type: 'number', required: true },
      { key: 'geo_level', label: 'ระดับ (province/district/subdistrict)', type: 'text', required: true },
      { key: 'district_code', label: 'รหัสอำเภอ (6701–6711)', type: 'text', required: true },
      { key: 'district_th', label: 'อำเภอ', type: 'district', required: true },
      { key: 'subdistrict_code', label: 'รหัสตำบล (6 หลัก)', type: 'text' },
      { key: 'subdistrict_th', label: 'ตำบล', type: 'text' },
      { key: 'male', label: 'ชาย (คน)', type: 'number' },
      { key: 'female', label: 'หญิง (คน)', type: 'number' },
      { key: 'total', label: 'รวม (คน)', type: 'number', required: true },
      { key: 'households', label: 'จำนวนบ้าน/ครัวเรือน', type: 'number' },
      { key: 'as_of_date', label: 'ข้อมูล ณ วันที่ (YYYY-MM-DD)', type: 'text' },
      { key: 'data_status', label: 'สถานะ (verified/pending_sync)', type: 'text' },
    ],
    listCols: ['year_be', 'geo_level', 'district_th', 'subdistrict_th', 'total', 'as_of_date', 'data_status'],
  },
  dopaPopAge: {
    label: '[มท. #6 / LE] ประชากร 5+ ปี & ปีอนาคต (22 กลุ่มอายุ & กระทบยอด)',
    columns: [
      { key: 'year_be', label: 'ปี พ.ศ.', type: 'number', required: true },
      { key: 'as_of_label', label: 'รอบข้อมูล (Label)', type: 'text', required: true },
      { key: 'source_type', label: 'แหล่งข้อมูล (DOPA / MOPH_OPENDATA)', type: 'text', required: true },
      { key: 'geo_level', label: 'ระดับ (province/district/subdistrict)', type: 'text', required: true },
      { key: 'district_code', label: 'รหัสอำเภอ (6700 หรือ 6701–6711)', type: 'text', required: true },
      { key: 'district_th', label: 'อำเภอ / จังหวัด', type: 'text', required: true },
      { key: 'subdistrict_code', label: 'รหัสตำบล (ถ้ามี)', type: 'text' },
      { key: 'subdistrict_th', label: 'ตำบล (ถ้ามี)', type: 'text' },
      { key: 'hcode', label: 'HCODE (ถ้ามี)', type: 'text' },
      { key: 'households', label: 'หลังคาเรือน', type: 'number' },
      { key: 'villages', label: 'จำนวนหมู่บ้าน', type: 'number' },
      { key: 'area_km2', label: 'พื้นที่ (ตร.กม.)', type: 'number', step: '0.01' },
      { key: 'male_total', label: 'ชายรวม (คน)', type: 'number', required: true },
      { key: 'female_total', label: 'หญิงรวม (คน)', type: 'number', required: true },
      { key: 'total_pop', label: 'ประชากรรวมทั้งหมด (คน)', type: 'number', required: true },
      { key: 'unaged_lunar_m', label: 'เกิดปีจันทรคติ (ชาย)', type: 'number' },
      { key: 'unaged_lunar_f', label: 'เกิดปีจันทรคติ (หญิง)', type: 'number' },
      { key: 'unaged_central_m', label: 'ทะเบียนบ้านกลาง (ชาย)', type: 'number' },
      { key: 'unaged_central_f', label: 'ทะเบียนบ้านกลาง (หญิง)', type: 'number' },
      { key: 'unaged_nonthai_m', label: 'มิใช่สัญชาติไทย (ชาย)', type: 'number' },
      { key: 'unaged_nonthai_f', label: 'มิใช่สัญชาติไทย (หญิง)', type: 'number' },
      { key: 'unaged_moving_m', label: 'อยู่ระหว่างการย้าย (ชาย)', type: 'number' },
      { key: 'unaged_moving_f', label: 'อยู่ระหว่างการย้าย (หญิง)', type: 'number' },
      { key: 'age_bands_json', label: 'JSON 22 กลุ่มอายุ {"m":[...],"f":[...]}', type: 'text', full: true },
      { key: 'notes', label: 'หมายเหตุ / แหล่งอ้างอิง', type: 'text', full: true },
    ],
    listCols: ['year_be', 'source_type', 'district_th', 'male_total', 'female_total', 'total_pop', 'households', 'as_of_label'],
  },
  t1_5: {
    label: '[สป.สธ. #2] ตาราง 1.5 เกิด-ตาย ทารก-มารดา',
    columns: [
      { key: 'year_be', label: 'ปี พ.ศ.', type: 'number', required: true },
      { key: 'year_ce', label: 'ปี ค.ศ.', type: 'number', required: true },
      { key: 'live_births', label: 'เกิดมีชีพ (คน)', type: 'number', required: true },
      { key: 'deaths', label: 'ตาย (คน)', type: 'number', required: true },
      { key: 'infant_deaths', label: 'ทารกตาย (คน)', type: 'number', required: true },
      { key: 'maternal_deaths', label: 'มารดาตาย (คน)', type: 'number', required: true },
      { key: 'birth_rate_reported', label: 'อัตราเกิด (ต่อ 1,000)', type: 'number', step: '0.01' },
      { key: 'death_rate_reported', label: 'อัตราตาย (ต่อ 1,000)', type: 'number', step: '0.01' },
      { key: 'infant_mortality_rate_reported', label: 'อัตราทารกตาย (ต่อ 1,000)', type: 'number', step: '0.01' },
      { key: 'maternal_mortality_rate_reported', label: 'อัตรามารดาตาย (ต่อแสน)', type: 'number', step: '0.01' },
      { key: 'notes', label: 'หมายเหตุ', type: 'text', full: true },
    ],
    listCols: ['year_be', 'live_births', 'deaths', 'infant_deaths', 'maternal_deaths', 'birth_rate_reported', 'death_rate_reported'],
  },
  t7_2: {
    label: '[สป.สธ. #2] ตาราง 7.2 เกิด-ตาย แยกเพศ',
    columns: [
      { key: 'year_be', label: 'ปี พ.ศ.', type: 'number', required: true },
      { key: 'year_ce', label: 'ปี ค.ศ.', type: 'number', required: true },
      { key: 'births_male', label: 'เกิดมีชีพ ชาย (คน)', type: 'number', required: true },
      { key: 'births_female', label: 'เกิดมีชีพ หญิง (คน)', type: 'number', required: true },
      { key: 'births_total', label: 'เกิดมีชีพ รวม (คน)', type: 'number', required: true },
      { key: 'deaths_male', label: 'ตาย ชาย (คน)', type: 'number', required: true },
      { key: 'deaths_female', label: 'ตาย หญิง (คน)', type: 'number', required: true },
      { key: 'deaths_total', label: 'ตาย รวม (คน)', type: 'number', required: true },
      { key: 'birth_rate_total_reported', label: 'อัตราเกิดรวม', type: 'number', step: '0.01' },
      { key: 'death_rate_total_reported', label: 'อัตราตายรวม', type: 'number', step: '0.01' },
    ],
    listCols: ['year_be', 'births_total', 'births_male', 'births_female', 'deaths_total', 'deaths_male', 'deaths_female'],
  },
  t5_3: {
    label: '[สป.สธ. #2] ตาราง 5.3 สาเหตุการตายสำคัญ',
    columns: [
      { key: 'year_be', label: 'ปี พ.ศ.', type: 'number', required: true },
      { key: 'year_ce', label: 'ปี ค.ศ.', type: 'number', required: true },
      { key: 'order_no', label: 'ลำดับสาเหตุ', type: 'number', required: true },
      { key: 'cause_th', label: 'สาเหตุการตาย (ไทย)', type: 'text', required: true, full: true },
      { key: 'cause_en', label: 'Cause of Death (EN)', type: 'text', full: true },
      { key: 'deaths_male', label: 'ตาย ชาย (คน)', type: 'number', required: true },
      { key: 'deaths_female', label: 'ตาย หญิง (คน)', type: 'number', required: true },
      { key: 'deaths_total', label: 'ตาย รวม (คน)', type: 'number', required: true },
    ],
    listCols: ['year_be', 'order_no', 'cause_th', 'deaths_total', 'deaths_male', 'deaths_female'],
  },
  t5_4: {
    label: '[สป.สธ. #2] ตาราง 5.4 เตียง บุคลากร และผู้ป่วย',
    columns: [
      { key: 'year_be', label: 'ปี พ.ศ.', type: 'number', required: true },
      { key: 'service_type_th', label: 'ประเภทบริการ (ไทย)', type: 'text', required: true },
      { key: 'jurisdiction_th', label: 'สังกัด (ไทย)', type: 'text', required: true },
      { key: 'is_subtotal', label: 'เป็นแถวสรุปย่อย', type: 'checkbox' },
      { key: 'hospitals_with_bed', label: 'สถานพยาบาลที่มีเตียง', type: 'text' },
      { key: 'beds', label: 'จำนวนเตียง', type: 'text' },
      { key: 'doctors', label: 'แพทย์', type: 'number' },
      { key: 'nurses', label: 'พยาบาล', type: 'number' },
      { key: 'in_patients', label: 'ผู้ป่วยใน', type: 'number' },
      { key: 'out_patients', label: 'ผู้ป่วยนอก', type: 'number' },
      { key: 'patients_total', label: 'ผู้ป่วยรวม', type: 'number' },
    ],
    listCols: ['year_be', 'service_type_th', 'jurisdiction_th', 'hospitals_with_bed', 'beds', 'patients_total'],
  },
  t5_5: {
    label: '[สป.สธ. #2] ตาราง 5.5 สถานพยาบาลรายอำเภอ',
    columns: [
      { key: 'year_be', label: 'ปีงบประมาณ (พ.ศ.)', type: 'number', required: true },
      { key: 'district_th', label: 'อำเภอ (ไทย)', type: 'district', required: true },
      { key: 'district_en', label: 'District (EN)', type: 'text' },
      { key: 'gov_hospital', label: 'รพ.รัฐบาล', type: 'number', required: true },
      { key: 'private_hospital', label: 'รพ.เอกชน', type: 'number', required: true },
      { key: 'subdistrict_hph', label: 'รพ.สต.', type: 'number', required: true },
      { key: 'public_health_center', label: 'ศูนย์บริการสาธารณสุข', type: 'number', required: true },
      { key: 'clinic', label: 'คลินิกทุกประเภท', type: 'number', required: true },
    ],
    listCols: ['year_be', 'district_th', 'gov_hospital', 'private_hospital', 'subdistrict_hph', 'public_health_center', 'clinic'],
  },
  t5_6: {
    label: '[สป.สธ. #2] ตาราง 5.6 บุคลากรทางการแพทย์รายอำเภอ',
    columns: [
      { key: 'year_be', label: 'ปี พ.ศ.', type: 'number', required: true },
      { key: 'district_th', label: 'อำเภอ (ไทย)', type: 'district', required: true },
      { key: 'district_en', label: 'District (EN)', type: 'text' },
      { key: 'doctors', label: 'แพทย์ (คน)', type: 'number', required: true },
      { key: 'dentists', label: 'ทันตแพทย์ (คน)', type: 'number', required: true },
      { key: 'pharmacists', label: 'เภสัชกร (คน)', type: 'number', required: true },
      { key: 'nurses', label: 'พยาบาล (คน)', type: 'number', required: true },
      { key: 'technical_nurses', label: 'พยาบาลเทคนิค (คน)', type: 'number', required: true },
    ],
    listCols: ['year_be', 'district_th', 'doctors', 'dentists', 'pharmacists', 'nurses', 'technical_nurses'],
  },
  population: {
    label: '[สป.สธ. #2] ฐานประชากรกลางปี กผย สธ.',
    columns: [
      { key: 'year_be', label: 'ปี พ.ศ.', type: 'number', required: true },
      { key: 'year_ce', label: 'ปี ค.ศ.', type: 'number', required: true },
      { key: 'male', label: 'ชาย (คน)', type: 'number', required: true },
      { key: 'female', label: 'หญิง (คน)', type: 'number', required: true },
      { key: 'total', label: 'รวม (คน)', type: 'number', required: true },
      { key: 'source', label: 'แหล่งอ้างอิง', type: 'text', full: true },
    ],
    listCols: ['year_be', 'year_ce', 'male', 'female', 'total', 'source'],
  },
  causeOfDeathGroups: {
    label: '[กยผ. สป.สธ. / BOD] สาเหตุการตาย 103 กลุ่มโรค (CauseOfDeath_Groups)',
    columns: [
      { key: 'year_be', label: 'ปี พ.ศ.', type: 'number', required: true },
      { key: 'province_code', label: 'รหัสจังหวัด (67/65/63/64/53)', type: 'text', required: true },
      { key: 'province_th', label: 'จังหวัด', type: 'text', required: true },
      { key: 'health_region', label: 'เขตสุขภาพ', type: 'number', required: true },
      { key: 'bod_region', label: 'ภูมิภาค BOD (north/northeast/central/south/bkk)', type: 'text', required: true },
      { key: 'group_code', label: 'รหัสกลุ่มโรค (001..901)', type: 'text', required: true },
      { key: 'group_name_th', label: 'สาเหตุการตาย (กยผ. สป.สธ.)', type: 'text', required: true, full: true },
      { key: 'is_chapter', label: 'เป็นหมวดหลัก (TRUE/FALSE)', type: 'text' },
      { key: 'parent_code', label: 'รหัสหมวดหลัก', type: 'text' },
      { key: 'icd10_range', label: 'ช่วงรหัส ICD-10', type: 'text' },
      { key: 'deaths_male', label: 'ตาย ชาย (ราย)', type: 'number', required: true },
      { key: 'deaths_female', label: 'ตาย หญิง (ราย)', type: 'number', required: true },
      { key: 'deaths_total', label: 'ตาย รวม (ราย)', type: 'number', required: true },
      { key: 'source', label: 'แหล่งที่มา', type: 'text', full: true },
    ],
    listCols: ['year_be', 'province_th', 'group_code', 'group_name_th', 'deaths_total', 'deaths_male', 'deaths_female'],
  },
  bodRegionWeights: {
    label: '[IHPP / BOD Thailand] สูตรและค่าน้ำหนักระดับภาค (BOD_RegionWeights)',
    columns: [
      { key: 'region_code', label: 'รหัสภาค (north/northeast/central/south/bkk)', type: 'text', required: true },
      { key: 'region_name_th', label: 'ชื่อภาค / เขตสุขภาพ', type: 'text', required: true, full: true },
      { key: 'health_regions', label: 'เขตสุขภาพที่ครอบคลุม', type: 'text' },
      { key: 'completeness_male', label: 'ความครบถ้วนการตาย ชาย (0.50–1.00)', type: 'number', step: '0.001', required: true },
      { key: 'completeness_female', label: 'ความครบถ้วนการตาย หญิง (0.50–1.00)', type: 'number', step: '0.001', required: true },
      { key: 'completeness_infant', label: 'ความครบถ้วนการตาย ทารก <1 ปี (0.40–1.00)', type: 'number', step: '0.001', required: true },
      { key: 'ill_defined_redistribution', label: 'วิธีกระจาย R00-R99 (proportional_natural/none)', type: 'text', required: true },
      { key: 'exclude_external_from_redist', label: 'ไม่กระจายเข้ากลุ่ม 095 สาเหตุภายนอก (TRUE/FALSE)', type: 'text' },
      { key: 'chapter_weights_json', label: 'ค่าน้ำหนักรายหมวดโรค JSON (ค่าเริ่มต้น 1.00)', type: 'textarea', full: true },
      { key: 'formula_note', label: 'สูตรคำนวณอ้างอิง', type: 'text', full: true },
      { key: 'source', label: 'แหล่งอ้างอิง IHPP / BOD', type: 'text', full: true },
    ],
    listCols: ['region_code', 'region_name_th', 'completeness_male', 'completeness_female', 'completeness_infant', 'ill_defined_redistribution'],
  },
  region2Benchmarks: {
    label: '[เขตสุขภาพที่ 2] เปรียบเทียบประชากรกลางปีและการตาย 5 จังหวัด (Region2_Benchmarks)',
    columns: [
      { key: 'year_be', label: 'ปี พ.ศ.', type: 'number', required: true },
      { key: 'health_region', label: 'เขตสุขภาพ', type: 'number', required: true },
      { key: 'province_code', label: 'รหัสจังหวัด', type: 'text', required: true },
      { key: 'province_th', label: 'ชื่อจังหวัด', type: 'text', required: true },
      { key: 'bod_region', label: 'ภูมิภาค BOD', type: 'text' },
      { key: 'midyear_pop_male', label: 'ประชากรกลางปี ชาย', type: 'number', required: true },
      { key: 'midyear_pop_female', label: 'ประชากรกลางปี หญิง', type: 'number', required: true },
      { key: 'midyear_pop_total', label: 'ประชากรกลางปี รวม', type: 'number', required: true },
      { key: 'hdc_active_pop', label: 'ประชากร HDC (Type 1+3)', type: 'number' },
      { key: 'deaths_male', label: 'ตาย ชาย (ราย)', type: 'number' },
      { key: 'deaths_female', label: 'ตาย หญิง (ราย)', type: 'number' },
      { key: 'deaths_total', label: 'ตาย รวม (ราย)', type: 'number' },
      { key: 'ill_defined_deaths', label: 'ตายไม่ระบุสาเหตุ R00-R99 (ราย)', type: 'number' },
      { key: 'top_cause_th', label: 'สาเหตุการตายอันดับ 1', type: 'text', full: true },
      { key: 'pop_source', label: 'แหล่งข้อมูลประชากร', type: 'text', full: true },
      { key: 'death_source', label: 'แหล่งข้อมูลการตาย', type: 'text', full: true },
    ],
    listCols: ['year_be', 'province_th', 'midyear_pop_total', 'deaths_total', 'ill_defined_deaths', 'death_source'],
  },
};

const CSV_TEMPLATES = {
  healthFacilities: {
    name: 'template_facilities_hcode9.csv',
    headers: ['id', 'hcode', 'hcode9', 'name_th', 'facility_type', 'service_level', 'jurisdiction', 'district_code', 'district_th', 'subdistrict_th', 'beds_framework', 'beds_actual', 'status', 'updated_year', 'notes'],
    sample: ['fac-07751', '07751', 'GA0007751', 'รพ.สต.บ้านโตก', 'รพ.สต.', 'ปฐมภูมิ', 'อบจ.เพชรบูรณ์', '6701', 'อำเภอเมืองเพชรบูรณ์', 'บ้านโตก', '0', '0', 'เปิดบริการ', '2569', 'นำเข้าจาก HCODE สธ.'],
  },
  dopaPopulation: {
    name: 'template_dopa_population.csv',
    headers: ['id', 'year_be', 'month', 'geo_level', 'district_code', 'district_th', 'subdistrict_code', 'subdistrict_th', 'male', 'female', 'total', 'households', 'data_status', 'as_of_date'],
    sample: ['dopa-670801-2568', '2568', '12', 'subdistrict', '6708', 'อำเภอบึงสามพัน', '670801', 'ซับสมอทอด', '8120', '8430', '16550', '6200', 'verified', '2025-12-31'],
  },
  dopaPopAge: {
    name: 'template_dopa_pop_age.csv',
    headers: ['id', 'year_be', 'as_of_label', 'source_type', 'geo_level', 'district_code', 'district_th', 'subdistrict_code', 'subdistrict_th', 'hcode', 'households', 'villages', 'area_km2', 'male_total', 'female_total', 'total_pop', 'unaged_lunar_m', 'unaged_lunar_f', 'unaged_central_m', 'unaged_central_f', 'unaged_nonthai_m', 'unaged_nonthai_f', 'unaged_moving_m', 'unaged_moving_f', 'age_bands_json', 'single_ages_json', 'notes'],
    sample: ['popage-2570-6701', '2570', 'ธ.ค. 2570 (DOPA)', 'DOPA', 'district', '6701', 'อำเภอเมืองเพชรบูรณ์', '', '', '', '56540', '216', '2281', '97000', '100500', '197500', '0', '0', '0', '0', '0', '0', '0', '0', '{"m":[600,2500,4500,5200,5800,7000,7100,7200,6400,7100,7200,7200,7100,6800,5400,3900,2400,1500,700,300,80,20],"f":[550,2350,4050,5000,5150,5400,6200,6700,6350,7200,7850,8350,8400,8100,6750,5000,3200,2100,1150,480,140,30]}', '', 'ตัวอย่างปีอนาคต 2570'],
  },
  hdcKpis: {
    name: 'template_strategic_health_kpis.csv',
    headers: ['id', 'kpi_code', 'fiscal_year', 'group_name', 'kpi_name_th', 'hdc_table_name', 'geo_level', 'district_code', 'district_th', 'hcode', 'target_pct', 'target_pop', 'result_pop', 'result_pct', 'status'],
    sample: ['strat-2569-6701-01', 'STRAT-NCD-03', '2569', 'เสา 3: โรคไม่ติดต่อเรื้อรัง (NCDs)', 'ร้อยละผู้ป่วยเบาหวานควบคุมได้ดี HbA1c < 7% (อ.เมือง)', 's_dm_control', 'district', '6701', 'อำเภอเมืองเพชรบูรณ์', '', '40', '4200', '1890', '45.00', 'ผ่านเกณฑ์'],
  },
  causeOfDeathGroups: {
    name: 'template_cause_of_death_groups.csv',
    headers: ['id', 'year_be', 'province_code', 'province_th', 'health_region', 'bod_region', 'group_code', 'group_name_th', 'is_chapter', 'parent_code', 'icd10_range', 'deaths_male', 'deaths_female', 'deaths_total', 'source'],
    sample: ['cod-2568-65-026', '2568', '65', 'พิษณุโลก', '2', 'north', '026', 'เนื้องอก (C00-D48)', 'TRUE', '026', 'C00-D48', '820', '510', '1330', 'กยผ. สป.สธ.'],
  },
  bodRegionWeights: {
    name: 'template_bod_region_weights.csv',
    headers: ['id', 'region_code', 'region_name_th', 'health_regions', 'completeness_male', 'completeness_female', 'completeness_infant', 'ill_defined_redistribution', 'exclude_external_from_redist', 'chapter_weights_json', 'formula_note', 'source'],
    sample: ['bod-w-north', 'north', 'ภาคเหนือ (เขตสุขภาพที่ 1, 2, 3)', '1,2,3', '0.952', '0.948', '0.880', 'proportional_natural', 'TRUE', '{}', 'D_adj = (D_raw + D_redist(R00-R99)) / Completeness_region × W_chapter', 'IHPP / BOD Thailand'],
  },
  region2Benchmarks: {
    name: 'template_region2_benchmarks.csv',
    headers: ['id', 'year_be', 'health_region', 'province_code', 'province_th', 'bod_region', 'midyear_pop_male', 'midyear_pop_female', 'midyear_pop_total', 'hdc_active_pop', 'deaths_male', 'deaths_female', 'deaths_total', 'ill_defined_deaths', 'top_cause_th', 'pop_source', 'death_source'],
    sample: ['r2-2568-65', '2568', '2', '65', 'พิษณุโลก', 'north', '407714', '427766', '835480', '615412', '4120', '3180', '7300', '1450', 'เนื้องอก (C00-D48)', 'กรมการปกครอง 2568', 'กยผ. สป.สธ.'],
  },
};

function downloadTemplateCsv(key) {
  const tpl = CSV_TEMPLATES[key];
  if (!tpl) return;
  const csv = [tpl.headers.join(','), tpl.sample.join(',')].join('\n');
  const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = tpl.name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export function createAdminController({ container, dialog, getState, reloadData, showToast }) {
  let activeSubView = 'sources'; // 'sources' | 'custom' | 'data' | 'users' | 'audit' | 'setup'
  let activeTable = 'healthFacilities';
  let searchQuery = '';
  let cachedGasCode = '';
  let usersCache = null;

  function setSubView(sub) {
    activeSubView = sub;
    render();
  }

  function handleAuthError(err) {
    showToast(err.message, true);
    if (err?.code === 'UNAUTHORIZED') {
      render();
    }
  }

  function render() {
    if (!container) return;
    const session = getSession();
    if (!session) {
      renderLoginView();
      return;
    }
    // If a data_manager was left on admin-only 'users' tab, fall back safely
    if (activeSubView === 'users' && !isAdminRole(session.user?.role)) {
      activeSubView = 'sources';
    }
    renderWorkspace(session);
  }

  function renderLoginView() {
    const live = isLiveMode();
    container.innerHTML = `
      <div class="auth-card">
        <h2>เข้าสู่ระบบศูนย์จัดการข้อมูลหลังบ้าน</h2>
        <p class="panel-desc" style="margin-bottom:1.15rem;">
          รองรับบัญชี <strong>ผู้ดูแลระบบ (Admin)</strong> และ <strong>ผู้จัดการข้อมูล (Data Manager)</strong> เพื่อจัดการ 6 แหล่งข้อมูล รายงานนำเข้าเอง และสิทธิ์ผู้ใช้งาน
        </p>
        <form id="admin-login-form" class="form-grid">
          <div class="field full">
            <label for="login-username">ชื่อผู้ใช้ (Username)</label>
            <input id="login-username" name="username" class="field-input" type="text" autocomplete="username" placeholder="กรอกชื่อผู้ใช้" required>
          </div>
          <div class="field full">
            <label for="login-password">รหัสผ่าน (Password)</label>
            <input id="login-password" name="password" class="field-input" type="password" autocomplete="current-password" placeholder="กรอกรหัสผ่าน" required>
          </div>
          <div class="full" style="margin-top:0.25rem;">
            <button type="submit" class="btn btn-primary" style="width:100%;">เข้าสู่ระบบหลังบ้าน</button>
          </div>
        </form>
        <div class="auth-hint">
          <strong>สถานะการเชื่อมต่อ:</strong> ${live ? 'เชื่อมต่อฐานข้อมูล Google Sheets ออนไลน์แล้ว' : 'ยังไม่ได้กำหนด Apps Script Web App URL ส่วนกลาง'}
        </div>
      </div>
    `;

    const form = container.querySelector('#admin-login-form');
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(form);
      const btn = form.querySelector('button[type="submit"]');
      btn.disabled = true;
      btn.textContent = 'กำลังตรวจสอบ...';
      try {
        const s = await loginAdmin(String(fd.get('username')), String(fd.get('password')));
        usersCache = null;
        showToast(`ยินดีต้อนรับ ${s.user?.display_name || s.user?.username} (${getRoleLabel(s.user?.role)})`);
        render();
      } catch (err) {
        showToast(err.message, true);
        btn.disabled = false;
        btn.textContent = 'เข้าสู่ระบบหลังบ้าน';
      }
    });
  }

  function renderWorkspace(session) {
    const live = isLiveMode();
    const isAdmin = isAdminRole(session.user?.role);
    const roleLabel = getRoleLabel(session.user?.role);

    container.innerHTML = `
      <div class="admin-header-bar">
        <div>
          <h2 style="font-size:1.12rem;">ศูนย์บริหารจัดการข้อมูลสถิติระดับจังหวัด (PHIC Admin Console)</h2>
          <p class="panel-desc" style="display:flex;align-items:center;gap:0.5rem;flex-wrap:wrap;margin-top:0.25rem;">
            <span>ผู้ใช้งาน: <strong>${esc(session.user?.display_name || session.user?.username)}</strong></span>
            <span class="pill-status ${isAdmin ? 'ok' : 'info'}">${esc(roleLabel)}</span>
            ${session.user?.department ? `<span>· ${esc(session.user.department)}</span>` : ''}
            <span>· โหมด: <strong>${live ? 'Google Sheets ออนไลน์ (Live API)' : 'โหมดสาธิตในเบราว์เซอร์ (Local Preview)'}</strong></span>
          </p>
        </div>
        <div class="toolbar-actions">
          <a href="${DEFAULT_CONFIG.SPREADSHEET_URL}" target="_blank" rel="noopener noreferrer" class="btn btn-sm">เปิด Google Sheets (17 แท็บ) ↗</a>
          <button type="button" id="btn-admin-logout" class="btn btn-sm btn-danger">ออกจากระบบ</button>
        </div>
      </div>

      <div class="admin-subnav" role="group" aria-label="เมนูระบบหลังบ้าน">
        <button type="button" class="pill-btn ${activeSubView === 'sources' ? 'active' : ''}" data-subview="sources">ศูนย์เชื่อม 6 แหล่งข้อมูล & นำเข้า CSV</button>
        <button type="button" class="pill-btn ${activeSubView === 'custom' ? 'active' : ''}" data-subview="custom">รายงานนำเข้าเอง (#5 สร้าง/แก้ไข/ลบ)</button>
        <button type="button" class="pill-btn ${activeSubView === 'data' ? 'active' : ''}" data-subview="data">จัดการข้อมูลทุกตาราง (CRUD)</button>
        ${isAdmin ? `<button type="button" class="pill-btn ${activeSubView === 'users' ? 'active' : ''}" data-subview="users">จัดการผู้ใช้งานและสิทธิ์ (Users & Roles)</button>` : ''}
        <button type="button" class="pill-btn ${activeSubView === 'audit' ? 'active' : ''}" data-subview="audit">ประวัติการแก้ไข (Audit Log)</button>
        <button type="button" class="pill-btn ${activeSubView === 'setup' ? 'active' : ''}" data-subview="setup">${isAdmin ? 'ตั้งค่า Apps Script & เปลี่ยนรหัสผ่าน' : 'เปลี่ยนรหัสผ่านของฉัน'}</button>
      </div>

      <div id="admin-subview-content"></div>
    `;

    container.querySelector('#btn-admin-logout').addEventListener('click', async () => {
      await logoutAdmin();
      usersCache = null;
      showToast('ออกจากระบบเรียบร้อยแล้ว');
      render();
    });

    container.querySelectorAll('[data-subview]').forEach((btn) => {
      btn.addEventListener('click', () => {
        activeSubView = btn.dataset.subview;
        render();
      });
    });

    const body = container.querySelector('#admin-subview-content');
    if (activeSubView === 'sources') renderSourcesHub(body);
    else if (activeSubView === 'custom') renderCustomReportsBuilder(body);
    else if (activeSubView === 'data') renderDataCrud(body);
    else if (activeSubView === 'users' && isAdmin) renderUsersView(body, session);
    else if (activeSubView === 'audit') renderAuditLog(body);
    else renderSetupView(body, session);
  }

  /* ==================== SUBVIEW 1: 6-SOURCE HUB & BULK CSV IMPORT ==================== */
  function renderSourcesHub(target) {
    const { db } = getState();
    const syncLogs = db.syncLog || [];

    target.innerHTML = `
      <div class="sources-grid" id="admin-sources-grid" style="margin-bottom:1.25rem;"></div>

      <div class="charts-grid" style="margin-bottom:1.25rem;">
        <article class="panel col-6">
          <div class="panel-head">
            <div>
              <h3 class="panel-title">ซิงค์ข้อมูลสดจาก MoPH Open Data / กลุ่มงานยุทธศาสตร์ (แหล่ง #1 และ #4)</h3>
              <p class="panel-desc">ดึงตารางสุขภาพจริง (<code>s_dm_control</code>, <code>s_ht_control</code>, <code>s_dm_incidence</code>, <code>s_ht_incidence</code>, <code>s_pm25_disease</code>, <code>s_aged10</code>, <code>s_person_pyramid</code>) รหัสจังหวัด <code>67</code></p>
            </div>
          </div>
          <div class="panel-body" style="display:flex;flex-direction:column;gap:0.85rem;">
            <div class="form-grid">
              <div class="field">
                <label for="sync-moph-year">ปีงบประมาณ (พ.ศ.)</label>
                <input id="sync-moph-year" type="number" class="field-input" value="2569">
              </div>
              <div class="field" style="justify-content:flex-end;">
                <button type="button" id="btn-sync-moph" class="btn btn-primary">สั่งซิงค์ข้อมูลยุทธศาสตร์จาก Open Data</button>
              </div>
            </div>
            <div class="calc-preview-box">
              <strong>ขอบเขตข้อมูลแหล่งที่ 4:</strong> ซิงค์เฉพาะด้านสถานการณ์สุขภาพ ระบาดวิทยา และตัวชี้วัดยุทธศาสตร์ (ไม่รวมงบประมาณและโครงการ) · รองรับการตั้งเวลาอัตโนมัติ 06:00 น. ด้วย <code>setupDailyAutoSyncTrigger()</code>
            </div>
          </div>
        </article>

        <article class="panel col-6">
          <div class="panel-head">
            <div>
              <h3 class="panel-title">ซิงค์ข้อมูล DOPA 11 อำเภอ ผ่านระบบกลุ่มงานยุทธศาสตร์ฯ (PB-HSI API)</h3>
              <p class="panel-desc">ดึงข้อมูลประชากรทะเบียนราษฎร์ (<code>HEALTH_DEMOGRAPHICS</code> · ไม่รวมงบประมาณ/โครงการ) ครบ 11 อำเภอผ่าน Google Cloud เสถียร 100%</p>
            </div>
          </div>
          <div class="panel-body" style="display:flex;flex-direction:column;gap:0.85rem;">
            <div class="form-grid">
              <div class="field">
                <label for="sync-dopa-year">ปีงบประมาณ (พ.ศ.)</label>
                <select id="sync-dopa-year" class="field-select">
                  <option value="2569" selected>พ.ศ. 2569 (ล่าสุด · 949,974 คน)</option>
                  <option value="2568">พ.ศ. 2568</option>
                  <option value="2567">พ.ศ. 2567</option>
                </select>
              </div>
              <div class="field">
                <label for="sync-dopa-month">รอบเดือนอ้างอิง</label>
                <select id="sync-dopa-month" class="field-select">
                  <option value="12" selected>12 — ธันวาคม</option>
                  <option value="6">6 — มิถุนายน (กลางปี)</option>
                  <option value="1">1 — มกราคม</option>
                </select>
              </div>
              <input type="checkbox" id="sync-dopa-subdist" hidden>
            </div>
            <div class="toolbar-actions">
              <button type="button" id="btn-test-dopa" class="btn btn-sm">ทดสอบเชื่อม DOPA (PB-HSI)</button>
              <button type="button" id="btn-sync-dopa" class="btn btn-sm btn-primary">สั่งซิงค์ DOPA ลงฐานข้อมูล</button>
            </div>
            <div id="dopa-sync-result" style="font-size:0.84rem;"></div>
          </div>
        </article>

        <article class="panel col-12">
          <div class="panel-head">
            <div>
              <h3 class="panel-title">นำเข้า / ซิงค์ข้อมูลหน่วยบริการจาก HCODE สธ. (<code>hcode.moph.go.th/dashboard/</code>) — ช่องทางเพิ่มเติมนอกเหนือ CSV</h3>
              <p class="panel-desc">รองรับทั้ง 1) ซิงค์ทะเบียนหน่วยบริการ 174 แห่งอัตโนมัติ (ครบ 155 รพ.สต. + รพ.รัฐ + สสช.) 2) คัดลอกตาราง/วาง JSON จากหน้า <code>hcode.moph.go.th/dashboard/</code> โดยตรง และ 3) เชื่อม HCODE API URL</p>
            </div>
            <div class="toolbar-actions">
              <a href="${DEFAULT_CONFIG.HCODE_DASHBOARD_URL}" target="_blank" rel="noopener noreferrer" class="btn btn-sm">เปิด hcode.moph.go.th/dashboard ↗</a>
            </div>
          </div>
          <div class="panel-body" style="display:flex;flex-direction:column;gap:1rem;">
            <div class="charts-grid" style="margin-bottom:0;">
              <div class="col-6" style="display:flex;flex-direction:column;gap:0.75rem;padding:0.9rem;background:#F5FAF8;border:1px solid #D3E6DF;border-radius:var(--radius-md);">
                <strong style="font-size:0.92rem;">ช่องทาง A: ซิงค์ทะเบียน HCODE จ.เพชรบูรณ์ อัตโนมัติ (174 แห่ง)</strong>
                <p style="font-size:0.81rem;color:var(--ink-secondary);margin:0;">
                  ดึงรหัส HCODE 5 หลักครบ 11 รพ.รัฐ + 155 รพ.สต. + 8 สสช. ผูกตำบล/อำเภออัตโนมัติ (คงข้อมูลจำนวนเตียงและระดับบริการเดิมของโรงพยาบาลไว้ไม่ทับหาย)
                </p>
                <div class="toolbar-actions">
                  <button type="button" id="btn-hcode-sync-pbhsi" class="btn btn-sm btn-primary">ซิงค์หน่วยบริการ 174 แห่งลง Google Sheets</button>
                </div>

                <hr style="border:0;border-top:1px solid #D3E6DF;margin:0.25rem 0;">

                <strong style="font-size:0.92rem;">ช่องทาง B: เชื่อม HCODE API URL โดยตรง (รหัส 5 หลัก / 9 หลัก)</strong>
                <div class="form-grid">
                  <div class="field full">
                    <label for="hcode-api-url">URL ปลายทาง JSON API จาก hcode.moph.go.th</label>
                    <input id="hcode-api-url" type="url" class="field-input" placeholder="https://hcode.moph.go.th/api/... (กรองเฉพาะ จ.เพชรบูรณ์ รหัส 67 อัตโนมัติ)">
                  </div>
                  <div class="field full">
                    <label for="hcode-api-token">API Key / Bearer Token (ถ้ามี)</label>
                    <input id="hcode-api-token" type="password" class="field-input" placeholder="เว้นว่างได้หากเป็นปลายทางสาธารณะ">
                  </div>
                </div>
                <div class="toolbar-actions">
                  <button type="button" id="btn-hcode-test-url" class="btn btn-sm">ทดสอบดึงจาก URL</button>
                  <button type="button" id="btn-hcode-sync-url" class="btn btn-sm btn-primary">ซิงค์จาก HCODE API URL</button>
                </div>
                <div id="hcode-sync-result" style="font-size:0.83rem;"></div>
              </div>

              <div class="col-6" style="display:flex;flex-direction:column;gap:0.75rem;padding:0.9rem;background:#FAFBF9;border:1px solid var(--border-hairline);border-radius:var(--radius-md);">
                <strong style="font-size:0.92rem;">ช่องทาง C: คัดลอกตาราง / วาง JSON จากหน้า <code>hcode.moph.go.th/dashboard/</code> (ไม่ต้องทำไฟล์ CSV)</strong>
                <p style="font-size:0.81rem;color:var(--ink-secondary);margin:0;">
                  เปิดหน้า <code>hcode.moph.go.th/dashboard/</code> เลือก จ.เพชรบูรณ์ แล้วคัดลอกแถวตาราง (<code>Ctrl+C</code>) หรือวาง JSON มาแปะด้านล่างได้เลย — ระบบตรวจจับรหัส 5 หลัก/9 หลัก, ชื่อหน่วยบริการ, ประเภท, สังกัด, เตียง, อำเภอ/ตำบลให้อัตโนมัติ
                </p>
                <textarea id="hcode-smart-paste" class="field-input" rows="7" style="font-family:var(--font-mono);font-size:0.79rem;line-height:1.45;" placeholder="วางตารางที่คัดลอกจาก hcode.moph.go.th/dashboard/ (คั่นด้วย Tab) หรือวาง JSON Array [{&quot;hcode&quot;:&quot;...&quot;,&quot;name&quot;:&quot;...&quot;}] ที่นี่..."></textarea>
                <div class="toolbar-actions">
                  <button type="button" id="btn-hcode-preview-paste" class="btn btn-sm">ตรวจสอบข้อมูลที่วาง</button>
                  <button type="button" id="btn-hcode-import-paste" class="btn btn-sm btn-primary">นำเข้าลงทะเบียนหน่วยบริการ</button>
                </div>
                <div id="hcode-paste-result" style="font-size:0.83rem;"></div>
              </div>
            </div>
          </div>
        </article>

        <article class="panel col-12">
          <div class="panel-head">
            <div>
              <h3 class="panel-title">นำเข้า / เพิ่มข้อมูลประชากร 5 ปีย้อนหลัง &amp; ปีอนาคต (DOPA <code>statByYear.php</code> / 22 กลุ่มอายุ LE)</h3>
              <p class="panel-desc">รองรับ 1) ซิงค์ 22 กลุ่มอายุอัตโนมัติจาก MoPH Open Data (<code>s_pop_sex_age</code>) สำหรับปีใดก็ได้ 2) คัดลอกตารางวางตรงจาก <code>stat.bora.dopa.go.th/new_stat/webPage/statByYear.php</code> (ทั้งตารางรายอายุ 0–100+ ปี + 4 หมวดไม่ระบุอายุ และตารางสรุปรายอำเภอ) 3) นำเข้าไฟล์ CSV หรือเพิ่มปีอนาคตผ่านฟอร์ม</p>
            </div>
            <div class="toolbar-actions">
              <a href="${DEFAULT_CONFIG.DOPA_STAT_BY_YEAR_URL}" target="_blank" rel="noopener noreferrer" class="btn btn-sm">เปิด statByYear.php (มท.) ↗</a>
            </div>
          </div>
          <div class="panel-body" style="display:flex;flex-direction:column;gap:1rem;">
            <div class="charts-grid" style="margin-bottom:0;">
              <div class="col-6" style="display:flex;flex-direction:column;gap:0.75rem;padding:0.9rem;background:#F5FAF8;border:1px solid #D3E6DF;border-radius:var(--radius-md);">
                <strong style="font-size:0.92rem;">ช่องทาง 1: ซิงค์ 22 กลุ่มอายุอัตโนมัติจาก MoPH Open Data (<code>s_pop_sex_age</code>)</strong>
                <p style="font-size:0.81rem;color:var(--ink-secondary);margin:0;">
                  ดึงข้อมูล 22 กลุ่มอายุจริง (<code>&lt;1</code> ถึง <code>100+ ปี</code>) แยกชาย/หญิงครบทั้ง 11 อำเภอของจังหวัดเพชรบูรณ์ ลงแท็บ <code>DOPA_PopAge</code>
                </p>
                <div class="form-grid">
                  <div class="field">
                    <label for="sync-popage-year">ปี พ.ศ. (รองรับ 2564–2580)</label>
                    <input id="sync-popage-year" type="number" min="2560" max="2585" class="field-input" value="2569">
                  </div>
                </div>
                <div class="toolbar-actions">
                  <button type="button" id="btn-test-popage" class="btn btn-sm">ทดสอบดึงข้อมูล</button>
                  <button type="button" id="btn-sync-popage" class="btn btn-sm btn-primary">ซิงค์ลง DOPA_PopAge</button>
                </div>
                <div id="popage-sync-result" style="font-size:0.83rem;"></div>
              </div>

              <div class="col-6" style="display:flex;flex-direction:column;gap:0.75rem;padding:0.9rem;background:#FAFBF9;border:1px solid var(--border-hairline);border-radius:var(--radius-md);">
                <strong style="font-size:0.92rem;">ช่องทาง 2: คัดลอกตารางวางจาก <code>statByYear.php</code> (Smart Paste ปีอนาคต เช่น 2570+)</strong>
                <div class="form-grid">
                  <div class="field">
                    <label for="admin-popage-year">ปี พ.ศ. ที่นำเข้า</label>
                    <input id="admin-popage-year" type="number" min="2555" max="2600" class="field-input" value="2570">
                  </div>
                  <div class="field">
                    <label for="admin-popage-dist">พื้นที่ (สำหรับตารางรายอายุ 0–100+)</label>
                    <select id="admin-popage-dist" class="field-select">
                      <option value="6700">จังหวัดเพชรบูรณ์ (รวมทั้งจังหวัด)</option>
                      ${DISTRICTS_PHETCHABUN.map((d) => `<option value="${d.code}">${esc(d.th)}</option>`).join('')}
                    </select>
                  </div>
                </div>
                <textarea id="admin-popage-paste" class="field-input" rows="5" style="font-family:var(--font-mono);font-size:0.78rem;line-height:1.4;" placeholder="วางตารางรายอายุ 0–100+ ปี (น้อยกว่า 1 ปี, 1, 2, ..., ทะเบียนบ้านกลาง) หรือตารางสรุปรายอำเภอ (Tab/CSV/JSON)..."></textarea>
                <div class="toolbar-actions">
                  <button type="button" id="btn-popage-preview" class="btn btn-sm">ตรวจสอบข้อมูลที่วาง</button>
                  <button type="button" id="btn-popage-import" class="btn btn-sm btn-primary">นำเข้าลง DOPA_PopAge</button>
                  <button type="button" id="btn-popage-open-crud" class="btn btn-sm">จัดการตารางรายแถว</button>
                </div>
                <div id="popage-paste-result" style="font-size:0.83rem;"></div>
              </div>
            </div>
          </div>
        </article>

        <article class="panel col-12">
          <div class="panel-head">
            <div>
              <h3 class="panel-title">นำเข้าสาเหตุการตาย กยผ. สป.สธ. (report-disease-group-XXXX.xlsx) &amp; ค่าน้ำหนัก IHPP / BOD Thailand</h3>
              <p class="panel-desc">รองรับไฟล์ Excel <code>.xlsx</code> ต้นฉบับจาก กองยุทธศาสตร์และแผนงาน (กยผ.) สป.สธ. (103 กลุ่มโรค + 901 COVID-19 · แยกเพศ &amp; 22 กลุ่มอายุ) หรือวางข้อความ TSV/CSV — สามารถนำเข้าได้ทั้ง จ.เพชรบูรณ์ และจังหวัดอื่นในเขตสุขภาพที่ 2 เพื่อเปรียบเทียบพร้อมค่าน้ำหนักระดับภาคจาก IHPP / BOD</p>
            </div>
          </div>
          <div class="panel-body" style="display:flex;flex-direction:column;gap:0.9rem;">
            <div class="form-grid">
              <div class="field">
                <label for="admin-cod-year">ปี พ.ศ. ของรายงาน</label>
                <input id="admin-cod-year" type="number" class="field-input" value="2568" min="2560" max="2600">
              </div>
              <div class="field">
                <label for="admin-cod-prov">จังหวัด (ตรวจจับอัตโนมัติจากไฟล์ หรือเลือกเอง)</label>
                <select id="admin-cod-prov" class="field-select">
                  <option value="auto">ตรวจจับอัตโนมัติจากแถว "พื้นที่รับผิดชอบ : จังหวัด..."</option>
                  ${HEALTH_REGION_2_PROVINCES.map((p) => `<option value="${p.code}">${esc(p.th)} (${p.code})</option>`).join('')}
                </select>
              </div>
              <div class="field full">
                <label for="admin-cod-file">อัปโหลดไฟล์ <code>report-disease-group-XXXX.xlsx</code> หรือ <code>.csv</code></label>
                <input id="admin-cod-file" type="file" accept=".xlsx,.csv,.tsv,.txt" class="field-input">
              </div>
              <div class="field full">
                <label for="admin-cod-paste">หรือวางตารางคัดลอกจาก Excel กยผ. (Smart Paste TSV/CSV)</label>
                <textarea id="admin-cod-paste" class="field-input" rows="4" style="font-family:var(--font-mono);font-size:0.78rem;line-height:1.4;" placeholder="วางตารางจากไฟล์ report-disease-group-2568.xlsx (คอลัมน์ รหัสกลุ่มโรค, สาเหตุตาย, เพศ, รวม, <1, 1..>85)..."></textarea>
              </div>
            </div>
            <div class="toolbar-actions" style="flex-wrap:wrap;">
              <button type="button" id="btn-cod-preview" class="btn btn-sm">ตรวจสอบไฟล์ / ข้อมูลที่วาง</button>
              <button type="button" id="btn-cod-import" class="btn btn-sm btn-primary">นำเข้าลง CauseOfDeath_Groups &amp; อัปเดตเขต 2</button>
              <button type="button" id="btn-cod-open-weights" class="btn btn-sm">แก้ไขสูตร &amp; ค่าน้ำหนักระดับภาค (BOD_RegionWeights)</button>
              <button type="button" id="btn-cod-open-r2" class="btn btn-sm">จัดการเทียบ 5 จังหวัดเขต 2 (Region2_Benchmarks)</button>
              <button type="button" id="btn-cod-open-crud" class="btn btn-sm">ดูตารางสาเหตุการตายรายแถว</button>
            </div>
            <div id="admin-cod-result" style="font-size:0.84rem;"></div>
          </div>
        </article>

        <article class="panel col-12">
          <div class="panel-head">
            <div>
              <h3 class="panel-title">นำเข้าไฟล์ CSV แบบกลุ่ม (กบรส. #3 / มท. #6 / กลุ่มงานยุทธศาสตร์ #4 / กยผ. BOD)</h3>
              <p class="panel-desc">อัปโหลดไฟล์ CSV จากระบบต้นทางเพื่ออัปเดต รพ.สต. 155 แห่ง, ประชากร 117 ตำบล, 22 กลุ่มอายุ LE, สาเหตุการตาย 103 กลุ่มโรค หรือค่าน้ำหนัก IHPP/BOD</p>
            </div>
          </div>
          <div class="panel-body" style="display:flex;flex-direction:column;gap:0.85rem;">
            <div class="form-grid">
              <div class="field">
                <label for="bulk-target-table">ตารางปลายทาง</label>
                <select id="bulk-target-table" class="field-select">
                  <option value="healthFacilities">กบรส. #3 — หน่วยบริการและเตียง (HealthFacilities)</option>
                  <option value="dopaPopulation">มท. #6 — ประชากรรายอำเภอ/ตำบล (DOPA_Population)</option>
                  <option value="dopaPopAge">มท. #6 / LE — ประชากร 5+ ปี &amp; 22 กลุ่มอายุ (DOPA_PopAge)</option>
                  <option value="causeOfDeathGroups">กยผ. สป.สธ. — สาเหตุการตาย 103 กลุ่มโรค (CauseOfDeath_Groups)</option>
                  <option value="bodRegionWeights">IHPP / BOD — สูตรและค่าน้ำหนักระดับภาค (BOD_RegionWeights)</option>
                  <option value="region2Benchmarks">เขตสุขภาพที่ 2 — เปรียบเทียบประชากรกลางปีและการตาย 5 จังหวัด (Region2_Benchmarks)</option>
                  <option value="hdcKpis">กลุ่มงานยุทธศาสตร์ #4 — ตัวชี้วัดสถานการณ์สุขภาพ (HDC_KPIs)</option>
                </select>
              </div>
              <div class="field">
                <label for="bulk-csv-file">เลือกไฟล์ CSV (UTF-8)</label>
                <input id="bulk-csv-file" type="file" accept=".csv,text/csv" class="field-input">
              </div>
            </div>
            <div class="toolbar-actions">
              <button type="button" id="btn-download-tpl" class="btn btn-sm">ดาวน์โหลดไฟล์ตัวอย่าง CSV</button>
              <button type="button" id="btn-run-bulk-import" class="btn btn-sm btn-primary">นำเข้าข้อมูลลงฐานข้อมูล</button>
            </div>
          </div>
        </article>
      </div>

      <div class="panel">
        <div class="panel-head">
          <div>
            <h3 class="panel-title">ประวัติการซิงค์และนำเข้าข้อมูล (Sync Log)</h3>
            <p class="panel-desc">ติดตามผลการดึงข้อมูลจากทั้ง 6 แหล่ง (${syncLogs.length} รายการล่าสุด)</p>
          </div>
        </div>
        <div tabindex="0" role="region" aria-label="ประวัติการซิงค์ข้อมูล" class="table-wrapper">
          <table class="stats-table">
            <thead>
              <tr>
                <th>วัน-เวลา</th>
                <th>แหล่งข้อมูล</th>
                <th>Endpoint / ไฟล์</th>
                <th>ปี</th>
                <th>จำนวนแถว</th>
                <th>สถานะ</th>
                <th>รายละเอียด</th>
              </tr>
            </thead>
            <tbody>
              ${
                syncLogs.length === 0
                  ? '<tr><td colspan="7" style="text-align:center;padding:1.5rem;">ยังไม่มีประวัติการซิงค์</td></tr>'
                  : syncLogs
                      .map(
                        (l) => `
                          <tr>
                            <th scope="row" style="font-family:var(--font-mono);font-size:0.8rem;">${esc(formatThaiDateTime(l.timestamp))}</th>
                            <td>${esc(l.source_name)}</td>
                            <td style="font-family:var(--font-mono);font-size:0.78rem;">${esc(l.endpoint)}</td>
                            <td class="num">${esc(l.year_be)}</td>
                            <td class="num">${fmtInt(l.rows_fetched)}</td>
                            <td style="text-align:center;"><span class="pill-status ${l.status === 'SUCCESS' ? 'ok' : l.status === 'ERROR' ? 'danger' : 'warn'}">${esc(l.status)}</span></td>
                            <td>${esc(l.message)}</td>
                          </tr>
                        `
                      )
                      .join('')
              }
            </tbody>
          </table>
        </div>
      </div>
    `;

    renderDataSourcesStrip(target.querySelector('#admin-sources-grid'), db.dataSources || []);

    target.querySelector('#btn-sync-moph').addEventListener('click', async () => {
      const yr = Number(target.querySelector('#sync-moph-year').value) || 2569;
      const btn = target.querySelector('#btn-sync-moph');
      btn.disabled = true;
      btn.textContent = 'กำลังดึงข้อมูลจาก MoPH Open Data...';
      try {
        const res = await triggerMophOpenDataSync(yr);
        showToast(`ซิงค์สำเร็จ ดึงข้อมูลรวม ${res.totalFetched || 0} แถว`);
        await reloadData();
        render();
      } catch (err) {
        handleAuthError(err);
        btn.disabled = false;
        btn.textContent = 'สั่งซิงค์ข้อมูลยุทธศาสตร์จาก Open Data';
      }
    });

    const dopaResBox = target.querySelector('#dopa-sync-result');
    const runDopa = async (dryRun) => {
      const yearBe = Number(target.querySelector('#sync-dopa-year').value) || 2569;
      const month = Number(target.querySelector('#sync-dopa-month').value) || 12;
      const includeSubdistricts = target.querySelector('#sync-dopa-subdist').checked;
      const btnTest = target.querySelector('#btn-test-dopa');
      const btnSync = target.querySelector('#btn-sync-dopa');
      btnTest.disabled = true;
      btnSync.disabled = true;
      dopaResBox.textContent = dryRun
        ? `กำลังทดสอบเชื่อม DOPA ผ่าน PB-HSI (ปี ${yearBe})...`
        : `กำลังซิงค์ประชากร DOPA ปี ${yearBe} ลง Google Sheets...`;
      try {
        const res = await triggerDopaSync({ yearBe, month, includeSubdistricts, dryRun });
        const s = res.summary || {};
        if (dryRun) {
          dopaResBox.innerHTML = `<span style="color:var(--accent-ok);font-weight:600;">✓ เชื่อมต่อสำเร็จ! ปี ${esc(s.year_be)} พบข้อมูล ${fmtInt(s.districtsMatched)} อำเภอ · ประชากรรวมทั้งจังหวัด ${fmtInt(s.provinceTotal)} คน (ชาย ${fmtInt(s.provinceMale)} / หญิง ${fmtInt(s.provinceFemale)})</span>`;
          showToast('เชื่อมต่อ DOPA (PB-HSI) สำเร็จ พร้อมกดสั่งซิงค์ลงฐานข้อมูล');
        } else {
          const msg = `ซิงค์ DOPA สำเร็จ: ${fmtInt(s.districtsMatched)} อำเภอ (รวม ${fmtInt(s.provinceTotal)} คน)`;
          dopaResBox.innerHTML = `<span style="color:var(--accent-ok);font-weight:600;">✓ ${esc(msg)}</span>`;
          showToast(msg);
          await reloadData();
          render();
          return;
        }
      } catch (err) {
        dopaResBox.innerHTML = `<span style="color:var(--accent-danger);font-weight:600;">✕ ${esc(err.message)}</span>`;
        handleAuthError(err);
      } finally {
        btnTest.disabled = false;
        btnSync.disabled = false;
      }
    };

    target.querySelector('#btn-test-dopa').addEventListener('click', () => runDopa(true));
    target.querySelector('#btn-sync-dopa').addEventListener('click', () => runDopa(false));

    /* ---- HCODE MOPH Facility Importer Handlers (Auto 174 / Direct API URL / Smart Paste-JSON) ---- */
    const hcodeResBox = target.querySelector('#hcode-sync-result');
    const runHcodeApi = async (mode, dryRun) => {
      const apiUrl = target.querySelector('#hcode-api-url').value.trim();
      const apiToken = target.querySelector('#hcode-api-token').value.trim();
      const btns = ['#btn-hcode-sync-pbhsi', '#btn-hcode-test-url', '#btn-hcode-sync-url'].map((s) => target.querySelector(s));
      btns.forEach((b) => { if (b) b.disabled = true; });
      hcodeResBox.textContent = mode === 'url'
        ? (dryRun ? 'กำลังทดสอบดึงข้อมูลจาก HCODE API URL...' : 'กำลังซิงค์หน่วยบริการจาก HCODE API URL...')
        : 'กำลังซิงค์ทะเบียนหน่วยบริการ 174 แห่ง (HCODE จ.เพชรบูรณ์)...';
      try {
        const res = await triggerHcodeSync({ mode, apiUrl, apiToken, dryRun });
        const s = res.summary || {};
        if (dryRun) {
          hcodeResBox.innerHTML = `<span style="color:var(--accent-ok);font-weight:600;">✓ พบหน่วยบริการ จ.เพชรบูรณ์ ${fmtInt(s.matchedCount)} แห่ง พร้อมกดซิงค์ลงฐานข้อมูล</span>`;
          showToast(`ทดสอบ HCODE API สำเร็จ (${s.matchedCount} แห่ง)`);
        } else {
          const msg = `ซิงค์ทะเบียน HCODE สำเร็จ ${fmtInt(s.matchedCount)} แห่ง (เพิ่มใหม่ ${fmtInt(s.inserted)} / อัปเดต ${fmtInt(s.updated)})`;
          hcodeResBox.innerHTML = `<span style="color:var(--accent-ok);font-weight:600;">✓ ${esc(msg)}</span>`;
          showToast(msg);
          await reloadData();
          render();
          return;
        }
      } catch (err) {
        hcodeResBox.innerHTML = `<span style="color:var(--accent-danger);font-weight:600;">✕ ${esc(err.message)}</span>`;
        handleAuthError(err);
      } finally {
        btns.forEach((b) => { if (b) b.disabled = false; });
      }
    };

    target.querySelector('#btn-hcode-sync-pbhsi').addEventListener('click', () => runHcodeApi('pbhsi', false));
    target.querySelector('#btn-hcode-test-url').addEventListener('click', () => runHcodeApi('url', true));
    target.querySelector('#btn-hcode-sync-url').addEventListener('click', () => runHcodeApi('url', false));

    const parseHcodeSmartInput = (rawText) => {
      const txt = String(rawText || '').trim();
      if (!txt) throw new Error('กรุณาวางตารางที่คัดลอกจาก hcode.moph.go.th/dashboard/ หรือวาง JSON ก่อน');

      let rawObjs = [];
      if (txt.startsWith('[') || txt.startsWith('{')) {
        const parsed = JSON.parse(txt);
        rawObjs = Array.isArray(parsed) ? parsed : (parsed.data || parsed.rows || parsed.items || parsed.result || [parsed]);
      } else {
        const lines = txt.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
        const delim = lines[0].includes('\t') ? '\t' : ',';
        const splitLine = (line) => delim === '\t' ? line.split('\t').map((c) => c.trim()) : parseCsvText(line).headers;
        const firstCols = splitLine(lines[0]);
        const looksLikeHeader = firstCols.some((c) => /รหัส|hcode|hospcode|ชื่อ|name|ประเภท|อำเภอ|district/i.test(c));
        const headers = looksLikeHeader ? firstCols : ['hcode', 'name_th', 'facility_type', 'jurisdiction', 'district_th', 'subdistrict_th', 'beds_framework', 'status'];
        const dataLines = looksLikeHeader ? lines.slice(1) : lines;
        rawObjs = dataLines.map((l) => {
          const vals = splitLine(l);
          const obj = {};
          headers.forEach((h, i) => { obj[h] = vals[i] ?? ''; });
          return obj;
        });
      }

      const pick = (obj, patterns) => {
        for (const [k, v] of Object.entries(obj)) {
          if (v === undefined || v === null || String(v).trim() === '') continue;
          if (patterns.some((re) => re.test(k))) return String(v).trim();
        }
        return '';
      };

      const findDistrict = (rawDist, rawCode) => {
        const c4 = String(rawCode || '').trim().slice(0, 4);
        const byCode = DISTRICTS_PHETCHABUN.find((d) => d.code === c4);
        if (byCode) return byCode;
        const clean = String(rawDist || '').replace(/^อำเภอ|^อ\./, '').trim();
        if (!clean) return null;
        return DISTRICTS_PHETCHABUN.find((d) => d.th.includes(clean) || clean.includes(d.th.replace('อำเภอ', '')));
      };

      const mapped = [];
      rawObjs.forEach((obj) => {
        const prov = pick(obj, [/^province/i, /^prov/i, /^chw/i, /จังหวัด/]);
        if (prov && prov !== '67' && !prov.includes('เพชรบูรณ์')) return;

        const hc5 = pick(obj, [/^hcode$/i, /^hospcode/i, /^code5/i, /^hcode5/i, /รหัส.*5/, /^unit_id$/i, /^รหัสหน่วย/]);
        const hc9 = pick(obj, [/^hcode9/i, /^code9/i, /รหัส.*9/, /รหัสใหม่/]);
        const code = hc5 || hc9;
        const name = pick(obj, [/^name_th$/i, /^hname/i, /^hospname/i, /^unit_name/i, /^name$/i, /ชื่อหน่วย|ชื่อสถาน/]);
        if (!code || !name) return;

        const distRaw = pick(obj, [/^district_th$/i, /^amphur$/i, /^district$/i, /อำเภอ/]);
        const distCodeRaw = pick(obj, [/^district_code$/i, /^distcode/i, /^subdistrict_id/i, /^subdistrict_code/i, /รหัสอำเภอ|รหัสตำบล/]);
        const distObj = findDistrict(distRaw, distCodeRaw);
        const subTh = pick(obj, [/^subdistrict_th$/i, /^tambon$/i, /^subdistrict$/i, /ตำบล/]).replace(/^ตำบล|^ต\./, '').trim();
        const ftype = pick(obj, [/^facility_type$/i, /^unit_type$/i, /^hostype/i, /ประเภท|ลักษณะ/]) || (name.includes('ส่งเสริมสุขภาพตำบล') ? 'รพ.สต.' : 'หน่วยบริการสุขภาพ');
        const level = pick(obj, [/^service_level$/i, /^level$/i, /ระดับ/]) || (ftype === 'รพ.สต.' ? 'ปฐมภูมิ' : '');
        const juris = pick(obj, [/^jurisdiction$/i, /^affiliation/i, /^ministry/i, /สังกัด|กระทรวง/]) || 'กระทรวงสาธารณสุข';
        const bedsRaw = pick(obj, [/^beds_framework$/i, /^beds$/i, /เตียง/]).replace(/,/g, '');
        const status = pick(obj, [/^status$/i, /สถานะ/]) || 'เปิดบริการ';

        const hcode9 = deriveHcode9(hc5, ftype, juris, hc9);
        mapped.push({
          id: `fac-${code}`,
          hcode: code,
          hcode9,
          name_th: name,
          facility_type: ftype,
          service_level: level,
          jurisdiction: juris,
          district_code: distObj?.code || (distCodeRaw.startsWith('67') ? distCodeRaw.slice(0, 4) : ''),
          district_th: distObj?.th || distRaw,
          subdistrict_th: subTh,
          beds_framework: bedsRaw && !Number.isNaN(Number(bedsRaw)) ? Number(bedsRaw) : '',
          beds_actual: '',
          status,
          source_id: 'src-03',
          updated_year: 2569,
          notes: 'นำเข้าจาก hcode.moph.go.th/dashboard/',
        });
      });

      if (!mapped.length) throw new Error('ไม่พบข้อมูลหน่วยบริการ จ.เพชรบูรณ์ ที่มีทั้งรหัส HCODE และชื่อหน่วยบริการ กรุณาตรวจสอบหัวคอลัมน์');
      return mapped;
    };

    const hcodePasteBox = target.querySelector('#hcode-paste-result');
    target.querySelector('#btn-hcode-preview-paste').addEventListener('click', () => {
      try {
        const records = parseHcodeSmartInput(target.querySelector('#hcode-smart-paste').value);
        const sampleNames = records.slice(0, 3).map((r) => `${r.hcode}/${r.hcode9} ${r.name_th}`).join(', ');
        hcodePasteBox.innerHTML = `<span style="color:var(--accent-ok);font-weight:600;">✓ ตรวจพบ ${fmtInt(records.length)} หน่วยบริการ จ.เพชรบูรณ์ (ตัวอย่าง: ${esc(sampleNames)}${records.length > 3 ? ' ...' : ''})</span>`;
      } catch (err) {
        hcodePasteBox.innerHTML = `<span style="color:var(--accent-danger);font-weight:600;">✕ ${esc(err.message)}</span>`;
      }
    });

    target.querySelector('#btn-hcode-import-paste').addEventListener('click', async () => {
      const btn = target.querySelector('#btn-hcode-import-paste');
      btn.disabled = true;
      try {
        const records = parseHcodeSmartInput(target.querySelector('#hcode-smart-paste').value);
        const res = await bulkImportRecords('healthFacilities', records, {
          sourceId: 'src-03',
          sourceName: 'HCODE สธ. (Paste/JSON Import)',
          yearBe: 2569,
        });
        const msg = `นำเข้าจาก HCODE สำเร็จ: เพิ่มใหม่ ${res.inserted} / อัปเดต ${res.updated} หน่วยบริการ`;
        hcodePasteBox.innerHTML = `<span style="color:var(--accent-ok);font-weight:600;">✓ ${esc(msg)}</span>`;
        showToast(msg);
        await reloadData();
        render();
      } catch (err) {
        hcodePasteBox.innerHTML = `<span style="color:var(--accent-danger);font-weight:600;">✕ ${esc(err.message)}</span>`;
        handleAuthError(err);
        btn.disabled = false;
      }
    });

    /* ---- DOPA 5Y+ / Future-Year 22-Band Sync & Smart Paste Handlers ---- */
    const popageSyncBox = target.querySelector('#popage-sync-result');
    const runPopSexAge = async (dryRun) => {
      const yearBe = Number(target.querySelector('#sync-popage-year').value) || 2569;
      const btnTest = target.querySelector('#btn-test-popage');
      const btnSync = target.querySelector('#btn-sync-popage');
      btnTest.disabled = true;
      btnSync.disabled = true;
      popageSyncBox.textContent = dryRun
        ? `กำลังทดสอบดึง s_pop_sex_age ปี ${yearBe} จาก MoPH Open Data...`
        : `กำลังซิงค์ 22 กลุ่มอายุ ปี ${yearBe} ลงแท็บ DOPA_PopAge...`;
      try {
        const res = await triggerPopSexAgeSync({ yearBe, dryRun });
        const s = res.summary || {};
        if (dryRun) {
          popageSyncBox.innerHTML = `<span style="color:var(--accent-ok);font-weight:600;">✓ พบข้อมูลปี ${esc(s.year_be)} ครบ ${fmtInt(s.districtsMatched)} อำเภอ (${fmtInt(s.totalRows)} แถว) · รวม ${fmtInt(s.provinceTotal)} คน (ชาย ${fmtInt(s.provinceMale)} / หญิง ${fmtInt(s.provinceFemale)})</span>`;
          showToast('ทดสอบ s_pop_sex_age สำเร็จ พร้อมกดซิงค์ลงฐานข้อมูล');
        } else {
          const msg = `ซิงค์ s_pop_sex_age ปี ${s.year_be} สำเร็จ (${fmtInt(s.districtsMatched)} อำเภอ · เพิ่มใหม่ ${fmtInt(s.inserted)} / อัปเดต ${fmtInt(s.updated)})`;
          popageSyncBox.innerHTML = `<span style="color:var(--accent-ok);font-weight:600;">✓ ${esc(msg)}</span>`;
          showToast(msg);
          await reloadData();
          render();
          return;
        }
      } catch (err) {
        popageSyncBox.innerHTML = `<span style="color:var(--accent-danger);font-weight:600;">✕ ${esc(err.message)}</span>`;
        handleAuthError(err);
      } finally {
        btnTest.disabled = false;
        btnSync.disabled = false;
      }
    };
    target.querySelector('#btn-test-popage')?.addEventListener('click', () => runPopSexAge(true));
    target.querySelector('#btn-sync-popage')?.addEventListener('click', () => runPopSexAge(false));

    const popagePasteBox = target.querySelector('#popage-paste-result');
    const getPopageParsed = () => {
      const yearBe = Number(target.querySelector('#admin-popage-year').value) || 2570;
      const distCode = target.querySelector('#admin-popage-dist').value;
      const dObj = DISTRICTS_PHETCHABUN.find((d) => d.code === distCode);
      return parseDopaSmartPaste(target.querySelector('#admin-popage-paste').value, {
        yearBe,
        districtCode: distCode,
        districtTh: dObj?.th || 'จังหวัดเพชรบูรณ์ (รวมทั้งจังหวัด)',
        existingRows: db.dopaPopAge || [],
      });
    };
    target.querySelector('#btn-popage-preview')?.addEventListener('click', () => {
      try {
        const parsed = getPopageParsed();
        const tot = parsed.records.reduce((a, r) => a + r.total_pop, 0);
        const m = parsed.records.reduce((a, r) => a + r.male_total, 0);
        const f = parsed.records.reduce((a, r) => a + r.female_total, 0);
        popagePasteBox.innerHTML = `<span style="color:var(--accent-ok);font-weight:600;">✓ ตรวจพบ ${esc(parsed.label)} · ${parsed.records.length} รายการ (ชาย ${fmtInt(m)} / หญิง ${fmtInt(f)} / รวม ${fmtInt(tot)} คน)</span>`;
      } catch (err) {
        popagePasteBox.innerHTML = `<span style="color:var(--accent-danger);font-weight:600;">✕ ${esc(err.message)}</span>`;
      }
    });
    target.querySelector('#btn-popage-import')?.addEventListener('click', async () => {
      const btn = target.querySelector('#btn-popage-import');
      btn.disabled = true;
      try {
        const parsed = getPopageParsed();
        const yearBe = Number(target.querySelector('#admin-popage-year').value) || 2570;
        const res = await bulkImportRecords('dopaPopAge', parsed.records, {
          sourceId: 'src-06',
          sourceName: `DOPA statByYear Smart Paste (${yearBe})`,
          yearBe,
        });
        const msg = `นำเข้าข้อมูลประชากรปี ${yearBe} สำเร็จ: เพิ่มใหม่ ${res.inserted} / อัปเดต ${res.updated} แถว`;
        popagePasteBox.innerHTML = `<span style="color:var(--accent-ok);font-weight:600;">✓ ${esc(msg)}</span>`;
        showToast(msg);
        await reloadData();
        render();
      } catch (err) {
        popagePasteBox.innerHTML = `<span style="color:var(--accent-danger);font-weight:600;">✕ ${esc(err.message)}</span>`;
        handleAuthError(err);
        btn.disabled = false;
      }
    });
    target.querySelector('#btn-popage-open-crud')?.addEventListener('click', () => {
      activeTable = 'dopaPopAge';
      activeSubView = 'data';
      render();
    });

    // กยผ. สป.สธ. report-disease-group-XXXX.xlsx / CSV / Smart Paste importer
    const codResultBox = target.querySelector('#admin-cod-result');
    const parseCodInput = async () => {
      const yearInput = Number(target.querySelector('#admin-cod-year')?.value) || 2568;
      const provSel = target.querySelector('#admin-cod-prov')?.value || 'auto';
      const provObj = provSel !== 'auto' ? HEALTH_REGION_2_PROVINCES.find((p) => p.code === provSel) : null;
      const file = target.querySelector('#admin-cod-file')?.files?.[0];
      const pasteText = target.querySelector('#admin-cod-paste')?.value?.trim() || '';

      let yearBe = yearInput;
      if (file) {
        const ym = file.name.match(/(25\d{2})/);
        if (ym) yearBe = Number(ym[1]);
      }
      const opts = {
        yearBe,
        provinceCode: provObj?.code,
        provinceTh: provObj?.th,
        sourceLabel: file ? `กยผ. สป.สธ. (${file.name})` : `กยผ. สป.สธ. Smart Paste (พ.ศ. ${yearBe})`,
      };

      if (file) {
        if (file.name.toLowerCase().endsWith('.xlsx')) {
          const buf = await file.arrayBuffer();
          return parseMophDiseaseGroupXlsx(buf, opts);
        }
        const txt = await file.text();
        return parseMophDiseaseGroupText(txt, opts);
      }
      if (pasteText) {
        return parseMophDiseaseGroupText(pasteText, opts);
      }
      throw new Error('กรุณาเลือกไฟล์ .xlsx / .csv หรือวางตารางสาเหตุการตายก่อน');
    };

    target.querySelector('#btn-cod-preview')?.addEventListener('click', async () => {
      try {
        const parsed = await parseCodInput();
        const s = parsed.summary;
        if (!s.groupCount) throw new Error('ไม่พบแถวกลุ่มโรค (001..901) ในข้อมูลที่เลือก');
        codResultBox.innerHTML = `<span style="color:var(--accent-ok);font-weight:600;">✓ ตรวจพบ จ.${esc(parsed.provinceTh)} (${esc(parsed.provinceCode)}) ปี พ.ศ. ${parsed.yearBe} · ${s.groupCount} กลุ่มโรค (${s.chapterCount} หมวดหลัก) · ตายรวม ${fmtInt(s.totalDeaths)} ราย (ชาย ${fmtInt(s.maleDeaths)} / หญิง ${fmtInt(s.femaleDeaths)}) · R00-R99 (094) = ${fmtInt(s.illDefinedDeaths)} ราย (${fmtDec(s.illDefinedPct, 2)}%)</span>`;
      } catch (err) {
        codResultBox.innerHTML = `<span style="color:var(--accent-danger);font-weight:600;">✕ ${esc(err.message)}</span>`;
      }
    });

    target.querySelector('#btn-cod-import')?.addEventListener('click', async () => {
      const btn = target.querySelector('#btn-cod-import');
      btn.disabled = true;
      try {
        const parsed = await parseCodInput();
        if (!parsed.records.length) throw new Error('ไม่พบแถวกลุ่มโรคสำหรับนำเข้า');
        const res = await bulkImportRecords('causeOfDeathGroups', parsed.records, {
          sourceId: 'src-02',
          sourceName: `กยผ. สป.สธ. จ.${parsed.provinceTh} (${parsed.yearBe})`,
          yearBe: parsed.yearBe,
        });

        // Also update Region2_Benchmarks summary row if province is in Health Region 2
        const existingR2 = (db.region2Benchmarks || []).find(
          (r) => String(r.province_code) === parsed.provinceCode && Number(r.year_be) === parsed.yearBe
        ) || (db.region2Benchmarks || []).find((r) => String(r.province_code) === parsed.provinceCode);

        if (HEALTH_REGION_2_PROVINCES.some((p) => p.code === parsed.provinceCode)) {
          const s = parsed.summary;
          await upsertRecord('region2Benchmarks', {
            id: `r2-${parsed.yearBe}-${parsed.provinceCode}`,
            year_be: parsed.yearBe,
            health_region: 2,
            province_code: parsed.provinceCode,
            province_th: parsed.provinceTh,
            bod_region: parsed.bodRegion || 'north',
            midyear_pop_male: existingR2?.midyear_pop_male || 0,
            midyear_pop_female: existingR2?.midyear_pop_female || 0,
            midyear_pop_total: existingR2?.midyear_pop_total || 0,
            hdc_active_pop: existingR2?.hdc_active_pop || 0,
            deaths_male: s.maleDeaths,
            deaths_female: s.femaleDeaths,
            deaths_total: s.totalDeaths,
            ill_defined_deaths: s.illDefinedDeaths,
            top_cause_code: s.topCauseCode,
            top_cause_th: s.topCauseTh,
            top_cause_deaths: s.topCauseDeaths,
            pop_source: existingR2?.pop_source || 'กรมการปกครอง',
            death_source: `กยผ. สป.สธ. (${parsed.yearBe})`,
            updated_at: new Date().toISOString(),
          }, `อัปเดตสรุปการตาย จ.${parsed.provinceTh} ปี ${parsed.yearBe} เขตสุขภาพที่ 2`);
        }

        const msg = `นำเข้าสาเหตุการตาย จ.${parsed.provinceTh} ปี ${parsed.yearBe} สำเร็จ: เพิ่มใหม่ ${res.inserted} / อัปเดต ${res.updated} กลุ่มโรค`;
        codResultBox.innerHTML = `<span style="color:var(--accent-ok);font-weight:600;">✓ ${esc(msg)}</span>`;
        showToast(msg);
        await reloadData();
        render();
      } catch (err) {
        codResultBox.innerHTML = `<span style="color:var(--accent-danger);font-weight:600;">✕ ${esc(err.message)}</span>`;
        handleAuthError(err);
        btn.disabled = false;
      }
    });

    target.querySelector('#btn-cod-open-weights')?.addEventListener('click', () => {
      activeTable = 'bodRegionWeights';
      activeSubView = 'data';
      render();
    });
    target.querySelector('#btn-cod-open-r2')?.addEventListener('click', () => {
      activeTable = 'region2Benchmarks';
      activeSubView = 'data';
      render();
    });
    target.querySelector('#btn-cod-open-crud')?.addEventListener('click', () => {
      activeTable = 'causeOfDeathGroups';
      activeSubView = 'data';
      render();
    });

    target.querySelector('#btn-download-tpl').addEventListener('click', () => {
      const key = target.querySelector('#bulk-target-table').value;
      downloadTemplateCsv(key);
    });

    target.querySelector('#btn-run-bulk-import').addEventListener('click', async () => {
      const key = target.querySelector('#bulk-target-table').value;
      const fileInput = target.querySelector('#bulk-csv-file');
      const file = fileInput.files?.[0];
      if (!file) {
        showToast('กรุณาเลือกไฟล์ CSV ก่อนกดนำเข้า', true);
        return;
      }
      try {
        const text = await file.text();
        const { headers, rows } = parseCsvText(text);
        if (!rows.length) throw new Error('ไม่พบแถวข้อมูลในไฟล์ CSV');
        const records = rows.map((r) => {
          const obj = {};
          headers.forEach((h, i) => {
            obj[h.trim()] = r[i] ?? '';
          });
          return obj;
        });
        const sourceMap = {
          healthFacilities: { sourceId: 'src-03', sourceName: 'กบรส. (CSV Import)' },
          dopaPopulation: { sourceId: 'src-06', sourceName: 'สำนักทะเบียนราษฎร์ มท. (CSV Import)' },
          dopaPopAge: { sourceId: 'src-06', sourceName: 'DOPA 22 กลุ่มอายุ LE (CSV Import)' },
          causeOfDeathGroups: { sourceId: 'src-02', sourceName: 'กยผ. สป.สธ. สาเหตุการตาย (CSV Import)' },
          bodRegionWeights: { sourceId: 'src-02', sourceName: 'IHPP / BOD Thailand ค่าน้ำหนักระดับภาค (CSV Import)' },
          region2Benchmarks: { sourceId: 'src-02', sourceName: 'เขตสุขภาพที่ 2 เปรียบเทียบ 5 จังหวัด (CSV Import)' },
          hdcKpis: { sourceId: 'src-04', sourceName: 'กลุ่มงานพัฒนายุทธศาสตร์ฯ (CSV Import)' },
        };
        const res = await bulkImportRecords(key, records, sourceMap[key]);
        showToast(`นำเข้าสำเร็จ: เพิ่มใหม่ ${res.inserted} แถว / อัปเดต ${res.updated} แถว`);
        await reloadData();
        render();
      } catch (err) {
        handleAuthError(err);
      }
    });
  }

  /* ==================== SUBVIEW 2: SOURCE #5 CUSTOM REPORT BUILDER ==================== */
  function renderCustomReportsBuilder(target) {
    const { db } = getState();
    const reports = db.customReports || [];

    target.innerHTML = `
      <div class="panel">
        <div class="panel-head">
          <div>
            <h3 class="panel-title">คลังรายงานนำเข้าเอง — แหล่งข้อมูลที่ 5 (เพิ่ม / ลบ / แก้ไขรายงานได้อิสระ)</h3>
            <p class="panel-desc">สร้างรายงานสถิติใหม่ได้ไม่จำกัด นำเข้าจากไฟล์ CSV หรือแก้ไขตารางรายแถว แล้วเผยแพร่ขึ้นหน้าบ้านทันที (${reports.length} รายงาน)</p>
          </div>
          <div class="toolbar-actions">
            <button type="button" id="btn-new-custom-report" class="btn btn-primary">+ สร้างรายงานใหม่</button>
          </div>
        </div>
        <div tabindex="0" role="region" aria-label="รายการรายงานนำเข้าเอง" class="table-wrapper">
          <table class="stats-table">
            <thead>
              <tr>
                <th>รหัสรายงาน</th>
                <th>ชื่อรายงาน</th>
                <th>หมวดหมู่</th>
                <th>ระดับพื้นที่</th>
                <th>ปี พ.ศ.</th>
                <th>จำนวนแถว</th>
                <th>การเผยแพร่</th>
                <th style="width:170px;">จัดการ</th>
              </tr>
            </thead>
            <tbody>
              ${
                reports.length === 0
                  ? '<tr><td colspan="8" style="text-align:center;padding:2rem;">ยังไม่มีรายงานนำเข้าเอง กด "+ สร้างรายงานใหม่" เพื่อเริ่มต้น</td></tr>'
                  : reports
                      .map((r) => {
                        const rowsArr = safeJsonParse(r.rows_json, []);
                        const pub = r.published === true || String(r.published).toUpperCase() === 'TRUE';
                        return `
                          <tr>
                            <th scope="row" style="font-family:var(--font-mono);min-width:110px;">${esc(r.report_code)}</th>
                            <td><strong>${esc(r.title_th)}</strong><span class="sub-en">${esc(r.source_agency)}</span></td>
                            <td>${esc(r.category)}</td>
                            <td>${esc(r.geo_level)}</td>
                            <td class="num">${esc(r.fiscal_year)}</td>
                            <td class="num">${rowsArr.length} แถว</td>
                            <td style="text-align:center;"><span class="pill-status ${pub ? 'ok' : 'warn'}">${pub ? 'เผยแพร่หน้าบ้าน' : 'ฉบับร่าง'}</span></td>
                            <td style="text-align:center;white-space:nowrap;">
                              <button type="button" class="btn btn-sm" data-edit-crep="${esc(r.id)}">แก้ไข</button>
                              <button type="button" class="btn btn-sm btn-danger" data-del-crep="${esc(r.id)}">ลบ</button>
                            </td>
                          </tr>
                        `;
                      })
                      .join('')
              }
            </tbody>
          </table>
        </div>
      </div>
    `;

    target.querySelector('#btn-new-custom-report').addEventListener('click', () => openCustomReportModal(null));

    target.querySelectorAll('[data-edit-crep]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const rep = reports.find((x) => String(x.id) === btn.dataset.editCrep);
        if (rep) openCustomReportModal(rep);
      });
    });

    target.querySelectorAll('[data-del-crep]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = btn.dataset.delCrep;
        if (!window.confirm('ยืนยันลบรายงานนี้ออกจากระบบถาวร?')) return;
        try {
          await deleteRecord('customReports', id);
          showToast('ลบรายงานเรียบร้อยแล้ว');
          await reloadData();
          render();
        } catch (err) {
          handleAuthError(err);
        }
      });
    });
  }

  function openCustomReportModal(existing) {
    const isEdit = Boolean(existing);
    const cols = existing ? safeJsonParse(existing.columns_json, ['รายการ', 'จำนวน']) : ['อำเภอ / หน่วยบริการ', 'เป้าหมาย', 'ผลงาน', 'ร้อยละ'];
    const rows = existing ? safeJsonParse(existing.rows_json, []) : [['อำเภอเมืองเพชรบูรณ์', '100', '85', '85.00']];
    const pub = existing ? (existing.published === true || String(existing.published).toUpperCase() === 'TRUE') : true;

    const toCsvBlock = (c, r) => [c.join(','), ...r.map((row) => row.join(','))].join('\n');

    dialog.innerHTML = `
      <div class="dialog-head">
        <h1 id="modal-title">${isEdit ? 'แก้ไขรายงานนำเข้าเอง' : 'สร้างรายงานนำเข้าเองใหม่ (แหล่งข้อมูลที่ 5)'}</h1>
        <button type="button" class="btn btn-sm" id="modal-close-x" aria-label="ปิดหน้าต่าง">✕</button>
      </div>
      <form id="custom-report-form" class="dialog-body">
        <div class="form-grid">
          <div class="field">
            <label for="cr-code">รหัสรายงาน</label>
            <input id="cr-code" name="report_code" class="field-input" value="${esc(existing?.report_code || 'RPT-PBN-' + String(Date.now()).slice(-3))}" required>
          </div>
          <div class="field">
            <label for="cr-year">ปีงบประมาณ (พ.ศ.)</label>
            <input id="cr-year" name="fiscal_year" type="number" class="field-input" value="${esc(existing?.fiscal_year || 2569)}" required>
          </div>
          <div class="field full">
            <label for="cr-title">ชื่อรายงาน</label>
            <input id="cr-title" name="title_th" class="field-input" value="${esc(existing?.title_th || '')}" placeholder="เช่น รายงานผลการคัดกรองโรค NCDs รายตำบล อ.หล่มสัก" required>
          </div>
          <div class="field">
            <label for="cr-cat">หมวดหมู่รายงาน</label>
            <input id="cr-cat" name="category" class="field-input" value="${esc(existing?.category || 'รายงานเฉพาะกิจ / สำรวจพื้นที่')}" required>
          </div>
          <div class="field">
            <label for="cr-geo">ระดับข้อมูลพื้นที่</label>
            <select id="cr-geo" name="geo_level" class="field-select">
              <option value="province" ${existing?.geo_level === 'province' ? 'selected' : ''}>ระดับจังหวัด</option>
              <option value="district" ${existing?.geo_level === 'district' ? 'selected' : ''}>ระดับอำเภอ (11 อำเภอ)</option>
              <option value="subdistrict" ${existing?.geo_level === 'subdistrict' ? 'selected' : ''}>ระดับตำบล (117 ตำบล)</option>
              <option value="facility" ${existing?.geo_level === 'facility' ? 'selected' : ''}>ระดับหน่วยบริการ (รพ./รพ.สต.)</option>
            </select>
          </div>
          <div class="field full">
            <label for="cr-agency">หน่วยงานเจ้าของข้อมูล</label>
            <input id="cr-agency" name="source_agency" class="field-input" value="${esc(existing?.source_agency || 'สำนักงานสาธารณสุขจังหวัดเพชรบูรณ์')}" required>
          </div>
          <div class="field full">
            <label for="cr-file">อัปโหลดไฟล์ CSV เพื่อนำเข้าตารางอัตโนมัติ (ทางเลือก)</label>
            <input id="cr-file" type="file" accept=".csv,.tsv,text/csv" class="field-input">
            <small>หรือวาง/แก้ไขข้อมูลแบบ CSV (บรรทัดแรก = ชื่อคอลัมน์, บรรทัดถัดไป = ข้อมูลแต่ละแถว) ในช่องด้านล่างได้ทันที</small>
          </div>
          <div class="field full">
            <label for="cr-csv">ตารางข้อมูลรายงาน (รูปแบบ CSV หรือคัดลอกจาก Excel มาวางได้)</label>
            <textarea id="cr-csv" name="csv_data" class="field-input" rows="7" style="font-family:var(--font-mono);font-size:0.82rem;line-height:1.5;" required>${esc(toCsvBlock(cols, rows))}</textarea>
          </div>
          <div class="field full">
            <label for="cr-notes">คำอธิบาย / หมายเหตุรายงาน</label>
            <input id="cr-notes" name="summary_notes" class="field-input" value="${esc(existing?.summary_notes || '')}" placeholder="ระบุแหล่งที่มาเพิ่มเติมหรือวิธีเก็บข้อมูล">
          </div>
          <div class="field full">
            <label style="display:flex;align-items:center;gap:0.5rem;cursor:pointer;">
              <input type="checkbox" name="published" ${pub ? 'checked' : ''}>
              เผยแพร่รายงานนี้บนหน้าบ้าน (Public Portal) ทันที
            </label>
          </div>
        </div>
      </form>
      <div class="dialog-foot">
        <button type="button" class="btn" id="modal-cancel-btn">ยกเลิก</button>
        <button type="submit" form="custom-report-form" class="btn btn-primary" id="modal-save-btn">${isEdit ? 'บันทึกการแก้ไขรายงาน' : 'บันทึกรายงานใหม่'}</button>
      </div>
    `;

    const form = dialog.querySelector('#custom-report-form');
    const fileEl = dialog.querySelector('#cr-file');
    const csvEl = dialog.querySelector('#cr-csv');

    fileEl.addEventListener('change', async () => {
      const file = fileEl.files?.[0];
      if (!file) return;
      const text = await file.text();
      csvEl.value = text.replace(/^\uFEFF/, '').trim();
      showToast(`อ่านไฟล์ ${file.name} เข้าสู่ตารางแล้ว`);
    });

    dialog.querySelector('#modal-close-x').addEventListener('click', () => dialog.close('cancel'));
    dialog.querySelector('#modal-cancel-btn').addEventListener('click', () => dialog.close('cancel'));

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const saveBtn = dialog.querySelector('#modal-save-btn');
      saveBtn.disabled = true;
      saveBtn.textContent = 'กำลังบันทึก...';

      try {
        const fd = new FormData(form);
        const parsed = parseCsvText(String(fd.get('csv_data') || ''));
        if (!parsed.headers.length) throw new Error('กรุณาระบุหัวคอลัมน์อย่างน้อย 1 คอลัมน์');
        const session = getSession();
        const record = {
          id: existing?.id || `crep-${Date.now()}`,
          report_code: String(fd.get('report_code') || '').trim(),
          title_th: String(fd.get('title_th') || '').trim(),
          category: String(fd.get('category') || '').trim(),
          source_agency: String(fd.get('source_agency') || '').trim(),
          fiscal_year: Number(fd.get('fiscal_year')) || 2569,
          geo_level: String(fd.get('geo_level') || 'province'),
          columns_json: JSON.stringify(parsed.headers),
          rows_json: JSON.stringify(parsed.rows),
          summary_notes: String(fd.get('summary_notes') || '').trim(),
          created_by: existing?.created_by || session?.user?.username || 'admin',
          updated_at: getThaiDateStr(),
          published: form.querySelector('[name="published"]').checked,
        };

        await upsertRecord(
          'customReports',
          record,
          `${isEdit ? 'แก้ไข' : 'สร้าง'}รายงานนำเข้าเอง: ${record.title_th} (${parsed.rows.length} แถว)`
        );
        dialog.close('saved');
        showToast(isEdit ? 'บันทึกรายงานเรียบร้อยแล้ว' : 'สร้างรายงานนำเข้าเองเรียบร้อยแล้ว');
        await reloadData();
        render();
      } catch (err) {
        handleAuthError(err);
        saveBtn.disabled = false;
        saveBtn.textContent = isEdit ? 'บันทึกการแก้ไขรายงาน' : 'บันทึกรายงานใหม่';
      }
    });

    dialog.showModal();
  }

  /* ==================== SUBVIEW 3: ALL TABLES CRUD ==================== */
  function renderDataCrud(target) {
    const { db, crossCheck } = getState();
    const schema = ADMIN_SCHEMAS[activeTable];
    const rows = (db[activeTable] || []).filter((r) => {
      if (!searchQuery.trim()) return true;
      const q = searchQuery.trim().toLowerCase();
      return Object.values(r).some((v) => String(v ?? '').toLowerCase().includes(q));
    });

    const syncBanner = !crossCheck.passed
      ? `
          <div class="notice-bar danger">
            <div class="notice-content">
              <strong>พบข้อมูลตาราง 1.5 และ 7.2 ไม่ตรงกัน</strong>
              <span>${esc(crossCheck.issues[0]?.message || '')}</span>
            </div>
            <button type="button" id="btn-sync-cross" class="btn btn-sm btn-primary">ซิงค์ยอดรวม T-1.5 → T-7.2</button>
          </div>
        `
      : '';

    target.innerHTML = `
      ${syncBanner}
      <div class="panel">
        <div class="panel-head">
          <div>
            <h3 class="panel-title">${esc(schema.label)}</h3>
            <p class="panel-desc">จำนวนข้อมูลทั้งหมด ${rows.length} รายการ (เพิ่ม แก้ไข หรือลบได้ทันที)</p>
          </div>
          <div class="toolbar-actions">
            <select id="admin-table-select" class="field-select" aria-label="เลือกตารางข้อมูล">
              ${Object.entries(ADMIN_SCHEMAS)
                .map(([k, s]) => `<option value="${k}" ${k === activeTable ? 'selected' : ''}>${esc(s.label)}</option>`)
                .join('')}
            </select>
            <input id="admin-search" type="search" class="field-input" placeholder="ค้นหาในตาราง..." value="${esc(searchQuery)}" aria-label="ค้นหาข้อมูล">
            <button type="button" id="btn-add-row" class="btn btn-primary">+ เพิ่มรายการใหม่</button>
          </div>
        </div>
        <div tabindex="0" role="region" aria-label="รายการข้อมูลหลังบ้าน" class="table-wrapper">
          <table class="stats-table">
            <thead>
              <tr>
                ${schema.listCols
                  .map((colKey) => {
                    const colDef = schema.columns.find((c) => c.key === colKey);
                    return `<th>${esc(colDef?.label || colKey)}</th>`;
                  })
                  .join('')}
                <th style="width:150px;">จัดการ</th>
              </tr>
            </thead>
            <tbody>
              ${
                rows.length === 0
                  ? `<tr><td colspan="${schema.listCols.length + 1}" style="text-align:center;padding:2rem;color:var(--ink-muted);">ไม่พบข้อมูลที่ตรงกับเงื่อนไข</td></tr>`
                  : rows
                      .map(
                        (r) => `
                          <tr>
                            ${schema.listCols
                              .map((colKey, idx) => {
                                const val = r[colKey];
                                const skipFormat = ['year_be', 'year_ce', 'fiscal_year', 'order_no', 'hcode', 'district_code', 'kpi_code'].includes(colKey);
                                const isNum = !skipFormat && (typeof val === 'number' || (val !== '' && val !== null && !Number.isNaN(Number(val))));
                                const cellText = isNum
                                  ? (Number.isInteger(Number(val)) ? fmtInt(val) : fmtDec(val))
                                  : esc(val);
                                if (idx === 0) return `<th scope="row">${cellText}</th>`;
                                return `<td class="${isNum ? 'num' : ''}">${cellText}</td>`;
                              })
                              .join('')}
                            <td style="text-align:center;white-space:nowrap;">
                              <button type="button" class="btn btn-sm" data-edit-id="${esc(r.id)}">แก้ไข</button>
                              <button type="button" class="btn btn-sm btn-danger" data-del-id="${esc(r.id)}">ลบ</button>
                            </td>
                          </tr>
                        `
                      )
                      .join('')
              }
            </tbody>
          </table>
        </div>
      </div>
    `;

    target.querySelector('#admin-table-select').addEventListener('change', (e) => {
      activeTable = e.target.value;
      searchQuery = '';
      render();
    });

    target.querySelector('#admin-search').addEventListener('input', (e) => {
      searchQuery = e.target.value;
      renderDataCrud(target);
      const input = target.querySelector('#admin-search');
      if (input) {
        input.focus();
        input.setSelectionRange(searchQuery.length, searchQuery.length);
      }
    });

    target.querySelector('#btn-add-row').addEventListener('click', () => openRecordModal(activeTable, null));

    target.querySelectorAll('[data-edit-id]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const rec = (db[activeTable] || []).find((x) => String(x.id) === btn.dataset.editId);
        if (rec) openRecordModal(activeTable, rec);
      });
    });

    target.querySelectorAll('[data-del-id]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = btn.dataset.delId;
        if (!window.confirm(`ยืนยันการลบข้อมูลรหัส "${id}" ?`)) return;
        try {
          await deleteRecord(activeTable, id);
          showToast('ลบข้อมูลเรียบร้อยแล้ว');
          await reloadData();
          render();
        } catch (err) {
          handleAuthError(err);
        }
      });
    });

    target.querySelector('#btn-sync-cross')?.addEventListener('click', async () => {
      try {
        const { db: latestDb } = getState();
        const map72 = new Map((latestDb.t7_2 || []).map((r) => [num(r.year_be), r]));
        for (const r15 of latestDb.t1_5 || []) {
          const y = num(r15.year_be);
          const r72 = map72.get(y);
          if (r72 && (num(r72.births_total) !== num(r15.live_births) || num(r72.deaths_total) !== num(r15.deaths))) {
            await upsertRecord(
              't7_2',
              { ...r72, births_total: num(r15.live_births), deaths_total: num(r15.deaths) },
              `ซิงค์ยอดรวมปี ${y} จากตาราง 1.5 ไปยังตาราง 7.2`
            );
          }
        }
        showToast('ซิงค์ความสอดคล้อง T-1.5 ↔ T-7.2 เรียบร้อยแล้ว');
        await reloadData();
        render();
      } catch (err) {
        handleAuthError(err);
      }
    });
  }

  function openRecordModal(tableKey, existing) {
    const schema = ADMIN_SCHEMAS[tableKey];
    const isEdit = Boolean(existing);
    const { popMap } = getState();

    const fieldHtml = schema.columns
      .map((col) => {
        const val = existing
          ? existing[col.key] ?? ''
          : col.key === 'year_be' || col.key === 'fiscal_year' || col.key === 'updated_year'
          ? 2569
          : col.key === 'year_ce'
          ? 2026
          : col.key === 'status' && tableKey === 'healthFacilities'
          ? 'เปิดบริการ'
          : '';
        const wrapClass = col.full ? 'field full' : 'field';

        if (col.type === 'checkbox') {
          const checked = val === true || String(val).toUpperCase() === 'TRUE' ? 'checked' : '';
          return `
            <div class="${wrapClass}" style="justify-content:center;">
              <label style="display:flex;align-items:center;gap:0.5rem;cursor:pointer;">
                <input type="checkbox" name="${col.key}" ${checked}>
                ${esc(col.label)}
              </label>
            </div>
          `;
        }

        if (col.type === 'district') {
          return `
            <div class="${wrapClass}">
              <label for="f-${col.key}">${esc(col.label)}</label>
              <select id="f-${col.key}" name="${col.key}" class="field-select" ${col.required ? 'required' : ''}>
                <option value="">-- เลือกอำเภอ --</option>
                ${DISTRICTS_PHETCHABUN.map(
                  (d) =>
                    `<option value="${esc(d.th)}" data-code="${esc(d.code)}" data-en="${esc(d.en)}" ${d.th === val ? 'selected' : ''}>${esc(d.code)} — ${esc(d.th)}</option>`
                ).join('')}
              </select>
            </div>
          `;
        }

        return `
          <div class="${wrapClass}">
            <label for="f-${col.key}">${esc(col.label)}</label>
            <input
              id="f-${col.key}"
              name="${col.key}"
              class="field-input"
              type="${col.type === 'number' ? 'number' : 'text'}"
              ${col.step ? `step="${col.step}"` : 'step="any"'}
              ${col.required ? 'required' : ''}
              value="${esc(val)}"
            >
          </div>
        `;
      })
      .join('');

    dialog.innerHTML = `
      <div class="dialog-head">
        <h1 id="modal-title">${isEdit ? 'แก้ไขข้อมูล' : 'เพิ่มข้อมูลใหม่'} — ${esc(schema.label)}</h1>
        <button type="button" class="btn btn-sm" id="modal-close-x" aria-label="ปิดหน้าต่าง">✕</button>
      </div>
      <form id="record-modal-form" class="dialog-body">
        <div class="form-grid">
          ${fieldHtml}
          <div id="live-calc-preview" class="calc-preview-box full" hidden></div>
        </div>
      </form>
      <div class="dialog-foot">
        <button type="button" class="btn" id="modal-cancel-btn">ยกเลิก</button>
        <button type="submit" form="record-modal-form" class="btn btn-primary" id="modal-save-btn">
          ${isEdit ? 'บันทึกการแก้ไข' : 'เพิ่มข้อมูล'}
        </button>
      </div>
    `;

    const form = dialog.querySelector('#record-modal-form');
    const previewBox = dialog.querySelector('#live-calc-preview');

    const districtSelect = form.querySelector('[name="district_th"]');
    if (districtSelect) {
      districtSelect.addEventListener('change', () => {
        const opt = districtSelect.selectedOptions[0];
        const enEl = form.querySelector('[name="district_en"]');
        const codeEl = form.querySelector('[name="district_code"]');
        if (opt?.dataset.en && enEl) enEl.value = opt.dataset.en;
        if (opt?.dataset.code && codeEl) codeEl.value = opt.dataset.code;
      });
    }

    const yearBeInput = form.querySelector('[name="year_be"]');
    const yearCeInput = form.querySelector('[name="year_ce"]');
    if (yearBeInput && yearCeInput) {
      yearBeInput.addEventListener('input', () => {
        const y = num(yearBeInput.value);
        if (y && y > 2400) yearCeInput.value = y - 543;
      });
    }

    const updatePreview = () => {
      if (tableKey === 'hdcKpis') {
        const tp = num(form.querySelector('[name="target_pop"]')?.value);
        const rp = num(form.querySelector('[name="result_pop"]')?.value);
        const tPct = num(form.querySelector('[name="target_pct"]')?.value);
        const tblName = String(form.querySelector('[name="hdc_table_name"]')?.value || '').trim();
        const isPer100k = ['s_dm_incidence', 's_ht_incidence', 's_pm25_disease'].includes(tblName);
        if (tp && rp !== null && tblName !== 's_person_pyramid') {
          const val = isPer100k ? round2((rp * 100000) / tp) : round2((rp * 100) / tp);
          form.querySelector('[name="result_pct"]').value = val;
          if (!isPer100k && tPct !== null && tPct > 0) {
            form.querySelector('[name="status"]').value = val >= tPct ? 'ผ่านเกณฑ์' : 'ต่ำกว่าเกณฑ์';
          }
          previewBox.hidden = false;
          previewBox.innerHTML = `<strong>คำนวณอัตโนมัติ:</strong> ${fmtInt(rp)} / ${fmtInt(tp)} = <strong>${fmtDec(val)}${isPer100k ? ' ต่อแสน' : '%'}</strong>`;
        }
      }
      if (tableKey === 't1_5') {
        const y = num(form.querySelector('[name="year_be"]')?.value);
        const births = num(form.querySelector('[name="live_births"]')?.value);
        const deaths = num(form.querySelector('[name="deaths"]')?.value);
        const infant = num(form.querySelector('[name="infant_deaths"]')?.value);
        const maternal = num(form.querySelector('[name="maternal_deaths"]')?.value);
        const pop = popMap.get(y)?.total || 955473;
        if (births && deaths !== null) {
          const br = round2((births * 1000) / pop);
          const dr = round2((deaths * 1000) / pop);
          const imr = infant !== null ? round2((infant * 1000) / births) : null;
          const mmr = maternal !== null ? round2((maternal * 100000) / births) : null;
          previewBox.hidden = false;
          previewBox.innerHTML = `<strong>คำนวณอัตราอัตโนมัติ (${fmtInt(pop)} คน):</strong> เกิด ${fmtDec(br)} · ตาย ${fmtDec(dr)} · ทารกตาย ${fmtDec(imr)} · มารดาตาย ${fmtDec(mmr)}`;
        }
      }
    };

    form.addEventListener('input', updatePreview);
    updatePreview();

    dialog.querySelector('#modal-close-x').addEventListener('click', () => dialog.close('cancel'));
    dialog.querySelector('#modal-cancel-btn').addEventListener('click', () => dialog.close('cancel'));

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const saveBtn = dialog.querySelector('#modal-save-btn');
      saveBtn.disabled = true;
      saveBtn.textContent = 'กำลังบันทึก...';
      try {
        const payload = existing ? { ...existing } : { id: `${tableKey}-${Date.now()}` };
        for (const col of schema.columns) {
          const input = form.querySelector(`[name="${col.key}"]`);
          if (!input) continue;
          if (col.type === 'checkbox') payload[col.key] = input.checked;
          else if (col.type === 'number') payload[col.key] = input.value === '' ? '' : Number(input.value);
          else payload[col.key] = input.value.trim();
        }
        await upsertRecord(tableKey, payload, `${isEdit ? 'แก้ไข' : 'เพิ่ม'}ข้อมูลใน ${schema.label} (${payload.id})`);
        dialog.close('saved');
        showToast(isEdit ? 'บันทึกการแก้ไขเรียบร้อยแล้ว' : 'เพิ่มข้อมูลใหม่เรียบร้อยแล้ว');
        await reloadData();
        render();
      } catch (err) {
        handleAuthError(err);
        saveBtn.disabled = false;
        saveBtn.textContent = isEdit ? 'บันทึกการแก้ไข' : 'เพิ่มข้อมูล';
      }
    });

    dialog.showModal();
  }

  /* ==================== SUBVIEW 4: USER & ROLE MANAGEMENT (ADMIN ONLY) ==================== */
  async function renderUsersView(target, session) {
    const live = isLiveMode();
    target.innerHTML = `
      <div class="panel">
        <div class="panel-body" style="padding:2rem;text-align:center;color:var(--ink-muted);">กำลังโหลดรายชื่อผู้ใช้งานและสิทธิ์...</div>
      </div>
    `;

    try {
      usersCache = await listAdminUsers();
    } catch (err) {
      target.innerHTML = `
        <div class="notice-bar danger">
          <div class="notice-content">
            <strong>ไม่สามารถโหลดรายชื่อผู้ใช้งานได้</strong>
            <span>${esc(err.message)} ${live ? '— หากเพิ่งอัปเดตโค้ด กรุณานำ Code.gs เวอร์ชันใหม่ไปวางใน Google Sheets แล้ว Deploy เป็น New version ก่อนครับ' : ''}</span>
          </div>
        </div>
      `;
      if (err?.code === 'UNAUTHORIZED') render();
      return;
    }

    const users = usersCache || [];
    const adminCount = users.filter((u) => isAdminRole(u.role)).length;
    const managerCount = users.filter((u) => !isAdminRole(u.role)).length;
    const activeCount = users.filter((u) => u.active).length;

    target.innerHTML = `
      <div class="kpi-grid" style="margin-bottom:1.15rem;">
        <article class="kpi-card">
          <div class="kpi-label"><span>บัญชีผู้ใช้งานทั้งหมด</span><span class="kpi-tag">AdminUsers</span></div>
          <div class="kpi-value">${users.length}</div>
          <div class="kpi-sub">เปิดใช้งานอยู่ ${activeCount} บัญชี · ${live ? 'ซิงค์ตรง Google Sheets' : 'โหมดสาธิตในเบราว์เซอร์'}</div>
        </article>
        <article class="kpi-card">
          <div class="kpi-label"><span>ผู้ดูแลระบบ (Admin)</span><span class="kpi-tag">Full Access</span></div>
          <div class="kpi-value" style="color:var(--brand-primary);">${adminCount}</div>
          <div class="kpi-sub">จัดการข้อมูล + เพิ่ม/แก้ไขสิทธิ์ผู้ใช้ + ตั้งค่า Apps Script</div>
        </article>
        <article class="kpi-card">
          <div class="kpi-label"><span>ผู้จัดการข้อมูล (Data Manager)</span><span class="kpi-tag">Data Ops</span></div>
          <div class="kpi-value" style="color:var(--accent-birth);">${managerCount}</div>
          <div class="kpi-sub">จัดการตารางข้อมูล, รายงานนำเข้าเอง, CSV, ซิงค์ OpenData และเปลี่ยนรหัสผ่านตนเอง</div>
        </article>
      </div>

      ${
        !live
          ? `<div class="notice-bar warn" style="margin-bottom:1rem;">
              <div class="notice-content">
                <strong>กำลังทำงานในโหมดสาธิต (Local Preview)</strong>
                <span>บัญชีผู้ใช้ที่เพิ่มตอนนี้จะบันทึกเฉพาะในเบราว์เซอร์นี้ หากต้องการให้เจ้าหน้าที่ท่านอื่นล็อกอินจากเครื่องอื่นได้ กรุณาเชื่อมต่อ Google Apps Script URL ในแท็บ "ตั้งค่า Apps Script"</span>
              </div>
            </div>`
          : ''
      }

      <div class="panel">
        <div class="panel-head">
          <div>
            <h3 class="panel-title">จัดการผู้ใช้งานและกำหนดสิทธิ์ (Users & Roles)</h3>
            <p class="panel-desc">มอบสิทธิ์ให้บุคลากรใน สสจ./สสอ./รพ. เป็น <strong>ผู้ดูแลระบบ (Admin)</strong> หรือ <strong>ผู้จัดการข้อมูล (Data Manager)</strong></p>
          </div>
          <div class="toolbar-actions">
            <button type="button" id="btn-refresh-users" class="btn btn-sm">รีเฟรชรายชื่อ</button>
            <button type="button" id="btn-add-user" class="btn btn-primary">+ เพิ่มผู้ใช้งานใหม่</button>
          </div>
        </div>
        <div tabindex="0" role="region" aria-label="ตารางรายชื่อผู้ใช้งานและสิทธิ์" class="table-wrapper">
          <table class="stats-table">
            <thead>
              <tr>
                <th>ชื่อผู้ใช้ (Username)</th>
                <th>ชื่อ-นามสกุล / ชื่อที่แสดง</th>
                <th>สิทธิ์ผู้ใช้งาน</th>
                <th>กลุ่มงาน / หน่วยงาน</th>
                <th>สถานะ</th>
                <th>อัปเดตล่าสุด</th>
                <th style="width:240px;">จัดการ</th>
              </tr>
            </thead>
            <tbody>
              ${users
                .map((u) => {
                  const isSelf = String(u.username).toLowerCase() === String(session.user?.username || '').toLowerCase();
                  const uIsAdmin = isAdminRole(u.role);
                  return `
                    <tr>
                      <th scope="row" style="font-family:var(--font-mono);">${esc(u.username)} ${isSelf ? '<span class="pill-status info" style="margin-left:0.25rem;">คุณ</span>' : ''}</th>
                      <td><strong>${esc(u.display_name)}</strong></td>
                      <td><span class="pill-status ${uIsAdmin ? 'ok' : 'info'}">${esc(getRoleLabel(u.role))}</span></td>
                      <td>${esc(u.department || '—')}</td>
                      <td style="text-align:center;"><span class="pill-status ${u.active ? 'ok' : 'danger'}">${u.active ? 'เปิดใช้งาน' : 'ระงับสิทธิ์'}</span></td>
                      <td style="font-family:var(--font-mono);font-size:0.8rem;">${esc(formatThaiDateTime(u.updated_at || u.created_at))}</td>
                      <td style="text-align:center;white-space:nowrap;">
                        <button type="button" class="btn btn-sm" data-edit-user="${esc(u.username)}">แก้ไขสิทธิ์</button>
                        <button type="button" class="btn btn-sm" data-reset-pw="${esc(u.username)}">รีเซ็ตรหัส</button>
                        ${isSelf ? '' : `<button type="button" class="btn btn-sm btn-danger" data-del-user="${esc(u.username)}">ลบ</button>`}
                      </td>
                    </tr>
                  `;
                })
                .join('')}
            </tbody>
          </table>
        </div>
      </div>
    `;

    target.querySelector('#btn-refresh-users').addEventListener('click', () => renderUsersView(target, session));
    target.querySelector('#btn-add-user').addEventListener('click', () => openUserModal(null, target, session));

    target.querySelectorAll('[data-edit-user]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const u = users.find((x) => x.username === btn.dataset.editUser);
        if (u) openUserModal(u, target, session);
      });
    });

    target.querySelectorAll('[data-reset-pw]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const u = users.find((x) => x.username === btn.dataset.resetPw);
        if (u) openResetPasswordModal(u, target, session);
      });
    });

    target.querySelectorAll('[data-del-user]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const uname = btn.dataset.delUser;
        if (!window.confirm(`ยืนยันการลบบัญชีผู้ใช้ "${uname}" ออกจากระบบถาวร?`)) return;
        try {
          await deleteAdminUser(uname);
          showToast(`ลบบัญชีผู้ใช้ ${uname} เรียบร้อยแล้ว`);
          await reloadData();
          renderUsersView(target, session);
        } catch (err) {
          handleAuthError(err);
        }
      });
    });
  }

  function openUserModal(existing, target, session) {
    const isEdit = Boolean(existing);
    const currentRole = existing?.role || 'data_manager';

    dialog.innerHTML = `
      <div class="dialog-head">
        <h1 id="modal-title">${isEdit ? `แก้ไขสิทธิ์ผู้ใช้งาน: ${esc(existing.username)}` : 'เพิ่มผู้ใช้งานใหม่ (Admin / Data Manager)'}</h1>
        <button type="button" class="btn btn-sm" id="modal-close-x" aria-label="ปิดหน้าต่าง">✕</button>
      </div>
      <form id="user-modal-form" class="dialog-body">
        <div class="form-grid">
          <div class="field">
            <label for="u-username">ชื่อผู้ใช้ (Username · ภาษาอังกฤษ/ตัวเลข)</label>
            <input id="u-username" name="username" class="field-input" value="${esc(existing?.username || '')}" ${isEdit ? 'readonly style="opacity:0.75;"' : ''} placeholder="เช่น somchai.pbn" pattern="[A-Za-z0-9._\\-]{3,32}" required>
          </div>
          <div class="field">
            <label for="u-role">ระดับสิทธิ์ผู้ใช้งาน (Role)</label>
            <select id="u-role" name="role" class="field-select" required>
              <option value="data_manager" ${currentRole === 'data_manager' ? 'selected' : ''}>ผู้จัดการข้อมูล (Data Manager) — จัดการข้อมูล/รายงาน/CSV</option>
              <option value="admin" ${currentRole === 'admin' ? 'selected' : ''}>ผู้ดูแลระบบ (Admin) — สิทธิ์เต็ม + จัดการผู้ใช้งาน</option>
              ${currentRole === 'superadmin' ? '<option value="superadmin" selected>ผู้ดูแลระบบหลัก (Super Admin)</option>' : ''}
            </select>
          </div>
          <div class="field full">
            <label for="u-display-name">ชื่อ-นามสกุล หรือตำแหน่ง</label>
            <input id="u-display-name" name="display_name" class="field-input" value="${esc(existing?.display_name || '')}" placeholder="เช่น นายสมชาย ใจดี (นักวิชาการสาธารณสุข)" required>
          </div>
          <div class="field full">
            <label for="u-department">กลุ่มงาน / หน่วยงาน</label>
            <input id="u-department" name="department" class="field-input" value="${esc(existing?.department || '')}" placeholder="เช่น กลุ่มงานพัฒนายุทธศาสตร์สาธารณสุข / สสอ.หล่มสัก">
          </div>
          ${
            !isEdit
              ? `
                <div class="field">
                  <label for="u-password">รหัสผ่านเริ่มต้น (อย่างน้อย 6 ตัวอักษร)</label>
                  <input id="u-password" name="password" type="password" class="field-input" minlength="6" required>
                </div>
                <div class="field">
                  <label for="u-password-confirm">ยืนยันรหัสผ่านเริ่มต้น</label>
                  <input id="u-password-confirm" name="confirmPassword" type="password" class="field-input" minlength="6" required>
                </div>
              `
              : ''
          }
          <div class="field full">
            <label style="display:flex;align-items:center;gap:0.5rem;cursor:pointer;">
              <input type="checkbox" name="active" ${existing ? (existing.active ? 'checked' : '') : 'checked'}>
              เปิดใช้งานบัญชีนี้ (หากนำออก บัญชีจะไม่สามารถเข้าสู่ระบบได้)
            </label>
          </div>
          <div class="calc-preview-box full">
            <strong>สรุปขอบเขตสิทธิ์:</strong><br>
            • <strong>ผู้จัดการข้อมูล (Data Manager):</strong> เพิ่ม/แก้ไข/ลบข้อมูลสถิติทุกตาราง, สร้างรายงานนำเข้าเอง (#5), นำเข้า CSV, สั่งซิงค์ MoPH Open Data และเปลี่ยนรหัสผ่านตนเองได้<br>
            • <strong>ผู้ดูแลระบบ (Admin):</strong> ทำได้ทุกอย่างของผู้จัดการข้อมูล + เพิ่ม/แก้ไข/ลบบัญชีผู้ใช้ + รีเซ็ตรหัสผ่าน + ตั้งค่า Apps Script URL
          </div>
        </div>
      </form>
      <div class="dialog-foot">
        <button type="button" class="btn" id="modal-cancel-btn">ยกเลิก</button>
        <button type="submit" form="user-modal-form" class="btn btn-primary" id="modal-save-btn">${isEdit ? 'บันทึกการแก้ไขสิทธิ์' : 'สร้างบัญชีผู้ใช้งาน'}</button>
      </div>
    `;

    const form = dialog.querySelector('#user-modal-form');
    dialog.querySelector('#modal-close-x').addEventListener('click', () => dialog.close('cancel'));
    dialog.querySelector('#modal-cancel-btn').addEventListener('click', () => dialog.close('cancel'));

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const saveBtn = dialog.querySelector('#modal-save-btn');
      const fd = new FormData(form);
      const pw = String(fd.get('password') || '');
      const confirmPw = String(fd.get('confirmPassword') || '');
      if (!isEdit && pw !== confirmPw) {
        showToast('รหัสผ่านเริ่มต้นและยืนยันรหัสผ่านไม่ตรงกัน', true);
        return;
      }

      saveBtn.disabled = true;
      saveBtn.textContent = 'กำลังบันทึก...';
      try {
        await upsertAdminUser({
          username: String(fd.get('username') || '').trim().toLowerCase(),
          display_name: String(fd.get('display_name') || '').trim(),
          role: String(fd.get('role') || 'data_manager'),
          department: String(fd.get('department') || '').trim(),
          active: form.querySelector('[name="active"]').checked,
          password: isEdit ? '' : pw,
        });
        dialog.close('saved');
        showToast(isEdit ? 'บันทึกการแก้ไขสิทธิ์ผู้ใช้งานเรียบร้อยแล้ว' : 'เพิ่มบัญชีผู้ใช้งานใหม่เรียบร้อยแล้ว');
        await reloadData();
        renderUsersView(target, session);
      } catch (err) {
        handleAuthError(err);
        saveBtn.disabled = false;
        saveBtn.textContent = isEdit ? 'บันทึกการแก้ไขสิทธิ์' : 'สร้างบัญชีผู้ใช้งาน';
      }
    });

    dialog.showModal();
  }

  function openResetPasswordModal(userObj, target, session) {
    dialog.innerHTML = `
      <div class="dialog-head">
        <h1 id="modal-title">รีเซ็ตรหัสผ่าน: ${esc(userObj.username)}</h1>
        <button type="button" class="btn btn-sm" id="modal-close-x" aria-label="ปิดหน้าต่าง">✕</button>
      </div>
      <form id="reset-pw-form" class="dialog-body">
        <div class="form-grid">
          <div class="field full">
            <p class="panel-desc">กำลังตั้งรหัสผ่านใหม่ให้บัญชี <strong>${esc(userObj.display_name)}</strong> (<code>${esc(userObj.username)}</code>)</p>
          </div>
          <div class="field full">
            <label for="rp-new">รหัสผ่านใหม่ (อย่างน้อย 6 ตัวอักษร)</label>
            <input id="rp-new" name="newPassword" type="password" class="field-input" minlength="6" required>
          </div>
          <div class="field full">
            <label for="rp-confirm">ยืนยันรหัสผ่านใหม่</label>
            <input id="rp-confirm" name="confirmPassword" type="password" class="field-input" minlength="6" required>
          </div>
        </div>
      </form>
      <div class="dialog-foot">
        <button type="button" class="btn" id="modal-cancel-btn">ยกเลิก</button>
        <button type="submit" form="reset-pw-form" class="btn btn-primary" id="modal-save-btn">บันทึกรหัสผ่านใหม่</button>
      </div>
    `;

    const form = dialog.querySelector('#reset-pw-form');
    dialog.querySelector('#modal-close-x').addEventListener('click', () => dialog.close('cancel'));
    dialog.querySelector('#modal-cancel-btn').addEventListener('click', () => dialog.close('cancel'));

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(form);
      const np = String(fd.get('newPassword') || '');
      const cp = String(fd.get('confirmPassword') || '');
      if (np !== cp) {
        showToast('รหัสผ่านใหม่และยืนยันรหัสผ่านไม่ตรงกัน', true);
        return;
      }
      const saveBtn = dialog.querySelector('#modal-save-btn');
      saveBtn.disabled = true;
      saveBtn.textContent = 'กำลังบันทึก...';
      try {
        const res = await resetAdminUserPassword(userObj.username, np);
        dialog.close('saved');
        showToast(
          res.savedTo === 'google_sheets'
            ? `รีเซ็ตรหัสผ่านให้ ${userObj.username} ลง Google Sheets เรียบร้อยแล้ว`
            : `รีเซ็ตรหัสผ่านให้ ${userObj.username} เรียบร้อยแล้ว (โหมด Local)`
        );
        renderUsersView(target, session);
      } catch (err) {
        handleAuthError(err);
        saveBtn.disabled = false;
        saveBtn.textContent = 'บันทึกรหัสผ่านใหม่';
      }
    });

    dialog.showModal();
  }

  /* ==================== SUBVIEW 5: AUDIT LOG ==================== */
  function renderAuditLog(target) {
    const { db } = getState();
    const logs = db.auditLog || [];
    target.innerHTML = `
      <div class="panel">
        <div class="panel-head">
          <div>
            <h3 class="panel-title">ประวัติการแก้ไขข้อมูล (Audit Log)</h3>
            <p class="panel-desc">บันทึกทุกการเพิ่ม แก้ไข ลบ จัดการผู้ใช้งาน ซิงค์ API และนำเข้า CSV (${logs.length} รายการล่าสุด)</p>
          </div>
        </div>
        <div tabindex="0" role="region" aria-label="ประวัติการแก้ไขข้อมูล" class="table-wrapper">
          <table class="stats-table">
            <thead>
              <tr>
                <th>วัน-เวลา</th>
                <th>ผู้ใช้งาน</th>
                <th>การกระทำ</th>
                <th>ตาราง</th>
                <th>รหัสข้อมูล</th>
                <th>รายละเอียด</th>
              </tr>
            </thead>
            <tbody>
              ${
                logs.length === 0
                  ? '<tr><td colspan="6" style="text-align:center;padding:2rem;">ยังไม่มีประวัติการแก้ไข</td></tr>'
                  : logs
                      .map(
                        (l) => `
                          <tr>
                            <th scope="row" style="font-family:var(--font-mono);font-size:0.8rem;">${esc(formatThaiDateTime(l.timestamp))}</th>
                            <td>${esc(l.username)}</td>
                            <td><strong>${esc(l.action)}</strong></td>
                            <td style="font-family:var(--font-mono);font-size:0.82rem;">${esc(l.table_name)}</td>
                            <td style="font-family:var(--font-mono);font-size:0.82rem;">${esc(l.record_id)}</td>
                            <td>${esc(l.summary)}</td>
                          </tr>
                        `
                      )
                      .join('')
              }
            </tbody>
          </table>
        </div>
      </div>
    `;
  }

  /* ==================== SUBVIEW 6: APPS SCRIPT SETUP & CHANGE PASSWORD ==================== */
  function renderSetupView(target, session) {
    const customUrl = getCustomApiUrl();
    const hasBuiltin = hasBuiltinApiEndpoint();
    const live = isLiveMode();
    const isAdmin = isAdminRole(session.user?.role);

    const appsScriptPanelHtml = isAdmin
      ? `
        <div class="panel col-7">
          <div class="panel-head">
            <div>
              <h3 class="panel-title">เชื่อมต่อ Google Sheets (17 แท็บ) & MoPH Open Data ผ่าน Apps Script</h3>
              <p class="panel-desc">ผูกหน้าเว็บ GitHub Pages ให้ซิงค์ฐานข้อมูล Google Sheets, บันทึกรหัสผ่าน/สิทธิ์ผู้ใช้งาน และดึง API แบบเรียลไทม์</p>
            </div>
          </div>
          <div class="panel-body" style="display:flex;flex-direction:column;gap:1rem;">
            ${
              hasBuiltin && !customUrl
                ? `<div class="notice-bar ok" style="margin-bottom:0;">
                    <div class="notice-content">
                      <strong>เชื่อมต่อผ่านปลายทางส่วนกลาง (เข้ารหัสแล้ว · อัตโนมัติทุกอุปกรณ์)</strong>
                      <span>ทุกเครื่องและทุกเบราว์เซอร์เชื่อมต่อกับฐานข้อมูล Google Sheets โดยอัตโนมัติโดยไม่เปิดเผย URL ดิบในหน้าเว็บและไฟล์ GitHub</span>
                    </div>
                  </div>`
                : ''
            }
            <div class="field">
              <label for="gas-url-input">${hasBuiltin ? 'กำหนด Apps Script URL เฉพาะเครื่องนี้ (เว้นว่างไว้เพื่อใช้ปลายทางส่วนกลางที่เข้ารหัส)' : 'Google Apps Script Web App URL'}</label>
              <input id="gas-url-input" type="url" class="field-input" value="${esc(customUrl)}" placeholder="${hasBuiltin ? 'ใช้ปลายทางส่วนกลางที่เข้ารหัสไว้แล้ว (กรอกเฉพาะกรณีต้องการเปลี่ยนชั่วคราว)' : 'https://script.google.com/macros/s/AKfycb.../exec'}">
              <small>เมื่อเปลี่ยนปลายทาง ระบบจะให้เข้าสู่ระบบใหม่เพื่อรับเซสชันที่ตรงกับ Google Sheets</small>
            </div>
            <div class="toolbar-actions">
              <button type="button" id="btn-test-gas" class="btn">ทดสอบการเชื่อมต่อ (Ping)</button>
              <button type="button" id="btn-save-gas" class="btn btn-primary">บันทึกและซิงค์ข้อมูล</button>
              ${customUrl ? `<button type="button" id="btn-clear-gas" class="btn btn-danger">${hasBuiltin ? 'กลับไปใช้ปลายทางส่วนกลาง (เข้ารหัส)' : 'กลับสู่โหมดสาธิต (Local)'}</button>` : ''}
            </div>
            <div id="gas-test-result" style="font-size:0.85rem;"></div>

            <hr style="border:0;border-top:1px solid var(--border-hairline);margin:0.25rem 0;">

            <div>
              <h4 style="font-size:0.95rem;margin-bottom:0.4rem;">ขั้นตอนเปิดใช้งาน / อัปเดต API ใน Google Sheets (~1 นาที)</h4>
              <ol class="steps-list">
                <li>เปิดฐานข้อมูล <a href="${DEFAULT_CONFIG.SPREADSHEET_URL}" target="_blank" rel="noopener noreferrer">ฐานข้อมูลศูนย์ข้อมูลสถิติสาธารณสุข จ.เพชรบูรณ์ ↗</a></li>
                <li>เลือกเมนู <strong>ส่วนขยาย (Extensions) → Apps Script</strong></li>
                <li>กดปุ่ม "คัดลอกโค้ด Code.gs" ด้านล่าง แล้ววางทับโค้ดเดิมทั้งหมดใน <code>Code.gs</code> แล้วกดบันทึก</li>
                <li>หาก Deploy ครั้งแรก: กด <strong>Deploy → New deployment → Web app</strong> (Execute as: <strong>Me</strong>, Who has access: <strong>Anyone</strong>) · หากอัปเดตโค้ดเดิม: กด <strong>Deploy → Manage deployments → แก้ไข (ไอคอนดินสอ) → Version: New version → Deploy</strong></li>
                <li>คัดลอก Web App URL มาวางด้านบนแล้วกดบันทึก</li>
              </ol>
              <div style="margin-top:0.85rem;display:flex;gap:0.5rem;flex-wrap:wrap;">
                <button type="button" id="btn-copy-gas-code" class="btn btn-primary btn-sm">คัดลอกโค้ด Code.gs (เวอร์ชัน RBAC + ยุทธศาสตร์)</button>
                <a href="./apps-script/Code.gs" target="_blank" class="btn btn-sm">เปิดดูไฟล์ Code.gs</a>
              </div>
            </div>
          </div>
        </div>
      `
      : '';

    const passwordColClass = isAdmin ? 'col-5' : 'col-12';

    target.innerHTML = `
      <div class="charts-grid">
        ${appsScriptPanelHtml}

        <div class="panel ${passwordColClass}">
          <div class="panel-head">
            <div>
              <h3 class="panel-title">เปลี่ยนรหัสผ่านบัญชี: ${esc(session.user?.username)}</h3>
              <p class="panel-desc">สิทธิ์ปัจจุบัน: ${esc(getRoleLabel(session.user?.role))}</p>
            </div>
          </div>
          <div class="panel-body" style="display:flex;flex-direction:column;gap:1.1rem;">
            <div class="notice-bar ${live ? 'ok' : 'warn'}" style="margin-bottom:0;">
              <div class="notice-content">
                <strong>${live ? 'บันทึกตรงลงฐานข้อมูล Google Sheets (แท็บ AdminUsers)' : 'กำลังอยู่ในโหมดสาธิตในเบราว์เซอร์ (Local Preview)'}</strong>
                <span>${
                  live
                    ? 'เมื่อเปลี่ยนรหัสผ่านสำเร็จ รหัสผ่านใหม่จะมีผลทันทีบนทุกอุปกรณ์และบันทึกประวัติไว้ใน AuditLog'
                    : 'การเปลี่ยนรหัสผ่านในโหมดสาธิตจะบันทึกเฉพาะในเบราว์เซอร์นี้เท่านั้น — หากต้องการบันทึกลง Google Sheets จริง กรุณาเชื่อมต่อ Apps Script URL แล้วเข้าสู่ระบบใหม่ก่อน'
                }</span>
              </div>
            </div>

            <form id="change-pw-form" class="form-grid">
              <div class="field full">
                <label for="cur-pw">รหัสผ่านเดิม</label>
                <input id="cur-pw" name="currentPassword" type="password" autocomplete="current-password" class="field-input" required>
              </div>
              <div class="field full">
                <label for="new-pw">รหัสผ่านใหม่ (อย่างน้อย 6 ตัวอักษร)</label>
                <input id="new-pw" name="newPassword" type="password" autocomplete="new-password" class="field-input" minlength="6" required>
              </div>
              <div class="field full">
                <label for="confirm-new-pw">ยืนยันรหัสผ่านใหม่</label>
                <input id="confirm-new-pw" name="confirmNewPassword" type="password" autocomplete="new-password" class="field-input" minlength="6" required>
              </div>
              <div class="full">
                <button type="submit" id="btn-submit-change-pw" class="btn btn-primary btn-sm">บันทึกรหัสผ่านใหม่</button>
              </div>
            </form>
            <div id="change-pw-status" style="font-size:0.85rem;"></div>

            ${
              isAdmin
                ? `
                  <hr style="border:0;border-top:1px solid var(--border-hairline);margin:0;">
                  <div>
                    <p style="font-size:0.82rem;color:var(--ink-secondary);margin-bottom:0.75rem;">
                      Spreadsheet ID: <code>${DEFAULT_CONFIG.SPREADSHEET_ID}</code><br>
                      รหัสจังหวัด: <code>67</code> (เขตสุขภาพที่ 2)<br>
                      โฟลเดอร์ Drive: <a href="${DEFAULT_CONFIG.DRIVE_FOLDER_URL}" target="_blank" rel="noopener noreferrer">service core ↗</a>
                    </p>
                    <button type="button" id="btn-reset-local" class="btn btn-sm">รีเซ็ตข้อมูลโหมดสาธิตกลับเป็นค่าตั้งต้น</button>
                  </div>
                `
                : ''
            }
          </div>
        </div>
      </div>
    `;

    if (isAdmin) {
      const urlInput = target.querySelector('#gas-url-input');
      const resultBox = target.querySelector('#gas-test-result');

      target.querySelector('#btn-test-gas').addEventListener('click', async () => {
        resultBox.textContent = 'กำลังทดสอบเชื่อมต่อ...';
        try {
          const res = await testAppsScriptConnection(urlInput.value);
          resultBox.innerHTML = `<span style="color:var(--accent-ok);font-weight:600;">✓ เชื่อมต่อสำเร็จ: ${esc(res.spreadsheetName)}</span>`;
        } catch (err) {
          resultBox.innerHTML = `<span style="color:var(--accent-danger);font-weight:600;">✕ ${esc(err.message)}</span>`;
        }
      });

      target.querySelector('#btn-save-gas').addEventListener('click', async () => {
        const val = urlInput.value.trim();
        const { changed } = setApiUrl(val);
        showToast(
          val
            ? changed
              ? 'บันทึก Apps Script URL แล้ว กรุณาเข้าสู่ระบบใหม่อีกครั้งเพื่อรับสิทธิ์จาก Google Sheets'
              : 'บันทึก URL แล้ว กำลังดึงข้อมูลจาก Google Sheets...'
            : 'ล้าง URL แล้ว กลับสู่โหมดสาธิตในเบราว์เซอร์'
        );
        await reloadData();
        render();
      });

      target.querySelector('#btn-clear-gas')?.addEventListener('click', async () => {
        setApiUrl('');
        showToast('เปลี่ยนเป็นโหมดสาธิตในเบราว์เซอร์แล้ว กรุณาเข้าสู่ระบบใหม่');
        await reloadData();
        render();
      });

      target.querySelector('#btn-copy-gas-code').addEventListener('click', async () => {
        try {
          if (!cachedGasCode) {
            const res = await fetch('./apps-script/Code.gs', { cache: 'no-store' });
            cachedGasCode = await res.text();
          }
          await navigator.clipboard.writeText(cachedGasCode);
          showToast('คัดลอกโค้ด Code.gs ลงคลิปบอร์ดแล้ว');
        } catch {
          showToast('ไม่สามารถคัดลอกอัตโนมัติได้ กรุณากดเปิดดูไฟล์ Code.gs', true);
        }
      });

      target.querySelector('#btn-reset-local').addEventListener('click', async () => {
        if (!window.confirm('ยืนยันรีเซ็ตข้อมูลในโหมดสาธิตกลับเป็นค่าตั้งต้น?')) return;
        await resetLocalDb();
        await reloadData();
        showToast('รีเซ็ตข้อมูลโหมดสาธิตเรียบร้อยแล้ว');
        render();
      });
    }

    const pwStatus = target.querySelector('#change-pw-status');
    target.querySelector('#change-pw-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const curPw = String(fd.get('currentPassword') || '');
      const newPw = String(fd.get('newPassword') || '');
      const confirmPw = String(fd.get('confirmNewPassword') || '');

      if (newPw !== confirmPw) {
        pwStatus.innerHTML = '<span style="color:var(--accent-danger);font-weight:600;">✕ รหัสผ่านใหม่และยืนยันรหัสผ่านไม่ตรงกัน</span>';
        showToast('รหัสผ่านใหม่และยืนยันรหัสผ่านไม่ตรงกัน', true);
        return;
      }

      const btn = target.querySelector('#btn-submit-change-pw');
      btn.disabled = true;
      btn.textContent = 'กำลังบันทึกรหัสผ่านใหม่...';
      pwStatus.textContent = '';

      try {
        const res = await changeAdminPassword(curPw, newPw);
        e.target.reset();
        const msg =
          res.savedTo === 'google_sheets'
            ? `บันทึกรหัสผ่านใหม่ของ ${res.username} ลง Google Sheets (AdminUsers) เรียบร้อยแล้ว`
            : `บันทึกรหัสผ่านใหม่ของ ${res.username} ในเบราว์เซอร์นี้เรียบร้อยแล้ว (โหมด Local)`;
        pwStatus.innerHTML = `<span style="color:var(--accent-ok);font-weight:600;">✓ ${esc(msg)}</span>`;
        showToast(msg);
      } catch (err) {
        pwStatus.innerHTML = `<span style="color:var(--accent-danger);font-weight:600;">✕ ${esc(err.message)}</span>`;
        handleAuthError(err);
      } finally {
        btn.disabled = false;
        btn.textContent = 'บันทึกรหัสผ่านใหม่';
      }
    });
  }

  return { render, setSubView };
}
