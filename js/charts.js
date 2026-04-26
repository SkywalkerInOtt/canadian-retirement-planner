/**
 * Charts Module — Chart.js Visualizations
 * Renders interactive financial charts for the retirement dashboard.
 */

let charts = {};

/**
 * Initialize or update all charts with projection data.
 * @param {object[]} yearByYear — Year-by-year projection data
 * @param {object} summary — Summary statistics
 */
export function renderAllCharts(yearByYear, summary) {
  if (!yearByYear || yearByYear.length === 0) return;

  renderNetWorthChart(yearByYear);
  renderIncomeSourcesChart(yearByYear);
  renderTaxBreakdownChart(yearByYear);
  renderIncomeVsSpendingChart(yearByYear);
}

/**
 * Net Worth Over Time — stacked area chart.
 */
function renderNetWorthChart(data) {
  const ctx = document.getElementById('chart-net-worth');
  if (!ctx) return;

  if (charts.netWorth) charts.netWorth.destroy();

  const labels = data.map(d => d.year);

  charts.netWorth = new Chart(ctx, {
    type: 'line',
    data: {
      labels,
      datasets: [
        {
          label: 'RRSP/RRIF',
          data: data.map(d => d.person1RRSP + d.person1RRIF + d.person2RRSP + d.person2RRIF),
          backgroundColor: 'rgba(99, 102, 241, 0.3)',
          borderColor: 'rgba(99, 102, 241, 1)',
          borderWidth: 2,
          fill: true,
          tension: 0.3,
          pointRadius: 0,
          pointHitRadius: 10,
        },
        {
          label: 'TFSA',
          data: data.map(d => d.person1TFSA + d.person2TFSA),
          backgroundColor: 'rgba(16, 185, 129, 0.3)',
          borderColor: 'rgba(16, 185, 129, 1)',
          borderWidth: 2,
          fill: true,
          tension: 0.3,
          pointRadius: 0,
          pointHitRadius: 10,
        },
        {
          label: 'Non-Registered',
          data: data.map(d => d.person1NonReg + d.person2NonReg),
          backgroundColor: 'rgba(245, 158, 11, 0.3)',
          borderColor: 'rgba(245, 158, 11, 1)',
          borderWidth: 2,
          fill: true,
          tension: 0.3,
          pointRadius: 0,
          pointHitRadius: 10,
        },
        {
          label: 'Property Equity',
          data: data.map(d => d.propertyEquity),
          backgroundColor: 'rgba(236, 72, 153, 0.3)',
          borderColor: 'rgba(236, 72, 153, 1)',
          borderWidth: 2,
          fill: true,
          tension: 0.3,
          pointRadius: 0,
          pointHitRadius: 10,
        },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      interaction: { mode: 'index', intersect: false },
      plugins: {
        legend: {
          position: 'top',
          labels: { color: '#cbd5e1', font: { family: 'Inter', size: 12 }, usePointStyle: true, padding: 16, },
        },
        tooltip: {
          backgroundColor: 'rgba(15, 23, 42, 0.95)',
          titleColor: '#f1f5f9',
          bodyColor: '#cbd5e1',
          borderColor: 'rgba(99, 102, 241, 0.3)',
          borderWidth: 1,
          padding: 12,
          callbacks: {
            label: (ctx) => `${ctx.dataset.label}: $${ctx.parsed.y?.toLocaleString() || 0}`,
          },
        },
      },
      scales: {
        x: {
          ticks: { color: '#94a3b8', font: { family: 'Inter' }, maxTicksLimit: 15 },
          grid: { color: 'rgba(148, 163, 184, 0.08)' },
        },
        y: {
          stacked: true,
          ticks: {
            color: '#94a3b8',
            font: { family: 'Inter' },
            callback: (v) => '$' + (v >= 1000000 ? (v / 1000000).toFixed(1) + 'M' : (v / 1000).toFixed(0) + 'K'),
          },
          grid: { color: 'rgba(148, 163, 184, 0.08)' },
        },
      },
    },
  });
}

/**
 * Income Sources by Year — stacked bar chart (retirement years only).
 */
function renderIncomeSourcesChart(data) {
  const ctx = document.getElementById('chart-income-sources');
  if (!ctx) return;

  if (charts.incomeSources) charts.incomeSources.destroy();

  // Show every year but limit ticks
  const labels = data.map(d => d.year);

  charts.incomeSources = new Chart(ctx, {
    type: 'bar',
    data: {
      labels,
      datasets: [
        {
          label: 'Employment',
          data: data.map(d => d.person1Employment + d.person2Employment),
          backgroundColor: 'rgba(59, 130, 246, 0.8)',
          borderRadius: 2,
        },
        {
          label: 'CPP',
          data: data.map(d => d.person1CPP + d.person2CPP),
          backgroundColor: 'rgba(16, 185, 129, 0.8)',
          borderRadius: 2,
        },
        {
          label: 'OAS',
          data: data.map(d => d.person1OAS + d.person2OAS),
          backgroundColor: 'rgba(34, 197, 94, 0.8)',
          borderRadius: 2,
        },
        {
          label: 'RRSP/RRIF',
          data: data.map(d => d.person1RRSPWithdrawal + d.person1RRIFWithdrawal + d.person2RRIFWithdrawal),
          backgroundColor: 'rgba(99, 102, 241, 0.8)',
          borderRadius: 2,
        },
        {
          label: 'TFSA',
          data: data.map(d => d.person1TFSAWithdrawal + d.person2TFSAWithdrawal),
          backgroundColor: 'rgba(168, 85, 247, 0.8)',
          borderRadius: 2,
        },
        {
          label: 'Non-Registered',
          data: data.map(d => d.person1NonRegWithdrawal),
          backgroundColor: 'rgba(245, 158, 11, 0.8)',
          borderRadius: 2,
        },
        {
          label: 'Rental',
          data: data.map(d => d.rentalNetIncome),
          backgroundColor: 'rgba(236, 72, 153, 0.8)',
          borderRadius: 2,
        },
        {
          label: 'Other',
          data: data.map(d => d.otherIncome),
          backgroundColor: 'rgba(148, 163, 184, 0.8)',
          borderRadius: 2,
        },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      interaction: { mode: 'index', intersect: false },
      plugins: {
        legend: {
          position: 'top',
          labels: { color: '#cbd5e1', font: { family: 'Inter', size: 11 }, usePointStyle: true, padding: 12 },
        },
        tooltip: {
          backgroundColor: 'rgba(15, 23, 42, 0.95)',
          titleColor: '#f1f5f9',
          bodyColor: '#cbd5e1',
          borderColor: 'rgba(99, 102, 241, 0.3)',
          borderWidth: 1,
          padding: 12,
          callbacks: {
            label: (ctx) => `${ctx.dataset.label}: $${ctx.parsed.y?.toLocaleString() || 0}`,
          },
        },
      },
      scales: {
        x: {
          stacked: true,
          ticks: { color: '#94a3b8', font: { family: 'Inter' }, maxTicksLimit: 15 },
          grid: { color: 'rgba(148, 163, 184, 0.08)' },
        },
        y: {
          stacked: true,
          ticks: {
            color: '#94a3b8',
            font: { family: 'Inter' },
            callback: (v) => '$' + (v / 1000).toFixed(0) + 'K',
          },
          grid: { color: 'rgba(148, 163, 184, 0.08)' },
        },
      },
    },
  });
}

/**
 * Tax Breakdown — donut chart for a specific year (retirement year).
 */
function renderTaxBreakdownChart(data) {
  const ctx = document.getElementById('chart-tax-breakdown');
  if (!ctx) return;

  if (charts.taxBreakdown) charts.taxBreakdown.destroy();

  // Use the first full retirement year
  const retYear = data.find(d => d.person1Retired) || data[0];

  const afterTax = Math.max(0, retYear.householdAfterTaxIncome);
  const tax = retYear.householdTax;

  charts.taxBreakdown = new Chart(ctx, {
    type: 'doughnut',
    data: {
      labels: ['After-Tax Income', 'Tax Paid'],
      datasets: [{
        data: [afterTax, tax],
        backgroundColor: [
          'rgba(16, 185, 129, 0.8)',
          'rgba(239, 68, 68, 0.8)',
        ],
        borderColor: [
          'rgba(16, 185, 129, 1)',
          'rgba(239, 68, 68, 1)',
        ],
        borderWidth: 2,
        hoverOffset: 10,
      }],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      cutout: '65%',
      plugins: {
        legend: {
          position: 'bottom',
          labels: { color: '#cbd5e1', font: { family: 'Inter', size: 12 }, usePointStyle: true, padding: 16 },
        },
        tooltip: {
          backgroundColor: 'rgba(15, 23, 42, 0.95)',
          titleColor: '#f1f5f9',
          bodyColor: '#cbd5e1',
          callbacks: {
            label: (ctx) => `${ctx.label}: $${ctx.parsed?.toLocaleString() || 0}`,
          },
        },
      },
    },
  });
}

/**
 * After-Tax Income vs Spending Target — line chart with surplus/deficit.
 */
function renderIncomeVsSpendingChart(data) {
  const ctx = document.getElementById('chart-income-vs-spending');
  if (!ctx) return;

  if (charts.incomeVsSpending) charts.incomeVsSpending.destroy();

  const labels = data.map(d => d.year);

  charts.incomeVsSpending = new Chart(ctx, {
    type: 'line',
    data: {
      labels,
      datasets: [
        {
          label: 'After-Tax Income',
          data: data.map(d => d.householdAfterTaxIncome),
          borderColor: 'rgba(16, 185, 129, 1)',
          backgroundColor: 'rgba(16, 185, 129, 0.1)',
          borderWidth: 2.5,
          fill: false,
          tension: 0.3,
          pointRadius: 0,
          pointHitRadius: 10,
        },
        {
          label: 'Target Spending',
          data: data.map(d => d.targetSpending),
          borderColor: 'rgba(239, 68, 68, 0.8)',
          borderDash: [8, 4],
          borderWidth: 2,
          fill: false,
          tension: 0.3,
          pointRadius: 0,
          pointHitRadius: 10,
        },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      interaction: { mode: 'index', intersect: false },
      plugins: {
        legend: {
          position: 'top',
          labels: { color: '#cbd5e1', font: { family: 'Inter', size: 12 }, usePointStyle: true, padding: 16 },
        },
        tooltip: {
          backgroundColor: 'rgba(15, 23, 42, 0.95)',
          titleColor: '#f1f5f9',
          bodyColor: '#cbd5e1',
          borderColor: 'rgba(99, 102, 241, 0.3)',
          borderWidth: 1,
          padding: 12,
          callbacks: {
            label: (ctx) => `${ctx.dataset.label}: $${ctx.parsed.y?.toLocaleString() || 0}`,
          },
        },
      },
      scales: {
        x: {
          ticks: { color: '#94a3b8', font: { family: 'Inter' }, maxTicksLimit: 15 },
          grid: { color: 'rgba(148, 163, 184, 0.08)' },
        },
        y: {
          ticks: {
            color: '#94a3b8',
            font: { family: 'Inter' },
            callback: (v) => '$' + (v / 1000).toFixed(0) + 'K',
          },
          grid: { color: 'rgba(148, 163, 184, 0.08)' },
        },
      },
    },
  });
}

/**
 * Destroy all charts (cleanup).
 */
export function destroyAllCharts() {
  for (const key of Object.keys(charts)) {
    if (charts[key]) {
      charts[key].destroy();
      delete charts[key];
    }
  }
}
