/**
 * CPP & OAS Benefit Calculator
 * Handles age adjustments, residency proration, deferral bonuses, and clawback.
 */

import { CPP, OAS } from './constants.js';

/**
 * Calculate annual CPP benefit based on start age and estimated percentage of max.
 * @param {number} startAge — Age to start CPP (60-70)
 * @param {number} percentOfMax — 0 to 1, what % of maximum benefit you qualify for
 * @param {number} currentAge — Current age for projection
 * @param {number} inflationRate — Annual inflation for future value adjustment
 * @returns {number} Annual CPP amount (in today's dollars if inflationRate=0, or nominal)
 */
export function calculateCPPAnnual(startAge, percentOfMax = 0.60, currentAge = 65, inflationRate = 0) {
  // Clamp start age
  const age = Math.max(CPP.earliestAge, Math.min(CPP.latestAge, startAge));

  // Base monthly amount at 65
  const baseMonthly = CPP.maxMonthlyAt65_2026 * percentOfMax;

  // Adjustment factor based on start age
  let adjustmentFactor = 1.0;
  if (age < CPP.standardAge) {
    const monthsEarly = (CPP.standardAge - age) * 12;
    adjustmentFactor = 1 - (monthsEarly * CPP.earlyReductionPerMonth);
  } else if (age > CPP.standardAge) {
    const monthsLate = (age - CPP.standardAge) * 12;
    adjustmentFactor = 1 + (monthsLate * CPP.lateIncreasePerMonth);
  }

  const monthlyBenefit = baseMonthly * adjustmentFactor;
  const annualBenefit = monthlyBenefit * 12;

  return Math.round(annualBenefit * 100) / 100;
}

/**
 * Calculate CPP amounts at different start ages for comparison.
 * @returns {object[]} Array of { age, monthly, annual, adjustmentPercent }
 */
export function compareCPPStartAges(percentOfMax = 0.60) {
  const results = [];
  for (let age = CPP.earliestAge; age <= CPP.latestAge; age++) {
    const annual = calculateCPPAnnual(age, percentOfMax);
    const monthly = annual / 12;
    let adjustmentPercent;
    if (age < CPP.standardAge) {
      adjustmentPercent = -((CPP.standardAge - age) * 12 * CPP.earlyReductionPerMonth * 100);
    } else if (age > CPP.standardAge) {
      adjustmentPercent = (age - CPP.standardAge) * 12 * CPP.lateIncreasePerMonth * 100;
    } else {
      adjustmentPercent = 0;
    }
    results.push({
      age,
      monthly: Math.round(monthly * 100) / 100,
      annual: Math.round(annual * 100) / 100,
      adjustmentPercent: Math.round(adjustmentPercent * 10) / 10,
    });
  }
  return results;
}

/**
 * Calculate breakeven age — when total CPP collected equals what you'd have gotten at 65.
 */
export function calculateCPPBreakeven(startAge, percentOfMax = 0.60) {
  const annualAtStart = calculateCPPAnnual(startAge, percentOfMax);
  const annualAt65 = calculateCPPAnnual(65, percentOfMax);

  if (startAge >= 65) {
    // Deferring: breakeven is when cumulative late payments exceed cumulative from 65
    let totalFromStart = 0;
    let totalFrom65 = 0;
    for (let age = 65; age <= 100; age++) {
      if (age >= startAge) totalFromStart += annualAtStart;
      totalFrom65 += annualAt65;
      if (totalFromStart > totalFrom65 && age > startAge) {
        return age;
      }
    }
    return null; // No breakeven within 100
  } else {
    // Starting early: breakeven is when Person starting at 65 catches up
    let totalEarly = 0;
    let total65 = 0;
    for (let age = startAge; age <= 100; age++) {
      totalEarly += annualAtStart;
      if (age >= 65) total65 += annualAt65;
      if (total65 > totalEarly && age > 65) {
        return age;
      }
    }
    return null;
  }
}

/**
 * Calculate annual OAS benefit.
 * @param {number} startAge — Age to start OAS (65-70)
 * @param {number} yearsInCanada — Years of Canadian residency after age 18
 * @param {number} currentAge — used to determine if 75+ enhancement applies
 * @returns {number} Annual OAS amount
 */
export function calculateOASAnnual(startAge, yearsInCanada = 40, currentAge = 65) {
  const age = Math.max(OAS.eligibilityAge, Math.min(OAS.maxDeferralAge, startAge));

  // Pro-rate for residency
  const residencyFactor = Math.min(1, Math.max(0,
    yearsInCanada / OAS.fullResidencyYears
  ));

  // Must have minimum residency
  if (yearsInCanada < OAS.minimumResidencyYears) return 0;

  // Determine base monthly amount based on age
  let baseMonthly;
  if (currentAge >= 75) {
    baseMonthly = OAS.maxMonthly75plus_2026;
  } else {
    baseMonthly = OAS.maxMonthly65to74_2026;
  }

  // Deferral bonus
  let deferralFactor = 1.0;
  if (age > OAS.eligibilityAge) {
    const monthsDeferred = (age - OAS.eligibilityAge) * 12;
    deferralFactor = 1 + (monthsDeferred * OAS.deferralIncreasePerMonth);
  }

  const monthlyBenefit = baseMonthly * residencyFactor * deferralFactor;
  const annualBenefit = monthlyBenefit * 12;

  return Math.round(annualBenefit * 100) / 100;
}

/**
 * Compare OAS start ages.
 */
export function compareOASStartAges(yearsInCanada = 40) {
  const results = [];
  for (let age = OAS.eligibilityAge; age <= OAS.maxDeferralAge; age++) {
    const annual = calculateOASAnnual(age, yearsInCanada, age);
    const monthly = annual / 12;
    const deferralPercent = (age - OAS.eligibilityAge) * 12 * OAS.deferralIncreasePerMonth * 100;
    results.push({
      age,
      monthly: Math.round(monthly * 100) / 100,
      annual: Math.round(annual * 100) / 100,
      deferralPercent: Math.round(deferralPercent * 10) / 10,
    });
  }
  return results;
}

/**
 * Calculate OAS clawback (recovery tax).
 * @param {number} netIncome — Total net income for the year
 * @param {number} oasAnnual — Annual OAS received
 * @returns {number} Amount of OAS to repay
 */
export function calculateOASClawback(netIncome, oasAnnual) {
  if (netIncome <= OAS.clawbackThreshold) return 0;

  const excess = netIncome - OAS.clawbackThreshold;
  const clawback = excess * OAS.clawbackRate;
  return Math.min(clawback, oasAnnual);
}

/**
 * Get CPP and OAS for a specific year during projection.
 * @param {number} projectionAge — Age in the projection year
 * @param {object} params — { cppStartAge, cppPercentMax, oasStartAge, oasYearsInCanada }
 * @returns {object} { cpp, oas }
 */
export function getGovernmentBenefitsForYear(projectionAge, params) {
  const {
    cppStartAge = 65,
    cppPercentMax = 0.60,
    oasStartAge = 65,
    oasYearsInCanada = 40,
  } = params;

  let cpp = 0;
  let oas = 0;

  // CPP: starts at elected age
  if (projectionAge >= cppStartAge) {
    cpp = calculateCPPAnnual(cppStartAge, cppPercentMax);
  }

  // OAS: starts at elected age (must be 65+)
  if (projectionAge >= oasStartAge) {
    oas = calculateOASAnnual(oasStartAge, oasYearsInCanada, projectionAge);
  }

  return { cpp, oas };
}
