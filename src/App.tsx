import {
  Component,
  type ErrorInfo,
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { CameraMode, DataSourceMode, MacroDataset } from './types/macro';
import { fetchEurostatDataset } from './data/eurostatApi';
import { importCsvString, importLocalDataFile, ImportValidationError } from './data/fileImporter';
import { computeAnalytics, filterDatasetByDateRange } from './data/analytics';
import { computeRaceTelemetry, easeInOutCubic } from './three/trackMath';
import { FULL_LAP_DURATION_MS, RaceScene } from './three/RaceScene';
import { NavbarHUD } from './components/NavbarHUD';
import { ScrollNarrativeOverlay } from './components/ScrollNarrativeOverlay';
import { AnalyticsDeck } from './components/AnalyticsDeck';

const PROBA_CSV_TEXT = `data,wskaznik,wartosc,jednostka
2023,Inflacja,10,%
2024,Inflacja,5,%
2025,Inflacja,4,%
2023,Bezrobocie,6,%
2024,Bezrobocie,,%
2025,Bezrobocie,5,%`;

const FINISH_COOLDOWN_MS = 2100; // ~2.1s calm checkered-flag cool-down before entering Pit-Stop

class WebGLErrorBoundary extends Component<
  { children: ReactNode },
  { hasError: boolean; message: string }
> {
  constructor(props: { children: ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }
  static getDerivedStateFromError(error: Error) {
    return { hasError: true, message: error.message };
  }
  componentDidCatch(_error: Error, _info: ErrorInfo) {
    // Handled gracefully with fallback backdrop
  }
  render() {
    if (this.state.hasError) {
      return (
        <div className="flex h-full w-full items-center justify-center bg-zinc-950 p-6 text-center">
          <div className="max-w-md rounded-2xl border border-white/10 bg-zinc-900 p-5 text-xs text-zinc-300">
            <strong className="font-display block text-sm text-zinc-50">
              Tryb zgodności (WebGL niedostępny)
            </strong>
            <p className="mt-1 text-zinc-400">
              Scena 3D wymaga akceleracji WebGL. Pełny dashboard analityczny, wykresy i import
              plików działają poniżej bez zmian.
            </p>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

export function App() {
  const [sourceMode, setSourceMode] = useState<DataSourceMode>('api');
  const [fullDataset, setFullDataset] = useState<MacroDataset | null>(null);
  const [isLoadingApi, setIsLoadingApi] = useState<boolean>(true);
  const [apiError, setApiError] = useState<string | null>(null);
  const [importError, setImportError] = useState<string | null>(null);

  const [startDate, setStartDate] = useState<string>('');
  const [endDate, setEndDate] = useState<string>('');
  const [cameraMode, setCameraMode] = useState<CameraMode>('chase');
  const [isAutopilot, setIsAutopilot] = useState<boolean>(false);

  // 1 Year = 1 Full Lap: 0 = Start Grid, 1..N = Lap/Year 1..N
  const [activeStep, setActiveStep] = useState<number>(0);
  const [displayStep, setDisplayStep] = useState<number>(0);
  const activeStepRef = useRef<number>(0);
  const stepFloatRef = useRef<number>(0);
  const isRacingLapRef = useRef<boolean>(false);
  const gridResetTriggerRef = useRef<number>(0);

  const [isFinishing, setIsFinishing] = useState<boolean>(false);
  const [finishProgress, setFinishProgress] = useState<number>(0);
  const isFinishingRef = useRef<boolean>(false);
  const [isInDashboard, setIsInDashboard] = useState<boolean>(false);

  // Animation & strict 1-step-per-gesture scroll lock refs
  const stepAnimRafRef = useRef<number>(0);
  const finishAnimRafRef = useRef<number>(0);
  const pageScrollRafRef = useRef<number>(0);
  const isPageScrollingRef = useRef<boolean>(false);
  const lockUntilRef = useRef<number>(0);
  const lastWheelTsRef = useRef<number>(0);
  const prevWheelAbsRef = useRef<number>(0);

  const applyDataset = useCallback((ds: MacroDataset) => {
    setFullDataset(ds);
    if (ds.dates.length > 0) {
      setStartDate(ds.dates[0]);
      setEndDate(ds.dates[ds.dates.length - 1]);
    } else {
      setStartDate('');
      setEndDate('');
    }
  }, []);

  const loadFromEurostatApi = useCallback(async () => {
    setSourceMode('api');
    setIsLoadingApi(true);
    setApiError(null);
    setImportError(null);

    try {
      const ds = await fetchEurostatDataset();
      applyDataset(ds);
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Nieznany błąd podczas łączenia z serwerem Eurostat API.';
      setApiError(msg);
    } finally {
      setIsLoadingApi(false);
    }
  }, [applyDataset]);

  useEffect(() => {
    void loadFromEurostatApi();
  }, [loadFromEurostatApi]);

  const handleSelectFile = useCallback(
    async (file: File) => {
      setImportError(null);
      setApiError(null);
      try {
        const ds = await importLocalDataFile(file);
        setSourceMode('file');
        setIsLoadingApi(false);
        applyDataset(ds);
      } catch (err) {
        if (err instanceof ImportValidationError || err instanceof Error) {
          setImportError(err.message);
        } else {
          setImportError('Nie udało się odczytać wybranego pliku.');
        }
      }
    },
    [applyDataset]
  );

  const handleLoadProbaFixture = useCallback(() => {
    setImportError(null);
    setApiError(null);
    const ds = importCsvString(PROBA_CSV_TEXT, 'Próbka testowa: proba.csv');
    setSourceMode('file');
    setIsLoadingApi(false);
    applyDataset(ds);
  }, [applyDataset]);

  const filteredDataset = useMemo(() => {
    if (!fullDataset) return null;
    if (!startDate || !endDate) return fullDataset;
    return filterDatasetByDateRange(fullDataset, startDate, endDate);
  }, [fullDataset, startDate, endDate]);

  const analytics = useMemo(() => {
    if (!filteredDataset) return null;
    return computeAnalytics(filteredDataset);
  }, [filteredDataset]);

  const totalYears = filteredDataset?.dates.length ?? 0;

  // Keep activeStep & displayStep clamped whenever year filter or dataset changes
  useEffect(() => {
    if (activeStepRef.current > totalYears) {
      activeStepRef.current = totalYears;
      stepFloatRef.current = totalYears;
      isRacingLapRef.current = false;
      setActiveStep(totalYears);
      setDisplayStep(totalYears);
    }
  }, [totalYears]);

  /**
   * True document Y coordinate of #pit-stop-dashboard (safe even inside position:relative wrappers!).
   */
  const getPitStopScrollTop = useCallback(() => {
    const el = document.getElementById('pit-stop-dashboard');
    if (!el) return window.innerHeight;
    return Math.round(el.getBoundingClientRect().top + window.scrollY);
  }, []);

  // Smoothly animate window scroll between the 3D Race Stage (y = 0) and #pit-stop-dashboard
  const animatePageScrollTo = useCallback((targetY: number, durationMs = 1150, onDone?: () => void) => {
    if (pageScrollRafRef.current) {
      cancelAnimationFrame(pageScrollRafRef.current);
      pageScrollRafRef.current = 0;
    }
    const maxDoc = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
    const clampedTarget = Math.min(maxDoc, Math.max(0, targetY));
    const startY = window.scrollY;
    const distance = clampedTarget - startY;

    if (Math.abs(distance) < 2) {
      window.scrollTo(0, clampedTarget);
      onDone?.();
      return;
    }

    const startTime = performance.now();
    isPageScrollingRef.current = true;
    lockUntilRef.current = startTime + durationMs + 180;

    const tick = (now: number) => {
      const t = Math.min(1, (now - startTime) / durationMs);
      window.scrollTo(0, startY + distance * easeInOutCubic(t));
      if (t < 1) {
        pageScrollRafRef.current = requestAnimationFrame(tick);
      } else {
        pageScrollRafRef.current = 0;
        isPageScrollingRef.current = false;
        onDone?.();
      }
    };
    pageScrollRafRef.current = requestAnimationFrame(tick);
  }, []);

  /**
   * Graceful ~2.1s Checkered-Flag Victory Cool-Down after the final year (e.g. 2025):
   * Marshals wave checkered flags, crowd cheers & flashes cameras, camera widens into a heroic shot
   * for ~2.1s, then the page glides calmly (1.25s) down into #pit-stop-dashboard.
   */
  const triggerFinishAndEnterDashboard = useCallback(() => {
    if (finishAnimRafRef.current) {
      cancelAnimationFrame(finishAnimRafRef.current);
      finishAnimRafRef.current = 0;
    }
    if (stepAnimRafRef.current) {
      cancelAnimationFrame(stepAnimRafRef.current);
      stepAnimRafRef.current = 0;
    }

    const startTime = performance.now();
    isRacingLapRef.current = false;
    isPageScrollingRef.current = true;
    lockUntilRef.current = startTime + FINISH_COOLDOWN_MS + 1350;
    isFinishingRef.current = true;
    setIsFinishing(true);
    setFinishProgress(0);

    let lastSync = startTime;
    const tickFinish = (now: number) => {
      const t = Math.min(1, (now - startTime) / FINISH_COOLDOWN_MS);
      if (t < 1) {
        if (now - lastSync >= 28) {
          lastSync = now;
          setFinishProgress(t);
        }
        finishAnimRafRef.current = requestAnimationFrame(tickFinish);
      } else {
        finishAnimRafRef.current = 0;
        setFinishProgress(1);
        const targetY = getPitStopScrollTop();
        animatePageScrollTo(targetY, 1250, () => {
          isFinishingRef.current = false;
          setIsFinishing(false);
          setFinishProgress(0);
        });
      }
    };

    finishAnimRafRef.current = requestAnimationFrame(tickFinish);
  }, [animatePageScrollTo, getPitStopScrollTop]);

  /**
   * Pure Linear 1-Year = 1-Full-Lap Transition (NO artificial speed ease-in-out!).
   * Cars run 1 full lap around the ~485m Grand Prix circuit at steady constant F1 race speed
   * while displayed telemetry values, delta, car labels & progress bar interpolate smoothly in 1:1 lockstep.
   */
  const animateToStep = useCallback(
    (targetStepRaw: number, durationOverrideMs?: number) => {
      const targetStep = Math.max(0, Math.min(totalYears, Math.round(targetStepRaw)));

      if (finishAnimRafRef.current) {
        cancelAnimationFrame(finishAnimRafRef.current);
        finishAnimRafRef.current = 0;
      }
      if (stepAnimRafRef.current) {
        cancelAnimationFrame(stepAnimRafRef.current);
        stepAnimRafRef.current = 0;
      }

      isFinishingRef.current = false;
      setIsFinishing(false);
      setFinishProgress(0);

      const startVal = stepFloatRef.current;
      const delta = targetStep - startVal;
      activeStepRef.current = targetStep;
      setActiveStep(targetStep);

      // Returning explicitly to Start Grid resets cars cleanly onto the starting boxes
      if (targetStep === 0) {
        isRacingLapRef.current = false;
        stepFloatRef.current = 0;
        setDisplayStep(0);
        gridResetTriggerRef.current += 1;
        return;
      }

      if (Math.abs(delta) < 0.001) {
        stepFloatRef.current = targetStep;
        isRacingLapRef.current = false;
        setDisplayStep(targetStep);
        return;
      }

      const durationMs = durationOverrideMs ?? FULL_LAP_DURATION_MS;
      const startTime = performance.now();
      let lastHudSync = startTime;
      isRacingLapRef.current = true;
      // Lock wheel gestures so a hard flick can NEVER skip multiple years
      lockUntilRef.current = startTime + Math.min(durationMs, 1600);

      const tick = (now: number) => {
        const elapsed = now - startTime;
        const t = Math.min(1, elapsed / durationMs);
        // Pure linear progression synced 1:1 with the constant-speed full lap
        const nextVal = startVal + delta * t;
        stepFloatRef.current = nextVal;

        if (t < 1) {
          if (now - lastHudSync >= 24) {
            lastHudSync = now;
            setDisplayStep(nextVal);
          }
          stepAnimRafRef.current = requestAnimationFrame(tick);
        } else {
          stepFloatRef.current = targetStep;
          isRacingLapRef.current = false;
          stepAnimRafRef.current = 0;
          setDisplayStep(targetStep);
        }
      };

      stepAnimRafRef.current = requestAnimationFrame(tick);
    },
    [totalYears]
  );

  const handleJumpToDashboard = useCallback(() => {
    setIsAutopilot(false);
    // If user is on the final year inside the 3D stage, play the calm ~2.1s checkered cool-down!
    if (window.scrollY <= 12 && totalYears > 0 && activeStepRef.current >= totalYears) {
      triggerFinishAndEnterDashboard();
    } else {
      animatePageScrollTo(getPitStopScrollTop(), 1050);
    }
  }, [animatePageScrollTo, getPitStopScrollTop, totalYears, triggerFinishAndEnterDashboard]);

  const handleReturnToTrack = useCallback(() => {
    setIsAutopilot(false);
    if (finishAnimRafRef.current) {
      cancelAnimationFrame(finishAnimRafRef.current);
      finishAnimRafRef.current = 0;
    }
    isFinishingRef.current = false;
    setIsFinishing(false);
    setFinishProgress(0);
    animatePageScrollTo(0, 860);
  }, [animatePageScrollTo]);

  const handleJumpToStep = useCallback(
    (step: number) => {
      setIsAutopilot(false);
      if (window.scrollY > 10) {
        animatePageScrollTo(0, 720);
      }
      animateToStep(step);
    },
    [animatePageScrollTo, animateToStep]
  );

  const handleStepYear = useCallback(
    (delta: -1 | 1) => {
      if (totalYears === 0) return;
      setIsAutopilot(false);
      const current = activeStepRef.current;
      if (delta > 0) {
        if (current >= totalYears) {
          triggerFinishAndEnterDashboard();
        } else {
          animateToStep(current + 1);
        }
      } else if (current > 0) {
        animateToStep(current - 1);
      }
    },
    [animateToStep, totalYears, triggerFinishAndEnterDashboard]
  );

  // Track whether viewport has scrolled down into Pit-Stop dashboard
  useEffect(() => {
    const onScroll = () => {
      setIsInDashboard(window.scrollY > window.innerHeight * 0.42);
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    onScroll();
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  // Strict 1-step-per-gesture Wheel + Touch + Keyboard handler
  useEffect(() => {
    let touchStartY = 0;

    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey) return;
      const now = performance.now();
      const absDelta = Math.abs(e.deltaY);
      const dir: -1 | 1 = e.deltaY > 0 ? 1 : -1;

      const pitTop = getPitStopScrollTop();
      const inRaceStage = window.scrollY <= 12;

      // Case A: Inside the 3D Race Stage -> STRICTLY 1 year (1 lap) per scroll gesture
      if (inRaceStage) {
        e.preventDefault();

        if (isPageScrollingRef.current || now < lockUntilRef.current) {
          lastWheelTsRef.current = now;
          prevWheelAbsRef.current = absDelta;
          return;
        }

        // Ignore decaying trackpad inertia tail from the same gesture
        const timeSinceLast = now - lastWheelTsRef.current;
        const isDecayingTail = timeSinceLast < 200 && absDelta <= prevWheelAbsRef.current + 4;
        lastWheelTsRef.current = now;
        prevWheelAbsRef.current = absDelta;

        if (absDelta < 6 || isDecayingTail) {
          return;
        }

        if (totalYears === 0) return;

        setIsAutopilot(false);
        const cur = activeStepRef.current;

        if (dir > 0) {
          if (cur < totalYears) {
            animateToStep(cur + 1);
          } else {
            // Post-2025 Calm 2.1s Checkered Cool-Down -> Pit-Stop Dashboard!
            triggerFinishAndEnterDashboard();
          }
        } else if (cur > 0) {
          animateToStep(cur - 1);
        }
        return;
      }

      // Case B: Inside Pit-Stop Dashboard -> normal native scroll,
      // scrolling UP right at the top boundary returns smoothly to the 3D track!
      if (dir < 0 && window.scrollY <= pitTop + 20) {
        e.preventDefault();
        if (isPageScrollingRef.current || now < lockUntilRef.current) {
          lastWheelTsRef.current = now;
          prevWheelAbsRef.current = absDelta;
          return;
        }
        lastWheelTsRef.current = now;
        prevWheelAbsRef.current = absDelta;
        if (absDelta < 6) return;

        animatePageScrollTo(0, 860);
      }
    };

    const onTouchStart = (e: TouchEvent) => {
      touchStartY = e.touches[0]?.clientY ?? 0;
    };

    const onTouchEnd = (e: TouchEvent) => {
      if (window.scrollY > 12) return;
      const endY = e.changedTouches[0]?.clientY ?? touchStartY;
      const diff = touchStartY - endY;
      if (Math.abs(diff) < 42 || isPageScrollingRef.current || performance.now() < lockUntilRef.current) {
        return;
      }

      setIsAutopilot(false);
      if (diff > 0) {
        handleStepYear(1);
      } else {
        handleStepYear(-1);
      }
    };

    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'SELECT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable)
      ) {
        return;
      }
      if (window.scrollY > 12) return;

      if (e.key === 'ArrowRight' || e.key === 'ArrowDown' || e.key === 'PageDown') {
        e.preventDefault();
        if (!isPageScrollingRef.current) handleStepYear(1);
      } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp' || e.key === 'PageUp') {
        e.preventDefault();
        if (!isPageScrollingRef.current) handleStepYear(-1);
      }
    };

    window.addEventListener('wheel', onWheel, { passive: false });
    window.addEventListener('touchstart', onTouchStart, { passive: true });
    window.addEventListener('touchend', onTouchEnd, { passive: true });
    window.addEventListener('keydown', onKeyDown);

    return () => {
      window.removeEventListener('wheel', onWheel);
      window.removeEventListener('touchstart', onTouchStart);
      window.removeEventListener('touchend', onTouchEnd);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [
    animatePageScrollTo,
    animateToStep,
    getPitStopScrollTop,
    handleStepYear,
    totalYears,
    triggerFinishAndEnterDashboard,
  ]);

  // Continuous Grand Prix Autopilot: 1 uninterrupted full lap per year, then 2.1s checkered cool-down into Pit-Stop!
  useEffect(() => {
    if (!isAutopilot) return;
    if (totalYears === 0) {
      setIsAutopilot(false);
      return;
    }

    if (window.scrollY > 10) {
      animatePageScrollTo(0, 620);
    }

    let timerId = 0;
    const scheduleNext = () => {
      const next = activeStepRef.current + 1;
      if (next > totalYears) {
        setIsAutopilot(false);
        triggerFinishAndEnterDashboard();
        return;
      }
      animateToStep(next, FULL_LAP_DURATION_MS);
      timerId = window.setTimeout(scheduleNext, FULL_LAP_DURATION_MS);
    };

    timerId = window.setTimeout(scheduleNext, 160);

    return () => {
      window.clearTimeout(timerId);
    };
  }, [animatePageScrollTo, animateToStep, isAutopilot, totalYears, triggerFinishAndEnterDashboard]);

  const handleToggleAutopilot = useCallback(() => {
    setIsAutopilot((prev) => {
      if (!prev && activeStepRef.current >= totalYears) {
        animateToStep(0);
      }
      return !prev;
    });
  }, [animateToStep, totalYears]);

  const handleResetRange = useCallback(() => {
    if (!fullDataset || fullDataset.dates.length === 0) return;
    setStartDate(fullDataset.dates[0]);
    setEndDate(fullDataset.dates[fullDataset.dates.length - 1]);
  }, [fullDataset]);

  useEffect(() => {
    return () => {
      if (stepAnimRafRef.current) cancelAnimationFrame(stepAnimRafRef.current);
      if (finishAnimRafRef.current) cancelAnimationFrame(finishAnimRafRef.current);
      if (pageScrollRafRef.current) cancelAnimationFrame(pageScrollRafRef.current);
    };
  }, []);

  const targetTelemetry = useMemo(
    () => computeRaceTelemetry(filteredDataset, activeStep),
    [filteredDataset, activeStep]
  );

  const liveTelemetry = useMemo(
    () => computeRaceTelemetry(filteredDataset, displayStep),
    [filteredDataset, displayStep]
  );

  const isSettled = Math.abs(displayStep - activeStep) < 0.015;

  return (
    <div className="relative min-h-screen bg-[#09090B] text-zinc-100">
      {/* Top Broadcast HUD Navigation */}
      <NavbarHUD
        sourceMode={sourceMode}
        cameraMode={cameraMode}
        isAutopilot={isAutopilot}
        isInDashboard={isInDashboard}
        onToggleAutopilot={handleToggleAutopilot}
        onCameraModeChange={setCameraMode}
        onReturnToTrack={handleReturnToTrack}
        onJumpToDashboard={handleJumpToDashboard}
      />

      {/* Full-Viewport 100vh 3D Grand Prix Stage (1 Year = 1 Full Lap + ~1,400 Spectators) */}
      <section id="race-stage" className="relative h-screen w-full overflow-hidden bg-[#060910]">
        <div className="absolute inset-0 z-10">
          <WebGLErrorBoundary>
            <RaceScene
              dataset={filteredDataset}
              stepFloatRef={stepFloatRef}
              isRacingLapRef={isRacingLapRef}
              isFinishingRef={isFinishingRef}
              gridResetTriggerRef={gridResetTriggerRef}
              cameraMode={cameraMode}
              activeStep={activeStep}
              targetTelemetry={targetTelemetry}
              liveTelemetry={liveTelemetry}
              isSettled={isSettled}
              isFinishing={isFinishing}
            />
          </WebGLErrorBoundary>
        </div>

        <ScrollNarrativeOverlay
          dataset={filteredDataset}
          targetTelemetry={targetTelemetry}
          liveTelemetry={liveTelemetry}
          activeStep={activeStep}
          displayStep={displayStep}
          isSettled={isSettled}
          isFinishing={isFinishing}
          finishProgress={finishProgress}
          isHidden={isInDashboard}
          onJumpToStep={handleJumpToStep}
          onStepYear={handleStepYear}
          onJumpToDashboard={handleJumpToDashboard}
        />
      </section>

      {/* Pit-Stop Analytical Dashboard (Normal Native Scrolling Once Entered) */}
      <div className="relative z-30 border-t border-white/[0.06] bg-[#09090B]">
        <AnalyticsDeck
          fullDataset={fullDataset}
          filteredDataset={filteredDataset}
          analytics={analytics}
          sourceMode={sourceMode}
          isLoadingApi={isLoadingApi}
          apiError={apiError}
          importError={importError}
          startDate={startDate}
          endDate={endDate}
          onStartDateChange={setStartDate}
          onEndDateChange={setEndDate}
          onResetRange={handleResetRange}
          onSelectFile={handleSelectFile}
          onLoadProbaFixture={handleLoadProbaFixture}
          onSwitchToApi={loadFromEurostatApi}
          onRetryApi={loadFromEurostatApi}
        />
      </div>
    </div>
  );
}

export default App;
