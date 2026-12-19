import { memo, useEffect, useMemo, useRef } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { Environment, Lightformer } from '@react-three/drei';
import * as THREE from 'three';
import type { CameraMode, MacroDataset, RaceTelemetry } from '../types/macro';
import { F1CarModel } from './F1CarModel';
import { type ActiveGateDisplay, TrackEnvironment } from './TrackEnvironment';
import { RaceEffects } from './RaceEffects';
import {
  computeRaceScalarsInto,
  createGrandPrixCurve,
  createTrackSample,
  GRID_U,
  sampleTrackInto,
  START_GANTRY_U,
  wrapU,
} from './trackMath';
import { formatPL } from '../data/analytics';

export const FULL_LAP_DURATION_MS = 6500; // 1 Full Lap = 1 Full Year (~6.5s smooth F1 circuit pace)
const RACE_LAP_SPEED = 1000 / FULL_LAP_DURATION_MS;
const FINISH_COOLDOWN_SPEED = 0.11;

/**
 * Flicker-free GPU-billboarded sprite tag drawn synchronously onto a high-res CanvasTexture.
 * Mounted inside each car group so it shares the car's exact transform matrix with zero lag,
 * zero troika Web Worker blink, and zero outline Z-fighting.
 */
const CarTagSprite = memo(function CarTagSprite({
  text,
  accentColor,
}: {
  text: string;
  accentColor: string;
}) {
  const { canvas, texture } = useMemo(() => {
    const c = document.createElement('canvas');
    c.width = 512;
    c.height = 96;
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.minFilter = THREE.LinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.generateMipmaps = false;
    return { canvas: c, texture: tex };
  }, []);

  useEffect(() => {
    return () => {
      texture.dispose();
    };
  }, [texture]);

  useEffect(() => {
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);

    // Measure text to size the pill tightly around the label
    ctx.font = '700 32px "JetBrains Mono", "Inter", system-ui, sans-serif';
    const textW = ctx.measureText(text).width;
    const pillW = Math.min(w - 16, Math.max(180, textW + 72));
    const pillH = 62;
    const x = (w - pillW) / 2;
    const y = (h - pillH) / 2;
    const r = 16;

    // Dark translucent pill background
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + pillW - r, y);
    ctx.quadraticCurveTo(x + pillW, y, x + pillW, y + r);
    ctx.lineTo(x + pillW, y + pillH - r);
    ctx.quadraticCurveTo(x + pillW, y + pillH, x + pillW - r, y + pillH);
    ctx.lineTo(x + r, y + pillH);
    ctx.quadraticCurveTo(x, y + pillH, x, y + pillH - r);
    ctx.lineTo(x, y + r);
    ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.closePath();

    ctx.fillStyle = 'rgba(9, 9, 11, 0.88)';
    ctx.fill();
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
    ctx.stroke();

    // Team color dot
    ctx.beginPath();
    ctx.arc(x + 26, h / 2, 7.5, 0, Math.PI * 2);
    ctx.fillStyle = accentColor;
    ctx.fill();

    // Crisp label text
    ctx.fillStyle = '#F8FAFC';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, x + 44, h / 2 + 1);

    texture.needsUpdate = true;
  }, [canvas, texture, text, accentColor]);

  return (
    <sprite position={[0, 1.85, 0]} scale={[3.4, 0.64, 1]} frustumCulled={false}>
      <spriteMaterial
        map={texture}
        transparent
        depthTest={true}
        depthWrite={false}
        fog={false}
        toneMapped={false}
      />
    </sprite>
  );
});

export type HudFrameCallback = (
  stepFloat: number,
  s1Interp: number,
  s2Interp: number,
  gap: number
) => void;

interface RaceSceneProps {
  dataset: MacroDataset | null;
  /** Continuous step position: 0 = Start Grid, 1..N+1 = Lap-synced Years */
  stepFloatRef: React.MutableRefObject<number>;
  /** True while actively auto-racing lap-by-lap */
  isAutoRacingRef: React.MutableRefObject<boolean>;
  /** True during the post-final-year checkered-flag finish cool-down before Pit-Stop */
  isFinishingRef: React.MutableRefObject<boolean>;
  /** Incremented only when explicitly resetting back to the Start Grid (step = 0) */
  gridResetTriggerRef: React.MutableRefObject<number>;
  /** Zero-rerender direct DOM callback invoked at native display refresh rate (240Hz) */
  hudFrameCallbackRef: React.MutableRefObject<HudFrameCallback | null>;
  onYearStepChange: (yearStep: number) => void;
  cameraMode: CameraMode;
  activeStep: number;
  targetTelemetry: RaceTelemetry;
  isFinishing: boolean;
  /** Pauses WebGL loop completely when scrolled down to Pit-Stop (0% GPU usage off-screen) */
  isPaused: boolean;
}

function RaceDirector({
  dataset,
  stepFloatRef,
  isAutoRacingRef,
  isFinishingRef,
  gridResetTriggerRef,
  hudFrameCallbackRef,
  onYearStepChange,
  cameraMode,
  activeStep,
  targetTelemetry,
  isFinishing,
}: Omit<RaceSceneProps, 'isPaused'>) {
  const curve = useMemo(() => createGrandPrixCurve(), []);
  const { camera } = useThree();

  // Continuous closed-loop lap progress & natural vehicle speed
  const worldURef = useRef(START_GANTRY_U);
  const lapSpeedRef = useRef(0);
  const prevLapSpeedRef = useRef(0);
  const timeScaleRef = useRef(0);
  const lastGridResetRef = useRef(0);
  const lastReportedYearRef = useRef(activeStep);
  const smoothCurvatureRef = useRef(0);
  const smoothSpreadRef = useRef(0);
  const finishCamBlendRef = useRef(0);

  // Sync ref when user manually clicks a year or resets
  lastReportedYearRef.current = activeStep;

  // Car group refs (NEVER give these JSX `position` props or re-renders reset them!)
  const car1GroupRef = useRef<THREE.Group>(null);
  const car2GroupRef = useRef<THREE.Group>(null);
  const movingLightRef = useRef<THREE.PointLight>(null);

  // Live animation refs passed into F1CarModels, RaceEffects & SpectatorCrowd
  const car1PosRef = useRef(new THREE.Vector3(-2.25, 0, 44));
  const car2PosRef = useRef(new THREE.Vector3(2.25, 0, 44));
  const leadCarPosRef = useRef(new THREE.Vector3(0, 0, 44));
  const car1DirRef = useRef(new THREE.Vector3(0, 0, -1));
  const car2DirRef = useRef(new THREE.Vector3(0, 0, -1));

  const car1SpeedRef = useRef(0);
  const car2SpeedRef = useRef(0);
  const car1SteerRef = useRef(0);
  const car2SteerRef = useRef(0);
  const car1RollRef = useRef(0);
  const car2RollRef = useRef(0);
  const car1PitchRef = useRef(0);
  const car2PitchRef = useRef(0);
  const car1DrsRef = useRef(0);
  const car2DrsRef = useRef(0);
  const car1TurboRef = useRef(0);
  const car2TurboRef = useRef(0);
  const car1BrakeRef = useRef(0);
  const car2BrakeRef = useRef(0);

  // Pre-allocated zero-GC scratch objects for 240Hz useFrame
  const scratch = useMemo(
    () => ({
      samp1: createTrackSample(),
      samp2: createTrackSample(),
      leadSample: createTrackSample(),
      pos1: new THREE.Vector3(),
      pos2: new THREE.Vector3(),
      midPos: new THREE.Vector3(),
      negTangent: new THREE.Vector3(),
      desiredCamPos: new THREE.Vector3(),
      desiredLookAt: new THREE.Vector3(),
      rotMatrix: new THREE.Matrix4(),
      scalars: { s1Interp: 0, s2Interp: 0, gap: 0 },
    }),
    []
  );

  const s1Name = dataset?.series[0]?.name ?? 'Ceny mieszkań (HPI)';
  const s2Name = dataset?.series[1]?.name ?? 'Inflacja (HICP)';
  const s1Unit = dataset?.series[0]?.unit ?? '%';
  const s2Unit = dataset?.series[1]?.unit ?? '%';

  const activeGateDisplay = useMemo<ActiveGateDisplay>(() => {
    if (isFinishing) {
      return {
        title: `META · ${targetTelemetry.currentDate} · KONIEC WYŚCIGU`,
        leftText: '',
        rightText: '',
        accentColor: '#F4F4F5',
        isFinish: true,
        isStartGrid: false,
      };
    }
    if (activeStep === 0) {
      return {
        title: 'GRAND PRIX PORTFELA · START',
        leftText: '',
        rightText: '',
        accentColor: '#D4D4D8',
        isFinish: false,
        isStartGrid: true,
      };
    }
    const accentColor =
      targetTelemetry.leader === 1
        ? '#E11D48'
        : targetTelemetry.leader === 2
        ? '#0EA5E9'
        : '#D4D4D8';
    return {
      title: `OKR. ${activeStep} · ROK ${targetTelemetry.currentDate}`,
      leftText:
        targetTelemetry.s1Value !== null
          ? `${formatPL(targetTelemetry.s1Value)}${s1Unit}`
          : 'brak',
      rightText:
        targetTelemetry.s2Value !== null
          ? `${formatPL(targetTelemetry.s2Value)}${s2Unit}`
          : 'brak',
      accentColor,
      isFinish: false,
      isStartGrid: false,
    };
  }, [activeStep, isFinishing, targetTelemetry, s1Unit, s2Unit]);

  // Update 3D troika <Text> labels ONLY once per year (eliminates per-frame SDF rebuild spikes)
  const car1DisplayText = useMemo(() => {
    const val = targetTelemetry.s1Value;
    return `${s1Name.split('(')[0].trim()} · ${val !== null ? `${formatPL(val)}${s1Unit}` : 'brak'}`;
  }, [targetTelemetry.s1Value, s1Name, s1Unit]);

  const car2DisplayText = useMemo(() => {
    const val = targetTelemetry.s2Value;
    return `${s2Name.split('(')[0].trim()} · ${val !== null ? `${formatPL(val)}${s2Unit}` : 'brak'}`;
  }, [targetTelemetry.s2Value, s2Name, s2Unit]);

  const totalYears = dataset?.dates.length ?? 0;

  useFrame((state, rawDelta) => {
    const dt = Math.min(rawDelta, 0.05);
    const t = state.clock.elapsedTime;
    const finishing = isFinishingRef.current;

    // Handle explicit reset back to Start Grid (step = 0)
    if (gridResetTriggerRef.current !== lastGridResetRef.current) {
      lastGridResetRef.current = gridResetTriggerRef.current;
      worldURef.current = GRID_U;
      lapSpeedRef.current = 0;
      prevLapSpeedRef.current = 0;
    }

    // 1. Unified VSync-locked 240Hz Lap-to-Year Advancement
    if (isAutoRacingRef.current && totalYears > 0 && !finishing && stepFloatRef.current >= 0.01) {
      let nextStep = stepFloatRef.current + (dt * 1000) / FULL_LAP_DURATION_MS;
      if (nextStep >= totalYears + 1) {
        nextStep = 1 + ((nextStep - 1) % totalYears);
      }
      stepFloatRef.current = nextStep;

      const yrStep = Math.max(1, Math.min(totalYears, Math.floor(nextStep)));
      if (yrStep !== lastReportedYearRef.current) {
        lastReportedYearRef.current = yrStep;
        onYearStepChange(yrStep);
      }
    }

    const step = stepFloatRef.current;
    const isStandingOnGrid = step < 0.01 && !finishing;

    let lapSpeed = 0;
    if (isStandingOnGrid) {
      worldURef.current = GRID_U;
      lapSpeedRef.current = 0;
      lapSpeed = 0;
    } else if (finishing) {
      lapSpeedRef.current = THREE.MathUtils.lerp(
        lapSpeedRef.current,
        FINISH_COOLDOWN_SPEED,
        1 - Math.exp(-5.0 * dt)
      );
      lapSpeed = lapSpeedRef.current;
      worldURef.current = wrapU(worldURef.current + lapSpeed * dt);
    } else {
      worldURef.current = wrapU(START_GANTRY_U + (step - 1));
      lapSpeedRef.current = RACE_LAP_SPEED;
      lapSpeed = RACE_LAP_SPEED;
    }

    const speedAccel = (lapSpeed - prevLapSpeedRef.current) / Math.max(0.004, dt);
    prevLapSpeedRef.current = lapSpeed;

    const normalizedSpeed = THREE.MathUtils.clamp(lapSpeed / RACE_LAP_SPEED, 0, 1.15);
    timeScaleRef.current = normalizedSpeed;

    const baseU = worldURef.current;
    const telemetry = computeRaceScalarsInto(dataset, step, scratch.scalars);

    // Push exact native-Hz values directly to HUD DOM refs (ZERO React re-renders!)
    hudFrameCallbackRef.current?.(step, telemetry.s1Interp, telemetry.s2Interp, telemetry.gap);

    // Smoothly damped longitudinal overtaking separation reflecting the real economic gap
    const targetSpread =
      step < 0.15 ? 0 : THREE.MathUtils.clamp(telemetry.gap / 14, -1, 1) * 0.022;
    smoothSpreadRef.current = THREE.MathUtils.lerp(
      smoothSpreadRef.current,
      targetSpread,
      1 - Math.exp(-4.5 * dt)
    );

    const u1 = wrapU(baseU + smoothSpreadRef.current);
    const u2 = wrapU(baseU - smoothSpreadRef.current);

    const {
      samp1,
      samp2,
      leadSample,
      pos1,
      pos2,
      midPos,
      negTangent,
      desiredCamPos,
      desiredLookAt,
      rotMatrix,
    } = scratch;

    sampleTrackInto(curve, u1, samp1);
    sampleTrackInto(curve, u2, samp2);
    sampleTrackInto(curve, baseU, leadSample);

    const lane1 = -2.25 - samp1.curvature * 0.45;
    const lane2 = 2.25 - samp2.curvature * 0.45;

    pos1.copy(samp1.position).addScaledVector(samp1.right, lane1);
    pos2.copy(samp2.position).addScaledVector(samp2.right, lane2);

    car1PosRef.current.copy(pos1);
    car2PosRef.current.copy(pos2);
    car1DirRef.current.copy(samp1.tangent);
    car2DirRef.current.copy(samp2.tangent);

    midPos.addVectors(pos1, pos2).multiplyScalar(0.5);
    leadCarPosRef.current.copy(midPos);

    // Rigid C2-continuous spline orientation (ZERO slerp lag jitter vs camera on 240Hz!)
    if (car1GroupRef.current) {
      car1GroupRef.current.position.copy(pos1);
      negTangent.copy(samp1.tangent).negate();
      rotMatrix.makeBasis(samp1.right, samp1.up, negTangent);
      car1GroupRef.current.quaternion.setFromRotationMatrix(rotMatrix);
    }
    if (car2GroupRef.current) {
      car2GroupRef.current.position.copy(pos2);
      negTangent.copy(samp2.tangent).negate();
      rotMatrix.makeBasis(samp2.right, samp2.up, negTangent);
      car2GroupRef.current.quaternion.setFromRotationMatrix(rotMatrix);
    }

    // 3. Vehicle kinematics
    const wheelSpeed = normalizedSpeed * 1.65;
    car1SpeedRef.current = wheelSpeed * (0.96 + Math.max(0, telemetry.s1Interp) * 0.01);
    car2SpeedRef.current = wheelSpeed * (0.96 + Math.max(0, telemetry.s2Interp) * 0.01);

    const activeSteer = isStandingOnGrid ? 0 : 0.36;
    car1SteerRef.current = THREE.MathUtils.clamp(-samp1.curvature * activeSteer, -0.36, 0.36);
    car2SteerRef.current = THREE.MathUtils.clamp(-samp2.curvature * activeSteer, -0.36, 0.36);

    const activeRoll = isStandingOnGrid ? 0 : 0.045 * Math.min(1, normalizedSpeed + 0.25);
    car1RollRef.current = THREE.MathUtils.clamp(samp1.curvature * activeRoll, -0.055, 0.055);
    car2RollRef.current = THREE.MathUtils.clamp(samp2.curvature * activeRoll, -0.055, 0.055);

    car1PitchRef.current = 0;
    car2PitchRef.current = 0;

    car1DrsRef.current = !isStandingOnGrid && telemetry.s1Interp > 7 ? 1 : 0;
    car2DrsRef.current = !isStandingOnGrid && telemetry.s2Interp > 7 ? 1 : 0;

    car1TurboRef.current = THREE.MathUtils.clamp(speedAccel * 1.2, 0, 0.75);
    car2TurboRef.current = THREE.MathUtils.clamp(speedAccel * 1.2, 0, 0.75);

    const cornerBrake1 = Math.abs(samp1.curvature) > 0.42 && normalizedSpeed > 0.5 ? 0.55 : 0;
    const cornerBrake2 = Math.abs(samp2.curvature) > 0.42 && normalizedSpeed > 0.5 ? 0.55 : 0;
    car1BrakeRef.current = cornerBrake1;
    car2BrakeRef.current = cornerBrake2;

    // 4. Moving overhead stadium pool light
    if (movingLightRef.current) {
      movingLightRef.current.position.copy(midPos).addScaledVector(leadSample.tangent, 7);
      movingLightRef.current.position.y += 11.5;
    }

    // 5. Track-Locked Motorsport Camera Rig (ZERO longitudinal lerp lag = ZERO 240Hz double-image ghosting!)
    finishCamBlendRef.current = THREE.MathUtils.lerp(
      finishCamBlendRef.current,
      finishing ? 1 : 0,
      1 - Math.exp(-2.2 * dt)
    );
    smoothCurvatureRef.current = THREE.MathUtils.lerp(
      smoothCurvatureRef.current,
      leadSample.curvature,
      1 - Math.exp(-5.0 * dt)
    );
    const fb = finishCamBlendRef.current;
    const sc = smoothCurvatureRef.current;

    if (isStandingOnGrid && cameraMode === 'chase') {
      const sweepAngle = Math.sin(t * 0.34) * 0.4 - 0.12;
      desiredCamPos.set(
        midPos.x + Math.sin(sweepAngle) * 9.8,
        midPos.y + 2.15 + Math.cos(t * 0.5) * 0.12,
        midPos.z + Math.cos(sweepAngle) * 9.8
      );
      desiredLookAt.set(midPos.x, midPos.y + 0.85, midPos.z - 2.2);
    } else if (cameraMode === 'chase') {
      const distBack = -11.2 - fb * 5.2;
      desiredCamPos
        .copy(leadSample.position)
        .addScaledVector(leadSample.tangent, distBack)
        .addScaledVector(leadSample.right, sc * 2.1 + fb * 4.8);
      desiredCamPos.y += 3.15 + fb * 3.1;

      desiredLookAt.copy(leadSample.position).addScaledVector(leadSample.tangent, 12.0 - fb * 4.0);
      desiredLookAt.y += 1.05;
    } else if (cameraMode === 'drone') {
      desiredCamPos
        .copy(leadSample.position)
        .addScaledVector(leadSample.tangent, -14.5 - fb * 4.0)
        .addScaledVector(leadSample.right, 11.0);
      desiredCamPos.y += 10.2 + fb * 2.5;

      desiredLookAt.copy(leadSample.position).addScaledVector(leadSample.tangent, 6.0);
    } else {
      desiredCamPos.copy(leadSample.position).addScaledVector(leadSample.tangent, -5.6 - fb * 4.5);
      desiredCamPos.y += 1.32 + fb * 1.6;

      desiredLookAt.copy(leadSample.position).addScaledVector(leadSample.tangent, 22.0);
      desiredLookAt.y += 0.9;
    }

    // Apply camera rigidly in the track frame so cars stay 100% razor-locked relative to camera!
    camera.position.copy(desiredCamPos);
    camera.lookAt(desiredLookAt);

    if (camera instanceof THREE.PerspectiveCamera) {
      const targetFov = cameraMode === 'bumper' ? 62 : 48;
      if (Math.abs(targetFov - camera.fov) > 0.01) {
        camera.fov = targetFov;
        camera.updateProjectionMatrix();
      }
    }
  });

  return (
    <>
      <color attach="background" args={['#060910']} />
      <fogExp2 attach="fog" args={['#080C15', 0.0032]} />

      {/* Clean Night Motorsport Stadium Lighting */}
      <hemisphereLight args={['#94A3B8', '#0F172A', 0.6]} />
      <directionalLight position={[24, 42, 18]} intensity={2.35} color="#FFF9F0" />
      <directionalLight position={[-28, 22, -90]} intensity={1.0} color="#CBD5E1" />
      <pointLight
        ref={movingLightRef}
        position={[0, 11.5, 20]}
        color="#FFF7E6"
        intensity={44}
        distance={48}
        decay={2}
      />

      {/* Baked once (frames=1) Night-Stadium Reflection Rig */}
      <Environment resolution={64} frames={1}>
        <Lightformer
          form="rect"
          intensity={3.2}
          color="#FFF8EC"
          position={[0, 14, -10]}
          rotation={[Math.PI / 2, 0, 0]}
          scale={[18, 4, 1]}
        />
        <Lightformer
          form="rect"
          intensity={2.4}
          color="#E2E8F0"
          position={[-16, 10, -25]}
          rotation={[0, Math.PI / 2, 0]}
          scale={[24, 3, 1]}
        />
        <Lightformer
          form="rect"
          intensity={2.4}
          color="#E2E8F0"
          position={[16, 10, -25]}
          rotation={[0, -Math.PI / 2, 0]}
          scale={[24, 3, 1]}
        />
        <Lightformer
          form="ring"
          intensity={0.9}
          color="#FDE68A"
          position={[0, 2, -45]}
          scale={28}
        />
      </Environment>

      {/* Closed-Loop Night Circuit, Pit Garages, Grandstands, Instanced Crowd & Marshals */}
      <TrackEnvironment
        curve={curve}
        stepFloatRef={stepFloatRef}
        leadCarPosRef={leadCarPosRef}
        isFinishingRef={isFinishingRef}
        activeGateDisplay={activeGateDisplay}
      />

      {/* Car 1 & Car 2: NO JSX position prop so React re-renders NEVER snap them back! */}
      <group ref={car1GroupRef}>
        <F1CarModel
          primaryColor="#B91C3C"
          secondaryColor="#181B22"
          tireStripeColor="#EF4444"
          carNumber="01"
          speedRef={car1SpeedRef}
          steerRef={car1SteerRef}
          rollRef={car1RollRef}
          pitchRef={car1PitchRef}
          drsRef={car1DrsRef}
          turboRef={car1TurboRef}
          brakeHeatRef={car1BrakeRef}
        />
        <CarTagSprite text={car1DisplayText} accentColor="#E11D48" />
      </group>

      <group ref={car2GroupRef}>
        <F1CarModel
          primaryColor="#0369A1"
          secondaryColor="#0F172A"
          tireStripeColor="#38BDF8"
          carNumber="02"
          speedRef={car2SpeedRef}
          steerRef={car2SteerRef}
          rollRef={car2RollRef}
          pitchRef={car2PitchRef}
          drsRef={car2DrsRef}
          turboRef={car2TurboRef}
          brakeHeatRef={car2BrakeRef}
        />
        <CarTagSprite text={car2DisplayText} accentColor="#0EA5E9" />
      </group>

      {/* Titanium Skid Sparks & Night Track Mist */}
      <RaceEffects
        car1PosRef={car1PosRef}
        car2PosRef={car2PosRef}
        car1DirRef={car1DirRef}
        car2DirRef={car2DirRef}
        car1SpeedRef={car1SpeedRef}
        car2SpeedRef={car2SpeedRef}
        timeScaleRef={timeScaleRef}
      />
    </>
  );
}

export const RaceScene = memo(function RaceScene({ isPaused, ...directorProps }: RaceSceneProps) {
  return (
    <Canvas
      frameloop={isPaused ? 'never' : 'always'}
      dpr={1}
      camera={{ position: [0, 3.0, 56], fov: 48, near: 0.2, far: 650 }}
      gl={{
        antialias: true,
        powerPreference: 'high-performance',
        toneMapping: THREE.ACESFilmicToneMapping,
        toneMappingExposure: 1.08,
      }}
    >
      <RaceDirector {...directorProps} />
    </Canvas>
  );
});
