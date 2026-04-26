/**
 * Canadian Tax Constants — 2026 Baseline
 * All tax brackets, rates, limits, and government benefit parameters.
 * Centralized here for easy annual updates.
 */

export const TAX_YEAR = 2026;

// ─── Federal Tax Brackets (2026) ───────────────────────────────────────────────
export const FEDERAL_BRACKETS = [
  { min: 0,      max: 58523,   rate: 0.14   },
  { min: 58523,  max: 117045,  rate: 0.205  },
  { min: 117045, max: 181440,  rate: 0.26   },
  { min: 181440, max: 258482,  rate: 0.29   },
  { min: 258482, max: Infinity, rate: 0.33  },
];

export const FEDERAL_BPA = 16452; // Basic Personal Amount 2026

// ─── Provincial Tax Brackets (2026) ────────────────────────────────────────────
export const PROVINCIAL_BRACKETS = {
  AB: {
    name: "Alberta",
    bpa: 22323,
    brackets: [
      { min: 0,      max: 148269,  rate: 0.10 },
      { min: 148269, max: 177922,  rate: 0.12 },
      { min: 177922, max: 237230,  rate: 0.13 },
      { min: 237230, max: 355845,  rate: 0.14 },
      { min: 355845, max: Infinity, rate: 0.15 },
    ],
  },
  BC: {
    name: "British Columbia",
    bpa: 12932,
    brackets: [
      { min: 0,      max: 50363,   rate: 0.0506 },
      { min: 50363,  max: 100728,  rate: 0.077  },
      { min: 100728, max: 115648,  rate: 0.105  },
      { min: 115648, max: 140430,  rate: 0.1229 },
      { min: 140430, max: 190405,  rate: 0.147  },
      { min: 190405, max: 265545,  rate: 0.168  },
      { min: 265545, max: Infinity, rate: 0.205 },
    ],
  },
  MB: {
    name: "Manitoba",
    bpa: 15780,
    brackets: [
      { min: 0,      max: 47000,   rate: 0.108  },
      { min: 47000,  max: 100000,  rate: 0.1275 },
      { min: 100000, max: Infinity, rate: 0.174 },
    ],
  },
  NB: {
    name: "New Brunswick",
    bpa: 13044,
    brackets: [
      { min: 0,      max: 52333,   rate: 0.094  },
      { min: 52333,  max: 104666,  rate: 0.14   },
      { min: 104666, max: 193861,  rate: 0.16   },
      { min: 193861, max: Infinity, rate: 0.195 },
    ],
  },
  NL: {
    name: "Newfoundland and Labrador",
    bpa: 10818,
    brackets: [
      { min: 0,      max: 44678,   rate: 0.087  },
      { min: 44678,  max: 89354,   rate: 0.145  },
      { min: 89354,  max: 159528,  rate: 0.158  },
      { min: 159528, max: 223340,  rate: 0.178  },
      { min: 223340, max: 285319,  rate: 0.198  },
      { min: 285319, max: 570638,  rate: 0.208  },
      { min: 570638, max: 1141275, rate: 0.213  },
      { min: 1141275, max: Infinity, rate: 0.218 },
    ],
  },
  NS: {
    name: "Nova Scotia",
    bpa: 8481,
    brackets: [
      { min: 0,      max: 30995,   rate: 0.0879 },
      { min: 30995,  max: 61991,   rate: 0.1495 },
      { min: 61991,  max: 97417,   rate: 0.1667 },
      { min: 97417,  max: 157124,  rate: 0.175  },
      { min: 157124, max: Infinity, rate: 0.21  },
    ],
  },
  NT: {
    name: "Northwest Territories",
    bpa: 17373,
    brackets: [
      { min: 0,      max: 50597,   rate: 0.059  },
      { min: 50597,  max: 101198,  rate: 0.086  },
      { min: 101198, max: 164525,  rate: 0.122  },
      { min: 164525, max: Infinity, rate: 0.1405 },
    ],
  },
  NU: {
    name: "Nunavut",
    bpa: 18767,
    brackets: [
      { min: 0,      max: 54707,   rate: 0.04   },
      { min: 54707,  max: 109413,  rate: 0.07   },
      { min: 109413, max: 177882,  rate: 0.09   },
      { min: 177882, max: Infinity, rate: 0.115 },
    ],
  },
  ON: {
    name: "Ontario",
    bpa: 11865,
    brackets: [
      { min: 0,      max: 53891,   rate: 0.0505 },
      { min: 53891,  max: 107785,  rate: 0.0915 },
      { min: 107785, max: 150000,  rate: 0.1116 },
      { min: 150000, max: 220000,  rate: 0.1216 },
      { min: 220000, max: Infinity, rate: 0.1316 },
    ],
    // Ontario surtax
    surtax: {
      threshold1: 5315,
      rate1: 0.20,
      threshold2: 6802,
      rate2: 0.36,
    },
  },
  PE: {
    name: "Prince Edward Island",
    bpa: 13500,
    brackets: [
      { min: 0,      max: 33328,   rate: 0.095  },
      { min: 33328,  max: 64656,   rate: 0.1347 },
      { min: 64656,  max: 105000,  rate: 0.166  },
      { min: 105000, max: 140000,  rate: 0.1762 },
      { min: 140000, max: Infinity, rate: 0.19  },
    ],
  },
  QC: {
    name: "Quebec",
    bpa: 18571,
    brackets: [
      { min: 0,      max: 54345,   rate: 0.14   },
      { min: 54345,  max: 108680,  rate: 0.19   },
      { min: 108680, max: 132245,  rate: 0.24   },
      { min: 132245, max: Infinity, rate: 0.2575 },
    ],
    // Quebec gets a 16.5% federal tax abatement
    federalAbatement: 0.165,
  },
  SK: {
    name: "Saskatchewan",
    bpa: 18491,
    brackets: [
      { min: 0,      max: 54532,   rate: 0.105  },
      { min: 54532,  max: 155805,  rate: 0.125  },
      { min: 155805, max: Infinity, rate: 0.145 },
    ],
  },
  YT: {
    name: "Yukon",
    bpa: 16452,
    brackets: [
      { min: 0,      max: 58523,   rate: 0.064  },
      { min: 58523,  max: 117045,  rate: 0.09   },
      { min: 117045, max: 181440,  rate: 0.109  },
      { min: 181440, max: 258482,  rate: 0.128  },
      { min: 258482, max: 500000,  rate: 0.15   },
      { min: 500000, max: Infinity, rate: 0.15  },
    ],
  },
};

// Sorted province list for dropdown
export const PROVINCE_LIST = Object.entries(PROVINCIAL_BRACKETS)
  .map(([code, data]) => ({ code, name: data.name }))
  .sort((a, b) => a.name.localeCompare(b.name));

// ─── RRSP / TFSA Limits ───────────────────────────────────────────────────────
export const RRSP_LIMIT_2026 = 33810;
export const RRSP_CONTRIBUTION_RATE = 0.18; // 18% of prior year earned income
export const RRSP_RRIF_CONVERSION_AGE = 71;

export const TFSA_ANNUAL_LIMIT_2026 = 7000;
export const TFSA_CUMULATIVE_SINCE_2009 = 109000; // Max cumulative if eligible since 2009

// TFSA annual limits history (for room calculation)
export const TFSA_ANNUAL_LIMITS = {
  2009: 5000, 2010: 5000, 2011: 5000, 2012: 5000, 2013: 5500,
  2014: 5500, 2015: 10000, 2016: 5500, 2017: 5500, 2018: 5500,
  2019: 6000, 2020: 6000, 2021: 6000, 2022: 6000, 2023: 6500,
  2024: 7000, 2025: 7000, 2026: 7000,
};

// ─── RRIF Minimum Withdrawal Percentages ──────────────────────────────────────
// For ages under 71: 1 / (90 - age)
// For ages 71+: prescribed percentages
export const RRIF_MIN_WITHDRAWAL = {
  // Under 71 — computed as 1/(90-age), but we store them for reference
  54: 0.0278, 55: 0.0286, 56: 0.0294, 57: 0.0303, 58: 0.0313,
  59: 0.0323, 60: 0.0333, 61: 0.0345, 62: 0.0357, 63: 0.0370,
  64: 0.0385, 65: 0.0400, 66: 0.0417, 67: 0.0435, 68: 0.0455,
  69: 0.0476, 70: 0.0500,
  // 71+ — prescribed percentages
  71: 0.0528, 72: 0.0540, 73: 0.0553, 74: 0.0567,
  75: 0.0582, 76: 0.0598, 77: 0.0617, 78: 0.0636,
  79: 0.0658, 80: 0.0682, 81: 0.0708, 82: 0.0738,
  83: 0.0771, 84: 0.0808, 85: 0.0851, 86: 0.0899,
  87: 0.0955, 88: 0.1021, 89: 0.1099, 90: 0.1192,
  91: 0.1306, 92: 0.1449, 93: 0.1634, 94: 0.1879,
  95: 0.2000, // 95+ is 20%
};

// Helper to get RRIF min % for any age
export function getRRIFMinPercent(age) {
  if (age < 54) return 0;
  if (age >= 95) return 0.20;
  return RRIF_MIN_WITHDRAWAL[age] || (1 / (90 - age));
}

// ─── RRSP Withholding Tax ─────────────────────────────────────────────────────
export const RRSP_WITHHOLDING_TAX = [
  { min: 0,     max: 5000,     rate: 0.10 },
  { min: 5000,  max: 15000,    rate: 0.20 },
  { min: 15000, max: Infinity,  rate: 0.30 },
];

// ─── CPP Constants ────────────────────────────────────────────────────────────
export const CPP = {
  maxMonthlyAt65_2026: 1507.65,
  earlyReductionPerMonth: 0.006,   // 0.6% per month before 65
  lateIncreasePerMonth: 0.007,     // 0.7% per month after 65
  earliestAge: 60,
  standardAge: 65,
  latestAge: 70,
  maxEarlyReduction: 0.36,        // 36% if start at 60
  maxLateIncrease: 0.42,          // 42% if start at 70
};

// ─── OAS Constants ────────────────────────────────────────────────────────────
export const OAS = {
  maxMonthly65to74_2026: 743.05,
  maxMonthly75plus_2026: 817.36,
  deferralIncreasePerMonth: 0.006,  // 0.6% per month deferred past 65
  maxDeferralIncrease: 0.36,        // 36% if defer to 70
  eligibilityAge: 65,
  maxDeferralAge: 70,
  fullResidencyYears: 40,           // 40 years for full OAS
  minimumResidencyYears: 10,        // Minimum to qualify
  // Clawback (recovery tax) for July 2026 – June 2027 (based on 2025 income)
  clawbackThreshold: 93454,
  clawbackRate: 0.15,               // 15 cents per dollar above threshold
  fullClawback65to74: 152062,
  fullClawback75plus: 157923,
  enhancement75PlusRate: 1.10,      // 10% increase at 75
};

// ─── Capital Gains ────────────────────────────────────────────────────────────
export const CAPITAL_GAINS_INCLUSION_RATE = 0.50;

// ─── Dividend Tax Treatment ───────────────────────────────────────────────────
export const DIVIDENDS = {
  eligible: {
    grossUp: 0.38,
    federalDTC: 0.150198, // % of grossed-up amount
  },
  nonEligible: {
    grossUp: 0.15,
    federalDTC: 0.090301,
  },
};

// Provincial dividend tax credit rates (% of grossed-up amount)
export const PROVINCIAL_DTC = {
  AB: { eligible: 0.0812,  nonEligible: 0.0218 },
  BC: { eligible: 0.12,    nonEligible: 0.0196 },
  MB: { eligible: 0.08,    nonEligible: 0.007  },
  NB: { eligible: 0.14,    nonEligible: 0.0275 },
  NL: { eligible: 0.063,   nonEligible: 0.032  },
  NS: { eligible: 0.0885,  nonEligible: 0.0299 },
  NT: { eligible: 0.115,   nonEligible: 0.06   },
  NU: { eligible: 0.0551,  nonEligible: 0.0261 },
  ON: { eligible: 0.10,    nonEligible: 0.029863 },
  PE: { eligible: 0.105,   nonEligible: 0.028  },
  QC: { eligible: 0.117,   nonEligible: 0.0342 },
  SK: { eligible: 0.11,    nonEligible: 0.02105 },
  YT: { eligible: 0.1512,  nonEligible: 0.0067 },
};

// ─── Pension Income Credit ────────────────────────────────────────────────────
export const PENSION_INCOME_CREDIT_AMOUNT = 2000; // Federal pension income amount
export const PENSION_INCOME_CREDIT_RATE = 0.15;   // 15% non-refundable credit

// ─── Pension Income Splitting ─────────────────────────────────────────────────
export const PENSION_SPLITTING_MAX_PERCENT = 0.50; // Up to 50%
export const PENSION_SPLITTING_MIN_AGE_RRIF = 65;  // Must be 65+ for RRIF/RRSP annuity income

// ─── Age Credits ──────────────────────────────────────────────────────────────
export const AGE_CREDIT = {
  federalAmount: 9028,
  federalRate: 0.15,
  incomeThreshold: 44325, // Clawback starts here
  clawbackRate: 0.15,     // 15% of net income over threshold
  minimumAge: 65,
};

// ─── Default Assumptions ──────────────────────────────────────────────────────
export const DEFAULTS = {
  inflationRate: 0.02,
  nominalReturnRRSP: 0.06,
  nominalReturnTFSA: 0.06,
  nominalReturnNonReg: 0.05,
  realReturnRate: 0.04,
  wageGrowthRate: 0.02,
  retirementAge: 65,
  projectionEndAge: 95,
  targetRetirementSpending: 60000,
  province: "ON",
  rentIncreaseRate: 0.02,
  propertyAppreciationRate: 0.03,
};

// ─── JSON Schema Version ─────────────────────────────────────────────────────
export const SCHEMA_VERSION = "1.0.0";
