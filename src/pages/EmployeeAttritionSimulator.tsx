import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowDownRight,
  ArrowUpRight,
  CalendarClock,
  CheckCircle2,
  HeartHandshake,
  Play,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Sliders,
  Sparkles,
  UserCheck,
} from 'lucide-react';
import {
  simulateEmployeeProfile,
  type WorkforceModelSuite,
} from '../ml/attritionModel';
import type {
  ParsedDataset,
  SimulatorProfile,
  SimulatorResult,
} from '../types/workforce';

interface SimulatorInsightResponse {
  plainLanguageSummary: string;
  driverExplanation: string;
  supportiveActions: string[];
  responsibleUseNote: string;
}

interface SampleProfilePreset {
  id: string;
  title: string;
  subtitle: string;
  profile: SimulatorProfile;
}

interface EmployeeAttritionSimulatorProps {
  dataset: ParsedDataset;
  suite: WorkforceModelSuite;
  isDark: boolean;
}

const SAMPLE_PROFILES: SampleProfilePreset[] = [
  {
    id: 'field-high-risk',
    title: 'Field Drilling Engineer',
    subtitle: 'High overtime · Rotational · Low satisfaction',
    profile: {
      Department: 'Drilling',
      Job_Role: 'Drilling Engineer',
      Work_Location: 'Fort McMurray',
      Work_Arrangement: 'Field',
      Shift_Pattern: 'Rotational',
      Employment_Type: 'Permanent',
      Tenure_Months: 22,
      Annual_Salary_CAD: 124000,
      Overtime_Hours_Last_30_Days: 32,
      Workload_Score: 5,
      Job_Satisfaction_Score: 1,
      Work_Life_Balance_Score: 1,
      Manager_Support_Score: 2,
      Engagement_Score: 42,
      Performance_Rating: 4,
      Training_Hours_Last_90_Days: 6,
      Absence_Days_Last_90_Days: 4,
      Months_Since_Last_Promotion: 22,
    },
  },
  {
    id: 'corp-moderate-risk',
    title: 'Corporate IT Analyst',
    subtitle: 'Calgary · Overdue promotion · Moderate strain',
    profile: {
      Department: 'Corporate IT',
      Job_Role: 'IT Analyst',
      Work_Location: 'Calgary',
      Work_Arrangement: 'Office',
      Shift_Pattern: 'Day',
      Employment_Type: 'Permanent',
      Tenure_Months: 54,
      Annual_Salary_CAD: 82000,
      Overtime_Hours_Last_30_Days: 21,
      Workload_Score: 4,
      Job_Satisfaction_Score: 3,
      Work_Life_Balance_Score: 3,
      Manager_Support_Score: 2,
      Engagement_Score: 63,
      Performance_Rating: 3,
      Training_Hours_Last_90_Days: 12,
      Absence_Days_Last_90_Days: 2,
      Months_Since_Last_Promotion: 44,
    },
  },
  {
    id: 'eng-low-risk',
    title: 'Senior Project Engineer',
    subtitle: 'Calgary · Balanced workload · Strong support',
    profile: {
      Department: 'Engineering',
      Job_Role: 'Project Engineer',
      Work_Location: 'Calgary',
      Work_Arrangement: 'Office',
      Shift_Pattern: 'Day',
      Employment_Type: 'Permanent',
      Tenure_Months: 112,
      Annual_Salary_CAD: 146000,
      Overtime_Hours_Last_30_Days: 7,
      Workload_Score: 2,
      Job_Satisfaction_Score: 5,
      Work_Life_Balance_Score: 4,
      Manager_Support_Score: 5,
      Engagement_Score: 91,
      Performance_Rating: 4,
      Training_Hours_Last_90_Days: 38,
      Absence_Days_Last_90_Days: 1,
      Months_Since_Last_Promotion: 11,
    },
  },
];

function uniqueSorted(values: string[], ensureValue?: string): string[] {
  const set = new Set(values.map((v) => v.trim()).filter((v) => v.length > 0));
  if (ensureValue && ensureValue.trim().length > 0) set.add(ensureValue.trim());
  return Array.from(set).sort();
}

export function EmployeeAttritionSimulator({
  dataset,
  suite,
  isDark,
}: EmployeeAttritionSimulatorProps) {
  const [selectedPresetId, setSelectedPresetId] = useState<string>(SAMPLE_PROFILES[0].id);
  const [profile, setProfile] = useState<SimulatorProfile>(SAMPLE_PROFILES[0].profile);
  const [evaluatedProfile, setEvaluatedProfile] = useState<SimulatorProfile>(
    SAMPLE_PROFILES[0].profile
  );
  const [result, setResult] = useState<SimulatorResult>(() =>
    simulateEmployeeProfile(suite, SAMPLE_PROFILES[0].profile)
  );
  const [isDirty, setIsDirty] = useState(false);

  const [aiExplanation, setAiExplanation] = useState<SimulatorInsightResponse | null>(null);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);

  const options = useMemo(() => {
    const all = dataset.records;
    return {
      departments: uniqueSorted(
        all.map((r) => r.Department),
        profile.Department
      ),
      jobRoles: uniqueSorted(
        all.map((r) => r.Job_Role),
        profile.Job_Role
      ),
      locations: uniqueSorted(
        all.map((r) => r.Work_Location),
        profile.Work_Location
      ),
      shifts: uniqueSorted(
        all.map((r) => r.Shift_Pattern),
        profile.Shift_Pattern
      ),
      arrangements: uniqueSorted(
        all.map((r) => r.Work_Arrangement),
        profile.Work_Arrangement
      ),
      employmentTypes: uniqueSorted(
        all.map((r) => r.Employment_Type),
        profile.Employment_Type
      ),
    };
  }, [dataset.records, profile]);

  const fetchAiExplanation = useCallback(
    async (targetProfile: SimulatorProfile, targetResult: SimulatorResult) => {
      setAiLoading(true);
      setAiError(null);
      try {
        const res = await fetch('/api/insights/simulator', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            profile: targetProfile,
            prediction: {
              prob30Pct:
                targetResult.prob30 !== null
                  ? Number((targetResult.prob30 * 100).toFixed(1))
                  : null,
              prob60Pct:
                targetResult.prob60 !== null
                  ? Number((targetResult.prob60 * 100).toFixed(1))
                  : null,
              prob90Pct: Number((targetResult.prob90 * 100).toFixed(1)),
              stayProb90Pct: Number((targetResult.stayProb90 * 100).toFixed(1)),
              riskTier: targetResult.riskTier,
              mostLikelyWindow: targetResult.mostLikelyWindow,
              topFactors: targetResult.contributions.slice(0, 5).map((c) => ({
                factor: c.label,
                direction: c.direction,
                logOddsImpact: Number(c.impactLogOdds.toFixed(3)),
                detail: c.detail,
              })),
            },
          }),
        });
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.error || 'Failed to generate AI explanation.');
        }
        setAiExplanation(data as SimulatorInsightResponse);
      } catch (err) {
        setAiError(err instanceof Error ? err.message : 'Unable to reach AI explanation service.');
      } finally {
        setAiLoading(false);
      }
    },
    []
  );

  // Re-evaluate whenever underlying dataset/model suite reloads
  useEffect(() => {
    const freshResult = simulateEmployeeProfile(suite, evaluatedProfile);
    setResult(freshResult);
  }, [suite, evaluatedProfile]);

  // Load initial AI explanation once on mount
  useEffect(() => {
    const initial = simulateEmployeeProfile(suite, SAMPLE_PROFILES[0].profile);
    setResult(initial);
    fetchAiExplanation(SAMPLE_PROFILES[0].profile, initial);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const updateField = <K extends keyof SimulatorProfile>(
    key: K,
    value: SimulatorProfile[K]
  ) => {
    setProfile((prev) => ({ ...prev, [key]: value }));
    setSelectedPresetId('');
    setIsDirty(true);
  };

  const handleSelectPreset = (preset: SampleProfilePreset) => {
    setSelectedPresetId(preset.id);
    setProfile(preset.profile);
    setEvaluatedProfile(preset.profile);
    const nextResult = simulateEmployeeProfile(suite, preset.profile);
    setResult(nextResult);
    setIsDirty(false);
    fetchAiExplanation(preset.profile, nextResult);
  };

  const handleResetMedian = () => {
    setSelectedPresetId('');
    setProfile(suite.referenceProfile);
    setEvaluatedProfile(suite.referenceProfile);
    const nextResult = simulateEmployeeProfile(suite, suite.referenceProfile);
    setResult(nextResult);
    setIsDirty(false);
    fetchAiExplanation(suite.referenceProfile, nextResult);
  };

  const handlePredict = () => {
    const nextResult = simulateEmployeeProfile(suite, profile);
    setEvaluatedProfile(profile);
    setResult(nextResult);
    setIsDirty(false);
    fetchAiExplanation(profile, nextResult);
  };

  // Circular SVG Gauge geometry
  const gaugeRadius = 74;
  const gaugeCircumference = 2 * Math.PI * gaugeRadius;
  const clampedProb = Math.min(1, Math.max(0, result.prob90));
  const strokeDashoffset = gaugeCircumference * (1 - clampedProb);

  const gaugeTone =
    result.riskTier === 'High'
      ? { stroke: '#EF4444', text: 'text-red-600 dark:text-red-400', label: 'High Attrition Risk' }
      : result.riskTier === 'Elevated'
      ? { stroke: '#FF6B00', text: 'text-[#FF6B00] dark:text-[#FF8C42]', label: 'Elevated Attrition Risk' }
      : result.riskTier === 'Moderate'
      ? { stroke: '#F59E0B', text: 'text-amber-600 dark:text-amber-400', label: 'Moderate Attrition Risk' }
      : { stroke: '#10B981', text: 'text-emerald-600 dark:text-emerald-400', label: 'Low Attrition Risk' };

  const retentionSummaryText =
    result.riskTier === 'High'
      ? `High near-term departure signal: this hypothetical profile carries a ${(result.prob90 * 100).toFixed(1)}% model-estimated 90-day resignation likelihood (${(result.stayProb90 * 100).toFixed(1)}% retention probability). Proactive manager check-ins and workload relief are strongly indicated.`
      : result.riskTier === 'Elevated'
      ? `Elevated departure risk: ${(result.prob90 * 100).toFixed(1)}% model-estimated 90-day resignation probability versus ${(result.stayProb90 * 100).toFixed(1)}% likelihood of remaining employed. Targeted supportive adjustments could materially lower risk.`
      : result.riskTier === 'Moderate'
      ? `Moderate retention outlook: ${(result.stayProb90 * 100).toFixed(1)}% estimated 90-day retention probability with specific addressable friction points flagged below.`
      : `Strong retention outlook: ${(result.stayProb90 * 100).toFixed(1)}% model-estimated probability of remaining employed beyond 90 days. Maintain current workload balance and support practices.`;

  const maxIntervalProb = Math.max(
    0.05,
    result.window0To30 ?? 0,
    result.window31To60 ?? 0,
    result.window61To90 ?? 0
  );

  const maxAbsContribution = Math.max(
    0.15,
    ...result.contributions.map((c) => Math.abs(c.impactLogOdds))
  );

  return (
    <div className="space-y-6">
      {/* Responsible Use & Hypothetical Profile Notice */}
      <div className="rounded-xl bg-[#FFF0E5]/70 dark:bg-[#FF6B00]/10 border border-[#FF8C42]/30 dark:border-[#FF6B00]/30 px-4 py-3.5 flex items-start gap-3">
        <ShieldCheck className="w-5 h-5 text-[#FF6B00] shrink-0 mt-0.5" />
        <div className="text-xs text-neutral-700 dark:text-neutral-300 leading-relaxed">
          <span className="font-semibold text-[#171717] dark:text-white">
            Hypothetical Scenario & Supportive Planning Only:
          </span>{' '}
          This simulator runs hypothetical employee profiles through the trained 30-, 60-, and
          90-day logistic regression models to illustrate retention dynamics and supportive
          workplace improvements. Do not use individual simulations to rank identifiable employees
          or make adverse employment decisions.
        </div>
      </div>

      {/* Preloaded Demonstration Profiles */}
      <section className="rounded-xl bg-white dark:bg-[#17181C] border border-neutral-200/80 dark:border-neutral-800 p-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
          <div>
            <h2 className="font-display text-sm font-semibold text-[#171717] dark:text-white">
              Demonstration Profiles
            </h2>
            <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-0.5">
              Load a prebuilt Forge Oil and Gas scenario or customize inputs below before running
              prediction.
            </p>
          </div>
          <button
            type="button"
            onClick={handleResetMedian}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-neutral-200 dark:border-neutral-700 text-xs font-medium text-neutral-700 dark:text-neutral-200 hover:bg-neutral-50 dark:hover:bg-neutral-800 transition-colors self-start sm:self-auto"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Load Workforce Median
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          {SAMPLE_PROFILES.map((preset) => {
            const active = selectedPresetId === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => handleSelectPreset(preset)}
                className={`text-left rounded-lg border p-3.5 transition-all ${
                  active
                    ? 'border-[#FF6B00] bg-[#FFF0E5]/70 dark:bg-[#FF6B00]/15'
                    : 'border-neutral-200 dark:border-neutral-800 bg-[#F8F9FC] dark:bg-[#121317] hover:border-[#FF8C42]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-display text-sm font-semibold text-[#171717] dark:text-white">
                    {preset.title}
                  </span>
                  {active && (
                    <span className="text-[11px] font-semibold text-[#FF6B00] dark:text-[#FF8C42]">
                      Active
                    </span>
                  )}
                </div>
                <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-1">
                  {preset.subtitle}
                </p>
              </button>
            );
          })}
        </div>
      </section>

      {/* Main Split Grid: Profile Form (left) + Simulation Results (right) */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Left: Hypothetical Employee Form */}
        <section className="xl:col-span-5 rounded-xl bg-white dark:bg-[#17181C] border border-neutral-200/80 dark:border-neutral-800 p-5 space-y-6">
          <div className="flex items-center justify-between gap-2 pb-3 border-b border-neutral-100 dark:border-neutral-800">
            <div className="flex items-center gap-2">
              <Sliders className="w-4 h-4 text-[#FF6B00]" />
              <h2 className="font-display text-base font-semibold text-[#171717] dark:text-white">
                Hypothetical Profile Inputs
              </h2>
            </div>
            {isDirty && (
              <span className="text-[11px] font-medium text-[#FF6B00] dark:text-[#FF8C42]">
                Modified · Ready to predict
              </span>
            )}
          </div>

          {/* Group 1: Role & Work Context */}
          <div className="space-y-3">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-neutral-500 dark:text-neutral-400">
              Role & Location
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="block">
                <span className="block text-xs font-medium text-neutral-600 dark:text-neutral-300 mb-1">
                  Department
                </span>
                <select
                  value={profile.Department}
                  onChange={(e) => updateField('Department', e.target.value)}
                  className="w-full rounded-lg border border-neutral-200 dark:border-neutral-700 bg-[#F8F9FC] dark:bg-[#121317] px-3 py-2 text-sm text-[#171717] dark:text-white focus:outline-none focus:border-[#FF6B00]"
                >
                  {options.departments.map((opt) => (
                    <option key={opt} value={opt}>
                      {opt}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block">
                <span className="block text-xs font-medium text-neutral-600 dark:text-neutral-300 mb-1">
                  Job Role
                </span>
                <select
                  value={profile.Job_Role}
                  onChange={(e) => updateField('Job_Role', e.target.value)}
                  className="w-full rounded-lg border border-neutral-200 dark:border-neutral-700 bg-[#F8F9FC] dark:bg-[#121317] px-3 py-2 text-sm text-[#171717] dark:text-white focus:outline-none focus:border-[#FF6B00]"
                >
                  {options.jobRoles.map((opt) => (
                    <option key={opt} value={opt}>
                      {opt}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block">
                <span className="block text-xs font-medium text-neutral-600 dark:text-neutral-300 mb-1">
                  Work Location
                </span>
                <select
                  value={profile.Work_Location}
                  onChange={(e) => updateField('Work_Location', e.target.value)}
                  className="w-full rounded-lg border border-neutral-200 dark:border-neutral-700 bg-[#F8F9FC] dark:bg-[#121317] px-3 py-2 text-sm text-[#171717] dark:text-white focus:outline-none focus:border-[#FF6B00]"
                >
                  {options.locations.map((opt) => (
                    <option key={opt} value={opt}>
                      {opt}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block">
                <span className="block text-xs font-medium text-neutral-600 dark:text-neutral-300 mb-1">
                  Shift Pattern
                </span>
                <select
                  value={profile.Shift_Pattern}
                  onChange={(e) => updateField('Shift_Pattern', e.target.value)}
                  className="w-full rounded-lg border border-neutral-200 dark:border-neutral-700 bg-[#F8F9FC] dark:bg-[#121317] px-3 py-2 text-sm text-[#171717] dark:text-white focus:outline-none focus:border-[#FF6B00]"
                >
                  {options.shifts.map((opt) => (
                    <option key={opt} value={opt}>
                      {opt}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          </div>

          {/* Group 2: Compensation, Tenure & Overtime */}
          <div className="space-y-4">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-neutral-500 dark:text-neutral-400">
              Compensation, Tenure & Workload
            </h3>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="block">
                <span className="block text-xs font-medium text-neutral-600 dark:text-neutral-300 mb-1">
                  Annual Salary (CAD)
                </span>
                <input
                  type="number"
                  min={45000}
                  max={250000}
                  step={1000}
                  value={profile.Annual_Salary_CAD}
                  onChange={(e) =>
                    updateField(
                      'Annual_Salary_CAD',
                      Math.max(40000, Math.min(300000, Number(e.target.value) || 40000))
                    )
                  }
                  className="w-full rounded-lg border border-neutral-200 dark:border-neutral-700 bg-[#F8F9FC] dark:bg-[#121317] px-3 py-2 text-sm text-[#171717] dark:text-white tabular-nums focus:outline-none focus:border-[#FF6B00]"
                />
              </label>

              <label className="block">
                <span className="block text-xs font-medium text-neutral-600 dark:text-neutral-300 mb-1">
                  Employee Tenure (Months)
                </span>
                <input
                  type="number"
                  min={1}
                  max={360}
                  step={1}
                  value={profile.Tenure_Months}
                  onChange={(e) =>
                    updateField(
                      'Tenure_Months',
                      Math.max(1, Math.min(360, Number(e.target.value) || 1))
                    )
                  }
                  className="w-full rounded-lg border border-neutral-200 dark:border-neutral-700 bg-[#F8F9FC] dark:bg-[#121317] px-3 py-2 text-sm text-[#171717] dark:text-white tabular-nums focus:outline-none focus:border-[#FF6B00]"
                />
              </label>
            </div>

            <div>
              <div className="flex justify-between text-xs mb-1.5">
                <span className="font-medium text-neutral-600 dark:text-neutral-300">
                  Monthly Overtime (Hours)
                </span>
                <span className="font-mono font-semibold text-[#171717] dark:text-white tabular-nums">
                  {profile.Overtime_Hours_Last_30_Days} hrs
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={60}
                step={1}
                value={profile.Overtime_Hours_Last_30_Days}
                onChange={(e) =>
                  updateField('Overtime_Hours_Last_30_Days', Number(e.target.value))
                }
                className="forge-slider w-full"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <div className="flex justify-between text-xs mb-1.5">
                  <span className="font-medium text-neutral-600 dark:text-neutral-300">
                    Workload (1–5)
                  </span>
                  <span className="font-mono font-semibold text-[#171717] dark:text-white tabular-nums">
                    {profile.Workload_Score}/5
                  </span>
                </div>
                <input
                  type="range"
                  min={1}
                  max={5}
                  step={1}
                  value={profile.Workload_Score}
                  onChange={(e) => updateField('Workload_Score', Number(e.target.value))}
                  className="forge-slider w-full"
                />
              </div>

              <div>
                <div className="flex justify-between text-xs mb-1.5">
                  <span className="font-medium text-neutral-600 dark:text-neutral-300">
                    Job Satisfaction (1–5)
                  </span>
                  <span className="font-mono font-semibold text-[#171717] dark:text-white tabular-nums">
                    {profile.Job_Satisfaction_Score}/5
                  </span>
                </div>
                <input
                  type="range"
                  min={1}
                  max={5}
                  step={1}
                  value={profile.Job_Satisfaction_Score}
                  onChange={(e) => updateField('Job_Satisfaction_Score', Number(e.target.value))}
                  className="forge-slider w-full"
                />
              </div>

              <div>
                <div className="flex justify-between text-xs mb-1.5">
                  <span className="font-medium text-neutral-600 dark:text-neutral-300">
                    Work-Life Balance (1–5)
                  </span>
                  <span className="font-mono font-semibold text-[#171717] dark:text-white tabular-nums">
                    {profile.Work_Life_Balance_Score}/5
                  </span>
                </div>
                <input
                  type="range"
                  min={1}
                  max={5}
                  step={1}
                  value={profile.Work_Life_Balance_Score}
                  onChange={(e) => updateField('Work_Life_Balance_Score', Number(e.target.value))}
                  className="forge-slider w-full"
                />
              </div>

              <div>
                <div className="flex justify-between text-xs mb-1.5">
                  <span className="font-medium text-neutral-600 dark:text-neutral-300">
                    Manager Support (1–5)
                  </span>
                  <span className="font-mono font-semibold text-[#171717] dark:text-white tabular-nums">
                    {profile.Manager_Support_Score}/5
                  </span>
                </div>
                <input
                  type="range"
                  min={1}
                  max={5}
                  step={1}
                  value={profile.Manager_Support_Score}
                  onChange={(e) => updateField('Manager_Support_Score', Number(e.target.value))}
                  className="forge-slider w-full"
                />
              </div>
            </div>
          </div>

          {/* Group 3: Engagement, Growth & Transparent Model Defaults */}
          <div className="space-y-4">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-neutral-500 dark:text-neutral-400">
              Engagement, Growth & Performance
            </h3>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <div className="flex justify-between text-xs mb-1.5">
                  <span className="font-medium text-neutral-600 dark:text-neutral-300">
                    Engagement (0–100)
                  </span>
                  <span className="font-mono font-semibold text-[#171717] dark:text-white tabular-nums">
                    {profile.Engagement_Score}
                  </span>
                </div>
                <input
                  type="range"
                  min={10}
                  max={100}
                  step={1}
                  value={profile.Engagement_Score}
                  onChange={(e) => updateField('Engagement_Score', Number(e.target.value))}
                  className="forge-slider w-full"
                />
              </div>

              <div>
                <div className="flex justify-between text-xs mb-1.5">
                  <span className="font-medium text-neutral-600 dark:text-neutral-300">
                    Performance Rating (1–5)
                  </span>
                  <span className="font-mono font-semibold text-[#171717] dark:text-white tabular-nums">
                    {profile.Performance_Rating}/5
                  </span>
                </div>
                <input
                  type="range"
                  min={1}
                  max={5}
                  step={1}
                  value={profile.Performance_Rating}
                  onChange={(e) => updateField('Performance_Rating', Number(e.target.value))}
                  className="forge-slider w-full"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="block">
                <span className="block text-xs font-medium text-neutral-600 dark:text-neutral-300 mb-1">
                  Training Hours (Last 90d)
                </span>
                <input
                  type="number"
                  min={0}
                  max={160}
                  step={1}
                  value={profile.Training_Hours_Last_90_Days}
                  onChange={(e) =>
                    updateField(
                      'Training_Hours_Last_90_Days',
                      Math.max(0, Math.min(160, Number(e.target.value) || 0))
                    )
                  }
                  className="w-full rounded-lg border border-neutral-200 dark:border-neutral-700 bg-[#F8F9FC] dark:bg-[#121317] px-3 py-2 text-sm text-[#171717] dark:text-white tabular-nums focus:outline-none focus:border-[#FF6B00]"
                />
              </label>

              <label className="block">
                <span className="block text-xs font-medium text-neutral-600 dark:text-neutral-300 mb-1">
                  Months Since Last Promotion
                </span>
                <input
                  type="number"
                  min={0}
                  max={180}
                  step={1}
                  value={profile.Months_Since_Last_Promotion}
                  onChange={(e) =>
                    updateField(
                      'Months_Since_Last_Promotion',
                      Math.max(0, Math.min(180, Number(e.target.value) || 0))
                    )
                  }
                  className="w-full rounded-lg border border-neutral-200 dark:border-neutral-700 bg-[#F8F9FC] dark:bg-[#121317] px-3 py-2 text-sm text-[#171717] dark:text-white tabular-nums focus:outline-none focus:border-[#FF6B00]"
                />
              </label>
            </div>

            {/* Transparent Additional Model Features */}
            <div className="pt-2 border-t border-neutral-100 dark:border-neutral-800">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-neutral-400 dark:text-neutral-500 mb-2.5">
                Additional Model Features (Editable Defaults)
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <label className="block">
                  <span className="block text-[11px] text-neutral-500 dark:text-neutral-400 mb-1">
                    Arrangement
                  </span>
                  <select
                    value={profile.Work_Arrangement}
                    onChange={(e) => updateField('Work_Arrangement', e.target.value)}
                    className="w-full rounded-lg border border-neutral-200 dark:border-neutral-700 bg-[#F8F9FC] dark:bg-[#121317] px-2.5 py-1.5 text-xs text-[#171717] dark:text-white focus:outline-none focus:border-[#FF6B00]"
                  >
                    {options.arrangements.map((opt) => (
                      <option key={opt} value={opt}>
                        {opt}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="block">
                  <span className="block text-[11px] text-neutral-500 dark:text-neutral-400 mb-1">
                    Employment
                  </span>
                  <select
                    value={profile.Employment_Type}
                    onChange={(e) => updateField('Employment_Type', e.target.value)}
                    className="w-full rounded-lg border border-neutral-200 dark:border-neutral-700 bg-[#F8F9FC] dark:bg-[#121317] px-2.5 py-1.5 text-xs text-[#171717] dark:text-white focus:outline-none focus:border-[#FF6B00]"
                  >
                    {options.employmentTypes.map((opt) => (
                      <option key={opt} value={opt}>
                        {opt}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="block">
                  <span className="block text-[11px] text-neutral-500 dark:text-neutral-400 mb-1">
                    Absence (90d)
                  </span>
                  <input
                    type="number"
                    min={0}
                    max={30}
                    step={1}
                    value={profile.Absence_Days_Last_90_Days}
                    onChange={(e) =>
                      updateField(
                        'Absence_Days_Last_90_Days',
                        Math.max(0, Math.min(30, Number(e.target.value) || 0))
                      )
                    }
                    className="w-full rounded-lg border border-neutral-200 dark:border-neutral-700 bg-[#F8F9FC] dark:bg-[#121317] px-2.5 py-1.5 text-xs text-[#171717] dark:text-white tabular-nums focus:outline-none focus:border-[#FF6B00]"
                  />
                </label>
              </div>
            </div>
          </div>

          {/* Primary Predict Action */}
          <button
            type="button"
            onClick={handlePredict}
            className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-[#FF6B00] hover:bg-[#e55f00] active:bg-[#d65700] text-white font-display font-semibold text-sm px-5 py-3 shadow-sm transition-colors cursor-pointer"
          >
            <Play className="w-4 h-4 fill-current" />
            Predict Employee Attrition
          </button>
        </section>

        {/* Right: Prediction Output, Gauge, Timeline, Factors & AI Narrative */}
        <div className="xl:col-span-7 space-y-6">
          {/* Gauge & Horizon Summary */}
          <section className="rounded-xl bg-white dark:bg-[#17181C] border border-neutral-200/80 dark:border-neutral-800 p-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-4 border-b border-neutral-100 dark:border-neutral-800">
              <div>
                <h2 className="font-display text-base font-semibold text-[#171717] dark:text-white">
                  Attrition & Retention Forecast
                </h2>
                <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-0.5">
                  {evaluatedProfile.Job_Role} · {evaluatedProfile.Department} ·{' '}
                  {evaluatedProfile.Work_Location} · {evaluatedProfile.Shift_Pattern} Shift
                </p>
              </div>
              <span className={`text-xs font-semibold ${gaugeTone.text}`}>
                {gaugeTone.label}
              </span>
            </div>

            <div className="mt-6 grid grid-cols-1 md:grid-cols-12 gap-6 items-center">
              {/* Animated Circular Gauge */}
              <div className="md:col-span-5 flex flex-col items-center justify-center">
                <div className="relative w-44 h-44 flex items-center justify-center">
                  <svg className="w-44 h-44 -rotate-90" viewBox="0 0 180 180">
                    <circle
                      cx="90"
                      cy="90"
                      r={gaugeRadius}
                      fill="none"
                      stroke={isDark ? '#27272a' : '#f1f5f9'}
                      strokeWidth="14"
                    />
                    <circle
                      cx="90"
                      cy="90"
                      r={gaugeRadius}
                      fill="none"
                      stroke={gaugeTone.stroke}
                      strokeWidth="14"
                      strokeLinecap="round"
                      strokeDasharray={gaugeCircumference}
                      strokeDashoffset={strokeDashoffset}
                      className="transition-all duration-700 ease-out"
                    />
                  </svg>
                  <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
                    <span className="text-[11px] font-medium uppercase tracking-wider text-neutral-500 dark:text-neutral-400">
                      90-Day Exit Risk
                    </span>
                    <span className="font-display text-3xl font-bold text-[#171717] dark:text-white tabular-nums mt-0.5">
                      {(result.prob90 * 100).toFixed(1)}%
                    </span>
                    <span className="text-[11px] text-neutral-500 dark:text-neutral-400 tabular-nums mt-0.5">
                      Remain: {(result.stayProb90 * 100).toFixed(1)}%
                    </span>
                  </div>
                </div>
              </div>

              {/* Horizon Probability Cards + Retention Summary */}
              <div className="md:col-span-7 space-y-4">
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  <div className="rounded-lg bg-[#F8F9FC] dark:bg-[#121317] border border-neutral-200/70 dark:border-neutral-800 p-3">
                    <div className="text-[11px] text-neutral-500 dark:text-neutral-400">
                      Within 30 Days
                    </div>
                    <div className="font-display text-lg font-bold text-[#171717] dark:text-white tabular-nums mt-1">
                      {result.prob30 !== null ? `${(result.prob30 * 100).toFixed(1)}%` : 'N/A'}
                    </div>
                  </div>
                  <div className="rounded-lg bg-[#F8F9FC] dark:bg-[#121317] border border-neutral-200/70 dark:border-neutral-800 p-3">
                    <div className="text-[11px] text-neutral-500 dark:text-neutral-400">
                      Within 60 Days
                    </div>
                    <div className="font-display text-lg font-bold text-[#171717] dark:text-white tabular-nums mt-1">
                      {result.prob60 !== null ? `${(result.prob60 * 100).toFixed(1)}%` : 'N/A'}
                    </div>
                  </div>
                  <div className="rounded-lg bg-[#FFF0E5]/60 dark:bg-[#FF6B00]/10 border border-[#FF8C42]/40 dark:border-[#FF6B00]/30 p-3">
                    <div className="text-[11px] text-[#FF6B00] dark:text-[#FF8C42] font-medium">
                      Within 90 Days
                    </div>
                    <div className="font-display text-lg font-bold text-[#171717] dark:text-white tabular-nums mt-1">
                      {(result.prob90 * 100).toFixed(1)}%
                    </div>
                  </div>
                  <div className="rounded-lg bg-emerald-50/70 dark:bg-emerald-500/10 border border-emerald-200/80 dark:border-emerald-500/30 p-3">
                    <div className="text-[11px] text-emerald-700 dark:text-emerald-400 font-medium">
                      Stay (&gt;90 Days)
                    </div>
                    <div className="font-display text-lg font-bold text-emerald-700 dark:text-emerald-300 tabular-nums mt-1">
                      {(result.stayProb90 * 100).toFixed(1)}%
                    </div>
                  </div>
                </div>

                <div className="rounded-lg bg-[#F8F9FC] dark:bg-[#121317] border border-neutral-200/70 dark:border-neutral-800 p-3.5 flex items-start gap-2.5">
                  <UserCheck className="w-4 h-4 text-[#FF6B00] shrink-0 mt-0.5" />
                  <p className="text-xs text-neutral-600 dark:text-neutral-300 leading-relaxed">
                    {retentionSummaryText}
                  </p>
                </div>
              </div>
            </div>

            {/* Forecast Timeline & Conditional Resignation Windows */}
            <div className="mt-6 pt-5 border-t border-neutral-100 dark:border-neutral-800">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-3">
                <div className="flex items-center gap-2">
                  <CalendarClock className="w-4 h-4 text-[#FF6B00]" />
                  <h3 className="font-display text-sm font-semibold text-[#171717] dark:text-white">
                    90-Day Forecast Timeline & Most Likely Window
                  </h3>
                </div>
                {result.mostLikelyWindow && (
                  <span className="text-xs font-semibold text-[#FF6B00] dark:text-[#FF8C42] tabular-nums">
                    Peak Window: {result.mostLikelyWindow}
                  </span>
                )}
              </div>

              {result.window0To30 !== null &&
              result.window31To60 !== null &&
              result.window61To90 !== null ? (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  {[
                    {
                      label: '0–30 Days',
                      intervalProb: result.window0To30,
                      cumulativeProb: result.prob30 ?? 0,
                      color: 'bg-[#FF6B00]',
                    },
                    {
                      label: '31–60 Days',
                      intervalProb: result.window31To60,
                      cumulativeProb: result.prob60 ?? 0,
                      color: 'bg-[#FF8C42]',
                    },
                    {
                      label: '61–90 Days',
                      intervalProb: result.window61To90,
                      cumulativeProb: result.prob90,
                      color: 'bg-amber-500',
                    },
                  ].map((win) => {
                    const isPeak = result.mostLikelyWindow === win.label;
                    const widthPct = Math.min(100, (win.intervalProb / maxIntervalProb) * 100);
                    return (
                      <div
                        key={win.label}
                        className={`rounded-lg border p-3 ${
                          isPeak
                            ? 'border-[#FF6B00] bg-[#FFF0E5]/50 dark:bg-[#FF6B00]/10'
                            : 'border-neutral-200/80 dark:border-neutral-800 bg-[#F8F9FC] dark:bg-[#121317]'
                        }`}
                      >
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-semibold text-[#171717] dark:text-white">
                            {win.label}
                          </span>
                          <span className="font-mono font-semibold text-[#171717] dark:text-white tabular-nums">
                            +{(win.intervalProb * 100).toFixed(1)}%
                          </span>
                        </div>
                        <div className="mt-2 h-2 w-full rounded-full bg-neutral-200/80 dark:bg-neutral-800 overflow-hidden">
                          <div
                            className={`h-full rounded-full ${win.color} transition-all duration-500`}
                            style={{ width: `${Math.max(4, widthPct)}%` }}
                          />
                        </div>
                        <div className="mt-1.5 text-[11px] text-neutral-500 dark:text-neutral-400 tabular-nums">
                          Cumulative by end of window: {(win.cumulativeProb * 100).toFixed(1)}%
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : null}

              <p className="mt-3 text-[11px] text-neutral-500 dark:text-neutral-400 leading-relaxed">
                {result.windowConfidenceNote}
              </p>
            </div>
          </section>

          {/* Main Workplace Factors + Supportive Retention Interventions */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Workplace Factor Contributions */}
            <section className="rounded-xl bg-white dark:bg-[#17181C] border border-neutral-200/80 dark:border-neutral-800 p-5">
              <h3 className="font-display text-sm font-semibold text-[#171717] dark:text-white">
                Main Factors Influencing Prediction
              </h3>
              <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-0.5 mb-4">
                Model log-odds contributions relative to the training workforce baseline.
              </p>

              <div className="space-y-3">
                {result.contributions.map((factor) => {
                  const isRisk = factor.direction === 'increases_risk';
                  const barPct = Math.min(
                    100,
                    (Math.abs(factor.impactLogOdds) / maxAbsContribution) * 100
                  );
                  return (
                    <div key={factor.feature} className="space-y-1">
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <div className="flex items-center gap-1.5 min-w-0">
                          {isRisk ? (
                            <ArrowUpRight className="w-3.5 h-3.5 text-[#FF6B00] shrink-0" />
                          ) : (
                            <ArrowDownRight className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                          )}
                          <span className="font-medium text-[#171717] dark:text-white truncate">
                            {factor.label}
                          </span>
                        </div>
                        <span
                          className={`font-mono text-[11px] font-semibold tabular-nums shrink-0 ${
                            isRisk
                              ? 'text-[#FF6B00] dark:text-[#FF8C42]'
                              : 'text-emerald-600 dark:text-emerald-400'
                          }`}
                        >
                          {factor.impactLogOdds >= 0 ? '+' : ''}
                          {factor.impactLogOdds.toFixed(2)}
                        </span>
                      </div>
                      <div className="h-1.5 w-full rounded-full bg-neutral-100 dark:bg-neutral-800 overflow-hidden">
                        <div
                          className={`h-full rounded-full transition-all duration-500 ${
                            isRisk ? 'bg-[#FF6B00]' : 'bg-emerald-500'
                          }`}
                          style={{ width: `${Math.max(5, barPct)}%` }}
                        />
                      </div>
                      <div className="text-[11px] text-neutral-500 dark:text-neutral-400">
                        {factor.detail}
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>

            {/* Recommended Supportive Interventions */}
            <section className="rounded-xl bg-white dark:bg-[#17181C] border border-neutral-200/80 dark:border-neutral-800 p-5">
              <div className="flex items-center gap-2">
                <HeartHandshake className="w-4 h-4 text-[#FF6B00]" />
                <h3 className="font-display text-sm font-semibold text-[#171717] dark:text-white">
                  Recommended Supportive Actions
                </h3>
              </div>
              <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-0.5 mb-4">
                Constructive workplace adjustments tailored to this scenario&apos;s inputs.
              </p>

              <ul className="space-y-3">
                {result.interventions.map((action, idx) => (
                  <li
                    key={idx}
                    className="rounded-lg bg-[#F8F9FC] dark:bg-[#121317] border border-neutral-200/70 dark:border-neutral-800 p-3 flex items-start gap-2.5"
                  >
                    <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
                    <span className="text-xs text-neutral-700 dark:text-neutral-300 leading-relaxed">
                      {action}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          </div>

          {/* AI Plain-Business-Language Explanation */}
          <section className="rounded-xl bg-white dark:bg-[#17181C] border border-neutral-200/80 dark:border-neutral-800 p-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-neutral-100 dark:border-neutral-800">
              <div className="flex items-center gap-2">
                <div className="w-7 h-7 rounded-lg bg-[#FFF0E5] dark:bg-[#FF6B00]/15 flex items-center justify-center text-[#FF6B00]">
                  <Sparkles className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="font-display text-sm font-semibold text-[#171717] dark:text-white">
                    AI Plain-Language Business Explanation
                  </h3>
                  <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
                    Translates statistical probabilities into clear guidance for leadership
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => fetchAiExplanation(evaluatedProfile, result)}
                disabled={aiLoading}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-neutral-200 dark:border-neutral-700 text-xs font-medium text-neutral-700 dark:text-neutral-200 hover:bg-neutral-50 dark:hover:bg-neutral-800 disabled:opacity-50 transition-colors self-start sm:self-auto"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${aiLoading ? 'animate-spin' : ''}`} />
                {aiLoading ? 'Explaining...' : 'Refresh Explanation'}
              </button>
            </div>

            {aiError && (
              <div className="mt-4 rounded-lg bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900/50 px-3.5 py-3 flex items-start gap-2.5 text-xs text-red-700 dark:text-red-300">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{aiError}</span>
              </div>
            )}

            {aiLoading && !aiExplanation && (
              <div className="mt-4 space-y-2.5 animate-pulse">
                <div className="h-3.5 bg-neutral-200 dark:bg-neutral-800 rounded w-3/4" />
                <div className="h-3.5 bg-neutral-200 dark:bg-neutral-800 rounded w-full" />
                <div className="h-3.5 bg-neutral-200 dark:bg-neutral-800 rounded w-5/6" />
              </div>
            )}

            {aiExplanation && (
              <div className="mt-4 space-y-4 text-xs text-neutral-700 dark:text-neutral-300 leading-relaxed">
                <div>
                  <div className="font-semibold text-[#171717] dark:text-white mb-1">
                    Business Summary
                  </div>
                  <p>{aiExplanation.plainLanguageSummary}</p>
                </div>

                <div>
                  <div className="font-semibold text-[#171717] dark:text-white mb-1">
                    Key Statistical Drivers
                  </div>
                  <p>{aiExplanation.driverExplanation}</p>
                </div>

                <div>
                  <div className="font-semibold text-[#171717] dark:text-white mb-1.5">
                    Constructive Retention Actions
                  </div>
                  <ul className="space-y-1.5 list-disc list-inside text-neutral-600 dark:text-neutral-300">
                    {aiExplanation.supportiveActions.map((item, i) => (
                      <li key={i}>{item}</li>
                    ))}
                  </ul>
                </div>

                <p className="text-[11px] text-neutral-500 dark:text-neutral-400 pt-2 border-t border-neutral-100 dark:border-neutral-800">
                  {aiExplanation.responsibleUseNote}
                </p>
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
