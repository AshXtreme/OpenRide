import { useRef } from 'react';
import { Sky } from '@react-three/drei';
import { Canvas } from '@react-three/fiber';
import * as THREE from 'three';
import { Bike, type BikeHandle } from './Bike';
import { ChaseCamera } from './ChaseCamera';
import { CityMesh } from './CityMesh';

/** Golden-hour horizon color shared by background fallback and atmospheric fog. */
const HORIZON_COLOR = '#d89b6e';

/**
 * Main React Three Fiber scene configured for WebGL2 ACESFilmic rendering,
 * golden-hour directional sunlight with soft shadows, and a 400m × 400m test deck.
 */
export function Scene() {
  const bikeRef = useRef<BikeHandle>(null);

  return (
    <Canvas
      shadows
      dpr={[1, 2]}
      camera={{ fov: 50, near: 0.1, far: 600, position: [0, 2.35, 5.4] }}
      gl={{
        antialias: true,
        toneMapping: THREE.ACESFilmicToneMapping,
        toneMappingExposure: 1.05,
      }}
      className="h-full w-full"
    >
      {/* Matching sky backdrop & atmospheric fog */}
      <color attach="background" args={[HORIZON_COLOR]} />
      <fog attach="fog" args={[HORIZON_COLOR, 45, 220]} />

      {/* Golden-hour procedural sky dome */}
      <Sky
        distance={450}
        sunPosition={[80, 14, -120]}
        turbidity={8}
        rayleigh={2.2}
        mieCoefficient={0.008}
        mieDirectionalG={0.85}
      />

      {/* Ambient sky/ground fill */}
      <hemisphereLight args={['#f6be88', '#232834', 0.9]} />

      {/* Primary golden-hour sun casting soft shadows */}
      <directionalLight
        position={[40, 18, -60]}
        intensity={2.6}
        color="#ffd4a3"
        castShadow
        shadow-mapSize={[2048, 2048]}
        shadow-camera-near={1}
        shadow-camera-far={160}
        shadow-camera-left={-22}
        shadow-camera-right={22}
        shadow-camera-top={22}
        shadow-camera-bottom={-22}
        shadow-bias={-0.0004}
        shadow-normalBias={0.03}
      />

      {/* Subtle cool rim fill for metallic separation on the shadow side */}
      <directionalLight
        position={[-20, 10, 25]}
        intensity={0.45}
        color="#8ab4f8"
      />

      {/* 400m × 400m flat dark-asphalt ground plane */}
      <mesh
        rotation={[-Math.PI / 2, 0, 0]}
        position={[0, 0, 0]}
        receiveShadow
        name="ground-asphalt"
      >
        <planeGeometry args={[400, 400]} />
        <meshStandardMaterial color="#1f2329" roughness={0.88} metalness={0.08} />
      </mesh>

      {/* Subtle 5m spacing grid helper slightly above ground to prevent z-fighting */}
      <gridHelper
        args={[400, 80, '#475569', '#2b323f']}
        position={[0, 0.005, 0]}
      />

      {/* Procedural OSM city roads and buildings */}
      <CityMesh />

      {/* Articulated placeholder motorcycle facing -Z */}
      <Bike ref={bikeRef} />

      {/* Chase / Orbit camera rig */}
      <ChaseCamera targetRef={bikeRef} />
    </Canvas>
  );
}
