/**
 * Main Application Controller
 * Handles tab navigation, form binding, UI updates, and orchestration.
 */

import {
  getEmptyPlan, getEmptyRentalProperty, getEmptyOtherIncome,
  exportToJSON, importFromJSON, validatePlanData,
} from './dataManager.js?v=2';
import { PROVINCE_LIST, DEFAULTS } from './constants.js?v=2';
import { runProjection } from './retirementEngine.js?v=2';
import { compareCPPStartAges, compareOASStartAges, calculateCPPBreakeven } from './cppOas.js?v=2';
import { renderAllCharts, destroyAllCharts } from './charts.js?v=2';

// ─── App State ────────────────────────────────────────────────────────────────
let planData = getEmptyPlan();
let projectionResults = null;

// ─── Initialize ───────────────────────────────────────────────────────────────
document.addEventListener('DOMContentLoaded', () => {
  initTabs();
  initSubTabs();
  initProvinceDropdowns();
  bindFormEvents();
  bindSaveLoadEvents();
  bindRentalPropertyEvents();
  bindOtherIncomeEvents();
  populateFormFromData();
  // Removed unnecessary welcome toast
});

// ─── Tab Navigation ───────────────────────────────────────────────────────────
function initTabs() {
  const tabButtons = document.querySelectorAll('.tab-btn');
  const tabPanels = document.querySelectorAll('.tab-panel');

  tabButtons.forEach(btn => {
    btn.addEventListener('click', () => {
      const targetTab = btn.dataset.tab;

      // Update active states
      tabButtons.forEach(b => b.classList.remove('active'));
      tabPanels.forEach(p => p.classList.remove('active'));

      btn.classList.add('active');
      document.getElementById(`tab-${targetTab}`)?.classList.add('active');

      // If switching to results, run projection
      if (targetTab === 'results') {
        runAndRenderProjection();
      }
    });
  });
}

function initSubTabs() {
  const subTabButtons = document.querySelectorAll('.sub-tab-btn');
  const subTabPanels = document.querySelectorAll('.sub-tab-panel');

  subTabButtons.forEach(btn => {
    btn.addEventListener('click', () => {
      const targetSubTab = btn.dataset.subtab;

      // Update active states
      subTabButtons.forEach(b => b.classList.remove('active'));
      subTabPanels.forEach(p => p.classList.remove('active'));

      btn.classList.add('active');
      document.getElementById(`subtab-${targetSubTab}`)?.classList.add('active');
    });
  });
}

// ─── Province Dropdowns ───────────────────────────────────────────────────────
function initProvinceDropdowns() {
  const selects = document.querySelectorAll('.province-select');
  selects.forEach(select => {
    select.innerHTML = PROVINCE_LIST.map(p =>
      `<option value="${p.code}" ${p.code === DEFAULTS.province ? 'selected' : ''}>${p.name}</option>`
    ).join('');
  });
}

// ─── Form Binding ─────────────────────────────────────────────────────────────
function bindFormEvents() {
  // Auto-save on any input change
  document.querySelectorAll('input, select, textarea').forEach(el => {
    el.addEventListener('change', () => {
      collectFormData();
    });
    // Also on input for sliders
    if (el.type === 'range') {
      el.addEventListener('input', () => {
        updateSliderDisplay(el);
        collectFormData();
      });
    }
  });

  // Run projection button
  document.getElementById('btn-run-projection')?.addEventListener('click', () => {
    // Switch to results tab
    document.querySelector('[data-tab="results"]')?.click();
  });
}

function updateSliderDisplay(slider) {
  const display = slider.parentElement?.querySelector('.slider-value');
  if (display) {
    if (slider.id === 'settings-meltdown-target') {
      display.textContent = '$' + parseInt(slider.value).toLocaleString('en-CA');
    } else {
      display.textContent = slider.value;
    }
  }
}

// ─── Save / Load Events ──────────────────────────────────────────────────────
function bindSaveLoadEvents() {
  // Save button
  document.getElementById('btn-save')?.addEventListener('click', async (e) => {
    collectFormData();
    const name = planData.person1?.name || 'retirement';
    await exportToJSON(planData, `${name.replace(/\s+/g, '_')}_plan.json`);
    
    // Inline button feedback
    const btn = e.currentTarget;
    const originalHTML = btn.innerHTML;
    btn.innerHTML = '✓ Saved';
    btn.classList.add('btn-success');
    setTimeout(() => {
      btn.innerHTML = originalHTML;
      btn.classList.remove('btn-success');
    }, 2000);
  });

  // Load button
  document.getElementById('btn-load')?.addEventListener('click', () => {
    document.getElementById('file-input')?.click();
  });

  // File input change
  document.getElementById('file-input')?.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const result = await importFromJSON(file);
    if (result.error) {
      showToast(`Error: ${result.error}`, 'error');
      return;
    }

    planData = result.data;
    populateFormFromData();

    if (result.migrated) {
      const versions = result.migrations.map(m => `${m.from} → ${m.to}`).join(', ');
      showToast(`Data migrated from older format (${versions}). Please review your settings.`, 'warning');
    } else {
      // Inline button feedback
      const btn = document.getElementById('btn-load');
      if (btn) {
        const originalHTML = btn.innerHTML;
        btn.innerHTML = '✓ Loaded';
        btn.classList.add('btn-success');
        setTimeout(() => {
          btn.innerHTML = originalHTML;
          btn.classList.remove('btn-success');
        }, 2000);
      }
    }

    // Reset file input
    e.target.value = '';
  });

  // New plan button
  document.getElementById('btn-new')?.addEventListener('click', () => {
    planData = getEmptyPlan();
    populateFormFromData();
    destroyAllCharts();
    projectionResults = null;
    document.getElementById('results-summary')?.classList.add('hidden');
    document.getElementById('results-table-body')?.replaceChildren();
  });

  // Drag and drop
  const dropZone = document.getElementById('drop-zone');
  if (dropZone) {
    dropZone.addEventListener('dragover', (e) => {
      e.preventDefault();
      dropZone.classList.add('drag-over');
    });
    dropZone.addEventListener('dragleave', () => {
      dropZone.classList.remove('drag-over');
    });
    dropZone.addEventListener('drop', async (e) => {
      e.preventDefault();
      dropZone.classList.remove('drag-over');
      const file = e.dataTransfer?.files?.[0];
      if (!file) return;

      const result = await importFromJSON(file);
      if (result.error) {
        showToast(`Error: ${result.error}`, 'error');
        return;
      }
      planData = result.data;
      populateFormFromData();
      // Removed unnecessary drop toast
    });
  }
}

// ─── Collect Form Data ────────────────────────────────────────────────────────
function collectFormData() {
  // Settings
  planData.settings.province = getVal('settings-province');
  planData.settings.inflationRate = getNum('settings-inflation');
  planData.settings.projectionEndAge = getNum('settings-end-age');
  planData.settings.targetRetirementSpending = getNum('settings-target-spending');
  planData.settings.rentIncreaseRate = getNum('settings-rent-increase');
  planData.settings.propertyAppreciationRate = getNum('settings-property-appreciation');
  planData.settings.pensionSplitting.enabled = getChecked('settings-pension-splitting');
  planData.settings.pensionSplitting.percent = getNum('settings-split-percent') / 100;

  // RRSP meltdown
  if (!planData.settings.rrspMeltdown) planData.settings.rrspMeltdown = { enabled: false, targetIncome: 58523 };
  planData.settings.rrspMeltdown.enabled = getChecked('settings-rrsp-meltdown');
  planData.settings.rrspMeltdown.targetIncome = getNum('settings-meltdown-target');

  // Person 1
  collectPersonData('p1', planData.person1);
  // Person 2
  collectPersonData('p2', planData.person2);

  // Rental properties — collected via collectRentalProperties
  collectRentalProperties();

  // Other income
  collectOtherIncome();
}

function collectPersonData(prefix, person) {
  person.name = getVal(`${prefix}-name`);
  person.dateOfBirth = getVal(`${prefix}-dob`);
  person.retirementAge = getNum(`${prefix}-retirement-age`);
  person.employmentIncome = getNum(`${prefix}-employment-income`);
  person.wageGrowthRate = getNum(`${prefix}-wage-growth`);

  person.rrspBalance = getNum(`${prefix}-rrsp-balance`);
  person.rrspAnnualContribution = getNum(`${prefix}-rrsp-contribution`);
  person.rrspReturnRate = getNum(`${prefix}-rrsp-return`);
  person.spousalRRSPBalance = getNum(`${prefix}-spousal-rrsp-balance`);

  person.tfsaBalance = getNum(`${prefix}-tfsa-balance`);
  person.tfsaAnnualContribution = getNum(`${prefix}-tfsa-contribution`);
  person.tfsaContributionRoom = getNum(`${prefix}-tfsa-room`);
  person.tfsaReturnRate = getNum(`${prefix}-tfsa-return`);

  person.nonRegBalance = getNum(`${prefix}-nonreg-balance`);
  person.nonRegACB = getNum(`${prefix}-nonreg-acb`);
  person.nonRegAnnualContribution = getNum(`${prefix}-nonreg-contribution`);
  person.nonRegReturnRate = getNum(`${prefix}-nonreg-return`);
  person.nonRegAllocation = {
    interestPct: getNum(`${prefix}-nonreg-interest-pct`) / 100,
    eligibleDivPct: getNum(`${prefix}-nonreg-eligible-div-pct`) / 100,
    nonEligibleDivPct: getNum(`${prefix}-nonreg-noneligible-div-pct`) / 100,
    capitalGainsPct: getNum(`${prefix}-nonreg-capgains-pct`) / 100,
  };

  person.cppStartAge = getNum(`${prefix}-cpp-start-age`);
  person.cppPercentOfMax = getNum(`${prefix}-cpp-percent-max`);
  person.oasStartAge = getNum(`${prefix}-oas-start-age`);
  person.oasYearsInCanada = getNum(`${prefix}-oas-years-canada`);
  person.useSpouseAgeForRRIF = getChecked(`${prefix}-use-spouse-age-rrif`);
}

// ─── Populate Form From Data ──────────────────────────────────────────────────
function populateFormFromData() {
  // Settings
  setVal('settings-province', planData.settings.province);
  setNum('settings-inflation', planData.settings.inflationRate);
  setNum('settings-end-age', planData.settings.projectionEndAge);
  setNum('settings-target-spending', planData.settings.targetRetirementSpending);
  setNum('settings-rent-increase', planData.settings.rentIncreaseRate);
  setNum('settings-property-appreciation', planData.settings.propertyAppreciationRate);
  setChecked('settings-pension-splitting', planData.settings.pensionSplitting?.enabled);
  setNum('settings-split-percent', (planData.settings.pensionSplitting?.percent || 0.5) * 100);

  // RRSP meltdown
  setChecked('settings-rrsp-meltdown', planData.settings.rrspMeltdown?.enabled);
  setNum('settings-meltdown-target', planData.settings.rrspMeltdown?.targetIncome || 58523);

  // Person 1
  populatePersonForm('p1', planData.person1);
  // Person 2
  populatePersonForm('p2', planData.person2);

  // Rental properties
  renderRentalProperties();

  // Other income
  renderOtherIncome();

  // Update all slider displays
  document.querySelectorAll('input[type="range"]').forEach(updateSliderDisplay);
}

function populatePersonForm(prefix, person) {
  setVal(`${prefix}-name`, person.name);
  setVal(`${prefix}-dob`, person.dateOfBirth);
  setNum(`${prefix}-retirement-age`, person.retirementAge);
  setNum(`${prefix}-employment-income`, person.employmentIncome);
  setNum(`${prefix}-wage-growth`, person.wageGrowthRate);

  setNum(`${prefix}-rrsp-balance`, person.rrspBalance);
  setNum(`${prefix}-rrsp-contribution`, person.rrspAnnualContribution);
  setNum(`${prefix}-rrsp-return`, person.rrspReturnRate);
  setNum(`${prefix}-spousal-rrsp-balance`, person.spousalRRSPBalance);

  setNum(`${prefix}-tfsa-balance`, person.tfsaBalance);
  setNum(`${prefix}-tfsa-contribution`, person.tfsaAnnualContribution);
  setNum(`${prefix}-tfsa-room`, person.tfsaContributionRoom ?? 7000);
  setNum(`${prefix}-tfsa-return`, person.tfsaReturnRate);

  setNum(`${prefix}-nonreg-balance`, person.nonRegBalance);
  setNum(`${prefix}-nonreg-acb`, person.nonRegACB);
  setNum(`${prefix}-nonreg-contribution`, person.nonRegAnnualContribution);
  setNum(`${prefix}-nonreg-return`, person.nonRegReturnRate);
  setNum(`${prefix}-nonreg-interest-pct`, (person.nonRegAllocation?.interestPct || 0.3) * 100);
  setNum(`${prefix}-nonreg-eligible-div-pct`, (person.nonRegAllocation?.eligibleDivPct || 0.3) * 100);
  setNum(`${prefix}-nonreg-noneligible-div-pct`, (person.nonRegAllocation?.nonEligibleDivPct || 0.1) * 100);
  setNum(`${prefix}-nonreg-capgains-pct`, (person.nonRegAllocation?.capitalGainsPct || 0.3) * 100);

  setNum(`${prefix}-cpp-start-age`, person.cppStartAge);
  setNum(`${prefix}-cpp-percent-max`, person.cppPercentOfMax);
  setNum(`${prefix}-oas-start-age`, person.oasStartAge);
  setNum(`${prefix}-oas-years-canada`, person.oasYearsInCanada);
  setChecked(`${prefix}-use-spouse-age-rrif`, person.useSpouseAgeForRRIF);
}

// ─── Rental Properties ────────────────────────────────────────────────────────
function bindRentalPropertyEvents() {
  document.getElementById('btn-add-rental')?.addEventListener('click', () => {
    planData.rentalProperties.push(getEmptyRentalProperty());
    renderRentalProperties();
  });
}

function renderRentalProperties() {
  const container = document.getElementById('rental-properties-container');
  if (!container) return;

  container.innerHTML = '';

  planData.rentalProperties.forEach((prop, index) => {
    const card = document.createElement('div');
    card.className = 'rental-card glass-card';
    card.innerHTML = `
      <div class="rental-card-header">
        <h4>Property ${index + 1}</h4>
        <button class="btn-icon btn-remove" data-index="${index}" title="Remove property">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
        </button>
      </div>
      <div class="form-grid-2">
        <div class="form-group">
          <label>Property Name</label>
          <input type="text" class="rental-field" data-index="${index}" data-field="name" value="${prop.name || ''}" />
        </div>
        <div class="form-group">
          <label>Annual Gross Rent ($)</label>
          <input type="number" class="rental-field" data-index="${index}" data-field="grossAnnualRent" value="${prop.grossAnnualRent || 0}" />
        </div>
        <div class="form-group">
          <label>Property Value ($)</label>
          <input type="number" class="rental-field" data-index="${index}" data-field="propertyValue" value="${prop.propertyValue || 0}" />
        </div>
        <div class="form-group">
          <label>Mortgage Balance ($)</label>
          <input type="number" class="rental-field" data-index="${index}" data-field="mortgageBalance" value="${prop.mortgageBalance || 0}" />
        </div>
        <div class="form-group">
          <label>Mortgage Rate (%)</label>
          <input type="number" class="rental-field" data-index="${index}" data-field="mortgageRate" value="${((prop.mortgageRate || 0.05) * 100).toFixed(2)}" step="0.01" />
        </div>
        <div class="form-group">
          <label>Annual Mortgage Payment ($)</label>
          <input type="number" class="rental-field" data-index="${index}" data-field="mortgagePaymentAnnual" value="${prop.mortgagePaymentAnnual || 0}" />
        </div>
      </div>
      <h5 class="section-subtitle">Annual Expenses</h5>
      <div class="form-grid-3">
        <div class="form-group">
          <label>Property Tax ($)</label>
          <input type="number" class="rental-expense-field" data-index="${index}" data-expense="propertyTax" value="${prop.expenses?.propertyTax || 0}" />
        </div>
        <div class="form-group">
          <label>Insurance ($)</label>
          <input type="number" class="rental-expense-field" data-index="${index}" data-expense="insurance" value="${prop.expenses?.insurance || 0}" />
        </div>
        <div class="form-group">
          <label>Repairs & Maint. ($)</label>
          <input type="number" class="rental-expense-field" data-index="${index}" data-expense="repairs" value="${prop.expenses?.repairs || 0}" />
        </div>
        <div class="form-group">
          <label>Management ($)</label>
          <input type="number" class="rental-expense-field" data-index="${index}" data-expense="management" value="${prop.expenses?.management || 0}" />
        </div>
        <div class="form-group">
          <label>Mortgage Interest ($)</label>
          <input type="number" class="rental-expense-field" data-index="${index}" data-expense="mortgageInterest" value="${prop.expenses?.mortgageInterest || 0}" />
        </div>
        <div class="form-group">
          <label>Utilities ($)</label>
          <input type="number" class="rental-expense-field" data-index="${index}" data-expense="utilities" value="${prop.expenses?.utilities || 0}" />
        </div>
        <div class="form-group">
          <label>Other ($)</label>
          <input type="number" class="rental-expense-field" data-index="${index}" data-expense="other" value="${prop.expenses?.other || 0}" />
        </div>
      </div>
    `;
    container.appendChild(card);
  });

  // Bind remove buttons
  container.querySelectorAll('.btn-remove').forEach(btn => {
    btn.addEventListener('click', () => {
      const idx = parseInt(btn.dataset.index);
      planData.rentalProperties.splice(idx, 1);
      renderRentalProperties();
    });
  });

  // Bind change events on rental fields
  container.querySelectorAll('.rental-field, .rental-expense-field').forEach(el => {
    el.addEventListener('change', () => collectRentalProperties());
  });
}

function collectRentalProperties() {
  document.querySelectorAll('.rental-field').forEach(el => {
    const idx = parseInt(el.dataset.index);
    const field = el.dataset.field;
    if (planData.rentalProperties[idx]) {
      if (field === 'name') {
        planData.rentalProperties[idx][field] = el.value;
      } else if (field === 'mortgageRate') {
        planData.rentalProperties[idx][field] = parseFloat(el.value) / 100 || 0;
      } else {
        planData.rentalProperties[idx][field] = parseFloat(el.value) || 0;
      }
    }
  });

  document.querySelectorAll('.rental-expense-field').forEach(el => {
    const idx = parseInt(el.dataset.index);
    const expense = el.dataset.expense;
    if (planData.rentalProperties[idx]?.expenses) {
      planData.rentalProperties[idx].expenses[expense] = parseFloat(el.value) || 0;
    }
  });
}

// ─── Other Income ─────────────────────────────────────────────────────────────
function bindOtherIncomeEvents() {
  document.getElementById('btn-add-other-income')?.addEventListener('click', () => {
    planData.otherIncome.push(getEmptyOtherIncome());
    renderOtherIncome();
  });
}

function renderOtherIncome() {
  const container = document.getElementById('other-income-container');
  if (!container) return;

  container.innerHTML = '';

  planData.otherIncome.forEach((item, index) => {
    const card = document.createElement('div');
    card.className = 'other-income-card glass-card';
    card.innerHTML = `
      <div class="rental-card-header">
        <h4>Income Source ${index + 1}</h4>
        <button class="btn-icon btn-remove-income" data-index="${index}" title="Remove">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
        </button>
      </div>
      <div class="form-grid-2">
        <div class="form-group">
          <label>Description</label>
          <input type="text" class="other-income-field" data-index="${index}" data-field="name" value="${item.name || ''}" />
        </div>
        <div class="form-group">
          <label>Annual Amount ($)</label>
          <input type="number" class="other-income-field" data-index="${index}" data-field="annualAmount" value="${item.annualAmount || 0}" />
        </div>
        <div class="form-group">
          <label>Start Year</label>
          <input type="number" class="other-income-field" data-index="${index}" data-field="startYear" value="${item.startYear || new Date().getFullYear()}" />
        </div>
        <div class="form-group">
          <label>End Year</label>
          <input type="number" class="other-income-field" data-index="${index}" data-field="endYear" value="${item.endYear || new Date().getFullYear() + 10}" />
        </div>
      </div>
    `;
    container.appendChild(card);
  });

  // Bind remove buttons
  container.querySelectorAll('.btn-remove-income').forEach(btn => {
    btn.addEventListener('click', () => {
      const idx = parseInt(btn.dataset.index);
      planData.otherIncome.splice(idx, 1);
      renderOtherIncome();
    });
  });

  container.querySelectorAll('.other-income-field').forEach(el => {
    el.addEventListener('change', () => collectOtherIncome());
  });
}

function collectOtherIncome() {
  document.querySelectorAll('.other-income-field').forEach(el => {
    const idx = parseInt(el.dataset.index);
    const field = el.dataset.field;
    if (planData.otherIncome[idx]) {
      if (field === 'name') {
        planData.otherIncome[idx][field] = el.value;
      } else {
        planData.otherIncome[idx][field] = parseFloat(el.value) || 0;
      }
    }
  });
}

// ─── Run Projection ───────────────────────────────────────────────────────────
function runAndRenderProjection() {
  collectFormData();

  // Validate
  const errors = validatePlanData(planData);
  if (errors.length > 0) {
    showToast(`Please fix: ${errors.join('; ')}`, 'error');
    return;
  }

  if (!planData.person1.dateOfBirth) {
    showToast('Please enter Person 1\'s date of birth before running projection.', 'warning');
    return;
  }

  try {
    projectionResults = runProjection(planData);
    renderResults(projectionResults);
    // Removed unnecessary success toast
  } catch (err) {
    console.error('Projection error:', err);
    showToast(`Projection error: ${err.message}`, 'error');
  }
}

// ─── Render Results ───────────────────────────────────────────────────────────
function renderResults(results) {
  const { yearByYear, summary } = results;

  // Summary cards
  document.getElementById('results-summary')?.classList.remove('hidden');
  document.getElementById('results-empty')?.classList.add('hidden');

  setTextContent('summary-retirement-age', summary.retirementAge);
  setTextContent('summary-net-worth-retirement', formatCurrency(summary.netWorthAtRetirement));
  setTextContent('summary-peak-net-worth', formatCurrency(summary.peakNetWorth));
  setTextContent('summary-money-lasts', summary.moneyLastsUntilAge > 100 ? '100+' : summary.moneyLastsUntilAge);
  setTextContent('summary-avg-income', formatCurrency(summary.averageAfterTaxInRetirement));
  setTextContent('summary-total-tax', formatCurrency(summary.totalLifetimeTax));
  setTextContent('summary-avg-tax-rate', (summary.averageTaxRateInRetirement * 100).toFixed(1) + '%');

  // Strategy Summary Generation
  const strategyList = document.getElementById('strategy-summary-list');
  if (strategyList) {
    strategyList.innerHTML = '';
    const strategies = [];

    if (planData.settings?.rrspMeltdown?.enabled && summary.retirementAge < 65) {
      strategies.push(`<li><strong>RRSP Meltdown (Gap Years):</strong> Proactively withdrawing extra RRSP funds between age ${summary.retirementAge} and 65 to fill the $${planData.settings.rrspMeltdown.targetIncome.toLocaleString()} tax bracket. Proceeds reinvested to TFSA.</li>`);
    }

    const hasClawback = yearByYear.some(y => y.person1OASClawback > 0 || y.person2OASClawback > 0);
    if (hasClawback) {
      strategies.push(`<li><strong>OAS Clawback:</strong> Your income exceeded the threshold. The engine actively capped RRSP/RRIF withdrawals where possible to minimize the 15% recovery tax.</li>`);
    } else if (yearByYear.some(y => y.person1OAS > 0 || y.person2OAS > 0)) {
       strategies.push(`<li><strong>OAS Clawback Protection:</strong> Safely navigated retirement without triggering the OAS recovery tax.</li>`);
    }

    if (planData.settings?.pensionSplitting?.enabled && summary.hasSpouse) {
      strategies.push(`<li><strong>Pension Splitting:</strong> Splitting up to ${planData.settings.pensionSplitting.percent * 100}% of eligible pension/RRIF income with your spouse to lower household taxes.</li>`);
    }

    strategies.push(`<li><strong>Tax-Efficient Drawdown Order:</strong> Used RRIF Minimums → RRSP (if room) → Non-Registered → TFSA (last) to maximize tax-sheltered growth.</li>`);

    strategyList.innerHTML = strategies.join('');
  }

  // Status indicator
  const statusEl = document.getElementById('summary-status');
  if (statusEl) {
    if (summary.moneyLastsUntilAge > summary.retirementAge + 30) {
      statusEl.textContent = '✅ On Track';
      statusEl.className = 'status-badge status-good';
    } else if (summary.moneyLastsUntilAge > summary.retirementAge + 20) {
      statusEl.textContent = '⚠️ Monitor';
      statusEl.className = 'status-badge status-warning';
    } else {
      statusEl.textContent = '🚨 At Risk';
      statusEl.className = 'status-badge status-danger';
    }
  }

  // Charts
  renderAllCharts(yearByYear, summary);

  // Year-by-year table
  renderYearByYearTable(yearByYear);
}

function renderYearByYearTable(yearByYear) {
  const tbodyOverall = document.getElementById('results-table-body-overall');
  const tbodyP1 = document.getElementById('results-table-body-p1');
  const tbodyP2 = document.getElementById('results-table-body-p2');

  if (!tbodyOverall) return;

  let htmlOverall = '';
  let htmlP1 = '';
  let htmlP2 = '';

  yearByYear.forEach(row => {
    const isRetired = row.person1Retired;
    const retiredClass = isRetired ? 'retired-row' : '';
    const deficit = row.surplus < 0;
    const deficitClass = deficit ? 'deficit-row' : '';
    const rowClasses = `${retiredClass} ${deficitClass}`.trim();
    const classAttr = rowClasses ? ` class="${rowClasses}"` : '';

    const hasP2 = !!row.person2Age;

    const govBenefits = row.person1CPP + row.person2CPP + row.person1OAS + row.person2OAS;
    const p1GovBenefits = row.person1CPP + row.person1OAS;
    const p2GovBenefits = row.person2CPP + row.person2OAS;

    const otherIncome = row.rentalNetIncome + row.otherIncome;
    const p1OtherIncome = otherIncome / (hasP2 ? 2 : 1);
    const p2OtherIncome = hasP2 ? (otherIncome / 2) : 0;
    
    const p1RRSP = row.person1RRIFWithdrawal + row.person1RRSPWithdrawal;
    const p2RRSP = row.person2RRIFWithdrawal + row.person2RRSPWithdrawal;
    const rrspWithdrawal = p1RRSP + p2RRSP;
    
    const tfsaWithdrawal = row.person1TFSAWithdrawal + row.person2TFSAWithdrawal;
    const nonRegWithdrawal = row.person1NonRegWithdrawal + row.person2NonRegWithdrawal;
    
    const oasClawback = row.person1OASClawback + row.person2OASClawback;
    
    const p1Tax = row.person1Tax - row.person1OASClawback;
    const p2Tax = row.person2Tax - row.person2OASClawback;

    // --- OVERALL TABLE ---
    const clawbackHtmlOverall = oasClawback > 0 
      ? `<span style="color: #fb7185; font-weight: bold;" title="OAS Clawback Tax">! ${formatCurrency(oasClawback)}</span>` 
      : '<span style="color: rgba(255,255,255,0.2);">-</span>';

    htmlOverall += `
      <tr${classAttr}>
        <td>${row.year}</td>
        <td style="border-right: 1px solid rgba(255,255,255,0.1);">${row.person1Age}${hasP2 ? ' / ' + row.person2Age : ''}</td>
        <td class="currency">${formatCurrency(row.person1Employment + row.person2Employment)}</td>
        <td class="currency">${formatCurrency(govBenefits)}</td>
        <td class="currency" style="border-right: 1px solid rgba(255,255,255,0.1);">${formatCurrency(otherIncome)}</td>
        <td class="currency">${formatCurrency(rrspWithdrawal)}</td>
        <td class="currency">${formatCurrency(tfsaWithdrawal)}</td>
        <td class="currency">${formatCurrency(nonRegWithdrawal)}</td>
        <td class="currency" style="border-right: 1px solid rgba(255,255,255,0.1); ${(row.meltdownToTFSA + row.meltdownToNonReg) > 0 ? 'color: #34d399; font-weight: 500;' : 'color: rgba(255,255,255,0.2);'}">${(row.meltdownToTFSA + row.meltdownToNonReg) > 0 ? formatCurrency(row.meltdownToTFSA + row.meltdownToNonReg) : '-'}</td>
        <td class="currency">${formatCurrency(row.householdTax - oasClawback)}</td>
        <td class="currency" style="border-right: 1px solid rgba(255,255,255,0.1);">${clawbackHtmlOverall}</td>
        <td class="currency ${deficit ? 'text-danger' : ''}" style="font-weight: 500;">${formatCurrency(row.netSpendable)}</td>
        <td class="currency" style="color: var(--text-muted);">${formatCurrency(row.targetSpending)}</td>
        <td class="currency ${deficit ? 'text-danger' : 'text-success'}">${deficit ? '' : '+'}${formatCurrency(row.surplus)}</td>
        <td class="currency" style="font-weight: bold;">${formatCurrency(row.totalNetWorth)}</td>
      </tr>
    `;

    // --- PERSON 1 TABLE ---
    if (tbodyP1) {
      const clawbackHtmlP1 = row.person1OASClawback > 0 
        ? `<span style="color: #fb7185; font-weight: bold;" title="OAS Clawback Tax">! ${formatCurrency(row.person1OASClawback)}</span>` 
        : '<span style="color: rgba(255,255,255,0.2);">-</span>';

      htmlP1 += `
        <tr${classAttr}>
          <td>${row.year}</td>
          <td style="border-right: 1px solid rgba(255,255,255,0.1);">${row.person1Age}</td>
          <td class="currency">${formatCurrency(row.person1Employment)}</td>
          <td class="currency">${formatCurrency(p1GovBenefits)}</td>
          <td class="currency" style="border-right: 1px solid rgba(255,255,255,0.1);">${formatCurrency(p1OtherIncome)}</td>
          <td class="currency">${formatCurrency(p1RRSP)}</td>
          <td class="currency">${formatCurrency(row.person1TFSAWithdrawal)}</td>
          <td class="currency">${formatCurrency(row.person1NonRegWithdrawal)}</td>
          <td class="currency" style="border-right: 1px solid rgba(255,255,255,0.1); ${row.p1MeltdownTotal > 0 ? 'color: #34d399; font-weight: 500;' : 'color: rgba(255,255,255,0.2);'}">${row.p1MeltdownTotal > 0 ? formatCurrency(row.p1MeltdownTotal) : '-'}</td>
          <td class="currency">${formatCurrency(p1Tax)}</td>
          <td class="currency">${clawbackHtmlP1}</td>
        </tr>
      `;
    }

    // --- PERSON 2 TABLE ---
    if (hasP2 && tbodyP2) {
      const clawbackHtmlP2 = row.person2OASClawback > 0 
        ? `<span style="color: #fb7185; font-weight: bold;" title="OAS Clawback Tax">! ${formatCurrency(row.person2OASClawback)}</span>` 
        : '<span style="color: rgba(255,255,255,0.2);">-</span>';

      htmlP2 += `
        <tr${classAttr}>
          <td>${row.year}</td>
          <td style="border-right: 1px solid rgba(255,255,255,0.1);">${row.person2Age}</td>
          <td class="currency">${formatCurrency(row.person2Employment)}</td>
          <td class="currency">${formatCurrency(p2GovBenefits)}</td>
          <td class="currency" style="border-right: 1px solid rgba(255,255,255,0.1);">${formatCurrency(p2OtherIncome)}</td>
          <td class="currency">${formatCurrency(p2RRSP)}</td>
          <td class="currency">${formatCurrency(row.person2TFSAWithdrawal)}</td>
          <td class="currency">${formatCurrency(row.person2NonRegWithdrawal)}</td>
          <td class="currency" style="border-right: 1px solid rgba(255,255,255,0.1); ${row.p2MeltdownTotal > 0 ? 'color: #34d399; font-weight: 500;' : 'color: rgba(255,255,255,0.2);'}">${row.p2MeltdownTotal > 0 ? formatCurrency(row.p2MeltdownTotal) : '-'}</td>
          <td class="currency">${formatCurrency(p2Tax)}</td>
          <td class="currency">${clawbackHtmlP2}</td>
        </tr>
      `;
    }
  });

  tbodyOverall.innerHTML = htmlOverall;
  if (tbodyP1) tbodyP1.innerHTML = htmlP1;
  
  if (tbodyP2) {
    const p2TabBtn = document.querySelector('[data-subtab="p2"]');
    if (htmlP2) {
      tbodyP2.innerHTML = htmlP2;
      if (p2TabBtn) p2TabBtn.style.display = 'inline-block';
    } else {
      tbodyP2.innerHTML = `<tr><td colspan="11" style="text-align: center; color: var(--text-muted); padding: 20px;">No Person 2 data available</td></tr>`;
      if (p2TabBtn) {
        p2TabBtn.style.display = 'none';
        // If P2 was active but now hidden, switch to overall
        if (p2TabBtn.classList.contains('active')) {
          document.querySelector('[data-subtab="overall"]')?.click();
        }
      }
    }
  }
}

// ─── Utility Functions ────────────────────────────────────────────────────────
function getVal(id) {
  return document.getElementById(id)?.value || '';
}
function getNum(id) {
  return parseFloat(document.getElementById(id)?.value) || 0;
}
function getChecked(id) {
  return document.getElementById(id)?.checked || false;
}
function setVal(id, val) {
  const el = document.getElementById(id);
  if (el) el.value = val || '';
}
function setNum(id, val) {
  const el = document.getElementById(id);
  if (el) el.value = val ?? 0;
}
function setChecked(id, val) {
  const el = document.getElementById(id);
  if (el) el.checked = !!val;
}
function setTextContent(id, text) {
  const el = document.getElementById(id);
  if (el) el.textContent = text;
}

function formatCurrency(amount) {
  if (amount === undefined || amount === null || isNaN(amount)) return '$0';
  return '$' + Math.round(amount).toLocaleString('en-CA');
}

// ─── Toast Notifications ──────────────────────────────────────────────────────
function showToast(message, type = 'info') {
  const container = document.getElementById('toast-container');
  if (!container) return;

  const toast = document.createElement('div');
  toast.className = `toast toast-${type}`;

  const icons = {
    success: '✓',
    error: '✕',
    warning: '⚠',
    info: 'ℹ',
  };

  toast.innerHTML = `
    <span class="toast-icon">${icons[type] || 'ℹ'}</span>
    <span class="toast-message">${message}</span>
  `;

  container.appendChild(toast);

  // Animate in
  requestAnimationFrame(() => toast.classList.add('show'));

  // Auto remove
  setTimeout(() => {
    toast.classList.remove('show');
    setTimeout(() => toast.remove(), 300);
  }, 4000);
}
