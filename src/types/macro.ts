export interface MacroRecord {
  /** Period label / year string, e.g. "2024" */
  data: string;
  /** Numeric sort key extracted from date, e.g. 2024 */
  yearNum: number;
  /** Indicator name, e.g. "Ceny mieszkań (HPI)" */
  wskaznik: string;
  /** Numeric observation value, or null when missing (never coerced to 0) */
  wartosc: number | null;
  /** Measurement unit, e.g. "%" */
  jednostka: string;
}

export interface IndicatorSeries {
  name: string;
  unit: string;
  color: string;
  accentGlow: string;
  datasetCode?: string;
  definition?: string;
  points: Array<{
    date: string;
    yearNum: number;
    value: number | null;
  }>;
}

export type DataSourceMode = 'api' | 'file';

export interface MacroDataset {
  sourceMode: DataSourceMode;
  sourceName: string;
  sourceUrl?: string;
  updatedAt?: string;
  country: string;
  frequency: string;
  records: MacroRecord[];
  dates: string[];
  series: [IndicatorSeries, IndicatorSeries] | IndicatorSeries[];
}

export interface SeriesMetrics {
  name: string;
  unit: string;
  validCount: number;
  missingCount: number;
  firstPoint: { date: string; value: number } | null;
  lastPoint: { date: string; value: number } | null;
  minPoint: { date: string; value: number } | null;
  maxPoint: { date: string; value: number } | null;
  average: number | null;
  /** Absolute change across selected period: last - first (e.g. in p.p. for % rates) */
  periodDelta: number | null;
  /** Relative % change across selected period when applicable */
  relativeChangePct: number | null;
  /** Compounded cumulative % growth across selected period (for annual % rate series) */
  compoundedGrowthPct: number | null;
  /** Year-over-year change comparing latest year t with exact previous year t-1 */
  yoy: {
    currentDate: string;
    prevDate: string;
    currentVal: number;
    prevVal: number;
    diffPP: number;
  } | null;
}

export interface SpreadMetrics {
  latestDate: string;
  s1Name: string;
  s2Name: string;
  s1Val: number;
  s2Val: number;
  diff: number;
  maxSpreadPoint: {
    date: string;
    s1Val: number;
    s2Val: number;
    diff: number;
  } | null;
  avgSpread: number | null;
  s1WinsCount: number;
  s2WinsCount: number;
  commonYearsCount: number;
}

export interface AnalyticsSummary {
  seriesMetrics: SeriesMetrics[];
  spread: SpreadMetrics | null;
  interpretation: string[];
}

export type CameraMode = 'chase' | 'drone' | 'bumper';

export interface RaceTelemetry {
  progress: number;
  step: number;
  yearIndex: number;
  currentDate: string;
  s1Name: string;
  s2Name: string;
  s1Unit: string;
  s2Unit: string;
  s1Value: number | null;
  s2Value: number | null;
  s1Interp: number;
  s2Interp: number;
  s1Accel: number;
  s2Accel: number;
  leader: 1 | 2 | 0;
  gap: number;
  phase: 'grid' | 'race' | 'surge' | 'pitstop';
}
