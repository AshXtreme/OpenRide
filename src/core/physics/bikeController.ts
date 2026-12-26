import type { CollisionResult } from './collision';

/**
 * Keyboard/control inputs sampled once per frame for the motorcycle controller.
 */
export interface BikeInput {
  /** Throttle input (`0` to `1`, e.g., `W` / `ArrowUp`). */
  throttle: boolean;
  /** Brake / reverse input (`0` to `1`, e.g., `S` / `ArrowDown`). */
  brake: boolean;
  /** Turn left input (`A` / `ArrowLeft`). */
  left: boolean;
  /** Turn right input (`D` / `ArrowRight`). */
  right: boolean;
  /** Handbrake drift input (`Space`). */
  drift: boolean;
  /** Nitro boost input (`Shift`). */
  boost: boolean;
}

/**
 * Mutable kinematic state for the arcade-sim motorcycle.
 * Keep inside a `useRef` so `useFrame` updates incur zero React re-renders.
 */
export interface BikePhysicsState {
  /** World X position in meters (`+X` East). */
  x: number;
  /** World Z position in meters (`-Z` North). */
  z: number;
  /** World velocity X component in m/s. */
  vx: number;
  /** World velocity Z component in m/s. */
  vz: number;
  /** Signed forward speed along bike heading in m/s (negative while reversing). */
  speed: number;
  /** Three.js Y-axis heading in radians (`0 = -Z` North, positive counter-clockwise from above). */
  heading: number;
  /** Body banking/lean angle around local `+Z` in radians (positive leans left). */
  leanAngle: number;
  /** Front fork steering angle around steering head axis in radians (positive turns left). */
  steerAngle: number;
  /** Cumulative wheel rotation angle around local `+X` in radians. */
  wheelAngle: number;
  /** Smoothed steering input in `[-1, 1]`. */
  smoothSteer: number;
  /** True while nitro boost (`Shift`) is actively applied. */
  isBoosting: boolean;
  /** True while handbrake drift (`Space`) is engaged at speed. */
  isDrifting: boolean;
}

/**
 * Tuning parameters for the arcade-sim kinematic motorcycle controller.
 */
export interface BikePhysicsConfig {
  /** Top normal forward speed in m/s (~151 km/h). */
  maxSpeed: number;
  /** Top boosted forward speed in m/s (~209 km/h). */
  boostMaxSpeed: number;
  /** Maximum reverse speed in m/s (~25 km/h). */
  maxReverseSpeed: number;
  /** Normal forward acceleration in m/s². */
  acceleration: number;
  /** Boosted forward acceleration in m/s². */
  boostAcceleration: number;
  /** Braking deceleration in m/s². */
  brakeDeceleration: number;
  /** Reverse acceleration in m/s². */
  reverseAcceleration: number;
  /** Constant rolling resistance in m/s². */
  rollingResistance: number;
  /** Quadratic aerodynamic drag coefficient. */
  airDrag: number;
  /** Forward deceleration while holding handbrake drift in m/s². */
  handbrakeDecel: number;
  /** Base peak angular turn rate in rad/s. */
  maxTurnRate: number;
  /** Turn-rate multiplier while drifting (`Space`). */
  driftTurnMultiplier: number;
  /** Lateral tire grip rate (higher = sharper carving, less slip). */
  lateralGrip: number;
  /** Reduced lateral tire grip rate during handbrake drift. */
  driftLateralGrip: number;
  /** Maximum body banking angle in radians (~35°). */
  maxLeanAngle: number;
  /** Maximum front fork lock angle in radians (~27°). */
  maxSteerAngle: number;
  /** Outer tire radius in meters (matches `AXLE_HEIGHT` in `Bike.tsx`). */
  wheelRadius: number;
  /** Horizontal bounding-circle radius for building collision in meters. */
  collisionRadius: number;
  /** Speed retention factor applied on solid building impact (`[0, 1]`). */
  collisionSpeedDamping: number;
}

/** Default balanced arcade-sim motorcycle physics constants. */
export const DEFAULT_BIKE_CONFIG: Readonly<BikePhysicsConfig> = {
  maxSpeed: 42,
  boostMaxSpeed: 58,
  maxReverseSpeed: 7,
  acceleration: 16,
  boostAcceleration: 26,
  brakeDeceleration: 26,
  reverseAcceleration: 7.5,
  rollingResistance: 1.4,
  airDrag: 0.008,
  handbrakeDecel: 9.5,
  maxTurnRate: 2.15,
  driftTurnMultiplier: 1.45,
  lateralGrip: 9.5,
  driftLateralGrip: 2.1,
  maxLeanAngle: 0.62,
  maxSteerAngle: 0.48,
  wheelRadius: 0.315,
  collisionRadius: 0.85,
  collisionSpeedDamping: 0.45,
};

/**
 * Allocates a fresh idle {@link BikePhysicsState} at the given pose.
 */
export function createBikeState(x = 0, z = 0, heading = 0): BikePhysicsState {
  return {
    x,
    z,
    vx: 0,
    vz: 0,
    speed: 0,
    heading,
    leanAngle: 0,
    steerAngle: 0,
    wheelAngle: 0,
    smoothSteer: 0,
    isBoosting: false,
    isDrifting: false,
  };
}

/**
 * Creates a neutral (all released) {@link BikeInput} object.
 */
export function createBikeInput(): BikeInput {
  return {
    throttle: false,
    brake: false,
    left: false,
    right: false,
    drift: false,
    boost: false,
  };
}

/**
 * Clamps a numeric value to `[min, max]`.
 */
function clamp(value: number, min: number, max: number): number {
  return value < min ? min : value > max ? max : value;
}

/**
 * Advances the arcade-sim motorcycle physics state in place for a single step `dt`.
 * Performs zero heap allocations so it can run safely inside R3F's `useFrame`.
 *
 * Coordinate convention:
 * - `heading = 0` faces `-Z` (North).
 * - Forward vector: `(-Math.sin(heading), -Math.cos(heading))`.
 * - Positive `smoothSteer` turns left (`+heading` CCW from above, `+leanAngle` tilting left).
 */
export function stepBikePhysics(
  state: BikePhysicsState,
  input: Readonly<BikeInput>,
  dt: number,
  config: Readonly<BikePhysicsConfig> = DEFAULT_BIKE_CONFIG
): void {
  if (dt <= 0) {
    return;
  }

  // Smooth steering response for crisp yet organic handlebar feel.
  const targetSteer = (input.left ? 1 : 0) - (input.right ? 1 : 0);
  const steerResponse = targetSteer !== 0 ? 11 : 14;
  state.smoothSteer +=
    (targetSteer - state.smoothSteer) * (1 - Math.exp(-steerResponse * dt));
  if (Math.abs(state.smoothSteer) < 1e-4 && targetSteer === 0) {
    state.smoothSteer = 0;
  }

  // Bike-local orthonormal horizontal basis from current heading.
  const sinH = Math.sin(state.heading);
  const cosH = Math.cos(state.heading);
  const fwdX = -sinH;
  const fwdZ = -cosH;
  // Right vector on XZ plane: F x Up = (-fwdZ, fwdX) = (cosH, -sinH).
  const rightX = cosH;
  const rightZ = -sinH;

  // Decompose current world velocity into forward and lateral slip components.
  let forwardSpeed = state.vx * fwdX + state.vz * fwdZ;
  let lateralSpeed = state.vx * rightX + state.vz * rightZ;

  const absSpeed = Math.abs(forwardSpeed);
  const boosting = input.boost && input.throttle && !input.brake && forwardSpeed >= -0.5;
  const drifting = input.drift && absSpeed > 3.5;

  state.isBoosting = boosting;
  state.isDrifting = drifting;

  const activeMaxSpeed = boosting ? config.boostMaxSpeed : config.maxSpeed;
  const activeAccel = boosting ? config.boostAcceleration : config.acceleration;

  // Longitudinal acceleration, braking, reverse, handbrake, and drag.
  if (input.throttle) {
    if (forwardSpeed < 0) {
      forwardSpeed += config.brakeDeceleration * dt;
    } else {
      forwardSpeed += activeAccel * dt;
    }
  } else if (input.brake) {
    if (forwardSpeed > 0.25) {
      forwardSpeed -= config.brakeDeceleration * dt;
    } else {
      forwardSpeed -= config.reverseAcceleration * dt;
    }
  }

  if (input.drift && forwardSpeed > 0) {
    forwardSpeed = Math.max(0, forwardSpeed - config.handbrakeDecel * dt);
  }

  // Rolling resistance + quadratic aerodynamic drag.
  if (absSpeed > 0.001) {
    const dragDecel =
      config.rollingResistance + config.airDrag * forwardSpeed * forwardSpeed;
    const deltaDrag = dragDecel * dt;
    if (Math.abs(forwardSpeed) <= deltaDrag && !input.throttle && !input.brake) {
      forwardSpeed = 0;
    } else {
      forwardSpeed -= Math.sign(forwardSpeed) * deltaDrag;
    }
  }

  forwardSpeed = clamp(forwardSpeed, -config.maxReverseSpeed, activeMaxSpeed);

  // Speed-dependent turn radius: gentle ramp from standstill, agile mid-speed, wider top-speed arcs.
  const speedRatio = clamp(Math.abs(forwardSpeed) / 8, 0, 1);
  const highSpeedFactor =
    1 / (1 + Math.max(0, Math.abs(forwardSpeed) - 14) * 0.028);
  const directionSign = forwardSpeed >= -0.05 ? 1 : -1;
  const driftFactor = drifting ? config.driftTurnMultiplier : 1;

  const yawRate =
    state.smoothSteer *
    config.maxTurnRate *
    speedRatio *
    highSpeedFactor *
    driftFactor *
    directionSign;

  state.heading += yawRate * dt;

  // Damp lateral slip aggressively when gripping, loosely when handbrake drifting.
  const grip = drifting ? config.driftLateralGrip : config.lateralGrip;
  lateralSpeed *= Math.exp(-grip * dt);

  // Reconstruct world velocity along the updated heading basis.
  const newSinH = Math.sin(state.heading);
  const newCosH = Math.cos(state.heading);
  const newFwdX = -newSinH;
  const newFwdZ = -newCosH;
  const newRightX = newCosH;
  const newRightZ = -newSinH;

  state.vx = newFwdX * forwardSpeed + newRightX * lateralSpeed;
  state.vz = newFwdZ * forwardSpeed + newRightZ * lateralSpeed;
  state.speed = forwardSpeed;

  // Integrate world position.
  state.x += state.vx * dt;
  state.z += state.vz * dt;

  // Dynamic body lean angle proportional to steering and speed.
  const leanSpeedFactor = clamp(Math.abs(forwardSpeed) / 14, 0, 1);
  const leanDriftBonus = drifting ? 1.18 : 1;
  const targetLean = clamp(
    state.smoothSteer * config.maxLeanAngle * leanSpeedFactor * leanDriftBonus * directionSign,
    -config.maxLeanAngle * 1.12,
    config.maxLeanAngle * 1.12
  );
  state.leanAngle += (targetLean - state.leanAngle) * (1 - Math.exp(-9.5 * dt));

  // Front fork steering angle (large lock at low speed, subtle counter-tightening at high speed).
  const forkSpeedBlend = 1 - clamp(Math.abs(forwardSpeed) / 28, 0, 0.7);
  const targetForkAngle = state.smoothSteer * config.maxSteerAngle * forkSpeedBlend;
  state.steerAngle +=
    (targetForkAngle - state.steerAngle) * (1 - Math.exp(-14 * dt));

  // Roll wheels forward around local +X (negative angle rolls top toward -Z).
  state.wheelAngle -= (forwardSpeed / config.wheelRadius) * dt;
}

/**
 * Resolves a building collision cleanly against the bike physics state:
 * pushes the bike out along the outward collision normal, removes inward
 * velocity so it slides without sticking, and damps speed to prevent tunneling.
 */
export function applyCollisionResponse(
  state: BikePhysicsState,
  collision: Readonly<CollisionResult>,
  config: Readonly<BikePhysicsConfig> = DEFAULT_BIKE_CONFIG
): void {
  if (!collision.hit) {
    return;
  }

  state.x = collision.x;
  state.z = collision.z;

  const nx = collision.normalX;
  const nz = collision.normalZ;
  const vn = state.vx * nx + state.vz * nz;

  if (vn < 0) {
    // Reflect only a slight normal impulse so grazing hits slide along the facade.
    const restitution = 0.18;
    state.vx -= (1 + restitution) * vn * nx;
    state.vz -= (1 + restitution) * vn * nz;
  }

  state.vx *= config.collisionSpeedDamping;
  state.vz *= config.collisionSpeedDamping;

  const fwdX = -Math.sin(state.heading);
  const fwdZ = -Math.cos(state.heading);
  state.speed = state.vx * fwdX + state.vz * fwdZ;
}
