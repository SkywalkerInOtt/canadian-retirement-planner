/**
 * Charts Module — Interactive Bilingual Chart.js Visualizations (v2)
 */

import { t } from './i18n.js?v=2.15';

let charts = {};

function getThemeColors() {
  const isDark = document.documentElement.getAttribute('data-theme') === 'dark';
  return {
    text: isDark ? '#cbd5e1' : '#334155',
    muted: isDark ? '#94a3b8' : '#64748b',
    grid: isDark ? 'rgba(148, 163, 184, 0.10)' : 'rgba(15, 23, 42, 0.06)',
    tooltipBg: isDark ? 'rgba(15, 23, 42, 0.96)' : 'rgba(255, 255, 255, 0.98)',
    tooltipTitle: isDark ? '#f8fafc' : '#0f172a',
    tooltipBody: isDark ? '#cbd5e1' : '#334155',
    tooltipBorder: isDark ? 'rgba(148, 163, 184, 0.25)' : 'rgba(15, 23, 42, 0.12)',
    milestoneLine: isDark ? 'rgba(148, 163, 184, 0.45)' : 'rgba(71, 85, 105, 0.35)',
    milestoneBg: isDark ? 'rgba(30, 41, 59, 0.92)' : 'rgba(241, 245, 249, 0.95)',
    milestoneText: isDark ? '#e2e8f0' : '#334155',
  };
}

function scaleVal(val, row, useReal) {
  if (!val) return 0;
  return useReal ? Math.round(val / (row.inflationFactor || 1)) : Math.round(val);
}

function scaleStock(val, row, useReal) {
  if (!val) return 0;
  return useReal ? Math.round(val / (row.endInflationFactor || row.inflationFactor || 1)) : Math.round(val);
}

function formatAxisDollar(v) {
  const abs = Math.abs(v);
  const sign = v < 0 ? '-' : '';
  if (abs >= 1_000_000) return `${sign}$${(abs / 1_000_000).toFixed(1)}M`;
  if (abs >= 1_000) return `${sign}$${Math.round(abs / 1_000)}K`;
  return `${sign}$${Math.round(abs)}`;
}

function createMilestonePlugin(milestones, theme) {
  return {
    id: 'milestoneLines',
    afterDatasetsDraw(chart) {
      if (!milestones || milestones.length === 0) return;
      const { ctx, chartArea, scales } = chart;
      if (!chartArea || !scales.x) return;

      ctx.save();
      const byIndex = new Map();
      for (const m of milestones) {
        if (m.index < 0 || m.index >= chart.data.labels.length) continue;
        if (!byIndex.has(m.index)) byIndex.set(m.index, []);
        byIndex.get(m.index).push(m.label);
      }

      const placedBoxes = []; // { left, right, row }
      const sortedEntries = Array.from(byIndex.entries()).sort((a, b) => a[0] - b[0]);

      sortedEntries.forEach(([idx, labels]) => {
        const x = scales.x.getPixelForValue(idx);
        if (x < chartArea.left || x > chartArea.right) return;

        ctx.beginPath();
        ctx.setLineDash([4, 4]);
        ctx.strokeStyle = theme.milestoneLine;
        ctx.lineWidth = 1.2;
        ctx.moveTo(x, chartArea.top);
        ctx.lineTo(x, chartArea.bottom);
        ctx.stroke();
        ctx.setLineDash([]);

        const text = labels.join(' · ');
        ctx.font = '600 10px Inter, system-ui, sans-serif';
        const textWidth = ctx.measureText(text).width;
        const padX = 6;
        const boxW = textWidth + padX * 2;
        const boxH = 18;
        let boxX = x - boxW / 2;
        boxX = Math.max(chartArea.left + 2, Math.min(chartArea.right - boxW - 2, boxX));

        // Pick the lowest row (0, 1, 2) without horizontal overlap
        let row = 0;
        while (row < 3 && placedBoxes.some(b => b.row === row && !(boxX + boxW + 4 < b.left || boxX > b.right + 4))) {
          row++;
        }
        placedBoxes.push({ left: boxX, right: boxX + boxW, row });
        const boxY = chartArea.top + 4 + row * (boxH + 4);

        ctx.fillStyle = theme.milestoneBg;
        ctx.strokeStyle = theme.milestoneLine;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.roundRect(boxX, boxY, boxW, boxH, 4);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = theme.milestoneText;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(text, boxX + boxW / 2, boxY + boxH / 2 + 0.5);
      });
      ctx.restore();
    },
  };
}

function extractMilestones(yearByYear, planData) {
  const milestones = [];
  const p1RetAge = planData?.person1?.retirementAge || 65;
  const p2RetAge = planData?.person2?.retirementAge || 65;
  const hasSpouse = Boolean(planData?.settings?.hasSpouse && planData?.person2?.dateOfBirth);
  const p1CppAge = planData?.person1?.cppStartAge || 65;
  const p1OasAge = planData?.person1?.oasStartAge || 65;

  const findAgeIdx = (age) => yearByYear.findIndex(y => y.person1Age === age);
  const retIdx = findAgeIdx(p1RetAge);
  const p2RetIdx = hasSpouse ? yearByYear.findIndex(y => y.person2Age === p2RetAge) : -1;

  if (retIdx > 0) {
    milestones.push({ index: retIdx, label: (hasSpouse && p2RetIdx !== retIdx) ? t('msP1Retire', { age: p1RetAge }) : t('msRetire', { age: p1RetAge }) });
  }
  if (hasSpouse && p2RetIdx > 0 && p2RetIdx !== retIdx) {
    milestones.push({ index: p2RetIdx, label: t('msP2Retire', { age: p2RetAge }) });
  }

  const cppIdx = findAgeIdx(p1CppAge);
  if (cppIdx >= 0 && (planData?.person1?.cppPercentOfMax ?? 60) > 0) {
    milestones.push({ index: cppIdx, label: t('msCPP', { age: p1CppAge }) });
  }

  const oasIdx = findAgeIdx(p1OasAge);
  if (oasIdx >= 0 && (planData?.person1?.oasYearsInCanada ?? 40) >= 10) {
    milestones.push({ index: oasIdx, label: t('msOAS', { age: p1OasAge }) });
  }

  const rrifIdx = yearByYear.findIndex(y => y.person1CalendarAge === 72);
  const rrifFallback = rrifIdx >= 0 ? rrifIdx : findAgeIdx(72);
  if (rrifFallback >= 0) milestones.push({ index: rrifFallback, label: t('msRRIF') });

  return milestones;
}

export function renderPrimaryChart(yearByYear, options = {}) {
  const {
    mode = 'networth',
    useReal = true,
    baseline = null,
    planData = null,
    onSelectYear = null,
  } = options;

  const canvas = document.getElementById('chart-primary');
  if (!canvas || !yearByYear || yearByYear.length === 0) return;

  if (charts.primary) charts.primary.destroy();

  const theme = getThemeColors();
  const labels = yearByYear.map(d => `${d.year} (${d.person1Age})`);
  const milestones = extractMilestones(yearByYear, planData);
  const milestonePlugin = createMilestonePlugin(milestones, theme);

  const onClick = (evt, elements) => {
    if (!onSelectYear) return;
    if (elements && elements.length > 0) {
      const idx = elements[0].index;
      if (yearByYear[idx]) onSelectYear(yearByYear[idx].year);
    }
  };

  if (mode === 'networth') {
    const datasets = [
      {
        label: t('dsRRSP'),
        data: yearByYear.map(d => scaleStock(d.person1RRSP + d.person1RRIF + d.person2RRSP + d.person2RRIF, d, useReal)),
        backgroundColor: 'rgba(99, 102, 241, 0.28)',
        borderColor: '#6366f1',
        borderWidth: 2,
        fill: true,
        tension: 0.25,
        pointRadius: 0,
        pointHoverRadius: 5,
        stack: 'nw',
      },
      {
        label: t('dsTFSA'),
        data: yearByYear.map(d => scaleStock(d.person1TFSA + d.person2TFSA, d, useReal)),
        backgroundColor: 'rgba(16, 185, 129, 0.30)',
        borderColor: '#10b981',
        borderWidth: 2,
        fill: true,
        tension: 0.25,
        pointRadius: 0,
        pointHoverRadius: 5,
        stack: 'nw',
      },
      {
        label: t('dsNonReg'),
        data: yearByYear.map(d => scaleStock(d.person1NonReg + d.person2NonReg, d, useReal)),
        backgroundColor: 'rgba(245, 158, 11, 0.28)',
        borderColor: '#f59e0b',
        borderWidth: 2,
        fill: true,
        tension: 0.25,
        pointRadius: 0,
        pointHoverRadius: 5,
        stack: 'nw',
      },
    ];

    if (yearByYear.some(d => d.propertyEquity > 0)) {
      datasets.push({
        label: t('dsProperty'),
        data: yearByYear.map(d => scaleStock(d.propertyEquity, d, useReal)),
        backgroundColor: 'rgba(236, 72, 153, 0.24)',
        borderColor: '#ec4899',
        borderWidth: 2,
        fill: true,
        tension: 0.25,
        pointRadius: 0,
        pointHoverRadius: 5,
        stack: 'nw',
      });
    }

    if (baseline && baseline.yearByYear) {
      const baseByYear = new Map(baseline.yearByYear.map(y => [y.year, y]));
      datasets.push({
        label: t('dsBaseline'),
        data: yearByYear.map(d => {
          const b = baseByYear.get(d.year);
          return b ? scaleStock(b.totalNetWorth, b, useReal) : null;
        }),
        borderColor: '#64748b',
        borderDash: [6, 4],
        borderWidth: 2.5,
        fill: false,
        tension: 0.25,
        pointRadius: 0,
        pointHoverRadius: 5,
        stack: 'baseline',
      });
    }

    charts.primary = new Chart(canvas, {
      type: 'line',
      data: { labels, datasets },
      plugins: [milestonePlugin],
      options: buildCommonOptions(theme, { stackedY: true, onClick, footerTotal: true }),
    });
    return;
  }

  if (mode === 'income') {
    const datasets = [
      {
        label: t('dsEmployment'),
        data: yearByYear.map(d => scaleVal(d.person1Employment + d.person2Employment, d, useReal)),
        backgroundColor: '#3b82f6',
        borderRadius: 2,
        stack: 'inc',
      },
      {
        label: t('dsCPP'),
        data: yearByYear.map(d => scaleVal(d.person1CPP + d.person2CPP, d, useReal)),
        backgroundColor: '#06b6d4',
        borderRadius: 2,
        stack: 'inc',
      },
      {
        label: t('dsOAS'),
        data: yearByYear.map(d => scaleVal(d.person1OAS + d.person2OAS, d, useReal)),
        backgroundColor: '#14b8a6',
        borderRadius: 2,
        stack: 'inc',
      },
      {
        label: t('dsRRSP'),
        data: yearByYear.map(d => scaleVal(
          d.person1RRSPWithdrawal + d.person1RRIFWithdrawal + d.person2RRSPWithdrawal + d.person2RRIFWithdrawal, d, useReal
        )),
        backgroundColor: '#6366f1',
        borderRadius: 2,
        stack: 'inc',
      },
      {
        label: t('dsNonReg'),
        data: yearByYear.map(d => scaleVal(d.person1NonRegWithdrawal + d.person2NonRegWithdrawal, d, useReal)),
        backgroundColor: '#f59e0b',
        borderRadius: 2,
        stack: 'inc',
      },
      {
        label: t('dsTFSA'),
        data: yearByYear.map(d => scaleVal(d.person1TFSAWithdrawal + d.person2TFSAWithdrawal, d, useReal)),
        backgroundColor: '#10b981',
        borderRadius: 2,
        stack: 'inc',
      },
    ];

    if (yearByYear.some(d => d.rentalNetIncome !== 0)) {
      datasets.push({
        label: t('dsRental'),
        data: yearByYear.map(d => scaleVal(d.rentalNetIncome, d, useReal)),
        backgroundColor: '#ec4899',
        borderRadius: 2,
        stack: 'inc',
      });
    }
    if (yearByYear.some(d => d.otherIncome > 0)) {
      datasets.push({
        label: t('dsOther'),
        data: yearByYear.map(d => scaleVal(d.otherIncome, d, useReal)),
        backgroundColor: '#8b5cf6',
        borderRadius: 2,
        stack: 'inc',
      });
    }

    datasets.push({
      type: 'line',
      label: t('dsTargetSpend'),
      data: yearByYear.map(d => d.anyRetired ? scaleVal(d.targetSpending, d, useReal) : null),
      borderColor: '#e11d48',
      borderDash: [6, 4],
      borderWidth: 2.2,
      pointRadius: 0,
      pointHoverRadius: 5,
      fill: false,
      order: 0,
    });

    charts.primary = new Chart(canvas, {
      type: 'bar',
      data: { labels, datasets },
      plugins: [milestonePlugin],
      options: buildCommonOptions(theme, { stackedX: true, stackedY: true, onClick }),
    });
    return;
  }

  // mode === 'taxes'
  const datasets = [
    {
      label: t('dsIncomeTax'),
      data: yearByYear.map(d => scaleVal(d.householdTax - (d.person1OASClawback + d.person2OASClawback), d, useReal)),
      backgroundColor: 'rgba(239, 68, 68, 0.72)',
      borderRadius: 3,
      stack: 'tax',
      yAxisID: 'y',
    },
    {
      label: t('dsOASClawback'),
      data: yearByYear.map(d => scaleVal(d.person1OASClawback + d.person2OASClawback, d, useReal)),
      backgroundColor: '#be123c',
      borderRadius: 3,
      stack: 'tax',
      yAxisID: 'y',
    },
    {
      type: 'line',
      label: t('dsEffRate'),
      data: yearByYear.map(d => Math.round((d.householdEffectiveRate ?? (d.householdPreTaxIncome > 0 ? d.householdTax / d.householdPreTaxIncome : 0)) * 1000) / 10),
      borderColor: '#2563eb',
      borderWidth: 2.2,
      tension: 0.25,
      pointRadius: 0,
      pointHoverRadius: 5,
      fill: false,
      yAxisID: 'y1',
    },
  ];

  charts.primary = new Chart(canvas, {
    type: 'bar',
    data: { labels, datasets },
    plugins: [milestonePlugin],
    options: {
      ...buildCommonOptions(theme, { stackedX: true, stackedY: true, onClick }),
      scales: {
        x: {
          stacked: true,
          ticks: { color: theme.muted, font: { family: 'Inter', size: 11 }, maxTicksLimit: 12 },
          grid: { display: false },
        },
        y: {
          stacked: true,
          position: 'left',
          ticks: { color: theme.muted, font: { family: 'Inter', size: 11 }, callback: formatAxisDollar },
          grid: { color: theme.grid },
        },
        y1: {
          position: 'right',
          min: 0,
          max: 60,
          ticks: { color: '#2563eb', font: { family: 'Inter', size: 11 }, callback: v => `${v}%` },
          grid: { drawOnChartArea: false },
        },
      },
      plugins: {
        legend: {
          position: 'top',
          align: 'start',
          labels: { color: theme.text, font: { family: 'Inter', size: 11.5 }, usePointStyle: true, boxWidth: 8, padding: 14 },
        },
        tooltip: {
          backgroundColor: theme.tooltipBg,
          titleColor: theme.tooltipTitle,
          bodyColor: theme.tooltipBody,
          borderColor: theme.tooltipBorder,
          borderWidth: 1,
          padding: 12,
          callbacks: {
            label: (ctx) => ctx.dataset.yAxisID === 'y1'
              ? `${ctx.dataset.label}: ${ctx.parsed.y}%`
              : `${ctx.dataset.label}: $${(ctx.parsed.y || 0).toLocaleString()}`,
            footer: () => t('ttClickAudit'),
          },
        },
      },
    },
  });
}

export function renderCashFlowChart(yearByYear, options = {}) {
  const { useReal = true, onSelectYear = null } = options;
  const canvas = document.getElementById('chart-cashflow');
  if (!canvas || !yearByYear || yearByYear.length === 0) return;

  if (charts.cashflow) charts.cashflow.destroy();

  const retYears = yearByYear.filter(d => d.anyRetired);
  const rows = retYears.length > 0 ? retYears : yearByYear;
  const theme = getThemeColors();
  const labels = rows.map(d => `${d.year} (${d.person1Age})`);

  charts.cashflow = new Chart(canvas, {
    type: 'line',
    data: {
      labels,
      datasets: [
        {
          label: t('dsNetSpendable'),
          data: rows.map(d => scaleVal(d.netSpendable, d, useReal)),
          borderColor: '#10b981',
          backgroundColor: 'rgba(16, 185, 129, 0.12)',
          borderWidth: 2.5,
          fill: true,
          tension: 0.2,
          pointRadius: 0,
          pointHoverRadius: 5,
        },
        {
          label: t('dsTargetLine'),
          data: rows.map(d => scaleVal(d.targetSpending, d, useReal)),
          borderColor: '#e11d48',
          borderDash: [6, 4],
          borderWidth: 2,
          fill: false,
          tension: 0.2,
          pointRadius: 0,
          pointHoverRadius: 5,
        },
      ],
    },
    options: buildCommonOptions(theme, {
      stackedY: false,
      onClick: (evt, elements) => {
        if (onSelectYear && elements?.length > 0) {
          const row = rows[elements[0].index];
          if (row) onSelectYear(row.year);
        }
      },
    }),
  });
}

function buildCommonOptions(theme, { stackedX = false, stackedY = false, onClick = null, footerTotal = false } = {}) {
  return {
    responsive: true,
    maintainAspectRatio: false,
    interaction: { mode: 'index', intersect: false },
    onClick,
    onHover: (evt, elements) => {
      if (evt.native && evt.native.target) {
        evt.native.target.style.cursor = elements.length > 0 ? 'pointer' : 'default';
      }
    },
    plugins: {
      legend: {
        position: 'top',
        align: 'start',
        labels: {
          color: theme.text,
          font: { family: 'Inter, system-ui, sans-serif', size: 11.5 },
          usePointStyle: true,
          boxWidth: 8,
          padding: 14,
        },
      },
      tooltip: {
        backgroundColor: theme.tooltipBg,
        titleColor: theme.tooltipTitle,
        bodyColor: theme.tooltipBody,
        borderColor: theme.tooltipBorder,
        borderWidth: 1,
        padding: 12,
        callbacks: {
          label: (ctx) => `${ctx.dataset.label}: $${(ctx.parsed.y || 0).toLocaleString()}`,
          footer: footerTotal
            ? (items) => {
                const nwItems = items.filter(i => i.dataset.stack === 'nw');
                const sum = nwItems.reduce((s, i) => s + (i.parsed.y || 0), 0);
                return t('ttTotalNW', { val: `$${sum.toLocaleString()}` });
              }
            : () => t('ttClickAudit'),
        },
      },
    },
    scales: {
      x: {
        stacked: stackedX,
        ticks: { color: theme.muted, font: { family: 'Inter', size: 11 }, maxTicksLimit: 12 },
        grid: { display: false },
      },
      y: {
        stacked: stackedY,
        beginAtZero: true,
        ticks: { color: theme.muted, font: { family: 'Inter', size: 11 }, callback: formatAxisDollar },
        grid: { color: theme.grid },
      },
    },
  };
}

export function destroyAllCharts() {
  for (const key of Object.keys(charts)) {
    if (charts[key]) {
      charts[key].destroy();
      delete charts[key];
    }
  }
}
