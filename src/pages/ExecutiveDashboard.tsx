import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Clock,
  DollarSign,
  FilterX,
  RefreshCw,
  Smile,
  Sparkles,
  TrendingDown,
  UserMinus,
  Users,
} from 'lucide-react';
import type { Data, Layout } from 'plotly.js';
import { KpiCard } from '../components/KpiCard';
import { PlotlyChart } from '../components/PlotlyChart';
import type {
  DashboardFilters,
  EmployeePrediction,
  ParsedDataset,
} from '../types/workforce';
import {
  average,
  computeCorrelationMatrix,
  computeDepartmentBreakdown,
  computeExecutiveKPIs,
  computeHistoricalTrends,
  filterRecords,
  formatCAD,
  getEligibleHistorical,
} from '../utils/analytics';

interface ExecutiveInsightResponse {
  headline: string;
  executiveSummary: string;
  keyFindings: string[];
  supportiveRecommendations: string[];
  methodologyCaveat: string;
}

interface ExecutiveDashboardProps {
  dataset: ParsedDataset;
  predictions: EmployeePrediction[];
  filters: DashboardFilters;
  onFiltersChange: (next: DashboardFilters) => void;
  isDark: boolean;
}

export function ExecutiveDashboard({
  dataset,
  predictions,
  filters,
  onFiltersChange,
  isDark,
}: ExecutiveDashboardProps) {
  const [aiInsight, setAiInsight] = useState<ExecutiveInsightResponse | null>(null);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);

  const filterOptions = useMemo(() => {
    const all = [...dataset.current, ...dataset.historical, ...dataset.recentExits];
    return {
      departments: Array.from(new Set(all.map((r) => r.Department))).sort(),
      jobRoles: Array.from(new Set(all.map((r) => r.Job_Role))).sort(),
      locations: Array.from(new Set(all.map((r) => r.Work_Location))).sort(),
      shifts: Array.from(new Set(all.map((r) => r.Shift_Pattern))).sort(),
    };
  }, [dataset]);

  const filteredCurrent = useMemo(
    () => filterRecords(dataset.current, filters),
    [dataset.current, filters]
  );

  const filteredRecent = useMemo(
    () => filterRecords(dataset.recentExits, filters),
    [dataset.recentExits, filters]
  );

  const filteredEligibleHist = useMemo(() => {
    const filteredHist = filterRecords(dataset.historical, filters);
    return getEligibleHistorical(filteredHist, dataset.referenceDate, 90);
  }, [dataset.historical, dataset.referenceDate, filters]);

  const filteredPredictions = useMemo(() => {
    const ids = new Set(filteredCurrent.map((e) => e.Employee_ID));
    return predictions.filter((p) => ids.has(p.employee.Employee_ID));
  }, [predictions, filteredCurrent]);

  const kpis = useMemo(
    () => computeExecutiveKPIs(dataset, filters, filteredPredictions),
    [dataset, filters, filteredPredictions]
  );

  const trends = useMemo(
    () => computeHistoricalTrends(filteredEligibleHist),
    [filteredEligibleHist]
  );

  const deptBreakdown = useMemo(
    () => computeDepartmentBreakdown(filteredCurrent, filteredEligibleHist),
    [filteredCurrent, filteredEligibleHist]
  );

  const correlation = useMemo(
    () => computeCorrelationMatrix(filteredEligibleHist),
    [filteredEligibleHist]
  );

  const hasActiveFilters =
    filters.department !== 'All' ||
    filters.jobRole !== 'All' ||
    filters.workLocation !== 'All' ||
    filters.shiftPattern !== 'All';

  const fetchExecutiveInsight = useCallback(async () => {
    setAiLoading(true);
    setAiError(null);
    try {
      const topCorrelations = correlation.labels
        .slice(1)
        .map((label, idx) => ({
          variable: label,
          pearsonRWithAttrition: correlation.matrix[0]?.[idx + 1] ?? 0,
        }))
        .sort((a, b) => Math.abs(b.pearsonRWithAttrition) - Math.abs(a.pearsonRWithAttrition))
        .slice(0, 5);

      const response = await fetch('/api/insights/executive', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          filters,
          kpis: {
            activeEmployees: kpis.activeEmployees,
            recentResignations: kpis.recentResignations,
            historical90dAttritionRatePct: Number((kpis.historicalAttritionRate * 100).toFixed(1)),
            eligibleHistoricalCount: kpis.eligibleHistoricalCount,
            avgSatisfaction: Number(kpis.avgSatisfaction.toFixed(2)),
            avgOvertimeHours: Number(kpis.avgOvertimeHours.toFixed(1)),
            expectedDepartures90d: Number(kpis.expectedDepartures90d.toFixed(1)),
            expectedReplacementCostCAD: Math.round(kpis.expectedReplacementCostCAD),
          },
          departmentBreakdown: deptBreakdown.map((d) => ({
            department: d.department,
            activeHeadcount: d.activeCount,
            historical90dAttritionPct: Number(d.historicalAttritionPct.toFixed(1)),
            avgOvertimeHours: Number(d.avgOvertime.toFixed(1)),
          })),
          topCorrelations,
          recentExits: filteredRecent.map((r) => ({
            department: r.Department,
            role: r.Job_Role,
            location: r.Work_Location,
            exitDate: r.Exit_Date,
            satisfaction: r.Job_Satisfaction_Score,
            managerSupport: r.Manager_Support_Score,
          })),
        }),
      });

      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error || 'Failed to generate executive summary.');
      }
      setAiInsight(data as ExecutiveInsightResponse);
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'Unable to fetch AI executive summary.');
    } finally {
      setAiLoading(false);
    }
  }, [correlation, deptBreakdown, filteredRecent, filters, kpis]);

  useEffect(() => {
    void fetchExecutiveInsight();
  }, [fetchExecutiveInsight]);

  // Shared Plotly theme colors
  const textColor = isDark ? '#D4D4D8' : '#3F3F46';
  const gridColor = isDark ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.06)';

  // 1. Historical Attrition Trends Chart
  const trendData: Data[] = useMemo(
    () => [
      {
        type: 'scatter',
        mode: 'lines+markers',
        name: '90-Day Attrition Rate (%)',
        x: trends.map((t) => t.period),
        y: trends.map((t) => Number(t.attritionRatePct.toFixed(1))),
        line: { color: '#FF6B00', width: 2.5, shape: 'spline' },
        marker: { color: '#FF6B00', size: 7 },
        customdata: trends.map((t) => [t.resignations, t.observations]),
        hovertemplate:
          '<b>Cohort %{x}</b><br>90d Attrition Rate: %{y:.1f}%<br>Exits: %{customdata[0]} / %{customdata[1]} snapshot obs.<extra></extra>',
      },
    ],
    [trends]
  );

  const trendLayout: Partial<Layout> = useMemo(
    () => ({
      margin: { l: 48, r: 20, t: 18, b: 44 },
      xaxis: {
        tickfont: { color: textColor, size: 11 },
        gridcolor: gridColor,
        title: { text: 'Snapshot Cohort Month (Not Monthly Headcount)', font: { color: textColor, size: 11 } },
      },
      yaxis: {
        tickfont: { color: textColor, size: 11 },
        gridcolor: gridColor,
        ticksuffix: '%',
        rangemode: 'tozero',
      },
      showlegend: false,
    }),
    [textColor, gridColor]
  );

  // 2. Attrition Rate by Department
  const deptSorted = useMemo(
    () => [...deptBreakdown].sort((a, b) => a.historicalAttritionPct - b.historicalAttritionPct),
    [deptBreakdown]
  );

  const deptAttritionData: Data[] = useMemo(
    () => [
      {
        type: 'bar',
        orientation: 'h',
        y: deptSorted.map((d) => d.department),
        x: deptSorted.map((d) => Number(d.historicalAttritionPct.toFixed(1))),
        marker: {
          color: deptSorted.map((d) =>
            d.historicalAttritionPct >= 32 ? '#FF6B00' : d.historicalAttritionPct >= 25 ? '#FF8C42' : '#06B6D4'
          ),
        },
        customdata: deptSorted.map((d) => [d.historicalCount, d.activeCount]),
        hovertemplate:
          '<b>%{y}</b><br>Historical 90d Attrition: %{x:.1f}%<br>Historical Obs: %{customdata[0]} · Active: %{customdata[1]}<extra></extra>',
      },
    ],
    [deptSorted]
  );

  const deptAttritionLayout: Partial<Layout> = useMemo(
    () => ({
      margin: { l: 130, r: 24, t: 16, b: 40 },
      xaxis: {
        tickfont: { color: textColor, size: 11 },
        gridcolor: gridColor,
        ticksuffix: '%',
        rangemode: 'tozero',
      },
      yaxis: {
        tickfont: { color: textColor, size: 11 },
        automargin: true,
      },
      showlegend: false,
    }),
    [textColor, gridColor]
  );

  // 3. Job Satisfaction vs Historical Attrition
  const satisfactionData = useMemo(() => {
    const scores = [1, 2, 3, 4, 5];
    const rates = scores.map((s) => {
      const sub = filteredEligibleHist.filter((r) => r.Job_Satisfaction_Score === s);
      const exits = sub.filter((r) => r.Attrition_Within_90_Days === 1).length;
      return {
        score: `${s} / 5`,
        rate: sub.length > 0 ? (exits / sub.length) * 100 : 0,
        count: sub.length,
        exits,
      };
    });

    return {
      traces: [
        {
          type: 'bar',
          name: '90-Day Attrition Rate (%)',
          x: rates.map((r) => r.score),
          y: rates.map((r) => Number(r.rate.toFixed(1))),
          marker: {
            color: ['#EF4444', '#FF6B00', '#F59E0B', '#06B6D4', '#10B981'],
          },
          customdata: rates.map((r) => [r.exits, r.count]),
          hovertemplate:
            '<b>Satisfaction %{x}</b><br>Attrition Rate: %{y:.1f}%<br>Exits: %{customdata[0]} / %{customdata[1]} obs.<extra></extra>',
        },
      ] as Data[],
    };
  }, [filteredEligibleHist]);

  const satisfactionLayout: Partial<Layout> = useMemo(
    () => ({
      margin: { l: 48, r: 20, t: 16, b: 42 },
      xaxis: {
        tickfont: { color: textColor, size: 11 },
        title: { text: 'Job Satisfaction Score (1 = Lowest, 5 = Highest)', font: { color: textColor, size: 11 } },
      },
      yaxis: {
        tickfont: { color: textColor, size: 11 },
        gridcolor: gridColor,
        ticksuffix: '%',
        rangemode: 'tozero',
      },
      showlegend: false,
    }),
    [textColor, gridColor]
  );

  // 4. Overtime and Workload Analysis (Grouped Bar by Overtime Tier & Workload Level)
  const overtimeWorkloadData: Data[] = useMemo(() => {
    const otBuckets = [
      { label: '0–10 hrs/mo', test: (v: number) => v <= 10 },
      { label: '11–20 hrs/mo', test: (v: number) => v > 10 && v <= 20 },
      { label: '21+ hrs/mo', test: (v: number) => v > 20 },
    ];
    const workloadGroups = [
      { label: 'Low Workload (1–2)', color: '#10B981', test: (w: number) => w <= 2 },
      { label: 'Moderate Workload (3)', color: '#F59E0B', test: (w: number) => w === 3 },
      { label: 'High Workload (4–5)', color: '#FF6B00', test: (w: number) => w >= 4 },
    ];

    return workloadGroups.map((wg) => ({
      type: 'bar',
      name: wg.label,
      x: otBuckets.map((b) => b.label),
      y: otBuckets.map((b) => {
        const sub = filteredEligibleHist.filter(
          (r) =>
            r.Overtime_Hours_Last_30_Days !== null &&
            r.Workload_Score !== null &&
            b.test(r.Overtime_Hours_Last_30_Days) &&
            wg.test(r.Workload_Score)
        );
        const exits = sub.filter((r) => r.Attrition_Within_90_Days === 1).length;
        return sub.length > 0 ? Number(((exits / sub.length) * 100).toFixed(1)) : 0;
      }),
      marker: { color: wg.color },
      hovertemplate: `<b>${wg.label}</b><br>%{x}: %{y:.1f}% attrition<extra></extra>`,
    }));
  }, [filteredEligibleHist]);

  const overtimeWorkloadLayout: Partial<Layout> = useMemo(
    () => ({
      barmode: 'group',
      margin: { l: 48, r: 20, t: 16, b: 42 },
      xaxis: { tickfont: { color: textColor, size: 11 } },
      yaxis: {
        tickfont: { color: textColor, size: 11 },
        gridcolor: gridColor,
        ticksuffix: '%',
        rangemode: 'tozero',
      },
      legend: {
        orientation: 'h',
        y: 1.12,
        x: 0,
        font: { color: textColor, size: 11 },
      },
    }),
    [textColor, gridColor]
  );

  // 5. Employee Retention Factors (Retained vs Resigned Comparison)
  const retentionFactorsData: Data[] = useMemo(() => {
    const retained = filteredEligibleHist.filter((r) => r.Attrition_Within_90_Days === 0);
    const resigned = filteredEligibleHist.filter((r) => r.Attrition_Within_90_Days === 1);

    const metrics = [
      { label: 'Job Satisfaction (1–5)', getter: (r: typeof retained[0]) => r.Job_Satisfaction_Score },
      { label: 'Manager Support (1–5)', getter: (r: typeof retained[0]) => r.Manager_Support_Score },
      { label: 'Work-Life Balance (1–5)', getter: (r: typeof retained[0]) => r.Work_Life_Balance_Score },
      { label: 'Workload Score (1–5)', getter: (r: typeof retained[0]) => r.Workload_Score },
      {
        label: 'Engagement (/20 scale)',
        getter: (r: typeof retained[0]) => (r.Engagement_Score !== null ? r.Engagement_Score / 20 : null),
      },
    ];

    return [
      {
        type: 'bar',
        name: 'Retained (Active at Follow-up)',
        x: metrics.map((m) => m.label),
        y: metrics.map((m) => Number(average(retained.map(m.getter)).toFixed(2))),
        marker: { color: '#10B981' },
      },
      {
        type: 'bar',
        name: 'Resigned (Within 90 Days)',
        x: metrics.map((m) => m.label),
        y: metrics.map((m) => Number(average(resigned.map(m.getter)).toFixed(2))),
        marker: { color: '#FF6B00' },
      },
    ];
  }, [filteredEligibleHist]);

  const retentionFactorsLayout: Partial<Layout> = useMemo(
    () => ({
      barmode: 'group',
      margin: { l: 44, r: 20, t: 16, b: 56 },
      xaxis: { tickfont: { color: textColor, size: 10.5 } },
      yaxis: {
        tickfont: { color: textColor, size: 11 },
        gridcolor: gridColor,
        range: [0, 5.4],
      },
      legend: {
        orientation: 'h',
        y: 1.12,
        x: 0,
        font: { color: textColor, size: 11 },
      },
    }),
    [textColor, gridColor]
  );

  // 6. Departmental Workforce Distribution (Current Active Headcount by Location)
  const deptDistributionData: Data[] = useMemo(() => {
    const depts = Array.from(new Set(filteredCurrent.map((r) => r.Department))).sort();
    const locations = [
      { name: 'Calgary', color: '#FF6B00' },
      { name: 'Fort McMurray', color: '#8B5CF6' },
      { name: 'Grande Prairie', color: '#06B6D4' },
    ];

    return locations.map((loc) => ({
      type: 'bar',
      name: loc.name,
      x: depts,
      y: depts.map((d) => filteredCurrent.filter((r) => r.Department === d && r.Work_Location === loc.name).length),
      marker: { color: loc.color },
    }));
  }, [filteredCurrent]);

  const deptDistributionLayout: Partial<Layout> = useMemo(
    () => ({
      barmode: 'stack',
      margin: { l: 44, r: 20, t: 16, b: 64 },
      xaxis: { tickfont: { color: textColor, size: 10.5 }, tickangle: -20 },
      yaxis: {
        tickfont: { color: textColor, size: 11 },
        gridcolor: gridColor,
        title: { text: 'Active Employees', font: { color: textColor, size: 11 } },
      },
      legend: {
        orientation: 'h',
        y: 1.12,
        x: 0,
        font: { color: textColor, size: 11 },
      },
    }),
    [textColor, gridColor]
  );

  // 7. Correlation Heatmap
  const heatmapData: Data[] = useMemo(
    () => [
      {
        type: 'heatmap',
        z: correlation.matrix,
        x: correlation.labels,
        y: correlation.labels,
        zmin: -1,
        zmax: 1,
        colorscale: [
          [0, '#06B6D4'],
          [0.5, isDark ? '#27272A' : '#F4F4F5'],
          [1, '#FF6B00'],
        ],
        text: correlation.matrix.map((row) => row.map((v) => v.toFixed(2))) as unknown as string[],
        texttemplate: '%{text}',
        textfont: { size: 10.5, color: isDark ? '#F4F4F5' : '#171717' },
        hovertemplate: '%{y} vs %{x}: r = %{z:.2f}<extra></extra>',
      },
    ],
    [correlation, isDark]
  );

  const heatmapLayout: Partial<Layout> = useMemo(
    () => ({
      margin: { l: 120, r: 24, t: 16, b: 96 },
      xaxis: { tickfont: { color: textColor, size: 10.5 }, tickangle: -30 },
      yaxis: { tickfont: { color: textColor, size: 10.5 }, autorange: 'reversed' },
    }),
    [textColor]
  );

  return (
    <div className="space-y-8">
      {/* Page Header & Filter Bar */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-[#FF6B00] tracking-wide">
            Forge Oil and Gas · Calgary Headquarters
          </p>
          <h1 className="mt-1 font-display text-2xl sm:text-3xl font-bold tracking-tight text-[#171717] dark:text-white">
            Executive Workforce Overview
          </h1>
          <p className="mt-1 text-sm text-neutral-500 dark:text-neutral-400">
            Snapshot date {dataset.referenceDate} · {dataset.historical.length} historical cohorts · {dataset.current.length} active staff · {dataset.recentExits.length} recent exits
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <select
            aria-label="Filter by Department"
            value={filters.department}
            onChange={(e) => onFiltersChange({ ...filters, department: e.target.value })}
            className="h-9 px-3 rounded-lg text-xs font-medium bg-white dark:bg-[#17181C] border border-neutral-200 dark:border-neutral-800 text-[#171717] dark:text-neutral-100 focus:outline-none focus:ring-2 focus:ring-[#FF6B00]/40"
          >
            <option value="All">All Departments</option>
            {filterOptions.departments.map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by Job Role"
            value={filters.jobRole}
            onChange={(e) => onFiltersChange({ ...filters, jobRole: e.target.value })}
            className="h-9 px-3 rounded-lg text-xs font-medium bg-white dark:bg-[#17181C] border border-neutral-200 dark:border-neutral-800 text-[#171717] dark:text-neutral-100 focus:outline-none focus:ring-2 focus:ring-[#FF6B00]/40"
          >
            <option value="All">All Roles</option>
            {filterOptions.jobRoles.map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by Work Location"
            value={filters.workLocation}
            onChange={(e) => onFiltersChange({ ...filters, workLocation: e.target.value })}
            className="h-9 px-3 rounded-lg text-xs font-medium bg-white dark:bg-[#17181C] border border-neutral-200 dark:border-neutral-800 text-[#171717] dark:text-neutral-100 focus:outline-none focus:ring-2 focus:ring-[#FF6B00]/40"
          >
            <option value="All">All Locations</option>
            {filterOptions.locations.map((l) => (
              <option key={l} value={l}>
                {l}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by Shift Pattern"
            value={filters.shiftPattern}
            onChange={(e) => onFiltersChange({ ...filters, shiftPattern: e.target.value })}
            className="h-9 px-3 rounded-lg text-xs font-medium bg-white dark:bg-[#17181C] border border-neutral-200 dark:border-neutral-800 text-[#171717] dark:text-neutral-100 focus:outline-none focus:ring-2 focus:ring-[#FF6B00]/40"
          >
            <option value="All">All Shifts</option>
            {filterOptions.shifts.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>

          {hasActiveFilters && (
            <button
              type="button"
              onClick={() =>
                onFiltersChange({
                  department: 'All',
                  jobRole: 'All',
                  workLocation: 'All',
                  shiftPattern: 'All',
                })
              }
              className="h-9 px-3 inline-flex items-center gap-1.5 rounded-lg text-xs font-medium text-[#FF6B00] bg-[#FFF0E5] dark:bg-[#FF6B00]/15 hover:bg-[#FF6B00]/20 transition-colors whitespace-nowrap shrink-0"
            >
              <FilterX className="w-3.5 h-3.5" />
              Reset
            </button>
          )}
        </div>
      </div>

      {/* 7 KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-7 gap-4">
        <KpiCard
          label="Total Active Employees"
          value={String(kpis.activeEmployees)}
          subtext={`Current snapshot (${dataset.referenceDate})`}
          icon={<Users className="w-4 h-4" />}
          accent="orange"
        />
        <KpiCard
          label="Recent Resignations"
          value={String(kpis.recentResignations)}
          subtext="Voluntary exits (Nov 2026)"
          icon={<UserMinus className="w-4 h-4" />}
          accent="amber"
        />
        <KpiCard
          label="Historical 90d Attrition"
          value={`${(kpis.historicalAttritionRate * 100).toFixed(1)}%`}
          subtext={`${kpis.historicalAttritionCount} of ${kpis.eligibleHistoricalCount} eligible`}
          icon={<TrendingDown className="w-4 h-4" />}
          accent="neutral"
        />
        <KpiCard
          label="Avg Employee Satisfaction"
          value={`${kpis.avgSatisfaction.toFixed(2)} / 5`}
          subtext="Active workforce mean"
          icon={<Smile className="w-4 h-4" />}
          accent="emerald"
        />
        <KpiCard
          label="Avg Monthly Overtime"
          value={`${kpis.avgOvertimeHours.toFixed(1)} hrs`}
          subtext="Last 30 days (active)"
          icon={<Clock className="w-4 h-4" />}
          accent="neutral"
        />
        <KpiCard
          label="Expected 90d Departures"
          value={kpis.expectedDepartures90d.toFixed(1)}
          subtext={`95% CI: ${kpis.expectedDeparturesLower.toFixed(1)} – ${kpis.expectedDeparturesUpper.toFixed(1)}`}
          icon={<Activity className="w-4 h-4" />}
          accent="orange"
        />
        <KpiCard
          label="Est. Replacement Costs"
          value={formatCAD(kpis.expectedReplacementCostCAD)}
          subtext="90d model-weighted CAD"
          icon={<DollarSign className="w-4 h-4" />}
          accent="amber"
        />
      </div>

      {/* AI Executive Summary */}
      <section className="rounded-xl bg-white dark:bg-[#17181C] border border-neutral-200/80 dark:border-neutral-800 p-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-neutral-100 dark:border-neutral-800">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-[#FFF0E5] dark:bg-[#FF6B00]/15 text-[#FF6B00] flex items-center justify-center shrink-0">
              <Sparkles className="w-4 h-4" />
            </div>
            <div>
              <h2 className="font-display text-base font-semibold text-[#171717] dark:text-white">
                AI Executive Summary &amp; Retention Strategy
              </h2>
              <p className="text-xs text-neutral-500 dark:text-neutral-400">
                Generated from current filtered telemetry · Correlation does not imply causation
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void fetchExecutiveInsight()}
            disabled={aiLoading}
            className="h-9 px-4 inline-flex items-center gap-2 rounded-lg text-xs font-semibold bg-[#FF6B00] text-white hover:bg-[#FF8C42] disabled:opacity-60 transition-colors whitespace-nowrap shrink-0"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${aiLoading ? 'animate-spin' : ''}`} />
            {aiLoading ? 'Analyzing...' : 'Refresh Brief'}
          </button>
        </div>

        {aiError && (
          <div className="mt-4 rounded-lg bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900/60 p-4 flex items-start gap-3">
            <AlertTriangle className="w-4 h-4 text-red-600 dark:text-red-400 shrink-0 mt-0.5" />
            <div className="text-xs text-red-700 dark:text-red-300 leading-relaxed">
              {aiError}
            </div>
          </div>
        )}

        {aiLoading && !aiInsight && (
          <div className="mt-4 space-y-3 animate-pulse">
            <div className="h-4 bg-neutral-200 dark:bg-neutral-800 rounded w-1/3" />
            <div className="h-3 bg-neutral-100 dark:bg-neutral-800/70 rounded w-full" />
            <div className="h-3 bg-neutral-100 dark:bg-neutral-800/70 rounded w-5/6" />
          </div>
        )}

        {aiInsight && (
          <div className="mt-4 space-y-5">
            <div>
              <h3 className="text-sm font-semibold text-[#171717] dark:text-white">
                {aiInsight.headline}
              </h3>
              <p className="mt-1.5 text-sm text-neutral-600 dark:text-neutral-300 leading-relaxed">
                {aiInsight.executiveSummary}
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-6 pt-2">
              <div>
                <h4 className="text-xs font-semibold text-neutral-500 dark:text-neutral-400 uppercase tracking-wider">
                  Key Diagnostic Findings
                </h4>
                <ul className="mt-2.5 space-y-2">
                  {aiInsight.keyFindings.map((item, idx) => (
                    <li
                      key={idx}
                      className="text-xs sm:text-sm text-neutral-700 dark:text-neutral-300 leading-relaxed flex items-start gap-2"
                    >
                      <span className="font-mono text-[#FF6B00] font-semibold mt-0.5">
                        0{idx + 1}.
                      </span>
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <div>
                <h4 className="text-xs font-semibold text-neutral-500 dark:text-neutral-400 uppercase tracking-wider">
                  Supportive Workforce Improvements
                </h4>
                <ul className="mt-2.5 space-y-2">
                  {aiInsight.supportiveRecommendations.map((item, idx) => (
                    <li
                      key={idx}
                      className="text-xs sm:text-sm text-neutral-700 dark:text-neutral-300 leading-relaxed flex items-start gap-2"
                    >
                      <span className="font-mono text-emerald-600 dark:text-emerald-400 font-semibold mt-0.5">
                        +
                      </span>
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>

            <p className="text-xs text-neutral-500 dark:text-neutral-400 pt-2 border-t border-neutral-100 dark:border-neutral-800">
              {aiInsight.methodologyCaveat}
            </p>
          </div>
        )}
      </section>

      {/* Recent Voluntary Resignations (Separated Partition) */}
      <section className="rounded-xl bg-white dark:bg-[#17181C] border border-neutral-200/80 dark:border-neutral-800 p-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-4">
          <div>
            <h2 className="font-display text-base font-semibold text-[#171717] dark:text-white">
              Recent Voluntary Resignations (Last 30 Days)
            </h2>
            <p className="text-xs text-neutral-500 dark:text-neutral-400">
              Separated from the 240 active current records and 600 historical training cohorts
            </p>
          </div>
          <span className="text-xs font-mono text-neutral-500 dark:text-neutral-400 tabular-nums">
            {filteredRecent.length} matching records
          </span>
        </div>

        {filteredRecent.length === 0 ? (
          <p className="text-sm text-neutral-500 dark:text-neutral-400 py-4">
            No recent exit records match the active filters.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-neutral-200 dark:border-neutral-800 text-xs text-neutral-500 dark:text-neutral-400">
                  <th className="py-2.5 pr-4 font-medium">Employee ID</th>
                  <th className="py-2.5 pr-4 font-medium">Department</th>
                  <th className="py-2.5 pr-4 font-medium">Job Role</th>
                  <th className="py-2.5 pr-4 font-medium">Location</th>
                  <th className="py-2.5 pr-4 font-medium">Exit Date</th>
                  <th className="py-2.5 pr-4 font-medium text-right">Overtime</th>
                  <th className="py-2.5 pr-4 font-medium text-right">Satisfaction</th>
                  <th className="py-2.5 font-medium text-right">Est. Replacement</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-100 dark:divide-neutral-800/80 text-xs sm:text-sm">
                {filteredRecent.map((emp) => (
                  <tr key={emp.Employee_ID} className="hover:bg-neutral-50 dark:hover:bg-neutral-800/40">
                    <td className="py-2.5 pr-4 font-mono text-xs text-[#FF6B00] font-medium">
                      {emp.Employee_ID}
                    </td>
                    <td className="py-2.5 pr-4 text-[#171717] dark:text-neutral-100">
                      {emp.Department}
                    </td>
                    <td className="py-2.5 pr-4 text-neutral-600 dark:text-neutral-300">
                      {emp.Job_Role}
                    </td>
                    <td className="py-2.5 pr-4 text-neutral-600 dark:text-neutral-300">
                      {emp.Work_Location}
                    </td>
                    <td className="py-2.5 pr-4 font-mono tabular-nums text-neutral-600 dark:text-neutral-300">
                      {emp.Exit_Date}
                    </td>
                    <td className="py-2.5 pr-4 text-right tabular-nums text-neutral-600 dark:text-neutral-300">
                      {emp.Overtime_Hours_Last_30_Days ?? '—'}h
                    </td>
                    <td className="py-2.5 pr-4 text-right tabular-nums text-neutral-600 dark:text-neutral-300">
                      {emp.Job_Satisfaction_Score ?? '—'} / 5
                    </td>
                    <td className="py-2.5 text-right font-mono tabular-nums font-medium text-[#171717] dark:text-neutral-100">
                      {formatCAD(emp.Estimated_Replacement_Cost_CAD ?? 0)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Interactive Visualisations Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* 1. Historical Attrition Trends */}
        <div className="rounded-xl bg-white dark:bg-[#17181C] border border-neutral-200/80 dark:border-neutral-800 p-6">
          <h3 className="font-display text-base font-semibold text-[#171717] dark:text-white">
            Historical Employee Attrition Trends
          </h3>
          <p className="mt-1 text-xs text-neutral-500 dark:text-neutral-400">
            90-day attrition rate by historical snapshot cohort month (sample rates, not monthly headcounts)
          </p>
          <div className="mt-3">
            <PlotlyChart data={trendData} layout={trendLayout} height={300} />
          </div>
        </div>

        {/* 2. Attrition Rate by Department */}
        <div className="rounded-xl bg-white dark:bg-[#17181C] border border-neutral-200/80 dark:border-neutral-800 p-6">
          <h3 className="font-display text-base font-semibold text-[#171717] dark:text-white">
            Historical 90-Day Attrition Rate by Department
          </h3>
          <p className="mt-1 text-xs text-neutral-500 dark:text-neutral-400">
            Eligible historical observations grouped by business unit
          </p>
          <div className="mt-3">
            <PlotlyChart data={deptAttritionData} layout={deptAttritionLayout} height={300} />
          </div>
        </div>

        {/* 3. Job Satisfaction vs Attrition */}
        <div className="rounded-xl bg-white dark:bg-[#17181C] border border-neutral-200/80 dark:border-neutral-800 p-6">
          <h3 className="font-display text-base font-semibold text-[#171717] dark:text-white">
            Job Satisfaction vs Historical Attrition
          </h3>
          <p className="mt-1 text-xs text-neutral-500 dark:text-neutral-400">
            90-day resignation rate across self-reported satisfaction levels (1 to 5)
          </p>
          <div className="mt-3">
            <PlotlyChart data={satisfactionData.traces} layout={satisfactionLayout} height={300} />
          </div>
        </div>

        {/* 4. Overtime and Workload Analysis */}
        <div className="rounded-xl bg-white dark:bg-[#17181C] border border-neutral-200/80 dark:border-neutral-800 p-6">
          <h3 className="font-display text-base font-semibold text-[#171717] dark:text-white">
            Overtime &amp; Workload Attrition Analysis
          </h3>
          <p className="mt-1 text-xs text-neutral-500 dark:text-neutral-400">
            Historical 90-day resignation rate by monthly overtime tier and workload band
          </p>
          <div className="mt-3">
            <PlotlyChart data={overtimeWorkloadData} layout={overtimeWorkloadLayout} height={300} />
          </div>
        </div>

        {/* 5. Employee Retention Factors */}
        <div className="rounded-xl bg-white dark:bg-[#17181C] border border-neutral-200/80 dark:border-neutral-800 p-6">
          <h3 className="font-display text-base font-semibold text-[#171717] dark:text-white">
            Employee Retention Factors
          </h3>
          <p className="mt-1 text-xs text-neutral-500 dark:text-neutral-400">
            Mean workplace scores comparing retained vs resigned historical cohorts
          </p>
          <div className="mt-3">
            <PlotlyChart data={retentionFactorsData} layout={retentionFactorsLayout} height={300} />
          </div>
        </div>

        {/* 6. Departmental Workforce Distribution */}
        <div className="rounded-xl bg-white dark:bg-[#17181C] border border-neutral-200/80 dark:border-neutral-800 p-6">
          <h3 className="font-display text-base font-semibold text-[#171717] dark:text-white">
            Departmental Active Workforce Distribution
          </h3>
          <p className="mt-1 text-xs text-neutral-500 dark:text-neutral-400">
            Current active employees ({filteredCurrent.length}) across Alberta operations
          </p>
          <div className="mt-3">
            <PlotlyChart data={deptDistributionData} layout={deptDistributionLayout} height={300} />
          </div>
        </div>
      </div>

      {/* 7. Full-width Correlation Heatmap */}
      <section className="rounded-xl bg-white dark:bg-[#17181C] border border-neutral-200/80 dark:border-neutral-800 p-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-2">
          <div>
            <h3 className="font-display text-base font-semibold text-[#171717] dark:text-white">
              Workforce Variable Correlation Heat Map
            </h3>
            <p className="text-xs text-neutral-500 dark:text-neutral-400">
              Pearson correlation (r) across {filteredEligibleHist.length} eligible historical records · Statistical association does not establish causation
            </p>
          </div>
        </div>
        <PlotlyChart data={heatmapData} layout={heatmapLayout} height={420} />
      </section>
    </div>
  );
}
