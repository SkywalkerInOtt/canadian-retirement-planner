/**
 * Data Manager — JSON Export/Import, LocalStorage Persistence, & Schema Migration (v1 -> v2)
 */

import { SCHEMA_VERSION, DEFAULTS } from './constants.js?v=2.15';

const STORAGE_KEY = 'canadian_retirement_planner_v2_draft';

export function getEmptyPlan() {
  return {
    version: SCHEMA_VERSION,
    lastModified: new Date().toISOString(),
    settings: {
      province: DEFAULTS.province,
      inflationRate: DEFAULTS.inflationRate * 100,
      returnMode: 'nominal', // 'nominal' | 'real' (Fisher equation conversion)
      projectionEndAge: DEFAULTS.projectionEndAge,
      targetRetirementSpending: DEFAULTS.targetRetirementSpending,
      rentIncreaseRate: DEFAULTS.rentIncreaseRate * 100,
      propertyAppreciationRate: DEFAULTS.propertyAppreciationRate * 100,
      hasSpouse: false,
      pensionSplitting: {
        enabled: true,
        percent: 0.50,
      },
      rrspMeltdown: {
        enabled: false,
        mode: 'lowest_bracket', // 'lowest_bracket' | 'oas_threshold' | 'tfsa_only' | 'custom'
        targetIncome: 53891,    // Today's dollars (indexed by inflation in engine)
      },
    },
    person1: {
      name: '',
      dateOfBirth: '1975-06-15',
      retirementAge: DEFAULTS.retirementAge,
      employmentIncome: 110000,
      wageGrowthRate: DEFAULTS.wageGrowthRate * 100,
      rrspBalance: 250000,
      rrspAnnualContribution: 15000,
      rrspReturnRate: DEFAULTS.nominalReturnRRSP * 100,
      spousalRRSPBalance: 0,
      spousalRRSPContribution: 0,
      rrifBalance: 0,
      useSpouseAgeForRRIF: false,
      tfsaBalance: 110000,
      tfsaAnnualContribution: 7000,
      tfsaContributionRoom: 7000,
      tfsaReturnRate: DEFAULTS.nominalReturnTFSA * 100,
      nonRegBalance: 50000,
      nonRegACB: 40000,
      nonRegAnnualContribution: 0,
      nonRegReturnRate: DEFAULTS.nominalReturnNonReg * 100,
      nonRegAllocation: {
        interestPct: 0.20,
        eligibleDivPct: 0.30,
        nonEligibleDivPct: 0.00,
        capitalGainsPct: 0.50,
      },
      cppStartAge: 65,
      cppPercentOfMax: 70,
      oasStartAge: 65,
      oasYearsInCanada: 40,
    },
    person2: {
      name: '',
      dateOfBirth: '',
      retirementAge: DEFAULTS.retirementAge,
      employmentIncome: 0,
      wageGrowthRate: DEFAULTS.wageGrowthRate * 100,
      rrspBalance: 0,
      rrspAnnualContribution: 0,
      rrspReturnRate: DEFAULTS.nominalReturnRRSP * 100,
      spousalRRSPBalance: 0,
      spousalRRSPContribution: 0,
      rrifBalance: 0,
      useSpouseAgeForRRIF: false,
      tfsaBalance: 0,
      tfsaAnnualContribution: 0,
      tfsaContributionRoom: 7000,
      tfsaReturnRate: DEFAULTS.nominalReturnTFSA * 100,
      nonRegBalance: 0,
      nonRegACB: 0,
      nonRegAnnualContribution: 0,
      nonRegReturnRate: DEFAULTS.nominalReturnNonReg * 100,
      nonRegAllocation: {
        interestPct: 0.20,
        eligibleDivPct: 0.30,
        nonEligibleDivPct: 0.00,
        capitalGainsPct: 0.50,
      },
      cppStartAge: 65,
      cppPercentOfMax: 60,
      oasStartAge: 65,
      oasYearsInCanada: 40,
    },
    rentalProperties: [],
    otherIncome: [],
  };
}

/** Realistic Canadian couple demo preset for instant exploration */
export function getSampleCouplePlan() {
  return {
    version: SCHEMA_VERSION,
    lastModified: new Date().toISOString(),
    settings: {
      province: 'ON',
      inflationRate: 2,
      returnMode: 'nominal',
      projectionEndAge: 95,
      targetRetirementSpending: 95000,
      rentIncreaseRate: 2,
      propertyAppreciationRate: 3,
      hasSpouse: true,
      pensionSplitting: { enabled: true, percent: 0.50 },
      rrspMeltdown: { enabled: true, mode: 'lowest_bracket', targetIncome: 53891 },
    },
    person1: {
      name: 'Alex',
      dateOfBirth: '1972-05-15',
      retirementAge: 58,
      employmentIncome: 185000,
      wageGrowthRate: 2,
      rrspBalance: 550000,
      rrspAnnualContribution: 24000,
      rrspReturnRate: 6,
      spousalRRSPBalance: 0,
      spousalRRSPContribution: 0,
      rrifBalance: 0,
      useSpouseAgeForRRIF: false,
      tfsaBalance: 165000,
      tfsaAnnualContribution: 7000,
      tfsaContributionRoom: 7000,
      tfsaReturnRate: 6,
      nonRegBalance: 220000,
      nonRegACB: 160000,
      nonRegAnnualContribution: 12000,
      nonRegReturnRate: 5.5,
      nonRegAllocation: { interestPct: 0.20, eligibleDivPct: 0.30, nonEligibleDivPct: 0.0, capitalGainsPct: 0.50 },
      cppStartAge: 65,
      cppPercentOfMax: 80,
      oasStartAge: 65,
      oasYearsInCanada: 35,
    },
    person2: {
      name: 'Jordan',
      dateOfBirth: '1974-09-20',
      retirementAge: 58,
      employmentIncome: 95000,
      wageGrowthRate: 2,
      rrspBalance: 180000,
      rrspAnnualContribution: 10000,
      rrspReturnRate: 6,
      spousalRRSPBalance: 140000,
      spousalRRSPContribution: 0,
      rrifBalance: 0,
      useSpouseAgeForRRIF: false,
      tfsaBalance: 155000,
      tfsaAnnualContribution: 7000,
      tfsaContributionRoom: 7000,
      tfsaReturnRate: 6,
      nonRegBalance: 140000,
      nonRegACB: 105000,
      nonRegAnnualContribution: 0,
      nonRegReturnRate: 5.5,
      nonRegAllocation: { interestPct: 0.20, eligibleDivPct: 0.30, nonEligibleDivPct: 0.0, capitalGainsPct: 0.50 },
      cppStartAge: 65,
      cppPercentOfMax: 65,
      oasStartAge: 65,
      oasYearsInCanada: 35,
    },
    rentalProperties: [],
    otherIncome: [],
  };
}

export function getEmptyRentalProperty() {
  return {
    name: 'Rental Property',
    grossAnnualRent: 28000,
    expenses: {
      propertyTax: 4200,
      insurance: 1400,
      repairs: 1800,
      management: 0,
      mortgageInterest: 8000,
      utilities: 0,
      advertising: 0,
      legal: 0,
      other: 0,
    },
    propertyValue: 650000,
    purchasePrice: 450000,
    mortgageBalance: 200000,
    mortgageRate: 0.045,
    mortgagePaymentAnnual: 16000,
  };
}

export function getEmptyOtherIncome() {
  return {
    name: 'Work Pension / Part-Time',
    annualAmount: 12000,
    startYear: new Date().getFullYear() + 5,
    endYear: new Date().getFullYear() + 25,
    person: 'person1', // 'person1' | 'person2' | 'shared'
    isEligiblePension: true,
    indexedToInflation: true,
  };
}

// ─── LocalStorage Draft Persistence ───────────────────────────────────────────
export function saveDraftToLocalStorage(planData) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(planData));
  } catch (e) {
    // Ignore storage quota / privacy mode errors
  }
}

export function loadDraftFromLocalStorage() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    const { data } = migrateSchema(parsed);
    return data;
  } catch (e) {
    return null;
  }
}

export function clearDraftFromLocalStorage() {
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch (e) {}
}

// ─── Schema Migration System ──────────────────────────────────────────────────
function compareVersions(a, b) {
  const partsA = String(a).split('.').map(Number);
  const partsB = String(b).split('.').map(Number);
  for (let i = 0; i < 3; i++) {
    const av = partsA[i] || 0;
    const bv = partsB[i] || 0;
    if (av < bv) return -1;
    if (av > bv) return 1;
  }
  return 0;
}

const MIGRATIONS = [
  {
    from: '1.0.0',
    to: '2.0.0',
    migrate: (data) => {
      const upgraded = deepMerge(getEmptyPlan(), data);
      // Infer hasSpouse from person2.dateOfBirth
      upgraded.settings.hasSpouse = Boolean(data.person2 && data.person2.dateOfBirth);
      // Preserve custom meltdown target from v1
      if (data.settings?.rrspMeltdown) {
        upgraded.settings.rrspMeltdown.mode = data.settings.rrspMeltdown.mode || 'custom';
        upgraded.settings.rrspMeltdown.targetIncome = data.settings.rrspMeltdown.targetIncome ?? 58523;
      }
      // Ensure otherIncome items have person & isEligiblePension defaults
      upgraded.otherIncome = (data.otherIncome || []).map(item => ({
        person: 'shared',
        isEligiblePension: false,
        ...item,
      }));
      upgraded.version = '2.0.0';
      return upgraded;
    },
    description: 'Upgraded v1.0.0 plan to v2.0.0 (Spouse toggle, Smart Meltdown modes, Income ownership)',
  },
];

export function migrateSchema(rawData) {
  const dataCopy = JSON.parse(JSON.stringify(rawData));
  if (!dataCopy.version) dataCopy.version = '1.0.0';

  const appliedMigrations = [];
  let currentVersion = dataCopy.version;
  let data = dataCopy;

  while (compareVersions(currentVersion, SCHEMA_VERSION) < 0) {
    const migration = MIGRATIONS.find(m => m.from === currentVersion);
    if (!migration) {
      data = deepMerge(getEmptyPlan(), data);
      data.version = SCHEMA_VERSION;
      appliedMigrations.push({
        from: currentVersion,
        to: SCHEMA_VERSION,
        description: 'Applied defaults for missing fields',
      });
      break;
    }
    data = migration.migrate(data);
    appliedMigrations.push({
      from: migration.from,
      to: migration.to,
      description: migration.description,
    });
    currentVersion = migration.to;
  }

  // Always fill missing keys safely even on same version
  data = deepMerge(getEmptyPlan(), data);
  // Restore exact arrays (deepMerge preserves target arrays)
  data.rentalProperties = Array.isArray(dataCopy.rentalProperties) ? dataCopy.rentalProperties : [];
  data.otherIncome = Array.isArray(data.otherIncome) ? data.otherIncome : [];

  return {
    data,
    migrated: appliedMigrations.length > 0,
    migrations: appliedMigrations,
  };
}

function deepMerge(source, target) {
  const result = { ...source };
  for (const key of Object.keys(target)) {
    if (target[key] !== null && target[key] !== undefined) {
      if (
        typeof target[key] === 'object' && !Array.isArray(target[key]) &&
        typeof source[key] === 'object' && !Array.isArray(source[key])
      ) {
        result[key] = deepMerge(source[key], target[key]);
      } else {
        result[key] = target[key];
      }
    }
  }
  return result;
}

// ─── Export / Import ──────────────────────────────────────────────────────────
export async function exportToJSON(data, filename = 'retirement-plan.json') {
  data.lastModified = new Date().toISOString();
  data.version = SCHEMA_VERSION;
  const jsonStr = JSON.stringify(data, null, 2);

  if (window.showSaveFilePicker) {
    try {
      const handle = await window.showSaveFilePicker({
        suggestedName: filename,
        types: [{ description: 'JSON File', accept: { 'application/json': ['.json'] } }],
      });
      const writable = await handle.createWritable();
      await writable.write(jsonStr);
      await writable.close();
      return;
    } catch (err) {
      if (err.name === 'AbortError') return;
    }
  }

  const blob = new Blob([jsonStr], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  setTimeout(() => {
    if (document.body.contains(link)) document.body.removeChild(link);
    URL.revokeObjectURL(url);
  }, 2000);
}

export function importFromJSON(file) {
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      try {
        const rawData = JSON.parse(e.target.result);
        if (typeof rawData !== 'object' || rawData === null) {
          resolve({ error: 'Invalid JSON: not an object' });
          return;
        }
        const { data, migrated, migrations } = migrateSchema(rawData);
        resolve({ data, migrated, migrations, error: null });
      } catch (err) {
        resolve({ error: `Failed to parse JSON: ${err.message}` });
      }
    };
    reader.onerror = () => resolve({ error: 'Failed to read file' });
    reader.readAsText(file);
  });
}

export function validatePlanData(data) {
  const errors = [];
  if (!data.settings) errors.push('Missing settings');
  if (!data.person1) errors.push('Missing Person 1 data');
  if (!data.person1?.dateOfBirth) {
    errors.push('Person 1 date of birth is required');
  } else if (isNaN(new Date(data.person1.dateOfBirth).getTime())) {
    errors.push('Person 1: Invalid date of birth');
  }
  if (data.settings?.hasSpouse && data.person2?.dateOfBirth) {
    if (isNaN(new Date(data.person2.dateOfBirth).getTime())) {
      errors.push('Person 2: Invalid date of birth');
    }
  }
  if (data.person1?.retirementAge && (data.person1.retirementAge < 30 || data.person1.retirementAge > 90)) {
    errors.push('Person 1: Retirement age must be between 30 and 90');
  }
  return errors;
}
