import { useEffect, useRef, type RefObject } from 'react';
import { OrbitControls } from '@react-three/drei';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { useGameStore } from '../../store/useGameStore';
import type { BikeHandle } from './Bike';

interface ChaseCameraProps {
  /** Ref to the articulated bike rig that the chase camera follows. */
  targetRef: RefObject<BikeHandle | null>;
}

/** Local offset behind and above the bike in chase mode (`-Z` is forward). */
const CHASE_OFFSET = new THREE.Vector3(0, 2.35, 5.4);

/** Local look-ahead target ahead of the bike along `-Z`. */
const LOOK_AHEAD_OFFSET = new THREE.Vector3(0, 0.95, -4.5);

/** Exponential spring stiffness for camera position and look target. */
const POSITION_STIFFNESS = 6.5;
const LOOK_STIFFNESS = 10;

/**
 * Spring-damped chase camera with a `C` hotkey to toggle Orbit dev inspection mode.
 * Reuses scratch vectors inside `useFrame` so zero allocations occur per frame.
 */
export function ChaseCamera({ targetRef }: ChaseCameraProps) {
  const { camera } = useThree();
  const cameraMode = useGameStore((state) => state.cameraMode);
  const toggleCameraMode = useGameStore((state) => state.toggleCameraMode);

  const initializedRef = useRef(false);
  const currentLookRef = useRef(new THREE.Vector3(0, 0.95, -4.5));

  // Reusable scratch objects to keep useFrame allocation-free.
  const scratchTargetPos = useRef(new THREE.Vector3());
  const scratchTargetQuat = useRef(new THREE.Quaternion());
  const scratchDesiredPos = useRef(new THREE.Vector3());
  const scratchDesiredLook = useRef(new THREE.Vector3());

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.repeat) {
        return;
      }
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      if (event.code === 'KeyC') {
        toggleCameraMode();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [toggleCameraMode]);

  useFrame((_, delta) => {
    if (cameraMode !== 'chase') {
      return;
    }

    const bikeRoot = targetRef.current?.root;
    if (!bikeRoot) {
      return;
    }

    const targetPos = scratchTargetPos.current;
    const targetQuat = scratchTargetQuat.current;
    const desiredPos = scratchDesiredPos.current;
    const desiredLook = scratchDesiredLook.current;

    bikeRoot.getWorldPosition(targetPos);
    bikeRoot.getWorldQuaternion(targetQuat);

    desiredPos.copy(CHASE_OFFSET).applyQuaternion(targetQuat).add(targetPos);
    desiredLook.copy(LOOK_AHEAD_OFFSET).applyQuaternion(targetQuat).add(targetPos);

    if (!initializedRef.current) {
      camera.position.copy(desiredPos);
      currentLookRef.current.copy(desiredLook);
      camera.lookAt(currentLookRef.current);
      initializedRef.current = true;
      return;
    }

    const clampedDelta = Math.min(delta, 0.05);
    const posAlpha = 1 - Math.exp(-POSITION_STIFFNESS * clampedDelta);
    const lookAlpha = 1 - Math.exp(-LOOK_STIFFNESS * clampedDelta);

    camera.position.lerp(desiredPos, posAlpha);
    currentLookRef.current.lerp(desiredLook, lookAlpha);
    camera.lookAt(currentLookRef.current);
  });

  if (cameraMode === 'orbit') {
    return (
      <OrbitControls
        makeDefault
        enableDamping
        dampingFactor={0.08}
        target={[0, 0.72, 0]}
        minDistance={1.6}
        maxDistance={40}
        maxPolarAngle={Math.PI / 2 - 0.03}
      />
    );
  }

  return null;
}
