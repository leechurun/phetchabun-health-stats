/**
 * IHPP / BOD Thailand Regional Weight Engine & กยผ. สป.สธ. Disease-Group Parser
 * - Parses official กยผ. สป.สธ. report-disease-group-XXXX.xlsx (103 ICD-10 groups + 901 COVID-19)
 *   natively in the browser (zero external CDN dependencies) as well as CSV / TSV paste
 * - Applies IHPP / BOD Thailand regional completeness weights & R00-R99 (094) redistribution
 * - Computes provincial mortality benchmarks & read-only Life Expectancy (e0, e60) for Health Region 2
 */

export const HEALTH_REGION_2_PROVINCES = [
  { code: '67', th: 'เพชรบูรณ์', bodRegion: 'north' },
  { code: '65', th: 'พิษณุโลก', bodRegion: 'north' },
  { code: '63', th: 'ตาก', bodRegion: 'north' },
  { code: '64', th: 'สุโขทัย', bodRegion: 'north' },
  { code: '53', th: 'อุตรดิตถ์', bodRegion: 'north' },
];

export const ICD10_CHAPTER_META = {
  '001': { chapter: 'I', icd10: 'A00-B99', short: 'โรคติดเชื้อและปรสิต' },
  '026': { chapter: 'II', icd10: 'C00-D48', short: 'เนื้องอกและมะเร็ง' },
  '048': { chapter: 'III', icd10: 'D50-D89', short: 'โรคเลือดและภูมิคุ้มกัน' },
  '051': { chapter: 'IV', icd10: 'E00-E90', short: 'ต่อมไร้ท่อและเมตาบอลิซึม' },
  '055': { chapter: 'V', icd10: 'F00-F99', short: 'จิตเวชและพฤติกรรม' },
  '058': { chapter: 'VI', icd10: 'G00-G99', short: 'โรคระบบประสาท' },
  '062': { chapter: 'VII', icd10: 'H00-H59', short: 'โรคของตา' },
  '063': { chapter: 'VIII', icd10: 'H60-H95', short: 'โรคของหู' },
  '064': { chapter: 'IX', icd10: 'I00-I99', short: 'โรคระบบไหลเวียนโลหิต' },
  '072': { chapter: 'X', icd10: 'J00-J99', short: 'โรคระบบทางเดินหายใจ' },
  '078': { chapter: 'XI', icd10: 'K00-K93', short: 'โรคระบบย่อยอาหาร' },
  '082': { chapter: 'XII', icd10: 'L00-L99', short: 'โรคผิวหนัง' },
  '083': { chapter: 'XIII', icd10: 'M00-M99', short: 'โรคกล้ามเนื้อและกระดูก' },
  '084': { chapter: 'XIV', icd10: 'N00-N99', short: 'โรคระบบสืบพันธุ์และทางเดินปัสสาวะ' },
  '087': { chapter: 'XV', icd10: 'O00-O99', short: 'การตั้งครรภ์และคลอด' },
  '092': { chapter: 'XVI', icd10: 'P00-P96', short: 'ภาวะระยะปริกำเนิด' },
  '093': { chapter: 'XVII', icd10: 'Q00-Q99', short: 'ความพิการแต่กำเนิด' },
  '094': { chapter: 'XVIII', icd10: 'R00-R99', short: 'อาการไม่ระบุสาเหตุ (Ill-defined)' },
  '095': { chapter: 'XX', icd10: 'V01-Y98', short: 'สาเหตุภายนอก (อุบัติเหตุ/บาดเจ็บ)' },
  '901': { chapter: 'XXII', icd10: 'U07.1-U07.2', short: 'โควิด-19 (COVID-19)' },
};

export const DEFAULT_BOD_WEIGHT_NORTH = {
  id: 'bod-w-north',
  region_code: 'north',
  region_name_th: 'ภาคเหนือ (เขตสุขภาพที่ 1, 2, 3)',
  health_regions: '1,2,3',
  completeness_male: 0.952,
  completeness_female: 0.948,
  completeness_infant: 0.880,
  ill_defined_redistribution: 'proportional_natural',
  exclude_external_from_redist: 'TRUE',
  chapter_weights_json: '{}',
  formula_note: 'D_adj = (D_raw + D_redist(R00-R99)) / Completeness_region × W_chapter (IHPP/BOD Thailand Standard)',
  source: 'IHPP / BOD Thailand',
};

function toNum(v, fallback = 0) {
  const n = Number(String(v ?? '').replace(/,/g, '').trim());
  return Number.isFinite(n) ? n : fallback;
}

function toBool(v, fallback = true) {
  if (typeof v === 'boolean') return v;
  const s = String(v ?? '').trim().toUpperCase();
  if (s === 'TRUE' || s === '1' || s === 'YES') return true;
  if (s === 'FALSE' || s === '0' || s === 'NO') return false;
  return fallback;
}

export function getRegionWeightProfile(bodWeights = [], regionCode = 'north') {
  const found = (bodWeights || []).find(
    (w) => String(w.region_code || '').trim().toLowerCase() === String(regionCode || 'north').trim().toLowerCase()
  );
  const src = found || DEFAULT_BOD_WEIGHT_NORTH;
  let chapterWeights = {};
  try {
    chapterWeights = typeof src.chapter_weights_json === 'string'
      ? JSON.parse(src.chapter_weights_json || '{}')
      : (src.chapter_weights_json || {});
  } catch {
    chapterWeights = {};
  }
  const compM = Math.min(1, Math.max(0.5, toNum(src.completeness_male, 0.952)));
  const compF = Math.min(1, Math.max(0.5, toNum(src.completeness_female, 0.948)));
  const compInfant = Math.min(1, Math.max(0.4, toNum(src.completeness_infant, 0.88)));
  return {
    ...src,
    completeness_male: compM,
    completeness_female: compF,
    completeness_infant: compInfant,
    exclude_external: toBool(src.exclude_external_from_redist, true),
    redistribution_mode: String(src.ill_defined_redistribution || 'proportional_natural'),
    chapterWeights,
  };
}

function parseAgeBands(row) {
  try {
    const obj = typeof row.age_bands_json === 'string' ? JSON.parse(row.age_bands_json || '{}') : (row.age_bands_json || {});
    if (Array.isArray(obj.t) && obj.t.length >= 22) return obj;
  } catch {}
  return null;
}

/**
 * Map 23-column กยผ. age array (<1, 1, 2, 3, 4, 5-9..80-84, >85, unknown)
 * into 22 standard Chiang Life Table bands (<1, 01-04, 05-09..80-84, 85-89, 90-94, 95-99, 100+).
 * Splits >85 proportionally to pop22[18..21] so total deaths match exactly.
 */
export function mapKyp23ToStandard22(arr23, pop22 = null) {
  const out = Array(22).fill(0);
  if (!Array.isArray(arr23) || arr23.length < 22) return out;
  out[0] = toNum(arr23[0], 0); // <1
  out[1] = toNum(arr23[1], 0) + toNum(arr23[2], 0) + toNum(arr23[3], 0) + toNum(arr23[4], 0); // 1-4
  for (let i = 0; i < 16; i++) {
    out[2 + i] = toNum(arr23[5 + i], 0); // 5-9 (idx 2) .. 80-84 (idx 17)
  }
  const d85p = toNum(arr23[21], 0);
  const tailPop = Array.isArray(pop22) && pop22.length === 22
    ? [pop22[18], pop22[19], pop22[20], pop22[21]].map((v) => Math.max(0, toNum(v, 0)))
    : [55, 28, 12, 5];
  // Weight elderly mortality higher in older tail bands (typical hazard progression)
  const hazardMult = [1.0, 1.55, 2.25, 3.0];
  const w = tailPop.map((p, i) => p * hazardMult[i]);
  const wSum = w.reduce((a, b) => a + b, 0);
  if (wSum > 0) {
    for (let i = 0; i < 4; i++) out[18 + i] = (d85p * w[i]) / wSum;
  } else {
    out[18] = d85p;
  }
  return out;
}

/**
 * Chiang (1984) Abridged Life Table (22 standard age bands) for read-only provincial LE KPIs.
 */
export function computeLifeExpectancy22(pop22, deaths22) {
  const widths = [1, 4, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 0];
  const naxArr = [0.1, 1.5, 2.5, 2.5, 2.5, 2.5, 2.5, 2.5, 2.5, 2.5, 2.5, 2.5, 2.5, 2.5, 2.5, 2.5, 2.5, 2.5, 2.5, 2.5, 2.5, 0];
  const rows = [];
  let lx = 100000;
  let totalPop = 0;
  let totalDeaths = 0;

  for (let i = 0; i < 22; i++) {
    const pop = Math.max(0, toNum(pop22[i], 0));
    const deaths = Math.max(0, toNum(deaths22[i], 0));
    totalPop += pop;
    totalDeaths += deaths;
    const isLast = i === 21;
    const n = widths[i];
    const ax = naxArr[i];
    const nMx = pop > 0 ? deaths / pop : (isLast ? 0.35 : 0);
    let nqx;
    if (isLast) {
      nqx = 1;
    } else if (nMx <= 0) {
      nqx = 0;
    } else {
      nqx = Math.min(1, (n * nMx) / (1 + (n - ax) * nMx));
    }
    const ndx = lx * nqx;
    const lxNext = Math.max(0, lx - ndx);
    const nLx = isLast
      ? (nMx > 0 ? lx / Math.max(nMx, 0.25) : lx * 2.5)
      : (n * lxNext + ax * ndx);
    rows.push({ idx: i, pop, deaths, nMx, nqx, lx, ndx, nLx, Tx: 0, ex: 0 });
    lx = lxNext;
  }

  let cumTx = 0;
  for (let i = rows.length - 1; i >= 0; i--) {
    cumTx += rows[i].nLx;
    rows[i].Tx = cumTx;
    rows[i].ex = rows[i].lx > 0 ? cumTx / rows[i].lx : 0;
  }

  return {
    e0: rows[0]?.ex || 0,
    e60: rows[13]?.ex || 0,
    totalPop,
    totalDeaths,
    crudeDeathRate: totalPop > 0 ? (totalDeaths * 1000) / totalPop : 0,
  };
}

/**
 * Core IHPP / BOD Thailand regional weighting & R00-R99 redistribution engine.
 */
export function computeBodAdjustedCauses(groups = [], midYearPop = 0, weightProfile = null, sex = 'total', pop22 = null) {
  const wp = weightProfile || getRegionWeightProfile([], 'north');
  const sexKey = sex === 'male' ? 'deaths_male' : sex === 'female' ? 'deaths_female' : 'deaths_total';
  const bandKey = sex === 'male' ? 'm' : sex === 'female' ? 'f' : 't';

  const normalized = (groups || []).map((g) => {
    const code = String(g.group_code || '').trim().padStart(3, '0');
    const isChapter = toBool(g.is_chapter, Boolean(ICD10_CHAPTER_META[code]));
    const raw = toNum(g[sexKey], 0);
    return {
      ...g,
      code,
      isChapter,
      parentCode: String(g.parent_code || (isChapter ? code : '')).trim().padStart(3, '0'),
      icd10: g.icd10_range || ICD10_CHAPTER_META[code]?.icd10 || '',
      shortName: ICD10_CHAPTER_META[code]?.short || g.group_name_th,
      rawDeaths: raw,
      rawMale: toNum(g.deaths_male, 0),
      rawFemale: toNum(g.deaths_female, 0),
      rawTotal: toNum(g.deaths_total, 0),
      bandsObj: parseAgeBands(g),
    };
  });

  const chapters = normalized.filter((g) => g.isChapter);
  const rawTotalDeaths = chapters.reduce((s, c) => s + c.rawDeaths, 0);
  const rawMaleAll = chapters.reduce((s, c) => s + c.rawMale, 0);
  const rawFemaleAll = chapters.reduce((s, c) => s + c.rawFemale, 0);

  // Effective completeness rate for chosen sex
  let compRate = wp.completeness_male;
  if (sex === 'female') {
    compRate = wp.completeness_female;
  } else if (sex === 'total') {
    const denom = rawMaleAll + rawFemaleAll;
    compRate = denom > 0
      ? (rawMaleAll * wp.completeness_male + rawFemaleAll * wp.completeness_female) / denom
      : (wp.completeness_male + wp.completeness_female) / 2;
  }
  const compMult = compRate > 0 ? 1 / compRate : 1;

  // Ill-defined (R00-R99, code 094) redistribution across eligible chapters
  const illChapter = chapters.find((c) => c.code === '094');
  const illDefinedDeaths = illChapter ? illChapter.rawDeaths : 0;
  const illDefinedPct = rawTotalDeaths > 0 ? (illDefinedDeaths * 100) / rawTotalDeaths : 0;

  const isEligibleForRedist = (code) => {
    if (code === '094') return false;
    if (wp.exclude_external && code === '095') return false;
    return true;
  };

  const eligibleChapters = chapters.filter((c) => isEligibleForRedist(c.code));
  const weightedEligibleSum = eligibleChapters.reduce((s, c) => {
    const cw = Math.max(0, toNum(wp.chapterWeights?.[c.code], 1));
    return s + c.rawDeaths * cw;
  }, 0);

  const chapterAdjMap = new Map();
  const chaptersResult = chapters.map((c) => {
    const cw = Math.max(0, toNum(wp.chapterWeights?.[c.code], 1));
    let redistAdded = 0;
    let afterRedist = c.rawDeaths;

    if (wp.redistribution_mode !== 'none' && illDefinedDeaths > 0) {
      if (c.code === '094') {
        redistAdded = -c.rawDeaths;
        afterRedist = 0;
      } else if (isEligibleForRedist(c.code) && weightedEligibleSum > 0) {
        redistAdded = (illDefinedDeaths * (c.rawDeaths * cw)) / weightedEligibleSum;
        afterRedist = c.rawDeaths + redistAdded;
      }
    }

    const adjDeaths = afterRedist * compMult;
    const rawRate100k = midYearPop > 0 ? (c.rawDeaths * 100000) / midYearPop : 0;
    const adjRate100k = midYearPop > 0 ? (adjDeaths * 100000) / midYearPop : 0;
    const redistRatio = c.rawDeaths > 0 ? afterRedist / c.rawDeaths : 1;

    const item = {
      ...c,
      chapterWeight: cw,
      redistAdded,
      afterRedist,
      adjDeaths,
      rawRate100k,
      adjRate100k,
      redistRatio,
    };
    chapterAdjMap.set(c.code, item);
    return item;
  });

  const adjTotalDeaths = chaptersResult.reduce((s, c) => s + c.adjDeaths, 0);
  chaptersResult.forEach((c) => {
    c.shareRawPct = rawTotalDeaths > 0 ? (c.rawDeaths * 100) / rawTotalDeaths : 0;
    c.shareAdjPct = adjTotalDeaths > 0 ? (c.adjDeaths * 100) / adjTotalDeaths : 0;
  });

  const allGroupsResult = normalized.map((g) => {
    if (g.isChapter) return chapterAdjMap.get(g.code);
    const parent = chapterAdjMap.get(g.parentCode);
    const ratio = parent ? parent.redistRatio : 1;
    const afterRedist = g.code === '094' ? 0 : g.rawDeaths * ratio;
    const adjDeaths = afterRedist * compMult;
    return {
      ...g,
      chapterWeight: parent?.chapterWeight ?? 1,
      redistAdded: afterRedist - g.rawDeaths,
      afterRedist,
      adjDeaths,
      rawRate100k: midYearPop > 0 ? (g.rawDeaths * 100000) / midYearPop : 0,
      adjRate100k: midYearPop > 0 ? (adjDeaths * 100000) / midYearPop : 0,
      shareRawPct: rawTotalDeaths > 0 ? (g.rawDeaths * 100) / rawTotalDeaths : 0,
      shareAdjPct: adjTotalDeaths > 0 ? (adjDeaths * 100) / adjTotalDeaths : 0,
    };
  });

  // Sum 23-column age bands across all 20 chapters for exact 22-band Life Expectancy calculation
  const sumBands23 = Array(23).fill(0);
  for (const c of chapters) {
    const arr = c.bandsObj?.[bandKey];
    if (Array.isArray(arr) && arr.length >= 22) {
      for (let k = 0; k < Math.min(23, arr.length); k++) {
        sumBands23[k] += toNum(arr[k], 0);
      }
    }
  }
  const deaths22Raw = mapKyp23ToStandard22(sumBands23, pop22);
  const infantMult = wp.completeness_infant > 0 ? 1 / wp.completeness_infant : compMult;
  const deaths22Adj = deaths22Raw.map((d, idx) => d * (idx === 0 ? infantMult : compMult));

  const leRaw = Array.isArray(pop22) && pop22.length === 22 ? computeLifeExpectancy22(pop22, deaths22Raw) : null;
  const leAdj = Array.isArray(pop22) && pop22.length === 22 ? computeLifeExpectancy22(pop22, deaths22Adj) : null;

  return {
    weightProfile: wp,
    summary: {
      midYearPop,
      rawDeaths: rawTotalDeaths,
      adjDeaths: adjTotalDeaths,
      crudeDeathRate: midYearPop > 0 ? (rawTotalDeaths * 1000) / midYearPop : 0,
      adjDeathRate: midYearPop > 0 ? (adjTotalDeaths * 1000) / midYearPop : 0,
      illDefinedDeaths,
      illDefinedPct,
      completenessUsed: compRate,
      completenessMultiplier: compMult,
      leRaw,
      leAdj,
    },
    chapters: chaptersResult,
    allGroups: allGroupsResult,
    deaths22Raw,
    deaths22Adj,
  };
}

/**
 * Build Health Region 2 provincial comparison (5 provinces) combining Region2_Benchmarks
 * with any imported CauseOfDeath_Groups for that year.
 */
export function buildRegion2Comparison(benchmarks = [], codGroups = [], bodWeights = [], yearBe = 2568, sex = 'total') {
  const yr = Number(yearBe);
  const wp = getRegionWeightProfile(bodWeights, 'north');
  const compRate = sex === 'male'
    ? wp.completeness_male
    : sex === 'female'
      ? wp.completeness_female
      : (wp.completeness_male + wp.completeness_female) / 2;
  const compMult = compRate > 0 ? 1 / compRate : 1;

  const rows = HEALTH_REGION_2_PROVINCES.map((p) => {
    const bm = (benchmarks || []).find((r) => String(r.province_code) === p.code && Number(r.year_be) === yr)
      || (benchmarks || []).find((r) => String(r.province_code) === p.code);

    const provCod = (codGroups || []).filter(
      (g) => String(g.province_code) === p.code && Number(g.year_be) === yr && toBool(g.is_chapter, Boolean(ICD10_CHAPTER_META[String(g.group_code).padStart(3, '0')]))
    );

    const popM = toNum(bm?.midyear_pop_male, 0);
    const popF = toNum(bm?.midyear_pop_female, 0);
    const popT = toNum(bm?.midyear_pop_total, popM + popF);
    const popActive = sex === 'male' ? popM : sex === 'female' ? popF : popT;

    let deathsRaw = null;
    let illDef = null;
    let topCauseTh = bm?.top_cause_th || '';
    let topCauseDeaths = bm?.top_cause_deaths !== '' && bm?.top_cause_deaths !== undefined ? toNum(bm.top_cause_deaths, 0) : null;

    if (provCod.length > 0) {
      const sexKey = sex === 'male' ? 'deaths_male' : sex === 'female' ? 'deaths_female' : 'deaths_total';
      deathsRaw = provCod.reduce((s, r) => s + toNum(r[sexKey], 0), 0);
      const r094 = provCod.find((r) => String(r.group_code).padStart(3, '0') === '094');
      illDef = r094 ? toNum(r094[sexKey], 0) : 0;
      const topDefined = provCod
        .filter((r) => String(r.group_code).padStart(3, '0') !== '094')
        .sort((a, b) => toNum(b[sexKey], 0) - toNum(a[sexKey], 0))[0];
      if (topDefined) {
        topCauseTh = ICD10_CHAPTER_META[String(topDefined.group_code).padStart(3, '0')]?.short || topDefined.group_name_th;
        topCauseDeaths = toNum(topDefined[sexKey], 0);
      }
    } else if (bm && bm.deaths_total !== '' && bm.deaths_total !== null && bm.deaths_total !== undefined) {
      const dKey = sex === 'male' ? 'deaths_male' : sex === 'female' ? 'deaths_female' : 'deaths_total';
      const val = toNum(bm[dKey], NaN);
      if (Number.isFinite(val) && val > 0) {
        deathsRaw = val;
        illDef = bm.ill_defined_deaths !== '' && bm.ill_defined_deaths !== undefined ? toNum(bm.ill_defined_deaths, 0) : null;
      }
    }

    const hasDeaths = deathsRaw !== null && deathsRaw > 0;
    const deathsAdj = hasDeaths ? deathsRaw * compMult : null;
    const cdrRaw = hasDeaths && popActive > 0 ? (deathsRaw * 1000) / popActive : null;
    const cdrAdj = hasDeaths && popActive > 0 ? (deathsAdj * 1000) / popActive : null;
    const illDefPct = hasDeaths && illDef !== null ? (illDef * 100) / deathsRaw : null;

    return {
      province_code: p.code,
      province_th: p.th,
      isPhetchabun: p.code === '67',
      year_be: yr,
      midyear_pop_male: popM,
      midyear_pop_female: popF,
      midyear_pop_total: popT,
      pop_active: popActive,
      hdc_active_pop: toNum(bm?.hdc_active_pop, 0),
      hasDeaths,
      deathsRaw,
      deathsAdj,
      cdrRaw,
      cdrAdj,
      illDef,
      illDefPct,
      topCauseTh,
      topCauseDeaths,
      pop_source: bm?.pop_source || 'กรมการปกครอง',
      death_source: provCod.length > 0 ? `กยผ. สป.สธ. (นำเข้าแล้ว ${provCod.length} หมวด)` : (bm?.death_source || 'รอนำเข้าไฟล์ กยผ.'),
    };
  });

  // Assign population rank (1 = largest)
  const popSorted = [...rows].sort((a, b) => b.pop_active - a.pop_active);
  popSorted.forEach((r, idx) => { r.popRank = idx + 1; });

  const totalRegionPop = rows.reduce((s, r) => s + r.pop_active, 0);
  const withDeaths = rows.filter((r) => r.hasDeaths);
  const regionAvgCdrRaw = withDeaths.length
    ? (withDeaths.reduce((s, r) => s + r.deathsRaw, 0) * 1000) / Math.max(1, withDeaths.reduce((s, r) => s + r.pop_active, 0))
    : null;
  const regionAvgCdrAdj = regionAvgCdrRaw !== null ? regionAvgCdrRaw * compMult : null;

  return {
    rows: rows.sort((a, b) => b.pop_active - a.pop_active),
    totalRegionPop,
    provincesWithDeaths: withDeaths.length,
    regionAvgCdrRaw,
    regionAvgCdrAdj,
    weightProfile: wp,
  };
}

/* ==================== ZERO-DEPENDENCY .XLSX / CSV / TSV PARSER ==================== */

function findProvinceFromText(text) {
  const s = String(text || '');
  for (const p of HEALTH_REGION_2_PROVINCES) {
    if (s.includes(p.th)) return p;
  }
  const m = s.match(/จังหวัด\s*([^\s,]+)/);
  if (m) return { code: '00', th: m[1].trim(), bodRegion: 'north' };
  return null;
}

/**
 * Parse 2D array of cell strings from กยผ. สป.สธ. report-disease-group-XXXX format
 */
export function parseMophDiseaseGroupRows(matrix, opts = {}) {
  const yearBe = Number(opts.yearBe || 2568);
  let detectedProv = null;
  for (let r = 0; r < Math.min(6, matrix.length); r++) {
    const joined = (matrix[r] || []).join(' ');
    if (joined.includes('จังหวัด')) {
      detectedProv = findProvinceFromText(joined);
      if (detectedProv) break;
    }
  }
  const provCode = String(opts.provinceCode || detectedProv?.code || '67');
  const provTh = String(opts.provinceTh || detectedProv?.th || HEALTH_REGION_2_PROVINCES.find((p) => p.code === provCode)?.th || 'เพชรบูรณ์');
  const bodRegion = opts.bodRegion || detectedProv?.bodRegion || 'north';
  const sourceLabel = opts.sourceLabel || `กองยุทธศาสตร์และแผนงาน (กยผ.) สป.สธ. (พ.ศ. ${yearBe})`;
  const nowIso = opts.updatedAt || new Date().toISOString();

  // Locate header row containing "สาเหตุตาย" or "เพศ"
  let startIdx = 3;
  for (let r = 0; r < Math.min(10, matrix.length); r++) {
    const rowStr = (matrix[r] || []).join('|');
    if (rowStr.includes('สาเหตุตาย') || (rowStr.includes('เพศ') && rowStr.includes('รวม'))) {
      startIdx = r + 1;
      break;
    }
  }

  const records = [];
  let currentChapter = '';
  let i = startIdx;
  while (i < matrix.length) {
    const row = matrix[i] || [];
    const codeRaw = String(row[0] ?? '').trim();
    const sexCell = String(row[2] ?? '').trim();
    if (codeRaw && /^\d{1,3}$/.test(codeRaw) && (sexCell === 'รวม' || sexCell === '')) {
      const code = codeRaw.padStart(3, '0');
      const nameTh = String(row[1] ?? '').replace(/\s+/g, ' ').trim();
      const rowM = (matrix[i + 1] && String(matrix[i + 1][2] ?? '').trim() === 'ชาย') ? matrix[i + 1] : null;
      const rowF = (matrix[i + 2] && String(matrix[i + 2][2] ?? '').trim() === 'หญิง') ? matrix[i + 2] : null;
      const isChapter = Boolean(ICD10_CHAPTER_META[code]);
      if (isChapter) currentChapter = code;

      const extractBands = (rArr) => {
        if (!rArr) return Array(23).fill(0);
        const out = [];
        for (let k = 0; k < 23; k++) out.push(Math.round(toNum(rArr[4 + k], 0)));
        return out;
      };

      const dTotal = Math.round(toNum(row[3], 0));
      const dMale = rowM ? Math.round(toNum(rowM[3], 0)) : 0;
      const dFemale = rowF ? Math.round(toNum(rowF[3], 0)) : Math.max(0, dTotal - dMale);

      records.push({
        id: `cod-${yearBe}-${provCode}-${code}`,
        year_be: yearBe,
        province_code: provCode,
        province_th: provTh,
        health_region: 2,
        bod_region: bodRegion,
        group_code: code,
        group_name_th: nameTh,
        is_chapter: isChapter ? 'TRUE' : 'FALSE',
        parent_code: isChapter ? code : currentChapter,
        icd10_range: ICD10_CHAPTER_META[code]?.icd10 || '',
        deaths_male: dMale,
        deaths_female: dFemale,
        deaths_total: dTotal,
        age_bands_json: JSON.stringify({
          m: extractBands(rowM),
          f: extractBands(rowF),
          t: extractBands(row),
        }),
        source: sourceLabel,
        updated_at: nowIso,
      });
      i += (rowM && rowF) ? 3 : 1;
    } else {
      i += 1;
    }
  }

  const chapters = records.filter((r) => r.is_chapter === 'TRUE');
  const totalDeaths = chapters.reduce((s, r) => s + r.deaths_total, 0);
  const maleDeaths = chapters.reduce((s, r) => s + r.deaths_male, 0);
  const femaleDeaths = chapters.reduce((s, r) => s + r.deaths_female, 0);
  const illDef = chapters.find((r) => r.group_code === '094')?.deaths_total || 0;
  const topDefined = chapters
    .filter((r) => r.group_code !== '094')
    .sort((a, b) => b.deaths_total - a.deaths_total)[0];

  return {
    yearBe,
    provinceCode: provCode,
    provinceTh: provTh,
    bodRegion,
    records,
    summary: {
      groupCount: records.length,
      chapterCount: chapters.length,
      totalDeaths,
      maleDeaths,
      femaleDeaths,
      illDefinedDeaths: illDef,
      illDefinedPct: totalDeaths > 0 ? (illDef * 100) / totalDeaths : 0,
      topCauseCode: topDefined?.group_code || '',
      topCauseTh: topDefined?.group_name_th || '',
      topCauseDeaths: topDefined?.deaths_total || 0,
    },
  };
}

/**
 * Parse TSV/CSV pasted text in กยผ. สป.สธ. format
 */
export function parseMophDiseaseGroupText(text, opts = {}) {
  const lines = String(text || '').replace(/\r\n/g, '\n').split('\n').filter((l) => l.trim().length > 0);
  const isTab = lines.some((l) => l.includes('\t'));
  const matrix = lines.map((line) => {
    if (isTab) return line.split('\t').map((c) => c.trim());
    // Simple CSV split supporting quoted cells
    const cells = [];
    let cur = '';
    let inQ = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') {
        if (inQ && line[i + 1] === '"') { cur += '"'; i++; }
        else inQ = !inQ;
      } else if (ch === ',' && !inQ) {
        cells.push(cur.trim());
        cur = '';
      } else {
        cur += ch;
      }
    }
    cells.push(cur.trim());
    return cells;
  });
  return parseMophDiseaseGroupRows(matrix, opts);
}

/**
 * Minimal ZIP reader using browser DecompressionStream('deflate-raw') to extract XML files from .xlsx
 */
async function readZipEntries(arrayBuffer) {
  const bytes = new Uint8Array(arrayBuffer);
  const view = new DataView(arrayBuffer);
  // Locate End of Central Directory (0x06054b50)
  let eocd = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65557); i--) {
    if (view.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('ไฟล์ .xlsx ไม่สมบูรณ์ (ไม่พบโครงสร้าง ZIP)');

  const cdCount = view.getUint16(eocd + 10, true);
  let ptr = view.getUint32(eocd + 16, true);
  const decoder = new TextDecoder('utf-8');
  const entries = new Map();

  for (let i = 0; i < cdCount; i++) {
    if (view.getUint32(ptr, true) !== 0x02014b50) break;
    const method = view.getUint16(ptr + 10, true);
    const compSize = view.getUint32(ptr + 20, true);
    const nameLen = view.getUint16(ptr + 28, true);
    const extraLen = view.getUint16(ptr + 30, true);
    const commentLen = view.getUint16(ptr + 32, true);
    const localOffset = view.getUint32(ptr + 42, true);
    const name = decoder.decode(bytes.subarray(ptr + 46, ptr + 46 + nameLen));
    ptr += 46 + nameLen + extraLen + commentLen;

    if (name === 'xl/sharedStrings.xml' || name === 'xl/worksheets/sheet1.xml') {
      const lNameLen = view.getUint16(localOffset + 26, true);
      const lExtraLen = view.getUint16(localOffset + 28, true);
      const dataStart = localOffset + 30 + lNameLen + lExtraLen;
      const slice = bytes.subarray(dataStart, dataStart + compSize);
      if (method === 0) {
        entries.set(name, decoder.decode(slice));
      } else if (method === 8) {
        const ds = new DecompressionStream('deflate-raw');
        const writer = ds.writable.getWriter();
        writer.write(slice);
        writer.close();
        const outBuf = await new Response(ds.readable).arrayBuffer();
        entries.set(name, decoder.decode(outBuf));
      }
    }
  }
  return entries;
}

function colLettersToIndex(ref) {
  const letters = String(ref || '').replace(/\d+/g, '');
  let idx = 0;
  for (let i = 0; i < letters.length; i++) {
    idx = idx * 26 + (letters.charCodeAt(i) - 64);
  }
  return Math.max(0, idx - 1);
}

/**
 * Parse an official กยผ. สป.สธ. .xlsx ArrayBuffer natively in browser (zero CDN dependencies)
 */
export async function parseMophDiseaseGroupXlsx(arrayBuffer, opts = {}) {
  const entries = await readZipEntries(arrayBuffer);
  const sheetXml = entries.get('xl/worksheets/sheet1.xml');
  if (!sheetXml) throw new Error('ไม่พบข้อมูล Sheet1 ในไฟล์ .xlsx');

  const parser = new DOMParser();
  const sst = [];
  if (entries.has('xl/sharedStrings.xml')) {
    const sstDoc = parser.parseFromString(entries.get('xl/sharedStrings.xml'), 'application/xml');
    sstDoc.querySelectorAll('si').forEach((si) => {
      const parts = [];
      si.querySelectorAll('t').forEach((t) => parts.push(t.textContent || ''));
      sst.push(parts.join(''));
    });
  }

  const sheetDoc = parser.parseFromString(sheetXml, 'application/xml');
  const matrix = [];
  sheetDoc.querySelectorAll('sheetData > row').forEach((rowEl) => {
    const rowArr = [];
    rowEl.querySelectorAll('c').forEach((c) => {
      const colIdx = colLettersToIndex(c.getAttribute('r'));
      const t = c.getAttribute('t');
      const vEl = c.querySelector('v');
      let val = '';
      if (t === 's' && vEl) {
        val = sst[Number(vEl.textContent)] ?? '';
      } else if (t === 'inlineStr') {
        const parts = [];
        c.querySelectorAll('t').forEach((te) => parts.push(te.textContent || ''));
        val = parts.join('');
      } else if (vEl) {
        val = vEl.textContent || '';
      }
      rowArr[colIdx] = val;
    });
    matrix.push(rowArr);
  });

  return parseMophDiseaseGroupRows(matrix, opts);
}
