import { useMemo, useState } from 'react';
import {
  Activity,
  ChevronDown,
  ChevronUp,
  Cpu,
  DollarSign,
  Info,
  RotateCcw,
  Sliders,
  TrendingDown,
} from 'lucide-react';
import type { Data, Layout } from 'plotly.js';
import { PlotlyChart } from '../components/PlotlyChart';
import {
  applyWhatIfAdjustments,
  predictCurrentWorkforce,
  predictProbability,
  summarizeForecasts,
  type WorkforceModelSuite,
} from '../ml/attritionModel';
import type {
  EmployeePrediction,
  ParsedDataset,
  WhatIfAdjustments,
} from '../types/workforce';
import { formatCAD } from '../utils/analytics';

interface PredictiveAnalyticsProps {
  dataset: ParsedDataset;
  suite: WorkforceModelSuite;
  baselinePredictions: EmployeePrediction[];
  isDark: boolean;
}

const DEFAULT_WHAT_IF: WhatIfAdjustments = {
  salaryIncreasePct: 0,
  overtimeReductionHours: 0,
  satisfactionBoost: 0,
  workloadReduction: 0,
  managerSupportBoost: 0,
};

export function PredictiveAnalytics({
  dataset,
  suite,
  baselinePredictions,
  isDark,
}: PredictiveAnalyticsProps) {
  const [surfaceMode, setSurfaceMode] = useState<'3d' | '2d'>('3d');
  const [showPerformance, setShowPerformance] = useState(false);
  const [whatIf, setWhatIf] = useState<WhatIfAdjustments>(DEFAULT_WHAT_IF);

  const baselineForecast = useMemo(
    () => summarizeForecasts(suite, baselinePredictions),
    [suite, baselinePredictions]
  );

  const hasWhatIfChanges =
    whatIf.salaryIncreasePct !== 0 ||
    whatIf.overtimeReductionHours !== 0 ||
    whatIf.satisfactionBoost !== 0 ||
    whatIf.workloadReduction !== 0 ||
    whatIf.managerSupportBoost !== 0;

  const simulatedPredictions = useMemo(() => {
    if (!hasWhatIfChanges) return baselinePredictions;
    const modifiedEmployees = dataset.current.map((emp) =>
      applyWhatIfAdjustments(emp, whatIf)
    );
    return predictCurrentWorkforce(suite, modifiedEmployees);
  }, [hasWhatIfChanges, baselinePredictions, dataset.current, whatIf, suite]);

  const simulatedForecast = useMemo(
    () => summarizeForecasts(suite, simulatedPredictions),
    [suite, simulatedPredictions]
  );

  // Departmental Forecast Breakdown (Baseline vs Simulated)
  const deptForecasts = useMemo(() => {
    const depts = Array.from(new Set(dataset.current.map((e) => e.Department))).sort();
    return depts
      .map((dept) => {
        const baseDept = baselinePredictions.filter((p) => p.employee.Department === dept);
        const simDept = simulatedPredictions.filter((p) => p.employee.Department === dept);
        const baseDep = baseDept.reduce((acc, p) => acc + p.consistentProb90, 0);
        const baseCost = baseDept.reduce((acc, p) => acc + p.expectedCostCAD, 0);
        const simDep = simDept.reduce((acc, p) => acc + p.consistentProb90, 0);
        const simCost = simDept.reduce((acc, p) => acc + p.expectedCostCAD, 0);
        const avgRisk = baseDept.length > 0 ? (baseDep / baseDept.length) * 100 : 0;

        return {
          department: dept,
          headcount: baseDept.length,
          baseDepartures: baseDep,
          simDepartures: simDep,
          baseCostCAD: baseCost,
          simCostCAD: simCost,
          avgRiskPct: avgRisk,
        };
      })
      .sort((a, b) => b.baseCostCAD - a.baseCostCAD);
  }, [dataset.current, baselinePredictions, simulatedPredictions]);

  // 3D Probability Surface & 2D Alternative calculated from ACTUAL model inference
  const surfaceGrid = useMemo(() => {
    const overtimeGrid: number[] = [];
    for (let ot = 0; ot <= 34; ot += 2) overtimeGrid.push(ot);

    const satisfactionGrid: number[] = [];
    for (let sat = 1; sat <= 5.001; sat += 0.25) {
      satisfactionGrid.push(Number(sat.toFixed(2)));
    }

    const zMatrix: number[][] = satisfactionGrid.map((sat) =>
      overtimeGrid.map((ot) => {
        const prob =
          predictProbability(suite.model90, {
            ...suite.referenceProfile,
            Overtime_Hours_Last_30_Days: ot,
            Job_Satisfaction_Score: sat,
          }) ?? 0;
        return Number((prob * 100).toFixed(1));
      })
    );

    return { overtimeGrid, satisfactionGrid, zMatrix };
  }, [suite]);

  const textColor = isDark ? '#D4D4D8' : '#3F3F46';
  const gridColor = isDark ? 'rgba(255,255,255,0.09)' : 'rgba(0,0,0,0.08)';

  const surfaceData: Data[] = useMemo(() => {
    const colorscale: Array<[number, string]> = [
      [0, '#10B981'],
      [0.35, '#EAB308'],
      [0.68, '#FF6B00'],
      [1, '#DC2626'],
    ];

    if (surfaceMode === '3d') {
      return [
        {
          type: 'surface',
          x: surfaceGrid.overtimeGrid,
          y: surfaceGrid.satisfactionGrid,
          z: surfaceGrid.zMatrix,
          colorscale,
          cmin: 0,
          cmax: 75,
          colorbar: {
            title: { text: '90d Risk %', font: { color: textColor, size: 11 } },
            tickfont: { color: textColor, size: 10 },
            ticksuffix: '%',
          },
          hovertemplate:
            'Monthly Overtime: %{x} hrs<br>Job Satisfaction: %{y}/5<br><b>90d Attrition Prob: %{z:.1f}%</b><extra></extra>',
        },
      ];
    }

    // 2D Alternative: Contour / Multi-line Risk Curves by Satisfaction Level
    return [
      {
        type: 'contour',
        x: surfaceGrid.overtimeGrid,
        y: surfaceGrid.satisfactionGrid,
        z: surfaceGrid.zMatrix,
        colorscale,
        zmin: 0,
        zmax: 75,
        contours: {
          coloring: 'heatmap',
          showlabels: true,
          labelfont: { size: 10, color: '#FFFFFF' },
        },
        colorbar: {
          title: { text: '90d Risk %', font: { color: textColor, size: 11 } },
          tickfont: { color: textColor, size: 10 },
          ticksuffix: '%',
        },
        hovertemplate:
          'Monthly Overtime: %{x} hrs<br>Job Satisfaction: %{y}/5<br><b>90d Attrition Prob: %{z:.1f}%</b><extra></extra>',
      },
    ];
  }, [surfaceMode, surfaceGrid, textColor]);

  const surfaceLayout: Partial<Layout> = useMemo(() => {
    if (surfaceMode === '3d') {
      return {
        margin: { l: 0, r: 10, t: 10, b: 10 },
        scene: {
          xaxis: {
            title: { text: 'Overtime (hrs/mo)', font: { color: textColor, size: 11 } },
            tickfont: { color: textColor, size: 10 },
            gridcolor: gridColor,
          },
          yaxis: {
            title: { text: 'Job Satisfaction (1–5)', font: { color: textColor, size: 11 } },
            tickfont: { color: textColor, size: 10 },
            gridcolor: gridColor,
          },
          zaxis: {
            title: { text: '90d Prob (%)', font: { color: textColor, size: 11 } },
            tickfont: { color: textColor, size: 10 },
            gridcolor: gridColor,
            range: [0, 85],
          },
          camera: { eye: { x: 1.55, y: -1.65, z: 0.95 } },
        },
      };
    }

    return {
      margin: { l: 56, r: 24, t: 16, b: 48 },
      xaxis: {
        title: { text: 'Monthly Overtime Hours (Last 30 Days)', font: { color: textColor, size: 11 } },
        tickfont: { color: textColor, size: 11 },
        gridcolor: gridColor,
      },
      yaxis: {
        title: { text: 'Job Satisfaction Score (1–5)', font: { color: textColor, size: 11 } },
        tickfont: { color: textColor, size: 11 },
        gridcolor: gridColor,
      },
    };
  }, [surfaceMode, textColor, gridColor]);

  // Top Model Factors Chart (90-Day Logistic Regression Standardized Log-Odds Weights)
  const topFactors = useMemo(() => suite.model90.factors.slice(0, 10), [suite]);
  const factorsData: Data[] = useMemo(() => {
    const rev = [...topFactors].reverse();
    return [
      {
        type: 'bar',
        orientation: 'h',
        y: rev.map((f) => f.label),
        x: rev.map((f) => Number(f.weight.toFixed(3))),
        marker: {
          color: rev.map((f) => (f.weight >= 0 ? '#FF6B00' : '#10B981')),
        },
        customdata: rev.map((f) => [f.oddsRatio.toFixed(2)]),
        hovertemplate:
          '<b>%{y}</b><br>Standardized Weight (Log-Odds): %{x:+.3f}<br>Odds Ratio: %{customdata[0]}x<extra></extra>',
      },
    ];
  }, [topFactors]);

  const factorsLayout: Partial<Layout> = useMemo(
    () => ({
      margin: { l: 175, r: 24, t: 16, b: 42 },
      xaxis: {
        title: { text: 'Log-Odds Coefficient (+ Increases Risk / - Protective)', font: { color: textColor, size: 11 } },
        tickfont: { color: textColor, size: 11 },
        gridcolor: gridColor,
        zeroline: true,
        zerolinecolor: textColor,
      },
      yaxis: {
        tickfont: { color: textColor, size: 11 },
        automargin: true,
      },
      showlegend: false,
    }),
    [textColor, gridColor]
  );

  // Departmental Cost Forecast Chart
  const deptChartData: Data[] = useMemo(
    () => [
      {
        type: 'bar',
        name: 'Baseline Expected Cost (CAD)',
        x: deptForecasts.map((d) => d.department),
        y: deptForecasts.map((d) => Math.round(d.baseCostCAD)),
        marker: { color: '#FF6B00' },
      },
      ...(hasWhatIfChanges
        ? [
            {
              type: 'bar' as const,
              name: 'What-If Simulated Cost (CAD)',
              x: deptForecasts.map((d) => d.department),
              y: deptForecasts.map((d) => Math.round(d.simCostCAD)),
              marker: { color: '#10B981' },
            },
          ]
        : []),
    ],
    [deptForecasts, hasWhatIfChanges]
  );

  const deptChartLayout: Partial<Layout> = useMemo(
    () => ({
      barmode: 'group',
      margin: { l: 64, r: 20, t: 20, b: 64 },
      xaxis: { tickfont: { color: textColor, size: 11 }, tickangle: -18 },
      yaxis: {
        tickfont: { color: textColor, size: 11 },
        gridcolor: gridColor,
        tickprefix: '$',
      },
      legend: { orientation: 'h', y: 1.12, x: 0, font: { color: textColor, size: 11 } },
    }),
    [textColor, gridColor]
  );

  const deltaDepartures =
    simulatedForecast.horizon90.expectedDepartures -
    baselineForecast.horizon90.expectedDepartures;
  const deltaCost =
    simulatedForecast.horizon90.expectedCostCAD -
    baselineForecast.horizon90.expectedCostCAD;

  const horizonCards = [
    { title: '30-Day Forecast', summary: baselineForecast.horizon30, sim: simulatedForecast.horizon30, model: suite.model30 },
    { title: '60-Day Forecast', summary: baselineForecast.horizon60, sim: simulatedForecast.horizon60, model: suite.model60 },
    { title: '90-Day Forecast', summary: baselineForecast.horizon90, sim: simulatedForecast.horizon90, model: suite.model90 },
  ];

  return (
    <div className="space-y-8">
      {/* Page Header */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-[#FF6B00] tracking-wide">
            Chronological ML Forecasting · {dataset.current.length} Active Employees Scored
          </p>
          <h1 className="mt-1 font-display text-2xl sm:text-3xl font-bold tracking-tight text-[#171717] dark:text-white">
            Predictive Attrition Analytics
          </h1>
          <p className="mt-1 text-sm text-neutral-500 dark:text-neutral-400">
            Expected departures and replacement cost exposure summed from calibrated 30, 60, and 90-day logistic regression models
          </p>
        </div>

        <button
          type="button"
          onClick={() => setShowPerformance((v) => !v)}
          className="h-9 px-4 inline-flex items-center gap-2 rounded-lg text-xs font-medium bg-white dark:bg-[#17181C] border border-neutral-200 dark:border-neutral-800 text-[#171717] dark:text-neutral-200 hover:border-[#FF6B00]/60 transition-colors whitespace-nowrap shrink-0"
        >
          <Cpu className="w-3.5 h-3.5 text-[#FF6B00]" />
          Model Validation &amp; Metrics
          {showPerformance ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
        </button>
      </div>

      {/* Collapsible Model Performance Section */}
      {showPerformance && (
        <section className="rounded-xl bg-white dark:bg-[#17181C] border border-neutral-200/80 dark:border-neutral-800 p-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-base font-semibold text-[#171717] dark:text-white">
                Out-of-Time Chronological Validation Metrics
              </h2>
              <p className="text-xs text-neutral-500 dark:text-neutral-400">
                L2-Regularized Logistic Regression · Median/mode imputation, one-hot encoding, and Z-score standardization fit on 80% earliest historical split only
              </p>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-neutral-200 dark:border-neutral-800 text-xs text-neutral-500 dark:text-neutral-400">
                  <th className="py-2.5 pr-4 font-medium">Horizon</th>
                  <th className="py-2.5 pr-4 font-medium">Status</th>
                  <th className="py-2.5 pr-4 font-medium">Train / Test Split</th>
                  <th className="py-2.5 pr-4 font-medium text-right">Accuracy</th>
                  <th className="py-2.5 pr-4 font-medium text-right">Precision</th>
                  <th className="py-2.5 pr-4 font-medium text-right">Recall</th>
                  <th className="py-2.5 pr-4 font-medium text-right">F1 Score</th>
                  <th className="py-2.5 pr-4 font-medium text-right">ROC-AUC</th>
                  <th className="py-2.5 font-medium text-right">Threshold</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-100 dark:divide-neutral-800/80 text-xs sm:text-sm">
                {[suite.model30, suite.model60, suite.model90].map((m) => (
                  <tr key={m.horizonDays}>
                    <td className="py-2.5 pr-4 font-mono font-medium text-[#171717] dark:text-white">
                      {m.horizonDays}-Day
                    </td>
                    <td className="py-2.5 pr-4 text-xs">
                      {m.supported ? (
                        <span className="text-emerald-600 dark:text-emerald-400 font-medium">
                          Trained ({m.metrics.positiveCount}/{m.metrics.eligibleCount} exits)
                        </span>
                      ) : (
                        <span className="text-amber-600 dark:text-amber-400">
                          Unsupported: {m.unsupportedReason}
                        </span>
                      )}
                    </td>
                    <td className="py-2.5 pr-4 font-mono text-xs text-neutral-500 dark:text-neutral-400">
                      {m.metrics.trainCount} / {m.metrics.testCount} ({m.metrics.testDateRange})
                    </td>
                    <td className="py-2.5 pr-4 text-right font-mono tabular-nums">
                      {m.supported ? `${(m.metrics.accuracy * 100).toFixed(1)}%` : '—'}
                    </td>
                    <td className="py-2.5 pr-4 text-right font-mono tabular-nums">
                      {m.supported ? `${(m.metrics.precision * 100).toFixed(1)}%` : '—'}
                    </td>
                    <td className="py-2.5 pr-4 text-right font-mono tabular-nums">
                      {m.supported ? `${(m.metrics.recall * 100).toFixed(1)}%` : '—'}
                    </td>
                    <td className="py-2.5 pr-4 text-right font-mono tabular-nums">
                      {m.supported ? `${(m.metrics.f1 * 100).toFixed(1)}%` : '—'}
                    </td>
                    <td className="py-2.5 pr-4 text-right font-mono tabular-nums font-semibold text-[#FF6B00]">
                      {m.supported ? m.metrics.rocAuc.toFixed(3) : '—'}
                    </td>
                    <td className="py-2.5 text-right font-mono tabular-nums text-neutral-500">
                      {m.supported ? m.metrics.threshold.toFixed(2) : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <p className="text-xs text-neutral-500 dark:text-neutral-400 leading-relaxed">
            Methodology note: Classification thresholds are selected on the training split to maximize F1 on imbalanced 30/60/90-day horizons, while workforce departure sums use raw calibrated probabilities with cumulative survival consistency enforced. Identifiers, exit dates, employment status, and replacement cost columns are excluded from model inputs.
          </p>
        </section>
      )}

      {/* 30 / 60 / 90 Day Horizon Forecast Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
        {horizonCards.map(({ title, summary, sim, model }) => (
          <div
            key={title}
            className="rounded-xl bg-white dark:bg-[#17181C] border border-neutral-200/80 dark:border-neutral-800 p-6 flex flex-col justify-between"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[#FF6B00] uppercase tracking-wider">
                {title}
              </span>
              <span className="text-xs font-mono text-neutral-500 dark:text-neutral-400">
                {model.supported ? `AUC ${model.metrics.rocAuc.toFixed(2)}` : 'Unsupported'}
              </span>
            </div>

            {summary.supported ? (
              <>
                <div className="mt-4 flex items-baseline gap-3">
                  <span className="font-display text-3xl font-bold text-[#171717] dark:text-white tabular-nums">
                    {summary.expectedDepartures.toFixed(1)}
                  </span>
                  <span className="text-xs text-neutral-500 dark:text-neutral-400">
                    expected exits ({((summary.expectedDepartures / Math.max(1, dataset.current.length)) * 100).toFixed(1)}%)
                  </span>
                </div>

                <div className="mt-2 text-xs text-neutral-500 dark:text-neutral-400 font-mono tabular-nums">
                  95% CI: {summary.lower95.toFixed(1)} – {summary.upper95.toFixed(1)} employees
                </div>

                <div className="mt-4 pt-4 border-t border-neutral-100 dark:border-neutral-800 flex items-center justify-between text-xs">
                  <span className="text-neutral-500 dark:text-neutral-400">Financial Exposure</span>
                  <span className="font-mono font-semibold text-[#171717] dark:text-white tabular-nums">
                    {formatCAD(summary.expectedCostCAD)}
                  </span>
                </div>
                <div className="mt-1 text-[11px] text-neutral-400 dark:text-neutral-500 text-right font-mono tabular-nums">
                  95% CI: {formatCAD(summary.costLower95)} – {formatCAD(summary.costUpper95)}
                </div>

                {hasWhatIfChanges && (
                  <div className="mt-3 pt-3 border-t border-dashed border-neutral-200 dark:border-neutral-800 flex items-center justify-between text-xs">
                    <span className="text-emerald-600 dark:text-emerald-400 font-medium">
                      What-If Simulated
                    </span>
                    <span className="font-mono font-semibold text-emerald-600 dark:text-emerald-400 tabular-nums">
                      {sim.expectedDepartures.toFixed(1)} exits ({formatCAD(sim.expectedCostCAD)})
                    </span>
                  </div>
                )}
              </>
            ) : (
              <div className="mt-4 text-xs text-amber-600 dark:text-amber-400">
                {model.unsupportedReason}
              </div>
            )}
          </div>
        ))}
      </div>

      {/* Interactive 3D Attrition Probability Surface + What-If Simulator */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        {/* 3D Surface (7 cols) */}
        <section className="xl:col-span-7 rounded-xl bg-white dark:bg-[#17181C] border border-neutral-200/80 dark:border-neutral-800 p-6 flex flex-col">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-2">
            <div>
              <h2 className="font-display text-base font-semibold text-[#171717] dark:text-white">
                Attrition Probability Surface (Overtime × Job Satisfaction)
              </h2>
              <p className="text-xs text-neutral-500 dark:text-neutral-400">
                Direct 90-day model inference across representative workforce median profile
              </p>
            </div>

            <div className="inline-flex items-center p-1 rounded-lg bg-neutral-100 dark:bg-neutral-800 shrink-0">
              <button
                type="button"
                onClick={() => setSurfaceMode('3d')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  surfaceMode === '3d'
                    ? 'bg-white dark:bg-[#17181C] text-[#171717] dark:text-white shadow-sm'
                    : 'text-neutral-600 dark:text-neutral-400 hover:text-[#171717] dark:hover:text-white'
                }`}
              >
                3D Surface
              </button>
              <button
                type="button"
                onClick={() => setSurfaceMode('2d')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  surfaceMode === '2d'
                    ? 'bg-white dark:bg-[#17181C] text-[#171717] dark:text-white shadow-sm'
                    : 'text-neutral-600 dark:text-neutral-400 hover:text-[#171717] dark:hover:text-white'
                }`}
              >
                2D Contour
              </button>
            </div>
          </div>

          <div className="flex-1 min-h-[420px]">
            <PlotlyChart data={surfaceData} layout={surfaceLayout} height={420} />
          </div>

          <div className="mt-3 pt-3 border-t border-neutral-100 dark:border-neutral-800 flex items-start gap-2 text-xs text-neutral-500 dark:text-neutral-400">
            <Info className="w-3.5 h-3.5 text-[#FF6B00] shrink-0 mt-0.5" />
            <span>
              Baseline profile held constant: {suite.referenceProfile.Department} · {suite.referenceProfile.Job_Role} · {suite.referenceProfile.Work_Location} · {suite.referenceProfile.Shift_Pattern} shift · Salary {formatCAD(suite.referenceProfile.Annual_Salary_CAD)} · Tenure {suite.referenceProfile.Tenure_Months} mo · Workload {suite.referenceProfile.Workload_Score}/5 · Manager Support {suite.referenceProfile.Manager_Support_Score}/5.
            </span>
          </div>
        </section>

        {/* What-If Retention Scenario Controls (5 cols) */}
        <section className="xl:col-span-5 rounded-xl bg-white dark:bg-[#17181C] border border-neutral-200/80 dark:border-neutral-800 p-6 flex flex-col justify-between space-y-5">
          <div>
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Sliders className="w-4 h-4 text-[#FF6B00]" />
                <h2 className="font-display text-base font-semibold text-[#171717] dark:text-white">
                  What-If Workforce Scenario Lab
                </h2>
              </div>
              {hasWhatIfChanges && (
                <button
                  type="button"
                  onClick={() => setWhatIf(DEFAULT_WHAT_IF)}
                  className="inline-flex items-center gap-1 text-xs font-medium text-[#FF6B00] hover:underline whitespace-nowrap"
                >
                  <RotateCcw className="w-3 h-3" />
                  Reset
                </button>
              )}
            </div>
            <p className="mt-1 text-xs text-neutral-500 dark:text-neutral-400">
              Simulate supportive workforce policies across all {dataset.current.length} current employees using the trained 90-day model
            </p>

            {/* Sliders */}
            <div className="mt-5 space-y-4">
              <div>
                <div className="flex justify-between text-xs font-medium mb-1.5">
                  <span className="text-neutral-700 dark:text-neutral-300">Annual Salary Increase</span>
                  <span className="font-mono text-[#FF6B00] tabular-nums">+{whatIf.salaryIncreasePct}%</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={20}
                  step={1}
                  value={whatIf.salaryIncreasePct}
                  onChange={(e) => setWhatIf({ ...whatIf, salaryIncreasePct: Number(e.target.value) })}
                  className="w-full forge-slider"
                />
              </div>

              <div>
                <div className="flex justify-between text-xs font-medium mb-1.5">
                  <span className="text-neutral-700 dark:text-neutral-300">Monthly Overtime Reduction</span>
                  <span className="font-mono text-[#FF6B00] tabular-nums">-{whatIf.overtimeReductionHours} hrs/mo</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={20}
                  step={1}
                  value={whatIf.overtimeReductionHours}
                  onChange={(e) => setWhatIf({ ...whatIf, overtimeReductionHours: Number(e.target.value) })}
                  className="w-full forge-slider"
                />
              </div>

              <div>
                <div className="flex justify-between text-xs font-medium mb-1.5">
                  <span className="text-neutral-700 dark:text-neutral-300">Job Satisfaction Improvement</span>
                  <span className="font-mono text-[#FF6B00] tabular-nums">+{whatIf.satisfactionBoost.toFixed(1)} pts</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={2}
                  step={0.2}
                  value={whatIf.satisfactionBoost}
                  onChange={(e) => setWhatIf({ ...whatIf, satisfactionBoost: Number(e.target.value) })}
                  className="w-full forge-slider"
                />
              </div>

              <div>
                <div className="flex justify-between text-xs font-medium mb-1.5">
                  <span className="text-neutral-700 dark:text-neutral-300">Workload Score Reduction</span>
                  <span className="font-mono text-[#FF6B00] tabular-nums">-{whatIf.workloadReduction.toFixed(1)} pts</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={2}
                  step={0.2}
                  value={whatIf.workloadReduction}
                  onChange={(e) => setWhatIf({ ...whatIf, workloadReduction: Number(e.target.value) })}
                  className="w-full forge-slider"
                />
              </div>

              <div>
                <div className="flex justify-between text-xs font-medium mb-1.5">
                  <span className="text-neutral-700 dark:text-neutral-300">Manager Support Improvement</span>
                  <span className="font-mono text-[#FF6B00] tabular-nums">+{whatIf.managerSupportBoost.toFixed(1)} pts</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={2}
                  step={0.2}
                  value={whatIf.managerSupportBoost}
                  onChange={(e) => setWhatIf({ ...whatIf, managerSupportBoost: Number(e.target.value) })}
                  className="w-full forge-slider"
                />
              </div>
            </div>
          </div>

          {/* Comparison Output */}
          <div className="rounded-xl bg-[#F8F9FC] dark:bg-[#111216] border border-neutral-200/80 dark:border-neutral-800 p-4 space-y-3">
            <div className="grid grid-cols-2 gap-4">
              <div>
                <span className="text-[11px] font-medium text-neutral-500 dark:text-neutral-400">
                  90-Day Expected Exits
                </span>
                <div className="mt-1 flex items-baseline gap-2">
                  <span className="font-display text-xl font-bold text-[#171717] dark:text-white tabular-nums">
                    {simulatedForecast.horizon90.expectedDepartures.toFixed(1)}
                  </span>
                  {hasWhatIfChanges && (
                    <span
                      className={`text-xs font-mono font-semibold tabular-nums ${
                        deltaDepartures <= 0
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-amber-600 dark:text-amber-400'
                      }`}
                    >
                      {deltaDepartures >= 0 ? '+' : ''}
                      {deltaDepartures.toFixed(1)}
                    </span>
                  )}
                </div>
                <span className="text-[11px] text-neutral-400 font-mono tabular-nums">
                  Baseline: {baselineForecast.horizon90.expectedDepartures.toFixed(1)}
                </span>
              </div>

              <div>
                <span className="text-[11px] font-medium text-neutral-500 dark:text-neutral-400">
                  Replacement Exposure
                </span>
                <div className="mt-1 flex items-baseline gap-2">
                  <span className="font-display text-xl font-bold text-[#171717] dark:text-white tabular-nums">
                    {formatCAD(simulatedForecast.horizon90.expectedCostCAD)}
                  </span>
                </div>
                <span
                  className={`text-[11px] font-mono tabular-nums ${
                    deltaCost < 0
                      ? 'text-emerald-600 dark:text-emerald-400 font-semibold'
                      : 'text-neutral-400'
                  }`}
                >
                  {hasWhatIfChanges
                    ? `Change: ${deltaCost >= 0 ? '+' : ''}${formatCAD(deltaCost)}`
                    : `Baseline: ${formatCAD(baselineForecast.horizon90.expectedCostCAD)}`}
                </span>
              </div>
            </div>

            <p className="text-[11px] text-neutral-500 dark:text-neutral-400 leading-relaxed pt-2 border-t border-neutral-200/70 dark:border-neutral-800">
              Scenario estimates are model-based statistical projections from historical associations, not guaranteed causal effects.
            </p>
          </div>
        </section>
      </div>

      {/* Key Drivers & Departmental Cost Exposure */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="rounded-xl bg-white dark:bg-[#17181C] border border-neutral-200/80 dark:border-neutral-800 p-6">
          <div className="flex items-center gap-2 mb-1">
            <Activity className="w-4 h-4 text-[#FF6B00]" />
            <h3 className="font-display text-base font-semibold text-[#171717] dark:text-white">
              Key Factors Associated with 90-Day Attrition
            </h3>
          </div>
          <p className="text-xs text-neutral-500 dark:text-neutral-400">
            Top standardized logistic regression coefficients (orange = higher exit odds, green = protective)
          </p>
          <div className="mt-3">
            <PlotlyChart data={factorsData} layout={factorsLayout} height={340} />
          </div>
        </section>

        <section className="rounded-xl bg-white dark:bg-[#17181C] border border-neutral-200/80 dark:border-neutral-800 p-6">
          <div className="flex items-center gap-2 mb-1">
            <DollarSign className="w-4 h-4 text-[#FF6B00]" />
            <h3 className="font-display text-base font-semibold text-[#171717] dark:text-white">
              Forecasted 90-Day Replacement Cost Exposure by Department
            </h3>
          </div>
          <p className="text-xs text-neutral-500 dark:text-neutral-400">
            Sum of predicted attrition probability multiplied by individual replacement cost (CAD)
          </p>
          <div className="mt-3">
            <PlotlyChart data={deptChartData} layout={deptChartLayout} height={340} />
          </div>
        </section>
      </div>

      {/* Departmental Forecast Table */}
      <section className="rounded-xl bg-white dark:bg-[#17181C] border border-neutral-200/80 dark:border-neutral-800 p-6">
        <div className="flex items-center justify-between gap-2 mb-4">
          <div className="flex items-center gap-2">
            <TrendingDown className="w-4 h-4 text-[#FF6B00]" />
            <h3 className="font-display text-base font-semibold text-[#171717] dark:text-white">
              Departmental 90-Day Attrition &amp; Financial Exposure Forecast
            </h3>
          </div>
          <span className="text-xs font-mono text-neutral-500 dark:text-neutral-400">
            Currency: CAD
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-neutral-200 dark:border-neutral-800 text-xs text-neutral-500 dark:text-neutral-400">
                <th className="py-2.5 pr-4 font-medium">Department</th>
                <th className="py-2.5 pr-4 font-medium text-right">Active Staff</th>
                <th className="py-2.5 pr-4 font-medium text-right">Avg 90d Risk</th>
                <th className="py-2.5 pr-4 font-medium text-right">Expected Exits (Baseline)</th>
                <th className="py-2.5 pr-4 font-medium text-right">Expected Cost (Baseline)</th>
                {hasWhatIfChanges && (
                  <>
                    <th className="py-2.5 pr-4 font-medium text-right text-emerald-600 dark:text-emerald-400">
                      Simulated Exits
                    </th>
                    <th className="py-2.5 font-medium text-right text-emerald-600 dark:text-emerald-400">
                      Simulated Cost
                    </th>
                  </>
                )}
              </tr>
            </thead>
            <tbody className="divide-y divide-neutral-100 dark:divide-neutral-800/80 text-xs sm:text-sm">
              {deptForecasts.map((row) => (
                <tr key={row.department} className="hover:bg-neutral-50 dark:hover:bg-neutral-800/40">
                  <td className="py-2.5 pr-4 font-medium text-[#171717] dark:text-white">
                    {row.department}
                  </td>
                  <td className="py-2.5 pr-4 text-right font-mono tabular-nums text-neutral-600 dark:text-neutral-300">
                    {row.headcount}
                  </td>
                  <td className="py-2.5 pr-4 text-right font-mono tabular-nums text-neutral-600 dark:text-neutral-300">
                    {row.avgRiskPct.toFixed(1)}%
                  </td>
                  <td className="py-2.5 pr-4 text-right font-mono tabular-nums font-semibold text-[#171717] dark:text-white">
                    {row.baseDepartures.toFixed(1)}
                  </td>
                  <td className="py-2.5 pr-4 text-right font-mono tabular-nums font-semibold text-[#171717] dark:text-white">
                    {formatCAD(row.baseCostCAD)}
                  </td>
                  {hasWhatIfChanges && (
                    <>
                      <td className="py-2.5 pr-4 text-right font-mono tabular-nums font-semibold text-emerald-600 dark:text-emerald-400">
                        {row.simDepartures.toFixed(1)}
                      </td>
                      <td className="py-2.5 text-right font-mono tabular-nums font-semibold text-emerald-600 dark:text-emerald-400">
                        {formatCAD(row.simCostCAD)}
                      </td>
                    </>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
