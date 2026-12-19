import { memo, useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { sampleTrack } from './trackMath';

export interface GrandstandPlacement {
  u: number;
  side: -1 | 1;
  length: number;
}

interface SpectatorCrowdProps {
  curve: THREE.CatmullRomCurve3;
  grandstands: GrandstandPlacement[];
  roadHalfWidth: number;
  leadCarPosRef: React.MutableRefObject<THREE.Vector3>;
  isFinishingRef: React.MutableRefObject<boolean>;
}

interface PersonSeed {
  basePos: THREE.Vector3;
  facingYaw: number;
  heightScale: number;
  widthScale: number;
  phase: number;
  bobSpeed: number;
  jacketColor: THREE.Color;
  pantsColor: THREE.Color;
  skinColor: THREE.Color;
  capColor: THREE.Color;
  hasCap: boolean;
  isCheerer: boolean;
  seated: boolean;
}

interface FlashSeed {
  pos: THREE.Vector3;
  phase: number;
  rate: number;
}

interface MarshalSeed {
  pos: THREE.Vector3;
  facingYaw: number;
  flagSide: number;
  phase: number;
}

function hash01(n: number): number {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453123;
  return x - Math.floor(x);
}

const JACKET_PALETTE = [
  '#1F242D', // Charcoal jacket
  '#1E293B', // Deep navy
  '#27272A', // Matte black hoodie
  '#334155', // Slate blue
  '#3F3F46', // Heather dark grey
  '#9F1239', // Scuderia crimson fan jersey
  '#BE123C', // Team red polo
  '#0369A1', // Racing blue team jacket
  '#0C4A6E', // Deep motorsport blue
  '#D4D4D8', // Cream / light grey hoodie
  '#365314', // Dark olive jacket
  '#52525B', // Medium grey sweatshirt
  '#7C2D12', // Rust / dark terracotta
  '#E4E4E7', // Crisp white tee
];

const PANTS_PALETTE = ['#14161B', '#1C1F26', '#1E2530', '#27272A', '#2D2A26'];
const SKIN_PALETTE = ['#E8C2A2', '#D8A684', '#C68E68', '#F0CEB2', '#A87352', '#8C5B3E'];
const CAP_PALETTE = ['#18181B', '#9F1239', '#0369A1', '#E4E4E7', '#27272A', '#334155'];

function createCheckeredFlagTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 96;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const sq = 16;
    for (let y = 0; y < 96; y += sq) {
      for (let x = 0; x < 128; x += sq) {
        ctx.fillStyle = (x / sq + y / sq) % 2 === 0 ? '#F4F4F5' : '#111318';
        ctx.fillRect(x, y, sq, sq);
      }
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Photorealistic GPU-instanced Motorsport Crowd & Trackside Personnel:
 * - ~1,300+ multi-part spectators packed into covered grandstands on both sides of the circuit
 * - ~200+ standing fans behind the catch-fences watching corners up close
 * - Pit-wall race engineers watching from the illuminated Pit-Wall Command Stand
 * - FIA trackside marshals in high-vis jackets waving green/checkered flags
 * - Organic proximity-reactive cheering & DSLR/smartphone camera flashes as F1 cars roar past!
 */
export const SpectatorCrowd = memo(function SpectatorCrowd({
  curve,
  grandstands,
  roadHalfWidth,
  leadCarPosRef,
  isFinishingRef,
}: SpectatorCrowdProps) {
  const legsMeshRef = useRef<THREE.InstancedMesh>(null);
  const torsoMeshRef = useRef<THREE.InstancedMesh>(null);
  const headMeshRef = useRef<THREE.InstancedMesh>(null);
  const capMeshRef = useRef<THREE.InstancedMesh>(null);
  const armLMeshRef = useRef<THREE.InstancedMesh>(null);
  const armRMeshRef = useRef<THREE.InstancedMesh>(null);
  const flashMeshRef = useRef<THREE.InstancedMesh>(null);

  const marshalFlagRefs = useRef<Array<THREE.Group | null>>([]);
  const marshalFlagMatRefs = useRef<Array<THREE.MeshStandardMaterial | null>>([]);

  const checkeredFlagTex = useMemo(() => createCheckeredFlagTexture(), []);
  const dummy = useMemo(() => new THREE.Object3D(), []);
  const crowdAccumRef = useRef(0);
  const wasActiveRef = useRef<Uint8Array | null>(null);

  // Build deterministic spectator, trackside fan, pit-wall engineer, marshal & flash placements
  const { people, cheererIndices, flashes, marshals } = useMemo(() => {
    const list: PersonSeed[] = [];
    const cheerers: number[] = [];
    const flashList: FlashSeed[] = [];
    let seed = 1;

    const pushPerson = (
      pos: THREE.Vector3,
      facingYaw: number,
      seated: boolean,
      forceJacket?: string,
      forceCap?: string,
      cheerChance = 0.24
    ) => {
      const r1 = hash01(seed++);
      const r2 = hash01(seed++);
      const r3 = hash01(seed++);
      const r4 = hash01(seed++);
      const r5 = hash01(seed++);
      const r6 = hash01(seed++);

      const isCheerer = r5 < cheerChance;
      const idx = list.length;
      if (isCheerer) cheerers.push(idx);

      list.push({
        basePos: pos,
        facingYaw: facingYaw + (r6 - 0.5) * 0.26,
        heightScale: 0.9 + r1 * 0.2,
        widthScale: 0.9 + r2 * 0.22,
        phase: r3 * Math.PI * 2,
        bobSpeed: 2.2 + r4 * 2.2,
        jacketColor: new THREE.Color(
          forceJacket ?? JACKET_PALETTE[Math.floor(r1 * JACKET_PALETTE.length)]
        ),
        pantsColor: new THREE.Color(PANTS_PALETTE[Math.floor(r2 * PANTS_PALETTE.length)]),
        skinColor: new THREE.Color(SKIN_PALETTE[Math.floor(r3 * SKIN_PALETTE.length)]),
        capColor: new THREE.Color(forceCap ?? CAP_PALETTE[Math.floor(r4 * CAP_PALETTE.length)]),
        hasCap: forceCap !== undefined || r6 > 0.36,
        isCheerer,
        seated,
      });
    };

    // 1. Packed Grandstand Spectators across all grandstands (5 tiers × ~22 seats each)
    for (const gs of grandstands) {
      const s = sampleTrack(curve, gs.u);
      const trackYaw = Math.atan2(-s.tangent.x, -s.tangent.z);
      // Local +X points along s.right; left grandstands (side=-1) face +X (yaw + PI/2), right (side=+1) face -X (yaw - PI/2)
      const facingYaw = trackYaw + (gs.side === -1 ? Math.PI / 2 : -Math.PI / 2);
      const seatCount = Math.floor(gs.length / 1.75);

      for (let tier = 0; tier < 5; tier++) {
        const lateralDist = roadHalfWidth + 10.6 + tier * 1.38;
        const tierY = 0.72 + tier * 0.88;

        for (let seat = 0; seat < seatCount; seat++) {
          const occ = hash01(seed++);
          if (occ < 0.14) continue; // natural small gaps between groups

          const along = -gs.length * 0.46 + (seat / Math.max(1, seatCount - 1)) * (gs.length * 0.92);
          const jitterAlong = (hash01(seed++) - 0.5) * 0.28;
          const jitterLat = (hash01(seed++) - 0.5) * 0.18;

          const pos = s.position
            .clone()
            .addScaledVector(s.right, gs.side * (lateralDist + jitterLat))
            .addScaledVector(s.tangent, along + jitterAlong);
          pos.y = s.position.y + tierY;

          pushPerson(pos, facingYaw, true, undefined, undefined, 0.22);

          // Scatter realistic smartphone / DSLR camera flash positions in the stands
          if (hash01(seed++) > 0.962 && flashList.length < 48) {
            flashList.push({
              pos: pos.clone().add(new THREE.Vector3(0, 0.95, 0)),
              phase: hash01(seed++) * Math.PI * 2,
              rate: 1.6 + hash01(seed++) * 2.8,
            });
          }
        }
      }
    }

    // 2. Standing Trackside Fan Zones right behind the FIA catch-fences along corners & straights
    const fanZones: Array<{ uStart: number; uEnd: number; side: -1 | 1; count: number }> = [
      { uStart: 0.11, uEnd: 0.19, side: -1, count: 16 },
      { uStart: 0.24, uEnd: 0.34, side: -1, count: 18 },
      { uStart: 0.26, uEnd: 0.34, side: 1, count: 12 },
      { uStart: 0.44, uEnd: 0.53, side: -1, count: 18 },
      { uStart: 0.59, uEnd: 0.68, side: -1, count: 16 },
      { uStart: 0.75, uEnd: 0.85, side: -1, count: 18 },
      { uStart: 0.88, uEnd: 0.96, side: -1, count: 16 },
    ];

    for (const zone of fanZones) {
      for (let i = 0; i < zone.count; i++) {
        const frac = i / Math.max(1, zone.count - 1);
        const u = zone.uStart + frac * (zone.uEnd - zone.uStart) + (hash01(seed++) - 0.5) * 0.004;
        const s = sampleTrack(curve, u);
        const trackYaw = Math.atan2(-s.tangent.x, -s.tangent.z);
        const facingYaw = trackYaw + (zone.side === -1 ? Math.PI / 2 : -Math.PI / 2);

        const rowDepth = hash01(seed++) > 0.55 ? 1.15 : 0.0;
        const lateralDist = roadHalfWidth + 3.45 + rowDepth + (hash01(seed++) - 0.5) * 0.35;
        const pos = s.position.clone().addScaledVector(s.right, zone.side * lateralDist);
        pos.y = s.position.y;

        pushPerson(pos, facingYaw, false, undefined, undefined, 0.36);

        if (hash01(seed++) > 0.96 && flashList.length < 56) {
          flashList.push({
            pos: pos.clone().add(new THREE.Vector3(0, 1.45, 0)),
            phase: hash01(seed++) * Math.PI * 2,
            rate: 2.2 + hash01(seed++) * 2.5,
          });
        }
      }
    }

    // 3. Pit-Wall Race Engineers & Crew on the right side of the Main Straight
    for (let i = 0; i < 16; i++) {
      const u = 0.03 + (i / 15) * 0.11;
      const s = sampleTrack(curve, u);
      const trackYaw = Math.atan2(-s.tangent.x, -s.tangent.z);
      const facingYaw = trackYaw - Math.PI / 2;
      const pos = s.position.clone().addScaledVector(s.right, roadHalfWidth + 4.35);
      pos.y = s.position.y + 0.52;
      const teamJacket = i < 8 ? '#881337' : '#075985';
      pushPerson(pos, facingYaw, true, teamJacket, '#111318', 0.05);
    }

    // 4. FIA Trackside Marshals stationed around the circuit (high-vis orange jackets + waving flags)
    const marshalSpecs: Array<{ u: number; side: -1 | 1 }> = [
      { u: 0.095, side: 1 }, // Start/Finish Line Chief Flag Marshal!
      { u: 0.098, side: -1 },
      { u: 0.21, side: 1 },
      { u: 0.36, side: -1 },
      { u: 0.49, side: 1 },
      { u: 0.63, side: 1 },
      { u: 0.77, side: 1 },
      { u: 0.91, side: 1 },
    ];
    const marshalList: MarshalSeed[] = marshalSpecs.map((ms, idx) => {
      const s = sampleTrack(curve, ms.u);
      const trackYaw = Math.atan2(-s.tangent.x, -s.tangent.z);
      const facingYaw = trackYaw + (ms.side === -1 ? Math.PI / 2 : -Math.PI / 2);
      const pos = s.position.clone().addScaledVector(s.right, ms.side * (roadHalfWidth + 3.05));
      pos.y = s.position.y;
      return {
        pos,
        facingYaw,
        flagSide: ms.side,
        phase: idx * 0.9,
      };
    });

    return {
      people: list,
      cheererIndices: cheerers,
      flashes: flashList,
      marshals: marshalList,
    };
  }, [curve, grandstands, roadHalfWidth]);

  // Initialize static instance colors AND base rest matrices once (never re-upload static legs!)
  useEffect(() => {
    if (!legsMeshRef.current || !torsoMeshRef.current || !headMeshRef.current || !capMeshRef.current) {
      return;
    }

    wasActiveRef.current = new Uint8Array(people.length);

    people.forEach((p, i) => {
      legsMeshRef.current!.setColorAt(i, p.pantsColor);
      torsoMeshRef.current!.setColorAt(i, p.jacketColor);
      headMeshRef.current!.setColorAt(i, p.skinColor);
      capMeshRef.current!.setColorAt(i, p.capColor);

      const baseLegH = p.seated ? 0.42 : 0.76;
      const yGround = p.basePos.y;

      // Static legs / lower body (uploaded once)
      dummy.position.set(p.basePos.x, yGround + baseLegH * 0.5 * p.heightScale, p.basePos.z);
      dummy.rotation.set(0, p.facingYaw, 0);
      dummy.scale.set(p.widthScale, baseLegH * p.heightScale, p.widthScale);
      dummy.updateMatrix();
      legsMeshRef.current!.setMatrixAt(i, dummy.matrix);

      // Rest torso
      const torsoY = yGround + (baseLegH + 0.34) * p.heightScale;
      dummy.position.set(p.basePos.x, torsoY, p.basePos.z);
      dummy.rotation.set(0, p.facingYaw, 0);
      dummy.scale.set(p.widthScale, p.heightScale, p.widthScale);
      dummy.updateMatrix();
      torsoMeshRef.current!.setMatrixAt(i, dummy.matrix);

      // Rest head
      const headY = torsoY + 0.41 * p.heightScale;
      dummy.position.set(p.basePos.x, headY, p.basePos.z);
      dummy.rotation.set(0, p.facingYaw, 0);
      dummy.scale.setScalar(p.heightScale);
      dummy.updateMatrix();
      headMeshRef.current!.setMatrixAt(i, dummy.matrix);

      // Rest cap
      if (p.hasCap) {
        dummy.position.set(p.basePos.x, headY + 0.08 * p.heightScale, p.basePos.z);
        dummy.rotation.set(0.08, p.facingYaw, 0);
        dummy.scale.set(p.heightScale, p.heightScale, p.heightScale * 1.15);
      } else {
        dummy.scale.set(0, 0, 0);
      }
      dummy.updateMatrix();
      capMeshRef.current!.setMatrixAt(i, dummy.matrix);
    });

    legsMeshRef.current.instanceMatrix.needsUpdate = true;
    torsoMeshRef.current.instanceMatrix.needsUpdate = true;
    headMeshRef.current.instanceMatrix.needsUpdate = true;
    capMeshRef.current.instanceMatrix.needsUpdate = true;

    if (legsMeshRef.current.instanceColor) legsMeshRef.current.instanceColor.needsUpdate = true;
    if (torsoMeshRef.current.instanceColor) torsoMeshRef.current.instanceColor.needsUpdate = true;
    if (headMeshRef.current.instanceColor) headMeshRef.current.instanceColor.needsUpdate = true;
    if (capMeshRef.current.instanceColor) capMeshRef.current.instanceColor.needsUpdate = true;

    if (armLMeshRef.current && armRMeshRef.current) {
      dummy.scale.set(0, 0, 0);
      dummy.updateMatrix();
      cheererIndices.forEach((personIdx, ci) => {
        const p = people[personIdx];
        armLMeshRef.current!.setColorAt(ci, p.jacketColor);
        armRMeshRef.current!.setColorAt(ci, p.jacketColor);
        armLMeshRef.current!.setMatrixAt(ci, dummy.matrix);
        armRMeshRef.current!.setMatrixAt(ci, dummy.matrix);
      });
      armLMeshRef.current.instanceMatrix.needsUpdate = true;
      armRMeshRef.current.instanceMatrix.needsUpdate = true;
      if (armLMeshRef.current.instanceColor) armLMeshRef.current.instanceColor.needsUpdate = true;
      if (armRMeshRef.current.instanceColor) armRMeshRef.current.instanceColor.needsUpdate = true;
    }
  }, [people, cheererIndices, dummy]);

  // Animate nearby spectators, cheering arms, camera flashes & FIA flags at ~24Hz (zero 240Hz bottleneck!)
  useFrame((state, delta) => {
    crowdAccumRef.current += delta;
    if (crowdAccumRef.current < 1 / 24) return;
    crowdAccumRef.current = 0;

    const t = state.clock.elapsedTime;
    const carPos = leadCarPosRef.current;
    const finishing = isFinishingRef.current;
    const wasActive = wasActiveRef.current;

    if (torsoMeshRef.current && headMeshRef.current && capMeshRef.current && wasActive) {
      let anyUpdated = false;
      for (let i = 0; i < people.length; i++) {
        const p = people[i];
        const dx = p.basePos.x - carPos.x;
        const dz = p.basePos.z - carPos.z;
        const distSq = dx * dx + dz * dz;
        const inRange = finishing || distSq < 2200;

        if (!inRange) {
          if (wasActive[i] === 0) continue;
          wasActive[i] = 0;
        } else {
          wasActive[i] = 1;
        }

        anyUpdated = true;
        const proximity = distSq < 2200 ? Math.max(0, 1 - Math.sqrt(distSq) / 47) : 0;
        const excitement = finishing ? Math.max(proximity, 0.72) : proximity;

        const bounce = inRange
          ? Math.abs(Math.sin(t * (p.bobSpeed + excitement * 4.2) + p.phase)) *
            (0.025 + excitement * (p.isCheerer ? 0.2 : 0.09))
          : 0;
        const sway = inRange ? Math.sin(t * 1.3 + p.phase) * (0.04 + excitement * 0.08) : 0;
        const standLift = p.seated && inRange ? excitement * 0.16 : 0;

        const baseLegH = p.seated ? 0.42 : 0.76;
        const yGround = p.basePos.y;

        // Torso / Jacket
        const torsoY = yGround + (baseLegH + 0.34 + standLift + bounce) * p.heightScale;
        dummy.position.set(p.basePos.x, torsoY, p.basePos.z);
        dummy.rotation.set(excitement * 0.08, p.facingYaw, sway);
        dummy.scale.set(p.widthScale, p.heightScale, p.widthScale);
        dummy.updateMatrix();
        torsoMeshRef.current.setMatrixAt(i, dummy.matrix);

        // Head
        const headY = torsoY + 0.41 * p.heightScale;
        dummy.position.set(p.basePos.x, headY, p.basePos.z);
        dummy.rotation.set(0, p.facingYaw + sway * 0.7, 0);
        dummy.scale.setScalar(p.heightScale);
        dummy.updateMatrix();
        headMeshRef.current.setMatrixAt(i, dummy.matrix);

        // Cap / Hair
        if (p.hasCap) {
          dummy.position.set(p.basePos.x, headY + 0.08 * p.heightScale, p.basePos.z);
          dummy.rotation.set(0.08, p.facingYaw + sway * 0.7, 0);
          dummy.scale.set(p.heightScale, p.heightScale, p.heightScale * 1.15);
          dummy.updateMatrix();
          capMeshRef.current.setMatrixAt(i, dummy.matrix);
        }
      }

      if (anyUpdated) {
        torsoMeshRef.current.instanceMatrix.needsUpdate = true;
        headMeshRef.current.instanceMatrix.needsUpdate = true;
        capMeshRef.current.instanceMatrix.needsUpdate = true;
      }
    }

    // Raised cheering arms on enthusiastic fans
    if (armLMeshRef.current && armRMeshRef.current) {
      for (let ci = 0; ci < cheererIndices.length; ci++) {
        const p = people[cheererIndices[ci]];
        const dx = p.basePos.x - carPos.x;
        const dz = p.basePos.z - carPos.z;
        const distSq = dx * dx + dz * dz;
        const proximity = distSq < 2500 ? Math.max(0, 1 - Math.sqrt(distSq) / 50) : 0;
        const cheerAmp = finishing ? Math.max(proximity, 0.85) : proximity;

        if (cheerAmp < 0.08) {
          dummy.scale.set(0, 0, 0);
          dummy.updateMatrix();
          armLMeshRef.current.setMatrixAt(ci, dummy.matrix);
          armRMeshRef.current.setMatrixAt(ci, dummy.matrix);
          continue;
        }

        const baseLegH = p.seated ? 0.42 : 0.76;
        const wave = Math.sin(t * (6.5 + cheerAmp * 3) + p.phase) * 0.28;
        const shoulderY = p.basePos.y + (baseLegH + 0.68 + cheerAmp * 0.24) * p.heightScale;

        const rightX = Math.cos(p.facingYaw);
        const rightZ = -Math.sin(p.facingYaw);
        const shoulderOff = 0.24 * p.widthScale;

        // Left raised arm
        dummy.position.set(
          p.basePos.x - rightX * shoulderOff,
          shoulderY + 0.14 * p.heightScale,
          p.basePos.z - rightZ * shoulderOff
        );
        dummy.rotation.set(0, p.facingYaw, 0.28 + wave);
        dummy.scale.set(p.widthScale, p.heightScale * (0.65 + cheerAmp * 0.35), p.widthScale);
        dummy.updateMatrix();
        armLMeshRef.current.setMatrixAt(ci, dummy.matrix);

        // Right raised arm
        dummy.position.set(
          p.basePos.x + rightX * shoulderOff,
          shoulderY + 0.14 * p.heightScale,
          p.basePos.z + rightZ * shoulderOff
        );
        dummy.rotation.set(0, p.facingYaw, -0.28 - wave);
        dummy.scale.set(p.widthScale, p.heightScale * (0.65 + cheerAmp * 0.35), p.widthScale);
        dummy.updateMatrix();
        armRMeshRef.current.setMatrixAt(ci, dummy.matrix);
      }
      armLMeshRef.current.instanceMatrix.needsUpdate = true;
      armRMeshRef.current.instanceMatrix.needsUpdate = true;
    }

    // Realistic smartphone & DSLR camera flash bursts in grandstands as cars approach
    if (flashMeshRef.current) {
      for (let i = 0; i < flashes.length; i++) {
        const f = flashes[i];
        const dx = f.pos.x - carPos.x;
        const dz = f.pos.z - carPos.z;
        const distSq = dx * dx + dz * dz;
        const nearBoost = distSq < 3200 ? 1 : finishing ? 1 : 0.35;

        // Crisp brief shutter flash pulse
        const pulse = Math.sin(t * f.rate + f.phase);
        const threshold = finishing ? 0.91 : nearBoost > 0.5 ? 0.968 : 0.992;
        const active = pulse > threshold;
        const scale = active ? (pulse - threshold) / (1 - threshold) * 0.42 : 0;

        dummy.position.copy(f.pos);
        dummy.rotation.set(0, t * 2, 0);
        dummy.scale.setScalar(scale);
        dummy.updateMatrix();
        flashMeshRef.current.setMatrixAt(i, dummy.matrix);
      }
      flashMeshRef.current.instanceMatrix.needsUpdate = true;
    }

    // FIA Trackside Marshals waving flags (green during race, energetic checkered flag at finish!)
    marshalFlagRefs.current.forEach((flagMesh, idx) => {
      if (!flagMesh) return;
      const m = marshals[idx];
      if (!m) return;
      const waveSpeed = finishing ? 10.5 : 3.4;
      const waveAmp = finishing ? 0.55 : 0.18;
      flagMesh.rotation.z = Math.sin(t * waveSpeed + m.phase) * waveAmp;
      flagMesh.rotation.y = Math.cos(t * waveSpeed * 0.8 + m.phase) * 0.22;
    });

    marshalFlagMatRefs.current.forEach((mat) => {
      if (!mat) return;
      if (finishing) {
        if (mat.map !== checkeredFlagTex) {
          mat.map = checkeredFlagTex;
          mat.color.set('#FFFFFF');
          mat.emissive.set('#222222');
          mat.needsUpdate = true;
        }
      } else if (mat.map !== null) {
        mat.map = null;
        mat.color.set('#16A34A');
        mat.emissive.set('#052E16');
        mat.needsUpdate = true;
      }
    });
  });

  return (
    <group>
      {/* Multi-part GPU-instanced Spectators (~1,400+ realistic fans & pit-wall engineers) */}
      <instancedMesh ref={legsMeshRef} args={[undefined, undefined, people.length]} frustumCulled={false}>
        <boxGeometry args={[0.36, 1, 0.28]} />
        <meshStandardMaterial roughness={0.9} metalness={0.04} />
      </instancedMesh>

      <instancedMesh ref={torsoMeshRef} args={[undefined, undefined, people.length]} frustumCulled={false}>
        <boxGeometry args={[0.4, 0.54, 0.26]} />
        <meshStandardMaterial roughness={0.82} metalness={0.05} />
      </instancedMesh>

      <instancedMesh ref={headMeshRef} args={[undefined, undefined, people.length]} frustumCulled={false}>
        <sphereGeometry args={[0.145, 5, 4]} />
        <meshStandardMaterial roughness={0.78} metalness={0.02} />
      </instancedMesh>

      <instancedMesh ref={capMeshRef} args={[undefined, undefined, people.length]} frustumCulled={false}>
        <cylinderGeometry args={[0.14, 0.155, 0.11, 5]} />
        <meshStandardMaterial roughness={0.85} metalness={0.04} />
      </instancedMesh>

      {/* Raised cheering arms on enthusiastic fans */}
      {cheererIndices.length > 0 && (
        <>
          <instancedMesh
            ref={armLMeshRef}
            args={[undefined, undefined, cheererIndices.length]}
            frustumCulled={false}
          >
            <capsuleGeometry args={[0.055, 0.34, 3, 6]} />
            <meshStandardMaterial roughness={0.84} />
          </instancedMesh>
          <instancedMesh
            ref={armRMeshRef}
            args={[undefined, undefined, cheererIndices.length]}
            frustumCulled={false}
          >
            <capsuleGeometry args={[0.055, 0.34, 3, 6]} />
            <meshStandardMaterial roughness={0.84} />
          </instancedMesh>
        </>
      )}

      {/* Realistic Smartphone / DSLR Camera Flashes in the Stands */}
      {flashes.length > 0 && (
        <instancedMesh
          ref={flashMeshRef}
          args={[undefined, undefined, flashes.length]}
          frustumCulled={false}
        >
          <octahedronGeometry args={[0.55, 0]} />
          <meshBasicMaterial
            color="#FFFDF8"
            transparent
            opacity={0.95}
            blending={THREE.AdditiveBlending}
            depthWrite={false}
            toneMapped={false}
          />
        </instancedMesh>
      )}

      {/* FIA Trackside Marshals in High-Vis Orange Vests with Waving Flags */}
      {marshals.map((m, idx) => (
        <group key={idx} position={m.pos} rotation={[0, m.facingYaw, 0]}>
          {/* Dark marshal trousers */}
          <mesh position={[0, 0.42, 0]}>
            <boxGeometry args={[0.38, 0.84, 0.28]} />
            <meshStandardMaterial color="#18181B" roughness={0.88} />
          </mesh>
          {/* High-Vis FIA Orange Marshaling Jacket */}
          <mesh position={[0, 1.12, 0]}>
            <capsuleGeometry args={[0.23, 0.36, 4, 8]} />
            <meshStandardMaterial color="#EA580C" roughness={0.7} />
          </mesh>
          {/* Reflective silver safety chest stripes */}
          <mesh position={[0, 1.16, 0]}>
            <cylinderGeometry args={[0.235, 0.235, 0.08, 10]} />
            <meshStandardMaterial color="#E2E8F0" roughness={0.35} metalness={0.6} />
          </mesh>
          {/* Head & White Safety Helmet / Headset */}
          <mesh position={[0, 1.56, 0]}>
            <sphereGeometry args={[0.15, 10, 10]} />
            <meshStandardMaterial color="#D8A684" roughness={0.75} />
          </mesh>
          <mesh position={[0, 1.63, 0]}>
            <sphereGeometry args={[0.165, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.58]} />
            <meshStandardMaterial color="#F1F5F9" roughness={0.4} metalness={0.2} />
          </mesh>
          {/* Flag Pole & Waving Flag */}
          <group
            ref={(el) => {
              marshalFlagRefs.current[idx] = el;
            }}
            position={[0.32, 1.4, 0.14]}
          >
            <mesh position={[0, 0.45, 0]}>
              <cylinderGeometry args={[0.018, 0.02, 1.35, 6]} />
              <meshStandardMaterial color="#CBD5E1" metalness={0.8} roughness={0.3} />
            </mesh>
            <mesh position={[0.34, 0.9, 0]}>
              <planeGeometry args={[0.68, 0.48]} />
              <meshStandardMaterial
                ref={(el) => {
                  marshalFlagMatRefs.current[idx] = el;
                }}
                color="#16A34A"
                emissive="#052E16"
                roughness={0.55}
                side={THREE.DoubleSide}
              />
            </mesh>
          </group>
        </group>
      ))}
    </group>
  );
});
