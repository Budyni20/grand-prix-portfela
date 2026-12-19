import { Suspense, useMemo, useRef } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { Environment, Lightformer, Text } from '@react-three/drei';
import { Bloom, EffectComposer, Vignette } from '@react-three/postprocessing';
import * as THREE from 'three';
import type { CameraMode, MacroDataset, RaceTelemetry } from '../types/macro';
import { F1CarModel } from './F1CarModel';
import { type ActiveGateDisplay, TrackEnvironment } from './TrackEnvironment';
import { RaceEffects } from './RaceEffects';
import {
  computeRaceTelemetry,
  createGrandPrixCurve,
  GRID_U,
  sampleTrack,
  wrapU,
} from './trackMath';
import { formatPL } from '../data/analytics';

export const FULL_LAP_DURATION_MS = 3600; // 1 Year = 1 Full Lap at steady constant F1 race pace
const RACE_LAP_SPEED = 1000 / FULL_LAP_DURATION_MS; // ~0.2778 laps/sec (~135 m/s visual pace)
const CRUISE_LAP_SPEED = 0.068; // Smooth steady rolling cruise when holding on a year (never stops to 0)
const FINISH_COOLDOWN_SPEED = 0.13; // Celebratory checkered-flag cool-down roll before Pit-Stop

interface RaceSceneProps {
  dataset: MacroDataset | null;
  /** Continuous step position: 0 = Start Grid, 1..N = Years (linearly synced 1:1 with each lap) */
  stepFloatRef: React.MutableRefObject<number>;
  /** True while actively racing a 1-year lap at steady full F1 speed (no artificial ease) */
  isRacingLapRef: React.MutableRefObject<boolean>;
  /** True during the ~2.1s post-2025 checkered-flag finish cool-down before Pit-Stop */
  isFinishingRef: React.MutableRefObject<boolean>;
  /** Incremented only when explicitly resetting back to the Start Grid (step = 0) */
  gridResetTriggerRef: React.MutableRefObject<number>;
  cameraMode: CameraMode;
  activeStep: number;
  targetTelemetry: RaceTelemetry;
  liveTelemetry: RaceTelemetry;
  isSettled: boolean;
  isFinishing: boolean;
}

function RaceDirector({
  dataset,
  stepFloatRef,
  isRacingLapRef,
  isFinishingRef,
  gridResetTriggerRef,
  cameraMode,
  activeStep,
  targetTelemetry,
  liveTelemetry,
  isSettled,
  isFinishing,
}: RaceSceneProps) {
  const curve = useMemo(() => createGrandPrixCurve(), []);
  const { camera } = useThree();

  // Continuous closed-loop lap progress & natural vehicle speed (no artificial ease-in-out!)
  const worldURef = useRef(GRID_U);
  const lapSpeedRef = useRef(0);
  const prevLapSpeedRef = useRef(0);
  const timeScaleRef = useRef(0);
  const lastGridResetRef = useRef(0);

  // Car group refs
  const car1GroupRef = useRef<THREE.Group>(null);
  const car2GroupRef = useRef<THREE.Group>(null);
  const car1LabelRef = useRef<THREE.Group>(null);
  const car2LabelRef = useRef<THREE.Group>(null);
  const movingLightRef = useRef<THREE.PointLight>(null);

  // Live animation refs passed into both photorealistic F1CarModels & SpectatorCrowd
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

  const smoothSpreadRef = useRef(0);
  const finishCamBlendRef = useRef(0);
  const camInitializedRef = useRef(false);
  const camTargetRef = useRef(new THREE.Vector3(0, 1.2, 20));
  const desiredCamPos = useMemo(() => new THREE.Vector3(), []);
  const desiredLookAt = useMemo(() => new THREE.Vector3(), []);
  const rotMatrix = useMemo(() => new THREE.Matrix4(), []);
  const targetQuat = useMemo(() => new THREE.Quaternion(), []);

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

  const car1DisplayText = useMemo(() => {
    const val = isSettled && liveTelemetry.s1Value === null ? null : liveTelemetry.s1Interp;
    return `${s1Name.split('(')[0].trim()} · ${val !== null ? `${formatPL(val)}${s1Unit}` : 'brak'}`;
  }, [isSettled, liveTelemetry.s1Interp, liveTelemetry.s1Value, s1Name, s1Unit]);

  const car2DisplayText = useMemo(() => {
    const val = isSettled && liveTelemetry.s2Value === null ? null : liveTelemetry.s2Interp;
    return `${s2Name.split('(')[0].trim()} · ${val !== null ? `${formatPL(val)}${s2Unit}` : 'brak'}`;
  }, [isSettled, liveTelemetry.s2Interp, liveTelemetry.s2Value, s2Name, s2Unit]);

  useFrame((state, rawDelta) => {
    const dt = Math.min(rawDelta, 0.05);
    const t = state.clock.elapsedTime;
    const step = stepFloatRef.current;
    const isRacingLap = isRacingLapRef.current;
    const finishing = isFinishingRef.current;

    // Handle explicit reset back to Start Grid (step = 0)
    if (gridResetTriggerRef.current !== lastGridResetRef.current) {
      lastGridResetRef.current = gridResetTriggerRef.current;
      worldURef.current = GRID_U;
      lapSpeedRef.current = 0;
      prevLapSpeedRef.current = 0;
    }

    // 1. Steady Natural Racing Velocity (1 Year = 1 Full Lap, NO artificial ease-in-out surge!):
    //    - Start Grid (step = 0): stationary standing start under the 5 red lights
    //    - Racing a Year Lap: constant crisp F1 race pace (1 full lap = 3.6s)
    //    - Settled on a Year: smooth steady rolling cruise so cars never freeze to zero
    //    - Post-2025 Finish: celebratory checkered-flag cool-down roll before gliding to Pit-Stop
    const isStandingOnGrid = step < 0.01 && !isRacingLap && !finishing;
    const targetLapSpeed = isStandingOnGrid
      ? 0
      : finishing
      ? FINISH_COOLDOWN_SPEED
      : isRacingLap
      ? RACE_LAP_SPEED
      : CRUISE_LAP_SPEED;

    const throttleAlpha = 1 - Math.exp(-5.0 * dt);
    lapSpeedRef.current = THREE.MathUtils.lerp(lapSpeedRef.current, targetLapSpeed, throttleAlpha);
    const lapSpeed = lapSpeedRef.current;
    const speedAccel = (lapSpeed - prevLapSpeedRef.current) / Math.max(0.016, dt);
    prevLapSpeedRef.current = lapSpeed;

    // Normalized [0..1] scale for wheels, particle physics & subtle camera FOV
    const normalizedSpeed = THREE.MathUtils.clamp(lapSpeed / RACE_LAP_SPEED, 0, 1.15);
    timeScaleRef.current = normalizedSpeed;

    // 2. Advance cleanly forward around the closed ~485m Grand Prix circuit
    if (lapSpeed > 0.0004) {
      worldURef.current = wrapU(worldURef.current + lapSpeed * dt);
    }

    const baseU = worldURef.current;
    const telemetry = computeRaceTelemetry(dataset, step);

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

    const samp1 = sampleTrack(curve, u1);
    const samp2 = sampleTrack(curve, u2);

    // Planted natural racing lanes with subtle realistic corner apex line
    const lane1 = -2.25 - samp1.curvature * 0.45;
    const lane2 = 2.25 - samp2.curvature * 0.45;

    const pos1 = samp1.position.clone().addScaledVector(samp1.right, lane1);
    const pos2 = samp2.position.clone().addScaledVector(samp2.right, lane2);

    car1PosRef.current.copy(pos1);
    car2PosRef.current.copy(pos2);
    car1DirRef.current.copy(samp1.tangent);
    car2DirRef.current.copy(samp2.tangent);

    const midPos = pos1.clone().add(pos2).multiplyScalar(0.5);
    leadCarPosRef.current.copy(midPos);

    // Smooth grounded orientation aligned to track tangent
    const orientAlpha = 1 - Math.exp(-13 * dt);
    if (car1GroupRef.current) {
      car1GroupRef.current.position.copy(pos1);
      rotMatrix.makeBasis(samp1.right, samp1.up, samp1.tangent.clone().negate());
      targetQuat.setFromRotationMatrix(rotMatrix);
      car1GroupRef.current.quaternion.slerp(targetQuat, orientAlpha);
    }
    if (car2GroupRef.current) {
      car2GroupRef.current.position.copy(pos2);
      rotMatrix.makeBasis(samp2.right, samp2.up, samp2.tangent.clone().negate());
      targetQuat.setFromRotationMatrix(rotMatrix);
      car2GroupRef.current.quaternion.slerp(targetQuat, orientAlpha);
    }

    // Billboard crisp floating telemetry tags above each car
    if (car1LabelRef.current) {
      car1LabelRef.current.position.set(pos1.x, pos1.y + 1.9, pos1.z);
      car1LabelRef.current.lookAt(camera.position);
    }
    if (car2LabelRef.current) {
      car2LabelRef.current.position.set(pos2.x, pos2.y + 1.9, pos2.z);
      car2LabelRef.current.lookAt(camera.position);
    }

    // 3. Realistic vehicle kinematics synced to true track speed
    const wheelSpeed = normalizedSpeed * 1.65;
    car1SpeedRef.current = wheelSpeed * (0.96 + Math.max(0, telemetry.s1Interp) * 0.01);
    car2SpeedRef.current = wheelSpeed * (0.96 + Math.max(0, telemetry.s2Interp) * 0.01);

    const activeSteer = isStandingOnGrid ? 0 : 0.36;
    car1SteerRef.current = THREE.MathUtils.clamp(-samp1.curvature * activeSteer, -0.36, 0.36);
    car2SteerRef.current = THREE.MathUtils.clamp(-samp2.curvature * activeSteer, -0.36, 0.36);

    const activeRoll = isStandingOnGrid ? 0 : 0.048 * Math.min(1, normalizedSpeed + 0.25);
    car1RollRef.current = THREE.MathUtils.clamp(samp1.curvature * activeRoll, -0.058, 0.058);
    car2RollRef.current = THREE.MathUtils.clamp(samp2.curvature * activeRoll, -0.058, 0.058);

    const pitchFromAccel = THREE.MathUtils.clamp(speedAccel * 0.04, -0.02, 0.02);
    car1PitchRef.current = pitchFromAccel;
    car2PitchRef.current = pitchFromAccel;

    car1DrsRef.current = !isStandingOnGrid && isRacingLap && telemetry.s1Interp > 7 ? 1 : 0;
    car2DrsRef.current = !isStandingOnGrid && isRacingLap && telemetry.s2Interp > 7 ? 1 : 0;

    car1TurboRef.current = THREE.MathUtils.clamp(speedAccel * 1.4, 0, 0.85);
    car2TurboRef.current = THREE.MathUtils.clamp(speedAccel * 1.4, 0, 0.85);

    // Carbon-ceramic brake glow when entering sharper corners or coasting after checkered flag
    const cornerBrake1 = Math.abs(samp1.curvature) > 0.42 && normalizedSpeed > 0.5 ? 0.55 : 0;
    const cornerBrake2 = Math.abs(samp2.curvature) > 0.42 && normalizedSpeed > 0.5 ? 0.55 : 0;
    const decelBrake = THREE.MathUtils.clamp(-speedAccel * 1.6, 0, 0.75);
    car1BrakeRef.current = Math.max(cornerBrake1, decelBrake);
    car2BrakeRef.current = Math.max(cornerBrake2, decelBrake);

    // 4. Moving overhead stadium pool light
    const leadSample = sampleTrack(curve, baseU);
    if (movingLightRef.current) {
      movingLightRef.current.position
        .copy(midPos)
        .addScaledVector(leadSample.tangent, 7)
        .add(new THREE.Vector3(0, 11.5, 0));
    }

    // 5. Broadcast Motorsport Camera Rig (smoothly widens into heroic wide angle during post-2025 finish!)
    finishCamBlendRef.current = THREE.MathUtils.lerp(
      finishCamBlendRef.current,
      finishing ? 1 : 0,
      1 - Math.exp(-2.2 * dt)
    );
    const fb = finishCamBlendRef.current;

    if (isStandingOnGrid && cameraMode === 'chase') {
      const sweepAngle = Math.sin(t * 0.34) * 0.4 - 0.12;
      desiredCamPos.set(
        midPos.x + Math.sin(sweepAngle) * 9.8,
        midPos.y + 2.15 + Math.cos(t * 0.5) * 0.12,
        midPos.z + Math.cos(sweepAngle) * 9.8
      );
      desiredLookAt.set(midPos.x, midPos.y + 0.85, midPos.z - 2.2);
    } else if (cameraMode === 'chase') {
      const distBack = -10.5 - normalizedSpeed * 0.9 - fb * 5.2;
      const sideShift = leadSample.right.clone().multiplyScalar(leadSample.curvature * 2.3 + fb * 4.8);
      desiredCamPos
        .copy(midPos)
        .addScaledVector(leadSample.tangent, distBack)
        .add(sideShift)
        .add(new THREE.Vector3(0, 3.05 + fb * 3.1, 0));
      desiredLookAt
        .copy(midPos)
        .addScaledVector(leadSample.tangent, 12.0 - fb * 4.0)
        .add(new THREE.Vector3(0, 1.05, 0));
    } else if (cameraMode === 'drone') {
      const behind = leadSample.tangent.clone().multiplyScalar(-14.0 - fb * 4.0);
      const rightOff = leadSample.right.clone().multiplyScalar(11.0);
      desiredCamPos
        .copy(midPos)
        .add(behind)
        .add(rightOff)
        .add(new THREE.Vector3(0, 10.2 + fb * 2.5, 0));
      desiredLookAt.copy(midPos).addScaledVector(leadSample.tangent, 6.0);
    } else {
      const behind = leadSample.tangent.clone().multiplyScalar(-5.2 - fb * 4.5);
      desiredCamPos
        .copy(midPos)
        .add(behind)
        .add(new THREE.Vector3(0, 1.28 + fb * 1.6, 0));
      desiredLookAt
        .copy(midPos)
        .addScaledVector(leadSample.tangent, 22.0)
        .add(new THREE.Vector3(0, 0.9, 0));
    }

    if (!camInitializedRef.current) {
      camera.position.copy(desiredCamPos);
      camTargetRef.current.copy(desiredLookAt);
      camInitializedRef.current = true;
    } else {
      const camPosAlpha = 1 - Math.exp(-6.2 * dt);
      const camLookAlpha = 1 - Math.exp(-7.8 * dt);
      camera.position.lerp(desiredCamPos, camPosAlpha);
      camTargetRef.current.lerp(desiredLookAt, camLookAlpha);
    }
    camera.lookAt(camTargetRef.current);

    if (camera instanceof THREE.PerspectiveCamera) {
      const baseFov = cameraMode === 'bumper' ? 62 : 47;
      const targetFov = baseFov + normalizedSpeed * 3.8;
      camera.fov = THREE.MathUtils.lerp(camera.fov, targetFov, 1 - Math.exp(-4.5 * dt));
      camera.updateProjectionMatrix();
    }
  });

  return (
    <>
      <color attach="background" args={['#060910']} />
      <fogExp2 attach="fog" args={['#080C15', 0.0032]} />

      {/* Realistic Night Motorsport Stadium Lighting */}
      <hemisphereLight args={['#94A3B8', '#0F172A', 0.52]} />
      <directionalLight
        position={[24, 42, 18]}
        intensity={2.4}
        color="#FFF9F0"
        castShadow
        shadow-mapSize={[1024, 1024]}
      />
      <directionalLight position={[-28, 22, -90]} intensity={1.0} color="#CBD5E1" />
      <pointLight
        ref={movingLightRef}
        position={[0, 11.5, 20]}
        color="#FFF7E6"
        intensity={44}
        distance={48}
        decay={2}
      />

      {/* Procedural Night-Stadium Studio Reflection Rig */}
      <Environment resolution={256} frames={1}>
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

      {/* Closed-Loop Night Circuit, Pit Garages, Dual-Side Grandstands, ~1,400+ Spectators & Marshals */}
      <TrackEnvironment
        curve={curve}
        stepFloatRef={stepFloatRef}
        leadCarPosRef={leadCarPosRef}
        isFinishingRef={isFinishingRef}
        activeGateDisplay={activeGateDisplay}
      />

      {/* Car 1: Scuderia Metallic Crimson 2025 F1 Car */}
      <group ref={car1GroupRef} position={[-2.25, 0, 44]}>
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
      </group>

      {/* Car 2: Metallic Racing Blue-Cyan 2025 F1 Car */}
      <group ref={car2GroupRef} position={[2.25, 0, 44]}>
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
      </group>

      {/* Crisp Floating 3D Car Telemetry Labels (smoothly interpolated linearly across each lap) */}
      <Suspense fallback={null}>
        <group ref={car1LabelRef}>
          <Text
            fontSize={0.3}
            color="#F8FAFC"
            anchorX="center"
            anchorY="middle"
            outlineWidth={0.028}
            outlineColor="#09090B"
          >
            {car1DisplayText}
          </Text>
        </group>
        <group ref={car2LabelRef}>
          <Text
            fontSize={0.3}
            color="#F8FAFC"
            anchorX="center"
            anchorY="middle"
            outlineWidth={0.028}
            outlineColor="#09090B"
          >
            {car2DisplayText}
          </Text>
        </group>
      </Suspense>

      {/* Realistic Titanium Skid Sparks & Subtle Night Track Mist */}
      <RaceEffects
        car1PosRef={car1PosRef}
        car2PosRef={car2PosRef}
        car1DirRef={car1DirRef}
        car2DirRef={car2DirRef}
        car1SpeedRef={car1SpeedRef}
        car2SpeedRef={car2SpeedRef}
        timeScaleRef={timeScaleRef}
      />

      <EffectComposer multisampling={0}>
        <Bloom mipmapBlur luminanceThreshold={1.55} intensity={0.38} radius={0.48} />
        <Vignette eskil={false} offset={0.24} darkness={0.46} />
      </EffectComposer>
    </>
  );
}

export function RaceScene(props: RaceSceneProps) {
  return (
    <Canvas
      shadows
      dpr={[1, 2]}
      camera={{ position: [0, 3.0, 56], fov: 47, near: 0.2, far: 820 }}
      gl={{
        antialias: true,
        powerPreference: 'high-performance',
        toneMapping: THREE.ACESFilmicToneMapping,
        toneMappingExposure: 1.08,
      }}
    >
      <RaceDirector {...props} />
    </Canvas>
  );
}
