/**
 * Main Application Controller (v2 — Live Split-View Workbench)
 * - Instant real-time reactive projection on every input change
 * - Today's $ (Real) vs Future $ (Nominal) global scaling
 * - Single vs Couple seamless toggling
 * - Pinned Baseline A/B Scenario Comparison
 * - Interactive Slide-Over Year Audit Drawer with T1 tax bracket bar & cash-flow waterfall
 * - Auto-saved to localStorage + JSON Export/Import + CSV Export
 */

import {
  getEmptyPlan,
  getSampleCouplePlan,
  getEmptyRentalProperty,
  getEmptyOtherIncome,
  exportToJSON,
  importFromJSON,
  validatePlanData,
  saveDraftToLocalStorage,
  loadDraftFromLocalStorage,
  clearDraftFromLocalStorage,
} from './dataManager.js';
import {
  PROVINCE_LIST,
  PROVINCIAL_BRACKETS,
  FEDERAL_BRACKETS,
  FEDERAL_BPA_CONFIG,
  FEDERAL_CREDIT_RATE,
  AGE_CREDIT,
  PENSION_INCOME_CREDIT_AMOUNT,
  CPP,
  OAS,
  TFSA_ANNUAL_LIMIT_2026,
  RRSP_LIMIT_2026,
  RRIF_MIN_WITHDRAWAL,
  TAX_YEAR,
  DEFAULTS,
} from './constants.js';
import { calculateCPPAnnual, calculateCPPBreakeven, calculateOASAnnual } from './cppOas.js';
import { getCombinedTaxBrackets, getMeltdownPresets } from './taxEngine.js';
import { runProjection } from './retirementEngine.js';
import { renderPrimaryChart, renderCashFlowChart } from './charts.js';

// ─── Application State ────────────────────────────────────────────────────────
let planData = null;
let projectionResults = null;
let pinnedBaseline = null;

const uiState = {
  activePerson: 'p1',       // 'p1' | 'p2'
  useReal: true,            // true = Today's $ (Real), false = Future $ (Nominal)
  stageTab: 'overview',     // 'overview' | 'table' | 'methodology'
  chartMode: 'networth',    // 'networth' | 'income' | 'taxes'
  tableView: 'overall',     // 'overall' | 'p1' | 'p2'
  selectedYear: null,       // Year currently open in Audit Drawer
};

let renderTimer = null;

// ─── Initialization ───────────────────────────────────────────────────────────
document.addEventListener('DOMContentLoaded', () => {
  initTheme();
  initProvinceDropdown();

  const saved = loadDraftFromLocalStorage();
  planData = saved || getSampleCouplePlan();
  if (!planData.settings.hasSpouse) uiState.activePerson = 'p1';

  bindHeaderEvents();
  bindAccordionEvents();
  bindSidebarEvents();
  bindWhatIfEvents();
  bindStageEvents();
  bindDrawerEvents();
  bindGlobalDragDrop();

  syncAllInputsFromPlan();
  recomputeAndRender();
});

// ─── Theme Management ─────────────────────────────────────────────────────────
function initTheme() {
  const savedTheme = localStorage.getItem('crp_theme') || 'light';
  document.documentElement.setAttribute('data-theme', savedTheme);
  updateThemeButton(savedTheme);
}

function updateThemeButton(theme) {
  const btn = document.getElementById('btn-theme');
  if (btn) btn.textContent = theme === 'dark' ? '☀️' : '🌙';
}

// ─── Province Dropdown ────────────────────────────────────────────────────────
function initProvinceDropdown() {
  const select = document.getElementById('settings-province');
  if (!select) return;
  select.innerHTML = PROVINCE_LIST.map(p =>
    `<option value="${p.code}">${p.name}</option>`
  ).join('');
}

// ─── Header Controls ──────────────────────────────────────────────────────────
function bindHeaderEvents() {
  document.getElementById('toggle-single')?.addEventListener('click', () => {
    planData.settings.hasSpouse = false;
    uiState.activePerson = 'p1';
    if (uiState.tableView === 'p2') uiState.tableView = 'overall';
    syncAllInputsFromPlan();
    scheduleRecompute();
  });

  document.getElementById('toggle-couple')?.addEventListener('click', () => {
    planData.settings.hasSpouse = true;
    if (!planData.person2.dateOfBirth) {
      planData.person2.dateOfBirth = planData.person1.dateOfBirth || '1975-06-15';
    }
    syncAllInputsFromPlan();
    scheduleRecompute();
  });

  document.getElementById('toggle-real')?.addEventListener('click', () => {
    uiState.useReal = true;
    updateHeaderToggles();
    renderAllViews();
  });

  document.getElementById('toggle-nominal')?.addEventListener('click', () => {
    uiState.useReal = false;
    updateHeaderToggles();
    renderAllViews();
  });

  document.getElementById('btn-pin-baseline')?.addEventListener('click', () => {
    if (pinnedBaseline) {
      pinnedBaseline = null;
      showToast('Cleared pinned baseline comparison.');
    } else if (projectionResults) {
      pinnedBaseline = JSON.parse(JSON.stringify(projectionResults));
      showToast('Baseline pinned! Adjust any slider or strategy to see A/B impact.', 'success');
    }
    updatePinButton();
    renderAllViews();
  });

  document.getElementById('btn-demo')?.addEventListener('click', () => {
    planData = getSampleCouplePlan();
    pinnedBaseline = null;
    uiState.activePerson = 'p1';
    syncAllInputsFromPlan();
    recomputeAndRender();
    showToast('Loaded sample Canadian couple plan.', 'success');
  });

  document.getElementById('btn-new')?.addEventListener('click', () => {
    planData = getEmptyPlan();
    pinnedBaseline = null;
    uiState.activePerson = 'p1';
    clearDraftFromLocalStorage();
    syncAllInputsFromPlan();
    recomputeAndRender();
    showToast('Reset to clean default plan.');
  });

  document.getElementById('btn-save')?.addEventListener('click', async () => {
    const name = planData.person1?.name?.trim() || 'canadian_retirement';
    await exportToJSON(planData, `${name.replace(/\s+/g, '_')}_plan.json`);
    showToast('Plan exported as JSON.', 'success');
  });

  document.getElementById('btn-load')?.addEventListener('click', () => {
    document.getElementById('file-input')?.click();
  });

  document.getElementById('file-input')?.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    await handleFileImport(file);
    e.target.value = '';
  });

  document.getElementById('btn-theme')?.addEventListener('click', () => {
    const current = document.documentElement.getAttribute('data-theme') || 'light';
    const next = current === 'dark' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', next);
    localStorage.setItem('crp_theme', next);
    updateThemeButton(next);
    renderCharts();
  });
}

async function handleFileImport(file) {
  const result = await importFromJSON(file);
  if (result.error) {
    showToast(`Import error: ${result.error}`, 'error');
    return;
  }
  planData = result.data;
  pinnedBaseline = null;
  uiState.activePerson = 'p1';
  syncAllInputsFromPlan();
  recomputeAndRender();
  if (result.migrated) {
    showToast(`Loaded & upgraded plan (${result.migrations.map(m => `${m.from}→${m.to}`).join(', ')}).`, 'success');
  } else {
    showToast(`Loaded "${file.name}" successfully.`, 'success');
  }
}

function bindGlobalDragDrop() {
  const overlay = document.getElementById('drag-overlay');
  let dragCounter = 0;

  window.addEventListener('dragenter', (e) => {
    e.preventDefault();
    dragCounter++;
    overlay?.classList.add('active');
  });
  window.addEventListener('dragleave', (e) => {
    e.preventDefault();
    dragCounter--;
    if (dragCounter <= 0) {
      dragCounter = 0;
      overlay?.classList.remove('active');
    }
  });
  window.addEventListener('dragover', (e) => e.preventDefault());
  window.addEventListener('drop', async (e) => {
    e.preventDefault();
    dragCounter = 0;
    overlay?.classList.remove('active');
    const file = e.dataTransfer?.files?.[0];
    if (file && file.name.endsWith('.json')) {
      await handleFileImport(file);
    }
  });
}

// ─── Accordion & Sidebar Events ───────────────────────────────────────────────
function bindAccordionEvents() {
  document.querySelectorAll('.acc-header').forEach(btn => {
    btn.addEventListener('click', () => {
      btn.closest('.acc-section')?.classList.toggle('open');
    });
  });

  document.querySelectorAll('.person-tab-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      uiState.activePerson = btn.dataset.personTab;
      syncPersonInputsFromPlan();
    });
  });
}

function bindSidebarEvents() {
  // Global settings
  const bindSetting = (id, handler) => {
    const el = document.getElementById(id);
    if (!el) return;
    el.addEventListener('input', () => { handler(el); scheduleRecompute(); });
    el.addEventListener('change', () => { handler(el); scheduleRecompute(); });
  };

  bindSetting('settings-province', el => {
    planData.settings.province = el.value;
    updateMeltdownHint();
  });
  bindSetting('settings-end-age', el => {
    planData.settings.projectionEndAge = Math.max(70, Math.min(105, Number(el.value) || 95));
  });
  bindSetting('settings-target-spending', el => {
    planData.settings.targetRetirementSpending = Math.max(0, Number(el.value) || 0);
    updateSpendingMonthlyHint();
    syncWhatIfBar();
  });
  bindSetting('settings-inflation', el => {
    planData.settings.inflationRate = Math.max(0, Math.min(12, Number(el.value) || 0));
  });
  bindSetting('settings-rent-increase', el => {
    planData.settings.rentIncreaseRate = Number(el.value) || 0;
  });
  bindSetting('settings-property-appreciation', el => {
    planData.settings.propertyAppreciationRate = Number(el.value) || 0;
  });

  bindSetting('settings-meltdown-mode', el => {
    const mode = el.value;
    planData.settings.rrspMeltdown.mode = mode;
    planData.settings.rrspMeltdown.enabled = mode !== 'off';
    updateMeltdownHint();
    syncWhatIfBar();
  });
  bindSetting('settings-meltdown-target', el => {
    planData.settings.rrspMeltdown.targetIncome = Number(el.value) || 58523;
    setText('meltdown-target-val', formatCurrency(planData.settings.rrspMeltdown.targetIncome));
  });
  bindSetting('settings-pension-splitting', el => {
    planData.settings.pensionSplitting.enabled = el.checked;
  });
  bindSetting('settings-split-percent', el => {
    const pct = Number(el.value) || 0;
    planData.settings.pensionSplitting.percent = pct / 100;
    setText('split-pct-val', `${pct}%`);
  });

  // Active Person inputs
  const bindPersonField = (id, key, transform = v => Number(v) || 0, after = null) => {
    const el = document.getElementById(id);
    if (!el) return;
    const onUpdate = () => {
      const person = getActivePersonObj();
      if (el.type === 'checkbox') person[key] = el.checked;
      else person[key] = transform(el.value);
      if (after) after(person);
      scheduleRecompute();
    };
    el.addEventListener('input', onUpdate);
    el.addEventListener('change', onUpdate);
  };

  bindPersonField('active-name', 'name', v => v, () => updatePersonTabLabels());
  bindPersonField('active-dob', 'dateOfBirth', v => v, () => updateAgeBadge());
  bindPersonField('active-retirement-age', 'retirementAge', v => Number(v) || 65, (p) => {
    setText('active-retirement-age-val', `${p.retirementAge}`);
    syncWhatIfBar();
  });
  bindPersonField('active-employment-income', 'employmentIncome');
  bindPersonField('active-wage-growth', 'wageGrowthRate');

  bindPersonField('active-rrsp-balance', 'rrspBalance', v => Number(v) || 0, () => updateAssetSummary());
  bindPersonField('active-spousal-rrsp-balance', 'spousalRRSPBalance', v => Number(v) || 0, () => updateAssetSummary());
  bindPersonField('active-rrsp-contribution', 'rrspAnnualContribution');
  bindPersonField('active-rrsp-return', 'rrspReturnRate');
  bindPersonField('active-use-spouse-age-rrif', 'useSpouseAgeForRRIF');

  bindPersonField('active-tfsa-balance', 'tfsaBalance', v => Number(v) || 0, () => updateAssetSummary());
  bindPersonField('active-tfsa-contribution', 'tfsaAnnualContribution');
  bindPersonField('active-tfsa-room', 'tfsaContributionRoom');
  bindPersonField('active-tfsa-return', 'tfsaReturnRate');

  bindPersonField('active-nonreg-balance', 'nonRegBalance', v => Number(v) || 0, () => {
    updateACBWarning();
    updateAssetSummary();
  });
  bindPersonField('active-nonreg-acb', 'nonRegACB', v => (v === '' ? 0 : Number(v)), () => updateACBWarning());
  bindPersonField('active-nonreg-contribution', 'nonRegAnnualContribution');
  bindPersonField('active-nonreg-return', 'nonRegReturnRate');

  // Non-Reg return composition
  const bindAlloc = (id, allocKey) => {
    const el = document.getElementById(id);
    if (!el) return;
    el.addEventListener('change', () => {
      const p = getActivePersonObj();
      if (!p.nonRegAllocation) p.nonRegAllocation = { interestPct: 0.2, eligibleDivPct: 0.3, nonEligibleDivPct: 0, capitalGainsPct: 0.5 };
      p.nonRegAllocation[allocKey] = (Number(el.value) || 0) / 100;
      scheduleRecompute();
    });
  };
  bindAlloc('active-nonreg-interest-pct', 'interestPct');
  bindAlloc('active-nonreg-eligible-div-pct', 'eligibleDivPct');
  bindAlloc('active-nonreg-noneligible-div-pct', 'nonEligibleDivPct');
  bindAlloc('active-nonreg-capgains-pct', 'capitalGainsPct');

  // 1-click ACB fix helper
  document.getElementById('btn-fix-acb')?.addEventListener('click', () => {
    const p = getActivePersonObj();
    p.nonRegACB = Math.round((p.nonRegBalance || 0) * 0.8);
    setVal('active-nonreg-acb', p.nonRegACB);
    updateACBWarning();
    scheduleRecompute();
    showToast(`Set Cost Base (ACB) to 80% of balance (${formatCurrency(p.nonRegACB)}).`, 'success');
  });

  // CPP / OAS sliders
  bindPersonField('active-cpp-start-age', 'cppStartAge', v => Number(v) || 65, (p) => {
    setText('active-cpp-start-val', `${p.cppStartAge}`);
    updateBenefitPreviews();
    syncWhatIfBar();
  });
  bindPersonField('active-cpp-percent-max', 'cppPercentOfMax', v => Number(v) || 0, (p) => {
    setText('active-cpp-pct-val', `${p.cppPercentOfMax}%`);
    updateBenefitPreviews();
  });
  bindPersonField('active-oas-start-age', 'oasStartAge', v => Number(v) || 65, (p) => {
    setText('active-oas-start-val', `${p.oasStartAge}`);
    updateBenefitPreviews();
  });
  bindPersonField('active-oas-years-canada', 'oasYearsInCanada', v => Number(v) || 0, (p) => {
    setText('active-oas-years-val', `${p.oasYearsInCanada} yrs`);
    updateBenefitPreviews();
  });

  // Dynamic lists: Other Income & Rental
  document.getElementById('btn-add-other-income')?.addEventListener('click', () => {
    planData.otherIncome.push(getEmptyOtherIncome());
    renderOtherIncomeCards();
    scheduleRecompute();
  });
  document.getElementById('btn-add-rental')?.addEventListener('click', () => {
    planData.rentalProperties.push(getEmptyRentalProperty());
    renderRentalCards();
    scheduleRecompute();
  });
}

// ─── Quick What-If Bar (2-way synced) ─────────────────────────────────────────
function bindWhatIfEvents() {
  document.getElementById('quick-retire-age')?.addEventListener('input', (e) => {
    const age = Number(e.target.value);
    planData.person1.retirementAge = age;
    setText('quick-retire-age-val', `${age}`);
    if (uiState.activePerson === 'p1') {
      setVal('active-retirement-age', age);
      setText('active-retirement-age-val', `${age}`);
    }
    scheduleRecompute();
  });

  document.getElementById('quick-spending')?.addEventListener('input', (e) => {
    const val = Number(e.target.value);
    planData.settings.targetRetirementSpending = val;
    setVal('settings-target-spending', val);
    setText('quick-spending-val', `$${Math.round(val / 1000)}k`);
    updateSpendingMonthlyHint();
    scheduleRecompute();
  });

  document.getElementById('quick-meltdown')?.addEventListener('change', (e) => {
    const mode = e.target.value;
    planData.settings.rrspMeltdown.mode = mode;
    planData.settings.rrspMeltdown.enabled = mode !== 'off';
    setVal('settings-meltdown-mode', mode);
    updateMeltdownHint();
    scheduleRecompute();
  });

  document.getElementById('quick-cpp-age')?.addEventListener('input', (e) => {
    const age = Number(e.target.value);
    planData.person1.cppStartAge = age;
    setText('quick-cpp-age-val', `${age}`);
    if (uiState.activePerson === 'p1') {
      setVal('active-cpp-start-age', age);
      setText('active-cpp-start-val', `${age}`);
      updateBenefitPreviews();
    }
    scheduleRecompute();
  });
}

// ─── Main Stage Events (Tabs, Chart Mode, Table Filter, CSV) ──────────────────
function bindStageEvents() {
  document.querySelectorAll('.stage-tab-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      uiState.stageTab = btn.dataset.stage;
      document.querySelectorAll('.stage-tab-btn').forEach(b => b.classList.toggle('active', b === btn));
      document.querySelectorAll('.stage-panel').forEach(p => p.classList.remove('active'));
      document.getElementById(`stage-${uiState.stageTab}`)?.classList.add('active');
      if (uiState.stageTab === 'overview') renderCharts();
      if (uiState.stageTab === 'methodology') renderMethodology();
    });
  });

  document.querySelectorAll('.chart-mode-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      uiState.chartMode = btn.dataset.chartMode;
      document.querySelectorAll('.chart-mode-btn').forEach(b => b.classList.toggle('active', b === btn));
      updatePrimaryChartHeader();
      renderCharts();
    });
  });

  document.querySelectorAll('.table-view-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      uiState.tableView = btn.dataset.tableView;
      document.querySelectorAll('.table-view-btn').forEach(b => b.classList.toggle('active', b === btn));
      renderTable();
    });
  });

  document.getElementById('btn-export-csv')?.addEventListener('click', () => exportProjectionCSV());
}

// ─── Year Audit Drawer Events ─────────────────────────────────────────────────
function bindDrawerEvents() {
  const close = () => closeAuditDrawer();
  document.getElementById('drawer-close')?.addEventListener('click', close);
  document.getElementById('drawer-backdrop')?.addEventListener('click', close);
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && uiState.selectedYear !== null) close();
  });

  document.getElementById('drawer-prev')?.addEventListener('click', () => stepDrawerYear(-1));
  document.getElementById('drawer-next')?.addEventListener('click', () => stepDrawerYear(1));
}

function stepDrawerYear(delta) {
  if (!projectionResults || uiState.selectedYear === null) return;
  const rows = projectionResults.yearByYear;
  const idx = rows.findIndex(r => r.year === uiState.selectedYear);
  const nextIdx = idx + delta;
  if (nextIdx >= 0 && nextIdx < rows.length) {
    openAuditDrawer(rows[nextIdx].year);
  }
}

// ─── Sync Form Inputs from Plan Data ──────────────────────────────────────────
function getActivePersonObj() {
  return uiState.activePerson === 'p2' && planData.settings.hasSpouse ? planData.person2 : planData.person1;
}

function syncAllInputsFromPlan() {
  updateHeaderToggles();
  updatePinButton();

  setVal('settings-province', planData.settings.province || DEFAULTS.province);
  setVal('settings-end-age', planData.settings.projectionEndAge || 95);
  setVal('settings-target-spending', planData.settings.targetRetirementSpending ?? 60000);
  setVal('settings-inflation', planData.settings.inflationRate ?? 2);
  setVal('settings-rent-increase', planData.settings.rentIncreaseRate ?? 2);
  setVal('settings-property-appreciation', planData.settings.propertyAppreciationRate ?? 3);

  const md = planData.settings.rrspMeltdown || { enabled: false, mode: 'off', targetIncome: 58523 };
  const mode = md.enabled ? (md.mode || 'custom') : 'off';
  setVal('settings-meltdown-mode', mode);
  setVal('settings-meltdown-target', md.targetIncome || 58523);
  setText('meltdown-target-val', formatCurrency(md.targetIncome || 58523));

  const ps = planData.settings.pensionSplitting || { enabled: true, percent: 0.5 };
  const psEl = document.getElementById('settings-pension-splitting');
  if (psEl) psEl.checked = Boolean(ps.enabled);
  const psPct = Math.round((ps.percent ?? 0.5) * 100);
  setVal('settings-split-percent', psPct);
  setText('split-pct-val', `${psPct}%`);

  updateSpendingMonthlyHint();
  updateMeltdownHint();
  updatePersonTabLabels();
  syncPersonInputsFromPlan();
  renderOtherIncomeCards();
  renderRentalCards();
  syncWhatIfBar();
}

function syncPersonInputsFromPlan() {
  const hasSpouse = Boolean(planData.settings.hasSpouse);
  document.getElementById('sidebar-person-tabs')?.classList.toggle('hidden', !hasSpouse);
  document.getElementById('rrif-spouse-age-wrap')?.classList.toggle('hidden', !hasSpouse);
  document.getElementById('table-btn-p2')?.classList.toggle('hidden', !hasSpouse);

  if (!hasSpouse) uiState.activePerson = 'p1';
  document.querySelectorAll('.person-tab-btn').forEach(b => {
    b.classList.toggle('active', b.dataset.personTab === uiState.activePerson);
  });

  const p = getActivePersonObj();
  const label = uiState.activePerson === 'p2' ? (p.name || 'P2') : (p.name || 'P1');
  setText('demo-person-heading', `${uiState.activePerson === 'p2' ? 'Person 2 (Spouse)' : 'Person 1'} Profile`);
  document.querySelectorAll('.active-person-label').forEach(el => { el.textContent = label; });

  setVal('active-name', p.name || '');
  setVal('active-dob', p.dateOfBirth || '');
  setVal('active-retirement-age', p.retirementAge || 65);
  setText('active-retirement-age-val', `${p.retirementAge || 65}`);
  setVal('active-employment-income', p.employmentIncome || 0);
  setVal('active-wage-growth', p.wageGrowthRate ?? 2);

  setVal('active-rrsp-balance', p.rrspBalance || 0);
  setVal('active-spousal-rrsp-balance', p.spousalRRSPBalance || 0);
  setVal('active-rrsp-contribution', p.rrspAnnualContribution || 0);
  setVal('active-rrsp-return', p.rrspReturnRate ?? 6);
  const rrifChk = document.getElementById('active-use-spouse-age-rrif');
  if (rrifChk) rrifChk.checked = Boolean(p.useSpouseAgeForRRIF);

  setVal('active-tfsa-balance', p.tfsaBalance || 0);
  setVal('active-tfsa-contribution', p.tfsaAnnualContribution || 0);
  setVal('active-tfsa-room', p.tfsaContributionRoom ?? TFSA_ANNUAL_LIMIT_2026);
  setVal('active-tfsa-return', p.tfsaReturnRate ?? 6);

  setVal('active-nonreg-balance', p.nonRegBalance || 0);
  setVal('active-nonreg-acb', p.nonRegACB ?? 0);
  setVal('active-nonreg-contribution', p.nonRegAnnualContribution || 0);
  setVal('active-nonreg-return', p.nonRegReturnRate ?? 5);

  const alloc = p.nonRegAllocation || { interestPct: 0.2, eligibleDivPct: 0.3, nonEligibleDivPct: 0, capitalGainsPct: 0.5 };
  setVal('active-nonreg-interest-pct', Math.round((alloc.interestPct ?? 0.2) * 100));
  setVal('active-nonreg-eligible-div-pct', Math.round((alloc.eligibleDivPct ?? 0.3) * 100));
  setVal('active-nonreg-noneligible-div-pct', Math.round((alloc.nonEligibleDivPct ?? 0) * 100));
  setVal('active-nonreg-capgains-pct', Math.round((alloc.capitalGainsPct ?? 0.5) * 100));

  setVal('active-cpp-start-age', p.cppStartAge ?? 65);
  setText('active-cpp-start-val', `${p.cppStartAge ?? 65}`);
  setVal('active-cpp-percent-max', p.cppPercentOfMax ?? 60);
  setText('active-cpp-pct-val', `${p.cppPercentOfMax ?? 60}%`);

  setVal('active-oas-start-age', p.oasStartAge ?? 65);
  setText('active-oas-start-val', `${p.oasStartAge ?? 65}`);
  setVal('active-oas-years-canada', p.oasYearsInCanada ?? 40);
  setText('active-oas-years-val', `${p.oasYearsInCanada ?? 40} yrs`);

  updateAgeBadge();
  updateACBWarning();
  updateBenefitPreviews();
  updateAssetSummary();
}

function updateHeaderToggles() {
  const hasSpouse = Boolean(planData.settings.hasSpouse);
  document.getElementById('toggle-single')?.classList.toggle('active', !hasSpouse);
  document.getElementById('toggle-couple')?.classList.toggle('active', hasSpouse);
  document.getElementById('toggle-real')?.classList.toggle('active', uiState.useReal);
  document.getElementById('toggle-nominal')?.classList.toggle('active', !uiState.useReal);
}

function updatePinButton() {
  const btn = document.getElementById('btn-pin-baseline');
  if (!btn) return;
  if (pinnedBaseline) {
    btn.classList.add('pinned');
    btn.textContent = '📌 Comparing (Clear)';
  } else {
    btn.classList.remove('pinned');
    btn.textContent = '📌 Compare';
  }
}

function syncWhatIfBar() {
  const p1Ret = planData.person1.retirementAge || 65;
  setVal('quick-retire-age', p1Ret);
  setText('quick-retire-age-val', `${p1Ret}`);

  const sp = planData.settings.targetRetirementSpending || 60000;
  setVal('quick-spending', Math.min(200000, Math.max(30000, sp)));
  setText('quick-spending-val', `$${Math.round(sp / 1000)}k`);

  const md = planData.settings.rrspMeltdown;
  setVal('quick-meltdown', md?.enabled ? (md.mode || 'custom') : 'off');

  const cppAge = planData.person1.cppStartAge ?? 65;
  setVal('quick-cpp-age', cppAge);
  setText('quick-cpp-age-val', `${cppAge}`);
}

function updatePersonTabLabels() {
  setText('tab-p1-name', planData.person1.name ? `(${planData.person1.name})` : '');
  setText('tab-p2-name', planData.person2.name ? `(${planData.person2.name})` : '');
}

function updateAgeBadge() {
  const p = getActivePersonObj();
  if (!p.dateOfBirth) { setText('active-age-badge', ''); return; }
  const yr = Math.max(TAX_YEAR, new Date().getFullYear());
  const age = yr - new Date(p.dateOfBirth + 'T00:00:00').getFullYear();
  setText('active-age-badge', isNaN(age) ? '' : `Age ${age}`);
}

function updateSpendingMonthlyHint() {
  const annual = planData.settings.targetRetirementSpending || 0;
  setText('spending-monthly-hint', `${formatCurrency(Math.round(annual / 12))}/mo`);
}

function updateACBWarning() {
  const p = getActivePersonObj();
  const show = (p.nonRegBalance || 0) > 0 && Number(p.nonRegACB) === 0;
  document.getElementById('acb-zero-warning')?.classList.toggle('hidden', !show);
}

function updateAssetSummary() {
  const p1 = planData.person1;
  const p2 = planData.settings.hasSpouse ? planData.person2 : { rrspBalance: 0, spousalRRSPBalance: 0, tfsaBalance: 0, nonRegBalance: 0 };
  const total = (p1.rrspBalance || 0) + (p1.spousalRRSPBalance || 0) + (p1.tfsaBalance || 0) + (p1.nonRegBalance || 0)
    + (p2.rrspBalance || 0) + (p2.spousalRRSPBalance || 0) + (p2.tfsaBalance || 0) + (p2.nonRegBalance || 0);
  setText('sidebar-summary-assets', `Total Inv: ${formatCompact(total)}`);
}

function updateMeltdownHint() {
  const mode = planData.settings.rrspMeltdown?.enabled ? (planData.settings.rrspMeltdown.mode || 'custom') : 'off';
  const customWrap = document.getElementById('custom-meltdown-wrap');
  customWrap?.classList.toggle('hidden', mode !== 'custom');

  const prov = planData.settings.province || 'ON';
  const presets = getMeltdownPresets(prov);
  const provName = PROVINCIAL_BRACKETS[prov]?.name || prov;
  const hints = {
    off: 'No extra RRSP drawdown before OAS.',
    lowest_bracket: `Auto-fills up to ${formatCurrency(presets.lowestBracket)}/person (${provName} + Federal lowest bracket cap, indexed to inflation).`,
    oas_threshold: `Auto-fills up to ${formatCurrency(presets.oasThreshold)}/person (2026 OAS clawback threshold, indexed to inflation).`,
    tfsa_only: 'Withdraws just enough extra RRSP each gap year so after-tax proceeds fill available TFSA room.',
    custom: 'Custom gross taxable income cap per person in 2026 dollars (auto-indexed to inflation).',
  };
  setText('meltdown-mode-hint', hints[mode] || '');
}

function updateBenefitPreviews() {
  const p = getActivePersonObj();
  const cppStart = p.cppStartAge ?? 65;
  const cppPct = (p.cppPercentOfMax ?? 60) / 100;
  const cppAnnual = calculateCPPAnnual(cppStart, cppPct);
  const cppAdj = cppStart < 65 ? -((65 - cppStart) * 7.2) : (cppStart - 65) * 8.4;
  const breakeven = calculateCPPBreakeven(cppStart, cppPct);

  const cppEl = document.getElementById('cpp-live-preview');
  if (cppEl) {
    cppEl.innerHTML = `
      <div>
        <strong>${formatCurrency(Math.round(cppAnnual / 12))}/mo</strong>
        <div class="meta">${formatCurrency(Math.round(cppAnnual))}/yr in 2026 $</div>
      </div>
      <div style="text-align:right;">
        <span class="pill ${cppAdj >= 0 ? 'pill-good' : 'pill-warn'}">${cppAdj >= 0 ? '+' : ''}${cppAdj.toFixed(1)}% vs 65</span>
        <div class="meta">${breakeven ? `Breakeven: Age ${breakeven}` : 'Standard age 65'}</div>
      </div>
    `;
  }

  const oasStart = p.oasStartAge ?? 65;
  const oasYrs = p.oasYearsInCanada ?? 40;
  const oasAnnual = calculateOASAnnual(oasStart, oasYrs, 65);
  const oas75 = calculateOASAnnual(oasStart, oasYrs, 75);
  const oasEl = document.getElementById('oas-live-preview');
  if (oasEl) {
    oasEl.innerHTML = `
      <div>
        <strong>${formatCurrency(Math.round(oasAnnual / 12))}/mo</strong>
        <div class="meta">${formatCurrency(Math.round(oasAnnual))}/yr (${Math.min(40, oasYrs)}/40 yrs)</div>
      </div>
      <div style="text-align:right;">
        <span class="pill pill-info">Age 75+: ${formatCurrency(Math.round(oas75 / 12))}/mo</span>
        <div class="meta">${oasYrs < 10 ? 'Min 10 yrs required' : '+10% boost at 75'}</div>
      </div>
    `;
  }
}

// ─── Dynamic Cards: Other Income & Rental Properties ──────────────────────────
function renderOtherIncomeCards() {
  const container = document.getElementById('other-income-container');
  if (!container) return;
  container.innerHTML = '';

  planData.otherIncome.forEach((item, idx) => {
    const div = document.createElement('div');
    div.className = 'mini-card';
    div.innerHTML = `
      <div class="mini-card-head">
        <span>Income #${idx + 1}</span>
        <button type="button" class="btn btn-ghost btn-sm btn-del-other" data-idx="${idx}">Remove</button>
      </div>
      <div class="field">
        <label>Label</label>
        <input type="text" class="oi-field" data-idx="${idx}" data-key="name" value="${escapeAttr(item.name || '')}" />
      </div>
      <div class="field-row">
        <div class="field">
          <label>Annual (2026 $)</label>
          <input type="number" class="oi-field" data-idx="${idx}" data-key="annualAmount" value="${item.annualAmount || 0}" step="1000" />
        </div>
        <div class="field">
          <label>Owner</label>
          <select class="oi-field" data-idx="${idx}" data-key="person">
            <option value="person1" ${item.person === 'person1' ? 'selected' : ''}>Person 1</option>
            <option value="person2" ${item.person === 'person2' ? 'selected' : ''}>Person 2</option>
            <option value="shared" ${!item.person || item.person === 'shared' ? 'selected' : ''}>Shared (50/50)</option>
          </select>
        </div>
      </div>
      <div class="field-row">
        <div class="field">
          <label>Start Year</label>
          <input type="number" class="oi-field" data-idx="${idx}" data-key="startYear" value="${item.startYear || TAX_YEAR}" />
        </div>
        <div class="field">
          <label>End Year</label>
          <input type="number" class="oi-field" data-idx="${idx}" data-key="endYear" value="${item.endYear || TAX_YEAR + 20}" />
        </div>
      </div>
      <label class="check-row" style="margin-bottom:0;">
        <input type="checkbox" class="oi-check" data-idx="${idx}" ${item.isEligiblePension ? 'checked' : ''} />
        <span>Eligible DB Pension (Pension Credit &amp; Splitting)</span>
      </label>
    `;
    container.appendChild(div);
  });

  container.querySelectorAll('.btn-del-other').forEach(btn => {
    btn.addEventListener('click', () => {
      planData.otherIncome.splice(Number(btn.dataset.idx), 1);
      renderOtherIncomeCards();
      scheduleRecompute();
    });
  });
  container.querySelectorAll('.oi-field').forEach(el => {
    el.addEventListener('change', () => {
      const idx = Number(el.dataset.idx);
      const key = el.dataset.key;
      planData.otherIncome[idx][key] = (key === 'name' || key === 'person') ? el.value : (Number(el.value) || 0);
      scheduleRecompute();
    });
  });
  container.querySelectorAll('.oi-check').forEach(el => {
    el.addEventListener('change', () => {
      planData.otherIncome[Number(el.dataset.idx)].isEligiblePension = el.checked;
      scheduleRecompute();
    });
  });
}

function renderRentalCards() {
  const container = document.getElementById('rental-properties-container');
  const ratesWrap = document.getElementById('rental-rates-wrap');
  if (!container) return;
  container.innerHTML = '';
  ratesWrap?.classList.toggle('hidden', planData.rentalProperties.length === 0);

  planData.rentalProperties.forEach((prop, idx) => {
    const exp = prop.expenses || {};
    const div = document.createElement('div');
    div.className = 'mini-card';
    div.innerHTML = `
      <div class="mini-card-head">
        <span>${escapeHtml(prop.name || `Property #${idx + 1}`)}</span>
        <button type="button" class="btn btn-ghost btn-sm btn-del-rental" data-idx="${idx}">Remove</button>
      </div>
      <div class="field-row">
        <div class="field">
          <label>Annual Gross Rent ($)</label>
          <input type="number" class="rt-field" data-idx="${idx}" data-key="grossAnnualRent" value="${prop.grossAnnualRent || 0}" step="1000" />
        </div>
        <div class="field">
          <label>Property Value ($)</label>
          <input type="number" class="rt-field" data-idx="${idx}" data-key="propertyValue" value="${prop.propertyValue || 0}" step="10000" />
        </div>
      </div>
      <div class="field-row">
        <div class="field">
          <label>Mortgage Balance ($)</label>
          <input type="number" class="rt-field" data-idx="${idx}" data-key="mortgageBalance" value="${prop.mortgageBalance || 0}" step="5000" />
        </div>
        <div class="field">
          <label>Mortgage Interest/yr ($)</label>
          <input type="number" class="rt-exp" data-idx="${idx}" data-exp="mortgageInterest" value="${exp.mortgageInterest || 0}" step="500" />
        </div>
      </div>
      <div class="field-row">
        <div class="field">
          <label>Annual Mortgage Pmt ($)</label>
          <input type="number" class="rt-field" data-idx="${idx}" data-key="mortgagePaymentAnnual" value="${prop.mortgagePaymentAnnual || 0}" step="1000" />
        </div>
        <div class="field">
          <label>Other Operating Exp ($)</label>
          <input type="number" class="rt-exp" data-idx="${idx}" data-exp="propertyTax" value="${(exp.propertyTax || 0) + (exp.insurance || 0) + (exp.repairs || 0) + (exp.management || 0) + (exp.utilities || 0) + (exp.other || 0)}" step="500" />
        </div>
      </div>
    `;
    container.appendChild(div);
  });

  container.querySelectorAll('.btn-del-rental').forEach(btn => {
    btn.addEventListener('click', () => {
      planData.rentalProperties.splice(Number(btn.dataset.idx), 1);
      renderRentalCards();
      scheduleRecompute();
    });
  });
  container.querySelectorAll('.rt-field').forEach(el => {
    el.addEventListener('change', () => {
      planData.rentalProperties[Number(el.dataset.idx)][el.dataset.key] = Number(el.value) || 0;
      scheduleRecompute();
    });
  });
  container.querySelectorAll('.rt-exp').forEach(el => {
    el.addEventListener('change', () => {
      const prop = planData.rentalProperties[Number(el.dataset.idx)];
      if (!prop.expenses) prop.expenses = {};
      if (el.dataset.exp === 'propertyTax') {
        prop.expenses.propertyTax = Number(el.value) || 0;
        prop.expenses.insurance = 0; prop.expenses.repairs = 0; prop.expenses.management = 0; prop.expenses.utilities = 0; prop.expenses.other = 0;
      } else {
        prop.expenses[el.dataset.exp] = Number(el.value) || 0;
      }
      scheduleRecompute();
    });
  });
}

// ─── Reactive Recomputation Pipeline ──────────────────────────────────────────
function scheduleRecompute() {
  clearTimeout(renderTimer);
  renderTimer = setTimeout(() => recomputeAndRender(), 40);
}

function recomputeAndRender() {
  saveDraftToLocalStorage(planData);
  const errors = validatePlanData(planData);
  if (errors.length > 0) return;

  try {
    projectionResults = runProjection(planData);
    renderAllViews();
  } catch (err) {
    console.error('Projection error:', err);
    showToast(`Calculation error: ${err.message}`, 'error');
  }
}

function renderAllViews() {
  if (!projectionResults) return;
  renderKPIs();
  renderInsights();
  renderCharts();
  renderTable();
  if (uiState.stageTab === 'methodology') renderMethodology();
  if (uiState.selectedYear !== null) openAuditDrawer(uiState.selectedYear);
}

// ─── Render KPI Hero Cards ────────────────────────────────────────────────────
function renderKPIs() {
  const s = projectionResults.summary;
  const b = pinnedBaseline?.summary || null;
  const real = uiState.useReal;

  setText('kpi-dollar-tag', real ? `${s.baseYear} $` : 'Future $');
  setText('kpi-estate-age-pill', `Age ${s.projectionEndAge}`);

  // 1. Sustainability
  const lastsEl = document.getElementById('kpi-lasts');
  const healthPill = document.getElementById('kpi-health-pill');
  if (s.isDepleted) {
    setText('kpi-lasts', `Depletes at ${s.moneyLastsUntilAge}`);
    if (lastsEl) lastsEl.className = 'kpi-value bad';
    if (healthPill) { healthPill.textContent = 'At Risk'; healthPill.className = 'pill pill-bad'; }
  } else {
    setText('kpi-lasts', `Age ${s.projectionEndAge}+`);
    if (lastsEl) lastsEl.className = 'kpi-value good';
    if (healthPill) { healthPill.textContent = 'On Track'; healthPill.className = 'pill pill-good'; }
  }
  const peakNW = real ? s.peakNetWorthReal : s.peakNetWorth;
  setText('kpi-peak-sub', `Peak NW: ${formatCompact(peakNW)} · Ret: ${formatCompact(real ? s.netWorthAtRetirementReal : s.netWorthAtRetirement)}`);

  // 2. Retirement Cash Flow
  const avgSpend = real ? s.averageAfterTaxInRetirementReal : s.averageAfterTaxInRetirement;
  setText('kpi-monthly-spend', `${formatCurrency(Math.round(avgSpend / 12))}/mo`);
  setText('kpi-annual-spend-sub', `${formatCurrency(avgSpend)}/yr avg spendable`);

  // 3. Lifetime Taxes
  const totalTax = real ? s.totalLifetimeTaxReal : s.totalLifetimeTax;
  const totalClawback = real ? s.totalOASClawbackReal : s.totalOASClawback;
  setText('kpi-total-tax', formatCompact(totalTax));
  setText('kpi-avg-rate-pill', `${(s.averageTaxRateInRetirement * 100).toFixed(1)}% ret. avg`);
  setText('kpi-oas-clawback-sub', totalClawback > 0
    ? `⚠️ OAS Clawback: ${formatCurrency(totalClawback)}`
    : '✅ $0 OAS Clawback triggered');

  // 4. After-Tax Estate
  const afterTaxEstate = real ? s.finalAfterTaxEstateReal : s.finalAfterTaxEstate;
  const grossEstate = real ? s.finalGrossNetWorthReal : s.finalGrossNetWorth;
  const estateTax = real ? s.estimatedEstateTaxReal : s.estimatedEstateTax;
  setText('kpi-aftertax-estate', formatCompact(afterTaxEstate));
  setText('kpi-estate-tax-sub', `Gross ${formatCompact(grossEstate)} − ${formatCompact(estateTax)} terminal tax`);

  // A/B Baseline Deltas
  renderDelta('kpi-delta-tax', b ? totalTax - (real ? b.totalLifetimeTaxReal : b.totalLifetimeTax) : null, true);
  renderDelta('kpi-delta-estate', b ? afterTaxEstate - (real ? b.finalAfterTaxEstateReal : b.finalAfterTaxEstate) : null, false);
  renderDelta('kpi-delta-spend', b ? avgSpend - (real ? b.averageAfterTaxInRetirementReal : b.averageAfterTaxInRetirement) : null, false);
  if (b) {
    const yrsDiff = s.moneyLastsUntilAge - b.moneyLastsUntilAge;
    const el = document.getElementById('kpi-delta-lasts');
    if (el) {
      el.classList.remove('hidden');
      if (yrsDiff === 0) { el.className = 'kpi-delta neutral'; el.textContent = 'Same horizon vs baseline'; }
      else {
        el.className = `kpi-delta ${yrsDiff > 0 ? 'pos' : 'neg'}`;
        el.textContent = `${yrsDiff > 0 ? '+' : ''}${yrsDiff} yrs vs baseline`;
      }
    }
  } else {
    document.getElementById('kpi-delta-lasts')?.classList.add('hidden');
  }
}

function renderDelta(id, diff, lowerIsBetter) {
  const el = document.getElementById(id);
  if (!el) return;
  if (diff === null || diff === undefined) { el.classList.add('hidden'); return; }
  el.classList.remove('hidden');
  if (Math.abs(diff) < 50) {
    el.className = 'kpi-delta neutral';
    el.textContent = 'No change vs baseline';
    return;
  }
  const good = lowerIsBetter ? diff < 0 : diff > 0;
  el.className = `kpi-delta ${good ? 'pos' : 'neg'}`;
  el.textContent = `${diff > 0 ? '+' : ''}${formatCompact(diff)} vs baseline`;
}

// ─── Render Charts ────────────────────────────────────────────────────────────
function updatePrimaryChartHeader() {
  const titles = {
    networth: ['Net Worth by Account Type', 'Stacked balances across RRSP/RRIF, TFSA, Non-Reg, and Property Equity'],
    income: ['Annual Cash Flow Sources', 'Stacked pre-tax inflows & withdrawals overlaid with after-tax spending target'],
    taxes: ['Annual Taxes & Effective Tax Rate', 'Income/payroll tax, OAS clawback (15%), and household effective tax rate %'],
  };
  const [t, sub] = titles[uiState.chartMode] || titles.networth;
  setText('primary-chart-title', t);
  setText('primary-chart-subtitle', sub);
}

function renderCharts() {
  if (!projectionResults) return;
  updatePrimaryChartHeader();
  renderPrimaryChart(projectionResults.yearByYear, {
    mode: uiState.chartMode,
    useReal: uiState.useReal,
    baseline: pinnedBaseline,
    planData,
    onSelectYear: (yr) => openAuditDrawer(yr),
  });
  renderCashFlowChart(projectionResults.yearByYear, {
    useReal: uiState.useReal,
    onSelectYear: (yr) => openAuditDrawer(yr),
  });
}

// ─── Render Evidence-Based Strategy Insights ──────────────────────────────────
function renderInsights() {
  const list = document.getElementById('insights-list');
  if (!list || !projectionResults) return;
  const { yearByYear, summary } = projectionResults;
  const real = uiState.useReal;
  const items = [];

  // 1. Depletion or Longevity margin
  if (summary.isDepleted) {
    items.push({
      tone: 'bad',
      html: `<strong>Shortfall Alert:</strong> Investments run out at age <strong>${summary.moneyLastsUntilAge}</strong>. Try lowering annual spending, delaying retirement by 1–2 years, or deferring CPP/OAS.`,
    });
  } else {
    const estateVal = real ? summary.finalAfterTaxEstateReal : summary.finalAfterTaxEstate;
    items.push({
      tone: 'good',
      html: `<strong>Fully Funded to Age ${summary.projectionEndAge}:</strong> Projected after-tax estate of <strong>${formatCurrency(estateVal)}</strong> (${real ? summary.baseYear + ' $' : 'future $'}).`,
    });
  }

  // 2. Terminal Estate Tax Exposure
  const estTax = real ? summary.estimatedEstateTaxReal : summary.estimatedEstateTax;
  if (estTax > 50000) {
    items.push({
      tone: 'warn',
      html: `<strong>Terminal Estate Tax Exposure (${formatCompact(estTax)}):</strong> Large remaining RRSP/RRIF or unrealized Non-Reg gains trigger deemed disposition tax at age ${summary.projectionEndAge}. Consider enabling/raising RRSP Meltdown.`,
    });
  } else {
    items.push({
      tone: 'good',
      html: `<strong>Low Terminal Estate Tax (${formatCurrency(estTax)}):</strong> Drawing RRSP/Non-Reg ahead of TFSA leaves most remaining wealth inside tax-free TFSA accounts.`,
    });
  }

  // 3. OAS Clawback
  const claw = real ? summary.totalOASClawbackReal : summary.totalOASClawback;
  const clawYears = yearByYear.filter(y => y.person1OASClawback + y.person2OASClawback > 0).length;
  if (claw > 0) {
    items.push({
      tone: 'warn',
      html: `<strong>OAS Recovery Tax (${formatCurrency(claw)} across ${clawYears} yr${clawYears > 1 ? 's' : ''}):</strong> Net income exceeded the inflation-indexed $95,323 threshold. Click red rows in the schedule to inspect.`,
    });
  } else if (yearByYear.some(y => y.person1OAS + y.person2OAS > 0)) {
    items.push({
      tone: 'good',
      html: `<strong>Zero OAS Clawback:</strong> Income stayed safely under the $95,323 (2026-indexed) threshold throughout retirement.`,
    });
  }

  // 4. RRSP Meltdown & Pension Splitting Savings
  const totalMeltGross = yearByYear.reduce((s, y) => s + (real ? y.meltdownGross / y.inflationFactor : y.meltdownGross), 0);
  const totalMeltTFSA = yearByYear.reduce((s, y) => s + (real ? y.meltdownToTFSA / y.inflationFactor : y.meltdownToTFSA), 0);
  if (totalMeltGross > 0) {
    items.push({
      tone: 'info',
      html: `<strong>RRSP Meltdown Active:</strong> Proactively shifted <strong>${formatCompact(totalMeltGross)}</strong> out of RRSP during pre-OAS gap years, filling <strong>${formatCompact(totalMeltTFSA)}</strong> of tax-free TFSA room.`,
    });
  }

  const totalSplitSaved = yearByYear.reduce((s, y) => s + ((y.audit?.pensionSplit?.taxSaved || 0) / (real ? y.inflationFactor : 1)), 0);
  if (totalSplitSaved > 100) {
    items.push({
      tone: 'info',
      html: `<strong>Form T1032 Pension Splitting:</strong> Auto-optimized eligible RRIF/pension splits saved <strong>${formatCurrency(Math.round(totalSplitSaved))}</strong> in lifetime taxes.`,
    });
  }

  list.innerHTML = items.map(it => `
    <li class="insight-item">
      <span class="insight-dot ${it.tone}"></span>
      <div>${it.html}</div>
    </li>
  `).join('');
}

// ─── Render Year-by-Year Schedule Table ───────────────────────────────────────
function renderTable() {
  const thead = document.getElementById('proj-table-head');
  const tbody = document.getElementById('proj-table-body');
  if (!thead || !tbody || !projectionResults) return;

  const view = uiState.tableView;
  const real = uiState.useReal;
  const rows = projectionResults.yearByYear;
  const sc = (val, row) => real ? Math.round((val || 0) / (row.inflationFactor || 1)) : Math.round(val || 0);

  if (view === 'overall') {
    thead.innerHTML = `<tr>
      <th>Year</th><th>Age</th><th>Salary</th><th>CPP + OAS</th><th>Other/Rent</th>
      <th>RRSP/RRIF</th><th>TFSA / Non-Reg</th><th>Meltdown Net</th>
      <th>Total Tax</th><th>OAS Clawback</th><th>Spendable</th><th>Target</th><th>End Net Worth</th>
    </tr>`;

    tbody.innerHTML = rows.map(r => {
      const emp = sc(r.person1Employment + r.person2Employment, r);
      const gov = sc(r.person1CPP + r.person2CPP + r.person1OAS + r.person2OAS, r);
      const oth = sc(r.rentalNetIncome + r.otherIncome, r);
      const rrsp = sc(r.person1RRSPWithdrawal + r.person1RRIFWithdrawal + r.person2RRSPWithdrawal + r.person2RRIFWithdrawal, r);
      const taxFreeNonReg = sc(r.person1TFSAWithdrawal + r.person2TFSAWithdrawal + r.person1NonRegWithdrawal + r.person2NonRegWithdrawal, r);
      const meltNet = sc(r.meltdownToTFSA + r.meltdownToNonReg, r);
      const claw = sc(r.person1OASClawback + r.person2OASClawback, r);
      const tax = sc(r.householdTax - (r.person1OASClawback + r.person2OASClawback), r);
      const spend = sc(r.netSpendable, r);
      const targ = sc(r.targetSpending, r);
      const nw = sc(r.totalNetWorth, r);
      const isShort = r.anyRetired && r.surplus < -50;
      const sel = uiState.selectedYear === r.year ? 'is-selected' : '';
      const retCls = r.anyRetired ? 'is-retired' : '';

      return `<tr class="${retCls} ${sel}" data-year="${r.year}">
        <td class="mono">${r.year}</td>
        <td class="mono">${r.person1Age}${r.person2Age ? ' / ' + r.person2Age : ''}</td>
        <td class="num">${emp ? formatCurrency(emp) : '–'}</td>
        <td class="num">${gov ? formatCurrency(gov) : '–'}</td>
        <td class="num">${oth ? formatCurrency(oth) : '–'}</td>
        <td class="num">${rrsp ? formatCurrency(rrsp) : '–'}</td>
        <td class="num">${taxFreeNonReg ? formatCurrency(taxFreeNonReg) : '–'}</td>
        <td class="num" style="${meltNet ? 'color:var(--success);font-weight:600;' : ''}">${meltNet ? formatCurrency(meltNet) : '–'}</td>
        <td class="num" style="color:var(--danger);">${formatCurrency(tax)}</td>
        <td class="num">${claw > 0 ? `<span class="pill pill-bad">${formatCurrency(claw)}</span>` : '–'}</td>
        <td class="num" style="font-weight:600; ${isShort ? 'color:var(--danger);' : 'color:var(--text-primary);'}">${formatCurrency(spend)}</td>
        <td class="num">${r.anyRetired ? formatCurrency(targ) : '–'}</td>
        <td class="num" style="font-weight:700; color:var(--text-primary);">${formatCurrency(nw)}</td>
      </tr>`;
    }).join('');
  } else {
    const isP1 = view === 'p1';
    thead.innerHTML = `<tr>
      <th>Year</th><th>Age</th><th>Salary</th><th>CPP</th><th>OAS</th>
      <th>RRSP/RRIF W/D</th><th>TFSA W/D</th><th>Non-Reg W/D</th>
      <th>Tax</th><th>OAS Clawback</th><th>Marg. Rate</th><th>End RRSP/RRIF</th><th>End TFSA</th>
    </tr>`;

    tbody.innerHTML = rows.map(r => {
      const age = isP1 ? r.person1Age : r.person2Age;
      const emp = sc(isP1 ? r.person1Employment : r.person2Employment, r);
      const cpp = sc(isP1 ? r.person1CPP : r.person2CPP, r);
      const oas = sc(isP1 ? r.person1OAS : r.person2OAS, r);
      const rrspW = sc(isP1 ? (r.person1RRSPWithdrawal + r.person1RRIFWithdrawal) : (r.person2RRSPWithdrawal + r.person2RRIFWithdrawal), r);
      const tfsaW = sc(isP1 ? r.person1TFSAWithdrawal : r.person2TFSAWithdrawal, r);
      const nrW = sc(isP1 ? r.person1NonRegWithdrawal : r.person2NonRegWithdrawal, r);
      const claw = sc(isP1 ? r.person1OASClawback : r.person2OASClawback, r);
      const tax = sc((isP1 ? r.person1Tax : r.person2Tax) - (isP1 ? r.person1OASClawback : r.person2OASClawback), r);
      const mRate = isP1 ? r.person1MarginalRate : r.person2MarginalRate;
      const endReg = sc(isP1 ? (r.person1RRSP + r.person1RRIF) : (r.person2RRSP + r.person2RRIF), r);
      const endTFSA = sc(isP1 ? r.person1TFSA : r.person2TFSA, r);
      const sel = uiState.selectedYear === r.year ? 'is-selected' : '';

      return `<tr class="${r.anyRetired ? 'is-retired' : ''} ${sel}" data-year="${r.year}">
        <td class="mono">${r.year}</td>
        <td class="mono">${age ?? '–'}</td>
        <td class="num">${emp ? formatCurrency(emp) : '–'}</td>
        <td class="num">${cpp ? formatCurrency(cpp) : '–'}</td>
        <td class="num">${oas ? formatCurrency(oas) : '–'}</td>
        <td class="num">${rrspW ? formatCurrency(rrspW) : '–'}</td>
        <td class="num">${tfsaW ? formatCurrency(tfsaW) : '–'}</td>
        <td class="num">${nrW ? formatCurrency(nrW) : '–'}</td>
        <td class="num" style="color:var(--danger);">${formatCurrency(tax)}</td>
        <td class="num">${claw > 0 ? `<span class="pill pill-bad">${formatCurrency(claw)}</span>` : '–'}</td>
        <td class="num mono">${(mRate * 100).toFixed(1)}%</td>
        <td class="num">${formatCurrency(endReg)}</td>
        <td class="num" style="color:var(--success);">${formatCurrency(endTFSA)}</td>
      </tr>`;
    }).join('');
  }

  tbody.querySelectorAll('tr[data-year]').forEach(tr => {
    tr.addEventListener('click', () => openAuditDrawer(Number(tr.dataset.year)));
  });
}

// ─── Interactive Year Audit Drawer (Replaces Raw Text Log Wall!) ──────────────
function openAuditDrawer(year) {
  if (!projectionResults) return;
  const row = projectionResults.yearByYear.find(r => r.year === year);
  if (!row) return;

  uiState.selectedYear = year;
  const real = uiState.useReal;
  const sc = (val) => real ? Math.round((val || 0) / (row.inflationFactor || 1)) : Math.round(val || 0);
  const dollarLabel = real ? `${projectionResults.summary.baseYear} Today's $` : `${year} Nominal $`;

  setText('drawer-title', `Year ${row.year} Audit — Age ${row.person1Age}${row.person2Age ? ' / ' + row.person2Age : ''}`);
  setText('drawer-subtitle', `${row.anyRetired ? 'Retirement Phase' : 'Accumulation Phase'} · Displayed in ${dollarLabel} (CPI ×${row.inflationFactor.toFixed(2)})`);

  const fixedIn = row.person1Employment + row.person2Employment + row.person1CPP + row.person2CPP + row.person1OAS + row.person2OAS + row.rentalNetIncome + row.otherIncome;
  const totalWithdrawals = row.person1RRSPWithdrawal + row.person1RRIFWithdrawal + row.person1TFSAWithdrawal + row.person1NonRegWithdrawal
    + row.person2RRSPWithdrawal + row.person2RRIFWithdrawal + row.person2TFSAWithdrawal + row.person2NonRegWithdrawal;
  const totalMeltReinv = row.meltdownToTFSA + row.meltdownToNonReg;

  const body = document.getElementById('drawer-body');
  if (!body) return;

  const p1BracketHtml = renderPersonTaxAudit(planData.person1.name || 'Person 1', row.audit.p1TaxDetail, row, real);
  const p2BracketHtml = row.audit.p2TaxDetail
    ? renderPersonTaxAudit(planData.person2.name || 'Person 2', row.audit.p2TaxDetail, row, real)
    : '';

  const melt = row.audit.meltdown;
  const tfsa = row.audit.tfsa;
  const hasMelt = (melt.p1Gross + melt.p2Gross) > 0;

  body.innerHTML = `
    <!-- 1. Cash Flow Waterfall -->
    <div class="audit-section">
      <h4>1. Household Cash-Flow Waterfall (${dollarLabel})</h4>
      <div class="waterfall-row"><span>Fixed Inflows (Salary + CPP + OAS + Rent/Other)</span><span class="mono">${formatCurrency(sc(fixedIn))}</span></div>
      <div class="waterfall-row"><span>+ Portfolio Withdrawals (RRSP/RRIF/TFSA/Non-Reg)</span><span class="mono">${formatCurrency(sc(totalWithdrawals))}</span></div>
      <div class="waterfall-row" style="color:var(--danger);"><span>− Total Taxes, Payroll &amp; OAS Clawback</span><span class="mono">−${formatCurrency(sc(row.householdTax))}</span></div>
      ${totalMeltReinv > 0 ? `<div class="waterfall-row" style="color:var(--success);"><span>− Meltdown Proceeds Reinvested (TFSA + Non-Reg)</span><span class="mono">−${formatCurrency(sc(totalMeltReinv))}</span></div>` : ''}
      <div class="waterfall-row total"><span>= Net Spendable Cash</span><span class="mono">${formatCurrency(sc(row.netSpendable))}</span></div>
      ${row.anyRetired ? `
        <div class="waterfall-row sub">
          <span>Target Spending (${formatCurrency(sc(row.targetSpending))}) · Variance</span>
          <span class="mono" style="font-weight:600; color:${row.surplus < -50 ? 'var(--danger)' : 'var(--success)'};">
            ${row.surplus >= 0 ? '+' : ''}${formatCurrency(sc(row.surplus))}
          </span>
        </div>` : ''}
    </div>

    <!-- 2. Per-Person Tax Bracket & CRA T1 Breakdown -->
    <div class="audit-section">
      <h4>2. CRA T1 Tax &amp; Bracket Position (${PROVINCIAL_BRACKETS[row.audit.province]?.name || row.audit.province})</h4>
      ${row.audit.pensionSplit?.taxSaved > 0 ? `
        <div class="pill pill-good" style="margin-bottom:10px;">
          Form T1032 Split: ${formatCurrency(sc(row.audit.pensionSplit.splitAmount))} (${row.audit.pensionSplit.direction === 'p1ToP2' ? 'P1 → P2' : 'P2 → P1'}) saved ${formatCurrency(sc(row.audit.pensionSplit.taxSaved))}
        </div>` : ''}
      ${p1BracketHtml}
      ${p2BracketHtml}
    </div>

    <!-- 3. Meltdown & TFSA Room Conservation -->
    <div class="audit-section">
      <h4>3. TFSA Room &amp; RRSP Meltdown Audit</h4>
      ${hasMelt ? `
        <div class="waterfall-row"><span>Extra Gross RRSP Meltdown</span><span class="mono">${formatCurrency(sc(melt.p1Gross + melt.p2Gross))}</span></div>
        <div class="waterfall-row" style="color:var(--danger);"><span>− Exact Marginal Tax on Meltdown</span><span class="mono">−${formatCurrency(sc(melt.p1Tax + melt.p2Tax))} (${(((melt.p1Tax + melt.p2Tax) / (melt.p1Gross + melt.p2Gross)) * 100).toFixed(1)}%)</span></div>
        <div class="waterfall-row" style="color:var(--success);"><span>→ Reinvested into TFSA</span><span class="mono">${formatCurrency(sc(melt.p1ToTFSA + melt.p2ToTFSA))}</span></div>
        <div class="waterfall-row"><span>→ Spillover into Non-Registered</span><span class="mono">${formatCurrency(sc(melt.p1ToNonReg + melt.p2ToNonReg))}</span></div>
      ` : `<div class="field-help" style="margin-bottom:8px;">No RRSP meltdown triggered in ${row.year}.</div>`}
      <div class="waterfall-row sub" style="margin-top:6px;">
        <span>P1 TFSA Room: Avail ${formatCurrency(sc(tfsa.p1Available))} − Used ${formatCurrency(sc(tfsa.p1Used))}</span>
        <span class="mono">Left: ${formatCurrency(sc(tfsa.p1Remaining))}</span>
      </div>
      ${row.person2Age ? `
        <div class="waterfall-row sub">
          <span>P2 TFSA Room: Avail ${formatCurrency(sc(tfsa.p2Available))} − Used ${formatCurrency(sc(tfsa.p2Used))}</span>
          <span class="mono">Left: ${formatCurrency(sc(tfsa.p2Remaining))}</span>
        </div>` : ''}
    </div>

    <!-- 4. Engine Decision Trail -->
    <div class="audit-section">
      <h4>4. Engine Calculation Notes (${row.audit.iterations} solver pass${row.audit.iterations > 1 ? 'es' : ''})</h4>
      <ul style="padding-left:16px; color:var(--text-secondary); font-size:0.8rem; line-height:1.6;">
        ${(row.logs || []).map(l => `<li style="margin-bottom:4px;">${escapeHtml(l)}</li>`).join('')}
      </ul>
    </div>
  `;

  document.getElementById('audit-drawer')?.classList.add('open');
  document.getElementById('drawer-backdrop')?.classList.add('open');
  // Highlight selected row in table
  document.querySelectorAll('#proj-table-body tr').forEach(tr => {
    tr.classList.toggle('is-selected', Number(tr.dataset.year) === year);
  });
}

function renderPersonTaxAudit(name, taxDetail, row, real) {
  if (!taxDetail) return '';
  const sc = (v) => real ? Math.round((v || 0) / (row.inflationFactor || 1)) : Math.round(v || 0);
  const brackets = getCombinedTaxBrackets(row.audit.province, real ? 1.0 : row.inflationFactor);
  const taxableShown = sc(taxDetail.taxableIncome);
  const oasLineShown = sc(row.audit.oasThreshold);

  // Build visual bracket segments up to max(taxableShown * 1.15, 160k)
  const palette = ['#10b981', '#3b82f6', '#6366f1', '#f59e0b', '#ef4444', '#be123c', '#881337'];
  const maxDisplay = Math.max(taxableShown * 1.12, brackets[Math.min(3, brackets.length - 1)].max || 150000);
  let activeSeg = brackets[0];
  const segs = brackets.map((b, i) => {
    const start = b.min;
    const end = Math.min(b.max === Infinity ? maxDisplay : b.max, maxDisplay);
    if (start >= maxDisplay) return '';
    if (taxableShown >= b.min) activeSeg = b;
    const filled = Math.max(0, Math.min(taxableShown, end) - start);
    const widthPct = ((end - start) / maxDisplay) * 100;
    const filledPct = (filled / (end - start)) * 100;
    const color = palette[Math.min(i, palette.length - 1)];
    return `<div class="bracket-seg" style="width:${widthPct.toFixed(1)}%; background:${color}22; border-right:1px solid var(--bg-surface); position:relative;" title="${formatCurrency(b.min)}–${b.max === Infinity ? '∞' : formatCurrency(b.max)}: ${(b.combinedRate * 100).toFixed(1)}%">
      <div style="position:absolute; left:0; top:0; bottom:0; width:${filledPct.toFixed(1)}%; background:${color};"></div>
      <span style="position:relative; z-index:1; color:${filledPct > 45 ? '#fff' : 'var(--text-secondary)'};">${widthPct > 11 ? (b.combinedRate * 100).toFixed(0) + '%' : ''}</span>
    </div>`;
  }).join('');

  const roomToNext = activeSeg.max === Infinity ? null : Math.max(0, activeSeg.max - taxableShown);
  const oasCushion = oasLineShown - sc(taxDetail.netIncomeForOAS);

  return `
    <div style="background:var(--bg-subtle); border:1px solid var(--border); border-radius:var(--radius-md); padding:11px 12px; margin-bottom:10px;">
      <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:6px;">
        <strong>${escapeHtml(name)}</strong>
        <span class="mono" style="font-size:0.78rem; color:var(--text-secondary);">
          Taxable: <strong>${formatCurrency(taxableShown)}</strong> · Marginal: <strong>${((taxDetail.marginalRate?.combined || 0) * 100).toFixed(1)}%</strong>
        </span>
      </div>
      <div class="bracket-bar-wrap">
        <div class="bracket-bar">${segs}</div>
        <div class="bracket-meta">
          <span>${roomToNext !== null ? `Room in bracket: <strong>${formatCurrency(roomToNext)}</strong>` : 'Top tax bracket'}</span>
          <span>${oasCushion >= 0 ? `Below OAS line by <strong>${formatCurrency(oasCushion)}</strong>` : `<strong style="color:var(--danger);">Over OAS line by ${formatCurrency(Math.abs(oasCushion))}</strong>`}</span>
        </div>
      </div>
      <div class="waterfall-row sub"><span>Federal Tax (after 14% credits${taxDetail.fedDetail?.abatement ? ' & QC abatement' : ''})</span><span class="mono">${formatCurrency(sc(taxDetail.federalTax))}</span></div>
      <div class="waterfall-row sub"><span>Provincial Tax${taxDetail.ontarioSurtax ? ` (incl. ${formatCurrency(sc(taxDetail.ontarioSurtax))} ON Surtax)` : ''}${taxDetail.ontarioHealthPremium ? ` + ${formatCurrency(sc(taxDetail.ontarioHealthPremium))} OHP` : ''}</span><span class="mono">${formatCurrency(sc(taxDetail.provincialTax))}</span></div>
      ${taxDetail.oasClawback > 0 ? `<div class="waterfall-row sub" style="color:var(--danger);"><span>OAS Recovery Tax (Line 23500 — 15%)</span><span class="mono">${formatCurrency(sc(taxDetail.oasClawback))}</span></div>` : ''}
      ${taxDetail.payrollTaxes > 0 ? `<div class="waterfall-row sub"><span>Payroll Deductions (CPP + CPP2 + EI)</span><span class="mono">${formatCurrency(sc(taxDetail.payrollTaxes))}</span></div>` : ''}
      <div class="waterfall-row" style="font-weight:600; border-top:1px dashed var(--border); margin-top:4px; padding-top:6px;">
        <span>Total Tax (${(taxDetail.effectiveRate * 100).toFixed(1)}% effective)</span>
        <span class="mono" style="color:var(--danger);">${formatCurrency(sc(taxDetail.totalTax))}</span>
      </div>
    </div>
  `;
}

function closeAuditDrawer() {
  uiState.selectedYear = null;
  document.getElementById('audit-drawer')?.classList.remove('open');
  document.getElementById('drawer-backdrop')?.classList.remove('open');
  document.querySelectorAll('#proj-table-body tr.is-selected').forEach(tr => tr.classList.remove('is-selected'));
}

// ─── Render 2026 CRA Rules & Methodology Tab ──────────────────────────────────
function renderMethodology() {
  const container = document.getElementById('methodology-content');
  if (!container) return;

  const provCode = planData.settings.province || 'ON';
  const prov = PROVINCIAL_BRACKETS[provCode] || PROVINCIAL_BRACKETS.ON;

  const fedRows = FEDERAL_BRACKETS.map(b => `
    <tr>
      <td class="mono">${formatCurrency(b.min)} – ${b.max === Infinity ? 'and up' : formatCurrency(b.max)}</td>
      <td class="num mono"><strong>${(b.rate * 100).toFixed(2)}%</strong></td>
    </tr>
  `).join('');

  const provRows = prov.brackets.map(b => `
    <tr>
      <td class="mono">${formatCurrency(b.min)} – ${b.max === Infinity ? 'and up' : formatCurrency(b.max)}</td>
      <td class="num mono"><strong>${(b.rate * 100).toFixed(2)}%</strong></td>
    </tr>
  `).join('');

  const rrifAges = [65, 71, 72, 75, 80, 85, 90, 95];
  const rrifRows = rrifAges.map(age => `
    <tr>
      <td class="mono">Age ${age}</td>
      <td class="num mono">${(RRIF_MIN_WITHDRAWAL[age] * 100).toFixed(2)}%</td>
    </tr>
  `).join('');

  container.innerHTML = `
    <div class="ref-grid">
      <div class="card">
        <div class="card-header">
          <div>
            <div class="card-title">2026 Federal Tax Brackets (Bill C-4)</div>
            <div class="card-subtitle">Non-refundable credit rate: ${(FEDERAL_CREDIT_RATE * 100).toFixed(0)}% · BPA: ${formatCurrency(FEDERAL_BPA_CONFIG.max)} (phases to ${formatCurrency(FEDERAL_BPA_CONFIG.min)})</div>
          </div>
        </div>
        <table class="ref-table">
          <thead><tr><th>Taxable Income (2026 $)</th><th class="num">Federal Rate</th></tr></thead>
          <tbody>${fedRows}</tbody>
        </table>
        <p class="field-help" style="margin-top:10px;">
          • Federal Age Amount (65+): ${formatCurrency(AGE_CREDIT.federalAmount)} (claws back at 15% over ${formatCurrency(AGE_CREDIT.incomeThreshold)}).<br/>
          • Federal Pension Income Credit (Line 31400): ${formatCurrency(PENSION_INCOME_CREDIT_AMOUNT)} × 14% on eligible DB pension &amp; RRIF (65+).
        </p>
      </div>

      <div class="card">
        <div class="card-header">
          <div>
            <div class="card-title">2026 ${escapeHtml(prov.name)} Brackets</div>
            <div class="card-subtitle">Provincial BPA: ${formatCurrency(prov.bpa)}${prov.ageCredit ? ` · Age Amount: ${formatCurrency(prov.ageCredit.amount)}` : ''}</div>
          </div>
        </div>
        <table class="ref-table">
          <thead><tr><th>Taxable Income (2026 $)</th><th class="num">${provCode} Rate</th></tr></thead>
          <tbody>${provRows}</tbody>
        </table>
        <p class="field-help" style="margin-top:10px;">
          ${prov.surtax ? `• <strong>Ontario Surtax:</strong> 20% on basic provincial tax over ${formatCurrency(prov.surtax.threshold1)}, plus 36% over ${formatCurrency(prov.surtax.threshold2)}.<br/>` : ''}
          ${prov.hasHealthPremium ? `• <strong>Ontario Health Premium (ON428):</strong> Fixed nominal tiers from $0 (≤$20k) up to $900 (> $200.6k).<br/>` : ''}
          ${prov.federalAbatement ? `• <strong>Quebec Abatement:</strong> 16.5% reduction on Basic Federal Tax.<br/>` : ''}
          • All brackets and credits auto-index annually by your configured inflation rate (except ON Health Premium, per Ontario law).
        </p>
      </div>

      <div class="card">
        <div class="card-header">
          <div>
            <div class="card-title">2026 CPP, OAS, RRSP &amp; TFSA Parameters</div>
            <div class="card-subtitle">Official Service Canada &amp; CRA 2026 baselines</div>
          </div>
        </div>
        <table class="ref-table">
          <tbody>
            <tr><td>CPP Max Monthly at Age 65</td><td class="num mono"><strong>${formatCurrency(CPP.maxMonthlyAt65_2026)}/mo</strong></td></tr>
            <tr><td>CPP Early / Late Adjustment</td><td class="num mono">−0.6%/mo (60–64) · +0.7%/mo (66–70)</td></tr>
            <tr><td>OAS Max Monthly (65–74 / 75+)</td><td class="num mono"><strong>${formatCurrency(OAS.maxMonthly65to74_2026)}</strong> / <strong>${formatCurrency(OAS.maxMonthly75plus_2026)}</strong></td></tr>
            <tr><td>OAS Clawback Threshold (Line 23500)</td><td class="num mono"><strong>${formatCurrency(OAS.clawbackThreshold)}</strong> (15%, tax-deductible)</td></tr>
            <tr><td>TFSA Annual Limit (Indexed in $500 steps)</td><td class="num mono"><strong>${formatCurrency(TFSA_ANNUAL_LIMIT_2026)}/yr</strong></td></tr>
            <tr><td>RRSP Annual Dollar Limit</td><td class="num mono"><strong>${formatCurrency(RRSP_LIMIT_2026)}</strong> (18% earned income)</td></tr>
          </tbody>
        </table>
      </div>

      <div class="card">
        <div class="card-header">
          <div>
            <div class="card-title">Engine Modeling Rules &amp; RRIF Schedule</div>
            <div class="card-subtitle">How every dollar is conserved and verified</div>
          </div>
        </div>
        <table class="ref-table" style="margin-bottom:10px;">
          <thead><tr><th>RRIF Age (Jan 1)</th><th class="num">CRA Min %</th></tr></thead>
          <tbody>${rrifRows}</tbody>
        </table>
        <p class="field-help">
          • <strong>RRSP → RRIF:</strong> Converts Dec 31 of age 71; first mandatory minimum withdrawal begins at age 72.<br/>
          • <strong>Non-Registered ACB:</strong> Taxed interest/dividends retained in account step up ACB (DRIP); capital gains defer until actual withdrawal (50% inclusion).<br/>
          • <strong>RRSP Meltdown:</strong> Exact marginal tax differential is deducted so 100% of gross meltdown = Tax + TFSA + Non-Reg.<br/>
          • <strong>After-Tax Estate:</strong> Models CRA terminal return deemed disposition on remaining RRSP/RRIF (100% income) &amp; unrealized Non-Reg gains (50% inclusion); TFSA is $0 tax.
        </p>
      </div>
    </div>
  `;
}

// ─── Export CSV ───────────────────────────────────────────────────────────────
function exportProjectionCSV() {
  if (!projectionResults) return;
  const real = uiState.useReal;
  const headers = [
    'Year', 'P1_Age', 'P2_Age', 'Employment', 'CPP_OAS', 'Rental_Other',
    'RRSP_RRIF_WD', 'TFSA_WD', 'NonReg_WD', 'Meltdown_Net',
    'Total_Tax', 'OAS_Clawback', 'Net_Spendable', 'Target_Spending', 'End_Net_Worth',
  ];
  const lines = [headers.join(',')];
  for (const r of projectionResults.yearByYear) {
    const sc = (v) => real ? Math.round((v || 0) / (r.inflationFactor || 1)) : Math.round(v || 0);
    lines.push([
      r.year, r.person1Age, r.person2Age || '',
      sc(r.person1Employment + r.person2Employment),
      sc(r.person1CPP + r.person2CPP + r.person1OAS + r.person2OAS),
      sc(r.rentalNetIncome + r.otherIncome),
      sc(r.person1RRSPWithdrawal + r.person1RRIFWithdrawal + r.person2RRSPWithdrawal + r.person2RRIFWithdrawal),
      sc(r.person1TFSAWithdrawal + r.person2TFSAWithdrawal),
      sc(r.person1NonRegWithdrawal + r.person2NonRegWithdrawal),
      sc(r.meltdownToTFSA + r.meltdownToNonReg),
      sc(r.householdTax),
      sc(r.person1OASClawback + r.person2OASClawback),
      sc(r.netSpendable),
      sc(r.targetSpending),
      sc(r.totalNetWorth),
    ].join(','));
  }
  const blob = new Blob([lines.join('\n')], { type: 'text/csv' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `canadian_retirement_${real ? 'real' : 'nominal'}.csv`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  showToast('Exported schedule as CSV.', 'success');
}

// ─── Utility Helpers ──────────────────────────────────────────────────────────
function setVal(id, val) {
  const el = document.getElementById(id);
  if (el) el.value = val;
}
function setText(id, text) {
  const el = document.getElementById(id);
  if (el) el.textContent = text;
}
function formatCurrency(val) {
  const n = Math.round(Number(val) || 0);
  const sign = n < 0 ? '−' : '';
  return `${sign}$${Math.abs(n).toLocaleString('en-CA')}`;
}
function formatCompact(val) {
  const n = Number(val) || 0;
  const sign = n < 0 ? '−' : '';
  const abs = Math.abs(n);
  if (abs >= 1_000_000) return `${sign}$${(abs / 1_000_000).toFixed(2)}M`;
  if (abs >= 10_000) return `${sign}$${Math.round(abs / 1_000).toLocaleString('en-CA')}k`;
  return `${sign}$${Math.round(abs).toLocaleString('en-CA')}`;
}
function escapeHtml(str) {
  return String(str || '').replace(/[&<>"']/g, s => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[s]));
}
function escapeAttr(str) {
  return escapeHtml(str);
}
function showToast(msg, type = 'info') {
  const container = document.getElementById('toast-container');
  if (!container) return;
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  el.textContent = msg;
  container.appendChild(el);
  setTimeout(() => el.remove(), 3500);
}
