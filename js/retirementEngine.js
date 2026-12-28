/**
 * Retirement Projection Engine (v2 — Cash-Flow Conserved, CRA-Grounded)
 *
 * Key guarantees:
 * 1. Includes Spousal RRSP in annuitant's RRSP pool (no vanished balances).
 * 2. Exact CRA RRSP -> RRIF conversion at end of age 71; mandatory minimum starts at age 72.
 * 3. Exact TFSA room tracking (no Year-0 double-counting, CRA $500-rounded inflation indexing,
 *    next-year withdrawal replenishment).
 * 4. Exact marginal-tax RRSP Meltdown (zero cash-flow leakage; inflation-indexed targets;
 *    supports lowest_bracket, oas_threshold, tfsa_only, and custom modes).
 * 5. Optimal Form T1032 Pension Income Splitting (minimizes combined household tax + OAS clawback).
 * 6. Staggered retirement support (works when either spouse retires first).
 * 7. After-Tax Terminal Estate valuation (estimates deemed disposition tax at end of projection).
 * 8. Structured per-year audit object for the interactive Year Audit Drawer.
 */

import {
  calculateCombinedTax,
  optimizePensionSplitting,
  getMeltdownPresets,
} from './taxEngine.js?v=2.15';
import { getGovernmentBenefitsForYear } from './cppOas.js?v=2.15';
import {
  projectRRSP, projectRRIF, projectTFSA, projectNonRegistered,
  shouldConvertToRRIF, convertRRSPtoRRIF, suggestWithdrawalOrder,
  getMaxMidYearWithdrawal,
} from './accounts.js?v=2.15';
import {
  calculateTotalRentalIncome, projectRentalPropertyYear,
  calculateTotalPropertyEquity, calculateTotalPropertyUnrealizedGain,
} from './rentalIncome.js?v=2.15';
import {
  getRRIFMinPercent,
  getIndexedTFSALimit,
  DEFAULTS,
  DIVIDENDS,
  OAS,
  RRSP_LIMIT_2026,
  RRSP_CONTRIBUTION_RATE,
  RRSP_RRIF_CONVERSION_AGE,
  TFSA_ANNUAL_LIMIT_2026,
  TAX_YEAR,
} from './constants.js?v=2.15';

/**
 * Resolve meltdown gross target income (in nominal dollars for the current projection year).
 */
function resolveMeltdownTarget(rrspMeltdown, province, inflationFactor) {
  if (!rrspMeltdown || !rrspMeltdown.enabled || rrspMeltdown.mode === 'off') return null;
  const presets = getMeltdownPresets(province);
  const mode = rrspMeltdown.mode || 'custom';
  if (mode === 'lowest_bracket') return presets.lowestBracket * inflationFactor;
  if (mode === 'oas_threshold') return presets.oasThreshold * inflationFactor;
  if (mode === 'tfsa_only') return 'TFSA_ONLY';
  return (rrspMeltdown.targetIncome || presets.lowestBracket) * inflationFactor;
}

/**
 * Run full year-by-year retirement projection.
 * @param {object} planData
 * @returns {object} { yearByYear, summary }
 */
export function runProjection(planData) {
  const {
    settings = {},
    person1 = {},
    person2 = {},
    rentalProperties = [],
    otherIncome = [],
  } = planData;

  const province = settings.province || DEFAULTS.province;
  const inflationRate = (settings.inflationRate ?? DEFAULTS.inflationRate * 100) / 100;
  const returnMode = settings.returnMode || 'nominal'; // 'nominal' | 'real'
  const toNominalReturn = (pct, defaultDecimal) => {
    const raw = (pct ?? defaultDecimal * 100) / 100;
    return returnMode === 'real' ? ((1 + raw) * (1 + inflationRate) - 1) : raw;
  };
  const projectionEndAge = settings.projectionEndAge || DEFAULTS.projectionEndAge;
  const targetSpending = settings.targetRetirementSpending ?? DEFAULTS.targetRetirementSpending;
  const hasSpouse = Boolean((settings.hasSpouse ?? true) && person2 && person2.dateOfBirth);

  const pensionSplitting = settings.pensionSplitting || { enabled: false, percent: 0.50 };
  const rrspMeltdown = settings.rrspMeltdown || { enabled: false, mode: 'lowest_bracket', targetIncome: 53891 };

  const baseYear = settings.startYear || Math.max(TAX_YEAR, new Date().getFullYear());
  const state = {
    p1: initPersonState(person1, baseYear),
    p2: hasSpouse ? initPersonState(person2, baseYear) : initPersonState(null, baseYear),
    rentalProperties: JSON.parse(JSON.stringify(rentalProperties || [])),
  };

  const yearByYear = [];
  const p1CurrentAge = state.p1.currentAge;
  const p2CurrentAge = hasSpouse ? state.p2.currentAge : 0;
  const maxAge = Math.max(p1CurrentAge, projectionEndAge);
  let lastYearSurvivorBaseInc = null;
  let lastYearSurvivorCalAge = maxAge;

  for (let p1Age = p1CurrentAge; p1Age <= maxAge; p1Age++) {
    const yearsFromNow = p1Age - p1CurrentAge;
    const year = baseYear + yearsFromNow;
    const p2Age = hasSpouse ? p2CurrentAge + yearsFromNow : 0;
    const inflationFactor = Math.pow(1 + inflationRate, yearsFromNow);
    // Year-end balances (Dec 31) have undergone (yearsFromNow + 1) full years of inflation
    const endInflationFactor = Math.pow(1 + inflationRate, yearsFromNow + 1);
    const targetSpendingNominal = targetSpending * inflationFactor;

    const logs = [];
    const logStep = (msg) => logs.push(msg);

    // ── Annual TFSA Room Accrual (Jan 1 of Year 1+) ──────────────────────────
    // Year 0 uses the user's starting tfsaContributionRoom (already includes Year 0's limit).
    // Years 1+ add CRA-indexed annual limit + prior year's TFSA withdrawals.
    const tfsaAnnualNewLimit = getIndexedTFSALimit(inflationFactor);
    const p1TFSARoomStart = state.p1.tfsaRoom;
    const p2TFSARoomStart = state.p2.tfsaRoom;

    let p1AvailableTFSARoom = p1TFSARoomStart;
    let p2AvailableTFSARoom = p2TFSARoomStart;
    if (yearsFromNow > 0) {
      p1AvailableTFSARoom = p1TFSARoomStart + tfsaAnnualNewLimit + state.p1.lastYearTFSAWithdrawal;
      if (hasSpouse) {
        p2AvailableTFSARoom = p2TFSARoomStart + tfsaAnnualNewLimit + state.p2.lastYearTFSAWithdrawal;
      }
    }

    // ── Exact CRA Age Definitions ─────────────────────────────────────────────
    // Calendar age (Dec 31): Age Credit, Line 31400, T1032, CPP 70+ exemption, RRSP 71 conversion/ban.
    // Jan 1 age: CRA statutory RRIF minimum withdrawal factor (ITR Reg. 7308).
    // Mid-year age (p1Age / p2Age): Planning retirement & CPP/OAS timing.
    const p1CalendarAge = state.p1.dobYear ? (year - state.p1.dobYear) : p1Age;
    const p2CalendarAge = (hasSpouse && state.p2.dobYear) ? (year - state.p2.dobYear) : p2Age;
    const p1Jan1Age = state.p1.dobYear
      ? ((state.p1.dobMonth === 1 && state.p1.dobDay === 1) ? p1CalendarAge : p1CalendarAge - 1)
      : p1Age;
    const p2Jan1Age = (hasSpouse && state.p2.dobYear)
      ? ((state.p2.dobMonth === 1 && state.p2.dobDay === 1) ? p2CalendarAge : p2CalendarAge - 1)
      : p2Age;

    const p1Retired = p1Age >= (person1.retirementAge || 65);
    const p2Retired = hasSpouse && p2Age >= (person2.retirementAge || 65);
    const anyRetired = p1Retired || p2Retired;
    const bothRetired = p1Retired && (!hasSpouse || p2Retired);

    const p1Employment = !p1Retired && person1.employmentIncome
      ? Math.round(person1.employmentIncome * Math.pow(1 + ((person1.wageGrowthRate ?? DEFAULTS.wageGrowthRate * 100) / 100), yearsFromNow))
      : 0;
    const p2Employment = (hasSpouse && !p2Retired && person2.employmentIncome)
      ? Math.round(person2.employmentIncome * Math.pow(1 + ((person2.wageGrowthRate ?? DEFAULTS.wageGrowthRate * 100) / 100), yearsFromNow))
      : 0;

    // ── Rental Income (Separate T776 Taxable Net vs. Spendable Pre-Tax Cash Flow) ──
    const rentalResult = calculateTotalRentalIncome(state.rentalProperties);
    const totalRentalTaxable = rentalResult.totalNet;
    const totalRentalCashFlow = rentalResult.totalCashFlow;
    const p1RentalNet = hasSpouse ? totalRentalTaxable / 2 : totalRentalTaxable;
    const p2RentalNet = hasSpouse ? totalRentalTaxable / 2 : 0;

    // ── Other Income (Respecting owner, pension eligibility & optional CPI indexing) ──
    let p1OtherIncome = 0, p2OtherIncome = 0;
    let p1EligiblePension = 0, p2EligiblePension = 0;
    for (const item of otherIncome) {
      if (year >= (item.startYear || 0) && year <= (item.endYear || 9999)) {
        const isIndexed = item.indexedToInflation !== false;
        const amt = (item.annualAmount || 0) * (isIndexed ? inflationFactor : 1);
        const owner = item.person || 'shared';
        const isPension = Boolean(item.isEligiblePension);
        if (owner === 'person1' || !hasSpouse) {
          if (isPension) p1EligiblePension += amt; else p1OtherIncome += amt;
        } else if (owner === 'person2') {
          if (isPension) p2EligiblePension += amt; else p2OtherIncome += amt;
        } else {
          if (isPension) { p1EligiblePension += amt / 2; p2EligiblePension += amt / 2; }
          else { p1OtherIncome += amt / 2; p2OtherIncome += amt / 2; }
        }
      }
    }
    const otherIncomeTotal = p1OtherIncome + p2OtherIncome + p1EligiblePension + p2EligiblePension;

    // ── Government Benefits (CPP & OAS, CPI-indexed) ──────────────────────────
    const p1Benefits = getGovernmentBenefitsForYear(p1Age, {
      cppStartAge: person1.cppStartAge ?? 65,
      cppPercentMax: (person1.cppPercentOfMax ?? 60) / 100,
      oasStartAge: person1.oasStartAge ?? 65,
      oasYearsInCanada: person1.oasYearsInCanada ?? 40,
    });
    p1Benefits.cpp *= inflationFactor;
    p1Benefits.oas *= inflationFactor;

    let p2Benefits = { cpp: 0, oas: 0 };
    if (hasSpouse) {
      p2Benefits = getGovernmentBenefitsForYear(p2Age, {
        cppStartAge: person2.cppStartAge ?? 65,
        cppPercentMax: (person2.cppPercentOfMax ?? 60) / 100,
        oasStartAge: person2.oasStartAge ?? 65,
        oasYearsInCanada: person2.oasYearsInCanada ?? 40,
      });
      p2Benefits.cpp *= inflationFactor;
      p2Benefits.oas *= inflationFactor;
    }

    // Spendable fixed cash inflows use rental preTaxCashFlow (mortgage principal excluded)
    const totalFixedIncome = p1Employment + p2Employment
      + p1Benefits.cpp + p1Benefits.oas + p2Benefits.cpp + p2Benefits.oas
      + totalRentalCashFlow + otherIncomeTotal;

    // ── Mandatory RRIF Minimum Withdrawals (Jan 1 RRIF Balance & Jan 1 Exact Age) ──
    let p1RRIFMin = 0, p2RRIFMin = 0;
    if (state.p1.rrifBalance > 0) {
      const ageForMin = (person1.useSpouseAgeForRRIF && hasSpouse) ? Math.min(p1Jan1Age, p2Jan1Age) : p1Jan1Age;
      p1RRIFMin = Math.round(state.p1.rrifBalance * getRRIFMinPercent(ageForMin) * 100) / 100;
      logStep(`P1 mandatory RRIF minimum: $${Math.round(p1RRIFMin).toLocaleString()} (${(getRRIFMinPercent(ageForMin) * 100).toFixed(2)}% on Jan 1 balance using Jan-1 age ${ageForMin}).`);
    }
    if (hasSpouse && state.p2.rrifBalance > 0) {
      const ageForMin = person2.useSpouseAgeForRRIF ? Math.min(p2Jan1Age, p1Jan1Age) : p2Jan1Age;
      p2RRIFMin = Math.round(state.p2.rrifBalance * getRRIFMinPercent(ageForMin) * 100) / 100;
      logStep(`P2 mandatory RRIF minimum: $${Math.round(p2RRIFMin).toLocaleString()} (${(getRRIFMinPercent(ageForMin) * 100).toFixed(2)}% on Jan 1 balance using Jan-1 age ${ageForMin}).`);
    }

    const p1ReceivingOAS = p1Benefits.oas > 0;
    const p2ReceivingOAS = p2Benefits.oas > 0;
    const oasThresholdNominal = OAS.clawbackThreshold * inflationFactor;

    const p1ReturnRRSP = toNominalReturn(person1.rrspReturnRate, DEFAULTS.nominalReturnRRSP);
    const p1ReturnTFSA = toNominalReturn(person1.tfsaReturnRate, DEFAULTS.nominalReturnTFSA);
    const p1ReturnNonReg = toNominalReturn(person1.nonRegReturnRate, DEFAULTS.nominalReturnNonReg);

    const p2ReturnRRSP = toNominalReturn(person2.rrspReturnRate, DEFAULTS.nominalReturnRRSP);
    const p2ReturnTFSA = toNominalReturn(person2.tfsaReturnRate, DEFAULTS.nominalReturnTFSA);
    const p2ReturnNonReg = toNominalReturn(person2.nonRegReturnRate, DEFAULTS.nominalReturnNonReg);

    // ── Pre-retirement Planned Contributions ──────────────────────────────────
    // Enforce CRA ITA s. 146(2)(b.4): NO personal RRSP contributions after Dec 31 of age 71,
    // and cap deductible RRSP contribution at min(18% earned income, indexed $33,810).
    const rrspAnnualCapNominal = RRSP_LIMIT_2026 * inflationFactor;
    const p1RawRrspC = (!p1Retired && p1CalendarAge <= RRSP_RRIF_CONVERSION_AGE)
      ? Math.min(person1.rrspAnnualContribution || 0, Math.min(p1Employment * RRSP_CONTRIBUTION_RATE, rrspAnnualCapNominal))
      : 0;
    const p2RawRrspC = (hasSpouse && !p2Retired && p2CalendarAge <= RRSP_RRIF_CONVERSION_AGE)
      ? Math.min(person2.rrspAnnualContribution || 0, Math.min(p2Employment * RRSP_CONTRIBUTION_RATE, rrspAnnualCapNominal))
      : 0;
    const plannedWorkingSavings = p1RawRrspC + p2RawRrspC
      + (!p1Retired ? Math.min(person1.tfsaAnnualContribution || 0, Math.max(0, p1AvailableTFSARoom)) + (person1.nonRegAnnualContribution || 0) : 0)
      + ((hasSpouse && !p2Retired) ? Math.min(person2.tfsaAnnualContribution || 0, Math.max(0, p2AvailableTFSARoom)) + (person2.nonRegAnnualContribution || 0) : 0);

    // In a staggered retirement year, pause voluntary savings if working after-tax cash cannot cover both spending & deposits
    const staggeredNeedDrawdown = anyRetired && !bothRetired && (totalFixedIncome * 0.72 < targetSpendingNominal + plannedWorkingSavings);
    const p1WorkingContrib = {
      rrsp: staggeredNeedDrawdown ? 0 : p1RawRrspC,
      tfsa: (p1Retired || staggeredNeedDrawdown) ? 0 : Math.min(person1.tfsaAnnualContribution || 0, Math.max(0, p1AvailableTFSARoom)),
      nonReg: (p1Retired || staggeredNeedDrawdown) ? 0 : (person1.nonRegAnnualContribution || 0),
    };
    const p2WorkingContrib = {
      rrsp: staggeredNeedDrawdown ? 0 : p2RawRrspC,
      tfsa: (!hasSpouse || p2Retired || staggeredNeedDrawdown) ? 0 : Math.min(person2.tfsaAnnualContribution || 0, Math.max(0, p2AvailableTFSARoom)),
      nonReg: (!hasSpouse || p2Retired || staggeredNeedDrawdown) ? 0 : (person2.nonRegAnnualContribution || 0),
    };
    if (!p1Retired && p1CalendarAge > RRSP_RRIF_CONVERSION_AGE && (person1.rrspAnnualContribution || 0) > 0) {
      logStep(`CRA Age-71 Rule: Stopped P1 personal RRSP contribution (prohibited after Dec 31 of year turning 71).`);
    }
    if (hasSpouse && !p2Retired && p2CalendarAge > RRSP_RRIF_CONVERSION_AGE && (person2.rrspAnnualContribution || 0) > 0) {
      logStep(`CRA Age-71 Rule: Stopped P2 personal RRSP contribution (prohibited after Dec 31 of year turning 71).`);
    }
    if (staggeredNeedDrawdown) {
      logStep(`Staggered retirement transition year (one spouse retired, one working): paused voluntary savings contributions so RRSP isn't drawn unnecessarily to fund deposits.`);
    }

    // ── Iterative Exact Tax & Withdrawal Solver ───────────────────────────────
    const maxIterations = 14;
    let iterations = 0;
    let requestedShortfall = anyRetired ? Math.max(0, targetSpendingNominal - totalFixedIncome - p1RRIFMin - p2RRIFMin) : 0;

    let p1Withdrawals = { rrif: p1RRIFMin, rrsp: 0, tfsa: 0, nonReg: 0 };
    let p2Withdrawals = { rrif: p2RRIFMin, rrsp: 0, tfsa: 0, nonReg: 0 };
    let p1MeltdownGross = 0, p2MeltdownGross = 0;
    let p1MeltdownTax = 0, p2MeltdownTax = 0;
    let p1MeltdownToTFSA = 0, p2MeltdownToTFSA = 0;
    let p1MeltdownToNonReg = 0, p2MeltdownToNonReg = 0;
    let p1NonRegToTFSA = 0, p2NonRegToTFSA = 0;
    let p1GiftToP2TFSA = 0, p2GiftToP1TFSA = 0;
    let p1CoverSpouseNonReg = 0, p2CoverSpouseNonReg = 0;
    let p1Tax = null, p2Tax = null;
    let splitInfo = { splitAmount: 0, direction: null, taxSaved: 0 };
    let p1NonRegTmp = null, p2NonRegTmp = null;
    let householdPreTax = 0, householdTax = 0, householdAfterTax = 0, netSpendable = 0, surplus = 0;

    const meltdownTarget = resolveMeltdownTarget(rrspMeltdown, province, inflationFactor);

    // Helper to compute household taxes using Dec 31 calendar ages (CRA statutory rule)
    // and combined Net Family Income for Quebec Line 361 accuracy.
    const computeTaxes = (p1W, p2W, p1NR, p2NR) => {
      const p1Inc = {
        employmentIncome: p1Employment,
        rrspIncome: p1W.rrsp,
        rrifIncome: p1W.rrif,
        pensionIncome: p1EligiblePension,
        rentalIncome: p1RentalNet,
        capitalGains: p1NR.taxableIncome?.capitalGains || 0,
        dividendsEligible: p1NR.taxableIncome?.eligibleDividends || 0,
        dividendsNonEligible: p1NR.taxableIncome?.nonEligibleDividends || 0,
        otherIncome: p1OtherIncome + (p1NR.taxableIncome?.interest || 0),
        oasIncome: p1Benefits.oas,
        cppIncome: p1Benefits.cpp,
        rrspDeduction: p1WorkingContrib.rrsp,
      };
      if (!hasSpouse) {
        return {
          p1Tax: calculateCombinedTax(p1Inc, province, p1CalendarAge, inflationFactor),
          p2Tax: { totalTax: 0, federalTax: 0, provincialTax: 0, ontarioSurtax: 0, ontarioHealthPremium: 0, payrollTaxes: 0, oasClawback: 0, effectiveRate: 0, actualCashIncome: 0, taxableIncome: 0, netIncomeForOAS: 0, afterTaxIncome: 0, marginalRate: { federal: 0, provincial: 0, combined: 0 } },
          splitInfo: { splitAmount: 0, direction: null, taxSaved: 0 },
          p1Inc,
          p2Inc: null,
        };
      }
      const p2Inc = {
        employmentIncome: p2Employment,
        rrspIncome: p2W.rrsp,
        rrifIncome: p2W.rrif,
        pensionIncome: p2EligiblePension,
        rentalIncome: p2RentalNet,
        capitalGains: p2NR.taxableIncome?.capitalGains || 0,
        dividendsEligible: p2NR.taxableIncome?.eligibleDividends || 0,
        dividendsNonEligible: p2NR.taxableIncome?.nonEligibleDividends || 0,
        otherIncome: p2OtherIncome + (p2NR.taxableIncome?.interest || 0),
        oasIncome: p2Benefits.oas,
        cppIncome: p2Benefits.cpp,
        rrspDeduction: p2WorkingContrib.rrsp,
      };
      if (pensionSplitting.enabled) {
        const res = optimizePensionSplitting(
          p1Inc, p2Inc, p1CalendarAge, p2CalendarAge, province, inflationFactor,
          pensionSplitting.percent ?? 0.50
        );
        return {
          p1Tax: res.p1Tax,
          p2Tax: res.p2Tax,
          splitInfo: { splitAmount: res.splitAmount, direction: res.direction, taxSaved: res.taxSaved },
          p1Inc,
          p2Inc,
        };
      }
      let t1 = calculateCombinedTax(p1Inc, province, p1CalendarAge, inflationFactor);
      let t2 = calculateCombinedTax(p2Inc, province, p2CalendarAge, inflationFactor);
      if (province === 'QC') {
        const famNet = t1.taxableIncome + t2.taxableIncome;
        t1 = calculateCombinedTax(p1Inc, province, p1CalendarAge, inflationFactor, { familyNetIncome: famNet });
        t2 = calculateCombinedTax(p2Inc, province, p2CalendarAge, inflationFactor, { familyNetIncome: famNet });
      }
      return {
        p1Tax: t1,
        p2Tax: t2,
        splitInfo: { splitAmount: 0, direction: null, taxSaved: 0 },
        p1Inc,
        p2Inc,
      };
    };

    // Helper: estimate annual Non-Reg taxable passive income (interest + grossed-up dividends) for OAS & bracket planning
    const estNRPassiveForTax = (bal, retRate, alloc = {}) => {
      if (bal <= 0 || retRate <= 0) return 0;
      const rI = alloc.interestPct ?? 0.30;
      const rE = alloc.eligibleDivPct ?? 0.30;
      const rN = alloc.nonEligibleDivPct ?? 0.10;
      const rC = alloc.capitalGainsPct ?? 0.30;
      const sum = rI + rE + rN + rC;
      const norm = sum > 0 ? sum : 1;
      const grossRet = bal * retRate;
      return grossRet * (
        (rI / norm)
        + (rE / norm) * (1 + DIVIDENDS.eligible.grossUp)
        + (rN / norm) * (1 + DIVIDENDS.nonEligible.grossUp)
      );
    };

    // True mid-year withdrawable capacity per account (eliminates Zeno residual tails on depletion years)
    const p1Cap = {
      rrsp: getMaxMidYearWithdrawal(state.p1.rrspBalance, p1WorkingContrib.rrsp, p1ReturnRRSP),
      rrif: getMaxMidYearWithdrawal(state.p1.rrifBalance, 0, p1ReturnRRSP),
      tfsa: getMaxMidYearWithdrawal(state.p1.tfsaBalance, p1WorkingContrib.tfsa, p1ReturnTFSA),
      nonReg: getMaxMidYearWithdrawal(state.p1.nonRegBalance, p1WorkingContrib.nonReg, p1ReturnNonReg),
    };
    const p2Cap = hasSpouse ? {
      rrsp: getMaxMidYearWithdrawal(state.p2.rrspBalance, p2WorkingContrib.rrsp, p2ReturnRRSP),
      rrif: getMaxMidYearWithdrawal(state.p2.rrifBalance, 0, p2ReturnRRSP),
      tfsa: getMaxMidYearWithdrawal(state.p2.tfsaBalance, p2WorkingContrib.tfsa, p2ReturnTFSA),
      nonReg: getMaxMidYearWithdrawal(state.p2.nonRegBalance, p2WorkingContrib.nonReg, p2ReturnNonReg),
    } : { rrsp: 0, rrif: 0, tfsa: 0, nonReg: 0 };

    let lastFinalTaxes = null;

    while (iterations < maxIterations) {
      p1Withdrawals = { rrif: Math.min(p1RRIFMin, p1Cap.rrif), rrsp: 0, tfsa: 0, nonReg: 0 };
      p2Withdrawals = { rrif: Math.min(p2RRIFMin, p2Cap.rrif), rrsp: 0, tfsa: 0, nonReg: 0 };
      p1MeltdownGross = 0; p2MeltdownGross = 0;
      p1MeltdownTax = 0; p2MeltdownTax = 0;
      p1MeltdownToTFSA = 0; p2MeltdownToTFSA = 0;
      p1MeltdownToNonReg = 0; p2MeltdownToNonReg = 0;
      p1NonRegToTFSA = 0; p2NonRegToTFSA = 0;
      p1GiftToP2TFSA = 0; p2GiftToP1TFSA = 0;
      p1CoverSpouseNonReg = 0; p2CoverSpouseNonReg = 0;

      // 1) Base spending withdrawals — 3-Tier Household Tax-Efficient Waterfall
      if (anyRetired && requestedShortfall > 0) {
        const p1NRPassiveEst = estNRPassiveForTax(state.p1.nonRegBalance, p1ReturnNonReg, person1.nonRegAllocation);
        const p2NRPassiveEst = hasSpouse ? estNRPassiveForTax(state.p2.nonRegBalance, p2ReturnNonReg, person2.nonRegAllocation) : 0;

        // Include grossed-up Non-Reg passive income in taxable baseline so OAS clawback headroom is accurate!
        const p1FixedTaxable = p1Employment + p1Benefits.cpp + p1Benefits.oas + p1RentalNet + p1OtherIncome + p1EligiblePension + p1NRPassiveEst;
        const p2FixedTaxable = p2Employment + p2Benefits.cpp + p2Benefits.oas + p2RentalNet + p2OtherIncome + p2EligiblePension + p2NRPassiveEst;

        let p1Share = 0, p2Share = 0;
        if (hasSpouse) {
          const p1Base = p1FixedTaxable + p1RRIFMin;
          const p2Base = p2FixedTaxable + p2RRIFMin;
          const targetEach = (p1Base + p2Base + requestedShortfall) / 2;
          p1Share = Math.min(requestedShortfall, Math.max(0, targetEach - p1Base));
          p2Share = Math.max(0, requestedShortfall - p1Share);
        } else {
          p1Share = requestedShortfall;
        }

        // Pre-OAS bracket cap prevents early retirees from drawing RRSP into 43%+ brackets while Non-Reg sits idle
        const tier1Opts = { includeTFSA: false, allowAboveClawbackRRSP: false, preOasRrspCap: oasThresholdNominal };

        // Tier 1a: Each spouse covers their equalized share from taxable accounts (RRIF/RRSP + Non-Reg)
        if (p1Share > 0 || p1RRIFMin > 0) {
          p1Withdrawals = suggestWithdrawalOrder(
            p1Share + p1RRIFMin, p1Cap, p1FixedTaxable, p1RRIFMin, p1ReceivingOAS, oasThresholdNominal, tier1Opts
          );
        }
        const p1Tier1Provided = p1Withdrawals.rrif + p1Withdrawals.rrsp + p1Withdrawals.nonReg;
        let p1Unmet = Math.max(0, (p1Share + p1RRIFMin) - p1Tier1Provided);

        let p2Unmet = 0;
        if (hasSpouse && (p2Share > 0 || p2RRIFMin > 0 || p1Unmet > 0)) {
          p2Withdrawals = suggestWithdrawalOrder(
            p2Share + p2RRIFMin + p1Unmet, p2Cap, p2FixedTaxable, p2RRIFMin, p2ReceivingOAS, oasThresholdNominal, tier1Opts
          );
          const p2Tier1Provided = p2Withdrawals.rrif + p2Withdrawals.rrsp + p2Withdrawals.nonReg;
          if (p1Unmet > 0 && p2Tier1Provided > p2Share + p2RRIFMin) {
            p2CoverSpouseNonReg = Math.min(p2Withdrawals.nonReg, p2Tier1Provided - (p2Share + p2RRIFMin));
          }
          p2Unmet = Math.max(0, (p2Share + p2RRIFMin + p1Unmet) - p2Tier1Provided);
          p1Unmet = 0;

          // Tier 1b: Cross-spouse taxable fallback — exhaust BOTH spouses' Non-Reg before touching TFSA
          if (p2Unmet > 0) {
            const p1Extra = suggestWithdrawalOrder(
              p2Unmet,
              {
                rrsp: Math.max(0, p1Cap.rrsp - p1Withdrawals.rrsp),
                rrif: Math.max(0, p1Cap.rrif - p1Withdrawals.rrif),
                tfsa: 0,
                nonReg: Math.max(0, p1Cap.nonReg - p1Withdrawals.nonReg),
              },
              p1FixedTaxable + p1Withdrawals.rrsp + p1Withdrawals.rrif,
              0, p1ReceivingOAS, oasThresholdNominal, tier1Opts
            );
            p1Withdrawals.rrif += p1Extra.rrif;
            p1Withdrawals.rrsp += p1Extra.rrsp;
            p1Withdrawals.nonReg += p1Extra.nonReg;
            p1CoverSpouseNonReg = p1Extra.nonReg;
            p2Unmet = Math.max(0, p2Unmet - (p1Extra.rrif + p1Extra.rrsp + p1Extra.nonReg));
          }
        }

        // Tier 2: Household Tax-Free TFSA Pool (only after BOTH spouses' Non-Reg & pre-clawback RRSP are used)
        let remAfterTaxable = p1Unmet + p2Unmet;
        if (remAfterTaxable > 0.01) {
          if (hasSpouse) {
            const p1TfsaAvail = Math.max(0, p1Cap.tfsa - p1Withdrawals.tfsa);
            const p2TfsaAvail = Math.max(0, p2Cap.tfsa - p2Withdrawals.tfsa);
            const half = remAfterTaxable / 2;
            const d1 = Math.min(half, p1TfsaAvail);
            const d2 = Math.min(remAfterTaxable - d1, p2TfsaAvail);
            const d1Extra = Math.min(remAfterTaxable - d1 - d2, Math.max(0, p1TfsaAvail - d1));
            p1Withdrawals.tfsa += d1 + d1Extra;
            p2Withdrawals.tfsa += d2;
            remAfterTaxable = Math.max(0, remAfterTaxable - d1 - d2 - d1Extra);
          } else {
            const d1 = Math.min(remAfterTaxable, Math.max(0, p1Cap.tfsa - p1Withdrawals.tfsa));
            p1Withdrawals.tfsa += d1;
            remAfterTaxable = Math.max(0, remAfterTaxable - d1);
          }
        }

        // Tier 3: Last-resort RRIF / RRSP above OAS clawback or pre-OAS bracket cap (if TFSA is also exhausted)
        if (remAfterTaxable > 0.01) {
          const pullReg = (capP, wP, need) => {
            let left = need;
            const rrifAvail = Math.max(0, capP.rrif - wP.rrif);
            if (rrifAvail > 0 && left > 0) {
              const take = Math.min(left, rrifAvail);
              wP.rrif += take;
              left -= take;
            }
            const rrspAvail = Math.max(0, capP.rrsp - wP.rrsp);
            if (rrspAvail > 0 && left > 0) {
              const take = Math.min(left, rrspAvail);
              wP.rrsp += take;
              left -= take;
            }
            return need - left;
          };
          if (hasSpouse) {
            const half = remAfterTaxable / 2;
            const g1 = pullReg(p1Cap, p1Withdrawals, half);
            const g2 = pullReg(p2Cap, p2Withdrawals, remAfterTaxable - g1);
            const g1b = pullReg(p1Cap, p1Withdrawals, remAfterTaxable - g1 - g2);
            remAfterTaxable = Math.max(0, remAfterTaxable - g1 - g2 - g1b);
          } else {
            const g1 = pullReg(p1Cap, p1Withdrawals, remAfterTaxable);
            remAfterTaxable = Math.max(0, remAfterTaxable - g1);
          }
        }
      }

      // 1b) Annual Non-Registered -> TFSA Automatic Top-Up + Spousal TFSA Gifting (ITA s. 74.5(12)(c))
      const p1RoomLeftForNR = Math.max(0, p1AvailableTFSARoom - p1WorkingContrib.tfsa);
      const p2RoomLeftForNR = hasSpouse ? Math.max(0, p2AvailableTFSARoom - p2WorkingContrib.tfsa) : 0;
      let p1NRRem = Math.max(0, state.p1.nonRegBalance - p1Withdrawals.nonReg);
      let p2NRRem = hasSpouse ? Math.max(0, state.p2.nonRegBalance - p2Withdrawals.nonReg) : 0;
      let p1OwnNRToTFSA = 0, p2OwnNRToTFSA = 0;

      if (anyRetired) {
        const p1TargetFill = Math.min(p1RoomLeftForNR, tfsaAnnualNewLimit);
        const p2TargetFill = hasSpouse ? Math.min(p2RoomLeftForNR, tfsaAnnualNewLimit) : 0;

        p1OwnNRToTFSA = Math.min(p1TargetFill, p1NRRem);
        p1NRRem = Math.max(0, p1NRRem - p1OwnNRToTFSA);

        if (hasSpouse) {
          p2OwnNRToTFSA = Math.min(p2TargetFill, p2NRRem);
          p2NRRem = Math.max(0, p2NRRem - p2OwnNRToTFSA);

          const p2RemainingNeed = Math.max(0, p2TargetFill - p2OwnNRToTFSA);
          if (p2RemainingNeed > 0 && p1NRRem > 0) {
            p1GiftToP2TFSA = Math.min(p2RemainingNeed, p1NRRem);
            p1NRRem = Math.max(0, p1NRRem - p1GiftToP2TFSA);
          }

          const p1RemainingNeed = Math.max(0, p1TargetFill - p1OwnNRToTFSA);
          if (p1RemainingNeed > 0 && p2NRRem > 0) {
            p2GiftToP1TFSA = Math.min(p1RemainingNeed, p2NRRem);
            p2NRRem = Math.max(0, p2NRRem - p2GiftToP1TFSA);
          }
        }
      }

      p1NonRegToTFSA = p1OwnNRToTFSA + p2GiftToP1TFSA;
      p2NonRegToTFSA = p2OwnNRToTFSA + p1GiftToP2TFSA;
      const p1NonRegSoldForTFSA = p1OwnNRToTFSA + p1GiftToP2TFSA;
      const p2NonRegSoldForTFSA = p2OwnNRToTFSA + p2GiftToP1TFSA;

      const p1BaseNonReg = projectNonRegistered(
        state.p1.nonRegBalance, state.p1.nonRegACB,
        p1WorkingContrib.nonReg, p1Withdrawals.nonReg + p1NonRegSoldForTFSA,
        p1ReturnNonReg, person1.nonRegAllocation || {}
      );
      const p2BaseNonReg = hasSpouse
        ? projectNonRegistered(
            state.p2.nonRegBalance, state.p2.nonRegACB,
            p2WorkingContrib.nonReg, p2Withdrawals.nonReg + p2NonRegSoldForTFSA,
            p2ReturnNonReg, person2.nonRegAllocation || {}
          )
        : { newBalance: 0, newACB: 0, growth: 0, withdrawal: 0, taxableIncome: {} };

      const baseTaxes = computeTaxes(p1Withdrawals, p2Withdrawals, p1BaseNonReg, p2BaseNonReg);

      // 2) RRSP Meltdown Strategy (exact marginal tax computation -> zero cash-flow leakage!)
      // Supports staggered retirement (each retired spouse independently) and age 65-71 pre-clawback window!
      const p1MeltTFSARoom = Math.max(0, p1AvailableTFSARoom - p1WorkingContrib.tfsa - p1NonRegToTFSA);
      const p2MeltTFSARoom = hasSpouse ? Math.max(0, p2AvailableTFSARoom - p2WorkingContrib.tfsa - p2NonRegToTFSA) : 0;

      if (meltdownTarget !== null && anyRetired) {
        const calcPersonMeltdown = (isRetired, receivingOAS, rrspAvail, baseTaxObj, availTFSARoom, baseIncObj, calAge) => {
          if (!isRetired || rrspAvail <= 0) return 0;
          // If receiving OAS, keep a small safety cushion below OAS line so mid-year spillover
          // dividends into Non-Reg never nudge net income over the 15% clawback cliff.
          const oasSafeCap = Math.max(0, oasThresholdNominal - 250 * inflationFactor);
          const oasHeadroom = receivingOAS ? Math.max(0, oasSafeCap - baseTaxObj.netIncomeForOAS) : Infinity;
          if (oasHeadroom <= 1) return 0;

          if (meltdownTarget === 'TFSA_ONLY') {
            const targetFill = Math.min(availTFSARoom, tfsaAnnualNewLimit);
            if (targetFill <= 0) return 0;
            // Exact 4-step iterative solver so 0% BPA zone withdraws exact targetFill with $0 spillover!
            let grossGuess = Math.min(rrspAvail, oasHeadroom, targetFill);
            for (let k = 0; k < 4; k++) {
              const testTax = calculateCombinedTax(
                { ...baseIncObj, rrspIncome: (baseIncObj.rrspIncome || 0) + grossGuess },
                province, calAge, inflationFactor
              );
              const taxDelta = Math.max(0, testTax.totalTax - baseTaxObj.totalTax);
              const net = grossGuess - taxDelta;
              const diff = targetFill - net;
              if (Math.abs(diff) < 5) break;
              const effM = Math.min(0.55, Math.max(0, testTax.marginalRate?.combined || 0));
              grossGuess = Math.min(rrspAvail, oasHeadroom, Math.max(0, grossGuess + diff / Math.max(0.45, 1 - effM)));
            }
            return grossGuess;
          }
          const effectiveCap = receivingOAS ? Math.min(meltdownTarget, oasSafeCap) : meltdownTarget;
          const roomToTarget = Math.max(0, effectiveCap - baseTaxObj.netIncomeForOAS);
          return Math.min(rrspAvail, roomToTarget);
        };

        p1MeltdownGross = calcPersonMeltdown(
          p1Retired, p1ReceivingOAS,
          Math.max(0, state.p1.rrspBalance - p1Withdrawals.rrsp),
          baseTaxes.p1Tax, p1MeltTFSARoom, baseTaxes.p1Inc, p1CalendarAge
        );
        if (hasSpouse) {
          p2MeltdownGross = calcPersonMeltdown(
            p2Retired, p2ReceivingOAS,
            Math.max(0, state.p2.rrspBalance - p2Withdrawals.rrsp),
            baseTaxes.p2Tax, p2MeltTFSARoom, baseTaxes.p2Inc, p2CalendarAge
          );
        }

        if (p1MeltdownGross > 0 || p2MeltdownGross > 0) {
          const p1WithMeltdown = { ...p1Withdrawals, rrsp: p1Withdrawals.rrsp + p1MeltdownGross };
          const p2WithMeltdown = { ...p2Withdrawals, rrsp: p2Withdrawals.rrsp + p2MeltdownGross };

          // Exact household marginal tax caused by meltdown withdrawals (strictly conserved even under T1032)
          const meltdownTaxes = computeTaxes(p1WithMeltdown, p2WithMeltdown, p1BaseNonReg, p2BaseNonReg);
          const hhBaseTax = baseTaxes.p1Tax.totalTax + baseTaxes.p2Tax.totalTax;
          const hhMeltTax = Math.max(0, (meltdownTaxes.p1Tax.totalTax + meltdownTaxes.p2Tax.totalTax) - hhBaseTax);

          const rawP1Delta = Math.max(0, meltdownTaxes.p1Tax.totalTax - baseTaxes.p1Tax.totalTax);
          const rawP2Delta = Math.max(0, meltdownTaxes.p2Tax.totalTax - baseTaxes.p2Tax.totalTax);
          const rawSum = rawP1Delta + rawP2Delta;
          if (rawSum > 0) {
            p1MeltdownTax = hhMeltTax * (rawP1Delta / rawSum);
            p2MeltdownTax = hhMeltTax * (rawP2Delta / rawSum);
          } else {
            p1MeltdownTax = 0;
            p2MeltdownTax = 0;
          }

          const p1MeltdownNet = Math.max(0, p1MeltdownGross - p1MeltdownTax);
          const p2MeltdownNet = Math.max(0, p2MeltdownGross - p2MeltdownTax);

          p1MeltdownToTFSA = Math.min(p1MeltdownNet, Math.max(0, p1MeltTFSARoom));
          p1MeltdownToNonReg = Math.max(0, p1MeltdownNet - p1MeltdownToTFSA);

          p2MeltdownToTFSA = Math.min(p2MeltdownNet, Math.max(0, p2MeltTFSARoom));
          p2MeltdownToNonReg = Math.max(0, p2MeltdownNet - p2MeltdownToTFSA);

          p1Withdrawals = p1WithMeltdown;
          p2Withdrawals = p2WithMeltdown;
        }
      }

      // 3) Final Non-Reg projection (including Non-Reg->TFSA transfer, spousal gifts & meltdown spillover)
      p1NonRegTmp = projectNonRegistered(
        state.p1.nonRegBalance, state.p1.nonRegACB,
        p1WorkingContrib.nonReg + p1MeltdownToNonReg,
        p1Withdrawals.nonReg + p1NonRegSoldForTFSA,
        p1ReturnNonReg, person1.nonRegAllocation || {}
      );
      p2NonRegTmp = hasSpouse
        ? projectNonRegistered(
            state.p2.nonRegBalance, state.p2.nonRegACB,
            p2WorkingContrib.nonReg + p2MeltdownToNonReg,
            p2Withdrawals.nonReg + p2NonRegSoldForTFSA,
            p2ReturnNonReg, person2.nonRegAllocation || {}
          )
        : { newBalance: 0, newACB: 0, growth: 0, withdrawal: 0, taxableIncome: {} };

      const finalTaxes = computeTaxes(p1Withdrawals, p2Withdrawals, p1NonRegTmp, p2NonRegTmp);
      lastFinalTaxes = finalTaxes;
      p1Tax = finalTaxes.p1Tax;
      p2Tax = finalTaxes.p2Tax;
      splitInfo = finalTaxes.splitInfo;

      householdPreTax = totalFixedIncome
        + p1Withdrawals.rrif + p1Withdrawals.rrsp + p1Withdrawals.tfsa + p1Withdrawals.nonReg
        + p2Withdrawals.rrif + p2Withdrawals.rrsp + p2Withdrawals.tfsa + p2Withdrawals.nonReg;

      householdTax = p1Tax.totalTax + p2Tax.totalTax;
      householdAfterTax = householdPreTax - householdTax;

      const totalMeltdownReinvested = p1MeltdownToTFSA + p2MeltdownToTFSA + p1MeltdownToNonReg + p2MeltdownToNonReg;
      const totalWorkingSaved = p1WorkingContrib.rrsp + p1WorkingContrib.tfsa + p1WorkingContrib.nonReg
        + p2WorkingContrib.rrsp + p2WorkingContrib.tfsa + p2WorkingContrib.nonReg;

      netSpendable = householdAfterTax - totalMeltdownReinvested - totalWorkingSaved;
      surplus = anyRetired ? (netSpendable - targetSpendingNominal) : 0;

      // Convergence check (inflation-scaled $25 real tolerance)
      const solverTol = 25 * inflationFactor;
      if (!anyRetired || Math.abs(surplus) <= solverTol) {
        break;
      }

      // Check if all accounts are completely exhausted (using true mid-year withdrawable capacity)
      const totalAvailAssets = p1Cap.rrsp + p1Cap.rrif + p1Cap.tfsa + p1Cap.nonReg
        + p2Cap.rrsp + p2Cap.rrif + p2Cap.tfsa + p2Cap.nonReg;
      const totalWithdrawn = p1Withdrawals.rrif + p1Withdrawals.rrsp + p1Withdrawals.tfsa + p1Withdrawals.nonReg
        + p2Withdrawals.rrif + p2Withdrawals.rrsp + p2Withdrawals.tfsa + p2Withdrawals.nonReg;

      if (surplus < -solverTol && totalWithdrawn >= totalAvailAssets - 1) {
        break; // Portfolio depleted
      }

      if (surplus > solverTol) {
        if (requestedShortfall <= 0) break; // Mandatory fixed income + RRIF min naturally exceeds spending
        requestedShortfall = Math.max(0, requestedShortfall - surplus);
      } else {
        const approxMarginal = Math.min(0.50, Math.max(0.15, ((p1Tax.marginalRate?.combined || 0.25) + (hasSpouse ? (p2Tax.marginalRate?.combined || 0.25) : (p1Tax.marginalRate?.combined || 0.25))) / 2));
        requestedShortfall += Math.abs(surplus) / (1 - approxMarginal * 0.65);
      }
      iterations++;
    }

    // Track final-year survivor income baseline for incremental Terminal Estate Tax calculation
    lastYearSurvivorBaseInc = lastFinalTaxes?.p1Inc || null;
    lastYearSurvivorCalAge = p1CalendarAge;

    // ── Human-Readable Reasoning Logs ─────────────────────────────────────────
    logStep(`Fixed pre-tax cash flow: $${Math.round(totalFixedIncome).toLocaleString()} (Employment $${Math.round(p1Employment + p2Employment).toLocaleString()}, CPP $${Math.round(p1Benefits.cpp + p2Benefits.cpp).toLocaleString()}, OAS $${Math.round(p1Benefits.oas + p2Benefits.oas).toLocaleString()}, Rental CF/Other $${Math.round(totalRentalCashFlow + otherIncomeTotal).toLocaleString()}).`);
    if (anyRetired) {
      logStep(`Inflation-adjusted spending target: $${Math.round(targetSpendingNominal).toLocaleString()} ($${Math.round(targetSpending).toLocaleString()} in ${baseYear} dollars).`);
      logStep(`Tax solver converged in ${iterations + 1} iteration(s): Household Tax $${Math.round(householdTax).toLocaleString()}, Net Spendable $${Math.round(netSpendable).toLocaleString()}, Net Variance ${surplus >= 0 ? '+' : ''}$${Math.round(surplus).toLocaleString()}.`);
    } else {
      logStep(`Accumulation phase (working): Saved $${Math.round(p1WorkingContrib.rrsp + p2WorkingContrib.rrsp).toLocaleString()} RRSP, $${Math.round(p1WorkingContrib.tfsa + p2WorkingContrib.tfsa).toLocaleString()} TFSA, $${Math.round(p1WorkingContrib.nonReg + p2WorkingContrib.nonReg).toLocaleString()} Non-Reg.`);
    }
    if (p1NonRegToTFSA > 0 || p2NonRegToTFSA > 0) {
      logStep(`Auto Non-Reg → TFSA Sheltering: Shifted $${Math.round(p1NonRegToTFSA + p2NonRegToTFSA).toLocaleString()} (P1 $${Math.round(p1NonRegToTFSA).toLocaleString()}${hasSpouse ? ', P2 $' + Math.round(p2NonRegToTFSA).toLocaleString() : ''}) from taxable Non-Registered into tax-free TFSA.`);
    }
    if (p1GiftToP2TFSA > 0) {
      logStep(`Spousal TFSA Gift (CRA ITA s. 74.5(12)(c)): P1's Non-Registered gifted $${Math.round(p1GiftToP2TFSA).toLocaleString()} to top up P2's TFSA (attribution-exempt; P1 realized any capital gain on sale).`);
    }
    if (p2GiftToP1TFSA > 0) {
      logStep(`Spousal TFSA Gift (CRA ITA s. 74.5(12)(c)): P2's Non-Registered gifted $${Math.round(p2GiftToP1TFSA).toLocaleString()} to top up P1's TFSA (attribution-exempt; P2 realized any capital gain on sale).`);
    }
    if (p1CoverSpouseNonReg > 0) {
      logStep(`Household Priority (Protect TFSA): P2's Non-Registered is depleted, so P1's taxable Non-Registered covered $${Math.round(p1CoverSpouseNonReg).toLocaleString()} of household spending to keep P2's tax-free TFSA compounding untouched.`);
    }
    if (p2CoverSpouseNonReg > 0) {
      logStep(`Household Priority (Protect TFSA): P1's Non-Registered is depleted, so P2's taxable Non-Registered covered $${Math.round(p2CoverSpouseNonReg).toLocaleString()} of household spending to keep P1's tax-free TFSA compounding untouched.`);
    }
    if (p1MeltdownGross > 0 || p2MeltdownGross > 0) {
      const mGross = p1MeltdownGross + p2MeltdownGross;
      const mTax = p1MeltdownTax + p2MeltdownTax;
      const mNet = mGross - mTax;
      logStep(`RRSP Meltdown: Withdrew extra $${Math.round(mGross).toLocaleString()} gross -> exact marginal tax $${Math.round(mTax).toLocaleString()} (${((mTax / mGross) * 100).toFixed(1)}%) -> reinvested $${Math.round(p1MeltdownToTFSA + p2MeltdownToTFSA).toLocaleString()} to TFSA & $${Math.round(p1MeltdownToNonReg + p2MeltdownToNonReg).toLocaleString()} to Non-Reg (total net $${Math.round(mNet).toLocaleString()}).`);
    }
    if (splitInfo.splitAmount > 0 && splitInfo.taxSaved > 0) {
      logStep(`Form T1032 Pension Splitting: Split $${splitInfo.splitAmount.toLocaleString()} (${splitInfo.direction === 'p1ToP2' ? 'P1 → P2' : 'P2 → P1'}), saving $${Math.round(splitInfo.taxSaved).toLocaleString()} in household tax/OAS clawback.`);
    }

    // ── Apply Final Account Projections ───────────────────────────────────────
    const p1RRSP = projectRRSP(state.p1.rrspBalance, p1WorkingContrib.rrsp, p1Withdrawals.rrsp, p1ReturnRRSP);
    const p1RRIF = state.p1.rrifBalance > 0
      ? projectRRIF(state.p1.rrifBalance, p1Jan1Age, p2Jan1Age, person1.useSpouseAgeForRRIF || false, p1Withdrawals.rrif, p1ReturnRRSP)
      : { newBalance: 0, growth: 0, withdrawal: 0, minimumWithdrawal: 0 };
    const p1TFSA = projectTFSA(state.p1.tfsaBalance, p1WorkingContrib.tfsa + p1NonRegToTFSA + p1MeltdownToTFSA, p1Withdrawals.tfsa, p1ReturnTFSA);
    const p1NonReg = p1NonRegTmp;

    state.p1.rrspBalance = p1RRSP.newBalance;
    state.p1.rrifBalance = p1RRIF.newBalance;
    state.p1.tfsaBalance = p1TFSA.newBalance;
    state.p1.nonRegBalance = p1NonReg.newBalance;
    state.p1.nonRegACB = p1NonReg.newACB;

    // CRA Rule: Convert RRSP -> RRIF by Dec 31 of the calendar year turning 71 (first mandatory min is age 72!)
    let p1RRIFConverted = false;
    if (shouldConvertToRRIF(p1CalendarAge) && state.p1.rrspBalance > 0) {
      const converted = convertRRSPtoRRIF(state.p1.rrspBalance);
      logStep(`CRA Age-71 Conversion: Converted P1 remaining RRSP ($${Math.round(converted.rrifBalance).toLocaleString()}) to RRIF at Dec 31. Mandatory withdrawals begin next year (age ${p1CalendarAge + 1}).`);
      state.p1.rrifBalance += converted.rrifBalance;
      state.p1.rrspBalance = 0;
      p1RRIFConverted = true;
    }

    // Update P1 TFSA Room for end of year
    let p1TFSAContribUsed = p1WorkingContrib.tfsa + p1NonRegToTFSA + p1MeltdownToTFSA;
    state.p1.tfsaRoom = Math.max(0, p1AvailableTFSARoom - p1TFSAContribUsed);
    state.p1.lastYearTFSAWithdrawal = p1Withdrawals.tfsa;

    let p2RRSP = { newBalance: 0, growth: 0, withdrawal: 0 };
    let p2RRIF = { newBalance: 0, growth: 0, withdrawal: 0, minimumWithdrawal: 0 };
    let p2TFSA = { newBalance: 0, growth: 0, withdrawal: 0 };
    let p2TFSAContribUsed = 0;
    let p2RRIFConverted = false;

    if (hasSpouse) {
      p2RRSP = projectRRSP(state.p2.rrspBalance, p2WorkingContrib.rrsp, p2Withdrawals.rrsp, p2ReturnRRSP);
      p2RRIF = state.p2.rrifBalance > 0
        ? projectRRIF(state.p2.rrifBalance, p2Jan1Age, p1Jan1Age, person2.useSpouseAgeForRRIF || false, p2Withdrawals.rrif, p2ReturnRRSP)
        : { newBalance: 0, growth: 0, withdrawal: 0, minimumWithdrawal: 0 };
      p2TFSA = projectTFSA(state.p2.tfsaBalance, p2WorkingContrib.tfsa + p2NonRegToTFSA + p2MeltdownToTFSA, p2Withdrawals.tfsa, p2ReturnTFSA);

      state.p2.rrspBalance = p2RRSP.newBalance;
      state.p2.rrifBalance = p2RRIF.newBalance;
      state.p2.tfsaBalance = p2TFSA.newBalance;
      state.p2.nonRegBalance = p2NonRegTmp.newBalance;
      state.p2.nonRegACB = p2NonRegTmp.newACB;

      if (shouldConvertToRRIF(p2CalendarAge) && state.p2.rrspBalance > 0) {
        const converted = convertRRSPtoRRIF(state.p2.rrspBalance);
        logStep(`CRA Age-71 Conversion: Converted P2 remaining RRSP ($${Math.round(converted.rrifBalance).toLocaleString()}) to RRIF at Dec 31. Mandatory withdrawals begin next year (age ${p2CalendarAge + 1}).`);
        state.p2.rrifBalance += converted.rrifBalance;
        state.p2.rrspBalance = 0;
        p2RRIFConverted = true;
      }

      p2TFSAContribUsed = p2WorkingContrib.tfsa + p2NonRegToTFSA + p2MeltdownToTFSA;
      state.p2.tfsaRoom = Math.max(0, p2AvailableTFSARoom - p2TFSAContribUsed);
      state.p2.lastYearTFSAWithdrawal = p2Withdrawals.tfsa;
    }

    // ── Reinvest True Mandatory Retirement Surplus (CRA-Compliant Attribution!) ──
    // 1. Fill BOTH spouses' leftover TFSA room first (ITA s. 74.5(12)(c) attribution-exempt).
    // 2. Deposit any remaining surplus into Non-Registered proportional to each spouse's own
    //    after-tax cash inflow (avoids ITA s. 74.1/74.2 spousal income attribution violations!).
    let surplusToTFSA = 0, surplusToNonReg = 0;
    if (anyRetired && surplus > 25 * inflationFactor) {
      let remSurplus = surplus;
      if (state.p1.tfsaRoom > 0 && remSurplus > 0) {
        const half = hasSpouse ? remSurplus / 2 : remSurplus;
        const add1 = Math.min(half, state.p1.tfsaRoom);
        state.p1.tfsaBalance += add1;
        state.p1.tfsaRoom -= add1;
        p1TFSAContribUsed += add1;
        surplusToTFSA += add1;
        remSurplus -= add1;
      }
      if (hasSpouse && state.p2.tfsaRoom > 0 && remSurplus > 0) {
        const add2 = Math.min(remSurplus, state.p2.tfsaRoom);
        state.p2.tfsaBalance += add2;
        state.p2.tfsaRoom -= add2;
        p2TFSAContribUsed += add2;
        surplusToTFSA += add2;
        remSurplus -= add2;
      }
      // Second pass to P1 TFSA if P2 room was smaller than half and P1 still has room
      if (hasSpouse && state.p1.tfsaRoom > 0 && remSurplus > 0) {
        const add1b = Math.min(remSurplus, state.p1.tfsaRoom);
        state.p1.tfsaBalance += add1b;
        state.p1.tfsaRoom -= add1b;
        p1TFSAContribUsed += add1b;
        surplusToTFSA += add1b;
        remSurplus -= add1b;
      }
      if (remSurplus > 0) {
        surplusToNonReg = remSurplus;
        if (hasSpouse) {
          const p1OwnAfterTax = Math.max(0, p1Tax.afterTaxIncome || 0);
          const p2OwnAfterTax = Math.max(0, p2Tax.afterTaxIncome || 0);
          const sumOwn = p1OwnAfterTax + p2OwnAfterTax;
          const p1Frac = sumOwn > 0 ? (p1OwnAfterTax / sumOwn) : 0.5;
          const addNR1 = remSurplus * p1Frac;
          const addNR2 = remSurplus - addNR1;
          state.p1.nonRegBalance += addNR1;
          state.p1.nonRegACB += addNR1;
          state.p2.nonRegBalance += addNR2;
          state.p2.nonRegACB += addNR2;
        } else {
          state.p1.nonRegBalance += remSurplus;
          state.p1.nonRegACB += remSurplus;
        }
      }
      logStep(`Mandatory Surplus Reinvested: $${Math.round(surplus).toLocaleString()} ($${Math.round(surplusToTFSA).toLocaleString()} TFSA, $${Math.round(surplusToNonReg).toLocaleString()} Non-Reg by after-tax earner share).`);
    }

    // ── Project Rental Properties to Next Year ────────────────────────────────
    state.rentalProperties = state.rentalProperties.map(prop =>
      projectRentalPropertyYear(
        prop,
        (settings.rentIncreaseRate ?? DEFAULTS.rentIncreaseRate * 100) / 100,
        inflationRate,
        (settings.propertyAppreciationRate ?? DEFAULTS.propertyAppreciationRate * 100) / 100
      )
    );

    // ── Net Worth Totals ──────────────────────────────────────────────────────
    const propertyEquity = calculateTotalPropertyEquity(state.rentalProperties);
    const totalInvestments = state.p1.rrspBalance + state.p1.rrifBalance
      + state.p1.tfsaBalance + state.p1.nonRegBalance
      + state.p2.rrspBalance + state.p2.rrifBalance
      + state.p2.tfsaBalance + state.p2.nonRegBalance;
    const totalNetWorth = totalInvestments + propertyEquity;

    const householdTaxableCashIncome = (p1Tax.actualCashIncome || 0) + (p2Tax.actualCashIncome || 0);
    const householdEffectiveRate = householdTaxableCashIncome > 0 ? householdTax / householdTaxableCashIncome : 0;

    // ── Record Year Row & Rich Audit Object ───────────────────────────────────
    yearByYear.push({
      year,
      inflationFactor,
      endInflationFactor,
      person1Age: p1Age,
      person2Age: hasSpouse ? p2Age : null,
      person1CalendarAge: p1CalendarAge,
      person2CalendarAge: hasSpouse ? p2CalendarAge : null,
      person1RRIFConverted: p1RRIFConverted,
      person2RRIFConverted: p2RRIFConverted,
      person1Retired: p1Retired,
      person2Retired: p2Retired,
      anyRetired,
      bothRetired,

      // Income
      person1Employment: Math.round(p1Employment),
      person2Employment: Math.round(p2Employment),
      person1CPP: Math.round(p1Benefits.cpp),
      person2CPP: Math.round(p2Benefits.cpp),
      person1OAS: Math.round(p1Benefits.oas),
      person2OAS: Math.round(p2Benefits.oas),
      rentalNetIncome: Math.round(totalRentalCashFlow),
      rentalTaxableIncome: Math.round(totalRentalTaxable),
      otherIncome: Math.round(otherIncomeTotal),
      person1OtherIncome: Math.round((hasSpouse ? totalRentalCashFlow / 2 : totalRentalCashFlow) + p1OtherIncome + p1EligiblePension),
      person2OtherIncome: Math.round((hasSpouse ? totalRentalCashFlow / 2 : 0) + p2OtherIncome + p2EligiblePension),

      // Withdrawals
      person1RRSPWithdrawal: Math.round(p1Withdrawals.rrsp),
      person1RRIFWithdrawal: Math.round(p1RRIF.withdrawal),
      person1TFSAWithdrawal: Math.round(p1Withdrawals.tfsa),
      person1NonRegWithdrawal: Math.round(p1Withdrawals.nonReg),
      person2RRSPWithdrawal: Math.round(p2Withdrawals.rrsp),
      person2RRIFWithdrawal: Math.round(p2RRIF.withdrawal),
      person2TFSAWithdrawal: Math.round(p2Withdrawals.tfsa),
      person2NonRegWithdrawal: Math.round(p2Withdrawals.nonReg),

      // Contributions
      person1RRSPContribution: Math.round(p1WorkingContrib.rrsp),
      person1TFSAContribution: Math.round(p1TFSAContribUsed),
      person2RRSPContribution: Math.round(p2WorkingContrib.rrsp),
      person2TFSAContribution: Math.round(p2TFSAContribUsed),
      workingSavedTotal: Math.round(
        p1WorkingContrib.rrsp + p1WorkingContrib.tfsa + p1WorkingContrib.nonReg +
        p2WorkingContrib.rrsp + p2WorkingContrib.tfsa + p2WorkingContrib.nonReg
      ),

      // Ending Account Balances
      person1RRSP: Math.round(state.p1.rrspBalance),
      person1RRIF: Math.round(state.p1.rrifBalance),
      person1TFSA: Math.round(state.p1.tfsaBalance),
      person1NonReg: Math.round(state.p1.nonRegBalance),
      person1NonRegACB: Math.round(state.p1.nonRegACB),
      person2RRSP: Math.round(state.p2.rrspBalance),
      person2RRIF: Math.round(state.p2.rrifBalance),
      person2TFSA: Math.round(state.p2.tfsaBalance),
      person2NonReg: Math.round(state.p2.nonRegBalance),
      person2NonRegACB: Math.round(state.p2.nonRegACB),

      // Tax & Clawbacks
      person1Tax: Math.round(p1Tax.totalTax),
      person2Tax: Math.round(p2Tax.totalTax),
      householdTax: Math.round(householdTax),
      person1PayrollTax: Math.round(p1Tax.payrollTaxes || 0),
      person2PayrollTax: Math.round(p2Tax.payrollTaxes || 0),
      person1OASClawback: Math.round(p1Tax.oasClawback || 0),
      person2OASClawback: Math.round(p2Tax.oasClawback || 0),
      person1EffectiveRate: p1Tax.effectiveRate,
      person2EffectiveRate: p2Tax.effectiveRate,
      person1MarginalRate: p1Tax.marginalRate?.combined || 0,
      person2MarginalRate: p2Tax.marginalRate?.combined || 0,

      // Meltdown & Non-Reg->TFSA transfer details
      nonRegToTFSA: Math.round(p1NonRegToTFSA + p2NonRegToTFSA),
      p1NonRegToTFSA: Math.round(p1NonRegToTFSA),
      p2NonRegToTFSA: Math.round(p2NonRegToTFSA),
      p1GiftToP2TFSA: Math.round(p1GiftToP2TFSA),
      p2GiftToP1TFSA: Math.round(p2GiftToP1TFSA),
      p1CoverSpouseNonReg: Math.round(p1CoverSpouseNonReg),
      p2CoverSpouseNonReg: Math.round(p2CoverSpouseNonReg),
      meltdownGross: Math.round(p1MeltdownGross + p2MeltdownGross),
      meltdownTax: Math.round(p1MeltdownTax + p2MeltdownTax),
      meltdownToTFSA: Math.round(p1MeltdownToTFSA + p2MeltdownToTFSA),
      meltdownToNonReg: Math.round(p1MeltdownToNonReg + p2MeltdownToNonReg),
      p1MeltdownTotal: Math.round(p1MeltdownToTFSA + p1MeltdownToNonReg),
      p2MeltdownTotal: Math.round(p2MeltdownToTFSA + p2MeltdownToNonReg),

      // Totals
      totalInvestments: Math.round(totalInvestments),
      propertyEquity: Math.round(propertyEquity),
      totalNetWorth: Math.round(totalNetWorth),
      householdPreTaxIncome: Math.round(householdPreTax),
      householdTaxableCashIncome: Math.round(householdTaxableCashIncome),
      householdEffectiveRate: Math.round(householdEffectiveRate * 10000) / 10000,
      householdAfterTaxIncome: Math.round(householdAfterTax),
      netSpendable: Math.round(netSpendable),
      targetSpending: Math.round(targetSpendingNominal),
      surplus: Math.round(surplus),

      // Rich Audit Object for Year Audit Drawer
      audit: {
        province,
        iterations: iterations + 1,
        oasThreshold: Math.round(oasThresholdNominal),
        pensionSplit: splitInfo,
        tfsa: {
          annualLimit: tfsaAnnualNewLimit,
          p1Available: Math.round(p1AvailableTFSARoom),
          p1Used: Math.round(p1TFSAContribUsed),
          p1Remaining: Math.round(state.p1.tfsaRoom),
          p2Available: Math.round(p2AvailableTFSARoom),
          p2Used: Math.round(p2TFSAContribUsed),
          p2Remaining: Math.round(state.p2.tfsaRoom),
        },
        meltdown: {
          p1Gross: Math.round(p1MeltdownGross),
          p1Tax: Math.round(p1MeltdownTax),
          p1ToTFSA: Math.round(p1MeltdownToTFSA),
          p1ToNonReg: Math.round(p1MeltdownToNonReg),
          p2Gross: Math.round(p2MeltdownGross),
          p2Tax: Math.round(p2MeltdownTax),
          p2ToTFSA: Math.round(p2MeltdownToTFSA),
          p2ToNonReg: Math.round(p2MeltdownToNonReg),
        },
        p1TaxDetail: p1Tax,
        p2TaxDetail: hasSpouse ? p2Tax : null,
        p1NonRegTaxable: p1NonReg.taxableIncome,
        p2NonRegTaxable: hasSpouse ? p2NonRegTmp.taxableIncome : null,
      },
      logs,
    });
  }

  // ── Terminal Estate Tax Valuation (CRA T1 Final Return Incremental Deemed Disposition) ─
  // Models ITA s. 70(5) deemed disposition on final survivor's terminal T1 return:
  // 1. Stacks deemed RRSP/RRIF (as rrspIncome — NO Line 31400 credit per ITA s. 118(7)) +
  //    net unrealized Non-Reg capital gains + unrealized rental property gains ON TOP of
  //    final-year regular income (avoiding double-counting BPA, Age Credit & low brackets).
  // 2. Uses totalTax delta to capture incremental OAS recovery tax (Line 23500) on death.
  const finalRow = yearByYear[yearByYear.length - 1];
  const finalEndInflation = finalRow ? finalRow.endInflationFactor : 1;
  const finalFlowInflation = finalRow ? finalRow.inflationFactor : 1;
  const finalRegistered = (state.p1.rrspBalance + state.p1.rrifBalance + state.p2.rrspBalance + state.p2.rrifBalance);
  const finalNonRegGain = Math.max(0,
    (state.p1.nonRegBalance - state.p1.nonRegACB) + (state.p2.nonRegBalance - state.p2.nonRegACB)
  );
  const finalRentalGain = calculateTotalPropertyUnrealizedGain(state.rentalProperties);
  const totalTerminalCapGains = finalNonRegGain + finalRentalGain;

  let estimatedEstateTax = 0;
  if (finalRegistered > 0 || totalTerminalCapGains > 0) {
    const baseInc = lastYearSurvivorBaseInc || {};
    const baseTax = calculateCombinedTax(baseInc, province, lastYearSurvivorCalAge, finalFlowInflation);
    const terminalTax = calculateCombinedTax({
      ...baseInc,
      rrspIncome: (baseInc.rrspIncome || 0) + finalRegistered,
      capitalGains: (baseInc.capitalGains || 0) + totalTerminalCapGains,
    }, province, lastYearSurvivorCalAge, finalFlowInflation);
    estimatedEstateTax = Math.max(0, terminalTax.totalTax - baseTax.totalTax);
  }

  const finalGrossNetWorth = finalRow ? finalRow.totalNetWorth : 0;
  const finalAfterTaxEstate = Math.max(0, finalGrossNetWorth - estimatedEstateTax);

  // ── Summary Metrics (Both Nominal & Real Today's Dollars) ───────────────────
  const fullRetYears = yearByYear.filter(y => y.bothRetired);
  const retirementYears = fullRetYears.length > 0 ? fullRetYears : yearByYear.filter(y => y.anyRetired);
  const retirementYear = retirementYears[0] || null;
  const depletionYear = yearByYear.find(y =>
    y.anyRetired && (y.surplus / (y.inflationFactor || 1)) < -500
  );

  const avgNetSpendableNominal = retirementYears.length > 0
    ? retirementYears.reduce((s, y) => s + y.netSpendable, 0) / retirementYears.length
    : 0;
  const avgNetSpendableReal = retirementYears.length > 0
    ? retirementYears.reduce((s, y) => s + (y.netSpendable / y.inflationFactor), 0) / retirementYears.length
    : 0;

  const totalLifetimeTaxNominal = yearByYear.reduce((s, y) => s + y.householdTax, 0);
  const totalLifetimeTaxReal = yearByYear.reduce((s, y) => s + (y.householdTax / y.inflationFactor), 0);
  const totalOASClawbackNominal = yearByYear.reduce((s, y) => s + y.person1OASClawback + y.person2OASClawback, 0);
  const totalOASClawbackReal = yearByYear.reduce((s, y) => s + ((y.person1OASClawback + y.person2OASClawback) / y.inflationFactor), 0);

  // Use consistent taxable cash income denominator (excludes tax-free TFSA & Non-Reg return of capital)
  const retIncomeYears = retirementYears.filter(y => y.householdTaxableCashIncome > 0);
  const avgTaxRateInRetirement = retIncomeYears.length > 0
    ? retIncomeYears.reduce((s, y) => s + (y.householdTax / y.householdTaxableCashIncome), 0) / retIncomeYears.length
    : 0;

  // Year-end stocks discounted by endInflationFactor = (1 + i)^(t + 1)
  const peakNetWorthNominal = Math.max(0, ...yearByYear.map(y => y.totalNetWorth));
  const peakNetWorthReal = Math.max(0, ...yearByYear.map(y => y.totalNetWorth / y.endInflationFactor));

  const summary = {
    baseYear,
    province,
    retirementAge: Math.max(p1CurrentAge, person1.retirementAge || 65),
    projectionEndAge: maxAge,
    netWorthAtRetirement: retirementYear ? retirementYear.totalNetWorth : 0,
    netWorthAtRetirementReal: retirementYear ? Math.round(retirementYear.totalNetWorth / retirementYear.endInflationFactor) : 0,
    peakNetWorth: Math.round(peakNetWorthNominal),
    peakNetWorthReal: Math.round(peakNetWorthReal),
    moneyLastsUntilAge: depletionYear ? depletionYear.person1Age : maxAge + 1,
    isDepleted: Boolean(depletionYear),
    averageAfterTaxInRetirement: Math.round(avgNetSpendableNominal),
    averageAfterTaxInRetirementReal: Math.round(avgNetSpendableReal),
    totalLifetimeTax: Math.round(totalLifetimeTaxNominal),
    totalLifetimeTaxReal: Math.round(totalLifetimeTaxReal),
    totalOASClawback: Math.round(totalOASClawbackNominal),
    totalOASClawbackReal: Math.round(totalOASClawbackReal),
    averageTaxRateInRetirement: avgTaxRateInRetirement,
    finalGrossNetWorth: Math.round(finalGrossNetWorth),
    finalGrossNetWorthReal: Math.round(finalGrossNetWorth / finalEndInflation),
    estimatedEstateTax: Math.round(estimatedEstateTax),
    estimatedEstateTaxReal: Math.round(estimatedEstateTax / finalEndInflation),
    finalAfterTaxEstate: Math.round(finalAfterTaxEstate),
    finalAfterTaxEstateReal: Math.round(finalAfterTaxEstate / finalEndInflation),
    totalYears: yearByYear.length,
    hasSpouse,
  };

  return { yearByYear, summary };
}

/**
 * Initialize person state from plan data.
 */
function initPersonState(person, baseYear) {
  if (!person || !person.dateOfBirth) {
    return {
      currentAge: 0,
      dobYear: 0,
      dobMonth: 1,
      dobDay: 1,
      rrspBalance: 0,
      rrifBalance: 0,
      tfsaBalance: 0,
      tfsaRoom: 0,
      lastYearTFSAWithdrawal: 0,
      nonRegBalance: 0,
      nonRegACB: 0,
    };
  }

  const dob = new Date(person.dateOfBirth + 'T00:00:00');
  const dobYear = dob.getFullYear();
  const dobMonth = dob.getMonth() + 1; // 1..12
  const dobDay = dob.getDate();        // 1..31
  const age = Math.max(18, baseYear - dobYear - (dobMonth > 6 ? 1 : 0));

  const personalRRSP = Math.max(0, Number(person.rrspBalance) || 0);
  const spousalRRSP = Math.max(0, Number(person.spousalRRSPBalance) || 0);
  const nonRegBal = Math.max(0, Number(person.nonRegBalance) || 0);
  const hasExplicitACB = person.nonRegACB !== undefined && person.nonRegACB !== null && person.nonRegACB !== '';
  const nonRegACB = hasExplicitACB ? Math.max(0, Number(person.nonRegACB)) : nonRegBal;

  return {
    currentAge: age,
    dobYear,
    dobMonth,
    dobDay,
    rrspBalance: personalRRSP + spousalRRSP,
    rrifBalance: Math.max(0, Number(person.rrifBalance) || 0),
    tfsaBalance: Math.max(0, Number(person.tfsaBalance) || 0),
    tfsaRoom: person.tfsaContributionRoom !== undefined && person.tfsaContributionRoom !== null
      ? Math.max(0, Number(person.tfsaContributionRoom))
      : TFSA_ANNUAL_LIMIT_2026,
    lastYearTFSAWithdrawal: 0,
    nonRegBalance: nonRegBal,
    nonRegACB,
  };
}
