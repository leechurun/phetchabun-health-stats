/**
 * Statistical Calculation Engine & Data Quality Audit
 * - Auto-calculates vital rates, mortality rates per 100,000, and population-to-personnel ratios
 * - Validates cross-table consistency between T-1.5 and T-7.2
 * - Highlights known formula discrepancies in the original 2569 Excel workbook
 */

export function num(val) {
  if (val === '' || val === null || val === undefined) return null;
  if (typeof val === 'string' && val.trim().toLowerCase() === 'na') return null;
  const n = Number(val);
  return Number.isFinite(n) ? n : null;
}

export function fmtInt(val) {
  if (val === 'na' || val === 'NA') return 'n.a.';
  const n = num(val);
  if (n === null) return '—';
  return Math.round(n).toLocaleString('th-TH');
}

export function fmtDec(val, digits = 2) {
  const n = num(val);
  if (n === null) return '—';
  return n.toLocaleString('th-TH', {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
}

export function round2(val) {
  return val === null || val === undefined || !Number.isFinite(val)
    ? null
    : Math.round(val * 100) / 100;
}

export function getPopulationMap(populationRows = []) {
  const map = new Map();
  for (const row of populationRows) {
    const y = num(row.year_be);
    if (y !== null) {
      map.set(y, {
        year_be: y,
        year_ce: num(row.year_ce) ?? y - 543,
        male: num(row.male),
        female: num(row.female),
        total: num(row.total),
        source: row.source || '',
      });
    }
  }
  return map;
}

export function getLatestPopulation(populationRows = []) {
  const sorted = [...populationRows].sort((a, b) => (num(b.year_be) || 0) - (num(a.year_be) || 0));
  return sorted[0] || { year_be: 2568, year_ce: 2025, male: 468944, female: 486529, total: 955473 };
}

/**
 * Compute enriched T-1.5 rows (supports 'auto' accurate calculation vs 'reported' Excel values)
 */
export function computeT15(rows = [], popMap = new Map(), calcMode = 'auto') {
  return [...rows]
    .sort((a, b) => (num(a.year_be) || 0) - (num(b.year_be) || 0))
    .map((r) => {
      const year = num(r.year_be);
      const pop = popMap.get(year);
      const births = num(r.live_births);
      const deaths = num(r.deaths);
      const infant = num(r.infant_deaths);
      const maternal = num(r.maternal_deaths);

      const calcBirthRate = pop?.total && births !== null ? round2((births * 1000) / pop.total) : null;
      const calcDeathRate = pop?.total && deaths !== null ? round2((deaths * 1000) / pop.total) : null;
      const calcInfantRate = births && infant !== null ? round2((infant * 1000) / births) : null;
      const calcMaternalRate = births && maternal !== null ? round2((maternal * 100000) / births) : null;

      const repBirth = num(r.birth_rate_reported);
      const repDeath = num(r.death_rate_reported);
      const repInfant = num(r.infant_mortality_rate_reported);
      const repMaternal = num(r.maternal_mortality_rate_reported);

      const useAuto = calcMode === 'auto';
      const birthRate = useAuto && calcBirthRate !== null ? calcBirthRate : repBirth;
      const deathRate = useAuto && calcDeathRate !== null ? calcDeathRate : repDeath;
      // Only override infant/maternal when pop exists (year >= 2568) or reported is blank
      const infantRate =
        useAuto && (pop?.total || repInfant === null) && calcInfantRate !== null
          ? calcInfantRate
          : repInfant;
      const maternalRate =
        useAuto && (pop?.total || repMaternal === null) && calcMaternalRate !== null
          ? calcMaternalRate
          : repMaternal;

      const hasDiscrepancy =
        pop?.total &&
        repInfant !== null &&
        calcInfantRate !== null &&
        Math.abs(repInfant - calcInfantRate) > 0.5;

      return {
        ...r,
        year_be: year,
        year_ce: num(r.year_ce) ?? (year ? year - 543 : null),
        live_births: births,
        deaths,
        infant_deaths: infant,
        maternal_deaths: maternal,
        birth_rate: birthRate,
        death_rate: deathRate,
        infant_mortality_rate: infantRate,
        maternal_mortality_rate: maternalRate,
        calc_infant_rate: calcInfantRate,
        hasDiscrepancy,
      };
    });
}

/**
 * Compute enriched T-7.2 rows
 */
export function computeT72(rows = [], popMap = new Map(), calcMode = 'auto') {
  return [...rows]
    .sort((a, b) => (num(a.year_be) || 0) - (num(b.year_be) || 0))
    .map((r) => {
      const year = num(r.year_be);
      const pop = popMap.get(year);
      const bTot = num(r.births_total);
      const bMale = num(r.births_male);
      const bFem = num(r.births_female);
      const dTot = num(r.deaths_total);
      const dMale = num(r.deaths_male);
      const dFem = num(r.deaths_female);

      const useAuto = calcMode === 'auto' && Boolean(pop?.total);
      return {
        ...r,
        year_be: year,
        year_ce: num(r.year_ce) ?? (year ? year - 543 : null),
        births_total: bTot,
        births_male: bMale,
        births_female: bFem,
        deaths_total: dTot,
        deaths_male: dMale,
        deaths_female: dFem,
        birth_rate_total: useAuto && bTot !== null ? round2((bTot * 1000) / pop.total) : num(r.birth_rate_total_reported),
        birth_rate_male: useAuto && pop.male && bMale !== null ? round2((bMale * 1000) / pop.male) : num(r.birth_rate_male_reported),
        birth_rate_female: useAuto && pop.female && bFem !== null ? round2((bFem * 1000) / pop.female) : num(r.birth_rate_female_reported),
        death_rate_total: useAuto && dTot !== null ? round2((dTot * 1000) / pop.total) : num(r.death_rate_total_reported),
        death_rate_male: useAuto && pop.male && dMale !== null ? round2((dMale * 1000) / pop.male) : num(r.death_rate_male_reported),
        death_rate_female: useAuto && pop.female && dFem !== null ? round2((dFem * 1000) / pop.female) : num(r.death_rate_female_reported),
      };
    });
}

/**
 * Compute enriched T-5.3 rows by year (with accurate rates per 100,000 population)
 */
export function computeT53(rows = [], popMap = new Map(), calcMode = 'auto') {
  return [...rows]
    .sort((a, b) => (num(a.year_be) - num(b.year_be)) || (num(a.order_no) - num(b.order_no)))
    .map((r) => {
      const year = num(r.year_be);
      const pop = popMap.get(year);
      const dt = num(r.deaths_total) ?? 0;
      const dm = num(r.deaths_male) ?? 0;
      const df = num(r.deaths_female) ?? 0;
      const useAuto = calcMode === 'auto' && Boolean(pop?.total);

      return {
        ...r,
        year_be: year,
        order_no: num(r.order_no) ?? 99,
        deaths_total: dt,
        deaths_male: dm,
        deaths_female: df,
        rate_total: useAuto ? round2((dt * 100000) / pop.total) : num(r.rate_total_reported),
        rate_male: useAuto ? round2((dm * 100000) / pop.total) : num(r.rate_male_reported),
        rate_female: useAuto ? round2((df * 100000) / pop.total) : num(r.rate_female_reported),
      };
    });
}

/**
 * Compute T-5.5 totals and district rows
 */
export function computeT55(rows = []) {
  const clean = rows.map((r) => {
    const gov = num(r.gov_hospital) ?? 0;
    const priv = num(r.private_hospital) ?? 0;
    const hph = num(r.subdistrict_hph) ?? 0;
    const phc = num(r.public_health_center) ?? 0;
    const clinic = num(r.clinic) ?? 0;
    return {
      ...r,
      year_be: num(r.year_be) ?? 2568,
      gov_hospital: gov,
      private_hospital: priv,
      subdistrict_hph: hph,
      public_health_center: phc,
      clinic,
      total_facilities: gov + priv + hph + phc + clinic,
    };
  });

  const totals = clean.reduce(
    (acc, r) => ({
      gov_hospital: acc.gov_hospital + r.gov_hospital,
      private_hospital: acc.private_hospital + r.private_hospital,
      subdistrict_hph: acc.subdistrict_hph + r.subdistrict_hph,
      public_health_center: acc.public_health_center + r.public_health_center,
      clinic: acc.clinic + r.clinic,
      total_facilities: acc.total_facilities + r.total_facilities,
    }),
    { gov_hospital: 0, private_hospital: 0, subdistrict_hph: 0, public_health_center: 0, clinic: 0, total_facilities: 0 }
  );

  return { rows: clean, totals };
}

/**
 * Compute T-5.6 health personnel totals and population-to-personnel ratios
 */
export function computeT56(rows = [], popMap = new Map(), calcMode = 'auto') {
  const clean = rows.map((r) => {
    const y = num(r.year_be) ?? 2568;
    const pop = popMap.get(y)?.total || 955473;
    const doctors = num(r.doctors) ?? 0;
    const dentists = num(r.dentists) ?? 0;
    const pharmacists = num(r.pharmacists) ?? 0;
    const nurses = num(r.nurses) ?? 0;
    const tech = num(r.technical_nurses) ?? 0;

    return {
      ...r,
      year_be: y,
      doctors,
      dentists,
      pharmacists,
      nurses,
      technical_nurses: tech,
      total_personnel: doctors + dentists + pharmacists + nurses + tech,
      ratio_doctor: doctors > 0 ? round2(pop / doctors) : null,
      ratio_dentist: dentists > 0 ? round2(pop / dentists) : null,
      ratio_pharmacist: pharmacists > 0 ? round2(pop / pharmacists) : null,
      ratio_nurse: nurses > 0 ? round2(pop / nurses) : null,
      ratio_technical_nurse: tech > 0 ? round2(pop / tech) : null,
    };
  });

  const sum = clean.reduce(
    (acc, r) => ({
      doctors: acc.doctors + r.doctors,
      dentists: acc.dentists + r.dentists,
      pharmacists: acc.pharmacists + r.pharmacists,
      nurses: acc.nurses + r.nurses,
      technical_nurses: acc.technical_nurses + r.technical_nurses,
      total_personnel: acc.total_personnel + r.total_personnel,
    }),
    { doctors: 0, dentists: 0, pharmacists: 0, nurses: 0, technical_nurses: 0, total_personnel: 0 }
  );

  const latestYear = clean[0]?.year_be || 2568;
  const popTotal = popMap.get(latestYear)?.total || 955473;
  // Note: Original Excel T5.6 G8 had typo 655473/B8; auto mode uses accurate 955473/B8
  const doctorNumerator = calcMode === 'reported' && latestYear === 2568 ? 655473 : popTotal;

  const totals = {
    ...sum,
    popTotal,
    ratio_doctor: sum.doctors > 0 ? round2(doctorNumerator / sum.doctors) : null,
    ratio_dentist: sum.dentists > 0 ? round2(popTotal / sum.dentists) : null,
    ratio_pharmacist: sum.pharmacists > 0 ? round2(popTotal / sum.pharmacists) : null,
    ratio_nurse: sum.nurses > 0 ? round2(popTotal / sum.nurses) : null,
    ratio_technical_nurse: sum.technical_nurses > 0 ? round2(popTotal / sum.technical_nurses) : null,
    hasDoctorRatioDiscrepancy: latestYear === 2568,
  };

  return { rows: clean, totals };
}

/**
 * Cross-table consistency check between T-1.5 and T-7.2 (Official requirement)
 */
export function checkCrossTableConsistency(t15Computed = [], t72Computed = []) {
  const map72 = new Map(t72Computed.map((r) => [r.year_be, r]));
  const issues = [];
  const checkedYears = [];

  for (const r15 of t15Computed) {
    const r72 = map72.get(r15.year_be);
    if (!r72) {
      issues.push({
        year: r15.year_be,
        severity: 'warning',
        message: `ปี พ.ศ. ${r15.year_be} มีข้อมูลในตาราง 1.5 แต่ไม่พบในตาราง 7.2`,
      });
      continue;
    }
    checkedYears.push(r15.year_be);
    if (r15.live_births !== r72.births_total) {
      issues.push({
        year: r15.year_be,
        severity: 'error',
        message: `ปี พ.ศ. ${r15.year_be}: เกิดมีชีพไม่ตรงกัน (T-1.5 = ${fmtInt(r15.live_births)}, T-7.2 = ${fmtInt(r72.births_total)})`,
      });
    }
    if (r15.deaths !== r72.deaths_total) {
      issues.push({
        year: r15.year_be,
        severity: 'error',
        message: `ปี พ.ศ. ${r15.year_be}: จำนวนตายไม่ตรงกัน (T-1.5 = ${fmtInt(r15.deaths)}, T-7.2 = ${fmtInt(r72.deaths_total)})`,
      });
    }
    if (r15.birth_rate !== null && r72.birth_rate_total !== null && Math.abs(r15.birth_rate - r72.birth_rate_total) > 0.05) {
      issues.push({
        year: r15.year_be,
        severity: 'warning',
        message: `ปี พ.ศ. ${r15.year_be}: อัตราเกิดต่างกันเล็กน้อย (T-1.5 = ${r15.birth_rate}, T-7.2 = ${r72.birth_rate_total})`,
      });
    }
    if (r15.death_rate !== null && r72.death_rate_total !== null && Math.abs(r15.death_rate - r72.death_rate_total) > 0.05) {
      issues.push({
        year: r15.year_be,
        severity: 'warning',
        message: `ปี พ.ศ. ${r15.year_be}: อัตราตายต่างกันเล็กน้อย (T-1.5 = ${r15.death_rate}, T-7.2 = ${r72.death_rate_total})`,
      });
    }
  }

  return {
    passed: issues.filter((i) => i.severity === 'error').length === 0,
    checkedYears,
    issues,
  };
}
