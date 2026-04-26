/**
 * Rental Income Module
 * Handles rental property income, expenses, and net income calculation.
 */

/**
 * Calculate net rental income for a single property.
 * @param {object} property
 *   { grossAnnualRent, expenses: { propertyTax, insurance, repairs,
 *     management, mortgageInterest, utilities, other }, propertyValue, mortgageBalance }
 * @returns {object} { grossIncome, totalExpenses, netIncome, expenseBreakdown }
 */
export function calculateNetRentalIncome(property) {
  const {
    grossAnnualRent = 0,
    expenses = {},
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

  const totalExpenses = propertyTax + insurance + repairs + management
    + mortgageInterest + utilities + advertising + legal + other;

  const netIncome = grossAnnualRent - totalExpenses;

  return {
    grossIncome: grossAnnualRent,
    totalExpenses: Math.round(totalExpenses * 100) / 100,
    netIncome: Math.round(netIncome * 100) / 100,
    expenseBreakdown: {
      propertyTax: Math.round(propertyTax * 100) / 100,
      insurance: Math.round(insurance * 100) / 100,
      repairs: Math.round(repairs * 100) / 100,
      management: Math.round(management * 100) / 100,
      mortgageInterest: Math.round(mortgageInterest * 100) / 100,
      utilities: Math.round(utilities * 100) / 100,
      advertising: Math.round(advertising * 100) / 100,
      legal: Math.round(legal * 100) / 100,
      other: Math.round(other * 100) / 100,
    },
  };
}

/**
 * Calculate total net rental income from all properties.
 */
export function calculateTotalRentalIncome(properties = []) {
  let totalGross = 0;
  let totalExpenses = 0;
  let totalNet = 0;

  const details = properties.map(prop => {
    const result = calculateNetRentalIncome(prop);
    totalGross += result.grossIncome;
    totalExpenses += result.totalExpenses;
    totalNet += result.netIncome;
    return result;
  });

  return {
    totalGross: Math.round(totalGross * 100) / 100,
    totalExpenses: Math.round(totalExpenses * 100) / 100,
    totalNet: Math.round(totalNet * 100) / 100,
    propertyDetails: details,
  };
}

/**
 * Project rental property for one year with inflation adjustments.
 * @param {object} property — rental property data
 * @param {number} rentIncreaseRate — annual rent increase
 * @param {number} expenseInflation — annual expense inflation
 * @param {number} appreciationRate — property value appreciation
 * @returns {object} Updated property values for next year
 */
export function projectRentalPropertyYear(property, rentIncreaseRate = 0.02, expenseInflation = 0.02, appreciationRate = 0.03) {
  const newProperty = JSON.parse(JSON.stringify(property));

  // Increase rent
  newProperty.grossAnnualRent = Math.round(property.grossAnnualRent * (1 + rentIncreaseRate) * 100) / 100;

  // Increase expenses
  if (newProperty.expenses) {
    for (const key of Object.keys(newProperty.expenses)) {
      if (key === 'mortgageInterest') continue; // Mortgage interest doesn't inflate the same way
      newProperty.expenses[key] = Math.round(newProperty.expenses[key] * (1 + expenseInflation) * 100) / 100;
    }
  }

  // Appreciate property value
  if (newProperty.propertyValue) {
    newProperty.propertyValue = Math.round(newProperty.propertyValue * (1 + appreciationRate) * 100) / 100;
  }

  // Reduce mortgage balance (simplified: assume some principal repayment)
  if (newProperty.mortgageBalance && newProperty.mortgageBalance > 0 && newProperty.mortgagePaymentAnnual) {
    const interestPaid = newProperty.expenses?.mortgageInterest || 0;
    const principalPaid = Math.max(0, (newProperty.mortgagePaymentAnnual || 0) - interestPaid);
    newProperty.mortgageBalance = Math.max(0, newProperty.mortgageBalance - principalPaid);
    // Reduced interest next year
    if (newProperty.mortgageRate) {
      newProperty.expenses.mortgageInterest = Math.round(
        newProperty.mortgageBalance * newProperty.mortgageRate * 100
      ) / 100;
    }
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
