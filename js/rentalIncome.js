/**
 * Rental Income Module (CRA Form T776 + Cash-Flow Conserved Mortgage Amortization)
 * Properly separates:
 *   - netIncome (CRA T776 taxable net rental income = Rent - Operating Expenses - Mortgage Interest)
 *   - preTaxCashFlow (Actual spendable cash flow = Rent - Operating Expenses - Total Mortgage Payment)
 * preventing double-counting of mortgage principal repayment in both cash flow and property equity.
 */

/**
 * Calculate net rental income (taxable) and pre-tax cash flow for a single property.
 */
export function calculateNetRentalIncome(property) {
  const {
    grossAnnualRent = 0,
    expenses = {},
    mortgageBalance = 0,
    mortgagePaymentAnnual = 0,
  } = property;

  const {
    propertyTax = 0,
    insurance = 0,
    repairs = 0,
    management = 0,
    mortgageInterest = 0,
    utilities = 0,
    advertising = 0,
    legal = 0,
    other = 0,
  } = expenses;

  const operatingExpenses = propertyTax + insurance + repairs + management
    + utilities + advertising + legal + other;

  // If mortgage is paid off, zero out both interest and principal payment
  const hasMortgage = (mortgageBalance || 0) > 0.01;
  const actualInterest = hasMortgage ? Math.max(0, mortgageInterest) : 0;
  const principalPaid = (hasMortgage && mortgagePaymentAnnual > 0)
    ? Math.min(mortgageBalance, Math.max(0, mortgagePaymentAnnual - actualInterest))
    : 0;
  const actualMortgagePayment = hasMortgage
    ? (mortgagePaymentAnnual > 0 ? actualInterest + principalPaid : actualInterest)
    : 0;

  // CRA T776 taxable net income (only interest is tax-deductible, NOT principal)
  const totalExpenses = operatingExpenses + actualInterest;
  const netIncome = grossAnnualRent - totalExpenses;

  // True pre-tax spendable cash flow (deducts principal repayment so equity & cash are never double-counted)
  const preTaxCashFlow = grossAnnualRent - operatingExpenses - actualMortgagePayment;

  return {
    grossIncome: grossAnnualRent,
    totalExpenses: Math.round(totalExpenses * 100) / 100,
    netIncome: Math.round(netIncome * 100) / 100,
    preTaxCashFlow: Math.round(preTaxCashFlow * 100) / 100,
    principalPaid: Math.round(principalPaid * 100) / 100,
    expenseBreakdown: {
      propertyTax: Math.round(propertyTax * 100) / 100,
      insurance: Math.round(insurance * 100) / 100,
      repairs: Math.round(repairs * 100) / 100,
      management: Math.round(management * 100) / 100,
      mortgageInterest: Math.round(actualInterest * 100) / 100,
      utilities: Math.round(utilities * 100) / 100,
      advertising: Math.round(advertising * 100) / 100,
      legal: Math.round(legal * 100) / 100,
      other: Math.round(other * 100) / 100,
    },
  };
}

/**
 * Calculate total net rental income (taxable) and cash flow from all properties.
 */
export function calculateTotalRentalIncome(properties = []) {
  let totalGross = 0;
  let totalExpenses = 0;
  let totalNet = 0;
  let totalCashFlow = 0;
  let totalPrincipalPaid = 0;

  const details = properties.map(prop => {
    const result = calculateNetRentalIncome(prop);
    totalGross += result.grossIncome;
    totalExpenses += result.totalExpenses;
    totalNet += result.netIncome;
    totalCashFlow += result.preTaxCashFlow;
    totalPrincipalPaid += result.principalPaid;
    return result;
  });

  return {
    totalGross: Math.round(totalGross * 100) / 100,
    totalExpenses: Math.round(totalExpenses * 100) / 100,
    totalNet: Math.round(totalNet * 100) / 100,
    totalCashFlow: Math.round(totalCashFlow * 100) / 100,
    totalPrincipalPaid: Math.round(totalPrincipalPaid * 100) / 100,
    propertyDetails: details,
  };
}

/**
 * Project rental property for one year with inflation & accurate mortgage payoff.
 */
export function projectRentalPropertyYear(property, rentIncreaseRate = 0.02, expenseInflation = 0.02, appreciationRate = 0.03) {
  const newProperty = JSON.parse(JSON.stringify(property));
  if (!newProperty.expenses) newProperty.expenses = {};

  // Track cost base (ACB) for ITA s. 70(5) terminal capital gains if not explicitly provided
  if (newProperty.acb === undefined || newProperty.acb === null) {
    newProperty.acb = property.purchasePrice ?? property.propertyValue ?? 0;
  }

  // Infer implied mortgage rate from opening interest / balance if mortgageRate isn't explicitly set or matches stale default
  const openBal = Math.max(0, property.mortgageBalance || 0);
  const openInt = Math.max(0, property.expenses?.mortgageInterest || 0);
  const impliedRate = openBal > 0
    ? (openInt > 0 ? openInt / openBal : (property.mortgageRate || 0.045))
    : 0;
  newProperty.mortgageRate = impliedRate;

  // Increase rent
  newProperty.grossAnnualRent = Math.round((property.grossAnnualRent || 0) * (1 + rentIncreaseRate) * 100) / 100;

  // Increase operating expenses (excluding mortgageInterest)
  for (const key of Object.keys(newProperty.expenses)) {
    if (key === 'mortgageInterest') continue;
    newProperty.expenses[key] = Math.round((newProperty.expenses[key] || 0) * (1 + expenseInflation) * 100) / 100;
  }

  // Appreciate property value
  if (newProperty.propertyValue) {
    newProperty.propertyValue = Math.round(newProperty.propertyValue * (1 + appreciationRate) * 100) / 100;
  }

  // Amortize mortgage cleanly & zero interest/payment once paid off
  if (openBal > 0.01 && (property.mortgagePaymentAnnual || 0) > 0) {
    const principalPaid = Math.min(openBal, Math.max(0, property.mortgagePaymentAnnual - openInt));
    const remBal = Math.max(0, openBal - principalPaid);
    if (remBal <= 0.01) {
      newProperty.mortgageBalance = 0;
      newProperty.expenses.mortgageInterest = 0;
      newProperty.mortgagePaymentAnnual = 0;
    } else {
      newProperty.mortgageBalance = Math.round(remBal * 100) / 100;
      newProperty.expenses.mortgageInterest = Math.round(newProperty.mortgageBalance * impliedRate * 100) / 100;
    }
  } else if (openBal <= 0.01) {
    newProperty.mortgageBalance = 0;
    newProperty.expenses.mortgageInterest = 0;
    newProperty.mortgagePaymentAnnual = 0;
  }

  return newProperty;
}

/**
 * Calculate total equity across all rental properties.
 */
export function calculateTotalPropertyEquity(properties = []) {
  return properties.reduce((total, prop) => {
    const equity = (prop.propertyValue || 0) - (prop.mortgageBalance || 0);
    return total + Math.max(0, equity);
  }, 0);
}

/**
 * Calculate total unrealized capital gains across rental properties (for ITA s. 70(5) terminal estate tax).
 */
export function calculateTotalPropertyUnrealizedGain(properties = []) {
  return properties.reduce((total, prop) => {
    const acb = prop.acb ?? prop.purchasePrice ?? prop.propertyValue ?? 0;
    const gain = Math.max(0, (prop.propertyValue || 0) - acb);
    return total + gain;
  }, 0);
}
