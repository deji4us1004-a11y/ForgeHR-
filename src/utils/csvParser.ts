import type { EmployeeRecord, ParsedDataset } from '../types/workforce';

export const DEFAULT_REFERENCE_DATE = '2026-12-01';

const REQUIRED_COLUMNS = [
  'Employee_ID',
  'Record_Type',
  'Snapshot_Date',
  'Department',
  'Job_Role',
  'Work_Location',
  'Shift_Pattern',
  'Annual_Salary_CAD',
  'Overtime_Hours_Last_30_Days',
  'Workload_Score',
  'Job_Satisfaction_Score',
  'Manager_Support_Score',
  'Attrition_Within_90_Days',
];

function splitCsvLine(line: string): string[] {
  const result: string[] = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      result.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  result.push(current.trim());
  return result;
}

function parseNumber(val: string | undefined): number | null {
  if (val === undefined || val === null) return null;
  const trimmed = val.trim();
  if (trimmed === '' || trimmed.toLowerCase() === 'na' || trimmed.toLowerCase() === 'null') {
    return null;
  }
  const num = Number(trimmed);
  return Number.isFinite(num) ? num : null;
}

export function isValidIsoDate(value: string | null | undefined): boolean {
  if (!value) return false;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime());
}

export function diffDays(startIso: string, endIso: string): number {
  const s = new Date(`${startIso}T00:00:00Z`).getTime();
  const e = new Date(`${endIso}T00:00:00Z`).getTime();
  return Math.round((e - s) / 86400000);
}

export function addDaysIso(startIso: string, days: number): string {
  const d = new Date(`${startIso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function parseWorkforceCsv(csvText: string, sourceLabel: string): ParsedDataset {
  const lines = csvText
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .split('\n')
    .filter((l) => l.trim().length > 0);

  if (lines.length < 2) {
    throw new Error('CSV file must contain a header row and at least one data row.');
  }

  const headers = splitCsvLine(lines[0]).map((h) => h.replace(/^\uFEFF/, ''));
  const missingCols = REQUIRED_COLUMNS.filter((col) => !headers.includes(col));
  if (missingCols.length > 0) {
    throw new Error(`Missing required CSV columns: ${missingCols.join(', ')}`);
  }

  const indexMap = new Map<string, number>();
  headers.forEach((h, idx) => indexMap.set(h, idx));

  const getField = (row: string[], col: string): string => {
    const idx = indexMap.get(col);
    if (idx === undefined || idx >= row.length) return '';
    return row[idx] ?? '';
  };

  const warnings: string[] = [];
  const records: EmployeeRecord[] = [];

  for (let i = 1; i < lines.length; i++) {
    const row = splitCsvLine(lines[i]);
    if (row.length < 5) {
      warnings.push(`Row ${i + 1} skipped due to malformed column count.`);
      continue;
    }

    const empId = getField(row, 'Employee_ID');
    const recordType = getField(row, 'Record_Type');
    if (!empId || !recordType) {
      warnings.push(`Row ${i + 1} skipped: missing Employee_ID or Record_Type.`);
      continue;
    }

    const exitDateRaw = getField(row, 'Exit_Date');

    records.push({
      Employee_ID: empId,
      Record_Type: recordType,
      Snapshot_Date: getField(row, 'Snapshot_Date'),
      Department: getField(row, 'Department') || 'Unknown',
      Job_Role: getField(row, 'Job_Role') || 'Unknown',
      Work_Location: getField(row, 'Work_Location') || 'Unknown',
      Work_Arrangement: getField(row, 'Work_Arrangement') || 'Office',
      Shift_Pattern: getField(row, 'Shift_Pattern') || 'Day',
      Employment_Type: getField(row, 'Employment_Type') || 'Permanent',
      Hire_Date: getField(row, 'Hire_Date'),
      Tenure_Months: parseNumber(getField(row, 'Tenure_Months')),
      Annual_Salary_CAD: parseNumber(getField(row, 'Annual_Salary_CAD')),
      Overtime_Hours_Last_30_Days: parseNumber(getField(row, 'Overtime_Hours_Last_30_Days')),
      Workload_Score: parseNumber(getField(row, 'Workload_Score')),
      Job_Satisfaction_Score: parseNumber(getField(row, 'Job_Satisfaction_Score')),
      Work_Life_Balance_Score: parseNumber(getField(row, 'Work_Life_Balance_Score')),
      Manager_Support_Score: parseNumber(getField(row, 'Manager_Support_Score')),
      Engagement_Score: parseNumber(getField(row, 'Engagement_Score')),
      Performance_Rating: parseNumber(getField(row, 'Performance_Rating')),
      Training_Hours_Last_90_Days: parseNumber(getField(row, 'Training_Hours_Last_90_Days')),
      Absence_Days_Last_90_Days: parseNumber(getField(row, 'Absence_Days_Last_90_Days')),
      Months_Since_Last_Promotion: parseNumber(getField(row, 'Months_Since_Last_Promotion')),
      Estimated_Replacement_Cost_CAD: parseNumber(getField(row, 'Estimated_Replacement_Cost_CAD')),
      Attrition_Within_90_Days: parseNumber(getField(row, 'Attrition_Within_90_Days')),
      Exit_Date: exitDateRaw ? exitDateRaw : null,
      Employment_Status: getField(row, 'Employment_Status'),
    });
  }

  const historical = records.filter((r) => r.Record_Type === 'Historical');
  const current = records.filter((r) => r.Record_Type === 'Current');
  const recentExits = records.filter((r) => r.Record_Type === 'Recent Exit');

  if (historical.length < 20) {
    throw new Error(
      `Insufficient historical records (${historical.length}) to train predictive models. At least 20 historical records are required.`
    );
  }
  if (current.length === 0) {
    warnings.push('No Current employee records found in CSV; workforce forecasts will show 0 active employees.');
  }

  const validCurrentDates = current.map((c) => c.Snapshot_Date).filter((d) => isValidIsoDate(d)).sort();
  const referenceDate =
    validCurrentDates.length > 0 ? validCurrentDates[validCurrentDates.length - 1] : DEFAULT_REFERENCE_DATE;

  return {
    records,
    historical,
    current,
    recentExits,
    referenceDate,
    sourceLabel,
    loadedAt: new Date().toISOString(),
    warnings,
  };
}
