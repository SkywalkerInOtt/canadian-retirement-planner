/**
 * Account Logic — RRSP, RRIF, TFSA, Non-Registered
 * Uses consistent mid-year cash flow timing across all account types,
 * true deferred capital gains on Non-Registered holdings, DRIP ACB step-ups,
 * and OAS-clawback-aware withdrawal ordering.
 */

import { getRRIFMinPercent, RRSP_RRIF_CONVERSION_AGE } from './constants.js';

/**
 * Project RRSP account for one year (consistent mid-year cash flow timing).
 */
export function projectRRSP(balance, contribution, withdrawal, returnRate) {
  const actualWithdrawal = Math.min(Math.max(0, withdrawal || 0), balance);
  const actualContribution = Math.max(0, contribution || 0);
  const avgBalance = Math.max(0, balance + 0.5 * (actualContribution - actualWithdrawal));
  const growth = avgBalance * returnRate;
  const newBalance = Math.max(0, balance + growth + actualContribution - actualWithdrawal);

  return {
    newBalance: Math.round(newBalance * 100) / 100,
    growth: Math.round(growth * 100) / 100,
    contribution: Math.round(actualContribution * 100) / 100,
    withdrawal: Math.round(actualWithdrawal * 100) / 100,
  };
}

/**
 * Project RRIF account for one year.
 * Mandatory minimum is always calculated on Jan 1 opening balance per CRA rules.
 */
export function projectRRIF(balance, age, spouseAge, useSpouseAge, desiredWithdrawal, returnRate) {
  if (balance <= 0) {
    return { newBalance: 0, growth: 0, withdrawal: 0, minimumWithdrawal: 0 };
  }
  const ageForCalc = (useSpouseAge && spouseAge > 0) ? Math.min(age, spouseAge) : age;
  const minPercent = getRRIFMinPercent(ageForCalc);
  const minimumWithdrawal = Math.round(balance * minPercent * 100) / 100;

  const withdrawal = Math.max(minimumWithdrawal, desiredWithdrawal || 0);
  const actualWithdrawal = Math.min(withdrawal, balance);

  const avgBalance = Math.max(0, balance - 0.5 * actualWithdrawal);
  const growth = avgBalance * returnRate;
  const newBalance = Math.max(0, balance - actualWithdrawal + growth);

  return {
    newBalance: Math.round(newBalance * 100) / 100,
    growth: Math.round(growth * 100) / 100,
    withdrawal: Math.round(actualWithdrawal * 100) / 100,
    minimumWithdrawal,
  };
}

export function convertRRSPtoRRIF(rrspBalance) {
  return { rrifBalance: Math.max(0, rrspBalance || 0) };
}

/**
 * CRA rule: RRSP must be converted to a RRIF by Dec 31 of the year you turn 71.
 * Mandatory RRIF minimum withdrawals begin the following year (age 72).
 */
export function shouldConvertToRRIF(age) {
  return age >= RRSP_RRIF_CONVERSION_AGE;
}

/**
 * Project TFSA account for one year (consistent mid-year cash flow timing).
 */
export function projectTFSA(balance, contribution, withdrawal, returnRate) {
  const actualWithdrawal = Math.min(Math.max(0, withdrawal || 0), balance);
  const actualContribution = Math.max(0, contribution || 0);
  const avgBalance = Math.max(0, balance + 0.5 * (actualContribution - actualWithdrawal));
  const growth = avgBalance * returnRate;
  const newBalance = Math.max(0, balance + growth + actualContribution - actualWithdrawal);

  return {
    newBalance: Math.round(newBalance * 100) / 100,
    growth: Math.round(growth * 100) / 100,
    contribution: Math.round(actualContribution * 100) / 100,
    withdrawal: Math.round(actualWithdrawal * 100) / 100,
  };
}

/**
 * Project Non-Registered account for one year with accurate Canadian ACB & Capital Gains:
 * - Interest & Dividends are taxed annually; since retained in balance (DRIP), they step up ACB
 *   to prevent double taxation upon later sale.
 * - Capital Gains portion is unrealized price appreciation (tax-deferred until sold).
 * - Actual Capital Gains are realized proportionally ONLY when units are sold (withdrawal > 0).
 */
export function projectNonRegistered(balance, acb, contribution, withdrawal, returnRate, incomeAllocation = {}) {
  const rawInterest = incomeAllocation.interestPct ?? 0.30;
  const rawEligDiv = incomeAllocation.eligibleDivPct ?? 0.30;
  const rawNonEligDiv = incomeAllocation.nonEligibleDivPct ?? 0.10;
  const rawCapGains = incomeAllocation.capitalGainsPct ?? 0.30;
  const sum = rawInterest + rawEligDiv + rawNonEligDiv + rawCapGains;
  const norm = sum > 0 ? sum : 1;

  const interestPct = rawInterest / norm;
  const eligibleDivPct = rawEligDiv / norm;
  const nonEligibleDivPct = rawNonEligDiv / norm;

  const actualContribution = Math.max(0, contribution || 0);
  const maxPossibleWithdrawal = Math.max(0, balance);
  const actualWithdrawal = Math.min(Math.max(0, withdrawal || 0), maxPossibleWithdrawal);

  const avgBalance = Math.max(0, balance + 0.5 * (actualContribution - actualWithdrawal));
  const totalReturn = avgBalance * returnRate;

  // Annual taxable distributions (interest & dividends)
  const interestIncome = Math.max(0, totalReturn * interestPct);
  const eligibleDividendIncome = Math.max(0, totalReturn * eligibleDivPct);
  const nonEligibleDividendIncome = Math.max(0, totalReturn * nonEligibleDivPct);
  // Capital appreciation portion stays deferred until sold

  // Market value & ACB before applying withdrawal sale
  const mvBeforeWithdrawal = Math.max(0, balance + totalReturn + actualContribution);
  // Taxed distributions retained in account step up ACB (DRIP rule)
  const acbBeforeWithdrawal = Math.max(0, acb) + actualContribution + interestIncome + eligibleDividendIncome + nonEligibleDividendIncome;

  let realizedCapitalGains = 0;
  let newACB = acbBeforeWithdrawal;
  if (actualWithdrawal > 0 && mvBeforeWithdrawal > 0) {
    const saleRatio = Math.min(1, actualWithdrawal / mvBeforeWithdrawal);
    const acbSold = acbBeforeWithdrawal * saleRatio;
    realizedCapitalGains = Math.max(0, actualWithdrawal - acbSold);
    newACB = Math.max(0, acbBeforeWithdrawal - acbSold);
  }

  const newBalance = Math.max(0, mvBeforeWithdrawal - actualWithdrawal);

  return {
    newBalance: Math.round(newBalance * 100) / 100,
    newACB: Math.round(Math.min(newACB, newBalance + 0.01) * 100) / 100,
    growth: Math.round(totalReturn * 100) / 100,
    withdrawal: Math.round(actualWithdrawal * 100) / 100,
    taxableIncome: {
      interest: Math.round(interestIncome * 100) / 100,
      eligibleDividends: Math.round(eligibleDividendIncome * 100) / 100,
      nonEligibleDividends: Math.round(nonEligibleDividendIncome * 100) / 100,
      capitalGains: Math.round(realizedCapitalGains * 100) / 100,
    },
  };
}

/**
 * Determine optimal withdrawal order for retirement, considering OAS clawback avoidance.
 */
export function suggestWithdrawalOrder(
  amountNeeded, balances, otherTaxableIncome,
  rrifMinWithdrawal = 0, receivingOAS = false, oasClawbackThreshold = 95323,
  options = {}
) {
  const includeTFSA = options.includeTFSA !== false;
  const allowAboveClawbackRRSP = options.allowAboveClawbackRRSP !== false;

  const withdrawals = {
    rrif: 0,
    rrsp: 0,
    tfsa: 0,
    nonReg: 0,
  };

  let remaining = Math.max(0, amountNeeded);

  // 1. Mandatory RRIF minimum
  if (rrifMinWithdrawal > 0 && balances.rrif > 0) {
    withdrawals.rrif = Math.min(rrifMinWithdrawal, balances.rrif);
    remaining = Math.max(0, remaining - withdrawals.rrif);
  }

  if (remaining <= 0) return withdrawals;

  const currentTaxable = otherTaxableIncome + withdrawals.rrif;

  if (receivingOAS && currentTaxable < oasClawbackThreshold) {
    // ── OAS-AWARE STRATEGY ──
    const rrspRoomBeforeClawback = Math.max(0, oasClawbackThreshold - currentTaxable);

    if (rrspRoomBeforeClawback > 0) {
      const rrifAvailable = Math.max(0, balances.rrif - withdrawals.rrif);
      if (rrifAvailable > 0) {
        const rrifExtra = Math.min(remaining, rrifAvailable, rrspRoomBeforeClawback);
        withdrawals.rrif += rrifExtra;
        remaining -= rrifExtra;
      }

      if (remaining > 0) {
        const usedRoom = withdrawals.rrif - Math.min(rrifMinWithdrawal, balances.rrif);
        const rrspRoom = Math.max(0, rrspRoomBeforeClawback - usedRoom);
        if (balances.rrsp > 0 && rrspRoom > 0) {
          const rrspWithdrawal = Math.min(remaining, balances.rrsp, rrspRoom);
          withdrawals.rrsp = rrspWithdrawal;
          remaining -= rrspWithdrawal;
        }
      }
    }

    if (remaining <= 0) return withdrawals;

    // Non-registered (only capital gain portion is 50% taxable)
    if (balances.nonReg > 0) {
      const nonRegWithdrawal = Math.min(remaining, balances.nonReg);
      withdrawals.nonReg = nonRegWithdrawal;
      remaining -= nonRegWithdrawal;
    }

    if (remaining <= 0) return withdrawals;

    // TFSA (0% tax, $0 OAS impact)
    if (includeTFSA && balances.tfsa > 0) {
      const tfsaWithdrawal = Math.min(remaining, balances.tfsa);
      withdrawals.tfsa = tfsaWithdrawal;
      remaining -= tfsaWithdrawal;
    }

    if (remaining <= 0 || !allowAboveClawbackRRSP) return withdrawals;

    // Last resort: additional RRIF / RRSP above clawback threshold
    const rrifStillAvailable = Math.max(0, balances.rrif - withdrawals.rrif);
    if (rrifStillAvailable > 0) {
      const rrifExtra = Math.min(remaining, rrifStillAvailable);
      withdrawals.rrif += rrifExtra;
      remaining -= rrifExtra;
    }

    if (remaining > 0 && balances.rrsp > withdrawals.rrsp) {
      const rrspExtra = Math.min(remaining, balances.rrsp - withdrawals.rrsp);
      withdrawals.rrsp += rrspExtra;
      remaining -= rrspExtra;
    }
  } else {
    // ── PRE-OAS or ALREADY ABOVE CLAWBACK ──
    if (!receivingOAS || allowAboveClawbackRRSP) {
      const rrifAvailable = Math.max(0, balances.rrif - withdrawals.rrif);
      if (rrifAvailable > 0) {
        const rrifExtra = Math.min(remaining, rrifAvailable);
        withdrawals.rrif += rrifExtra;
        remaining -= rrifExtra;
      }

      if (remaining > 0 && balances.rrsp > 0) {
        const rrspWithdrawal = Math.min(remaining, balances.rrsp);
        withdrawals.rrsp = rrspWithdrawal;
        remaining -= rrspWithdrawal;
      }
    }

    if (remaining <= 0) return withdrawals;

    if (balances.nonReg > 0) {
      const nonRegWithdrawal = Math.min(remaining, balances.nonReg);
      withdrawals.nonReg = nonRegWithdrawal;
      remaining -= nonRegWithdrawal;
    }

    if (remaining <= 0) return withdrawals;

    if (includeTFSA && balances.tfsa > 0) {
      const tfsaWithdrawal = Math.min(remaining, balances.tfsa);
      withdrawals.tfsa = tfsaWithdrawal;
      remaining -= tfsaWithdrawal;
    }
  }

  return withdrawals;
}
