import type {
  AnalyticsSummary,
  IndicatorSeries,
  MacroDataset,
  SeriesMetrics,
  SpreadMetrics,
} from '../types/macro';

/**
 * Filters a MacroDataset to the inclusive date range [startDate, endDate].
 */
export function filterDatasetByDateRange(
  dataset: MacroDataset,
  startDate: string,
  endDate: string
): MacroDataset {
  const startIdx = dataset.dates.indexOf(startDate);
  const endIdx = dataset.dates.indexOf(endDate);

  if (startIdx === -1 || endIdx === -1 || startIdx > endIdx) {
    return {
      ...dataset,
      dates: [],
      records: [],
      series: dataset.series.map((s) => ({ ...s, points: [] })),
    };
  }

  const allowedDates = new Set(dataset.dates.slice(startIdx, endIdx + 1));
  return {
    ...dataset,
    dates: dataset.dates.filter((d) => allowedDates.has(d)),
    records: dataset.records.filter((r) => allowedDates.has(r.data)),
    series: dataset.series.map((s) => ({
      ...s,
      points: s.points.filter((pt) => allowedDates.has(pt.date)),
    })),
  };
}

function computeSeriesMetrics(series: IndicatorSeries): SeriesMetrics {
  const valid = series.points.filter(
    (p): p is { date: string; yearNum: number; value: number } => p.value !== null
  );
  const missingCount = series.points.length - valid.length;

  if (valid.length === 0) {
    return {
      name: series.name,
      unit: series.unit,
      validCount: 0,
      missingCount,
      firstPoint: null,
      lastPoint: null,
      minPoint: null,
      maxPoint: null,
      average: null,
      periodDelta: null,
      relativeChangePct: null,
      compoundedGrowthPct: null,
      yoy: null,
    };
  }

  const firstPoint = { date: valid[0].date, value: valid[0].value };
  const lastPoint = { date: valid[valid.length - 1].date, value: valid[valid.length - 1].value };

  let minPoint = firstPoint;
  let maxPoint = firstPoint;
  let sum = 0;
  let compoundFactor = 1;

  for (const pt of valid) {
    sum += pt.value;
    if (pt.value < minPoint.value) minPoint = { date: pt.date, value: pt.value };
    if (pt.value > maxPoint.value) maxPoint = { date: pt.date, value: pt.value };
    compoundFactor *= 1 + pt.value / 100;
  }

  const periodDelta = valid.length >= 2 ? lastPoint.value - firstPoint.value : null;
  const relativeChangePct =
    valid.length >= 2 && firstPoint.value !== 0
      ? ((lastPoint.value - firstPoint.value) / Math.abs(firstPoint.value)) * 100
      : null;

  // Compounded cumulative growth applies to annual % rate indicators
  const isPercentRate = series.unit.trim() === '%';
  const compoundedGrowthPct = isPercentRate ? (compoundFactor - 1) * 100 : null;

  // YoY change: strictly match observation t with observation t-1 (exact previous year)
  let yoy: SeriesMetrics['yoy'] = null;
  const byYear = new Map<number, { date: string; value: number }>();
  for (const pt of valid) {
    byYear.set(pt.yearNum, { date: pt.date, value: pt.value });
  }
  for (let i = valid.length - 1; i >= 0; i--) {
    const cur = valid[i];
    const prev = byYear.get(cur.yearNum - 1);
    if (prev) {
      yoy = {
        currentDate: cur.date,
        prevDate: prev.date,
        currentVal: cur.value,
        prevVal: prev.value,
        diffPP: cur.value - prev.value,
      };
      break;
    }
  }

  return {
    name: series.name,
    unit: series.unit,
    validCount: valid.length,
    missingCount,
    firstPoint,
    lastPoint,
    minPoint,
    maxPoint,
    average: sum / valid.length,
    periodDelta,
    relativeChangePct,
    compoundedGrowthPct,
    yoy,
  };
}

function computeSpread(s1: IndicatorSeries, s2: IndicatorSeries): SpreadMetrics | null {
  const s2Map = new Map<string, number>();
  for (const pt of s2.points) {
    if (pt.value !== null) s2Map.set(pt.date, pt.value);
  }

  const pairs: Array<{ date: string; s1Val: number; s2Val: number; diff: number }> = [];
  for (const pt of s1.points) {
    const v2 = s2Map.get(pt.date);
    if (pt.value !== null && v2 !== undefined) {
      pairs.push({ date: pt.date, s1Val: pt.value, s2Val: v2, diff: pt.value - v2 });
    }
  }

  if (pairs.length === 0) return null;

  const latest = pairs[pairs.length - 1];
  let maxSpreadPoint = pairs[0];
  let sumDiff = 0;
  let s1Wins = 0;
  let s2Wins = 0;

  for (const p of pairs) {
    sumDiff += p.diff;
    if (p.diff > maxSpreadPoint.diff) maxSpreadPoint = p;
    if (p.diff > 0) s1Wins++;
    else if (p.diff < 0) s2Wins++;
  }

  return {
    latestDate: latest.date,
    s1Name: s1.name,
    s2Name: s2.name,
    s1Val: latest.s1Val,
    s2Val: latest.s2Val,
    diff: latest.diff,
    maxSpreadPoint,
    avgSpread: sumDiff / pairs.length,
    s1WinsCount: s1Wins,
    s2WinsCount: s2Wins,
    commonYearsCount: pairs.length,
  };
}

export function formatPL(value: number | null | undefined, digits = 1): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return 'brak danych';
  return value.toFixed(digits).replace('.', ',');
}

export function formatSignedPL(value: number | null | undefined, digits = 1): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return 'brak danych';
  const sign = value > 0 ? '+' : '';
  return `${sign}${value.toFixed(digits).replace('.', ',')}`;
}

/**
 * Computes all client-side macroeconomic metrics and dynamic Polish interpretation
 * for the currently filtered dataset.
 */
export function computeAnalytics(filtered: MacroDataset): AnalyticsSummary {
  const seriesMetrics = filtered.series.map(computeSeriesMetrics);
  const spread =
    filtered.series.length >= 2
      ? computeSpread(filtered.series[0], filtered.series[1])
      : null;

  const interpretation: string[] = [];
  if (seriesMetrics[0]?.validCount && seriesMetrics[1]?.validCount && spread) {
    const m1 = seriesMetrics[0];
    const m2 = seriesMetrics[1];

    interpretation.push(
      `W wybranym okresie (${filtered.dates[0]}–${filtered.dates[filtered.dates.length - 1]}) wskaźnik „${m1.name}” przewyższał „${m2.name}” w ${spread.s1WinsCount} z ${spread.commonYearsCount} wspólnych lat (średnia przewaga: ${formatSignedPL(spread.avgSpread, 2)} p.p.).`
    );

    if (m1.maxPoint && m2.maxPoint) {
      interpretation.push(
        `Najwyższe przyspieszenie dla „${m1.name}” przypadło na rok ${m1.maxPoint.date} (${formatPL(m1.maxPoint.value)}${m1.unit}), natomiast dla „${m2.name}” szczyt odnotowano w ${m2.maxPoint.date} r. (${formatPL(m2.maxPoint.value)}${m2.unit}).`
      );
    }

    if (spread.maxSpreadPoint) {
      interpretation.push(
        `Największa realna nadwyżka „${m1.name}” nad „${m2.name}” wystąpiła w ${spread.maxSpreadPoint.date} r. i wyniosła ${formatSignedPL(spread.maxSpreadPoint.diff, 1)} p.p. (${formatPL(spread.maxSpreadPoint.s1Val)}${m1.unit} vs ${formatPL(spread.maxSpreadPoint.s2Val)}${m2.unit}).`
      );
    }

    if (m1.compoundedGrowthPct !== null && m2.compoundedGrowthPct !== null) {
      interpretation.push(
        `Skumulowana zmiana w analizowanym zakresie (indeks łańcuchowy) wyniosła ${formatSignedPL(m1.compoundedGrowthPct, 1)}% dla „${m1.name}” wobec ${formatSignedPL(m2.compoundedGrowthPct, 1)}% dla „${m2.name}”.`
      );
    }
  } else if (filtered.dates.length > 0) {
    interpretation.push(
      'Wybrany zakres zawiera częściowe braki danych — puste obserwacje są zachowane jako luki na wykresach i wyłączone ze średnich.'
    );
  }

  return { seriesMetrics, spread, interpretation };
}
