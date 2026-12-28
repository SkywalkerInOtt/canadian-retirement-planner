/**
 * CPP & OAS Benefit Calculator (2026 Official CRA/Service Canada Parameters)
 */

import { CPP, OAS } from './constants.js?v=2.15';

export function calculateCPPAnnual(startAge, percentOfMax = 0.60) {
  const age = Math.max(CPP.earliestAge, Math.min(CPP.latestAge, startAge));
  const baseMonthly = CPP.maxMonthlyAt65_2026 * percentOfMax;

  let adjustmentFactor = 1.0;
  if (age < CPP.standardAge) {
    const monthsEarly = (CPP.standardAge - age) * 12;
    adjustmentFactor = 1 - (monthsEarly * CPP.earlyReductionPerMonth);
  } else if (age > CPP.standardAge) {
    const monthsLate = (age - CPP.standardAge) * 12;
    adjustmentFactor = 1 + (monthsLate * CPP.lateIncreasePerMonth);
  }

  return Math.round(baseMonthly * adjustmentFactor * 12 * 100) / 100;
}

export function compareCPPStartAges(percentOfMax = 0.60) {
  const results = [];
  for (let age = CPP.earliestAge; age <= CPP.latestAge; age++) {
    const annual = calculateCPPAnnual(age, percentOfMax);
    const monthly = annual / 12;
    let adjustmentPercent = 0;
    if (age < CPP.standardAge) {
      adjustmentPercent = -((CPP.standardAge - age) * 12 * CPP.earlyReductionPerMonth * 100);
    } else if (age > CPP.standardAge) {
      adjustmentPercent = (age - CPP.standardAge) * 12 * CPP.lateIncreasePerMonth * 100;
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

export function calculateCPPBreakeven(startAge, percentOfMax = 0.60) {
  if (percentOfMax <= 0 || startAge === 65) return null;
  const annualAtStart = calculateCPPAnnual(startAge, percentOfMax);
  const annualAt65 = calculateCPPAnnual(65, percentOfMax);

  if (startAge > 65) {
    let totalFromStart = 0;
    let totalFrom65 = 0;
    for (let age = 65; age <= 100; age++) {
      if (age >= startAge) totalFromStart += annualAtStart;
      totalFrom65 += annualAt65;
      // Year `age` completes upon turning `age + 1` (e.g. 70 vs 65 breaks even at age 82, undiscounted)
      if (totalFromStart >= totalFrom65 && age >= startAge) return age + 1;
    }
    return null;
  } else {
    let totalEarly = 0;
    let total65 = 0;
    for (let age = startAge; age <= 100; age++) {
      totalEarly += annualAtStart;
      if (age >= 65) total65 += annualAt65;
      if (total65 >= totalEarly && age >= 65) return age + 1;
    }
    return null;
  }
}

export function calculateOASAnnual(startAge, yearsInCanada = 40, currentAge = 65) {
  const age = Math.max(OAS.eligibilityAge, Math.min(OAS.maxDeferralAge, startAge));
  if (yearsInCanada < OAS.minimumResidencyYears) return 0;

  const residencyFactor = Math.min(1, Math.max(0, yearsInCanada / OAS.fullResidencyYears));
  const baseMonthly = currentAge >= 75 ? OAS.maxMonthly75plus_2026 : OAS.maxMonthly65to74_2026;

  let deferralFactor = 1.0;
  if (age > OAS.eligibilityAge) {
    const monthsDeferred = (age - OAS.eligibilityAge) * 12;
    deferralFactor = 1 + (monthsDeferred * OAS.deferralIncreasePerMonth);
  }

  return Math.round(baseMonthly * residencyFactor * deferralFactor * 12 * 100) / 100;
}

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

export function calculateOASClawback(netIncome, oasAnnual, inflationFactor = 1.0) {
  const threshold = OAS.clawbackThreshold * inflationFactor;
  if (netIncome <= threshold) return 0;
  return Math.min(oasAnnual, (netIncome - threshold) * OAS.clawbackRate);
}

export function getGovernmentBenefitsForYear(projectionAge, params) {
  const {
    cppStartAge = 65,
    cppPercentMax = 0.60,
    oasStartAge = 65,
    oasYearsInCanada = 40,
  } = params;

  let cpp = 0;
  let oas = 0;

  if (projectionAge >= cppStartAge) {
    cpp = calculateCPPAnnual(cppStartAge, cppPercentMax);
  }
  if (projectionAge >= oasStartAge) {
    oas = calculateOASAnnual(oasStartAge, oasYearsInCanada, projectionAge);
  }

  return { cpp, oas };
}
