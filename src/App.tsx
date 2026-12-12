import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';
import {
  AlertTriangle,
  BarChart3,
  ChevronLeft,
  ChevronRight,
  Menu,
  Moon,
  RefreshCw,
  SlidersHorizontal,
  Sun,
  TrendingUp,
  Upload,
  X,
} from 'lucide-react';
import {
  buildWorkforceModelSuite,
  predictCurrentWorkforce,
} from './ml/attritionModel';
import { EmployeeAttritionSimulator } from './pages/EmployeeAttritionSimulator';
import { ExecutiveDashboard } from './pages/ExecutiveDashboard';
import { PredictiveAnalytics } from './pages/PredictiveAnalytics';
import type { DashboardFilters, ParsedDataset } from './types/workforce';
import { parseWorkforceCsv } from './utils/csvParser';

type NavPage = 'executive' | 'predictive' | 'simulator';

const DEFAULT_CSV_URL = '/data/Forge_Oil_and_Gas_Employee_Attrition.csv';

const EMPTY_FILTERS: DashboardFilters = {
  department: 'All',
  jobRole: 'All',
  workLocation: 'All',
  shiftPattern: 'All',
};

const NAV_ITEMS: {
  id: NavPage;
  label: string;
  description: string;
  icon: typeof BarChart3;
}[] = [
  {
    id: 'executive',
    label: 'Executive Dashboard',
    description: 'Workforce KPIs, trends & drivers',
    icon: BarChart3,
  },
  {
    id: 'predictive',
    label: 'Predictive Analytics',
    description: 'ML forecasts, 3D surface & what-if',
    icon: TrendingUp,
  },
  {
    id: 'simulator',
    label: 'Employee Attrition Simulator',
    description: 'Hypothetical profile risk forecast',
    icon: SlidersHorizontal,
  },
];

function getInitialTheme(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.localStorage.getItem('forge-theme') === 'dark';
  } catch {
    return false;
  }
}

export default function App() {
  const [activePage, setActivePage] = useState<NavPage>('executive');
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [isDark, setIsDark] = useState<boolean>(getInitialTheme);

  const [dataset, setDataset] = useState<ParsedDataset | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [refreshing, setRefreshing] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [filters, setFilters] = useState<DashboardFilters>(EMPTY_FILTERS);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Sync Tailwind .dark class and persist selection
  useEffect(() => {
    const root = document.documentElement;
    if (isDark) {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    try {
      window.localStorage.setItem('forge-theme', isDark ? 'dark' : 'light');
    } catch {
      // Ignore storage restrictions
    }
  }, [isDark]);

  const loadDefaultCsv = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    else setLoading(true);
    setErrorMsg(null);

    try {
      const response = await fetch(`${DEFAULT_CSV_URL}?t=${Date.now()}`);
      if (!response.ok) {
        throw new Error(`Unable to load workforce dataset (HTTP ${response.status}).`);
      }
      const csvText = await response.text();
      const parsed = parseWorkforceCsv(csvText, 'Forge_Oil_and_Gas_Employee_Attrition.csv');
      setDataset(parsed);
      setFilters(EMPTY_FILTERS);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Failed to load default Forge Oil and Gas CSV dataset.'
      );
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    loadDefaultCsv(false);
  }, [loadDefaultCsv]);

  const handleFileUpload = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    setErrorMsg(null);

    try {
      const text = await file.text();
      const parsed = parseWorkforceCsv(text, file.name);
      if (parsed.historical.length < 20) {
        throw new Error(
          `Uploaded CSV "${file.name}" has only ${parsed.historical.length} historical rows; at least 20 historical rows are required to train attrition models.`
        );
      }
      setDataset(parsed);
      setFilters(EMPTY_FILTERS);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : `Could not parse uploaded file "${file.name}".`
      );
    } finally {
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    }
  };

  const modelSuite = useMemo(() => {
    if (!dataset) return null;
    return buildWorkforceModelSuite(
      dataset.historical,
      dataset.current,
      dataset.referenceDate
    );
  }, [dataset]);

  const baselinePredictions = useMemo(() => {
    if (!dataset || !modelSuite) return [];
    return predictCurrentWorkforce(modelSuite, dataset.current);
  }, [dataset, modelSuite]);

  const activeNavMeta = NAV_ITEMS.find((n) => n.id === activePage) ?? NAV_ITEMS[0];

  const handleSelectPage = (page: NavPage) => {
    setActivePage(page);
    setMobileMenuOpen(false);
  };

  return (
    <div className="min-h-screen flex bg-[#F8F9FC] dark:bg-[#0E0F12] text-[#171717] dark:text-neutral-100 transition-colors">
      {/* Hidden CSV Upload Input */}
      <input
        ref={fileInputRef}
        type="file"
        accept=".csv,text/csv"
        onChange={handleFileUpload}
        className="hidden"
      />

      {/* Mobile Drawer Backdrop */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-40 bg-black/40 lg:hidden"
          onClick={() => setMobileMenuOpen(false)}
        />
      )}

      {/* Collapsible Sidebar */}
      <aside
        className={`fixed inset-y-0 left-0 z-50 lg:static flex flex-col bg-white dark:bg-[#141519] border-r border-neutral-200/80 dark:border-neutral-800 transition-all duration-200 shrink-0 ${
          sidebarCollapsed ? 'lg:w-[76px]' : 'lg:w-[256px]'
        } ${
          mobileMenuOpen ? 'translate-x-0 w-[264px]' : '-translate-x-full lg:translate-x-0'
        }`}
      >
        {/* Brand Header */}
        <div className="h-16 px-4 flex items-center justify-between border-b border-neutral-200/80 dark:border-neutral-800">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-lg bg-[#FF6B00] flex items-center justify-center shrink-0 shadow-sm">
              <svg
                viewBox="0 0 24 24"
                className="w-5 h-5 text-white"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M12 2L4 7v10l8 5 8-5V7l-8-5z" />
                <path d="M12 8v8" />
                <path d="M8.5 11.5L12 8l3.5 3.5" />
              </svg>
            </div>
            {!sidebarCollapsed && (
              <div className="min-w-0">
                <div className="font-display text-sm font-bold tracking-tight text-[#171717] dark:text-white truncate">
                  Forge Oil &amp; Gas
                </div>
                <div className="text-[11px] font-medium text-neutral-500 dark:text-neutral-400 truncate">
                  Workforce Intelligence
                </div>
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={() => setMobileMenuOpen(false)}
            aria-label="Close navigation menu"
            className="lg:hidden p-1.5 rounded-lg text-neutral-500 hover:bg-neutral-100 dark:hover:bg-neutral-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Navigation Links (Exactly 3 items) */}
        <nav className="flex-1 px-3 py-5 space-y-1.5" aria-label="Primary Navigation">
          {!sidebarCollapsed && (
            <div className="px-2.5 pb-1.5 text-[10px] font-semibold uppercase tracking-wider text-neutral-400 dark:text-neutral-500">
              Analytics Workspace
            </div>
          )}
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = activePage === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleSelectPage(item.id)}
                title={sidebarCollapsed ? item.label : undefined}
                className={`w-full flex items-center gap-3 rounded-lg px-3 py-2.5 text-left transition-colors cursor-pointer ${
                  isActive
                    ? 'bg-[#FFF0E5] text-[#FF6B00] dark:bg-[#FF6B00]/15 dark:text-[#FF8C42]'
                    : 'text-neutral-600 dark:text-neutral-400 hover:bg-neutral-100/80 dark:hover:bg-neutral-800/70 hover:text-[#171717] dark:hover:text-white'
                } ${sidebarCollapsed ? 'lg:justify-center lg:px-0' : ''}`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                {!sidebarCollapsed && (
                  <div className="min-w-0">
                    <div className="font-display text-xs font-semibold truncate">
                      {item.label}
                    </div>
                    <div
                      className={`text-[11px] truncate mt-0.5 ${
                        isActive
                          ? 'text-[#FF6B00]/80 dark:text-[#FF8C42]/80'
                          : 'text-neutral-400 dark:text-neutral-500'
                      }`}
                    >
                      {item.description}
                    </div>
                  </div>
                )}
              </button>
            );
          })}
        </nav>

        {/* Sidebar Footer & Collapse Toggle */}
        <div className="p-3 border-t border-neutral-200/80 dark:border-neutral-800 space-y-2.5">
          {!sidebarCollapsed && (
            <div className="rounded-lg bg-[#F8F9FC] dark:bg-[#1A1B20] border border-neutral-200/70 dark:border-neutral-800 p-3 space-y-1">
              <div className="text-[11px] font-semibold text-[#171717] dark:text-white">
                Calgary Headquarters
              </div>
              <div className="text-[11px] text-neutral-500 dark:text-neutral-400 tabular-nums">
                Snapshot: {dataset?.referenceDate ?? '2026-12-01'}
              </div>
              <div className="text-[10px] text-neutral-400 dark:text-neutral-500 leading-snug pt-0.5">
                Synthetic workforce dataset for analytics demonstration.
              </div>
            </div>
          )}

          <button
            type="button"
            onClick={() => setSidebarCollapsed((prev) => !prev)}
            className="hidden lg:flex w-full items-center justify-center gap-2 rounded-lg border border-neutral-200/80 dark:border-neutral-800 px-3 py-2 text-xs font-medium text-neutral-600 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-800 transition-colors cursor-pointer"
          >
            {sidebarCollapsed ? (
              <ChevronRight className="w-4 h-4" />
            ) : (
              <>
                <ChevronLeft className="w-4 h-4" />
                <span>Collapse Sidebar</span>
              </>
            )}
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Utility Header */}
        <header className="sticky top-0 z-30 h-16 bg-white/90 dark:bg-[#141519]/90 backdrop-blur-md border-b border-neutral-200/80 dark:border-neutral-800 px-4 sm:px-6 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation menu"
              className="lg:hidden p-2 rounded-lg border border-neutral-200 dark:border-neutral-800 text-neutral-600 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-800"
            >
              <Menu className="w-4 h-4" />
            </button>

            <div className="min-w-0">
              <h1 className="font-display text-base sm:text-lg font-bold tracking-tight text-[#171717] dark:text-white truncate">
                {activeNavMeta.label}
              </h1>
              {dataset && (
                <p className="hidden sm:block text-[11px] text-neutral-500 dark:text-neutral-400 tabular-nums truncate">
                  {dataset.sourceLabel} · {dataset.historical.length} Historical ·{' '}
                  {dataset.current.length} Current · {dataset.recentExits.length} Recent Exits · Ref{' '}
                  {dataset.referenceDate}
                </p>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-neutral-200 dark:border-neutral-700 bg-white dark:bg-[#1B1C22] px-3 py-1.5 text-xs font-medium text-neutral-700 dark:text-neutral-200 hover:bg-neutral-50 dark:hover:bg-neutral-800 transition-colors cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5 text-[#FF6B00]" />
              <span className="hidden sm:inline">Upload CSV</span>
            </button>

            <button
              type="button"
              onClick={() => loadDefaultCsv(true)}
              disabled={refreshing || loading}
              className="inline-flex items-center gap-1.5 rounded-lg border border-neutral-200 dark:border-neutral-700 bg-white dark:bg-[#1B1C22] px-3 py-1.5 text-xs font-medium text-neutral-700 dark:text-neutral-200 hover:bg-neutral-50 dark:hover:bg-neutral-800 disabled:opacity-50 transition-colors cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
              <span className="hidden sm:inline">Refresh</span>
            </button>

            <button
              type="button"
              onClick={() => setIsDark((prev) => !prev)}
              aria-label={isDark ? 'Switch to light theme' : 'Switch to dark theme'}
              className="inline-flex items-center justify-center w-8 h-8 rounded-lg border border-neutral-200 dark:border-neutral-700 bg-white dark:bg-[#1B1C22] text-neutral-700 dark:text-neutral-200 hover:bg-neutral-50 dark:hover:bg-neutral-800 transition-colors cursor-pointer"
            >
              {isDark ? <Sun className="w-4 h-4 text-[#FF8C42]" /> : <Moon className="w-4 h-4" />}
            </button>
          </div>
        </header>

        {/* Main Scrollable Workspace */}
        <main className="flex-1 px-4 sm:px-6 py-6 max-w-[1440px] w-full mx-auto space-y-5">
          {errorMsg && (
            <div className="rounded-xl bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900/50 px-4 py-3 flex items-center justify-between gap-3 text-xs text-red-700 dark:text-red-300">
              <div className="flex items-center gap-2.5">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>{errorMsg}</span>
              </div>
              <button
                type="button"
                onClick={() => setErrorMsg(null)}
                className="p-1 rounded hover:bg-red-100 dark:hover:bg-red-900/40"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {dataset && dataset.warnings.length > 0 && (
            <div className="rounded-xl bg-amber-50 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-900/40 px-4 py-2.5 text-xs text-amber-800 dark:text-amber-300">
              Dataset notes: {dataset.warnings.slice(0, 3).join(' · ')}
            </div>
          )}

          {loading || !dataset || !modelSuite ? (
            <div className="space-y-5 animate-pulse">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                {Array.from({ length: 4 }).map((_, i) => (
                  <div
                    key={i}
                    className="h-28 rounded-xl bg-white dark:bg-[#17181C] border border-neutral-200/80 dark:border-neutral-800"
                  />
                ))}
              </div>
              <div className="h-80 rounded-xl bg-white dark:bg-[#17181C] border border-neutral-200/80 dark:border-neutral-800" />
            </div>
          ) : (
            <>
              {activePage === 'executive' && (
                <ExecutiveDashboard
                  dataset={dataset}
                  predictions={baselinePredictions}
                  filters={filters}
                  onFiltersChange={setFilters}
                  isDark={isDark}
                />
              )}

              {activePage === 'predictive' && (
                <PredictiveAnalytics
                  dataset={dataset}
                  suite={modelSuite}
                  baselinePredictions={baselinePredictions}
                  isDark={isDark}
                />
              )}

              {activePage === 'simulator' && (
                <EmployeeAttritionSimulator
                  dataset={dataset}
                  suite={modelSuite}
                  isDark={isDark}
                />
              )}
            </>
          )}
        </main>
      </div>
    </div>
  );
}
