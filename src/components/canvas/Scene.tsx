import { useCallback, useEffect, useRef, type RefObject } from 'react';
import { Sky, Stars } from '@react-three/drei';
import { Canvas, useFrame } from '@react-three/fiber';
import { Bloom, EffectComposer, ToneMapping } from '@react-three/postprocessing';
import { ToneMappingMode } from 'postprocessing';
import * as THREE from 'three';
import { useGameStore, type TimeOfDay } from '../../store/useGameStore';
import { Bike, type BikeHandle } from './Bike';
import { ChaseCamera } from './ChaseCamera';
import { CityMesh, type CityWorldData } from './CityMesh';

interface LightingPreset {
  bg: string;
  fogNear: number;
  fogFar: number;
  sunPos: readonly [number, number, number];
  sunColor: string;
  sunIntensity: number;
  hemiSky: string;
  hemiGround: string;
  hemiIntensity: number;
  rimColor: string;
  rimIntensity: number;
  groundColor: string;
  gridPrimary: string;
  gridSecondary: string;
  sky?: {
    sunPosition: [number, number, number];
    turbidity: number;
    rayleigh: number;
    mieCoefficient: number;
    mieDirectionalG: number;
  };
}

const LIGHTING_PRESETS: Readonly<Record<TimeOfDay, LightingPreset>> = {
  golden: {
    bg: '#d89b6e',
    fogNear: 45,
    fogFar: 220,
    sunPos: [40, 18, -60],
    sunColor: '#ffd4a3',
    sunIntensity: 2.6,
    hemiSky: '#f6be88',
    hemiGround: '#232834',
    hemiIntensity: 0.9,
    rimColor: '#8ab4f8',
    rimIntensity: 0.45,
    groundColor: '#1f2329',
    gridPrimary: '#475569',
    gridSecondary: '#2b323f',
    sky: {
      sunPosition: [80, 14, -120],
      turbidity: 8,
      rayleigh: 2.2,
      mieCoefficient: 0.008,
      mieDirectionalG: 0.85,
    },
  },
  noon: {
    bg: '#b6d5f2',
    fogNear: 60,
    fogFar: 270,
    sunPos: [28, 80, -35],
    sunColor: '#fff9f0',
    sunIntensity: 2.8,
    hemiSky: '#cce2ff',
    hemiGround: '#3d434e',
    hemiIntensity: 1.05,
    rimColor: '#e0eeff',
    rimIntensity: 0.35,
    groundColor: '#242930',
    gridPrimary: '#526072',
    gridSecondary: '#313946',
    sky: {
      sunPosition: [28, 95, -35],
      turbidity: 2.8,
      rayleigh: 1.1,
      mieCoefficient: 0.004,
      mieDirectionalG: 0.72,
    },
  },
  night: {
    bg: '#090e1c',
    fogNear: 28,
    fogFar: 175,
    sunPos: [-28, 40, -42],
    sunColor: '#7ea2e0',
    sunIntensity: 0.6,
    hemiSky: '#223354',
    hemiGround: '#0a0e16',
    hemiIntensity: 0.38,
    rimColor: '#4c6fae',
    rimIntensity: 0.24,
    groundColor: '#12161d',
    gridPrimary: '#243044',
    gridSecondary: '#161e2b',
  },
};

interface DynamicEnvironmentProps {
  bikeRef: RefObject<BikeHandle | null>;
}

/**
 * Manages time-of-day sky, fog, lighting, and a follow-bike shadow frustum
 * so shadows stay sharp anywhere inside the loaded city.
 */
function DynamicEnvironment({ bikeRef }: DynamicEnvironmentProps) {
  const timeOfDay = useGameStore((state) => state.timeOfDay);
  const preset = LIGHTING_PRESETS[timeOfDay];

  const sunLightRef = useRef<THREE.DirectionalLight>(null);
  const sunTargetRef = useRef<THREE.Object3D>(null);

  useEffect(() => {
    if (sunLightRef.current && sunTargetRef.current) {
      sunLightRef.current.target = sunTargetRef.current;
    }
  }, []);

  useFrame(() => {
    const light = sunLightRef.current;
    const target = sunTargetRef.current;
    const physics = bikeRef.current?.getPhysicsState();
    if (!light || !target || !physics) {
      return;
    }

    target.position.set(physics.x, 0, physics.z);
    target.updateMatrixWorld();
    light.position.set(
      physics.x + preset.sunPos[0],
      preset.sunPos[1],
      physics.z + preset.sunPos[2]
    );
  });

  return (
    <>
      <color attach="background" args={[preset.bg]} />
      <fog attach="fog" args={[preset.bg, preset.fogNear, preset.fogFar]} />

      {preset.sky ? (
        <Sky
          distance={450}
          sunPosition={preset.sky.sunPosition}
          turbidity={preset.sky.turbidity}
          rayleigh={preset.sky.rayleigh}
          mieCoefficient={preset.sky.mieCoefficient}
          mieDirectionalG={preset.sky.mieDirectionalG}
        />
      ) : (
        <Stars
          radius={260}
          depth={60}
          count={2200}
          factor={3.2}
          saturation={0.1}
          fade
          speed={0}
        />
      )}

      <hemisphereLight
        args={[preset.hemiSky, preset.hemiGround, preset.hemiIntensity]}
      />

      <directionalLight
        ref={sunLightRef}
        position={[preset.sunPos[0], preset.sunPos[1], preset.sunPos[2]]}
        intensity={preset.sunIntensity}
        color={preset.sunColor}
        castShadow
        shadow-mapSize={[2048, 2048]}
        shadow-camera-near={1}
        shadow-camera-far={180}
        shadow-camera-left={-36}
        shadow-camera-right={36}
        shadow-camera-top={36}
        shadow-camera-bottom={-36}
        shadow-bias={-0.0004}
        shadow-normalBias={0.035}
      />
      <object3D ref={sunTargetRef} />

      <directionalLight
        position={[-20, 10, 25]}
        intensity={preset.rimIntensity}
        color={preset.rimColor}
      />

      {/* 400m × 400m flat dark-asphalt ground plane */}
      <mesh
        rotation={[-Math.PI / 2, 0, 0]}
        position={[0, 0, 0]}
        receiveShadow
        name="ground-asphalt"
      >
        <planeGeometry args={[400, 400]} />
        <meshStandardMaterial
          color={preset.groundColor}
          roughness={0.9}
          metalness={0.06}
        />
      </mesh>

      {/* Subtle 5m spacing grid helper slightly above ground to prevent z-fighting */}
      <gridHelper
        args={[400, 80, preset.gridPrimary, preset.gridSecondary]}
        position={[0, 0.005, 0]}
      />

      {timeOfDay === 'night' && (
        <EffectComposer multisampling={0}>
          <Bloom
            mipmapBlur
            luminanceThreshold={1.0}
            intensity={0.45}
            radius={0.55}
          />
          <ToneMapping mode={ToneMappingMode.ACES_FILMIC} />
        </EffectComposer>
      )}
    </>
  );
}

/**
 * Main React Three Fiber scene configured for WebGL2 ACESFilmic rendering,
 * dynamic time-of-day lighting, night-mode bloom, procedural OSM city meshes,
 * and the articulated motorcycle rig.
 */
export function Scene() {
  const bikeRef = useRef<BikeHandle>(null);
  const worldRef = useRef<CityWorldData | null>(null);

  const handleWorldReady = useCallback((world: CityWorldData | null) => {
    worldRef.current = world;
  }, []);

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
      <DynamicEnvironment bikeRef={bikeRef} />

      {/* Procedural OSM city roads, buildings, PBR textures & instanced props */}
      <CityMesh onWorldReady={handleWorldReady} />

      {/* Articulated motorcycle with arcade-sim controller & collision */}
      <Bike ref={bikeRef} worldRef={worldRef} />

      {/* Multi-mode camera rig (Chase / FPV / Orbit) */}
      <ChaseCamera targetRef={bikeRef} />
    </Canvas>
  );
}
