import { memo } from 'react';
import {
  AlertCircle,
  Calculator,
  ExternalLink,
  Filter,
  Info,
  RefreshCw,
  RotateCcw,
  Sparkles,
  WifiOff,
} from 'lucide-react';
import type { AnalyticsSummary, DataSourceMode, MacroDataset } from '../types/macro';
import { formatPL, formatSignedPL } from '../data/analytics';
import { EUROSTAT_ENDPOINTS } from '../data/eurostatApi';
import { LineChartCard } from './charts/LineChartCard';
import { DataImportPanel } from './DataImportPanel';

interface AnalyticsDeckProps {
  fullDataset: MacroDataset | null;
  filteredDataset: MacroDataset | null;
  analytics: AnalyticsSummary | null;
  sourceMode: DataSourceMode;
  isLoadingApi: boolean;
  apiError: string | null;
  importError: string | null;
  startDate: string;
  endDate: string;
  onStartDateChange: (val: string) => void;
  onEndDateChange: (val: string) => void;
  onResetRange: () => void;
  onSelectFile: (file: File) => void;
  onLoadProbaFixture: () => void;
  onSwitchToApi: () => void;
  onRetryApi: () => void;
}

export const AnalyticsDeck = memo(function AnalyticsDeck({
  fullDataset,
  filteredDataset,
  analytics,
  sourceMode,
  isLoadingApi,
  apiError,
  importError,
  startDate,
  endDate,
  onStartDateChange,
  onEndDateChange,
  onResetRange,
  onSelectFile,
  onLoadProbaFixture,
  onSwitchToApi,
  onRetryApi,
}: AnalyticsDeckProps) {
  const allDates = fullDataset?.dates ?? [];
  const hasVisibleDates = (filteredDataset?.dates.length ?? 0) > 0;
  const hasAnyValidObservation =
    filteredDataset?.series.some((s) => s.points.some((p) => p.value !== null)) ?? false;

  const isEmptyRange = !isLoadingApi && !apiError && (!hasVisibleDates || !hasAnyValidObservation);

  const m1 = analytics?.seriesMetrics[0] ?? null;
  const m2 = analytics?.seriesMetrics[1] ?? null;
  const spread = analytics?.spread ?? null;

  return (
    <section
      id="pit-stop-dashboard"
      className="relative z-30 mx-auto max-w-7xl px-4 pt-20 pb-20 sm:px-6"
    >
      {/* Section Header */}
      <div className="mb-6 rounded-3xl border border-white/[0.08] bg-zinc-900/75 p-6 backdrop-blur-xl sm:p-8">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <span className="font-mono-tech inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/[0.05] px-3 py-1 text-[10.5px] font-semibold tracking-widest text-zinc-300 uppercase">
              PIT-STOP TELEMETRII · PANEL ANALITYCZNY
            </span>
            <h2 className="font-display mt-3 text-2xl font-bold tracking-tight text-zinc-50 sm:text-3xl">
              Analiza danych, filtr lat i obliczenia makroekonomiczne
            </h2>
            <p className="mt-1.5 max-w-3xl text-sm leading-relaxed text-zinc-400">
              Dane zasilają jednocześnie tor wyścigowy 3D oraz oba wykresy liniowe. Każda zmiana
              zakresu lat lub wczytanie własnego pliku CSV/XLS/XLSX natychmiast przelicza miary i
              aktualizuje wyścig bolidów.
            </p>
          </div>
          {fullDataset && (
            <div className="font-mono-tech flex flex-col items-end text-right text-xs text-zinc-500">
              <span>Kraj / Zakres: <strong className="text-zinc-200">{fullDataset.country}</strong></span>
              <span>Częstotliwość: <strong className="text-zinc-200">{fullDataset.frequency}</strong></span>
              {fullDataset.updatedAt && (
                <span>Aktualizacja API: <strong className="text-zinc-200">{fullDataset.updatedAt.slice(0, 10)}</strong></span>
              )}
            </div>
          )}
        </div>
      </div>

      {/* 1. Data Source & Local File Importer */}
      <div className="mb-6">
        <DataImportPanel
          sourceMode={sourceMode}
          sourceName={fullDataset?.sourceName ?? 'Ładowanie...'}
          isLoadingApi={isLoadingApi}
          importError={importError}
          onSelectFile={onSelectFile}
          onLoadProbaFixture={onLoadProbaFixture}
          onSwitchToApi={onSwitchToApi}
        />
      </div>

      {/* 2. Common Year Range Filter Bar */}
      {allDates.length > 0 && !apiError && (
        <div className="mb-6 flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-white/[0.08] bg-zinc-900/70 px-5 py-4 backdrop-blur-xl">
          <div className="flex items-center gap-2.5">
            <Filter className="h-4 w-4 text-zinc-400" />
            <div>
              <div className="font-display text-sm font-bold text-zinc-50">
                Wspólny filtr lat dla obu wskaźników i toru 3D
              </div>
              <div className="text-xs text-zinc-400">
                Wybierz zakres początkowy i końcowy — brakujące wartości pozostają pustymi lukami.
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <label className="flex items-center gap-2 text-xs text-zinc-300">
              <span className="font-mono-tech uppercase text-zinc-500">Od:</span>
              <select
                value={startDate}
                onChange={(e) => onStartDateChange(e.target.value)}
                className="font-mono-tech rounded-lg border border-white/10 bg-zinc-950 px-3 py-1.5 text-xs font-semibold text-zinc-100 outline-none focus:border-zinc-400"
              >
                {allDates.map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </select>
            </label>

            <label className="flex items-center gap-2 text-xs text-zinc-300">
              <span className="font-mono-tech uppercase text-zinc-500">Do:</span>
              <select
                value={endDate}
                onChange={(e) => onEndDateChange(e.target.value)}
                className="font-mono-tech rounded-lg border border-white/10 bg-zinc-950 px-3 py-1.5 text-xs font-semibold text-zinc-100 outline-none focus:border-zinc-400"
              >
                {allDates.map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </select>
            </label>

            {allDates.includes('2020') && allDates.includes('2025') && (
              <button
                type="button"
                onClick={() => {
                  onStartDateChange('2020');
                  onEndDateChange('2025');
                }}
                className="font-mono-tech rounded-lg border border-white/[0.08] bg-zinc-950/60 px-2.5 py-1.5 text-[11px] font-semibold text-zinc-300 hover:bg-white/[0.08] hover:text-zinc-100 cursor-pointer"
              >
                2020–2025
              </button>
            )}
            {allDates.includes('2024') && allDates.includes('2025') && (
              <button
                type="button"
                onClick={() => {
                  onStartDateChange('2024');
                  onEndDateChange('2025');
                }}
                className="font-mono-tech rounded-lg border border-white/[0.08] bg-zinc-950/60 px-2.5 py-1.5 text-[11px] font-semibold text-zinc-300 hover:bg-white/[0.08] hover:text-zinc-100 cursor-pointer"
              >
                2024–2025
              </button>
            )}

            <button
              type="button"
              onClick={onResetRange}
              className="font-mono-tech inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.05] px-3 py-1.5 text-[11px] font-semibold text-zinc-200 hover:bg-white/[0.1] cursor-pointer"
            >
              <RotateCcw className="h-3 w-3" />
              Pełny zakres
            </button>
          </div>
        </div>
      )}

      {/* 3A. STATE: LOADING */}
      {isLoadingApi && (
        <div
          role="status"
          className="mb-6 rounded-2xl border border-white/10 bg-zinc-900/75 p-8 text-center backdrop-blur-xl"
        >
          <RefreshCw className="mx-auto h-7 w-7 animate-spin text-zinc-300" />
          <h3 className="font-display mt-3 text-lg font-bold text-zinc-50">
            Pobieranie świeżych danych z Eurostat API…
          </h3>
          <p className="mt-1 text-xs text-zinc-400">
            Łączenie z publicznymi endpointami <code>prc_hpi_a</code> oraz <code>prc_hicp_aind</code> dla Polski (PL).
          </p>
          <div className="mt-6 grid grid-cols-1 gap-4 lg:grid-cols-2">
            <div className="h-64 animate-pulse rounded-xl bg-white/[0.04]" />
            <div className="h-64 animate-pulse rounded-xl bg-white/[0.04]" />
          </div>
        </div>
      )}

      {/* 3B. STATE: API ERROR WITH RETRY BUTTON */}
      {!isLoadingApi && apiError && (
        <div
          role="alert"
          className="mb-6 rounded-2xl border border-rose-500/35 bg-rose-950/35 p-7 backdrop-blur-xl"
        >
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="flex items-start gap-3">
              <WifiOff className="mt-0.5 h-6 w-6 shrink-0 text-rose-400" />
              <div>
                <h3 className="font-display text-lg font-bold text-rose-100">
                  Nie udało się pobrać danych z publicznego Eurostat API
                </h3>
                <p className="mt-1 text-sm text-rose-200/90">{apiError}</p>
                <p className="mt-1.5 text-xs text-rose-300/75">
                  Sprawdź połączenie sieciowe lub czy żądanie do <code>ec.europa.eu</code> nie zostało zablokowane w narzędziach przeglądarki (DevTools → Network). Możesz ponowić próbę lub wczytać lokalny plik CSV/XLSX powyżej.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onRetryApi}
              className="inline-flex items-center gap-2 rounded-xl bg-zinc-100 px-4 py-2.5 text-xs font-bold text-zinc-950 transition hover:bg-white cursor-pointer"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Ponów żądanie
            </button>
          </div>
        </div>
      )}

      {/* 3C. STATE: EMPTY RANGE */}
      {isEmptyRange && (
        <div className="mb-6 rounded-2xl border border-amber-500/30 bg-amber-950/25 p-7 text-center backdrop-blur-xl">
          <AlertCircle className="mx-auto h-7 w-7 text-amber-300" />
          <h3 className="font-display mt-2.5 text-lg font-bold text-amber-100">
            Brak danych w wybranym zakresie ({startDate}–{endDate})
          </h3>
          <p className="mt-1 text-xs text-amber-200/80">
            Upewnij się, że rok początkowy („Od”) nie jest późniejszy niż rok końcowy („Do”) oraz że wybrany zakres zawiera niepuste obserwacje.
          </p>
          <button
            type="button"
            onClick={onResetRange}
            className="mt-4 inline-flex items-center gap-1.5 rounded-xl bg-zinc-100 px-4 py-2 text-xs font-bold text-zinc-950 hover:bg-white cursor-pointer"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Przywróć pełny zakres lat
          </button>
        </div>
      )}

      {/* 4. TWO DEDICATED LINE CHARTS */}
      {!isLoadingApi && !apiError && !isEmptyRange && filteredDataset && (
        <>
          <div className="mb-6 grid grid-cols-1 gap-5 lg:grid-cols-2">
            {filteredDataset.series.map((series, idx) => (
              <LineChartCard
                key={series.name}
                series={series}
                carLabel={idx === 0 ? 'BOLID 01' : 'BOLID 02'}
                badgeText={series.datasetCode ? `Eurostat ${series.datasetCode}` : 'Seria z pliku'}
              />
            ))}
          </div>

          {/* 5. CLIENT-SIDE CALCULATIONS & MANUAL VERIFICATION FORMULAS */}
          {analytics && (
            <div className="mb-6 rounded-2xl border border-white/[0.08] bg-zinc-900/70 p-6 backdrop-blur-xl">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <Calculator className="h-5 w-5 text-zinc-300" />
                  <div>
                    <h3 className="font-display text-lg font-bold text-zinc-50">
                      Obliczenia po stronie klienta — wzory i ręczna weryfikacja
                    </h3>
                    <p className="text-xs text-zinc-400">
                      Wszystkie miary przeliczane są dynamicznie w przeglądarce dla aktywnego zakresu{' '}
                      <strong className="font-mono-tech text-zinc-200">
                        {filteredDataset.dates[0]}–{filteredDataset.dates[filteredDataset.dates.length - 1]}
                      </strong>
                      .
                    </p>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
                {m1 && (
                  <div className="rounded-xl border border-white/[0.07] border-l-2 border-l-rose-500 bg-zinc-950/65 p-4">
                    <div className="font-mono-tech text-[10px] font-semibold text-zinc-400 uppercase">
                      Zmiana r/r · {m1.name}
                    </div>
                    <div className="font-mono-tech mt-1 text-2xl font-bold text-zinc-50">
                      {m1.yoy ? `${formatSignedPL(m1.yoy.diffPP, 1)} p.p.` : 'brak pary r/r'}
                    </div>
                    <div className="mt-2 space-y-1 text-[11px] text-zinc-400">
                      <div>
                        <span>Wzór:</span>{' '}
                        <code className="font-mono-tech text-zinc-200">Δ = W(t) − W(t−1)</code>
                      </div>
                      {m1.yoy ? (
                        <div className="font-mono-tech text-[10.5px] text-zinc-500">
                          {m1.yoy.currentDate} vs {m1.yoy.prevDate}: {formatPL(m1.yoy.currentVal)} −{' '}
                          {formatPL(m1.yoy.prevVal)} ={' '}
                          <strong className="text-zinc-200">{formatSignedPL(m1.yoy.diffPP, 1)} p.p.</strong>
                        </div>
                      ) : (
                        <div className="text-zinc-500">Wymagane dwa kolejne lata z danymi.</div>
                      )}
                    </div>
                  </div>
                )}

                {m2 && (
                  <div className="rounded-xl border border-white/[0.07] border-l-2 border-l-sky-400 bg-zinc-950/65 p-4">
                    <div className="font-mono-tech text-[10px] font-semibold text-zinc-400 uppercase">
                      Zmiana r/r · {m2.name}
                    </div>
                    <div className="font-mono-tech mt-1 text-2xl font-bold text-zinc-50">
                      {m2.yoy ? `${formatSignedPL(m2.yoy.diffPP, 1)} p.p.` : 'brak pary r/r'}
                    </div>
                    <div className="mt-2 space-y-1 text-[11px] text-zinc-400">
                      <div>
                        <span>Wzór:</span>{' '}
                        <code className="font-mono-tech text-zinc-200">Δ = W(t) − W(t−1)</code>
                      </div>
                      {m2.yoy ? (
                        <div className="font-mono-tech text-[10.5px] text-zinc-500">
                          {m2.yoy.currentDate} vs {m2.yoy.prevDate}: {formatPL(m2.yoy.currentVal)} −{' '}
                          {formatPL(m2.yoy.prevVal)} ={' '}
                          <strong className="text-zinc-200">{formatSignedPL(m2.yoy.diffPP, 1)} p.p.</strong>
                        </div>
                      ) : (
                        <div className="text-zinc-500">Wymagane dwa kolejne lata z danymi (np. 2024 w proba.csv jest puste).</div>
                      )}
                    </div>
                  </div>
                )}

                {spread && (
                  <div className="rounded-xl border border-white/[0.07] bg-zinc-950/65 p-4">
                    <div className="font-mono-tech text-[10px] font-semibold text-zinc-400 uppercase">
                      Realna przewaga ({spread.latestDate})
                    </div>
                    <div className="font-mono-tech mt-1 text-2xl font-bold text-zinc-50">
                      {`${formatSignedPL(spread.diff, 1)} p.p.`}
                    </div>
                    <div className="mt-2 space-y-1 text-[11px] text-zinc-400">
                      <div>
                        <span>Wzór:</span>{' '}
                        <code className="font-mono-tech text-zinc-200">S = Seria1 − Seria2</code>
                      </div>
                      <div className="font-mono-tech text-[10.5px] text-zinc-500">
                        {formatPL(spread.s1Val)} − {formatPL(spread.s2Val)} ={' '}
                        <strong className="text-zinc-200">{formatSignedPL(spread.diff, 1)} p.p.</strong>
                      </div>
                    </div>
                  </div>
                )}

                {m1 && m1.compoundedGrowthPct !== null && (
                  <div className="rounded-xl border border-white/[0.07] bg-zinc-950/65 p-4">
                    <div className="font-mono-tech text-[10px] font-semibold text-zinc-400 uppercase">
                      Skumulowany wzrost ({m1.name.split('(')[0].trim()})
                    </div>
                    <div className="font-mono-tech mt-1 text-2xl font-bold text-zinc-50">
                      {`${formatSignedPL(m1.compoundedGrowthPct, 1)}%`}
                    </div>
                    <div className="mt-2 space-y-1 text-[11px] text-zinc-400">
                      <div>
                        <span>Wzór:</span>{' '}
                        <code className="font-mono-tech text-zinc-200">(∏(1 + rᵢ/100) − 1)·100%</code>
                      </div>
                      {m2?.compoundedGrowthPct !== null && m2 && (
                        <div className="font-mono-tech text-[10.5px] text-zinc-500">
                          Dla {m2.name.split('(')[0].trim()}:{' '}
                          <strong className="text-zinc-200">
                            {formatSignedPL(m2.compoundedGrowthPct, 1)}%
                          </strong>
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* 6. INTERPRETATION + DATA SOURCES & METHODOLOGY */}
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            <div className="rounded-2xl border border-white/[0.08] bg-zinc-900/70 p-6 backdrop-blur-xl">
              <div className="mb-3 flex items-center gap-2">
                <Sparkles className="h-4 w-4 text-zinc-300" />
                <h3 className="font-display text-base font-bold text-zinc-50">
                  Interpretacja wyników dla wybranego okresu
                </h3>
              </div>
              <ul className="space-y-2.5 text-sm leading-relaxed text-zinc-300">
                {analytics?.interpretation.map((line, i) => (
                  <li key={i} className="flex gap-2.5">
                    <span className="font-mono-tech mt-0.5 text-xs font-semibold text-zinc-500">
                      0{i + 1}
                    </span>
                    <span>{line}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="rounded-2xl border border-white/[0.08] bg-zinc-900/70 p-6 backdrop-blur-xl">
              <div className="mb-3 flex items-center gap-2">
                <Info className="h-4 w-4 text-zinc-300" />
                <h3 className="font-display text-base font-bold text-zinc-50">
                  Źródła danych, jednostki i publiczne API
                </h3>
              </div>
              <div className="space-y-3 text-xs leading-relaxed text-zinc-300">
                <p>
                  Oficjalnym źródłem danych makroekonomicznych jest{' '}
                  <strong className="text-zinc-100">Eurostat Dissemination API v1.0</strong> (format
                  JSON-stat 2.0, dostęp publiczny bez klucza prywatnego, nagłówek CORS{' '}
                  <code className="font-mono-tech text-zinc-100">Access-Control-Allow-Origin: *</code>
                  ).
                </p>
                <div className="space-y-2 rounded-xl border border-white/[0.07] bg-zinc-950/65 p-3">
                  <div>
                    <div className="font-mono-tech flex items-center gap-2 font-semibold text-zinc-200">
                      <span className="h-2 w-2 rounded-full bg-rose-500" />
                      <span>1. {EUROSTAT_ENDPOINTS.hpi.name} ({EUROSTAT_ENDPOINTS.hpi.code})</span>
                    </div>
                    <a
                      href={EUROSTAT_ENDPOINTS.hpi.url}
                      target="_blank"
                      rel="noreferrer"
                      className="font-mono-tech mt-0.5 inline-flex items-center gap-1 break-all text-[10.5px] text-zinc-400 underline hover:text-zinc-100"
                    >
                      {EUROSTAT_ENDPOINTS.hpi.url}
                      <ExternalLink className="h-3 w-3 shrink-0" />
                    </a>
                  </div>
                  <div className="border-t border-white/[0.06] pt-2">
                    <div className="font-mono-tech flex items-center gap-2 font-semibold text-zinc-200">
                      <span className="h-2 w-2 rounded-full bg-sky-400" />
                      <span>2. {EUROSTAT_ENDPOINTS.hicp.name} ({EUROSTAT_ENDPOINTS.hicp.code})</span>
                    </div>
                    <a
                      href={EUROSTAT_ENDPOINTS.hicp.url}
                      target="_blank"
                      rel="noreferrer"
                      className="font-mono-tech mt-0.5 inline-flex items-center gap-1 break-all text-[10.5px] text-zinc-400 underline hover:text-zinc-100"
                    >
                      {EUROSTAT_ENDPOINTS.hicp.url}
                      <ExternalLink className="h-3 w-3 shrink-0" />
                    </a>
                  </div>
                </div>
                <p className="text-[11px] text-zinc-500">
                  Częstotliwość: <strong className="text-zinc-300">roczna</strong> (średnioroczna dynamika w <code>%</code>).
                  Kraj: <strong className="text-zinc-300">Polska (geo=PL)</strong>. Okres domyślny: <strong className="text-zinc-300">2015–2025</strong>.
                </p>
              </div>
            </div>
          </div>
        </>
      )}
    </section>
  );
});
