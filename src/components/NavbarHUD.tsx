import { memo, useEffect, useRef, useState } from 'react';
import { ChevronDown, ChevronUp, Flag, Gauge, Plane, Video } from 'lucide-react';
import type { CameraMode, MacroDataset } from '../types/macro';
import type { HudFrameCallback } from '../three/RaceScene';
import { formatPL } from '../data/analytics';

interface NavbarHUDProps {
  dataset: MacroDataset | null;
  activeStep: number;
  hudFrameCallbackRef: React.MutableRefObject<HudFrameCallback | null>;
  isFinishing: boolean;
  isHidden: boolean;
  cameraMode: CameraMode;
  onCameraModeChange: (mode: CameraMode) => void;
  onJumpToStep: (step: number) => void;
  onStepYear: (delta: -1 | 1) => void;
}

const CAMERA_MODES: Array<{
  id: CameraMode;
  label: string;
  Icon: typeof Video;
}> = [
  { id: 'chase', label: 'Kamera: Pościgowa', Icon: Video },
  { id: 'drone', label: 'Kamera: Helikopter', Icon: Plane },
  { id: 'bumper', label: 'Kamera: Onboard', Icon: Gauge },
];

function extractYear(dateStr: string): number | null {
  const m = dateStr.match(/\d{4}/);
  return m ? Number(m[0]) : null;
}

function shortIndicatorLabel(name: string): string {
  return name.split('(')[0].trim();
}

function computeClockParts(
  dates: string[],
  stepFloat: number
): { day: string; month: string; year: string } {
  if (dates.length === 0) {
    return { day: '--', month: '--', year: '----' };
  }

  const maxStep = dates.length + 1;
  const clampedStep = Math.max(0, Math.min(maxStep, stepFloat));

  if (clampedStep > dates.length) {
    const lastYear = extractYear(dates[dates.length - 1]);
    if (lastYear === null) {
      return { day: '01', month: '01', year: dates[dates.length - 1] ?? '----' };
    }
    const extraFrac = Math.min(0.999, clampedStep - dates.length);
    const t0 = Date.UTC(lastYear, 0, 1);
    const t1 = Date.UTC(lastYear, 11, 31);
    const d = new Date(Math.round(t0 + extraFrac * (t1 - t0)));
    return {
      day: String(d.getUTCDate()).padStart(2, '0'),
      month: String(d.getUTCMonth() + 1).padStart(2, '0'),
      year: String(d.getUTCFullYear()),
    };
  }

  const floatIdx = Math.max(0, Math.min(dates.length - 1, clampedStep - 1));
  const i0 = Math.floor(floatIdx);
  const i1 = Math.min(dates.length - 1, i0 + 1);
  const frac = floatIdx - i0;

  const y0 = extractYear(dates[i0]);
  const y1 = extractYear(dates[i1]);

  if (y0 === null || y1 === null) {
    return { day: '01', month: '01', year: dates[Math.round(floatIdx)] ?? '----' };
  }

  const t0 = Date.UTC(y0, 0, 1);
  const t1 = Date.UTC(y1, 0, 1);
  const d = new Date(Math.round(t0 + frac * (t1 - t0)));

  return {
    day: String(d.getUTCDate()).padStart(2, '0'),
    month: String(d.getUTCMonth() + 1).padStart(2, '0'),
    year: String(d.getUTCFullYear()),
  };
}

export const NavbarHUD = memo(function NavbarHUD({
  dataset,
  activeStep,
  hudFrameCallbackRef,
  isFinishing,
  isHidden,
  cameraMode,
  onCameraModeChange,
  onJumpToStep,
  onStepYear,
}: NavbarHUDProps) {
  const dates = dataset?.dates ?? [];
  const s1Series = dataset?.series[0];
  const s2Series = dataset?.series[1];
  const s1Name = shortIndicatorLabel(s1Series?.name ?? 'Ceny mieszkań');
  const s2Name = shortIndicatorLabel(s2Series?.name ?? 'Inflacja');
  const s1Unit = s1Series?.unit ?? '%';
  const s2Unit = s2Series?.unit ?? '%';
  const s1Color = s1Series?.color ?? '#E11D48';
  const s2Color = s2Series?.color ?? '#0EA5E9';

  // Only triggers a React render when P1 & P2 actually overtake each other!
  const [leaderId, setLeaderId] = useState<1 | 2>(1);
  const leaderIdRef = useRef<1 | 2>(1);

  // Direct DOM refs updated at native 240Hz — ZERO React re-renders & ZERO text stutter!
  const dayRef = useRef<HTMLSpanElement>(null);
  const monthRef = useRef<HTMLSpanElement>(null);
  const yearRef = useRef<HTMLSpanElement>(null);
  const p1ValRef = useRef<HTMLSpanElement>(null);
  const p1GapRef = useRef<HTMLSpanElement>(null);
  const p2ValRef = useRef<HTMLSpanElement>(null);
  const p2GapRef = useRef<HTMLSpanElement>(null);

  const lastDomRef = useRef({
    day: '',
    month: '',
    year: '',
    p1Val: '',
    p1Gap: '',
    p2Val: '',
    p2Gap: '',
  });

  useEffect(() => {
    hudFrameCallbackRef.current = (stepFloat, s1Interp, s2Interp, gap) => {
      const parts = computeClockParts(dates, stepFloat);
      const cache = lastDomRef.current;

      if (parts.day !== cache.day) {
        cache.day = parts.day;
        if (dayRef.current) dayRef.current.textContent = parts.day;
      }
      if (parts.month !== cache.month) {
        cache.month = parts.month;
        if (monthRef.current) monthRef.current.textContent = parts.month;
      }
      if (parts.year !== cache.year) {
        cache.year = parts.year;
        if (yearRef.current) yearRef.current.textContent = parts.year;
      }

      const nextLeader: 1 | 2 = s2Interp > s1Interp ? 2 : 1;
      if (nextLeader !== leaderIdRef.current) {
        leaderIdRef.current = nextLeader;
        setLeaderId(nextLeader);
      }

      const p1ValNum = nextLeader === 1 ? s1Interp : s2Interp;
      const p2ValNum = nextLeader === 1 ? s2Interp : s1Interp;
      const p1U = nextLeader === 1 ? s1Unit : s2Unit;
      const p2U = nextLeader === 1 ? s2Unit : s1Unit;
      const absGap = Math.abs(gap);
      const isTied = absGap < 0.05;

      const p1ValStr = `${formatPL(p1ValNum)}${p1U}`;
      const p2ValStr = `${formatPL(p2ValNum)}${p2U}`;
      const p1GapStr = isTied ? 'REMIS' : 'LIDER';
      const p2GapStr = isTied ? '0,0 p.p.' : `−${formatPL(absGap, 1)} p.p.`;

      if (p1ValStr !== cache.p1Val) {
        cache.p1Val = p1ValStr;
        if (p1ValRef.current) p1ValRef.current.textContent = p1ValStr;
      }
      if (p1GapStr !== cache.p1Gap) {
        cache.p1Gap = p1GapStr;
        if (p1GapRef.current) p1GapRef.current.textContent = p1GapStr;
      }
      if (p2ValStr !== cache.p2Val) {
        cache.p2Val = p2ValStr;
        if (p2ValRef.current) p2ValRef.current.textContent = p2ValStr;
      }
      if (p2GapStr !== cache.p2Gap) {
        cache.p2Gap = p2GapStr;
        if (p2GapRef.current) p2GapRef.current.textContent = p2GapStr;
      }
    };

    return () => {
      hudFrameCallbackRef.current = null;
    };
  }, [dates, hudFrameCallbackRef, s1Unit, s2Unit]);

  const isRacing = activeStep > 0 && !isFinishing;
  const initialDate = computeClockParts(dates, activeStep);

  const p1Info =
    leaderId === 1
      ? { name: s1Name, color: s1Color }
      : { name: s2Name, color: s2Color };
  const p2Info =
    leaderId === 1
      ? { name: s2Name, color: s2Color }
      : { name: s1Name, color: s1Color };

  return (
    <>
      {/* Top-Center F1 Race Clock (240Hz direct DOM updates, zero backdrop-blur WebGL stall) */}
      <div
        className={`pointer-events-none fixed top-3 left-1/2 z-40 -translate-x-1/2 transition-opacity duration-300 ${
          isHidden ? 'opacity-0' : 'opacity-100'
        }`}
      >
        <div className="flex flex-col items-center rounded-2xl border border-white/[0.12] bg-zinc-950/92 px-5 py-2 shadow-2xl">
          <div className="font-mono-tech flex items-center gap-1.5 text-[9px] font-semibold tracking-[0.22em] text-zinc-400 uppercase">
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                isFinishing
                  ? 'bg-zinc-100'
                  : isRacing
                  ? 'bg-rose-500'
                  : 'bg-amber-400'
              }`}
            />
            <span>
              {isFinishing
                ? 'META · CZAS WYŚCIGU'
                : activeStep === 0
                ? 'START · CZAS WYŚCIGU'
                : 'CZAS WYŚCIGU'}
            </span>
          </div>

          <div
            className="font-mono-tech mt-0.5 text-lg font-bold tracking-[0.14em] text-zinc-50 tabular-nums sm:text-xl"
            aria-label="Czas wyścigu (data danych)"
          >
            <span ref={dayRef} className="text-zinc-300">
              {initialDate.day}
            </span>
            <span className="text-zinc-600">.</span>
            <span ref={monthRef} className="text-zinc-300">
              {initialDate.month}
            </span>
            <span className="text-zinc-600">.</span>
            <span ref={yearRef} className="text-white">
              {initialDate.year}
            </span>
          </div>
        </div>
      </div>

      {/* Left-Side Compact Control Dock (Camera icons + Year selector only) */}
      <aside
        className={`fixed top-1/2 left-3 z-40 -translate-y-1/2 transition-opacity duration-300 ${
          isHidden ? 'pointer-events-none opacity-0' : 'pointer-events-auto opacity-100'
        }`}
      >
        <div className="flex flex-col items-center gap-2 rounded-2xl border border-white/[0.1] bg-zinc-950/92 p-1.5 shadow-2xl">
          {/* Compact Icon-Only Camera Switcher */}
          <div
            className="flex flex-col items-center gap-1"
            role="group"
            aria-label="Wybór kamery"
          >
            {CAMERA_MODES.map(({ id, label, Icon }) => {
              const active = cameraMode === id;
              return (
                <button
                  key={id}
                  type="button"
                  title={label}
                  aria-label={label}
                  aria-pressed={active}
                  onClick={() => onCameraModeChange(id)}
                  className={`flex h-7 w-7 items-center justify-center rounded-lg transition cursor-pointer ${
                    active
                      ? 'bg-zinc-100 text-zinc-950 shadow-sm'
                      : 'text-zinc-400 hover:bg-white/[0.08] hover:text-zinc-100'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                </button>
              );
            })}
          </div>

          {dates.length > 0 && (
            <>
              <div className="h-px w-6 bg-white/10" />

              {/* Compact Year Selector */}
              <div className="flex flex-col items-center gap-0.5">
                <div className="mb-0.5 flex items-center gap-0.5">
                  <button
                    type="button"
                    onClick={() => onStepYear(-1)}
                    title="Poprzedni rok (↑ / ←)"
                    aria-label="Poprzedni rok"
                    className="flex h-5 w-5 items-center justify-center rounded-md text-zinc-400 transition hover:bg-white/10 hover:text-zinc-100 cursor-pointer"
                  >
                    <ChevronUp className="h-3 w-3" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onStepYear(1)}
                    title="Następny rok (↓ / →)"
                    aria-label="Następny rok"
                    className="flex h-5 w-5 items-center justify-center rounded-md text-zinc-400 transition hover:bg-white/10 hover:text-zinc-100 cursor-pointer"
                  >
                    <ChevronDown className="h-3 w-3" />
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => onJumpToStep(0)}
                  title="Start (pola startowe)"
                  aria-label="Start (pola startowe)"
                  className={`flex h-6 w-full items-center justify-center rounded-lg transition cursor-pointer ${
                    activeStep === 0
                      ? 'bg-zinc-100 text-zinc-950'
                      : 'text-zinc-500 hover:bg-white/[0.08] hover:text-zinc-200'
                  }`}
                >
                  <Flag className="h-3 w-3" />
                </button>

                <div className="flex max-h-[52vh] flex-col items-center gap-0.5 overflow-y-auto">
                  {dates.map((d, idx) => {
                    const stepIdx = idx + 1;
                    const isCurrent = activeStep === stepIdx;
                    return (
                      <button
                        key={d}
                        type="button"
                        onClick={() => onJumpToStep(stepIdx)}
                        className={`font-mono-tech w-full rounded-lg px-1.5 py-0.5 text-center text-[10.5px] font-semibold tabular-nums transition cursor-pointer ${
                          isCurrent
                            ? 'bg-zinc-100 text-zinc-950'
                            : 'text-zinc-400 hover:bg-white/[0.08] hover:text-zinc-100'
                        }`}
                      >
                        {d}
                      </button>
                    );
                  })}
                </div>
              </div>
            </>
          )}
        </div>
      </aside>

      {/* Right-Side F1 Position Tower (P1 / P2 live standings — zero React re-render per frame!) */}
      {dates.length > 0 && (
        <aside
          aria-label="Klasyfikacja P1 i P2"
          className={`pointer-events-none fixed top-1/2 right-3 z-40 -translate-y-1/2 transition-opacity duration-300 ${
            isHidden ? 'opacity-0' : 'opacity-100'
          }`}
        >
          <div className="w-[186px] rounded-2xl border border-white/[0.1] bg-zinc-950/92 p-2 shadow-2xl">
            <div className="font-mono-tech mb-1.5 flex items-center justify-between px-1.5 text-[9px] font-semibold tracking-[0.2em] text-zinc-500 uppercase">
              <span>POZYCJE</span>
              <span>
                {activeStep === 0 ? 'GRID' : `OKR. ${activeStep}/${dates.length}`}
              </span>
            </div>

            <div className="flex flex-col gap-1.5">
              {/* P1 Row */}
              <div className="flex items-center gap-2 rounded-xl border border-white/15 bg-white/[0.07] px-2 py-1.5">
                <span className="font-mono-tech flex h-5 w-7 shrink-0 items-center justify-center rounded-md bg-zinc-100 text-[10.5px] font-bold text-zinc-950">
                  P1
                </span>
                <span
                  className="h-6 w-1 shrink-0 rounded-full"
                  style={{ backgroundColor: p1Info.color }}
                />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[11px] font-semibold leading-tight text-zinc-100">
                    {p1Info.name}
                  </div>
                  <div className="font-mono-tech mt-0.5 flex items-baseline justify-between gap-1 tabular-nums">
                    <span ref={p1ValRef} className="text-[11.5px] font-bold text-zinc-50">
                      —
                    </span>
                    <span ref={p1GapRef} className="text-[9.5px] text-zinc-400">
                      LIDER
                    </span>
                  </div>
                </div>
              </div>

              {/* P2 Row */}
              <div className="flex items-center gap-2 rounded-xl border border-white/[0.06] bg-zinc-900/75 px-2 py-1.5">
                <span className="font-mono-tech flex h-5 w-7 shrink-0 items-center justify-center rounded-md bg-white/[0.08] text-[10.5px] font-bold text-zinc-300">
                  P2
                </span>
                <span
                  className="h-6 w-1 shrink-0 rounded-full"
                  style={{ backgroundColor: p2Info.color }}
                />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[11px] font-semibold leading-tight text-zinc-100">
                    {p2Info.name}
                  </div>
                  <div className="font-mono-tech mt-0.5 flex items-baseline justify-between gap-1 tabular-nums">
                    <span ref={p2ValRef} className="text-[11.5px] font-bold text-zinc-50">
                      —
                    </span>
                    <span ref={p2GapRef} className="text-[9.5px] text-zinc-400">
                      —
                    </span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </aside>
      )}
    </>
  );
});
