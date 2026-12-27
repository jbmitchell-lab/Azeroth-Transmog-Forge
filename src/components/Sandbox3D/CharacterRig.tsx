import { useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { Html } from '@react-three/drei';
import * as THREE from 'three';
import { THEME_PALETTES } from '../../data/wowMetadata';
import type {
  CharacterAnimation,
  EquipSlot,
  RaceInfo,
  SlotAssignment,
  WowTheme,
} from '../../types/transmog';

interface CharacterRigProps {
  race: RaceInfo;
  gender: 0 | 1;
  theme: WowTheme;
  slots: Partial<Record<EquipSlot, SlotAssignment>>;
  selectedSlot: EquipSlot | null;
  onSelectSlot: (slot: EquipSlot) => void;
  hideHead: boolean;
  hideBack: boolean;
  showNodes: boolean;
  animation: CharacterAnimation;
}

function getSlotVisual(
  slots: Partial<Record<EquipSlot, SlotAssignment>>,
  slot: EquipSlot,
  fallbackTheme: WowTheme
) {
  const item = slots[slot]?.item;
  const themePal = THEME_PALETTES[fallbackTheme];
  return (
    item?.visual ?? {
      primaryHex: '#252b36',
      secondaryHex: '#808b99',
      emissiveHex: themePal.accentHex,
      metalness: 0.75,
      roughness: 0.35,
    }
  );
}

function AttachmentNodeTag({
  position,
  label,
  slot,
  active,
  onClick,
}: {
  position: [number, number, number];
  label: string;
  slot: EquipSlot;
  active: boolean;
  onClick: (s: EquipSlot) => void;
}) {
  return (
    <Html position={position} center zIndexRange={[10, 0]}>
      <button
        type="button"
        className={`node-beacon ${active ? 'node-beacon--active' : ''}`}
        onClick={(e) => {
          e.stopPropagation();
          onClick(slot);
        }}
      >
        <span className="node-beacon__dot" />
        <span>{label}</span>
      </button>
    </Html>
  );
}

export function CharacterRig({
  race,
  gender,
  theme,
  slots,
  selectedSlot,
  onSelectSlot,
  hideHead,
  hideBack,
  showNodes,
  animation,
}: CharacterRigProps) {
  const rootRef = useRef<THREE.Group>(null);
  const torsoRef = useRef<THREE.Group>(null);
  const leftArmRef = useRef<THREE.Group>(null);
  const rightArmRef = useRef<THREE.Group>(null);
  const capeRef = useRef<THREE.Mesh>(null);
  const leftOrbRef = useRef<THREE.Group>(null);
  const rightOrbRef = useRef<THREE.Group>(null);

  const profile = race.bodyProfile;
  const isFemale = gender === 1;
  const hScale = profile.height;
  const wShoulder = profile.shoulderWidth * (isFemale ? 0.88 : 1.0);
  const wTorso = profile.torsoWidth * (isFemale ? 0.84 : 1.0);

  const headVis = getSlotVisual(slots, 'head', theme);
  const shoulderVis = getSlotVisual(slots, 'shoulder', theme);
  const chestVis = getSlotVisual(slots, 'chest', theme);
  const backVis = getSlotVisual(slots, 'back', theme);
  const waistVis = getSlotVisual(slots, 'waist', theme);
  const handsVis = getSlotVisual(slots, 'hands', theme);
  const legsVis = getSlotVisual(slots, 'legs', theme);
  const feetVis = getSlotVisual(slots, 'feet', theme);
  const mhVis = getSlotVisual(slots, 'mainHand', theme);
  const ohVis = getSlotVisual(slots, 'offHand', theme);

  const isSelected = (s: EquipSlot) => selectedSlot === s;
  const emissiveBoost = (s: EquipSlot, base = 0.55) => (isSelected(s) ? 1.55 : base);

  useFrame((state, delta) => {
    const t = state.clock.elapsedTime;

    if (rootRef.current) {
      if (animation === 'turntable') {
        rootRef.current.rotation.y += delta * 0.55;
      } else {
        // Gently ease back to heroic 3/4 view when not in turntable
        rootRef.current.rotation.y = THREE.MathUtils.lerp(
          rootRef.current.rotation.y,
          Math.sin(t * 0.4) * 0.08,
          0.06
        );
      }
    }

    if (torsoRef.current) {
      const breath = Math.sin(t * 2.1) * 0.018;
      torsoRef.current.position.y = (animation === 'combat' ? -0.04 : 0) + breath;
      torsoRef.current.rotation.x =
        animation === 'combat' ? 0.09 : animation === 'cast' ? -0.06 : 0;
    }

    if (leftArmRef.current && rightArmRef.current) {
      if (animation === 'cast') {
        leftArmRef.current.rotation.x = THREE.MathUtils.lerp(
          leftArmRef.current.rotation.x,
          -1.25 + Math.sin(t * 7) * 0.1,
          0.1
        );
        leftArmRef.current.rotation.z = THREE.MathUtils.lerp(
          leftArmRef.current.rotation.z,
          0.42,
          0.1
        );
        rightArmRef.current.rotation.x = THREE.MathUtils.lerp(
          rightArmRef.current.rotation.x,
          -1.15 + Math.cos(t * 7) * 0.1,
          0.1
        );
        rightArmRef.current.rotation.z = THREE.MathUtils.lerp(
          rightArmRef.current.rotation.z,
          -0.42,
          0.1
        );
      } else if (animation === 'combat') {
        leftArmRef.current.rotation.x = THREE.MathUtils.lerp(
          leftArmRef.current.rotation.x,
          -0.68 + Math.sin(t * 3.5) * 0.08,
          0.1
        );
        leftArmRef.current.rotation.z = THREE.MathUtils.lerp(
          leftArmRef.current.rotation.z,
          0.22,
          0.1
        );
        rightArmRef.current.rotation.x = THREE.MathUtils.lerp(
          rightArmRef.current.rotation.x,
          -0.55 + Math.cos(t * 3.5) * 0.06,
          0.1
        );
        rightArmRef.current.rotation.z = THREE.MathUtils.lerp(
          rightArmRef.current.rotation.z,
          -0.25,
          0.1
        );
      } else {
        leftArmRef.current.rotation.x = THREE.MathUtils.lerp(
          leftArmRef.current.rotation.x,
          -0.12 + Math.sin(t * 1.8) * 0.03,
          0.08
        );
        leftArmRef.current.rotation.z = THREE.MathUtils.lerp(
          leftArmRef.current.rotation.z,
          0.16,
          0.08
        );
        rightArmRef.current.rotation.x = THREE.MathUtils.lerp(
          rightArmRef.current.rotation.x,
          -0.12 - Math.sin(t * 1.8) * 0.03,
          0.08
        );
        rightArmRef.current.rotation.z = THREE.MathUtils.lerp(
          rightArmRef.current.rotation.z,
          -0.16,
          0.08
        );
      }
    }

    if (capeRef.current) {
      capeRef.current.rotation.x = 0.14 + Math.sin(t * 2.6) * 0.06;
    }

    if (leftOrbRef.current && rightOrbRef.current) {
      leftOrbRef.current.rotation.y = t * 1.8;
      leftOrbRef.current.position.y = 0.3 + Math.sin(t * 3.2) * 0.035;
      rightOrbRef.current.rotation.y = -t * 1.8;
      rightOrbRef.current.position.y = 0.3 + Math.cos(t * 3.2) * 0.035;
    }
  });

  const isRobeOrKilt = Boolean(legsVis.isRobe || chestVis.isRobe);

  // Reusable Pauldron Sculpt (renders left & right mirrored)
  const renderPauldron = (side: -1 | 1) => {
    const style = shoulderVis.shoulderStyle ?? 'storm-spires';
    const orbRef = side === -1 ? leftOrbRef : rightOrbRef;
    const xPos = side * (0.43 * wShoulder);

    return (
      <group
        position={[xPos, 1.56, 0]}
        rotation={[0, 0, side * -0.14]}
        onClick={(e) => {
          e.stopPropagation();
          onSelectSlot('shoulder');
        }}
      >
        {/* Base Pauldron Dome */}
        <mesh castShadow receiveShadow>
          <sphereGeometry args={[0.24 * wShoulder, 20, 16, 0, Math.PI * 2, 0, Math.PI * 0.65]} />
          <meshStandardMaterial
            color={shoulderVis.primaryHex}
            metalness={shoulderVis.metalness}
            roughness={shoulderVis.roughness}
          />
        </mesh>

        {/* Sculpted Trim Rim */}
        <mesh position={[0, -0.02, 0]} rotation={[Math.PI / 2, 0, 0]}>
          <torusGeometry args={[0.23 * wShoulder, 0.032, 10, 24]} />
          <meshStandardMaterial
            color={shoulderVis.secondaryHex}
            metalness={0.9}
            roughness={0.22}
          />
        </mesh>

        {/* Style-specific silhouette geometry */}
        {(style === 'storm-spires' || style === 'primal-horns') && (
          <>
            <mesh position={[side * 0.08, 0.24, 0]} rotation={[0, 0, side * -0.35]} castShadow>
              <coneGeometry args={[0.065, 0.42, 6]} />
              <meshStandardMaterial
                color={shoulderVis.secondaryHex}
                metalness={0.88}
                roughness={0.22}
              />
            </mesh>
            <mesh position={[side * 0.14, 0.16, 0.09]} rotation={[0.3, 0, side * -0.55]}>
              <coneGeometry args={[0.045, 0.26, 6]} />
              <meshStandardMaterial
                color={shoulderVis.emissiveHex}
                emissive={shoulderVis.emissiveHex}
                emissiveIntensity={emissiveBoost('shoulder', 0.9)}
                metalness={0.4}
                roughness={0.2}
              />
            </mesh>
            <mesh position={[side * 0.14, 0.16, -0.09]} rotation={[-0.3, 0, side * -0.55]}>
              <coneGeometry args={[0.045, 0.26, 6]} />
              <meshStandardMaterial
                color={shoulderVis.emissiveHex}
                emissive={shoulderVis.emissiveHex}
                emissiveIntensity={emissiveBoost('shoulder', 0.9)}
                metalness={0.4}
                roughness={0.2}
              />
            </mesh>
          </>
        )}

        {(style === 'floating-orbs' || style === 'crystal-nexi') && (
          <group ref={orbRef} position={[side * 0.05, 0.3, 0]}>
            <mesh>
              <octahedronGeometry args={[0.095, 0]} />
              <meshStandardMaterial
                color={shoulderVis.emissiveHex}
                emissive={shoulderVis.emissiveHex}
                emissiveIntensity={emissiveBoost('shoulder', 1.35)}
                roughness={0.15}
                metalness={0.2}
              />
            </mesh>
            <mesh rotation={[Math.PI / 3, 0, 0]}>
              <torusGeometry args={[0.145, 0.014, 8, 24]} />
              <meshStandardMaterial
                color={shoulderVis.secondaryHex}
                emissive={shoulderVis.emissiveHex}
                emissiveIntensity={0.4}
                metalness={0.9}
                roughness={0.2}
              />
            </mesh>
          </group>
        )}

        {(style === 'wing-crests' || style === 'crusader-pauldrons') && (
          <>
            <mesh position={[side * 0.11, 0.19, -0.04]} rotation={[-0.25, 0, side * -0.5]}>
              <boxGeometry args={[0.07, 0.38, 0.22]} />
              <meshStandardMaterial
                color={shoulderVis.secondaryHex}
                metalness={0.92}
                roughness={0.2}
              />
            </mesh>
            <mesh position={[side * 0.06, 0.22, 0.04]} rotation={[0.15, 0, side * -0.35]}>
              <boxGeometry args={[0.03, 0.28, 0.12]} />
              <meshStandardMaterial
                color={shoulderVis.emissiveHex}
                emissive={shoulderVis.emissiveHex}
                emissiveIntensity={emissiveBoost('shoulder', 0.95)}
              />
            </mesh>
          </>
        )}

        {(style === 'anvil-plates' || style === 'void-mantle') && (
          <>
            <mesh position={[side * 0.05, 0.14, 0]} castShadow>
              <boxGeometry args={[0.3, 0.16, 0.32]} />
              <meshStandardMaterial
                color={shoulderVis.primaryHex}
                metalness={0.9}
                roughness={0.25}
              />
            </mesh>
            <mesh position={[side * 0.05, 0.22, 0]}>
              <boxGeometry args={[0.24, 0.05, 0.24]} />
              <meshStandardMaterial
                color={shoulderVis.emissiveHex}
                emissive={shoulderVis.emissiveHex}
                emissiveIntensity={emissiveBoost('shoulder', 0.95)}
              />
            </mesh>
          </>
        )}
      </group>
    );
  };

  return (
    <group ref={rootRef} scale={[1, hScale, 1]}>
      {/* ================================================================= */}
      {/* LOWER BODY: BOOTS & LEGS (KILT/ROBE OR ARMORED GREAVES)           */}
      {/* ================================================================= */}
      <group
        onClick={(e) => {
          e.stopPropagation();
          onSelectSlot('feet');
        }}
      >
        {[-0.17, 0.17].map((x, idx) => (
          <group key={idx} position={[x * wTorso, 0.14, 0.03]}>
            <mesh castShadow receiveShadow>
              <boxGeometry args={[0.17, 0.28, 0.28]} />
              <meshStandardMaterial
                color={feetVis.primaryHex}
                metalness={feetVis.metalness}
                roughness={feetVis.roughness}
              />
            </mesh>
            <mesh position={[0, 0.08, 0.11]}>
              <boxGeometry args={[0.18, 0.08, 0.09]} />
              <meshStandardMaterial
                color={feetVis.secondaryHex}
                emissive={feetVis.emissiveHex}
                emissiveIntensity={emissiveBoost('feet', 0.28)}
                metalness={0.88}
                roughness={0.26}
              />
            </mesh>
          </group>
        ))}
      </group>

      <group
        onClick={(e) => {
          e.stopPropagation();
          onSelectSlot('legs');
        }}
      >
        {isRobeOrKilt ? (
          <group position={[0, 0.62, 0]}>
            {/* Sculpted Battle Kilt / Robe */}
            <mesh castShadow receiveShadow>
              <cylinderGeometry args={[0.24 * wTorso, 0.36 * wTorso, 0.78, 18]} />
              <meshStandardMaterial
                color={legsVis.primaryHex}
                metalness={legsVis.metalness}
                roughness={legsVis.roughness}
              />
            </mesh>
            {/* Front Tabard / Runic Panel */}
            <mesh position={[0, 0.02, 0.28 * wTorso]} rotation={[-0.12, 0, 0]}>
              <boxGeometry args={[0.19, 0.72, 0.04]} />
              <meshStandardMaterial
                color={legsVis.secondaryHex}
                emissive={legsVis.emissiveHex}
                emissiveIntensity={emissiveBoost('legs', 0.32)}
                metalness={0.7}
                roughness={0.35}
              />
            </mesh>
          </group>
        ) : (
          [-0.17, 0.17].map((x, idx) => (
            <group key={idx} position={[x * wTorso, 0.62, 0]}>
              <mesh castShadow receiveShadow>
                <cylinderGeometry args={[0.12 * wTorso, 0.1 * wTorso, 0.72, 14]} />
                <meshStandardMaterial
                  color={legsVis.primaryHex}
                  metalness={legsVis.metalness}
                  roughness={legsVis.roughness}
                />
              </mesh>
              {/* Sculpted Kneeguard */}
              <mesh position={[0, -0.08, 0.1]}>
                <octahedronGeometry args={[0.085, 0]} />
                <meshStandardMaterial
                  color={legsVis.secondaryHex}
                  emissive={legsVis.emissiveHex}
                  emissiveIntensity={emissiveBoost('legs', 0.3)}
                  metalness={0.86}
                  roughness={0.28}
                />
              </mesh>
            </group>
          ))
        )}
      </group>

      {/* ================================================================= */}
      {/* UPPER BODY GROUP (ANIMATED BREATHING / STANCE)                    */}
      {/* ================================================================= */}
      <group ref={torsoRef}>
        {/* WAIST / 3D BUCKLE BELT */}
        <group
          position={[0, 1.0, 0]}
          onClick={(e) => {
            e.stopPropagation();
            onSelectSlot('waist');
          }}
        >
          <mesh castShadow receiveShadow>
            <cylinderGeometry args={[0.25 * wTorso, 0.26 * wTorso, 0.15, 18]} />
            <meshStandardMaterial
              color={waistVis.primaryHex}
              metalness={waistVis.metalness}
              roughness={waistVis.roughness}
            />
          </mesh>
          {/* Prominent 3D Forge Buckle */}
          <mesh position={[0, 0, 0.25 * wTorso]} castShadow>
            <boxGeometry args={[0.19, 0.17, 0.08]} />
            <meshStandardMaterial
              color={waistVis.secondaryHex}
              metalness={0.92}
              roughness={0.22}
            />
          </mesh>
          <mesh position={[0, 0, 0.29 * wTorso]}>
            <octahedronGeometry args={[0.05, 0]} />
            <meshStandardMaterial
              color={waistVis.emissiveHex}
              emissive={waistVis.emissiveHex}
              emissiveIntensity={emissiveBoost('waist', 1.1)}
            />
          </mesh>
        </group>

        {/* CHEST / CUIRASS / HAUBERK */}
        <group
          position={[0, 1.34, 0]}
          onClick={(e) => {
            e.stopPropagation();
            onSelectSlot('chest');
          }}
        >
          <mesh castShadow receiveShadow>
            <cylinderGeometry args={[0.32 * wTorso, 0.23 * wTorso, 0.62, 18]} />
            <meshStandardMaterial
              color={chestVis.primaryHex}
              metalness={chestVis.metalness}
              roughness={chestVis.roughness}
            />
          </mesh>
          {/* Sculpted Chest Plate Relief */}
          <mesh position={[0, 0.06, 0.24 * wTorso]}>
            <boxGeometry args={[0.34 * wTorso, 0.34, 0.12]} />
            <meshStandardMaterial
              color={chestVis.secondaryHex}
              metalness={0.86}
              roughness={0.26}
            />
          </mesh>
          {/* Elemental Core Medallion */}
          <mesh position={[0, 0.1, 0.31 * wTorso]}>
            <octahedronGeometry args={[0.075, 0]} />
            <meshStandardMaterial
              color={chestVis.emissiveHex}
              emissive={chestVis.emissiveHex}
              emissiveIntensity={emissiveBoost('chest', 1.15)}
            />
          </mesh>
        </group>

        {/* BACK / ANIMATED WARCLOAK */}
        {!hideBack && (
          <mesh
            ref={capeRef}
            position={[0, 1.05, -0.3 * wTorso]}
            rotation={[0.14, 0, 0]}
            castShadow
            onClick={(e) => {
              e.stopPropagation();
              onSelectSlot('back');
            }}
          >
            <boxGeometry args={[0.64 * wTorso, 1.24, 0.035]} />
            <meshStandardMaterial
              color={backVis.primaryHex}
              emissive={backVis.emissiveHex}
              emissiveIntensity={isSelected('back') ? 0.6 : 0.12}
              metalness={backVis.metalness}
              roughness={backVis.roughness}
            />
          </mesh>
        )}

        {/* PAULDRONS / SHOULDERS */}
        {renderPauldron(-1)}
        {renderPauldron(1)}

        {/* HEAD, RACE FEATURES (BEARD / HORNS / EARS), & HELM */}
        <group
          position={[0, 1.84, 0.02]}
          onClick={(e) => {
            e.stopPropagation();
            onSelectSlot('head');
          }}
        >
          {/* Base Head */}
          <mesh castShadow>
            <sphereGeometry args={[0.185, 20, 18]} />
            <meshStandardMaterial color={profile.skinColor} roughness={0.62} metalness={0.05} />
          </mesh>

          {/* Glowing Eyes (Molten Dark Iron Orange, Void Blue, Light Gold, etc.) */}
          {[-0.06, 0.06].map((ex, i) => (
            <mesh key={i} position={[ex, 0.02, 0.165]}>
              <sphereGeometry args={[0.022, 10, 10]} />
              <meshStandardMaterial
                color={profile.eyeGlow}
                emissive={profile.eyeGlow}
                emissiveIntensity={2.1}
              />
            </mesh>
          ))}

          {/* Sculpted Dwarven / Dark Iron Braided Beard */}
          {profile.hasBeard && !isFemale && (
            <group position={[0, -0.15, 0.14]}>
              <mesh castShadow>
                <coneGeometry args={[0.13, 0.34, 8]} />
                <meshStandardMaterial
                  color={profile.hairColor}
                  emissive={race.id === 34 ? '#ff5514' : '#000000'}
                  emissiveIntensity={race.id === 34 ? 0.45 : 0}
                  roughness={0.75}
                />
              </mesh>
              <mesh position={[-0.08, -0.05, 0.01]} rotation={[0, 0, 0.18]}>
                <cylinderGeometry args={[0.032, 0.02, 0.24, 8]} />
                <meshStandardMaterial
                  color={profile.hairColor}
                  emissive={race.id === 34 ? '#ff5514' : '#000000'}
                  emissiveIntensity={race.id === 34 ? 0.55 : 0}
                  roughness={0.7}
                />
              </mesh>
              <mesh position={[0.08, -0.05, 0.01]} rotation={[0, 0, -0.18]}>
                <cylinderGeometry args={[0.032, 0.02, 0.24, 8]} />
                <meshStandardMaterial
                  color={profile.hairColor}
                  emissive={race.id === 34 ? '#ff5514' : '#000000'}
                  emissiveIntensity={race.id === 34 ? 0.55 : 0}
                  roughness={0.7}
                />
              </mesh>
            </group>
          )}

          {/* Racial Elf Ears */}
          {profile.earStyle === 'elf' &&
            [-1, 1].map((side) => (
              <mesh
                key={side}
                position={[side * 0.21, 0.03, -0.02]}
                rotation={[0, 0, side * -1.1]}
              >
                <coneGeometry args={[0.035, 0.18, 6]} />
                <meshStandardMaterial color={profile.skinColor} roughness={0.6} />
              </mesh>
            ))}

          {/* Racial Horns */}
          {profile.hasHorns &&
            [-1, 1].map((side) => (
              <mesh
                key={side}
                position={[side * 0.15, 0.16, 0.02]}
                rotation={[0.25, 0, side * -0.55]}
              >
                <coneGeometry args={[0.04, 0.24, 8]} />
                <meshStandardMaterial color="#3c3733" roughness={0.45} />
              </mesh>
            ))}

          {/* EQUIPPED HELM GEOMETRY */}
          {!hideHead && (
            <group>
              <mesh position={[0, 0.05, 0]} castShadow>
                <sphereGeometry args={[0.21, 20, 16, 0, Math.PI * 2, 0, Math.PI * 0.62]} />
                <meshStandardMaterial
                  color={headVis.primaryHex}
                  metalness={headVis.metalness}
                  roughness={headVis.roughness}
                />
              </mesh>
              {/* Brow / Crown Diadem */}
              <mesh position={[0, 0.07, 0.17]}>
                <boxGeometry args={[0.28, 0.065, 0.09]} />
                <meshStandardMaterial
                  color={headVis.secondaryHex}
                  emissive={headVis.emissiveHex}
                  emissiveIntensity={emissiveBoost('head', 0.65)}
                  metalness={0.9}
                  roughness={0.22}
                />
              </mesh>
              {/* Storm Crown / Horned Greathelm / Halo Crest */}
              {(headVis.helmStyle === 'storm-crown' ||
                headVis.helmStyle === 'horned-greathelm' ||
                headVis.helmStyle === 'primal-visage') &&
                [-1, 1].map((side) => (
                  <mesh
                    key={side}
                    position={[side * 0.17, 0.21, 0.03]}
                    rotation={[0.15, 0, side * -0.42]}
                  >
                    <coneGeometry args={[0.045, 0.26, 6]} />
                    <meshStandardMaterial
                      color={headVis.secondaryHex}
                      emissive={headVis.emissiveHex}
                      emissiveIntensity={emissiveBoost('head', 0.85)}
                      metalness={0.88}
                      roughness={0.22}
                    />
                  </mesh>
                ))}
              {headVis.helmStyle === 'halo-casque' && (
                <mesh position={[0, 0.22, -0.05]}>
                  <torusGeometry args={[0.24, 0.022, 10, 32]} />
                  <meshStandardMaterial
                    color={headVis.emissiveHex}
                    emissive={headVis.emissiveHex}
                    emissiveIntensity={emissiveBoost('head', 1.4)}
                  />
                </mesh>
              )}
              {headVis.helmStyle === 'hooded-cowl' && (
                <mesh position={[0, 0.05, -0.03]}>
                  <coneGeometry args={[0.27, 0.36, 12]} />
                  <meshStandardMaterial
                    color={headVis.primaryHex}
                    roughness={0.55}
                    metalness={0.25}
                  />
                </mesh>
              )}
            </group>
          )}
        </group>

        {/* ================================================================= */}
        {/* LEFT ARM + GAUNTLET + MAIN HAND WEAPON                            */}
        {/* ================================================================= */}
        <group ref={leftArmRef} position={[-0.43 * wShoulder, 1.46, 0]}>
          {/* Upper Arm */}
          <mesh position={[-0.04, -0.18, 0]} castShadow>
            <cylinderGeometry args={[0.095, 0.085, 0.34, 12]} />
            <meshStandardMaterial
              color={chestVis.primaryHex}
              metalness={chestVis.metalness}
              roughness={chestVis.roughness}
            />
          </mesh>
          {/* Gauntlet & Wrist */}
          <group
            position={[-0.05, -0.42, 0.05]}
            onClick={(e) => {
              e.stopPropagation();
              onSelectSlot('hands');
            }}
          >
            <mesh castShadow>
              <cylinderGeometry args={[0.095, 0.11, 0.24, 12]} />
              <meshStandardMaterial
                color={handsVis.primaryHex}
                metalness={handsVis.metalness}
                roughness={handsVis.roughness}
              />
            </mesh>
            <mesh position={[0, 0.06, 0]}>
              <torusGeometry args={[0.105, 0.02, 8, 16]} />
              <meshStandardMaterial
                color={handsVis.secondaryHex}
                emissive={handsVis.emissiveHex}
                emissiveIntensity={emissiveBoost('hands', 0.45)}
                metalness={0.88}
                roughness={0.25}
              />
            </mesh>
          </group>

          {/* MAIN HAND WEAPON */}
          <group
            position={[-0.06, -0.58, 0.14]}
            rotation={[0.45, 0, 0.12]}
            onClick={(e) => {
              e.stopPropagation();
              onSelectSlot('mainHand');
            }}
          >
            {mhVis.weaponStyle === 'fist-claw' ? (
              <group>
                {/* The Fist of Ra-den Titan Storm Claw */}
                <mesh castShadow>
                  <boxGeometry args={[0.16, 0.18, 0.28]} />
                  <meshStandardMaterial
                    color={mhVis.primaryHex}
                    metalness={0.9}
                    roughness={0.22}
                  />
                </mesh>
                {[-0.055, 0, 0.055].map((cx, i) => (
                  <mesh key={i} position={[cx, -0.02, 0.28]} rotation={[Math.PI / 2, 0, 0]}>
                    <coneGeometry args={[0.026, 0.36, 6]} />
                    <meshStandardMaterial
                      color={mhVis.emissiveHex}
                      emissive={mhVis.emissiveHex}
                      emissiveIntensity={emissiveBoost('mainHand', 1.4)}
                      metalness={0.6}
                      roughness={0.18}
                    />
                  </mesh>
                ))}
              </group>
            ) : mhVis.weaponStyle === 'warhammer' ? (
              <group>
                <mesh position={[0, 0.18, 0]}>
                  <cylinderGeometry args={[0.028, 0.028, 1.15, 10]} />
                  <meshStandardMaterial color={mhVis.primaryHex} metalness={0.85} roughness={0.3} />
                </mesh>
                <mesh position={[0, 0.72, 0]} castShadow>
                  <boxGeometry args={[0.24, 0.24, 0.42]} />
                  <meshStandardMaterial
                    color={mhVis.secondaryHex}
                    emissive={mhVis.emissiveHex}
                    emissiveIntensity={emissiveBoost('mainHand', 0.7)}
                    metalness={0.92}
                    roughness={0.2}
                  />
                </mesh>
              </group>
            ) : mhVis.weaponStyle === 'warglaive' ? (
              <group rotation={[0, 0, 0.5]}>
                <mesh>
                  <torusGeometry args={[0.38, 0.045, 8, 20, Math.PI * 1.15]} />
                  <meshStandardMaterial
                    color={mhVis.secondaryHex}
                    emissive={mhVis.emissiveHex}
                    emissiveIntensity={emissiveBoost('mainHand', 1.25)}
                    metalness={0.88}
                    roughness={0.2}
                  />
                </mesh>
              </group>
            ) : mhVis.weaponStyle === 'bow' ? (
              <group rotation={[0, Math.PI / 2, 0]}>
                <mesh>
                  <torusGeometry args={[0.45, 0.032, 8, 24, Math.PI]} />
                  <meshStandardMaterial
                    color={mhVis.secondaryHex}
                    emissive={mhVis.emissiveHex}
                    emissiveIntensity={emissiveBoost('mainHand', 0.9)}
                    metalness={0.82}
                    roughness={0.26}
                  />
                </mesh>
              </group>
            ) : (
              /* Storm Staff / Runeblade default */
              <group>
                <mesh position={[0, 0.28, 0]} castShadow>
                  <cylinderGeometry args={[0.026, 0.022, 1.55, 10]} />
                  <meshStandardMaterial color={mhVis.primaryHex} metalness={0.86} roughness={0.26} />
                </mesh>
                <mesh position={[0, 1.06, 0]}>
                  <octahedronGeometry args={[0.13, 0]} />
                  <meshStandardMaterial
                    color={mhVis.emissiveHex}
                    emissive={mhVis.emissiveHex}
                    emissiveIntensity={emissiveBoost('mainHand', 1.45)}
                    metalness={0.3}
                    roughness={0.15}
                  />
                </mesh>
                <mesh position={[0, 1.06, 0]} rotation={[0.4, 0.3, 0]}>
                  <torusGeometry args={[0.2, 0.02, 8, 24]} />
                  <meshStandardMaterial color={mhVis.secondaryHex} metalness={0.92} roughness={0.2} />
                </mesh>
              </group>
            )}
          </group>
        </group>

        {/* ================================================================= */}
        {/* RIGHT ARM + GAUNTLET + OFF HAND WARD / SHIELD                     */}
        {/* ================================================================= */}
        <group ref={rightArmRef} position={[0.43 * wShoulder, 1.46, 0]}>
          <mesh position={[0.04, -0.18, 0]} castShadow>
            <cylinderGeometry args={[0.095, 0.085, 0.34, 12]} />
            <meshStandardMaterial
              color={chestVis.primaryHex}
              metalness={chestVis.metalness}
              roughness={chestVis.roughness}
            />
          </mesh>
          <group
            position={[0.05, -0.42, 0.05]}
            onClick={(e) => {
              e.stopPropagation();
              onSelectSlot('hands');
            }}
          >
            <mesh castShadow>
              <cylinderGeometry args={[0.095, 0.11, 0.24, 12]} />
              <meshStandardMaterial
                color={handsVis.primaryHex}
                metalness={handsVis.metalness}
                roughness={handsVis.roughness}
              />
            </mesh>
          </group>

          {/* OFF HAND SHIELD / FLOATING WARD / ORB */}
          {slots.offHand && (
            <group
              position={[0.16, -0.42, 0.16]}
              rotation={[0.15, 0.55, 0]}
              onClick={(e) => {
                e.stopPropagation();
                onSelectSlot('offHand');
              }}
            >
              {ohVis.offHandStyle === 'floating-orb' ? (
                <group>
                  <mesh>
                    <icosahedronGeometry args={[0.14, 1]} />
                    <meshStandardMaterial
                      color={ohVis.emissiveHex}
                      emissive={ohVis.emissiveHex}
                      emissiveIntensity={emissiveBoost('offHand', 1.4)}
                      roughness={0.18}
                    />
                  </mesh>
                </group>
              ) : (
                /* Highkeeper's Ward / Storm Bulwark Shield */
                <group>
                  <mesh castShadow>
                    <cylinderGeometry args={[0.32, 0.24, 0.06, 6]} />
                    <meshStandardMaterial
                      color={ohVis.primaryHex}
                      metalness={0.9}
                      roughness={0.24}
                    />
                  </mesh>
                  <mesh position={[0, 0.035, 0]} rotation={[Math.PI / 2, 0, 0]}>
                    <torusGeometry args={[0.26, 0.025, 8, 6]} />
                    <meshStandardMaterial
                      color={ohVis.secondaryHex}
                      metalness={0.94}
                      roughness={0.2}
                    />
                  </mesh>
                  <mesh position={[0, 0.05, 0]}>
                    <octahedronGeometry args={[0.095, 0]} />
                    <meshStandardMaterial
                      color={ohVis.emissiveHex}
                      emissive={ohVis.emissiveHex}
                      emissiveIntensity={emissiveBoost('offHand', 1.35)}
                    />
                  </mesh>
                </group>
              )}
            </group>
          )}
        </group>

        {/* OPTIONAL 3D M2 ATTACHMENT POINT CALLOUTS */}
        {showNodes && (
          <>
            {!hideHead && (
              <AttachmentNodeTag
                position={[0, 2.28, 0.1]}
                label="HEAD"
                slot="head"
                active={isSelected('head')}
                onClick={onSelectSlot}
              />
            )}
            <AttachmentNodeTag
              position={[-0.78 * wShoulder, 1.92, 0.1]}
              label="SHOULDERS"
              slot="shoulder"
              active={isSelected('shoulder')}
              onClick={onSelectSlot}
            />
            <AttachmentNodeTag
              position={[0.1, 1.44, 0.42 * wTorso]}
              label="CHEST"
              slot="chest"
              active={isSelected('chest')}
              onClick={onSelectSlot}
            />
            <AttachmentNodeTag
              position={[0.08, 0.96, 0.44 * wTorso]}
              label="WAIST"
              slot="waist"
              active={isSelected('waist')}
              onClick={onSelectSlot}
            />
            <AttachmentNodeTag
              position={[-0.96 * wShoulder, 1.02, 0.22]}
              label="MAIN HAND"
              slot="mainHand"
              active={isSelected('mainHand')}
              onClick={onSelectSlot}
            />
            {slots.offHand && (
              <AttachmentNodeTag
                position={[0.96 * wShoulder, 1.12, 0.22]}
                label="OFF HAND"
                slot="offHand"
                active={isSelected('offHand')}
                onClick={onSelectSlot}
              />
            )}
            <AttachmentNodeTag
              position={[0.56, 0.42, 0.28]}
              label="FEET"
              slot="feet"
              active={isSelected('feet')}
              onClick={onSelectSlot}
            />
          </>
        )}
      </group>
    </group>
  );
}
