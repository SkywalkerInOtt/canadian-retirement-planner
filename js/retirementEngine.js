/**
 * Retirement Projection Engine
 * Runs year-by-year simulation from current age to projection end age.
 * Combines all income sources, account projections, and tax calculations.
 */

import { calculateCombinedTax, calculatePensionSplitting } from './taxEngine.js';
import { getGovernmentBenefitsForYear } from './cppOas.js';
import {
  projectRRSP, projectRRIF, projectTFSA, projectNonRegistered,
  shouldConvertToRRIF, convertRRSPtoRRIF, suggestWithdrawalOrder,
} from './accounts.js';
import {
  calculateTotalRentalIncome, projectRentalPropertyYear,
  calculateTotalPropertyEquity,
} from './rentalIncome.js';
import { getRRIFMinPercent, DEFAULTS, OAS, TFSA_ANNUAL_LIMIT_2026 } from './constants.js';

/**
 * Run full retirement projection.
 * @param {object} planData — Complete plan data from JSON
 * @returns {object} { yearByYear: [...], summary: {...} }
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
  const projectionEndAge = settings.projectionEndAge || DEFAULTS.projectionEndAge;
  const targetSpending = settings.targetRetirementSpending || DEFAULTS.targetRetirementSpending;

  // Pension splitting settings
  const pensionSplitting = settings.pensionSplitting || { enabled: false, percent: 0.50 };

  // RRSP meltdown settings (early retirement strategy)
  const rrspMeltdown = settings.rrspMeltdown || { enabled: false, targetIncome: 58523 };

  // Initialize state for both persons
  const state = {
    p1: initPersonState(person1),
    p2: initPersonState(person2),
    rentalProperties: JSON.parse(JSON.stringify(rentalProperties)),
  };

  const yearByYear = [];
  const currentYear = new Date().getFullYear();

  // Determine the primary person's current age (drives projection length)
  const p1CurrentAge = state.p1.currentAge;
  const p2CurrentAge = state.p2.currentAge;
  const startAge = Math.min(p1CurrentAge, p2CurrentAge || 999);
  const maxAge = projectionEndAge;

  // Run year by year
  for (let p1Age = p1CurrentAge; p1Age <= maxAge; p1Age++) {
    const year = currentYear + (p1Age - p1CurrentAge);
    const p2Age = p2CurrentAge > 0 ? p2CurrentAge + (p1Age - p1CurrentAge) : 0;
    const yearsFromNow = p1Age - p1CurrentAge;

    // Inflation factor for this year
    const inflationFactor = Math.pow(1 + inflationRate, yearsFromNow);
    const targetSpendingNominal = targetSpending * inflationFactor;

    // ── Person 1 ──────────────────────────────────────────────────────────────
    const p1Result = projectPersonYear(state.p1, p1Age, person1, inflationFactor, inflationRate);

    // ── Person 2 ──────────────────────────────────────────────────────────────
    let p2Result = null;
    if (state.p2.currentAge > 0) {
      p2Result = projectPersonYear(state.p2, p2Age, person2, inflationFactor, inflationRate);
    }

    // ── Rental Income ─────────────────────────────────────────────────────────
    const rentalResult = calculateTotalRentalIncome(state.rentalProperties);
    const totalRentalNet = rentalResult.totalNet;

    // Project rental properties to next year
    state.rentalProperties = state.rentalProperties.map(prop =>
      projectRentalPropertyYear(
        prop,
        (settings.rentIncreaseRate ?? DEFAULTS.rentIncreaseRate * 100) / 100,
        inflationRate,
        (settings.propertyAppreciationRate ?? DEFAULTS.propertyAppreciationRate * 100) / 100,
      )
    );

    // ── Other Income ──────────────────────────────────────────────────────────
    let otherIncomeTotal = 0;
    for (const item of otherIncome) {
      if (year >= (item.startYear || 0) && year <= (item.endYear || 9999)) {
        otherIncomeTotal += (item.annualAmount || 0) * inflationFactor;
      }
    }

    // ── Government Benefits ───────────────────────────────────────────────────
    const p1Benefits = getGovernmentBenefitsForYear(p1Age, {
      cppStartAge: person1.cppStartAge ?? 65,
      cppPercentMax: (person1.cppPercentOfMax ?? 60) / 100,
      oasStartAge: person1.oasStartAge ?? 65,
      oasYearsInCanada: person1.oasYearsInCanada ?? 40,
    });

    let p2Benefits = { cpp: 0, oas: 0 };
    if (p2Age > 0) {
      p2Benefits = getGovernmentBenefitsForYear(p2Age, {
        cppStartAge: person2.cppStartAge ?? 65,
        cppPercentMax: (person2.cppPercentOfMax ?? 60) / 100,
        oasStartAge: person2.oasStartAge ?? 65,
        oasYearsInCanada: person2.oasYearsInCanada ?? 40,
      });
    }

    // ── Determine retirement withdrawals needed ───────────────────────────────
    const p1Retired = p1Age >= (person1.retirementAge || 65);
    const p2Retired = p2Age > 0 && p2Age >= (person2.retirementAge || 65);

    // Employment income
    const p1Employment = p1Retired ? 0 : (p1Result.employmentIncome || 0);
    const p2Employment = (p2Result && !p2Retired) ? (p2Result.employmentIncome || 0) : 0;

    // Total pre-tax income before withdrawals
    const totalFixedIncome = p1Employment + p2Employment
      + p1Benefits.cpp + p1Benefits.oas + p2Benefits.cpp + p2Benefits.oas
      + totalRentalNet + otherIncomeTotal;

    // RRIF minimum withdrawals (mandatory)
    let p1RRIFMin = 0, p2RRIFMin = 0;
    if (state.p1.rrifBalance > 0) {
      const ageForMin = person1.useSpouseAgeForRRIF && p2Age > 0 ? Math.min(p1Age, p2Age) : p1Age;
      p1RRIFMin = state.p1.rrifBalance * getRRIFMinPercent(ageForMin);
    }
    if (state.p2.rrifBalance > 0) {
      const ageForMin = person2.useSpouseAgeForRRIF ? Math.min(p2Age, p1Age) : p2Age;
      p2RRIFMin = state.p2.rrifBalance * getRRIFMinPercent(ageForMin);
    }

    // ── Iterative Tax Solver (Exact Withdrawal Loop) ──────────────────────────
    // Instead of estimating taxes with a static 30% gross-up, this loop iterates
    // up to 5 times to find the exact gross withdrawal needed to net the target.
    let iterations = 0;
    const maxIterations = 10;
    let requestedShortfall = Math.max(0, targetSpendingNominal - totalFixedIncome);

    let p1Withdrawals = { rrif: p1RRIFMin, rrsp: 0, tfsa: 0, nonReg: 0 };
    let p2Withdrawals = { rrif: p2RRIFMin, rrsp: 0, tfsa: 0, nonReg: 0 };
    let p1MeltdownAmount = 0, p2MeltdownAmount = 0;
    let p1MeltdownToTFSA = 0, p2MeltdownToTFSA = 0;
    let p1MeltdownToNonReg = 0, p2MeltdownToNonReg = 0;
    let p1Tax = null, p2Tax = null;
    let p1NonRegTmp = null, p2NonRegTmp = null;
    let householdPreTax = 0, householdTax = 0, householdAfterTax = 0, surplus = 0;

    const p1ReceivingOAS = p1Benefits.oas > 0;
    const p2ReceivingOAS = p2Benefits.oas > 0;

    while (iterations < maxIterations) {
      p1Withdrawals = { rrif: p1RRIFMin, rrsp: 0, tfsa: 0, nonReg: 0 };
      p2Withdrawals = { rrif: p2RRIFMin, rrsp: 0, tfsa: 0, nonReg: 0 };
      p1MeltdownAmount = 0; p2MeltdownAmount = 0;

      if (p1Retired && requestedShortfall > 0) {
        const p1Share = p2Retired ? requestedShortfall * 0.5 : requestedShortfall;
        const p2Share = p2Retired ? requestedShortfall * 0.5 : 0;

        const p1FixedTaxable = p1Employment + p1Benefits.cpp + p1Benefits.oas + (totalRentalNet / (p2Age > 0 ? 2 : 1)) + (otherIncomeTotal / (p2Age > 0 ? 2 : 1));

        p1Withdrawals = suggestWithdrawalOrder(
          p1Share + p1RRIFMin,
          { rrsp: state.p1.rrspBalance, rrif: state.p1.rrifBalance, tfsa: state.p1.tfsaBalance, nonReg: state.p1.nonRegBalance },
          p1FixedTaxable, p1RRIFMin, p1ReceivingOAS, OAS.clawbackThreshold
        );

        const p1Provided = p1Withdrawals.rrif + p1Withdrawals.rrsp + p1Withdrawals.tfsa + p1Withdrawals.nonReg;
        const p1Unmet = Math.max(0, (p1Share + p1RRIFMin) - p1Provided);

        if (p2Retired) {
          const p2FixedTaxable = p2Employment + p2Benefits.cpp + p2Benefits.oas + (totalRentalNet / 2) + (otherIncomeTotal / 2);

          p2Withdrawals = suggestWithdrawalOrder(
            p2Share + p2RRIFMin + p1Unmet, // Cross-spouse coverage
            { rrsp: state.p2.rrspBalance, rrif: state.p2.rrifBalance, tfsa: state.p2.tfsaBalance, nonReg: state.p2.nonRegBalance },
            p2FixedTaxable, p2RRIFMin, p2ReceivingOAS, OAS.clawbackThreshold
          );

          const p2Provided = p2Withdrawals.rrif + p2Withdrawals.rrsp + p2Withdrawals.tfsa + p2Withdrawals.nonReg;
          const p2Unmet = Math.max(0, (p2Share + p2RRIFMin + p1Unmet) - p2Provided);

          // If P2 ran out of money, ask P1 to cover P2's shortage
          if (p2Unmet > 0 && p1Unmet === 0) {
            const p1Extra = suggestWithdrawalOrder(
              p2Unmet,
              { rrsp: state.p1.rrspBalance - p1Withdrawals.rrsp, rrif: state.p1.rrifBalance - p1Withdrawals.rrif, tfsa: state.p1.tfsaBalance - p1Withdrawals.tfsa, nonReg: state.p1.nonRegBalance - p1Withdrawals.nonReg },
              p1FixedTaxable + p1Withdrawals.rrsp + p1Withdrawals.rrif,
              0, p1ReceivingOAS, OAS.clawbackThreshold
            );
            p1Withdrawals.rrif += p1Extra.rrif; p1Withdrawals.rrsp += p1Extra.rrsp; p1Withdrawals.tfsa += p1Extra.tfsa; p1Withdrawals.nonReg += p1Extra.nonReg;
          }
        }
      }

      // ── RRSP Meltdown Strategy ──
      if (rrspMeltdown.enabled) {
        if (p1Retired && !p1ReceivingOAS && state.p1.rrspBalance > 0) {
          const p1CurrentTaxable = p1Employment + p1Benefits.cpp + (totalRentalNet / (p2Age > 0 ? 2 : 1)) + (otherIncomeTotal / (p2Age > 0 ? 2 : 1)) + p1Withdrawals.rrif + p1Withdrawals.rrsp;
          const meltdownRoom = Math.max(0, rrspMeltdown.targetIncome - p1CurrentTaxable);
          if (meltdownRoom > 0) {
            p1MeltdownAmount = Math.min(meltdownRoom, state.p1.rrspBalance - p1Withdrawals.rrsp);
            p1Withdrawals.rrsp += p1MeltdownAmount;
          }
        }
        if (p2Retired && !p2ReceivingOAS && state.p2.rrspBalance > 0) {
          const p2CurrentTaxable = p2Employment + p2Benefits.cpp + (totalRentalNet / 2) + (otherIncomeTotal / 2) + (p2Withdrawals.rrif || 0) + (p2Withdrawals.rrsp || 0);
          const meltdownRoom = Math.max(0, rrspMeltdown.targetIncome - p2CurrentTaxable);
          if (meltdownRoom > 0) {
            p2MeltdownAmount = Math.min(meltdownRoom, state.p2.rrspBalance - p2Withdrawals.rrsp);
            p2Withdrawals.rrsp += p2MeltdownAmount;
          }
        }
      }

      // ── TFSA Room-Aware Meltdown Reinvestment ──
      // Available room = carried-forward room + annual limit + last year's withdrawals
      const p1AvailableRoom = state.p1.tfsaRoom + TFSA_ANNUAL_LIMIT_2026 + state.p1.lastYearTFSAWithdrawal;
      const p2AvailableRoom = state.p2.tfsaRoom + TFSA_ANNUAL_LIMIT_2026 + state.p2.lastYearTFSAWithdrawal;

      // After-tax meltdown proceeds (approx 80% of gross)
      const p1MeltdownAfterTax = p1MeltdownAmount > 0 ? Math.round(p1MeltdownAmount * 0.80) : 0;
      const p2MeltdownAfterTax = p2MeltdownAmount > 0 ? Math.round(p2MeltdownAmount * 0.80) : 0;

      // Cap TFSA contribution at available room
      p1MeltdownToTFSA = Math.min(p1MeltdownAfterTax, Math.max(0, p1AvailableRoom));
      p2MeltdownToTFSA = Math.min(p2MeltdownAfterTax, Math.max(0, p2AvailableRoom));

      // Overflow goes to Non-Registered
      p1MeltdownToNonReg = Math.max(0, p1MeltdownAfterTax - p1MeltdownToTFSA);
      p2MeltdownToNonReg = Math.max(0, p2MeltdownAfterTax - p2MeltdownToTFSA);

      const p1ContributionsTmp = p1Retired ? { rrsp: 0, tfsa: p1MeltdownToTFSA, nonReg: p1MeltdownToNonReg } : { rrsp: person1.rrspAnnualContribution || 0, tfsa: person1.tfsaAnnualContribution || 0, nonReg: person1.nonRegAnnualContribution || 0 };
      p1NonRegTmp = projectNonRegistered(state.p1.nonRegBalance, state.p1.nonRegACB, p1Retired ? p1MeltdownToNonReg : p1ContributionsTmp.nonReg, p1Withdrawals.nonReg, (person1.nonRegReturnRate ?? DEFAULTS.nominalReturnNonReg * 100) / 100, person1.nonRegAllocation || {});
      
      const p2ContributionsTmp = p2Retired ? { rrsp: 0, tfsa: p2MeltdownToTFSA, nonReg: p2MeltdownToNonReg } : { rrsp: person2.rrspAnnualContribution || 0, tfsa: person2.tfsaAnnualContribution || 0, nonReg: person2.nonRegAnnualContribution || 0 };
      p2NonRegTmp = p2Age > 0 ? projectNonRegistered(state.p2.nonRegBalance, state.p2.nonRegACB, p2Retired ? p2MeltdownToNonReg : p2ContributionsTmp.nonReg, p2Withdrawals.nonReg, (person2.nonRegReturnRate ?? DEFAULTS.nominalReturnNonReg * 100) / 100, person2.nonRegAllocation || {}) : { taxableIncome: {} };

      // ── Tax Calculation ──
      let p1PensionIncome = p1Withdrawals.rrif;
      let p2PensionIncome = p2Withdrawals.rrif;

      if (pensionSplitting.enabled && p2Age > 0) {
        const splitResult = calculatePensionSplitting(p1PensionIncome, p2PensionIncome, p1Employment + p1Benefits.cpp + p1Benefits.oas, p2Employment + p2Benefits.cpp + p2Benefits.oas, pensionSplitting.percent || 0.50, p1Age, p2Age, province);
        p1PensionIncome = splitResult.person1PensionIncome;
        p2PensionIncome = splitResult.person2PensionIncome;
      }

      p1Tax = calculateCombinedTax({
        employmentIncome: p1Employment, rrspRrifIncome: p1PensionIncome + p1Withdrawals.rrsp,
        rentalIncome: totalRentalNet / (p2Age > 0 ? 2 : 1), capitalGains: p1NonRegTmp.taxableIncome?.capitalGains || 0,
        dividendsEligible: p1NonRegTmp.taxableIncome?.eligibleDividends || 0, dividendsNonEligible: p1NonRegTmp.taxableIncome?.nonEligibleDividends || 0,
        otherIncome: (otherIncomeTotal / (p2Age > 0 ? 2 : 1)) + (p1NonRegTmp.taxableIncome?.interest || 0),
        oasIncome: p1Benefits.oas, cppIncome: p1Benefits.cpp, rrspDeduction: p1Retired ? 0 : p1ContributionsTmp.rrsp,
      }, province, p1Age);

      if (p2Age > 0) {
        p2Tax = calculateCombinedTax({
          employmentIncome: p2Employment, rrspRrifIncome: p2PensionIncome + p2Withdrawals.rrsp,
          rentalIncome: totalRentalNet / 2, capitalGains: p2NonRegTmp.taxableIncome?.capitalGains || 0,
          dividendsEligible: p2NonRegTmp.taxableIncome?.eligibleDividends || 0, dividendsNonEligible: p2NonRegTmp.taxableIncome?.nonEligibleDividends || 0,
          otherIncome: (otherIncomeTotal / 2) + (p2NonRegTmp.taxableIncome?.interest || 0),
          oasIncome: p2Benefits.oas, cppIncome: p2Benefits.cpp, rrspDeduction: p2Retired ? 0 : p2ContributionsTmp.rrsp,
        }, province, p2Age);
      } else {
        p2Tax = { totalTax: 0, afterTaxIncome: 0, effectiveRate: 0 };
      }

      householdPreTax = p1Employment + p2Employment + p1Benefits.cpp + p1Benefits.oas + p2Benefits.cpp + p2Benefits.oas + p1Withdrawals.rrif + p2Withdrawals.rrif + p1Withdrawals.rrsp + p2Withdrawals.rrsp + p1Withdrawals.tfsa + p2Withdrawals.tfsa + p1Withdrawals.nonReg + p2Withdrawals.nonReg + totalRentalNet + otherIncomeTotal;
      householdTax = p1Tax.totalTax + p2Tax.totalTax;
      householdAfterTax = householdPreTax - householdTax;
      
      // True surplus for spending removes ALL meltdown reinvestments (TFSA + NonReg overflow)
      const totalMeltdownReinvested = p1MeltdownToTFSA + p2MeltdownToTFSA + p1MeltdownToNonReg + p2MeltdownToNonReg;
      surplus = (householdAfterTax - totalMeltdownReinvested) - targetSpendingNominal;

      if (Math.abs(surplus) <= 50 || (!p1Retired && !p2Retired)) break;

      if (surplus > 50) {
        if (requestedShortfall <= 0) break; // Cannot reduce further (fixed income covers it)
        requestedShortfall = Math.max(0, requestedShortfall - surplus);
      } else {
        requestedShortfall += Math.abs(surplus); // Increase request exactly by tax leakage
      }
      iterations++;
    }

    // ── Apply Final Account Projections ──
    const p1Contributions = p1Retired ? { rrsp: 0, tfsa: p1MeltdownToTFSA, nonReg: p1MeltdownToNonReg } : { rrsp: person1.rrspAnnualContribution || 0, tfsa: person1.tfsaAnnualContribution || 0, nonReg: person1.nonRegAnnualContribution || 0 };
    
    if (shouldConvertToRRIF(p1Age) && state.p1.rrspBalance > 0) {
      const converted = convertRRSPtoRRIF(state.p1.rrspBalance);
      state.p1.rrifBalance += converted.rrifBalance; state.p1.rrspBalance = 0;
    }

    const p1RRSP = projectRRSP(state.p1.rrspBalance, p1Retired ? 0 : p1Contributions.rrsp, p1Withdrawals.rrsp, (person1.rrspReturnRate ?? DEFAULTS.nominalReturnRRSP * 100) / 100);
    const p1RRIF = state.p1.rrifBalance > 0 ? projectRRIF(state.p1.rrifBalance, p1Age, p2Age > 0 ? p2Age : p1Age, person1.useSpouseAgeForRRIF || false, p1Withdrawals.rrif, (person1.rrspReturnRate ?? DEFAULTS.nominalReturnRRSP * 100) / 100) : { newBalance: 0, growth: 0, withdrawal: 0 };
    const p1TFSA = projectTFSA(state.p1.tfsaBalance, p1Contributions.tfsa, p1Withdrawals.tfsa, (person1.tfsaReturnRate ?? DEFAULTS.nominalReturnTFSA * 100) / 100);
    const p1NonReg = p1NonRegTmp;

    state.p1.rrspBalance = p1RRSP.newBalance; state.p1.rrifBalance = p1RRIF.newBalance; state.p1.tfsaBalance = p1TFSA.newBalance; state.p1.nonRegBalance = p1NonReg.newBalance; state.p1.nonRegACB = p1NonReg.newACB;

    // Update P1 TFSA room: deduct contributions used, record withdrawals for next year
    const p1TFSAContribUsed = p1Retired ? p1MeltdownToTFSA : (person1.tfsaAnnualContribution || 0);
    state.p1.tfsaRoom = Math.max(0, (state.p1.tfsaRoom + TFSA_ANNUAL_LIMIT_2026 + state.p1.lastYearTFSAWithdrawal) - p1TFSAContribUsed);
    state.p1.lastYearTFSAWithdrawal = p1Withdrawals.tfsa;

    let p2Contributions = { rrsp: 0, tfsa: 0, nonReg: 0 };
    if (p2Age > 0) {
      p2Contributions = p2Retired ? { rrsp: 0, tfsa: p2MeltdownToTFSA, nonReg: p2MeltdownToNonReg } : { rrsp: person2.rrspAnnualContribution || 0, tfsa: person2.tfsaAnnualContribution || 0, nonReg: person2.nonRegAnnualContribution || 0 };
      if (shouldConvertToRRIF(p2Age) && state.p2.rrspBalance > 0) {
        const converted = convertRRSPtoRRIF(state.p2.rrspBalance);
        state.p2.rrifBalance += converted.rrifBalance; state.p2.rrspBalance = 0;
      }
      const p2RRSP = projectRRSP(state.p2.rrspBalance, p2Retired ? 0 : p2Contributions.rrsp, p2Withdrawals.rrsp, (person2.rrspReturnRate ?? DEFAULTS.nominalReturnRRSP * 100) / 100);
      const p2RRIF = state.p2.rrifBalance > 0 ? projectRRIF(state.p2.rrifBalance, p2Age, p1Age, person2.useSpouseAgeForRRIF || false, p2Withdrawals.rrif, (person2.rrspReturnRate ?? DEFAULTS.nominalReturnRRSP * 100) / 100) : { newBalance: 0, growth: 0, withdrawal: 0 };
      const p2TFSA = projectTFSA(state.p2.tfsaBalance, p2Contributions.tfsa, p2Withdrawals.tfsa, (person2.tfsaReturnRate ?? DEFAULTS.nominalReturnTFSA * 100) / 100);
      const p2NonReg = p2NonRegTmp;

      state.p2.rrspBalance = p2RRSP.newBalance; state.p2.rrifBalance = p2RRIF.newBalance; state.p2.tfsaBalance = p2TFSA.newBalance; state.p2.nonRegBalance = p2NonReg.newBalance; state.p2.nonRegACB = p2NonReg.newACB;

      // Update P2 TFSA room
      const p2TFSAContribUsed = p2Retired ? p2MeltdownToTFSA : (person2.tfsaAnnualContribution || 0);
      state.p2.tfsaRoom = Math.max(0, (state.p2.tfsaRoom + TFSA_ANNUAL_LIMIT_2026 + state.p2.lastYearTFSAWithdrawal) - p2TFSAContribUsed);
      state.p2.lastYearTFSAWithdrawal = p2Withdrawals.tfsa;
    }

    // ── Reinvest True Surplus ──
    if (p1Retired && surplus > 0) {
      // With the iterative tax solver, surplus only occurs if mandatory income 
      // (fixed income + RRIF minimums) naturally exceeds the target spending.
      // In this case, the excess cash flow is reinvested into the Non-Registered accounts.
      if (p2Age > 0) {
        state.p1.nonRegBalance += surplus / 2;
        state.p1.nonRegACB += surplus / 2;
        state.p2.nonRegBalance += surplus / 2;
        state.p2.nonRegACB += surplus / 2;
      } else {
        state.p1.nonRegBalance += surplus;
        state.p1.nonRegACB += surplus;
      }
    }

    // ── Net Worth ─────────────────────────────────────────────────────────────
    const propertyEquity = calculateTotalPropertyEquity(state.rentalProperties);
    const totalInvestments = state.p1.rrspBalance + state.p1.rrifBalance
      + state.p1.tfsaBalance + state.p1.nonRegBalance
      + state.p2.rrspBalance + state.p2.rrifBalance
      + state.p2.tfsaBalance + state.p2.nonRegBalance;
    const totalNetWorth = totalInvestments + propertyEquity;

    // ── Record Year ───────────────────────────────────────────────────────────
    yearByYear.push({
      year,
      person1Age: p1Age,
      person2Age: p2Age > 0 ? p2Age : null,
      person1Retired: p1Retired,
      person2Retired: p2Retired,

      // Income
      person1Employment: Math.round(p1Employment),
      person2Employment: Math.round(p2Employment),
      person1CPP: Math.round(p1Benefits.cpp),
      person2CPP: Math.round(p2Benefits.cpp),
      person1OAS: Math.round(p1Benefits.oas),
      person2OAS: Math.round(p2Benefits.oas),
      rentalNetIncome: Math.round(totalRentalNet),
      otherIncome: Math.round(otherIncomeTotal),

      // Withdrawals
      person1RRSPWithdrawal: Math.round(p1Withdrawals.rrsp),
      person1RRIFWithdrawal: Math.round(p1RRIF.withdrawal),
      person1TFSAWithdrawal: Math.round(p1Withdrawals.tfsa),
      person1NonRegWithdrawal: Math.round(p1Withdrawals.nonReg),
      person2RRSPWithdrawal: Math.round(p2Withdrawals.rrsp || 0),
      person2RRIFWithdrawal: Math.round(p2Withdrawals.rrif || 0),
      person2TFSAWithdrawal: Math.round(p2Withdrawals.tfsa || 0),
      person2NonRegWithdrawal: Math.round(p2Withdrawals.nonReg || 0),

      // Contributions (accumulation phase)
      person1RRSPContribution: Math.round(p1Retired ? 0 : (p1Contributions?.rrsp || 0)),
      person1TFSAContribution: Math.round(p1Retired ? 0 : (p1Contributions?.tfsa || 0)),

      // Account Balances
      person1RRSP: Math.round(state.p1.rrspBalance),
      person1RRIF: Math.round(state.p1.rrifBalance),
      person1TFSA: Math.round(state.p1.tfsaBalance),
      person1NonReg: Math.round(state.p1.nonRegBalance),
      person2RRSP: Math.round(state.p2.rrspBalance),
      person2RRIF: Math.round(state.p2.rrifBalance),
      person2TFSA: Math.round(state.p2.tfsaBalance),
      person2NonReg: Math.round(state.p2.nonRegBalance),

      // Tax & Clawbacks
      person1Tax: Math.round(p1Tax.totalTax),
      person2Tax: Math.round(p2Tax.totalTax),
      householdTax: Math.round(householdTax),
      person1OASClawback: Math.round(p1Tax.oasClawback || 0),
      person2OASClawback: Math.round(p2Tax.oasClawback || 0),
      person1EffectiveRate: p1Tax.effectiveRate,
      person2EffectiveRate: p2Tax.effectiveRate,

      // Meltdown reinvestment
      meltdownToTFSA: Math.round(p1MeltdownToTFSA + p2MeltdownToTFSA),
      meltdownToNonReg: Math.round(p1MeltdownToNonReg + p2MeltdownToNonReg),
      p1MeltdownTotal: Math.round(p1MeltdownToTFSA + p1MeltdownToNonReg),
      p2MeltdownTotal: Math.round(p2MeltdownToTFSA + p2MeltdownToNonReg),

      // Totals
      totalInvestments: Math.round(totalInvestments),
      propertyEquity: Math.round(propertyEquity),
      totalNetWorth: Math.round(totalNetWorth),
      householdPreTaxIncome: Math.round(householdPreTax),
      householdAfterTaxIncome: Math.round(householdAfterTax),
      netSpendable: Math.round(householdAfterTax - (p1MeltdownToTFSA + p2MeltdownToTFSA + p1MeltdownToNonReg + p2MeltdownToNonReg)),
      targetSpending: Math.round(targetSpendingNominal),
      surplus: Math.round(surplus),
    });
  }

  // ── Summary ─────────────────────────────────────────────────────────────────
  const retirementYearIndex = yearByYear.findIndex(y => y.person1Retired);
  const retirementYear = retirementYearIndex >= 0 ? yearByYear[retirementYearIndex] : null;

  // Find when money runs out
  const depletionYear = yearByYear.find(y =>
    y.person1Retired && y.totalInvestments <= 0 && y.surplus < 0
  );

  // Average after-tax income in retirement
  const retirementYears = yearByYear.filter(y => y.person1Retired);
  const avgAfterTax = retirementYears.length > 0
    ? retirementYears.reduce((sum, y) => sum + y.householdAfterTaxIncome, 0) / retirementYears.length
    : 0;

  // Calculate total lifetime tax
  const totalLifetimeTax = yearByYear.reduce((sum, year) => sum + year.householdTax, 0);

  // Calculate average tax rate in retirement (excluding $0 income years)
  const retirementYearsList = yearByYear.filter(y => y.person1Retired && y.householdPreTaxIncome > 0);
  const avgTaxRateInRetirement = retirementYearsList.length > 0
    ? retirementYearsList.reduce((sum, year) => sum + (year.householdTax / year.householdPreTaxIncome), 0) / retirementYearsList.length
    : 0;

  const summary = {
    retirementAge: person1.retirementAge || 65,
    netWorthAtRetirement: retirementYear ? retirementYear.totalNetWorth : 0,
    peakNetWorth: Math.max(...yearByYear.map(y => y.totalNetWorth)),
    moneyLastsUntilAge: depletionYear ? depletionYear.person1Age : maxAge + 1,
    averageAfterTaxInRetirement: Math.round(avgAfterTax),
    totalLifetimeTax: Math.round(totalLifetimeTax),
    averageTaxRateInRetirement: avgTaxRateInRetirement,
    totalYears: yearByYear.length,
    hasSpouse: p2CurrentAge > 0,
  };

  return { yearByYear, summary };
}

/**
 * Initialize person state from plan data.
 */
function initPersonState(person) {
  if (!person || !person.dateOfBirth) {
    return {
      currentAge: 0,
      rrspBalance: 0,
      rrifBalance: 0,
      tfsaBalance: 0,
      tfsaRoom: 0,
      lastYearTFSAWithdrawal: 0,
      nonRegBalance: 0,
      nonRegACB: 0,
    };
  }

  const today = new Date();
  const dob = new Date(person.dateOfBirth);
  let age = today.getFullYear() - dob.getFullYear();
  if (today.getMonth() < dob.getMonth() ||
      (today.getMonth() === dob.getMonth() && today.getDate() < dob.getDate())) {
    age--;
  }

  return {
    currentAge: age,
    rrspBalance: person.rrspBalance || 0,
    rrifBalance: person.rrifBalance || 0,
    tfsaBalance: person.tfsaBalance || 0,
    tfsaRoom: person.tfsaContributionRoom || TFSA_ANNUAL_LIMIT_2026,
    lastYearTFSAWithdrawal: 0,
    nonRegBalance: person.nonRegBalance || 0,
    nonRegACB: person.nonRegACB || person.nonRegBalance || 0,
  };
}

/**
 * Project employment income for a given year.
 */
function projectPersonYear(state, age, personData, inflationFactor, inflationRate) {
  const retirementAge = personData.retirementAge || 65;
  const isRetired = age >= retirementAge;

  let employmentIncome = 0;
  if (!isRetired && personData.employmentIncome) {
    // Grow employment income by wage growth rate
    const wageGrowth = (personData.wageGrowthRate ?? DEFAULTS.wageGrowthRate * 100) / 100;
    const yearsWorked = age - state.currentAge;
    employmentIncome = personData.employmentIncome * Math.pow(1 + wageGrowth, yearsWorked);
  }

  return { employmentIncome: Math.round(employmentIncome) };
}
