import { BarChart3, Camera, Database, FileSpreadsheet, Flag, Pause, Play } from 'lucide-react';
import type { CameraMode, DataSourceMode } from '../types/macro';

interface NavbarHUDProps {
  sourceMode: DataSourceMode;
  cameraMode: CameraMode;
  isAutopilot: boolean;
  isInDashboard: boolean;
  onToggleAutopilot: () => void;
  onCameraModeChange: (mode: CameraMode) => void;
  onReturnToTrack: () => void;
  onJumpToDashboard: () => void;
}

const CAMERA_MODES: Array<{ id: CameraMode; label: string }> = [
  { id: 'chase', label: 'Pościgowa' },
  { id: 'drone', label: 'Helikopter' },
  { id: 'bumper', label: 'Onboard' },
];

export function NavbarHUD({
  sourceMode,
  cameraMode,
  isAutopilot,
  isInDashboard,
  onToggleAutopilot,
  onCameraModeChange,
  onReturnToTrack,
  onJumpToDashboard,
}: NavbarHUDProps) {
  return (
    <header className="pointer-events-none fixed top-0 right-0 left-0 z-40 px-4 pt-3 sm:px-6">
      <div className="pointer-events-auto mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/[0.08] bg-zinc-950/80 px-4 py-2.5 backdrop-blur-xl shadow-2xl">
        {/* Brand */}
        <button
          type="button"
          onClick={onReturnToTrack}
          className="flex items-center gap-2.5 text-left cursor-pointer"
        >
          <span className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/10 bg-zinc-900 text-zinc-100">
            <Flag className="h-4 w-4" />
          </span>
          <div>
            <div className="font-display text-sm font-bold tracking-wider text-zinc-50">
              GRAND PRIX PORTFELA
            </div>
            <div className="font-mono-tech flex items-center gap-1.5 text-[10px] text-zinc-400">
              {sourceMode === 'api' ? (
                <>
                  <Database className="h-2.5 w-2.5 text-zinc-300" />
                  <span>EUROSTAT API · NA ŻYWO</span>
                </>
              ) : (
                <>
                  <FileSpreadsheet className="h-2.5 w-2.5 text-zinc-300" />
                  <span>TRYB PLIKU LOKALNEGO</span>
                </>
              )}
            </div>
          </div>
        </button>

        {/* Camera Mode Switcher (3 realistic broadcast angles, Orbit removed) */}
        <div className="flex items-center gap-1 rounded-xl border border-white/[0.08] bg-zinc-900/80 p-1">
          <span className="hidden items-center gap-1 px-2 text-[10px] font-semibold tracking-wider text-zinc-400 uppercase md:inline-flex">
            <Camera className="h-3 w-3" />
            Kamera
          </span>
          {CAMERA_MODES.map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => onCameraModeChange(m.id)}
              className={`font-mono-tech rounded-lg px-2.5 py-1 text-[11px] font-semibold transition cursor-pointer ${
                cameraMode === m.id
                  ? 'bg-zinc-100 text-zinc-950 shadow-sm'
                  : 'text-zinc-400 hover:bg-white/[0.06] hover:text-zinc-100'
              }`}
            >
              {m.label}
            </button>
          ))}
        </div>

        {/* Actions */}
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onToggleAutopilot}
            className={`font-mono-tech inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-[11px] font-semibold transition cursor-pointer ${
              isAutopilot
                ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-200'
                : 'border-white/10 bg-zinc-900 text-zinc-200 hover:border-white/20 hover:bg-zinc-800'
            }`}
          >
            {isAutopilot ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
            {isAutopilot ? 'Stop' : 'Autopilot'}
          </button>

          {isInDashboard ? (
            <button
              type="button"
              onClick={onReturnToTrack}
              className="inline-flex items-center gap-1.5 rounded-xl bg-zinc-100 px-3.5 py-1.5 text-xs font-bold text-zinc-950 transition hover:bg-white cursor-pointer"
            >
              <Flag className="h-3.5 w-3.5" />
              Powrót na tor 3D
            </button>
          ) : (
            <button
              type="button"
              onClick={onJumpToDashboard}
              className="inline-flex items-center gap-1.5 rounded-xl bg-zinc-100 px-3.5 py-1.5 text-xs font-bold text-zinc-950 transition hover:bg-white cursor-pointer"
            >
              <BarChart3 className="h-3.5 w-3.5" />
              Pit-Stop · Wykresy &amp; Plik
            </button>
          )}
        </div>
      </div>
    </header>
  );
}
