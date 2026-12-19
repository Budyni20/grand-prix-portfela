import { memo, Suspense, useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { Stars, Text } from '@react-three/drei';
import * as THREE from 'three';
import { sampleTrack, START_GANTRY_U } from './trackMath';
import { type GrandstandPlacement, SpectatorCrowd } from './SpectatorCrowd';

export interface ActiveGateDisplay {
  title: string;
  leftText: string;
  rightText: string;
  accentColor: string;
  isFinish: boolean;
  isStartGrid: boolean;
}

interface TrackEnvironmentProps {
  curve: THREE.CatmullRomCurve3;
  stepFloatRef: React.MutableRefObject<number>;
  leadCarPosRef: React.MutableRefObject<THREE.Vector3>;
  isFinishingRef: React.MutableRefObject<boolean>;
  activeGateDisplay: ActiveGateDisplay;
}

const ROAD_HALF_WIDTH = 6.2;
const SEGMENTS = 180;

/**
 * Generates high-resolution wet night asphalt PBR maps (diffuse + roughness/bump).
 */
function createAsphaltTextures(): {
  map: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
} {
  const size = 1024;
  const diffCanvas = document.createElement('canvas');
  diffCanvas.width = size;
  diffCanvas.height = size;
  const dCtx = diffCanvas.getContext('2d');

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = size;
  roughCanvas.height = size;
  const rCtx = roughCanvas.getContext('2d');

  if (dCtx && rCtx) {
    dCtx.fillStyle = '#15171C';
    dCtx.fillRect(0, 0, size, size);

    rCtx.fillStyle = '#6B6B6B';
    rCtx.fillRect(0, 0, size, size);

    // Damp reflective tarmac patches for night floodlight sheen
    for (let i = 0; i < 42; i++) {
      const x = Math.random() * size;
      const y = Math.random() * size;
      const rx = 50 + Math.random() * 140;
      const ry = 90 + Math.random() * 220;
      const g = rCtx.createRadialGradient(x, y, 8, x, y, Math.max(rx, ry));
      g.addColorStop(0, 'rgba(28,28,28,0.65)');
      g.addColorStop(1, 'rgba(110,110,110,0)');
      rCtx.fillStyle = g;
      rCtx.fillRect(x - rx, y - ry, rx * 2, ry * 2);
    }

    // Fine mineral tarmac stone aggregate
    for (let i = 0; i < 20000; i++) {
      const x = Math.random() * size;
      const y = Math.random() * size;
      const v = 16 + Math.floor(Math.random() * 24);
      dCtx.fillStyle = `rgb(${v},${v + 1},${v + 3})`;
      dCtx.fillRect(x, y, 2, 2);

      const rv = 70 + Math.floor(Math.random() * 65);
      rCtx.fillStyle = `rgb(${rv},${rv},${rv})`;
      rCtx.fillRect(x, y, 2, 2);
    }

    // Two darker rubberized racing lanes
    for (const laneX of [285, 739]) {
      const g = dCtx.createLinearGradient(laneX - 115, 0, laneX + 115, 0);
      g.addColorStop(0, 'rgba(0,0,0,0)');
      g.addColorStop(0.5, 'rgba(6,7,10,0.62)');
      g.addColorStop(1, 'rgba(0,0,0,0)');
      dCtx.fillStyle = g;
      dCtx.fillRect(laneX - 115, 0, 230, size);

      const rg = rCtx.createLinearGradient(laneX - 105, 0, laneX + 105, 0);
      rg.addColorStop(0, 'rgba(0,0,0,0)');
      rg.addColorStop(0.5, 'rgba(35,35,35,0.45)');
      rg.addColorStop(1, 'rgba(0,0,0,0)');
      rCtx.fillStyle = rg;
      rCtx.fillRect(laneX - 105, 0, 210, size);
    }

    // Crisp weathered FIA white track limit lines
    dCtx.fillStyle = 'rgba(226, 232, 240, 0.8)';
    dCtx.fillRect(32, 0, 18, size);
    dCtx.fillRect(size - 50, 0, 18, size);

    // Subtle matte center dashes
    dCtx.fillStyle = 'rgba(203, 213, 225, 0.22)';
    for (let y = 0; y < size; y += 128) {
      dCtx.fillRect(size / 2 - 4, y + 16, 8, 56);
    }
  }

  const map = new THREE.CanvasTexture(diffCanvas);
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(1, 68);
  map.anisotropy = 8;
  map.colorSpace = THREE.SRGBColorSpace;

  const roughnessMap = new THREE.CanvasTexture(roughCanvas);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.repeat.set(1, 68);
  roughnessMap.anisotropy = 8;

  return { map, roughnessMap, bumpMap: roughnessMap };
}

/**
 * Generates weathered matte FIA red/white rumble curb texture.
 */
function createCurbTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#B91C2E';
    ctx.fillRect(0, 0, 64, 126);
    ctx.fillStyle = '#D8DDE6';
    ctx.fillRect(0, 128, 64, 126);
    ctx.fillStyle = '#1F232B';
    ctx.fillRect(0, 126, 64, 3);
    ctx.fillRect(0, 253, 64, 3);
    for (let i = 0; i < 380; i++) {
      ctx.fillStyle = 'rgba(15,18,24,0.22)';
      ctx.fillRect(Math.random() * 64, Math.random() * 256, 3, 2);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1, 118);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Generates crisp black-and-white checkered finish banner / asphalt line texture.
 */
function createCheckeredTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const sq = 32;
    for (let y = 0; y < 64; y += sq) {
      for (let x = 0; x < 512; x += sq) {
        const isWhite = (x / sq + y / sq) % 2 === 0;
        ctx.fillStyle = isWhite ? '#F4F4F5' : '#111318';
        ctx.fillRect(x, y, sq, sq);
      }
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Generates realistic dark night skyscraper facade with warm & cool lit office windows.
 */
function createBuildingWindowTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#0A0D14';
    ctx.fillRect(0, 0, 256, 512);

    const cols = 10;
    const rows = 32;
    const cw = 256 / cols;
    const rh = 512 / rows;

    for (let r = 0; r < rows; r++) {
      if (r % 9 === 4) continue;
      for (let c = 0; c < cols; c++) {
        const rnd = Math.sin(r * 19.7 + c * 43.1) * 43758.5453;
        const frac = rnd - Math.floor(rnd);
        if (frac > 0.62) {
          if (frac > 0.86) {
            ctx.fillStyle = 'rgba(255, 228, 181, 0.78)';
          } else if (frac > 0.74) {
            ctx.fillStyle = 'rgba(203, 224, 245, 0.55)';
          } else {
            ctx.fillStyle = 'rgba(148, 163, 184, 0.28)';
          }
          ctx.fillRect(c * cw + 4, r * rh + 4, cw - 8, rh - 7);
        } else {
          ctx.fillStyle = 'rgba(25, 32, 46, 0.45)';
          ctx.fillRect(c * cw + 4, r * rh + 4, cw - 8, rh - 7);
        }
      }
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function buildClosedRibbonGeometry(
  curve: THREE.CatmullRomCurve3,
  leftOffset: number,
  rightOffset: number,
  yOffset: number
): THREE.BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i <= SEGMENTS; i++) {
    const u = i === SEGMENTS ? 0 : i / SEGMENTS;
    const s = sampleTrack(curve, u);
    const pL = s.position
      .clone()
      .addScaledVector(s.right, leftOffset)
      .addScaledVector(s.up, yOffset);
    const pR = s.position
      .clone()
      .addScaledVector(s.right, rightOffset)
      .addScaledVector(s.up, yOffset);

    positions.push(pL.x, pL.y, pL.z, pR.x, pR.y, pR.z);
    uvs.push(0, i / SEGMENTS, 1, i / SEGMENTS);

    if (i < SEGMENTS) {
      const a = i * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      indices.push(a, c, b, b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function buildClosedBarrierTube(
  curve: THREE.CatmullRomCurve3,
  sideOffset: number,
  heightOffset: number,
  radius: number
): THREE.TubeGeometry {
  const pts: THREE.Vector3[] = [];
  const count = 160;
  for (let i = 0; i < count; i++) {
    const u = i / count;
    const s = sampleTrack(curve, u);
    pts.push(
      s.position
        .clone()
        .addScaledVector(s.right, sideOffset)
        .addScaledVector(s.up, heightOffset)
    );
  }
  const railCurve = new THREE.CatmullRomCurve3(pts, true);
  return new THREE.TubeGeometry(railCurve, 220, radius, 8, true);
}

const GRANDSTAND_SPECS: GrandstandPlacement[] = [
  // Main Straight West Grandstands (facing Pit Lane & Start/Finish!)
  { u: 0.04, side: -1, length: 26 },
  { u: 0.12, side: -1, length: 26 },
  // Turn 1-2 Outer & Inner Stands
  { u: 0.25, side: -1, length: 24 },
  { u: 0.34, side: -1, length: 24 },
  { u: 0.36, side: 1, length: 22 },
  // Back Stadium S-Curves Stands
  { u: 0.47, side: -1, length: 26 },
  { u: 0.57, side: 1, length: 22 },
  { u: 0.62, side: -1, length: 26 },
  // Final Sweeping Corner Stadium Stands
  { u: 0.76, side: -1, length: 26 },
  { u: 0.85, side: 1, length: 22 },
  { u: 0.91, side: -1, length: 26 },
];

export const TrackEnvironment = memo(function TrackEnvironment({
  curve,
  stepFloatRef,
  leadCarPosRef,
  isFinishingRef,
  activeGateDisplay,
}: TrackEnvironmentProps) {
  const startLightsRef = useRef<Array<THREE.MeshStandardMaterial | null>>([null, null, null, null, null]);
  const fenceInstRef = useRef<THREE.InstancedMesh>(null);
  const lightPoleInstRef = useRef<THREE.InstancedMesh>(null);
  const lightHeadInstRef = useRef<THREE.InstancedMesh>(null);
  const skylineBodyInstRef = useRef<THREE.InstancedMesh>(null);
  const skylineRoofInstRef = useRef<THREE.InstancedMesh>(null);

  const asphalt = useMemo(() => createAsphaltTextures(), []);
  const curbTex = useMemo(() => createCurbTexture(), []);
  const windowTex = useMemo(() => createBuildingWindowTexture(), []);
  const checkeredTex = useMemo(() => createCheckeredTexture(), []);

  // Seamless closed-loop road, runoff, kerbs, Jersey walls, Armco guardrails, subtle perimeter LEDs
  const {
    roadGeo,
    leftRunoffGeo,
    rightRunoffGeo,
    leftCurbGeo,
    rightCurbGeo,
    leftWallGeo,
    rightWallGeo,
    leftArmcoGeo,
    rightArmcoGeo,
    leftAccentGeo,
    rightAccentGeo,
  } = useMemo(() => {
    return {
      roadGeo: buildClosedRibbonGeometry(curve, -ROAD_HALF_WIDTH, ROAD_HALF_WIDTH, 0),
      leftRunoffGeo: buildClosedRibbonGeometry(curve, -ROAD_HALF_WIDTH - 2.6, -ROAD_HALF_WIDTH - 0.85, -0.02),
      rightRunoffGeo: buildClosedRibbonGeometry(curve, ROAD_HALF_WIDTH + 0.85, ROAD_HALF_WIDTH + 2.6, -0.02),
      leftCurbGeo: buildClosedRibbonGeometry(curve, -ROAD_HALF_WIDTH - 0.88, -ROAD_HALF_WIDTH, 0.025),
      rightCurbGeo: buildClosedRibbonGeometry(curve, ROAD_HALF_WIDTH, ROAD_HALF_WIDTH + 0.88, 0.025),
      leftWallGeo: buildClosedBarrierTube(curve, -ROAD_HALF_WIDTH - 2.25, 0.48, 0.42),
      rightWallGeo: buildClosedBarrierTube(curve, ROAD_HALF_WIDTH + 2.25, 0.48, 0.42),
      leftArmcoGeo: buildClosedBarrierTube(curve, -ROAD_HALF_WIDTH - 1.9, 0.72, 0.09),
      rightArmcoGeo: buildClosedBarrierTube(curve, ROAD_HALF_WIDTH + 1.9, 0.72, 0.09),
      leftAccentGeo: buildClosedBarrierTube(curve, -ROAD_HALF_WIDTH - 1.92, 0.96, 0.032),
      rightAccentGeo: buildClosedBarrierTube(curve, ROAD_HALF_WIDTH + 1.92, 0.96, 0.032),
    };
  }, [curve]);

  // FIA Catch-Fence uprights around the entire closed circuit
  const fencePosts = useMemo(() => {
    const list: Array<{ pos: THREE.Vector3; yaw: number }> = [];
    const count = 76;
    for (let i = 0; i < count; i++) {
      const u = i / count;
      const s = sampleTrack(curve, u);
      const yaw = Math.atan2(-s.tangent.x, -s.tangent.z);
      for (const side of [-1, 1]) {
        const pos = s.position.clone().addScaledVector(s.right, side * (ROAD_HALF_WIDTH + 2.45));
        list.push({ pos, yaw });
      }
    }
    return list;
  }, [curve]);

  // Marina Bay-style Stadium Floodlight Towers spaced evenly around the full loop
  const stadiumLights = useMemo(() => {
    const arr: Array<{ pos: THREE.Vector3; yaw: number; side: number }> = [];
    const count = 24;
    for (let i = 0; i < count; i++) {
      const u = i / count;
      const side = i % 2 === 0 ? -1 : 1;
      const s = sampleTrack(curve, u);
      const pos = s.position.clone().addScaledVector(s.right, side * (ROAD_HALF_WIDTH + 6.5));
      const yaw = Math.atan2(-s.tangent.x, -s.tangent.z);
      arr.push({ pos, yaw, side });
    }
    return arr;
  }, [curve]);

  // Covered Tiered Spectator Grandstands on BOTH sides of the circuit (exact match to SpectatorCrowd)
  const grandstands = useMemo(() => {
    return GRANDSTAND_SPECS.map((spec) => {
      const s = sampleTrack(curve, spec.u);
      const pos = s.position.clone().addScaledVector(s.right, spec.side * (ROAD_HALF_WIDTH + 10.6));
      const yaw = Math.atan2(-s.tangent.x, -s.tangent.z);
      return { pos, yaw, side: spec.side, length: spec.length };
    });
  }, [curve]);

  // Illuminated Pit-Lane Garages & Pit-Wall Command Stand on the right side of the Main Straight
  const pitComplex = useMemo(() => {
    const s = sampleTrack(curve, 0.085);
    const yaw = Math.atan2(-s.tangent.x, -s.tangent.z);
    return {
      pitWallPos: s.position.clone().addScaledVector(s.right, ROAD_HALF_WIDTH + 4.4),
      garagePos: s.position.clone().addScaledVector(s.right, ROAD_HALF_WIDTH + 13.8),
      yaw,
    };
  }, [curve]);

  // Trackside Giant Jumbotron LED Screens
  const jumbotrons = useMemo(() => {
    return [
      { u: 0.21, side: 1 as const },
      { u: 0.54, side: -1 as const },
      { u: 0.82, side: -1 as const },
    ].map(({ u, side }) => {
      const s = sampleTrack(curve, u);
      const pos = s.position.clone().addScaledVector(s.right, side * (ROAD_HALF_WIDTH + 8.4));
      const trackYaw = Math.atan2(-s.tangent.x, -s.tangent.z);
      // Angle screen slightly toward approaching drivers & grandstand viewers
      const yaw = trackYaw + (side === -1 ? 0.52 : -0.52);
      return { pos, yaw };
    });
  }, [curve]);

  // 360-degree Night Metropolis Horizon Skyline surrounding the closed loop
  const skylineBuildings = useMemo(() => {
    const centerX = 58;
    const centerZ = 2;
    const list: Array<{ x: number; z: number; w: number; h: number; d: number; spire?: boolean; beacon?: boolean }> = [
      { x: 0, z: -260, w: 22, h: 78, d: 18, spire: true, beacon: true },
    ];
    const count = 68;
    for (let i = 0; i < count; i++) {
      const angle = (i / count) * Math.PI * 2;
      const radius = 205 + ((i * 29) % 72);
      const x = centerX + Math.cos(angle) * radius;
      const z = centerZ + Math.sin(angle) * radius;
      const h = 24 + ((i * 37) % 58);
      const w = 11 + ((i * 13) % 11);
      const d = 11 + ((i * 11) % 10);
      list.push({
        x,
        z,
        w,
        h,
        d,
        beacon: h > 60,
      });
    }
    return list;
  }, []);

  // Permanent Sector Timing Bridges around the closed circuit
  const sectorBridges = useMemo(() => {
    return [
      { u: 0.39, label: 'SEKTOR 1 · TELEMETRIA' },
      { u: 0.71, label: 'SEKTOR 2 · POMIAR CZASU' },
    ].map(({ u, label }) => {
      const s = sampleTrack(curve, u);
      return {
        pos: s.position,
        yaw: Math.atan2(-s.tangent.x, -s.tangent.z),
        label,
      };
    });
  }, [curve]);

  // Permanent Start / Finish Timing Gantry (every 1 full lap crosses right under this bridge!)
  const startFinishGate = useMemo(() => {
    const s = sampleTrack(curve, START_GANTRY_U);
    return {
      pos: s.position,
      yaw: Math.atan2(-s.tangent.x, -s.tangent.z),
    };
  }, [curve]);

  // Populate GPU-instanced static scenery once (replaces ~350 individual draw calls with 5!)
  useEffect(() => {
    const obj = new THREE.Object3D();

    if (fenceInstRef.current) {
      fencePosts.forEach((fp, idx) => {
        obj.position.set(fp.pos.x, fp.pos.y + 1.55, fp.pos.z);
        obj.rotation.set(0, fp.yaw, 0);
        obj.scale.set(1, 1, 1);
        obj.updateMatrix();
        fenceInstRef.current!.setMatrixAt(idx, obj.matrix);
      });
      fenceInstRef.current.instanceMatrix.needsUpdate = true;
    }

    if (lightPoleInstRef.current && lightHeadInstRef.current) {
      const poleMat = new THREE.Matrix4();
      const headLocal = new THREE.Matrix4();
      const parentObj = new THREE.Object3D();
      const childObj = new THREE.Object3D();

      stadiumLights.forEach((sl, idx) => {
        parentObj.position.copy(sl.pos);
        parentObj.rotation.set(0, sl.yaw, 0);
        parentObj.scale.set(1, 1, 1);
        parentObj.updateMatrix();

        childObj.position.set(0, 7.8, 0);
        childObj.rotation.set(0, 0, 0);
        childObj.scale.set(1, 1, 1);
        childObj.updateMatrix();
        poleMat.multiplyMatrices(parentObj.matrix, childObj.matrix);
        lightPoleInstRef.current!.setMatrixAt(idx, poleMat);

        childObj.position.set(-sl.side * 1.15, 15.1, 0);
        childObj.rotation.set(0, 0, sl.side * 0.42);
        childObj.scale.set(1, 1, 1);
        childObj.updateMatrix();
        headLocal.multiplyMatrices(parentObj.matrix, childObj.matrix);
        lightHeadInstRef.current!.setMatrixAt(idx, headLocal);
      });
      lightPoleInstRef.current.instanceMatrix.needsUpdate = true;
      lightHeadInstRef.current.instanceMatrix.needsUpdate = true;
    }

    if (skylineBodyInstRef.current && skylineRoofInstRef.current) {
      skylineBuildings.forEach((b, idx) => {
        obj.position.set(b.x, b.h / 2 - 0.8, b.z);
        obj.rotation.set(0, 0, 0);
        obj.scale.set(b.w, b.h, b.d);
        obj.updateMatrix();
        skylineBodyInstRef.current!.setMatrixAt(idx, obj.matrix);

        obj.position.set(b.x, b.h - 0.45, b.z);
        obj.rotation.set(0, 0, 0);
        obj.scale.set(b.w + 0.3, 0.7, b.d + 0.3);
        obj.updateMatrix();
        skylineRoofInstRef.current!.setMatrixAt(idx, obj.matrix);
      });
      skylineBodyInstRef.current.instanceMatrix.needsUpdate = true;
      skylineRoofInstRef.current.instanceMatrix.needsUpdate = true;
    }
  }, [fencePosts, stadiumLights, skylineBuildings]);

  // Animate authentic F1 5-Red-Lights countdown on Start Grid (step = 0)
  useFrame((state) => {
    const step = stepFloatRef.current;
    if (step >= 0.08) return;
    const t = state.clock.elapsedTime;
    const litCount = Math.floor((t * 1.15) % 6);
    startLightsRef.current.forEach((mat, idx) => {
      if (!mat) return;
      const isLit = idx < litCount;
      mat.color.set(isLit ? '#EF4444' : '#261419');
      mat.emissive.set('#FF1E2D');
      mat.emissiveIntensity = isLit ? 3.2 : 0.05;
    });
  });

  return (
    <group>
      {/* Subtle static night starfield (zero per-frame animation cost) */}
      <Stars radius={340} depth={85} count={500} factor={2.7} saturation={0.1} fade speed={0} />

      {/* Ground Terrain Paddock Plane covering the entire closed loop */}
      <mesh position={[58, -0.35, 2]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[1050, 1050]} />
        <meshStandardMaterial color="#0A0D13" roughness={0.92} metalness={0.08} />
      </mesh>

      {/* Seamless Closed-Loop Wet Night Asphalt Circuit */}
      <mesh geometry={roadGeo}>
        <meshStandardMaterial
          map={asphalt.map}
          roughnessMap={asphalt.roughnessMap}
          roughness={0.58}
          metalness={0.18}
        />
      </mesh>

      {/* Painted Checkered Start/Finish Line on Wet Tarmac */}
      <mesh
        position={[startFinishGate.pos.x, startFinishGate.pos.y + 0.025, startFinishGate.pos.z]}
        rotation={[-Math.PI / 2, 0, startFinishGate.yaw]}
      >
        <planeGeometry args={[ROAD_HALF_WIDTH * 1.95, 1.45]} />
        <meshStandardMaterial map={checkeredTex} roughness={0.65} metalness={0.1} />
      </mesh>

      {/* Paved Runoff Aprons */}
      <mesh geometry={leftRunoffGeo} receiveShadow>
        <meshStandardMaterial color="#12151C" roughness={0.82} metalness={0.08} />
      </mesh>
      <mesh geometry={rightRunoffGeo} receiveShadow>
        <meshStandardMaterial color="#12151C" roughness={0.82} metalness={0.08} />
      </mesh>

      {/* Weathered FIA Red/White Rumble Kerbs */}
      <mesh geometry={leftCurbGeo} receiveShadow>
        <meshStandardMaterial map={curbTex} roughness={0.72} metalness={0.05} />
      </mesh>
      <mesh geometry={rightCurbGeo} receiveShadow>
        <meshStandardMaterial map={curbTex} roughness={0.72} metalness={0.05} />
      </mesh>

      {/* Concrete Jersey Safety Barriers */}
      <mesh geometry={leftWallGeo} receiveShadow>
        <meshStandardMaterial color="#272B33" roughness={0.86} metalness={0.06} />
      </mesh>
      <mesh geometry={rightWallGeo} receiveShadow>
        <meshStandardMaterial color="#272B33" roughness={0.86} metalness={0.06} />
      </mesh>

      {/* Galvanized Steel Armco Guardrails */}
      <mesh geometry={leftArmcoGeo}>
        <meshStandardMaterial color="#64748B" metalness={0.84} roughness={0.32} />
      </mesh>
      <mesh geometry={rightArmcoGeo}>
        <meshStandardMaterial color="#64748B" metalness={0.84} roughness={0.32} />
      </mesh>

      {/* Subtle Las-Vegas-style perimeter LED guide lines */}
      <mesh geometry={leftAccentGeo}>
        <meshStandardMaterial
          color="#E11D48"
          emissive="#E11D48"
          emissiveIntensity={1.4}
          toneMapped={false}
        />
      </mesh>
      <mesh geometry={rightAccentGeo}>
        <meshStandardMaterial
          color="#0EA5E9"
          emissive="#0EA5E9"
          emissiveIntensity={1.4}
          toneMapped={false}
        />
      </mesh>

      {/* FIA Steel Catch-Fence Uprights (GPU Instanced: 1 draw call instead of 152) */}
      <instancedMesh ref={fenceInstRef} args={[undefined, undefined, fencePosts.length]} frustumCulled={false}>
        <boxGeometry args={[0.09, 3.1, 0.09]} />
        <meshStandardMaterial color="#333945" metalness={0.78} roughness={0.42} />
      </instancedMesh>

      {/* Covered Tiered Spectator Grandstands on BOTH sides of the track */}
      {grandstands.map((gs, idx) => (
        <group key={idx} position={gs.pos} rotation={[0, gs.yaw, 0]}>
          {/* 5 Concrete Spectator Tiers stepping back along gs.side */}
          {[0, 1, 2, 3, 4].map((tier) => (
            <mesh key={tier} position={[gs.side * tier * 1.38, 0.36 + tier * 0.88, 0]} receiveShadow>
              <boxGeometry args={[1.4, 0.72, gs.length]} />
              <meshStandardMaterial color={tier % 2 === 0 ? '#1C2028' : '#262C38'} roughness={0.86} />
            </mesh>
          ))}
          {/* Rear Windbreak Wall */}
          <mesh position={[gs.side * 6.4, 3.85, 0]}>
            <boxGeometry args={[0.35, 7.7, gs.length + 0.3]} />
            <meshStandardMaterial color="#141820" roughness={0.8} metalness={0.22} />
          </mesh>
          {/* Cantilevered Stadium Roof Canopy */}
          <mesh position={[gs.side * 2.8, 7.65, 0]} rotation={[0, 0, gs.side * 0.08]}>
            <boxGeometry args={[8.2, 0.28, gs.length + 0.8]} />
            <meshStandardMaterial color="#202530" metalness={0.72} roughness={0.36} />
          </mesh>
          {/* Warm Under-Canopy Crowd Illumination Strip */}
          <mesh position={[gs.side * 0.8, 7.38, 0]}>
            <boxGeometry args={[0.24, 0.09, gs.length - 1.5]} />
            <meshStandardMaterial
              color="#FFF4E0"
              emissive="#FFE8C2"
              emissiveIntensity={1.85}
              toneMapped={false}
            />
          </mesh>
          {/* Front Steel Safety Handrail */}
          <mesh position={[-gs.side * 0.65, 1.05, 0]}>
            <boxGeometry args={[0.08, 0.08, gs.length]} />
            <meshStandardMaterial color="#64748B" metalness={0.8} roughness={0.35} />
          </mesh>
        </group>
      ))}

      {/* Pit-Wall Command Stand & Illuminated F1 Team Garages Complex (Main Straight Right Side) */}
      <group position={pitComplex.pitWallPos} rotation={[0, pitComplex.yaw, 0]}>
        {/* Pit-Wall Desk & Telemetry Canopy for the 16 Race Engineers */}
        <mesh position={[0, 0.45, 0]}>
          <boxGeometry args={[1.5, 0.9, 54]} />
          <meshStandardMaterial color="#181C24" roughness={0.75} metalness={0.3} />
        </mesh>
        {/* Glowing Engineer Telemetry Screens facing the Pit Crew */}
        {[-20, -12, -4, 4, 12, 20].map((zOff) => (
          <mesh key={zOff} position={[-0.42, 1.38, zOff]}>
            <boxGeometry args={[0.12, 0.48, 3.8]} />
            <meshStandardMaterial
              color="#0EA5E9"
              emissive="#38BDF8"
              emissiveIntensity={0.85}
              roughness={0.25}
            />
          </mesh>
        ))}
        {/* Pit-Wall Roof Canopy */}
        <mesh position={[0.1, 2.75, 0]}>
          <boxGeometry args={[2.2, 0.14, 54.4]} />
          <meshStandardMaterial color="#222733" metalness={0.78} roughness={0.32} />
        </mesh>
        {/* Pit-Wall Light Strip */}
        <mesh position={[-0.2, 2.64, 0]}>
          <boxGeometry args={[0.16, 0.06, 52]} />
          <meshStandardMaterial
            color="#FFF7E6"
            emissive="#FFF1D6"
            emissiveIntensity={1.8}
            toneMapped={false}
          />
        </mesh>
      </group>

      {/* Two-Story Night F1 Pit Garages + Paddock Club VIP Suites */}
      <group position={pitComplex.garagePos} rotation={[0, pitComplex.yaw, 0]}>
        <mesh position={[0, 4.4, 0]} receiveShadow>
          <boxGeometry args={[9.5, 8.8, 66]} />
          <meshStandardMaterial color="#131720" roughness={0.78} metalness={0.28} />
        </mesh>
        {/* Illuminated Ground-Floor Team Garage Bays */}
        {[-24, -14.4, -4.8, 4.8, 14.4, 24].map((zOff, idx) => (
          <group key={zOff} position={[-4.78, 2.1, zOff]}>
            <mesh rotation={[0, -Math.PI / 2, 0]}>
              <planeGeometry args={[7.2, 3.6]} />
              <meshStandardMaterial
                color="#1E293B"
                emissive={idx < 3 ? '#FDE68A' : '#BAE6FD'}
                emissiveIntensity={0.48}
                roughness={0.4}
              />
            </mesh>
            {/* Team Bay Header Accent */}
            <mesh position={[-0.04, 2.05, 0]}>
              <boxGeometry args={[0.08, 0.24, 7.4]} />
              <meshStandardMaterial
                color={idx < 3 ? '#E11D48' : '#0EA5E9'}
                emissive={idx < 3 ? '#E11D48' : '#0EA5E9'}
                emissiveIntensity={1.25}
                toneMapped={false}
              />
            </mesh>
          </group>
        ))}
        {/* 2nd Floor Glass VIP Paddock Club Gallery */}
        <mesh position={[-4.79, 6.4, 0]} rotation={[0, -Math.PI / 2, 0]}>
          <planeGeometry args={[62, 2.5]} />
          <meshStandardMaterial
            color="#1E293B"
            emissive="#FFF3D6"
            emissiveIntensity={0.42}
            roughness={0.2}
            metalness={0.7}
          />
        </mesh>
        {/* Pit Building Rooftop Parapet */}
        <mesh position={[-4.75, 8.85, 0]}>
          <boxGeometry args={[0.35, 0.4, 66.2]} />
          <meshStandardMaterial color="#272D3B" metalness={0.75} roughness={0.35} />
        </mesh>
      </group>

      {/* Giant Trackside Broadcast Jumbotron LED Screens */}
      {jumbotrons.map((jb, idx) => (
        <group key={idx} position={jb.pos} rotation={[0, jb.yaw, 0]}>
          <mesh position={[0, 3.6, 0]}>
            <cylinderGeometry args={[0.26, 0.34, 7.2, 10]} />
            <meshStandardMaterial color="#232834" metalness={0.82} roughness={0.35} />
          </mesh>
          <mesh position={[0, 7.4, 0]}>
            <boxGeometry args={[9.4, 4.4, 0.45]} />
            <meshStandardMaterial color="#0F1218" metalness={0.7} roughness={0.38} />
          </mesh>
          <mesh position={[0, 7.4, 0.24]}>
            <planeGeometry args={[8.8, 3.8]} />
            <meshStandardMaterial
              color="#0B1120"
              emissive="#1E293B"
              emissiveIntensity={0.55}
              roughness={0.3}
            />
          </mesh>
          <Suspense fallback={null}>
            <Text
              position={[0, 8.2, 0.28]}
              fontSize={0.52}
              color="#F8FAFC"
              anchorX="center"
              anchorY="middle"
              letterSpacing={0.1}
            >
              {activeGateDisplay.title}
            </Text>
            {activeGateDisplay.leftText && (
              <Text
                position={[-2.1, 6.85, 0.28]}
                fontSize={0.48}
                color="#FB7185"
                anchorX="center"
                anchorY="middle"
              >
                {activeGateDisplay.leftText}
              </Text>
            )}
            {activeGateDisplay.rightText && (
              <Text
                position={[2.1, 6.85, 0.28]}
                fontSize={0.48}
                color="#38BDF8"
                anchorX="center"
                anchorY="middle"
              >
                {activeGateDisplay.rightText}
              </Text>
            )}
          </Suspense>
        </group>
      ))}

      {/* Permanent Start / Finish Timing Gantry (1 Lap = 1 Year + 5 Red Start Lights + Checkered Finish!) */}
      <group position={startFinishGate.pos} rotation={[0, startFinishGate.yaw, 0]}>
        {[-ROAD_HALF_WIDTH - 2.35, ROAD_HALF_WIDTH + 2.35].map((x) => (
          <group key={x} position={[x, 3.7, 0]}>
            <mesh castShadow>
              <boxGeometry args={[0.48, 7.4, 0.48]} />
              <meshStandardMaterial color="#232833" metalness={0.82} roughness={0.34} />
            </mesh>
            <mesh position={[0, 0, 0.26]}>
              <boxGeometry args={[0.07, 5.2, 0.04]} />
              <meshStandardMaterial
                color={activeGateDisplay.accentColor}
                emissive={activeGateDisplay.accentColor}
                emissiveIntensity={1.45}
                toneMapped={false}
              />
            </mesh>
          </group>
        ))}

        {/* Overhead Steel Timing Fascia */}
        <mesh position={[0, 7.15, 0]} castShadow>
          <boxGeometry args={[ROAD_HALF_WIDTH * 2 + 5.4, 1.08, 0.68]} />
          <meshStandardMaterial color="#12151D" metalness={0.8} roughness={0.3} />
        </mesh>

        {/* Checkered Banner on Finish, otherwise Leader Accent Strip */}
        {activeGateDisplay.isFinish ? (
          <mesh position={[0, 6.38, 0.36]}>
            <planeGeometry args={[ROAD_HALF_WIDTH * 2 + 3.8, 0.48]} />
            <meshStandardMaterial map={checkeredTex} roughness={0.45} />
          </mesh>
        ) : (
          <mesh position={[0, 6.58, 0]}>
            <boxGeometry args={[ROAD_HALF_WIDTH * 2 + 4.6, 0.06, 0.72]} />
            <meshStandardMaterial
              color={activeGateDisplay.accentColor}
              emissive={activeGateDisplay.accentColor}
              emissiveIntensity={1.5}
              toneMapped={false}
            />
          </mesh>
        )}

        {/* Authentic 5-Red-Lights Countdown Pods (visible on Start Grid) */}
        {activeGateDisplay.isStartGrid &&
          [-3.2, -1.6, 0, 1.6, 3.2].map((x, idx) => (
            <group key={x} position={[x, 6.1, 0.14]}>
              <mesh>
                <boxGeometry args={[0.68, 1.02, 0.3]} />
                <meshStandardMaterial color="#0E1016" roughness={0.45} metalness={0.6} />
              </mesh>
              <mesh position={[0, -0.18, 0.165]}>
                <circleGeometry args={[0.2, 20]} />
                <meshStandardMaterial
                  ref={(el) => {
                    startLightsRef.current[idx] = el;
                  }}
                  color="#EF4444"
                  emissive="#FF1E2D"
                  emissiveIntensity={2.5}
                  toneMapped={false}
                />
              </mesh>
            </group>
          ))}

        <Suspense fallback={null}>
          <Text
            position={[0, 7.16, 0.38]}
            fontSize={0.5}
            color="#FAFAFA"
            anchorX="center"
            anchorY="middle"
            letterSpacing={0.12}
          >
            {activeGateDisplay.title}
          </Text>
          {activeGateDisplay.leftText && (
            <Text
              position={[-4.8, 7.16, 0.38]}
              fontSize={0.34}
              color="#FB7185"
              anchorX="center"
              anchorY="middle"
            >
              {activeGateDisplay.leftText}
            </Text>
          )}
          {activeGateDisplay.rightText && (
            <Text
              position={[4.8, 7.16, 0.38]}
              fontSize={0.34}
              color="#38BDF8"
              anchorX="center"
              anchorY="middle"
            >
              {activeGateDisplay.rightText}
            </Text>
          )}
        </Suspense>
      </group>

      {/* Permanent Steel Sector Bridges around the Closed Loop */}
      {sectorBridges.map((sb, idx) => (
        <group key={idx} position={sb.pos} rotation={[0, sb.yaw, 0]}>
          {[-ROAD_HALF_WIDTH - 2.35, ROAD_HALF_WIDTH + 2.35].map((x) => (
            <mesh key={x} position={[x, 3.3, 0]}>
              <boxGeometry args={[0.36, 6.6, 0.36]} />
              <meshStandardMaterial color="#252A36" metalness={0.82} roughness={0.36} />
            </mesh>
          ))}
          <mesh position={[0, 6.45, 0]}>
            <boxGeometry args={[ROAD_HALF_WIDTH * 2 + 5.2, 0.72, 0.44]} />
            <meshStandardMaterial color="#141820" metalness={0.78} roughness={0.32} />
          </mesh>
          <Suspense fallback={null}>
            <Text
              position={[0, 6.46, 0.26]}
              fontSize={0.34}
              color="#A1A1AA"
              anchorX="center"
              anchorY="middle"
              letterSpacing={0.14}
            >
              {sb.label}
            </Text>
          </Suspense>
        </group>
      ))}

      {/* Realistic Animated Spectators (~1,400+ fans), Camera Flashes, Pit Crew & FIA Flag Marshals */}
      <SpectatorCrowd
        curve={curve}
        grandstands={GRANDSTAND_SPECS}
        roadHalfWidth={ROAD_HALF_WIDTH}
        leadCarPosRef={leadCarPosRef}
        isFinishingRef={isFinishingRef}
      />

      {/* Stadium Floodlight Towers (GPU Instanced: 2 draw calls instead of 72) */}
      <instancedMesh ref={lightPoleInstRef} args={[undefined, undefined, stadiumLights.length]} frustumCulled={false}>
        <cylinderGeometry args={[0.14, 0.26, 15.6, 8]} />
        <meshStandardMaterial color="#272C37" metalness={0.84} roughness={0.36} />
      </instancedMesh>
      <instancedMesh ref={lightHeadInstRef} args={[undefined, undefined, stadiumLights.length]} frustumCulled={false}>
        <boxGeometry args={[1.65, 0.52, 0.36]} />
        <meshStandardMaterial
          color="#FFF9F0"
          emissive="#FFF6E8"
          emissiveIntensity={2.6}
          toneMapped={false}
        />
      </instancedMesh>

      {/* 360-Degree Night Metropolis Skyline (GPU Instanced: 2 draw calls instead of ~150) */}
      <instancedMesh ref={skylineBodyInstRef} args={[undefined, undefined, skylineBuildings.length]} frustumCulled={false}>
        <boxGeometry args={[1, 1, 1]} />
        <meshStandardMaterial
          map={windowTex}
          emissiveMap={windowTex}
          emissive="#E2E8F0"
          emissiveIntensity={0.62}
          color="#101520"
          roughness={0.65}
          metalness={0.35}
        />
      </instancedMesh>
      <instancedMesh ref={skylineRoofInstRef} args={[undefined, undefined, skylineBuildings.length]} frustumCulled={false}>
        <boxGeometry args={[1, 1, 1]} />
        <meshStandardMaterial color="#181E2C" roughness={0.7} metalness={0.4} />
      </instancedMesh>
      {/* Hero Spire Landmark */}
      <group position={[0, 38.2, -260]}>
        <mesh position={[0, 50, 0]}>
          <boxGeometry args={[12, 22, 12]} />
          <meshStandardMaterial
            map={windowTex}
            emissiveMap={windowTex}
            emissive="#FFE4B5"
            emissiveIntensity={0.45}
            color="#161C28"
            roughness={0.65}
          />
        </mesh>
        <mesh position={[0, 73, 0]}>
          <cylinderGeometry args={[0.25, 2.1, 26, 8]} />
          <meshStandardMaterial color="#272E3D" metalness={0.6} roughness={0.4} />
        </mesh>
        <mesh position={[0, 86.5, 0]}>
          <sphereGeometry args={[0.45, 8, 8]} />
          <meshStandardMaterial
            color="#EF4444"
            emissive="#FF1E2D"
            emissiveIntensity={2.8}
            toneMapped={false}
          />
        </mesh>
      </group>
    </group>
  );
});
