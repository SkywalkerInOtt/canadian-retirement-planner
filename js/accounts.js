/**
 * Account Logic — RRSP, TFSA, Non-Registered, RRIF
 * Handles contributions, growth, withdrawals, and tax treatment.
 */

import { getRRIFMinPercent, RRSP_RRIF_CONVERSION_AGE } from './constants.js';

/**
 * Project RRSP account growth for one year.
 * @param {number} balance — Current RRSP balance
 * @param {number} contribution — Annual contribution
 * @param {number} withdrawal — Amount withdrawn (if any)
 * @param {number} returnRate — Nominal annual return
 * @returns {object} { newBalance, growth, contribution, withdrawal }
 */
export function projectRRSP(balance, contribution, withdrawal, returnRate) {
  // Apply growth to starting balance
  const growth = balance * returnRate;
  const newBalance = Math.max(0, balance + growth + contribution - withdrawal);
  return {
    newBalance: Math.round(newBalance * 100) / 100,
    growth: Math.round(growth * 100) / 100,
    contribution,
    withdrawal,
  };
}

/**
 * Project RRIF account for one year.
 * Enforces minimum withdrawal requirements.
 * @param {number} balance — RRIF balance at Jan 1
 * @param {number} age — Account holder's age at Jan 1
 * @param {number} spouseAge — Spouse's age (if using for min calc)
 * @param {boolean} useSpouseAge — Whether to use younger spouse's age
 * @param {number} desiredWithdrawal — How much the person wants to withdraw
 * @param {number} returnRate — Nominal annual return
 * @returns {object} { newBalance, growth, withdrawal, minimumWithdrawal }
 */
export function projectRRIF(balance, age, spouseAge, useSpouseAge, desiredWithdrawal, returnRate) {
  // Calculate minimum withdrawal
  const ageForCalc = useSpouseAge ? Math.min(age, spouseAge) : age;
  const minPercent = getRRIFMinPercent(ageForCalc);
  const minimumWithdrawal = Math.round(balance * minPercent * 100) / 100;

  // Actual withdrawal is at least the minimum
  const withdrawal = Math.max(minimumWithdrawal, desiredWithdrawal || 0);

  // Can't withdraw more than what's there
  const actualWithdrawal = Math.min(withdrawal, balance);

  // Apply growth to remaining balance after withdrawal
  const afterWithdrawal = balance - actualWithdrawal;
  const growth = afterWithdrawal * returnRate;
  const newBalance = Math.max(0, afterWithdrawal + growth);

  return {
    newBalance: Math.round(newBalance * 100) / 100,
    growth: Math.round(growth * 100) / 100,
    withdrawal: Math.round(actualWithdrawal * 100) / 100,
    minimumWithdrawal,
  };
}

/**
 * Convert RRSP to RRIF.
 * This happens in the year the account holder turns 71.
 * @param {number} rrspBalance — RRSP balance at conversion
 * @returns {object} { rrifBalance }
 */
export function convertRRSPtoRRIF(rrspBalance) {
  return { rrifBalance: rrspBalance };
}

/**
 * Calculate if RRSP needs to convert to RRIF this year.
 */
export function shouldConvertToRRIF(age) {
  return age >= RRSP_RRIF_CONVERSION_AGE;
}

/**
 * Project TFSA account growth for one year.
 * @param {number} balance — Current TFSA balance
 * @param {number} contribution — Annual contribution
 * @param {number} withdrawal — Amount withdrawn
 * @param {number} returnRate — Nominal annual return
 * @returns {object} { newBalance, growth, contribution, withdrawal }
 */
export function projectTFSA(balance, contribution, withdrawal, returnRate) {
  const growth = balance * returnRate;
  const newBalance = Math.max(0, balance + growth + contribution - withdrawal);
  return {
    newBalance: Math.round(newBalance * 100) / 100,
    growth: Math.round(growth * 100) / 100,
    contribution,
    withdrawal,
  };
}

/**
 * Project non-registered account for one year.
 * Tracks adjusted cost base (ACB) for capital gains calculation.
 * @param {number} balance — Current market value
 * @param {number} acb — Adjusted cost base
 * @param {number} contribution — New contributions
 * @param {number} withdrawal — Amount withdrawn
 * @param {number} returnRate — Nominal annual return
 * @param {object} incomeAllocation — { interestPct, eligibleDivPct, nonEligibleDivPct, capitalGainsPct }
 *   These define what % of the *return* comes from each type. Must sum to 1.
 * @returns {object} { newBalance, newACB, growth, withdrawal, taxableIncome }
 */
export function projectNonRegistered(balance, acb, contribution, withdrawal, returnRate, incomeAllocation = {}) {
  const {
    interestPct = 0.30,
    eligibleDivPct = 0.30,
    nonEligibleDivPct = 0.10,
    capitalGainsPct = 0.30,
  } = incomeAllocation;

  const totalReturn = balance * returnRate;

  // Income by type (annual distributions/realized)
  const interestIncome = totalReturn * interestPct;
  const eligibleDividendIncome = totalReturn * eligibleDivPct;
  const nonEligibleDividendIncome = totalReturn * nonEligibleDivPct;
  const capitalGainsRealized = totalReturn * capitalGainsPct;

  // Account growth: dividends/interest are paid out (reduce balance growth),
  // capital gains are assumed reinvested (increase ACB)
  // For simplicity: all returns increase/decrease balance
  const newBalance = Math.max(0, balance + totalReturn + contribution - withdrawal);

  // ACB tracking
  let newACB = acb + contribution;
  if (withdrawal > 0) {
    // Proportional ACB reduction on withdrawal
    const withdrawalRatio = Math.min(1, withdrawal / Math.max(1, balance + totalReturn));
    const acbReduction = newACB * withdrawalRatio;
    newACB -= acbReduction;

    // Capital gain on withdrawal
    const gainOnWithdrawal = withdrawal - acbReduction;
    // This gain is already included in the taxable income tracking
  }

  return {
    newBalance: Math.round(newBalance * 100) / 100,
    newACB: Math.round(Math.max(0, newACB) * 100) / 100,
    growth: Math.round(totalReturn * 100) / 100,
    withdrawal: Math.round(withdrawal * 100) / 100,
    taxableIncome: {
      interest: Math.round(interestIncome * 100) / 100,
      eligibleDividends: Math.round(eligibleDividendIncome * 100) / 100,
      nonEligibleDividends: Math.round(nonEligibleDividendIncome * 100) / 100,
      capitalGains: Math.round(capitalGainsRealized * 100) / 100,
    },
  };
}

/**
 * Determine optimal withdrawal order for retirement,
 * considering OAS clawback avoidance.
 *
 * Strategy varies by phase:
 *
 * BEFORE OAS (age < 65 or not receiving OAS):
 *   1. RRIF minimum (mandatory)
 *   2. RRSP / additional RRIF (draw down aggressively — no OAS to claw back)
 *   3. Non-Registered
 *   4. TFSA (last)
 *
 * RECEIVING OAS (age 65+):
 *   1. RRIF minimum (mandatory)
 *   2. RRSP / RRIF — CAPPED so total taxable income stays below OAS
 *      clawback threshold ($93,454 for 2026). Each dollar above triggers
 *      15% recovery tax ON TOP of marginal tax rate.
 *   3. Non-Registered (capital gains at 50% inclusion, dividends get DTC —
 *      less taxable per dollar withdrawn than RRSP)
 *   4. TFSA (completely tax-free, doesn't affect OAS clawback at all)
 *
 * @param {number} amountNeeded — Total withdrawal needed
 * @param {object} balances — { rrsp, rrif, tfsa, nonReg }
 * @param {number} otherTaxableIncome — CPP + OAS + rental + employment + other (pre-tax)
 * @param {number} rrifMinWithdrawal — Mandatory RRIF minimum for the year
 * @param {boolean} receivingOAS — Whether the person is receiving OAS this year
 * @param {number} oasClawbackThreshold — Income threshold where OAS clawback starts
 * @returns {object} Recommended withdrawals from each account
 */
export function suggestWithdrawalOrder(
  amountNeeded, balances, otherTaxableIncome,
  rrifMinWithdrawal = 0, receivingOAS = false, oasClawbackThreshold = 93454
) {
  const withdrawals = {
    rrif: 0,
    rrsp: 0,
    tfsa: 0,
    nonReg: 0,
  };

  let remaining = amountNeeded;

  // 1. RRIF minimum is mandatory (no choice — CRA requires it)
  if (rrifMinWithdrawal > 0) {
    withdrawals.rrif = Math.min(rrifMinWithdrawal, balances.rrif);
    remaining -= withdrawals.rrif;
  }

  if (remaining <= 0) return withdrawals;

  // Calculate how much RRSP/RRIF room we have before hitting OAS clawback
  const taxableFromRRIFMin = withdrawals.rrif; // RRIF min is already committed
  const currentTaxable = otherTaxableIncome + taxableFromRRIFMin;

  if (receivingOAS && currentTaxable < oasClawbackThreshold) {
    // ── OAS-AWARE STRATEGY ──────────────────────────────────────────────
    // Cap additional RRSP/RRIF so we don't cross the clawback threshold.
    // Each $ above threshold costs 15% OAS recovery + marginal tax rate.
    const rrspRoomBeforeClawback = Math.max(0, oasClawbackThreshold - currentTaxable);

    // 2a. RRSP/RRIF up to clawback threshold only
    if (rrspRoomBeforeClawback > 0) {
      const rrifAvailable = balances.rrif - withdrawals.rrif;
      if (rrifAvailable > 0) {
        const rrifExtra = Math.min(remaining, rrifAvailable, rrspRoomBeforeClawback);
        withdrawals.rrif += rrifExtra;
        remaining -= rrifExtra;
      }

      if (remaining > 0) {
        const rrspRoom = Math.max(0, rrspRoomBeforeClawback - (withdrawals.rrif - taxableFromRRIFMin));
        if (balances.rrsp > 0 && rrspRoom > 0) {
          const rrspWithdrawal = Math.min(remaining, balances.rrsp, rrspRoom);
          withdrawals.rrsp = rrspWithdrawal;
          remaining -= rrspWithdrawal;
        }
      }
    }

    if (remaining <= 0) return withdrawals;

    // 3. Non-registered (favorable tax treatment — capital gains at 50%
    //    inclusion means less taxable income per dollar withdrawn)
    if (balances.nonReg > 0) {
      const nonRegWithdrawal = Math.min(remaining, balances.nonReg);
      withdrawals.nonReg = nonRegWithdrawal;
      remaining -= nonRegWithdrawal;
    }

    if (remaining <= 0) return withdrawals;

    // 4. TFSA — tax-free, zero impact on OAS clawback
    if (balances.tfsa > 0) {
      const tfsaWithdrawal = Math.min(remaining, balances.tfsa);
      withdrawals.tfsa = tfsaWithdrawal;
      remaining -= tfsaWithdrawal;
    }

    if (remaining <= 0) return withdrawals;

    // 5. If still short, draw additional RRSP/RRIF beyond clawback
    //    (better to trigger clawback than run out of money)
    const rrifStillAvailable = balances.rrif - withdrawals.rrif;
    if (rrifStillAvailable > 0) {
      const rrifExtra = Math.min(remaining, rrifStillAvailable);
      withdrawals.rrif += rrifExtra;
      remaining -= rrifExtra;
    }

    if (remaining > 0 && balances.rrsp > 0) {
      const rrspExtra = Math.min(remaining, balances.rrsp - withdrawals.rrsp);
      withdrawals.rrsp += rrspExtra;
      remaining -= rrspExtra;
    }

  } else {
    // ── PRE-OAS or ALREADY ABOVE CLAWBACK ───────────────────────────────
    // No OAS to protect, or already over threshold from fixed income alone.
    // Draw down RRSP/RRIF aggressively to reduce future forced minimums.

    // 2. RRSP / additional RRIF
    const rrifAvailable = balances.rrif - withdrawals.rrif;
    if (rrifAvailable > 0) {
      const rrifExtra = Math.min(remaining, rrifAvailable);
      withdrawals.rrif += rrifExtra;
      remaining -= rrifExtra;
    }

    if (remaining <= 0) return withdrawals;

    if (balances.rrsp > 0) {
      const rrspWithdrawal = Math.min(remaining, balances.rrsp);
      withdrawals.rrsp = rrspWithdrawal;
      remaining -= rrspWithdrawal;
    }

    if (remaining <= 0) return withdrawals;

    // 3. Non-registered
    if (balances.nonReg > 0) {
      const nonRegWithdrawal = Math.min(remaining, balances.nonReg);
      withdrawals.nonReg = nonRegWithdrawal;
      remaining -= nonRegWithdrawal;
    }

    if (remaining <= 0) return withdrawals;

    // 4. TFSA last
    if (balances.tfsa > 0) {
      const tfsaWithdrawal = Math.min(remaining, balances.tfsa);
      withdrawals.tfsa = tfsaWithdrawal;
      remaining -= tfsaWithdrawal;
    }
  }

  return withdrawals;
}

