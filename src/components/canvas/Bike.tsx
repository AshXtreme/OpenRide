import { forwardRef, useImperativeHandle, useRef } from 'react';
import * as THREE from 'three';

/**
 * Articulated refs exposed by {@link Bike} so the physics loop can animate
 * leaning, steering, and wheel spin without triggering React re-renders.
 */
export interface BikeHandle {
  /** Root world-space group oriented with forward along `-Z`. */
  root: THREE.Group | null;
  /** Body assembly pivoted at ground contact (`y = 0`) for banking/leaning around `Z`. */
  body: THREE.Group | null;
  /** Front fork assembly pivoted along the steering head tube axis for steering around local `Y`. */
  frontFork: THREE.Group | null;
  /** Front wheel group rotated around local `X` for rolling spin. */
  frontWheel: THREE.Group | null;
  /** Rear wheel group rotated around local `X` for rolling spin. */
  rearWheel: THREE.Group | null;
}

const WHEEL_RADIUS = 0.24;
const TIRE_TUBE = 0.075;
const AXLE_HEIGHT = WHEEL_RADIUS + TIRE_TUBE; // 0.315m so tires sit flush on y = 0

const FORK_PIVOT_Y = 0.86;
const FORK_PIVOT_Z = -0.48;
const FORK_RAKE_RAD = 0.34; // ~19.5° rake
const FORK_LENGTH = (FORK_PIVOT_Y - AXLE_HEIGHT) / Math.cos(FORK_RAKE_RAD);

const SPOKE_ANGLES = [0, Math.PI / 3, (2 * Math.PI) / 3] as const;

interface WheelProps {
  tireWidthScale?: number;
}

/**
 * Detailed placeholder motorcycle wheel oriented to spin around its local `X` axis.
 */
function Wheel({ tireWidthScale = 1 }: WheelProps) {
  return (
    <group>
      {/* Tire (rotated so torus lies in the YZ plane and rolls along -Z/+Z) */}
      <mesh
        rotation={[0, Math.PI / 2, 0]}
        scale={[1, 1, tireWidthScale]}
        castShadow
        receiveShadow
      >
        <torusGeometry args={[WHEEL_RADIUS, TIRE_TUBE, 16, 32]} />
        <meshStandardMaterial color="#181b20" roughness={0.9} metalness={0.05} />
      </mesh>

      {/* Outer rim band */}
      <mesh rotation={[0, 0, Math.PI / 2]} castShadow>
        <cylinderGeometry args={[0.19, 0.19, 0.1 * tireWidthScale, 24, 1, true]} />
        <meshStandardMaterial
          color="#3a404a"
          roughness={0.35}
          metalness={0.85}
          side={THREE.DoubleSide}
        />
      </mesh>

      {/* Center hub */}
      <mesh rotation={[0, 0, Math.PI / 2]} castShadow>
        <cylinderGeometry args={[0.065, 0.065, 0.16 * tireWidthScale, 16]} />
        <meshStandardMaterial color="#7b8391" roughness={0.3} metalness={0.9} />
      </mesh>

      {/* Brake rotor disc */}
      <mesh
        position={[0.075 * tireWidthScale, 0, 0]}
        rotation={[0, 0, Math.PI / 2]}
      >
        <cylinderGeometry args={[0.145, 0.145, 0.012, 24]} />
        <meshStandardMaterial color="#9aa3b2" roughness={0.28} metalness={0.92} />
      </mesh>

      {/* Spokes so rolling rotation is clearly visible */}
      {SPOKE_ANGLES.map((angle) => (
        <mesh key={angle} rotation={[angle, 0, 0]}>
          <boxGeometry args={[0.025, 0.37, 0.022]} />
          <meshStandardMaterial color="#586170" roughness={0.35} metalness={0.85} />
        </mesh>
      ))}
    </group>
  );
}

/**
 * Articulated placeholder street motorcycle facing `-Z` (North).
 * Exposes separate refs for body lean, fork steering, and wheel rotation.
 */
export const Bike = forwardRef<BikeHandle>(function Bike(_, ref) {
  const rootRef = useRef<THREE.Group>(null);
  const bodyRef = useRef<THREE.Group>(null);
  const frontForkRef = useRef<THREE.Group>(null);
  const frontWheelRef = useRef<THREE.Group>(null);
  const rearWheelRef = useRef<THREE.Group>(null);

  useImperativeHandle(
    ref,
    () => ({
      get root() {
        return rootRef.current;
      },
      get body() {
        return bodyRef.current;
      },
      get frontFork() {
        return frontForkRef.current;
      },
      get frontWheel() {
        return frontWheelRef.current;
      },
      get rearWheel() {
        return rearWheelRef.current;
      },
    }),
    []
  );

  return (
    <group ref={rootRef} name="bike-root">
      {/* Body group pivots at ground level (y = 0) so leaning tilts naturally */}
      <group ref={bodyRef} name="bike-body">
        {/* Rear wheel */}
        <group
          ref={rearWheelRef}
          name="rear-wheel"
          position={[0, AXLE_HEIGHT, 0.72]}
        >
          <Wheel tireWidthScale={1.25} />
        </group>

        {/* Rear swingarm */}
        <group name="swingarm">
          <mesh position={[-0.12, 0.35, 0.44]} rotation={[0.16, 0, 0]} castShadow>
            <boxGeometry args={[0.04, 0.065, 0.58]} />
            <meshStandardMaterial color="#2a2f38" roughness={0.45} metalness={0.8} />
          </mesh>
          <mesh position={[0.12, 0.35, 0.44]} rotation={[0.16, 0, 0]} castShadow>
            <boxGeometry args={[0.04, 0.065, 0.58]} />
            <meshStandardMaterial color="#2a2f38" roughness={0.45} metalness={0.8} />
          </mesh>
          {/* Rear monoshock coil accent */}
          <mesh position={[0, 0.52, 0.36]} rotation={[0.62, 0, 0]}>
            <cylinderGeometry args={[0.032, 0.032, 0.28, 12]} />
            <meshStandardMaterial color="#e0481e" roughness={0.4} metalness={0.5} />
          </mesh>
        </group>

        {/* Main chassis / engine block */}
        <group name="chassis">
          {/* Engine crankcase */}
          <mesh position={[0, 0.43, 0.02]} castShadow receiveShadow>
            <boxGeometry args={[0.31, 0.3, 0.46]} />
            <meshStandardMaterial color="#20252d" roughness={0.6} metalness={0.75} />
          </mesh>
          {/* Upper cylinder block */}
          <mesh
            position={[0, 0.62, -0.09]}
            rotation={[0.25, 0, 0]}
            castShadow
          >
            <boxGeometry args={[0.26, 0.24, 0.25]} />
            <meshStandardMaterial color="#2d343e" roughness={0.5} metalness={0.8} />
          </mesh>
          {/* Side frame rails */}
          <mesh position={[-0.145, 0.69, -0.14]} rotation={[-0.22, 0, 0]} castShadow>
            <boxGeometry args={[0.038, 0.06, 0.68]} />
            <meshStandardMaterial color="#3c4452" roughness={0.35} metalness={0.85} />
          </mesh>
          <mesh position={[0.145, 0.69, -0.14]} rotation={[-0.22, 0, 0]} castShadow>
            <boxGeometry args={[0.038, 0.06, 0.68]} />
            <meshStandardMaterial color="#3c4452" roughness={0.35} metalness={0.85} />
          </mesh>
          {/* Subframe rails under seat */}
          <mesh position={[-0.1, 0.74, 0.46]} rotation={[0.2, 0, 0]} castShadow>
            <boxGeometry args={[0.032, 0.045, 0.62]} />
            <meshStandardMaterial color="#2d343e" roughness={0.45} metalness={0.8} />
          </mesh>
          <mesh position={[0.1, 0.74, 0.46]} rotation={[0.2, 0, 0]} castShadow>
            <boxGeometry args={[0.032, 0.045, 0.62]} />
            <meshStandardMaterial color="#2d343e" roughness={0.45} metalness={0.8} />
          </mesh>
          {/* Steering head tube */}
          <mesh
            position={[0, FORK_PIVOT_Y - 0.06, FORK_PIVOT_Z + 0.03]}
            rotation={[FORK_RAKE_RAD, 0, 0]}
            castShadow
          >
            <cylinderGeometry args={[0.048, 0.052, 0.22, 16]} />
            <meshStandardMaterial color="#2d343e" roughness={0.4} metalness={0.85} />
          </mesh>
        </group>

        {/* Fuel tank */}
        <group name="fuel-tank" position={[0, 0.86, -0.14]}>
          <mesh scale={[1, 0.72, 1.48]} castShadow receiveShadow>
            <sphereGeometry args={[0.2, 24, 18]} />
            <meshStandardMaterial color="#dc441e" roughness={0.22} metalness={0.68} />
          </mesh>
          {/* Dark tank knee grips */}
          <mesh position={[-0.17, -0.02, 0.08]} scale={[0.25, 0.45, 0.75]}>
            <sphereGeometry args={[0.12, 12, 10]} />
            <meshStandardMaterial color="#181b20" roughness={0.85} metalness={0.1} />
          </mesh>
          <mesh position={[0.17, -0.02, 0.08]} scale={[0.25, 0.45, 0.75]}>
            <sphereGeometry args={[0.12, 12, 10]} />
            <meshStandardMaterial color="#181b20" roughness={0.85} metalness={0.1} />
          </mesh>
        </group>

        {/* Seat & tail fairing */}
        <group name="seat-tail">
          {/* Rider saddle */}
          <mesh position={[0, 0.79, 0.28]} rotation={[0.08, 0, 0]} castShadow receiveShadow>
            <boxGeometry args={[0.24, 0.075, 0.42]} />
            <meshStandardMaterial color="#15181d" roughness={0.9} metalness={0.05} />
          </mesh>
          {/* Pillion seat */}
          <mesh position={[0, 0.87, 0.63]} rotation={[0.18, 0, 0]} castShadow receiveShadow>
            <boxGeometry args={[0.19, 0.065, 0.3]} />
            <meshStandardMaterial color="#181b20" roughness={0.88} metalness={0.05} />
          </mesh>
          {/* Painted tail cowl */}
          <mesh position={[0, 0.82, 0.69]} rotation={[0.22, 0, 0]} castShadow>
            <boxGeometry args={[0.21, 0.085, 0.42]} />
            <meshStandardMaterial color="#dc441e" roughness={0.25} metalness={0.65} />
          </mesh>
          {/* Glowing LED taillight strip */}
          <mesh position={[0, 0.855, 0.905]} rotation={[0.2, 0, 0]}>
            <boxGeometry args={[0.14, 0.028, 0.02]} />
            <meshStandardMaterial
              color="#ff3b30"
              emissive="#ff2d20"
              emissiveIntensity={2.2}
              toneMapped={false}
            />
          </mesh>
          {/* Rear fender bracket */}
          <mesh position={[0, 0.67, 0.93]} rotation={[0.72, 0, 0]} castShadow>
            <boxGeometry args={[0.11, 0.022, 0.28]} />
            <meshStandardMaterial color="#1f232a" roughness={0.7} metalness={0.2} />
          </mesh>
        </group>

        {/* Exhaust pipe & right-side muffler */}
        <group name="exhaust">
          <mesh position={[0.15, 0.27, 0.16]} rotation={[Math.PI / 2, 0, 0]} castShadow>
            <cylinderGeometry args={[0.028, 0.032, 0.52, 12]} />
            <meshStandardMaterial color="#8c7a6b" roughness={0.38} metalness={0.85} />
          </mesh>
          <mesh position={[0.19, 0.38, 0.66]} rotation={[1.28, 0, 0]} castShadow>
            <cylinderGeometry args={[0.048, 0.038, 0.48, 16]} />
            <meshStandardMaterial color="#b4bcc8" roughness={0.24} metalness={0.92} />
          </mesh>
        </group>

        {/* Front fork steering assembly (outer group applies rake, inner pivots around steering axis) */}
        <group
          name="front-rake"
          position={[0, FORK_PIVOT_Y, FORK_PIVOT_Z]}
          rotation={[FORK_RAKE_RAD, 0, 0]}
        >
          <group ref={frontForkRef} name="front-fork">
            {/* Upper & lower triple clamps */}
            <mesh position={[0, 0.03, 0]} castShadow>
              <boxGeometry args={[0.25, 0.035, 0.095]} />
              <meshStandardMaterial color="#3c4452" roughness={0.32} metalness={0.88} />
            </mesh>
            <mesh position={[0, -0.14, 0]} castShadow>
              <boxGeometry args={[0.25, 0.035, 0.095]} />
              <meshStandardMaterial color="#3c4452" roughness={0.32} metalness={0.88} />
            </mesh>

            {/* Twin fork tubes */}
            <mesh position={[-0.105, -FORK_LENGTH * 0.5 + 0.02, 0]} castShadow>
              <cylinderGeometry args={[0.022, 0.022, FORK_LENGTH + 0.04, 14]} />
              <meshStandardMaterial color="#d2d8e2" roughness={0.18} metalness={0.95} />
            </mesh>
            <mesh position={[0.105, -FORK_LENGTH * 0.5 + 0.02, 0]} castShadow>
              <cylinderGeometry args={[0.022, 0.022, FORK_LENGTH + 0.04, 14]} />
              <meshStandardMaterial color="#d2d8e2" roughness={0.18} metalness={0.95} />
            </mesh>

            {/* Lower fork sliders */}
            <mesh position={[-0.105, -FORK_LENGTH + 0.14, 0]} castShadow>
              <cylinderGeometry args={[0.029, 0.026, 0.28, 14]} />
              <meshStandardMaterial color="#20252d" roughness={0.45} metalness={0.8} />
            </mesh>
            <mesh position={[0.105, -FORK_LENGTH + 0.14, 0]} castShadow>
              <cylinderGeometry args={[0.029, 0.026, 0.28, 14]} />
              <meshStandardMaterial color="#20252d" roughness={0.45} metalness={0.8} />
            </mesh>

            {/* Front fender hugging top of tire */}
            <mesh
              position={[0, -FORK_LENGTH + 0.26, -0.02]}
              rotation={[-FORK_RAKE_RAD, 0, 0]}
              castShadow
            >
              <boxGeometry args={[0.155, 0.032, 0.34]} />
              <meshStandardMaterial color="#dc441e" roughness={0.25} metalness={0.65} />
            </mesh>

            {/* Handlebars & grips (counter-rotated slightly so bar sits level) */}
            <group position={[0, 0.085, 0.02]} rotation={[-FORK_RAKE_RAD, 0, 0]}>
              <mesh rotation={[0, 0, Math.PI / 2]} castShadow>
                <cylinderGeometry args={[0.014, 0.014, 0.64, 12]} />
                <meshStandardMaterial color="#2a2f38" roughness={0.4} metalness={0.85} />
              </mesh>
              <mesh position={[-0.29, 0, 0.015]} rotation={[0, 0.16, Math.PI / 2]} castShadow>
                <cylinderGeometry args={[0.019, 0.019, 0.13, 12]} />
                <meshStandardMaterial color="#121418" roughness={0.92} metalness={0.05} />
              </mesh>
              <mesh position={[0.29, 0, 0.015]} rotation={[0, -0.16, Math.PI / 2]} castShadow>
                <cylinderGeometry args={[0.019, 0.019, 0.13, 12]} />
                <meshStandardMaterial color="#121418" roughness={0.92} metalness={0.05} />
              </mesh>

              {/* Instrument dash screen */}
              <mesh position={[0, 0.045, -0.065]} rotation={[-0.48, 0, 0]}>
                <boxGeometry args={[0.13, 0.065, 0.02]} />
                <meshStandardMaterial
                  color="#0f172a"
                  emissive="#38bdf8"
                  emissiveIntensity={0.45}
                  roughness={0.2}
                />
              </mesh>

              {/* Left & right mirror stems + heads */}
              <mesh position={[-0.24, 0.075, -0.01]} rotation={[0, 0, 0.42]}>
                <cylinderGeometry args={[0.006, 0.006, 0.14, 8]} />
                <meshStandardMaterial color="#20252d" roughness={0.5} metalness={0.7} />
              </mesh>
              <mesh position={[-0.29, 0.135, -0.01]}>
                <boxGeometry args={[0.085, 0.045, 0.018]} />
                <meshStandardMaterial color="#20252d" roughness={0.45} metalness={0.6} />
              </mesh>
              <mesh position={[0.24, 0.075, -0.01]} rotation={[0, 0, -0.42]}>
                <cylinderGeometry args={[0.006, 0.006, 0.14, 8]} />
                <meshStandardMaterial color="#20252d" roughness={0.5} metalness={0.7} />
              </mesh>
              <mesh position={[0.29, 0.135, -0.01]}>
                <boxGeometry args={[0.085, 0.045, 0.018]} />
                <meshStandardMaterial color="#20252d" roughness={0.45} metalness={0.6} />
              </mesh>
            </group>

            {/* Headlight housing & glowing lens facing -Z */}
            <group position={[0, -0.06, -0.115]} rotation={[-FORK_RAKE_RAD, 0, 0]}>
              <mesh rotation={[Math.PI / 2, 0, 0]} castShadow>
                <cylinderGeometry args={[0.095, 0.078, 0.095, 20]} />
                <meshStandardMaterial color="#1e2228" roughness={0.38} metalness={0.75} />
              </mesh>
              <mesh position={[0, 0, -0.05]} rotation={[Math.PI / 2, 0, 0]}>
                <cylinderGeometry args={[0.082, 0.082, 0.012, 20]} />
                <meshStandardMaterial
                  color="#fff8e1"
                  emissive="#ffe7a8"
                  emissiveIntensity={2.0}
                  roughness={0.1}
                  toneMapped={false}
                />
              </mesh>
            </group>

            {/* Front wheel */}
            <group
              ref={frontWheelRef}
              name="front-wheel"
              position={[0, -FORK_LENGTH, 0]}
            >
              <Wheel tireWidthScale={1} />
            </group>
          </group>
        </group>
      </group>
    </group>
  );
});
