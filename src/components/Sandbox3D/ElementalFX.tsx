import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { THEME_PALETTES } from '../../data/wowMetadata';
import type { CharacterAnimation, WowTheme } from '../../types/transmog';

interface ElementalFXProps {
  theme: WowTheme;
  animation: CharacterAnimation;
  heightScale: number;
  enabled: boolean;
}

interface BoltSpec {
  start: [number, number, number];
  end: [number, number, number];
  jitter: number;
  segments: number;
  phaseOffset: number;
}

function buildJaggedPoints(
  start: [number, number, number],
  end: [number, number, number],
  segments: number,
  jitter: number,
  seed: number
): THREE.Vector3[] {
  const pts: THREE.Vector3[] = [];
  const a = new THREE.Vector3(...start);
  const b = new THREE.Vector3(...end);

  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    const p = new THREE.Vector3().lerpVectors(a, b, t);
    if (i > 0 && i < segments) {
      const envelope = Math.sin(t * Math.PI);
      const n1 = Math.sin(seed * 19.3 + i * 7.13) * Math.cos(seed * 11.7 + i * 3.9);
      const n2 = Math.cos(seed * 13.1 + i * 5.7) * Math.sin(seed * 17.9 + i * 2.3);
      const n3 = Math.sin(seed * 23.7 + i * 9.1);
      p.x += n1 * jitter * envelope;
      p.y += n2 * jitter * 0.65 * envelope;
      p.z += n3 * jitter * envelope;
    }
    pts.push(p);
  }
  return pts;
}

function LightningArc({
  spec,
  color,
  intensityBoost,
}: {
  spec: BoltSpec;
  color: string;
  intensityBoost: number;
}) {
  const lineRef = useRef<THREE.Line>(null);
  const lineObj = useMemo(() => {
    const geom = new THREE.BufferGeometry().setFromPoints(
      buildJaggedPoints(spec.start, spec.end, spec.segments, spec.jitter, spec.phaseOffset)
    );
    const mat = new THREE.LineBasicMaterial({
      color,
      transparent: true,
      opacity: 0.92,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    return new THREE.Line(geom, mat);
  }, [spec, color]);

  const timerRef = useRef(0);

  useFrame((_, delta) => {
    const line = lineRef.current;
    if (!line) return;
    timerRef.current += delta * (1 + intensityBoost * 0.7);
    // Re-strike jagged bolt path ~14 times per second for electric storm feel
    const step = Math.floor((timerRef.current + spec.phaseOffset) * 14);
    const pts = buildJaggedPoints(
      spec.start,
      spec.end,
      spec.segments,
      spec.jitter * (1 + intensityBoost * 0.35),
      step + spec.phaseOffset * 10
    );
    line.geometry.setFromPoints(pts);

    const pulse = 0.55 + 0.45 * Math.abs(Math.sin((timerRef.current + spec.phaseOffset) * 11));
    const mat = line.material as THREE.LineBasicMaterial;
    mat.opacity = Math.min(1, pulse * (0.85 + intensityBoost * 0.25));
  });

  return <primitive ref={lineRef} object={lineObj} />;
}

export function ElementalFX({ theme, animation, heightScale, enabled }: ElementalFXProps) {
  const palette = THEME_PALETTES[theme];
  const particleRef = useRef<THREE.Points>(null);
  const ring1Ref = useRef<THREE.Mesh>(null);
  const ring2Ref = useRef<THREE.Mesh>(null);
  const coreLightRef = useRef<THREE.PointLight>(null);

  const particleCount = theme === 'lightning' ? 140 : 110;
  const intensityBoost = animation === 'cast' ? 1.0 : animation === 'combat' ? 0.5 : 0.1;

  const { positions, seeds } = useMemo(() => {
    const pos = new Float32Array(particleCount * 3);
    const sd = new Float32Array(particleCount * 3);
    for (let i = 0; i < particleCount; i++) {
      const angle = (i / particleCount) * Math.PI * 2 * 3.7;
      const radius = 0.55 + ((i * 17) % 100) / 80;
      const y = ((i * 29) % 100) / 45 - 0.1;
      pos[i * 3] = Math.cos(angle) * radius;
      pos[i * 3 + 1] = y;
      pos[i * 3 + 2] = Math.sin(angle) * radius;

      sd[i * 3] = angle;
      sd[i * 3 + 1] = radius;
      sd[i * 3 + 2] = 0.4 + ((i * 13) % 100) / 90; // speed
    }
    return { positions: pos, seeds: sd };
  }, [particleCount]);

  const lightningBolts: BoltSpec[] = useMemo(() => {
    const shoulderY = 1.62 * heightScale;
    const weaponY = 1.15 * heightScale;
    return [
      // Left shoulder arc to right shoulder spire
      {
        start: [-0.58, shoulderY + 0.18, 0.0],
        end: [0.58, shoulderY + 0.18, 0.0],
        jitter: 0.22,
        segments: 12,
        phaseOffset: 0.1,
      },
      // Left shoulder discharge down to main hand weapon
      {
        start: [-0.62, shoulderY + 0.08, 0.05],
        end: [-0.74, weaponY, 0.32],
        jitter: 0.14,
        segments: 9,
        phaseOffset: 1.7,
      },
      // Right shoulder discharge to offhand ward
      {
        start: [0.62, shoulderY + 0.08, 0.05],
        end: [0.76, weaponY + 0.08, 0.24],
        jitter: 0.14,
        segments: 9,
        phaseOffset: 3.1,
      },
      // Ground pedestal storm groundings
      {
        start: [-0.95, 0.05, 0.45],
        end: [-0.55, shoulderY - 0.1, 0.1],
        jitter: 0.2,
        segments: 10,
        phaseOffset: 4.5,
      },
      {
        start: [0.95, 0.05, -0.35],
        end: [0.58, shoulderY, -0.05],
        jitter: 0.2,
        segments: 10,
        phaseOffset: 6.2,
      },
    ];
  }, [heightScale]);

  useFrame((state, delta) => {
    if (!enabled) return;
    const t = state.clock.elapsedTime;

    if (particleRef.current) {
      const posAttr = particleRef.current.geometry.attributes.position as THREE.BufferAttribute;
      const arr = posAttr.array as Float32Array;
      const speedMul = 1 + intensityBoost * 0.9;

      for (let i = 0; i < particleCount; i++) {
        const baseAngle = seeds[i * 3];
        const baseRadius = seeds[i * 3 + 1];
        const speed = seeds[i * 3 + 2] * speedMul;

        const dir = theme === 'frost' ? -1 : 1;
        let y = arr[i * 3 + 1] + delta * 0.42 * speed * dir;
        if (y > 2.45 * heightScale) y = 0.02;
        if (y < 0.02) y = 2.4 * heightScale;

        const swirl =
          theme === 'lightning' || theme === 'arcane' || theme === 'void'
            ? baseAngle + t * speed * 1.15
            : baseAngle + t * speed * 0.45;
        const radialBreath =
          baseRadius * (0.85 + 0.18 * Math.sin(t * 2 + i)) * (1 - y * 0.08);

        arr[i * 3] = Math.cos(swirl) * radialBreath;
        arr[i * 3 + 1] = y;
        arr[i * 3 + 2] = Math.sin(swirl) * radialBreath;
      }
      posAttr.needsUpdate = true;
    }

    if (ring1Ref.current) {
      ring1Ref.current.rotation.z = t * (0.45 + intensityBoost * 0.6);
    }
    if (ring2Ref.current) {
      ring2Ref.current.rotation.z = -t * (0.32 + intensityBoost * 0.4);
      ring2Ref.current.position.y = 0.12 + Math.sin(t * 1.6) * 0.04;
    }
    if (coreLightRef.current) {
      const flicker =
        theme === 'lightning'
          ? 2.2 + Math.sin(t * 27) * 0.8 + Math.cos(t * 17) * 0.5
          : 2.0 + Math.sin(t * 4) * 0.45;
      coreLightRef.current.intensity = flicker * (1 + intensityBoost * 0.55);
    }
  });

  if (!enabled) return null;

  const showBolts = theme === 'lightning' || theme === 'void' || theme === 'arcane';

  return (
    <group>
      {/* Dynamic Theme Atmospheric Point Light */}
      <pointLight
        ref={coreLightRef}
        position={[0, 1.45 * heightScale, 0.7]}
        color={palette.accentHex}
        intensity={2.4}
        distance={7}
        decay={2}
      />

      {/* Swirling Elemental Particle Cloud */}
      <points ref={particleRef}>
        <bufferGeometry>
          <bufferAttribute attach="attributes-position" args={[positions, 3]} />
        </bufferGeometry>
        <pointsMaterial
          color={palette.glowHex}
          size={theme === 'lightning' ? 0.045 : 0.055}
          transparent
          opacity={0.85}
          blending={THREE.AdditiveBlending}
          depthWrite={false}
          sizeAttenuation
        />
      </points>

      {/* Runic Pedestal Energy Rings */}
      <mesh ref={ring1Ref} position={[0, 0.03, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[1.05, 1.12, 48]} />
        <meshBasicMaterial
          color={palette.accentHex}
          transparent
          opacity={0.5}
          side={THREE.DoubleSide}
          blending={THREE.AdditiveBlending}
          depthWrite={false}
        />
      </mesh>
      <mesh ref={ring2Ref} position={[0, 0.12, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[0.72, 0.76, 36]} />
        <meshBasicMaterial
          color={palette.glowHex}
          transparent
          opacity={0.35}
          side={THREE.DoubleSide}
          blending={THREE.AdditiveBlending}
          depthWrite={false}
        />
      </mesh>

      {/* Branching 3D Arc Lightning / Astral Discharge Bolts */}
      {showBolts &&
        lightningBolts.map((spec, idx) => (
          <LightningArc
            key={idx}
            spec={spec}
            color={idx % 2 === 0 ? palette.glowHex : palette.accentHex}
            intensityBoost={intensityBoost}
          />
        ))}
    </group>
  );
}
