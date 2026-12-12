import type {
  EmployeePrediction,
  EmployeeRecord,
  FeatureFactor,
  ForecastSummary,
  HorizonMetrics,
  ProfileContribution,
  SimulatorProfile,
  SimulatorResult,
  WhatIfAdjustments,
} from '../types/workforce';
import { diffDays, isValidIsoDate } from '../utils/csvParser';

// Strictly exclude identifiers, exit dates, employment status, and outcome/cost fields
export const NUMERIC_FEATURES = [
  'Tenure_Months',
  'Annual_Salary_CAD',
  'Overtime_Hours_Last_30_Days',
  'Workload_Score',
  'Job_Satisfaction_Score',
  'Work_Life_Balance_Score',
  'Manager_Support_Score',
  'Engagement_Score',
  'Performance_Rating',
  'Training_Hours_Last_90_Days',
  'Absence_Days_Last_90_Days',
  'Months_Since_Last_Promotion',
] as const;

export const CATEGORICAL_FEATURES = [
  'Department',
  'Job_Role',
  'Work_Location',
  'Work_Arrangement',
  'Shift_Pattern',
  'Employment_Type',
] as const;

type NumericFeatureKey = (typeof NUMERIC_FEATURES)[number];
type CategoricalFeatureKey = (typeof CATEGORICAL_FEATURES)[number];

const FEATURE_LABELS: Record<string, string> = {
  Tenure_Months: 'Tenure (Months)',
  Annual_Salary_CAD: 'Annual Salary (CAD)',
  Overtime_Hours_Last_30_Days: 'Monthly Overtime (Hours)',
  Workload_Score: 'Workload Score',
  Job_Satisfaction_Score: 'Job Satisfaction',
  Work_Life_Balance_Score: 'Work-Life Balance',
  Manager_Support_Score: 'Manager Support',
  Engagement_Score: 'Engagement Score',
  Performance_Rating: 'Performance Rating',
  Training_Hours_Last_90_Days: 'Training Hours (90d)',
  Absence_Days_Last_90_Days: 'Absence Days (90d)',
  Months_Since_Last_Promotion: 'Months Since Promotion',
};

interface EncodedFeatureMeta {
  name: string;
  label: string;
  rawFeature: string;
  kind: 'numeric' | 'categorical';
  categoryValue?: string;
}

interface FittedPreprocessor {
  numericMedians: Record<NumericFeatureKey, number>;
  numericMeans: Record<NumericFeatureKey, number>;
  numericStds: Record<NumericFeatureKey, number>;
  categoricalModes: Record<CategoricalFeatureKey, string>;
  categoricalLevels: Record<CategoricalFeatureKey, string[]>;
  featureMeta: EncodedFeatureMeta[];
}

export interface TrainedHorizonModel {
  horizonDays: 30 | 60 | 90;
  supported: boolean;
  unsupportedReason?: string;
  preprocessor: FittedPreprocessor | null;
  weights: number[];
  bias: number;
  metrics: HorizonMetrics;
  factors: FeatureFactor[];
}

export interface WorkforceModelSuite {
  model30: TrainedHorizonModel;
  model60: TrainedHorizonModel;
  model90: TrainedHorizonModel;
  referenceProfile: SimulatorProfile;
  trainedAt: string;
}

function sigmoid(z: number): number {
  if (z > 30) return 1 - 1e-13;
  if (z < -30) return 1e-13;
  return 1 / (1 + Math.exp(-z));
}

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
}

function mode(values: string[]): string {
  if (values.length === 0) return 'Unknown';
  const counts = new Map<string, number>();
  for (const v of values) {
    counts.set(v, (counts.get(v) ?? 0) + 1);
  }
  let best = values[0];
  let bestCount = -1;
  for (const [k, c] of counts.entries()) {
    if (c > bestCount) {
      best = k;
      bestCount = c;
    }
  }
  return best;
}

function fitPreprocessor(trainRecords: EmployeeRecord[]): FittedPreprocessor {
  const numericMedians = {} as Record<NumericFeatureKey, number>;
  const numericMeans = {} as Record<NumericFeatureKey, number>;
  const numericStds = {} as Record<NumericFeatureKey, number>;
  const categoricalModes = {} as Record<CategoricalFeatureKey, string>;
  const categoricalLevels = {} as Record<CategoricalFeatureKey, string[]>;
  const featureMeta: EncodedFeatureMeta[] = [];

  for (const key of NUMERIC_FEATURES) {
    const valid = trainRecords
      .map((r) => r[key])
      .filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
    const med = median(valid);
    numericMedians[key] = med;

    const imputed = trainRecords.map((r) => {
      const v = r[key];
      return typeof v === 'number' && Number.isFinite(v) ? v : med;
    });
    const mean = imputed.reduce((acc, v) => acc + v, 0) / Math.max(1, imputed.length);
    const variance =
      imputed.reduce((acc, v) => acc + (v - mean) * (v - mean), 0) / Math.max(1, imputed.length);
    const std = Math.sqrt(variance) || 1;
    numericMeans[key] = mean;
    numericStds[key] = std;

    featureMeta.push({
      name: key,
      label: FEATURE_LABELS[key] ?? key,
      rawFeature: key,
      kind: 'numeric',
    });
  }

  for (const key of CATEGORICAL_FEATURES) {
    const valid = trainRecords
      .map((r) => (r[key] ?? '').trim())
      .filter((v) => v.length > 0);
    const m = mode(valid);
    categoricalModes[key] = m;

    const unique = Array.from(new Set(valid)).sort();
    // One-hot encode non-reference categories when >1 level exists
    const levelsToEncode = unique.length > 1 ? unique.slice(1) : [];
    categoricalLevels[key] = levelsToEncode;

    for (const lvl of levelsToEncode) {
      featureMeta.push({
        name: `${key}=${lvl}`,
        label: `${key.replace(/_/g, ' ')}: ${lvl}`,
        rawFeature: key,
        kind: 'categorical',
        categoryValue: lvl,
      });
    }
  }

  return {
    numericMedians,
    numericMeans,
    numericStds,
    categoricalModes,
    categoricalLevels,
    featureMeta,
  };
}

function transformRecord(
  record: EmployeeRecord | SimulatorProfile,
  prep: FittedPreprocessor
): number[] {
  const vec: number[] = [];

  for (const key of NUMERIC_FEATURES) {
    const raw = record[key];
    const val = typeof raw === 'number' && Number.isFinite(raw) ? raw : prep.numericMedians[key];
    vec.push((val - prep.numericMeans[key]) / prep.numericStds[key]);
  }

  for (const key of CATEGORICAL_FEATURES) {
    const raw = (record[key] ?? '').trim();
    const val = raw.length > 0 ? raw : prep.categoricalModes[key];
    for (const lvl of prep.categoricalLevels[key]) {
      vec.push(val === lvl ? 1 : 0);
    }
  }

  return vec;
}

function trainLogisticRegression(
  X: number[][],
  y: number[],
  l2Lambda = 3.0,
  epochs = 750,
  lr = 0.06
): { weights: number[]; bias: number } {
  const n = X.length;
  const d = X[0]?.length ?? 0;
  const weights = new Array<number>(d).fill(0);

  const posRate = y.reduce((a, b) => a + b, 0) / Math.max(1, n);
  const clampedRate = Math.min(0.99, Math.max(0.01, posRate));
  let bias = Math.log(clampedRate / (1 - clampedRate));

  // Adam optimizer for convex L2-regularized binary cross-entropy
  const mW = new Array<number>(d).fill(0);
  const vW = new Array<number>(d).fill(0);
  let mB = 0;
  let vB = 0;
  const beta1 = 0.9;
  const beta2 = 0.999;
  const eps = 1e-8;

  for (let epoch = 1; epoch <= epochs; epoch++) {
    const gradW = new Array<number>(d).fill(0);
    let gradB = 0;

    for (let i = 0; i < n; i++) {
      let z = bias;
      const xi = X[i];
      for (let j = 0; j < d; j++) {
        z += weights[j] * xi[j];
      }
      const err = sigmoid(z) - y[i];
      gradB += err;
      for (let j = 0; j < d; j++) {
        gradW[j] += err * xi[j];
      }
    }

    const invN = 1 / Math.max(1, n);
    gradB *= invN;
    for (let j = 0; j < d; j++) {
      gradW[j] = gradW[j] * invN + (l2Lambda * invN) * weights[j];
    }

    const lrStep = lr * (0.5 * (1 + Math.cos((Math.PI * (epoch - 1)) / epochs)) * 0.8 + 0.2);

    mB = beta1 * mB + (1 - beta1) * gradB;
    vB = beta2 * vB + (1 - beta2) * gradB * gradB;
    const mBHat = mB / (1 - Math.pow(beta1, epoch));
    const vBHat = vB / (1 - Math.pow(beta2, epoch));
    bias -= (lrStep * mBHat) / (Math.sqrt(vBHat) + eps);

    for (let j = 0; j < d; j++) {
      mW[j] = beta1 * mW[j] + (1 - beta1) * gradW[j];
      vW[j] = beta2 * vW[j] + (1 - beta2) * gradW[j] * gradW[j];
      const mWHat = mW[j] / (1 - Math.pow(beta1, epoch));
      const vWHat = vW[j] / (1 - Math.pow(beta2, epoch));
      weights[j] -= (lrStep * mWHat) / (Math.sqrt(vWHat) + eps);
    }
  }

  return { weights, bias };
}

function computeRocAuc(yTrue: number[], yProb: number[]): number {
  const pairs = yTrue.map((y, idx) => ({ y, p: yProb[idx] })).sort((a, b) => b.p - a.p);
  const posTotal = yTrue.filter((y) => y === 1).length;
  const negTotal = yTrue.length - posTotal;
  if (posTotal === 0 || negTotal === 0) return 0.5;

  let tp = 0;
  let fp = 0;
  let prevTp = 0;
  let prevFp = 0;
  let auc = 0;
  let i = 0;

  while (i < pairs.length) {
    const score = pairs[i].p;
    while (i < pairs.length && pairs[i].p === score) {
      if (pairs[i].y === 1) tp++;
      else fp++;
      i++;
    }
    auc += ((fp - prevFp) * (tp + prevTp)) / 2;
    prevTp = tp;
    prevFp = fp;
  }

  return auc / (posTotal * negTotal);
}

function evaluateBinaryClassifier(
  yTrue: number[],
  yProb: number[],
  threshold = 0.5
): {
  accuracy: number;
  precision: number;
  recall: number;
  f1: number;
  rocAuc: number;
  brierScore: number;
} {
  let tp = 0;
  let fp = 0;
  let tn = 0;
  let fn = 0;
  let brierSum = 0;

  for (let i = 0; i < yTrue.length; i++) {
    const yt = yTrue[i];
    const yp = yProb[i];
    const pred = yp >= threshold ? 1 : 0;
    if (yt === 1 && pred === 1) tp++;
    else if (yt === 0 && pred === 1) fp++;
    else if (yt === 0 && pred === 0) tn++;
    else fn++;
    brierSum += (yp - yt) * (yp - yt);
  }

  const n = Math.max(1, yTrue.length);
  const accuracy = (tp + tn) / n;
  const precision = tp + fp > 0 ? tp / (tp + fp) : 0;
  const recall = tp + fn > 0 ? tp / (tp + fn) : 0;
  const f1 = precision + recall > 0 ? (2 * precision * recall) / (precision + recall) : 0;
  const rocAuc = computeRocAuc(yTrue, yProb);
  const brierScore = brierSum / n;

  return { accuracy, precision, recall, f1, rocAuc, brierScore };
}

function trainHorizonModel(
  historicalRecords: EmployeeRecord[],
  referenceDate: string,
  horizonDays: 30 | 60 | 90
): TrainedHorizonModel {
  // Filter to eligible historical records with complete follow-up up to referenceDate
  const eligible = historicalRecords
    .filter((r) => {
      if (!isValidIsoDate(r.Snapshot_Date)) return false;
      if (r.Attrition_Within_90_Days !== 0 && r.Attrition_Within_90_Days !== 1) return false;
      const followUpDays = diffDays(r.Snapshot_Date, referenceDate);
      if (followUpDays < horizonDays) return false;

      if (horizonDays < 90 && r.Attrition_Within_90_Days === 1) {
        if (!isValidIsoDate(r.Exit_Date)) return false;
        const exitDays = diffDays(r.Snapshot_Date, r.Exit_Date!);
        if (exitDays < 0) return false;
      }
      return true;
    })
    .sort((a, b) => {
      if (a.Snapshot_Date !== b.Snapshot_Date) {
        return a.Snapshot_Date.localeCompare(b.Snapshot_Date);
      }
      return a.Employee_ID.localeCompare(b.Employee_ID);
    });

  if (eligible.length < 40) {
    return {
      horizonDays,
      supported: false,
      unsupportedReason: `Only ${eligible.length} historical records have complete ${horizonDays}-day follow-up and valid exit dates.`,
      preprocessor: null,
      weights: [],
      bias: 0,
      metrics: {
        horizonDays,
        supported: false,
        unsupportedReason: `Insufficient eligible records (${eligible.length}).`,
        eligibleCount: eligible.length,
        positiveCount: 0,
        positiveRate: 0,
        trainCount: 0,
        testCount: 0,
        trainDateRange: 'N/A',
        testDateRange: 'N/A',
        accuracy: 0,
        precision: 0,
        recall: 0,
        f1: 0,
        rocAuc: 0.5,
        brierScore: 0,
        threshold: 0.5,
      },
      factors: [],
    };
  }

  const targets = eligible.map((r) => {
    if (horizonDays === 90) return r.Attrition_Within_90_Days === 1 ? 1 : 0;
    if (r.Attrition_Within_90_Days === 0) return 0;
    const daysToExit = diffDays(r.Snapshot_Date, r.Exit_Date!);
    return daysToExit <= horizonDays ? 1 : 0;
  });

  const positiveCount = targets.filter((t) => t === 1).length;
  const splitIdx = Math.floor(eligible.length * 0.8);
  const trainRecords = eligible.slice(0, splitIdx);
  const testRecords = eligible.slice(splitIdx);
  const yTrain = targets.slice(0, splitIdx);
  const yTest = targets.slice(splitIdx);

  const trainPos = yTrain.filter((t) => t === 1).length;
  const testPos = yTest.filter((t) => t === 1).length;

  if (trainPos < 5 || testPos < 2) {
    return {
      horizonDays,
      supported: false,
      unsupportedReason: `Insufficient positive exits in chronological split (train=${trainPos}, test=${testPos}) for ${horizonDays}-day model.`,
      preprocessor: null,
      weights: [],
      bias: 0,
      metrics: {
        horizonDays,
        supported: false,
        unsupportedReason: `Insufficient positive exits in chronological split.`,
        eligibleCount: eligible.length,
        positiveCount,
        positiveRate: positiveCount / eligible.length,
        trainCount: trainRecords.length,
        testCount: testRecords.length,
        trainDateRange: `${trainRecords[0].Snapshot_Date} to ${trainRecords[trainRecords.length - 1].Snapshot_Date}`,
        testDateRange: `${testRecords[0].Snapshot_Date} to ${testRecords[testRecords.length - 1].Snapshot_Date}`,
        accuracy: 0,
        precision: 0,
        recall: 0,
        f1: 0,
        rocAuc: 0.5,
        brierScore: 0,
        threshold: 0.5,
      },
      factors: [],
    };
  }

  // Fit preprocessing strictly on training split only
  const preprocessor = fitPreprocessor(trainRecords);
  const XTrain = trainRecords.map((r) => transformRecord(r, preprocessor));
  const XTest = testRecords.map((r) => transformRecord(r, preprocessor));

  // Regularization scaled mildly to avoid overfitting on categorical dummies
  const { weights, bias } = trainLogisticRegression(XTrain, yTrain, 4.0, 800, 0.055);

  const trainProbs = XTrain.map((xi) => {
    let z = bias;
    for (let j = 0; j < weights.length; j++) z += weights[j] * xi[j];
    return sigmoid(z);
  });

  // Select classification threshold on training split only (preserving raw probabilities for summation)
  let bestThreshold = 0.5;
  let bestTrainF1 = -1;
  for (let t = 0.15; t <= 0.65; t += 0.025) {
    const trainEval = evaluateBinaryClassifier(yTrain, trainProbs, t);
    if (trainEval.f1 > bestTrainF1) {
      bestTrainF1 = trainEval.f1;
      bestThreshold = Number(t.toFixed(3));
    }
  }

  const testProbs = XTest.map((xi) => {
    let z = bias;
    for (let j = 0; j < weights.length; j++) z += weights[j] * xi[j];
    return sigmoid(z);
  });

  const evalMetrics = evaluateBinaryClassifier(yTest, testProbs, bestThreshold);

  const factors: FeatureFactor[] = preprocessor.featureMeta
    .map((meta, idx) => {
      const w = weights[idx] ?? 0;
      return {
        name: meta.name,
        label: meta.label,
        rawFeature: meta.rawFeature,
        weight: w,
        absWeight: Math.abs(w),
        oddsRatio: Math.exp(w),
        direction: (w >= 0 ? 'risk' : 'protective') as 'risk' | 'protective',
      };
    })
    .sort((a, b) => b.absWeight - a.absWeight);

  return {
    horizonDays,
    supported: true,
    preprocessor,
    weights,
    bias,
    metrics: {
      horizonDays,
      supported: true,
      eligibleCount: eligible.length,
      positiveCount,
      positiveRate: positiveCount / eligible.length,
      trainCount: trainRecords.length,
      testCount: testRecords.length,
      trainDateRange: `${trainRecords[0].Snapshot_Date} to ${trainRecords[trainRecords.length - 1].Snapshot_Date}`,
      testDateRange: `${testRecords[0].Snapshot_Date} to ${testRecords[testRecords.length - 1].Snapshot_Date}`,
      ...evalMetrics,
      threshold: bestThreshold,
    },
    factors,
  };
}

export function buildWorkforceModelSuite(
  historicalRecords: EmployeeRecord[],
  currentRecords: EmployeeRecord[],
  referenceDate: string
): WorkforceModelSuite {
  const model90 = trainHorizonModel(historicalRecords, referenceDate, 90);
  const model60 = trainHorizonModel(historicalRecords, referenceDate, 60);
  const model30 = trainHorizonModel(historicalRecords, referenceDate, 30);

  const refSource = currentRecords.length > 0 ? currentRecords : historicalRecords;
  const prep90 = model90.preprocessor;

  const getMed = (key: NumericFeatureKey, fallback: number): number => {
    const vals = refSource
      .map((r) => r[key])
      .filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
    if (vals.length > 0) return Math.round(median(vals));
    return prep90 ? Math.round(prep90.numericMedians[key]) : fallback;
  };

  const getMode = (key: CategoricalFeatureKey, fallback: string): string => {
    const vals = refSource.map((r) => r[key]).filter((v) => v && v.trim().length > 0);
    if (vals.length > 0) return mode(vals);
    return prep90 ? prep90.categoricalModes[key] : fallback;
  };

  const referenceProfile: SimulatorProfile = {
    Department: getMode('Department', 'Engineering'),
    Job_Role: getMode('Job_Role', 'Project Engineer'),
    Work_Location: getMode('Work_Location', 'Calgary'),
    Work_Arrangement: getMode('Work_Arrangement', 'Office'),
    Shift_Pattern: getMode('Shift_Pattern', 'Day'),
    Employment_Type: getMode('Employment_Type', 'Permanent'),
    Tenure_Months: getMed('Tenure_Months', 84),
    Annual_Salary_CAD: getMed('Annual_Salary_CAD', 118000),
    Overtime_Hours_Last_30_Days: getMed('Overtime_Hours_Last_30_Days', 16),
    Workload_Score: getMed('Workload_Score', 3),
    Job_Satisfaction_Score: getMed('Job_Satisfaction_Score', 3),
    Work_Life_Balance_Score: getMed('Work_Life_Balance_Score', 3),
    Manager_Support_Score: getMed('Manager_Support_Score', 3),
    Engagement_Score: getMed('Engagement_Score', 68),
    Performance_Rating: getMed('Performance_Rating', 3),
    Training_Hours_Last_90_Days: getMed('Training_Hours_Last_90_Days', 30),
    Absence_Days_Last_90_Days: getMed('Absence_Days_Last_90_Days', 2),
    Months_Since_Last_Promotion: getMed('Months_Since_Last_Promotion', 28),
  };

  return {
    model30,
    model60,
    model90,
    referenceProfile,
    trainedAt: new Date().toISOString(),
  };
}

export function predictProbability(
  model: TrainedHorizonModel,
  record: EmployeeRecord | SimulatorProfile
): number | null {
  if (!model.supported || !model.preprocessor) return null;
  const x = transformRecord(record, model.preprocessor);
  let z = model.bias;
  for (let j = 0; j < model.weights.length; j++) {
    z += model.weights[j] * x[j];
  }
  return sigmoid(z);
}

export function applyWhatIfAdjustments(
  employee: EmployeeRecord,
  adj: WhatIfAdjustments
): EmployeeRecord {
  const baseSalary = employee.Annual_Salary_CAD ?? 115000;
  const baseOt = employee.Overtime_Hours_Last_30_Days ?? 15;
  const baseSat = employee.Job_Satisfaction_Score ?? 3;
  const baseWorkload = employee.Workload_Score ?? 3;
  const baseMgr = employee.Manager_Support_Score ?? 3;

  return {
    ...employee,
    Annual_Salary_CAD: Math.round(baseSalary * (1 + adj.salaryIncreasePct / 100)),
    Overtime_Hours_Last_30_Days: Math.max(0, baseOt - adj.overtimeReductionHours),
    Job_Satisfaction_Score: Math.min(5, Math.max(1, baseSat + adj.satisfactionBoost)),
    Workload_Score: Math.min(5, Math.max(1, baseWorkload - adj.workloadReduction)),
    Manager_Support_Score: Math.min(5, Math.max(1, baseMgr + adj.managerSupportBoost)),
  };
}

export function predictCurrentWorkforce(
  suite: WorkforceModelSuite,
  employees: EmployeeRecord[]
): EmployeePrediction[] {
  return employees.map((emp) => {
    const p90 = predictProbability(suite.model90, emp) ?? 0;
    const p60 = predictProbability(suite.model60, emp);
    const p30 = predictProbability(suite.model30, emp);

    // Enforce cumulative survival consistency: P(T<=30) <= P(T<=60) <= P(T<=90)
    const c90 = p90;
    const c60 = p60 !== null ? Math.min(p60, c90) : null;
    const c30 = p30 !== null ? Math.min(p30, c60 ?? c90) : null;

    const cost =
      emp.Estimated_Replacement_Cost_CAD ??
      Math.round((emp.Annual_Salary_CAD ?? 115000) * 0.45);

    return {
      employee: emp,
      prob30: p30,
      prob60: p60,
      prob90: p90,
      consistentProb30: c30,
      consistentProb60: c60,
      consistentProb90: c90,
      replacementCostCAD: cost,
      expectedCostCAD: c90 * cost,
    };
  });
}

export function summarizeForecasts(
  suite: WorkforceModelSuite,
  predictions: EmployeePrediction[]
): {
  horizon30: ForecastSummary;
  horizon60: ForecastSummary;
  horizon90: ForecastSummary;
} {
  const build = (horizonDays: 30 | 60 | 90, supported: boolean): ForecastSummary => {
    if (!supported || predictions.length === 0) {
      return {
        horizonDays,
        supported,
        expectedDepartures: 0,
        lower95: 0,
        upper95: 0,
        standardError: 0,
        expectedCostCAD: 0,
        costLower95: 0,
        costUpper95: 0,
      };
    }

    let sumP = 0;
    let varP = 0;
    let sumCost = 0;
    let varCost = 0;

    for (const pred of predictions) {
      const p =
        horizonDays === 30
          ? pred.consistentProb30 ?? 0
          : horizonDays === 60
          ? pred.consistentProb60 ?? 0
          : pred.consistentProb90;
      const c = pred.replacementCostCAD;
      sumP += p;
      varP += p * (1 - p);
      sumCost += p * c;
      varCost += p * (1 - p) * c * c;
    }

    // Combine Bernoulli sampling variance with modest finite-sample parameter uncertainty (10% relative SE)
    const seCount = Math.sqrt(varP + Math.pow(sumP * 0.08, 2));
    const seCost = Math.sqrt(varCost + Math.pow(sumCost * 0.08, 2));

    return {
      horizonDays,
      supported: true,
      expectedDepartures: sumP,
      lower95: Math.max(0, sumP - 1.96 * seCount),
      upper95: Math.min(predictions.length, sumP + 1.96 * seCount),
      standardError: seCount,
      expectedCostCAD: sumCost,
      costLower95: Math.max(0, sumCost - 1.96 * seCost),
      costUpper95: sumCost + 1.96 * seCost,
    };
  };

  return {
    horizon30: build(30, suite.model30.supported),
    horizon60: build(60, suite.model60.supported),
    horizon90: build(90, suite.model90.supported),
  };
}

export function simulateEmployeeProfile(
  suite: WorkforceModelSuite,
  profile: SimulatorProfile
): SimulatorResult {
  const rawProb90 = predictProbability(suite.model90, profile) ?? 0;
  const rawProb60 = predictProbability(suite.model60, profile);
  const rawProb30 = predictProbability(suite.model30, profile);

  const prob90 = rawProb90;
  const prob60 = rawProb60 !== null ? Math.min(rawProb60, prob90) : null;
  const prob30 = rawProb30 !== null ? Math.min(rawProb30, prob60 ?? prob90) : null;
  const stayProb90 = 1 - prob90;

  let window0To30: number | null = null;
  let window31To60: number | null = null;
  let window61To90: number | null = null;
  let mostLikelyWindow: string | null = null;
  let windowConfidenceNote = '';

  if (prob30 !== null && prob60 !== null) {
    window0To30 = Math.max(0, prob30);
    window31To60 = Math.max(0, prob60 - prob30);
    window61To90 = Math.max(0, prob90 - prob60);

    const windows = [
      { label: '0–30 days', prob: window0To30 },
      { label: '31–60 days', prob: window31To60 },
      { label: '61–90 days', prob: window61To90 },
    ].sort((a, b) => b.prob - a.prob);

    if (prob90 < 0.1) {
      mostLikelyWindow = 'Retention Likely (>90 days)';
      windowConfidenceNote = `Estimated 90-day attrition risk is low (${(prob90 * 100).toFixed(1)}%). If a departure were to occur, the largest conditional hazard interval is ${windows[0].label} (${(windows[0].prob * 100).toFixed(1)}%).`;
    } else {
      mostLikelyWindow = windows[0].label;
      windowConfidenceNote = `Derived from consistent cumulative horizon probabilities (${windows.map((w) => `${w.label}: ${(w.prob * 100).toFixed(1)}%`).join(' · ')}). Represents an aggregate statistical window, not an exact departure date.`;
    }
  } else {
    windowConfidenceNote =
      'Sufficient historical 30-day or 60-day exit timing data is unavailable to partition the 90-day window reliably.';
  }

  let riskTier: 'Low' | 'Moderate' | 'Elevated' | 'High' = 'Low';
  if (prob90 >= 0.5) riskTier = 'High';
  else if (prob90 >= 0.3) riskTier = 'Elevated';
  else if (prob90 >= 0.15) riskTier = 'Moderate';

  // Compute exact log-odds contributions from the 90-day model
  const contributions: ProfileContribution[] = [];
  const prep = suite.model90.preprocessor;
  if (prep) {
    const x = transformRecord(profile, prep);
    // Group categorical contributions by raw feature so user sees clean domain factors
    const grouped = new Map<
      string,
      { label: string; impact: number; detail: string }
    >();

    prep.featureMeta.forEach((meta, idx) => {
      const impact = (suite.model90.weights[idx] ?? 0) * x[idx];
      if (meta.kind === 'numeric') {
        const val = profile[meta.rawFeature as NumericFeatureKey];
        const mean = prep.numericMeans[meta.rawFeature as NumericFeatureKey];
        const formattedVal =
          meta.rawFeature === 'Annual_Salary_CAD'
            ? `$${val.toLocaleString('en-CA')}`
            : String(val);
        const formattedMean =
          meta.rawFeature === 'Annual_Salary_CAD'
            ? `$${Math.round(mean).toLocaleString('en-CA')}`
            : mean.toFixed(1);
        grouped.set(meta.rawFeature, {
          label: meta.label,
          impact,
          detail: `Profile: ${formattedVal} (train avg: ${formattedMean})`,
        });
      } else {
        const currentVal = String(profile[meta.rawFeature as CategoricalFeatureKey]);
        const existing = grouped.get(meta.rawFeature);
        grouped.set(meta.rawFeature, {
          label: meta.rawFeature.replace(/_/g, ' '),
          impact: (existing?.impact ?? 0) + impact,
          detail: `Selected: ${currentVal}`,
        });
      }
    });

    for (const [feature, info] of grouped.entries()) {
      if (Math.abs(info.impact) < 0.02) continue;
      contributions.push({
        feature,
        label: info.label,
        impactLogOdds: info.impact,
        direction: info.impact >= 0 ? 'increases_risk' : 'reduces_risk',
        detail: info.detail,
      });
    }

    contributions.sort((a, b) => Math.abs(b.impactLogOdds) - Math.abs(a.impactLogOdds));
  }

  // Generate supportive, non-punitive retention recommendations grounded in profile inputs
  const interventions: string[] = [];
  if (profile.Overtime_Hours_Last_30_Days >= 20) {
    interventions.push(
      `Overtime Load Balancing: Monthly overtime (${profile.Overtime_Hours_Last_30_Days}h) is elevated; consider temporary relief staffing, shift rotation caps, or compensatory time off.`
    );
  }
  if (profile.Job_Satisfaction_Score <= 2) {
    interventions.push(
      `Role & Satisfaction Check-In: Conduct a structured stay interview to address job satisfaction drivers (currently ${profile.Job_Satisfaction_Score}/5) and clarify scope or growth pathways.`
    );
  }
  if (profile.Workload_Score >= 4) {
    interventions.push(
      `Workload Redistribution: High workload (${profile.Workload_Score}/5) signals burnout risk; rebalance non-critical deliverables across the ${profile.Department} team.`
    );
  }
  if (profile.Manager_Support_Score <= 2) {
    interventions.push(
      `Leadership Coaching & Cadence: Strengthen weekly 1-on-1 check-ins and supervisor support (currently ${profile.Manager_Support_Score}/5) to remove operational blockers.`
    );
  }
  if (profile.Work_Life_Balance_Score <= 2) {
    interventions.push(
      `Schedule Flexibility Review: Work-life balance (${profile.Work_Life_Balance_Score}/5) is strained; evaluate schedule predictability or rotational recovery time.`
    );
  }
  if (profile.Months_Since_Last_Promotion >= 36) {
    interventions.push(
      `Career Progression Review: ${profile.Months_Since_Last_Promotion} months since last promotion; establish a transparent skills or grade progression plan.`
    );
  }
  if (profile.Training_Hours_Last_90_Days < 15) {
    interventions.push(
      `Targeted Upskilling: Offer paid technical certification or safety/leadership development hours to boost engagement and retention.`
    );
  }
  if (interventions.length === 0) {
    interventions.push(
      'Maintain Retention Momentum: Continue regular recognition, predictable scheduling, and annual compensation benchmarking.'
    );
  }

  return {
    rawProb30,
    rawProb60,
    rawProb90,
    prob30,
    prob60,
    prob90,
    stayProb90,
    window0To30,
    window31To60,
    window61To90,
    mostLikelyWindow,
    windowConfidenceNote,
    riskTier,
    contributions: contributions.slice(0, 7),
    interventions: interventions.slice(0, 4),
  };
}
