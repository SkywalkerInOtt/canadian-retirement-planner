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
  CANADA_EMPLOYMENT_AMOUNT_2026,
  PROVINCIAL_BRACKETS,
  DIVIDENDS, PROVINCIAL_DTC,
  CAPITAL_GAINS_INCLUSION_RATE,
  PENSION_INCOME_CREDIT_AMOUNT, PENSION_INCOME_CREDIT_RATE,
  AGE_CREDIT,
  OAS,
  PAYROLL_TAXES,
} from './constants.js?v=2.15';

/**
 * Resolve monotonic indexed/fixed bracket thresholds for a given inflationFactor.
 */
function resolveBracketBounds(brackets, inflationFactor = 1.0) {
  let prevMax = 0;
  return brackets.map(b => {
    const rawMin = b.minIndexed === false ? b.min : b.min * inflationFactor;
    const min = Math.max(prevMax, rawMin);
    let max;
    if (b.max === Infinity) {
      max = Infinity;
    } else {
      const rawMax = b.maxIndexed === false ? b.max : b.max * inflationFactor;
      max = Math.max(min, rawMax);
    }
    prevMax = max;
    return { min, max, rate: b.rate };
  });
}

/**
 * Calculate progressive tax and return both total and bracket-by-bracket breakdown.
 */
export function calcProgressiveTaxBreakdown(taxableIncome, brackets, inflationFactor = 1.0) {
  let tax = 0;
  const layers = [];
  const resolved = resolveBracketBounds(brackets, inflationFactor);
  for (const bracket of resolved) {
    const { min, max, rate } = bracket;
    const width = max === Infinity ? Infinity : max - min;
    let amountInBracket = 0;
    if (taxableIncome > min && width > 0) {
      amountInBracket = Math.min(taxableIncome, max) - min;
      tax += amountInBracket * rate;
    }
    layers.push({
      min: Math.round(min),
      max: max === Infinity ? Infinity : Math.round(max),
      rate,
      taxableInBracket: Math.round(amountInBracket * 100) / 100,
      taxInBracket: Math.round(amountInBracket * rate * 100) / 100,
      roomRemaining: width === Infinity ? Infinity : Math.max(0, Math.round(max - Math.max(taxableIncome, min))),
    });
  }
  return { tax: Math.max(0, tax), layers };
}

/**
 * Calculate CPP/QPP (Base + First Enhancement), CPP2, EI, and QC QPIP payroll deductions.
 * - CPP Basic Exemption ($3,500) is statutorily frozen in nominal dollars (CPP Act s. 20).
 * - Workers aged 70+ are statutorily exempt from CPP/QPP/CPP2 (EI/QPIP still apply).
 * - Quebec residents pay QPP (6.30%), reduced EI (1.30%), and QPIP (0.43%).
 */
export function calculatePayrollTaxes(employmentIncome, inflationFactor = 1.0, age = 40, province = 'ON') {
  if (employmentIncome <= 0) {
    return { cppBase: 0, cppEnhanced: 0, cpp: 0, cpp2: 0, ei: 0, qpip: 0, total: 0 };
  }

  const isQC = province === 'QC';
  const cppYMPE = PAYROLL_TAXES.cppYMPE * inflationFactor;
  const cppBasicExemption = PAYROLL_TAXES.cppBasicExemption; // Frozen at $3,500 nominal by law
  const cppYAMPE = PAYROLL_TAXES.cppYAMPE * inflationFactor;
  const eiMaxInsurableEarnings = PAYROLL_TAXES.eiMaxInsurableEarnings * inflationFactor;

  let cppBase = 0;
  let cppEnhanced = 0;
  let cpp2 = 0;
  if (age < 70) {
    if (employmentIncome > cppBasicExemption) {
      const pensionable = Math.min(employmentIncome, cppYMPE) - cppBasicExemption;
      const baseRate = isQC ? PAYROLL_TAXES.qppBaseRate : PAYROLL_TAXES.cppBaseRate;
      const enhRate = isQC ? PAYROLL_TAXES.qppEnhancedRate : PAYROLL_TAXES.cppEnhancedRate;
      cppBase = pensionable * baseRate;
      cppEnhanced = pensionable * enhRate;
    }
    if (employmentIncome > cppYMPE) {
      const additionalPensionable = Math.min(employmentIncome, cppYAMPE) - cppYMPE;
      cpp2 = additionalPensionable * PAYROLL_TAXES.cpp2Rate;
    }
  }

  const insurable = Math.min(employmentIncome, eiMaxInsurableEarnings);
  const ei = insurable * (isQC ? PAYROLL_TAXES.qcEiRate : PAYROLL_TAXES.eiRate);
  const qpip = isQC
    ? Math.min(employmentIncome, PAYROLL_TAXES.qpipMaxInsurableEarnings * inflationFactor) * PAYROLL_TAXES.qpipRate
    : 0;
  const cpp = cppBase + cppEnhanced;

  return {
    cppBase: Math.round(cppBase * 100) / 100,
    cppEnhanced: Math.round(cppEnhanced * 100) / 100,
    cpp: Math.round(cpp * 100) / 100,
    cpp2: Math.round(cpp2 * 100) / 100,
    ei: Math.round(ei * 100) / 100,
    qpip: Math.round(qpip * 100) / 100,
    total: Math.round((cpp + cpp2 + ei + qpip) * 100) / 100,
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
    employmentIncome = 0,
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

  // Canada Employment Amount (Line 31260 — $1,501 in 2026, indexed to CPI)
  const employmentCredit = employmentIncome > 0
    ? Math.min(employmentIncome, CANADA_EMPLOYMENT_AMOUNT_2026 * inflationFactor) * FEDERAL_CREDIT_RATE
    : 0;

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

  // CPP/QPP base + EI + QPIP credit (14%)
  const payrollCredit = payrollTaxes
    ? (payrollTaxes.cppBase + payrollTaxes.ei + (payrollTaxes.qpip || 0)) * FEDERAL_CREDIT_RATE
    : 0;

  // Federal dividend tax credits
  const dividendCredit =
    (dividendsEligibleGrossUp > 0 ? dividendsEligibleGrossUp * DIVIDENDS.eligible.federalDTC : 0) +
    (dividendsNonEligibleGrossUp > 0 ? dividendsNonEligibleGrossUp * DIVIDENDS.nonEligible.federalDTC : 0);

  const totalCredits = bpaCredit + employmentCredit + ageCredit + pensionCredit + payrollCredit + dividendCredit;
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
      employment: Math.round(employmentCredit * 100) / 100,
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
    employmentIncome = 0,
    pensionIncome = 0,
    dividendsEligibleGrossUp = 0,
    dividendsNonEligibleGrossUp = 0,
    inflationFactor = 1.0,
    payrollTaxes = null,
    familyNetIncome = null,
  } = options;

  const provData = PROVINCIAL_BRACKETS[province];
  if (!provData || taxableIncome <= 0) {
    return {
      tax: 0, baseTax: 0, surtaxBaseTax: 0, grossTax: 0, surtax: 0, healthPremium: 0,
      credits: {}, layers: provData ? calcProgressiveTaxBreakdown(0, provData.brackets, inflationFactor).layers : [],
    };
  }

  const { tax: grossTax, layers } = calcProgressiveTaxBreakdown(taxableIncome, provData.brackets, inflationFactor);
  const lowestRate = provData.brackets[0].rate;

  // Provincial BPA credit
  const bpaCredit = (provData.bpa * inflationFactor) * lowestRate;

  // Yukon also provides a provincial Canada Employment Amount credit
  const employmentCredit = (provData.hasEmploymentCredit && employmentIncome > 0)
    ? Math.min(employmentIncome, CANADA_EMPLOYMENT_AMOUNT_2026 * inflationFactor) * lowestRate
    : 0;

  // Provincial Age Credit & Pension Income Credit
  let ageCredit = 0;
  let pensionCredit = 0;
  if (province === 'QC' && provData.ageCredit && provData.pensionCredit) {
    // Revenu Québec Line 361 (Schedule B): Age Amount + Retirement Income Amount are summed,
    // then phased out together at 18.75% of Net Family Income above threshold ($42,955 in 2026).
    const qcAgeBase = age >= 65 ? provData.ageCredit.amount * inflationFactor : 0;
    const qcPenBase = pensionIncome > 0
      ? Math.min(pensionIncome, provData.pensionCredit.amount * inflationFactor)
      : 0;
    const combinedBase = qcAgeBase + qcPenBase;
    if (combinedBase > 0) {
      const netFam = familyNetIncome !== null ? familyNetIncome : taxableIncome;
      const excess = Math.max(0, netFam - provData.ageCredit.threshold * inflationFactor);
      const reducedTotal = Math.max(0, combinedBase - excess * provData.ageCredit.clawbackRate);
      const ratio = reducedTotal / combinedBase;
      ageCredit = qcAgeBase * ratio * lowestRate;
      pensionCredit = qcPenBase * ratio * lowestRate;
    }
  } else {
    if (age >= 65 && provData.ageCredit) {
      let ageAmt = provData.ageCredit.amount * inflationFactor;
      const excess = Math.max(0, taxableIncome - provData.ageCredit.threshold * inflationFactor);
      ageAmt = Math.max(0, ageAmt - excess * provData.ageCredit.clawbackRate);
      ageCredit = ageAmt * lowestRate;
    }
    if (pensionIncome > 0 && provData.pensionCredit) {
      const penCap = provData.pensionCredit.amount * (provData.pensionCredit.indexed ? inflationFactor : 1);
      pensionCredit = Math.min(pensionIncome, penCap) * lowestRate;
    }
  }

  // Provincial CPP base + EI credit (QC folds QPP/EI into Line 350 BPA — no separate provincial credit)
  const payrollCredit = (payrollTaxes && province !== 'QC')
    ? (payrollTaxes.cppBase + payrollTaxes.ei) * lowestRate
    : 0;

  // Provincial Dividend Tax Credits
  let dividendCredit = 0;
  const dtcRates = PROVINCIAL_DTC[province];
  if (dtcRates) {
    if (dividendsEligibleGrossUp > 0) dividendCredit += dividendsEligibleGrossUp * dtcRates.eligible;
    if (dividendsNonEligibleGrossUp > 0) dividendCredit += dividendsNonEligibleGrossUp * dtcRates.nonEligible;
  }

  const nonDtcCredits = bpaCredit + employmentCredit + ageCredit + pensionCredit + payrollCredit;
  const taxBeforeDtc = Math.max(0, grossTax - nonDtcCredits);
  const totalCredits = nonDtcCredits + dividendCredit;

  // Ontario Surtax (Form ON428): calculated on Basic Ontario Tax BEFORE Ontario Dividend Tax Credit (since 2014)!
  let surtax = 0;
  let baseTax = 0;
  if (province === 'ON' && provData.surtax) {
    const t1 = provData.surtax.threshold1 * inflationFactor;
    const t2 = provData.surtax.threshold2 * inflationFactor;
    if (taxBeforeDtc > t1) surtax += (taxBeforeDtc - t1) * provData.surtax.rate1;
    if (taxBeforeDtc > t2) surtax += (taxBeforeDtc - t2) * provData.surtax.rate2;
    baseTax = Math.max(0, taxBeforeDtc + surtax - dividendCredit);
  } else {
    baseTax = Math.max(0, taxBeforeDtc - dividendCredit);
  }

  // Ontario Health Premium
  let healthPremium = 0;
  if (province === 'ON' && provData.hasHealthPremium) {
    healthPremium = calculateOntarioHealthPremium(taxableIncome);
  }

  const finalProvTax = Math.max(0, baseTax + healthPremium);

  return {
    tax: finalProvTax,
    baseTax: Math.round(baseTax * 100) / 100,
    surtaxBaseTax: Math.round(taxBeforeDtc * 100) / 100,
    grossTax: Math.round(grossTax * 100) / 100,
    surtax: Math.round(surtax * 100) / 100,
    healthPremium: Math.round(healthPremium * 100) / 100,
    credits: {
      bpa: Math.round(bpaCredit * 100) / 100,
      employment: Math.round(employmentCredit * 100) / 100,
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
export function calculateCombinedTax(incomeBreakdown, province = 'ON', age = 40, inflationFactor = 1.0, extraOpts = {}) {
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

  // Payroll taxes (CPP/QPP base + enhanced + CPP2 + EI + QC QPIP; exempt CPP/QPP at age 70+)
  const payrollTaxes = calculatePayrollTaxes(employmentIncome, inflationFactor, age, province);

  // Net Income Before Adjustments (Line 23400): deduct RRSP + CPP/QPP enhanced (1%) + CPP2 (Line 22215)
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
    employmentIncome,
    pensionIncome: qualifiedPensionIncome,
    dividendsEligibleGrossUp: taxableDividendsEligible,
    dividendsNonEligibleGrossUp: taxableDividendsNonEligible,
    inflationFactor,
    payrollTaxes,
    familyNetIncome: extraOpts.familyNetIncome ?? null,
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
  const marginal = getMarginalRate(taxableIncome, province, inflationFactor, provDetail.surtaxBaseTax);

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
    actualCashIncome: Math.round(actualCashIncome * 100) / 100,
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
 * (accounts for indexed/fixed brackets, Quebec 16.5% abatement, and Ontario Surtax multiplier).
 */
export function getMarginalRate(taxableIncome, province = 'ON', inflationFactor = 1.0, provSurtaxBaseTax = null) {
  let federalRate = FEDERAL_BRACKETS[0].rate;
  for (const b of FEDERAL_BRACKETS) {
    if (taxableIncome >= b.min * inflationFactor) federalRate = b.rate;
  }

  const provData = PROVINCIAL_BRACKETS[province];
  let provincialRate = 0;
  if (provData) {
    const resolvedProv = resolveBracketBounds(provData.brackets, inflationFactor);
    provincialRate = resolvedProv[0].rate;
    for (const b of resolvedProv) {
      if (taxableIncome >= b.min && (b.max > b.min)) provincialRate = b.rate;
    }
    // Quebec abatement reduces marginal federal rate by 16.5%
    if (provData.federalAbatement) {
      federalRate = federalRate * (1 - provData.federalAbatement);
    }
    // Ontario Surtax amplifies provincial marginal rate by 1.20x or 1.56x (based on pre-DTC basic tax)
    if (province === 'ON' && provData.surtax) {
      const surtaxBase = provSurtaxBaseTax !== null
        ? provSurtaxBaseTax
        : calculateProvincialTaxDetailed(taxableIncome, 'ON', { inflationFactor }).surtaxBaseTax;
      let surtaxMult = 1.0;
      if (surtaxBase > provData.surtax.threshold1 * inflationFactor) surtaxMult += provData.surtax.rate1;
      if (surtaxBase > provData.surtax.threshold2 * inflationFactor) surtaxMult += provData.surtax.rate2;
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
  for (const b of resolveBracketBounds(provData.brackets, inflationFactor)) {
    if (b.max !== Infinity) cuts.add(Math.round(b.max));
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
 * - Preserves income character separation (rrifIncome vs DB pensionIncome) so recipients
 *   under age 65 do NOT improperly receive the $2,000 Pension Income Credit on split RRIF
 *   per ITA s. 118(3)/(7).
 * - Evaluates both directions (including $2,000 credit-unlocking splits) across critical
 *   thresholds + fine grid to genuinely minimize household tax + OAS clawback.
 * - Passes combined Net Family Income for Quebec Line 361 phase-out accuracy.
 */
export function optimizePensionSplitting(
  p1IncomeObj, p2IncomeObj,
  p1Age, p2Age, province, inflationFactor,
  maxSplitPercent = 0.50
) {
  const maxPct = Math.min(0.50, Math.max(0, maxSplitPercent));
  // Revenu Québec Schedule Q requires donor to be 65+ for provincial pension splitting;
  // federally DB pension can split at any age, RRIF at 65+.
  const isQC = province === 'QC';
  const p1Eligible = (p1Age >= 65 ? (p1IncomeObj.rrifIncome || 0) : 0)
    + ((!isQC || p1Age >= 65) ? (p1IncomeObj.pensionIncome || 0) : 0);
  const p2Eligible = (p2Age >= 65 ? (p2IncomeObj.rrifIncome || 0) : 0)
    + ((!isQC || p2Age >= 65) ? (p2IncomeObj.pensionIncome || 0) : 0);

  const calcPair = (inc1, inc2) => {
    if (!isQC) {
      return [
        calculateCombinedTax(inc1, province, p1Age, inflationFactor),
        calculateCombinedTax(inc2, province, p2Age, inflationFactor),
      ];
    }
    // Two-pass for QC Line 361 Net Family Income (converges in 1 pass since net income is invariant to Line 361 credit)
    const pre1 = calculateCombinedTax(inc1, province, p1Age, inflationFactor);
    const pre2 = calculateCombinedTax(inc2, province, p2Age, inflationFactor);
    const famNet = pre1.taxableIncome + pre2.taxableIncome;
    return [
      calculateCombinedTax(inc1, province, p1Age, inflationFactor, { familyNetIncome: famNet }),
      calculateCombinedTax(inc2, province, p2Age, inflationFactor, { familyNetIncome: famNet }),
    ];
  };

  const [baseP1Tax, baseP2Tax] = calcPair(p1IncomeObj, p2IncomeObj);
  if (maxPct <= 0 || (p1Eligible <= 0 && p2Eligible <= 0)) {
    return {
      p1Tax: baseP1Tax,
      p2Tax: baseP2Tax,
      splitAmount: 0,
      direction: null,
      taxSaved: 0,
    };
  }

  const baseTotal = baseP1Tax.totalTax + baseP2Tax.totalTax;
  let best = {
    p1Tax: baseP1Tax,
    p2Tax: baseP2Tax,
    totalTax: baseTotal,
    splitAmount: 0,
    direction: null,
  };

  // Helper to evaluate transferring `amt` while strictly preserving RRIF vs DB pension type
  const evaluate = (direction, amt) => {
    if (amt <= 0) return;
    const p1Mod = { ...p1IncomeObj };
    const p2Mod = { ...p2IncomeObj };
    if (direction === 'p1ToP2') {
      const availPen = (!isQC || p1Age >= 65) ? (p1Mod.pensionIncome || 0) : 0;
      const availRrif = p1Age >= 65 ? (p1Mod.rrifIncome || 0) : 0;
      // If recipient is < 65, split DB pension first so they legally qualify for Line 31400!
      let fromPen = 0, fromRrif = 0;
      if (p2Age < 65) {
        fromPen = Math.min(amt, availPen);
        fromRrif = Math.min(amt - fromPen, availRrif);
      } else {
        fromRrif = Math.min(amt, availRrif);
        fromPen = Math.min(amt - fromRrif, availPen);
      }
      p1Mod.rrifIncome = (p1Mod.rrifIncome || 0) - fromRrif;
      p1Mod.pensionIncome = (p1Mod.pensionIncome || 0) - fromPen;
      p2Mod.rrifIncome = (p2Mod.rrifIncome || 0) + fromRrif;
      p2Mod.pensionIncome = (p2Mod.pensionIncome || 0) + fromPen;
    } else {
      const availPen = (!isQC || p2Age >= 65) ? (p2Mod.pensionIncome || 0) : 0;
      const availRrif = p2Age >= 65 ? (p2Mod.rrifIncome || 0) : 0;
      let fromPen = 0, fromRrif = 0;
      if (p1Age < 65) {
        fromPen = Math.min(amt, availPen);
        fromRrif = Math.min(amt - fromPen, availRrif);
      } else {
        fromRrif = Math.min(amt, availRrif);
        fromPen = Math.min(amt - fromRrif, availPen);
      }
      p2Mod.rrifIncome = (p2Mod.rrifIncome || 0) - fromRrif;
      p2Mod.pensionIncome = (p2Mod.pensionIncome || 0) - fromPen;
      p1Mod.rrifIncome = (p1Mod.rrifIncome || 0) + fromRrif;
      p1Mod.pensionIncome = (p1Mod.pensionIncome || 0) + fromPen;
    }
    const [t1, t2] = calcPair(p1Mod, p2Mod);
    const total = t1.totalTax + t2.totalTax;
    if (total < best.totalTax - 0.5) {
      best = { p1Tax: t1, p2Tax: t2, totalTax: total, splitAmount: Math.round(amt), direction };
    }
  };

  const buildCandidates = (eligible, donorNet, recipNet) => {
    const cap = eligible * maxPct;
    const set = new Set();
    const steps = 25;
    for (let i = 1; i <= steps; i++) set.add(cap * i / steps);
    // Critical inflection points: $2,000 Pension Credit unlock, exact equalization, OAS threshold, Age Credit threshold
    const addClamped = (v) => { if (v > 0 && v <= cap) set.add(v); };
    addClamped(PENSION_INCOME_CREDIT_AMOUNT);
    addClamped((donorNet - recipNet) / 2);
    const oasLine = OAS.clawbackThreshold * inflationFactor;
    addClamped(donorNet - oasLine);
    addClamped(oasLine - recipNet);
    const ageLine = AGE_CREDIT.incomeThreshold * inflationFactor;
    addClamped(donorNet - ageLine);
    addClamped(ageLine - recipNet);
    return Array.from(set);
  };

  if (p1Eligible > 0) {
    for (const amt of buildCandidates(p1Eligible, baseP1Tax.netIncomeForOAS, baseP2Tax.netIncomeForOAS)) {
      evaluate('p1ToP2', amt);
    }
  }
  if (p2Eligible > 0) {
    for (const amt of buildCandidates(p2Eligible, baseP2Tax.netIncomeForOAS, baseP1Tax.netIncomeForOAS)) {
      evaluate('p2ToP1', amt);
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
