import { ChevronDown, ChevronUp, Gauge, Trophy } from 'lucide-react';
import type { MacroDataset, RaceTelemetry } from '../types/macro';
import { formatPL, formatSignedPL } from '../data/analytics';

interface ScrollNarrativeOverlayProps {
  dataset: MacroDataset | null;
  /** Target year telemetry (stable year badge & narrative context) */
  targetTelemetry: RaceTelemetry;
  /** Continuously smoothed telemetry updated along the 3s easeInOutQuad curve */
  liveTelemetry: RaceTelemetry;
  activeStep: number;
  displayStep: number;
  isSettled: boolean;
  isFinishing: boolean;
  finishProgress: number;
  isHidden: boolean;
  onJumpToStep: (step: number) => void;
  onStepYear: (delta: -1 | 1) => void;
  onJumpToDashboard: () => void;
}

function resolveDisplayValue(
  exact: number | null,
  interp: number,
  isSettled: boolean
): number | null {
  if (isSettled && exact === null) return null;
  return interp;
}

function getStoryBanner(
  targetTelemetry: RaceTelemetry,
  liveTelemetry: RaceTelemetry,
  activeStep: number,
  isSettled: boolean,
  isFinishing: boolean
): { tag: string; title: string; body: string } {
  const { currentDate, s1Name, s2Name, s1Unit, s2Unit } = targetTelemetry;
  const s1Display = resolveDisplayValue(liveTelemetry.s1Value, liveTelemetry.s1Interp, isSettled);
  const s2Display = resolveDisplayValue(liveTelemetry.s2Value, liveTelemetry.s2Interp, isSettled);
  const gap = liveTelemetry.gap;

  if (isFinishing) {
    return {
      tag: 'FLAGA W SZACHOWNICĘ · META WYŚCIGU',
      title: `Koniec wyścigu (${currentDate}) — okrążenie zjazdowe`,
      body: 'Bolidy zwalniają za linią mety. Za chwilę płynnie przejdziemy do Pit-Stopu z pełnymi wykresami i importem danych.',
    };
  }

  if (activeStep === 0) {
    return {
      tag: 'POLA STARTOWE · 5 CZERWONYCH ŚWIATEŁ',
      title: 'Kto wygrywa wyścig po Twój portfel?',
      body: `1 okrążenie toru = 1 rok danych (${s1Name} vs ${s2Name}). Scrolluj w dół, aby wystartować kolejne okrążenie.`,
    };
  }

  if (currentDate === '2022' || currentDate === '2023') {
    return {
      tag: `OKRĄŻENIE ${activeStep} · ROK ${currentDate} · ZMIANA LIDERA`,
      title:
        gap < 0
          ? `${s2Name} przyspiesza i wychodzi na prowadzenie`
          : `Wyrównana walka w ${currentDate} r.`,
      body: `${s1Name}: ${formatPL(s1Display)}${s1Unit} wobec ${s2Name}: ${formatPL(s2Display)}${s2Unit}. Różnica: ${formatSignedPL(gap, 1)} p.p.`,
    };
  }

  if (currentDate === '2024' && targetTelemetry.s1Value !== null && targetTelemetry.s1Value >= 12) {
    return {
      tag: `OKRĄŻENIE ${activeStep} · ROK 2024 · NAJWIĘKSZA PRZEWAGA`,
      title: `${s1Name} odskakuje: +${formatPL(s1Display)}${s1Unit}`,
      body: `Podczas gdy ${s2Name} wyhamowuje do ${formatPL(s2Display)}${s2Unit}, przewaga sięga ${formatSignedPL(gap, 1)} p.p.`,
    };
  }

  return {
    tag: `OKRĄŻENIE ${activeStep} · ROK ${currentDate}`,
    title:
      gap > 0.2
        ? `Prowadzi ${s1Name} (+${formatPL(Math.abs(gap), 1)} p.p.)`
        : gap < -0.2
        ? `Prowadzi ${s2Name} (+${formatPL(Math.abs(gap), 1)} p.p.)`
        : `Remis na okrążeniu ${currentDate}`,
    body: `${s1Name}: ${formatPL(s1Display)}${s1Unit}  ·  ${s2Name}: ${formatPL(s2Display)}${s2Unit}. Scrolluj raz w dół, aby rozpocząć kolejne okrążenie.`,
  };
}

export function ScrollNarrativeOverlay({
  dataset,
  targetTelemetry,
  liveTelemetry,
  activeStep,
  displayStep,
  isSettled,
  isFinishing,
  finishProgress,
  isHidden,
  onJumpToStep,
  onStepYear,
  onJumpToDashboard,
}: ScrollNarrativeOverlayProps) {
  const story = getStoryBanner(targetTelemetry, liveTelemetry, activeStep, isSettled, isFinishing);
  const dates = dataset?.dates ?? [];
  const totalSteps = dates.length;
  const isAtFinalYear = totalSteps > 0 && activeStep >= totalSteps;

  const s1Display = resolveDisplayValue(liveTelemetry.s1Value, liveTelemetry.s1Interp, isSettled);
  const s2Display = resolveDisplayValue(liveTelemetry.s2Value, liveTelemetry.s2Interp, isSettled);
  const progressPct = totalSteps > 0 ? Math.min(100, Math.max(0, (displayStep / totalSteps) * 100)) : 0;

  return (
    <div
      className={`pointer-events-none absolute inset-0 z-20 flex flex-col justify-between px-4 pt-20 pb-5 transition-opacity duration-700 sm:px-6 ${
        isHidden ? 'opacity-0' : 'opacity-100'
      }`}
    >
      {/* Top-Left Sector Card + Right Year Step Rail */}
      <div className="mx-auto flex w-full max-w-7xl items-start justify-between gap-4">
        <div className="max-w-lg rounded-2xl border border-white/[0.08] bg-zinc-950/78 p-4 backdrop-blur-xl shadow-2xl sm:p-5">
          <div className="font-mono-tech flex items-center gap-2 text-[10.5px] font-semibold tracking-widest text-zinc-400 uppercase">
            <span className="h-1.5 w-1.5 rounded-full bg-zinc-200" />
            <span>{story.tag}</span>
          </div>
          <h1 className="font-display mt-1.5 text-xl font-bold leading-tight text-zinc-50 sm:text-2xl tabular-nums">
            {story.title}
          </h1>
          <p className="mt-1.5 text-xs leading-relaxed text-zinc-300 sm:text-[13px] tabular-nums">
            {story.body}
          </p>

          {activeStep === 0 && (
            <div className="pointer-events-auto mt-3.5 flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => onJumpToStep(1)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-zinc-100 px-3.5 py-2 text-xs font-bold text-zinc-950 transition hover:bg-white cursor-pointer"
              >
                Rozpocznij wyścig
                <ChevronDown className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={onJumpToDashboard}
                className="rounded-xl border border-white/10 bg-white/[0.05] px-3.5 py-2 text-xs font-semibold text-zinc-200 transition hover:bg-white/[0.1] cursor-pointer"
              >
                Przejdź do wykresów
              </button>
            </div>
          )}

          {isFinishing && (
            <div className="mt-3.5 space-y-1.5">
              <div className="font-mono-tech flex items-center justify-between text-[10px] font-semibold tracking-wider text-zinc-400 uppercase">
                <span>Okrążenie zjazdowe · Pit-Stop</span>
                <span className="tabular-nums">{Math.round(finishProgress * 100)}%</span>
              </div>
              <div className="h-1 w-full overflow-hidden rounded-full bg-zinc-800">
                <div
                  className="h-full rounded-full bg-zinc-100"
                  style={{ width: `${Math.min(100, Math.max(0, finishProgress * 100)).toFixed(1)}%` }}
                />
              </div>
            </div>
          )}

          {isAtFinalYear && !isFinishing && (
            <div className="pointer-events-auto mt-3.5 flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={onJumpToDashboard}
                className="inline-flex items-center gap-1.5 rounded-xl bg-zinc-100 px-3.5 py-2 text-xs font-bold text-zinc-950 transition hover:bg-white cursor-pointer"
              >
                Zjedź do Pit-Stopu (Wykresy i Plik)
                <ChevronDown className="h-3.5 w-3.5" />
              </button>
            </div>
          )}
        </div>

        {/* Clean Right-Side Discrete Year Step Rail */}
        {dates.length > 0 && (
          <div className="pointer-events-auto hidden flex-col items-end gap-0.5 rounded-2xl border border-white/[0.08] bg-zinc-950/78 p-2.5 backdrop-blur-xl shadow-2xl md:flex">
            <div className="flex w-full items-center justify-between gap-2 px-1.5 pb-1.5">
              <span className="font-mono-tech text-[9.5px] font-semibold tracking-widest text-zinc-500 uppercase">
                Lata
              </span>
              <div className="flex items-center gap-0.5">
                <button
                  type="button"
                  onClick={() => onStepYear(-1)}
                  title="Poprzedni rok (↑ / ←)"
                  aria-label="Poprzedni rok"
                  className="rounded-md p-0.5 text-zinc-400 transition hover:bg-white/10 hover:text-zinc-100 cursor-pointer"
                >
                  <ChevronUp className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => onStepYear(1)}
                  title="Następny rok (↓ / →)"
                  aria-label="Następny rok"
                  className="rounded-md p-0.5 text-zinc-400 transition hover:bg-white/10 hover:text-zinc-100 cursor-pointer"
                >
                  <ChevronDown className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            <button
              type="button"
              onClick={() => onJumpToStep(0)}
              className={`font-mono-tech flex w-full items-center justify-between gap-2.5 rounded-lg px-2 py-0.5 text-[10.5px] font-semibold transition cursor-pointer ${
                activeStep === 0
                  ? 'bg-zinc-100 text-zinc-950'
                  : 'text-zinc-500 hover:bg-white/[0.06] hover:text-zinc-200'
              }`}
            >
              <span>START</span>
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  activeStep === 0 ? 'bg-zinc-950' : 'bg-zinc-700'
                }`}
              />
            </button>

            {dates.map((d, idx) => {
              const stepIdx = idx + 1;
              const isCurrent = activeStep === stepIdx;
              return (
                <button
                  key={d}
                  type="button"
                  onClick={() => onJumpToStep(stepIdx)}
                  className={`font-mono-tech flex w-full items-center justify-between gap-2.5 rounded-lg px-2 py-0.5 text-[11px] font-semibold transition cursor-pointer ${
                    isCurrent
                      ? 'bg-zinc-100 text-zinc-950'
                      : 'text-zinc-400 hover:bg-white/[0.06] hover:text-zinc-100'
                  }`}
                >
                  <span>{d}</span>
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${
                      isCurrent ? 'bg-zinc-950' : 'bg-zinc-700'
                    }`}
                  />
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Bottom Neutral Broadcast Telemetry Strip (Smoothly Interpolated Values) */}
      <div className="mx-auto flex w-full max-w-7xl flex-wrap items-end justify-between gap-3">
        <div className="grid w-full max-w-2xl grid-cols-1 gap-2 sm:grid-cols-3">
          {/* Car 1 Telemetry */}
          <div className="rounded-xl border border-white/[0.08] border-l-2 border-l-rose-500 bg-zinc-950/82 px-3.5 py-2.5 backdrop-blur-xl">
            <div className="flex items-center justify-between">
              <span className="font-mono-tech text-[10px] font-semibold text-zinc-400 uppercase">
                BOLID 01 · {activeStep === 0 ? 'GRID' : liveTelemetry.currentDate}
              </span>
              <span className="h-2 w-2 rounded-full bg-rose-500" />
            </div>
            <div className="mt-0.5 truncate text-xs font-medium text-zinc-300">
              {targetTelemetry.s1Name}
            </div>
            <div className="font-mono-tech mt-0.5 text-xl font-bold text-zinc-50 tabular-nums">
              {s1Display !== null
                ? `${formatPL(s1Display)}${targetTelemetry.s1Unit}`
                : 'brak danych'}
            </div>
          </div>

          {/* Car 2 Telemetry */}
          <div className="rounded-xl border border-white/[0.08] border-l-2 border-l-sky-400 bg-zinc-950/82 px-3.5 py-2.5 backdrop-blur-xl">
            <div className="flex items-center justify-between">
              <span className="font-mono-tech text-[10px] font-semibold text-zinc-400 uppercase">
                BOLID 02 · {activeStep === 0 ? 'GRID' : liveTelemetry.currentDate}
              </span>
              <span className="h-2 w-2 rounded-full bg-sky-400" />
            </div>
            <div className="mt-0.5 truncate text-xs font-medium text-zinc-300">
              {targetTelemetry.s2Name}
            </div>
            <div className="font-mono-tech mt-0.5 text-xl font-bold text-zinc-50 tabular-nums">
              {s2Display !== null
                ? `${formatPL(s2Display)}${targetTelemetry.s2Unit}`
                : 'brak danych'}
            </div>
          </div>

          {/* Live Delta */}
          <div className="rounded-xl border border-white/[0.08] bg-zinc-950/82 px-3.5 py-2.5 backdrop-blur-xl">
            <div className="flex items-center justify-between">
              <span className="font-mono-tech inline-flex items-center gap-1 text-[10px] font-semibold text-zinc-400 uppercase">
                <Trophy className="h-3 w-3 text-zinc-300" />
                PRZEWAGA (DELTA)
              </span>
              <Gauge className="h-3.5 w-3.5 text-zinc-500" />
            </div>
            <div className="mt-0.5 truncate text-xs font-medium text-zinc-400">
              {liveTelemetry.leader === 1
                ? `Lider: ${targetTelemetry.s1Name.split('(')[0]}`
                : liveTelemetry.leader === 2
                ? `Lider: ${targetTelemetry.s2Name.split('(')[0]}`
                : 'Remis na linii'}
            </div>
            <div className="font-mono-tech mt-0.5 text-xl font-bold text-zinc-50 tabular-nums">
              {`${formatSignedPL(liveTelemetry.gap, 1)} p.p.`}
            </div>
          </div>
        </div>

        {/* Clean Step Counter Pill (Smooth Progress Bar) */}
        <div className="hidden items-center gap-2.5 rounded-full border border-white/[0.08] bg-zinc-950/82 px-3.5 py-2 backdrop-blur-xl lg:flex">
          <div className="h-1.5 w-24 overflow-hidden rounded-full bg-zinc-800">
            <div
              className="h-full rounded-full bg-zinc-100"
              style={{ width: `${progressPct.toFixed(2)}%` }}
            />
          </div>
          <span className="font-mono-tech text-[11px] font-semibold text-zinc-300 tabular-nums">
            {activeStep === 0 ? 'START' : `OKR. ${activeStep}/${totalSteps}`}
          </span>
        </div>
      </div>
    </div>
  );
}
