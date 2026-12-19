import { memo, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';

interface RaceEffectsProps {
  car1PosRef: React.MutableRefObject<THREE.Vector3>;
  car2PosRef: React.MutableRefObject<THREE.Vector3>;
  car1DirRef: React.MutableRefObject<THREE.Vector3>;
  car2DirRef: React.MutableRefObject<THREE.Vector3>;
  car1SpeedRef: React.MutableRefObject<number>;
  car2SpeedRef: React.MutableRefObject<number>;
  /** Bullet-time world time scale [0..1.2]: slows sparks & mist smoothly into cinematic slow-mo! */
  timeScaleRef: React.MutableRefObject<number>;
}

const SPARK_COUNT = 44;
const MIST_COUNT = 26;

interface SparkParticle {
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  life: number;
  maxLife: number;
  carIdx: 0 | 1;
}

interface MistParticle {
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  life: number;
  maxLife: number;
  carIdx: 0 | 1;
}

function createSoftMistTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createRadialGradient(size / 2, size / 2, 2, size / 2, size / 2, size / 2);
    grad.addColorStop(0, 'rgba(215, 226, 240, 0.34)');
    grad.addColorStop(0.45, 'rgba(180, 198, 220, 0.12)');
    grad.addColorStop(1, 'rgba(140, 160, 190, 0.0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  }
  return new THREE.CanvasTexture(canvas);
}

/**
 * Time-dilated motorsport particle physics:
 * When the world slows down into bullet-time slow-motion at each year milestone,
 * incandescent titanium sparks and night diffuser mist drift gracefully in slow-motion
 * instead of disappearing or cutting abruptly.
 */
export const RaceEffects = memo(function RaceEffects({
  car1PosRef,
  car2PosRef,
  car1DirRef,
  car2DirRef,
  car1SpeedRef,
  car2SpeedRef,
  timeScaleRef,
}: RaceEffectsProps) {
  const sparkMeshRef = useRef<THREE.InstancedMesh>(null);
  const mistPointsRef = useRef<THREE.Points>(null);

  const dummy = useMemo(() => new THREE.Object3D(), []);
  const tmpColor = useMemo(() => new THREE.Color(), []);
  const mistTex = useMemo(() => createSoftMistTexture(), []);

  const sparks = useMemo<SparkParticle[]>(() => {
    return Array.from({ length: SPARK_COUNT }, (_, i) => ({
      pos: new THREE.Vector3(0, -100, 0),
      vel: new THREE.Vector3(),
      life: 0,
      maxLife: 0.25,
      carIdx: (i % 2) as 0 | 1,
    }));
  }, []);

  const { mistParticles, mistPositions, mistColors } = useMemo(() => {
    const list: MistParticle[] = Array.from({ length: MIST_COUNT }, (_, i) => ({
      pos: new THREE.Vector3(0, -100, 0),
      vel: new THREE.Vector3(),
      life: 0,
      maxLife: 0.6,
      carIdx: (i % 2) as 0 | 1,
    }));
    const positions = new Float32Array(MIST_COUNT * 3);
    const colors = new Float32Array(MIST_COUNT * 3);
    return { mistParticles: list, mistPositions: positions, mistColors: colors };
  }, []);

  const fxAccumRef = useRef(0);

  useFrame((_, rawDelta) => {
    const timeScale = Math.max(0, timeScaleRef.current);
    if (timeScale < 0.01) return;
    fxAccumRef.current += Math.min(rawDelta, 0.05);
    // Run particle physics at steady ~60Hz (zero wasted 240Hz GPU buffer uploads)
    if (fxAccumRef.current < 1 / 60) return;
    const realDt = Math.min(fxAccumRef.current, 0.05);
    fxAccumRef.current = 0;
    const simDt = realDt * Math.max(0.06, timeScale);

    // 1. Razor-thin incandescent titanium skid-block sparks
    if (sparkMeshRef.current) {
      for (let i = 0; i < SPARK_COUNT; i++) {
        const sp = sparks[i];
        sp.life -= simDt;

        if (sp.life <= 0) {
          const speed = sp.carIdx === 0 ? car1SpeedRef.current : car2SpeedRef.current;
          // Emit fresh sparks mainly during high-speed surges, plus rare subtle sparks in slow-mo
          const emitChance =
            timeScale > 0.1
              ? Math.min(0.45, Math.max(0, (speed - 0.35) * 0.34)) * Math.min(1, timeScale)
              : 0;

          if (Math.random() < emitChance) {
            const origin = sp.carIdx === 0 ? car1PosRef.current : car2PosRef.current;
            const forward = sp.carIdx === 0 ? car1DirRef.current : car2DirRef.current;

            sp.pos
              .copy(origin)
              .addScaledVector(forward, -1.85 + (Math.random() - 0.5) * 0.4);
            sp.pos.x += (Math.random() - 0.5) * 0.55;
            sp.pos.y += 0.1;

            sp.vel
              .copy(forward)
              .multiplyScalar(-(15 + Math.random() * 12));
            sp.vel.x += (Math.random() - 0.5) * 2.8;
            sp.vel.y = 0.8 + Math.random() * 2.1;

            sp.maxLife = 0.22 + Math.random() * 0.28;
            sp.life = sp.maxLife;
          } else {
            sp.pos.set(0, -100, 0);
            sp.life = 0.05;
          }
        } else {
          sp.vel.y -= 16.5 * simDt;
          sp.pos.addScaledVector(sp.vel, simDt);
          const floorY =
            (sp.carIdx === 0 ? car1PosRef.current.y : car2PosRef.current.y) + 0.04;
          if (sp.pos.y < floorY) {
            sp.pos.y = floorY;
            sp.vel.y *= -0.38;
            sp.vel.multiplyScalar(0.84);
          }
        }

        const ratio = Math.max(0, sp.life / sp.maxLife);
        dummy.position.copy(sp.pos);
        const thickness = 0.011 * (0.4 + ratio * 0.6);
        const streakLen = Math.min(
          0.65,
          0.08 + sp.vel.length() * 0.014 * ratio * Math.max(0.28, timeScale)
        );
        dummy.scale.set(thickness, thickness, streakLen);
        if (sp.vel.lengthSq() > 0.01) {
          dummy.lookAt(
            sp.pos.x + sp.vel.x,
            sp.pos.y + sp.vel.y,
            sp.pos.z + sp.vel.z
          );
        }
        dummy.updateMatrix();
        sparkMeshRef.current.setMatrixAt(i, dummy.matrix);

        tmpColor.setHSL(0.065 + ratio * 0.06, 1.0, 0.42 + ratio * 0.52);
        sparkMeshRef.current.setColorAt(i, tmpColor);
      }
      sparkMeshRef.current.instanceMatrix.needsUpdate = true;
      if (sparkMeshRef.current.instanceColor) {
        sparkMeshRef.current.instanceColor.needsUpdate = true;
      }
    }

    // 2. Soft wet-track night mist behind rear diffusers (also dilated smoothly with timeScale)
    if (mistPointsRef.current) {
      const posAttr = mistPointsRef.current.geometry.getAttribute(
        'position'
      ) as THREE.BufferAttribute;
      const colAttr = mistPointsRef.current.geometry.getAttribute(
        'color'
      ) as THREE.BufferAttribute;

      for (let i = 0; i < MIST_COUNT; i++) {
        const mp = mistParticles[i];
        mp.life -= simDt;

        if (mp.life <= 0) {
          if (timeScale > 0.12 && Math.random() < 0.24 * Math.min(1, timeScale)) {
            const origin = mp.carIdx === 0 ? car1PosRef.current : car2PosRef.current;
            const forward = mp.carIdx === 0 ? car1DirRef.current : car2DirRef.current;
            mp.pos.copy(origin).addScaledVector(forward, -2.5);
            mp.pos.x += (Math.random() - 0.5) * 1.1;
            mp.pos.y += 0.35 + Math.random() * 0.25;

            mp.vel.copy(forward).multiplyScalar(-(4.5 + Math.random() * 3.5));
            mp.vel.x += (Math.random() - 0.5) * 1.1;
            mp.vel.y = 0.65 + Math.random() * 0.7;

            mp.maxLife = 0.42 + Math.random() * 0.36;
            mp.life = mp.maxLife;
          } else {
            mp.pos.set(0, -100, 0);
            mp.life = 0.06;
          }
        } else {
          mp.pos.addScaledVector(mp.vel, simDt);
          mp.vel.multiplyScalar(1 - 0.14 * simDt * 10);
        }

        const ratio = Math.max(0, mp.life / mp.maxLife);
        const fade = Math.sin(ratio * Math.PI);

        mistPositions[i * 3] = mp.pos.x;
        mistPositions[i * 3 + 1] = mp.pos.y;
        mistPositions[i * 3 + 2] = mp.pos.z;

        const lum = fade * 0.3;
        mistColors[i * 3] = lum * 0.85;
        mistColors[i * 3 + 1] = lum * 0.92;
        mistColors[i * 3 + 2] = lum;
      }

      posAttr.needsUpdate = true;
      colAttr.needsUpdate = true;
    }
  });

  return (
    <group>
      <instancedMesh
        ref={sparkMeshRef}
        args={[undefined, undefined, SPARK_COUNT]}
        frustumCulled={false}
      >
        <boxGeometry args={[1, 1, 1]} />
        <meshBasicMaterial
          toneMapped={false}
          transparent
          opacity={0.92}
          blending={THREE.AdditiveBlending}
          depthWrite={false}
        />
      </instancedMesh>

      <points ref={mistPointsRef} frustumCulled={false}>
        <bufferGeometry>
          <bufferAttribute attach="attributes-position" args={[mistPositions, 3]} />
          <bufferAttribute attach="attributes-color" args={[mistColors, 3]} />
        </bufferGeometry>
        <pointsMaterial
          map={mistTex}
          size={1.65}
          sizeAttenuation
          vertexColors
          transparent
          opacity={0.42}
          depthWrite={false}
          blending={THREE.AdditiveBlending}
        />
      </points>
    </group>
  );
});
