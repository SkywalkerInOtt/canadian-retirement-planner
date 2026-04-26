/**
 * Tax Engine — Federal & Provincial Canadian Tax Calculator
 * Handles progressive tax brackets, credits, dividend treatment, capital gains,
 * OAS clawback, pension income splitting, and age credit.
 */

import {
  FEDERAL_BRACKETS, FEDERAL_BPA,
  PROVINCIAL_BRACKETS,
  DIVIDENDS, PROVINCIAL_DTC,
  CAPITAL_GAINS_INCLUSION_RATE,
  PENSION_INCOME_CREDIT_AMOUNT, PENSION_INCOME_CREDIT_RATE,
  AGE_CREDIT,
  OAS,
} from './constants.js';

/**
 * Calculate tax using progressive brackets.
 */
function calcProgressiveTax(taxableIncome, brackets) {
  let tax = 0;
  for (const bracket of brackets) {
    if (taxableIncome <= bracket.min) break;
    const taxableInBracket = Math.min(taxableIncome, bracket.max) - bracket.min;
    tax += taxableInBracket * bracket.rate;
  }
  return Math.max(0, tax);
}

/**
 * Calculate federal tax payable.
 * @param {number} taxableIncome
 * @param {object} options - { province, age, pensionIncome, dividendsEligible, dividendsNonEligible }
 * @returns {number} Federal tax payable
 */
export function calculateFederalTax(taxableIncome, options = {}) {
  const { province = 'ON', age = 40, pensionIncome = 0,
          dividendsEligibleGrossUp = 0, dividendsNonEligibleGrossUp = 0 } = options;

  if (taxableIncome <= 0) return 0;

  // Step 1: Gross federal tax
  let tax = calcProgressiveTax(taxableIncome, FEDERAL_BRACKETS);

  // Step 2: Basic Personal Amount credit
  tax -= FEDERAL_BPA * 0.15; // 15% non-refundable credit rate

  // Step 3: Age credit (65+)
  if (age >= AGE_CREDIT.minimumAge) {
    let ageAmount = AGE_CREDIT.federalAmount;
    const excess = Math.max(0, taxableIncome - AGE_CREDIT.incomeThreshold);
    ageAmount = Math.max(0, ageAmount - excess * AGE_CREDIT.clawbackRate);
    tax -= ageAmount * AGE_CREDIT.federalRate;
  }

  // Step 4: Pension income credit
  if (pensionIncome > 0) {
    const creditableAmount = Math.min(pensionIncome, PENSION_INCOME_CREDIT_AMOUNT);
    tax -= creditableAmount * PENSION_INCOME_CREDIT_RATE;
  }

  // Step 5: Dividend tax credits (federal)
  if (dividendsEligibleGrossUp > 0) {
    tax -= dividendsEligibleGrossUp * DIVIDENDS.eligible.federalDTC;
  }
  if (dividendsNonEligibleGrossUp > 0) {
    tax -= dividendsNonEligibleGrossUp * DIVIDENDS.nonEligible.federalDTC;
  }

  // Step 6: Quebec federal abatement
  const provData = PROVINCIAL_BRACKETS[province];
  if (provData && provData.federalAbatement) {
    const grossFedTax = calcProgressiveTax(taxableIncome, FEDERAL_BRACKETS);
    tax -= grossFedTax * provData.federalAbatement;
  }

  return Math.max(0, tax);
}

/**
 * Calculate provincial tax payable.
 */
export function calculateProvincialTax(taxableIncome, province = 'ON', options = {}) {
  const { age = 40, pensionIncome = 0,
          dividendsEligibleGrossUp = 0, dividendsNonEligibleGrossUp = 0 } = options;

  const provData = PROVINCIAL_BRACKETS[province];
  if (!provData || taxableIncome <= 0) return 0;

  // Step 1: Gross provincial tax
  let tax = calcProgressiveTax(taxableIncome, provData.brackets);

  // Step 2: Provincial basic personal amount credit
  const lowestRate = provData.brackets[0].rate;
  tax -= provData.bpa * lowestRate;

  // Step 3: Provincial dividend tax credits
  const dtcRates = PROVINCIAL_DTC[province];
  if (dtcRates) {
    if (dividendsEligibleGrossUp > 0) {
      tax -= dividendsEligibleGrossUp * dtcRates.eligible;
    }
    if (dividendsNonEligibleGrossUp > 0) {
      tax -= dividendsNonEligibleGrossUp * dtcRates.nonEligible;
    }
  }

  // Step 4: Ontario surtax
  if (province === 'ON' && provData.surtax) {
    const baseTax = Math.max(0, tax);
    let surtax = 0;
    if (baseTax > provData.surtax.threshold1) {
      surtax += (baseTax - provData.surtax.threshold1) * provData.surtax.rate1;
    }
    if (baseTax > provData.surtax.threshold2) {
      surtax += (baseTax - provData.surtax.threshold2) * provData.surtax.rate2;
    }
    tax += surtax;
  }

  return Math.max(0, tax);
}

/**
 * Calculate combined federal + provincial tax.
 * @param {object} incomeBreakdown
 *   { employmentIncome, rrspRrifIncome, pensionIncome, rentalIncome,
 *     capitalGains, dividendsEligible, dividendsNonEligible, otherIncome,
 *     rrspDeduction }
 * @param {string} province
 * @param {number} age
 * @returns {object} { federalTax, provincialTax, totalTax, effectiveRate, taxableIncome, oasClawback }
 */
export function calculateCombinedTax(incomeBreakdown, province = 'ON', age = 40) {
  const {
    employmentIncome = 0,
    rrspRrifIncome = 0,
    pensionIncome = 0,
    rentalIncome = 0,
    capitalGains = 0,
    dividendsEligible = 0,
    dividendsNonEligible = 0,
    otherIncome = 0,
    oasIncome = 0,
    cppIncome = 0,
    rrspDeduction = 0,
  } = incomeBreakdown;

  // Taxable capital gains (50% inclusion)
  const taxableCapitalGains = capitalGains * CAPITAL_GAINS_INCLUSION_RATE;

  // Dividend gross-ups
  const eligibleGrossUp = dividendsEligible * DIVIDENDS.eligible.grossUp;
  const nonEligibleGrossUp = dividendsNonEligible * DIVIDENDS.nonEligible.grossUp;
  const taxableDividendsEligible = dividendsEligible + eligibleGrossUp;
  const taxableDividendsNonEligible = dividendsNonEligible + nonEligibleGrossUp;

  // Total income
  const totalIncome = employmentIncome + rrspRrifIncome + pensionIncome
    + rentalIncome + taxableCapitalGains + taxableDividendsEligible
    + taxableDividendsNonEligible + otherIncome + oasIncome + cppIncome;

  // Taxable income after RRSP deduction
  const taxableIncome = Math.max(0, totalIncome - rrspDeduction);

  // Net income for OAS clawback (includes all income, excludes TFSA withdrawals)
  const netIncomeForOAS = taxableIncome;

  // OAS Clawback
  let oasClawback = 0;
  if (oasIncome > 0 && netIncomeForOAS > OAS.clawbackThreshold) {
    oasClawback = (netIncomeForOAS - OAS.clawbackThreshold) * OAS.clawbackRate;
    oasClawback = Math.min(oasClawback, oasIncome * 12); // Can't exceed total OAS
  }

  // Pension income = RRIF income (if 65+) + other pension income
  const qualifiedPensionIncome = age >= 65
    ? rrspRrifIncome + pensionIncome
    : pensionIncome;

  const taxOptions = {
    province,
    age,
    pensionIncome: qualifiedPensionIncome,
    dividendsEligibleGrossUp: eligibleGrossUp + dividendsEligible * 0, // just grossUp portion
    dividendsNonEligibleGrossUp: nonEligibleGrossUp + dividendsNonEligible * 0,
  };

  // Correct: pass full grossed-up dividend amounts for DTC calculation
  taxOptions.dividendsEligibleGrossUp = taxableDividendsEligible;
  taxOptions.dividendsNonEligibleGrossUp = taxableDividendsNonEligible;

  const federalTax = calculateFederalTax(taxableIncome, taxOptions);
  const provincialTax = calculateProvincialTax(taxableIncome, province, taxOptions);

  const totalTax = federalTax + provincialTax + oasClawback;
  const actualIncome = employmentIncome + rrspRrifIncome + pensionIncome
    + rentalIncome + capitalGains + dividendsEligible + dividendsNonEligible
    + otherIncome + oasIncome + cppIncome;
  const effectiveRate = actualIncome > 0 ? totalTax / actualIncome : 0;

  return {
    federalTax: Math.round(federalTax * 100) / 100,
    provincialTax: Math.round(provincialTax * 100) / 100,
    oasClawback: Math.round(oasClawback * 100) / 100,
    totalTax: Math.round(totalTax * 100) / 100,
    effectiveRate: Math.round(effectiveRate * 10000) / 10000,
    taxableIncome: Math.round(taxableIncome * 100) / 100,
    totalIncome: Math.round(totalIncome * 100) / 100,
    afterTaxIncome: Math.round((actualIncome - totalTax) * 100) / 100,
  };
}

/**
 * Calculate marginal tax rate for the next dollar of income.
 */
export function getMarginalRate(taxableIncome, province = 'ON') {
  let federalRate = 0;
  for (const bracket of FEDERAL_BRACKETS) {
    if (taxableIncome >= bracket.min) federalRate = bracket.rate;
  }

  const provData = PROVINCIAL_BRACKETS[province];
  let provincialRate = 0;
  if (provData) {
    for (const bracket of provData.brackets) {
      if (taxableIncome >= bracket.min) provincialRate = bracket.rate;
    }
  }

  return {
    federal: federalRate,
    provincial: provincialRate,
    combined: federalRate + provincialRate,
  };
}

/**
 * Pension income splitting calculation.
 * Splits up to 50% of eligible pension income to the lower-income spouse.
 * @returns {object} Optimized income amounts for both persons after splitting
 */
export function calculatePensionSplitting(
  person1PensionIncome, person2PensionIncome,
  person1OtherIncome, person2OtherIncome,
  splitPercent, person1Age, person2Age, province
) {
  // Validate split percent
  const split = Math.min(0.5, Math.max(0, splitPercent));

  // Determine who can split (must be 65+ for RRIF income)
  const p1CanSplit = person1Age >= 65;
  const p2CanSplit = person2Age >= 65;

  let p1Pension = person1PensionIncome;
  let p2Pension = person2PensionIncome;

  // Split from higher-income person to lower-income person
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

  return {
    person1PensionIncome: p1Pension,
    person2PensionIncome: p2Pension,
  };
}
