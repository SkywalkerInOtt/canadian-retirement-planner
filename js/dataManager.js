/**
 * Data Manager — JSON Export/Import with Schema Versioning
 * Handles save, load, validation, and backwards-compatible migrations.
 */

import { SCHEMA_VERSION, DEFAULTS } from './constants.js';

// ─── Current Schema Template ──────────────────────────────────────────────────
export function getEmptyPlan() {
  return {
    version: SCHEMA_VERSION,
    lastModified: new Date().toISOString(),
    settings: {
      province: DEFAULTS.province,
      inflationRate: DEFAULTS.inflationRate * 100,
      projectionEndAge: DEFAULTS.projectionEndAge,
      targetRetirementSpending: DEFAULTS.targetRetirementSpending,
      rentIncreaseRate: DEFAULTS.rentIncreaseRate * 100,
      propertyAppreciationRate: DEFAULTS.propertyAppreciationRate * 100,
      pensionSplitting: {
        enabled: false,
        percent: 0.50,
      },
      rrspMeltdown: {
        enabled: false,
        targetIncome: 58523,  // Top of lowest federal bracket (14%)
      },
    },
    person1: {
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
        interestPct: 0.30,
        eligibleDivPct: 0.30,
        nonEligibleDivPct: 0.10,
        capitalGainsPct: 0.30,
      },
      cppStartAge: 65,
      cppPercentOfMax: 60,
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
        interestPct: 0.30,
        eligibleDivPct: 0.30,
        nonEligibleDivPct: 0.10,
        capitalGainsPct: 0.30,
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

/** Template for a new rental property */
export function getEmptyRentalProperty() {
  return {
    name: 'Rental Property',
    grossAnnualRent: 0,
    expenses: {
      propertyTax: 0,
      insurance: 0,
      repairs: 0,
      management: 0,
      mortgageInterest: 0,
      utilities: 0,
      advertising: 0,
      legal: 0,
      other: 0,
    },
    propertyValue: 0,
    mortgageBalance: 0,
    mortgageRate: 0.05,
    mortgagePaymentAnnual: 0,
  };
}

/** Template for other income source */
export function getEmptyOtherIncome() {
  return {
    name: '',
    annualAmount: 0,
    startYear: new Date().getFullYear(),
    endYear: new Date().getFullYear() + 10,
    person: 'person1', // person1, person2, or shared
  };
}

// ─── Schema Migration System ──────────────────────────────────────────────────

/**
 * Compare semver versions.
 * @returns {number} -1 if a < b, 0 if equal, 1 if a > b
 */
function compareVersions(a, b) {
  const partsA = a.split('.').map(Number);
  const partsB = b.split('.').map(Number);
  for (let i = 0; i < 3; i++) {
    if (partsA[i] < partsB[i]) return -1;
    if (partsA[i] > partsB[i]) return 1;
  }
  return 0;
}

/**
 * Migration registry — each migration transforms data from one version to the next.
 * Add new entries here when schema changes.
 */
const MIGRATIONS = [
  // Example migration for future use:
  // {
  //   from: '1.0.0',
  //   to: '1.1.0',
  //   migrate: (data) => {
  //     // Add new field with default
  //     data.settings.newField = 'default';
  //     data.version = '1.1.0';
  //     return data;
  //   },
  //   description: 'Added newField to settings',
  // },
];

/**
 * Migrate data from its current version to the latest.
 * @param {object} data — Plan data with a version field
 * @returns {object} { data, migrated, migrations }
 */
export function migrateSchema(data) {
  if (!data.version) {
    // Very old format without version — assume 1.0.0
    data.version = '1.0.0';
  }

  const appliedMigrations = [];
  let currentVersion = data.version;

  // Apply migrations sequentially
  while (compareVersions(currentVersion, SCHEMA_VERSION) < 0) {
    const migration = MIGRATIONS.find(m => m.from === currentVersion);
    if (!migration) {
      // No migration path found — try to fill in defaults
      console.warn(`No migration from ${currentVersion} to next version. Applying defaults.`);
      data = applyDefaults(data);
      data.version = SCHEMA_VERSION;
      appliedMigrations.push({
        from: currentVersion,
        to: SCHEMA_VERSION,
        description: 'Applied defaults for missing fields',
      });
      break;
    }

    data = migration.migrate(JSON.parse(JSON.stringify(data)));
    appliedMigrations.push({
      from: migration.from,
      to: migration.to,
      description: migration.description,
    });
    currentVersion = migration.to;
  }

  return {
    data,
    migrated: appliedMigrations.length > 0,
    migrations: appliedMigrations,
  };
}

/**
 * Apply defaults for any missing fields.
 * This handles minor schema additions without explicit migrations.
 */
function applyDefaults(data) {
  const template = getEmptyPlan();

  // Deep merge: template values fill in missing fields in data
  return deepMerge(template, data);
}

/**
 * Deep merge: target values override source, source fills in missing.
 */
function deepMerge(source, target) {
  const result = { ...source };
  for (const key of Object.keys(target)) {
    if (target[key] !== null && target[key] !== undefined) {
      if (typeof target[key] === 'object' && !Array.isArray(target[key])
          && typeof source[key] === 'object' && !Array.isArray(source[key])) {
        result[key] = deepMerge(source[key], target[key]);
      } else {
        result[key] = target[key];
      }
    }
  }
  return result;
}

// ─── Export / Import ──────────────────────────────────────────────────────────

/**
 * Export plan data as a JSON file download.
 * @param {object} data — Plan data
 * @param {string} filename — Filename for download
 */
export async function exportToJSON(data, filename = 'retirement-plan.json') {
  data.lastModified = new Date().toISOString();
  data.version = SCHEMA_VERSION;

  const jsonStr = JSON.stringify(data, null, 2);

  // Modern browsers (Chrome/Edge/Chromium WebViews) - Native Save As dialog
  if (window.showSaveFilePicker) {
    try {
      const handle = await window.showSaveFilePicker({
        suggestedName: filename,
        types: [{
          description: 'JSON File',
          accept: { 'application/json': ['.json'] },
        }],
      });
      const writable = await handle.createWritable();
      await writable.write(jsonStr);
      await writable.close();
      return; // Success!
    } catch (err) {
      // If user cancelled, just return. Otherwise, fall back.
      if (err.name === 'AbortError') return;
      console.warn('File System API failed, falling back to link click...', err);
    }
  }

  // Fallback for Firefox / Safari / older browsers
  const blob = new Blob([jsonStr], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.style.display = 'none';
  
  document.body.appendChild(link);
  link.click();
  
  setTimeout(() => {
    if (document.body.contains(link)) {
      document.body.removeChild(link);
    }
    URL.revokeObjectURL(url);
  }, 2000);
}

/**
 * Import plan data from a JSON file.
 * @param {File} file — File object from file input
 * @returns {Promise<object>} { data, migrated, migrations, error }
 */
export function importFromJSON(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();

    reader.onload = (e) => {
      try {
        const rawData = JSON.parse(e.target.result);

        // Validate basic structure
        if (typeof rawData !== 'object' || rawData === null) {
          resolve({ error: 'Invalid JSON: not an object' });
          return;
        }

        // Migrate to latest version
        const { data, migrated, migrations } = migrateSchema(rawData);

        resolve({ data, migrated, migrations, error: null });
      } catch (err) {
        resolve({ error: `Failed to parse JSON: ${err.message}` });
      }
    };

    reader.onerror = () => {
      resolve({ error: 'Failed to read file' });
    };

    reader.readAsText(file);
  });
}

/**
 * Validate plan data structure.
 * @param {object} data
 * @returns {string[]} Array of validation errors (empty = valid)
 */
export function validatePlanData(data) {
  const errors = [];

  if (!data.version) errors.push('Missing version field');
  if (!data.settings) errors.push('Missing settings');
  if (!data.person1) errors.push('Missing person1 data');

  if (data.person1?.dateOfBirth) {
    const dob = new Date(data.person1.dateOfBirth);
    if (isNaN(dob.getTime())) errors.push('Person 1: Invalid date of birth');
  }

  if (data.person2?.dateOfBirth) {
    const dob = new Date(data.person2.dateOfBirth);
    if (isNaN(dob.getTime()) && data.person2.dateOfBirth !== '') {
      errors.push('Person 2: Invalid date of birth');
    }
  }

  // Validate retirement ages
  if (data.person1?.retirementAge && (data.person1.retirementAge < 30 || data.person1.retirementAge > 90)) {
    errors.push('Person 1: Retirement age must be between 30 and 90');
  }

  return errors;
}
