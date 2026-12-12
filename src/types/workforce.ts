export type RecordType = 'Historical' | 'Current' | 'Recent Exit';

export interface EmployeeRecord {
  Employee_ID: string;
  Record_Type: RecordType | string;
  Snapshot_Date: string;
  Department: string;
  Job_Role: string;
  Work_Location: string;
  Work_Arrangement: string;
  Shift_Pattern: string;
  Employment_Type: string;
  Hire_Date: string;
  Tenure_Months: number | null;
  Annual_Salary_CAD: number | null;
  Overtime_Hours_Last_30_Days: number | null;
  Workload_Score: number | null;
  Job_Satisfaction_Score: number | null;
  Work_Life_Balance_Score: number | null;
  Manager_Support_Score: number | null;
  Engagement_Score: number | null;
  Performance_Rating: number | null;
  Training_Hours_Last_90_Days: number | null;
  Absence_Days_Last_90_Days: number | null;
  Months_Since_Last_Promotion: number | null;
  Estimated_Replacement_Cost_CAD: number | null;
  Attrition_Within_90_Days: number | null;
  Exit_Date: string | null;
  Employment_Status: string;
}

export interface ParsedDataset {
  records: EmployeeRecord[];
  historical: EmployeeRecord[];
  current: EmployeeRecord[];
  recentExits: EmployeeRecord[];
  referenceDate: string;
  sourceLabel: string;
  loadedAt: string;
  warnings: string[];
}

export interface DashboardFilters {
  department: string;
  jobRole: string;
  workLocation: string;
  shiftPattern: string;
}

export interface HorizonMetrics {
  horizonDays: 30 | 60 | 90;
  supported: boolean;
  unsupportedReason?: string;
  eligibleCount: number;
  positiveCount: number;
  positiveRate: number;
  trainCount: number;
  testCount: number;
  trainDateRange: string;
  testDateRange: string;
  accuracy: number;
  precision: number;
  recall: number;
  f1: number;
  rocAuc: number;
  brierScore: number;
  threshold: number;
}

export interface FeatureFactor {
  name: string;
  label: string;
  rawFeature: string;
  weight: number;
  absWeight: number;
  oddsRatio: number;
  direction: 'risk' | 'protective';
}

export interface EmployeePrediction {
  employee: EmployeeRecord;
  prob30: number | null;
  prob60: number | null;
  prob90: number;
  consistentProb30: number | null;
  consistentProb60: number | null;
  consistentProb90: number;
  replacementCostCAD: number;
  expectedCostCAD: number;
}

export interface ForecastSummary {
  horizonDays: 30 | 60 | 90;
  supported: boolean;
  expectedDepartures: number;
  lower95: number;
  upper95: number;
  standardError: number;
  expectedCostCAD: number;
  costLower95: number;
  costUpper95: number;
}

export interface WhatIfAdjustments {
  salaryIncreasePct: number;
  overtimeReductionHours: number;
  satisfactionBoost: number;
  workloadReduction: number;
  managerSupportBoost: number;
}

export interface SimulatorProfile {
  Department: string;
  Job_Role: string;
  Work_Location: string;
  Work_Arrangement: string;
  Shift_Pattern: string;
  Employment_Type: string;
  Tenure_Months: number;
  Annual_Salary_CAD: number;
  Overtime_Hours_Last_30_Days: number;
  Workload_Score: number;
  Job_Satisfaction_Score: number;
  Work_Life_Balance_Score: number;
  Manager_Support_Score: number;
  Engagement_Score: number;
  Performance_Rating: number;
  Training_Hours_Last_90_Days: number;
  Absence_Days_Last_90_Days: number;
  Months_Since_Last_Promotion: number;
}

export interface ProfileContribution {
  feature: string;
  label: string;
  impactLogOdds: number;
  direction: 'increases_risk' | 'reduces_risk';
  detail: string;
}

export interface SimulatorResult {
  rawProb30: number | null;
  rawProb60: number | null;
  rawProb90: number;
  prob30: number | null;
  prob60: number | null;
  prob90: number;
  stayProb90: number;
  window0To30: number | null;
  window31To60: number | null;
  window61To90: number | null;
  mostLikelyWindow: string | null;
  windowConfidenceNote: string;
  riskTier: 'Low' | 'Moderate' | 'Elevated' | 'High';
  contributions: ProfileContribution[];
  interventions: string[];
}
