/**
 * Main Application Controller (v2.1 — Bilingual EN/ZH Live Split-View Workbench)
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
} from './dataManager.js?v=2.15';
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
  FP_CANADA_2026,
  nominalToRealPct,
  realToNominalPct,
  TAX_YEAR,
  DEFAULTS,
} from './constants.js?v=2.15';
import { initLanguage, getLang, setLang, t, getProvinceName } from './i18n.js?v=2.15';
import { calculateCPPAnnual, calculateCPPBreakeven, calculateOASAnnual } from './cppOas.js?v=2.15';
import { getCombinedTaxBrackets, getMeltdownPresets } from './taxEngine.js?v=2.15';
import { runProjection } from './retirementEngine.js?v=2.15';
import { renderPrimaryChart, renderCashFlowChart } from './charts.js?v=2.15';

// ─── Application State ────────────────────────────────────────────────────────
let planData = null;
let projectionResults = null;
let pinnedBaseline = null;

const uiState = {
  activePerson: 'p1',
  useReal: true,
  stageTab: 'overview',
  chartMode: 'networth',
  tableView: 'overall',
  selectedYear: null,
};

let renderTimer = null;

// ─── Initialization ───────────────────────────────────────────────────────────
document.addEventListener('DOMContentLoaded', () => {
  initLanguage();
  initTheme();
  populateProvinceDropdown();

  const saved = loadDraftFromLocalStorage();
  planData = saved || getSampleCouplePlan();
  if (!planData.settings.hasSpouse) uiState.activePerson = 'p1';

  bindHeaderEvents();
  bindAccordionEvents();
  initDecimalInputs();
  bindSidebarEvents();
  bindWhatIfEvents();
  bindStageEvents();
  bindDrawerEvents();
  bindGlobalDragDrop();
  initTooltips();

  applyStaticTranslations();
  syncAllInputsFromPlan();
  recomputeAndRender();
});

// ─── Bilingual i18n Application ───────────────────────────────────────────────
function applyStaticTranslations() {
  const lang = getLang();
  document.getElementById('toggle-lang-en')?.classList.toggle('active', lang === 'en');
  document.getElementById('toggle-lang-zh')?.classList.toggle('active', lang === 'zh');

  document.querySelectorAll('[data-i18n]').forEach(el => {
    el.textContent = t(el.dataset.i18n);
  });
  document.querySelectorAll('[data-i18n-html]').forEach(el => {
    el.innerHTML = t(el.dataset.i18nHtml);
  });
  document.querySelectorAll('[data-i18n-title]').forEach(el => {
    el.title = t(el.dataset.i18nTitle);
  });
  document.querySelectorAll('[data-i18n-placeholder]').forEach(el => {
    el.placeholder = t(el.dataset.i18nPlaceholder);
  });

  // Refresh localized province dropdown while preserving selected code
  const currentProv = planData?.settings?.province || DEFAULTS.province;
  populateProvinceDropdown();
  setVal('settings-province', currentProv);
}

function switchLanguage(lang) {
  setLang(lang);
  applyStaticTranslations();
  syncAllInputsFromPlan();
  renderAllViews();
}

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
function populateProvinceDropdown() {
  const select = document.getElementById('settings-province');
  if (!select) return;
  select.innerHTML = PROVINCE_LIST.map(p =>
    `<option value="${p.code}">${getProvinceName(p.code, p.name)}</option>`
  ).join('');
}

// ─── Header Controls ──────────────────────────────────────────────────────────
function bindHeaderEvents() {
  document.getElementById('toggle-lang-en')?.addEventListener('click', () => switchLanguage('en'));
  document.getElementById('toggle-lang-zh')?.addEventListener('click', () => switchLanguage('zh'));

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
      showToast(t('toastBaseCleared'));
    } else if (projectionResults) {
      pinnedBaseline = JSON.parse(JSON.stringify(projectionResults));
      showToast(t('toastBasePinned'), 'success');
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
    showToast(t('toastDemoLoaded'), 'success');
  });

  document.getElementById('btn-new')?.addEventListener('click', () => {
    planData = getEmptyPlan();
    pinnedBaseline = null;
    uiState.activePerson = 'p1';
    clearDraftFromLocalStorage();
    syncAllInputsFromPlan();
    recomputeAndRender();
    showToast(t('toastReset'));
  });

  document.getElementById('btn-save')?.addEventListener('click', async () => {
    const name = planData.person1?.name?.trim() || 'canadian_retirement';
    await exportToJSON(planData, `${name.replace(/\s+/g, '_')}_plan.json`);
    showToast(t('toastExported'), 'success');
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
    showToast(`Error: ${result.error}`, 'error');
    return;
  }
  planData = result.data;
  pinnedBaseline = null;
  uiState.activePerson = 'p1';
  syncAllInputsFromPlan();
  recomputeAndRender();
  if (result.migrated) {
    const ver = result.migrations.map(m => `${m.from}→${m.to}`).join(', ');
    showToast(t('toastImportedUpgraded', { ver }), 'success');
  } else {
    showToast(t('toastImported', { name: file.name }), 'success');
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
    const parsed = parseFloat(el.value);
    if (Number.isNaN(parsed)) return;
    planData.settings.inflationRate = Math.max(0, Math.min(12, parsed));
    updateReturnBadges();
  });
  document.getElementById('settings-return-mode')?.addEventListener('change', (e) => {
    const newMode = e.target.value === 'real' ? 'real' : 'nominal';
    const oldMode = planData.settings.returnMode || 'nominal';
    if (newMode !== oldMode) {
      const inf = planData.settings.inflationRate ?? 2;
      const convert = (val) => {
        const num = Number(val) || 0;
        const res = newMode === 'real' ? nominalToRealPct(num, inf) : realToNominalPct(num, inf);
        return Math.round(res * 10) / 10;
      };
      [planData.person1, planData.person2].forEach(p => {
        if (!p) return;
        p.rrspReturnRate = convert(p.rrspReturnRate ?? 6);
        p.tfsaReturnRate = convert(p.tfsaReturnRate ?? 6);
        p.nonRegReturnRate = convert(p.nonRegReturnRate ?? 5);
      });
      planData.settings.returnMode = newMode;
      syncPersonInputsFromPlan();
      updateReturnBadges();
      scheduleRecompute();
    }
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
  bindPersonField('active-dob', 'dateOfBirth', v => v, () => {
    updateAgeBadge();
    syncRetirementAgeBounds();
  });
  bindPersonField('active-retirement-age', 'retirementAge', v => Number(v) || 65, (p) => {
    const curAge = getPersonCurrentAge(p);
    if (curAge && p.retirementAge < curAge) p.retirementAge = curAge;
    updateRetireAgeDisplays();
    syncWhatIfBar();
  });
  bindPersonField('active-employment-income', 'employmentIncome');
  bindPersonField('active-wage-growth', 'wageGrowthRate', v => { const n = parseFloat(v); return Number.isNaN(n) ? (getActivePersonObj().wageGrowthRate ?? 2) : Math.max(0, Math.min(10, n)); });

  bindPersonField('active-rrsp-balance', 'rrspBalance', v => Number(v) || 0, () => updateAssetSummary());
  bindPersonField('active-spousal-rrsp-balance', 'spousalRRSPBalance', v => Number(v) || 0, () => updateAssetSummary());
  bindPersonField('active-rrsp-contribution', 'rrspAnnualContribution');
  bindPersonField('active-rrsp-return', 'rrspReturnRate', v => { const n = parseFloat(v); return Number.isNaN(n) ? (getActivePersonObj().rrspReturnRate ?? 6) : Math.max(-2, Math.min(15, n)); }, () => updateReturnBadges());
  bindPersonField('active-use-spouse-age-rrif', 'useSpouseAgeForRRIF');

  bindPersonField('active-tfsa-balance', 'tfsaBalance', v => Number(v) || 0, () => updateAssetSummary());
  bindPersonField('active-tfsa-contribution', 'tfsaAnnualContribution');
  bindPersonField('active-tfsa-room', 'tfsaContributionRoom');
  bindPersonField('active-tfsa-return', 'tfsaReturnRate', v => { const n = parseFloat(v); return Number.isNaN(n) ? (getActivePersonObj().tfsaReturnRate ?? 6) : Math.max(-2, Math.min(15, n)); }, () => updateReturnBadges());

  bindPersonField('active-nonreg-balance', 'nonRegBalance', v => Number(v) || 0, () => {
    updateACBWarning();
    updateAssetSummary();
  });
  bindPersonField('active-nonreg-acb', 'nonRegACB', v => (v === '' ? 0 : Number(v)), () => updateACBWarning());
  bindPersonField('active-nonreg-contribution', 'nonRegAnnualContribution');
  bindPersonField('active-nonreg-return', 'nonRegReturnRate', v => { const n = parseFloat(v); return Number.isNaN(n) ? (getActivePersonObj().nonRegReturnRate ?? 5) : Math.max(-2, Math.min(15, n)); }, () => updateReturnBadges());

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

  document.getElementById('btn-fix-acb')?.addEventListener('click', () => {
    const p = getActivePersonObj();
    p.nonRegACB = Math.round((p.nonRegBalance || 0) * 0.8);
    setVal('active-nonreg-acb', p.nonRegACB);
    updateACBWarning();
    scheduleRecompute();
    showToast(t('toastACBFixed', { amt: formatCurrency(p.nonRegACB) }), 'success');
  });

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
    setText('active-oas-years-val', `${p.oasYearsInCanada} ${t('yrsUnit')}`);
    updateBenefitPreviews();
  });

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

// ─── Quick What-If Bar ────────────────────────────────────────────────────────
function bindWhatIfEvents() {
  document.getElementById('quick-retire-age')?.addEventListener('input', (e) => {
    const minAge = getPersonCurrentAge(planData.person1) || 35;
    const age = Math.max(minAge, Number(e.target.value));
    planData.person1.retirementAge = age;
    updateRetireAgeDisplays();
    if (uiState.activePerson === 'p1') {
      setVal('active-retirement-age', age);
    }
    scheduleRecompute();
  });

  document.getElementById('quick-p2-retire-age')?.addEventListener('input', (e) => {
    const minAge = getPersonCurrentAge(planData.person2) || 35;
    const age = Math.max(minAge, Number(e.target.value));
    planData.person2.retirementAge = age;
    updateRetireAgeDisplays();
    if (uiState.activePerson === 'p2') {
      setVal('active-retirement-age', age);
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

  document.getElementById('quick-p2-cpp-age')?.addEventListener('input', (e) => {
    const age = Number(e.target.value);
    planData.person2.cppStartAge = age;
    setText('quick-p2-cpp-age-val', `${age}`);
    if (uiState.activePerson === 'p2') {
      setVal('active-cpp-start-age', age);
      setText('active-cpp-start-val', `${age}`);
      updateBenefitPreviews();
    }
    scheduleRecompute();
  });
}

// ─── Main Stage Events ────────────────────────────────────────────────────────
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
  setVal('settings-return-mode', planData.settings.returnMode || 'nominal');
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
  const label = uiState.activePerson === 'p2' ? (p.name || t('person2')) : (p.name || t('person1'));
  setText('demo-person-heading', uiState.activePerson === 'p2' ? t('person2Profile') : t('person1Profile'));
  document.querySelectorAll('.active-person-label').forEach(el => { el.textContent = label; });

  setVal('active-name', p.name || '');
  setVal('active-dob', p.dateOfBirth || '');
  syncRetirementAgeBounds();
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
  setText('active-oas-years-val', `${p.oasYearsInCanada ?? 40} ${t('yrsUnit')}`);

  updateAgeBadge();
  updateACBWarning();
  updateReturnBadges();
  updateBenefitPreviews();
  updateAssetSummary();
}

function updateReturnBadges() {
  const mode = planData.settings.returnMode || 'nominal';
  const inf = planData.settings.inflationRate ?? 2;
  const p = getActivePersonObj();
  setText('return-mode-help', mode === 'real' ? t('retHelpReal') : t('retHelpNominal'));

  const renderOne = (badgeId, rateVal) => {
    const el = document.getElementById(badgeId);
    if (!el) return;
    const r = Number(rateVal) || 0;
    if (mode === 'nominal') {
      const realVal = nominalToRealPct(r, inf);
      el.textContent = t('badgeRealPrefix', { val: realVal.toFixed(1) });
      el.style.color = realVal < 0 ? 'var(--danger)' : (realVal <= 1.2 ? 'var(--warning)' : 'var(--success)');
    } else {
      const nomVal = realToNominalPct(r, inf);
      el.textContent = t('badgeNomPrefix', { val: nomVal.toFixed(1) });
      el.style.color = 'var(--primary)';
    }
  };

  renderOne('badge-rrsp-return', p.rrspReturnRate ?? 6);
  renderOne('badge-tfsa-return', p.tfsaReturnRate ?? 6);
  renderOne('badge-nonreg-return', p.nonRegReturnRate ?? 5);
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
    btn.textContent = t('btnComparing');
  } else {
    btn.classList.remove('pinned');
    btn.textContent = t('btnCompare');
  }
}

function getPersonCurrentAge(person) {
  if (!person || !person.dateOfBirth) return null;
  const yr = Math.max(TAX_YEAR, new Date().getFullYear());
  const dob = new Date(person.dateOfBirth + 'T00:00:00');
  if (isNaN(dob.getTime())) return null;
  return Math.max(18, yr - dob.getFullYear() - (dob.getMonth() + 1 > 6 ? 1 : 0));
}

function formatRetireAgeLabel(retAge, curAge) {
  if (curAge && retAge <= curAge) return t('retireNowTag', { age: curAge });
  return `${retAge}`;
}

function updateRetireAgeDisplays() {
  const p = getActivePersonObj();
  const curAge = getPersonCurrentAge(p);
  setText('active-retirement-age-val', formatRetireAgeLabel(p.retirementAge || 65, curAge));
  const p1Cur = getPersonCurrentAge(planData.person1);
  setText('quick-retire-age-val', formatRetireAgeLabel(planData.person1.retirementAge || 65, p1Cur));
  const p2Cur = getPersonCurrentAge(planData.person2);
  setText('quick-p2-retire-age-val', formatRetireAgeLabel(planData.person2.retirementAge || 65, p2Cur));
}

function syncRetirementAgeBounds() {
  // Clamp both P1 & P2 retirement ages to >= their current age
  [planData.person1, planData.person2].forEach(person => {
    const cur = getPersonCurrentAge(person);
    if (cur !== null && (person.retirementAge || 65) < cur) {
      person.retirementAge = cur;
    }
  });

  const active = getActivePersonObj();
  const activeCur = getPersonCurrentAge(active);
  const activeSlider = document.getElementById('active-retirement-age');
  if (activeSlider) {
    const minVal = activeCur !== null ? activeCur : 35;
    const maxVal = Math.max(75, minVal + 10);
    activeSlider.min = String(minVal);
    activeSlider.max = String(maxVal);
    activeSlider.value = String(Math.max(minVal, active.retirementAge || 65));
  }

  const p1Cur = getPersonCurrentAge(planData.person1);
  const quickSlider = document.getElementById('quick-retire-age');
  if (quickSlider) {
    const minVal = p1Cur !== null ? p1Cur : 40;
    const maxVal = Math.max(75, minVal + 10);
    quickSlider.min = String(minVal);
    quickSlider.max = String(maxVal);
    quickSlider.value = String(Math.max(minVal, planData.person1.retirementAge || 65));
  }

  const p2Cur = getPersonCurrentAge(planData.person2);
  const quickP2Slider = document.getElementById('quick-p2-retire-age');
  if (quickP2Slider) {
    const minVal = p2Cur !== null ? p2Cur : 40;
    const maxVal = Math.max(75, minVal + 10);
    quickP2Slider.min = String(minVal);
    quickP2Slider.max = String(maxVal);
    quickP2Slider.value = String(Math.max(minVal, planData.person2.retirementAge || 65));
  }

  updateRetireAgeDisplays();
}

function syncWhatIfBar() {
  const hasSpouse = Boolean(planData.settings.hasSpouse);
  document.getElementById('quick-p2-retire-wrap')?.classList.toggle('hidden', !hasSpouse);
  document.getElementById('quick-p2-cpp-wrap')?.classList.toggle('hidden', !hasSpouse);

  syncRetirementAgeBounds();

  const sp = planData.settings.targetRetirementSpending || 60000;
  setVal('quick-spending', Math.min(200000, Math.max(30000, sp)));
  setText('quick-spending-val', `$${Math.round(sp / 1000)}k`);

  const md = planData.settings.rrspMeltdown;
  setVal('quick-meltdown', md?.enabled ? (md.mode || 'custom') : 'off');

  const cppAge = planData.person1.cppStartAge ?? 65;
  setVal('quick-cpp-age', cppAge);
  setText('quick-cpp-age-val', `${cppAge}`);

  const p2CppAge = planData.person2.cppStartAge ?? 65;
  setVal('quick-p2-cpp-age', p2CppAge);
  setText('quick-p2-cpp-age-val', `${p2CppAge}`);
}

function updatePersonTabLabels() {
  setText('tab-p1-name', planData.person1.name ? `(${planData.person1.name})` : '');
  setText('tab-p2-name', planData.person2.name ? `(${planData.person2.name})` : '');
  const p = getActivePersonObj();
  const label = uiState.activePerson === 'p2' ? (p.name || t('person2')) : (p.name || t('person1'));
  document.querySelectorAll('.active-person-label').forEach(el => { el.textContent = label; });
}

function updateAgeBadge() {
  const p = getActivePersonObj();
  if (!p.dateOfBirth) { setText('active-age-badge', ''); return; }
  const yr = Math.max(TAX_YEAR, new Date().getFullYear());
  const dob = new Date(p.dateOfBirth + 'T00:00:00');
  const age = yr - dob.getFullYear() - (dob.getMonth() + 1 > 6 ? 1 : 0);
  setText('active-age-badge', isNaN(age) ? '' : t('agePrefix', { age }));
}

function updateSpendingMonthlyHint() {
  const annual = planData.settings.targetRetirementSpending || 0;
  setText('spending-monthly-hint', `${formatCurrency(Math.round(annual / 12))}${t('perMonth')}`);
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
  setText('sidebar-summary-assets', `${t('totalInvPrefix')} ${formatCompact(total)}`);
}

function updateMeltdownHint() {
  const mode = planData.settings.rrspMeltdown?.enabled ? (planData.settings.rrspMeltdown.mode || 'custom') : 'off';
  document.getElementById('custom-meltdown-wrap')?.classList.toggle('hidden', mode !== 'custom');

  const prov = planData.settings.province || 'ON';
  const presets = getMeltdownPresets(prov);
  const provName = getProvinceName(prov, PROVINCIAL_BRACKETS[prov]?.name || prov);
  const hints = {
    off: t('meltHintOff'),
    lowest_bracket: t('meltHintLowest', { amt: formatCurrency(presets.lowestBracket), prov: provName }),
    oas_threshold: t('meltHintOAS', { amt: formatCurrency(presets.oasThreshold) }),
    tfsa_only: t('meltHintTFSA'),
    custom: t('meltHintCustom'),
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
        <strong>${formatCurrency(Math.round(cppAnnual / 12))}${t('perMonth')}</strong>
        <div class="meta">${formatCurrency(Math.round(cppAnnual))}${t('perYear')} · ${t('in2026Dollars')}</div>
      </div>
      <div style="text-align:right;">
        <span class="pill ${cppAdj >= 0 ? 'pill-good' : 'pill-warn'}">${cppAdj >= 0 ? '+' : ''}${cppAdj.toFixed(1)}% ${t('vsAge65')}</span>
        <div class="meta">${breakeven ? t('breakevenAge', { age: breakeven }) : t('standardAge65')}</div>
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
        <strong>${formatCurrency(Math.round(oasAnnual / 12))}${t('perMonth')}</strong>
        <div class="meta">${formatCurrency(Math.round(oasAnnual))}${t('perYear')} (${Math.min(40, oasYrs)}/40 ${t('yrsUnit')})</div>
      </div>
      <div style="text-align:right;">
        <span class="pill pill-info">${t('age75Plus', { val: formatCurrency(Math.round(oas75 / 12)) })}</span>
        <div class="meta">${oasYrs < 10 ? t('min10YrsReq') : t('boostAt75')}</div>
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
        <span>${t('incomeItemTitle', { n: idx + 1 })}</span>
        <button type="button" class="btn btn-ghost btn-sm btn-del-other" data-idx="${idx}">${t('remove')}</button>
      </div>
      <div class="field">
        <label>${t('labelField')}</label>
        <input type="text" class="oi-field" data-idx="${idx}" data-key="name" value="${escapeAttr(item.name || '')}" />
      </div>
      <div class="field-row">
        <div class="field">
          <label>${t('annual2026')}</label>
          <input type="number" class="oi-field" data-idx="${idx}" data-key="annualAmount" value="${item.annualAmount || 0}" step="1000" />
        </div>
        <div class="field">
          <label>${t('owner')}</label>
          <select class="oi-field" data-idx="${idx}" data-key="person">
            <option value="person1" ${item.person === 'person1' ? 'selected' : ''}>${t('person1')}</option>
            <option value="person2" ${item.person === 'person2' ? 'selected' : ''}>${t('person2')}</option>
            <option value="shared" ${!item.person || item.person === 'shared' ? 'selected' : ''}>${t('shared5050')}</option>
          </select>
        </div>
      </div>
      <div class="field-row">
        <div class="field">
          <label>${t('startYear')}</label>
          <input type="number" class="oi-field" data-idx="${idx}" data-key="startYear" value="${item.startYear || TAX_YEAR}" />
        </div>
        <div class="field">
          <label>${t('endYear')}</label>
          <input type="number" class="oi-field" data-idx="${idx}" data-key="endYear" value="${item.endYear || TAX_YEAR + 20}" />
        </div>
      </div>
      <label class="check-row" style="margin-bottom:4px;">
        <input type="checkbox" class="oi-check" data-idx="${idx}" data-key="isEligiblePension" ${item.isEligiblePension ? 'checked' : ''} />
        <span>${t('eligibleDBPension')}</span>
      </label>
      <label class="check-row" style="margin-bottom:0;">
        <input type="checkbox" class="oi-check" data-idx="${idx}" data-key="indexedToInflation" ${item.indexedToInflation !== false ? 'checked' : ''} />
        <span>${t('indexedToCPI')}</span>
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
      const key = el.dataset.key || 'isEligiblePension';
      planData.otherIncome[Number(el.dataset.idx)][key] = el.checked;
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
        <span>${escapeHtml(prop.name || `#${idx + 1}`)}</span>
        <button type="button" class="btn btn-ghost btn-sm btn-del-rental" data-idx="${idx}">${t('remove')}</button>
      </div>
      <div class="field-row">
        <div class="field">
          <label>${t('grossRent')}</label>
          <input type="number" class="rt-field" data-idx="${idx}" data-key="grossAnnualRent" value="${prop.grossAnnualRent || 0}" step="1000" />
        </div>
        <div class="field">
          <label>${t('propValue')}</label>
          <input type="number" class="rt-field" data-idx="${idx}" data-key="propertyValue" value="${prop.propertyValue || 0}" step="10000" />
        </div>
      </div>
      <div class="field-row">
        <div class="field">
          <label>${t('propCostBase')}</label>
          <input type="number" class="rt-field" data-idx="${idx}" data-key="purchasePrice" value="${prop.purchasePrice ?? prop.acb ?? prop.propertyValue ?? 0}" step="10000" />
        </div>
        <div class="field">
          <label>${t('mortgageBal')}</label>
          <input type="number" class="rt-field" data-idx="${idx}" data-key="mortgageBalance" value="${prop.mortgageBalance || 0}" step="5000" />
        </div>
      </div>
      <div class="field-row">
        <div class="field">
          <label>${t('mortgageInt')}</label>
          <input type="number" class="rt-exp" data-idx="${idx}" data-exp="mortgageInterest" value="${exp.mortgageInterest || 0}" step="500" />
        </div>
        <div class="field">
          <label>${t('mortgagePmt')}</label>
          <input type="number" class="rt-field" data-idx="${idx}" data-key="mortgagePaymentAnnual" value="${prop.mortgagePaymentAnnual || 0}" step="1000" />
        </div>
      </div>
      <div class="field">
        <label>${t('otherOpExp')}</label>
        <input type="number" class="rt-exp" data-idx="${idx}" data-exp="propertyTax" value="${(exp.propertyTax || 0) + (exp.insurance || 0) + (exp.repairs || 0) + (exp.management || 0) + (exp.utilities || 0) + (exp.other || 0)}" step="500" />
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

  setText('kpi-dollar-tag', real ? `${s.baseYear} $` : t('kpiFutureTag'));
  setText('kpi-estate-age-pill', t('agePrefix', { age: s.projectionEndAge }));

  const lastsEl = document.getElementById('kpi-lasts');
  const healthPill = document.getElementById('kpi-health-pill');
  if (s.isDepleted) {
    setText('kpi-lasts', t('kpiDepletesAt', { age: s.moneyLastsUntilAge }));
    if (lastsEl) lastsEl.className = 'kpi-value bad';
    if (healthPill) { healthPill.textContent = t('kpiAtRisk'); healthPill.className = 'pill pill-bad'; }
  } else {
    setText('kpi-lasts', t('kpiAgePlus', { age: s.projectionEndAge }));
    if (lastsEl) lastsEl.className = 'kpi-value good';
    if (healthPill) { healthPill.textContent = t('kpiOnTrack'); healthPill.className = 'pill pill-good'; }
  }
  const peakNW = real ? s.peakNetWorthReal : s.peakNetWorth;
  const retNW = real ? s.netWorthAtRetirementReal : s.netWorthAtRetirement;
  setText('kpi-peak-sub', t('kpiPeakSub', { peak: formatCompact(peakNW), ret: formatCompact(retNW) }));

  const avgSpend = real ? s.averageAfterTaxInRetirementReal : s.averageAfterTaxInRetirement;
  setText('kpi-monthly-spend', `${formatCurrency(Math.round(avgSpend / 12))}${t('perMonth')}`);
  setText('kpi-annual-spend-sub', t('kpiAvgSpendable', { amt: formatCurrency(avgSpend) }));

  const totalTax = real ? s.totalLifetimeTaxReal : s.totalLifetimeTax;
  const totalClawback = real ? s.totalOASClawbackReal : s.totalOASClawback;
  setText('kpi-total-tax', formatCompact(totalTax));
  setText('kpi-avg-rate-pill', t('kpiRetAvgRate', { rate: (s.averageTaxRateInRetirement * 100).toFixed(1) }));
  setText('kpi-oas-clawback-sub', totalClawback > 0
    ? t('kpiClawbackTriggered', { amt: formatCurrency(totalClawback) })
    : t('kpiZeroClawback'));

  const afterTaxEstate = real ? s.finalAfterTaxEstateReal : s.finalAfterTaxEstate;
  const grossEstate = real ? s.finalGrossNetWorthReal : s.finalGrossNetWorth;
  const estateTax = real ? s.estimatedEstateTaxReal : s.estimatedEstateTax;
  setText('kpi-aftertax-estate', formatCompact(afterTaxEstate));
  setText('kpi-estate-tax-sub', t('kpiEstateSub', { gross: formatCompact(grossEstate), tax: formatCompact(estateTax) }));

  renderDelta('kpi-delta-tax', b ? totalTax - (real ? b.totalLifetimeTaxReal : b.totalLifetimeTax) : null, true);
  renderDelta('kpi-delta-estate', b ? afterTaxEstate - (real ? b.finalAfterTaxEstateReal : b.finalAfterTaxEstate) : null, false);
  renderDelta('kpi-delta-spend', b ? avgSpend - (real ? b.averageAfterTaxInRetirementReal : b.averageAfterTaxInRetirement) : null, false);
  if (b) {
    const yrsDiff = s.moneyLastsUntilAge - b.moneyLastsUntilAge;
    const el = document.getElementById('kpi-delta-lasts');
    if (el) {
      el.classList.remove('hidden');
      if (yrsDiff === 0) { el.className = 'kpi-delta neutral'; el.textContent = t('deltaSameHorizon'); }
      else {
        el.className = `kpi-delta ${yrsDiff > 0 ? 'pos' : 'neg'}`;
        el.textContent = t('deltaYrsVsBase', { diff: `${yrsDiff > 0 ? '+' : ''}${yrsDiff}` });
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
    el.textContent = t('deltaNoChange');
    return;
  }
  const good = lowerIsBetter ? diff < 0 : diff > 0;
  el.className = `kpi-delta ${good ? 'pos' : 'neg'}`;
  el.textContent = t('deltaVsBase', { diff: `${diff > 0 ? '+' : ''}${formatCompact(diff)}` });
}

// ─── Render Charts ────────────────────────────────────────────────────────────
function updatePrimaryChartHeader() {
  const map = {
    networth: ['chartTitleNW', 'chartSubNW'],
    income: ['chartTitleInc', 'chartSubInc'],
    taxes: ['chartTitleTax', 'chartSubTax'],
  };
  const [tk, sk] = map[uiState.chartMode] || map.networth;
  setText('primary-chart-title', t(tk));
  setText('primary-chart-subtitle', t(sk));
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

  if (summary.isDepleted) {
    items.push({ tone: 'bad', html: t('insShortfall', { age: summary.moneyLastsUntilAge }) });
  } else {
    const estateVal = real ? summary.finalAfterTaxEstateReal : summary.finalAfterTaxEstate;
    const unit = real ? t('unitReal', { year: summary.baseYear }) : t('kpiFutureTag');
    items.push({ tone: 'good', html: t('insFunded', { age: summary.projectionEndAge, val: formatCurrency(estateVal), unit }) });
  }

  const estTax = real ? summary.estimatedEstateTaxReal : summary.estimatedEstateTax;
  if (estTax > 50000) {
    items.push({ tone: 'warn', html: t('insEstateWarn', { tax: formatCompact(estTax), age: summary.projectionEndAge }) });
  } else {
    items.push({ tone: 'good', html: t('insEstateGood', { tax: formatCurrency(estTax) }) });
  }

  const claw = real ? summary.totalOASClawbackReal : summary.totalOASClawback;
  const clawYears = yearByYear.filter(y => y.person1OASClawback + y.person2OASClawback > 0).length;
  if (claw > 0) {
    items.push({ tone: 'warn', html: t('insClawbackWarn', { amt: formatCurrency(claw), yrs: clawYears }) });
  } else if (yearByYear.some(y => y.person1OAS + y.person2OAS > 0)) {
    items.push({ tone: 'good', html: t('insClawbackGood') });
  }

  const totalMeltGross = yearByYear.reduce((s, y) => s + (real ? y.meltdownGross / y.inflationFactor : y.meltdownGross), 0);
  const totalMeltTFSA = yearByYear.reduce((s, y) => s + (real ? y.meltdownToTFSA / y.inflationFactor : y.meltdownToTFSA), 0);
  if (totalMeltGross > 0) {
    items.push({ tone: 'info', html: t('insMeltdown', { gross: formatCompact(totalMeltGross), tfsa: formatCompact(totalMeltTFSA) }) });
  }

  const totalSplitSaved = yearByYear.reduce((s, y) => s + ((y.audit?.pensionSplit?.taxSaved || 0) / (real ? y.inflationFactor : 1)), 0);
  if (totalSplitSaved > 100) {
    items.push({ tone: 'info', html: t('insSplit', { saved: formatCurrency(Math.round(totalSplitSaved)) }) });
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
  const scStock = (val, row) => real ? Math.round((val || 0) / (row.endInflationFactor || row.inflationFactor || 1)) : Math.round(val || 0);

  const p1Name = escapeHtml(planData.person1.name || t('person1'));
  const p2Name = escapeHtml(planData.person2.name || t('person2'));

  if (view === 'overall') {
    thead.innerHTML = `<tr>
      <th>${t('thYear')}</th><th>${t('thAge')}</th><th>${t('thSalary')}</th><th>${t('thCPPOAS')}</th><th>${t('thOtherRent')}</th>
      <th>${t('thRRSP')}</th><th>${t('thNonRegWD')}</th><th>${t('thTFSAWD')}</th><th>${t('thMeltdownNet')}</th>
      <th>${t('thTotalTax')}</th><th>${t('thOASClawback')}</th><th>${t('thSpendable')}</th><th>${t('thTarget')}</th><th>${t('thEndNW')}</th>
      <th class="col-notes">${t('thNotes')}</th>
    </tr>`;

    tbody.innerHTML = rows.map(r => {
      const emp = sc(r.person1Employment + r.person2Employment, r);
      const gov = sc(r.person1CPP + r.person2CPP + r.person1OAS + r.person2OAS, r);
      const oth = sc(r.rentalNetIncome + r.otherIncome, r);
      const rrsp = sc(r.person1RRSPWithdrawal + r.person1RRIFWithdrawal + r.person2RRSPWithdrawal + r.person2RRIFWithdrawal, r);
      const nrW = sc(r.person1NonRegWithdrawal + r.person2NonRegWithdrawal, r);
      const tfsaW = sc(r.person1TFSAWithdrawal + r.person2TFSAWithdrawal, r);
      const meltNet = sc(r.meltdownToTFSA + r.meltdownToNonReg, r);
      const claw = sc(r.person1OASClawback + r.person2OASClawback, r);
      const tax = sc(r.householdTax - (r.person1OASClawback + r.person2OASClawback), r);
      const spend = sc(r.netSpendable, r);
      const targ = sc(r.targetSpending, r);
      const nw = scStock(r.totalNetWorth, r);
      const isShort = r.anyRetired && (r.surplus / (r.inflationFactor || 1)) < -50;
      const sel = uiState.selectedYear === r.year ? 'is-selected' : '';
      const retCls = r.anyRetired ? 'is-retired' : '';

      const isStaggered = Boolean(r.person2Age) && (r.person1Retired !== r.person2Retired);
      const ageCell = isStaggered
        ? `${r.person1Age}<small style="color:${r.person1Retired ? 'var(--primary)' : 'var(--text-muted)'};">(${r.person1Retired ? t('tagRetShort') : t('tagWorkShort')})</small> / ${r.person2Age}<small style="color:${r.person2Retired ? 'var(--primary)' : 'var(--text-muted)'};">(${r.person2Retired ? t('tagRetShort') : t('tagWorkShort')})</small>`
        : `${r.person1Age}${r.person2Age ? ' / ' + r.person2Age : ''}`;

      const tags = [];
      if (r.p1GiftToP2TFSA > 0) {
        tags.push(`<span class="note-tag gift" title="${escapeAttr(t('noteGiftTip'))}">${t('noteGiftHousehold', { from: p1Name, to: p2Name, amt: formatCompact(sc(r.p1GiftToP2TFSA, r)) })}</span>`);
      }
      if (r.p2GiftToP1TFSA > 0) {
        tags.push(`<span class="note-tag gift" title="${escapeAttr(t('noteGiftTip'))}">${t('noteGiftHousehold', { from: p2Name, to: p1Name, amt: formatCompact(sc(r.p2GiftToP1TFSA, r)) })}</span>`);
      }
      if (r.p1CoverSpouseNonReg > 0) {
        tags.push(`<span class="note-tag cover" title="${escapeAttr(t('noteCoverTip'))}">${t('noteCoverHousehold', { from: p1Name })}</span>`);
      }
      if (r.p2CoverSpouseNonReg > 0) {
        tags.push(`<span class="note-tag cover" title="${escapeAttr(t('noteCoverTip'))}">${t('noteCoverHousehold', { from: p2Name })}</span>`);
      }
      if (r.nonRegToTFSA > 0 && !r.p1GiftToP2TFSA && !r.p2GiftToP1TFSA) {
        tags.push(`<span class="note-tag tfsa">${t('noteOwnNRToTFSA', { amt: formatCompact(sc(r.nonRegToTFSA, r)) })}</span>`);
      }
      if (r.audit.pensionSplit?.taxSaved > 0) {
        tags.push(`<span class="note-tag muted">${t('noteT1032')}</span>`);
      }
      if (r.person1RRIFConverted || r.person2RRIFConverted) {
        tags.push(`<span class="note-tag muted">${t('noteRRIFConv')}</span>`);
      }

      return `<tr class="${retCls} ${sel}" data-year="${r.year}">
        <td class="mono">${r.year}</td>
        <td class="mono">${ageCell}</td>
        <td class="num">${emp ? formatCurrency(emp) : '–'}</td>
        <td class="num">${gov ? formatCurrency(gov) : '–'}</td>
        <td class="num">${oth ? formatCurrency(oth) : '–'}</td>
        <td class="num">${rrsp ? formatCurrency(rrsp) : '–'}</td>
        <td class="num">${nrW ? formatCurrency(nrW) : '–'}</td>
        <td class="num" style="${tfsaW ? 'color:var(--success);font-weight:600;' : ''}">${tfsaW ? formatCurrency(tfsaW) : '–'}</td>
        <td class="num" style="${meltNet ? 'color:var(--success);font-weight:600;' : ''}">${meltNet ? formatCurrency(meltNet) : '–'}</td>
        <td class="num" style="color:var(--danger);">${formatCurrency(tax)}</td>
        <td class="num">${claw > 0 ? `<span class="pill pill-bad">${formatCurrency(claw)}</span>` : '–'}</td>
        <td class="num" style="font-weight:600; ${isShort ? 'color:var(--danger);' : 'color:var(--text-primary);'}">${formatCurrency(spend)}</td>
        <td class="num">${r.anyRetired ? formatCurrency(targ) : '–'}</td>
        <td class="num" style="font-weight:700; color:var(--text-primary);">${formatCurrency(nw)}</td>
        <td class="col-notes"><span class="note-tags">${tags.length ? tags.join('') : '–'}</span></td>
      </tr>`;
    }).join('');
  } else {
    const isP1 = view === 'p1';
    thead.innerHTML = `<tr>
      <th>${t('thYear')}</th><th>${t('thAge')}</th><th>${t('thSalary')}</th><th>CPP</th><th>OAS</th>
      <th>${t('thRRSPWD')}</th><th>${t('thNonRegWD')}</th><th>${t('thTFSAWD')}</th>
      <th>${t('thTax')}</th><th>${t('thOASClawback')}</th><th>${t('thMargRate')}</th><th>${t('thEndRRSP')}</th><th>${t('thEndNonReg')}</th><th>${t('thEndTFSA')}</th>
      <th class="col-notes">${t('thNotes')}</th>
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
      const endReg = scStock(isP1 ? (r.person1RRSP + r.person1RRIF) : (r.person2RRSP + r.person2RRIF), r);
      const endNR = scStock(isP1 ? r.person1NonReg : r.person2NonReg, r);
      const endTFSA = scStock(isP1 ? r.person1TFSA : r.person2TFSA, r);
      const sel = uiState.selectedYear === r.year ? 'is-selected' : '';

      const tags = [];
      if (isP1) {
        if (r.p1GiftToP2TFSA > 0) tags.push(`<span class="note-tag gift" title="${escapeAttr(t('noteGiftTip'))}">${t('noteGiftSent', { to: p2Name, amt: formatCompact(sc(r.p1GiftToP2TFSA, r)) })}</span>`);
        if (r.p2GiftToP1TFSA > 0) tags.push(`<span class="note-tag gift" title="${escapeAttr(t('noteGiftTip'))}">${t('noteGiftRecv', { from: p2Name, amt: formatCompact(sc(r.p2GiftToP1TFSA, r)) })}</span>`);
        if (r.p1CoverSpouseNonReg > 0) tags.push(`<span class="note-tag cover" title="${escapeAttr(t('noteCoverTip'))}">${t('noteCoverSent', { amt: formatCompact(sc(r.p1CoverSpouseNonReg, r)) })}</span>`);
        if (r.p2CoverSpouseNonReg > 0) tags.push(`<span class="note-tag cover" title="${escapeAttr(t('noteCoverTip'))}">${t('noteCoverRecv', { from: p2Name })}</span>`);
        if (r.p1NonRegToTFSA > 0 && !r.p2GiftToP1TFSA) tags.push(`<span class="note-tag tfsa">${t('noteOwnNRToTFSA', { amt: formatCompact(sc(r.p1NonRegToTFSA, r)) })}</span>`);
      } else {
        if (r.p1GiftToP2TFSA > 0) tags.push(`<span class="note-tag gift" title="${escapeAttr(t('noteGiftTip'))}">${t('noteGiftRecv', { from: p1Name, amt: formatCompact(sc(r.p1GiftToP2TFSA, r)) })}</span>`);
        if (r.p2GiftToP1TFSA > 0) tags.push(`<span class="note-tag gift" title="${escapeAttr(t('noteGiftTip'))}">${t('noteGiftSent', { to: p1Name, amt: formatCompact(sc(r.p2GiftToP1TFSA, r)) })}</span>`);
        if (r.p1CoverSpouseNonReg > 0) tags.push(`<span class="note-tag cover" title="${escapeAttr(t('noteCoverTip'))}">${t('noteCoverRecv', { from: p1Name })}</span>`);
        if (r.p2CoverSpouseNonReg > 0) tags.push(`<span class="note-tag cover" title="${escapeAttr(t('noteCoverTip'))}">${t('noteCoverSent', { amt: formatCompact(sc(r.p2CoverSpouseNonReg, r)) })}</span>`);
        if (r.p2NonRegToTFSA > 0 && !r.p1GiftToP2TFSA) tags.push(`<span class="note-tag tfsa">${t('noteOwnNRToTFSA', { amt: formatCompact(sc(r.p2NonRegToTFSA, r)) })}</span>`);
      }
      if (isP1 ? r.person1RRIFConverted : r.person2RRIFConverted) tags.push(`<span class="note-tag muted">${t('noteRRIFConv')}</span>`);

      return `<tr class="${r.anyRetired ? 'is-retired' : ''} ${sel}" data-year="${r.year}">
        <td class="mono">${r.year}</td>
        <td class="mono">${age ?? '–'}</td>
        <td class="num">${emp ? formatCurrency(emp) : '–'}</td>
        <td class="num">${cpp ? formatCurrency(cpp) : '–'}</td>
        <td class="num">${oas ? formatCurrency(oas) : '–'}</td>
        <td class="num">${rrspW ? formatCurrency(rrspW) : '–'}</td>
        <td class="num">${nrW ? formatCurrency(nrW) : '–'}</td>
        <td class="num" style="${tfsaW ? 'color:var(--success);font-weight:600;' : ''}">${tfsaW ? formatCurrency(tfsaW) : '–'}</td>
        <td class="num" style="color:var(--danger);">${formatCurrency(tax)}</td>
        <td class="num">${claw > 0 ? `<span class="pill pill-bad">${formatCurrency(claw)}</span>` : '–'}</td>
        <td class="num mono">${(mRate * 100).toFixed(1)}%</td>
        <td class="num">${formatCurrency(endReg)}</td>
        <td class="num">${formatCurrency(endNR)}</td>
        <td class="num" style="color:var(--success);">${formatCurrency(endTFSA)}</td>
        <td class="col-notes"><span class="note-tags">${tags.length ? tags.join('') : '–'}</span></td>
      </tr>`;
    }).join('');
  }

  tbody.querySelectorAll('tr[data-year]').forEach(tr => {
    tr.addEventListener('click', () => openAuditDrawer(Number(tr.dataset.year)));
  });
}

// ─── Localized Decision Notes Builder for Year Audit Drawer ───────────────────
function buildLocalizedAuditNotes(row, real) {
  const sc = (v) => real ? Math.round((v || 0) / (row.inflationFactor || 1)) : Math.round(v || 0);
  if (getLang() !== 'zh') return row.logs || [];

  const notes = [];
  const emp = row.person1Employment + row.person2Employment;
  const cpp = row.person1CPP + row.person2CPP;
  const oas = row.person1OAS + row.person2OAS;
  const oth = row.rentalNetIncome + row.otherIncome;
  const fixedTotal = emp + cpp + oas + oth;

  notes.push(`当年固定税前收入合计 ${formatCurrency(sc(fixedTotal))}（薪资 ${formatCurrency(sc(emp))}，CPP ${formatCurrency(sc(cpp))}，OAS ${formatCurrency(sc(oas))}，租金/其他 ${formatCurrency(sc(oth))}）。`);

  if (row.person1RRIFWithdrawal > 0 || row.person2RRIFWithdrawal > 0) {
    notes.push(`RRIF 提取：成员 1 提取 ${formatCurrency(sc(row.person1RRIFWithdrawal))}${row.person2Age ? `，成员 2 提取 ${formatCurrency(sc(row.person2RRIFWithdrawal))}` : ''}（按 CRA 1 月 1 日余额法定比例计算）。`);
  }

  if (row.anyRetired) {
    notes.push(`当年税后目标生活支出 ${formatCurrency(sc(row.targetSpending))}；迭代求解器经 ${row.audit.iterations} 轮精确收敛，家庭总税 ${formatCurrency(sc(row.householdTax))}，实际税后可支配 ${formatCurrency(sc(row.netSpendable))}，偏差 ${row.surplus >= 0 ? '+' : ''}${formatCurrency(sc(row.surplus))}。`);
  } else {
    notes.push(`工作积累阶段：当年供款 RRSP ${formatCurrency(sc(row.person1RRSPContribution + row.person2RRSPContribution))}，TFSA ${formatCurrency(sc(row.person1TFSAContribution + row.person2TFSAContribution))}。`);
  }

  if (row.nonRegToTFSA > 0) {
    const p1N = planData.person1.name || '成员 1';
    const p2N = planData.person2.name || '成员 2';
    notes.push(`每年自动填满 TFSA：从应税非注册账户转入免税 TFSA 合计 ${formatCurrency(sc(row.nonRegToTFSA))}（${p1N} ${formatCurrency(sc(row.p1NonRegToTFSA))}${row.person2Age ? `，${p2N} ${formatCurrency(sc(row.p2NonRegToTFSA))}` : ''}），已按 CRA 视同处置规则计入资本利得税。`);
  }
  if (row.p1GiftToP2TFSA > 0) {
    const p1N = planData.person1.name || '成员 1';
    const p2N = planData.person2.name || '成员 2';
    notes.push(`夫妻跨账户赠与 TFSA（CRA ITA s. 74.5(12)(c)）：因 ${p2N} 自己的非注册账户已用尽，由 ${p1N} 非注册账户赠与 ${formatCurrency(sc(row.p1GiftToP2TFSA))} 填满 ${p2N} 当年新增 TFSA 额度（税法豁免归属规则，卖出资本利得税计入 ${p1N}）。`);
  }
  if (row.p2GiftToP1TFSA > 0) {
    const p1N = planData.person1.name || '成员 1';
    const p2N = planData.person2.name || '成员 2';
    notes.push(`夫妻跨账户赠与 TFSA（CRA ITA s. 74.5(12)(c)）：因 ${p1N} 自己的非注册账户已用尽，由 ${p2N} 非注册账户赠与 ${formatCurrency(sc(row.p2GiftToP1TFSA))} 填满 ${p1N} 当年新增 TFSA 额度（税法豁免归属规则，卖出资本利得税计入 ${p2N}）。`);
  }
  if (row.p1CoverSpouseNonReg > 0) {
    const p1N = planData.person1.name || '成员 1';
    const p2N = planData.person2.name || '成员 2';
    notes.push(`家庭级提取优先（保全免税 TFSA）：因 ${p2N} 的应税非注册账户已归零，优先由 ${p1N} 的非注册账户多提取 ${formatCurrency(sc(row.p1CoverSpouseNonReg))} 覆盖家庭生活费，避免提前动用 ${p2N} 的免税 TFSA。`);
  }
  if (row.p2CoverSpouseNonReg > 0) {
    const p1N = planData.person1.name || '成员 1';
    const p2N = planData.person2.name || '成员 2';
    notes.push(`家庭级提取优先（保全免税 TFSA）：因 ${p1N} 的应税非注册账户已归零，优先由 ${p2N} 的非注册账户多提取 ${formatCurrency(sc(row.p2CoverSpouseNonReg))} 覆盖家庭生活费，避免提前动用 ${p1N} 的免税 TFSA。`);
  }

  if (row.meltdownGross > 0) {
    const effMeltRate = ((row.meltdownTax / row.meltdownGross) * 100).toFixed(1);
    notes.push(`RRSP 提前平滑提取（Meltdown）：额外提取税前 ${formatCurrency(sc(row.meltdownGross))} → 精确边际税 ${formatCurrency(sc(row.meltdownTax))}（${effMeltRate}%）→ 转入免税 TFSA ${formatCurrency(sc(row.meltdownToTFSA))}，溢出转入非注册账户 ${formatCurrency(sc(row.meltdownToNonReg))}。`);
  }

  if (row.audit.pensionSplit?.taxSaved > 0) {
    const dir = row.audit.pensionSplit.direction === 'p1ToP2' ? '成员 1 → 成员 2' : '成员 2 → 成员 1';
    notes.push(`Form T1032 养老金拆分：拆分 ${formatCurrency(sc(row.audit.pensionSplit.splitAmount))}（${dir}），为家庭节省税款/OAS 回收税 ${formatCurrency(sc(row.audit.pensionSplit.taxSaved))}。`);
  }

  if (row.person1RRIFConverted || row.person2RRIFConverted) {
    notes.push(`CRA 71 岁规则：年满 71 岁当年 12 月 31 日前剩余 RRSP 已自动转为 RRIF，首次强制最低提取将于次年（72 岁，按当年 1 月 1 日实岁查表）开始。`);
  }

  return notes;
}

// ─── Interactive Year Audit Drawer ────────────────────────────────────────────
function openAuditDrawer(year) {
  if (!projectionResults) return;
  const row = projectionResults.yearByYear.find(r => r.year === year);
  if (!row) return;

  uiState.selectedYear = year;
  const real = uiState.useReal;
  const sc = (val) => real ? Math.round((val || 0) / (row.inflationFactor || 1)) : Math.round(val || 0);
  const dollarLabel = real
    ? t('unitReal', { year: projectionResults.summary.baseYear })
    : t('unitNom', { year: row.year });
  const agesStr = `${row.person1Age}${row.person2Age ? ' / ' + row.person2Age : ''}`;

  const isStaggered = Boolean(row.person2Age) && (row.person1Retired !== row.person2Retired);
  const phaseLabel = !row.anyRetired ? t('phaseAcc') : (isStaggered ? t('phasePartial') : t('phaseRet'));
  setText('drawer-title', t('drawerTitle', { year: row.year, ages: agesStr }));
  setText('drawer-subtitle', t('drawerSub', {
    phase: phaseLabel,
    unit: dollarLabel,
    cpi: row.inflationFactor.toFixed(2),
  }));

  const fixedIn = row.person1Employment + row.person2Employment + row.person1CPP + row.person2CPP + row.person1OAS + row.person2OAS + row.rentalNetIncome + row.otherIncome;
  const totalWithdrawals = row.person1RRSPWithdrawal + row.person1RRIFWithdrawal + row.person1TFSAWithdrawal + row.person1NonRegWithdrawal
    + row.person2RRSPWithdrawal + row.person2RRIFWithdrawal + row.person2TFSAWithdrawal + row.person2NonRegWithdrawal;
  const totalMeltReinv = row.meltdownToTFSA + row.meltdownToNonReg;

  const body = document.getElementById('drawer-body');
  if (!body) return;

  const p1Name = planData.person1.name || t('person1');
  const p2Name = planData.person2.name || t('person2');
  const p1BracketHtml = renderPersonTaxAudit(p1Name, row.audit.p1TaxDetail, row, real);
  const p2BracketHtml = row.audit.p2TaxDetail ? renderPersonTaxAudit(p2Name, row.audit.p2TaxDetail, row, real) : '';

  const melt = row.audit.meltdown;
  const tfsa = row.audit.tfsa;
  const hasMelt = (melt.p1Gross + melt.p2Gross) > 0;
  const provName = getProvinceName(row.audit.province, PROVINCIAL_BRACKETS[row.audit.province]?.name || row.audit.province);
  const notes = buildLocalizedAuditNotes(row, real);

  body.innerHTML = `
    <div class="audit-section">
      <h4>${t('audSec1', { unit: dollarLabel })}</h4>
      <div class="waterfall-row"><span>${t('audFixedIn')}</span><span class="mono">${formatCurrency(sc(fixedIn))}</span></div>
      <div class="waterfall-row"><span>${t('audWithdrawals')}</span><span class="mono">${formatCurrency(sc(totalWithdrawals))}</span></div>
      <div class="waterfall-row" style="color:var(--danger);"><span>${t('audTaxes')}</span><span class="mono">−${formatCurrency(sc(row.householdTax))}</span></div>
      ${row.workingSavedTotal > 0 ? `<div class="waterfall-row"><span>${t('audWorkingSaved')}</span><span class="mono">−${formatCurrency(sc(row.workingSavedTotal))}</span></div>` : ''}
      ${totalMeltReinv > 0 ? `<div class="waterfall-row" style="color:var(--success);"><span>${t('audMeltReinv')}</span><span class="mono">−${formatCurrency(sc(totalMeltReinv))}</span></div>` : ''}
      <div class="waterfall-row total"><span>${t('audNetSpendable')}</span><span class="mono">${formatCurrency(sc(row.netSpendable))}</span></div>
      ${row.anyRetired ? `
        <div class="waterfall-row sub">
          <span>${t('audTargetVar', { target: formatCurrency(sc(row.targetSpending)) })}</span>
          <span class="mono" style="font-weight:600; color:${(row.surplus / (row.inflationFactor || 1)) < -50 ? 'var(--danger)' : 'var(--success)'};">
            ${row.surplus >= 0 ? '+' : ''}${formatCurrency(sc(row.surplus))}
          </span>
        </div>` : ''}
    </div>

    <div class="audit-section">
      <h4>${t('audSec2', { prov: escapeHtml(provName) })}</h4>
      ${row.audit.pensionSplit?.taxSaved > 0 ? `
        <div class="pill pill-good" style="margin-bottom:10px;">
          ${t('audSplitBanner', {
            amt: formatCurrency(sc(row.audit.pensionSplit.splitAmount)),
            dir: row.audit.pensionSplit.direction === 'p1ToP2' ? `${p1Name} → ${p2Name}` : `${p2Name} → ${p1Name}`,
            saved: formatCurrency(sc(row.audit.pensionSplit.taxSaved)),
          })}
        </div>` : ''}
      ${p1BracketHtml}
      ${p2BracketHtml}
    </div>

    <div class="audit-section">
      <h4>${t('audSec3')}</h4>
      ${row.nonRegToTFSA > 0 ? `<div class="waterfall-row" style="color:var(--success);"><span>${t('audNonRegToTFSA')}</span><span class="mono">${formatCurrency(sc(row.nonRegToTFSA))}</span></div>` : ''}
      ${row.p1GiftToP2TFSA > 0 ? `<div class="waterfall-row" style="color:var(--primary);"><span>${t('audSpousalGiftRow', { from: escapeHtml(p1Name), to: escapeHtml(p2Name) })}</span><span class="mono">${formatCurrency(sc(row.p1GiftToP2TFSA))}</span></div>` : ''}
      ${row.p2GiftToP1TFSA > 0 ? `<div class="waterfall-row" style="color:var(--primary);"><span>${t('audSpousalGiftRow', { from: escapeHtml(p2Name), to: escapeHtml(p1Name) })}</span><span class="mono">${formatCurrency(sc(row.p2GiftToP1TFSA))}</span></div>` : ''}
      ${row.p1CoverSpouseNonReg > 0 ? `<div class="waterfall-row" style="color:#7c3aed;"><span>${t('audCrossCoverRow', { from: escapeHtml(p1Name) })}</span><span class="mono">${formatCurrency(sc(row.p1CoverSpouseNonReg))}</span></div>` : ''}
      ${row.p2CoverSpouseNonReg > 0 ? `<div class="waterfall-row" style="color:#7c3aed;"><span>${t('audCrossCoverRow', { from: escapeHtml(p2Name) })}</span><span class="mono">${formatCurrency(sc(row.p2CoverSpouseNonReg))}</span></div>` : ''}
      ${hasMelt ? `
        <div class="waterfall-row"><span>${t('audMeltGross')}</span><span class="mono">${formatCurrency(sc(melt.p1Gross + melt.p2Gross))}</span></div>
        <div class="waterfall-row" style="color:var(--danger);"><span>${t('audMeltTax')}</span><span class="mono">−${formatCurrency(sc(melt.p1Tax + melt.p2Tax))} (${(((melt.p1Tax + melt.p2Tax) / (melt.p1Gross + melt.p2Gross)) * 100).toFixed(1)}%)</span></div>
        <div class="waterfall-row" style="color:var(--success);"><span>${t('audMeltTFSA')}</span><span class="mono">${formatCurrency(sc(melt.p1ToTFSA + melt.p2ToTFSA))}</span></div>
        <div class="waterfall-row"><span>${t('audMeltNonReg')}</span><span class="mono">${formatCurrency(sc(melt.p1ToNonReg + melt.p2ToNonReg))}</span></div>
      ` : `<div class="field-help" style="margin-bottom:8px;">${t('audNoMelt', { year: row.year })}</div>`}
      <div class="waterfall-row sub" style="margin-top:6px;">
        <span>${t('audTFSARoomRow', { who: p1Name, avail: formatCurrency(sc(tfsa.p1Available)), used: formatCurrency(sc(tfsa.p1Used)) })}</span>
        <span class="mono">${t('audLeft', { amt: formatCurrency(sc(tfsa.p1Remaining)) })}</span>
      </div>
      ${row.person2Age ? `
        <div class="waterfall-row sub">
          <span>${t('audTFSARoomRow', { who: p2Name, avail: formatCurrency(sc(tfsa.p2Available)), used: formatCurrency(sc(tfsa.p2Used)) })}</span>
          <span class="mono">${t('audLeft', { amt: formatCurrency(sc(tfsa.p2Remaining)) })}</span>
        </div>` : ''}
    </div>

    <div class="audit-section">
      <h4>${t('audSec4', { n: row.audit.iterations })}</h4>
      <ul style="padding-left:16px; color:var(--text-secondary); font-size:0.8rem; line-height:1.6;">
        ${notes.map(l => `<li style="margin-bottom:4px;">${escapeHtml(l)}</li>`).join('')}
      </ul>
    </div>
  `;

  document.getElementById('audit-drawer')?.classList.add('open');
  document.getElementById('drawer-backdrop')?.classList.add('open');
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

  const surtaxNote = taxDetail.ontarioSurtax ? t('audSurtaxNote', { amt: formatCurrency(sc(taxDetail.ontarioSurtax)) }) : '';
  const ohpNote = taxDetail.ontarioHealthPremium ? t('audOHPNote', { amt: formatCurrency(sc(taxDetail.ontarioHealthPremium)) }) : '';

  return `
    <div style="background:var(--bg-subtle); border:1px solid var(--border); border-radius:var(--radius-md); padding:11px 12px; margin-bottom:10px;">
      <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:6px; gap:8px; flex-wrap:wrap;">
        <strong>${escapeHtml(name)}</strong>
        <span class="mono" style="font-size:0.78rem; color:var(--text-secondary);">
          ${t('audTaxable')} <strong>${formatCurrency(taxableShown)}</strong> · ${t('audMarginal')} <strong>${((taxDetail.marginalRate?.combined || 0) * 100).toFixed(1)}%</strong>
        </span>
      </div>
      <div class="bracket-bar-wrap">
        <div class="bracket-bar">${segs}</div>
        <div class="bracket-meta">
          <span>${roomToNext !== null ? t('audRoomBracket', { amt: formatCurrency(roomToNext) }) : t('audTopBracket')}</span>
          <span>${oasCushion >= 0 ? t('audBelowOAS', { amt: formatCurrency(oasCushion) }) : t('audOverOAS', { amt: formatCurrency(Math.abs(oasCushion)) })}</span>
        </div>
      </div>
      <div class="waterfall-row sub"><span>${t('audFedTax', { qc: taxDetail.fedDetail?.abatement ? t('audQcAbate') : '' })}</span><span class="mono">${formatCurrency(sc(taxDetail.federalTax))}</span></div>
      <div class="waterfall-row sub"><span>${t('audProvTax', { surtax: surtaxNote, ohp: ohpNote })}</span><span class="mono">${formatCurrency(sc(taxDetail.provincialTax))}</span></div>
      ${taxDetail.oasClawback > 0 ? `<div class="waterfall-row sub" style="color:var(--danger);"><span>${t('audOASLine')}</span><span class="mono">${formatCurrency(sc(taxDetail.oasClawback))}</span></div>` : ''}
      ${taxDetail.payrollTaxes > 0 ? `<div class="waterfall-row sub"><span>${t('audPayroll')}</span><span class="mono">${formatCurrency(sc(taxDetail.payrollTaxes))}</span></div>` : ''}
      <div class="waterfall-row" style="font-weight:600; border-top:1px dashed var(--border); margin-top:4px; padding-top:6px;">
        <span>${t('audTotalTaxRow', { rate: (taxDetail.effectiveRate * 100).toFixed(1) })}</span>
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
  const provName = getProvinceName(provCode, prov.name);

  const fedRows = FEDERAL_BRACKETS.map(b => `
    <tr>
      <td class="mono">${formatCurrency(b.min)} – ${b.max === Infinity ? t('methAndUp') : formatCurrency(b.max)}</td>
      <td class="num mono"><strong>${(b.rate * 100).toFixed(2)}%</strong></td>
    </tr>
  `).join('');

  const provRows = prov.brackets.map(b => `
    <tr>
      <td class="mono">${formatCurrency(b.min)} – ${b.max === Infinity ? t('methAndUp') : formatCurrency(b.max)}</td>
      <td class="num mono"><strong>${(b.rate * 100).toFixed(2)}%</strong></td>
    </tr>
  `).join('');

  const rrifAges = [65, 71, 72, 75, 80, 85, 90, 95];
  const rrifRows = rrifAges.map(age => `
    <tr>
      <td class="mono">${t('agePrefix', { age })}</td>
      <td class="num mono">${(RRIF_MIN_WITHDRAWAL[age] * 100).toFixed(2)}%</td>
    </tr>
  `).join('');

  container.innerHTML = `
    <div class="ref-grid">
      <div class="card">
        <div class="card-header">
          <div>
            <div class="card-title">${t('methFedTitle')}</div>
            <div class="card-subtitle">${t('methFedSub', { rate: (FEDERAL_CREDIT_RATE * 100).toFixed(0), max: formatCurrency(FEDERAL_BPA_CONFIG.max), min: formatCurrency(FEDERAL_BPA_CONFIG.min) })}</div>
          </div>
        </div>
        <table class="ref-table">
          <thead><tr><th>${t('methIncomeCol')}</th><th class="num">${t('methFedRateCol')}</th></tr></thead>
          <tbody>${fedRows}</tbody>
        </table>
        <p class="field-help" style="margin-top:10px;">
          ${t('methFedFoot', { ageAmt: formatCurrency(AGE_CREDIT.federalAmount), ageThr: formatCurrency(AGE_CREDIT.incomeThreshold), penAmt: formatCurrency(PENSION_INCOME_CREDIT_AMOUNT) })}
        </p>
      </div>

      <div class="card">
        <div class="card-header">
          <div>
            <div class="card-title">${t('methProvTitle', { prov: escapeHtml(provName) })}</div>
            <div class="card-subtitle">${t('methProvSub', { bpa: formatCurrency(prov.bpa), agePart: prov.ageCredit ? t('methProvAgePart', { amt: formatCurrency(prov.ageCredit.amount) }) : '' })}</div>
          </div>
        </div>
        <table class="ref-table">
          <thead><tr><th>${t('methIncomeCol')}</th><th class="num">${t('methProvRateCol', { code: provCode })}</th></tr></thead>
          <tbody>${provRows}</tbody>
        </table>
        <p class="field-help" style="margin-top:10px;">
          ${prov.surtax ? t('methONSurtax', { t1: formatCurrency(prov.surtax.threshold1), t2: formatCurrency(prov.surtax.threshold2) }) : ''}
          ${prov.hasHealthPremium ? t('methONOHP') : ''}
          ${prov.federalAbatement ? t('methQCAbate') : ''}
          ${t('methProvIndex')}
        </p>
      </div>

      <div class="card">
        <div class="card-header">
          <div>
            <div class="card-title">${t('methBenTitle')}</div>
            <div class="card-subtitle">${t('methBenSub')}</div>
          </div>
        </div>
        <table class="ref-table">
          <tbody>
            <tr><td>${t('methCPPMax')}</td><td class="num mono"><strong>${formatCurrency(CPP.maxMonthlyAt65_2026)}${t('perMonth')}</strong></td></tr>
            <tr><td>${t('methCPPAdj')}</td><td class="num mono">${t('methCPPAdjVal')}</td></tr>
            <tr><td>${t('methOASMax')}</td><td class="num mono"><strong>${formatCurrency(OAS.maxMonthly65to74_2026)}</strong> / <strong>${formatCurrency(OAS.maxMonthly75plus_2026)}</strong></td></tr>
            <tr><td>${t('methOASClaw')}</td><td class="num mono"><strong>${t('methOASClawVal', { amt: formatCurrency(OAS.clawbackThreshold) })}</strong></td></tr>
            <tr><td>${t('methTFSALim')}</td><td class="num mono"><strong>${formatCurrency(TFSA_ANNUAL_LIMIT_2026)}${t('perYear')}</strong></td></tr>
            <tr><td>${t('methRRSPLim')}</td><td class="num mono"><strong>${t('methRRSPLimVal', { amt: formatCurrency(RRSP_LIMIT_2026) })}</strong></td></tr>
          </tbody>
        </table>
      </div>

      <div class="card">
        <div class="card-header">
          <div>
            <div class="card-title">${t('methRulesTitle')}</div>
            <div class="card-subtitle">${t('methRulesSub')}</div>
          </div>
        </div>
        <table class="ref-table" style="margin-bottom:10px;">
          <thead><tr><th>${t('methRRIFAgeCol')}</th><th class="num">${t('methRRIFMinCol')}</th></tr></thead>
          <tbody>${rrifRows}</tbody>
        </table>
        <p class="field-help">${t('methRulesBody')}</p>
      </div>

      <div class="card" style="grid-column: 1 / -1;">
        <div class="card-header">
          <div>
            <div class="card-title">${t('methFPTitle')}</div>
            <div class="card-subtitle">${t('methFPSub')}</div>
          </div>
        </div>
        <table class="ref-table" style="margin-bottom:10px;">
          <thead><tr><th>${t('methFPAssetCol')}</th><th class="num">${t('methFPNomCol')}</th><th class="num">${t('methFPRealCol')}</th></tr></thead>
          <tbody>
            <tr><td>${t('methFPInflation')}</td><td class="num mono"><strong>${FP_CANADA_2026.inflation.toFixed(1)}%</strong></td><td class="num mono">–</td></tr>
            <tr><td>${t('methFPCash')}</td><td class="num mono">${FP_CANADA_2026.cash.toFixed(1)}%</td><td class="num mono">${nominalToRealPct(FP_CANADA_2026.cash, FP_CANADA_2026.inflation).toFixed(1)}%</td></tr>
            <tr><td>${t('methFPBonds')}</td><td class="num mono">${FP_CANADA_2026.fixedIncome.toFixed(1)}%</td><td class="num mono">${nominalToRealPct(FP_CANADA_2026.fixedIncome, FP_CANADA_2026.inflation).toFixed(1)}%</td></tr>
            <tr><td>${t('methFPCanEq')}</td><td class="num mono"><strong>${FP_CANADA_2026.canadianEquity.toFixed(1)}%</strong></td><td class="num mono">${nominalToRealPct(FP_CANADA_2026.canadianEquity, FP_CANADA_2026.inflation).toFixed(1)}%</td></tr>
            <tr><td>${t('methFPUSEq')}</td><td class="num mono"><strong>${FP_CANADA_2026.usEquity.toFixed(1)}%</strong></td><td class="num mono">${nominalToRealPct(FP_CANADA_2026.usEquity, FP_CANADA_2026.inflation).toFixed(1)}%</td></tr>
            <tr><td>${t('methFPIntlEq')}</td><td class="num mono"><strong>${FP_CANADA_2026.intlEquity.toFixed(1)}%</strong></td><td class="num mono">${nominalToRealPct(FP_CANADA_2026.intlEquity, FP_CANADA_2026.inflation).toFixed(1)}%</td></tr>
          </tbody>
        </table>
        <p class="field-help">${t('methFPFoot')}</p>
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
    'RRSP_RRIF_WD', 'TFSA_WD', 'NonReg_WD', 'NonReg_To_TFSA', 'Spousal_TFSA_Gift', 'CrossSpouse_NR_Cover', 'Meltdown_Net',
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
      sc(r.nonRegToTFSA),
      sc((r.p1GiftToP2TFSA || 0) + (r.p2GiftToP1TFSA || 0)),
      sc((r.p1CoverSpouseNonReg || 0) + (r.p2CoverSpouseNonReg || 0)),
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
  showToast(t('toastCSV'), 'success');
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

// ─── Decimal-Friendly Inputs (supports Chinese IME 。/．/， & mobile decimal pad) ───
function sanitizeDecimalString(raw, allowNeg = false) {
  // Convert full-width digits and Chinese/full-width decimal punctuation to ASCII
  let s = String(raw || '')
    .replace(/[０-９]/g, ch => String.fromCharCode(ch.charCodeAt(0) - 0xFEE0))
    .replace(/[。．、，,]/g, '.')
    .replace(/[－—]/g, '-');

  let out = '';
  let hasDot = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c >= '0' && c <= '9') {
      out += c;
    } else if (c === '.' && !hasDot) {
      hasDot = true;
      out += '.';
    } else if (c === '-' && allowNeg && out.length === 0) {
      out += '-';
    }
  }
  return out;
}

function initDecimalInputs() {
  document.querySelectorAll('input.decimal-input').forEach(el => {
    const min = el.dataset.min !== undefined ? Number(el.dataset.min) : -Infinity;
    const max = el.dataset.max !== undefined ? Number(el.dataset.max) : Infinity;
    const step = Number(el.dataset.step) || 0.1;
    const allowNeg = min < 0;

    const cleanNow = () => {
      const cleaned = sanitizeDecimalString(el.value, allowNeg);
      if (cleaned !== el.value) {
        const pos = el.selectionStart ?? cleaned.length;
        const delta = el.value.length - cleaned.length;
        el.value = cleaned;
        try { el.setSelectionRange(Math.max(0, pos - delta), Math.max(0, pos - delta)); } catch {}
      }
    };

    el.addEventListener('input', (e) => {
      if (!e.isComposing) cleanNow();
    });

    el.addEventListener('compositionend', () => {
      cleanNow();
      el.dispatchEvent(new Event('input', { bubbles: true }));
    });

    el.addEventListener('blur', () => {
      cleanNow();
      const num = parseFloat(el.value);
      if (Number.isNaN(num)) {
        el.value = String(Math.max(0, min === -Infinity ? 0 : min));
      } else {
        const clamped = Math.max(min, Math.min(max, num));
        el.value = String(Math.round(clamped * 1000) / 1000);
      }
      el.dispatchEvent(new Event('change', { bubbles: true }));
    });

    el.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
        e.preventDefault();
        const cur = parseFloat(el.value) || 0;
        const next = cur + (e.key === 'ArrowUp' ? step : -step);
        const clamped = Math.max(min, Math.min(max, Math.round(next * 100) / 100));
        el.value = String(clamped);
        el.dispatchEvent(new Event('input', { bubbles: true }));
      }
    });
  });
}

// ─── Contextual Help Tooltips (?) ─────────────────────────────────────────────
function initTooltips() {
  const tipEl = document.getElementById('global-tooltip');
  if (!tipEl) return;

  let activeBtn = null;
  let pinnedByClick = false;

  const positionTooltip = (btn) => {
    const rect = btn.getBoundingClientRect();
    tipEl.style.left = '0px';
    tipEl.style.top = '0px';
    const tw = tipEl.offsetWidth || 260;
    const th = tipEl.offsetHeight || 60;
    const pad = 10;

    let left = rect.left + rect.width / 2 - tw / 2;
    left = Math.max(pad, Math.min(left, window.innerWidth - tw - pad));

    let top = rect.top - th - 8;
    if (top < pad) {
      top = rect.bottom + 8;
    }
    if (top + th > window.innerHeight - pad) {
      top = Math.max(pad, window.innerHeight - th - pad);
    }

    tipEl.style.left = `${Math.round(left)}px`;
    tipEl.style.top = `${Math.round(top)}px`;
  };

  const showTip = (btn) => {
    const key = btn?.dataset?.tip;
    if (!key) return;
    const text = t(key);
    if (!text) return;
    activeBtn = btn;
    tipEl.textContent = text;
    positionTooltip(btn);
    tipEl.classList.add('visible');
  };

  const hideTip = () => {
    activeBtn = null;
    pinnedByClick = false;
    tipEl.classList.remove('visible');
  };

  document.addEventListener('mouseover', (e) => {
    const btn = e.target.closest('.info-tip[data-tip]');
    if (btn && activeBtn !== btn) {
      pinnedByClick = false;
      showTip(btn);
    }
  });

  document.addEventListener('mouseout', (e) => {
    const btn = e.target.closest('.info-tip[data-tip]');
    if (btn && btn === activeBtn && !pinnedByClick) {
      const related = e.relatedTarget;
      if (!related || !btn.contains(related)) hideTip();
    }
  });

  document.addEventListener('focusin', (e) => {
    const btn = e.target.closest('.info-tip[data-tip]');
    if (btn) showTip(btn);
  });

  document.addEventListener('focusout', (e) => {
    const btn = e.target.closest('.info-tip[data-tip]');
    if (btn && btn === activeBtn && !pinnedByClick) hideTip();
  });

  document.addEventListener('click', (e) => {
    const btn = e.target.closest('.info-tip[data-tip]');
    if (btn) {
      e.preventDefault();
      e.stopPropagation();
      if (activeBtn === btn && pinnedByClick) {
        hideTip();
      } else {
        pinnedByClick = true;
        showTip(btn);
      }
      return;
    }
    if (activeBtn) hideTip();
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && activeBtn) hideTip();
  });

  window.addEventListener('scroll', () => {
    if (activeBtn) hideTip();
  }, true);

  window.addEventListener('resize', () => {
    if (activeBtn) positionTooltip(activeBtn);
  });
}
