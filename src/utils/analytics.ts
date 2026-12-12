import type { DashboardFilters, EmployeePrediction, EmployeeRecord, ParsedDataset } from '../types/workforce';
import { addDaysIso, diffDays, isValidIsoDate } from './csvParser';

export function filterRecords(records: EmployeeRecord[], filters: DashboardFilters): EmployeeRecord[] {
  return records.filter((r) => {
    if (filters.department !== 'All' && r.Department !== filters.department) return false;
    if (filters.jobRole !== 'All' && r.Job_Role !== filters.jobRole) return false;
    if (filters.workLocation !== 'All' && r.Work_Location !== filters.workLocation) return false;
    if (filters.shiftPattern !== 'All' && r.Shift_Pattern !== filters.shiftPattern) return false;
    return true;
  });
}

export function getEligibleHistorical(
  historical: EmployeeRecord[],
  referenceDate: string,
  horizonDays = 90
): EmployeeRecord[] {
  return historical.filter((r) => {
    if (!isValidIsoDate(r.Snapshot_Date)) return false;
    if (r.Attrition_Within_90_Days !== 0 && r.Attrition_Within_90_Days !== 1) return false;
    const cutoff = addDaysIso(r.Snapshot_Date, horizonDays);
    return diffDays(cutoff, referenceDate) >= 0;
  });
}

export function average(values: Array<number | null | undefined>): number {
  const valid = values.filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
  if (valid.length === 0) return 0;
  return valid.reduce((a, b) => a + b, 0) / valid.length;
}

export function formatCAD(amount: number): string {
  return new Intl.NumberFormat('en-CA', {
    style: 'currency',
    currency: 'CAD',
    maximumFractionDigits: 0,
  }).format(amount);
}

export function pearsonCorrelation(xs: number[], ys: number[]): number {
  const n = Math.min(xs.length, ys.length);
  if (n < 3) return 0;
  let sumX = 0;
  let sumY = 0;
  for (let i = 0; i < n; i++) {
    sumX += xs[i];
    sumY += ys[i];
  }
  const meanX = sumX / n;
  const meanY = sumY / n;

  let num = 0;
  let denX = 0;
  let denY = 0;
  for (let i = 0; i < n; i++) {
    const dx = xs[i] - meanX;
    const dy = ys[i] - meanY;
    num += dx * dy;
    denX += dx * dx;
    denY += dy * dy;
  }
  const den = Math.sqrt(denX * denY);
  return den === 0 ? 0 : num / den;
}

export interface ExecutiveSummaryMetrics {
  activeEmployees: number;
  recentResignations: number;
  eligibleHistoricalCount: number;
  historicalAttritionCount: number;
  historicalAttritionRate: number;
  avgSatisfaction: number;
  avgOvertimeHours: number;
  expectedDepartures90d: number;
  expectedDeparturesLower: number;
  expectedDeparturesUpper: number;
  expectedReplacementCostCAD: number;
}

export function computeExecutiveKPIs(
  dataset: ParsedDataset,
  filters: DashboardFilters,
  filteredPredictions: EmployeePrediction[]
): ExecutiveSummaryMetrics {
  const filteredCurrent = filterRecords(dataset.current, filters);
  const filteredRecent = filterRecords(dataset.recentExits, filters);
  const filteredHistorical = filterRecords(dataset.historical, filters);
  const eligibleHist = getEligibleHistorical(filteredHistorical, dataset.referenceDate, 90);

  const histAttritions = eligibleHist.filter((r) => r.Attrition_Within_90_Days === 1).length;
  const histRate = eligibleHist.length > 0 ? histAttritions / eligibleHist.length : 0;

  let expDep = 0;
  let varDep = 0;
  let expCost = 0;
  for (const p of filteredPredictions) {
    expDep += p.consistentProb90;
    varDep += p.consistentProb90 * (1 - p.consistentProb90);
    expCost += p.expectedCostCAD;
  }
  const seDep = Math.sqrt(varDep + Math.pow(expDep * 0.08, 2));

  return {
    activeEmployees: filteredCurrent.length,
    recentResignations: filteredRecent.length,
    eligibleHistoricalCount: eligibleHist.length,
    historicalAttritionCount: histAttritions,
    historicalAttritionRate: histRate,
    avgSatisfaction: average(filteredCurrent.map((r) => r.Job_Satisfaction_Score)),
    avgOvertimeHours: average(filteredCurrent.map((r) => r.Overtime_Hours_Last_30_Days)),
    expectedDepartures90d: expDep,
    expectedDeparturesLower: Math.max(0, expDep - 1.96 * seDep),
    expectedDeparturesUpper: Math.min(filteredCurrent.length, expDep + 1.96 * seDep),
    expectedReplacementCostCAD: expCost,
  };
}

export interface TrendPoint {
  period: string;
  observations: number;
  resignations: number;
  attritionRatePct: number;
}

export function computeHistoricalTrends(eligibleHistorical: EmployeeRecord[]): TrendPoint[] {
  const map = new Map<string, { obs: number; res: number }>();
  for (const r of eligibleHistorical) {
    if (!isValidIsoDate(r.Snapshot_Date)) continue;
    const month = r.Snapshot_Date.slice(0, 7); // YYYY-MM snapshot cohort
    const cur = map.get(month) ?? { obs: 0, res: 0 };
    cur.obs += 1;
    if (r.Attrition_Within_90_Days === 1) cur.res += 1;
    map.set(month, cur);
  }
  return Array.from(map.entries())
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([period, val]) => ({
      period,
      observations: val.obs,
      resignations: val.res,
      attritionRatePct: val.obs > 0 ? (val.res / val.obs) * 100 : 0,
    }));
}

export interface DepartmentSummary {
  department: string;
  activeCount: number;
  historicalCount: number;
  historicalAttritionPct: number;
  avgOvertime: number;
  avgSatisfaction: number;
}

export function computeDepartmentBreakdown(
  filteredCurrent: EmployeeRecord[],
  eligibleHistorical: EmployeeRecord[]
): DepartmentSummary[] {
  const depts = Array.from(
    new Set([
      ...filteredCurrent.map((r) => r.Department),
      ...eligibleHistorical.map((r) => r.Department),
    ])
  ).sort();

  return depts.map((dept) => {
    const cur = filteredCurrent.filter((r) => r.Department === dept);
    const hist = eligibleHistorical.filter((r) => r.Department === dept);
    const histAttr = hist.filter((r) => r.Attrition_Within_90_Days === 1).length;

    return {
      department: dept,
      activeCount: cur.length,
      historicalCount: hist.length,
      historicalAttritionPct: hist.length > 0 ? (histAttr / hist.length) * 100 : 0,
      avgOvertime: average(cur.length > 0 ? cur.map((r) => r.Overtime_Hours_Last_30_Days) : hist.map((r) => r.Overtime_Hours_Last_30_Days)),
      avgSatisfaction: average(cur.length > 0 ? cur.map((r) => r.Job_Satisfaction_Score) : hist.map((r) => r.Job_Satisfaction_Score)),
    };
  });
}

export function computeCorrelationMatrix(eligibleHistorical: EmployeeRecord[]): {
  labels: string[];
  matrix: number[][];
} {
  const vars: Array<{ label: string; getter: (r: EmployeeRecord) => number | null }> = [
    { label: '90d Attrition', getter: (r) => r.Attrition_Within_90_Days },
    { label: 'Overtime (30d)', getter: (r) => r.Overtime_Hours_Last_30_Days },
    { label: 'Workload', getter: (r) => r.Workload_Score },
    { label: 'Job Satisfaction', getter: (r) => r.Job_Satisfaction_Score },
    { label: 'Work-Life Balance', getter: (r) => r.Work_Life_Balance_Score },
    { label: 'Manager Support', getter: (r) => r.Manager_Support_Score },
    { label: 'Engagement', getter: (r) => r.Engagement_Score },
    { label: 'Salary (CAD)', getter: (r) => r.Annual_Salary_CAD },
    { label: 'Tenure (Mo)', getter: (r) => r.Tenure_Months },
  ];

  const k = vars.length;
  const matrix: number[][] = Array.from({ length: k }, () => new Array<number>(k).fill(0));

  for (let i = 0; i < k; i++) {
    for (let j = i; j < k; j++) {
      if (i === j) {
        matrix[i][j] = 1;
        continue;
      }
      const xs: number[] = [];
      const ys: number[] = [];
      for (const r of eligibleHistorical) {
        const vx = vars[i].getter(r);
        const vy = vars[j].getter(r);
        if (typeof vx === 'number' && Number.isFinite(vx) && typeof vy === 'number' && Number.isFinite(vy)) {
          xs.push(vx);
          ys.push(vy);
        }
      }
      const corr = pearsonCorrelation(xs, ys);
      matrix[i][j] = Number(corr.toFixed(2));
      matrix[j][i] = Number(corr.toFixed(2));
    }
  }

  return {
    labels: vars.map((v) => v.label),
    matrix,
  };
}
