import * as THREE from 'three';
import type { MacroDataset, RaceTelemetry } from '../types/macro';

export interface TrackSample {
  position: THREE.Vector3;
  tangent: THREE.Vector3;
  right: THREE.Vector3;
  up: THREE.Vector3;
  curvature: number;
}

/**
 * Wraps any track parameter u seamlessly into [0, 1) for a closed-loop circuit.
 */
export function wrapU(u: number): number {
  return ((u % 1) + 1) % 1;
}

/**
 * Tight, flowing ~485m closed-loop Night Grand Prix street circuit:
 * - Fast 110m main start/finish straight alongside the Pit Complex & Main Grandstands
 * - Sweeping Turn 1-2 right-hander with gentle elevation climb
 * - High-speed stadium S-curves on the back straight
 * - Wide sweeping final corner feeding straight back onto the start/finish line
 *
 * Designed so 1 Year = 1 Full Lap (~3.6s at natural racing pace) with >100m clearance
 * across the infield for packed grandstands, pit garages, and spectators.
 */
export function createGrandPrixCurve(): THREE.CatmullRomCurve3 {
  const controlPoints = [
    // Main Start/Finish Straight (West side, heading -Z)
    new THREE.Vector3(0, 0, 56),
    new THREE.Vector3(0, 0, 0),
    new THREE.Vector3(0, 0.15, -56),
    // Sweeping Turn 1-2 Right-Hander (North)
    new THREE.Vector3(24, 0.9, -98),
    new THREE.Vector3(74, 1.5, -104),
    // Back Stadium S-Curves (East side, heading +Z)
    new THREE.Vector3(114, 1.2, -68),
    new THREE.Vector3(118, 0.7, -14),
    new THREE.Vector3(104, 0.6, 36),
    new THREE.Vector3(112, 1.1, 78),
    // Fast Final Corner back onto Main Straight (South)
    new THREE.Vector3(72, 0.7, 108),
    new THREE.Vector3(22, 0.2, 96),
  ];

  return new THREE.CatmullRomCurve3(controlPoints, true, 'catmullrom', 0.48);
}

const WORLD_UP = new THREE.Vector3(0, 1, 0);
const _tPrev = new THREE.Vector3();
const _tNext = new THREE.Vector3();
const _deltaT = new THREE.Vector3();

export function createTrackSample(): TrackSample {
  return {
    position: new THREE.Vector3(),
    tangent: new THREE.Vector3(0, 0, -1),
    right: new THREE.Vector3(1, 0, 0),
    up: new THREE.Vector3(0, 1, 0),
    curvature: 0,
  };
}

/**
 * Zero-allocation track sampler for hot 240Hz useFrame loops.
 */
export function sampleTrackInto(
  curve: THREE.CatmullRomCurve3,
  uRaw: number,
  out: TrackSample
): TrackSample {
  const u = wrapU(uRaw);
  curve.getPointAt(u, out.position);
  curve.getTangentAt(u, out.tangent).normalize();
  out.right.crossVectors(out.tangent, WORLD_UP).normalize();
  out.up.crossVectors(out.right, out.tangent).normalize();

  const eps = 0.006;
  curve.getTangentAt(wrapU(u - eps), _tPrev);
  curve.getTangentAt(wrapU(u + eps), _tNext);
  _deltaT.subVectors(_tNext, _tPrev);
  out.curvature = THREE.MathUtils.clamp(_deltaT.dot(out.right) * 8.5, -1.0, 1.0);

  return out;
}

export function sampleTrack(curve: THREE.CatmullRomCurve3, uRaw: number): TrackSample {
  return sampleTrackInto(curve, uRaw, createTrackSample());
}

export const GRID_U = 0.025;
export const START_GANTRY_U = 0.095;

/**
 * Pure cubic ease-in-out curve (used exclusively for smooth page scroll glide into Pit-Stop).
 */
export function easeInOutCubic(t: number): number {
  const x = THREE.MathUtils.clamp(t, 0, 1);
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
}

export interface RaceScalars {
  s1Interp: number;
  s2Interp: number;
  gap: number;
}

function sampleSeriesScalar(
  points: Array<{ value: number | null }>,
  floatIdx: number
): number {
  const len = points.length;
  if (len === 0) return 0;

  const i0 = THREE.MathUtils.clamp(Math.floor(floatIdx), 0, len - 1);
  const i1 = THREE.MathUtils.clamp(i0 + 1, 0, len - 1);
  const frac = THREE.MathUtils.clamp(floatIdx - i0, 0, 1);

  let v0 = points[i0].value;
  if (v0 === null) {
    for (let k = i0 - 1; k >= 0; k--) {
      if (points[k].value !== null) {
        v0 = points[k].value;
        break;
      }
    }
    if (v0 === null) {
      for (let k = i0 + 1; k < len; k++) {
        if (points[k].value !== null) {
          v0 = points[k].value;
          break;
        }
      }
    }
  }

  let v1 = points[i1].value;
  if (v1 === null) v1 = v0;

  const n0 = v0 ?? 0;
  const n1 = v1 ?? n0;
  return n0 + (n1 - n0) * frac;
}

/**
 * Zero-allocation scalar telemetry lookup for 240Hz useFrame loops.
 */
export function computeRaceScalarsInto(
  dataset: MacroDataset | null,
  stepFloat: number,
  out: RaceScalars
): RaceScalars {
  const s1 = dataset?.series[0];
  const s2 = dataset?.series[1];
  const len = dataset?.dates.length ?? 0;
  if (!dataset || !s1 || len === 0) {
    out.s1Interp = 0;
    out.s2Interp = 0;
    out.gap = 0;
    return out;
  }
  const clampedStep = THREE.MathUtils.clamp(stepFloat, 0, len);
  const floatIdx = THREE.MathUtils.clamp(clampedStep - 1, 0, len - 1);
  out.s1Interp = sampleSeriesScalar(s1.points, floatIdx);
  out.s2Interp = s2 ? sampleSeriesScalar(s2.points, floatIdx) : 0;
  out.gap = out.s1Interp - out.s2Interp;
  return out;
}

function interpolateSeriesValue(
  points: Array<{ value: number | null }>,
  floatIdx: number
): { interp: number; exact: number | null; accel: number } {
  if (points.length === 0) return { interp: 0, exact: null, accel: 0 };

  const nearestIdx = THREE.MathUtils.clamp(Math.round(floatIdx), 0, points.length - 1);
  const exact = points[nearestIdx]?.value ?? null;

  const filled = points.map((p) => p.value);
  let lastValid = filled.find((v): v is number => v !== null) ?? 0;
  for (let i = 0; i < filled.length; i++) {
    if (filled[i] !== null) lastValid = filled[i] as number;
    else filled[i] = lastValid;
  }

  const i0 = THREE.MathUtils.clamp(Math.floor(floatIdx), 0, filled.length - 1);
  const i1 = THREE.MathUtils.clamp(i0 + 1, 0, filled.length - 1);
  const frac = THREE.MathUtils.clamp(floatIdx - i0, 0, 1);
  const v0 = filled[i0] as number;
  const v1 = filled[i1] as number;
  const interp = THREE.MathUtils.lerp(v0, v1, frac);

  const prevIdx = Math.max(0, nearestIdx - 1);
  const prevVal = (filled[prevIdx] as number) ?? interp;
  const accel = interp - prevVal;

  return { interp, exact, accel };
}

/**
 * Computes live telemetry from the active dataset and continuous stepFloat (0 = grid, 1..N = years).
 */
export function computeRaceTelemetry(dataset: MacroDataset | null, stepFloat: number): RaceTelemetry {
  const s1 = dataset?.series[0];
  const s2 = dataset?.series[1];
  const dates = dataset?.dates ?? [];
  const maxStep = Math.max(1, dates.length);
  const clampedStep = THREE.MathUtils.clamp(stepFloat, 0, dates.length);
  const progress = dates.length > 0 ? clampedStep / maxStep : 0;

  if (!dataset || !s1 || dates.length === 0) {
    return {
      progress: 0,
      step: 0,
      yearIndex: 0,
      currentDate: '—',
      s1Name: 'Ceny mieszkań (HPI)',
      s2Name: 'Inflacja (HICP)',
      s1Unit: '%',
      s2Unit: '%',
      s1Value: null,
      s2Value: null,
      s1Interp: 0,
      s2Interp: 0,
      s1Accel: 0,
      s2Accel: 0,
      leader: 0,
      gap: 0,
      phase: 'grid',
    };
  }

  const floatIdx = THREE.MathUtils.clamp(clampedStep - 1, 0, dates.length - 1);
  const yearIndex = THREE.MathUtils.clamp(Math.round(floatIdx), 0, dates.length - 1);
  const discreteStep = Math.round(clampedStep);

  const r1 = interpolateSeriesValue(s1.points, floatIdx);
  const r2 = s2 ? interpolateSeriesValue(s2.points, floatIdx) : { interp: 0, exact: null, accel: 0 };

  const gap = r1.interp - r2.interp;
  const leader: 1 | 2 | 0 = Math.abs(gap) < 0.15 ? 0 : gap > 0 ? 1 : 2;

  let phase: RaceTelemetry['phase'] = 'race';
  if (clampedStep < 0.5) phase = 'grid';
  else if (Math.max(r1.interp, r2.interp) >= 10 || Math.abs(gap) >= 7) phase = 'surge';

  return {
    progress,
    step: discreteStep,
    yearIndex,
    currentDate: dates[yearIndex] ?? '—',
    s1Name: s1.name,
    s2Name: s2?.name ?? 'Seria 2',
    s1Unit: s1.unit,
    s2Unit: s2?.unit ?? '%',
    s1Value: r1.exact,
    s2Value: r2.exact,
    s1Interp: r1.interp,
    s2Interp: r2.interp,
    s1Accel: r1.accel,
    s2Accel: r2.accel,
    leader,
    gap,
    phase,
  };
}
