import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';

export interface F1CarModelProps {
  primaryColor: string;
  secondaryColor: string;
  tireStripeColor: string;
  carNumber: string;
  /** Live forward speed scalar [0..2.5] controlling wheel rotation & subtle vibration */
  speedRef: React.MutableRefObject<number>;
  /** Steering angle in radians for front wheels */
  steerRef: React.MutableRefObject<number>;
  /** Body roll angle in radians */
  rollRef: React.MutableRefObject<number>;
  /** Pitch angle (squat under accel, dive under braking) */
  pitchRef: React.MutableRefObject<number>;
  /** DRS rear wing flap openness [0..1] */
  drsRef: React.MutableRefObject<number>;
  /** Exhaust heat/pop intensity [0..1] */
  turboRef: React.MutableRefObject<number>;
  /** Carbon-ceramic brake rotor thermal glow [0..1] */
  brakeHeatRef: React.MutableRefObject<number>;
}

/**
 * Generates a realistic diagonal 2x2 twill carbon-fiber weave texture (color + bump).
 */
let cachedCarbonTex: THREE.CanvasTexture | null = null;
function getCarbonWeaveTexture(): THREE.CanvasTexture {
  if (cachedCarbonTex) return cachedCarbonTex;
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#121418';
    ctx.fillRect(0, 0, 64, 64);
    for (let y = 0; y < 64; y += 4) {
      for (let x = 0; x < 64; x += 4) {
        const phase = ((x / 4 + y / 4) % 4 + 4) % 4;
        const bright = phase < 2;
        ctx.fillStyle = bright ? '#232730' : '#0E1014';
        ctx.fillRect(x, y, 4, 2);
        ctx.fillStyle = bright ? '#1A1D24' : '#14171D';
        ctx.fillRect(x, y + 2, 4, 2);
      }
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(8, 8);
  tex.colorSpace = THREE.SRGBColorSpace;
  cachedCarbonTex = tex;
  return tex;
}

/**
 * Generates realistic weathered Pirelli racing slick tire rubber grain.
 */
let cachedRubberTex: THREE.CanvasTexture | null = null;
function getTireRubberTexture(): THREE.CanvasTexture {
  if (cachedRubberTex) return cachedRubberTex;
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#141518';
    ctx.fillRect(0, 0, 256, 256);
    // Subtle circumferential rubber scrubbing & marbling
    for (let y = 0; y < 256; y += 2) {
      const shade = 16 + Math.floor(Math.sin(y * 0.25) * 4 + Math.random() * 8);
      ctx.fillStyle = `rgb(${shade},${shade},${shade + 2})`;
      ctx.fillRect(0, y, 256, 2);
    }
    for (let i = 0; i < 1800; i++) {
      const x = Math.random() * 256;
      const y = Math.random() * 256;
      const v = 10 + Math.floor(Math.random() * 18);
      ctx.fillStyle = `rgb(${v},${v},${v + 1})`;
      ctx.fillRect(x, y, 2, 1);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  cachedRubberTex = tex;
  return tex;
}

/**
 * Generates crisp painted FIA race number livery decal for the nose / engine cover.
 */
function createNumberDecalTexture(num: string, bgHex: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = bgHex;
    ctx.fillRect(0, 0, 128, 128);
    // Clean white racing stripe border
    ctx.fillStyle = 'rgba(255,255,255,0.92)';
    ctx.fillRect(10, 14, 108, 4);
    ctx.fillRect(10, 110, 108, 4);
    ctx.font = 'italic 900 72px "Chakra Petch", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#F8FAFC';
    ctx.fillText(num, 64, 66);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Photorealistic 2025-spec Formula 1 Car built from sculpted beveled ExtrudeGeometry
 * monocoque & downwash sidepods, diagonal-twill PBR carbon fiber, automotive clearcoat paint,
 * swept multi-element front & rear wings with actuated DRS flap, authentic double wishbone +
 * pushrod suspension, BBS-style forged 10-spoke rims, Brembo calipers, glowing carbon-ceramic
 * brake rotors, FIA rain light, and subtle realistic exhaust heat glow.
 *
 * Forward direction is -Z (standard Three.js forward).
 */
export function F1CarModel({
  primaryColor,
  secondaryColor,
  tireStripeColor,
  carNumber,
  speedRef,
  steerRef,
  rollRef,
  pitchRef,
  drsRef,
  turboRef,
  brakeHeatRef,
}: F1CarModelProps) {
  const chassisRef = useRef<THREE.Group>(null);
  const drsFlapRef = useRef<THREE.Group>(null);
  const rainLightRef = useRef<THREE.MeshStandardMaterial>(null);
  const exhaustGlowRef = useRef<THREE.MeshBasicMaterial>(null);

  const flSteerRef = useRef<THREE.Group>(null);
  const frSteerRef = useRef<THREE.Group>(null);
  const wheelSpinRefs = useRef<Array<THREE.Group | null>>([null, null, null, null]);
  const brakeDiscMatRefs = useRef<Array<THREE.MeshStandardMaterial | null>>([null, null, null, null]);

  // Sculpted low-drag 2025 F1 monocoque fuselage
  const monocoqueGeo = useMemo(() => {
    const shape = new THREE.Shape();
    shape.moveTo(-2.72, 0.2); // Sleek low nose tip
    shape.quadraticCurveTo(-2.0, 0.28, -1.12, 0.48); // Tapered nose bridge
    shape.lineTo(-0.46, 0.56); // Front bulkhead
    shape.lineTo(0.26, 0.55); // Cockpit coaming
    shape.lineTo(0.55, 0.94); // Roll hoop & airbox peak
    shape.quadraticCurveTo(1.22, 0.88, 1.92, 0.58); // Tapered engine cover
    shape.lineTo(2.44, 0.38); // Rear gearbox casing
    shape.lineTo(2.44, 0.19); // Underbody tail
    shape.lineTo(-1.82, 0.15); // Flat plank
    shape.lineTo(-2.72, 0.18);
    shape.closePath();

    const geo = new THREE.ExtrudeGeometry(shape, {
      depth: 0.56,
      bevelEnabled: true,
      bevelThickness: 0.13,
      bevelSize: 0.1,
      bevelSegments: 6,
      curveSegments: 22,
    });
    geo.translate(0, 0, -0.28);
    geo.rotateY(-Math.PI / 2);
    geo.computeVertexNormals();
    return geo;
  }, []);

  // Sculpted downwash undercut sidepod
  const sidepodGeo = useMemo(() => {
    const s = new THREE.Shape();
    s.moveTo(-0.88, 0.22); // Undercut leading edge
    s.quadraticCurveTo(-0.82, 0.56, -0.34, 0.59); // High-lip overbite intake shoulder
    s.quadraticCurveTo(0.45, 0.55, 1.38, 0.31); // Downwash ramp toward coke-bottle rear
    s.lineTo(1.48, 0.17);
    s.lineTo(-0.62, 0.17);
    s.closePath();

    const geo = new THREE.ExtrudeGeometry(s, {
      depth: 0.36,
      bevelEnabled: true,
      bevelThickness: 0.085,
      bevelSize: 0.065,
      bevelSegments: 5,
      curveSegments: 16,
    });
    geo.translate(0, 0, -0.18);
    geo.rotateY(-Math.PI / 2);
    geo.computeVertexNormals();
    return geo;
  }, []);

  // Curved sculpted front-wing endplate profile
  const frontEndplateGeo = useMemo(() => {
    const s = new THREE.Shape();
    s.moveTo(-0.28, 0);
    s.lineTo(0.28, 0);
    s.quadraticCurveTo(0.32, 0.24, 0.12, 0.31);
    s.quadraticCurveTo(-0.16, 0.28, -0.28, 0.12);
    s.closePath();
    const geo = new THREE.ExtrudeGeometry(s, {
      depth: 0.028,
      bevelEnabled: true,
      bevelThickness: 0.008,
      bevelSize: 0.008,
      bevelSegments: 2,
    });
    geo.translate(0, 0, -0.014);
    geo.rotateY(-Math.PI / 2);
    geo.computeVertexNormals();
    return geo;
  }, []);

  // Carbon-fiber Halo cockpit safety structure
  const haloGeo = useMemo(() => {
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.32, 0.62, 0.44),
      new THREE.Vector3(-0.3, 0.78, 0.04),
      new THREE.Vector3(0.0, 0.8, -0.36),
      new THREE.Vector3(0.3, 0.78, 0.04),
      new THREE.Vector3(0.32, 0.62, 0.44),
    ]);
    return new THREE.TubeGeometry(curve, 36, 0.036, 12, false);
  }, []);

  // Realistic 18-inch Pirelli P-Zero low-profile racing slick geometry
  const makeTireGeo = (radius: number, width: number) => {
    const hw = width / 2;
    const rimR = radius * 0.66; // 18-inch modern F1 wheel proportion
    const pts = [
      new THREE.Vector2(rimR, -hw * 0.94),
      new THREE.Vector2(radius * 0.92, -hw),
      new THREE.Vector2(radius * 0.99, -hw * 0.84),
      new THREE.Vector2(radius, -hw * 0.62),
      new THREE.Vector2(radius, hw * 0.62),
      new THREE.Vector2(radius * 0.99, hw * 0.84),
      new THREE.Vector2(radius * 0.92, hw),
      new THREE.Vector2(rimR, hw * 0.94),
    ];
    const geo = new THREE.LatheGeometry(pts, 40);
    geo.rotateZ(Math.PI / 2);
    geo.computeVertexNormals();
    return geo;
  };

  const frontTireGeo = useMemo(() => makeTireGeo(0.37, 0.35), []);
  const rearTireGeo = useMemo(() => makeTireGeo(0.4, 0.45), []);

  const numberDecalTex = useMemo(
    () => createNumberDecalTexture(carNumber, primaryColor),
    [carNumber, primaryColor]
  );

  // Authentic Automotive PBR Materials (zero neon toy glow!)
  const materials = useMemo(() => {
    const carbonTex = getCarbonWeaveTexture();
    const rubberTex = getTireRubberTexture();

    const bodyPaint = new THREE.MeshPhysicalMaterial({
      color: primaryColor,
      metalness: 0.68,
      roughness: 0.22,
      clearcoat: 1.0,
      clearcoatRoughness: 0.06,
      reflectivity: 1.0,
    });

    const secondaryPaint = new THREE.MeshPhysicalMaterial({
      color: secondaryColor,
      metalness: 0.35,
      roughness: 0.28,
      clearcoat: 0.9,
      clearcoatRoughness: 0.1,
    });

    const liveryWhite = new THREE.MeshPhysicalMaterial({
      color: '#ECEFF4',
      metalness: 0.12,
      roughness: 0.26,
      clearcoat: 0.85,
      clearcoatRoughness: 0.1,
    });

    const carbon = new THREE.MeshPhysicalMaterial({
      map: carbonTex,
      bumpMap: carbonTex,
      bumpScale: 0.008,
      color: '#20242C',
      metalness: 0.32,
      roughness: 0.38,
      clearcoat: 0.45,
      clearcoatRoughness: 0.28,
    });

    const matteCarbon = new THREE.MeshStandardMaterial({
      map: carbonTex,
      color: '#14171D',
      metalness: 0.18,
      roughness: 0.62,
    });

    const tireRubber = new THREE.MeshStandardMaterial({
      map: rubberTex,
      bumpMap: rubberTex,
      bumpScale: 0.006,
      color: '#1A1C21',
      metalness: 0.04,
      roughness: 0.84,
    });

    const forgedRim = new THREE.MeshStandardMaterial({
      color: '#2B303B',
      metalness: 0.88,
      roughness: 0.24,
    });

    const rimLip = new THREE.MeshStandardMaterial({
      color: '#9CA3AF',
      metalness: 0.94,
      roughness: 0.16,
    });

    const tireStripe = new THREE.MeshStandardMaterial({
      color: tireStripeColor,
      roughness: 0.55,
      metalness: 0.05,
    });

    const brakeCaliper = new THREE.MeshStandardMaterial({
      color: primaryColor,
      metalness: 0.65,
      roughness: 0.28,
    });

    const visor = new THREE.MeshPhysicalMaterial({
      color: '#0A0F1A',
      metalness: 0.96,
      roughness: 0.04,
      clearcoat: 1.0,
      clearcoatRoughness: 0.03,
      iridescence: 0.85,
      iridescenceIOR: 1.45,
    });

    const helmetShell = new THREE.MeshPhysicalMaterial({
      color: '#F1F5F9',
      metalness: 0.25,
      roughness: 0.16,
      clearcoat: 1.0,
      clearcoatRoughness: 0.05,
    });

    const titanium = new THREE.MeshStandardMaterial({
      color: '#94A3B8',
      metalness: 0.92,
      roughness: 0.26,
    });

    const fiaYellow = new THREE.MeshStandardMaterial({
      color: '#EAB308',
      roughness: 0.35,
      metalness: 0.15,
    });

    const endplateRainLed = new THREE.MeshStandardMaterial({
      color: '#DC2626',
      emissive: '#EF4444',
      emissiveIntensity: 1.6,
      roughness: 0.3,
      toneMapped: false,
    });

    const numberPlate = new THREE.MeshPhysicalMaterial({
      map: numberDecalTex,
      roughness: 0.24,
      metalness: 0.3,
      clearcoat: 0.9,
      clearcoatRoughness: 0.08,
    });

    return {
      bodyPaint,
      secondaryPaint,
      liveryWhite,
      carbon,
      matteCarbon,
      tireRubber,
      forgedRim,
      rimLip,
      tireStripe,
      brakeCaliper,
      visor,
      helmetShell,
      titanium,
      fiaYellow,
      endplateRainLed,
      numberPlate,
    };
  }, [primaryColor, secondaryColor, tireStripeColor, numberDecalTex]);

  // Real-time mechanical animation loop
  useFrame((state, rawDelta) => {
    const dt = Math.min(rawDelta, 0.05);
    const t = state.clock.elapsedTime;
    const speed = speedRef.current;
    const steer = steerRef.current;
    const roll = rollRef.current;
    const pitch = pitchRef.current;
    const drs = drsRef.current;
    const turbo = turboRef.current;
    const brakeHeat = brakeHeatRef.current;

    const damp = 1 - Math.exp(-10 * dt);

    // 1. Grounded chassis dynamics: very subtle engine micro-vibration + realistic roll & pitch
    if (chassisRef.current) {
      const microVib = Math.sin(t * 62) * (0.0012 + Math.min(speed, 1.5) * 0.0014);
      chassisRef.current.position.y = microVib;
      chassisRef.current.rotation.z = THREE.MathUtils.lerp(chassisRef.current.rotation.z, roll, damp);
      chassisRef.current.rotation.x = THREE.MathUtils.lerp(chassisRef.current.rotation.x, pitch, damp);
    }

    // 2. Front wheel steering into corners
    if (flSteerRef.current) {
      flSteerRef.current.rotation.y = THREE.MathUtils.lerp(flSteerRef.current.rotation.y, steer, damp);
    }
    if (frSteerRef.current) {
      frSteerRef.current.rotation.y = THREE.MathUtils.lerp(frSteerRef.current.rotation.y, steer, damp);
    }

    // 3. Spin wheels strictly proportional to actual physical velocity
    const spinStep = dt * speed * 24;
    wheelSpinRefs.current.forEach((wg) => {
      if (wg) wg.rotation.x -= spinStep;
    });

    // 4. Actuated DRS rear wing flap
    if (drsFlapRef.current) {
      const targetRot = THREE.MathUtils.lerp(0.28, -0.18, drs);
      drsFlapRef.current.rotation.x = THREE.MathUtils.lerp(drsFlapRef.current.rotation.x, targetRot, damp);
    }

    // 5. Authentic FIA pulsing rear rain / ERS harvest light
    if (rainLightRef.current) {
      const blink = Math.sin(t * 11) > 0.15 ? 2.4 : 0.25;
      rainLightRef.current.emissiveIntensity = blink;
    }

    // 6. Carbon-ceramic brake rotor thermal glow (deep cherry-orange only under real braking!)
    brakeDiscMatRefs.current.forEach((mat) => {
      if (mat) {
        mat.emissiveIntensity = THREE.MathUtils.lerp(
          mat.emissiveIntensity,
          brakeHeat * 3.2,
          1 - Math.exp(-7 * dt)
        );
      }
    });

    // 7. Subtle titanium exhaust internal heat glow under hard acceleration
    if (exhaustGlowRef.current) {
      const flicker = 0.85 + 0.15 * Math.sin(t * 48);
      exhaustGlowRef.current.opacity = THREE.MathUtils.lerp(
        exhaustGlowRef.current.opacity,
        turbo * 0.72 * flicker,
        damp
      );
    }
  });

  const renderWheelAssembly = (idx: number, isRear: boolean, side: -1 | 1) => {
    const tireGeo = isRear ? rearTireGeo : frontTireGeo;
    const r = isRear ? 0.4 : 0.37;
    const w = isRear ? 0.45 : 0.35;

    return (
      <group>
        {/* Carbon-fiber wheel deflector / brake duct shroud */}
        <mesh position={[-side * (w * 0.42), 0, 0]} rotation={[0, 0, Math.PI / 2]} material={materials.matteCarbon}>
          <cylinderGeometry args={[r * 0.56, r * 0.58, 0.05, 24]} />
        </mesh>

        {/* Carbon-ceramic brake rotor (glows realistic cherry-orange when braking) */}
        <mesh position={[-side * (w * 0.26), 0, 0]} rotation={[0, 0, Math.PI / 2]}>
          <cylinderGeometry args={[r * 0.54, r * 0.54, 0.055, 24]} />
          <meshStandardMaterial
            ref={(el) => {
              brakeDiscMatRefs.current[idx] = el;
            }}
            color="#272A32"
            emissive="#FF4500"
            emissiveIntensity={0}
            metalness={0.78}
            roughness={0.34}
            toneMapped={false}
          />
        </mesh>

        {/* Metallic Brembo 6-piston brake caliper */}
        <mesh position={[-side * (w * 0.24), -0.05, 0.12]} material={materials.brakeCaliper}>
          <boxGeometry args={[0.08, 0.15, 0.1]} />
        </mesh>

        {/* Rotating wheel + 18-inch forged rim + Pirelli sidewall compound ring */}
        <group
          ref={(el) => {
            wheelSpinRefs.current[idx] = el;
          }}
        >
          <mesh geometry={tireGeo} material={materials.tireRubber} castShadow receiveShadow />

          {/* Clean painted Pirelli sidewall stripe */}
          <mesh
            position={[side * (w * 0.472), 0, 0]}
            rotation={[0, side * (Math.PI / 2), 0]}
            material={materials.tireStripe}
          >
            <ringGeometry args={[r * 0.72, r * 0.78, 36]} />
          </mesh>

          {/* Forged dark-gunmetal 18" wheel barrel */}
          <mesh rotation={[0, 0, Math.PI / 2]} material={materials.forgedRim}>
            <cylinderGeometry args={[r * 0.64, r * 0.64, w * 0.84, 28]} />
          </mesh>

          {/* Brushed alloy rim outer lip */}
          <mesh
            position={[side * (w * 0.43), 0, 0]}
            rotation={[0, side * (Math.PI / 2), 0]}
            material={materials.rimLip}
          >
            <ringGeometry args={[r * 0.6, r * 0.645, 32]} />
          </mesh>

          {/* 5 Twin-Spokes (10-spoke BBS pattern) */}
          {[0, 1, 2, 3, 4].map((sp) => (
            <mesh
              key={sp}
              position={[side * (w * 0.405), 0, 0]}
              rotation={[(sp * Math.PI) / 5, 0, 0]}
              material={materials.forgedRim}
            >
              <boxGeometry args={[0.036, r * 1.2, 0.044]} />
            </mesh>
          ))}

          {/* Anodized titanium center-lock wheel nut */}
          <mesh
            position={[side * (w * 0.44), 0, 0]}
            rotation={[0, 0, Math.PI / 2]}
            material={materials.titanium}
          >
            <cylinderGeometry args={[0.058, 0.068, 0.055, 6]} />
          </mesh>
        </group>
      </group>
    );
  };

  return (
    <group>
      {/* Sprung Chassis Assembly */}
      <group ref={chassisRef}>
        {/* Main sculpted monocoque fuselage */}
        <mesh geometry={monocoqueGeo} material={materials.bodyPaint} castShadow receiveShadow />

        {/* Clean painted nose livery stripe + FIA race number decal */}
        <mesh position={[0, 0.562, -1.06]} rotation={[0.155, 0, 0]} material={materials.liveryWhite}>
          <boxGeometry args={[0.06, 0.008, 1.55]} />
        </mesh>
        <mesh position={[0, 0.45, -1.58]} rotation={[-Math.PI / 2 + 0.16, 0, 0]} material={materials.numberPlate}>
          <planeGeometry args={[0.26, 0.34]} />
        </mesh>

        {/* Dorsal Carbon Shark Fin with thin painted top trim */}
        <mesh position={[0, 0.81, 1.24]} material={materials.carbon} castShadow>
          <boxGeometry args={[0.026, 0.34, 1.18]} />
        </mesh>
        <mesh position={[0, 0.975, 1.24]} material={materials.liveryWhite}>
          <boxGeometry args={[0.03, 0.02, 1.12]} />
        </mesh>

        {/* Overhead Airbox Scoop & Authentic FIA Broadcast T-Cam */}
        <mesh position={[0, 0.92, 0.56]} material={materials.carbon} castShadow>
          <boxGeometry args={[0.26, 0.18, 0.42]} />
        </mesh>
        <mesh position={[0, 0.92, 0.345]} material={materials.matteCarbon}>
          <boxGeometry args={[0.2, 0.12, 0.04]} />
        </mesh>
        <mesh position={[0, 1.1, 0.56]} material={materials.carbon}>
          <boxGeometry args={[0.045, 0.18, 0.075]} />
        </mesh>
        <mesh
          position={[0, 1.19, 0.56]}
          material={carNumber === '01' ? materials.carbon : materials.fiaYellow}
        >
          <boxGeometry args={[0.38, 0.032, 0.055]} />
        </mesh>

        {/* Sculpted Downwash Sidepods + Recessed Carbon Radiator Intakes + Louver Vents */}
        {([-1, 1] as const).map((side) => (
          <group key={side}>
            <mesh
              geometry={sidepodGeo}
              material={materials.bodyPaint}
              position={[side * 0.54, 0.02, 0.26]}
              castShadow
              receiveShadow
            />
            {/* Secondary painted shoulder accent */}
            <mesh
              position={[side * 0.62, 0.555, 0.25]}
              rotation={[0.08, side * -0.05, 0]}
              material={materials.secondaryPaint}
            >
              <boxGeometry args={[0.22, 0.016, 1.2]} />
            </mesh>
            {/* Dark radiator inlet aperture */}
            <mesh position={[side * 0.56, 0.44, -0.61]} material={materials.matteCarbon}>
              <boxGeometry args={[0.34, 0.2, 0.1]} />
            </mesh>
            {/* Cooling louver gills on top of sidepod */}
            {[0, 0.14, 0.28, 0.42].map((zOff) => (
              <mesh
                key={zOff}
                position={[side * 0.52, 0.57, 0.15 + zOff]}
                rotation={[0.24, 0, 0]}
                material={materials.matteCarbon}
              >
                <boxGeometry args={[0.18, 0.014, 0.045]} />
              </mesh>
            ))}
            {/* Sculpted carbon aero wing-mirror on dual stalks */}
            <mesh position={[side * 0.52, 0.69, -0.34]} material={materials.bodyPaint} castShadow>
              <boxGeometry args={[0.15, 0.068, 0.11]} />
            </mesh>
            <mesh position={[side * 0.44, 0.62, -0.34]} rotation={[0, 0, side * 0.5]} material={materials.carbon}>
              <boxGeometry args={[0.02, 0.15, 0.04]} />
            </mesh>
          </group>
        ))}

        {/* Ground-Effect Carbon Floor Plank + Outer Floor Edge Wing + Bargeboard Vanes */}
        <mesh position={[0, 0.13, 0.14]} material={materials.carbon} receiveShadow castShadow>
          <boxGeometry args={[1.66, 0.05, 3.68]} />
        </mesh>
        {([-1, 1] as const).map((side) => (
          <group key={side}>
            <mesh position={[side * 0.83, 0.175, 0.18]} material={materials.matteCarbon}>
              <boxGeometry args={[0.036, 0.095, 2.55]} />
            </mesh>
            {/* Front floor fence strake */}
            <mesh position={[side * 0.72, 0.24, -0.78]} rotation={[0, side * 0.16, 0]} material={materials.carbon}>
              <boxGeometry args={[0.025, 0.18, 0.52]} />
            </mesh>
          </group>
        ))}

        {/* Rear Venturi Diffuser Tunnels & Strakes */}
        <mesh position={[0, 0.2, 2.3]} rotation={[0.24, 0, 0]} material={materials.matteCarbon}>
          <boxGeometry args={[1.18, 0.2, 0.54]} />
        </mesh>
        {[-0.38, -0.14, 0.14, 0.38].map((x) => (
          <mesh key={x} position={[x, 0.18, 2.36]} material={materials.carbon}>
            <boxGeometry args={[0.022, 0.2, 0.44]} />
          </mesh>
        ))}

        {/* Carbon-Fiber Halo + Center Support Pillar */}
        <mesh geometry={haloGeo} material={materials.carbon} castShadow />
        <mesh position={[0, 0.65, -0.35]} rotation={[0.36, 0, 0]} material={materials.carbon}>
          <cylinderGeometry args={[0.026, 0.032, 0.32, 12]} />
        </mesh>

        {/* Cockpit Recess, Protective Headrest Collar & Detailed F1 Driver Helmet */}
        <mesh position={[0, 0.52, 0.06]} material={materials.matteCarbon}>
          <boxGeometry args={[0.46, 0.16, 0.74]} />
        </mesh>
        {/* Headrest foam padding */}
        <mesh position={[0, 0.61, 0.34]} material={materials.secondaryPaint}>
          <boxGeometry args={[0.38, 0.11, 0.22]} />
        </mesh>
        <group position={[0, 0.7, 0.13]}>
          <mesh material={materials.helmetShell} castShadow>
            <sphereGeometry args={[0.168, 28, 24]} />
          </mesh>
          {/* Helmet racing crown stripe */}
          <mesh position={[0, 0.02, 0.02]} material={materials.bodyPaint}>
            <sphereGeometry args={[0.171, 20, 16, -0.35, 0.7, 0.2, 1.3]} />
          </mesh>
          {/* Reflective iridium dark tinted visor */}
          <mesh position={[0, 0.01, -0.055]} rotation={[0.1, 0, 0]} material={materials.visor}>
            <sphereGeometry args={[0.158, 24, 16, 0, Math.PI * 2, 0.44, 0.56]} />
          </mesh>
        </group>

        {/* Multi-Element Swept Front Wing Assembly */}
        <group position={[0, 0.17, -2.42]}>
          {/* Carbon mainplane (split slightly swept) */}
          {([-1, 1] as const).map((side) => (
            <group key={side}>
              <mesh
                position={[side * 0.48, 0, 0.04]}
                rotation={[0.04, side * -0.09, 0]}
                material={materials.carbon}
                castShadow
              >
                <boxGeometry args={[0.98, 0.036, 0.38]} />
              </mesh>
              <mesh
                position={[side * 0.47, 0.062, 0.13]}
                rotation={[0.18, side * -0.1, 0]}
                material={materials.bodyPaint}
                castShadow
              >
                <boxGeometry args={[0.95, 0.028, 0.22]} />
              </mesh>
              <mesh
                position={[side * 0.46, 0.112, 0.2]}
                rotation={[0.28, side * -0.11, 0]}
                material={materials.liveryWhite}
              >
                <boxGeometry args={[0.92, 0.02, 0.11]} />
              </mesh>
              {/* Sculpted Curved Front Wing Endplate + Outer Diveplane */}
              <group position={[side * 0.96, 0.01, 0.06]}>
                <mesh geometry={frontEndplateGeo} material={materials.carbon} castShadow />
                <mesh position={[side * 0.045, 0.14, 0.04]} rotation={[0.15, 0, side * -0.25]} material={materials.bodyPaint}>
                  <boxGeometry args={[0.075, 0.016, 0.26]} />
                </mesh>
              </group>
            </group>
          ))}
          {/* Twin Nose Pylons */}
          {[-0.13, 0.13].map((x) => (
            <mesh key={x} position={[x, 0.11, 0.08]} material={materials.carbon}>
              <boxGeometry args={[0.032, 0.18, 0.2]} />
            </mesh>
          ))}
        </group>

        {/* Multi-Element Rear Wing + Swan-Neck Pylons + ACTUATED DRS FLAP */}
        <group position={[0, 0.93, 2.3]}>
          {/* Twin Swan-Neck Pylons */}
          {[-0.14, 0.14].map((x) => (
            <mesh key={x} position={[x, -0.34, -0.05]} rotation={[-0.14, 0, 0]} material={materials.carbon}>
              <boxGeometry args={[0.032, 0.68, 0.14]} />
            </mesh>
          ))}
          {/* Lower Beam Wing */}
          <mesh position={[0, -0.44, 0.04]} rotation={[0.18, 0, 0]} material={materials.carbon}>
            <boxGeometry args={[0.96, 0.032, 0.22]} />
          </mesh>
          {/* Mainplane */}
          <mesh position={[0, -0.055, 0.02]} rotation={[0.13, 0, 0]} material={materials.carbon} castShadow>
            <boxGeometry args={[1.16, 0.04, 0.34]} />
          </mesh>
          {/* Actuated DRS Upper Flap */}
          <group ref={drsFlapRef} position={[0, 0.07, 0.08]} rotation={[0.28, 0, 0]}>
            <mesh material={materials.bodyPaint} castShadow>
              <boxGeometry args={[1.12, 0.032, 0.23]} />
            </mesh>
            <mesh position={[0, 0.02, 0.08]} material={materials.liveryWhite}>
              <boxGeometry args={[1.1, 0.012, 0.035]} />
            </mesh>
          </group>
          {/* Rear Wing Endplates with Authentic Subtle FIA Red Rain LED Strips */}
          {([-1, 1] as const).map((side) => (
            <group key={side} position={[side * 0.59, -0.15, 0.04]}>
              <mesh material={materials.carbon} castShadow>
                <boxGeometry args={[0.038, 0.58, 0.48]} />
              </mesh>
              <mesh position={[0, 0, 0.245]} material={materials.endplateRainLed}>
                <boxGeometry args={[0.016, 0.34, 0.014]} />
              </mesh>
            </group>
          ))}
        </group>

        {/* FIA Rear Crash Structure + Authentic Blinking Red Rain Light */}
        <mesh position={[0, 0.34, 2.54]} material={materials.carbon}>
          <boxGeometry args={[0.16, 0.17, 0.22]} />
        </mesh>
        <mesh position={[0, 0.34, 2.655]}>
          <boxGeometry args={[0.075, 0.12, 0.02]} />
          <meshStandardMaterial
            ref={rainLightRef}
            color="#EF4444"
            emissive="#FF1E2D"
            emissiveIntensity={2.2}
            toneMapped={false}
          />
        </mesh>

        {/* Central Titanium Exhaust Tailpipe + Twin Wastegate Pipes + Realistic Subtle Heat Glow */}
        <mesh position={[0, 0.46, 2.52]} rotation={[Math.PI / 2, 0, 0]} material={materials.titanium}>
          <cylinderGeometry args={[0.062, 0.072, 0.26, 20]} />
        </mesh>
        {[-0.11, 0.11].map((x) => (
          <mesh key={x} position={[x, 0.44, 2.5]} rotation={[Math.PI / 2, 0, 0]} material={materials.titanium}>
            <cylinderGeometry args={[0.024, 0.028, 0.22, 12]} />
          </mesh>
        ))}
        {/* Subtle internal hot-gas exhaust core glow (visible only under hard acceleration) */}
        <mesh position={[0, 0.46, 2.68]} rotation={[-Math.PI / 2, 0, 0]}>
          <coneGeometry args={[0.055, 0.34, 14, 1, true]} />
          <meshBasicMaterial
            ref={exhaustGlowRef}
            color="#FF9E44"
            transparent
            opacity={0}
            blending={THREE.AdditiveBlending}
            depthWrite={false}
            side={THREE.DoubleSide}
            toneMapped={false}
          />
        </mesh>

        {/* Double Carbon Suspension Wishbones + Diagonal Pushrod/Pullrod Struts */}
        {([-1, 1] as const).map((side) => (
          <group key={side}>
            {/* Front upper & lower wishbones */}
            <mesh position={[side * 0.56, 0.43, -1.56]} rotation={[0, side * 0.15, side * -0.05]} material={materials.carbon}>
              <boxGeometry args={[0.64, 0.022, 0.044]} />
            </mesh>
            <mesh position={[side * 0.56, 0.43, -1.42]} rotation={[0, side * -0.18, side * -0.04]} material={materials.carbon}>
              <boxGeometry args={[0.66, 0.02, 0.038]} />
            </mesh>
            <mesh position={[side * 0.56, 0.27, -1.56]} rotation={[0, side * -0.1, side * 0.04]} material={materials.carbon}>
              <boxGeometry args={[0.64, 0.022, 0.044]} />
            </mesh>
            {/* Front diagonal pushrod */}
            <mesh position={[side * 0.56, 0.36, -1.49]} rotation={[0, 0, side * -0.44]} material={materials.carbon}>
              <cylinderGeometry args={[0.012, 0.012, 0.72, 8]} />
            </mesh>

            {/* Rear upper & lower wishbones */}
            <mesh position={[side * 0.57, 0.45, 1.62]} rotation={[0, side * -0.14, 0]} material={materials.carbon}>
              <boxGeometry args={[0.66, 0.024, 0.048]} />
            </mesh>
            <mesh position={[side * 0.57, 0.28, 1.62]} rotation={[0, side * 0.12, 0]} material={materials.carbon}>
              <boxGeometry args={[0.66, 0.024, 0.048]} />
            </mesh>
            {/* Rear pullrod */}
            <mesh position={[side * 0.57, 0.36, 1.56]} rotation={[0, 0, side * 0.42]} material={materials.carbon}>
              <cylinderGeometry args={[0.013, 0.013, 0.7, 8]} />
            </mesh>
          </group>
        ))}
      </group>

      {/* 4 Independent 18-inch Wheel Assemblies */}
      <group ref={flSteerRef} position={[-0.95, 0.37, -1.58]}>
        {renderWheelAssembly(0, false, -1)}
      </group>
      <group ref={frSteerRef} position={[0.95, 0.37, -1.58]}>
        {renderWheelAssembly(1, false, 1)}
      </group>
      <group position={[-0.98, 0.4, 1.62]}>
        {renderWheelAssembly(2, true, -1)}
      </group>
      <group position={[0.98, 0.4, 1.62]}>
        {renderWheelAssembly(3, true, 1)}
      </group>
    </group>
  );
}
