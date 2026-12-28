/**
 * Canadian Tax Constants — 2026 Baseline (CRA & Provincial Official Parameters)
 * Single source of truth for tax brackets, credits, CPP/OAS, RRSP/RRIF/TFSA limits,
 * and methodology citations.
 */

export const TAX_YEAR = 2026;

// ─── Federal Tax Brackets & Credits (2026, Bill C-4 14% Lowest Rate) ──────────
export const FEDERAL_BRACKETS = [
  { min: 0,      max: 58523,    rate: 0.14  },
  { min: 58523,  max: 117045,   rate: 0.205 },
  { min: 117045, max: 181440,   rate: 0.26  },
  { min: 181440, max: 258482,   rate: 0.29  },
  { min: 258482, max: Infinity, rate: 0.33  },
];

// Non-refundable federal tax credit rate equals the lowest federal tax bracket (14% in 2026)
export const FEDERAL_CREDIT_RATE = 0.14;

// Federal Canada Employment Amount (Line 31260 — 2026, indexed to CPI)
export const CANADA_EMPLOYMENT_AMOUNT_2026 = 1501;

// Federal Basic Personal Amount (2026) — phases down between 4th & 5th brackets
export const FEDERAL_BPA = 16452;
export const FEDERAL_BPA_CONFIG = {
  max: 16452,
  min: 14829,
  phaseOutStart: 181440,
  phaseOutEnd: 258482,
};

// ─── Provincial & Territorial Tax Brackets & Credits (2026) ───────────────────
export const PROVINCIAL_BRACKETS = {
  AB: {
    name: "Alberta",
    bpa: 22769, // 2026 official (2.0% indexed)
    ageCredit: { amount: 6345, threshold: 47234, clawbackRate: 0.15 },
    pensionCredit: { amount: 1753, indexed: true },
    brackets: [
      { min: 0,      max: 61200,    rate: 0.08 },
      { min: 61200,  max: 154259,   rate: 0.10 },
      { min: 154259, max: 185111,   rate: 0.12 },
      { min: 185111, max: 246813,   rate: 0.13 },
      { min: 246813, max: 370220,   rate: 0.14 },
      { min: 370220, max: Infinity, rate: 0.15 },
    ],
  },
  BC: {
    name: "British Columbia",
    bpa: 13216, // 2026 official (BC Budget 2026)
    ageCredit: { amount: 5927, threshold: 44119, clawbackRate: 0.15 },
    pensionCredit: { amount: 1000, indexed: false },
    brackets: [
      { min: 0,      max: 50363,    rate: 0.056  }, // BC Budget 2026: 5.06% -> 5.60%
      { min: 50363,  max: 100728,   rate: 0.077  },
      { min: 100728, max: 115648,   rate: 0.105  },
      { min: 115648, max: 140430,   rate: 0.1229 },
      { min: 140430, max: 190405,   rate: 0.147  },
      { min: 190405, max: 265545,   rate: 0.168  },
      { min: 265545, max: Infinity, rate: 0.205  },
    ],
  },
  MB: {
    name: "Manitoba",
    bpa: 15780,
    ageCredit: { amount: 3728, threshold: 27749, clawbackRate: 0.15 },
    pensionCredit: { amount: 1000 },
    brackets: [
      { min: 0,      max: 47000,    rate: 0.108  },
      { min: 47000,  max: 100000,   rate: 0.1275 },
      { min: 100000, max: Infinity, rate: 0.174  },
    ],
  },
  NB: {
    name: "New Brunswick",
    bpa: 13664,
    ageCredit: { amount: 6044, threshold: 45068, clawbackRate: 0.15 },
    pensionCredit: { amount: 1000 },
    brackets: [
      { min: 0,      max: 52333,    rate: 0.094 },
      { min: 52333,  max: 104666,   rate: 0.14  },
      { min: 104666, max: 193861,   rate: 0.16  },
      { min: 193861, max: Infinity, rate: 0.195 },
    ],
  },
  NL: {
    name: "Newfoundland and Labrador",
    bpa: 11188,
    ageCredit: { amount: 7064, threshold: 41893, clawbackRate: 0.15 },
    pensionCredit: { amount: 1000 },
    brackets: [
      { min: 0,       max: 44678,    rate: 0.087 },
      { min: 44678,   max: 89354,    rate: 0.145 },
      { min: 89354,   max: 159528,   rate: 0.158 },
      { min: 159528,  max: 223340,   rate: 0.178 },
      { min: 223340,  max: 285319,   rate: 0.198 },
      { min: 285319,  max: 570638,   rate: 0.208 },
      { min: 570638,  max: 1141275,  rate: 0.213 },
      { min: 1141275, max: Infinity, rate: 0.218 },
    ],
  },
  NS: {
    name: "Nova Scotia",
    bpa: 11932,
    ageCredit: { amount: 5734, threshold: 30828, clawbackRate: 0.15 },
    pensionCredit: { amount: 1173, indexed: true },
    brackets: [
      { min: 0,      max: 30995,    rate: 0.0879 },
      { min: 30995,  max: 61991,    rate: 0.1495 },
      { min: 61991,  max: 97417,    rate: 0.1667 },
      { min: 97417,  max: 157124,   rate: 0.175  },
      { min: 157124, max: Infinity, rate: 0.21   },
    ],
  },
  NT: {
    name: "Northwest Territories",
    bpa: 17842,
    ageCredit: { amount: 8820, threshold: 46432, clawbackRate: 0.15 },
    pensionCredit: { amount: 1000 },
    brackets: [
      { min: 0,      max: 50597,    rate: 0.059  },
      { min: 50597,  max: 101198,   rate: 0.086  },
      { min: 101198, max: 164525,   rate: 0.122  },
      { min: 164525, max: Infinity, rate: 0.1405 },
    ],
  },
  NU: {
    name: "Nunavut",
    bpa: 19659,
    ageCredit: { amount: 12078, threshold: 46432, clawbackRate: 0.15 },
    pensionCredit: { amount: 2000 },
    brackets: [
      { min: 0,      max: 54707,    rate: 0.04  },
      { min: 54707,  max: 109413,   rate: 0.07  },
      { min: 109413, max: 177882,   rate: 0.09  },
      { min: 177882, max: Infinity, rate: 0.115 },
    ],
  },
  ON: {
    name: "Ontario",
    bpa: 12989, // 2026 official Ontario BPA
    ageCredit: { amount: 6342, threshold: 47210, clawbackRate: 0.15 }, // 2026 ON428
    pensionCredit: { amount: 1796, indexed: true }, // 2026 ON428
    brackets: [
      { min: 0,      max: 53891,    rate: 0.0505 },
      { min: 53891,  max: 107785,   rate: 0.0915 },
      { min: 107785, max: 150000,   rate: 0.1116, maxIndexed: false }, // $150k & $220k not indexed in ON
      { min: 150000, max: 220000,   rate: 0.1216, minIndexed: false, maxIndexed: false },
      { min: 220000, max: Infinity, rate: 0.1316, minIndexed: false },
    ],
    // 2026 Ontario Surtax thresholds
    surtax: {
      threshold1: 5818,
      rate1: 0.20,
      threshold2: 7446,
      rate2: 0.36,
    },
    hasHealthPremium: true,
  },
  PE: {
    name: "Prince Edward Island",
    bpa: 15000,
    ageCredit: { amount: 6510, threshold: 36785, clawbackRate: 0.15 },
    pensionCredit: { amount: 1000 },
    brackets: [
      { min: 0,      max: 33328,    rate: 0.095  },
      { min: 33328,  max: 64656,    rate: 0.1347 },
      { min: 64656,  max: 105000,   rate: 0.166,  maxIndexed: false },
      { min: 105000, max: 140000,   rate: 0.1762, minIndexed: false, maxIndexed: false },
      { min: 140000, max: Infinity, rate: 0.19,   minIndexed: false },
    ],
  },
  QC: {
    name: "Quebec",
    bpa: 18952,
    // 2026 Revenu Québec Line 361 (2.05% indexed; combined Age + Retirement phased out by net family income)
    ageCredit: { amount: 3986, threshold: 42955, clawbackRate: 0.1875 },
    pensionCredit: { amount: 3541, indexed: true },
    brackets: [
      { min: 0,      max: 54345,    rate: 0.14   },
      { min: 54345,  max: 108680,   rate: 0.19   },
      { min: 108680, max: 132245,   rate: 0.24   },
      { min: 132245, max: Infinity, rate: 0.2575 },
    ],
    // Quebec residents receive a 16.5% refundable abatement on Basic Federal Tax
    federalAbatement: 0.165,
  },
  SK: {
    name: "Saskatchewan",
    bpa: 19491,
    ageCredit: { amount: 5718, threshold: 44028, clawbackRate: 0.15 },
    pensionCredit: { amount: 1000 },
    brackets: [
      { min: 0,      max: 54532,    rate: 0.105 },
      { min: 54532,  max: 155805,   rate: 0.125 },
      { min: 155805, max: Infinity, rate: 0.145 },
    ],
  },
  YT: {
    name: "Yukon",
    bpa: 16452,
    ageCredit: { amount: 9208, threshold: 46432, clawbackRate: 0.15 },
    pensionCredit: { amount: 2000 },
    hasEmploymentCredit: true,
    brackets: [
      { min: 0,      max: 58523,    rate: 0.064 },
      { min: 58523,  max: 117045,   rate: 0.09  },
      { min: 117045, max: 181440,   rate: 0.109 },
      { min: 181440, max: 500000,   rate: 0.128, maxIndexed: false }, // 12.8% all the way to $500k
      { min: 500000, max: Infinity, rate: 0.15,  minIndexed: false },
    ],
  },
};

export const PROVINCE_LIST = Object.entries(PROVINCIAL_BRACKETS)
  .map(([code, data]) => ({ code, name: data.name }))
  .sort((a, b) => a.name.localeCompare(b.name));

// ─── RRSP / TFSA Limits (2026) ────────────────────────────────────────────────
export const RRSP_LIMIT_2026 = 33810;
export const RRSP_CONTRIBUTION_RATE = 0.18;
export const RRSP_RRIF_CONVERSION_AGE = 71; // Convert by Dec 31 of age 71; mandatory min starts at age 72

export const TFSA_ANNUAL_LIMIT_2026 = 7000;
export const TFSA_UNROUNDED_BASE_2026 = 7184.92; // CRA 2009 $5,000 cumulative unrounded CPI base for 2026
export const TFSA_INDEX_STEP = 500; // CRA rounds indexed TFSA annual limit to nearest $500
export const TFSA_CUMULATIVE_SINCE_2009 = 109000;

export const TFSA_ANNUAL_LIMITS = {
  2009: 5000, 2010: 5000, 2011: 5000, 2012: 5000, 2013: 5500,
  2014: 5500, 2015: 10000, 2016: 5500, 2017: 5500, 2018: 5500,
  2019: 6000, 2020: 6000, 2021: 6000, 2022: 6000, 2023: 6500,
  2024: 7000, 2025: 7000, 2026: 7000,
};

/**
 * Calculate CRA-indexed TFSA annual limit for a future year.
 * CRA indexes base $5,000 (2009) continuously by unrounded CPI (2026 = $7,184.92)
 * and rounds to the nearest $500 (so 2026 = $7,000, 2027 @ ~2% CPI = $7,500).
 */
export function getIndexedTFSALimit(inflationFactor = 1.0) {
  return Math.round((TFSA_UNROUNDED_BASE_2026 * inflationFactor) / TFSA_INDEX_STEP) * TFSA_INDEX_STEP;
}

// ─── RRIF Minimum Withdrawal Percentages (ITA Regulation 7308) ────────────────
// Under age 71: 1 / (90 - age). Age 71+: prescribed CRA percentages.
export const RRIF_MIN_WITHDRAWAL = {
  54: 0.0278, 55: 0.0286, 56: 0.0294, 57: 0.0303, 58: 0.0313,
  59: 0.0323, 60: 0.0333, 61: 0.0345, 62: 0.0357, 63: 0.0370,
  64: 0.0385, 65: 0.0400, 66: 0.0417, 67: 0.0435, 68: 0.0455,
  69: 0.0476, 70: 0.0500,
  71: 0.0528, 72: 0.0540, 73: 0.0553, 74: 0.0567,
  75: 0.0582, 76: 0.0598, 77: 0.0617, 78: 0.0636,
  79: 0.0658, 80: 0.0682, 81: 0.0708, 82: 0.0738,
  83: 0.0771, 84: 0.0808, 85: 0.0851, 86: 0.0899,
  87: 0.0955, 88: 0.1021, 89: 0.1099, 90: 0.1192,
  91: 0.1306, 92: 0.1449, 93: 0.1634, 94: 0.1879,
  95: 0.2000,
};

export function getRRIFMinPercent(age) {
  if (age < 54) return age > 0 ? 1 / (90 - age) : 0;
  if (age >= 95) return 0.20;
  return RRIF_MIN_WITHDRAWAL[age] || (1 / (90 - age));
}

// ─── RRSP Withholding Tax (for reference) ─────────────────────────────────────
export const RRSP_WITHHOLDING_TAX = [
  { min: 0,     max: 5000,     rate: 0.10 },
  { min: 5000,  max: 15000,    rate: 0.20 },
  { min: 15000, max: Infinity, rate: 0.30 },
];

// ─── CPP Constants (2026) ─────────────────────────────────────────────────────
export const CPP = {
  maxMonthlyAt65_2026: 1507.65,    // Official 2026 max monthly CPP at age 65
  earlyReductionPerMonth: 0.006,   // -0.6% per month before 65 (max -36% at 60)
  lateIncreasePerMonth: 0.007,     // +0.7% per month after 65 (max +42% at 70)
  earliestAge: 60,
  standardAge: 65,
  latestAge: 70,
  maxEarlyReduction: 0.36,
  maxLateIncrease: 0.42,
};

// ─── OAS Constants (2026) ─────────────────────────────────────────────────────
export const OAS = {
  maxMonthly65to74_2026: 742.31,   // Q1 2026 official OAS max (indexed quarterly to CPI)
  maxMonthly75plus_2026: 816.54,   // +10% automatic enhancement at age 75
  deferralIncreasePerMonth: 0.006, // +0.6% per month deferred past 65 (max +36% at 70)
  maxDeferralIncrease: 0.36,
  eligibilityAge: 65,
  maxDeferralAge: 70,
  fullResidencyYears: 40,
  minimumResidencyYears: 10,
  // 2026 Tax Year Recovery Tax (Line 23500) threshold
  clawbackThreshold: 95323,
  clawbackRate: 0.15,
  fullClawback65to74: 154708,
  fullClawback75plus: 160647,
  enhancement75PlusRate: 1.10,
};

// ─── Payroll Taxes (CPP & EI — 2026 Official Limits) ──────────────────────────
export const PAYROLL_TAXES = {
  cppYMPE: 74600,
  cppBasicExemption: 3500,
  cppBaseRate: 0.0495,       // Eligible for 14% non-refundable tax credit (Line 30800)
  cppEnhancedRate: 0.0100,   // Tax deduction from net income (Line 22215)
  cppRate: 0.0595,           // Combined Tier-1 employee CPP rate
  cppMaxContribution: 4230.45,
  // CPP2 (Tier-2 Enhancement — 100% tax-deductible on Line 22215)
  cppYAMPE: 85000,
  cpp2Rate: 0.04,
  cpp2MaxContribution: 416.00,
  // EI 2026 limits
  eiMaxInsurableEarnings: 68900,
  eiRate: 0.0163,
  eiMaxPremium: 1123.07,
  // Quebec QPP / QPIP / Reduced EI 2026 limits
  qppBaseRate: 0.0530,
  qppEnhancedRate: 0.0100,
  qcEiRate: 0.0130,
  qpipMaxInsurableEarnings: 103000,
  qpipRate: 0.0043,
};

// ─── Capital Gains & Dividends ────────────────────────────────────────────────
export const CAPITAL_GAINS_INCLUSION_RATE = 0.50;

export const DIVIDENDS = {
  eligible: {
    grossUp: 0.38,
    federalDTC: 0.150198, // % of grossed-up dividend
  },
  nonEligible: {
    grossUp: 0.15,
    federalDTC: 0.090301,
  },
};

export const PROVINCIAL_DTC = {
  AB: { eligible: 0.0812,  nonEligible: 0.0218   },
  BC: { eligible: 0.12,    nonEligible: 0.0196   },
  MB: { eligible: 0.08,    nonEligible: 0.007835 }, // 2026 official
  NB: { eligible: 0.14,    nonEligible: 0.0275   },
  NL: { eligible: 0.063,   nonEligible: 0.032    },
  NS: { eligible: 0.0885,  nonEligible: 0.0150   }, // 2025/2026 official
  NT: { eligible: 0.115,   nonEligible: 0.06     },
  NU: { eligible: 0.0551,  nonEligible: 0.0261   },
  ON: { eligible: 0.10,    nonEligible: 0.029863 },
  PE: { eligible: 0.105,   nonEligible: 0.0130   }, // 2026 official
  QC: { eligible: 0.117,   nonEligible: 0.0342   },
  SK: { eligible: 0.11,    nonEligible: 0.02519  }, // 2026 official
  YT: { eligible: 0.1202,  nonEligible: 0.0067   }, // 2026 official
};

// ─── Federal Pension Income Credit (Line 31400) ───────────────────────────────
export const PENSION_INCOME_CREDIT_AMOUNT = 2000;
export const PENSION_INCOME_CREDIT_RATE = FEDERAL_CREDIT_RATE; // 14% in 2026

// ─── Pension Income Splitting (Form T1032) ────────────────────────────────────
export const PENSION_SPLITTING_MAX_PERCENT = 0.50;
export const PENSION_SPLITTING_MIN_AGE_RRIF = 65;

// ─── Federal Age Credit (Line 30100 — 2026) ───────────────────────────────────
export const AGE_CREDIT = {
  federalAmount: 9208,
  federalRate: FEDERAL_CREDIT_RATE, // 14% in 2026
  incomeThreshold: 46432,
  clawbackRate: 0.15,
  minimumAge: 65,
};

// ─── FP Canada 2026 Projection Assumption Guidelines (Before Fees) ───────────
export const FP_CANADA_2026 = {
  inflation: 2.1,
  cash: 2.4,
  fixedIncome: 3.2,
  canadianEquity: 6.3,
  usEquity: 6.4,
  intlEquity: 6.6,
  emergingEquity: 7.5,
  ympeGrowth: 3.1,
};

/** Exact Fisher Equation helpers */
export function nominalToRealPct(nominalPct, inflationPct) {
  return (((1 + nominalPct / 100) / (1 + inflationPct / 100)) - 1) * 100;
}

export function realToNominalPct(realPct, inflationPct) {
  return (((1 + realPct / 100) * (1 + inflationPct / 100)) - 1) * 100;
}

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

export const SCHEMA_VERSION = "2.0.0";
