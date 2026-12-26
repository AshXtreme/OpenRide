import { useEffect, useRef, type ComponentRef, type RefObject } from 'react';
import { OrbitControls } from '@react-three/drei';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { useGameStore } from '../../store/useGameStore';
import type { BikeHandle } from './Bike';

interface ChaseCameraProps {
  /** Ref to the articulated bike rig that the camera follows. */
  targetRef: RefObject<BikeHandle | null>;
}

/** Local offset behind and above the bike in chase mode (`-Z` is forward). */
const CHASE_OFFSET = new THREE.Vector3(0, 2.35, 5.4);
const CHASE_LOOK_AHEAD = new THREE.Vector3(0, 0.95, -4.5);

/** Local offset right above the handlebars in first-person mode. */
const FPV_OFFSET = new THREE.Vector3(0, 1.24, -0.18);
const FPV_LOOK_AHEAD = new THREE.Vector3(0, 1.12, -16);

/** Spring damping constants. */
const POSITION_STIFFNESS = 7.5;
const LOOK_STIFFNESS = 12;
const ROLL_STIFFNESS = 8;
const FOV_STIFFNESS = 6;

/** Field-of-view presets (degrees). */
const CHASE_BASE_FOV = 50;
const CHASE_MAX_FOV_BOOST = 18;
const FPV_BASE_FOV = 62;
const FPV_MAX_FOV_BOOST = 16;
const ORBIT_FOV = 50;

/**
 * Multi-mode camera rig cycled with the `C` key:
 * - **Chase:** Spring-damped follow with subtle banking tilt and speed-reactive FOV boost.
 * - **FPV:** Handlebar-mounted rider view with lean roll and speed-reactive FOV.
 * - **Orbit:** Free-look `OrbitControls` dev inspection camera anchored to the bike.
 *
 * Reuses scratch objects inside `useFrame` so zero allocations occur per frame.
 */
export function ChaseCamera({ targetRef }: ChaseCameraProps) {
  const { camera } = useThree();
  const cameraMode = useGameStore((state) => state.cameraMode);
  const toggleCameraMode = useGameStore((state) => state.toggleCameraMode);

  const initializedRef = useRef(false);
  const currentLookRef = useRef(new THREE.Vector3(0, 0.95, -4.5));
  const currentRollRef = useRef(0);
  const currentFovRef = useRef(CHASE_BASE_FOV);
  const orbitControlsRef = useRef<ComponentRef<typeof OrbitControls>>(null);

  // Reusable scratch objects to keep useFrame allocation-free.
  const scratchTargetPos = useRef(new THREE.Vector3());
  const scratchTargetQuat = useRef(new THREE.Quaternion());
  const scratchDesiredPos = useRef(new THREE.Vector3());
  const scratchDesiredLook = useRef(new THREE.Vector3());

  // Cycle Chase -> FPV -> Orbit on `C` key press.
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

  // Keep orbit pivot synced to bike position and snap FOV back when entering Orbit mode.
  useEffect(() => {
    if (cameraMode === 'orbit') {
      const physics = targetRef.current?.getPhysicsState();
      if (physics && orbitControlsRef.current) {
        orbitControlsRef.current.target.set(physics.x, 0.72, physics.z);
        orbitControlsRef.current.update();
      }
      if (camera instanceof THREE.PerspectiveCamera) {
        camera.fov = ORBIT_FOV;
        camera.updateProjectionMatrix();
        currentFovRef.current = ORBIT_FOV;
      }
      currentRollRef.current = 0;
    } else if (cameraMode === 'fpv') {
      initializedRef.current = false;
    }
  }, [camera, cameraMode, targetRef]);

  useFrame((_, delta) => {
    if (cameraMode === 'orbit') {
      return;
    }

    const bike = targetRef.current;
    const bikeRoot = bike?.root;
    if (!bike || !bikeRoot) {
      return;
    }

    const physics = bike.getPhysicsState();
    const clampedDelta = Math.min(delta, 0.05);
    const speedFactor = Math.min(Math.abs(physics.speed) / 42, 1.35);
    const boostFovBonus = physics.isBoosting ? 4 : 0;

    const targetPos = scratchTargetPos.current;
    const targetQuat = scratchTargetQuat.current;
    const desiredPos = scratchDesiredPos.current;
    const desiredLook = scratchDesiredLook.current;

    bikeRoot.getWorldPosition(targetPos);
    bikeRoot.getWorldQuaternion(targetQuat);

    if (cameraMode === 'fpv') {
      desiredPos.copy(FPV_OFFSET).applyQuaternion(targetQuat).add(targetPos);
      desiredLook.copy(FPV_LOOK_AHEAD).applyQuaternion(targetQuat).add(targetPos);

      camera.position.copy(desiredPos);
      currentLookRef.current.copy(desiredLook);
      camera.lookAt(currentLookRef.current);

      const targetRoll = physics.leanAngle * 0.5;
      currentRollRef.current +=
        (targetRoll - currentRollRef.current) *
        (1 - Math.exp(-ROLL_STIFFNESS * clampedDelta));
      camera.rotateZ(currentRollRef.current);

      if (camera instanceof THREE.PerspectiveCamera) {
        const targetFov =
          FPV_BASE_FOV + speedFactor * FPV_MAX_FOV_BOOST + boostFovBonus;
        currentFovRef.current +=
          (targetFov - currentFovRef.current) *
          (1 - Math.exp(-FOV_STIFFNESS * clampedDelta));
        if (Math.abs(camera.fov - currentFovRef.current) > 0.02) {
          camera.fov = currentFovRef.current;
          camera.updateProjectionMatrix();
        }
      }
      return;
    }

    // Chase mode: spring-damped follow behind the bike with dynamic FOV & subtle roll.
    desiredPos.copy(CHASE_OFFSET).applyQuaternion(targetQuat).add(targetPos);
    desiredLook.copy(CHASE_LOOK_AHEAD).applyQuaternion(targetQuat).add(targetPos);

    if (!initializedRef.current) {
      camera.position.copy(desiredPos);
      currentLookRef.current.copy(desiredLook);
      camera.lookAt(currentLookRef.current);
      initializedRef.current = true;
      return;
    }

    const posAlpha = 1 - Math.exp(-POSITION_STIFFNESS * clampedDelta);
    const lookAlpha = 1 - Math.exp(-LOOK_STIFFNESS * clampedDelta);
    const rollAlpha = 1 - Math.exp(-ROLL_STIFFNESS * clampedDelta);

    camera.position.lerp(desiredPos, posAlpha);
    currentLookRef.current.lerp(desiredLook, lookAlpha);
    camera.lookAt(currentLookRef.current);

    const targetRoll = physics.leanAngle * 0.14;
    currentRollRef.current += (targetRoll - currentRollRef.current) * rollAlpha;
    camera.rotateZ(currentRollRef.current);

    if (camera instanceof THREE.PerspectiveCamera) {
      const targetFov =
        CHASE_BASE_FOV + speedFactor * CHASE_MAX_FOV_BOOST + boostFovBonus;
      currentFovRef.current +=
        (targetFov - currentFovRef.current) *
        (1 - Math.exp(-FOV_STIFFNESS * clampedDelta));
      if (Math.abs(camera.fov - currentFovRef.current) > 0.02) {
        camera.fov = currentFovRef.current;
        camera.updateProjectionMatrix();
      }
    }
  });

  if (cameraMode === 'orbit') {
    return (
      <OrbitControls
        ref={orbitControlsRef}
        makeDefault
        enableDamping
        dampingFactor={0.08}
        minDistance={1.6}
        maxDistance={45}
        maxPolarAngle={Math.PI / 2 - 0.03}
      />
    );
  }

  return null;
}
