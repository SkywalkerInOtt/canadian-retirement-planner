/**
 * Tax Engine — 2026 Federal & Provincial Canadian Tax Calculator
 * Follows CRA T1 structure:
 *   Total Income -> Net Income (Line 23400) -> OAS Clawback (Line 23500)
 *   -> Taxable Income (Line 23600/26000) -> Federal & Provincial Progressive Tax
 *   -> Non-Refundable Credits (14% Federal / Lowest Provincial Rate)
 *   -> Ontario Surtax & Health Premium / Quebec Federal Abatement.
 */

import {
  FEDERAL_BRACKETS, FEDERAL_CREDIT_RATE, FEDERAL_BPA_CONFIG,
  PROVINCIAL_BRACKETS,
  DIVIDENDS, PROVINCIAL_DTC,
  CAPITAL_GAINS_INCLUSION_RATE,
  PENSION_INCOME_CREDIT_AMOUNT, PENSION_INCOME_CREDIT_RATE,
  AGE_CREDIT,
  OAS,
  PAYROLL_TAXES,
} from './constants.js';

/**
 * Calculate progressive tax and return both total and bracket-by-bracket breakdown.
 */
export function calcProgressiveTaxBreakdown(taxableIncome, brackets, inflationFactor = 1.0) {
  let tax = 0;
  const layers = [];
  for (const bracket of brackets) {
    const min = bracket.min * inflationFactor;
    const max = bracket.max === Infinity ? Infinity : bracket.max * inflationFactor;
    const width = max === Infinity ? Infinity : max - min;
    let amountInBracket = 0;
    if (taxableIncome > min) {
      amountInBracket = Math.min(taxableIncome, max) - min;
      tax += amountInBracket * bracket.rate;
    }
    layers.push({
      min: Math.round(min),
      max: max === Infinity ? Infinity : Math.round(max),
      rate: bracket.rate,
      taxableInBracket: Math.round(amountInBracket * 100) / 100,
      taxInBracket: Math.round(amountInBracket * bracket.rate * 100) / 100,
      roomRemaining: width === Infinity ? Infinity : Math.max(0, Math.round(max - Math.max(taxableIncome, min))),
    });
  }
  return { tax: Math.max(0, tax), layers };
}

/**
 * Calculate CPP (Base + First Enhancement), CPP2, and EI payroll deductions.
 */
export function calculatePayrollTaxes(employmentIncome, inflationFactor = 1.0) {
  if (employmentIncome <= 0) {
    return { cppBase: 0, cppEnhanced: 0, cpp: 0, cpp2: 0, ei: 0, total: 0 };
  }

  const cppYMPE = PAYROLL_TAXES.cppYMPE * inflationFactor;
  const cppBasicExemption = PAYROLL_TAXES.cppBasicExemption * inflationFactor;
  const cppYAMPE = PAYROLL_TAXES.cppYAMPE * inflationFactor;
  const eiMaxInsurableEarnings = PAYROLL_TAXES.eiMaxInsurableEarnings * inflationFactor;

  let cppBase = 0;
  let cppEnhanced = 0;
  if (employmentIncome > cppBasicExemption) {
    const pensionable = Math.min(employmentIncome, cppYMPE) - cppBasicExemption;
    cppBase = pensionable * PAYROLL_TAXES.cppBaseRate;
    cppEnhanced = pensionable * PAYROLL_TAXES.cppEnhancedRate;
  }

  let cpp2 = 0;
  if (employmentIncome > cppYMPE) {
    const additionalPensionable = Math.min(employmentIncome, cppYAMPE) - cppYMPE;
    cpp2 = additionalPensionable * PAYROLL_TAXES.cpp2Rate;
  }

  const insurable = Math.min(employmentIncome, eiMaxInsurableEarnings);
  const ei = insurable * PAYROLL_TAXES.eiRate;
  const cpp = cppBase + cppEnhanced;

  return {
    cppBase: Math.round(cppBase * 100) / 100,
    cppEnhanced: Math.round(cppEnhanced * 100) / 100,
    cpp: Math.round(cpp * 100) / 100,
    cpp2: Math.round(cpp2 * 100) / 100,
    ei: Math.round(ei * 100) / 100,
    total: Math.round((cpp + cpp2 + ei) * 100) / 100,
  };
}

/**
 * Calculate Ontario Health Premium (Form ON428).
 * Per Ontario legislation, OHP thresholds are fixed in nominal dollars (not indexed).
 */
export function calculateOntarioHealthPremium(taxableIncome) {
  if (taxableIncome <= 20000) return 0;
  if (taxableIncome <= 36000) return Math.min(300, (taxableIncome - 20000) * 0.06);
  if (taxableIncome <= 48000) return Math.min(450, 300 + (taxableIncome - 36000) * 0.06);
  if (taxableIncome <= 72000) return Math.min(600, 450 + (taxableIncome - 48000) * 0.25);
  if (taxableIncome <= 200000) return Math.min(750, 600 + (taxableIncome - 72000) * 0.25);
  return Math.min(900, 750 + (taxableIncome - 200000) * 0.25);
}

/**
 * Calculate federal Basic Personal Amount with high-income phase-out.
 */
function getFederalBPA(netIncome, inflationFactor = 1.0) {
  const maxBPA = FEDERAL_BPA_CONFIG.max * inflationFactor;
  const minBPA = FEDERAL_BPA_CONFIG.min * inflationFactor;
  const start = FEDERAL_BPA_CONFIG.phaseOutStart * inflationFactor;
  const end = FEDERAL_BPA_CONFIG.phaseOutEnd * inflationFactor;

  if (netIncome <= start) return maxBPA;
  if (netIncome >= end) return minBPA;
  const ratio = (netIncome - start) / (end - start);
  return maxBPA - ratio * (maxBPA - minBPA);
}

/**
 * Calculate federal tax payable with full breakdown.
 */
export function calculateFederalTaxDetailed(taxableIncome, options = {}) {
  const {
    province = 'ON',
    age = 40,
    pensionIncome = 0,
    dividendsEligibleGrossUp = 0,
    dividendsNonEligibleGrossUp = 0,
    inflationFactor = 1.0,
    payrollTaxes = null,
  } = options;

  if (taxableIncome <= 0) {
    return { tax: 0, grossTax: 0, credits: {}, abatement: 0, layers: calcProgressiveTaxBreakdown(0, FEDERAL_BRACKETS, inflationFactor).layers };
  }

  const { tax: grossTax, layers } = calcProgressiveTaxBreakdown(taxableIncome, FEDERAL_BRACKETS, inflationFactor);

  // Non-refundable credits at 2026 14% lowest federal rate
  const bpaAmount = getFederalBPA(taxableIncome, inflationFactor);
  const bpaCredit = bpaAmount * FEDERAL_CREDIT_RATE;

  let ageCredit = 0;
  if (age >= AGE_CREDIT.minimumAge) {
    let ageAmount = AGE_CREDIT.federalAmount * inflationFactor;
    const excess = Math.max(0, taxableIncome - AGE_CREDIT.incomeThreshold * inflationFactor);
    ageAmount = Math.max(0, ageAmount - excess * AGE_CREDIT.clawbackRate);
    ageCredit = ageAmount * AGE_CREDIT.federalRate;
  }

  // Pension income credit ($2,000 is not indexed in CRA ITA)
  const pensionCredit = pensionIncome > 0
    ? Math.min(pensionIncome, PENSION_INCOME_CREDIT_AMOUNT) * PENSION_INCOME_CREDIT_RATE
    : 0;

  // CPP base (4.95%) + EI credit (14%)
  const payrollCredit = payrollTaxes
    ? (payrollTaxes.cppBase + payrollTaxes.ei) * FEDERAL_CREDIT_RATE
    : 0;

  // Federal dividend tax credits
  const dividendCredit =
    (dividendsEligibleGrossUp > 0 ? dividendsEligibleGrossUp * DIVIDENDS.eligible.federalDTC : 0) +
    (dividendsNonEligibleGrossUp > 0 ? dividendsNonEligibleGrossUp * DIVIDENDS.nonEligible.federalDTC : 0);

  const totalCredits = bpaCredit + ageCredit + pensionCredit + payrollCredit + dividendCredit;
  let basicFederalTax = Math.max(0, grossTax - totalCredits);

  // Quebec 16.5% abatement applies to Basic Federal Tax (after non-refundable credits)
  let abatement = 0;
  const provData = PROVINCIAL_BRACKETS[province];
  if (provData && provData.federalAbatement) {
    abatement = basicFederalTax * provData.federalAbatement;
    basicFederalTax = Math.max(0, basicFederalTax - abatement);
  }

  return {
    tax: Math.max(0, basicFederalTax),
    grossTax,
    credits: {
      bpa: Math.round(bpaCredit * 100) / 100,
      age: Math.round(ageCredit * 100) / 100,
      pension: Math.round(pensionCredit * 100) / 100,
      payroll: Math.round(payrollCredit * 100) / 100,
      dividend: Math.round(dividendCredit * 100) / 100,
      total: Math.round(totalCredits * 100) / 100,
    },
    abatement: Math.round(abatement * 100) / 100,
    layers,
  };
}

export function calculateFederalTax(taxableIncome, options = {}) {
  return calculateFederalTaxDetailed(taxableIncome, options).tax;
}

/**
 * Calculate provincial tax payable with full breakdown (including ON Surtax & OHP).
 */
export function calculateProvincialTaxDetailed(taxableIncome, province = 'ON', options = {}) {
  const {
    age = 40,
    pensionIncome = 0,
    dividendsEligibleGrossUp = 0,
    dividendsNonEligibleGrossUp = 0,
    inflationFactor = 1.0,
    payrollTaxes = null,
  } = options;

  const provData = PROVINCIAL_BRACKETS[province];
  if (!provData || taxableIncome <= 0) {
    return {
      tax: 0, baseTax: 0, grossTax: 0, surtax: 0, healthPremium: 0,
      credits: {}, layers: provData ? calcProgressiveTaxBreakdown(0, provData.brackets, inflationFactor).layers : [],
    };
  }

  const { tax: grossTax, layers } = calcProgressiveTaxBreakdown(taxableIncome, provData.brackets, inflationFactor);
  const lowestRate = provData.brackets[0].rate;

  // Provincial BPA credit
  const bpaCredit = (provData.bpa * inflationFactor) * lowestRate;

  // Provincial Age Credit (65+)
  let ageCredit = 0;
  if (age >= 65 && provData.ageCredit) {
    let ageAmt = provData.ageCredit.amount * inflationFactor;
    const excess = Math.max(0, taxableIncome - provData.ageCredit.threshold * inflationFactor);
    ageAmt = Math.max(0, ageAmt - excess * provData.ageCredit.clawbackRate);
    ageCredit = ageAmt * lowestRate;
  }

  // Provincial Pension Income Credit
  let pensionCredit = 0;
  if (pensionIncome > 0 && provData.pensionCredit) {
    pensionCredit = Math.min(pensionIncome, provData.pensionCredit.amount * (province === 'ON' ? inflationFactor : 1)) * lowestRate;
  }

  // Provincial CPP base + EI credit
  const payrollCredit = payrollTaxes
    ? (payrollTaxes.cppBase + payrollTaxes.ei) * lowestRate
    : 0;

  // Provincial Dividend Tax Credits
  let dividendCredit = 0;
  const dtcRates = PROVINCIAL_DTC[province];
  if (dtcRates) {
    if (dividendsEligibleGrossUp > 0) dividendCredit += dividendsEligibleGrossUp * dtcRates.eligible;
    if (dividendsNonEligibleGrossUp > 0) dividendCredit += dividendsNonEligibleGrossUp * dtcRates.nonEligible;
  }

  const totalCredits = bpaCredit + ageCredit + pensionCredit + payrollCredit + dividendCredit;
  const baseTax = Math.max(0, grossTax - totalCredits);

  // Ontario Surtax (20% over threshold1, +36% over threshold2)
  let surtax = 0;
  if (province === 'ON' && provData.surtax) {
    const t1 = provData.surtax.threshold1 * inflationFactor;
    const t2 = provData.surtax.threshold2 * inflationFactor;
    if (baseTax > t1) surtax += (baseTax - t1) * provData.surtax.rate1;
    if (baseTax > t2) surtax += (baseTax - t2) * provData.surtax.rate2;
  }

  // Ontario Health Premium
  let healthPremium = 0;
  if (province === 'ON' && provData.hasHealthPremium) {
    healthPremium = calculateOntarioHealthPremium(taxableIncome);
  }

  return {
    tax: Math.max(0, baseTax + surtax + healthPremium),
    baseTax: Math.round(baseTax * 100) / 100,
    grossTax: Math.round(grossTax * 100) / 100,
    surtax: Math.round(surtax * 100) / 100,
    healthPremium: Math.round(healthPremium * 100) / 100,
    credits: {
      bpa: Math.round(bpaCredit * 100) / 100,
      age: Math.round(ageCredit * 100) / 100,
      pension: Math.round(pensionCredit * 100) / 100,
      payroll: Math.round(payrollCredit * 100) / 100,
      dividend: Math.round(dividendCredit * 100) / 100,
      total: Math.round(totalCredits * 100) / 100,
    },
    layers,
  };
}

export function calculateProvincialTax(taxableIncome, province = 'ON', options = {}) {
  return calculateProvincialTaxDetailed(taxableIncome, province, options).tax;
}

/**
 * Calculate combined federal + provincial tax + OAS clawback + payroll taxes.
 * Exact CRA T1 flow:
 *   Line 23400 (Net Income before OAS clawback) -> Line 23500 (OAS Clawback)
 *   -> Line 23600/26000 (Taxable Income = Line 23400 - OAS Clawback)
 */
export function calculateCombinedTax(incomeBreakdown, province = 'ON', age = 40, inflationFactor = 1.0) {
  const {
    employmentIncome = 0,
    rrspIncome = 0,       // Regular RRSP withdrawals (do NOT qualify for Pension Credit)
    rrifIncome = 0,       // RRIF withdrawals (qualify for Pension Credit at 65+)
    rrspRrifIncome = 0,   // Legacy combined fallback if caller doesn't separate
    pensionIncome = 0,    // DB pension / annuity income (qualifies for Pension Credit)
    rentalIncome = 0,
    capitalGains = 0,
    dividendsEligible = 0,
    dividendsNonEligible = 0,
    otherIncome = 0,
    oasIncome = 0,
    cppIncome = 0,
    rrspDeduction = 0,
  } = incomeBreakdown;

  const totalRRSP = rrspIncome;
  const totalRRIF = rrifIncome;
  const totalRegistered = (totalRRSP + totalRRIF) > 0 ? (totalRRSP + totalRRIF) : rrspRrifIncome;

  // Capital gains (50% inclusion)
  const taxableCapitalGains = Math.max(0, capitalGains) * CAPITAL_GAINS_INCLUSION_RATE;

  // Dividend gross-ups
  const taxableDividendsEligible = dividendsEligible * (1 + DIVIDENDS.eligible.grossUp);
  const taxableDividendsNonEligible = dividendsNonEligible * (1 + DIVIDENDS.nonEligible.grossUp);

  // Total Income (Line 15000)
  const totalIncome = employmentIncome + totalRegistered + pensionIncome
    + rentalIncome + taxableCapitalGains + taxableDividendsEligible
    + taxableDividendsNonEligible + otherIncome + oasIncome + cppIncome;

  // Payroll taxes (CPP base + CPP enhanced + CPP2 + EI)
  const payrollTaxes = calculatePayrollTaxes(employmentIncome, inflationFactor);

  // Net Income Before Adjustments (Line 23400): deduct RRSP + CPP enhanced (1%) + CPP2 (Line 22215)
  const netIncomeBeforeOAS = Math.max(0, totalIncome - rrspDeduction - payrollTaxes.cppEnhanced - payrollTaxes.cpp2);

  // OAS Recovery Tax (Line 23500)
  let oasClawback = 0;
  const oasThresholdInflated = OAS.clawbackThreshold * inflationFactor;
  if (oasIncome > 0 && netIncomeBeforeOAS > oasThresholdInflated) {
    oasClawback = Math.min(oasIncome, (netIncomeBeforeOAS - oasThresholdInflated) * OAS.clawbackRate);
  }

  // Taxable Income (Line 23600 / 26000): Line 23500 OAS repayment is deductible from income!
  const taxableIncome = Math.max(0, netIncomeBeforeOAS - oasClawback);

  // Qualified Pension Income for Line 31400 Pension Income Credit:
  // RRIF qualifies at 65+; DB/eligible pension qualifies at any age; regular RRSP withdrawal does NOT qualify.
  const qualifiedPensionIncome = age >= 65
    ? (totalRRIF > 0 || totalRRSP > 0 ? totalRRIF : rrspRrifIncome) + pensionIncome
    : pensionIncome;

  const taxOptions = {
    province,
    age,
    pensionIncome: qualifiedPensionIncome,
    dividendsEligibleGrossUp: taxableDividendsEligible,
    dividendsNonEligibleGrossUp: taxableDividendsNonEligible,
    inflationFactor,
    payrollTaxes,
  };

  const fedDetail = calculateFederalTaxDetailed(taxableIncome, taxOptions);
  const provDetail = calculateProvincialTaxDetailed(taxableIncome, province, taxOptions);

  const federalTax = fedDetail.tax;
  const provincialTax = provDetail.tax;
  const incomeTaxOnly = federalTax + provincialTax;
  const totalTax = incomeTaxOnly + oasClawback + payrollTaxes.total;

  const actualCashIncome = employmentIncome + totalRegistered + pensionIncome
    + rentalIncome + capitalGains + dividendsEligible + dividendsNonEligible
    + otherIncome + oasIncome + cppIncome;

  const effectiveRate = actualCashIncome > 0 ? totalTax / actualCashIncome : 0;
  const marginal = getMarginalRate(taxableIncome, province, inflationFactor, provDetail.baseTax);

  return {
    federalTax: Math.round(federalTax * 100) / 100,
    provincialTax: Math.round(provincialTax * 100) / 100,
    ontarioSurtax: provDetail.surtax,
    ontarioHealthPremium: provDetail.healthPremium,
    payrollTaxes: payrollTaxes.total,
    payrollBreakdown: payrollTaxes,
    oasClawback: Math.round(oasClawback * 100) / 100,
    totalTax: Math.round(totalTax * 100) / 100,
    incomeTaxOnly: Math.round(incomeTaxOnly * 100) / 100,
    effectiveRate: Math.round(effectiveRate * 10000) / 10000,
    marginalRate: marginal,
    netIncomeForOAS: Math.round(netIncomeBeforeOAS * 100) / 100,
    taxableIncome: Math.round(taxableIncome * 100) / 100,
    totalIncome: Math.round(totalIncome * 100) / 100,
    afterTaxIncome: Math.round((actualCashIncome - totalTax) * 100) / 100,
    fedDetail,
    provDetail,
    oasThreshold: Math.round(oasThresholdInflated),
  };
}

/**
 * True combined marginal tax rate on the next dollar of ordinary income
 * (accounts for inflation-indexed brackets, Quebec 16.5% abatement, and Ontario Surtax multiplier).
 */
export function getMarginalRate(taxableIncome, province = 'ON', inflationFactor = 1.0, provBaseTax = null) {
  let federalRate = FEDERAL_BRACKETS[0].rate;
  for (const b of FEDERAL_BRACKETS) {
    if (taxableIncome >= b.min * inflationFactor) federalRate = b.rate;
  }

  const provData = PROVINCIAL_BRACKETS[province];
  let provincialRate = 0;
  if (provData) {
    provincialRate = provData.brackets[0].rate;
    for (const b of provData.brackets) {
      if (taxableIncome >= b.min * inflationFactor) provincialRate = b.rate;
    }
    // Quebec abatement reduces marginal federal rate by 16.5%
    if (provData.federalAbatement) {
      federalRate = federalRate * (1 - provData.federalAbatement);
    }
    // Ontario Surtax amplifies provincial marginal rate by 1.20x or 1.56x
    if (province === 'ON' && provData.surtax) {
      const baseTax = provBaseTax !== null
        ? provBaseTax
        : calculateProvincialTaxDetailed(taxableIncome, 'ON', { inflationFactor }).baseTax;
      let surtaxMult = 1.0;
      if (baseTax > provData.surtax.threshold1 * inflationFactor) surtaxMult += provData.surtax.rate1;
      if (baseTax > provData.surtax.threshold2 * inflationFactor) surtaxMult += provData.surtax.rate2;
      provincialRate = provincialRate * surtaxMult;
    }
  }

  return {
    federal: Math.round(federalRate * 10000) / 10000,
    provincial: Math.round(provincialRate * 10000) / 10000,
    combined: Math.round((federalRate + provincialRate) * 10000) / 10000,
  };
}

/**
 * Get merged Federal + Provincial combined bracket thresholds for UI bracket bars
 * and province-aware RRSP Meltdown presets.
 */
export function getCombinedTaxBrackets(province = 'ON', inflationFactor = 1.0) {
  const provData = PROVINCIAL_BRACKETS[province] || PROVINCIAL_BRACKETS.ON;
  const cuts = new Set([0]);

  for (const b of FEDERAL_BRACKETS) {
    if (b.max !== Infinity) cuts.add(Math.round(b.max * inflationFactor));
  }
  for (const b of provData.brackets) {
    if (b.max !== Infinity) cuts.add(Math.round(b.max * inflationFactor));
  }

  const sorted = Array.from(cuts).sort((a, b) => a - b);
  const combined = [];
  for (let i = 0; i < sorted.length; i++) {
    const min = sorted[i];
    const max = i + 1 < sorted.length ? sorted[i + 1] : Infinity;
    const probe = max === Infinity ? min + 10000 : (min + max) / 2;
    const rates = getMarginalRate(probe, province, inflationFactor);
    combined.push({
      min,
      max,
      federalRate: rates.federal,
      provincialRate: rates.provincial,
      combinedRate: rates.combined,
    });
  }
  return combined;
}

/**
 * Get province-aware RRSP Meltdown preset targets (in 2026 today's dollars).
 */
export function getMeltdownPresets(province = 'ON') {
  const provData = PROVINCIAL_BRACKETS[province] || PROVINCIAL_BRACKETS.ON;
  const lowestCombinedCap = Math.min(FEDERAL_BRACKETS[0].max, provData.brackets[0].max);
  const secondBracketCap = Math.min(FEDERAL_BRACKETS[1].max, provData.brackets[1]?.max || FEDERAL_BRACKETS[1].max);
  return {
    lowestBracket: lowestCombinedCap,
    oasThreshold: OAS.clawbackThreshold,
    secondBracket: secondBracketCap,
  };
}

/**
 * Optimal Pension Income Splitting (Form T1032 — up to maxPercent, max 50%).
 * Searches split amounts (0% to maxPercent in fine steps) to genuinely minimize
 * combined household tax + OAS clawback, using full income of both spouses.
 */
export function optimizePensionSplitting(
  p1IncomeObj, p2IncomeObj,
  p1Age, p2Age, province, inflationFactor,
  maxSplitPercent = 0.50
) {
  const maxPct = Math.min(0.50, Math.max(0, maxSplitPercent));
  const p1Eligible = (p1Age >= 65 ? (p1IncomeObj.rrifIncome || 0) : 0) + (p1IncomeObj.pensionIncome || 0);
  const p2Eligible = (p2Age >= 65 ? (p2IncomeObj.rrifIncome || 0) : 0) + (p2IncomeObj.pensionIncome || 0);

  if (maxPct <= 0 || (p1Eligible <= 0 && p2Eligible <= 0)) {
    return {
      p1Tax: calculateCombinedTax(p1IncomeObj, province, p1Age, inflationFactor),
      p2Tax: calculateCombinedTax(p2IncomeObj, province, p2Age, inflationFactor),
      splitAmount: 0,
      direction: null,
      taxSaved: 0,
    };
  }

  const baseP1Tax = calculateCombinedTax(p1IncomeObj, province, p1Age, inflationFactor);
  const baseP2Tax = calculateCombinedTax(p2IncomeObj, province, p2Age, inflationFactor);
  const baseTotal = baseP1Tax.totalTax + baseP2Tax.totalTax;

  let best = {
    p1Tax: baseP1Tax,
    p2Tax: baseP2Tax,
    totalTax: baseTotal,
    splitAmount: 0,
    direction: null,
  };

  // Helper to evaluate transferring `amt` of eligible pension from donor to recipient
  const evaluate = (direction, amt) => {
    const p1Mod = { ...p1IncomeObj };
    const p2Mod = { ...p2IncomeObj };
    if (direction === 'p1ToP2') {
      // Deduct from p1 rrifIncome first, then pensionIncome; add to p2 pensionIncome
      const fromRrif = Math.min(amt, p1Age >= 65 ? (p1Mod.rrifIncome || 0) : 0);
      const fromPen = amt - fromRrif;
      p1Mod.rrifIncome = (p1Mod.rrifIncome || 0) - fromRrif;
      p1Mod.pensionIncome = (p1Mod.pensionIncome || 0) - fromPen;
      p2Mod.pensionIncome = (p2Mod.pensionIncome || 0) + amt;
    } else {
      const fromRrif = Math.min(amt, p2Age >= 65 ? (p2Mod.rrifIncome || 0) : 0);
      const fromPen = amt - fromRrif;
      p2Mod.rrifIncome = (p2Mod.rrifIncome || 0) - fromRrif;
      p2Mod.pensionIncome = (p2Mod.pensionIncome || 0) - fromPen;
      p1Mod.pensionIncome = (p1Mod.pensionIncome || 0) + amt;
    }
    const t1 = calculateCombinedTax(p1Mod, province, p1Age, inflationFactor);
    const t2 = calculateCombinedTax(p2Mod, province, p2Age, inflationFactor);
    const total = t1.totalTax + t2.totalTax;
    if (total < best.totalTax - 0.5) {
      best = { p1Tax: t1, p2Tax: t2, totalTax: total, splitAmount: Math.round(amt), direction };
    }
  };

  // Coarse + fine search (10 steps = 5% increments up to maxPct)
  const steps = 10;
  if (p1Eligible > 0 && baseP1Tax.netIncomeForOAS >= baseP2Tax.netIncomeForOAS) {
    for (let i = 1; i <= steps; i++) {
      evaluate('p1ToP2', p1Eligible * (maxPct * i / steps));
    }
  }
  if (p2Eligible > 0 && baseP2Tax.netIncomeForOAS >= baseP1Tax.netIncomeForOAS) {
    for (let i = 1; i <= steps; i++) {
      evaluate('p2ToP1', p2Eligible * (maxPct * i / steps));
    }
  }

  return {
    p1Tax: best.p1Tax,
    p2Tax: best.p2Tax,
    splitAmount: best.splitAmount,
    direction: best.direction,
    taxSaved: Math.round((baseTotal - best.totalTax) * 100) / 100,
  };
}

/**
 * Legacy simple pension splitting export (kept for backwards compatibility).
 */
export function calculatePensionSplitting(
  person1PensionIncome, person2PensionIncome,
  person1OtherIncome, person2OtherIncome,
  splitPercent, person1Age, person2Age
) {
  const split = Math.min(0.5, Math.max(0, splitPercent));
  const p1CanSplit = person1Age >= 65;
  const p2CanSplit = person2Age >= 65;
  let p1Pension = person1PensionIncome;
  let p2Pension = person2PensionIncome;
  const p1Total = person1PensionIncome + person1OtherIncome;
  const p2Total = person2PensionIncome + person2OtherIncome;

  if (p1Total > p2Total && p1CanSplit) {
    const splitAmount = person1PensionIncome * split;
    p1Pension -= splitAmount;
    p2Pension += splitAmount;
  } else if (p2Total > p1Total && p2CanSplit) {
    const splitAmount = person2PensionIncome * split;
    p2Pension -= splitAmount;
    p1Pension += splitAmount;
  }

  return { person1PensionIncome: p1Pension, person2PensionIncome: p2Pension };
}
