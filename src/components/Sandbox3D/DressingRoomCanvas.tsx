import { Component, type ReactNode, useEffect, useRef, useState } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
import * as THREE from 'three';
import {
  Camera,
  Eye,
  EyeOff,
  Flame,
  Pin,
  RotateCw,
  Shield,
  Sparkles,
  Swords,
} from 'lucide-react';
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib';
import { THEME_PALETTES } from '../../data/wowMetadata';
import type {
  CameraPreset,
  CharacterAnimation,
  EquipSlot,
  RaceInfo,
  SlotAssignment,
  WowTheme,
} from '../../types/transmog';
import { CharacterRig } from './CharacterRig';
import { ElementalFX } from './ElementalFX';

interface DressingRoomCanvasProps {
  race: RaceInfo;
  gender: 0 | 1;
  theme: WowTheme;
  slots: Partial<Record<EquipSlot, SlotAssignment>>;
  selectedSlot: EquipSlot | null;
  onSelectSlot: (slot: EquipSlot) => void;
  hideHead: boolean;
  onToggleHideHead: () => void;
  hideBack: boolean;
  onToggleHideBack: () => void;
  conceptTitle: string;
}

class CanvasErrorBoundary extends Component<
  { children: ReactNode; fallbackTitle: string },
  { hasError: boolean }
> {
  state = { hasError: false };
  static getDerivedStateFromError() {
    return { hasError: true };
  }
  render() {
    if (this.state.hasError) {
      return (
        <div className="sandbox-fallback">
          <Shield size={32} />
          <h4>WebGL Context Unavailable</h4>
          <p>
            3D preview paused for {this.props.fallbackTitle}. All Wowhead 3D Dressing Room links
            and item inspection tools remain fully active.
          </p>
        </div>
      );
    }
    return this.props.children;
  }
}

function ForgePedestal({ accentHex }: { accentHex: string }) {
  return (
    <group position={[0, -0.06, 0]}>
      {/* Main Octagonal Basalt Dais */}
      <mesh receiveShadow position={[0, -0.06, 0]}>
        <cylinderGeometry args={[1.22, 1.38, 0.16, 8]} />
        <meshStandardMaterial color="#171b22" metalness={0.62} roughness={0.48} />
      </mesh>
      {/* Brushed Brass Trim Ring */}
      <mesh position={[0, 0.025, 0]} rotation={[Math.PI / 2, 0, 0]}>
        <torusGeometry args={[1.19, 0.026, 10, 8]} />
        <meshStandardMaterial color="#b38840" metalness={0.88} roughness={0.28} />
      </mesh>
      {/* Inner Recessed Forge Plate */}
      <mesh receiveShadow position={[0, 0.022, 0]}>
        <cylinderGeometry args={[0.92, 0.96, 0.02, 24]} />
        <meshStandardMaterial color="#11151b" metalness={0.7} roughness={0.38} />
      </mesh>
      {/* Subtle Under-glow Ring */}
      <mesh position={[0, 0.036, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[0.92, 0.96, 48]} />
        <meshBasicMaterial color={accentHex} transparent opacity={0.42} />
      </mesh>
    </group>
  );
}

function CameraRigController({
  preset,
  heightScale,
}: {
  preset: CameraPreset;
  heightScale: number;
}) {
  const { camera } = useThree();
  const controlsRef = useRef<OrbitControlsImpl>(null);
  const transitioningRef = useRef(true);

  const baseOffsetY = -0.82;
  const targetPos = useRef(new THREE.Vector3(0.45, baseOffsetY + 1.28 * heightScale, 4.3));
  const lookAtPos = useRef(new THREE.Vector3(0, baseOffsetY + 1.02 * heightScale, 0));

  useEffect(() => {
    transitioningRef.current = true;
    const h = heightScale;
    const base = -0.82;
    if (preset === 'full') {
      targetPos.current.set(0.45, base + 1.25 * h, 4.35);
      lookAtPos.current.set(0, base + 1.02 * h, 0);
    } else if (preset === 'shoulders') {
      targetPos.current.set(0.22, base + 1.68 * h, 2.35);
      lookAtPos.current.set(0, base + 1.56 * h, 0);
    } else if (preset === 'weapons') {
      targetPos.current.set(-1.35, base + 1.25 * h, 2.75);
      lookAtPos.current.set(-0.18, base + 1.02 * h, 0.1);
    } else if (preset === 'rear') {
      targetPos.current.set(-0.4, base + 1.25 * h, -4.25);
      lookAtPos.current.set(0, base + 1.02 * h, 0);
    }
  }, [preset, heightScale]);

  useFrame(() => {
    if (!transitioningRef.current) return;
    camera.position.lerp(targetPos.current, 0.1);
    if (controlsRef.current) {
      controlsRef.current.target.lerp(lookAtPos.current, 0.1);
      controlsRef.current.update();
    }
    if (camera.position.distanceTo(targetPos.current) < 0.03) {
      transitioningRef.current = false;
    }
  });

  return (
    <OrbitControls
      ref={controlsRef}
      enablePan={false}
      minDistance={1.8}
      maxDistance={6.4}
      maxPolarAngle={Math.PI * 0.54}
      minPolarAngle={Math.PI * 0.16}
      onStart={() => {
        transitioningRef.current = false;
      }}
    />
  );
}

export function DressingRoomCanvas({
  race,
  gender,
  theme,
  slots,
  selectedSlot,
  onSelectSlot,
  hideHead,
  onToggleHideHead,
  hideBack,
  onToggleHideBack,
  conceptTitle,
}: DressingRoomCanvasProps) {
  const [animation, setAnimation] = useState<CharacterAnimation>('idle');
  const [cameraPreset, setCameraPreset] = useState<CameraPreset>('full');
  const [showNodes, setShowNodes] = useState(false);
  const [fxEnabled, setFxEnabled] = useState(true);

  const palette = THEME_PALETTES[theme];

  return (
    <section className="sandbox-shell" aria-label="Interactive 3D Dressing Room Sandbox">
      {/* Top Viewport Strip */}
      <div className="sandbox-topbar">
        <div className="sandbox-topbar__title">
          <span className="sandbox-topbar__eyebrow">LIVE WEBGL SANDBOX</span>
          <h2 className="sandbox-topbar__heading">{conceptTitle}</h2>
        </div>

        <div className="sandbox-topbar__badges">
          <span className="meta-chip" title="Active Racial Silhouette">
            {race.name} · {gender === 0 ? 'Body 1' : 'Body 2'}
          </span>
          <span
            className="meta-chip meta-chip--fx"
            style={{ ['--fx-color' as string]: palette.accentHex }}
          >
            <Sparkles size={13} />
            {palette.fxTitle}
          </span>
        </div>
      </div>

      {/* Interactive 3D Canvas Stage */}
      <div className="sandbox-stage" id="forge-3d-viewport">
        <CanvasErrorBoundary fallbackTitle={conceptTitle}>
          <Canvas
            shadows
            dpr={[1, 2]}
            camera={{ position: [0.45, 0.18, 4.35], fov: 40 }}
            gl={{ antialias: true, alpha: true }}
          >
            <color attach="background" args={[palette.fogHex]} />
            <fog attach="fog" args={[palette.fogHex, 6.2, 13.5]} />

            {/* Sculptural 3-point Forge Studio Lighting */}
            <ambientLight intensity={0.48} color="#cfd9e8" />
            <directionalLight
              position={[3.5, 5.5, 4.2]}
              intensity={1.75}
              color="#fff5e4"
              castShadow
              shadow-mapSize-width={1024}
              shadow-mapSize-height={1024}
            />
            <directionalLight
              position={[-3.2, 3.0, -2.5]}
              intensity={1.15}
              color={palette.accentHex}
            />
            <pointLight position={[0, 0.6, -2.2]} intensity={0.9} color="#d8a750" />

            <group position={[0, -0.82, 0]}>
              <ForgePedestal accentHex={palette.accentHex} />
              <CharacterRig
                race={race}
                gender={gender}
                theme={theme}
                slots={slots}
                selectedSlot={selectedSlot}
                onSelectSlot={onSelectSlot}
                hideHead={hideHead}
                hideBack={hideBack}
                showNodes={showNodes}
                animation={animation}
              />
              <ElementalFX
                theme={theme}
                animation={animation}
                heightScale={race.bodyProfile.height}
                enabled={fxEnabled}
              />
            </group>

            <CameraRigController
              preset={cameraPreset}
              heightScale={race.bodyProfile.height}
            />
          </Canvas>
        </CanvasErrorBoundary>

        {/* Subtle interaction hint */}
        <div className="sandbox-hint">
          Drag to orbit · Scroll to zoom · Click armor meshes to inspect slot
        </div>
      </div>

      {/* Bottom Precision Control Deck */}
      <div className="sandbox-controls">
        <div className="control-group" role="group" aria-label="Character Stance">
          <span className="control-group__label">Stance</span>
          <div className="segmented">
            {(
              [
                ['idle', 'Idle'],
                ['cast', 'Channel'],
                ['combat', 'Combat'],
                ['turntable', '360°'],
              ] as [CharacterAnimation, string][]
            ).map(([id, lbl]) => (
              <button
                key={id}
                id={`anim-${id}`}
                type="button"
                className={`seg-btn ${animation === id ? 'seg-btn--active' : ''}`}
                onClick={() => setAnimation(id)}
              >
                {id === 'turntable' && <RotateCw size={12} />}
                {id === 'combat' && <Swords size={12} />}
                {id === 'cast' && <Sparkles size={12} />}
                {lbl}
              </button>
            ))}
          </div>
        </div>

        <div className="control-group" role="group" aria-label="Camera Framing">
          <span className="control-group__label">Camera</span>
          <div className="segmented">
            {(
              [
                ['full', 'Full'],
                ['shoulders', 'Bust'],
                ['weapons', 'Gear'],
                ['rear', 'Cloak'],
              ] as [CameraPreset, string][]
            ).map(([id, lbl]) => (
              <button
                key={id}
                id={`cam-${id}`}
                type="button"
                className={`seg-btn ${cameraPreset === id ? 'seg-btn--active' : ''}`}
                onClick={() => setCameraPreset(id)}
              >
                {id === 'full' && <Camera size={12} />}
                {lbl}
              </button>
            ))}
          </div>
        </div>

        <div className="control-group" role="group" aria-label="Viewport Toggles">
          <span className="control-group__label">Toggles</span>
          <div className="toggle-row">
            <button
              id="toggle-helm"
              type="button"
              className={`mini-toggle ${!hideHead ? 'mini-toggle--on' : ''}`}
              onClick={onToggleHideHead}
              title="Toggle Helm visibility (updates Wowhead URL)"
            >
              {hideHead ? <EyeOff size={13} /> : <Eye size={13} />}
              Helm
            </button>
            <button
              id="toggle-cloak"
              type="button"
              className={`mini-toggle ${!hideBack ? 'mini-toggle--on' : ''}`}
              onClick={onToggleHideBack}
              title="Toggle Cloak visibility (updates Wowhead URL)"
            >
              {hideBack ? <EyeOff size={13} /> : <Eye size={13} />}
              Cloak
            </button>
            <button
              id="toggle-nodes"
              type="button"
              className={`mini-toggle ${showNodes ? 'mini-toggle--on' : ''}`}
              onClick={() => setShowNodes((v) => !v)}
              title="Show 3D M2 Attachment Nodes"
            >
              <Pin size={13} />
              Nodes
            </button>
            <button
              id="toggle-fx"
              type="button"
              className={`mini-toggle ${fxEnabled ? 'mini-toggle--on' : ''}`}
              onClick={() => setFxEnabled((v) => !v)}
              title="Toggle Elemental Particle FX"
            >
              <Flame size={13} />
              FX
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}
